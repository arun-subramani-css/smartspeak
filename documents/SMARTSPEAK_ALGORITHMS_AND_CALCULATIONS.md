# SMARTSPEAK — ALGORITHMS, MATHEMATICAL FORMULATIONS, AND CALCULATION REFERENCE
## Comprehensive Reference Manual for Audio Processing, Computer Vision, Machine Learning Inferences, and Multimodal Score Fusion

---

### DOCUMENT CONTROL & VERIFICATION
- **Document Name:** `SMARTSPEAK_ALGORITHMS_AND_CALCULATIONS.md`
- **System Version:** 1.0.0
- **Primary Source Code:** `backend/app/services/`
- **Verification Level:** 100% Source-Code Verified (No Fabricated Formulas)
- **Role:** Standalone Mathematical & Algorithmic Reference for Reviewers, Examiners, and Developers

---

## 1. ACOUSTIC & SPEECH ANALYSIS FORMULATIONS

All speech metrics are computed in `backend/app/services/speech_analyzer.py`.

### 1.1 Speaking Duration and Rate (WPM)
- **Source:** `speech_analyzer.py:403-454`, function `calculate_wpm_data()`

#### Mathematical Formulation:
Given an ordered sequence of word timestamp objects $W = \langle w_1, w_2, \dots, w_N \rangle$ with start times $t_{\text{start}}(w_i)$ and end times $t_{\text{end}}(w_i)$:

1. **Raw Duration ($T_{\text{raw}}$):**
   $$T_{\text{raw}} = \max\left(0.1, t_{\text{end}}(w_N) - t_{\text{start}}(w_1)\right) \quad [\text{seconds}]$$

2. **Inter-Word Silence Intervals ($G_i$):**
   $$G_i = t_{\text{start}}(w_{i+1}) - t_{\text{end}}(w_i) \quad \text{for } i \in \{1, \dots, N-1\}$$

3. **Total Long Pause Accumulation ($T_{\text{pause}}$):**
   A silence is categorized as a long pause if $G_i \ge \theta_{\text{pause}}$, where $\theta_{\text{pause}} = 2.0\text{s}$ (`settings.LONG_PAUSE_THRESHOLD_SECONDS`):
   $$T_{\text{pause}} = \sum_{i=1}^{N-1} G_i \cdot \mathbb{I}(G_i \ge 2.0) \quad [\text{seconds}]$$

4. **Actual Speaking Duration ($T_{\text{speaking}}$):**
   $$T_{\text{speaking}} = \max\left(0.1, T_{\text{raw}} - T_{\text{pause}}\right) \quad [\text{seconds}]$$

5. **Overall Words-Per-Minute ($\text{WPM}_{\text{overall}}$):**
   $$\text{WPM}_{\text{overall}} = \text{round}\left(\frac{N}{\frac{T_{\text{speaking}}}{60.0}}, 1\right) \quad [\text{words/minute}]$$

#### Rolling Windowed WPM:
Calculated across rolling windows of duration $W_{\text{dur}} = 15.0\text{s}$ (`settings.WPM_WINDOW_SECONDS`) with step size $W_{\text{step}} = 5.0\text{s}$ (`settings.WPM_WINDOW_STEP_SECONDS`):
$$\text{Window}_k = [t_k, t_k + 15.0), \quad t_k = k \cdot 5.0 \quad \text{for } t_k < t_{\text{end}}(w_N)$$
$$\text{WPM}(k) = \text{round}\left(\frac{\sum_{i=1}^N \mathbb{I}\left(t_k \le t_{\text{start}}(w_i) < t_k + 15.0\right)}{\frac{15.0}{60.0}}, 1\right) = \text{round}\left(4.0 \cdot N_k, 1\right)$$

---

### 1.2 Disfluency Detection Algorithms

