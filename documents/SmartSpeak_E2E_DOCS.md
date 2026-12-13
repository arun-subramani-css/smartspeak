# SmartSpeak — End-to-End Project Documentation

**Project:** SmartSpeak — AI Public Speaking Coach
**Repository root:** `.`
**Backend root:** `backend/`
**Frontend root:** `frontend/`
**Document scope:** features, models, algorithms, calculations, workflow, charts/diagrams, modules, and every minute operational detail of the system as implemented in this repository.
**Intended readers:** developers, reviewers, testers, technical evaluators, and future maintainers who need one reference that ties the UI, API, pipeline, models, scoring math, and persistence together.

---

## 1. Project Overview

SmartSpeak is a local-first web application that ingests a presentation recording and produces a structured speaking-coaching report. The report covers what the speaker said (transcript, pacing, fillers, pauses, repetitions), what the speaker did visually (eye contact, posture, gestures, head movement), a derived delivery-confidence signal, and a fused overall score with grade, mistakes, improvement plan, delivery-dynamics commentary, session timeline, and AI rewrites of flagged speech segments.

Key implementation facts:
- Backend: Python/FastAPI app in `backend/app/`, run with uvicorn.
- Frontend: React 18 + Vite in `frontend/`.
- Processing is asynchronous and background-driven; the browser polls status and then fetches the report.
- Everything important is stored locally in a self-contained document store under `backend/app/db/database.py`, with a MongoDB-compatible API and a local JSON fallback.
- The system is explicitly offline/local/private in design; no third-party cloud API is called during analysis.

Top-level feature list:
- Video ingestion from file upload, browser practice recording, and phone-camera pairing.
- Audio extraction and Whisper-based transcription with word-level timestamps.
- Speech-metrics extraction: filler words, long pauses, repetitions, rolling WPM.
- Visual analysis: eye contact and head pose, posture, gestures, head-movement stability, and a trained confidence classifier.
- Fusion scoring: SmartSpeak Index (0–100), grade, per-component scores, and a complete server-computed score-breakdown payload.
- Cross-modal mistake correlation and compound-mistake detection.
- Delivery dynamics: energy-curve peak placement, rhythm variety entropy, momentum recovery after pauses.
- Prioritized improvement plan and focus goal.
- AI rewrites of disfluent speech segments using a local T5 model.
- Profiles for person-scoped sessions, history, compare, and trends.
- Scoreboard for ranked cross-profile aggregates over reliable sessions.
- Session comparison with per-metric deltas and focus-goal progress.
- Session timeline chart, interactive transcript, video player with seek, and score-explanation UI.
- Local media retention cleanup and upload rate limiting.

---

## 2. System Landscape in One View

The system has three runtime layers:

1. **Frontend app layer**
   - React SPA with React Router.
   - Core root: `frontend/src/main.jsx`.
   - Router shell: `frontend/src/App.jsx`.
   - Profile state: `frontend/src/ProfileContext.jsx`.
   - API client: `frontend/src/api/client.js`.
   - Pages: `frontend/src/pages/`.
   - Components: `frontend/src/components/`.

2. **Backend API layer**
   - FastAPI app entry: `backend/app/main.py`.
   - Routers: `backend/app/routers/`.
   - Middleware: `backend/app/middleware.py`.
   - Public config endpoint: `backend/app/main.py` (`/api/v1/config`).

3. **Processing and persistence layer**
   - Services: `backend/app/services/`.
   - Models: `backend/app/models/`.
   - Database: `backend/app/db/database.py` and `backend/app/db/mongodb.py`.
   - Config: `backend/app/config.py`.

The frontend dev server proxies `/api` and `/data` to the backend in `frontend/vite.config.js`.

---

## 3. Features — Complete Catalog

### 3.1 Ingestion features
- File upload from the browser with dropzone, file input, extension check, and size check.
- Accepted formats: `.mp4`, `.avi`, `.mov`, `.webm`.
- Upload size limit defaults to 500 MB.
- Profile selection required before upload or practice recording.
- Upload progress bar during streaming upload.
- Optional profile scoping; missing profile resolves to the reserved **Unassigned** profile.

### 3.2 Practice recording features
- In-browser recording using `getUserMedia`.
- After recording, the captured file is fed into the same upload/analysis flow.
- Fallback to phone-camera pairing when no usable local camera is available.

### 3.3 Phone-camera pairing features
- Laptop creates a single-use pairing token and shows a QR code.
- Phone opens a mobile pairing view and records a take.
- Phone uploads straight into the same local pipeline.
- Token lifetime and single-use semantics.
- Token is URL-safe and never logged in full; logs use a digest prefix.

### 3.4 Analysis features
- Speech analysis:
  - Whisper transcription with word timestamps.
  - Filler-word detection with always-fillers and context-dependent fillers.
  - Long-pause detection.
  - Repetition detection with de-duplication.
  - Rolling windowed WPM and overall WPM.
- Visual analysis:
  - Eye-contact percentage and looking-away/looking-down ranges.
  - Head pose estimation and head-movement scoring.
  - Posture scoring with a trained classifier fallback to fixed thresholds.
  - Hand-gesture activity classification.
  - Delivery-confidence classification model.
- Fusion analysis:
  - SmartSpeak Index and grade.
  - Verbal, non-verbal, and ML-confidence sub-scores.
  - Compound-mistake correlation.
  - Improvement plan and focus goal.
  - Delivery dynamics.
  - AI rewrites.

### 3.5 Reporting features
- Processing status view with per-stage progress.
- Session report view with scores, mistakes, plan, timeline, transcript, delivery dynamics, and rewrites.
- Score-breakdown panel describing how the score was calculated.
- Interactive transcript with timestamped mistakes.
- Video player with seek support for timestamped moments.
- Timeline chart of WPM and events.
- Score trend chart across sessions.
- PDF/print-friendly report layout.

