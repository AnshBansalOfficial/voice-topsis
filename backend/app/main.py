"""Voice TOPSIS API. No login (PoC); binds 127.0.0.1 via run.sh unless BIND_HOST is set."""
from __future__ import annotations

import json
import math
import subprocess
import uuid
import tempfile
import traceback
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from vt.presets import DEFAULT_WEIGHTS, STYLES
from vt.ranking import leaderboard, rescore
from vt.reference import Note, Reference, from_midi, load_song, make_phrases
from vt.score import load_audio, score_entry

from . import db

app = FastAPI(title="Voice TOPSIS")
_pool = ThreadPoolExecutor(max_workers=1)   # one entry at a time: pitch tracking uses all cores
SONGS_DIR = Path(__file__).resolve().parents[1] / "songs"

MAX_UPLOAD_BYTES = 50 * 1024 * 1024        # a 1-minute song is a few MB even as WAV
# container formats ffprobe may report for an audio upload; anything else (playlists, concat
# lists, images…) is refused before ffmpeg touches it
AUDIO_FORMATS = {"wav", "mp3", "ogg", "flac", "mov", "mp4", "m4a", "3gp", "matroska", "webm", "aac",
                 "aiff", "caf", "amr", "opus"}

CRITERIA = {
    "intonation": "Intonation", "key": "Key", "rhythm": "Rhythm", "stability": "Note stability",
    "vibrato": "Vibrato", "contour": "Melody shape",
}


# ---------- helpers ----------

def _ref_to_json(ref: Reference) -> str:
    return json.dumps({"title": ref.title, "notes": [[n.start, n.end, n.midi] for n in ref.notes],
                       "free_spans": ref.free_spans})


def _ref_from_row(row: dict) -> Reference:
    d = json.loads(row["ref_json"])
    notes = [Note(a, b, m) for a, b, m in d["notes"]]
    ref = Reference(d["title"], notes, make_phrases(notes))
    ref.free_spans = [tuple(x) for x in d.get("free_spans", [])]
    return ref


def _contest(cid: int) -> dict:
    rows = db.q("SELECT * FROM contests WHERE id=?", (cid,))
    if not rows:
        raise HTTPException(404, "contest not found")
    c = rows[0]
    c.pop("weights_json"); c.pop("weights_version")
    c["weights"] = _weights()                 # one global set for every contest
    c["song_title"] = db.q("SELECT title FROM songs WHERE id=?", (c["song_id"],))[0]["title"]
    return c


def _weights() -> dict[str, float]:
    rows = db.q("SELECT value FROM settings WHERE key='weights'")
    return json.loads(rows[0]["value"]) if rows else dict(DEFAULT_WEIGHTS)


def _check_weights(w: dict[str, float]) -> None:
    if set(w) != set(DEFAULT_WEIGHTS):
        raise HTTPException(400, f"weights must cover exactly: {sorted(DEFAULT_WEIGHTS)}")
    if any(not math.isfinite(v) or v < 0 for v in w.values()) or sum(w.values()) <= 0:
        raise HTTPException(400, "weights must be finite, not negative, and not all zero")


def _score_job(eid: int) -> None:
    # claim the entry: a no-op if it was deleted or claimed while waiting in the queue
    if not db.n("UPDATE entries SET state='scoring', stage='load', error=NULL WHERE id=? AND state='queued'", (eid,)):
        return
    try:
        e = db.q("SELECT * FROM entries WHERE id=?", (eid,))[0]
        c = _contest(e["contest_id"])
        ref = _ref_from_row(db.q("SELECT * FROM songs WHERE id=?", (c["song_id"],))[0])
        res = score_entry(load_audio(e["file"]), ref, c["weights"], bool(c["fixed_key"]), seed=eid,
                          progress=lambda st: db.x("UPDATE entries SET stage=? WHERE id=?", (st, eid)))
        db.x("UPDATE entries SET state='scored', stage=NULL, result_json=? WHERE id=?",
             (json.dumps(res.to_dict()), eid))
    except Exception as ex:  # a failed entry is visible, never silently dropped
        db.x("UPDATE entries SET state='failed', stage=NULL, error=? WHERE id=?",
             (f"{type(ex).__name__}: {ex}", eid))
        traceback.print_exc()