#### 1. Filler Word Classification (`speech_analyzer.py:63-106`, `classify_filler_context()`):
- **Always Fillers:** `{"um", "uh"}` $\to$ Flagged unconditionally on all occurrences.
- **Contextual Fillers:** `{"like", "actually", "basically", "you know"}`.
  - *"like"*: Evaluated via spaCy POS tagging (`doc = nlp(sentence)`). If POS tag $\in \{\text{"VERB"}, \text{"ADP"}, \text{"SCONJ"}\}$ (e.g., *"I like apples"*, *"looks like rain"*), it is **legitimate grammar and NOT flagged**. If POS tag $\in \{\text{"INTJ"}, \text{"ADV"}, \text{"PART"}, \text{"X"}\}$ or set off by punctuation commas (`, like ,`), it is **flagged as a filler**.
  - *"actually" / "basically"*: Flagged only when standalone sentence openers (`^Actually,`) or set off by commas. Grammatically integrated adverbs (*"that is actually correct"*) are not flagged.

#### 2. Filler Ratio ($\text{Ratio}_{\text{filler}}$):
- **Source:** `fusion_engine.py:754-758`
$$\text{Ratio}_{\text{filler}} = \frac{N_{\text{filler}}}{N_{\text{total\_words}}}$$

#### 3. Repetition Detection (`speech_analyzer.py`, `detect_repetitions()`):
- **Single-Word Repetitions:** Consecutive identical normalized tokens ($w_i = w_{i+1}$, e.g., *"the the"*).
- **Phrase Repetitions:** phrases of up to 12 words repeated immediately; only *"um"* / *"uh"* may sit between the copies. Phrases that return after other words are not flagged.
- **Deliberate Doubles:** *"very very"*, *"really really"*, *"many many"*, *"much much"*, *"had had"* and *"that that"* are not flagged when said exactly twice.
- **Overlap Deduplication (Longest Phrase Wins):** Candidates are sorted descending by phrase length. If phrase span $[i, i+L)$ overlaps an already accepted repetition span, it is discarded, preventing redundant nested reports (*"the cat"* inside *"the cat sat"*).

---

## 2. COMPUTER VISION & BIOMETRIC FORMULATIONS

All visual analysis algorithms are computed in `backend/app/services/visual_analyzer.py` and `backend/app/services/head_movement.py`.

### 2.1 Head Pose Estimation via solvePnP
- **Source:** `visual_analyzer.py:145-191`, function `_estimate_head_pose_from_landmarks()`
- **MediaPipe FaceMesh:** 468 3D landmarks.
- **2D Image Points ($\mathbf{p}_i \in \mathbb{R}^2$):** $(x_k \cdot W, y_k \cdot H)$ for $k \in \{1, 152, 33, 263, 61, 291\}$.
- **3D Anthropometric Model Points ($\mathbf{P}_i \in \mathbb{R}^3$):**
  $$\mathbf{P}_{\text{nose}} = (0.0, 0.0, 0.0), \quad \mathbf{P}_{\text{chin}} = (0.0, -330.0, -65.0)$$
  $$\mathbf{P}_{\text{leye\_corner}} = (-225.0, 170.0, -135.0), \quad \mathbf{P}_{\text{reye\_corner}} = (225.0, 170.0, -135.0)$$
  $$\mathbf{P}_{\text{lmouth}} = (-150.0, -150.0, -125.0), \quad \mathbf{P}_{\text{rmouth}} = (150.0, -150.0, -125.0)$$

- **Camera Intrinsic Matrix ($\mathbf{K}$):**
  $$\mathbf{K} = \begin{bmatrix} W & 0 & \frac{W}{2} \\ 0 & W & \frac{H}{2} \\ 0 & 0 & 1 \end{bmatrix}, \quad \mathbf{D} = \mathbf{0}_{4 \times 1}$$
- **Perspective-n-Point Projection:**
  $$\min_{\mathbf{r}, \mathbf{t}} \sum_{i=1}^6 \left\| \mathbf{p}_i - \pi\left(\mathbf{K}, \mathbf{r}, \mathbf{t}, \mathbf{P}_i\right) \right\|^2$$
  Solved using Levenberg-Marquardt optimization (`cv2.SOLVEPNP_ITERATIVE`). The rotation vector $\mathbf{r}$ is transformed to rotation matrix $\mathbf{R} = \text{Rodrigues}(\mathbf{r})$ and decomposed via projection decomposition:
  $$\mathbf{M}_{\text{proj}} = \begin{bmatrix} \mathbf{R} & \mathbf{t} \end{bmatrix} \implies [\text{Pitch}, \text{Yaw}, \text{Roll}]^T = \text{decomposeProjectionMatrix}(\mathbf{M}_{\text{proj}})[6]$$