### 3.6 Workspace and navigation features
- Dashboard with profiles and scoreboard destinations.
- Profile picker and profile-first workspace.
- History view per profile.
- Compare view for two sessions.
- Scoreboard view.
- Settings view showing live backend configuration.
- Deep-linkable routes and recovery behavior for unknown routes.

### 3.7 Data-management features
- Profile CRUD with rename, create, delete.
- Profile deletion moves sessions to Unassigned instead of deleting them.
- Local persistence of sessions and profiles.
- 30-day media retention with analytics preserved.
- Upload rate limiting per client IP.

---

## 4. User Workflow — End to End

### 4.1 Normal file-upload flow
1. User opens the app.
2. Frontend loads profiles from `/api/v1/profiles` and restores the active profile from local storage.
3. User selects or creates a profile.
4. User goes to `/analyze` or uses the dashboard ingest action.
5. User chooses a file, drops it, or records.
6. Frontend uploads to `POST /api/v1/upload`.
7. Backend validates extension and container header, streams the file into staging with size enforcement, inserts a session document, and schedules background processing.
8. Backend returns a session id and upload status.
9. Frontend navigates to the session view and polls status.
10. Background processing extracts audio and frames, runs speech analysis and visual analysis, then fusion.
11. Frontend fetches the fusion report and renders the full report UI.

### 4.2 Practice-mode flow
1. User enters practice mode.
2. Frontend requests camera access.
3. If camera is unavailable, the UI falls back to phone pairing.
4. Otherwise the user records a take.
5. The recorded file is uploaded through the same ingest path as a file upload.
6. The rest of the flow is identical to the file-upload flow.

### 4.3 Phone-camera pairing flow
1. User starts phone-camera mode.
2. Backend creates a pairing token and returns a phone URL if the machine is reachable on the LAN.
3. Frontend renders the QR/paired URL and polls pairing status.
4. Phone opens the pairing page, records, and uploads.
5. Backend links the upload to the token, creates the session, runs processing, and marks the token used.
6. Laptop receive the session id and proceeds to the normal report flow.

### 4.4 Review and comparison flow
1. User opens history for a profile.
2. User reopens a past session or starts a comparison.
3. Comparison loads two completed sessions, validates same-profile ownership, and returns per-metric deltas and focus-goal progress.
4. User can navigate from a report to compare with the previous session.

---

## 5. Module Map — Every Major Piece and What It Does

### 5.1 Frontend modules

#### App shell
- `frontend/src/App.jsx`
  - Router setup and top-level layout.
  - Profile-switch behavior: switching profiles bounces session/compare views back to dashboard.
  - Routes:
    - `/` -> `/dashboard`
    - `/dashboard`
    - `/analyze`
    - `/analysis/:sessionId`
    - `/analysis/:sessionId/report`
    - `/history`
    - `/scoreboard`
    - `/settings`
    - `/compare`
    - `*` -> not-found recovery

- `frontend/src/main.jsx`
  - Mounts React.
  - Handles `/pair/:token` as a standalone phone-pairing view before the app shell.

#### Profile state
- `frontend/src/ProfileContext.jsx`
  - Active profile, profile list, and profile CRUD.
  - Persists active profile id to local storage.
  - Validates persisted profile id against server on load.
  - Refreshes profile list from `/api/v1/profiles`.
  - Create, rename, delete profiles through the API.

#### API client
- `frontend/src/api/client.js`
  - Single `apiFetch` helper.
  - Timeout, abort, JSON parsing, normalized `APIError` with status.
  - All backend calls route through here.

#### Pages
- `frontend/src/pages/DashboardPage.jsx`
  - Workspace header, profiles row, scoreboard destination, and secondary ingest action.
  - Shows profile cards with latest/best scores and trend.
  - Inline uploader when a profile is already selected.

- `frontend/src/pages/AnalyzePage.jsx`
  - Focused ingestion page with `VideoUploader`.

- `frontend/src/pages/SessionPage.jsx`
  - Backs `/analysis/:sessionId` and `/analysis/:sessionId/report`.
  - Uses `StatusTracker`.
  - “Compare with previous” finds the prior session from profile history and navigates to `/compare`.

- `frontend/src/pages/HistoryPage.jsx`
  - Profile-scoped recent/reopened sessions via `RecentReports`.

- `frontend/src/pages/ComparePage.jsx`
  - Side-by-side compare using `SessionCompare`.
  - Pair is driven by `?newer=&older=` query params.

- `frontend/src/pages/ScoreboardPage.jsx`
  - Renders `Scoreboard` component.

- `frontend/src/pages/SettingsPage.jsx`
  - Fetches `/api/v1/config` and renders live pipeline configuration.

#### Components
- `frontend/src/components/VideoUploader.jsx`
  - Dropzone, file input, validation, progress, profile selector, mode toggle, practice recorder, phone pair panel.

- `frontend/src/components/PracticeRecorder.jsx`
  - In-browser camera recording.

- `frontend/src/components/PhonePairPanel.jsx`
  - QR / phone URL panel for phone-camera flow.

- `frontend/src/components/PhonePair.jsx`
  - Standalone phone-side pairing view.

- `frontend/src/components/StatusTracker.jsx`
  - Central report shell.
  - Status polling, speech/visual/fusion data fetching.
  - Renders timeline, transcript, video player, score breakdown, improvement plan, delivery dynamics, rewrite callouts, previous session strip, etc.

- `frontend/src/components/ReportVideoPlayer.jsx`
  - Video player with seek and a context hook `useReportVideo`.

- `frontend/src/components/InteractiveTranscript.jsx`
  - Timestamped transcript with mistake markers and seek integration.

- `frontend/src/components/TimelineChart.jsx`
  - SVG session timeline with WPM curve and event lanes.

- `frontend/src/components/ScoreTrendChart.jsx`
  - Trend line across sessions for a profile/metric.

- `frontend/src/components/ScoreBreakdownPanel.jsx`
  - Renders the server `score_breakdown` payload.

- `frontend/src/components/ImprovementPlan.jsx`
  - Renders prioritized improvement actions.

