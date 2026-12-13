# Phase 1 - Audit Report: SmartSpeak Repository

**Date:** October 12, 2026  
**Auditor:** Senior Engineering Team  
**Scope:** Complete repository audit as specified in requirements

## 1. Current Architecture and Dependencies

### Backend (FastAPI)
- **Framework:** FastAPI 0.111.0 (see requirements.txt)
- **Database:** MongoDB via motor/pymongo (configurable via MONGODB_URI)
- **ML/AI Libraries:**
  - faster-whisper (transcription, CPU with int8 by default)
  - moviepy (video/audio processing)
  - opencv-python (computer vision)
  - mediapipe (face/landmark detection)
  - numpy, scipy, scikit-learn
  - transformers, torch (T5 for rewrite engine)
  - openvino (optional)
- **Key Services:** speech_analyzer.py, visual_analyzer.py, confidence_analyzer.py, fusion_engine.py, video_processor.py, compare_service.py, ingest.py, retention.py, profile_service.py, pairing.py

### Frontend (React + Vite)
- **Framework:** React 19.1.0, Vite 5.4.21
- **Routing:** react-router-dom 6.30.1 (multi-page architecture implemented)
- **UI:** lucide-react, recharts, react-dropzone
- **Styling:** CSS variables (design tokens in index.css)
- **Testing:** Vitest 2.1.9 with jsdom
- **Build:** Production build succeeds ✓

### API Endpoints (from main.py)
- `/api/v1/upload/*`, `/api/v1/profiles/*`, `/api/v1/sessions/*`, `/api/v1/speech-analysis/*`, `/api/v1/visual-analysis/*`, `/api/v1/fusion/*`, `/api/v1/media/*`, `/api/v1/compare/*`, `/api/v1/config`, `/api/v1/scoreboard/*`, `/api/v1/pairing/*`

## 2. Existing Routes and Page Components

### Frontend Routes (App.jsx)
```
/ → /dashboard (redirect)
/dashboard → DashboardPage
/analyze → AnalyzePage
/analysis/:sessionId → SessionPage (overview/report)
/analysis/:sessionId/report → SessionPage
/history → HistoryPage
/settings → SettingsPage
/compare?newer=&older= → ComparePage
/pair/:token → handled in main.jsx (standalone)
```

### Page Components
- DashboardPage.jsx, AnalyzePage.jsx, SessionPage.jsx, ComparePage.jsx, HistoryPage.jsx, SettingsPage.jsx

### Key Components
- StatusTracker.jsx (main report view, ~1500+ lines) - contains Overall Performance Score section
- ScoreBreakdownPanel.jsx - "How is this calculated?" expandable panel (server-computed)
- InteractiveTranscript.jsx, TimelineChart.jsx, ReportVideoPlayer.jsx, ImprovementPlan.jsx, DeliveryDynamics.jsx, MetricInfoTip.jsx, PreviousSessionStrip.jsx, Header.jsx

## 3. Exact Files Responsible for Each Displayed Metric

**Speech:** speech_analyzer.py (transcription via faster-whisper/openai-whisper, WPM via calculate_wpm_data, fillers via detect_filler_words with spaCy POS, pauses via detect_long_pauses, repetitions via detect_repetitions). Router: speech_analysis.py

**Visual:** visual_analyzer.py (eye contact, posture, gestures, head movement via MediaPipe/OpenCV). Router: visual_analysis.py

**Confidence:** confidence_analyzer.py with wrist/hip visibility gating logic in fusion_engine.py (_confidence_reliability)

**Fusion/Scoring:** fusion_engine.py - compute_composite_scores(), _build_score_breakdown(), detect_mistakes(), correlate_events(), correlate_speech_and_gestures(). Router: fusion.py

**Frontend Display:** StatusTracker.jsx renders scores, components, breakdown; ScoreBreakdownPanel.jsx renders calculation explanation from server breakdown.

## 4. Current Calculation Formulas and Score Aggregation

