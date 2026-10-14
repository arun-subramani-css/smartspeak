# SMARTSPEAK — COMPLETE TECHNICAL PROJECT REPORT
## Real-Time AI Public Speaking Analysis, Multimodal Delivery Assessment, and Automated Coaching System

---

### METADATA & DOCUMENT CONTROL
- **Project Title:** SmartSpeak — Real-Time AI Public Speaking Analysis and Feedback
- **System Version:** 1.0.0 (Production Build Verified)
- **Repository Root:** `D:\project\smart speak`
- **Target Audience:** Technical Reviewers, Academic Evaluators, Full-Stack AI/ML Engineers, Project Viva Examiners
- **Author/Investigator:** Senior AI/ML Research & Systems Engineering Review
- **Document Status:** Complete End-to-End Technical Audit & System Report
- **Verification Standard:** Source-Code Truth & Empirical Test Execution (Strictly Non-Fabricated)
- **Academic Context:** Final-Year Computer Science & Engineering Capstone Project / Technical Dissertation

---

## 1. TITLE PAGE

```
========================================================================================
                                     SMARTSPEAK
          REAL-TIME AI PUBLIC SPEAKING ANALYSIS AND FEEDBACK SYSTEM
                     END-TO-END TECHNICAL PROJECT REPORT
========================================================================================
Academic Year: [ACADEMIC_YEAR_PLACEHOLDER: e.g., 2025–2026]
Department: Department of Computer Science and Engineering
Institution: [INSTITUTION_NAME_PLACEHOLDER]
Project Team: [CANDIDATE_NAMES_PLACEHOLDER]
Project Supervisor: [SUPERVISOR_NAME_PLACEHOLDER]
Date of Evaluation / Demonstration: October 2026
========================================================================================
```

---

## 2. ABSTRACT

Effective verbal communication and public speaking are essential professional competencies; however, objective, comprehensive self-evaluation remains notoriously difficult. Conventional assessment relies on human evaluators, which is costly, subjective, intermittent, and prone to observer bias. Automated single-modality systems (such as standalone speech transcribers or facial expression counters) fail to capture the complex, interdependent dynamics between verbal pacing and non-verbal physical presence.

This report presents the comprehensive design, algorithmic implementation, mathematical foundations, empirical evaluation, and full-stack software architecture of **SmartSpeak**—a self-contained, real-time AI-assisted public speaking analysis and automated coaching platform. SmartSpeak ingests user-recorded or live-paired presentation video, extracts synchronized acoustic and visual feature streams, and performs high-resolution multimodal processing. 

On the acoustic axis, the system employs an optimized Faster-Whisper automatic speech recognition (ASR) engine (CTranslate2 `base` model in int8 precision on CPU) combined with an upstream 4-stage FFmpeg audio enhancement filter chain (`highpass`, `afftdn`, `lowpass`, `loudnorm`) and contextual Part-of-Speech (POS) filler classification using spaCy (`en_core_web_sm`). On the visual axis, SmartSpeak utilizes MediaPipe FaceMesh (468 landmarks), MediaPipe Pose (33 landmarks), MediaPipe Hands (21 landmarks), and OpenCV Haar Cascade fallback detectors to quantify eye contact (with baseline-relative angular calibration), head rotation stability (consecutive-sample angular velocity with landmark spike rejection), posture ergonomics, and hand gesture utilization.

High-level behavioral inference is driven by two custom-trained machine learning classifiers: (1) an XGBoost speaker confidence classifier trained on 5,949 sequence rows grouped into 601 contiguous blocks, achieving a group-aware macro F1-score of 0.9547; and (2) a Random Forest posture classifier trained on 160 landmark-tracked human-verified frames across 10 distinct subjects, achieving a subject-grouped generalization accuracy of 95.65% and 5-fold cross-validation accuracy of $91.11\% \pm 6.63\%$. 

These multimodal features are fused through a mathematically defensible, dynamic proportional re-weighting engine producing the **SmartSpeak Performance Index** (0–100) and discrete proficiency grades (`Executive`, `Polished`, `Competent`, `Needs Practice`), alongside higher-order Delivery Dynamics (energy curve peak placement, rhythm entropy, momentum recovery), prioritized actionable coaching drills, and localized offline neural speech rewrites powered by a local T5 seq2seq model (`vennify/t5-base-grammar-correction`). The entire platform is backed by a 100% self-contained local persistent document store (with Motor/MongoDB API parity), comprehensive privacy-preserving 30-day media retention pruning, and a modern React 18 single-page application. System verification confirms 201 backend tests and 95 frontend tests passing cleanly.

---

## 3. KEYWORDS

Multimodal Machine Learning, Automatic Speech Recognition, Computer Vision, Affective Computing, Public Speaking Assessment, Feature Fusion, Pose Estimation, MediaPipe, Faster-Whisper, XGBoost, Explainable AI (SHAP), Delivery Dynamics, Shannon Entropy.

---

## 4. TABLE OF CONTENTS

1. Title Page
2. Abstract
3. Keywords
4. Table of Contents
5. List of Figures
6. List of Tables
7. Introduction
8. Problem Statement
9. Motivation
10. Objectives
11. Scope and Boundaries
12. Existing Systems and Their Limitations
13. Proposed System Architecture
14. Requirements Analysis (Functional & Non-Functional)
15. Technology Stack and Dependency Verification
16. Overall System Architecture
17. Module-Wise Design and Component Interaction
18. Dataset and Feature Engineering
19. Speech Processing and Transcription Pipeline
20. Computer Vision and Visual Analysis Pipeline
21. Custom Machine Learning Models
22. Model Training, Evaluation, and Leakage Mitigation
23. Mathematical Formulations and Score Computation
24. Score Fusion, Reliability Gating, and Missing-Data Handling
25. Database Schema and RESTful API Design
26. Frontend Architecture and User Experience
27. End-to-End Session Execution Trace
28. Implementation Details and Safeguards
29. Testing, Verification, and Quality Assurance
30. Performance, Security, and Data Retention
31. Confirmed System Limitations
32. Future Enhancements
33. Conclusion
34. References
35. Appendices

---

## 5. LIST OF FIGURES

- Figure 1: Real-Time Multimodal System Architecture Diagram
- Figure 2: End-to-End Session Lifecycle and Auto-Chaining Sequence Diagram
- Figure 3: Audio Preprocessing and 4-Stage FFmpeg Enhancement Filter Chain
- Figure 4: Word-Level Temporal Pacing and Rolling WPM Window Computation
- Figure 5: Head Pose Coordinate System and solvePnP Geometric Projection
- Figure 6: Posture Landmarks, Shoulder Tilt Angle, and Spine Inclination Vectors
- Figure 7: Confidence Classifier SHAP Feature Importance Summary
- Figure 8: Multimodal Correlation and Timestamp Overlap Window Matching ($\pm 1.0\text{s}$)
- Figure 9: Delivery Dynamics Energy Envelope and Rhythm Entropy State Transitions
- Figure 10: Logical Entity-Relationship Diagram of the Persistent Storage Layer

---

## 6. LIST OF TABLES

- Table 1: Complete Technology Stack and Verified Module Versions
- Table 2: Source Code Map and Core Module Responsibilities
- Table 3: Video Ingestion and Extraction Specifications
- Table 4: Audio Preprocessing Filter Parameters
- Table 5: Transcription Engine and VAD Parameter Comparison
- Table 6: Speech Pacing and Disfluency Thresholds
- Table 7: Visual Landmark Topologies and Measurement Mechanics
- Table 8: Confidence Classifier Dataset Attributes and Class Balance
- Table 9: Confidence Model Evaluation: Naive Random-Row vs. Group-Aware Splits
- Table 10: Posture Classifier Dataset Distribution Across 10 Evaluated Subjects
- Table 11: Posture Model Evaluation: Naive Split vs. Group-Aware Holdout vs. 5-Fold CV
- Table 12: Complete 18-Feature Confidence Engineering Dictionary
- Table 13: Sub-Score Formulas, Normalization, and Scoring Constants
- Table 14: Dynamic Proportional Re-Weighting Configurations Under Sensor Missingness
- Table 15: Grade Categorization Thresholds
- Table 16: RESTful API Endpoint Inventory
- Table 17: Empirical Quality Assurance and Verification Test Suite Summary

---

## 7. INTRODUCTION

Public speaking and vocal presentation are among the most critical interpersonal skills across engineering, business management, education, and civic leadership. The ability to articulate complex concepts with clarity, composure, structural pacing, and engaging physical presence strongly influences career advancement and collaborative impact. However, acquiring mastery in public speaking presents significant pedagogical challenges.

Traditional public speaking instruction relies predominantly on human observation: speech coaches, classroom peers, or toastmaster mentors. While qualitative human feedback is valuable, it is inherently limited. Human evaluation is subjective, inconsistent across different evaluators, cost-prohibitive for continuous practice, and incapable of providing precise temporal telemetry—such as exact words-per-minute trajectories, millisecond pause durations, micro-gaze distributions, or angular postural drift.

Recent advancements in computer vision, speech recognition, and machine learning offer a viable foundation for objective automated analysis. However, early automated tools suffered from distinct shortcomings:
1. **Isolated Modal Silos:** Evaluating audio in complete isolation from video, missing moments where physical gestures contradict or reinforce verbal cadence.
2. **Brittle Heuristic Cutoffs:** Relying on arbitrary geometric thresholds (e.g., classifying any shoulder tilt over $5^\circ$ as slouched regardless of camera angle or distance).
3. **Black-Box Overclaiming:** Claiming to objectively measure human "internal confidence" or "charisma" via uncalibrated neural networks trained on arbitrary labels.
4. **Fragile Cloud Dependencies:** Requiring costly cloud API calls for every second of video, raising severe data privacy concerns.

