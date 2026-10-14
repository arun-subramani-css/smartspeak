# SMARTSPEAK — SYSTEM ARCHITECTURE, DATABASE DESIGN, AND API SPECIFICATION
## Comprehensive Reference Manual for Full-Stack Architecture, Persistence Tier, Session Scoping, and RESTful Endpoints

---

### DOCUMENT CONTROL
- **Document Identifier:** `SMARTSPEAK_ARCHITECTURE_AND_API_REFERENCE.md`
- **System Version:** 1.0.0
- **Primary Source Code:** `backend/app/main.py`, `backend/app/routers/`, `backend/app/db/database.py`, `backend/app/models/`
- **Verification Level:** 100% Repository-Verified

---

## 1. COMPREHENSIVE ARCHITECTURE DIAGRAM

```mermaid
flowchart TD
    subgraph ClientLayer["Frontend Application (React 18 + Vite)"]
        Nav["React Router DOM (/dashboard, /analyze, /analysis/:id, /history, /scoreboard)"]
        UploadComp["VideoUploader & PracticeRecorder"]
        PairComp["PhonePair (QR Code Generation)"]
        ReportComp["StatusTracker & ReportVideoPlayer"]
        TranscriptComp["InteractiveTranscript (Word Timed)"]
        ScoreComp["ScoreBreakdownPanel ('How is this calculated?')"]
        ProfileCtx["ProfileContext (LocalStorage + Active Scoping)"]
    end

    subgraph APILayer["Backend Gateway (FastAPI 0.115.14)"]
        MW_Sec["SecurityHeadersMiddleware"]
        MW_Rate["RateLimiterMiddleware (20 uploads/hr/IP)"]
        MW_Gzip["GZipMiddleware (min_size=1024)"]
        MW_CORS["CORSMiddleware (Origin Controlled)"]
        
        Router_Upload["routers/upload.py"]
        Router_Pairing["routers/pairing.py"]
        Router_Sessions["routers/sessions.py"]
        Router_Profiles["routers/profiles.py"]
        Router_Scoreboard["routers/scoreboard.py"]
        Router_Media["routers/media.py (HTTP Range 206)"]
        Router_Config["routers/config.py (/api/v1/config)"]
    end

    subgraph ServiceLayer["Processing & Analytics Micro-Services"]
        S_Ingest["services/ingest.py (Validation & File Staging)"]
        S_Video["services/video_processor.py (FFmpeg Demuxing & Chaining)"]
        S_Speech["services/speech_analyzer.py (Faster-Whisper int8 + Silero VAD)"]
        S_Visual["services/visual_analyzer.py (MediaPipe FaceMesh/Pose/Hands)"]
        S_Head["services/head_movement.py (Angular Velocity & Stability)"]
        S_Fusion["services/fusion_engine.py (Multimodal Scoring & Re-Weighting)"]
        S_Dynamics["services/delivery_dynamics.py (Entropy & Energy Curve)"]
        S_Rewrites["services/rewrite_engine.py (T5 Seq2Seq Grammar Correction)"]
        S_Profile["services/profile_service.py (Profile CRUD & Migration)"]
        S_Stats["services/profile_stats.py (Scoreboard & Trend Summaries)"]
        S_Retention["services/retention.py (APScheduler 30-Day Pruning)"]
    end

    subgraph ModelLayer["Trained Machine Learning Models"]
        M_Conf["models/confidence_model.pkl (XGBoost Classifier)"]
        M_Posture["models/posture_model.pkl (Random Forest Classifier)"]
        M_Whisper["Faster-Whisper Base (CTranslate2 int8)"]
        M_T5["vennify/t5-base-grammar-correction (HuggingFace)"]
        M_Spacy["spaCy en_core_web_sm (POS Tagging)"]
    end

    subgraph StorageLayer["Persistence & Storage Tier"]
        DB_Database["db/database.py (Database Central Interface)"]
        Col_Sessions[("data/sessions.json (LocalAsyncCollection)")]
        Col_Profiles[("data/profiles.json (LocalAsyncCollection)")]
        Dir_Staging["/data/staging (Raw Presentation Videos)"]
        Dir_Processed["/data/processed/{session_id}/ (Frames & Audio)"]
    end

    UploadComp --> Router_Upload
    PairComp --> Router_Pairing
    ReportComp --> Router_Sessions
    ReportComp --> Router_Media
    ProfileCtx --> Router_Profiles
    Nav --> Router_Scoreboard
    Nav --> Router_Config

    Router_Upload --> S_Ingest
    Router_Pairing --> S_Ingest
    S_Ingest --> Dir_Staging
    S_Ingest --> S_Video
    S_Ingest --> Col_Sessions

    S_Video --> Dir_Processed
    S_Video --> S_Speech
    S_Video --> S_Visual

    S_Speech --> M_Whisper
    S_Speech --> M_Spacy
    S_Speech --> Col_Sessions

    S_Visual --> M_Conf
    S_Visual --> M_Posture
    S_Visual --> S_Head
    S_Visual --> Col_Sessions

    S_Speech & S_Visual --> S_Fusion
    S_Fusion --> S_Dynamics
    S_Fusion --> S_Rewrites
    S_Rewrites --> M_T5
    S_Fusion --> Col_Sessions

    Router_Profiles --> S_Profile
    S_Profile --> Col_Profiles
    Router_Scoreboard --> S_Stats
    S_Stats --> Col_Sessions
    S_Stats --> Col_Profiles

    S_Retention --> Dir_Staging
    S_Retention --> Dir_Processed
    S_Retention --> Col_Sessions
```