- `frontend/src/components/DeliveryDynamics.jsx`
  - Renders energy curve, rhythm variety, momentum recovery.

- `frontend/src/components/Scoreboard.jsx`
  - Renders scoreboard rows.

- `frontend/src/components/RecentReports.jsx`
  - Reusable recent-session list for dashboard/history.

- `frontend/src/components/PreviousSessionStrip.jsx`
  - Compact previous-session context in a report.

- `frontend/src/components/ProfileSelector.jsx`
  - Profile picker used during ingestion.

- `frontend/src/components/ProfileProgress.jsx`
  - Profile progress summary rendering.

- `frontend/src/components/Header.jsx`
  - Top navigation, profile picker, global actions.

- `frontend/src/components/MetricInfoTip.jsx`
  - Small info tooltip component for metric explanations.

- `frontend/src/components/SessionCompare.jsx`
  - Compare UI for two sessions.

- `frontend/src/components/ErrorBoundary.jsx`
  - React error boundary wrapper.

- `frontend/src/components/mistakeText.jsx`
  - Human-friendly mistake description helpers.

- `frontend/src/components/Scoreboard.jsx`
  - Scoreboard list rendering.

### 5.2 Backend modules

#### App entry
- `backend/app/main.py`
  - FastAPI app, lifespan startup/shutdown.
  - Middleware wiring: security headers, rate limiting, gzip, CORS.
  - Static file mount for `/data`.
  - Router inclusion.
  - Public endpoints: `/health`, `/version`, `/api/v1/config`.
  - Pairing-token log scrubbing.

#### Middleware
- `backend/app/middleware.py`
  - `SecurityHeadersMiddleware`
  - `RateLimiterMiddleware` for upload endpoints.

#### Routers
- `backend/app/routers/upload.py`
  - `POST /api/v1/upload`

- `backend/app/routers/pairing.py`
  - `POST /api/v1/pairing`
  - `GET /api/v1/pairing/{token}`
  - `DELETE /api/v1/pairing/{token}`
  - `POST /api/v1/pairing/{token}/upload`

- `backend/app/routers/sessions.py`
  - `GET /api/v1/sessions/history`
  - `GET /api/v1/sessions/compare`
  - `GET /api/v1/sessions/{session_id}/status`

- `backend/app/routers/profiles.py`
  - `GET /api/v1/profiles`
  - `POST /api/v1/profiles`
  - `GET /api/v1/profiles/{profile_id}/summary`
  - `PATCH /api/v1/profiles/{profile_id}`
  - `DELETE /api/v1/profiles/{profile_id}`

- `backend/app/routers/scoreboard.py`
  - `GET /api/v1/scoreboard`

- `backend/app/routers/speech_analysis.py`
  - `GET /api/v1/sessions/{session_id}/speech-analysis`
  - `POST /api/v1/sessions/{session_id}/analyze-speech`

- `backend/app/routers/visual_analysis.py`
  - `GET /api/v1/sessions/{session_id}/visual-analysis`
  - `POST /api/v1/sessions/{session_id}/analyze-visual`
  - `GET /api/v1/sessions/{session_id}/confidence-analysis`

- `backend/app/routers/fusion.py`
  - `GET /api/v1/sessions/{session_id}/fusion-report`
  - `POST /api/v1/sessions/{session_id}/fuse`

- `backend/app/routers/media.py`
  - `GET /api/v1/sessions/{session_id}/video`
  - `GET /api/v1/sessions/{session_id}/video/status`

#### Services
- `backend/app/services/ingest.py`
  - Shared ingest: resolve profile, validate file, stage file, insert session document, dispatch processing.

- `backend/app/services/file_validator.py`
  - Extension and container-header validation.

- `backend/app/services/video_processor.py`
  - FFmpeg audio extraction with enhancement filter chain and fallbacks.
  - Frame extraction with FFmpeg and OpenCV fallback.
  - Auto-chains speech and visual analysis in parallel, then fusion.

- `backend/app/services/speech_analyzer.py`
  - Whisper transcription with faster-whisper or openai-whisper.
  - Filler detection with POS-aware context rules.
  - Long-pause detection.
  - Repetition detection with de-duplication.
  - WPM calculation.

- `backend/app/services/visual_analyzer.py`
  - Eye-contact and head-pose pass with MediaPipe FaceMesh and fallback.
  - Baseline-relative eye-contact calibration.
  - Posture and gesture pass with MediaPipe Pose/Hands and confidence model feature extraction.
  - Confidence classifier inference.
  - Head-movement scoring delegation to `head_movement.py`.
  - Background model loading for confidence and posture classifiers.

- `backend/app/services/head_movement.py`
  - Angular-velocity-based rapid-movement detection.
  - Spike rejection.
  - Event merging.
  - Stability scoring with provenance and coverage gates.

- `backend/app/services/fusion_engine.py`
  - Event correlation across speech and visual timelines.
  - Mistake detection with severity thresholds.
  - Composite scoring and SmartSpeak Index.
  - Score-breakdown construction for explainability.
  - Confidence reliability gating.
  - Gesture–speech correlation insights.
  - Fusion report assembly.
  - Background fusion processing orchestrator.

- `backend/app/services/delivery_dynamics.py`
  - Energy-curve peak placement.
  - Rhythm entropy.
  - Momentum recovery after pauses.

- `backend/app/services/improvement_plan.py`
  - Ranked improvement actions with drills derived from session numbers.
  - Focus goal selection.

- `backend/app/services/rewrite_engine.py`
  - Qualifying-mistake selection.
  - Clause extraction around a mistake timestamp.
  - Deterministic cleanup plus T5 grammar correction.
  - Graceful degradation when model is unavailable.

- `backend/app/services/profile_service.py`
  - Profile CRUD and migration.
  - Unassigned profile management.
  - Profile-id resolution for uploads.

- `backend/app/services/profile_stats.py`
  - Profile summary with latest/best/last-3 and metric chips.
  - Scoreboard ranking with visual-reliability exclusion.

