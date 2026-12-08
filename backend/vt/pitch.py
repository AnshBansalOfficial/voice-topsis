"""Pitch line every 10 ms (MIDI float, NaN = unvoiced) with confidence."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from . import config as C


@dataclass
class PitchTrack:
    midi: np.ndarray        # MIDI float per frame, NaN where unvoiced
    conf: np.ndarray        # periodicity 0..1
    hop: float = C.HOP_S

    @property
    def times(self) -> np.ndarray:
        return np.arange(len(self.midi)) * self.hop


def hz_to_midi(f: np.ndarray) -> np.ndarray:
    with np.errstate(divide="ignore", invalid="ignore"):
        return 69.0 + 12.0 * np.log2(f / 440.0)


def fix_octave_jumps(midi: np.ndarray, win: int = 51, max_run: int = 12) -> np.ndarray:
    """Tracker octave errors: a SHORT burst (<= max_run frames, 120 ms) ~12 semitones from its
    running median is moved back. Longer runs are real notes sung in another octave: kept."""
    from scipy.ndimage import median_filter
    out = midi.copy()
    v = ~np.isnan(midi)
    if v.sum() < win:
        return out
    idx = np.flatnonzero(v)
    vals = midi[v]
    d = vals - median_filter(vals, size=win, mode="nearest")
    for k in (12.0, -12.0, 24.0, -24.0):
        m = np.abs(d - k) < 1.5
        # runs of consecutive frames (in time, not just in the voiced list)
        start = 0
        while start < len(m):
            if not m[start]:
                start += 1
                continue
            end = start
            while end + 1 < len(m) and m[end + 1] and idx[end + 1] == idx[end] + 1:
                end += 1
            if end - start + 1 <= max_run:
                vals[start:end + 1] -= k
            start = end + 1
        d = vals - median_filter(vals, size=win, mode="nearest") if m.any() else d
    out[idx] = vals
    return out


def track(y: np.ndarray, sr: int = C.SR, model: str | None = None) -> PitchTrack:
    import torch
    import torchcrepe
    hop = int(round(C.HOP_S * sr))
    audio = torch.tensor(y, dtype=torch.float32)[None]
    # weighted_argmax: the default viterbi decoder adds random dither (+-10 cents), which
    # made scores non-repeatable and looked like vibrato; octave jumps are fixed below instead
    f0, per = torchcrepe.predict(audio, sr, hop, C.PITCH_FMIN, C.PITCH_FMAX,
                                 model or C.PITCH_MODEL, decoder=torchcrepe.decode.weighted_argmax,
                                 return_periodicity=True,
                                 batch_size=1024, device="cpu", pad=True)
    per = torchcrepe.filter.median(per, 3)
    f0, per = f0[0].numpy().astype(float), per[0].numpy().astype(float)
    midi = hz_to_midi(f0)
    midi[per < C.VOICED_MIN_PERIODICITY] = np.nan
    return PitchTrack(fix_octave_jumps(midi), per)