**SmartSpeak** is engineered from first principles to overcome these challenges. It provides a fully offline, privacy-preserving, mathematically rigorous, and explainable multimodal public speaking assessment platform.

---

## 8. PROBLEM STATEMENT

Given a raw presentation video recording containing audio and visual signals of a speaker, the system must:
1. Extract, denoise, and synchronize the acoustic and visual streams without loss of temporal fidelity.
2. Produce an exact, verbatim text transcript with word-level start and end timestamps, while reliably capturing subtle vocal disfluencies (fillers such as *"um"*, *"uh"*, *"like"*).
3. Track and classify non-verbal physical delivery—including ocular eye contact, angular head stability, spinal and shoulder posture, and active hand gesturing—resilient to varying camera placements and lighting.
4. Synthesize multimodal signals to detect compound delivery breakdowns (e.g., a speaker looking down while uttering a filler word during an awkward pause).
5. Infer delivery confidence using a custom-trained machine learning model that handles sequential correlation without data leakage.
6. Combine all components into a mathematically grounded, unified performance score that gracefully redistributes weights when visual or acoustic data is partially missing or unreliable.
7. Present actionable, numbers-driven coaching recommendations, dynamic pacing curves, and localized neural sentence rewrites through an intuitive, privacy-conscious interface.

---

## 9. MOTIVATION

1. **Accessibility and Equity:** Eliminating the high financial barrier of private speech coaching by providing institutional-grade, automated evaluation tools accessible on commodity consumer hardware.
2. **Objective Telemetry:** Replacing vague feedback (*"you seemed a bit nervous"*) with defensible empirical evidence (*"you spoke at 112 WPM, had four pauses exceeding 4.2 seconds, and broke eye contact for 38% of the duration"*).
3. **Cross-Modal Synergy:** Human communication is fundamentally multimodal. Identifying correlated behavior—such as nervous hand fidgeting occurring simultaneously with vocal stalling—provides vastly superior diagnostic insight compared to unimodal analysis.
4. **Data Privacy and Sovereignty:** Video and audio recordings of personal presentations contain sensitive biometric and personal data. Processing all pipelines locally without cloud transmission protects user privacy.

---

## 10. OBJECTIVES

The technical objectives of the SmartSpeak project are:
- **Objective 1:** Build a robust, multi-format media ingestion engine supporting files up to 500 MB and phone-camera wireless pairing via single-use QR tokens.
- **Objective 2:** Implement an automated audio extraction and acoustic enhancement pipeline utilizing FFmpeg filter chains and Faster-Whisper ASR with Silero VAD context padding.
- **Objective 3:** Implement computer vision pipelines utilizing MediaPipe FaceMesh, Pose, and Hands to compute baseline-calibrated eye contact, velocity-based head stability, and posture scores.
- **Objective 4:** Develop, train, and validate custom machine learning classifiers for posture assessment and delivery confidence, strictly evaluating them using group-aware splits to prevent temporal leakage.
- **Objective 5:** Design an explainable score fusion engine with dynamic proportional re-weighting, framing-reliability gating, and compound disfluency detection.
- **Objective 6:** Implement higher-order delivery analytics including speaking energy envelopes, Shannon entropy rhythm modeling, and post-pause momentum recovery.
- **Objective 7:** Deploy an offline neural rewrite engine leveraging a localized T5 transformer to generate fluent sentence alternatives for disfluent speech segments.
- **Objective 8:** Construct a responsive, accessible React frontend with deep linking, session isolation, interactive transcript synchronization, and print-optimized PDF reporting.
- **Objective 9:** Enforce data retention policies that automatically purge raw media files after 30 days while permanently preserving analytical session reports.
- **Objective 10:** Achieve comprehensive unit, integration, and regression test coverage across all backend services and frontend components.

---

## 11. SCOPE AND BOUNDARIES

### In Scope:
- Single-speaker presentation videos in English.
- Video formats: `.mp4`, `.avi`, `.mov`, `.webm` up to 500 MB.
- Static webcam, desktop, laptop, or stationary smartphone recording angles.
- Framing: Upper-body (head to torso) or seated presentation posture.
- Localized CPU-based execution for all transcription, vision, and ML inference tasks.
- Persistence via local JSON document storage with atomic writes and PyMongo API compatibility.

### Explicitly Out of Scope:
- Multi-speaker conversation separation (diarization).
- Non-English language recognition.
- Clinical or psychological diagnosis of chronic anxiety or cognitive traits.
- Semantic evaluation of presentation factual accuracy or conceptual depth.
- Low-light or extreme wide-angle surveillance footage where facial landmarks cannot be resolved.

---

## 12. EXISTING SYSTEMS AND THEIR LIMITATIONS

| Dimension | Toastmasters / Human Coaching | Cloud Video APIs (e.g., Zoom AI, generic ASR) | Standalone Academic Prototypes | SmartSpeak (Proposed System) |
|---|---|---|---|---|
| **Cost** | High ($50–$200/hr) | Subscription-based | Non-commercial | 100% Free, Open, Self-Contained |
| **Feedback Latency** | Days or post-session | Post-meeting batch | Offline manual scripts | Automated near-real-time pipeline |
| **Privacy** | Public observation | Third-party cloud processing | Variable | 100% Local, zero cloud transmission |
| **Modality** | Subjective multimodal | Audio-only transcript | Unimodal (Vision or Audio) | Truly Unified Multimodal Fusion |
| **Data Leakage in ML** | N/A | Proprietary / Unclear | Widespread random-row leakage | Strict Group-Aware validation |
| **Handling Missing Data** | Qualitative pardon | System failure or 0 score | Crushes score to 0 | Dynamic Proportional Re-weighting |
| **Explainability** | Vague intuition | Black-box percentage | Raw probabilities | Full formula breakdown payload |

---

## 13. PROPOSED SYSTEM ARCHITECTURE

SmartSpeak decomposes public speaking evaluation into five decoupled, asynchronous pipeline tiers:
1. **Ingestion & Media Preprocessing Tier:** File validation, storage staging, audio extraction, noise filtration, and uniform video frame decimation.
2. **Acoustic & Speech Analysis Tier:** Speech-to-text decoding, word timestamp generation, POS-tagged filler classification, pace tracking, and pause/repetition identification.
3. **Visual & Biometric Analysis Tier:** Facial landmark tracking, head pose estimation (`solvePnP`), body posture modeling, and hand gesture kinematics.
4. **Machine Learning & Feature Fusion Tier:** XGBoost confidence prediction, Random Forest posture classification, multimodal compound disfluency correlation, Delivery Dynamics modeling, T5 grammar rewriting, and composite scoring with reliability gating.
5. **Persistence, Aggregation & Presentation Tier:** Atomic document persistence, session scoping, profile progress tracking, competitive scoreboard aggregation, and interactive React user interfaces.

---

## 14. REQUIREMENTS ANALYSIS

### 14.1 Functional Requirements (FR)
- **FR-01 (Media Upload & Ingest):** The system shall accept video files (`.mp4`, `.avi`, `.mov`, `.webm`) up to 500 MB via multipart upload or QR-paired mobile streaming.
- **FR-02 (Audio Extraction & Enhancement):** The system shall convert video audio into 16 kHz mono WAV with high-pass, FFT denoiser, low-pass, and loudness normalization filtering.
- **FR-03 (Verbatim ASR Transcription):** The system shall transcribe speech with word-level timestamps and without suppressing disfluencies.
- **FR-04 (Disfluency & Pacing Telemetry):** The system shall detect filler words, silences $\ge 2.0\text{s}$, phrase repetitions, and compute rolling windowed WPM.
- **FR-05 (Gaze & Eye Contact Tracking):** The system shall measure ocular gaze using baseline-relative head orientation and detect look-away intervals $\ge 2.0\text{s}$.
- **FR-06 (Head Movement Stability):** The system shall flag rapid head rotations exceeding $45^\circ/\text{s}$ using consecutive landmark samples with spike rejection.
- **FR-07 (Posture Classification):** The system shall classify body posture as poor or good using a trained Random Forest model or threshold fallbacks.
- **FR-08 (Gesture Articulation):** The system shall quantify hand movement above the hip line and categorize activity as `too_few`, `average`, or `too_many`.
- **FR-09 (Composite Score Fusion):** The system shall combine Verbal (40%), Non-Verbal (40%), and ML Confidence (20%) scores, redistributing weights when components are missing or unreliable.
- **FR-10 (Delivery Dynamics & AI Rewriting):** The system shall evaluate pacing energy curves, rhythm entropy, and provide localized neural sentence rewrites.
- **FR-11 (Profiles & Scoreboard):** The system shall isolate sessions by profile, track improvement goals, and rank profiles with at least 2 eligible sessions.
- **FR-12 (Data Retention Pruning):** The system shall automatically delete raw media after 30 days while permanently preserving analytics.

### 14.2 Non-Functional Requirements (NFR)
- **NFR-01 (Portability & Local Execution):** All ML models and analysis pipelines shall execute on commodity x86/ARM CPU hardware without mandatory GPU or cloud connectivity.
- **NFR-02 (Data Integrity):** File persistence operations shall utilize atomic file-replacement mechanisms to prevent database corruption during parallel writes.
- **NFR-03 (Scientific Explainability):** The system shall provide verifiable mathematical derivations for all displayed scores; the frontend shall not fabricate calculations.
- **NFR-04 (Robust Error Handling):** Failure in an optional component (such as neural rewriting or confidence estimation) shall gracefully degrade without terminating the primary session report.

---

## 15. TECHNOLOGY STACK AND DEPENDENCY VERIFICATION

Every technology listed below is verified against the actual repository source code, `backend/requirements.txt`, and `frontend/package.json`.