def _seed_songs() -> None:
    have = {r["source"] for r in db.q("SELECT source FROM songs")}
    for p in sorted(SONGS_DIR.glob("*.json")):
        if f"file:{p.name}" in have:
            continue
        ref = load_song(p)
        db.x("INSERT INTO songs(title, source, ref_json, created) VALUES(?,?,?,?)",
             (ref.title, f"file:{p.name}", _ref_to_json(ref), db.now()))


_seed_songs()
for _row in db.q("SELECT id FROM entries WHERE state IN ('queued','scoring')"):  # resume after restart
    _pool.submit(_score_job, _row["id"])


# ---------- config ----------

@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/config")
def config():
    return {"styles": STYLES, "criteria": CRITERIA, "weights": _weights()}


# ---------- global scoring weights ----------

class WeightsIn(BaseModel):
    weights: dict[str, float]
    reason: str


@app.get("/api/weights")
def get_weights():
    return {"weights": _weights(), "log": db.q(
        "SELECT version, weights_json, reason, at FROM weight_log WHERE contest_id=0 ORDER BY version DESC")}


@app.put("/api/weights")
def set_weights(body: WeightsIn):
    """Changes every contest's ranking, so a reason is required and every change is logged."""
    _check_weights(body.weights)
    if not body.reason.strip():
        raise HTTPException(400, "give a reason for changing the weights")
    v = (db.q("SELECT MAX(version) v FROM weight_log WHERE contest_id=0")[0]["v"] or 0) + 1
    db.x("INSERT INTO settings(key, value) VALUES('weights', ?) "
         "ON CONFLICT(key) DO UPDATE SET value=excluded.value", (json.dumps(body.weights),))
    db.x("INSERT INTO weight_log VALUES(0,?,?,?,?)", (v, json.dumps(body.weights), body.reason.strip(), db.now()))
    return get_weights()


# ---------- songs ----------

@app.get("/api/songs")
def songs():
    return [{"id": r["id"], "title": r["title"], "source": r["source"]}
            for r in db.q("SELECT id, title, source FROM songs ORDER BY id")]


@app.get("/api/songs/{sid}")
def song(sid: int):
    rows = db.q("SELECT * FROM songs WHERE id=?", (sid,))
    if not rows:
        raise HTTPException(404, "song not found")
    ref = _ref_from_row(rows[0])
    return {"id": sid, "title": ref.title, "source": rows[0]["source"], "duration": ref.duration,
            "notes": [{"start": n.start, "end": n.end, "midi": n.midi} for n in ref.notes],
            "phrases": ref.phrases, "free_spans": ref.free_spans}


@app.post("/api/songs/midi")
def song_from_midi(title: str = Form(...), file: UploadFile = File(...), track: int = Form(0)):
    data = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "file is too large")
    with tempfile.NamedTemporaryFile(suffix=".mid") as tmp:
        tmp.write(data)
        tmp.flush()
        try:
            ref = from_midi(tmp.name, title, track)
        except Exception as ex:
            raise HTTPException(400, f"could not read MIDI: {ex}")
    sid = db.x("INSERT INTO songs(title, source, ref_json, created) VALUES(?,?,?,?)",
               (title, f"midi:{file.filename}", _ref_to_json(ref), db.now()))
    return song(sid)


# ---------- contests ----------

class ContestIn(BaseModel):
    name: str
    description: str = ""
    rank_uploads: bool = True
    song_id: int
    preset: str
    fixed_key: bool = False
    drone_allowed: bool = False
    shortlist_n: int = Field(10, ge=1)


