# SMARTSPEAK — COMPLETE PROJECT KNOWLEDGE & SYSTEM SPECIFICATION

> **Audit Date:** 2026-10-16, updated 2026-12-13  
> **Repository Commit (HEAD at update):** `be5e6d0` (code; this document is committed in the next commit)  
> **Branch:** `main`  
> **Status:** Discovery & Codebase Audit Complete (100% Codebase Traceability)

---

## 1. EXECUTIVE SUMMARY & SYSTEM OVERVIEW

**SmartSpeak** is an AI-powered, full-stack, multimodal public speaking and communication coach. It ingests video recordings of speeches or practice sessions, automatically separates and enhances audio and visual streams, performs fine-grained speech analysis and computer vision processing, and fuses these modalities into an explainable **SmartSpeak Composite Index (0–100)** with personalized coaching drills and AI-suggested fluent sentence rewrites.

### Primary User Problem Solved
Traditional public speaking coaching is expensive, subjective, and lacks quantitative, timestamped feedback. Presenters suffer from undetected filler words, pacing drift, poor posture, gaze aversion, and distracting head or hand movements. SmartSpeak provides objective, privacy-first, automated feedback with exact video timestamp seeking and actionable improvement drills.

### Architecture Highlights
- **100% Self-Contained & Offline-Capable:** Runs entirely on local CPU/GPU hardware. Eliminates external cloud API dependencies, per-minute transcription costs, and privacy leakage of speech recordings.
- **Micro-Service Boundaries within Clean Monolith:** FastAPI backend with structured domain routers (`upload`, `pairing`, `profiles`, `scoreboard`, `sessions`, `speech_analysis`, `visual_analysis`, `fusion`, `media`).
- **Profile-First Workspace Container:** All sessions, trends, historical comparisons, and scoreboards are strictly scoped by `profile_id`. A reserved `Unassigned` profile acts as an idempotent migration sink for legacy/unscoped sessions.
- **Cross-Modal Event Correlation:** Associates speech anomalies (fillers, repetitions, long pauses) with simultaneous non-verbal tells (looking down, slouching, head jerk) to produce high-value compound coaching feedback.
- **Defensible Explainability:** Every score rendered in the UI is accompanied by a transparent mathematical breakdown explaining raw inputs, formulas, applied weights, missing data re-weighting, and grade boundaries.

---

## 2. PROJECT DIRECTORY MAP