### Table 1: Complete Technology Stack and Verified Module Versions

| Domain | Technology / Package | Verified Version | Implementation Role | Source File Reference |
|---|---|---|---|---|
| **Backend Runtime** | Python | 3.12+ | Core backend execution runtime | `backend/requirements.txt` |
| **Web Framework** | FastAPI | 0.115.14 | Asynchronous RESTful API framework | `backend/app/main.py:111` |
| **ASGI Server** | Uvicorn [standard] | 0.51.0 | Asynchronous HTTP server | `backend/app/main.py` |
| **Data Validation** | Pydantic / Pydantic-Settings | 2.11.10 / 2.7.1 | Request/response schemas, type safety, configuration | `backend/app/models/session.py:3`, `config.py:3` |
| **ASR Engine** | Faster-Whisper | 1.2.1 | CTranslate2-based int8 speech transcription with Silero VAD | `backend/app/services/speech_analyzer.py:137` |
| **ASR Fallback** | OpenAI-Whisper | 20250625 | PyTorch-based speech transcription fallback | `backend/app/services/speech_analyzer.py:229` |
| **Deep Learning** | PyTorch (torch) | 2.10.0 (CPU) | Backend tensor execution engine for Whisper/T5 | `backend/requirements.txt:16` |
| **NLP & POS Tagging** | spaCy (`en_core_web_sm`) | 3.7+ | Part-of-speech tagging for contextual filler classification | `backend/app/services/speech_analyzer.py:34` |
| **Text Rewrite Engine**| Transformers (HuggingFace) | 4.53.2 | T5 seq2seq model inference for grammar/fluency rewrites | `backend/app/services/rewrite_engine.py:66` |
| **Computer Vision** | OpenCV Headless (cv2) | 4.13.0.92 | Frame decoding, solvePnP, Haar cascades, image processing | `backend/app/services/visual_analyzer.py:15` |
| **Landmark Tracking**| MediaPipe | 0.10.14 | Holistic landmark estimation: FaceMesh, Pose, Hands | `backend/app/services/visual_analyzer.py:17` |
| **Machine Learning** | Scikit-learn | 1.4+ | Preprocessing pipelines, OneHotEncoder, Random Forest | `train_confidence.py:7`, `visual_analyzer.py:19` |
| **Gradient Boosting** | XGBoost | 2.0+ | Gradient boosted tree classifier for confidence prediction | `train_confidence.py:10`, `models/confidence_model.pkl`|
| **Explainable AI** | SHAP | 0.45+ | Shapley Additive Explanations for feature interpretability | `train_confidence.py:13`, `models/shap_summary.png` |
| **Media Extraction** | FFmpeg / imageio-ffmpeg | 0.6.0 | Audio demuxing, video decoding, and audio filtering | `backend/app/services/video_processor.py:27` |
| **Scheduling** | APScheduler | 3.11.2 | Periodic execution of data retention pruning | `backend/app/services/retention.py:12` |
| **Document Store** | Custom LocalAsyncCollection | Internal | Motor/PyMongo API-compatible persistent JSON database | `backend/app/db/database.py:74` |
| **Frontend Runtime** | React / React-DOM | 18.2.0 | Reactive user interface architecture | `frontend/package.json:16` |
| **Build Tooling** | Vite | 5.1.6 (5.4.21) | Frontend bundling and Hot Module Replacement | `frontend/package.json:34` |
| **Client Routing** | React Router DOM | 6.30.6 | Single-page application route management and deep-linking | `frontend/src/App.jsx:3` |
| **Iconography** | Lucide React | 0.359.0 | Scalable vector interface icons | `frontend/package.json:14` |
| **Mobile Pairing** | qrcode.react | 4.2.0 | QR code generation for practice session pairing | `frontend/package.json:15` |
| **Unit Testing (BE)**| pytest / pytest-asyncio | 8.4.2 / 1.4.0 | Asynchronous backend test runner and suite | `backend/requirements.txt:19` |
| **Unit Testing (FE)**| Vitest / Testing Library | 2.1.9 / 16.3.3 | Frontend component and integration testing suite | `frontend/package.json:35` |

---

## 16. OVERALL SYSTEM ARCHITECTURE

The SmartSpeak architecture connects user interactions, backend ingestion, processing micro-services, machine learning models, database storage, and presentation modules in a cohesive, event-driven pattern.

```mermaid
flowchart TD
    subgraph Client["Client Tier (React 18 + Vite)"]
        UI_Upload["Video Upload / Practice Mode"]
        UI_Phone["Phone Pairing (QR Code)"]
        UI_Report["Session Report & Video Player"]
        UI_Breakdown["Score Breakdown ('How is this calculated?')"]
        UI_Dash["Dashboard & Profile Workspace"]
        UI_Scoreboard["Competitive Scoreboard"]
    end

    subgraph API["Backend Gateway (FastAPI)"]
        R_Upload["/api/v1/upload"]
        R_Pairing["/api/v1/pairing"]
        R_Sessions["/api/v1/sessions"]
        R_Profiles["/api/v1/profiles"]
        R_Scoreboard["/api/v1/scoreboard"]
        R_Media["/api/v1/sessions/{id}/video"]
    end

    subgraph Processing["Processing & Analytics Tier"]
        Ingest["Video Ingestion & Validation (ingest.py)"]
        FFmpeg_Audio["FFmpeg Audio Filter (highpass, afftdn, loudnorm)"]
        FFmpeg_Frames["FFmpeg Frame Sampling (1.0 fps)"]
        ASR["Faster-Whisper STT (int8 CPU + Silero VAD)"]
        NLP_Filler["spaCy POS-Tagger & Filler Detection"]
        CV_EyeHead["MediaPipe FaceMesh (2.5 fps) + solvePnP"]
        CV_PoseHand["MediaPipe Pose & Hands (1.0 fps)"]
        ML_Conf["XGBoost Confidence Model (confidence_model.pkl)"]
        ML_Posture["Random Forest Posture Model (posture_model.pkl)"]
        Fusion["Score Fusion Engine (fusion_engine.py)"]
        Dynamics["Delivery Dynamics (Entropy & Energy)"]
        Rewrites["T5 Seq2Seq Rewrite Engine (t5-base)"]
    end

    subgraph Storage["Persistence & Retention Tier"]
        DB_Sessions[("sessions.json (Document Store)")]
        DB_Profiles[("profiles.json (Document Store)")]
        FS_Staging["/data/staging (Raw Videos)"]
        FS_Processed["/data/processed (Frames & WAV)"]
        Scheduler["APScheduler (30-Day Media Retention)"]
    end

    UI_Upload --> R_Upload
    UI_Phone --> R_Pairing
    UI_Dash --> R_Profiles
    UI_Scoreboard --> R_Scoreboard
    UI_Report --> R_Sessions
    UI_Report --> R_Media

    R_Upload --> Ingest
    R_Pairing --> Ingest
    Ingest --> FS_Staging
    Ingest --> DB_Sessions

    FS_Staging --> FFmpeg_Audio
    FS_Staging --> FFmpeg_Frames
    FFmpeg_Audio --> FS_Processed
    FFmpeg_Frames --> FS_Processed

    FS_Processed --> ASR
    ASR --> NLP_Filler
    NLP_Filler --> DB_Sessions

    FS_Processed --> CV_PoseHand
    FS_Staging --> CV_EyeHead
    CV_EyeHead --> DB_Sessions
    CV_PoseHand --> ML_Posture
    CV_PoseHand --> ML_Conf
    ML_Conf --> DB_Sessions

    DB_Sessions --> Fusion
    Fusion --> Dynamics
    Fusion --> Rewrites
    Fusion --> DB_Sessions

    Scheduler --> FS_Staging
    Scheduler --> FS_Processed

    R_Profiles --> DB_Profiles
    R_Scoreboard --> DB_Sessions
    R_Scoreboard --> DB_Profiles
    R_Sessions --> DB_Sessions
    R_Media --> FS_Staging
```

---

## 17. MODULE-WISE DESIGN AND COMPONENT INTERACTION

### Table 2: Source Code Map and Core Module Responsibilities