- `backend/app/services/compare_service.py`
  - Metric snapshots and deltas.
  - Focus-goal progress.

- `backend/app/services/pairing.py`
  - In-memory pairing token store.
  - Token creation, lookup, expiry, upload claim/release/mark-done.
  - LAN URL detection and phone URL building.
  - Token scrubbing for logs.

- `backend/app/services/progress.py`
  - Per-session progress reporting and stage tracking.

- `backend/app/services/retention.py`
  - Scheduled media cleanup with analytics preservation.

#### Models
- `backend/app/models/session.py`
  - Status enum.
  - Speech, visual, confidence, fusion, comparison, and rewrite data models.

- `backend/app/models/profile.py`
  - Profile request/response models and constants such as the Unassigned profile name.

- `backend/app/models/pairing.py`
  - Pairing request/response models.

#### Database
- `backend/app/db/database.py`
  - `Database` interface and local async collection implementation.
  - Named collections for sessions and profiles.
  - Atomic JSON persist.
  - MongoDB-compatible query interface.

- `backend/app/db/mongodb.py`
  - Backward-compatible alias for `Database`.

---

## 6. Data Flow and Pipeline — Minute-by-Minute Operational Order

### 6.1 Ingest and staging
1. Client sends a multipart upload to `POST /api/v1/upload` with optional `profile_id`.
2. Backend resolves the profile:
   - Missing/empty -> Unassigned.
   - Unknown id -> 400.
3. Backend validates extension and container header via `file_validator.py`.
4. Backend streams the file to staging in chunks with a running size check.
5. If size exceeds the limit, staging is cleaned up and the request is rejected with 413.
6. On success, backend inserts a session document with status `uploaded` and dispatches `process_video_session` as a background task.
7. Backend returns the session id, file size, and upload timestamp.

### 6.2 Video processing
1. `process_video_session` fetches or recovers the session document.
2. Status moves to `processing`.
3. FFmpeg extracts audio to 16 kHz mono WAV using an enhancement filter chain:
   - highpass
   - afftdn noise reduction
   - lowpass
   - loudnorm
4. If the enhanced chain fails, backend falls back to highpass + loudnorm.
5. If that also fails, backend falls back to plain extraction.
6. FFmpeg extracts frames at the configured frame sample rate into the session’s processed frames directory.
7. If FFmpeg yields zero frames, OpenCV fallback decoding runs.
8. If no frames can be extracted, processing fails.
9. On success, status moves to `processed`, and speech + visual analysis are started concurrently.
10. When both analysis results are present, status becomes `ready_for_fusion` and fusion is auto-chained.

### 6.3 Speech analysis
1. `process_speech_analysis_session` locates the audio file.
2. Transcription runs off the event loop in a thread executor.
3. Whisper returns transcript text and word timestamps.
4. Filler words are detected with always-fillers plus POS-aware contextual rules.
5. Long pauses are detected from inter-word gaps.
6. Repetitions are detected with overlap de-duplication.
7. WPM data is calculated with rolling windows.
8. Average transcription confidence is recorded where available.
9. The speech analysis sub-document is written; status advances when visual analysis is also present.

### 6.4 Visual analysis
1. `process_visual_analysis_session` runs the eye-contact/head-pose pass and the posture/gesture/confidence pass.
2. Eye-contact pass:
   - Samples the video at the eye-contact sampling rate.
   - Uses MediaPipe FaceMesh with Haar fallback and a crop/upsample retry for missed faces.
   - Estimates head pose with solvePnP.
   - Classifies gaze per frame.
   - Optionally recalibrates gaze relative to the session median pose.
   - Aggregates eye-contact percentage and looking-away/looking-down ranges.
   - Computes head-movement data only from landmark-derived pose.
3. Posture/gesture pass:
   - Runs MediaPipe Pose and Hands on extracted frames.
   - Extracts posture features and runs the posture classifier when available.
   - Falls back to fixed shoulder/spine thresholds when the model is unavailable or fails.
   - Computes gesture activity and classification.
   - Extracts confidence-model features and runs the confidence classifier when available.
   - Records framing-reliability statistics for wrist/hip visibility.
4. Results are written back to the session document.

### 6.5 Fusion
1. `process_fusion_session` loads the session document.
2. It loads speech, visual, and confidence analyses.
3. It looks up the previous session’s focus goal for the same profile when available.
4. It runs the fusion report computation off the event loop.
5. The fusion report includes:
   - Mistakes
   - Scores and grade
   - Speech–gesture correlation
   - Improvement plan and focus goal
   - Delivery dynamics
   - Rewrites, when generated
   - Score breakdown
6. The report is persisted and status becomes `fusion_complete`.
7. Rewrites are generated in the background after the report is served.

### 6.6 Report retrieval and cost control
1. `GET /api/v1/sessions/{id}/fusion-report` returns the stored report.
2. For legacy reports missing newer fields, the endpoint backfills cheap fields inline:
   - improvement plan
   - focus goal
   - delivery dynamics
   - score breakdown
3. Expensive T5 rewrites are generated in a background task, not inline.
4. A per-session lock prevents duplicate computation from concurrent polls.
5. Once rewrites are attached, the pending flag is cleared.

---

## 7. Features Detail — What Each Feature Actually Does

### 7.1 Transcription
- Engine choice is configurable: faster-whisper by default, with openai-whisper fallback.
- faster-whisper uses CTranslate2 int8 on CPU and includes VAD filtering.
- VAD uses context padding so it does not trim the first/last words.
- Transcription is biased to preserve filler words via prompt and decoding settings.
- Word timestamps are taken from Whisper when available; otherwise tokens are distributed evenly across each segment.

### 7.2 Filler-word detection
- Always-fillers such as “um” and “uh” are flagged unconditionally.
- Contextual fillers such as “like”, “actually”, “basically”, and “you know” are classified with spaCy POS tagging and context rules.
- “Like” is not flagged when used as a verb or preposition.
- “Actually”/“basically” are flagged mainly when standalone or set off by commas.
- Multi-word fillers are detected first, then single-word fillers, with index de-duplication.

