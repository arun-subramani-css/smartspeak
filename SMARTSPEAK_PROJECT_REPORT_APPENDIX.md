# SMARTSPEAK — PROJECT REPORT APPENDIX & VIVA VOCE PREPARATION GUIDE
## Technical Glossary, Formula Notation, Test Verification Commands, Artifact Inventories, and Defensible Viva Questions & Answers

---

### DOCUMENT CONTROL
- **Document Identifier:** `SMARTSPEAK_PROJECT_REPORT_APPENDIX.md`
- **System Version:** 1.0.0
- **Purpose:** Academic Viva Voce Preparation, Technical Glossary, and Supplementary Engineering Material

---

## 1. TABLE OF ABBREVIATIONS & ACRONYMS

| Abbreviation | Expanded Formal Term | Technical Context within SmartSpeak |
|---|---|---|
| **API** | Application Programming Interface | RESTful HTTP interface communicating between FastAPI and React |
| **ASR** | Automatic Speech Recognition | Speech-to-text transcription engine (Faster-Whisper / OpenAI-Whisper) |
| **CTranslate2**| C++ Inference Engine for Transformer Models | High-performance execution engine powering Faster-Whisper in int8 |
| **CV** | Computer Vision | Visual processing pipeline (OpenCV, MediaPipe FaceMesh/Pose/Hands) |
| **dB / dBFS** | Decibels / Decibels relative to Full Scale | Acoustic measurement units for noise reduction and peak volume |
| **EBU R128** | European Broadcasting Union Loudness Standard | Loudness normalization standard used in FFmpeg `loudnorm` filter |
| **E2E** | End-to-End | Complete execution trace from video upload to final report display |
| **FFmpeg** | Fast Forward MPEG | Multimedia framework for audio extraction, filtering, and video decimation |
| **FPS** | Frames Per Second | Temporal sampling rate (2.5 fps for eyes/head; 1.0 fps for posture/hands) |
| **F1-Score** | Harmonic Mean of Precision and Recall | Balanced metric for classification performance under class imbalance |
| **JSON** | JavaScript Object Notation | Data interchange format and local persistence file structure |
| **LUFS** | Loudness Units relative to Full Scale | Integrated acoustic volume measurement in audio conditioning |
| **MDI** | Mean Decrease in Impurity | Gini-based feature importance metric utilized in Random Forest |
| **ML** | Machine Learning | XGBoost and Random Forest predictive models |
| **NLP** | Natural Language Processing | Part-of-speech tagging and disfluency extraction |
| **OOD** | Out-of-Distribution | Sample data violating model training assumptions (e.g., hidden wrists) |
| **PCM** | Pulse-Code Modulation | Uncompressed digital audio representation (16 kHz mono WAV) |
| **PnP / solvePnP**| Perspective-n-Point Problem | Geometric computer vision algorithm estimating 3D camera/head pose from 2D points |
| **POS** | Part-of-Speech | Grammatical token categorization via spaCy (`VERB`, `INTJ`, `ADP`) |
| **QR** | Quick Response Code | Matrix barcode used for zero-configuration smartphone camera pairing |
| **RF** | Random Forest | Ensemble tree classifier utilized for posture assessment |
| **RTF** | Real-Time Factor | Ratio of audio processing duration to audio duration (RTF $<1.0$ is faster than real time) |
| **SHAP** | Shapley Additive Explanations | Game-theoretic approach to explain individual model predictions |
| **STT** | Speech-to-Text | Equivalent to ASR; converting acoustic audio to verbatim text |
| **TTL** | Time-To-Live | Validity window for smartphone pairing tokens (600 seconds) |
| **VAD** | Voice Activity Detection | Acoustic silence detection identifying speech boundaries (Silero VAD) |
| **WAV** | Waveform Audio File Format | Uncompressed container for speech analysis (`audio.wav`) |
| **WPM** | Words Per Minute | Standard measure of speech pacing and verbal delivery rate |
| **XGBoost** | eXtreme Gradient Boosting | Scalable tree boosting algorithm utilized for confidence estimation |

