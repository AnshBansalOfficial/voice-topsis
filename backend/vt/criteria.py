"""Criteria, each 0-100 (continuous), built from per-phrase parts so confidence can be
bootstrapped by resampling phrases."""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
from scipy.signal import butter, filtfilt

from . import config as C
from .align import Alignment
from .notes import SungNote
from .reference import Reference


def curve(err: float, c50: float) -> float:
    """Continuous score: 100 at zero error, 50 at c50, no full-marks floor."""
    if not np.isfinite(err):             # an unmeasurable error never earns marks
        return 0.0
    return float(100.0 / (1.0 + (max(0.0, err) / c50) ** 2))


@dataclass
class Parts:
    """Per-phrase pieces; raw value of a criterion = sum(num) / sum(den) over phrases."""
    num: dict[str, np.ndarray] = field(default_factory=dict)
    den: dict[str, np.ndarray] = field(default_factory=dict)
    offsets: np.ndarray = field(default_factory=lambda: np.zeros(0))   # per-phrase key (semitones)
    offset_valid: np.ndarray = field(default_factory=lambda: np.zeros(0, bool))


def _difficulty(ref: Reference) -> np.ndarray:
    m = np.array([n.midi for n in ref.notes])
    lo, hi = m.min(), m.max()
    edge = C.DIFF_RANGE_SHARE * (hi - lo)
    w = np.ones(len(m))
    w += C.DIFF_BONUS * ((m >= hi - edge) | (m <= lo + edge))
    leap = np.r_[0, np.abs(np.diff(m))] >= C.DIFF_LEAP_SEMITONES
    w += C.DIFF_BONUS * leap
    w += C.DIFF_BONUS * (np.array([n.dur for n in ref.notes]) >= C.DIFF_LONG_S)
    return w


def _lowpass(x: np.ndarray, hop: float, cutoff: float = 2.5) -> np.ndarray:
    b, a = butter(4, cutoff / (0.5 / hop))
    return filtfilt(b, a, x)


def _vibrato_note(x: np.ndarray, hop: float) -> tuple[float, float, float]:
    """(rate Hz, peak-to-peak extent cents, peak share) of the wobble left after removing
    the slow line. Peak share separates periodic vibrato from broadband tracker noise."""
    resid = (x - _lowpass(x, hop)) * 100
    resid = resid - resid.mean()
    pw = np.abs(np.fft.rfft(resid * np.hanning(len(resid)), n=4096)) ** 2
    fr = np.fft.rfftfreq(4096, hop)
    band = (fr >= 3) & (fr <= 10)
    rate = float(fr[band][np.argmax(pw[band])])
    wide = (fr >= 1) & (fr <= 15)
    share = float(pw[(np.abs(fr - rate) <= 0.75)].sum() / (pw[wide].sum() + 1e-12))
    extent = float(2 * np.sqrt(2) * resid.std())
    return rate, extent, share