---

## 2. SEQUENCE OF OPERATION (END-TO-END EXECUTION FLOW)

```mermaid
sequenceDiagram
    autonumber
    actor User as Speaker / Browser
    participant FE as React Frontend (Vite)
    participant API as FastAPI Ingestion Tier
    participant Proc as Video Processor (FFmpeg)
    participant Speech as Speech Analyzer (Whisper)
    participant Visual as Visual Analyzer (MediaPipe/ML)
    participant Fusion as Fusion Engine
    participant DB as Document Database (sessions.json)

    User->>FE: Select Profile & Upload Presentation Video
    FE->>API: POST /api/v1/upload (file, profile_id)
    API->>API: Validate container magic bytes & size (<500MB)
    API->>DB: Insert Session (status: "uploaded", profile_id)
    API-->>FE: Return UploadResponse (session_id, "uploaded")
    
    API->>Proc: Dispatch Background Task (process_video_session)
    Proc->>DB: Update Session (status: "processing")
    Proc->>Proc: Extract 16kHz mono audio (4-stage FFmpeg filter)
    Proc->>Proc: Extract 1.0 fps frames (/data/processed/frames)
    Proc->>DB: Update Session (status: "processed")

    par Parallel Speech and Visual Analysis
        Proc->>Speech: Start Speech Analysis
        Speech->>Speech: Faster-Whisper ASR + Silero VAD decoding
        Speech->>Speech: spaCy POS filler detection & WPM calculation
        Speech->>DB: Update Session (speech_analysis, status: "speech_analysis_complete")
    and
        Proc->>Visual: Start Visual Analysis
        Visual->>Visual: Pass 1: FaceMesh (2.5 fps) + solvePnP + Head Movement
        Visual->>Visual: Pass 2: Pose/Hands (1.0 fps) + RF Posture + XGB Confidence
        Visual->>DB: Update Session (visual_analysis, confidence_analysis, status: "visual_analysis_complete")
    end

    Note over Speech,Visual: Whichever finishes second detects the other and sets status: "ready_for_fusion"
    
    Proc->>Fusion: Trigger Feature Fusion (process_fusion_session)
    Fusion->>Fusion: Correlate temporal events within ±1.0s window
    Fusion->>Fusion: Compute Delivery Dynamics (Entropy, Peak Placement)
    Fusion->>Fusion: Compute Prioritized Improvement Drills & Focus Goal
    Fusion->>Fusion: Local T5 Neural Rewriting of disfluent clauses
    Fusion->>Fusion: Calculate SmartSpeak Performance Index & Grade
    Fusion->>DB: Update Session (fusion_report, status: "fusion_complete")

    loop Polling Status
        FE->>API: GET /api/v1/sessions/{session_id}/status
        API->>DB: Read status
        API-->>FE: Return StatusResponse (progress_stage, percentages)
    end

    FE->>API: GET /api/v1/sessions/{session_id}/fusion-report
    API->>DB: Fetch full session document
    API-->>FE: Return FusionReportResponse (scores, breakdown, mistakes, rewrites)
    FE-->>User: Render Interactive Report, Video Player, and Calculation Breakdown
```

---

## 3. DATABASE SCHEMA & DATA MODEL

### 3.1 Logical Entity-Relationship Model
The persistence tier (`backend/app/db/database.py`) implements a document-store architecture organized into two logical collections: `profiles` and `sessions`.

