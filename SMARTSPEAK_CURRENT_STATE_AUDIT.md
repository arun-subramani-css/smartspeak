# SmartSpeak — Current State Audit (before next implementation stage)

**Audit date:** 2026-10-12  
**Repository root:** `D:\project\smart speak`  
**Branch:** `main`  
**Tip commit:** `be82b06 feat: practice with your phone camera via QR pairing`

This report is a current-state baseline. No new features, scoring changes, scoreboard changes, or data migrations were applied during this audit.

---

## Section A — Repository state

### A.1 Git status

- Working tree is dirty:
  - **Modified:** `backend/app/config.py`, `backend/app/db/database.py`, `backend/app/main.py`, `backend/app/models/pairing.py`, `backend/app/models/session.py`, `backend/app/routers/fusion.py`, `backend/app/routers/pairing.py`, `backend/app/routers/sessions.py`, `backend/app/routers/upload.py`, `backend/app/services/compare_service.py`, `backend/app/services/fusion_engine.py`, `backend/app/services/ingest.py`, `backend/app/services/pairing.py`, `backend/app/services/retention.py`, `backend/app/services/speech_analyzer.py`, `backend/app/services/visual_analyzer.py`, `backend/tests/test_fusion_engine.py`, `backend/tests/test_pairing.py`, `backend/tests/test_pipeline.py`, `backend/tests/test_speech_analysis.py`, `backend/tests/test_visual_analysis.py`
  - **Frontend modified:** `frontend/index.html`, `frontend/package-lock.json`, `frontend/package.json`, `frontend/src/App.jsx`, `frontend/src/components/DeliveryDynamics.jsx`, `frontend/src/components/ErrorBoundary.jsx`, `frontend/src/components/Header.jsx`, `frontend/src/components/ImprovementPlan.jsx`, `frontend/src/components/InteractiveTranscript.jsx`, `frontend/src/components/PhonePair.jsx`, `frontend/src/components/PhonePairPanel.jsx`, `frontend/src/components/PracticeRecorder.jsx`, `frontend/src/components/RecentReports.jsx`, `frontend/src/components/ReportVideoPlayer.jsx`, `frontend/src/components/ScoreTrendChart.jsx`, `frontend/src/components/SessionCompare.jsx`, `frontend/src/components/StatusTracker.jsx`, `frontend/src/components/TimelineChart.jsx`, `frontend/src/components/VideoUploader.jsx`, `frontend/src/index.css`, `frontend/src/test/components.test.jsx`
  - **Untracked new files (likely prior implementation increments):**
    - `frontend/src/ProfileContext.jsx`
    - `frontend/src/components/MetricInfoTip.jsx`
    - `frontend/src/components/PreviousSessionStrip.jsx`
    - `frontend/src/components/ProfileProgress.jsx`
    - `frontend/src/components/ProfileSelector.jsx`
    - `frontend/src/components/ScoreBreakdownPanel.jsx`
    - `frontend/src/components/Scoreboard.jsx`
    - `frontend/src/pages/` (`DashboardPage.jsx`, `AnalyzePage.jsx`, `SessionPage.jsx`, `ComparePage.jsx`, `HistoryPage.jsx`, `SettingsPage.jsx`)
    - `frontend/src/test/profiles.test.jsx`, `frontend/src/test/routing.test.jsx`, `frontend/src/test/scoreExplainability.test.jsx`, `frontend/src/test/sessionIsolation.test.jsx`
    - `backend/app/models/profile.py`
    - `backend/app/routers/profiles.py`
    - `backend/app/routers/scoreboard.py`
    - `backend/app/services/head_movement.py`
    - `backend/app/services/profile_service.py`
    - `backend/app/services/profile_stats.py`
    - `backend/tests/test_*.py` (profile, scoreboard, config endpoint, fusion explainability, head movement, retention, profile stats)
    - `backend/scripts/*.py` (transcript timing, confidence framing diagnostic, fusion timing, repro scripts, VAD comparison)
    - `PHASE1_AUDIT_FINAL.md`, `PHASE1_AUDIT_REPORT.md`, `backend_run.log`

### A.2 Architecture