---

## 2. TECHNICAL GLOSSARY

- **Baseline-Relative Gaze Calibration:** A gaze estimation technique that measures head pitch and yaw deviations relative to the speaker's own median session orientation, compensating for webcams placed below eye level.
- **CTranslate2 int8 Quantization:** A model compression technique that converts 32-bit floating-point weights to 8-bit integers, reducing memory consumption by 50% and accelerating CPU inference by 3–4× with negligible accuracy loss.
- **Delivery Dynamics:** Higher-order delivery metrics evaluating the temporal trajectory of a speech, including speaking energy peak placement, Shannon entropy rhythm variety, and momentum recovery after pauses.
- **Dynamic Proportional Re-Weighting:** A score fusion mechanism that redistributes weights from missing or unreliable components proportionally across remaining valid components, preventing score collapse.
- **Framing Reliability Gate:** An automated quality safeguard that excludes the ML confidence score when wrist or hip visibility falls below reliability thresholds, preventing out-of-distribution model failures.
- **Group-Aware Splitting:** A train/test partitioning methodology where samples belonging to the same temporal block or human subject appear exclusively in either the train or test set, preventing temporal leakage.
- **Perspective-n-Point (solvePnP):** The computer vision problem of estimating the 3D pose of a calibrated camera given a set of $n$ 3D world points and their corresponding 2D image projections.
- **Shannon Entropy of Rhythm:** The mathematical quantification of variation across delivery pace transitions, where moderate-to-high entropy indicates engaging rhythm and low entropy indicates a monotone cadence.
- **Voice Activity Detection Padding:** Surrounding detected speech chunks with buffer context (configured to 2,000 ms) so that vocal onset and offset formants are not clipped by silence filters.

---

## 3. FORMULA SYMBOL DEFINITIONS

| Symbol | Mathematical Definition | Valid Range / Units | Source Implementation Context |
|---|---|---|---|
| $N$ | Total number of transcribed word tokens | Non-negative integer | `speech_analyzer.py:409` |
| $T_{\text{raw}}$ | Total elapsed time between first and last spoken words | Seconds ($s$) | `speech_analyzer.py:420` |
| $T_{\text{pause}}$ | Accumulated duration of silences exceeding 2.0s | Seconds ($s$) | `speech_analyzer.py:426` |
| $T_{\text{speaking}}$ | Net actual speaking duration ($T_{\text{raw}} - T_{\text{pause}}$) | Seconds ($s$) | `speech_analyzer.py:428` |
| $\text{WPM}$ | Words per minute rate | Words/min ($\ge 0.0$) | `speech_analyzer.py:429` |
| $\theta_{\text{shoulder}}$ | Angle between shoulder line and horizontal image plane | Degrees ($0^\circ$ to $180^\circ$) | `visual_analyzer.py:882` |
| $\theta_{\text{spine}}$ | Angle between spinal midpoint vector and vertical axis | Degrees ($0^\circ$ to $180^\circ$) | `visual_analyzer.py:891` |
| $\mathbf{r}, \mathbf{t}$ | Rotation vector and translation vector from solvePnP | $\mathbb{R}^3$ vectors | `visual_analyzer.py:175` |
| $\Delta\Theta_i$ | Euclidean angular displacement between consecutive head poses | Degrees ($^\circ$) | `head_movement.py:49` |
| $\omega_i$ | Head rotational angular velocity ($\Delta\Theta_i / \Delta t$) | Degrees/second ($^\circ/\text{s}$) | `head_movement.py:79` |
| $P(\text{Class})$ | Softmax probability vector output by XGBoost classifier | Probability $[0.0, 1.0]$ | `visual_analyzer.py:851` |
| $S_{\text{Verbal}}$ | Composite verbal delivery sub-score | Normalized score $[0, 100]$ | `fusion_engine.py:798` |
| $S_{\text{Non-Verbal}}$| Composite non-verbal delivery sub-score | Normalized score $[0, 100]$ | `fusion_engine.py:866` |
| $S_{\text{Confidence}}$| Composite ML delivery confidence sub-score | Normalized score $[0, 100]$ | `fusion_engine.py:891` |
| $W_{\text{Total}}$ | Sum of active component weights | Positive float $(0.0, 1.0]$ | `fusion_engine.py:908` |
| $\mathbf{Index}$ | Overall SmartSpeak Performance Score | Composite index $[0.0, 100.0]$| `fusion_engine.py:910` |
| $H_{\text{norm}}$ | Normalized Shannon entropy of delivery pace bands | Ratio $[0.0, 1.0]$ | `delivery_dynamics.py:155` |

