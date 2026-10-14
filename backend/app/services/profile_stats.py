"""Profile progress summary and scoreboard aggregations (Parts 2 & 3).

Pure read-side computation over stored session analytics — the analysis
pipeline, ML models, scoring weights and thresholds are never touched.

Visual-reliability rule (STEP 0b, approved): a session is EXCLUDED from
scoreboard aggregates when either

1. face detection never succeeded or was never recorded —
   ``visual_analysis.eye_contact.average_detection_confidence is null``
   (this also covers sessions whose ``eye_contact``/``visual_analysis`` is
   absent entirely), or
2. too many fallback frames —
   ``(fallback_frame_count + no_detection_frame_count)`` exceeds
   ``FALLBACK_RATIO_LIMIT`` per analyzed frame-second, where duration comes
   from ``posture.total_frames_analyzed`` (1 fps sampling ≈ seconds) with
   fallbacks to gesture session duration, WPM speaking duration and
   ``frame_count``.

On the existing corpus the rule separates cleanly: every excluded session
runs ≥ 3.03 bad frames/s while every eligible one is ≤ 0.97/s, so any
limit inside that gap gives identical results. On all 64 completed stored
sessions the rule excludes 35 (14 face-never-detected + 6 pre-counter
legacy sessions caught by condition 1, + 15 high-fallback).

The profile SUMMARY does not apply this rule — progress views show every
completed session. Only the scoreboard ranks by it.

Pre-fix marking (STEP 0c): counted sessions analyzed before the
head-movement pipeline fix carry no ``head_movement.landmark_frame_count``;
they are included in rankings but counted in ``pre_fix_sessions`` so the
UI can flag reduced comparability.
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

from app.db.database import Database
from app.models.profile import UNASSIGNED_PROFILE_NAME
from app.services import profile_service
from app.services.compare_service import (
    build_focus_goal_progress,
    build_metric_delta,
    build_metric_snapshot,
    metric_unit,
)

# Bad-frames-per-analyzed-frame-second limit for the reliability rule.
# Sits in the natural gap of the stored corpus (eligible ≤ 0.97/s, excluded
# ≥ 3.03/s) — see module docstring.
FALLBACK_RATIO_LIMIT = 2.0

# A scoreboard profile needs at least this many eligible sessions.
MIN_SCOREBOARD_SESSIONS = 2

# Key metrics shown as "latest vs previous" chips in the profile summary
# (metric key on the snapshot, human label for the UI).
SUMMARY_METRICS: List[Tuple[str, str]] = [
    ("wpm", "Speaking pace"),
    ("filler_ratio", "Filler words"),
    ("repetition_count", "Repeated phrases"),
    ("long_pause_count", "Long pauses"),
    ("eye_contact", "Eye contact"),
    ("posture", "Posture"),
    ("gesture_active", "Hand gestures"),
    ("head_movement", "Head movement"),
    ("confidence", "Confidence"),
]


def _visual(doc: Dict[str, Any]) -> Dict[str, Any]:
    va = doc.get("visual_analysis")
    return va if isinstance(va, dict) else {}


def _eye(doc: Dict[str, Any]) -> Dict[str, Any]:
    eye = _visual(doc).get("eye_contact")
    return eye if isinstance(eye, dict) else {}


def _duration_seconds(doc: Dict[str, Any]) -> Optional[float]:
    """Analyzed-frame duration (≈ seconds at 1 fps), most-reliable first."""
    va = _visual(doc)
    candidates = [
        (va.get("posture") or {}).get("total_frames_analyzed"),
        (va.get("gesture") or {}).get("session_duration_seconds"),
        ((doc.get("speech_analysis") or {}).get("wpm_data") or {}).get(
            "total_speaking_duration_seconds"
        ),
        doc.get("frame_count"),
    ]
    for value in candidates:
        try:
            if value is not None and float(value) > 0:
                return float(value)
        except (TypeError, ValueError):
            continue
    return None


def visual_reliability(doc: Dict[str, Any]) -> Tuple[bool, Optional[str]]:
    """(eligible, excluded_reason) for scoreboard purposes.

    Only reads fields that already exist on stored sessions.
    """
    eye = _eye(doc)
    if eye.get("average_detection_confidence") is None:
        # Face detection never succeeded (or was never recorded).
        return False, "face_detection_failed"
    fallback = float(eye.get("fallback_frame_count") or 0)
    no_detection = float(eye.get("no_detection_frame_count") or 0)
    duration = _duration_seconds(doc)
    if duration is not None and (fallback + no_detection) > FALLBACK_RATIO_LIMIT * duration:
        return False, "high_fallback"
    return True, None


def is_pre_fix(doc: Dict[str, Any]) -> bool:
    """True when the session predates the head-movement pipeline fix."""
    head = _visual(doc).get("head_movement")
    if not isinstance(head, dict):
        return True
    return head.get("landmark_frame_count") is None


def _upload_key(doc: Dict[str, Any]) -> str:
    ts = doc.get("upload_timestamp")
    if hasattr(ts, "isoformat"):
        return ts.isoformat()
    return str(ts or "")


def _index(doc: Dict[str, Any]) -> Optional[float]:
    raw = (doc.get("fusion_report") or {}).get("smartspeak_index")
    try:
        return None if raw is None else float(raw)
    except (TypeError, ValueError):
        return None


def _is_completed(doc: Dict[str, Any]) -> bool:
    return doc.get("fusion_report") is not None and _index(doc) is not None


def _mean(values: List[float]) -> Optional[float]:
    if not values:
        return None
    return round(sum(values) / len(values), 1)


async def profile_completed_sessions(profile_id: str) -> List[Dict[str, Any]]:
    """This profile's completed sessions, oldest → newest.

    Counts sessions whose media was already deleted as well (analytics
    survive retention cleanup, so progress must too).
    """
    docs = await Database.get_collection("sessions").find(
        {"profile_id": profile_id}
    ).to_list()
    completed = [d for d in docs if _is_completed(d)]
    completed.sort(key=_upload_key)
    return completed


async def build_profile_summary(profile: Dict[str, Any]) -> Dict[str, Any]:
    """GET /profiles/{id}/summary payload for one profile."""
    profile_id = str(profile["profile_id"])
    sessions = await profile_completed_sessions(profile_id)

    latest_doc = sessions[-1] if sessions else None
    previous_doc = sessions[-2] if len(sessions) >= 2 else None
    indices = [_index(s) for s in sessions]

    snap_latest = build_metric_snapshot(latest_doc) if latest_doc else None
    snap_previous = build_metric_snapshot(previous_doc) if previous_doc else None

    chips = []
    for metric, label in SUMMARY_METRICS:
        newer = getattr(snap_latest, metric, None) if snap_latest else None
        older = getattr(snap_previous, metric, None) if snap_previous else None
        delta = None
        if newer is not None and older is not None:
            delta = build_metric_delta(metric, older, newer)
        chips.append({
            "metric": metric,
            "label": label,
            "unit": metric_unit(metric),
            "latest": newer,
            "previous": older,
            "delta": delta.delta if delta else None,
            "direction": delta.direction if delta else "unavailable",
            "verdict": delta.verdict if delta else None,
        })

    progress = (
        build_focus_goal_progress(snap_previous, snap_latest)
        if snap_previous is not None and snap_latest is not None
        else None
    )
    focus_goal = (
        (latest_doc.get("fusion_report") or {}).get("focus_goal")
        if latest_doc else None
    )

    return {
        "profile_id": profile_id,
        "name": profile.get("name", ""),
        "session_count": len(sessions),
        "latest": snap_latest,
        "previous": snap_previous,
        "latest_index": indices[-1] if indices else None,
        "best_index": max(indices) if indices else None,
        "last3_average": _mean(indices[-3:]),
        "change_vs_previous": (
            round(indices[-1] - indices[-2], 1) if len(indices) >= 2 else None
        ),
        "metrics": chips,
        "focus_goal": focus_goal,
        "focus_goal_progress": progress,
        "focus_goal_met": progress.improved if progress is not None else None,
    }


async def build_scoreboard() -> Dict[str, Any]:
    """GET /scoreboard payload: ranked aggregates over eligible sessions.

    - Unassigned is skipped entirely.
    - Profiles with fewer than MIN_SCOREBOARD_SESSIONS eligible sessions
      are omitted (reported via profiles_below_minimum).
    - Deleted profiles disappear naturally: rows are driven by the profiles
      collection and deletion reassigns its sessions to Unassigned.
    - Ranking: average SmartSpeak Index of the last ≤3 eligible sessions,
      ties broken by eligible session count, then case-insensitive name.
    """
    profiles = [
        p for p in await profile_service.list_profiles()
        if str(p.get("name", "")).casefold() != UNASSIGNED_PROFILE_NAME.casefold()
    ]

    rows: List[Dict[str, Any]] = []
    below_minimum = 0

    for profile in profiles:
        sessions = await profile_completed_sessions(str(profile["profile_id"]))
        eligible: List[Dict[str, Any]] = []
        excluded = 0
        for doc in sessions:
            ok, _reason = visual_reliability(doc)
            if ok:
                eligible.append(doc)
            else:
                excluded += 1

        if len(eligible) < MIN_SCOREBOARD_SESSIONS:
            below_minimum += 1
            continue

        indices = [_index(d) for d in eligible]
        rows.append({
            "profile_id": str(profile["profile_id"]),
            "name": str(profile.get("name", "")),
            "sessions_counted": len(eligible),
            "sessions_excluded": excluded,
            "latest": indices[-1],
            "best": max(indices),
            "last3_average": _mean(indices[-3:]),
            "change_vs_previous": (
                round(indices[-1] - indices[-2], 1) if len(indices) >= 2 else None
            ),
            "pre_fix_sessions": sum(1 for d in eligible if is_pre_fix(d)),
        })

    rows.sort(key=lambda r: (
        -(r["last3_average"] or 0.0),
        -r["sessions_counted"],
        r["name"].casefold(),
        r["profile_id"],
    ))
    for position, row in enumerate(rows, start=1):
        row["rank"] = position

    return {
        "rows": rows,
        "min_sessions": MIN_SCOREBOARD_SESSIONS,
        "profiles_considered": len(profiles),
        "profiles_below_minimum": below_minimum,
    }