```text
d:\project\smart speak\
├── .env                              # Local environment variables
├── .env.example                      # Documented configuration template
├── .github/
│   └── workflows/
│       └── ci.yml                    # GitHub Actions CI (Ubuntu, Python 3.12, Node 20)
├── backend/                          # FastAPI Backend Application
│   ├── requirements.txt              # Pinned Python dependencies
│   ├── app/
│   │   ├── main.py                   # FastAPI initialization, lifespan, middleware, routers
│   │   ├── config.py                 # Pydantic Settings class with defaults
│   │   ├── middleware.py             # SecurityHeadersMiddleware & RateLimiterMiddleware
│   │   ├── db/
│   │   │   ├── database.py           # LocalAsyncCollection persistent JSON store & Database manager
│   │   │   └── mongodb.py            # Backward compatibility alias
│   │   ├── models/
│   │   │   ├── session.py            # Core Pydantic schemas for sessions, metrics, fusion
│   │   │   ├── profile.py            # Person-profile, summary, and scoreboard schemas
│   │   │   └── pairing.py            # Phone QR pairing request/response models
│   │   ├── routers/
│   │   │   ├── upload.py             # POST /api/v1/upload
│   │   │   ├── pairing.py            # /api/v1/pairing endpoints (QR phone camera ingest)
│   │   │   ├── profiles.py           # /api/v1/profiles CRUD and summary endpoints
│   │   │   ├── scoreboard.py         # GET /api/v1/scoreboard cross-profile ranking
│   │   │   ├── sessions.py           # History, comparison, session status
│   │   │   ├── speech_analysis.py    # Speech-to-text and NLP endpoints
│   │   │   ├── visual_analysis.py    # Visual, posture, head pose, confidence endpoints
│   │   │   ├── fusion.py             # Feature fusion, mistake correlation, final report
│   │   │   └── media.py              # HTTP 206 Partial Content video streaming & status
│   │   └── services/
│   │       ├── ingest.py             # Shared upload validation, storage, and session initialization
│   │       ├── file_validator.py     # Binary container validation (ftyp, riff, matroska)
│   │       ├── video_processor.py    # FFmpeg audio extraction, 1fps frame extraction
│   │       ├── speech_analyzer.py    # Whisper/Faster-Whisper STT, VAD, filler/repetition/WPM/pause detection
│   │       ├── visual_analyzer.py    # MediaPipe FaceMesh/Pose/Hands, eye contact, solvePnP head pose
│   │       ├── head_movement.py      # Pure velocity-based head stability detector & provenance gate
│   │       ├── fusion_engine.py      # Timestamp correlation, mistake rules, composite scoring, explainability
│   │       ├── rewrite_engine.py     # T5 seq2seq local offline grammar rewrite generator
│   │       ├── improvement_plan.py   # Prioritized coaching drill generator
│   │       ├── delivery_dynamics.py  # Energy curves, rhythm entropy, momentum recovery
│   │       ├── profile_service.py    # Profile CRUD, idempotent legacy migration, session reassignment
│   │       ├── profile_stats.py      # Aggregate stats, last 3 average, scoreboard ranking
│   │       ├── compare_service.py    # Side-by-side session delta and verdict computation
│   │       ├── progress.py           # Synchronous-to-async stage progress reporter
│   │       ├── pairing.py            # In-memory single-use QR token management & log scrubber
│   │       └── retention.py          # APScheduler automatic media purging (preserves analytics records)
│   ├── scripts/                      # Offline diagnostic and verification tools
│   │   ├── train_posture_classifier.py
│   │   ├── vad_comparison.py
│   │   ├── check_transcript_timing.py
│   │   └── generate_human_verification_sample.py
│   └── tests/                        # 18 test files (215 automated pytest cases)
├── frontend/                         # Vite + React 18 Single-Page Application
│   ├── package.json                  # React 18, React Router 6, Lucide icons, Vitest
│   ├── vite.config.js                # Dev server with proxy to backend port 8000
│   ├── src/
│   │   ├── main.jsx                  # Entry point, standalone /pair/:token routing
│   │   ├── App.jsx                   # Router shell, ErrorBoundary, navigation layout
│   │   ├── ProfileContext.jsx        # Global profile state, persistence in localStorage
│   │   ├── index.css                 # Design tokens, typography, Burgundy theme styling
│   │   ├── api/
│   │   │   └── client.js             # Unified fetch wrapper with timeout and APIError
│   │   ├── components/               # 20 UI components (Header, VideoUploader, StatusTracker, etc.)
│   │   ├── pages/                    # 7 Route pages (Dashboard, Analyze, History, Scoreboard, Settings, Compare, Session)
│   │   └── test/                     # 6 Vitest test suites (117 tests covering routing, components, profiles)
├── models/                           # Trained machine learning model artifacts
│   ├── confidence_model.pkl          # Scikit-learn Pipeline (XGBoost Delivery Confidence Classifier)
│   ├── confidence_model_report.md    # Training report (Group-Aware Split F1: 0.9547)
│   ├── posture_model.pkl             # Scikit-learn Pipeline (Random Forest Posture Classifier)
│   ├── posture_model_report.md       # Training report (Group-Aware Split Accuracy: 0.9565)
│   ├── shap_summary.png              # SHAP feature importance plot for confidence model
│   └── posture_shap_summary.png      # SHAP feature importance plot for posture model
└── data/                             # Storage directory (staging video, processed sessions, JSON DB)
    ├── sessions.json                 # Persistent local JSON document store for sessions
    ├── profiles.json                 # Persistent local JSON document store for person profiles
    ├── staging/                      # Incoming uploaded raw video files
    └── processed/                    # Extracted audio WAVs, frame JPEGs, sub-artifacts
```

---

## 3. VERIFIED OPERATIONAL COMMANDS

### Environment & Runtimes
- **Python:** 3.12.3
- **Node.js:** v24.12.0
- **Operating System:** Windows 10/11 (PowerShell environment)

### Standard Execution Commands

| Action | Working Directory | Command | Verified Result |
| :--- | :--- | :--- | :--- |
| **Install Backend Dependencies** | `backend/` | `pip install -r requirements.txt` | Clean install |
| **Run Backend Server** | `backend/` | `uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload` | Starts on `:8000` |
| **Run Backend Tests** | `backend/` | `python -m pytest tests/ --tb=short -q` | **215 passed**, 0 failed |
| **Install Frontend Dependencies**| `frontend/` | `npm ci` | Clean install |
| **Run Frontend Dev Server** | `frontend/` | `npm run dev` (runs `vite --host`) | Starts on `:5173` |
| **Run Frontend Tests** | `frontend/` | `npm test` (runs `vitest run`) | **114 passed**, 3 failed* |
| **Run Frontend Linting** | `frontend/` | `npm run lint` (runs `eslint .`) | 2 unused var errors* |
| **Build Frontend Production** | `frontend/` | `npm run build` (runs `vite build`) | **Exit code 0**, 1515 modules |

*\*Note on test/lint failures:* In `frontend/src/pages/DashboardPage.jsx`, the button `Analyze a New Video` was omitted during the recent UI redesign pass. Restoring this button resolves all 3 test failures in `routing.test.jsx` and the 2 unused variable lint errors (`Upload`, `ArrowRight`).

---

## 4. COMPLETE API REFERENCE