**Verbal Score (40%):** filler 40% of verbal: max(0,100 - filler_ratio×300); WPM 30%: 100 if 130-160 else max(0,100-1.5×dist); Pause+rep 30%: 100 minus deductions (5/10/15 for pause lengths 2-4/4-6/≥6s, 5×rep count). verbal = 0.4*s_filler + 0.3*s_wpm + 0.3*s_pause

**Non-Verbal Score (40%):** 0.35 Eye + 0.30 Posture + 0.20 Gesture + 0.15 Head (standard). If any missing (None), weights redistributed proportionally (divisor = sum of active weights).

**ML Confidence Score (20%):** clipped 0-100 from confidence analyzer. **Gated** if mean wrist visibility < 0.60 OR < 70% frames with both wrists > 0.3 (sessions without stats keep historical behavior).

**Composite (SmartSpeak Index):** Proportional re-weighting over valid components. Grade: Executive≥85, Polished 70-84.9, Competent 50-69.9, Needs Practice <50.

## 5. Transcription and Visual-Analysis Failure Points (Observations)

**Transcription (speech_analyzer.py):** Uses faster-whisper by default with VAD (vad_filter=True, speech_pad_ms=2000). Word timestamps via faster-whisper's word_timestamps or segment fallback. spaCy POS used for contextual filler classification. Potential sensitivity to noise, but fallback to openai-whisper exists. Chunk boundaries handled via segment iteration.

**Visual (visual_analyzer.py):** MediaPipe FaceMesh/Pose/Hands. Head movement score can be None when no reliable landmarks - correctly handled (weight redistributed). Eye contact depends on face visibility. Posture/gaze depend on lighting/framing. Confidence gating is framing-dependent (wrist visibility) - this is intentional per approved logic.

## 6. Existing Test Results and Build Errors

**Frontend:** 5 test files, 95 tests passed (7.3s). All green.
- components.test.jsx (48), profiles.test.jsx (24), sessionIsolation.test.jsx (7), routing.test.jsx (10 based on hist mem), plus others
- Production build: ✓ built in 2.25s (vite v5.4.21)
- Lint: ✓ passes (no errors)

**Backend:** 201 passed, 3 warnings in 80s. All existing tests green.

**No build errors detected.**

## 7. Risks Associated with Each Proposed Change

**UI Redesign (Phase 2):**
- Risk: Breaking component styling/tests that assert specific CSS classes/styles. Mitigation: Review tests - many check structure/behavior, not exact colors. Be careful not to change component APIs.
- Risk: StatusTracker is large (1500+ lines) - changes could introduce bugs. Mitigation: Make surgical, targeted changes. Test after each change.

**"How is this calculated?" button repositioning:**
- Risk: ScoreBreakdownPanel renders from server breakdown (single source of truth). Moving button is UI-only - low risk if structure preserved.

**Calculation explanation must use actual implemented logic:**
- Risk: Accidentally hardcoding different formulas. Mitigation: Keep rendering from `breakdown` object from fusion_engine (already implemented). Do not duplicate formula in UI.

**Route architecture (already multi-page):** Already implemented with react-router-dom, AppShell for tests. Low risk.

**Transcription/visual changes:**
- Risk: HIGH - could affect scoring behavior. The task says "Do not change trained models, scoring weights, or thresholds without evidence and documented justification." We must NOT change fusion_engine scoring formulas, thresholds, gating logic unless we find concrete defects with evidence. Any such changes need documentation.
- Risk: Changing VAD params, pause detection etc could break existing tests. Many backend tests assert specific behaviors (e.g. detect_long_pauses, detect_repetitions). Must not weaken/change them.

**Session isolation/stale response protections:** Already implemented (sessionRef checks in StatusTracker). Must preserve.

**Non-negotiable:** Do not replace original transcript with AI-generated prose. Do not fabricate values. Do not change model weights/thresholds without evidence.

## Summary

The codebase is in good shape - all existing tests pass (201 backend + 95 frontend). Multi-page routing is already implemented. The scoring logic is centralized in fusion_engine.py with server-computed score_breakdown exposed to frontend. The main work needed is UI redesign per Phase 2 requirements, plus ensuring all UI changes don't affect behavior. No obvious scoring defects jump out from initial audit, so Phase 2 UI changes can proceed cautiously.