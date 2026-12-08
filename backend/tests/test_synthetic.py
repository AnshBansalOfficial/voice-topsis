"""Inject a known mistake into a synthetic performance and check each criterion catches
exactly that mistake and nothing else."""
import numpy as np

from vt.synth import Performance
from vt.topsis import closeness

WRONG = {3: 100, 8: -100, 15: 100, 22: -100, 27: 100}


def c(r, k):
    return r.criteria[k]


def test_perfect(run):
    r = run()
    assert r.status == "ranked", r.reasons
    assert c(r, "intonation") >= 90 and c(r, "key") >= 90 and c(r, "rhythm") >= 85
    assert r.coverage >= 0.9 and not r.flags


def test_free_key_any_key_no_penalty(run):
    p, r = run(), run(Performance(key_shift=3.3))
    assert abs(c(r, "intonation") - c(p, "intonation")) <= 5
    assert c(r, "key") >= 85


def test_fixed_key_wrong_key_penalised(run):
    p, r = run(fixed_key=True), run(Performance(key_shift=2.0), fixed_key=True)
    assert c(r, "key") <= c(p, "key") - 30
    assert abs(c(r, "intonation") - c(p, "intonation")) <= 5


def test_fixed_key_octave_lower_is_fine(run):
    r = run(Performance(key_shift=-12.0), fixed_key=True)
    assert c(r, "key") >= 85


def test_wrong_notes_hit_intonation_only(run):
    p, r = run(), run(Performance(note_cents=WRONG))
    assert c(r, "intonation") <= c(p, "intonation") - 15
    assert abs(c(r, "rhythm") - c(p, "rhythm")) <= 10


def test_drift_hits_key_not_intonation(run):
    p, r = run(), run(Performance(drift_cents=-90))
    assert c(r, "key") <= c(p, "key") - 20
    assert c(r, "intonation") >= c(p, "intonation") - 12


def test_uniform_tempo_change_is_fine(run):
    p, r = run(), run(Performance(tempo=0.85))
    assert abs(c(r, "rhythm") - c(p, "rhythm")) <= 8
    assert not any("tempo" in f for f in r.flags)


def test_too_fast_is_flagged(run):
    r = run(Performance(tempo=0.6))
    assert any("tempo" in f for f in r.flags)


def test_rushing_dragging_hits_rhythm_only(run):
    p, r = run(), run(Performance(timing_jitter_ms=120, seed=3))
    assert c(r, "rhythm") <= c(p, "rhythm") - 20
    assert abs(c(r, "intonation") - c(p, "intonation")) <= 8


def test_vibrato_is_not_instability(run):
    p, r = run(), run(Performance(vibrato_hz=5.5, vibrato_cents=60))
    assert abs(c(r, "stability") - c(p, "stability")) <= 10
    assert abs(c(r, "intonation") - c(p, "intonation")) <= 8
    assert c(r, "vibrato") >= 70 and c(p, "vibrato") <= 40


def test_wobbly_holds_hit_stability(run):
    p, r = run(), run(Performance(wobble_cents=60, seed=5))
    assert c(r, "stability") <= c(p, "stability") - 20


def test_skipped_line_lowers_coverage_not_intonation(run):
    p, r = run(), run(Performance(skip_notes=(17, 26)))
    assert r.coverage <= 0.85
    assert any("sang only" in f for f in r.flags)
    assert r.score <= p.score - 0.1          # skipping lowers the score, not just a flag
    assert c(r, "intonation") >= c(p, "intonation") - 10


def test_ranking_order(run):
    a = run().score
    b = run(Performance(note_cents={3: 60, 15: -60})).score
    d = run(Performance(note_cents=WRONG, drift_cents=-60, timing_jitter_ms=100, seed=2)).score
    assert a > b > d


def test_silence_rejected(ref):
    from vt.presets import DEFAULT_WEIGHTS
    from vt.score import score_entry
    y = (np.random.default_rng(0).normal(0, 0.003, 16000 * 20)).astype(np.float32)
    r = score_entry(y, ref, DEFAULT_WEIGHTS, False)
    assert r.status == "rejected"


def test_topsis_fixed_ideal():
    w = {"a": 1, "b": 1}
    assert closeness({"a": 100, "b": 100}, w) == 1.0
    assert closeness({"a": 0, "b": 0}, w) == 0.0
    # documented behaviour: balanced beats uneven at the same average
    assert closeness({"a": 75, "b": 75}, w) > closeness({"a": 100, "b": 50}, w)
