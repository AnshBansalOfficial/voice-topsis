# Voice TOPSIS: TOPSIS Analysis of Vocals

## 1. Overview

<p align="center">
  <img src="docs/images/input-output.png" width="90%" alt="Input: an audio file. Output: 5 criterion scores with their weights, then a TOPSIS ranking">
</p>

Give it an audio file of someone singing a song, and it scores the singing on 5 vocal criteria, each from 0 to 100.
**TOPSIS** combines the weighted scores into one score and ranks the singers.

## 2. Description

- **Vocal analysis:**
  - The pitch is tracked every 10 ms (CREPE).
  - The singer's key is found, so any key works.
  - The singing is lined up with the reference melody (DTW), so a faster or slower pace works.
  - Every note is measured.
- **Vocal criteria**, each 0 to 100:
  - **Intonation:** notes in tune.
  - **Key stability:** no drifting flat or sharp.
  - **Rhythm:** no rushing or dragging.
  - **Steady notes:** long notes held without wobble.
  - **Vibrato:** natural, controlled.
- **TOPSIS** (a multi-criteria decision method): the weighted criteria are combined into one score. The weights are global (the same for every contest) and set by the admin. It measures closeness to the ideal singer (100 on every criterion) versus the worst (0 on every criterion).
  - The ideal is fixed, so each recording is scored on its own and new entries never reorder the others.
  - A likely score range comes from re-scoring random mixes of the song's phrases.

## 3. Methodology

<img src="docs/images/architecture.png" width="100%" alt="Methodology: a vocal recording is checked, analysed into vocal criteria, and ranked with TOPSIS">

## 4. Screenshots of the interface

<img src="docs/images/screens.png" width="100%" alt="Pick a contest, live analysis, result with voice profile, admin view">

## 5. Run locally

Needs Python 3.12, Node 20+ and `ffmpeg`.

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install --index-url https://download.pytorch.org/whl/cpu torch==2.11.0 torchaudio==2.11.0
.venv/bin/pip install -r requirements.txt
./run.sh                    # API on http://127.0.0.1:8791

cd frontend
npm install && npm run dev  # app on http://127.0.0.1:5175
```

Tests: `cd backend && .venv/bin/python -m pytest -q` (synthetic singers, about 1.5 min).

## 6. Code map

| Path | What's there |
|---|---|
| `backend/vt/` | The analysis: `pitch` → `align` → `notes` → `criteria` → `topsis`. `config.py` holds every threshold. |
| `backend/app/` | FastAPI server and SQLite store |
| `backend/songs/` | Reference melodies (public domain) |
| `frontend/src/` | React app: `singer/` and `admin/` views |
