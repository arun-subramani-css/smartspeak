"""
Feature extraction shared by the retraining scripts (and by any future
pipeline integration of the models they produce), so training and inference
compute features from MediaPipe Pose landmarks identically.

* posture_features      — the 4 inputs of the posture classifier, same
                          formulas as the offline posture pass.
* hands_free_features   — the production confidence features that need only
                          the face and shoulders: no wrist, hip or arm inputs,
                          so a model trained on them works for head-and-
                          shoulders framing where the current model is gated.
"""
import math
from typing import Dict, List

from app.services.visual_analyzer import get_head_direction, get_posture_class

POSTURE_FEATURES: List[str] = ["shoulder_tilt", "spine_angle", "shoulder_y_diff", "shoulder_span"]

HANDS_FREE_NUMERIC: List[str] = [
    "eye_shoulder_y_ratio", "shoulder_y_diff", "nose_eye_center_offset_x", "shoulder_span",
    "shoulder_center_x", "eye_distance", "head_tilt_angle", "eye_distance_ratio", "shoulder_slope",
]
HANDS_FREE_CATEGORICAL: List[str] = ["head_direction", "posture"]
HANDS_FREE_FEATURES: List[str] = HANDS_FREE_NUMERIC + HANDS_FREE_CATEGORICAL


def _dist(a, b) -> float:
    return math.hypot(a.x - b.x, a.y - b.y)


def posture_features(lm, width: int, height: int) -> Dict[str, float]:
    l_sh, r_sh, l_hip, r_hip = lm[11], lm[12], lm[23], lm[24]
    shoulder_tilt = abs(math.atan2(r_sh.y - l_sh.y, abs(r_sh.x - l_sh.x)) * 180.0 / math.pi)
    sx, sy = (l_sh.x + r_sh.x) / 2.0, (l_sh.y + r_sh.y) / 2.0
    hx, hy = (l_hip.x + r_hip.x) / 2.0, (l_hip.y + r_hip.y) / 2.0
    return {
        "shoulder_tilt": shoulder_tilt,
        "spine_angle": abs(math.atan2(sx - hx, -(sy - hy)) * 180.0 / math.pi),
        "shoulder_y_diff": abs(l_sh.y - r_sh.y),
        "shoulder_span": math.hypot((r_sh.x - l_sh.x) * width, (r_sh.y - l_sh.y) * height),
    }


def hands_free_features(lm) -> Dict[str, object]:
    """Returns {} when the shoulders collapse to a point (no usable pose)."""
    nose, l_eye, r_eye, l_sh, r_sh = lm[0], lm[2], lm[5], lm[11], lm[12]
    span = _dist(l_sh, r_sh)
    if span <= 0:
        return {}
    eye_y = (l_eye.y + r_eye.y) / 2.0
    sh_y = (l_sh.y + r_sh.y) / 2.0
    sh_y_diff = abs(l_sh.y - r_sh.y)
    nose_offset = nose.x - (l_eye.x + r_eye.x) / 2.0
    eye_dist = _dist(l_eye, r_eye)
    tilt = math.atan2(r_eye.y - l_eye.y, r_eye.x - l_eye.x) * 180.0 / math.pi
    ratio = eye_dist / span
    return {
        "eye_shoulder_y_ratio": (eye_y - sh_y) / span,
        "shoulder_y_diff": sh_y_diff,
        "nose_eye_center_offset_x": nose_offset,
        "shoulder_span": span,
        "shoulder_center_x": (l_sh.x + r_sh.x) / 2.0,
        "eye_distance": eye_dist,
        "head_tilt_angle": tilt,
        "eye_distance_ratio": ratio,
        "shoulder_slope": sh_y_diff,
        "head_direction": get_head_direction(nose_offset, ratio, tilt),
        "posture": get_posture_class(sh_y_diff),
    }