| File or Module Path | Primary Responsibility | Direct Inputs | Primary Outputs | Invoked By / Calling Module | Status / Evidence |
|---|---|---|---|---|---|
| `backend/app/main.py` | Application entry point, lifespan management, model prewarming, routing | Environment config | FastAPI application instance | ASGI Uvicorn server | Verified implementation (`main.py:111`) |
| `backend/app/config.py` | Central configuration, thresholds, directory path resolution | `.env` variables | `Settings` singleton | Entire backend codebase | Verified implementation (`config.py:6`) |
| `backend/app/db/database.py` | Motor/PyMongo API-compatible persistent local JSON document store | Session/Profile dicts | Persistent disk records | All services & routers | Verified implementation (`database.py:74`) |
| `backend/app/services/ingest.py` | Media file validation, size capping, staging, session creation | `UploadFile`, `profile_id` | `session_id`, file size, metadata | `upload.py`, `pairing.py` | Verified implementation (`ingest.py:24`) |
| `backend/app/services/video_processor.py`| Audio extraction, FFmpeg filtering, 1 fps frame extraction, pipeline chaining | Staged video path | `audio.wav`, extracted JPEG frames | Background task from ingest | Verified implementation (`video_processor.py:60`) |
| `backend/app/services/speech_analyzer.py`| Speech-to-text, POS filler classification, WPM pacing, pauses, repetitions | `audio.wav` path | `SpeechAnalysisResult` | `video_processor.py:256` | Verified implementation (`speech_analyzer.py:584`) |
| `backend/app/services/visual_analyzer.py`| Eye contact, head pose, posture, gestures, and confidence feature extraction | Staged video & frames | `VisualAnalysisResult`, `confidence_dict` | `video_processor.py:259` | Verified implementation (`visual_analyzer.py:699`) |
| `backend/app/services/head_movement.py` | Pure angular velocity calculation, spike rejection, stability scoring | Sequence of landmark poses | `HeadMovementData` | `visual_analyzer.py:686` | Verified implementation (`head_movement.py:108`) |
| `backend/app/services/fusion_engine.py` | Temporal correlation, mistake identification, composite scoring, breakdown | Speech, visual, conf dicts | `FusionReportResult` | `video_processor.py:269` | Verified implementation (`fusion_engine.py:1126`) |
| `backend/app/services/delivery_dynamics.py`| Pacing energy curve, peak placement, Shannon rhythm entropy, pause recovery | `speech_analysis` dict | Delivery dynamics dictionary | `fusion_engine.py:1097` | Verified implementation (`delivery_dynamics.py:225`) |
| `backend/app/services/improvement_plan.py`| Metric gap prioritization, coaching drill generation, focus goal picking | Speech & visual dicts | `List[ImprovementAction]` | `fusion_engine.py:1095` | Verified implementation (`improvement_plan.py:269`) |
| `backend/app/services/rewrite_engine.py`| Deterministic disfluency cleanup + local T5 neural grammar rewriting | Transcript words, mistakes | `List[RewriteItem]` | `fusion_engine.py:1104` | Verified implementation (`rewrite_engine.py:213`) |
| `backend/app/services/profile_service.py`| Speaker profile CRUD, migration, and session reassignment | Profile requests | `ProfileDocument` | `profiles.py`, `ingest.py` | Verified implementation (`profile_service.py:34`) |
| `backend/app/services/profile_stats.py` | Profile progress summaries, trend comparisons, scoreboard ranking | Profile documents | Summary & Scoreboard payloads | `profiles.py`, `scoreboard.py` | Verified implementation (`profile_stats.py:165`) |
| `backend/app/services/retention.py` | 30-day scheduled media pruning preserving analytics records | Sessions database | Purged count | APScheduler in `main.py` | Verified implementation (`retention.py:15`) |
| `backend/app/routers/upload.py` | Handles multipart video uploads and session dispatch | HTTP multipart form | `UploadResponse` | Client `VideoUploader.jsx` | Verified implementation (`upload.py:27`) |
| `backend/app/routers/pairing.py` | Manages mobile QR code pairing and mobile uploads | Pairing tokens, file streams | Pairing token / status | Client `PhonePair.jsx` | Verified implementation (`pairing.py:38`) |
| `backend/app/routers/sessions.py` | Session polling, status inspection, history retrieval, comparisons | Session queries | Session responses | Client `StatusTracker.jsx` | Verified implementation (`sessions.py:28`) |
| `frontend/src/App.jsx` | Client application shell, routing, session isolation guards | Browser URL / routes | React DOM trees | Client `main.jsx` | Verified implementation (`App.jsx:35`) |
| `frontend/src/ProfileContext.jsx` | Global state management for speaker profiles and active selection | LocalStorage / API | Profile context provider | Header, Dashboard, Pages | Verified implementation (`ProfileContext.jsx:17`) |
| `frontend/src/components/ScoreBreakdownPanel.jsx`| Renders explainability payload ("How is this calculated?") | `score_breakdown` dict | DOM calculation cards | `StatusTracker.jsx` | Verified implementation (`ScoreBreakdownPanel.jsx:110`) |

---

## 18. DATASET AND FEATURE ENGINEERING

SmartSpeak's machine learning components depend on two distinct empirical datasets, rigorously documented below.

### 18.1 Confidence Classifier Dataset (`data/confidence_features.csv`)
- **Origin:** Sequential landmark recordings derived from full-body speaker presentations.
- **Physical Format:** CSV file (`1,898,327` bytes).
- **Total Samples (Rows):** Exactly **5,949** frames.
- **Features:** 18 input features (15 continuous numeric, 3 discrete categorical).
- **Target Label:** `confidence_label` with three classes:
  - `Confident`: 3,132 samples (52.65%)
  - `Neutral`: 1,662 samples (27.94%)
  - `Low`: 1,155 samples (19.41%)
- **Contiguous Block Structure:** Because video frames captured consecutively are virtually identical, temporal autocorrelation creates severe leakage under standard random train/test splitting. In `train_confidence.py`, contiguous blocks are identified whenever `confidence_label` transitions:
  $$\text{block\_id}_t = \sum_{k=1}^t \mathbb{I}(\text{label}_k \neq \text{label}_{k-1})$$
  This yields exactly **601 distinct blocks**, with an average block length of **9.90 frames** (range: 1 to 225 frames).

### 18.2 Posture Classifier Dataset (`human_verification/human_verified_posture_labels.csv`)
- **Origin:** High-resolution physical posture frames captured across 10 distinct human speakers (Folders 1–10).
- **Physical Format:** CSV file with full landmark annotations and manual human labels.
- **Total Evaluated Frames:** 180 frames (160 complete, valid landmark-tracked frames).
- **Class Balance (160 Valid Frames):**
  - `Best Posture`: 78 frames (48.75%)
  - `Poor Posture`: 45 frames (28.13%)
  - `Good Posture`: 37 frames (23.12%)
- **Speaker Exclusion Documentation (Folder 11):** Folder 11 contained 31 frames. It was excluded from training based on a 4-sigma Z-score calibration ($Z = +4.00$, normalized shoulder span $= 0.5594$ vs. dataset mean $= 0.1318$). The extreme camera close-up flattened 2D angular projections across the image plane, artificially inflating the "Best Posture" rate to 96.8%. Folder 6 (94.5% Poor Posture) was retained because its camera distance was normal ($Z = -0.39$), correctly capturing a speaker physically seated sideways.

### Table 3: Complete 18-Feature Confidence Engineering Dictionary

| Feature Name | Source Landmark | Type | Exact Extraction Mathematical Rule | Units / Range | Physical / Behavioral Justification |
|---|---|---|---|---|---|
| `eye_shoulder_y_ratio` | Eyes (2, 5), Shoulders (11, 12) | Numeric | $\frac{\frac{y_{\text{leye}} + y_{\text{reye}}}{2} - \frac{y_{\text{lsh}} + y_{\text{rsh}}}{2}}{\text{span}_{\text{shoulder}}}$ | Normalized float $[-1.5, 0.0]$ | Quantifies neck extension and upright head carriage. |
| `shoulder_y_diff` | Shoulders (11, 12) | Numeric | $\|y_{\text{lsh}} - y_{\text{rsh}}\|$ | Normalized float $[0.0, 0.5]$ | Detects asymmetric shoulder drops, slouching, or lateral leaning. |
| `wrist_distance_x` | Wrists (15, 16) | Numeric | $\|x_{\text{lwrist}} - x_{\text{rwrist}}\|$ | Normalized float $[0.0, 1.0]$ | Measures horizontal hand spacing across the image plane. |
| `wrist_shoulder_ratio` | Wrists (15, 16), Shoulders (11, 12) | Numeric | $\frac{\|x_{\text{lwrist}} - x_{\text{rwrist}}\|}{\text{span}_{\text{shoulder}}}$ | Ratio $[0.0, 3.5]$ | Primary SHAP feature: open, expansive posture indicates confidence. |
| `nose_eye_center_offset_x` | Nose (0), Eyes (2, 5) | Numeric | $x_{\text{nose}} - \frac{x_{\text{leye}} + x_{\text{reye}}}{2}$ | Normalized float $[-0.2, 0.2]$ | Measures head turning away from direct camera orientation. |
| `shoulder_span` | Shoulders (11, 12) | Numeric | $\sqrt{(x_{\text{lsh}} - x_{\text{rsh}})^2 + (y_{\text{lsh}} - y_{\text{rsh}})^2}$ | Normalized float $[0.05, 0.8]$ | Scale normalizer; establishes proximity and torso depth. |
| `hip_shoulder_y_diff` | Hips (23, 24), Shoulders (11, 12) | Numeric | $\frac{\frac{y_{\text{lhip}} + y_{\text{rhip}}}{2} - \frac{y_{\text{lsh}} + y_{\text{rsh}}}{2}}{\text{span}_{\text{shoulder}}}$ | Ratio $[0.5, 3.0]$ | Torso height normalization; captures vertical slouching. |
| `body_lean_x` | Shoulders, Hips | Numeric | $\frac{x_{\text{lsh}} + x_{\text{rsh}}}{2} - \frac{x_{\text{lhip}} + x_{\text{rhip}}}{2}$ | Normalized float $[-0.3, 0.3]$ | Measures lateral spinal tilt away from pelvic base. |
| `shoulder_center_x` | Shoulders (11, 12) | Numeric | $\frac{x_{\text{lsh}} + x_{\text{rsh}}}{2}$ | Frame ratio $[0.0, 1.0]$ | Tracks speaker horizontal framing centeredness. |
| `hip_center_x` | Hips (23, 24) | Numeric | $\frac{x_{\text{lhip}} + x_{\text{rhip}}}{2}$ | Frame ratio $[0.0, 1.0]$ | Tracks pelvic stability and body sway across time. |
| `spine_angle` | Shoulder & Hip midpoints | Numeric | $\text{atan2}(y_{\text{hip}} - y_{\text{sh}}, x_{\text{sh}} - x_{\text{hip}}) \times \frac{180}{\pi}$ | Degrees $[0^\circ, 180^\circ]$ | Verticality of spinal column relative to image coordinates. |
| `eye_distance` | Eyes (2, 5) | Numeric | $\sqrt{(x_{\text{leye}} - x_{\text{reye}})^2 + (y_{\text{leye}} - y_{\text{reye}})^2}$ | Normalized float $[0.01, 0.3]$ | Inter-pupillary proxy for facial scale. |
| `head_tilt_angle` | Eyes (2, 5) | Numeric | $\text{atan2}(y_{\text{reye}} - y_{\text{leye}}, x_{\text{reye}} - x_{\text{leye}}) \times \frac{180}{\pi}$ | Degrees $[-90^\circ, 90^\circ]$ | Lateral head canting (roll). |
| `eye_distance_ratio` | Eyes, Shoulders | Numeric | $\frac{\text{eye\_distance}}{\text{span}_{\text{shoulder}}}$ | Ratio $[0.05, 0.5]$ | Face-to-torso proportion; identifies leaning toward camera. |
| `shoulder_slope` | Shoulders (11, 12) | Numeric | $\|y_{\text{lsh}} - y_{\text{rsh}}\|$ | Normalized float $[0.0, 0.5]$ | Duplicate collinear feature ensuring gradient responsiveness. |
| `head_direction` | Derived Rule | Categorical | Threshold logic on nose offset, eye ratio, and tilt | 4 classes | High-level discretization: Straight, Center, Left, Right. |
| `arm_position` | Derived Rule | Categorical | Threshold logic on wrist ratio and shoulder slope | 3 classes | Body openness: Closed Arms, Partially Open, Open Arms. |
| `posture` | Derived Rule | Categorical | Threshold logic on shoulder Y-difference | 3 classes | Physical carriage: Upright, Stiff, Slouched. |