```mermaid
erDiagram
    PROFILES ||--o{ SESSIONS : "owns (1:N)"
    
    PROFILES {
        string profile_id PK "UUID4 Identifier"
        string name "Speaker Name (Unique, case-insensitive)"
        datetime created_at "UTC Timestamp"
    }

    SESSIONS {
        string session_id PK "UUID4 Identifier"
        string profile_id FK "Owning Profile UUID"
        string original_filename "Input filename"
        datetime upload_timestamp "UTC Creation Time"
        int file_size "Bytes"
        string content_type "MIME Type (video/mp4)"
        string status "uploaded | processing | processed | ... | fusion_complete | failed"
        string error_reason "Error trace if failed"
        string file_path "Staged video path"
        string audio_path "Processed audio relative path"
        int frame_count "Total 1fps frames"
        bool media_deleted "True if retention purged files"
        object speech_analysis "SpeechAnalysisResult Sub-document"
        object visual_analysis "VisualAnalysisResult Sub-document"
        object confidence_analysis "ConfidenceAnalysisResult Sub-document"
        object fusion_report "FusionReportResult Sub-document"
    }
```

### 3.2 Persistent Document Schemas (JSON Physical Structure)

#### 1. Profile Document (`data/profiles.json`):
```json
{
  "profile_id": "4a7c81d2-0b1e-45fa-92b4-e2e718b5c901",
  "name": "Alex Rivera",
  "created_at": "2026-09-15T10:30:00Z"
}
```

#### 2. Session Document Structure (`data/sessions.json`):
```json
{
  "session_id": "b3e921d7-8491-4e78-b19c-0c897f2619da",
  "profile_id": "4a7c81d2-0b1e-45fa-92b4-e2e718b5c901",
  "original_filename": "final_presentation.mp4",
  "upload_timestamp": "2026-10-12T14:22:15Z",
  "file_size": 48291040,
  "content_type": "video/mp4",
  "status": "fusion_complete",
  "error_reason": null,
  "processed_at": "2026-10-12T14:22:35Z",
  "file_path": "D:\\project\\smart speak\\data\\staging\\b3e921d7...mp4",
  "audio_path": "processed/b3e921d7.../audio.wav",
  "frame_count": 62,
  "media_deleted": false,
  
  "speech_analysis": {
    "transcript_text": "Good morning. Um today I will talk about our project.",
    "words": [
      {"word": "Good", "start": 0.20, "end": 0.50, "probability": 0.98},
      {"word": "morning.", "start": 0.52, "end": 0.95, "probability": 0.99},
      {"word": "Um", "start": 1.20, "end": 1.55, "probability": 0.92}
    ],
    "filler_words": [
      {"word": "um", "timestamp": 1.20}
    ],
    "filler_word_count": 1,
    "wpm_data": {
      "overall_wpm": 142.0,
      "total_words": 10,
      "total_speaking_duration_seconds": 4.22,
      "windowed_wpm": [
        {"window_start": 0.0, "window_end": 15.0, "wpm": 40.0}
      ]
    },
    "long_pauses": [],
    "repetitions": [],
    "analyzed_at": "2026-10-12T14:22:48Z",
    "average_transcription_confidence": 0.9633,
    "long_pause_threshold_seconds": 2.0,
    "wpm_window_seconds": 15.0,
    "wpm_window_step_seconds": 5.0,
    "filler_vocabulary": ["um", "uh", "like", "you know", "actually", "basically"],
    "whisper_model": "base"
  },

  "visual_analysis": {
    "eye_contact": {
      "eye_contact_percentage": 88.5,
      "looking_away_count": 1,
      "looking_down_count": 0,
      "looking_away_ranges": [
        {"start_time": 2.1, "end_time": 4.2, "duration": 2.1, "category": "looking_away"}
      ],
      "average_detection_confidence": 0.912,
      "fallback_frame_count": 0,
      "no_detection_frame_count": 0
    },
    "posture": {
      "posture_score": 93.5,
      "poor_posture_ranges": [],
      "total_frames_analyzed": 62,
      "good_posture_count": 58,
      "average_detection_confidence": 0.895,
      "fallback_frame_count": 0,
      "no_detection_frame_count": 0
    },
    "gesture": {
      "gesture_frequency_count": 18,
      "active_hand_percentage": 29.03,
      "gesture_usage_classification": "average",
      "average_detection_confidence": 0.88,
      "fallback_frame_count": 0,
      "no_detection_frame_count": 0,
      "gesture_active_ranges": [
        {"start_time": 10.0, "end_time": 15.0, "duration": 5.0}
      ],
      "session_duration_seconds": 62.0
    },
    "head_movement": {
      "head_movement_score": 96.5,
      "excessive_movement_timestamps": [14.5],
      "excessive_movement_count": 1,
      "measurement_source": "landmarks",
      "landmark_frame_count": 152,
      "position_frame_count": 0,
      "pose_coverage_pct": 98.06
    },
    "analyzed_at": "2026-10-12T14:22:52Z",
    "face_sampling_fps": 2.5,
    "body_sampling_fps": 1.0
  },

  "confidence_analysis": {
    "confidence_score": 82.4,
    "label_distribution": "74% frames Confident, 21% Neutral, 5% Low",
    "frames_analyzed": 62,
    "frames_skipped": 0,
    "wrist_visibility_mean": 0.842,
    "wrist_visible_frame_pct": 91.9,
    "hip_visibility_mean": 0.781
  },

  "fusion_report": {
    "mistakes": [
      {
        "timestamp": 1.20,
        "category": "speech",
        "description": "Used filler word 'um'",
        "severity": "minor",
        "events": ["filler_word: um"]
      }
    ],
    "smartspeak_index": 88.4,
    "grade": "Executive",
    "verbal_score": 89.2,
    "non_verbal_score": 91.1,
    "ml_confidence_score": 82.4,
    "speech_gesture_correlation": [],
    "improvement_plan": [
      {
        "metric": "fillers",
        "title": "Cut filler words with silent pauses",
        "drill": "You used 1 filler in 10 words. Practice pausing silently.",
        "severity": 30.0,
        "current_value": 1.0,
        "target_value": 0.0
      }
    ],
    "focus_goal": "fillers",
    "previous_focus_goal": "wpm",
    "delivery_dynamics": {
      "energy_curve": {"peak_placement_score": 92.0, "verdict": "well placed"},
      "rhythm_entropy": {"entropy_score": 0.68, "verdict": "varied cadence"}
    },
    "rewrites": [
      {
        "original_segment": "Um today I will talk about our project.",
        "rewritten_segment": "Today I will talk about our project.",
        "mistake_type": "filler_word",
        "timestamp": 1.20
      }
    ],
    "score_breakdown": {
      "verbal": {"weight": 0.40, "value": 89.2},
      "non_verbal": {"weight": 0.40, "value": 91.1},
      "confidence": {"weight": 0.20, "value": 82.4, "status": "included"},
      "fusion": {"value": 88.4, "formula": "SmartSpeak Index = Σ(w_i * S_i) / Σ(w_i)"},
      "grade": {"grade": "Executive", "value": 88.4}
    },
    "analyzed_at": "2026-10-12T14:23:02Z"
  }
}
```

