import json
import os
from pathlib import Path

import pytest

from vt import config as C

# tests use the small CREPE model for speed; VT_PITCH_MODEL=full checks the real one
C.PITCH_MODEL = os.environ.get("VT_PITCH_MODEL", "tiny")

from vt.presets import DEFAULT_WEIGHTS  # noqa: E402
from vt.reference import load_song  # noqa: E402
from vt.score import score_entry  # noqa: E402
from vt.synth import Performance, render  # noqa: E402

SONG = Path(__file__).resolve().parents[1] / "songs" / "amazing_grace.json"


@pytest.fixture(scope="session")
def ref():
    return load_song(SONG)


@pytest.fixture(scope="session")
def run(ref):
    cache = {}

    def _run(perf: Performance = Performance(), fixed_key: bool = False):
        key = (repr(perf), fixed_key)
        if key not in cache:
            cache[key] = score_entry(render(ref, perf), ref, DEFAULT_WEIGHTS, fixed_key)
            json.dumps(cache[key].to_dict())   # what the API stores must serialise
        return cache[key]
    return _run