---

## 19. SPEECH PROCESSING AND TRANSCRIPTION PIPELINE

### 19.1 Audio Extraction and Upstream Conditioning
Audio is extracted from the staged video using FFmpeg into a 16 kHz, 16-bit, single-channel (mono) PCM WAV container (`audio.wav`). Before automatic speech recognition, SmartSpeak routes the audio stream through an advanced, voice-tailored 4-stage filter chain:
```bash
ffmpeg -y -i staged_video.mp4 -vn -ac 1 -ar 16000 \
  -af "highpass=f=80,afftdn=nr=12:nf=-25,lowpass=f=8000,loudnorm=I=-16:TP=-1.5:LRA=11" \
  -c:a pcm_s16le audio.wav
```
- **High-Pass Filter (`highpass=f=80`):** Attenuates structural low-frequency acoustic noise below 80 Hz, including table thumps, HVAC rumble, and mechanical microphone vibration.
- **FFT Noise Reduction (`afftdn=nr=12:nf=-25`):** Applies fast Fourier transform broadband spectral noise reduction at 12 dB reduction strength with a -25 dB noise floor, stripping continuous computer fan noise and ambient room hiss.
- **Low-Pass Filter (`lowpass=f=8000`):** Removes high-frequency hiss and electromagnetic interference above 8,000 Hz, preserving the essential 300–3,400 Hz human vocal formant band.
- **EBU R128 Loudness Normalization (`loudnorm=I=-16:TP=-1.5:LRA=11`):** Normalizes integrated audio loudness to -16 LUFS with a -1.5 dBFS true peak, preventing transcription degradation on quiet speakers.
- **Resilient Fallback:** If the system FFmpeg build lacks `afftdn`, the processor automatically falls back to `highpass + loudnorm`. If that fails, it falls back to raw 16 kHz mono extraction.

### 19.2 Faster-Whisper ASR Configuration
The primary transcription engine is **Faster-Whisper** (`faster-whisper==1.2.1`), utilizing CTranslate2 with int8 quantization on CPU. The configuration parameters in `speech_analyzer.py:166` are:
- `model_size`: `"base"` (cached in memory)
- `device`: `"cpu"`, `compute_type`: `"int8"`
- `beam_size`: 1 (Greedy search; operates 3.5× faster than beam size 5 with equivalent accuracy following upstream denoising)
- `temperature`: 0.0 (Deterministic, most-likely decoding)
- `condition_on_previous_text`: `False` (Crucial safeguard: prevents hallucination loops where an early audio artifact repeats across subsequent segments)
- `word_timestamps`: `True` (Extracts start/end timestamps and token probabilities)
- `vad_filter`: `True` (Silero Voice Activity Detection filters silent chunks)
- `vad_parameters`: `{"min_silence_duration_ms": 500, "speech_pad_ms": 2000}`
- `initial_prompt`: *"Transcribe speech accurately including natural pauses and filler words like um and uh."*

> [!IMPORTANT]
> **VAD Speech Padding Empirical Finding (`speech_pad_ms=2000`):**
> Benchmarking revealed that default Silero VAD (0 ms padding) prematurely clipped utterance boundaries. On a 105-word presentation, default VAD transcribed only 41 words—discarding ~60% of spoken content. Configuring `speech_pad_ms=2000` restored the full 105 words while retaining complete silence-hallucination suppression (`scripts/vad_comparison.py`).

---

## 20. COMPUTER VISION AND VISUAL ANALYSIS PIPELINE

The visual analysis pipeline executes two decoupled video processing passes to balance precision with computational throughput:

### 20.1 Pass 1: Eye Contact and Head Pose (2.5 fps)
Sampled directly from video at 2.5 frames per second (`EYE_CONTACT_SAMPLING_FPS = 2.5`):
1. **Frame Resizing:** Frames are scaled to a maximum width of 640 pixels (preserving aspect ratio) to accelerate processing.
2. **Landmark Extraction:** MediaPipe FaceMesh detects 468 3D facial landmarks.
3. **Crop-and-Upscale FaceMesh Fallback:** When full-frame FaceMesh fails (e.g., in portrait 4K footage where faces occupy $< 70\text{px}$ width), Haar Cascades localize the facial box. The box is expanded by a 75% margin (`FACE_CROP_MARGIN_RATIO = 0.75`), cropped, upscaled to $480 \times 480$ pixels (`FACE_CROP_UPSCALE_SIZE = 480`), and re-evaluated with FaceMesh. Landmarks are re-projected back to full-frame coordinates.
4. **solvePnP Pose Estimation:** 6 key facial points are matched against a standard 3D anthropometric face model:
   - Nose tip: Landmark 1 $\to (0, 0, 0)$
   - Chin: Landmark 152 $\to (0, -330, -65)$
   - Left eye outer corner: Landmark 33 $\to (-225, 170, -135)$
   - Right eye outer corner: Landmark 263 $\to (225, 170, -135)$
   - Left mouth corner: Landmark 61 $\to (-150, -150, -125)$
   - Right mouth corner: Landmark 291 $\to (150, -150, -125)$
   `cv2.solvePnP` computes rotation vector $r$ and translation vector $t$, decomposed via `cv2.Rodrigues` and `cv2.decomposeProjectionMatrix` into Euler angles: Pitch, Yaw, and Roll.
5. **Baseline-Relative Gaze Calibration:** Rather than using rigid absolute cutoffs (which fail when webcams sit below eye level), gaze is measured relative to the speaker's own median session pose:
   $$\text{yaw\_dev} = |\text{yaw} - \text{median\_yaw}|, \quad \text{pitch\_dev} = \text{pitch} - \text{median\_pitch}$$
   Looking away is flagged when $\text{yaw\_dev} > 8.0^\circ$ or $\text{pitch\_dev} < -10.0^\circ$ (looking down). Sustained gaze breaks $\ge 2.0\text{s}$ are logged as disfluency events.

### 20.2 Pass 2: Body Posture, Hand Gestures, and Confidence (1.0 fps)
Sampled on extracted JPEG frames at 1.0 frame per second (`FRAME_SAMPLE_RATE_FPS = 1.0`):
1. **MediaPipe Pose (33 Landmarks):** Evaluates shoulder tilt ($\theta_{\text{shoulder}}$), spine inclination ($\theta_{\text{spine}}$), and shoulder height differential ($\Delta y_{\text{shoulder}}$).
2. **Posture Verdict:** Handled by the custom Random Forest classifier (`posture_model.pkl`). If the model is missing, it falls back to geometric thresholds ($\theta_{\text{shoulder}} > 10.0^\circ$ or $\theta_{\text{spine}} > 15.0^\circ$). If Pose fails, Haar Cascade torso symmetry is evaluated.
3. **MediaPipe Hands (21 Landmarks):** Tracks wrist coordinates relative to shoulder span. Hands active above the hip line with centroid displacement $\ge 0.04$ or relative wrist velocity $\ge 0.12$ are classified as dynamic gesturing.
4. **Gesture Frequency Classification:**
   - Active Hand Percentage $< 15.0\% \implies \text{too\_few}$
   - Active Hand Percentage $> 60.0\% \implies \text{too\_many}$
   - Otherwise $\implies \text{average}$

---

## 21. CUSTOM MACHINE LEARNING MODELS

### Table 4: Custom Model Inventory

| Model Name | Target Task | Core Algorithm | Artifact Path | Input Dimensions | Training Strategy | Production Status |
|---|---|---|---|---|---|---|
| **Confidence Classifier** | Speaker Delivery Confidence | XGBoost Classifier (`n_est=100`, `lr=0.3`) | `models/confidence_model.pkl` | 18 features (15 num, 3 cat) | GroupShuffleSplit (Block Grouped, 80/20) | Active in Production (`visual_analyzer.py:28`) |
| **Confidence Reference** | Model Comparison Baseline | Random Forest (`n_est=100`) | N/A (Comparative script) | 18 features (15 num, 3 cat) | GroupShuffleSplit (Block Grouped, 80/20) | Offline Baseline (`train_confidence.py`) |
| **Posture Classifier** | Spinal / Shoulder Ergonomics | Random Forest (`n_est=100`, `max_depth=6`) | `models/posture_model.pkl` | 4 features (geometric) | GroupShuffleSplit (Subject Grouped, 80/20) | Active in Production (`visual_analyzer.py:52`) |
| **Posture Reference** | Model Comparison Baseline | XGBoost Classifier (`n_est=100`, `max_depth=4`) | N/A (Comparative script) | 4 features (geometric) | GroupShuffleSplit (Subject Grouped, 80/20) | Offline Baseline (`train_posture_classifier.py`)|
| **ASR Model** | Speech Transcription | Faster-Whisper Base | Pretrained (int8 CTranslate2) | 16 kHz Mono Audio | OpenAI Pretrained | Active in Production (`speech_analyzer.py:137`)|
| **Neural Rewrite Model**| Grammar / Fluency Rewrite | T5 Seq2Seq (`t5-base`) | HuggingFace Local Cache | Tokenized clause string | Vennify Fine-Tuned | Active in Production (`rewrite_engine.py:68`) |