All backend endpoints are prefixed under `/api/v1` except system utility routes.

### System & Health Routes
1. `GET /` — Root API information and documentation link (`/docs`).
2. `GET /health` — Liveness probe for load balancers. Returns `{"status": "ok", "app": "SmartSpeak API"}`.
3. `GET /version` — Version info. Returns `{"app": "SmartSpeak API", "version": "1.0.0"}`.
4. `GET /api/v1/config` — Public, non-secret analysis configuration parameters (filler words, thresholds, retention days, upload size limits) consumed dynamically by the frontend Settings page.

### Ingestion & Upload Routes
5. `POST /api/v1/upload`
   - **Form Parameters:** `file` (UploadFile), `profile_id` (optional str).
   - **Validation:** Binary container magic bytes checked (`.mp4`, `.avi`, `.mov`, `.webm`), max size capped at `MAX_UPLOAD_SIZE_MB` (default 500 MB). Rate limited to 20 uploads/hour/IP.
   - **Processing:** Saves to `staging/`, initializes document in `sessions.json`, triggers asynchronous background processing pipeline (`process_video_pipeline`).
   - **Response (201):** `UploadResponse` (`session_id`, `status: "uploaded"`, `original_filename`, `file_size`, `upload_timestamp`).

6. `POST /api/v1/pairing`
   - **Body:** `{"profile_id": str | null}`.
   - **Behavior:** Generates a 32-byte URL-safe cryptographic token (TTL 10 min), detects local LAN IP (e.g. `192.168.x.x`), and constructs mobile pairing URL `http://<LAN_IP>:5173/pair/<token>`.
   - **Security:** Raw token scrubbed to SHA-256 digest prefix in all logs.
   - **Response (201):** `PairingCreateResponse` (`token`, `phone_url`, `expires_in_seconds: 600`).

7. `GET /api/v1/pairing/{token}`
   - **Behavior:** Polled by laptop browser to monitor phone status.
   - **Response (200 / 410 / 404):** `PairingStatusResponse` (`status: "waiting" | "uploading" | "uploaded"`, `session_id`). Returns 410 if expired.

8. `DELETE /api/v1/pairing/{token}`
   - **Behavior:** Explicit cancellation of pairing session. Returns 204 No Content.

9. `POST /api/v1/pairing/{token}/upload`
   - **Behavior:** Receives video uploaded from phone camera. Reuses identical ingest validation and rate-limiting. Associates session with paired `profile_id`. Marks pairing token `uploaded` (single-use). Returns 201.

### Profiles Routes
10. `GET /api/v1/profiles` — Returns list of all profiles (`profile_id`, `name`, `created_at`) and total count.
11. `POST /api/v1/profiles` — Body: `{"name": str}`. Validates uniqueness (case-insensitive) and length (1–50 chars). Returns 201.
12. `GET /api/v1/profiles/{profile_id}/summary` — Profile progress dashboard: session count, latest session metrics, previous session metrics, `last3_average`, `best_index`, `change_vs_previous`, key metric progress chips, and current/previous focus goals.
13. `PATCH /api/v1/profiles/{profile_id}` — Rename profile. Returns 400 for reserved `Unassigned` profile; returns 409 for name collision.
14. `DELETE /api/v1/profiles/{profile_id}` — Deletes profile container and safely reassigns all its sessions to `Unassigned` (Policy B: no session data loss).

### Scoreboard Route
15. `GET /api/v1/scoreboard` — Returns ranked list of non-Unassigned profiles having at least 1 eligible (reliable) session. Sorted by `last3_average` (descending), tie-broken by `best` and `latest`. Excludes unreliable sessions and sessions with pre-fix head movement metrics.

### Sessions & Analysis Routes
16. `GET /api/v1/sessions/history`
    - **Query Params:** `profile_id` (optional), `completed_only` (bool, default True), `search` (optional str), `limit` (int, default 10), `skip` (int, default 0).
    - **Behavior:** Scoped to profile. Implements pagination before returning `SessionHistoryResponse`.
17. `GET /api/v1/sessions/compare?newer=<id>&older=<id>`
    - **Behavior:** Side-by-side metric comparison. Validates that both sessions belong to the same profile.
18. `GET /api/v1/sessions/{session_id}/status` — Full session status, error reason, progress stages for speech and visual passes.
19. `GET /api/v1/sessions/{session_id}/video` — Video streaming supporting HTTP 206 Partial Content (Range requests) for seeking.
20. `GET /api/v1/sessions/{session_id}/video/status` — Checks if video media is present or purged by retention.
21. `POST /api/v1/sessions/{session_id}/analyze-speech` — Triggers speech transcription & analysis asynchronously (202 Accepted).
22. `GET /api/v1/sessions/{session_id}/speech-analysis` — Returns `SpeechAnalysisResponse`.
23. `POST /api/v1/sessions/{session_id}/analyze-visual` — Triggers visual, posture, gesture, and head pose analysis (202 Accepted).
24. `GET /api/v1/sessions/{session_id}/visual-analysis` — Returns `VisualAnalysisResponse`.
25. `GET /api/v1/sessions/{session_id}/confidence-analysis` — Returns `ConfidenceAnalysisResponse`.
26. `POST /api/v1/sessions/{session_id}/fuse` — Triggers multimodal feature fusion and scoring (202 Accepted).
27. `GET /api/v1/sessions/{session_id}/fusion-report` — Returns `FusionReportResponse` containing composite index, grade, mistake items, improvement drills, AI rewrites, delivery dynamics, and `score_breakdown`.