### 7.3 Pacing
- Overall WPM excludes long silences.
- Rolling windows are computed at a fixed window length and step.
- WPM target band for scoring is 130–160.

### 7.4 Long pauses and repetitions
- Long pauses are gaps above the configured threshold.
- Repetitions cover immediate repeated words and repeated short phrases within a forward window.
- Repetition detection de-duplicates overlapping spans so one repeated phrase yields one event.

### 7.5 Eye contact
- FaceMesh pose estimation with solvePnP.
- Haar cascade fallback when FaceMesh misses.
- Crop/upsample retry for missed faces.
- Baseline-relative recalibration is used by default to reduce camera-placement bias.
- Continuous gaze breaks are aggregated into ranges once they exceed the minimum duration.

### 7.6 Head movement
- Only landmark-derived pose produces a score.
- Rapid movement is detected by angular velocity between consecutive landmark samples.
- Single-sample spikes are rejected with net-displacement rules.
- Consecutive flagged samples within the merge window count as one event.
- Score is a stability ratio.
- Score is null when landmarks or coverage are insufficient.

### 7.7 Posture
- MediaPipe Pose landmarks drive shoulder tilt and spine angle.
- A trained posture classifier is used when available.
- Fixed thresholds are the fallback.
- Posture score is the percentage of good frames.

### 7.8 Gestures
- Gesture activity is based on wrist elevation and torso-relative motion.
- Clasped resting hands are suppressed.
- Classification is too_few / average / too_many based on active-hand percentage thresholds.

### 7.9 Confidence classifier
- A trained XGBoost-style model predicts per-frame confidence category.
- Frame scores are mapped from predicted probabilities.
- Session confidence score is the mean of frame scores.
- Framing-reliability statistics are recorded for gating.

### 7.10 Fusion scoring
- Three components: verbal 40%, non-verbal 40%, ML confidence 20%.
- If a component is unavailable or gated out, its weight is redistributed across the remaining components.
- Grade bands:
  - Executive: 85 and above
  - Polished: 70 to 84.9
  - Competent: 50 to 69.9
  - Needs Practice: below 50

### 7.11 Confidence gating
- Confidence is excluded when framing-visibility criteria fail.
- Failure criteria:
  - mean wrist visibility below 0.60, or
  - fewer than 70% of frames with both wrists above 0.3
- When excluded, its 20% weight is redistributed.
- Sessions without visibility stats keep historical behavior.

### 7.12 Compound mistakes
- Speech and visual events are merged into one timeline.
- Events within the correlation window are combined into compound mistakes.
- Severity depends on durations and co-occurrence.

### 7.13 Delivery dynamics
- Energy curve scores where the speaking-energy peak sits in the talk.
- Rhythm entropy measures variety in pace bands.
- Momentum recovery measures how fast pace returns after pauses, using each pause’s local baseline.

### 7.14 Improvement plan and focus goal
- Weakest metrics are ranked by impact.
- Each action includes a drill written from the session’s own numbers.
- The worst metric becomes the focus goal.
- Later sessions can show progress against the previous focus goal.

### 7.15 AI rewrites
- Only qualifying speech/compound mistakes with filler or repetition events are rewritten.
- Each clause is extracted around the mistake timestamp.
- Deterministic cleanup runs first.
- A local T5 model may refine grammar/fluency.
- Rewrites are stored separately and never modify the original transcript.

---

## 8. Models — What Exists, Where, and Why

### 8.1 Whisper
- Used for transcription.
- Default model is `base`.
- Engine default is faster-whisper with openai-whisper fallback.
- Loaded once and cached.

### 8.2 spaCy
- Used for POS tagging in contextual filler classification.
- Model is `en_core_web_sm`.
- Loaded once and cached.

### 8.3 Confidence classifier
- Trained model file: `models/confidence_model.pkl`.
- Used during visual analysis to produce a per-frame and session confidence score.
- Also supplies framing-reliability features.
- Loaded once and cached.

### 8.4 Posture classifier
- Trained model file: `models/posture_model.pkl`.
- Used to classify posture from geometric features.
- Falls back to fixed thresholds when missing or failing.
- Loaded once and cached.

### 8.5 T5 rewrite model
- Default checkpoint: `vennify/t5-base-grammar-correction`.
- Used to rewrite flagged speech segments.
- Loaded once and cached.
- Fully optional; failure results in an empty rewrite list.

### 8.6 Where models live
- `models/confidence_model.pkl`
- `models/posture_model.pkl`
- `models/confidence_model_report.md`
- `models/posture_model_report.md`
- `models/shap_summary.png`
- `models/posture_shap_summary.png`

Model directory is resolved from `MODELS_DIR` or falls back to the repository `models/` folder.

---

## 9. Algorithms and Calculations — The Core Math

### 9.1 Speaking duration and WPM
- Raw duration = last word end minus first word start, with a floor.
- Long-pause gaps are subtracted to get speaking duration.
- Overall WPM = total words divided by speaking duration in minutes.
- Windowed WPM counts words whose start falls in each window and converts to words per minute.

### 9.2 Filler ratio and filler score
- Filler ratio = filler count / total words.
- Filler sub-score = max(0, 100 - filler_ratio * 300).
- Example: 2% filler ratio gives 94.0; 10% gives 70.0.

### 9.3 WPM pacing score
- 100 when WPM is between 130 and 160.
- Below 130: 100 - 1.5 * (130 - WPM), floored at 0.
- Above 160: 100 - 1.5 * (WPM - 160), floored at 0.

### 9.4 Pause and repetition score
- Start at 100.
- Subtract pause deductions:
  - 2–4s: 5
  - 4–6s: 10
  - 6s or more: 15
- Subtract 5 per repetition count.
- Clamp at 0.

