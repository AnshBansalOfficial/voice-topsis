#!/usr/bin/env bash
# Voice TOPSIS API. Binds 127.0.0.1 unless BIND_HOST is set deliberately.
cd "$(dirname "$0")"
exec .venv/bin/uvicorn app.main:app --host "${BIND_HOST:-127.0.0.1}" --port "${PORT:-8791}"
