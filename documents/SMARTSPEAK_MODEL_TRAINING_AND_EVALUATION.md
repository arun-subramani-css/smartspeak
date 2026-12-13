# SMARTSPEAK — MACHINE LEARNING MODEL TRAINING, EVALUATION, AND DATASET REPORT
## Offline Training Methodology, Group-Aware Cross-Validation, Leakage Mitigation, and SHAP Interpretability

---

### DOCUMENT CONTROL & REPOSITORY CONTEXT
- **Document Identifier:** `SMARTSPEAK_MODEL_TRAINING_AND_EVALUATION.md`
- **System Version:** 1.0.0
- **Primary Scripts:** `train_confidence.py`, `backend/scripts/train_posture_classifier.py`
- **Model Checkpoints:** `models/confidence_model.pkl`, `models/posture_model.pkl`
- **Evaluation Status:** 100% Empirically Traceable to Repository Datasets & Reports

---

## 1. MACHINE LEARNING MODEL INVENTORY

The SmartSpeak production pipeline integrates custom-trained models and specialized pretrained neural networks:

### Table 1: Complete Model Inventory & Lifecycle

| Model Identifier | Functional Domain | Machine Learning Algorithm | Checkpoint Artifact | Input Shape / Schema | Training / Origin Script | Production Inference Path |
|---|---|---|---|---|---|---|
| **Confidence Classifier** | Speaker Delivery Composure | XGBoost Classifier (`mlogloss`) | `models/confidence_model.pkl` | 18 features (15 numeric, 3 categorical) | `train_confidence.py` | `backend/app/services/visual_analyzer.py:28` |
| **Confidence Baseline** | Model Architecture Selection | Random Forest (`n_estimators=100`)| N/A (Comparative evaluation) | 18 features (15 numeric, 3 categorical) | `train_confidence.py` | Offline benchmark script |
| **Posture Classifier** | Spinal / Shoulder Ergonomics | Random Forest Classifier (`max_depth=6`) | `models/posture_model.pkl` | 4 geometric features | `backend/scripts/train_posture_classifier.py` | `backend/app/services/visual_analyzer.py:52` |
| **Posture Baseline** | Model Architecture Selection | XGBoost Classifier (`max_depth=4`)| N/A (Comparative evaluation) | 4 geometric features | `backend/scripts/train_posture_classifier.py` | Offline benchmark script |
| **Speech-to-Text (ASR)** | Acoustic Transcription | Faster-Whisper Base (CTranslate2) | HuggingFace / Local Cache | 16 kHz mono WAV audio | Pretrained (OpenAI / CTranslate2) | `backend/app/services/speech_analyzer.py:137` |
| **Neural Rewrite Engine**| Disfluency Grammar Correction | T5 Seq2Seq (`vennify/t5-base`) | Local HuggingFace Cache | Tokenized clause string (`max_length=128`)| Fine-tuned T5 checkpoint | `backend/app/services/rewrite_engine.py:68` |

---

## 2. CONFIDENCE CLASSIFIER (`models/confidence_model.pkl`)

### 2.1 Dataset Documentation (`data/confidence_features.csv`)
- **Total Samples:** Exactly **5,949** recorded video frame rows.
- **Dimensionality:** 18 input features + 1 target column (`confidence_label`).
- **Target Distribution:**
  - `Confident`: 3,132 samples (52.65%)
  - `Neutral`: 1,662 samples (27.94%)
  - `Low`: 1,155 samples (19.41%)
- **Target Mapping:** `{'Low': 0, 'Neutral': 1, 'Confident': 2}`

### 2.2 The Contiguous Temporal Block Structure
Because presentations are recorded as continuous video streams, sequential frames captured at adjacent time steps share near-identical bodily coordinates. In `train_confidence.py:66`, contiguous blocks are identified whenever `confidence_label` changes value:
```python
df['block_id'] = (df['confidence_label'] != df['confidence_label'].shift()).cumsum()
```
- **Number of Blocks:** Exactly **601 distinct blocks**.
- **Average Block Length:** 9.90 frames.
- **Minimum Block Length:** 1 frame.
- **Maximum Block Length:** 225 frames.