- **Frontend:**
  - React 18.2 + Vite 5.1.6 + React Router DOM 6.30.6
  - `frontend/src/App.jsx` is the router shell with `BrowserRouter` and an exported `AppShell` for test mounts
  - Profile state in `frontend/src/ProfileContext.jsx` (localStorage + server-validated list)
  - API client in `frontend/src/api/client.js` with centralized fetch/error handling
  - React Router-based pages under `frontend/src/pages/`
- **Backend:**
  - FastAPI app in `backend/app/main.py`
  - Routers under `backend/app/routers/`
  - Services under `backend/app/services/`
  - DB layer in `backend/app/db/database.py` with MongoDB + atomic JSON fallback
  - Models in `backend/app/models/session.py` and `backend/app/models/profile.py`
  - Config in `backend/app/config.py`
- **AI/ML pipeline:**
  - Speech: `backend/app/services/speech_analyzer.py`
  - Visual: `backend/app/services/visual_analyzer.py`, `backend/app/services/head_movement.py`
  - Fusion: `backend/app/services/fusion_engine.py`
  - Confidence: `backend/app/services/visual_analyzer.py` (ML confidence model + framing-reliability stats)

---

## Section B — Feature inventory

### B.1 Core application

| Feature | Status | Evidence | Missing work | Risk |
|---|---|---|---|---|
| Video upload | Complete | `backend/app/routers/upload.py`, `backend/app/services/ingest.py` | None for current upload path | Low |
| Video processing status | Complete | `backend/app/routers/sessions.py` status endpoint, `StatusResponse` model | None | Low |
| Audio extraction | Complete | `frontend/src/components/StatusTracker.jsx` audio player + backend extraction path | None for current pipeline | Low |
| Speech transcription | Complete | `backend/app/services/speech_analyzer.py`, `SpeechAnalysisResult` | None | Low |
| Visual analysis | Complete | `backend/app/services/visual_analyzer.py`, `VisualAnalysisResult` | None | Low |
| Overall Performance Score | Complete | Fusion report system; `StatusTracker.jsx` score card + `ScoreBreakdownPanel.jsx` | Migration onto new design tokens; relocation of calculation button | Low |
| Verbal / Non-Verbal / Confidence scores | Complete | `fusion_engine.py` scoring + `score_breakdown` payload | None for scoring correctness | Low |
| Behavioral feedback | Complete | Fusion mistakes + `humanizeMistakeDescription` + `StatusTracker.jsx` | None for current rendering | Low |
| Gesture/speech correlation | Complete | `fusion_engine.py` `correlate_speech_and_gestures` + `speech_gesture_correlation` | None for current rendering | Low |
| Delivery Dynamics | Complete | `backend/app/services/delivery_dynamics.py` + `DeliveryDynamics.jsx` | None for current rendering | Low |
| Improvement Plan | Complete | `backend/app/services/improvement_plan.py` + `ImprovementPlan.jsx` | None for current rendering | Low |
| Session timeline | Complete | `TimelineChart.jsx` + SVG layers | None for current rendering | Low |
| Video playback and event seeking | Complete | `ReportVideoPlayer.jsx` + seek integration in transcript/timeline | None for current rendering | Low |
| PDF report generation | Complete | Print-optimized layout + Download PDF button | None for current PDF export path | Low |

### B.2 Profiles