---

## 4. RESTFUL API SPECIFICATION TABLE

### Table 2: Complete API Route Inventory

| HTTP Method | Route URL Path | Primary Controller Function | Request Body / Query Input | Response Body Model | HTTP Status Codes |
|---|---|---|---|---|---|
| `POST` | `/api/v1/upload` | `upload_video` | Multipart `video: UploadFile`, `profile_id: Optional[str]` | `UploadResponse` | 200, 400, 413, 500 |
| `POST` | `/api/v1/pairing` | `create_pairing` | JSON `PairingCreateRequest` (`profile_id`) | `PairingCreateResponse` | 200, 400 |
| `GET` | `/api/v1/pairing/{token}` | `pairing_status` | Path `token: str` | `PairingStatusResponse` | 200, 404, 410 |
| `DELETE` | `/api/v1/pairing/{token}` | `cancel_pairing` | Path `token: str` | `{"status": "cancelled"}` | 200 |
| `POST` | `/api/v1/pairing/{token}/upload` | `pairing_upload` | Multipart `video`, Path `token` | `PairingUploadResponse` | 200, 400, 404, 410, 413 |
| `GET` | `/api/v1/profiles` | `list_profiles` | None | `ProfileListResponse` | 200 |
| `POST` | `/api/v1/profiles` | `create_profile` | JSON `ProfileCreateRequest` (`name`) | `ProfileResponse` | 200, 400, 409 |
| `PATCH` | `/api/v1/profiles/{id}` | `rename_profile` | Path `id`, JSON `ProfileUpdateRequest` (`name`) | `ProfileResponse` | 200, 400, 404, 409 |
| `DELETE` | `/api/v1/profiles/{id}` | `delete_profile` | Path `id` | `ProfileDeleteResponse` | 200, 400, 404 |
| `GET` | `/api/v1/profiles/{id}/summary`| `profile_summary` | Path `id` | `ProfileSummaryResponse` | 200, 404 |
| `GET` | `/api/v1/scoreboard` | `get_scoreboard` | None | `ScoreboardResponse` | 200 |
| `GET` | `/api/v1/sessions/history` | `list_session_history` | Query `profile_id: Optional[str]` | `SessionHistoryResponse` | 200 |
| `GET` | `/api/v1/sessions/compare` | `compare_sessions` | Query `newer: str`, `older: str` | `SessionCompareResponse` | 200, 400, 404 |
| `GET` | `/api/v1/sessions/{id}/status` | `get_session_status` | Path `id: str` | `StatusResponse` | 200, 404 |
| `GET` | `/api/v1/sessions/{id}/speech-analysis`| `get_speech_analysis`| Path `id: str` | `SpeechAnalysisResponse` | 200, 404 |
| `GET` | `/api/v1/sessions/{id}/visual-analysis`| `get_visual_analysis`| Path `id: str` | `VisualAnalysisResponse` | 200, 404 |
| `GET` | `/api/v1/sessions/{id}/confidence-analysis`| `get_confidence_analysis`| Path `id: str` | `ConfidenceAnalysisResponse`| 200, 404 |
| `GET` | `/api/v1/sessions/{id}/fusion-report` | `get_fusion_report` | Path `id: str` | `FusionReportResponse` | 200, 404 |
| `POST` | `/api/v1/sessions/{id}/fuse` | `trigger_fusion_analysis` | Path `id: str` | `{"message": "Fusion triggered"}`| 200, 404 |
| `GET` | `/api/v1/sessions/{id}/video` | `stream_session_video` | Path `id: str`, Header `Range` | Byte Stream / 206 Partial | 200, 206, 404, 410 |
| `GET` | `/api/v1/config` | `public_config` | None | Non-sensitive thresholds JSON | 200 |
| `GET` | `/health` | `health` | None | `{"status": "ok"}` | 200 |
| `GET` | `/version` | `version` | None | `{"version": "1.0.0"}` | 200 |