### 2.3 Feature Preprocessing Pipeline
Input features are processed via scikit-learn's `ColumnTransformer`:
- **Categorical Columns (3):** `['head_direction', 'arm_position', 'posture']`
  - Encoded with `OneHotEncoder(handle_unknown='ignore', sparse_output=False)`.
- **Numeric Columns (15):** `['eye_shoulder_y_ratio', 'shoulder_y_diff', 'wrist_distance_x', 'wrist_shoulder_ratio', 'nose_eye_center_offset_x', 'shoulder_span', 'hip_shoulder_y_diff', 'body_lean_x', 'shoulder_center_x', 'hip_center_x', 'spine_angle', 'eye_distance', 'head_tilt_angle', 'eye_distance_ratio', 'shoulder_slope']`
  - Passed through without transformation (`remainder='passthrough'`).

### 2.4 The Data Leakage Problem & Evaluation Results
To demonstrate the hazard of temporal leakage, models were evaluated under two splitting strategies:
1. **Naive Split (Random-Row):** Standard 80/20 `train_test_split(test_size=0.2, random_state=42)`. Consecutive frames are randomly distributed across train and test sets, artificially inflating metrics.
2. **Group-Aware Split (Block-Grouping):** An 80/20 split based on `block_id` using `GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=42)`. Entire blocks of frames appear strictly in either the train or test set, simulating performance on unseen videos.

### Table 2: Confidence Model Evaluation Performance Comparison

| Split Strategy | Classifier Model | Test Accuracy | Macro Precision | Macro Recall | Macro F1-Score | Leakage Diagnosis |
|---|---|---|---|---|---|---|
| **Naive (Random-Row)** | Random Forest | 0.9782 | 0.9823 | 0.9748 | 0.9783 | Artificially inflated |
| **Naive (Random-Row)** | XGBoost | 0.9807 | 0.9800 | 0.9804 | 0.9802 | Artificially inflated |
| **Group-Aware (Block-Grouped)** | Random Forest | 0.9583 | 0.9572 | 0.9463 | 0.9515 | Generalization performance |
| **Group-Aware (Block-Grouped)** | **XGBoost (Chosen)** | **0.9614** | **0.9589** | **0.9508** | **0.9547** | **Final Production Model** |

### Table 3: Confusion Matrix — Chosen XGBoost Model (Group-Aware Split)

| Actual Class \ Predicted Class | Low (0) | Neutral (1) | Confident (2) | Class Recall |
|---|---|---|---|---|
| **Low** | **342** | 5 | 0 | 98.56% |
| **Neutral** | 2 | **240** | 28 | 88.89% |
| **Confident** | 0 | 15 | **664** | 97.79% |

### 2.5 Explainability & SHAP Interpretability (`models/shap_summary.png`)
Shapley Additive Explanations (SHAP) computed on the Group-Aware test set identify the primary geometrical drivers of speaker confidence:

### Table 4: Top 5 Confidence Features by Mean Absolute SHAP Value

| Feature Name | SHAP Importance | Directional Impact on Model Decision |
|---|---|---|
| **`wrist_shoulder_ratio`** | **2.2948** | Higher ratio (open arm positioning) strongly drives `Confident` predictions; narrow wrist spans drive `Low`. |
| **`eye_shoulder_y_ratio`** | **1.3066** | Measures neck extension. Higher values (upright head carriage) correlate with composure; lower values signal hunching. |
| **`shoulder_y_diff`** | **0.9924** | Disparity between left and right shoulders. Level shoulders indicate good posture; asymmetry signals slouching. |
| **`shoulder_span`** | **0.6579** | Torso scale baseline; normalizes distance from camera. |
| **`nose_eye_center_offset_x`** | **0.3697** | Nose offset relative to eye center. Zero offset indicates direct audience gaze; large offsets signal looking away. |