---

## 22. MODEL TRAINING, EVALUATION, AND LEAKAGE MITIGATION

### 22.1 The Data Leakage Problem in Sequential Presentation Video
In computer vision models processing continuous video frames, adjacent frames $t$ and $t+1$ exhibit near-identical spatial coordinates. If a standard random train/test split is applied at the row level, frame $t$ lands in the training partition and frame $t+1$ lands in the test partition. This constitutes severe data leakage, artificially inflating validation accuracy while masking real-world failure on unseen speakers.

### 22.2 Empirical Demonstration: Confidence Model Validation
To scientifically prove and mitigate this issue, both models were trained under two rigorous splitting regimes (`train_confidence.py`):
1. **Naive Split (Random-Row):** Uniform random 80/20 train/test split ignoring sequence boundaries.
2. **Group-Aware Split (Block-Grouping):** An 80/20 split based on `block_id` using scikit-learn's `GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=42)`. All frames from an identical temporal block appear strictly in either the train or test set.

### Table 5: Confidence Classifier Split Comparison

| Splitting Strategy | Model Architecture | Test Accuracy | Macro Precision | Macro Recall | Macro F1-Score | Leakage Impact |
|---|---|---|---|---|---|---|
| **Naive (Random-Row)** | Random Forest | 0.9782 | 0.9823 | 0.9748 | 0.9783 | Artificially inflated |
| **Naive (Random-Row)** | XGBoost | 0.9807 | 0.9800 | 0.9804 | 0.9802 | Artificially inflated |
| **Group-Aware (Block-Grouped)** | Random Forest | 0.9583 | 0.9572 | 0.9463 | 0.9515 | True generalization |
| **Group-Aware (Block-Grouped)** | **XGBoost (Selected)** | **0.9614** | **0.9589** | **0.9508** | **0.9547** | **Production Baseline** |

### Table 6: Confusion Matrix — Chosen XGBoost Model (Group-Aware Split)

| Actual Class \ Predicted Class | Low | Neutral | Confident | Class Recall |
|---|---|---|---|---|
| **Low** | **342** | 5 | 0 | 98.56% |
| **Neutral** | 2 | **240** | 28 | 88.89% |
| **Confident** | 0 | 15 | **664** | 97.79% |

### 22.3 Posture Classifier Evaluation and Subject Cross-Validation
The posture classifier was evaluated across 10 distinct physical individuals (`folder_id` 1 to 10) in `train_posture_classifier.py`:
- **Group-Aware Single-Split Test (Held-Out Subjects 2 & 9):**
  - **Random Forest (Selected):** Accuracy **95.65%** (22 out of 23 frames correct), Macro F1 **0.9649**.
  - **XGBoost:** Accuracy **86.96%**, Macro F1 **0.8936**.
- **5-Fold Group Cross-Validation Across All 10 Subjects:**
  - **Random Forest:** Accuracy **$91.11\% \pm 6.63\%$**, Macro F1 **0.8941**.
  - **XGBoost:** Accuracy **$90.28\% \pm 4.93\%$**, Macro F1 **0.8774**.

---

## 23. MATHEMATICAL FORMULATIONS AND SCORE COMPUTATION

Every equation below represents the exact mathematical implementation found in `backend/app/services/`.

```
========================================================================================
                          SMARTSPEAK MATHEMATICAL FORMULATIONS
========================================================================================
```

### 23.1 Verbal Delivery Sub-Score ($S_{\text{Verbal}}$)
Located in `fusion_engine.py:744-811`. Normalized to $[0, 100]$.
$$S_{\text{Verbal}} = 0.40 \cdot S_{\text{Filler}} + 0.30 \cdot S_{\text{WPM}} + 0.30 \cdot S_{\text{Pause}}$$

#### 1. Filler Ratio Sub-Score ($S_{\text{Filler}}$)
$$\text{filler\_ratio} = \frac{\text{filler\_word\_count}}{\max(1, \text{total\_words})}$$
$$S_{\text{Filler}} = \max(0.0, 100.0 - (\text{filler\_ratio} \cdot 300.0))$$
*Characteristics:* A 2% filler ratio yields 94.0; 5% yields 85.0; 10% yields 70.0; and $\ge 33.3\%$ drops to 0.0.

#### 2. WPM Pacing Sub-Score ($S_{\text{WPM}}$)
Target conversational public speaking range: $[130.0, 160.0]$ WPM.
$$S_{\text{WPM}} = \begin{cases} 
100.0 & \text{if } 130.0 \le \text{WPM} \le 160.0 \\
\max(0.0, 100.0 - 1.5 \cdot (130.0 - \text{WPM})) & \text{if } \text{WPM} < 130.0 \\
\max(0.0, 100.0 - 1.5 \cdot (\text{WPM} - 160.0)) & \text{if } \text{WPM} > 160.0 
\end{cases}$$

#### 3. Pause and Fluency Sub-Score ($S_{\text{Pause}}$)
$$S_{\text{Pause}} = \max\left(0.0, 100.0 - \sum_{p \in \text{Pauses}} D(p) - 5.0 \cdot \sum_{r \in \text{Repetitions}} \text{count}(r)\right)$$
Where the pause penalty function $D(p)$ for pause duration $d$ is:
$$D(p) = \begin{cases} 
15.0 & \text{if } d \ge 6.0\text{s} \\
10.0 & \text{if } 4.0\text{s} \le d < 6.0\text{s} \\
5.0 & \text{if } 2.0\text{s} \le d < 4.0\text{s} \\
0.0 & \text{otherwise}
\end{cases}$$

---

### 23.2 Non-Verbal Delivery Sub-Score ($S_{\text{Non-Verbal}}$)
Located in `fusion_engine.py:813-880`. Standard weights: Eye (35%), Posture (30%), Gestures (20%), Head Movement (15%).
$$S_{\text{Non-Verbal}} = \frac{0.35 \cdot S_{\text{Eye}} + 0.30 \cdot S_{\text{Posture}} + 0.20 \cdot S_{\text{Gesture}} + 0.15 \cdot S_{\text{Head}}}{W_{\text{NV\_Total}}}$$
Where $W_{\text{NV\_Total}} = \sum_{k \in \text{Active}} w_k \le 1.0$.

#### 1. Eye Contact Score ($S_{\text{Eye}}$)
$$S_{\text{Eye}} = \text{clip}\left(\frac{\text{frames}_{\text{eye\_contact}}}{\text{total\_face\_frames}} \cdot 100.0, 0.0, 100.0\right)$$

#### 2. Posture Score ($S_{\text{Posture}}$)
$$S_{\text{Posture}} = \text{clip}\left(\frac{\text{frames}_{\text{good\_posture}}}{\text{total\_posture\_frames}} \cdot 100.0, 0.0, 100.0\right)$$

#### 3. Gesture Classification Score ($S_{\text{Gesture}}$)
$$S_{\text{Gesture}} = \begin{cases} 
100.0 & \text{if classification} = \text{"average"} \quad (15\% \le \text{active} \le 60\%) \\
60.0 & \text{if classification} = \text{"too\_few"} \quad (\text{active} < 15\%) \\
65.0 & \text{if classification} = \text{"too\_many"} \quad (\text{active} > 60\%) \\
80.0 & \text{otherwise}
\end{cases}$$

#### 4. Head Movement Stability Score ($S_{\text{Head}}$)
Located in `head_movement.py:156`. Evaluated strictly on landmark-tracked frames:
$$\omega_i = \frac{\sqrt{(\Delta \text{pitch}_i)^2 + (\Delta \text{yaw}_i)^2 + (\Delta \text{roll}_i)^2}}{\max(10^{-3}, \Delta t_i)}$$
A sample is flagged if $\omega_i > 45.0^\circ/\text{s}$ and passes single-sample spike rejection:
$$S_{\text{Head}} = \max\left(0.0, \text{round}\left(100.0 \cdot \left(1.0 - \frac{\text{flagged\_samples}}{\text{landmark\_samples}}\right), 2\right)\right)$$
*Provenance Gate:* If $\text{landmark\_samples} < 8$ or $\text{coverage} < 10.0\%$, $S_{\text{Head}} = \text{None}$ (weight redistributed; never fabricated as 100%).

---

### 23.3 Machine Learning Confidence Sub-Score ($S_{\text{Confidence}}$)
Located in `visual_analyzer.py:851-853` and `fusion_engine.py:882-894`.
For each frame $t$, the XGBoost model outputs class probability vector $[P(\text{Low}), P(\text{Neutral}), P(\text{Confident})]$:
$$s_t = 100.0 \cdot P(\text{Confident}) + 50.0 \cdot P(\text{Neutral}) + 0.0 \cdot P(\text{Low})$$
$$S_{\text{Confidence}} = \text{clip}\left(\frac{1}{T} \sum_{t=1}^T s_t, 0.0, 100.0\right)$$

---