### 9.5 Verbal score
- Verbal = 0.40 * filler sub-score + 0.30 * WPM sub-score + 0.30 * pause sub-score.

### 9.6 Eye contact sub-score
- Eye contact sub-score = eye contact percentage clipped to 0–100.

### 9.7 Posture sub-score
- Posture sub-score = posture score clipped to 0–100 when frames were analyzed.
- Otherwise excluded and weight redistributed.

### 9.8 Gesture sub-score
- average -> 100
- too_few -> 60
- too_many -> 65
- else -> 80

### 9.9 Head movement sub-score
- Head sub-score = head movement score clipped to 0–100 when reliable.
- Otherwise excluded and weight redistributed.

### 9.10 Non-verbal score
- Standard weights: eye 0.35, posture 0.30, gesture 0.20, head 0.15.
- If posture or head is missing, the remaining weights are renormalized.
- Non-verbal = sum(weight * sub-score) / sum(active weights).

### 9.11 ML confidence sub-score
- Confidence sub-score = clip(classifier confidence score, 0, 100).
- Excluded when gating fails.

### 9.12 SmartSpeak Index
- Index = sum(weight * score) / sum active weights.
- Rounded to one decimal.

### 9.13 Grade mapping
- Executive if index >= 85.
- Polished if index >= 70.
- Competent if index >= 50.
- Otherwise Needs Practice.

### 9.14 Head pose
- solvePnP is used with six facial reference points and a fixed anthropometric model.
- Pitch, yaw, roll are extracted from the decomposed projection matrix.

### 9.15 Baseline-relative gaze
- Median pitch and yaw for the session are computed.
- Each frame is classified by deviation from that median.
- This reduces systematic bias from camera placement.

### 9.16 Head-movement velocity
- Angular displacement between consecutive landmark samples is computed in degrees.
- Velocity = displacement / time delta.
- Samples above the velocity threshold are flagged unless they are rejected as spikes.
- Consecutive flagged samples within the merge window become one event.
- Score = 100 * (1 - flagged samples / landmark samples).

### 9.17 Posture geometry
- Shoulder tilt from left/right shoulder delta.
- Spine angle from shoulder midpoint to hip midpoint.
- Posture score = good frames / analyzed frames.

### 9.18 Gesture activity
- Active frames are frames where a wrist is visible and above the desk/hip line and moving enough.
- Active percentage = active frames / total frames.
- Classification uses too-few and too-many percentage thresholds.

### 9.19 Confidence score mapping
- Per-frame score = 100 * P(Confident) + 50 * P(Neutral).
- Session score = mean frame score.

### 9.20 Delivery dynamics math
- Energy peak fraction = peak window index / (number of windows - 1).
- Peak placement score decays linearly with distance from ideal near 0.70.
- Rhythm entropy uses Shannon entropy over pace-band transitions, normalized by log2(3).
- Momentum recovery compares post-pause WPM to the pre-pause local baseline.

---

## 10. Scoring Breakdown Payload — The Explainability Contract

The backend builds a single `score_breakdown` object that the frontend renders as-is. It includes:
- Note that displayed values are rounded but scores/index come from unrounded values.
- Verbal section:
  - availability, weight, value
  - aggregation formula
  - sub-scores for filler, WPM, pause with inputs and formulas
- Non-verbal section:
  - availability, weight, value
  - aggregation formula, including redistribution wording when components are missing
  - sub-scores for eye contact, posture, gesture, head movement with inputs and formulas
- Confidence section:
  - availability, inclusion, weight, value, raw score
  - status and reason
  - gating criteria
  - formula
  - inputs such as wrist/hip visibility
- Fusion section:
  - component list with effective weights
  - total weight
  - formula
  - reweighted flag
  - value
- Grade section:
  - value, grade, thresholds, mapping rule

This is the one scoring explanation source; the UI does not recompute the formula.

---

## 11. Timeline, Trend, and Compare Computation Details

### 11.1 Timeline chart
- Built from speech analysis windowed WPM and event spans.
- Lanes commonly include WPM, pauses, looking away, posture, gestures, and mistake markers.
- WPM curve is drawn with the ideal band highlighted.

### 11.2 Score trend chart
- Uses profile-scoped session history.
- Plots a chosen metric across sessions.
- Supports latest and best context where available.

### 11.3 Compare
- Two completed sessions are compared only if they belong to the same profile.
- Metric snapshots are built from stored analyses and fusion report.
- Deltas are computed per metric with direction semantics:
  - Higher-is-better metrics improve when the value increases.
  - Lower-is-better metrics improve when the value decreases.
  - WPM is a band metric: closer to 130–160 is better.
- Focus-goal progress is derived from the older session’s focus goal.

---

## 12. Profile, History, and Scoreboard Rules

### 12.1 Profiles
- Profiles are the person-scope container for sessions.
- Names are unique case-insensitively.
- Names have maximum length limits.
- Unassigned is a reserved sink profile.

### 12.2 Profile summary
- Includes session count, latest index, best index, last-3 average, change vs previous.
- Includes metric chips with latest vs previous and direction.
- Includes focus goal and focus-goal progress if available.

### 12.3 Scoreboard eligibility
- Unassigned is excluded.
- Profiles with too few eligible sessions are excluded.
- A session is excluded from scoreboard ranking when:
  - face detection never succeeded or was never recorded, or
  - bad fallback + no-detection frames exceed the allowed ratio per analyzed frame-second.
- Ranking uses the average index of the last up to 3 eligible sessions.
- Ties are broken by session count, then name, then profile id.

---

## 13. Persistence — Minute Storage Detail

### 13.1 Session document
- Core fields include session id, profile id, original filename, upload timestamp, file size, content type, status, error reason, file path, audio path, frame count, media deleted flag.
- Sub-documents:
  - speech_analysis
  - visual_analysis
  - confidence_analysis
  - fusion_report

### 13.2 Profile document
- Core fields include profile id, name, created at.