---

## 4. TEST COMMAND & REPRODUCTION SUMMARY

Every verification command below was executed directly during system audit:

```bash
# ==============================================================================
# 1. BACKEND VERIFICATION (Python 3.12, pytest)
# ==============================================================================
cd "d:\project\smart speak\backend"
python -m pytest -q
# Observed Result: 201 passed, 3 warnings in ~248s

# ==============================================================================
# 2. FRONTEND TEST SUITE (Node.js, Vitest)
# ==============================================================================
cd "d:\project\smart speak\frontend"
npx vitest run
# Observed Result: 95 passed across 5 test files in ~20s

# ==============================================================================
# 3. FRONTEND CODE LINTING (ESLint 9)
# ==============================================================================
cd "d:\project\smart speak\frontend"
npm run lint
# Observed Result: Clean exit (0 errors, 0 warnings)

# ==============================================================================
# 4. FRONTEND PRODUCTION BUNDLE (Vite)
# ==============================================================================
cd "d:\project\smart speak\frontend"
npm run build
# Observed Result: 1,516 modules transformed, dist/ assets generated in ~4.68s
```

---

## 5. MODEL ARTIFACT INVENTORY

| Artifact Relative Path | File Format | File Size | Serialization Tool | Internal Class / Pipeline Architecture |
|---|---|---|---|---|
| `models/confidence_model.pkl` | Binary Pickle | 452,273 bytes | `joblib` / `sklearn` | `Pipeline(ColumnTransformer(OneHotEncoder), XGBClassifier)` |
| `models/posture_model.pkl` | Binary Pickle | 208,762 bytes | `joblib` / `sklearn` | `Pipeline(SimpleImputer(median), RandomForestClassifier)` |
| `models/shap_summary.png` | PNG Image | 147,298 bytes | Matplotlib / SHAP | Beeswarm plot of feature impact across classes |
| `models/posture_shap_summary.png`| PNG Image | 56,481 bytes | Matplotlib / SHAP | Bar plot of MDI feature importances |
| `data/confidence_features.csv` | Text CSV | 1,898,327 bytes | Pandas DataFrame | 5,949 rows $\times$ 19 columns |
| `human_verification/human_verified_posture_labels.csv` | Text CSV | ~32,000 bytes | Pandas DataFrame | 180 rows $\times$ 12 columns |

---

## 6. SAMPLE CALCULATION WALKTHROUGHS

### 6.1 Sample Walkthrough: WPM and Speaking Duration
- **Given:** A 45-second video recording. Words transcribed: 98 words.
- Word timestamps show:
  - First word starts at $t = 1.0\text{s}$
  - Last word ends at $t = 43.0\text{s}$
  - Inter-word silences:
    - Between word 14 and 15: silence of $1.2\text{s}$ ($<2.0\text{s} \implies$ ignored)
    - Between word 42 and 43: silence of $3.5\text{s}$ ($\ge 2.0\text{s} \implies$ long pause)
    - Between word 77 and 78: silence of $4.1\text{s}$ ($\ge 2.0\text{s} \implies$ long pause)