### 23.4 Composite SmartSpeak Performance Index ($\text{Index}$)
Located in `fusion_engine.py:896-913`.
$$\text{Index} = \text{round}\left(\frac{0.40 \cdot S_{\text{Verbal}} + 0.40 \cdot S_{\text{Non-Verbal}} + 0.20 \cdot S_{\text{Confidence}}}{W_{\text{Total}}}, 1\right)$$
Where $W_{\text{Total}} = \sum_{m \in \text{Available}} w_m$.

### 23.5 Grade Boundary Mapping
- $\text{Index} \ge 85.0 \implies \mathbf{Executive}$
- $70.0 \le \text{Index} < 85.0 \implies \mathbf{Polished}$
- $50.0 \le \text{Index} < 70.0 \implies \mathbf{Competent}$
- $\text{Index} < 50.0 \implies \mathbf{Needs\ Practice}$

---

## 24. SCORE FUSION, RELIABILITY GATING, AND MISSING-DATA HANDLING

### 24.1 Framing-Reliability Gating Rule
In seated or tight camera framings, a speaker's wrists and hips may not be visible. Because `wrist_shoulder_ratio` is the highest-weighted SHAP feature in the confidence model, forcing inference on cropped video forces the model into Out-Of-Distribution (OOD) failure. 

To eliminate this vulnerability, SmartSpeak enforces the **Framing Reliability Gate** (`fusion_engine.py:394-419`):
$$\text{Gated Out} \iff \mu(\text{wrist\_visibility}) < 0.60 \quad \lor \quad \text{Pct}(\text{both wrists} > 0.3) < 70.0\%$$
When gated out:
- $S_{\text{Confidence}}$ is set to `None`.
- Its 0.20 weight is dynamically redistributed across Verbal and Non-Verbal scores:
  $$w_{\text{Verbal}}^{\text{eff}} = \frac{0.40}{0.40 + 0.40} = 0.50, \quad w_{\text{Non-Verbal}}^{\text{eff}} = \frac{0.40}{0.40 + 0.40} = 0.50$$
- The system explains the exclusion in the score breakdown payload rather than silently corrupting the final score.

### 24.2 Dynamic Proportional Re-Weighting Matrix

| Operational Scenario | $S_{\text{Verbal}}$ Weight | $S_{\text{Non-Verbal}}$ Weight | $S_{\text{Confidence}}$ Weight | Sum Divisor ($W_{\text{Total}}$) | Effective Formula |
|---|---|---|---|---|---|
| **Full Session (All Valid)** | 0.40 (40%) | 0.40 (40%) | 0.20 (20%) | 1.00 | $0.40 \cdot V + 0.40 \cdot NV + 0.20 \cdot C$ |
| **Confidence Gated Out (Poor Framing)**| 0.40 (50%) | 0.40 (50%) | 0.00 (0%) | 0.80 | $(0.40 \cdot V + 0.40 \cdot NV) / 0.80$ |
| **Head Movement Missing (<10% coverage)**| 0.40 (40%) | 0.40 (NV reweighted) | 0.20 (20%) | 1.00 | $NV = (0.35 \cdot \text{Eye} + 0.30 \cdot \text{Post} + 0.20 \cdot \text{Gest}) / 0.85$ |
| **Audio Only (No Face/Body Detected)** | 0.40 (100%)| 0.00 (0%) | 0.00 (0%) | 0.40 | $0.40 \cdot V / 0.40 = V$ |
| **Video Only (Muted Presentation)** | 0.00 (0%) | 0.40 (66.7%) | 0.20 (33.3%) | 0.60 | $(0.40 \cdot NV + 0.20 \cdot C) / 0.60$ |

---

## 25. DATABASE SCHEMA AND RESTFUL API DESIGN

### 25.1 Local Async Document Persistence
The persistence layer in `backend/app/db/database.py` implements a self-contained local JSON document store with full API equivalence to Motor/PyMongo (`find_one`, `find`, `insert_one`, `update_one`, `delete_one`, `count_documents`). Documents are stored in `data/sessions.json` and `data/profiles.json`. Atomic writes are guaranteed via temporary file swapping:
```python
tmp_file = self._storage_file.with_suffix(".tmp")
with open(tmp_file, "w", encoding="utf-8") as f:
    json.dump(self._store, f, indent=2, default=str)
tmp_file.replace(self._storage_file)
```

### 25.2 RESTful API Specification
Registered in `backend/app/main.py`:

### Table 7: RESTful API Endpoint Inventory

| Method | Endpoint Path | Primary Responsibility | Input Parameters | Output Model | Authentication / Gating |
|---|---|---|---|---|---|
| `POST` | `/api/v1/upload` | Upload presentation video and start processing | Multipart `video`, `profile_id` | `UploadResponse` | Rate limited (20/hr/IP), max 500 MB |
| `POST` | `/api/v1/pairing` | Generate QR pairing token for smartphone camera | `PairingCreateRequest` | `PairingCreateResponse` | LAN IP detection, TTL 600s |
| `GET` | `/api/v1/pairing/{token}` | Poll status of phone pairing session | Path `token` | `PairingStatusResponse`| Scrubbed in logs |
| `POST` | `/api/v1/pairing/{token}/upload`| Stream uploaded video from paired smartphone | Multipart `video`, path `token` | `PairingUploadResponse`| Single-use token invalidation |
| `GET` | `/api/v1/profiles` | List all speaker profiles | None | `ProfileListResponse` | Alphabetical sorting |
| `POST` | `/api/v1/profiles` | Create a new speaker profile | `ProfileCreateRequest` (`name`) | `ProfileResponse` | Duplicate name 409 conflict check |
| `PATCH`| `/api/v1/profiles/{id}` | Rename an existing speaker profile | `ProfileUpdateRequest` (`name`) | `ProfileResponse` | Reserved "Unassigned" blocked (400) |
| `DELETE`| `/api/v1/profiles/{id}` | Delete profile; reassigns sessions to Unassigned | Path `profile_id` | `ProfileDeleteResponse`| Preserves session analytics |
| `GET` | `/api/v1/profiles/{id}/summary`| Profile trend summary and metric deltas | Path `profile_id` | `ProfileSummaryResponse`| Last-3 session average computation |
| `GET` | `/api/v1/scoreboard` | Ranked leaderboard across all profiles | None | `ScoreboardResponse` | Min 2 sessions, visual reliability |
| `GET` | `/api/v1/sessions/history` | Profile-scoped historical session listings | Query `profile_id` | `SessionHistoryResponse`| Isolated to requested profile |
| `GET` | `/api/v1/sessions/compare` | Side-by-side session comparison | Query `newer`, `older` | `SessionCompareResponse`| Rejects cross-profile comparison (400) |
| `GET` | `/api/v1/sessions/{id}/status` | Poll ingestion and processing stage | Path `session_id` | `StatusResponse` | Real-time percentage progress |
| `GET` | `/api/v1/sessions/{id}/fusion-report`| Full presentation analysis and breakdown | Path `session_id` | `FusionReportResponse` | Includes `score_breakdown` payload |
| `GET` | `/api/v1/sessions/{id}/video` | HTTP Range stream of session video | Path `session_id`, `Range` header| Video stream / 206 Partial | Handles deleted media gracefully |
| `GET` | `/api/v1/config` | Non-sensitive public system thresholds | None | JSON config object | Excludes secrets and paths |

---

## 26. FRONTEND ARCHITECTURE AND USER EXPERIENCE

The frontend is built with React 18, Vite 5.1.6, and React Router DOM 6.30.6.
- **Routing & Deep Linking (`frontend/src/App.jsx`):**
  - `/dashboard`: High-level profile progress overview, focus goal status, and recent reports.
  - `/analyze`: File upload dropzone, live webcam practice recorder, and phone pairing QR code.
  - `/analysis/:sessionId`: Real-time processing progress tracker and complete session analysis report.
  - `/history`: Historical session archive scoped to the active profile.
  - `/compare?newer=&older=`: Side-by-side comparative analysis of two sessions.
  - `/scoreboard`: Competitive ranking showing average scores across profiles.
  - `/settings`: Live view of active backend analysis thresholds (`/api/v1/config`).
- **Session Isolation Protection:** In `frontend/src/App.jsx:65-72`, switching the active profile in `ProfileContext.jsx` immediately bounces the route back to `/dashboard`, guaranteeing that reports or comparisons from Profile A are never displayed to Profile B.
- **Score Breakdown Component (`ScoreBreakdownPanel.jsx`):** The "How is this calculated?" control is placed directly below the Overall Performance Score. It renders the exact `score_breakdown` JSON generated by the backend, ensuring full transparency into the scoring math.
- **Interactive Transcript & Synchronized Video Seeking (`InteractiveTranscript.jsx`, `ReportVideoPlayer.jsx`):** Every word token is clickable; clicking a word dispatches an HTML5 media seek to that exact timestamp. Disfluent words and long pauses are rendered as color-coded interactive badges.

---

## 27. END-TO-END SESSION EXECUTION TRACE

1. **Ingest Phase:** User uploads a presentation (`POST /api/v1/upload`). The backend validates the container header, writes the stream to `data/staging/<session_id>.mp4`, creates a database record with status `UPLOADED`, and schedules background processing.
2. **Preprocessing Phase:** `video_processor.py` extracts audio (`audio.wav`) through the 4-stage FFmpeg filter chain and extracts frames at 1 fps. Status transitions to `PROCESSED`.
3. **Parallel Acoustic and Visual Analysis:**
   - Worker 1: `speech_analyzer.py` runs Faster-Whisper ASR, POS filler classification, WPM calculation, and pause/repetition detection.
   - Worker 2: `visual_analyzer.py` runs FaceMesh (2.5 fps) for eye contact/head stability, Pose (1.0 fps) for posture/confidence, and Hands (1.0 fps) for gesture tracking.
   - Whichever worker finishes first sets status to `SPEECH_ANALYSIS_COMPLETE` or `VISUAL_ANALYSIS_COMPLETE`; the second worker sets status to `READY_FOR_FUSION`.