---

### 2.2 Baseline-Relative Eye Contact Calibration
- **Source:** `visual_analyzer.py:330-336`, `config.py:82-84`
Let $\theta_{\text{yaw}}(t)$ and $\theta_{\text{pitch}}(t)$ be the pose at sample $t$, and let $\tilde{\theta}_{\text{yaw}}$ and $\tilde{\theta}_{\text{pitch}}$ be the speaker's session median values:
$$\Delta\theta_{\text{yaw}}(t) = |\theta_{\text{yaw}}(t) - \tilde{\theta}_{\text{yaw}}|$$
$$\Delta\theta_{\text{pitch}}(t) = \theta_{\text{pitch}}(t) - \tilde{\theta}_{\text{pitch}}$$

Frame classification rule:
$$\text{Class}(t) = \begin{cases}
\text{"looking\_down"} & \text{if } \Delta\theta_{\text{pitch}}(t) < -10.0^\circ \\
\text{"looking\_away"} & \text{if } \Delta\theta_{\text{yaw}}(t) > 8.0^\circ \lor |\Delta\theta_{\text{pitch}}(t)| > 15.0^\circ \\
\text{"eye\_contact"} & \text{otherwise}
\end{cases}$$

---

### 2.3 Head Movement Angular Velocity & Stability
- **Source:** `head_movement.py:49-106`, `detect_rapid_movement()` and `compute_head_movement()`

#### 1. Euclidean Angular Displacement ($\Delta\Theta_i$):
For consecutive landmark-derived pose samples $P_i = (t_i, \text{pitch}_i, \text{yaw}_i, \text{roll}_i)$ and $P_{i-1} = (t_{i-1}, \text{pitch}_{i-1}, \text{yaw}_{i-1}, \text{roll}_{i-1})$:
$$\Delta\Theta_i = \sqrt{(\text{pitch}_i - \text{pitch}_{i-1})^2 + (\text{yaw}_i - \text{yaw}_{i-1})^2 + (\text{roll}_i - \text{roll}_{i-1})^2} \quad [\text{degrees}]$$

#### 2. Angular Velocity ($\omega_i$):
$$\Delta t_i = \max\left(10^{-3}, t_i - t_{i-1}\right) \quad [\text{seconds}]$$
$$\omega_i = \frac{\Delta\Theta_i}{\Delta t_i} \quad [\text{degrees/second}]$$

#### 3. Threshold Trigger & Dual Spike Rejection:
A sample $i$ is flagged as rapid movement if $\omega_i > 45.0^\circ/\text{s}$ (`HEAD_MOVEMENT_VELOCITY_THRESHOLD_DEG_S = 45.0`) **UNLESS** it satisfies either spike rejection condition:
- **Condition A (Instant Return):** The landmark returns to the previous pose by sample $i+1$:
  $$\Delta\Theta(P_{i+1}, P_{i-1}) < 8.0^\circ \quad (\text{HEAD\_MOVEMENT\_SPIKE\_REJECT\_NET\_DEG} = 8.0)$$
- **Condition B (Immediate Settle):** The pose settles at $i+1$ and the 2-step backward excursion is negligible:
  $$(P_{i+1} = P_i) \land \Delta\Theta(P_i, P_{i-2}) < 8.0^\circ$$

#### 4. Event Merging:
Consecutive flagged samples occurring within $1.0\text{s}$ (`HEAD_MOVEMENT_EVENT_MERGE_SECONDS = 1.0`) are merged into a single rapid movement trigger event.

#### 5. Head Stability Score ($S_{\text{Head}}$):
$$S_{\text{Head}} = \max\left(0.0, \text{round}\left(100.0 \cdot \left(1.0 - \frac{N_{\text{flagged}}}{N_{\text{landmark\_samples}}}\right), 2\right)\right)$$
*Reliability Gate:*
$$\text{If } N_{\text{landmark\_samples}} < 8 \quad \lor \quad \text{Coverage} = \frac{N_{\text{landmark\_samples}}}{N_{\text{total\_frames}}} \cdot 100\% < 10.0\% \implies S_{\text{Head}} = \mathbf{None}$$

---