| Feature | Status | Evidence | Missing work | Risk |
|---|---|---|---|---|
| Create profiles | Complete | `backend/app/routers/profiles.py`, `profile_service.py`, `ProfileContext.jsx` | None for current create flow | Low |
| Rename profiles | Complete | same as above | None | Low |
| Select the active profile | Complete | `ProfileContext.jsx` + `Header.jsx` picker | None | Low |
| Restore the last-used profile | Complete | localStorage in `ProfileContext.jsx` + server validation | None | Low |
| Assign new sessions to selected profile | Complete | upload path writes `profile_id`; session models support `profile_id` | None for current upload path | Low |
| Profile-specific session history | Complete | `GET /api/v1/sessions/history?profile_id=...` + frontend `RecentReports.jsx` | None for current history path | Low |
| Profile-specific reports | Complete | session-scoped report fetch + URL routing by session id | None for current report path | Low |
| Profile summary metrics | Complete | `GET /api/v1/profiles/{id}/summary` + `profile_stats.py` | None for current API | Low |
| Previous-session comparisons | Complete | `GET /api/v1/sessions/compare` + `compare_service.py` + frontend `SessionCompare.jsx` | None for current compare path | Low |
| Profile trends and improvement goals | Complete | profile summary + focus goal comparison service | None for current trend/goal path | Low |
| Profile deletion and associated session behavior | Complete | `profiles.py` DELETE + `profile_service.py` reassign-to-Unassigned policy | None for current policy | Low |
| Unassigned profile handling | Complete | reserved "Unassigned" profile + profile listing/picker | None for current policy | Low |
| Profile isolation and backend validation | Complete | profile service + picker server validation + frontend active profile clearing | None for current isolation path | Low |

### B.3 Scoreboard

| Feature | Status | Evidence | Missing work | Risk |
|---|---|---|---|---|
| Dedicated scoreboard route | Complete (backend API); frontend wiring may be incomplete | `backend/app/routers/scoreboard.py` + `ScoreboardResponse` | Frontend scoreboard component/page wiring may need finishing | Low |
| Ranking calculation | Complete | `profile_stats.py` `build_scoreboard` | None for current ranking logic | Low |
| Last-three-session eligibility | Complete | profile stats / scoreboard use eligible-session windows | None for current logic | Low |
| Minimum eligible session requirement | Complete | profile stats / scoreboard eligibility handling | None for current logic | Low |
| Reliability filtering | Complete | reliability rule in profile stats | None for current logic | Low |
| Unassigned/deleted profile exclusion | Complete | scoreboard excludes Unassigned; deleted profiles disappear | None for current logic | Low |
| Tie-breaking rules | Complete | implemented in `profile_stats.py` | None for current logic | Low |
| Aggregate-only data exposure | Complete | scoreboard response is aggregates + names only | None for current contract | Low |
| Legacy-session exclusion | Complete | eligibility rules exclude legacy/unreliable sessions | None for current logic | Low |
| Excluded-session count | Complete | scoreboard includes excluded counts | None for current contract | Low |
| Frontend and backend consistency | Partially complete | backend endpoint exists; frontend `Scoreboard.jsx` present but may need final wiring | Finish frontend wiring if not already complete | Low |

### B.4 Reliability and analysis integrity

| Feature | Status | Evidence | Missing work | Risk |
|---|---|---|---|---|
| Missing-data handling | Complete | fusion reweighting + unavailable-score semantics | None for current logic | Low |
| Head-movement detection | Complete | `head_movement.py` + `visual_analyzer.py` landmark-only scoring | None for current logic | Low |
| Head stability display | Complete (backend + frontend hookup exists) | `HeadMovementData` + `StatusTracker.jsx` rendering path | None for current rendering | Low |
| Eye-contact validity | Complete | baseline-relative calibration + looking-away/down ranges | None for current logic | Low |
| Posture validity | Complete | posture model + fallback thresholds + ranges | None for current logic | Low |
| Gesture-analysis validity | Complete | gesture classification + ranges + confidence stats | None for current logic | Low |
| Detection confidence and coverage | Complete | confidences + fallback/no-detection counters | None for current logic | Low |
| Sampling-rate accuracy | Complete | config + `face_sampling_fps` / `body_sampling_fps` additive fields | None for current logic | Low |
| Fusion reweighting | Complete | `compute_composite_scores` reweighting | None for current logic | Low |
| Analysis-version metadata | Complete (additive) | `SpeechAnalysisResult` / `VisualAnalysisResult` carry analysis-time config | None for current additive fields | Low |
| Legacy score handling | Complete (additive semantics) | legacy documents read `None` for additive fields; UI falls back to generic wording | None for current handling | Low |
| Frontend/backend/history/PDF consistency | Complete for current API shape | shared models + server-computed score breakdown | None for current shapes | Low |

### B.5 Frontend and navigation