def build_parts(notes: list[SungNote], ref: Reference, al: Alignment, hop: float,
                sung_pitch_n: np.ndarray | None = None) -> Parts:
    P = len(ref.phrases)
    diff = _difficulty(ref)
    keys = ["intonation", "rhythm", "stability", "vibrato", "contour"]
    num = {k: np.zeros(P) for k in keys}
    den = {k: np.zeros(P) for k in keys}
    offsets, valid = np.zeros(P), np.zeros(P, bool)

    # smooth tempo curve over the whole song (rushing/dragging stays visible)
    rs = np.array([n.ref.start for n in notes if n.aligned and not n.free])
    ss = np.array([n.t0 for n in notes if n.aligned and not n.free])

    def tempo_fit(r: float) -> tuple[float, float]:
        w = np.clip(1 - (np.abs(rs - r) / 4.0) ** 3, 0, None) ** 3     # tricube, +-4 s
        w[rs == r] = 0.0                 # leave-one-out: the note being judged doesn't bend the fit
        if w.sum() < 1e-6 or len(rs) < 3:
            return r, 1.0
        A = np.vstack([np.ones_like(rs), rs - r]).T * np.sqrt(w)[:, None]
        coef, *_ = np.linalg.lstsq(A, ss * np.sqrt(w), rcond=None)
        return float(coef[0]), max(0.2, float(coef[1]))

    for p, (a, b) in enumerate(ref.phrases):
        ph = [n for n in notes[a:b] if n.scored]
        if len(ph) >= 2:
            off = np.array([n.core_midi - n.ref.midi for n in ph])
            offsets[p], valid[p] = float(np.median(off)), True
            w = np.array([min(n.ref.dur, C.NOTE_WEIGHT_CAP_S) * diff[n.idx] for n in ph])
            num["intonation"][p] = np.sum(w * np.abs(off - offsets[p]) * 100)
            den["intonation"][p] = w.sum()
        # rhythm: start residuals against the smooth curve; a phrase may start late (breath)
        rh = [n for n in notes[a:b] if n.aligned and not n.free]
        if len(rh) >= 3 and len(rs) >= 3:
            res = []
            for n in rh:
                pred, slope = tempo_fit(n.ref.start)
                res.append((n.t0 - pred) / slope * 1000)
            res = np.array(res) - np.median(res)
            num["rhythm"][p] = np.abs(res).sum()
            den["rhythm"][p] = len(res)
        for n in ph:
            if len(n.core) * hop >= C.STABLE_MIN_S:
                x = n.core
                slow = _lowpass(x, hop)
                num["stability"][p] += np.std(slow) * 100 * n.ref.dur
                den["stability"][p] += n.ref.dur
            if len(n.core) * hop >= C.VIBRATO_MIN_S:
                rate, ext, share = _vibrato_note(n.core, hop)
                if ext < C.VIBRATO_PRESENT_CENTS or share < C.VIBRATO_PEAK_SHARE:
                    d = 2.0
                else:
                    lo, hi = C.VIBRATO_RATE_HZ
                    elo, ehi = C.VIBRATO_EXTENT_CENTS
                    d = max(0, lo - rate, rate - hi) / 1.0 + max(0, elo - ext, ext - ehi) / 30.0
                num["vibrato"][p] += 100 * np.exp(-d)
                den["vibrato"][p] += 1
    if ref.contour is not None and sung_pitch_n is not None:
        _contour_parts(ref, al, notes, sung_pitch_n, hop, offsets, num, den)
    return Parts(num, den, offsets, valid)


def _contour_parts(ref, al, notes, sung_n, hop, offsets, num, den):
    phrase_of = np.zeros(len(ref.notes), int)
    for p, (a, b) in enumerate(ref.phrases):
        phrase_of[a:b] = p
    starts = np.array([n.start for n in ref.notes])
    for k, rv in enumerate(ref.contour):
        t = k * hop
        if np.isnan(rv) or ref.in_free_span(t) or not al.is_aligned(t, t + hop):
            continue
        j = int(al.sung_time(t) / hop)
        if j >= len(sung_n) or np.isnan(sung_n[j]):
            continue
        p = phrase_of[max(0, np.searchsorted(starts, t, side="right") - 1)]
        d = abs(sung_n[j] - offsets[p] - rv) * 100
        num["contour"][p] += max(0.0, d - C.CONTOUR_TOLERANCE_CENTS)
        den["contour"][p] += 1


def scores_from_parts(parts: Parts, fixed_key: bool, key_shift: float,
                      idx: np.ndarray | None = None) -> dict[str, float | None]:
    """idx: phrase indices (with repeats) for bootstrap; None = all phrases."""
    P = len(parts.offsets)
    idx = np.arange(P) if idx is None else idx
    out: dict[str, float | None] = {}

    def raw(k):
        d = parts.den[k][idx].sum()
        return None if d <= 0 else parts.num[k][idx].sum() / d

    r = raw("intonation")
    out["intonation"] = None if r is None else curve(r, C.C50_INTONATION_CENTS)
    r = raw("rhythm")
    out["rhythm"] = None if r is None else curve(r, C.C50_RHYTHM_MS)
    r = raw("stability")
    out["stability"] = None if r is None else curve(r, C.C50_STABILITY_CENTS)
    r = raw("vibrato")
    out["vibrato"] = r                       # already 0-100 per note
    r = raw("contour")
    out["contour"] = None if r is None else curve(r, C.C50_CONTOUR_CENTS)

    # key: drift needs 2+ phrases to compare; with fewer it is unknown (never a free 100)
    v = np.flatnonzero(parts.offset_valid)
    sel = [i for i in idx if parts.offset_valid[i]]
    drift_key = None
    if len(v) >= 2 and sel:
        dev = np.abs(parts.offsets[sel] - parts.offsets[v[0]]) * 100
        drift_key = curve(float(np.percentile(dev, 90)), C.C50_DRIFT_CENTS)
    if fixed_key and len(v):
        start = key_shift + parts.offsets[v[0]]
        start_key = curve(abs((start + 6) % 12 - 6) * 100, C.C50_KEY_START_CENTS)   # octaves ignored
        out["key"] = start_key if drift_key is None else 0.5 * drift_key + 0.5 * start_key
    else:
        out["key"] = drift_key
    return out