---

## 3. POSTURE CLASSIFIER (`models/posture_model.pkl`)

### 3.1 Dataset Documentation (`human_verification/human_verified_posture_labels.csv`)
- **Total Evaluated Frames:** 180 sample frames.
- **Complete Landmark-Tracked Frames:** Exactly **160 frames** across 10 individuals (`folder_id` 1 to 10).
- **Target Distribution (160 Valid Frames):**
  - `Best Posture`: 78 frames (48.75%)
  - `Poor Posture`: 45 frames (28.13%)
  - `Good Posture`: 37 frames (23.12%)
- **Target Mapping:** `{'Poor Posture': 0, 'Good Posture': 1, 'Best Posture': 2}`
- **Camera-Distance Outlier Exclusion (Folder 11):** Folder 11 contained 31 frames and was excluded as a 4-sigma camera close-up outlier ($Z = +4.00$, normalized span $= 0.5594$ vs. dataset mean $= 0.1318$). The extreme close-up flattened 2D angular projections across the image plane, artificially inflating the "Best Posture" rate to 96.8%. Folder 6 (94.5% Poor Posture) was retained because its camera distance was typical ($Z = -0.39$), correctly capturing a speaker physically seated sideways.

### 3.2 Posture Features (4 Geometric Inputs)
1. `shoulder_tilt`: Angle between shoulder line and horizontal plane ($^\circ$).
2. `spine_angle`: Angle between spinal midpoint vector and vertical axis ($^\circ$).
3. `shoulder_y_diff`: Normalized vertical height disparity between left and right shoulders.
4. `shoulder_span`: Pixel distance between shoulders (provides camera distance and subject proximity context).

### 3.3 Training Strategy & Subject Cross-Validation
Trained in `backend/scripts/train_posture_classifier.py` using a scikit-learn `Pipeline([('imputer', SimpleImputer(strategy='median')), ('classifier', RandomForestClassifier(n_estimators=100, max_depth=6, random_state=42))])`.
- **Subject-Grouped Split:** Evaluated using `GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=42)` grouped on `folder_id`. Held-out test subjects were **Subjects 2 and 9** (23 total frames).
- **5-Fold Group Cross-Validation:** Stratified across all 10 distinct individuals.

### Table 5: Posture Model Evaluation Performance Comparison

| Evaluation Strategy | Model Architecture | Test Accuracy | Macro Precision | Macro Recall | Macro F1-Score |
|---|---|---|---|---|---|
| **Naive Split (Random-Row)** | Random Forest | 0.9375 | 0.9328 | 0.9153 | 0.9227 |
| **Naive Split (Random-Row)** | XGBoost | 0.9375 | 0.9328 | 0.9153 | 0.9227 |
| **Group-Aware (Held-Out Subjects [2, 9])**| **Random Forest (Chosen)** | **0.9565** (22/23 correct)| **0.9667** | **0.9667** | **0.9649** |
| **Group-Aware (Held-Out Subjects [2, 9])**| XGBoost | 0.8696 (20/23 correct)| 0.9167 | 0.9000 | 0.8936 |
| **5-Fold Group Cross-Validation** | **Random Forest** | **$91.11\% \pm 6.63\%$** | **0.8990** | **0.9042** | **0.8941** |
| **5-Fold Group Cross-Validation** | XGBoost | $90.28\% \pm 4.93\%$ | 0.8841 | 0.8917 | 0.8774 |

### Table 6: Confusion Matrix — Chosen Random Forest Posture Model (Subjects [2, 9])

| Actual Class \ Predicted Class | Poor Posture (0) | Good Posture (1) | Best Posture (2) |
|---|---|---|---|
| **Poor Posture** | **9** | 1 | 0 |
| **Good Posture** | 0 | **9** | 0 |
| **Best Posture** | 0 | 0 | **4** |