### 2.4 Body Posture Metrics
- **Source:** `visual_analyzer.py:880-919`

#### 1. Shoulder Tilt Angle ($\theta_{\text{shoulder}}$):
Given left shoulder $(x_{\text{lsh}}, y_{\text{lsh}})$ and right shoulder $(x_{\text{rsh}}, y_{\text{rsh}})$:
$$\Delta x = x_{\text{rsh}} - x_{\text{lsh}}, \quad \Delta y = y_{\text{rsh}} - y_{\text{lsh}}$$
$$\theta_{\text{shoulder}} = \left| \text{atan2}(\Delta y, |\Delta x|) \cdot \frac{180.0}{\pi} \right| \quad [\text{degrees}]$$

#### 2. Spine Inclination Angle ($\theta_{\text{spine}}$):
Given shoulder midpoint $(x_{\text{sh\_mid}}, y_{\text{sh\_mid}})$ and hip midpoint $(x_{\text{hip\_mid}}, y_{\text{hip\_mid}})$:
$$\text{spine}_{\Delta x} = x_{\text{sh\_mid}} - x_{\text{hip\_mid}}, \quad \text{spine}_{\Delta y} = y_{\text{sh\_mid}} - y_{\text{hip\_mid}}$$
$$\theta_{\text{spine}} = \left| \text{atan2}(\text{spine}_{\Delta x}, -\text{spine}_{\Delta y}) \cdot \frac{180.0}{\pi} \right| \quad [\text{degrees}]$$

#### 3. Posture Score ($S_{\text{Posture}}$):
$$S_{\text{Posture}} = \text{round}\left(\frac{N_{\text{good\_posture}}}{N_{\text{analyzed\_posture\_frames}}} \cdot 100.0, 2\right)$$

---

### 2.5 Hand Gesture Kinematics
- **Source:** `visual_analyzer.py:973-1040`
- **Active Zone Boundary ($y_{\text{desk}}$):**
  If hips are visible: $y_{\text{desk}} = y_{\text{hip\_mid}}$.
  If in webcam/seated framing: $y_{\text{desk}} = y_{\text{sh\_mid}} + 0.65 \cdot \text{span}_{\text{shoulder}}$.
- **Elevation Criterion:** Wrist visible ($v_{\text{wrist}} > 0.25$) and positioned above the desk line ($y_{\text{wrist}} < y_{\text{desk}}$).
- **Kinematic Displacement:** Torso-relative displacement $\Delta_{\text{wrist}} \ge 0.12$ across consecutive frames.
- **Clasped Hand Suppression:** If both wrists are close ($\text{dist} < 0.45 \cdot \text{span}$) and low near the waist, gesture flagging is suppressed.
- **Active Hand Percentage ($\text{Pct}_{\text{gesture}}$):**
  $$\text{Pct}_{\text{gesture}} = \text{round}\left(\frac{N_{\text{active\_gesture\_frames}}}{N_{\text{total\_frames}}} \cdot 100.0, 2\right)$$

---

## 3. MACHINE LEARNING INFERENCE FORMULATIONS

### 3.1 XGBoost Confidence Inference & Probability Mapping
- **Source:** `visual_analyzer.py:850-853`
For each frame vector $\mathbf{x}_t \in \mathbb{R}^{18}$, the trained XGBoost model outputs softmax probabilities:
$$\mathbf{p}_t = [P(\text{Low}), P(\text{Neutral}), P(\text{Confident})] = \text{Softmax}(\mathbf{z}_t), \quad \sum_{j=0}^2 p_{t, j} = 1.0$$
The continuous scalar frame score $s_t \in [0, 100]$ is computed as:
$$s_t = 100.0 \cdot p_{t, 2} + 50.0 \cdot p_{t, 1} + 0.0 \cdot p_{t, 0}$$
For a video session with $T$ analyzed frames:
$$S_{\text{Confidence}} = \text{round}\left(\frac{1}{T} \sum_{t=1}^T s_t, 1\right)$$

---

## 4. MULTIMODAL SCORE FUSION & INDEX DERIVATION

All score fusion and explainability derivations are implemented in `backend/app/services/fusion_engine.py:692-950`.

```
========================================================================================
                          SMARTSPEAK FUSION ENGINE HIERARCHY
========================================================================================
```

