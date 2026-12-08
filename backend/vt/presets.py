"""Singing styles (a contest label) and the scoring weights, which are global: every contest
and every entry is scored with the same weights."""
STYLES: dict[str, str] = {
    "western_pop": "Western pop", "western_classical": "Western classical",
    "indian_film": "Indian film", "indian_classical": "Indian classical",
}

DEFAULT_WEIGHTS: dict[str, float] = {"intonation": 45, "key": 15, "rhythm": 20, "stability": 10, "vibrato": 10}
