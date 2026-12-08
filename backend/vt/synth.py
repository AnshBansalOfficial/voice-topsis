"""Synthetic singer: renders a reference with chosen, known mistakes (test cases only).

A harmonic voice-like tone (glides between notes, jitter, breath noise, a formant bump)
is enough for the pitch tracker and for proving each criterion catches what was injected.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
from scipy.signal import lfilter

from . import config as C
from .reference import Reference


@dataclass
class Performance:
    key_shift: float = 0.0          # semitones (free key: any; fixed key: should be 0 mod 12)
    tuning_cents: float = 0.0       # whole-song constant offset
    drift_cents: float = 0.0        # linear drift reached by the end of the song
    tempo: float = 1.0              # sung duration / reference duration (<1 = faster)
    note_cents: dict[int, float] = field(default_factory=dict)   # wrong notes: index -> cents
    note_shift_s: dict[int, float] = field(default_factory=dict) # start moved (s, ref time)
    timing_jitter_ms: float = 0.0   # random start errors (std) on every note
    skip_notes: tuple[int, int] | None = None   # [a, b) not sung (silence)
    vibrato_hz: float = 0.0
    vibrato_cents: float = 0.0      # peak-to-peak
    wobble_cents: float = 0.0       # slow random drift inside notes (unstable holds)
    pitch_noise_cents: float = 4.0  # natural micro-fluctuation
    lead_silence_s: float = 0.6
    seed: int = 0


def render(ref: Reference, p: Performance, sr: int = C.SR) -> np.ndarray:
    rng = np.random.default_rng(p.seed)
    dt = 1.0 / sr
    total = p.lead_silence_s * 2 + ref.duration * p.tempo + 0.5
    n = int(total * sr)
    f0 = np.full(n, np.nan)
    amp = np.zeros(n)

    N = len(ref.notes)
    starts = np.empty(N)
    for i, nt in enumerate(ref.notes):
        s = nt.start + p.note_shift_s.get(i, 0.0)
        if p.timing_jitter_ms:
            s += rng.normal(0, p.timing_jitter_ms / 1000)
        starts[i] = p.lead_silence_s + s * p.tempo
    for i in range(1, N):                        # keep note order after jitter
        starts[i] = max(starts[i], starts[i - 1] + 0.05)
    ends = np.array([p.lead_silence_s + nt.end * p.tempo for nt in ref.notes])
    ends[:-1] = np.minimum(ends[:-1], starts[1:])
    ends = np.maximum(ends, starts + 0.06)

    song_len = ref.duration * p.tempo
    for i, nt in enumerate(ref.notes):
        if p.skip_notes and p.skip_notes[0] <= i < p.skip_notes[1]:
            continue
        a, b = int(starts[i] * sr), int(min(ends[i], total) * sr)
        if b <= a:
            continue
        t = np.arange(b - a) * dt
        prog = (starts[i] - p.lead_silence_s) / song_len
        target = nt.midi + p.key_shift + (p.tuning_cents + p.drift_cents * prog
                                          + p.note_cents.get(i, 0.0)) / 100
        m = np.full(b - a, target)
        # glide in from the previous note over ~60 ms
        prev = f0[a - 1] if a > 0 and not np.isnan(f0[a - 1]) else None
        if prev is not None:
            g = min(int(0.06 * sr), b - a)
            m[:g] = prev + (target - prev) * (np.arange(g) / g)
        if p.vibrato_cents and (b - a) * dt > 0.3:
            ramp = np.clip((t - 0.2) / 0.2, 0, 1)
            m += ramp * (p.vibrato_cents / 200) * np.sin(2 * np.pi * p.vibrato_hz * t)
        if p.wobble_cents:
            w = np.cumsum(rng.normal(0, 1, b - a))
            w = w - np.linspace(w[0], w[-1], b - a)
            w = w / (np.abs(w).max() + 1e-9)
            m += w * p.wobble_cents / 100
        m += lfilter([1], [1, -0.999], rng.normal(0, 1, b - a)) * (p.pitch_noise_cents / 100) * 0.03
        f0[a:b] = m
        env = np.minimum(1, np.minimum(t / 0.03, (t[::-1]) / 0.05))
        amp[a:b] = env * (0.7 + 0.1 * rng.normal())

    hz = np.where(np.isnan(f0), 0.0, 440.0 * 2 ** ((np.nan_to_num(f0, nan=69.0) - 69) / 12))
    phase = 2 * np.pi * np.cumsum(hz) * dt
    y = np.zeros(n)
    for k in range(1, 25):
        hk = hz * k
        gain = (1.0 / k) * (1 + 1.5 * np.exp(-((hk - 2800) / 600) ** 2))  # singer's-formant bump
        gain = np.where(hk < sr / 2 - 200, gain, 0.0)
        y += gain * np.sin(k * phase)
    y *= amp
    y += rng.normal(0, 0.003, n)                       # room / breath noise
    return (0.3 * y / (np.abs(y).max() + 1e-9)).astype(np.float32)