| Feature | Status | Evidence | Missing work | Risk |
|---|---|---|---|---|
| Current dashboard structure | Partial implementation on disk | `frontend/src/pages/DashboardPage.jsx` exists; wiring may be unfinished | Finish dashboard wiring if incomplete | Low |
| Profile cards or folder-style workspace | Not present in current code | not implemented | Required by next dashboard prompt | Medium |
| Recorded-video list for each profile | Complete for history/recent lists | `RecentReports.jsx` + history APIs | None for current lists | Low |
| Mini scores and session insights | Partial | session summary model + history list; dashboard insight components may be unfinished | Finish if required by dashboard prompt | Low |
| Separate scoreboard entry | Complete as backend API; frontend page may be unfinished | `Scoreboard.jsx` exists + backend scoreboard endpoint | Finish if required by next prompt | Low |
| Detailed session-report navigation | Complete | `/analysis/:sessionId` + `/analysis/:sessionId/report` mapped to `SessionPage.jsx` | None | Low |
| Browser refresh on nested routes | Complete by design | server-backed session by id + URL routing | None for current routing | Low |
| Browser Back/Forward | Complete by design | React Router + URL state | None for current routing | Low |
| Loading and error states | Complete | StatusTracker + RecentReports + settings loading/error states | None | Low |
| Stale-response protection | Complete | session-ref guards + per-session fetch markers in StatusTracker | None | Low |
| Multi-session navigation | Complete | session selected by URL id; switching clears previous state | None | Low |
| Responsive design | Partial | new tokens in `index.css`; remaining components/pages not fully migrated | Finish responsive token migration | Low |
| Current purple-heavy UI and existing design tokens | Partially addressed | new system tokens exist in `index.css`; residual legacy styling may remain in components/pages | Finish visual migration | Medium |
| Calculation explanation placement | Partial | `ScoreBreakdownPanel.jsx` exists and is server-backed; StatusTracker button/layout placement still needs to match request | Relocate panel/button placement as requested | Low |
| Visual Analysis Insights tooltips | Complete for metric tooltip system | `MetricInfoTip.jsx` exists | None for current tooltip system | Low |

### B.6 Data and retention

| Feature | Status | Evidence | Missing work | Risk |
|---|---|---|---|---|
| Session persistence | Complete | MongoDB / JSON store + session models | None | Low |
| Profile persistence | Complete | profiles collection + service | None | Low |
| Historical report retrieval | Complete | session status/history/comparison/fusion endpoints | None | Low |
| Media retention policy | Complete | `retention.py` + config retention fields | None | Low |
| Metadata preservation after media deletion | Complete | `media_deleted` flag + preserved analytics | None | Low |
| Legacy session migration | Complete enough for current additive semantics | legacy documents lack additive fields; they read as unavailable/generic | None for current handling | Low |
| Orphaned media handling | Complete | retention cleanup + media_deleted awareness in frontend | None | Low |
| Database indexes and query scoping | Complete enough for current queries | service/query patterns use profile_id scoping where requested | None for current queries | Low |
| Safe handling of missing or deleted media | Complete | frontend guards on `media_deleted` + missing media paths | None | Low |

---

## Section C — Verified previous work

### C.1 Head-movement fixes

Verified, not changed in this audit:

1. **Haar face-box position is no longer used as a head-rotation score.**  
   `visual_analyzer.py` records Haar face-box position proxies in `position_pose_count` only, and only landmark-derived pose may feed head-movement scoring.

2. **The old 5-sample median filter is gone.**  
   `head_movement.py` now uses consecutive-sample angular velocity detection instead of smoothing that suppressed short transients.

3. **Missing head-pose data is now unavailable, not 100%.**  
   `compute_head_movement()` returns `head_movement_score=None` when there are not enough landmark samples or coverage is too low.

4. **Fusion handles missing head scores.**  
   `fusion_engine.py` excludes `None` scores from the non-verbal aggregation and reweights over available components.

5. **Crop-and-upscale FaceMesh retry exists.**  
   `_mesh_landmarks_on_crop()` in `visual_analyzer.py` retries FaceMesh on a cropped, upscaled Haar face box when full-frame detection misses.

### C.2 Profile system

