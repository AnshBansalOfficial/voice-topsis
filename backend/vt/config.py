"""All tunable constants in one place."""

SR = 16000                 # pitch tracker input rate (CREPE is trained at 16 kHz)
HOP_S = 0.01               # pitch frame step: 10 ms
ALIGN_HOP_S = 0.03         # coarser frames for DTW: keeps a 90 s section ~3000 frames
PITCH_FMIN, PITCH_FMAX = 65.0, 1100.0   # C2..C6: covers bass to soprano
PITCH_MODEL = "tiny"       # torchcrepe model size: "tiny" for CPU, "full" for GPU
VOICED_MIN_PERIODICITY = 0.5  # torchcrepe confidence below this = unvoiced

# Notes
GLIDE_SKIP_S = 0.08        # skip the note-start glide
SHORT_NOTE_S = 0.24        # shorter notes: score the middle half instead
MIN_VOICED_SHARE = 0.5     # a note core needs this share of voiced frames to count as sung
ONSET_SNAP_S = 0.10        # refine mapped boundaries by onsets within +-100 ms

# Phrases
PHRASE_REST_S = 0.30       # a rest this long splits phrases
PHRASE_MIN_S = 4.0         # merge phrases shorter than this
PHRASE_MIN_NOTES = 4       # per-phrase key = median of its notes

# Scores: 100 / (1 + (err / C50)^2), continuous.
# C50 = the error that scores 50.
C50_INTONATION_CENTS = 35
C50_KEY_START_CENTS = 50   # fixed key: half a semitone off the required key
C50_DRIFT_CENTS = 50       # key drift between phrases
C50_RHYTHM_MS = 90
C50_STABILITY_CENTS = 25
C50_CONTOUR_CENTS = 60
CONTOUR_TOLERANCE_CENTS = 30

# Note difficulty weights for intonation
DIFF_RANGE_SHARE = 0.15    # top/bottom 15% of the song's range count as hard
DIFF_LEAP_SEMITONES = 5    # a leap of a fourth or more
DIFF_LONG_S = 1.0          # long holds
DIFF_BONUS = 0.5           # each hardness adds +50% weight
NOTE_WEIGHT_CAP_S = 1.0    # long notes don't dominate

# Stability / vibrato
STABLE_MIN_S = 0.40        # held notes long enough to judge stability
VIBRATO_MIN_S = 0.80
VIBRATO_SMOOTH_S = 0.25    # moving average over ~1.5 vibrato cycles removes 4-8 Hz wobble
VIBRATO_RATE_HZ = (4.5, 7.5)      # Hz
VIBRATO_EXTENT_CENTS = (30, 120)  # peak-to-peak
VIBRATO_PRESENT_CENTS = 20
VIBRATO_PEAK_SHARE = 0.5   # vibrato = a clear periodic peak: >= this share of 1-15 Hz wobble power (tracker noise is broadband)

# Alignment
DTW_BAND = 0.25            # Sakoe-Chiba band radius (share of length): no wild warps
PITCH_COST_CAP = 3.0       # semitones: a wrong note costs at most this, so it can't drag the path
UNALIGNED_COST = 1.6       # per-frame local cost above this (smoothed) = unaligned region
UNALIGNED_SLOPE = 3.0      # ref advancing 3x faster/slower than locally expected = skip/stall

# Checks / flags
TEMPO_RANGE = (0.7, 1.4)   # sung duration / reference duration
KEY_CANDIDATES = 3         # try the top-3 key shifts, keep the best-aligned (diatonic 4th/5th ambiguity)

# Confidence
BOOTSTRAP_N = 200

# Gates and review (review takes precedence over below-bar)
GATE_MIN_COVERAGE = 0.5
FLAG_COVERAGE = 0.9         # below this, the entry is flagged as partly sung
COVERAGE_FULL = 0.95        # score x min(1, coverage / this)
GATE_MIN_INTONATION = 20.0
REVIEW_MIN_ALIGN_CONF = 0.5
BAND_ALIGN_PENALTY = 0.10   # widen the low end of the confidence range by this x (1 - align conf)

# Instant checks
MIN_DURATION_S = 10.0
MIN_VOICED_SHARE_TOTAL = 0.3
MAX_CLIPPED_SHARE = 0.01
MIN_SNR_DB = 15.0
