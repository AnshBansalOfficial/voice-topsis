"""Reference notes mapped onto the singer's timeline; boundaries refined; note cores."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from . import config as C
from .align import Alignment
from .pitch import PitchTrack
from .reference import Note, Reference


@dataclass
class SungNote:
    idx: int
    ref: Note
    t0: float                 # sung start (s)
    t1: float                 # sung end (s)
    core: np.ndarray          # key-normalised pitch frames of the note core (MIDI, voiced only)
    core_t0: float
    sung: bool                # enough voiced frames in the core
    aligned: bool
    free: bool                # inside an organiser-marked free span

    @property
    def scored(self) -> bool:
        return self.sung and self.aligned and not self.free

    @property
    def core_midi(self) -> float:
        return float(np.median(self.core)) if len(self.core) else float("nan")


def _refine_start(t: float, prev_midi: float | None, cur_midi: float,
                  pitch_n: np.ndarray, rms: np.ndarray, hop: float) -> float:
    a = max(0, int((t - C.ONSET_SNAP_S) / hop))
    b = min(len(pitch_n), int((t + C.ONSET_SNAP_S) / hop) + 1)
    if b - a < 3:
        return t
    seg = pitch_n[a:b]
    if prev_midi is not None and abs(cur_midi - prev_midi) >= 0.5 and not np.isnan(seg).all():
        # pitch onset: first frame closer to the new note than to the previous one
        closer = np.abs(seg - cur_midi) < np.abs(seg - prev_midi)
        closer &= ~np.isnan(seg)
        if closer.any():
            return (a + int(np.argmax(closer))) * hop
        return t
    # same pitch repeated (or after a rest): energy rise
    r = rms[a:b]
    if len(r) >= 3 and r.max() > 0:
        rise = np.diff(r)
        k = int(np.argmax(rise))
        if rise[k] > 0.1 * r.max():
            return (a + k + 1) * hop
    return t


def extract(sung: PitchTrack, rms: np.ndarray, ref: Reference, al: Alignment) -> list[SungNote]:
    hop = sung.hop
    pitch_n = sung.midi - al.shift
    starts = []
    for i, n in enumerate(ref.notes):
        t = al.sung_time(n.start)
        prev = ref.notes[i - 1] if i else None
        contiguous = prev is not None and n.start - prev.end < C.PHRASE_REST_S
        starts.append(_refine_start(t, prev.midi if contiguous else None, n.midi, pitch_n, rms, hop))
    starts = np.maximum.accumulate(np.array(starts))
    out = []
    for i, n in enumerate(ref.notes):
        t0 = starts[i]
        t1 = al.sung_time(n.end)
        if i + 1 < len(ref.notes):
            t1 = min(t1, starts[i + 1])
        t1 = max(t1, t0 + hop)
        dur = t1 - t0
        if dur < C.SHORT_NOTE_S:
            c0, c1 = t0 + dur * 0.25, t1 - dur * 0.25
        else:
            c0, c1 = t0 + C.GLIDE_SKIP_S, t1 - 0.03
        fr = pitch_n[int(c0 / hop):max(int(c0 / hop) + 1, int(c1 / hop))]
        voiced = fr[~np.isnan(fr)]
        sung_ok = bool(len(fr) > 0 and len(voiced) / len(fr) >= C.MIN_VOICED_SHARE)
        out.append(SungNote(i, n, t0, t1, voiced, c0, sung_ok,
                            al.is_aligned(n.start, n.end), ref.in_free_span(n.start)))
    return out