---

## 5. DATABASE & STORAGE ARCHITECTURE

### Local Persistent Document Store
Rather than requiring an external MongoDB instance, SmartSpeak implements a 100% self-contained async document store (`LocalAsyncCollection` in `backend/app/db/database.py`) mirroring the PyMongo/Motor interface:
- **Persistence:** Atomic JSON writes via temporary file replacement (`.tmp` -> `.json`).
- **Collections:**
  - `sessions.json` — Keyed by `session_id`. Stores video metadata, analysis results, and reports.
  - `profiles.json` — Keyed by `profile_id`. Stores user profile documents.
- **Query Support:** Dot-notation resolution (`fusion_report.focus_goal`), operators (`$ne`, `$in`, `$regex`, `$lt`, `$gt` with ISO datetime parsing), cursor operations (`sort`, `skip`, `limit`, `to_list`).

### Entity Schemas

#### 1. Profile Document (`profiles.json`)
```json
{
  "profile_id": "prof_3f92a1...",
  "name": "Alice",
  "created_at": "2026-09-01T10:00:00Z"
}
```

#### 2. Session Document (`sessions.json`)
```json
{
  "session_id": "sess_8b41e...",
  "profile_id": "prof_3f92a1...",
  "original_filename": "speech_practice.mp4",
  "upload_timestamp": "2026-10-15T14:30:00Z",
  "file_size": 15420310,
  "content_type": "video/mp4",
  "status": "fusion_complete",
  "processed_at": "2026-10-15T14:31:12Z",
  "file_path": "data/staging/sess_8b41e.mp4",
  "audio_path": "data/processed/sess_8b41e/audio.wav",
  "frame_count": 64,
  "media_deleted": false,
  "speech_analysis": { ... },
  "visual_analysis": { ... },
  "confidence_analysis": { ... },
  "fusion_report": { ... }
}
```

---

## 6. SPEECH ANALYSIS & NLP DEEP DIVE

### Speech Processing Pipeline
1. **Audio Extraction & Denoising:**
   - FFmpeg extracts mono 16 kHz WAV audio.
   - Bandpass and noise filter chain applied: high-pass 80 Hz, low-pass 8000 Hz, `afftdn` noise reduction (12 dB).
2. **Speech-to-Text Transcription:**
   - **Engines:** Faster-Whisper (CTranslate2, int8 on CPU) with fallback to OpenAI-Whisper (PyTorch). Model size: `base`.
   - **Decoding Settings:** `beam_size = 1` (greedy decoding, ~3.5x faster), `condition_on_previous_text = False` (prevents hallucination repetition loops), `temperature = 0.0`.
   - **Voice Activity Detection (VAD):** Silero VAD enabled with `min_silence_duration_ms = 500` and `speech_pad_ms = 2000` (critical: prevents VAD from clipping initial and trailing words).
   - **Initial Prompt:** `"Transcribe speech accurately including natural pauses and filler words like um and uh."`
3. **Filler Word Classification:**
   - **Always Fillers:** `"um"`, `"uh"` (always flagged).
   - **Contextual Fillers:** `"like"`, `"actually"`, `"basically"`, `"you know"`.
   - **Context Rule:** Uses spaCy POS-tagger (`en_core_web_sm`). `"like"` is flagged as filler ONLY when not acting as `VERB` or `ADP`/`SCONJ`. `"actually"` / `"basically"` flagged when standalone openers or comma-separated.
4. **Pacing & WPM Calculation:**
   - Total words divided by active speaking duration (excluding pauses > 2.0s).
   - Sliding window WPM calculated across 15.0s windows with 5.0s step. Target conversational band: **130 – 160 WPM**.
5. **Repetition Run Collapsing & Cyclic Rotation Deduplication:**
   - Only stumbles count: a word or phrase (1 to 12 words) said again straight away, with nothing but "um"/"uh" in between. A phrase that comes back after other words is ordinary speech or rhetoric and is not flagged; deliberate doubles ("very very", "that that") are skipped.
   - Consecutive phrase runs detected and collapsed into single events with exact repetition count and start/end time. Resolves 27x Whisper hallucination loops.
   - Cyclic rotations (e.g. `"a b c"` vs `"b c a"`) deduplicated to prevent phantom repetition counts.