@app.post("/api/contests")
def create_contest(c: ContestIn):
    if c.preset not in STYLES:
        raise HTTPException(400, f"unknown preset {c.preset}")
    if not db.q("SELECT id FROM songs WHERE id=?", (c.song_id,)):
        raise HTTPException(400, "song not found")
    w = _weights()
    cid = db.x("""INSERT INTO contests(name, description, song_id, preset, fixed_key, drone_allowed,
                  rank_uploads, weights_json, shortlist_n, created) VALUES(?,?,?,?,?,?,?,?,?,?)""",
               (c.name, c.description, c.song_id, c.preset, int(c.fixed_key), int(c.drone_allowed),
                int(c.rank_uploads), json.dumps(w), c.shortlist_n, db.now()))
    return _contest(cid)


@app.get("/api/contests")
def contests():
    out = []
    for r in db.q("SELECT id FROM contests ORDER BY id DESC"):
        c = _contest(r["id"])
        n = db.q("""SELECT COUNT(*) n, SUM(state IN ('queued','scoring')) busy, MAX(created) last
                    FROM entries WHERE contest_id=?""", (r["id"],))[0]
        c["entries"], c["scoring"], c["last_entry"] = n["n"], n["busy"] or 0, n["last"]
        out.append(c)
    return out


@app.get("/api/contests/{cid}")
def contest(cid: int):
    c = _contest(cid)
    return c


class SettingsIn(BaseModel):
    name: str | None = None
    description: str | None = None
    shortlist_n: int | None = Field(None, ge=1)
    rank_uploads: bool | None = None


@app.patch("/api/contests/{cid}")
def edit_contest(cid: int, body: SettingsIn):
    """Contest details: name, description, shortlist size, whether uploads are ranked."""
    _contest(cid)
    for k, v in body.model_dump(exclude_none=True).items():
        db.x(f"UPDATE contests SET {k}=? WHERE id=?", (int(v) if isinstance(v, bool) else v, cid))
    return contest(cid)


@app.post("/api/contests/{cid}/status/{status}")
def set_status(cid: int, status: str):
    if status not in ("draft", "open", "closed"):
        raise HTTPException(400, "status must be draft, open or closed")
    _contest(cid)
    db.x("UPDATE contests SET status=? WHERE id=?", (status, cid))
    return _contest(cid)


# ---------- entries ----------

def _to_wav(src: Path, dst: Path, max_s: float) -> str | None:
    """Convert an upload to 16 kHz mono PCM WAV (one format for scoring). Returns an error or None."""
    probe = subprocess.run(["ffprobe", "-v", "error", "-protocol_whitelist", "file", "-show_entries",
                            "format=format_name", "-of", "csv=p=0", str(src)], capture_output=True, text=True)
    if probe.returncode != 0 or not set(probe.stdout.strip().split(",")) & AUDIO_FORMATS:
        return "not an audio file we can read"
    conv = subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-protocol_whitelist", "file",
                           "-y", "-i", str(src), "-t", f"{max_s:.0f}", "-vn", "-ac", "1", "-ar", "16000",
                           "-c:a", "pcm_s16le", str(dst)], capture_output=True, text=True)
    return None if conv.returncode == 0 else "could not read audio: " + conv.stderr.strip()[-300:]


