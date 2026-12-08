"""Score one entry: audio -> checks -> pitch -> key + alignment -> notes -> criteria -> TOPSIS.

Each entry is scored alone (no dependence on other entries), so it can run in a job queue.
"""
from __future__ import annotations

from collections.abc import Callable
from dataclasses import asdict, dataclass, field

import numpy as np

from . import config as C
from .align import align
from .criteria import build_parts, scores_from_parts
from .notes import extract
from .pitch import PitchTrack, track
from .reference import Reference
from .topsis import closeness, coverage_factor, weighted_sum


@dataclass
class EntryResult:
    status: str                          # ranked | below_bar | review | rejected
    reasons: list[str]
    criteria: dict[str, float]           # 0-100 per active criterion
    score: float                         # TOPSIS closeness 0..1
    score_low: float
    score_high: float
    weighted_sum: float
    key_shift: float
    tempo: float
    coverage: float
    align_confidence: float
    checks: dict[str, float]
    flags: list[str] = field(default_factory=list)
    pitch_line: dict | None = None       # for the judges' pitch-over-reference view

    def to_dict(self) -> dict:
        """JSON-safe: numpy scalars become plain Python values."""
        def plain(v):
            if isinstance(v, dict):
                return {k: plain(x) for k, x in v.items()}
            if isinstance(v, (list, tuple)):
                return [plain(x) for x in v]
            return v.item() if isinstance(v, np.generic) else v
        return plain(asdict(self))


def load_audio(path: str) -> np.ndarray:
    import librosa
    y, _ = librosa.load(path, sr=C.SR, mono=True)
    return y.astype(np.float32)


def instant_checks(y: np.ndarray, pt: PitchTrack) -> tuple[dict[str, float | None], list[str]]:
    dur = len(y) / C.SR
    voiced = ~np.isnan(pt.midi)
    hop = int(C.HOP_S * C.SR)
    n = min(len(pt.midi), len(y) // hop)
    frames = y[: n * hop].reshape(n, hop)
    rms = np.sqrt((frames ** 2).mean(1) + 1e-12)
    v = voiced[:n]
    # SNR needs some unvoiced frames (0.2 s) to measure the noise floor; with fewer (a drone, a
    # tightly trimmed upload) it is unknown and the noise check is skipped, never failed
    snr = (float(20 * np.log10(np.median(rms[v]) / (np.median(rms[~v]) + 1e-9)))
           if v.any() and (~v).sum() >= 20 else None)
    checks = {"duration_s": dur, "voiced_share": float(v.mean()) if n else 0.0,
              "clipped_share": float((np.abs(y) > 0.99).mean()), "snr_db": snr}
    fails = []
    if dur < C.MIN_DURATION_S:
        fails.append("too short")
    if checks["voiced_share"] < C.MIN_VOICED_SHARE_TOTAL:
        fails.append("mostly silent / not sung")
    if checks["clipped_share"] > C.MAX_CLIPPED_SHARE:
        fails.append("clipping (too loud)")
    if snr is not None and snr < C.MIN_SNR_DB:
        fails.append("too noisy")
    return checks, fails


def _rms(y: np.ndarray, n: int) -> np.ndarray:
    hop = int(C.HOP_S * C.SR)
    m = min(n, len(y) // hop)
    r = np.sqrt((y[: m * hop].reshape(m, hop) ** 2).mean(1))
    return np.pad(r, (0, n - m))


def score_entry(y: np.ndarray, ref: Reference, weights: dict[str, float], fixed_key: bool,
                pitch: PitchTrack | None = None, seed: int = 0,
                progress: Callable[[str], None] = lambda stage: None) -> EntryResult:
    """progress(stage) is called as each step starts: pitch, checks, align, notes, score."""
    progress("pitch")
    pt = pitch or track(y)
    progress("checks")
    checks, fails = instant_checks(y, pt)
    if fails:
        return EntryResult("rejected", fails, {}, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, checks)
    progress("align")
    al = align(pt, ref)
    progress("notes")
    notes = extract(pt, _rms(y, len(pt.midi)), ref, al)
    parts = build_parts(notes, ref, al, pt.hop, pt.midi - al.shift)
    progress("score")
    raw = scores_from_parts(parts, fixed_key, al.shift)

    flags = []
    if C.GATE_MIN_COVERAGE <= al.coverage < C.FLAG_COVERAGE:
        flags.append(f"sang only {al.coverage:.0%} of the section")
    if not (C.TEMPO_RANGE[0] <= al.tempo <= C.TEMPO_RANGE[1]):
        flags.append(f"tempo {al.tempo:.2f}x outside allowed range")
    crit = {}
    for k in weights:
        v = raw.get(k)
        if v is None:
            flags.append(f"{k}: not measurable for this entry (scored 0)")
            v = 0.0
        crit[k] = round(float(v), 1)
    cf = coverage_factor(al.coverage, C.COVERAGE_FULL)
    s = closeness(crit, weights) * cf

    # confidence: resample phrases jointly, recompute the final score
    rng = np.random.default_rng(seed)
    P = len(ref.phrases)
    boots = []
    for _ in range(C.BOOTSTRAP_N):
        r = scores_from_parts(parts, fixed_key, al.shift, rng.integers(0, P, P))
        boots.append(cf * closeness({k: (r.get(k) if r.get(k) is not None else crit[k]) for k in weights}, weights))
    lo, hi = np.percentile(boots, [5, 95])
    lo -= C.BAND_ALIGN_PENALTY * (1 - al.confidence)

    reasons, status = [], "ranked"
    if al.confidence < C.REVIEW_MIN_ALIGN_CONF:
        status, reasons = "review", [f"low alignment confidence {al.confidence:.2f}"]
    elif al.coverage < C.GATE_MIN_COVERAGE:
        status, reasons = "below_bar", [f"sang only {al.coverage:.0%} of the section"]
    elif crit.get("intonation", 100) < C.GATE_MIN_INTONATION:
        status, reasons = "below_bar", ["intonation below the minimum bar"]

    phrase_of = {i: p for p, (a, b) in enumerate(ref.phrases) for i in range(a, b)}

    def err(n):   # the note's error as intonation scores it: against its phrase's key
        if not n.scored or not parts.offset_valid[phrase_of[n.idx]]:
            return None
        return round((n.core_midi - n.ref.midi - parts.offsets[phrase_of[n.idx]]) * 100)

    line = {"hop": pt.hop, "midi_minus_key": [None if np.isnan(x) else round(float(x), 2)
                                              for x in (pt.midi - al.shift)],
            "notes": [{"t0": round(n.t0, 3), "t1": round(n.t1, 3), "ref_midi": n.ref.midi,
                       "sung_midi": None if not n.sung else round(n.core_midi, 2),
                       "err_cents": err(n), "scored": n.scored} for n in notes]}
    return EntryResult(status, reasons, crit, round(s, 4), round(float(lo), 4), round(float(hi), 4),
                       round(weighted_sum(crit, weights) * cf, 4), round(al.shift, 2), round(al.tempo, 3),
                       round(al.coverage, 3), round(al.confidence, 3), checks, flags, line)