- **Calculation:**
  1. $T_{\text{raw}} = 43.0 - 1.0 = 42.0\text{s}$
  2. $T_{\text{pause}} = 3.5 + 4.1 = 7.6\text{s}$
  3. $T_{\text{speaking}} = 42.0 - 7.6 = 34.4\text{s}$
  4. $\text{WPM} = \frac{98}{34.4 / 60.0} = \frac{98}{0.57333} = 170.93 \implies \mathbf{170.9\text{ WPM}}$
- **Pacing Sub-Score Evaluation:**
  $170.9 > 160.0 \implies \text{Distance} = 170.9 - 160.0 = 10.9\text{ WPM}$.
  $$S_{\text{WPM}} = \max(0, 100.0 - 1.5 \cdot 10.9) = 100.0 - 16.35 = \mathbf{83.65}$$

---

### 6.2 Sample Walkthrough: Shannon Rhythm Entropy
- **Given:** A 90-second speech evaluated in 15-second windows with 5-second steps ($M = 16$ windows).
- Median pacing $\tilde{W} = 140.0\text{ WPM}$.
  - Slow band cutoff: $< 0.75 \cdot 140 = 105.0\text{ WPM}$
  - Fast band cutoff: $> 1.25 \cdot 140 = 175.0\text{ WPM}$
- Window distribution observed:
  - Slow windows: 3 ($P(\text{slow}) = 3/16 = 0.1875$)
  - Steady windows: 10 ($P(\text{steady}) = 10/16 = 0.6250$)
  - Fast windows: 3 ($P(\text{fast}) = 3/16 = 0.1875$)
- **Entropy Calculation:**
  $$H(S) = - [0.1875 \log_2(0.1875) + 0.625 \log_2(0.625) + 0.1875 \log_2(0.1875)]$$
  $$\log_2(0.1875) = -2.4150, \quad \log_2(0.625) = -0.6781$$
  $$H(S) = - [2 \cdot (0.1875 \cdot -2.4150) + (0.625 \cdot -0.6781)] = - [-0.9056 - 0.4238] = 1.3294\text{ bits}$$
  $$\text{Maximum Entropy: } \log_2(3) = 1.58496\text{ bits}$$
  $$H_{\text{norm}} = \frac{1.3294}{1.58496} = \mathbf{0.8387}$$
- **Verdict:** Within ideal range $[0.55, 0.85] \implies$ *"well placed — varied, engaging cadence"*.

---

## 7. VIVA VOCE EXAMINATION QUESTIONS & EVIDENCE-BASED ANSWERS

### Q1: What makes SmartSpeak different from existing automated speech assessment systems?
**Answer:** Most existing automated systems are unimodal—they either transcribe audio to count fillers or track video frames to count facial smiles. SmartSpeak is a truly unified multimodal system that cross-correlates speech and vision within a $\pm 1.0\text{s}$ temporal window. This identifies compound breakdowns where verbal and physical disfluencies reinforce each other (e.g., uttering *"um"* while looking down). Furthermore, SmartSpeak handles sensor missingness through dynamic proportional re-weighting, operates completely offline on CPU, and explains all calculations via an exact mathematical breakdown payload.
*Source Citation: `backend/app/services/fusion_engine.py:83-233`.*

---

### Q2: Why did you use Faster-Whisper instead of standard OpenAI Whisper or cloud speech APIs?
**Answer:** Faster-Whisper utilizes CTranslate2, an optimized C++ inference engine for Transformer models. Running in int8 precision on CPU, it executes 3 to 4 times faster than PyTorch-based OpenAI Whisper while using 50% less memory. Operating locally guarantees 100% data privacy and zero API costs. Crucially, we configured Silero Voice Activity Detection with `speech_pad_ms=2000`, which benchmark tests proved recovers 100% of spoken words that default VAD clipped, while retaining complete hallucination suppression during silent periods.
*Source Citation: `backend/app/services/speech_analyzer.py:148-182`.*

---