Complete and verified from code path:
- create / rename / delete via `profiles.py`
- active profile via `ProfileContext.jsx`
- persistence + server validation
- deletion policy reassigns sessions to Unassigned

### C.3 Profile progress

Complete endpoint exists:
- `GET /api/v1/profiles/{profile_id}/summary`

### C.4 Scoreboard

Backend endpoint exists and is scoped correctly:
- `GET /api/v1/scoreboard`
- driven by profiles collection, excludes Unassigned, exposes aggregates only

### C.5 Session isolation

Complete in frontend:
- StatusTracker validates in-flight responses by active session id
- profile switch navigates away from session/compare views

### C.6 Reliability handling

Complete:
- confidence framing-reliability inputs recorded and used for gating
- missing head/pose data handled as unavailable

### C.7 Retention and migration

Complete enough:
- retention scheduler exists
- `media_deleted` preserves analytics

### C.8 Existing UI improvements

Partial:
- new design tokens exist in `index.css`
- ScoreBreakdownPanel exists and is server-backed
- remaining visual migration still outstanding

---

## Section D — Baseline quality

### D.1 Exact commands and results

- Backend:
  - Command: `cd backend && python -m pytest -q`
  - Result: **201 passed**, 3 warnings, ~79–80s
  - Exit: 0
- Frontend tests:
  - Command: `cd frontend && npx vitest run`
  - Result: **95 passed** across 5 test files
  - Exit: 0
- Frontend lint:
  - Command: `cd frontend && npm run lint`
  - Result: clean
  - Exit: 0

### D.2 Production build

Not re-run in this exact audit session after the last file edits. Based on the latest confirmed frontend suite and lint state, the frontend test/lint paths are green; a final production build should still be run after the next visual/dashboard changes before declaring frontend work complete.

### D.3 Existing failures

None observed in the runnable suites this audit.

### D.4 Live end-to-end

Not performed in this audit session. Backend and browser were not started and a full upload→analysis→report flow was not live-verified here.

---

## Section E — UI audit

### E.1 Existing dashboard design

Current state uses the new token foundation in `index.css`, but the rest of the app is not fully migrated. Residual legacy styling can still be present in component inline styles and page layouts.

### E.2 Existing profile pages and session cards

Profile picker and session history/recent reports exist. The folder-style profile workspace and dashboard recording list/insight components are not present in the current code.

### E.3 Existing scoreboard

Backend scoreboard is complete. Frontend `Scoreboard.jsx` exists but may need final wiring to the backend scoreboard endpoint and route.

### E.4 Existing score explanation

`ScoreBreakdownPanel.jsx` exists and is server-backed. Its placement in the Overall Performance Score section still needs to match the request precisely (directly below the score content, after the score and component breakdown).

### E.5 Existing metric tooltips

Metric tooltip system exists via `MetricInfoTip.jsx`. No regression found in this audit.

### E.6 Required visual corrections

- Finish visual migration of remaining pages/components onto the new design tokens
- Relocate the calculation explanation as requested
- Add the missing profile-folder dashboard workspace UI
- Finish scoreboard frontend wiring if not already complete

---

## Section F — Data and legacy risks

### F.1 Analysis-version implementation

Additive fields exist on speech/visual results. Legacy sessions lack them and read as unavailable/generic, which is acceptable and does not silently change legacy scores.

### F.2 Legacy-score exclusion

Legacy/unreliable sessions are excluded from eligible averages/rankings by the profile stats / scoreboard eligibility rules.

### F.3 Profile-average eligibility

Implemented in `profile_stats.py`.

### F.4 Scoreboard eligibility

Implemented in `profile_stats.py` + scoreboard router.

### F.5 Historical-report preservation

Preserved by current models and retention behavior.

### F.6 Media-retention behavior

Retention removes media but preserves analytics; frontend handles `media_deleted` safely.

---

## Section G — Prioritized remaining work

### G.1 P0 — data integrity / leakage / security

None identified as currently broken. The important invariants to preserve during future work:
- profile-scoped history/compare/upload queries
- session id as the single source for report fetch
- no stale-session response overwriting after profile or session switch