### 4.1 Master Fusion Weights and Proportional Re-Weighting
The base configuration defines three top-level component weights:
$$w_{\text{Verbal}} = 0.40, \quad w_{\text{Non-Verbal}} = 0.40, \quad w_{\text{Confidence}} = 0.20$$
Total potential weight: $W_{\text{base}} = 0.40 + 0.40 + 0.20 = 1.00$.

Let $\mathcal{A} \subseteq \{\text{"verbal"}, \text{"non\_verbal"}, \text{"confidence"}\}$ be the set of available, reliably evaluated components. The total active weight is:
$$W_{\text{Total}} = \sum_{m \in \mathcal{A}} w_m$$
The effective normalized weight for component $m \in \mathcal{A}$ is:
$$w_m^{\text{eff}} = \frac{w_m}{W_{\text{Total}}}$$
The **SmartSpeak Performance Index** is computed as:
$$\mathbf{Index} = \text{round}\left(\frac{\sum_{m \in \mathcal{A}} w_m \cdot S_m}{W_{\text{Total}}}, 1\right)$$

---

### 4.2 Non-Verbal Sub-Component Re-Weighting
Within Non-Verbal delivery ($S_{\text{Non-Verbal}}$), standard weights are:
$$w_{\text{Eye}} = 0.35, \quad w_{\text{Posture}} = 0.30, \quad w_{\text{Gesture}} = 0.20, \quad w_{\text{Head}} = 0.15$$
Total sub-weight: $W_{\text{NV}} = 0.35 + 0.30 + 0.20 + 0.15 = 1.00$.

If $S_{\text{Posture}} = \text{None}$ (no posture frames) or $S_{\text{Head}} = \text{None}$ (insufficient landmark coverage), active sub-weights are summed:
$$W_{\text{NV\_Active}} = \sum_{k \in \mathcal{A}_{\text{NV}}} w_k$$
$$S_{\text{Non-Verbal}} = \text{round}\left(\frac{\sum_{k \in \mathcal{A}_{\text{NV}}} w_k \cdot S_k}{W_{\text{NV\_Active}}}, 1\right)$$

---

## 5. DELIVERY DYNAMICS FORMULATIONS

Implemented in `backend/app/services/delivery_dynamics.py:48-220`.

### 5.1 Energy Curve & Peak Placement
Given windowed WPM series $w_1, \dots, w_M$ ($M \ge 3$):
$$\text{peak\_idx} = \arg\max_i w_i, \quad \text{peak\_fraction} = \frac{\text{peak\_idx}}{M - 1} \in [0.0, 1.0]$$
Target ideal placement is near the conclusion: $\tau_{\text{ideal}} = 0.70$ (`PEAK_PLACEMENT_IDEAL`), with tolerance $\delta = 0.25$ (`PEAK_PLACEMENT_TOLERANCE`).
$$\text{distance} = |\text{peak\_fraction} - 0.70|$$
$$\text{Peak Placement Score} = \max\left(0.0, \text{round}\left(100.0 \cdot \left(1.0 - \frac{\text{distance}}{2 \cdot 0.25}\right), 1\right)\right)$$

### 5.2 Rhythm Entropy (Pacing Variety)
Each window WPM is quantized into discrete delivery bands relative to the speaker's own median pace ($\tilde{W}$):
$$\text{Band}(w_i) = \begin{cases} 
\text{"slow"} & \text{if } w_i < 0.75 \cdot \tilde{W} \\
\text{"fast"} & \text{if } w_i > 1.25 \cdot \tilde{W} \\
\text{"steady"} & \text{otherwise}
\end{cases}$$
For the 3 states $s \in \{\text{"slow"}, \text{"steady"}, \text{"fast"}\}$ with empirical distribution $P(s) = \frac{n_s}{M}$:
$$H(S) = - \sum_{s \in S, P(s) > 0} P(s) \log_2 P(s)$$
Normalized Shannon entropy:
$$H_{\text{norm}} = \frac{H(S)}{\log_2(3)} \in [0.0, 1.0]$$
Healthy conversational range is $[0.55, 0.85]$. Low entropy indicates a monotone, metronomic cadence.

---

## 6. WORKED NUMERICAL EXAMPLES

