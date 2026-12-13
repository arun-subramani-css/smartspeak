"""Train a confidence model that works without visible hands.

The production confidence model needs wrist and hip landmarks, so it is
gated out (excluded from the index) for head-and-shoulders framing. This
script trains a candidate on face-and-shoulder features only
(app/services/calibration_features.py), from the Low / Neutral / Confident
labels collected on 10-second clips in the app's labeling page.

Each labeled clip is sampled at 2 frames per second; every frame inherits the
clip's label. Evaluation holds out whole people (GroupKFold), and frames of
one clip never straddle train and test.

Output: models/confidence_handsfree.candidate.pkl and
models/confidence_handsfree_report.md. Wiring the candidate into the
pipeline (as the fallback when the current model is gated) is a deliberate
follow-up once the report shows it generalizes.

    cd backend && python scripts/retrain_confidence.py
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import joblib  # noqa: E402
import pandas as pd  # noqa: E402
from sklearn.compose import ColumnTransformer  # noqa: E402
from sklearn.ensemble import RandomForestClassifier  # noqa: E402
from sklearn.impute import SimpleImputer  # noqa: E402
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score  # noqa: E402
from sklearn.model_selection import GroupKFold  # noqa: E402
from sklearn.pipeline import Pipeline  # noqa: E402
from sklearn.preprocessing import OneHotEncoder  # noqa: E402

from app.config import settings  # noqa: E402
from app.routers.media import _find_session_video  # noqa: E402
from app.services.calibration_features import (  # noqa: E402
    HANDS_FREE_CATEGORICAL, HANDS_FREE_FEATURES, HANDS_FREE_NUMERIC, hands_free_features,
)

MODELS = Path(__file__).resolve().parents[2] / "models"
CLASSES = ["low", "neutral", "confident"]
SAMPLE_FPS = 2.0
MIN_PEOPLE = 3
MIN_CLIPS = 30


def clip_rows():
    path = settings.base_storage_path / "labels.json"
    if not path.exists():
        return [], 0
    labels = [lb for lb in json.loads(path.read_text(encoding="utf-8")).values()
              if lb.get("kind") == "confidence" and lb.get("label") in CLASSES]
    import cv2
    import mediapipe as mp

    rows, clips = [], 0
    with mp.solutions.pose.Pose(static_image_mode=True, min_detection_confidence=0.5) as pose:
        for lb in labels:
            video = _find_session_video(lb["session_id"])
            if video is None:
                continue
            cap = cv2.VideoCapture(str(video))
            t = float(lb["start"])
            got = 0
            while t < float(lb["end"]):
                cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000.0)
                ok, frame = cap.read()
                t += 1.0 / SAMPLE_FPS
                if not ok:
                    break
                res = pose.process(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
                if not res.pose_landmarks:
                    continue
                feats = hands_free_features(res.pose_landmarks.landmark)
                if feats:
                    rows.append({**feats, "y": CLASSES.index(lb["label"]),
                                 "person": lb.get("profile_id") or lb["session_id"],
                                 "clip": lb["label_id"]})
                    got += 1
            cap.release()
            clips += 1 if got else 0
    return rows, clips


def candidate():
    pre = ColumnTransformer([
        ("num", SimpleImputer(strategy="median"), HANDS_FREE_NUMERIC),
        ("cat", OneHotEncoder(handle_unknown="ignore"), HANDS_FREE_CATEGORICAL),
    ])
    clf = RandomForestClassifier(n_estimators=300, max_depth=8, class_weight="balanced", random_state=42)
    return Pipeline([("preprocessor", pre), ("classifier", clf)])


def main():
    import argparse
    global MODELS
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=MODELS, help="where to write the candidate and report (default: models/)")
    MODELS = ap.parse_args().out
    MODELS.mkdir(parents=True, exist_ok=True)
    rows, clips = clip_rows()
    df = pd.DataFrame(rows)
    people = df["person"].nunique() if not df.empty else 0
    print(f"Labeled clips with usable frames: {clips} ({len(df)} frames) from {people} people")
    if clips < MIN_CLIPS or people < MIN_PEOPLE or df["y"].nunique() < 2:
        print(f"Need at least {MIN_CLIPS} labeled clips from {MIN_PEOPLE} people with more than one label. "
              "Use the Confidence clips task on the labeling page.")
        return 0

    X, y, groups = df[HANDS_FREE_FEATURES], df["y"].to_numpy(), df["person"].to_numpy()
    pred, truth = [], []
    for train_idx, test_idx in GroupKFold(n_splits=min(5, people)).split(X, y, groups):
        m = candidate().fit(X.iloc[train_idx], y[train_idx])
        pred.extend(m.predict(X.iloc[test_idx]))
        truth.extend(y[test_idx])
    acc = accuracy_score(truth, pred)
    f1 = f1_score(truth, pred, average="macro")
    cm = confusion_matrix(truth, pred, labels=[0, 1, 2])

    out = MODELS / "confidence_handsfree.candidate.pkl"
    joblib.dump(candidate().fit(X, y), out)
    counts = {c: int((y == i).sum()) for i, c in enumerate(CLASSES)}
    lines = [
        "# Hands-free confidence model report", "",
        f"Clips: **{clips}** ({len(df)} frames at {SAMPLE_FPS:g} fps), **{people}** people. "
        f"Frames per label: {counts}.", "",
        f"Features (no wrists, hips or arms): {', '.join(HANDS_FREE_FEATURES)}.", "",
        "Evaluation holds out whole people (GroupKFold).", "",
        f"- Accuracy on unseen people: **{acc:.3f}**",
        f"- Macro F1 on unseen people: **{f1:.3f}**", "",
        "| True \\ predicted | Low | Neutral | Confident |", "|---|---|---|---|",
        *[f"| **{CLASSES[i].title()}** | {cm[i][0]} | {cm[i][1]} | {cm[i][2]} |" for i in range(3)], "",
        "A useful model should clearly beat always predicting the most common label "
        f"({max(counts.values()) / len(df):.3f} accuracy here) before it is wired into the pipeline "
        "as the fallback when the current confidence model is gated.",
    ]
    (MODELS / "confidence_handsfree_report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Macro F1 on unseen people: {f1:.3f}. Candidate saved to {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
