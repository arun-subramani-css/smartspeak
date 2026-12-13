"""The live estimate a take was given while it was being recorded.

Live practice scores the take in rough 3 s chunks while the person speaks.
When they stop, the browser uploads the recording for the full analysis and
sends the last live snapshot alongside it, so the report can show how far
the live numbers were from the final ones.

The value comes from the client, so it is parsed defensively: anything
malformed is dropped (the upload itself never fails because of it), numbers
are clamped to their real ranges and only the fields the report compares
are kept.
"""

from __future__ import annotations

import json
import math
from typing import Any

MAX_RAW_CHARS = 8192

# field -> (lowest, highest) allowed value
_SCORES = {
    "smartspeak_index": (0.0, 100.0),
    "verbal_score": (0.0, 100.0),
    "non_verbal_score": (0.0, 100.0),
    "elapsed": (0.0, 24 * 3600.0),
}
_METRICS = {
    "wpm": (0.0, 600.0),
    "fillers": (0.0, 100_000.0),
    "eye_contact": (0.0, 100.0),
    "posture": (0.0, 100.0),
}
# The grade names fusion_engine.GRADE_THRESHOLDS can produce.
_GRADES = {"Executive", "Polished", "Competent", "Needs Practice"}


def _number(value: Any, low: float, high: float) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    if not math.isfinite(value):
        return None
    return round(min(max(float(value), low), high), 1)


def parse_live_estimate(raw: str | None) -> dict | None:
    """Return the cleaned estimate, or None when there is nothing usable."""
    if not raw or len(raw) > MAX_RAW_CHARS:
        return None
    try:
        data = json.loads(raw)
    except (ValueError, TypeError):
        return None
    if not isinstance(data, dict):
        return None

    out: dict[str, Any] = {}
    for key, (low, high) in _SCORES.items():
        num = _number(data.get(key), low, high)
        if num is not None:
            out[key] = num

    grade = data.get("grade")
    if isinstance(grade, str) and grade.strip() in _GRADES:
        out["grade"] = grade.strip()

    metrics_in = data.get("metrics")
    if isinstance(metrics_in, dict):
        metrics = {}
        for key, (low, high) in _METRICS.items():
            num = _number(metrics_in.get(key), low, high)
            if num is not None:
                metrics[key] = num
        if metrics:
            out["metrics"] = metrics

    # Without the index there is nothing to compare against the final score.
    if "smartspeak_index" not in out:
        return None
    return out