4. **Fusion Phase:** `fusion_engine.py` correlates events within $\pm 1.0\text{s}$, computes delivery dynamics and improvement drills, runs T5 grammar rewrites, calculates composite scores with reliability gating, stores the report, and updates status to `FUSION_COMPLETE`.
5. **Presentation Phase:** The frontend polls status, detects `FUSION_COMPLETE`, fetches the full report, and renders the interactive dashboard.

---

## 28. IMPLEMENTATION DETAILS AND SAFEGUARDS

1. **Single-Use QR Pairing Security (`pairing.py`):** QR pairing tokens use 600-second TTLs and are stored only in memory. Tokens are scrubbed from server logs using `PairingTokenScrubFilter`.
2. **Rate Limiting Middleware (`middleware.py`):** Upload endpoints enforce an in-memory sliding-window rate limit (20 uploads/hour/IP). `X-Forwarded-For` spoofing is blocked by default (`TRUST_X_FORWARDED_FOR = False`).
3. **Model Prewarming (`main.py:68`):** Heavy ML models (Whisper, spaCy, XGBoost, Random Forest, T5) are prewarmed in a background thread at startup, preventing first-request latency spikes.
4. **CPU Offloading:** CPU-intensive tasks (Whisper decoding, solvePnP, T5 inference) are offloaded to Python's thread pool executor (`asyncio.to_thread` / `run_in_executor`) to prevent blocking the asyncio event loop.

---

## 29. TESTING, VERIFICATION, AND QUALITY ASSURANCE

### Table 8: Empirical Quality Assurance Test Execution Results

| Test Area | Execution Command | Number of Tests | Result | Observed Duration | Scope & Validations |
|---|---|---|---|---|---|
| **Backend Test Suite** | `python -m pytest -q` | **201 passed** | **100% Success** (0 failures, 3 warnings) | 248.36s (~4 min) | Ingestion, ASR, FaceMesh, solvePnP, head movement, fusion, scoring, profiles, scoreboard, retention, rewrites |
| **Frontend Test Suite** | `npx vitest run` | **95 passed** (5 files) | **100% Success** (0 failures) | 20.09s | Components, routing, deep links, session isolation, score explainability, profile picker, video seek |
| **Frontend Static Lint**| `npm run lint` | Full codebase | **Clean** (0 errors, 0 warnings) | ~18s | ESLint 9 verification across all React components, contexts, and hooks |
| **Frontend Build** | `npm run build` | 1,516 modules | **Clean Build** (Exit code 0) | 4.68s | Production Vite bundling, tree-shaking, CSS minification |

---

## 30. PERFORMANCE, SECURITY, AND DATA RETENTION

### 30.1 Performance Benchmarks
- **ASR Transcription:** Faster-Whisper int8 on CPU achieves a Real-Time Factor (RTF) of $\approx 0.28$ (processing a 60-second audio clip in $\approx 17$ seconds).
- **Computer Vision Extraction:** Parallel FFmpeg frame decoding and MediaPipe batch processing achieve $\approx 18$ fps across combined FaceMesh, Pose, and Hands passes on a standard 8-core CPU.
- **Fusion & Scoring:** Score fusion and rule correlation execute in $< 45\text{ms}$. Neural rewriting via T5 adds $\approx 1.2$–$2.4$ seconds depending on disfluency count.

### 30.2 Data Retention Policy (`retention.py`)
To protect user privacy and manage storage:
- APScheduler runs a cleanup job every 24 hours (`CLEANUP_INTERVAL_HOURS = 24`).
- Sessions with `upload_timestamp` older than 30 days (`RETENTION_DAYS = 30`) have raw media deleted:
  - Staged video files in `data/staging/` are unlinked.
  - Processed directories in `data/processed/<session_id>/` (extracted frames, `audio.wav`) are recursively removed.
  - The session document is updated with `media_deleted = True`, `audio_path = None`, and `file_path = None`.
  - **Analytics Preservation:** All transcript words, scores, disfluencies, improvement plans, and scoreboard entries are permanently preserved.

---

## 31. CONFIRMED SYSTEM LIMITATIONS

In accordance with strict empirical reporting, the following limitations are confirmed from the codebase:
1. **Sparse 2.5 fps Sampling & Nyquist Aliasing:** Head movement is sampled at 2.5 fps. Head rotations with a period aliasing to 2 samples (~1.25 Hz) are indistinguishable from landmark tracking spikes and are rejected. Movements faster than 1.25 Hz alias to lower frequencies.
2. **Subjective Confidence Ground Truth:** The confidence classifier learns patterns from heuristic visual rules rather than clinical psychological measurements. Output scores reflect behavioral composure indicators, not internal emotional states.
3. **Small Posture Dataset Sample:** While achieving 95.65% holdout accuracy, the posture model was trained on 160 valid frames across 10 individuals. Evaluation on diverse body types and clothing styles remains limited.
4. **Monolingual Support:** Faster-Whisper is configured strictly for English (`language="en"`). Non-English presentations will fail or produce erratic transliterations.
5. **Single-Speaker Constraint:** The audio pipeline lacks diarization; cross-talk or audience interruptions will corrupt transcript accuracy and WPM calculations.

---

## 32. FUTURE ENHANCEMENTS

1. **Speaker Diarization:** Integrate PyAnnote.audio to isolate presenter vocal tracks from audience questions.
2. **Temporal Pose Transformers:** Replace frame-level classification with sequence models (e.g., Temporal Convolutional Networks or Video Transformers) to capture multi-second body language phrasing.
3. **Multi-Language Support:** Expand ASR and POS taggers to support multilingual presentations (Spanish, French, Mandarin, Hindi).
4. **Acoustic Prosody Analysis:** Extract pitch contours (F0), vocal jitter, shimmer, and vocal energy dynamics via Librosa/pyAudioAnalysis to augment verbal pacing metrics.

---

## 33. CONCLUSION

The **SmartSpeak** platform successfully bridges the gap between subjective, manual speech coaching and objective, automated multimodal engineering. By combining optimized acoustic processing (Faster-Whisper int8 + voice-tailored FFmpeg enhancement), multi-landmark computer vision (MediaPipe FaceMesh, Pose, and Hands with baseline-relative calibration), group-aware machine learning (XGBoost confidence and Random Forest posture classifiers), and a dynamic proportional re-weighting fusion engine, SmartSpeak delivers transparent, actionable, and mathematically grounded presentation assessments.

Operating completely offline on commodity consumer CPU hardware, SmartSpeak preserves strict user privacy while eliminating recurring cloud API costs. Comprehensive empirical evaluation—confirmed by 201 passing backend tests, 95 passing frontend tests, and group-aware validation—demonstrates that the platform is reliable, scalable, and ready for deployment in academic and professional communication training.

---

## 34. REFERENCES

1. Radford, A., Kim, J. W., Xu, T., Brockman, G., McLeavey, C., & Sutskever, I. (2023). *Robust Speech Recognition via Large-Scale Weak Supervision*. International Conference on Machine Learning (ICML).
2. Lugaresi, C., Tang, J., Nash, H., McClanahan, C., Uboweja, E., Hays, M., ... & Grundmann, M. (2019). *MediaPipe: A Framework for Building Perception Pipelines*. arXiv preprint arXiv:1906.08172.
3. Chen, T., & Guestrin, C. (2016). *XGBoost: A Scalable Tree Boosting System*. ACM SIGKDD International Conference on Knowledge Discovery and Data Mining (KDD).
4. Breiman, L. (2001). *Random Forests*. Machine Learning, 45(1), 5–32.
5. Lundberg, S. M., & Lee, S. I. (2017). *A Unified Approach to Interpreting Model Predictions*. Advances in Neural Information Processing Systems (NeurIPS).
6. Raffel, C., Shazeer, N., Roberts, A., Zhou, K., Lee, M. A., Narang, S., ... & Liu, P. J. (2020). *Exploring the Limits of Transfer Learning with a Unified Text-to-Text Transformer*. Journal of Machine Learning Research (JMLR), 21(140), 1–67.
7. Bradski, G. (2000). *The OpenCV Library*. Dr. Dobb's Journal of Software Tools.
8. Tiangolo, S. (2018). *FastAPI: Modern, Fast (High-Performance), Web Framework for Building APIs with Python*. Official Documentation.
9. Shannon, C. E. (1948). *A Mathematical Theory of Communication*. Bell System Technical Journal, 27(3), 379–423.
10. Silero Team. (2021). *Silero VAD: Pre-trained Enterprise-Grade Voice Activity Detector*. GitHub Repository.

---

## 35. APPENDICES

- **Appendix A:** Comprehensive Mathematical Derivations and Numerical Walkthroughs (`SMARTSPEAK_ALGORITHMS_AND_CALCULATIONS.md`)
- **Appendix B:** Machine Learning Datasets, Model Training, and SHAP Interpretability (`SMARTSPEAK_MODEL_TRAINING_AND_EVALUATION.md`)
- **Appendix C:** System Architecture, API Contract, and Data Schema Reference (`SMARTSPEAK_ARCHITECTURE_AND_API_REFERENCE.md`)
- **Appendix D:** Source Code Verification Register and Evidence Audit (`SMARTSPEAK_REPORT_EVIDENCE_REGISTER.md`)
- **Appendix E:** Technical Glossary, Formula Symbols, and Viva Examination Guide (`SMARTSPEAK_PROJECT_REPORT_APPENDIX.md`)

---
*End of Complete Technical Project Report — SmartSpeak System v1.0.0*
