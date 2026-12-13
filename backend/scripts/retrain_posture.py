"""Retrain the posture classifier on human labels from many people.

Data:
  * the original 180 human-verified frames
    (human_verification/human_verified_posture_labels.csv, 10 people), and
  * every Good / Poor label from the app's labeling page (data/labels.json),
    with features computed from the stored frame by MediaPipe Pose.

Evaluation holds out whole people (GroupKFold by person), so the accuracy
reflects speakers the model never saw. The current production model is
scored on exactly the same held-out folds for a fair comparison.

Output: models/posture_model.candidate.pkl and models/posture_retrain_report.md.
The production model is never overwritten; the report says how to promote
the candidate if it is better.

    cd backend && python scripts/retrain_posture.py
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import joblib  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from sklearn.ensemble import RandomForestClassifier  # noqa: E402
from sklearn.impute import SimpleImputer  # noqa: E402
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score  # noqa: E402
from sklearn.model_selection import GroupKFold  # noqa: E402
from sklearn.pipeline import Pipeline  # noqa: E402

from app.config import settings  # noqa: E402
from app.services.calibration_features import POSTURE_FEATURES, posture_features  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
LEGACY = ROOT / "human_verification" / "human_verified_posture_labels.csv"
MODELS = ROOT / "models"
MIN_PEOPLE = 3


def legacy_rows():
    if not LEGACY.exists():
        return []
    df = pd.read_csv(LEGACY, comment="#")
    df = df[df["human_label"].notna()]
    rows = []
    for _, r in df.iterrows():
        rows.append({
            "person": f"legacy-{r['folder_id']}",
            "y": 0 if str(r["human_label"]).startswith("Poor") else 1,
            "shoulder_tilt": r["measured_shoulder_tilt_deg"],
            "spine_angle": r["measured_spine_angle_deg"],
            "shoulder_y_diff": r["measured_shoulder_y_diff"],
            "shoulder_span": r["measured_shoulder_span_px"],
        })
    return rows


def app_rows():
    path = settings.base_storage_path / "labels.json"
    if not path.exists():
        return []
    labels = [lb for lb in json.loads(path.read_text(encoding="utf-8")).values()
              if lb.get("kind") == "posture" and lb.get("label") in ("good", "poor")]
    if not labels:
        return []
    import cv2
    import mediapipe as mp

    rows = []
    with mp.solutions.pose.Pose(static_image_mode=True, min_detection_confidence=0.5) as pose:
        for lb in labels:
            img = cv2.imread(str(settings.processed_dir / lb["session_id"] / "frames" / lb["frame"]))
            if img is None:
                continue
            h, w = img.shape[:2]
            res = pose.process(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
            if not res.pose_landmarks:
                continue
            rows.append({"person": lb.get("profile_id") or lb["session_id"],
                         "y": 0 if lb["label"] == "poor" else 1,
                         **posture_features(res.pose_landmarks.landmark, w, h)})
    return rows


def candidate():
    return Pipeline([
        ("imputer", SimpleImputer(strategy="median")),
        ("classifier", RandomForestClassifier(n_estimators=300, max_depth=6, class_weight="balanced", random_state=42)),
    ])


def main():
    import argparse
    global MODELS
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=MODELS, help="where to write the candidate and report (default: models/)")
    MODELS = ap.parse_args().out
    MODELS.mkdir(parents=True, exist_ok=True)
    legacy, new = legacy_rows(), app_rows()
    df = pd.DataFrame(legacy + new)
    if df.empty:
        print("No labeled posture frames found.")
        return 0
    people = df["person"].nunique()
    print(f"Frames: {len(df)} ({len(legacy)} legacy, {len(new)} from the labeling page) from {people} people")
    if people < MIN_PEOPLE or df["y"].nunique() < 2:
        print(f"Need frames from at least {MIN_PEOPLE} people with both Good and Poor labels.")
        return 0

    X, y, groups = df[POSTURE_FEATURES], df["y"].to_numpy(), df["person"].to_numpy()
    current_path = Path(__file__).resolve().parents[2] / "models" / "posture_model.pkl"
    current = joblib.load(current_path) if current_path.exists() else None

    folds = GroupKFold(n_splits=min(5, people))
    cand_pred, cur_pred, truth, is_new = [], [], [], []
    for train_idx, test_idx in folds.split(X, y, groups):
        m = candidate().fit(X.iloc[train_idx], y[train_idx])
        cand_pred.extend(m.predict(X.iloc[test_idx]))
        if current is not None:
            # Production model classes: 0 poor, 1 good, 2 best -> poor vs not poor.
            cur_pred.extend((current.predict(X.iloc[test_idx]) != 0).astype(int))
        truth.extend(y[test_idx])
        is_new.extend(~df["person"].iloc[test_idx].str.startswith("legacy-"))

    def scores(pred, mask=None):
        t = [v for v, m in zip(truth, mask or [True] * len(truth)) if m]
        p = [v for v, m in zip(pred, mask or [True] * len(truth)) if m]
        return accuracy_score(t, p), f1_score(t, p, average="macro")

    c_acc, c_f1 = scores(cand_pred)
    lines = [
        "# Posture classifier retraining report", "",
        f"Frames: **{len(df)}** ({len(legacy)} legacy, {len(new)} from the labeling page), "
        f"**{people}** people. Good: {int(y.sum())}, Poor: {int((y == 0).sum())}.", "",
        "Evaluation holds out whole people (GroupKFold), so these are scores on unseen speakers.", "",
        "| Model | Accuracy | Macro F1 |", "|---|---|---|",
        f"| Candidate (retrained) | {c_acc:.3f} | {c_f1:.3f} |",
    ]
    better = True
    n_new = sum(is_new)
    if cur_pred:
        p_acc, p_f1 = scores(cur_pred)
        lines.append(f"| Current production model | {p_acc:.3f} | {p_f1:.3f} |")
        lines += ["", "The current model was trained on the legacy frames, so its score on them is optimistic. "
                  "The fair comparison is on frames labeled in the app, which it has never seen:", ""]
        if n_new >= 20 and len({t for t, m in zip(truth, is_new) if m}) == 2:
            nc_acc, nc_f1 = scores(cand_pred, is_new)
            np_acc, np_f1 = scores(cur_pred, is_new)
            lines += ["| Model (app-labeled frames only) | Accuracy | Macro F1 |", "|---|---|---|",
                      f"| Candidate | {nc_acc:.3f} | {nc_f1:.3f} |", f"| Current | {np_acc:.3f} | {np_f1:.3f} |"]
            better = nc_f1 > np_f1
        else:
            lines.append(f"Not enough app-labeled frames yet ({n_new}; need 20 with both labels) for a fair comparison.")
            better = False
    cm = confusion_matrix(truth, cand_pred, labels=[0, 1])
    lines += ["", "Candidate confusion matrix (rows true, columns predicted):", "",
              "| | Poor | Good |", "|---|---|---|",
              f"| **Poor** | {cm[0][0]} | {cm[0][1]} |", f"| **Good** | {cm[1][0]} | {cm[1][1]} |", ""]

    final = candidate().fit(X, y)
    out = MODELS / "posture_model.candidate.pkl"
    joblib.dump(final, out)
    if better:
        lines.append("The candidate beats the current model on unseen people. To use it, back up "
                     "`models/posture_model.pkl`, copy `posture_model.candidate.pkl` over it and restart the backend.")
    else:
        lines.append("The candidate does not beat the current model on unseen people. Keep the current model "
                     "and collect labels from more people.")
    (MODELS / "posture_retrain_report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines[-1:]))
    print(f"Candidate saved to {out}; report at {MODELS / 'posture_retrain_report.md'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
