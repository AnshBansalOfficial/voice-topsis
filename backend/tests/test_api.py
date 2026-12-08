"""API plumbing: song -> contest -> entries -> leaderboard, with synthetic singers."""
import io
import os
import tempfile
import time

import numpy as np
import soundfile as sf

import atexit
import shutil

os.environ["VT_DATA_DIR"] = tempfile.mkdtemp(prefix="vt-test-")
atexit.register(shutil.rmtree, os.environ["VT_DATA_DIR"], True)

from fastapi.testclient import TestClient  # noqa: E402

from app import db as app_db  # noqa: E402
from app.main import app  # noqa: E402
from vt.synth import Performance, render  # noqa: E402


def wav(y):
    b = io.BytesIO()
    sf.write(b, y, 16000, format="WAV")
    return b.getvalue()


def test_contest_flow(ref):
    c = TestClient(app)
    songs = c.get("/api/songs").json()
    assert songs and "Amazing Grace" in songs[0]["title"]
    ct = c.post("/api/contests", json={"name": "t", "song_id": songs[0]["id"], "preset": "western_pop",
                                       "shortlist_n": 1, "rank_uploads": False, "description": "d"}).json()
    assert ct["description"] == "d" and ct["rank_uploads"] == 0
    cid = ct["id"]
    c.post(f"/api/contests/{cid}/status/open")
    assert c.post(f"/api/contests/{cid}/entries", data={"singer": "x"},
                  files={"file": ("a.m3u", b"#EXTM3U\nfile:///etc/passwd\n", "audio/x-mpegurl")}).status_code == 400
    assert c.post(f"/api/contests/{cid}/entries", data={"singer": "x", "recorder": "not json"},
                  files={"file": ("a.wav", wav(render(ref, Performance())), "audio/wav")}).status_code == 400
    good = render(ref, Performance())
    bad = render(ref, Performance(note_cents={3: 100, 8: -100, 15: 100, 22: -100}, drift_cents=-60))
    for name, y, src in [("good", good, "recorder"), ("bad", bad, "recorder"), ("upl", good, "upload")]:
        r = c.post(f"/api/contests/{cid}/entries", data={"singer": name, "source": src},
                   files={"file": (f"{name}.wav", wav(y), "audio/wav")})
        assert r.status_code == 200, r.text
    for _ in range(240):
        lb = c.get(f"/api/contests/{cid}/leaderboard").json()
        if not lb["pending"] and not any(e["state"] in ("queued", "scoring") for e in lb["ranked"]):
            break
        time.sleep(0.5)
    assert not lb["failed"], lb["failed"]
    assert [e["singer"] for e in lb["ranked"]] == ["good", "bad"]
    assert lb["ranked"][0]["shortlist"] and [e["singer"] for e in lb["uploaded"]] == ["upl"]
    assert all(e["stage"] is None for e in lb["ranked"])          # stage cleared once scored
    # the admin can let uploads be ranked
    assert c.patch(f"/api/contests/{cid}", json={"rank_uploads": True}).json()["rank_uploads"] == 1
    lb2 = c.get(f"/api/contests/{cid}/leaderboard").json()
    assert "upl" in [e["singer"] for e in lb2["ranked"]] and not lb2["uploaded"]
    # global weights: every change needs a reason and is logged; unknown criteria refused
    w = c.get("/api/weights").json()["weights"]
    assert ct["weights"] == w
    assert c.put("/api/weights", json={"weights": w, "reason": " "}).status_code == 400
    assert c.put("/api/weights", json={"weights": {**w, "tone": 1}, "reason": "x"}).status_code == 400
    assert c.put("/api/weights", json={"weights": {**w, "rhythm": 30}, "reason": "test"}).status_code == 200
    assert c.get(f"/api/contests/{cid}").json()["weights"]["rhythm"] == 30
    assert len(c.get("/api/weights").json()["log"]) == 1
    e = c.get(f"/api/entries/{lb['ranked'][0]['id']}").json()
    assert e["result"]["pitch_line"]["notes"]
    # admin delete: row and audio files gone
    bad_id = lb["ranked"][1]["id"]
    assert c.delete(f"/api/entries/{bad_id}").status_code == 200
    assert c.get(f"/api/entries/{bad_id}").status_code == 404
    assert c.get(f"/api/entries/{bad_id}/audio").status_code == 404
    assert not list((app_db.DATA / "contests" / str(cid)).glob(f"{bad_id}.*"))