---

## 7. COMPUTER VISION & POSE DEEP DIVE

### Visual Analysis Pipeline
1. **Dual Frame-Rate Strategy:**
   - **Eye Contact & Head Movement Pass:** Sampled at **2.5 fps** directly from raw video via FFmpeg CLI to capture rapid gaze and head transients.
   - **Posture, Gestures & Confidence Pass:** Sampled at **1.0 fps** from extracted frames directory.
2. **Face Detection & Head Pose Estimation:**
   - MediaPipe FaceMesh (468 landmarks) + FaceDetection.
   - 6 key landmarks (nose tip 1, chin 152, eye corners 33/263, mouth corners 61/291) projected against 3D canonical model using `cv2.solvePnP` and `cv2.Rodrigues` to compute Pitch, Yaw, Roll.
   - **Crop-and-Upscale Retry:** If FaceMesh fails on small/blurred faces (e.g. portrait 4K), Haar cascade detects bounding box, adds 75% margin, upscales to 480x480, runs FaceMesh, and maps coordinates back to full frame.
   - **Baseline Calibration:** Evaluates gaze deviation from speaker's session median pose (Yaw tolerance: 8°, Pitch down tolerance: 10°) to prevent laptop camera angle bias.
3. **Head Movement Velocity & Provenance Gate:**
   - Pure angular velocity metric: $||\Delta(pitch, yaw, roll)|| / \Delta t$.
   - Flagged when velocity > 45.0°/s. Single-frame spikes rejected if net 2-sample displacement < 8.0°. Consecutive flags within 1.0s merged.
   - **Provenance Gate:** Head movement score is `None` ("unavailable") if landmark frames < 8 or coverage < 10%. Position proxies from Haar face boxes are NEVER scored.
4. **Posture Classification:**
   - **Primary Model:** Random Forest Classifier (`models/posture_model.pkl`) using 4 geometric features: `shoulder_tilt`, `spine_angle`, `shoulder_y_diff`, `shoulder_span`.
   - **Fallback:** Fixed thresholds (`shoulder_tilt > 10.0°` or `spine_angle > 15.0°`). Slouching ranges >= 2.0s flagged.
5. **Hand Gesture Kinematics:**
   - MediaPipe Pose arm kinematics (wrists 15/16, shoulders 11/12, hips 23/24) + MediaPipe Hands articulation.
   - Normalized by shoulder span. Active gesture zone defined above waist/desk line. Clasped resting hands recognized and excluded.
   - Classifications: `< 15%` active = `too_few`; `15% - 60%` = `average`; `> 60%` = `too_many`.

---

## 8. SCORING ENGINE & BUSINESS RULES

### Composite SmartSpeak Index Formula

$$\text{SmartSpeak Index} = \frac{\sum (W_i \times S_i)}{\sum W_i}$$

Standard Component Weights:
- **Verbal Delivery Score ($S_{\text{verbal}}$):** Weight = **0.40**
- **Non-Verbal Delivery Score ($S_{\text{non\_verbal}}$):** Weight = **0.40**
- **ML Delivery Confidence Score ($S_{\text{confidence}}$):** Weight = **0.20**

### Sub-Score Formulas

#### 1. Verbal Score (40% Total)
- **Filler Ratio Score (40%):**
  $$S_{\text{filler}} = \max\left(0, 100 - \left(\frac{\text{filler\_count}}{\text{total\_words}} \times 300\right)\right)$$
- **WPM Pacing Score (30%):**
  - If $130 \le \text{WPM} \le 160$: $S_{\text{wpm}} = 100$
  - If $\text{WPM} < 130$: $S_{\text{wpm}} = \max(0, 100 - 1.5 \times (130 - \text{WPM}))$
  - If $\text{WPM} > 160$: $S_{\text{wpm}} = \max(0, 100 - 1.5 \times (\text{WPM} - 160))$
- **Pause & Repetition Score (30%):**
  $$S_{\text{pause}} = \max(0, 100 - \text{PauseDeductions} - 5 \times \text{RepetitionCount})$$
  *(Pause deductions: 5 for 2–4s, 10 for 4–6s, 15 for >6s)*

#### 2. Non-Verbal Score (40% Total)
Standard weights normalized across active components:
- **Eye Contact (35%):** Directly measured percentage (0–100%).
- **Posture Score (30%):** Upright frame percentage (0–100%).
- **Gesture Classification (20%):** `average` = 100, `too_few` = 60, `too_many` = 65.
- **Head Movement Score (15%):**
  $$S_{\text{head}} = \max\left(0, 100 \times \left(1 - \frac{\text{flagged\_samples}}{\text{landmark\_samples}}\right)\right)$$
  *(If head score is `None`, the 0.15 weight is proportionally redistributed across Eye, Posture, and Gestures).*

