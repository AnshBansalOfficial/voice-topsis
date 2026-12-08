"""Reference tune: a note list (pitch + start + length) per song, plus phrases."""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from . import config as C

_NAMES = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def note_to_midi(name: str) -> float:
    """'C#4' / 'Bb3' / 'D5' -> MIDI number."""
    step, rest = name[0].upper(), name[1:]
    acc = 0
    while rest and rest[0] in "#b":
        acc += 1 if rest[0] == "#" else -1
        rest = rest[1:]
    return float(12 * (int(rest) + 1) + _NAMES[step] + acc)


@dataclass
class Note:
    start: float   # seconds, reference timeline
    end: float
    midi: float

    @property
    def dur(self) -> float:
        return self.end - self.start


@dataclass
class Reference:
    title: str
    notes: list[Note]
    phrases: list[tuple[int, int]] = field(default_factory=list)  # note index ranges [i, j)
    free_spans: list[tuple[float, float]] = field(default_factory=list)  # not scored
    contour: np.ndarray | None = None  # optional frame pitch (HOP_S) for Indian contour match

    @property
    def duration(self) -> float:
        return self.notes[-1].end

    def frame_pitch(self, hop: float) -> np.ndarray:
        """Reference pitch per frame (MIDI), NaN in rests."""
        n = int(np.ceil(self.duration / hop)) + 1
        out = np.full(n, np.nan)
        for nt in self.notes:
            out[int(round(nt.start / hop)):int(round(nt.end / hop))] = nt.midi
        return out

    def in_free_span(self, t: float) -> bool:
        return any(a <= t < b for a, b in self.free_spans)


def make_phrases(notes: list[Note]) -> list[tuple[int, int]]:
    """Split at rests >= PHRASE_REST_S, then merge until each phrase is >= PHRASE_MIN_S."""
    cuts = [0]
    for i in range(1, len(notes)):
        if notes[i].start - notes[i - 1].end >= C.PHRASE_REST_S:
            cuts.append(i)
    cuts.append(len(notes))
    raw = [(cuts[k], cuts[k + 1]) for k in range(len(cuts) - 1)]
    merged: list[list[int]] = []
    for a, b in raw:
        if merged and (notes[merged[-1][1] - 1].end - notes[merged[-1][0]].start < C.PHRASE_MIN_S
                       or merged[-1][1] - merged[-1][0] < C.PHRASE_MIN_NOTES):
            merged[-1][1] = b
        else:
            merged.append([a, b])
    # a short last phrase joins the one before it
    if len(merged) > 1 and (notes[merged[-1][1] - 1].end - notes[merged[-1][0]].start < C.PHRASE_MIN_S
                            or merged[-1][1] - merged[-1][0] < C.PHRASE_MIN_NOTES):
        merged[-2][1] = merged[-1][1]
        merged.pop()
    # songs sung without rests: chunk long phrases so key drift is still measurable
    out: list[tuple[int, int]] = []
    for a, b in merged:
        start = a
        for i in range(a + 1, b):
            if notes[i].start - notes[start].start >= C.PHRASE_MIN_S and \
                    notes[b - 1].end - notes[i].start >= C.PHRASE_MIN_S and \
                    i - start >= C.PHRASE_MIN_NOTES and b - i >= C.PHRASE_MIN_NOTES:
                out.append((start, i))
                start = i
        out.append((start, b))
    return out


def from_beats(title: str, bpm: float, beats: list[tuple[float, float, str]],
               legato: float = 0.95) -> Reference:
    """beats: (beat_start, length_in_beats, note_name); 'R' = rest (skipped)."""
    spb = 60.0 / bpm
    notes = [Note(b0 * spb, (b0 + ln * legato) * spb, note_to_midi(nm))
             for b0, ln, nm in beats if nm != "R"]
    t0 = notes[0].start
    notes = [Note(n.start - t0, n.end - t0, n.midi) for n in notes]
    return Reference(title, notes, make_phrases(notes))


def load_song(path: str | Path) -> Reference:
    d = json.loads(Path(path).read_text())
    beats, b = [], 0.0
    for ln, nm in d["seq"]:          # sequential [length_in_beats, note_name]
        beats.append((b, ln, nm))
        b += ln
    ref = from_beats(d["title"], d["bpm"], beats)
    ref.free_spans = [tuple(x) for x in d.get("free_spans", [])]
    return ref


def from_midi(path: str | Path, title: str | None = None, track: int = 0) -> Reference:
    import pretty_midi
    pm = pretty_midi.PrettyMIDI(str(path))
    inst = pm.instruments[track]
    notes = sorted((Note(n.start, n.end, float(n.pitch)) for n in inst.notes), key=lambda n: n.start)
    t0 = notes[0].start
    notes = [Note(n.start - t0, n.end - t0, n.midi) for n in notes]
    return Reference(title or Path(path).stem, notes, make_phrases(notes))