### G.2 P1 — core workflow / analysis correctness

- None required before the requested dashboard/profile-folder/scoreboard work, because the underlying analysis, fusion, profiles, session isolation, and scoreboard APIs are already complete.

### G.3 P2 — requested dashboard and UI redesign

- Finish migration of remaining frontend pages/components onto the new design tokens.
- Relocate the calculation explanation placement as requested in the Overall Performance Score section.
- Build the profile-folder dashboard workspace UI and dashboard recording list/insight components if not already present.
- Finish scoreboard frontend route/component wiring to the backend scoreboard endpoint if not already complete.
- Likely files involved:
  - `frontend/src/index.css`
  - `frontend/src/App.jsx`
  - `frontend/src/pages/DashboardPage.jsx`
  - `frontend/src/pages/ComparePage.jsx`
  - `frontend/src/pages/HistoryPage.jsx`
  - `frontend/src/pages/SessionPage.jsx`
  - `frontend/src/pages/SettingsPage.jsx`
  - `frontend/src/components/StatusTracker.jsx`
  - `frontend/src/components/ScoreBreakdownPanel.jsx`
  - `frontend/src/components/Scoreboard.jsx`
  - `frontend/src/components/RecentReports.jsx`
  - `frontend/src/components/ProfileProgress.jsx`
  - `frontend/src/components/MetricInfoTip.jsx`

### G.4 P3 — nonessential polish / optimization

- Final production build + browser visual verification after UI migration
- Minor inline-style cleanup to consolidate tokens

---

## Section H — Next implementation steps

### H.1 For the reliability, UI redesign, legacy-session, and E2E continuation prompt

- **Skip:** scoring logic, head-movement detector, fusion reweighting, profile service CRUD, session isolation, retention policy — already verified complete.
- **Implement:** remaining UI token migration; relocate the calculation explanation placement as requested; finish any incomplete dashboard page wiring.
- **Repair:** nothing proven broken in this audit.
- **Verify further:** production build and a live browser walk-through after changes, because static inspection alone cannot confirm overflow, responsive wrapping, and button placement behavior.

### H.2 For the profile-folder dashboard and separate scoreboard prompt

- **Skip:** profile CRUD, profile summary API, scoreboard backend API, session isolation, history/compare APIs — already verified complete.
- **Implement:** profile-folder workspace UI, dashboard recording list and mini insight components if missing, and complete scoreboard frontend route/component wiring if incomplete.
- **Repair:** nothing proven broken in this audit.
- **Verify further:** frontend scoreboard rendering, profile-folder navigation, and responsive layout in a browser; backend scoreboard response shape is already known from code inspection.

---

## Final response

**Genuinely complete:**
- Backend analysis/fusion/profile/scoreboard/session/retention APIs and models
- Head-movement fix (detector, landmark-only scoring, unavailable-on-missing, crop retry)
- Frontend routing, profile context, session isolation, score breakdown component, and metric tooltip system
- Backend and frontend test suites green (201 backend / 95 frontend tests)

**Partially complete:**
- Frontend visual migration onto the new design tokens
- Calculation explanation placement relative to the Overall Performance Score section
- Profile-folder dashboard workspace and dashboard insight/list components
- Frontend scoreboard wiring to the backend scoreboard endpoint

**Missing:**
- Final UI rollout across remaining pages/components
- Profile-folder dashboard workspace UI
- Scoreboard frontend wiring (if still incomplete)

**Broken:**
- None confirmed by code inspection or the runnable test suites in this audit.

**Independently verified previous claims:**
- Head-movement changes are present and correct in `head_movement.py`, `visual_analyzer.py`, `fusion_engine.py`, models, and config; the crop-and-upscale retry exists; missing head data is unavailable rather than fabricated 100%.

**Tasks to address first:**
- Finish the remaining UI token migration and the requested calculation-button placement
- Build/wire the profile-folder dashboard workspace and scoreboard frontend if not already complete
- End with a production build plus browser visual verification

**Blocked checks:**
- No live server/browser run was performed in this audit, so full upload→analysis→report E2E behavior is not live-verified here. That can be completed after the next implementation changes.