#### 3. ML Confidence Score & Framing Gating (20% Total)
- Output of trained XGBoost model on pose features.
- **Framing Reliability Gate:** Gated out if `wrist_visibility_mean < 0.60` OR `< 70%` of frames show both wrists > 0.3. When gated out, confidence score is `None` and its 0.20 weight is proportionally re-weighted between Verbal and Non-Verbal (becoming 50% Verbal, 50% Non-Verbal).

### Grade Thresholds
- **Executive:** $\ge 85.0$
- **Polished:** $70.0 - 84.9$
- **Competent:** $50.0 - 69.9$
- **Needs Practice:** $< 50.0$

---

## 8a. VOCAL TENSION INDICATOR (informational)

- **Service:** `backend/app/services/vocal_stress.py` (numpy only). Runs at the end of the speech pass and is stored as `speech_analysis.vocal_stress`; the fusion report exposes it as `stress_analysis` with corroborating visual cues (restless head < 70, `too_many` gestures, eye contact < 50%).
- **Audio:** measured only on `processed/<id>/audio_raw.wav`, an unfiltered copy written by `video_processor.py`. The denoised `audio.wav` used for Whisper inflates jitter ~3x, so sessions without the raw copy get no reading.
- **Method:** 40 ms frames / 10 ms hop, autocorrelation pitch (75–400 Hz) on transcribed word spans, octave-error cleanup. Cues and points (linear between calm and tense): jitter 3→9% (30), shimmer 12→30% (20), pitch climb 0.5→3 st (20), narrow pitch range 2→0.8 st (15), pace swings CV 0.25→0.60 (15). Score = 100 × points / available max; levels calm < 30, moderate 30–54.9, elevated ≥ 55. Thresholds calibrated on 24 project recordings.
- **Contract:** never part of the SmartSpeak Index, grade, focus goal or scoreboard (regression-tested). When elevated, a breathing drill is appended to the improvement plan after the focus goal is chosen.

## 8f. CONFIDENCE SCORE (estimate, informational)

