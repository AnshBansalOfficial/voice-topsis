"""Leaderboard from stored entry results.

Ranked = scored by the pipeline as "ranked". Uploads are ranked only when the contest allows
it (rank_uploads); otherwise they are listed unranked. Shortlist = top N + borderline band: entries whose
confidence range crosses the cut-off score.
"""
from __future__ import annotations

from . import config as C
from .topsis import closeness, coverage_factor


def rescore(result: dict, weights: dict[str, float]) -> dict:
    """Recompute the TOPSIS score with the contest's current weights; the confidence range
    keeps its width around the new score (approximation; a full rescore re-runs bootstrap)."""
    r = dict(result)
    if not r.get("criteria") or any(k not in r["criteria"] for k in weights):
        return r
    s = closeness(r["criteria"], weights) * coverage_factor(r.get("coverage", 1.0), C.COVERAGE_FULL)
    lo_w, hi_w = r["score"] - r["score_low"], r["score_high"] - r["score"]
    r["score"], r["score_low"], r["score_high"] = round(s, 4), round(s - lo_w, 4), round(s + hi_w, 4)
    return r


def leaderboard(entries: list[dict], weights: dict[str, float], shortlist_n: int,
                rank_uploads: bool = False) -> dict:
    """entries: [{id, singer, source, status, result}] -> grouped, ranked view."""
    ranked, groups = [], {"review": [], "below_bar": [], "rejected": [], "uploaded": [], "pending": []}
    for e in entries:
        res = e.get("result")
        if not res:
            groups["pending"].append(e)
            continue
        res = rescore(res, weights)
        row = {**e, "result": res}
        st = res["status"]
        if st != "ranked":
            groups[st].append(row)
        elif e["source"] != "recorder" and not rank_uploads:
            groups["uploaded"].append(row)
        else:
            ranked.append(row)
    ranked.sort(key=lambda r: -r["result"]["score"])
    cutoff = ranked[shortlist_n - 1]["result"]["score"] if len(ranked) >= shortlist_n else None
    for i, r in enumerate(ranked):
        r["rank"] = i + 1
        lo, hi = r["result"]["score_low"], r["result"]["score_high"]
        if cutoff is None:
            r["shortlist"], r["borderline"] = True, False
        else:
            r["borderline"] = lo <= cutoff <= hi
            r["shortlist"] = i < shortlist_n or r["borderline"]
    return {"cutoff": cutoff, "ranked": ranked, **groups}