Every example below displays exact, step-by-step arithmetic derivations.

### 6.1 Example 1: Full Session with All Components Valid
Consider a 60-second speech session with complete visual coverage and reliable framing:

#### Raw Inputs:
- **Speech:** Total words $N = 145$, speaking duration $T_{\text{speaking}} = 58.0\text{s}$, filler count $N_{\text{filler}} = 3$ (*"um"*, *"like"*), long pauses = 1 pause of $2.4\text{s}$, repetitions = 1 repetition of count 2.
- **Vision:** Eye contact percentage = 88.0%, posture frames = 60 (54 good), gestures = active $24.0\%$ (`average`), head movement = 145 landmark samples, 6 flagged for velocity $>45^\circ/\text{s}$.
- **ML Confidence:** Mean probability $P(\text{Confident}) = 0.75$, $P(\text{Neutral}) = 0.20$, $P(\text{Low}) = 0.05$. Framing: mean wrist visibility $= 0.82$, wrist visible frame pct $= 91\%$.

#### Step 1: Verbal Score Calculation ($S_{\text{Verbal}}$)
1. $\text{WPM} = \frac{145}{58.0 / 60.0} = 150.0\text{ WPM}$ (within $[130, 160]$ target band) $\implies S_{\text{WPM}} = 100.0$
2. $\text{Filler Ratio} = \frac{3}{145} = 0.020689 \implies S_{\text{Filler}} = \max(0, 100.0 - 0.020689 \cdot 300) = 100.0 - 6.2069 = 93.79$
3. $S_{\text{Pause}} = 100.0 - 5.0\text{ (1 pause 2–4s)} - (5.0 \cdot 2)\text{ (1 repetition count 2)} = 100.0 - 5.0 - 10.0 = 85.0$
$$S_{\text{Verbal}} = \text{round}(0.40 \cdot 93.79 + 0.30 \cdot 100.0 + 0.30 \cdot 85.0, 1) = \text{round}(37.516 + 30.0 + 25.5, 1) = \mathbf{93.0}$$

#### Step 2: Non-Verbal Score Calculation ($S_{\text{Non-Verbal}}$)
1. $S_{\text{Eye}} = 88.0$
2. $S_{\text{Posture}} = \frac{54}{60} \cdot 100.0 = 90.0$
3. $S_{\text{Gesture}} = 100.0$ (classification `average`)
4. $S_{\text{Head}} = \text{round}(100.0 \cdot (1.0 - 6 / 145), 2) = 100.0 \cdot (1.0 - 0.04138) = 95.86$
$$S_{\text{Non-Verbal}} = \text{round}(0.35 \cdot 88.0 + 0.30 \cdot 90.0 + 0.20 \cdot 100.0 + 0.15 \cdot 95.86, 1)$$
$$S_{\text{Non-Verbal}} = \text{round}(30.80 + 27.00 + 20.00 + 14.379, 1) = \text{round}(92.179, 1) = \mathbf{92.2}$$

#### Step 3: ML Confidence Score Calculation ($S_{\text{Confidence}}$)
Framing check: $\mu(\text{wrist}) = 0.82 \ge 0.60$ and $\text{Pct} = 91\% \ge 70\% \implies \mathbf{Reliable}$ (Not gated).
$$S_{\text{Confidence}} = 100.0 \cdot 0.75 + 50.0 \cdot 0.20 + 0.0 \cdot 0.05 = 75.0 + 10.0 + 0.0 = \mathbf{85.0}$$

#### Step 4: Master Performance Index Calculation ($\text{Index}$)
All components valid $\implies W_{\text{Total}} = 0.40 + 0.40 + 0.20 = 1.00$.
$$\text{Index} = \text{round}\left(\frac{0.40 \cdot 93.0 + 0.40 \cdot 92.2 + 0.20 \cdot 85.0}{1.00}, 1\right) = \text{round}(37.20 + 36.88 + 17.00, 1) = \mathbf{91.1}$$

#### Step 5: Grade Mapping
$\text{Index} = 91.1 \ge 85.0 \implies \mathbf{Executive}$.

---

### 6.2 Example 2: Session with Framing Gated Out (Poor Wrist Visibility)
Consider a session recorded with a close-up laptop camera where the speaker's torso is visible, but hands and wrists are outside the image frame:

#### Raw Inputs:
- $S_{\text{Verbal}} = 84.0$
- $S_{\text{Non-Verbal}} = 78.0$
- Raw Confidence Score: $S_{\text{Conf\_raw}} = 65.0$
- Framing Stats: $\mu(\text{wrist}) = 0.34 < 0.60$, $\text{wrist visible frame pct} = 22\% < 70\%$.

#### Gating & Re-Weighting Arithmetic:
1. Framing criteria fails $\implies S_{\text{Confidence}}$ is **gated out** and set to `None`.
2. Active weights: $w_{\text{Verbal}} = 0.40$, $w_{\text{Non-Verbal}} = 0.40$, $w_{\text{Confidence}} = 0.00$.
3. Total active weight: $W_{\text{Total}} = 0.40 + 0.40 = 0.80$.
4. Effective weights:
   $$w_{\text{Verbal}}^{\text{eff}} = \frac{0.40}{0.80} = 0.50 \quad (50\%), \quad w_{\text{Non-Verbal}}^{\text{eff}} = \frac{0.40}{0.80} = 0.50 \quad (50\%)$$
5. Master Index computation:
   $$\text{Index} = \text{round}\left(\frac{0.40 \cdot 84.0 + 0.40 \cdot 78.0}{0.80}, 1\right) = \text{round}\left(\frac{33.60 + 31.20}{0.80}, 1\right) = \text{round}\left(\frac{64.80}{0.80}, 1\right) = \mathbf{81.0}$$
6. Grade Mapping:
   $70.0 \le 81.0 < 85.0 \implies \mathbf{Polished}$.

---

### 6.3 Example 3: Insufficient Head Landmark Coverage
Consider a session where severe lighting glare caused FaceMesh landmark extraction to fail on 93% of sampled frames:

#### Raw Inputs:
- Total sampled video frames: 150
- Landmark-tracked frames: 10 ($N_{\text{landmark}} = 10 \ge 8$, but $\text{Coverage} = \frac{10}{150} \cdot 100\% = 6.67\% < 10.0\%$)
- Posture: $S_{\text{Posture}} = 82.0$
- Eye Contact: $S_{\text{Eye}} = 70.0$
- Gestures: $S_{\text{Gesture}} = 60.0$ (`too_few`)

#### Head Score Evaluation:
Coverage is $6.67\% < 10.0\%$ (`HEAD_MOVEMENT_MIN_COVERAGE_PCT`).
Per `head_movement.py:144`, $S_{\text{Head}} = \mathbf{None}$. It is **NOT** fabricated as 100.0.

#### Non-Verbal Re-Weighting:
Active sub-weights: Eye (0.35), Posture (0.30), Gesture (0.20), Head (0.00).
$$W_{\text{NV\_Active}} = 0.35 + 0.30 + 0.20 = 0.85$$
$$S_{\text{Non-Verbal}} = \text{round}\left(\frac{0.35 \cdot 70.0 + 0.30 \cdot 82.0 + 0.20 \cdot 60.0}{0.85}, 1\right)$$
$$S_{\text{Non-Verbal}} = \text{round}\left(\frac{24.50 + 24.60 + 12.00}{0.85}, 1\right) = \text{round}\left(\frac{61.10}{0.85}, 1\right) = \text{round}(71.882, 1) = \mathbf{71.9}$$

---

### 6.4 Example 4: Audio-Only Session (No Video / Webcam Stream)
Consider an audio-only podcast or presentation where no video frames are analyzed:

#### Raw Inputs:
- $S_{\text{Verbal}} = 88.0$
- $S_{\text{Non-Verbal}} = \text{None}$
- $S_{\text{Confidence}} = \text{None}$

#### Master Index Arithmetic:
$$W_{\text{Total}} = 0.40$$
$$\text{Index} = \text{round}\left(\frac{0.40 \cdot 88.0}{0.40}, 1\right) = \mathbf{88.0}$$
Grade: $\mathbf{Executive}$.
The system gracefully functions as a pure audio public speaking assessment engine without raising exceptions.

---

## 7. SUMMARY OF CONSTANTS AND SYSTEM THRESHOLDS