### 3.4 Feature Importance Ranking (Mean Decrease in Impurity)
- **`shoulder_tilt`** (Importance: **0.5760**): Primary indicator of asymmetric shoulder drop and sideways leaning.
- **`spine_angle`** (Importance: **0.2217**): Measures upright vertical posture vs. forward/backward spinal hunching.
- **`shoulder_y_diff`** (Importance: **0.1463**): Direct pixel height disparity between left and right clavicles.
- **`shoulder_span`** (Importance: **0.0559**): Calibrates camera distance and subject proximity.

---

## 4. PRODUCTION MODEL INFERENCE & DEPLOYMENT

### 4.1 Confidence Model Inference Path
- **Loading:** In `backend/app/services/visual_analyzer.py:25-35`, `_get_confidence_model()` lazily loads and caches `models/confidence_model.pkl`.
- **Prewarming:** In `backend/app/main.py:68-95`, a background thread prewarms the pipeline during application startup.
- **Execution:** In `visual_analyzer.py:850-857`:
```python
df_row = pd.DataFrame([frame_features])
probs = confidence_model.predict_proba(df_row)[0]
# Class order: 0 = Low, 1 = Neutral, 2 = Confident
f_score = probs[2] * 100.0 + probs[1] * 50.0
confidence_scores.append(f_score)
```
- **Reliability Gating:** In `fusion_engine.py:407-418`, if framing statistics indicate $\mu(\text{wrist\_visibility}) < 0.60$ or $\text{Pct}(\text{both wrists} > 0.3) < 70\%$, the confidence score is excluded from the composite index and its weight is redistributed across verbal and non-verbal components.

### 4.2 Posture Model Inference Path
- **Loading:** In `backend/app/services/visual_analyzer.py:41-64`, `_get_posture_model()` loads `models/posture_model.pkl`.
- **Execution:** In `visual_analyzer.py:898-912`:
```python
posture_row = pd.DataFrame([{
    "shoulder_tilt": shoulder_tilt,
    "spine_angle": spine_angle,
    "shoulder_y_diff": sh_y_diff_model,
    "shoulder_span": span_px,
}])
pred = int(posture_model.predict(posture_row)[0])
# 0 = Poor Posture, 1 = Good Posture, 2 = Best Posture
posture_verdict = "poor" if pred == 0 else "good"
```
- **Resilient Fallback:** If the model file is missing or fails to load, the system falls back to fixed geometric thresholds ($\theta_{\text{shoulder}} > 10.0^\circ$ or $\theta_{\text{spine}} > 15.0^\circ$).

---

## 5. SCIENTIFIC INTERPRETABILITY AND MODEL LIMITATIONS

1. **Heuristic vs. Psychological Ground Truth:**
   The confidence classifier learns patterns from heuristic visual rules (open arm span, upright head carriage, level shoulders). It measures behavioral composure indicators, **not internal psychological confidence, self-esteem, or clinical anxiety**.
2. **Subject Diversity Limitations:**
   The posture model was trained on 160 valid frames across 10 individuals. While group-aware validation confirms strong generalization across these speakers, evaluation on a wider demographic range (varying body mass indices, cultural gesturing norms, adaptive seating) requires further study.
3. **Camera Placement Dependency:**
   While baseline-relative gaze calibration corrects for webcam tilt, extreme perspective angles (such as mobile cameras positioned $>45^\circ$ off-axis) degrade 2D landmark projection accuracy.
4. **Offline CPU Feasibility:**
   Both custom pipelines (XGBoost and Random Forest) operate via scikit-learn pipelines with inference latencies under $2\text{ms}$ per frame on CPU, making them well-suited for local execution.

---
*End of Model Training, Evaluation, and Dataset Report — SmartSpeak System v1.0.0*