- **Where:** `services/confidence_score.py`, stored as `fusion_report.confidence_report`, shown by `report/ConfidenceCard.jsx`. Never part of the SmartSpeak Index. Reports made before it existed do not show it.
- **Parts:** eyes 30% (eye contact 75%, head steadiness 25%), voice 25% (vocal tension 60%, pace 40%), words 25% (fillers 50%, pauses and repeats 50%), body 20% (posture 70%, trained body model 30%).
- **Missing data:** a measure that could not be taken is left out and the weights are rescaled; fewer than three parts gives no score.
- **Levels:** confident from 85, mostly confident from 60, otherwise unsure. Weights and levels are judgement, not yet validated against audience ratings (the report's rating card collects those).
- **Trained body model:** 6% of the score and never given as a reason, because it scores some upright, steady speakers near zero.
- **Head angles:** `_estimate_head_pose_from_landmarks` returns 0/0/0 for a face looking at the camera; pitch is negative when looking down. Until December 2026 the angles sat at ±180° and wrapped, which created false head movements and wrong eye contact, and up and down were swapped. Scores from before that are not comparable.

## 8c. LIVE PRACTICE (real-time analysis)

- **Transport:** WebSocket `/api/v1/live/ws` (router `live.py`). Client messages: `start`, `frame` (base64 JPEG, ~4 fps, 480 px wide, `t` seconds), `audio` (base64 pcm16le 16 kHz mono, 3 s chunks, `t0`), `stop`. Server: `ready`, `update` (after each audio chunk and ~1/s for video), `final`, `error`. Frames are dropped while one is processing; audio is queued and never dropped. Limits: 2 MB per frame, 15 s per audio chunk, 20 min per session.
- **Analysis (`services/live_analyzer.py`):** same building blocks as offline: FaceMesh + solvePnP head pose with baseline-relative eye contact (absolute thresholds for the first 8 samples), the trained posture classifier, Hands activity, `compute_head_movement`; faster-whisper per chunk (filler prompt + recent words as context, VAD on), then `detect_filler_words`, `calculate_wpm_data`, `detect_long_pauses`, `detect_repetitions`; `compute_composite_scores` and `detect_mistakes` for the live score and notes. No confidence model live, so the index re-weights over verbal and non-verbal. Nudges look at the last 3 s (eye, posture) and the current WPM window and recent fillers.
- **Performance (laptop CPU, measured):** frame 56 ms median / 92 ms p95 (budget 250 ms); 3 s audio chunk 0.9 s median / 1.3 s max; snapshot 56 ms; warm-up ~9 s once per take (MediaPipe, spaCy, Whisper), hidden behind "Preparing live analysis".
- **Frontend (`LivePractice.jsx`):** Analyze page third mode. MediaRecorder records the full take concurrently; on stop the file goes through the normal upload, so the full report is always produced. Vite proxies `/api` with `ws: true`.
- **Caveat:** live numbers are an estimate (sparser sampling, chunk boundaries can split words); the full report is authoritative.
- **Live vs final:** the upload of a live take carries the last snapshot as the `live_estimate` form field. `services/live_estimate.py` keeps only the index, grade, verbal/non-verbal scores, elapsed and four metrics (wpm, fillers, eye_contact, posture), clamps them, and drops anything malformed without failing the upload. It is stored on the session and returned by `GET /sessions/{id}/status`; the report's `LiveVsFinal` card (under the score) shows live, final and the difference per measure.

## 8e. PRACTICE DRILLS

- **Drills (`services/drills.py`):** `no_filler` (60 s; score = clean seconds before the first filler / 60; pass = no fillers and ≥ 36 words), `pace_ladder` (3 × 30 s at 130 / 145 / 160 WPM, ±12 tolerance, 4 points lost per WPM beyond it; pass = all stages in band), `eye_hold` (45 s; score = 0.6 × eye contact % + 40 × min(1, longest hold / 15 s); pass = ≥ 80% and a ≥ 10 s hold), `impromptu` (30 s prep, 90 s answer; score = live index × min(1, spoken / 60 s); pass = index ≥ 70 and ≥ 60 s spoken). 40 local questions in 8 categories; the client avoids its last 15.
- **Live wiring:** the WebSocket start message carries `drill`; `LiveSession.snapshot()` adds `drill` progress from the evaluators (pure functions of words, fillers, eye samples and elapsed time).
- **API (`routers/drills.py`):** `GET /api/v1/drills`, `GET /api/v1/drills/question?exclude=`, `POST /api/v1/drills/results` (flags personal bests; details trimmed), `GET /api/v1/drills/summary?profile_id=&today=` (bests, attempts, passes, daily streak counted back from today or yesterday, recent 10). Stored in `data/drill_results.json`.
- **Frontend:** `/practice` (nav: Practice) with stats, catalogue and recent results; `DrillRunner` (intro → prep → live with countdown and auto-stop → saved result). Camera/socket/audio plumbing is shared with Live practice via `src/live/useLiveSession.js` and `LiveStage.jsx`.
- **Robustness:** live chunks pass through `sanitize_chunk_words` (drops punctuation-only tokens, caps repeated words at 2, caps 6 words/s) and the context prompt is dropped after a looping chunk, after a real recording showed Whisper emitting "you." ×116 and "." ×200 in 3 s chunks.

## 8d. CALIBRATION DATA AND RETRAINING

- **Ratings:** `POST/GET /api/v1/sessions/{id}/ratings` — `felt_tension` and `felt_confidence` (1–5), rater `self` (one per take, replaced on update) or `observer` (any number, optional name). Stored on the session document; they change nothing in the report.
- **Labels:** `data/labels.json` (collection `labels`, key `label_id`). Posture: `GET /api/v1/labeling/posture/next` (up to 10 spread frames per session, round-robin across profiles), `POST /api/v1/labeling/posture` (good/poor/skip). Confidence: `GET /api/v1/labeling/confidence/next` (10 s clips, up to 6 per session, needs stored video), `POST /api/v1/labeling/confidence` (low/neutral/confident/skip). `GET /api/v1/labeling/stats` gives counts, distinct people and targets (40 rated takes / 8 people; 500 frames / 15 people; 300 clips / 15 people). UI: report card "How did this take feel?" and `/label` (linked from Settings).
- **Scripts (`backend/scripts/`, all `--out` to redirect reports):** `calibrate_vocal_tension.py` (Spearman vs ratings, per cue, speaker/observer agreement, leave-one-person-out ridge model, suggested thresholds; recommends index inclusion only at held-out rho ≥ 0.5, p < 0.05, ≥ 8 people), `retrain_posture.py` (legacy 180 frames + app labels, GroupKFold by person, candidate vs production on the same folds, with the fair comparison on app-labeled frames only since production was trained on the legacy frames), `retrain_confidence.py` (hands-free features from `services/calibration_features.py`, clips sampled at 2 fps, GroupKFold by person). Candidates are written as `*.candidate.pkl`; production models are never overwritten.
- **Current state (2026-12-13):** no ratings or app labels yet. Posture candidate on legacy data alone: F1 0.904 on held-out people (production 0.951, but in-sample), so production stays.

## 8b. FRONTEND DESIGN SYSTEM

- **Direction:** rehearsal room / edit bay. Graphite neutrals, one burgundy accent (`#970f22`), green/amber/red only for meaning. IBM Plex Sans for UI, IBM Plex Mono for timecodes and figures; weights 400–600; 4 px spacing grid. Tokens live in `frontend/src/index.css`.
- **Signature:** mono timecodes on every observation; clicking one seeks the session video (also keyboard-operable, including timeline marks).
- **Report:** two-column workspace (video + session details pinned left; score, timeline, plan, notes, vocal tension, speech, body language, source media right). Collapses to one column when the media is gone, and stacks video → report → details on narrow screens. `StatusTracker.jsx` is the data/layout shell; sections live in `components/report/`.
- **History:** score trend chart and profile progress summary above the session list.
- **Themes:** light and dark token sets in `index.css`; `src/theme.js` applies System / Light / Dark (saved per browser) before first paint; switch on Settings.

## 9. AI REWRITE ENGINE (T5 Seq2Seq)

- **Model Checkpoint:** `vennify/t5-base-grammar-correction` (HuggingFace transformers, PyTorch, local offline inference).
- **Trigger:** Evaluated for qualifying speech mistakes (filler words and repetitions). Does not rewrite pauses or visual-only events.
- **Process:** Extracts a $\pm 6.0$s clause around mistake timestamp using word boundaries $\ge 1.2$s, performs deterministic cleanup of fillers/repeats, and generates clean grammatical suggestions via T5.
- **Integrity Rule:** The original transcript is NEVER altered. Suggestions are stored separately in `fusion_report.rewrites`.
- **LanguageTool Status:** LanguageTool is NOT integrated in the codebase; T5-based rewrites are the active implementation.

---

## 10. SECURITY, PRIVACY & DATA RETENTION

1. **Local Processing:** No video or audio is ever transmitted to third-party cloud APIs.
2. **Automated Media Purging:** APScheduler background worker runs every 24 hours. Purges media files (`staging/*.mp4`, `processed/*`) older than 30 days (`RETENTION_DAYS`). Sets `media_deleted = True`. Preserves analytics documents in `sessions.json` so user progress history is permanently retained.
3. **Rate Limiting:** Sliding-window in-memory limiter caps uploads at 20 requests/hour/IP. Memory capped at 10,000 IPs with periodic eviction.
4. **Security Headers:** Strict Content Security Policy (`_CSP_DEV`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`.
5. **Token Scrubbing:** QR phone pairing tokens are never persisted in the database and are scrubbed to 10-char SHA-256 digests in application and Uvicorn access logs.

---

## 11. TESTING, CI/CD & CURRENT QUALITY STATUS

### Backend Tests
- **Framework:** `pytest` 8.4.2 + `pytest-asyncio` 1.4.0.
- **Test Count:** 273 tests across 23 test files.
- **Verified Result (2026-12-13):** **273 passed**, 0 failed.

### Frontend Tests & Build
- **Framework:** `vitest` 2.1.9 + `@testing-library/react`.
- **Test Count:** 149 vitest tests across 12 files, plus 22 Playwright end-to-end tests (`npm run test:e2e`, mocked API and live socket, fake camera, installed Chrome, light and dark).
- **Verified Result (2026-12-13):** **149 passed**; **22/22** end-to-end passed. `npm audit`: 0 vulnerabilities (Vite 8, Vitest 5, React Router 7, Node 22 in CI).
- **Linting:** `eslint .` clean.
- **Production Bundle Build:** `npm run build` succeeds.
- **CI:** backend pytest; frontend lint, vitest, build and the end-to-end suite.

---

## 12. KNOWN DEFECTS & IMMEDIATE ACTION PLAN

| Issue ID | Description | Severity | Affected File | Root Cause & Evidence | Proposed Resolution |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **DEF-01** | Missing "Analyze a New Video" button on Dashboard | — | `DashboardPage.jsx` | **Resolved** (`daee828`): restored as the page's primary action. | — |
| **DEF-02** | Delivery dynamics not rendered | — | `frontend/` | **Resolved**: shown in the report as "Delivery over time" (informational, not in the index). | — |
| **DEF-03** | LanguageTool documented in early specs but absent | — | `backend/` | **Superseded**: the T5 rewrite engine is the implemented replacement; LanguageTool is not planned. | — |
| **DEF-04** | Stress estimation deferred | — | `backend/` | **Resolved**: implemented as the vocal tension indicator (section 8a); older sessions backfilled with `scripts/backfill_vocal_stress.py`. | — |

---

## 13. AUDIT CONCLUSION & KNOWLEDGE INTEGRITY CHECKLIST

- **High-Confidence Verified Facts:**
  - Fast, self-contained local JSON document store (`LocalAsyncCollection`).
  - Robust multimodal fusion engine with explainable dynamic score breakdown.
  - Complete backend test suite: 273/273 tests passing; frontend 149/149 plus 22/22 end-to-end.
  - XGBoost delivery confidence model and Random Forest posture classifier with Group-Aware evaluations.
  - Single-use QR phone camera pairing with token scrubbing and LAN auto-discovery.
  - APScheduler media retention with persistent session analytics.
- **Protected Logic (Do Not Alter Without Approval):**
  - Verbal (40%), Non-Verbal (40%), Confidence (20%) scoring weights.
  - Grade boundaries (85/70/50).
  - VAD 2000ms padding and Whisper greedy decoding settings.
  - Provenance gate on head movement.
  - Framing reliability criteria for confidence gating.