### Table 9: Definitive System Parameters & Constants

| Category | Constant Identifier | Configured Value | Unit | File Location |
|---|---|---|---|---|
| **Audio Processing** | `AUDIO_HIGH_PASS_HZ` | 80.0 | Hz | `backend/app/config.py:44` |
| **Audio Processing** | `AUDIO_NOISE_REDUCTION_DB` | 12.0 | dB | `backend/app/config.py:43` |
| **Audio Processing** | `AUDIO_LOW_PASS_HZ` | 8000.0 | Hz | `backend/app/config.py:45` |
| **ASR Decoding** | `WHISPER_BEAM_SIZE` | 1 | integer | `backend/app/config.py:53` |
| **ASR Decoding** | `VAD speech_pad_ms` | 2000 | ms | `backend/app/services/speech_analyzer.py:178` |
| **Speech Metrics** | `LONG_PAUSE_THRESHOLD_SECONDS` | 2.0 | seconds | `backend/app/config.py:58` |
| **Speech Metrics** | `WPM_WINDOW_SECONDS` | 15.0 | seconds | `backend/app/config.py:59` |
| **Speech Metrics** | `WPM_WINDOW_STEP_SECONDS` | 5.0 | seconds | `backend/app/config.py:60` |
| **Speech Target** | WPM Conversational Range | [130.0, 160.0] | WPM | `backend/app/services/fusion_engine.py:766` |
| **Vision Sampling** | `EYE_CONTACT_SAMPLING_FPS` | 2.5 | fps | `backend/app/config.py:63` |
| **Vision Sampling** | `FRAME_SAMPLE_RATE_FPS` | 1.0 | fps | `backend/app/config.py:15` |
| **Gaze Calibration** | `EYE_CONTACT_YAW_TOLERANCE_DEG`| 8.0 | degrees | `backend/app/config.py:83` |
| **Gaze Calibration** | `EYE_CONTACT_PITCH_DOWN_DEG` | -10.0 | degrees | `backend/app/config.py:84` |
| **Gaze Events** | `LOOKING_AWAY_MIN_DURATION_S` | 2.0 | seconds | `backend/app/config.py:67` |
| **Head Movement** | `HEAD_VELOCITY_THRESHOLD_DEG_S`| 45.0 | deg/s | `backend/app/config.py:94` |
| **Head Movement** | `HEAD_SPIKE_REJECT_NET_DEG` | 8.0 | degrees | `backend/app/config.py:96` |
| **Head Movement** | `HEAD_EVENT_MERGE_SECONDS` | 1.0 | seconds | `backend/app/config.py:95` |
| **Head Gate** | `HEAD_MIN_LANDMARK_SAMPLES` | 8 | samples | `backend/app/config.py:100` |
| **Head Gate** | `HEAD_MIN_COVERAGE_PCT` | 10.0 | % | `backend/app/config.py:101` |
| **Posture Fallback** | `POSTURE_SHOULDER_TILT_THRESH` | 10.0 | degrees | `backend/app/config.py:68` |
| **Posture Fallback** | `POSTURE_SPINE_ANGLE_THRESH` | 15.0 | degrees | `backend/app/config.py:69` |
| **Gestures** | `GESTURE_TOO_FEW_THRESHOLD_PCT` | 15.0 | % | `backend/app/config.py:70` |
| **Gestures** | `GESTURE_TOO_MANY_THRESHOLD_PCT`| 60.0 | % | `backend/app/config.py:71` |
| **Framing Gate** | Wrist Visibility Minimum Mean | 0.60 | float [0, 1] | `backend/app/services/fusion_engine.py:412` |
| **Framing Gate** | Wrist Visible Frame Percentage | 70.0 | % | `backend/app/services/fusion_engine.py:414` |
| **Scoreboard** | `MIN_SCOREBOARD_SESSIONS` | 2 | sessions | `backend/app/services/profile_stats.py:54` |
| **Scoreboard** | `FALLBACK_RATIO_LIMIT` | 2.0 | bad frames/s| `backend/app/services/profile_stats.py:51` |
| **Data Retention** | `RETENTION_DAYS` | 30 | days | `backend/app/config.py:16` |

---
*End of Algorithms and Calculation Reference — SmartSpeak System v1.0.0*
