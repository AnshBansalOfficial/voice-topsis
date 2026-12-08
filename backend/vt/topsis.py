"""TOPSIS with a fixed ideal (100) and anti-ideal (0) on every criterion.

No vector normalisation: an entry's score depends only on its own criteria and the contest
weights, so each entry is scored alone and scores don't move as entries arrive.
"""
from __future__ import annotations

import numpy as np


def closeness(scores: dict[str, float], weights: dict[str, float]) -> float:
    """0..1; criteria missing from `scores` are an error (the set is fixed per contest)."""
    keys = [k for k, w in weights.items() if w > 0]
    w = np.array([weights[k] for k in keys], float)
    w = w / w.sum()
    x = np.array([scores[k] for k in keys], float) / 100.0
    v = w * x
    d_pos = np.sqrt(np.sum((w - v) ** 2))
    d_neg = np.sqrt(np.sum(v ** 2))
    return float(d_neg / (d_pos + d_neg)) if d_pos + d_neg > 0 else 0.0


def weighted_sum(scores: dict[str, float], weights: dict[str, float]) -> float:
    """Shown alongside TOPSIS in validation (weight-sensitivity check)."""
    keys = [k for k, w in weights.items() if w > 0]
    w = np.array([weights[k] for k in keys], float)
    return float(np.dot(w / w.sum(), [scores[k] / 100.0 for k in keys]))


def coverage_factor(coverage: float, full: float) -> float:
    """Skipping part of the song lowers the score in proportion (applied after TOPSIS)."""
    return min(1.0, max(0.0, coverage) / full)
