"""SQLite store: songs, contests (+ weight change log), entries. Audio files on disk."""
from __future__ import annotations

import json
import os
import sqlite3
import threading
import time
from pathlib import Path

DATA = Path(os.environ.get("VT_DATA_DIR", Path(__file__).resolve().parents[1] / "data"))
DATA.mkdir(parents=True, exist_ok=True)
_lock = threading.Lock()
_conn = sqlite3.connect(DATA / "vt.db", check_same_thread=False)
_conn.row_factory = sqlite3.Row

_conn.executescript("""
CREATE TABLE IF NOT EXISTS songs(
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, source TEXT NOT NULL, ref_json TEXT NOT NULL,
  created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS contests(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, song_id INTEGER NOT NULL REFERENCES songs(id),
  preset TEXT NOT NULL, fixed_key INTEGER NOT NULL, drone_allowed INTEGER NOT NULL,
  weights_json TEXT NOT NULL, weights_version INTEGER NOT NULL DEFAULT 1,
  shortlist_n INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'draft', created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS weight_log(
  contest_id INTEGER NOT NULL, version INTEGER NOT NULL, weights_json TEXT NOT NULL,
  reason TEXT NOT NULL, at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS entries(
  id INTEGER PRIMARY KEY, contest_id INTEGER NOT NULL REFERENCES contests(id),
  singer TEXT NOT NULL, source TEXT NOT NULL, recorder_json TEXT, file TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued', error TEXT, result_json TEXT, created REAL NOT NULL);
""")
# columns added after the first release: add them to an existing database
for _t, _col, _def in (("contests", "description", "TEXT NOT NULL DEFAULT ''"),
                       ("contests", "rank_uploads", "INTEGER NOT NULL DEFAULT 1"),
                       ("entries", "stage", "TEXT")):
    if _col not in [r[1] for r in _conn.execute(f"PRAGMA table_info({_t})")]:
        _conn.execute(f"ALTER TABLE {_t} ADD COLUMN {_col} {_def}")
_conn.commit()


def q(sql: str, args: tuple = ()) -> list[dict]:
    with _lock:
        return [dict(r) for r in _conn.execute(sql, args).fetchall()]


def x(sql: str, args: tuple = ()) -> int:
    with _lock:
        cur = _conn.execute(sql, args)
        _conn.commit()
        return cur.lastrowid


def n(sql: str, args: tuple = ()) -> int:
    """Run a write and return how many rows it changed (for check-and-set updates)."""
    with _lock:
        cur = _conn.execute(sql, args)
        _conn.commit()
        return cur.rowcount


def now() -> float:
    return time.time()


def loads(s: str | None):
    return json.loads(s) if s else None
