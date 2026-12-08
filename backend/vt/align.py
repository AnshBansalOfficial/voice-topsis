"""Key first (pitch-histogram cross-correlation), then DTW alignment to the reference.

The key shift is found without alignment, so the alignment compares key-normalised pitch.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy.ndimage import uniform_filter1d

from . import config as C
from .pitch import PitchTrack
from .reference import Reference


# ---------- key ----------

def _pc_hist(midi: np.ndarray, w: np.ndarray) -> np.ndarray:
    """Circular pitch-class histogram, 10-cent bins, lightly smoothed."""
    bins = np.mod(np.round(midi * 10), 120).astype(int)
    h = np.bincount(bins, weights=w, minlength=120).astype(float)
    k = np.exp(-0.5 * (np.arange(-6, 7) / 2.0) ** 2)
    h = np.real(np.fft.ifft(np.fft.fft(h) * np.fft.fft(np.roll(np.pad(k, (0, 120 - len(k))), -6))))
    return h / (np.linalg.norm(h) + 1e-12)


def key_candidates(sung: PitchTrack, ref: Reference, k: int = C.KEY_CANDIDATES) -> list[float]:
    """Top-k key shifts (semitones, octave resolved) that best match the pitch-class profile."""
    v = sung.midi[~np.isnan(sung.midi)]
    if len(v) == 0:
        return [0.0]
    hs = _pc_hist(v, np.ones_like(v))
    rm = np.array([n.midi for n in ref.notes])
    rw = np.array([n.dur for n in ref.notes])
    hr = _pc_hist(rm, rw)
    xc = np.real(np.fft.ifft(np.fft.fft(hs) * np.conj(np.fft.fft(hr))))  # xc[s]: sung = ref + s
    order = np.argsort(xc)[::-1]
    picks: list[int] = []
    for s in order:
        if all(min(abs(s - q), 120 - abs(s - q)) >= 5 for q in picks):
            picks.append(int(s))
        if len(picks) == k:
            break
    ref_med = float(np.median(np.repeat(rm, np.maximum(1, (rw * 100).astype(int)))))
    sung_med = float(np.median(v))
    out = []
    for s in picks:
        pc = s / 10.0
        pc = pc - 12 if pc > 6 else pc
        octs = np.round((sung_med - ref_med - pc) / 12.0)
        out.append(float(pc + 12 * octs))
    return out


# ---------- alignment ----------

@dataclass
class Alignment:
    shift: float                 # key shift used (semitones)
    ref_to_sung: np.ndarray      # per ref align-frame: sung time (s)
    aligned: np.ndarray          # per ref align-frame: True if confidently aligned
    local_cost: np.ndarray       # per ref align-frame
    cost: float                  # mean path cost (lower = better match)
    coverage: float              # share of the reference's sung time that is aligned
    confidence: float            # 0..1
    tempo: float                 # sung duration / reference duration over the aligned span
    hop: float = C.ALIGN_HOP_S

    def sung_time(self, t_ref: float) -> float:
        x = np.arange(len(self.ref_to_sung)) * self.hop
        return float(np.interp(t_ref, x, self.ref_to_sung))

    def is_aligned(self, t0: float, t1: float) -> bool:
        a, b = int(t0 / self.hop), max(int(t0 / self.hop) + 1, int(t1 / self.hop))
        seg = self.aligned[a:b]
        return bool(len(seg)) and seg.mean() >= 0.5


def _downsample(midi: np.ndarray, factor: int) -> np.ndarray:
    n = len(midi) // factor
    m = midi[: n * factor].reshape(n, factor)
    with np.errstate(all="ignore"):
        out = np.nanmedian(m, axis=1)
    return out


def _dtw(sung_n: np.ndarray, refp: np.ndarray):
    import librosa
    rv, sv = ~np.isnan(refp), ~np.isnan(sung_n)
    d = np.abs(np.nan_to_num(refp)[:, None] - np.nan_to_num(sung_n)[None, :])
    cost = np.where(rv[:, None] & sv[None, :], np.minimum(d, C.PITCH_COST_CAP), 0.0)
    cost = np.where(rv[:, None] ^ sv[None, :], 2.0, cost)      # voiced vs silent
    D, wp = librosa.sequence.dtw(C=cost, step_sizes_sigma=np.array([[1, 1], [0, 1], [1, 0]]),
                                 weights_add=np.array([0.0, 0.05, 0.05]),
                                 global_constraints=True, band_rad=C.DTW_BAND)
    wp = wp[::-1]
    return cost, wp, float(D[-1, -1] / len(wp))


def align(sung: PitchTrack, ref: Reference, key_shift: float | None = None) -> Alignment:
    f = int(round(C.ALIGN_HOP_S / sung.hop))
    hop = C.ALIGN_HOP_S
    s_all = _downsample(sung.midi, f)
    voiced = np.flatnonzero(~np.isnan(s_all))
    if len(voiced) < 10:
        n = int(np.ceil(ref.duration / hop)) + 1
        return Alignment(0.0, np.zeros(n), np.zeros(n, bool), np.full(n, 2.0), 2.0, 0.0, 0.0, 0.0)
    lo = max(0, voiced[0] - int(0.3 / hop))
    hi = min(len(s_all), voiced[-1] + int(0.3 / hop) + 1)
    s = s_all[lo:hi]
    refp = ref.frame_pitch(hop)

    shifts = [key_shift] if key_shift is not None else key_candidates(sung, ref)
    best = None
    for sh in shifts:
        cost, wp, mc = _dtw(s - sh, refp)
        if best is None or mc < best[3]:
            best = (sh, cost, wp, mc)
    sh, cost, wp, mc = best

    n_ref = len(refp)
    r2s = np.zeros(n_ref)
    cnt = np.zeros(n_ref)
    lc = np.zeros(n_ref)
    for i, j in wp:
        r2s[i] += j
        cnt[i] += 1
        lc[i] += cost[i, j]
    cnt[cnt == 0] = 1
    r2s, lc = r2s / cnt, lc / cnt
    r2s = np.maximum.accumulate(r2s)
    sung_t = (r2s + lo) * hop

    # unaligned: high smoothed cost, or local tempo far from the global one (skip / stall)
    sm = uniform_filter1d(lc, size=max(3, int(0.5 / hop)))
    span = max(1e-6, (r2s[-1] - r2s[0]) / max(1, n_ref - 1))
    w = max(3, int(1.0 / hop))
    slope = np.gradient(uniform_filter1d(r2s, size=w)) / span
    aligned = (sm <= C.UNALIGNED_COST) & (slope < C.UNALIGNED_SLOPE) & (slope > 1 / C.UNALIGNED_SLOPE)
    rv = ~np.isnan(refp)
    coverage = float((aligned & rv).sum() / max(1, rv.sum()))
    ok = aligned & rv
    confidence = float(1 - np.clip(lc[ok].mean() / C.PITCH_COST_CAP, 0, 1)) * coverage if ok.any() else 0.0
    # sung frames per ref frame over the ALIGNED part only (a skipped section must not read as fast)
    tempo = float(np.polyfit(np.flatnonzero(ok), r2s[ok], 1)[0]) if ok.sum() > 10 else float(span)
    return Alignment(sh, sung_t, aligned, lc, mc, coverage, confidence, tempo)