### Q3: What is "temporal data leakage" in video ML, and how did your training methodology prevent it?
**Answer:** In continuous video, consecutive frames captured fractions of a second apart have virtually identical coordinates. If a standard random train/test split is applied across individual rows, adjacent frames of the same gesture land in both train and test partitions. This leaks the training data directly into the evaluation, artificially inflating test accuracy (our naive split reported 98.07% accuracy). To prevent this, we grouped the 5,949 frames into 601 contiguous blocks and evaluated models using `GroupShuffleSplit`. This forced entire blocks into either train or test, providing an honest generalization estimate (macro F1 of 0.9547).
*Source Citation: `train_confidence.py:66-133`, `models/confidence_model_report.md`.*

---

### Q4: How does the system handle a video where the user is sitting too close to the camera, obscuring their hands?
**Answer:** Hand gestures and wrist span are critical inputs to the confidence classifier (`wrist_shoulder_ratio` is the highest-impact SHAP feature). Forcing predictions on cropped hands would cause out-of-distribution failure. SmartSpeak implements the **Framing Reliability Gate**: if mean wrist visibility drops below 0.60 or fewer than 70% of frames show both wrists above 0.3, the ML confidence score is gated out. The fusion engine treats confidence as missing and proportionally redistributes its 20% weight to Verbal (50%) and Non-Verbal (50%), fully explaining the adjustment in the report.
*Source Citation: `backend/app/services/fusion_engine.py:394-419`, `backend/tests/test_fusion_explainability.py`.*

---

### Q5: How do you calculate head movement, and why doesn't missing face data result in a 100% score?
**Answer:** Head movement is calculated in a dedicated pure module (`head_movement.py`) using consecutive-sample angular velocity ($\omega = \|\Delta(\text{pitch}, \text{yaw}, \text{roll})\| / \Delta t$). Rotations exceeding $45^\circ/\text{s}$ are flagged, but single-sample landmark spikes (where the face returns to its prior position by the next sample) are rejected. To prevent the bug where undetected faces produced a fabricated 100% stability score, we implemented a provenance gate: if fewer than 8 landmark samples exist or landmark coverage is under 10%, the score returns `None` (unavailable) and its 15% weight is redistributed across eye contact, posture, and gestures.
*Source Citation: `backend/app/services/head_movement.py:108-167`.*

---

### Q6: How does the system ensure speaker privacy and manage disk storage?
**Answer:** SmartSpeak enforces a 30-day automated data retention policy managed by APScheduler (`retention.py`). Every 24 hours, the scheduler identifies sessions older than 30 days and permanently purges raw staging video files, extracted audio WAVs, and sampled JPEG frames. Crucially, all session analytical data—transcripts, pacing curves, disfluency timestamps, fusion scores, and coaching recommendations—are preserved in the database. This fulfills privacy commitments while maintaining long-term progress metrics.
*Source Citation: `backend/app/services/retention.py:15-80`.*

---

### Q7: How does your database ensure atomic persistence without using an external database server?
**Answer:** SmartSpeak implements `LocalAsyncCollection` inside `backend/app/db/database.py`, providing a 100% self-contained persistent document store with Motor/PyMongo API parity. To guarantee durability and prevent corruption during parallel writes, the service writes updates to a temporary file (`.tmp`) and executes an atomic OS-level filesystem replace (`tmp_file.replace(self._storage_file)`). This eliminates external database network latencies and container dependencies while guaranteeing thread safety.
*Source Citation: `backend/app/db/database.py:114-128`.*

---

### Q8: How does the AI rewrite engine work, and does it modify the user's actual transcript?
**Answer:** The AI rewrite engine (`rewrite_engine.py`) operates strictly off-line using a localized HuggingFace T5 seq2seq model (`vennify/t5-base-grammar-correction`). It only targets qualifying disfluent clauses (containing filler words or repetitions). Each clause undergoes deterministic disfluency removal followed by neural grammar smoothing. The original transcript is **never modified**; suggested rewrites are stored as additive `RewriteItem` objects alongside the transcript to provide educational alternatives.
*Source Citation: `backend/app/services/rewrite_engine.py:213-270`.*

---
*End of Project Report Appendix and Viva Voce Guide — SmartSpeak System v1.0.0*