@app.post("/api/contests/{cid}/entries")
def add_entry(cid: int, singer: str = Form(...), source: str = Form("upload"),
              recorder: str = Form(""), file: UploadFile = File(...)):
    # plain def: FastAPI runs it in a worker thread, so a slow ffmpeg doesn't block other requests
    c = _contest(cid)
    if c["status"] != "open":
        raise HTTPException(409, "contest is not open for entries")
    if source not in ("recorder", "upload"):
        raise HTTPException(400, "source must be recorder or upload")
    if not singer.strip():
        raise HTTPException(400, "singer name is required")
    try:
        rec = json.loads(recorder) if recorder else None
    except json.JSONDecodeError:
        raise HTTPException(400, "recorder settings must be JSON")
    folder = db.DATA / "contests" / str(cid)
    folder.mkdir(parents=True, exist_ok=True)
    tmp = uuid.uuid4().hex
    raw, wav = folder / f"tmp-{tmp}.orig", folder / f"tmp-{tmp}.wav"
    try:
        size = 0
        with raw.open("wb") as f:
            while chunk := file.file.read(1 << 20):
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    raise HTTPException(413, "file is too large (50 MB at most)")
                f.write(chunk)
        song = _ref_from_row(db.q("SELECT * FROM songs WHERE id=?", (c["song_id"],))[0])
        err = _to_wav(raw, wav, max_s=song.duration * 2 + 30)   # cap: twice the song plus a margin
        if err:
            raise HTTPException(400, err)
        eid = db.x("INSERT INTO entries(contest_id, singer, source, recorder_json, file, created) "
                   "VALUES(?,?,?,?,?,?)", (cid, singer.strip(), source, json.dumps(rec) if rec else None, "", db.now()))
        final = folder / f"{eid}.wav"
        wav.rename(final)
        db.x("UPDATE entries SET file=? WHERE id=?", (str(final), eid))
    finally:                            # only the converted WAV is kept: one copy of the voice
        raw.unlink(missing_ok=True)
        wav.unlink(missing_ok=True)
    _pool.submit(_score_job, eid)
    return {"id": eid, "state": "queued"}


def _entry_row(e: dict) -> dict:
    return {"id": e["id"], "contest_id": e["contest_id"], "singer": e["singer"], "source": e["source"],
            "state": e["state"], "stage": e["stage"],
            "error": e["error"], "result": db.loads(e["result_json"]),
            "recorder": db.loads(e["recorder_json"]), "created": e["created"]}


@app.get("/api/contests/{cid}/leaderboard")
def board(cid: int):
    c = _contest(cid)
    # pitch lines are heavy: dropped in SQL, served only by the entry endpoint
    rows = [_entry_row(e) for e in db.q(
        "SELECT *, json_remove(result_json, '$.pitch_line') AS result_json FROM entries WHERE contest_id=?", (cid,))]
    failed = [r for r in rows if r["state"] == "failed"]
    lb = leaderboard([r for r in rows if r["state"] != "failed"], c["weights"], c["shortlist_n"],
                     bool(c["rank_uploads"]))
    return {"contest": c, **lb, "failed": failed}


@app.get("/api/entries/{eid}")
def entry(eid: int):
    rows = db.q("SELECT * FROM entries WHERE id=?", (eid,))
    if not rows:
        raise HTTPException(404, "entry not found")
    row = _entry_row(rows[0])
    if row["result"]:   # same score as the leaderboard: current weights + coverage
        row["result"] = rescore(row["result"], _contest(row["contest_id"])["weights"])
    return row


@app.post("/api/entries/{eid}/rescore")
def rescore_entry(eid: int):
    if not db.n("UPDATE entries SET state='queued', error=NULL, stage=NULL "
                "WHERE id=? AND state IN ('scored','failed') AND file != ''", (eid,)):
        _entry_exists(eid)
        raise HTTPException(409, "entry is already being scored")
    _pool.submit(_score_job, eid)
    return {"id": eid, "state": "queued"}


@app.delete("/api/entries/{eid}")
def delete_entry(eid: int):
    """Admin: remove an entry and its audio."""
    cid = _entry_exists(eid)
    if not db.n("DELETE FROM entries WHERE id=? AND state != 'scoring'", (eid,)):
        raise HTTPException(409, "entry is being scored; try again in a few seconds")
    for f in (db.DATA / "contests" / str(cid)).glob(f"{eid}.*"):
        f.unlink()
    return {"deleted": eid}


@app.get("/api/entries/{eid}/audio")
def entry_audio(eid: int):
    cid = _entry_exists(eid)
    path = db.DATA / "contests" / str(cid) / f"{eid}.wav"     # only ever the converted WAV
    if not path.exists():
        raise HTTPException(404, "audio not found")
    return FileResponse(path, media_type="audio/wav")


def _entry_exists(eid: int) -> int:
    rows = db.q("SELECT contest_id FROM entries WHERE id=?", (eid,))
    if not rows:
        raise HTTPException(404, "entry not found")
    return rows[0]["contest_id"]