### 13.3 Storage implementation
- Local async collection writes JSON atomically with a temp-file replace.
- Sessions and profiles are stored in separate named collections/files.
- The sessions collection supports a legacy fallback migration from `db_fallback.json`.
- MongoDB API compatibility is provided so the same code can run against MongoDB when available.

### 13.4 Retention
- A scheduler periodically removes media files older than the retention window.
- Analytics are preserved after cleanup.

---

## 14. API Surface — Every Endpoint and Its Job

### 14.1 Upload and pairing
- `POST /api/v1/upload`
  - Accepts video and optional profile id.
  - Validates, stages, records, and dispatches processing.
- `POST /api/v1/pairing`
  - Creates a pairing token and returns phone URL if reachable.
- `GET /api/v1/pairing/{token}`
  - Returns pairing status.
- `DELETE /api/v1/pairing/{token}`
  - Cancels a pairing.
- `POST /api/v1/pairing/{token}/upload`
  - Phone upload using the token; reuses ingest.

### 14.2 Sessions
- `GET /api/v1/sessions/history`
  - Lists sessions with optional profile filter, filename filter, completion filter, and limit.
- `GET /api/v1/sessions/compare`
  - Compares two completed sessions; enforces same profile.
- `GET /api/v1/sessions/{session_id}/status`
  - Returns status, progress stages, and media flags.

### 14.3 Profiles
- `GET /api/v1/profiles`
  - Lists profiles.
- `POST /api/v1/profiles`
  - Creates a profile.
- `GET /api/v1/profiles/{profile_id}/summary`
  - Returns profile progress summary.
- `PATCH /api/v1/profiles/{profile_id}`
  - Renames a profile.
- `DELETE /api/v1/profiles/{profile_id}`
  - Deletes a profile and reassigns sessions to Unassigned.

### 14.4 Scoreboard
- `GET /api/v1/scoreboard`
  - Returns ranked rows and metadata.

### 14.5 Analysis reads and triggers
- `GET /api/v1/sessions/{session_id}/speech-analysis`
- `POST /api/v1/sessions/{session_id}/analyze-speech`
- `GET /api/v1/sessions/{session_id}/visual-analysis`
- `POST /api/v1/sessions/{session_id}/analyze-visual`
- `GET /api/v1/sessions/{session_id}/confidence-analysis`
- `GET /api/v1/sessions/{session_id}/fusion-report`
- `POST /api/v1/sessions/{session_id}/fuse`

### 14.6 Media
- `GET /api/v1/sessions/{session_id}/video`
  - Streams stored video with HTTP range support.
- `GET /api/v1/sessions/{session_id}/video/status`
  - Returns whether the video is available.

### 14.7 System
- `GET /health`
- `GET /version`
- `GET /api/v1/config`
  - Returns non-secret analysis configuration for UI explanations.

---

## 15. Frontend Routing Map

- `/` -> dashboard redirect
- `/dashboard` -> workspace
- `/analyze` -> ingestion
- `/analysis/:sessionId` -> session status and report
- `/analysis/:sessionId/report` -> same session view, report renders when ready
- `/history` -> profile session history
- `/scoreboard` -> scoreboard
- `/settings` -> live config
- `/compare` -> side-by-side comparison
- `/pair/:token` -> standalone phone pairing view
- unknown paths -> recovery view

---

## 16. Component Inventory — What Each UI Piece Owns

- `VideoUploader`: upload, practice, phone-pairing entry, validation, progress, profile selection.
- `PracticeRecorder`: local camera recording.
- `PhonePairPanel`: QR/URL pairing panel on the laptop.
- `PhonePair`: phone-side pairing experience.
- `StatusTracker`: report orchestration, polling, and layout assembly.
- `ReportVideoPlayer`: video playback and seek state.
- `InteractiveTranscript`: timed transcript and mistake anchors.
- `TimelineChart`: session timeline visualization.
- `ScoreTrendChart`: across-session trend line.
- `ScoreBreakdownPanel`: score calculation explanation.
- `ImprovementPlan`: prioritized drills.
- `DeliveryDynamics`: energy, rhythm, momentum display.
- `Scoreboard`: ranked profile rows.
- `RecentReports`: session list.
- `PreviousSessionStrip`: prior-session context.
- `ProfileSelector`: ingestion profile picker.
- `ProfileProgress`: profile progress display.
- `Header`: app header and profile switcher.
- `SessionCompare`: compare view.
- `MetricInfoTip`: metric tooltip.
- `ErrorBoundary`: crash containment.
- `mistakeText`: description formatting helpers.

---

## 17. Configuration — Real Values and Where They Come From

### 17.1 Config source
- Runtime config is from `backend/app/config.py` and environment variables from `.env`.
- Public config is exposed by `/api/v1/config` so the UI never hardcodes thresholds.

### 17.2 Ingestion config
- Max upload size default: 500 MB.
- Allowed extensions default: `.mp4`, `.avi`, `.mov`, `.webm`.
- Frame sample rate default: 1.0 fps.
- Retention default: 30 days.

### 17.3 Audio config
- Audio enhancement is on by default.
- High-pass default: 80 Hz.
- Noise reduction default: 12 dB.
- Low-pass default: 8000 Hz.
- Whisper model default: `base`.
- Whisper beam size default: 1.
- Condition-on-previous-text default: false.

### 17.4 Speech thresholds
- Always-fillers default: “um”, “uh”.
- Contextual fillers default: “like”, “actually”, “basically”, “you know”.
- Long-pause threshold default: 2.0 seconds.
- WPM window default: 15.0 seconds.
- WPM step default: 5.0 seconds.

