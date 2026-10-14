"""Diagnostic C4 (extended): correlate per-frame hip/wrist landmark visibility
with the confidence model's predicted label for the latest session.

Runs the production feature extraction + confidence model (read-only, no
scoring changes) over the stored frames. Run:
    cd backend && python scripts/confidence_framing_diagnostic.py [session_id]
"""
import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

DATA = Path(__file__).resolve().parents[1] / "data"


def main():
    store = json.loads((DATA / "sessions.json").read_text(encoding="utf-8"))
    sid = sys.argv[1] if len(sys.argv) > 1 else None
    if sid is None:
        sid, doc = sorted(store.items(), key=lambda kv: kv[1].get("upload_timestamp", ""))[-1]
    else:
        doc = store[sid]

    frames = sorted((DATA / "processed" / sid / "frames").glob("frame_*.jpg"))
    print(f"session={sid} uploaded={doc.get('upload_timestamp')} frames_on_disk={len(frames)}")
    ca = doc.get("confidence_analysis") or {}
    print("stored confidence_analysis:", json.dumps(ca))

    import cv2
    import mediapipe as mp
    import numpy as np
    import pandas as pd

    from app.services.visual_analyzer import (
        _get_confidence_model, dist_2d, get_arm_position, get_head_direction,
        get_posture_class,
    )

    model = _get_confidence_model()
    if model is None:
        print("confidence model unavailable")
        return 1

    pose = mp.solutions.pose.Pose(static_image_mode=True, min_detection_confidence=0.5)

    # per-frame records: hip_vis, wrist_vis, predicted label, confident prob
    rows = []
    for fp in frames:
        img = cv2.imread(str(fp))
        if img is None:
            continue
        res = pose.process(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
        if not res.pose_landmarks:
            continue
        lm = res.pose_landmarks.landmark
        hip_vis = min(lm[23].visibility, lm[24].visibility)
        wrist_vis = min(lm[15].visibility, lm[16].visibility)

        try:
            nose_lm, l_eye_lm, r_eye_lm = lm[0], lm[2], lm[5]
            l_sh, r_sh = lm[11], lm[12]
            l_wr, r_wr = lm[15], lm[16]
            l_hip, r_hip = lm[23], lm[24]
            sh_span = dist_2d(l_sh, r_sh)
            if sh_span <= 0:
                continue
            eye_y = (l_eye_lm.y + r_eye_lm.y) / 2.0
            sh_y = (l_sh.y + r_sh.y) / 2.0
            sh_y_diff = abs(l_sh.y - r_sh.y)
            wrist_dist_x = abs(l_wr.x - r_wr.x)
            wrist_sh_ratio = wrist_dist_x / sh_span
            nose_off = nose_lm.x - (l_eye_lm.x + r_eye_lm.x) / 2.0
            hip_y = (l_hip.y + r_hip.y) / 2.0
            sh_cx = (l_sh.x + r_sh.x) / 2.0
            h_cx = (l_hip.x + r_hip.x) / 2.0
            sp_angle = math.atan2(hip_y - sh_y, sh_cx - h_cx) * 180.0 / math.pi
            eye_dist = dist_2d(l_eye_lm, r_eye_lm)
            h_tilt = math.atan2(r_eye_lm.y - l_eye_lm.y, r_eye_lm.x - l_eye_lm.x) * 180.0 / math.pi
            eye_dist_ratio = eye_dist / sh_span
            frame_features = {
                'eye_shoulder_y_ratio': (eye_y - sh_y) / sh_span,
                'shoulder_y_diff': sh_y_diff,
                'wrist_distance_x': wrist_dist_x,
                'wrist_shoulder_ratio': wrist_sh_ratio,
                'nose_eye_center_offset_x': nose_off,
                'shoulder_span': sh_span,
                'hip_shoulder_y_diff': (hip_y - sh_y) / sh_span,
                'body_lean_x': sh_cx - h_cx,
                'shoulder_center_x': sh_cx,
                'hip_center_x': h_cx,
                'spine_angle': sp_angle,
                'eye_distance': eye_dist,
                'head_tilt_angle': h_tilt,
                'eye_distance_ratio': eye_dist_ratio,
                'shoulder_slope': sh_y_diff,
                'head_direction': get_head_direction(nose_off, eye_dist_ratio, h_tilt),
                'arm_position': get_arm_position(wrist_sh_ratio, wrist_dist_x, sh_y_diff),
                'posture': get_posture_class(sh_y_diff),
            }
            probs = model.predict_proba(pd.DataFrame([frame_features]))[0]
            labels = ['Low', 'Neutral', 'Confident']
            rows.append({
                'hip_vis': hip_vis, 'wrist_vis': wrist_vis,
                'label': labels[int(np.argmax(probs))],
                'confident_prob': float(probs[2]),
            })
        except Exception as exc:
            print(f"  frame {fp.name}: prediction failed: {exc}")
    pose.close()

    n = len(rows)
    if not n:
        print("no frames processed")
        return 1

    from collections import Counter
    dist = Counter(r['label'] for r in rows)
    print(f"\nframes with prediction: {n}")
    print(f"label distribution: {dict(dist)}")

    # visibility split by predicted label
    for label in ('Confident', 'Neutral', 'Low'):
        sub = [r for r in rows if r['label'] == label]
        if not sub:
            print(f"  {label:10s}: n=0")
            continue
        hip = sum(r['hip_vis'] for r in sub) / len(sub)
        wr = sum(r['wrist_vis'] for r in sub) / len(sub)
        print(f"  {label:10s}: n={len(sub):3d}  mean hip_vis={hip:.3f}  mean wrist_vis={wr:.3f}")

    # visibility bins vs mean confident probability
    print("\nwrist visibility bin vs mean P(Confident) and label mix:")
    bins = [(0.0, 0.3), (0.3, 0.6), (0.6, 0.8), (0.8, 1.01)]
    for lo, hi in bins:
        sub = [r for r in rows if lo <= r['wrist_vis'] < hi]
        if not sub:
            print(f"  [{lo:.1f},{hi:.1f}): n=0")
            continue
        p = sum(r['confident_prob'] for r in sub) / len(sub)
        mix = Counter(r['label'] for r in sub)
        print(f"  [{lo:.1f},{hi:.1f}): n={len(sub):3d}  mean P(Confident)={p:.3f}  {dict(mix)}")

    low_wrist = [r for r in rows if r['wrist_vis'] <= 0.3]
    print(f"\nframes with wrist_vis<=0.3: {len(low_wrist)}/{n} ({100*len(low_wrist)/n:.0f}%)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