---

## 5. PROFILE ISOLATION AND SCOREBOARD RANKING RULES

### 5.1 Profile Scoping Safeguards
- **Upload Scoping (`ingest.py:42`):** Every new upload must specify a `profile_id`. If omitted, it automatically attaches to the reserved `Unassigned` profile (`profile_id = "00000000-0000-0000-0000-000000000000"`). Supplying an unknown profile ID returns HTTP 400 Bad Request.
- **Cross-Profile Comparison Prevention (`profiles.py` / `compare_service.py`):** The comparison endpoint `GET /api/v1/sessions/compare?newer=&older=` verifies that both sessions belong to the identical profile. Attempting to compare sessions from different profiles returns HTTP 400 Bad Request.
- **Deletion Policy B (`profile_service.py:90`):** Deleting a profile does not delete its historical session records. All associated sessions are automatically reassigned to `Unassigned`, preserving long-term progress metrics and media files.

### 5.2 Scoreboard Ranking and Tie-Breaking Formulation
Implemented in `backend/app/services/profile_stats.py:224-288`:
1. **Exclusions:**
   - The reserved `Unassigned` profile is excluded.
   - Profiles with fewer than 2 eligible sessions (`len(eligible) < MIN_SCOREBOARD_SESSIONS`) are excluded.
   - Sessions failing visual reliability (face detection failed or bad frames ratio $> 2.0\text{/s}$) are excluded.
2. **Scoring Metric:** Each profile is scored on the arithmetic mean of its last $\le 3$ eligible sessions:
   $$\bar{S}_{\text{last3}} = \frac{1}{\min(3, K)} \sum_{j=1}^{\min(3, K)} \text{Index}_{K - j + 1}$$
3. **Deterministic Tie-Breaking:** Profiles are sorted via a composite tuple:
   $$\text{Sort Key} = \left( -\bar{S}_{\text{last3}}, \ -K_{\text{eligible}}, \ \text{casefold}(\text{Name}), \ \text{profile\_id} \right)$$
   - Primary: Highest last-3 session average score.
   - Secondary: Highest total number of eligible sessions counted.
   - Tertiary: Alphabetical order by profile name (case-insensitive).
   - Quaternary: Stable profile UUID string.

---
*End of Architecture and API Reference — SmartSpeak System v1.0.0*