### 17.5 Vision thresholds
- Eye-contact sampling default: 2.5 fps.
- Eye-contact max workers default: 3.
- Looking-away minimum duration default: 2.0 seconds.
- Posture shoulder-tilt threshold default: 10.0 degrees.
- Posture spine-angle threshold default: 15.0 degrees.
- Gesture too-few threshold default: 15.0%.
- Gesture too-many threshold default: 60.0%.
- Head-movement velocity threshold default: 45.0 deg/s.
- Head-movement event merge default: 1.0 seconds.
- Head-movement spike reject default: 8.0 degrees.
- Minimum landmark samples default: 8.
- Minimum coverage default: 10.0%.
- Baseline-relative eye contact default: true.
- Yaw tolerance default: 8.0 degrees.
- Pitch-down tolerance default: 10.0 degrees.

### 17.6 Pairing config
- Token TTL default: 600 seconds.
- Frontend port default: 5173.
- LAN base URL is optional.

### 17.7 Rewrite config
- Rewrites enabled by default.
- Default model: `vennify/t5-base-grammar-correction`.
- Input prefix default: `grammar: `.
- Prewarm enabled by default.

---

## 16. Charts and Diagrams to Include in the Final Docset

### 16.1 System architecture diagram
- Frontend, API layer, service layer, model layer, persistence layer.
- Show data flow from upload through processing to report and UI.

### 16.2 Session lifecycle sequence diagram
- Upload -> staging -> processing -> speech + visual -> fusion -> report -> polling.

### 16.3 Ingestion and extraction diagram
- File validation, streaming staging, audio extraction, frame extraction, fallbacks.

### 16.4 Audio preprocessing diagram
- Highpass, afftdn, lowpass, loudnorm chain and fallbacks.

### 16.5 Speech metrics pipeline diagram
- Transcription -> filler detection, pause detection, repetition detection, WPM.

### 16.6 Visual pipeline diagram
- Eye/head pass and posture/gesture/confidence pass, with fallbacks and model inference.

### 16.7 Head-pose diagram
- solvePnP reference points, camera matrix, and pitch/yaw/roll extraction.

### 16.8 Posture geometry diagram
- Shoulder tilt and spine angle vectors.

### 16.9 Confidence feature diagram
- Per-frame feature extraction and probability-to-score mapping.

### 16.10 Multimodal correlation diagram
- Timestamp overlap window and compound-mistake formation.

### 16.11 Delivery dynamics diagram
- Energy envelope, pace-band transitions, and post-pause recovery.

### 16.12 Score fusion diagram
- Component weights, missing-data redistribution, and index/grade mapping.

### 16.13 Score-breakdown payload diagram
- How the server explanation is structured and rendered.

### 16.14 Timeline and trend chart renderings
- Example WPM curve, event lanes, and trend line.

### 16.15 Entity-relationship diagram
- Profiles and sessions with ownership and report sub-documents.

### 16.16 API flow diagram
- Endpoint-to-service routing and key request/response shapes.

---

## 18. Files and Directories — Complete Reference Map

### Repository root
- `.env`
- `.env.example`
- `.gitignore`
- `README.md`
- `requirements.txt` (backend dependencies)
- `frontend/package.json`
- `frontend/vite.config.js`
- `frontend/index.html`
- `frontend/src/main.jsx`
- `frontend/src/App.jsx`
- `frontend/src/index.css`
- `frontend/src/api/client.js`
- `frontend/src/ProfileContext.jsx`
- Backend app: `backend/app/`
- Backend tests: `backend/tests/`
- Frontend source: `frontend/src/`
- Frontend tests: `frontend/src/test/`
- Local models: `models/`
- Local data: `backend/data/`

### Backend app tree
- `backend/app/main.py`
- `backend/app/config.py`
- `backend/app/middleware.py`
- `backend/app/db/database.py`
- `backend/app/db/mongodb.py`
- `backend/app/routers/*.py`
- `backend/app/services/*.py`
- `backend/app/models/*.py`

### Frontend tree
- `frontend/src/pages/*.jsx`
- `frontend/src/components/*.jsx`
- `frontend/src/test/*.jsx`
- `frontend/src/test/setup.js`

---

## 19. Testing and Verification — What Is Covered

### 19.1 Backend tests
- Pipeline integration tests
- Fusion engine tests
- Fusion explainability tests
- Speech analysis tests
- Visual analysis tests
- Confidence pipeline tests
- Confidence score tests
- Pairing tests
- Profile tests
- Profile stats tests
- Retention tests
- Rewrite engine tests
- Config endpoint tests
- Middleware tests
- Manual verification helper

### 19.2 Frontend tests
- Component render tests
- Profile tests
- Routing tests
- Score explainability tests
- Session isolation tests

### 19.3 Lint and build
- Frontend ESLint
- Frontend vitest
- Frontend build

---

## 20. Security, Privacy, and Operational Safeguards

- Uploads are size-checked while streaming.
- Upload endpoints are rate-limited per client IP.
- Security headers are added to responses.
- CORS is configurable.
- Pairing tokens are single-use, time-limited, and scrubbed from logs.
- Localhost is not encoded into phone URLs.
- Video and audio stay local by design.
- Media is cleaned up after retention period; analytics are preserved.
- Profile deletion preserves sessions by reassigning them to Unassigned.
- Compare endpoints enforce same-profile ownership.
- Scoreboard excludes Unassigned and unreliable sessions.

---

## 21. Known Implementation Boundaries

- Single speaker, English only.
- Local/CPU execution.
- Local storage only in this repository’s default configuration.
- Head-movement detection depends on landmark coverage.
- Eye-contact calibration is baseline-relative when enabled.
- Some visual components can be missing; scoring redistributes weights rather than failing.
- Rewrite generation is optional and can be empty if the model is unavailable.
- Pairing depends on LAN reachability for the QR phone flow.

---

## 22. How to Read This Documentation Set

- Start with Section 1–3 for what the system is and its features.
- Read Section 4 for the user journey.
- Read Section 5 for the module map.
- Read Section 6 for the processing order.
- Read Section 9 for the calculations.
- Read Section 10 for the score-explanation contract.
- Read Section 12 for profile/scoreboard rules.
- Read Section 14 for the API.
- Use Section 17’s charts as the visual companion to the text.

---

*End of SmartSpeak end-to-end documentation.*
