import asyncio
import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple


# Human-readable phrasing for visual-event machine labels used in compound
# mistake descriptions ("looking_down" -> "looking down" etc.).
_VISUAL_PHRASES = {
    "looking_away": "looking away",
    "looking_down": "looking down",
    "looking_up": "looking up",
    "poor_posture": "slouching",
    "excessive_head_movement": "moving head a lot",
    "head_movement": "moving head a lot",
    "gesture_flag": "distracting hand movements",
}


def _humanize_compound_events(events: List[str]) -> str:
    """Turns correlated event labels into coach language.

    'repetition: i am', 'filler_word: um (x2)', 'looking_down' become
    "Repeated 'i am' while looking down." / "Said 'um' 2 times while
    looking down." Falls back to a readable join for unknown labels.
    """
    speech: List[str] = []
    visual: List[str] = []
    for raw in events:
        label = str(raw).strip()
        count = 1
        import re as _re

        m = _re.search(r"\s*\(x(\d+)\)$", label)
        if m:
            count = int(m.group(1))
            label = label[: m.start()].rstrip()

        prefix, _, value = label.partition(":")
        prefix = prefix.strip()
        value = value.strip()
        count_word = f" ×{count}" if count > 1 else ""

        if prefix == "repetition":
            speech.append(f"Repeated '{value}'{count_word}")
        elif prefix == "filler_word":
            phrase = f"Said '{value}' {count} times" if count > 1 else f"Said '{value}' as a filler"
            speech.append(phrase)
        elif prefix == "long_pause":
            speech.append(f"A {value} pause")
        elif prefix in _VISUAL_PHRASES:
            visual.append(_VISUAL_PHRASES[prefix] + count_word)
        elif label in _VISUAL_PHRASES:
            visual.append(_VISUAL_PHRASES[label] + count_word)
        else:
            visual.append(label.replace("_", " "))

    if speech and visual:
        return f"{'; '.join(speech)} while {visual[0]}"
    if speech:
        return "; ".join(speech)
    if visual:
        return f"With {visual[0]}"
    return "Multiple delivery issues at the same moment"

from app.db.database import Database
from app.models.session import (
    FusionReportResult,
    MistakeItem,
    SessionStatus,
)
from app.services.improvement_plan import build_tension_action, compute_improvement_plan, pick_focus_goal
from app.services.delivery_dynamics import compute_delivery_dynamics
from app.services.confidence_score import compute_confidence_report
from app.services.vocal_stress import build_stress_analysis
from app.services.rewrite_engine import generate_rewrites

logger = logging.getLogger("smartspeak.fusion_engine")


def _compute_session_duration(
    speech_analysis: Optional[Dict[str, Any]],
    visual_analysis: Optional[Dict[str, Any]],
) -> float:
    max_t = 0.0
    if speech_analysis:
        wpm = speech_analysis.get("wpm_data") or {}
        if wpm.get("total_speaking_duration_seconds"):
            max_t = max(max_t, float(wpm["total_speaking_duration_seconds"]))
        for w in speech_analysis.get("words") or []:
            end = w.get("end") if isinstance(w, dict) else getattr(w, "end", None)
            if end is not None:
                max_t = max(max_t, float(end))
        for p in speech_analysis.get("long_pauses") or []:
            e = p.get("end_time") if isinstance(p, dict) else getattr(p, "end_time", None)
            if e is not None:
                max_t = max(max_t, float(e))
        for fw in speech_analysis.get("filler_words") or []:
            t = fw.get("timestamp") if isinstance(fw, dict) else getattr(fw, "timestamp", None)
            if t is not None:
                max_t = max(max_t, float(t))
        for r in speech_analysis.get("repetitions") or []:
            t = (r.get("end") or r.get("timestamp")) if isinstance(r, dict) else (getattr(r, "end", None) or getattr(r, "timestamp", None))
            if t is not None:
                max_t = max(max_t, float(t))

    if visual_analysis:
        gesture = visual_analysis.get("gesture") or {}
        if gesture.get("session_duration_seconds"):
            max_t = max(max_t, float(gesture["session_duration_seconds"]))
        eye = visual_analysis.get("eye_contact") or {}
        for r in eye.get("looking_away_ranges") or []:
            e = r.get("end_time") if isinstance(r, dict) else getattr(r, "end_time", None)
            if e is not None:
                max_t = max(max_t, float(e))
        posture = visual_analysis.get("posture") or {}
        for r in posture.get("poor_posture_ranges") or []:
            e = r.get("end_time") if isinstance(r, dict) else getattr(r, "end_time", None)
            if e is not None:
                max_t = max(max_t, float(e))
        head = visual_analysis.get("head_movement") or {}
        for t in head.get("excessive_movement_timestamps") or []:
            max_t = max(max_t, float(t))

    return max_t


def correlate_events(
    speech_analysis: Optional[Dict[str, Any]],
    visual_analysis: Optional[Dict[str, Any]],
    window_seconds: float = 1.0
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[Dict[str, Any]]]:
    """
    STEP 1 — TIMESTAMP CORRELATION:
    Merges timestamped events from speech and visual analysis into a single chronological timeline.
    Checks for cross-modal overlaps within a window of ±window_seconds (default 1.0s).
    
    Returns:
        (compound_events, unassigned_speech_events, unassigned_visual_events)
    """
    speech_events: List[Dict[str, Any]] = []
    visual_events: List[Dict[str, Any]] = []

    # 1. Extract speech events
    if speech_analysis:
        for fw in speech_analysis.get("filler_words", []):
            ts = float(fw.get("timestamp", 0.0))
            speech_events.append({
                "type": "filler_word",
                "start": ts,
                "end": ts,
                "timestamp": ts,
                "label": f"filler_word: {fw.get('word', 'filler')}",
                "detail": fw
            })

        for p in speech_analysis.get("long_pauses", []):
            s = float(p.get("start_time", 0.0))
            e = float(p.get("end_time", s))
            dur = float(p.get("duration", e - s))
            speech_events.append({
                "type": "long_pause",
                "start": s,
                "end": e,
                "timestamp": s,
                "label": f"pause: {dur:.1f}s",
                "detail": p
            })

        for r in speech_analysis.get("repetitions", []):
            ts = float(r.get("timestamp", 0.0))
            end_ts = float(r.get("end", ts)) if r.get("end") is not None else ts
            speech_events.append({
                "type": "repetition",
                "start": ts,
                "end": end_ts,
                "timestamp": ts,
                "label": f"repetition: {r.get('phrase', '')}",
                "detail": r
            })

    # 2. Extract visual events
    if visual_analysis:
        eye_data = visual_analysis.get("eye_contact", {})
        for r in eye_data.get("looking_away_ranges", []):
            s = float(r.get("start_time", 0.0))
            e = float(r.get("end_time", s))
            cat = r.get("category", "looking_away")
            visual_events.append({
                "type": "eye_contact",
                "category": cat,
                "start": s,
                "end": e,
                "timestamp": s,
                "label": cat,
                "detail": r
            })

        posture_data = visual_analysis.get("posture", {})
        for r in posture_data.get("poor_posture_ranges", []):
            s = float(r.get("start_time", 0.0))
            e = float(r.get("end_time", s))
            visual_events.append({
                "type": "poor_posture",
                "start": s,
                "end": e,
                "timestamp": s,
                "label": "poor_posture",
                "detail": r
            })

        head_data = visual_analysis.get("head_movement", {})
        for ts in head_data.get("excessive_movement_timestamps", []):
            t = float(ts)
            visual_events.append({
                "type": "head_movement",
                "start": t,
                "end": t,
                "timestamp": t,
                "label": "excessive_head_movement",
                "detail": {"timestamp": t}
            })

    # Sort events chronologically
    speech_events.sort(key=lambda x: x["start"])
    visual_events.sort(key=lambda x: x["start"])

    # 3. Detect session duration & filter session-wide visual events (>80% of session)
    session_duration = _compute_session_duration(speech_analysis, visual_analysis)
    session_wide_visual: List[Dict[str, Any]] = []
    normal_visual_events: List[Dict[str, Any]] = []

    for v_ev in visual_events:
        dur = float(v_ev["end"] - v_ev["start"])
        if session_duration > 0 and (dur / session_duration) > 0.80:
            v_ev["is_session_wide"] = True
            session_wide_visual.append(v_ev)
        else:
            normal_visual_events.append(v_ev)

    # 4. Detect cross-modal overlaps within ±window_seconds (excluding session-wide visual states)
    matched_speech_indices = set()
    matched_visual_indices = set()
    compound_events: List[Dict[str, Any]] = []

    for s_idx, s_ev in enumerate(speech_events):
        s_start, s_end = s_ev["start"], s_ev["end"]
        overlapping_visuals = []

        for v_idx, v_ev in enumerate(normal_visual_events):
            v_start, v_end = v_ev["start"], v_ev["end"]
            
            # Check temporal interval proximity within ±window_seconds
            # Distance between [s_start, s_end] and [v_start, v_end] <= window_seconds
            distance = max(0.0, max(s_start, v_start) - min(s_end, v_end))
            if distance <= window_seconds:
                overlapping_visuals.append((v_idx, v_ev))

        if overlapping_visuals:
            matched_speech_indices.add(s_idx)
            raw_labels = [s_ev["label"]]
            v_event_details = []
            
            for v_idx, v_ev in overlapping_visuals:
                matched_visual_indices.add(v_idx)
                raw_labels.append(v_ev["label"])
                v_event_details.append(v_ev)

            # Deduplicate labels within compound entry while preserving chronological order
            label_counts: Dict[str, int] = {}
            for lbl in raw_labels:
                label_counts[lbl] = label_counts.get(lbl, 0) + 1

            deduped_labels = []
            for lbl, count in label_counts.items():
                if count > 1:
                    deduped_labels.append(f"{lbl} (x{count})")
                else:
                    deduped_labels.append(lbl)

            # Use speech event's start timestamp (not min of pair)
            compound_timestamp = round(s_ev["timestamp"], 2)
            
            compound_events.append({
                "timestamp": compound_timestamp,
                "type": "compound",
                "events": deduped_labels,
                "speech_event": s_ev,
                "visual_events": v_event_details
            })

    unassigned_speech = [ev for idx, ev in enumerate(speech_events) if idx not in matched_speech_indices]
    unassigned_visual = [ev for idx, ev in enumerate(normal_visual_events) if idx not in matched_visual_indices] + session_wide_visual

    compound_events.sort(key=lambda x: x["timestamp"])
    unassigned_visual.sort(key=lambda x: x["timestamp"])
    return compound_events, unassigned_speech, unassigned_visual


def detect_mistakes(
    speech_analysis: Optional[Dict[str, Any]],
    visual_analysis: Optional[Dict[str, Any]]
) -> List[MistakeItem]:
    """
    STEP 2 — RULE-BASED MISTAKE DETECTION:
    Produces a final list of timestamped mistakes with category and calibrated severity:
      - minor: small filler, pause 2-4s, brief gaze break 2-4s, brief slouch 2-4s
      - medium: pause 4-6s, gaze break 4-6s, slouch 4-6s, compound overlap, 3+ repetitions
      - high: pause >6s, extended disengagement >6s, prolonged slouch >6s, severe compound overlap
    """
    compound_events, unassigned_speech, unassigned_visual = correlate_events(speech_analysis, visual_analysis)
    mistakes: List[MistakeItem] = []

    # 1. Process Compound Mistakes (Cross-modal correlation)
    for c in compound_events:
        ts = c["timestamp"]
        evs = c["events"]
        
        # Determine compound severity: co-occurrence of verbal and non-verbal tells reinforces hesitation
        has_high = False
        has_medium = False
        
        for v in c["visual_events"]:
            dur = float(v.get("detail", {}).get("duration", 0.0))
            if dur >= 6.0:
                has_high = True
            elif dur >= 4.0:
                has_medium = True

        s_detail = c["speech_event"].get("detail", {})
        if c["speech_event"]["type"] == "long_pause":
            dur = float(s_detail.get("duration", 0.0))
            if dur >= 6.0:
                has_high = True
            elif dur >= 4.0:
                has_medium = True

        if has_high:
            severity = "high"
        elif has_medium or len(evs) >= 2:
            severity = "medium"
        else:
            severity = "minor"

        desc = _humanize_compound_events(evs)
        mistakes.append(MistakeItem(
            timestamp=ts,
            category="compound",
            description=desc,
            severity=severity,
            events=evs
        ))

    # 2. Process Standalone Speech Mistakes
    for ev in unassigned_speech:
        t = ev["type"]
        ts = ev["timestamp"]
        detail = ev["detail"]

        if t == "filler_word":
            word = detail.get("word", "filler")
            mistakes.append(MistakeItem(
                timestamp=ts,
                category="speech",
                description=f"Said '{word}' as a filler",
                severity="minor",
                events=[ev["label"]]
            ))
        elif t == "long_pause":
            dur = float(detail.get("duration", 0.0))
            if dur >= 6.0:
                sev = "high"
                desc = f"Very long silence ({dur:.1f}s)"
            elif dur >= 4.0:
                sev = "medium"
                desc = f"Long pause ({dur:.1f}s)"
            else:
                sev = "minor"
                desc = f"Brief pause ({dur:.1f}s)"

            mistakes.append(MistakeItem(
                timestamp=ts,
                category="speech",
                description=desc,
                severity=sev,
                events=[ev["label"]]
            ))
        elif t == "repetition":
            phrase = detail.get("phrase", "")
            cnt = detail.get("count", 2)
            sev = "medium" if cnt > 2 else "minor"
            mistakes.append(MistakeItem(
                timestamp=ts,
                category="speech",
                description=f"Repeated '{phrase}' {cnt} times",
                severity=sev,
                events=[ev["label"]]
            ))

    # 3. Process Standalone Visual Mistakes
    for ev in unassigned_visual:
        t = ev["type"]
        ts = ev["timestamp"]
        detail = ev["detail"]

        if t == "eye_contact":
            dur = float(detail.get("duration", 0.0))
            cat = detail.get("category", "looking_away")
            direction = cat.replace("looking_", "").replace("_", " ")
            if dur >= 6.0:
                sev = "high"
                desc = f"Looked {direction} too long ({dur:.1f}s)"
            elif dur >= 4.0:
                sev = "medium"
                desc = f"Looked {direction} for {dur:.1f}s"
            else:
                sev = "minor"
                desc = f"Glanced {direction} ({dur:.1f}s)"

            mistakes.append(MistakeItem(
                timestamp=ts,
                category="visual",
                description=desc,
                severity=sev,
                events=[ev["label"]]
            ))
        elif t == "poor_posture":
            dur = float(detail.get("duration", 0.0))
            if dur >= 6.0:
                sev = "high"
                desc = f"Slouched too long ({dur:.1f}s)"
            elif dur >= 4.0:
                sev = "medium"
                desc = f"Slouched for {dur:.1f}s"
            else:
                sev = "minor"
                desc = f"Brief slouch ({dur:.1f}s)"

            mistakes.append(MistakeItem(
                timestamp=ts,
                category="visual",
                description=desc,
                severity=sev,
                events=[ev["label"]]
            ))
        elif t == "head_movement":
            mistakes.append(MistakeItem(
                timestamp=ts,
                category="visual",
                description="Moved head too much",
                severity="minor",
                events=[ev["label"]]
            ))

    # Sort all mistakes chronologically
    mistakes.sort(key=lambda m: m.timestamp)
    return mistakes


def _confidence_reliability(confidence_analysis: Dict[str, Any]) -> tuple:
    """Approved confidence-gating criteria (framing reliability).

    Returns (reliable, reason):
      - (None, None): the session has no framing-visibility stats (analyzed
        before gating shipped) → gate is not evaluable and historical
        behavior is preserved (confidence counts toward the index).
      - (False, reason): wrist visibility mean < 0.60 OR fewer than 70% of
        frames show both wrists above 0.3 → confidence is excluded from the
        index and its weight is proportionally re-weighted (the existing
        missing-data mechanism).
      - (True, None): stats present and within criteria.
    """
    mean_wr = confidence_analysis.get("wrist_visibility_mean")
    pct = confidence_analysis.get("wrist_visible_frame_pct")
    if mean_wr is None and pct is None:
        return None, None
    reasons = []
    if mean_wr is not None and float(mean_wr) < 0.60:
        reasons.append(f"mean wrist visibility {float(mean_wr):.2f} is below 0.60")
    if pct is not None and float(pct) < 70.0:
        reasons.append(f"only {float(pct):.0f}% of frames show both wrists above 0.3")
    if reasons:
        return False, "; ".join(reasons)
    return True, None


# Grade boundaries exposed in the score breakdown (single source of truth
# with the mapping below).
GRADE_THRESHOLDS = [
    {"grade": "Executive", "min": 85.0},
    {"grade": "Polished", "min": 70.0},
    {"grade": "Competent", "min": 50.0},
    {"grade": "Needs Practice", "min": 0.0},
]

_COMPONENT_LABELS = {
    "verbal": "Verbal Score",
    "non_verbal": "Non-Verbal Score",
    "ml_confidence": "ML Confidence Score",
}


def _build_score_breakdown(
    *,
    speech_analysis: Optional[Dict[str, Any]],
    visual_analysis: Optional[Dict[str, Any]],
    confidence_analysis: Optional[Dict[str, Any]],
    verbal_inputs: Optional[Dict[str, Any]],
    non_verbal_inputs: Optional[Dict[str, Any]],
    verbal_score: Optional[float],
    non_verbal_score: Optional[float],
    ml_confidence_score: Optional[float],
    raw_conf: Optional[float],
    confidence_reliable: Optional[bool],
    confidence_gate_reason: Optional[str],
    components: List[tuple],
    total_weight: float,
    composite_index: float,
    grade: str,
) -> Dict[str, Any]:
    """Build the server-side "How is this calculated?" payload.

    Purely descriptive: every number here is either produced by this same
    computation (weights, sub-scores, index, grade) or read verbatim from the
    stored analyses (inputs). The frontend renders it as-is — no second
    scoring formula exists in the UI.
    """
    breakdown: Dict[str, Any] = {
        "note": (
            "Sub-scores are rounded for display; the reported scores and index "
            "are computed from the unrounded values."
        )
    }

    # --- Verbal (40%) ---
    if speech_analysis is not None and verbal_inputs is not None:
        breakdown["verbal"] = {
            "available": True,
            "weight": 0.40,
            "value": verbal_score,
            "aggregation": "Verbal = 0.40×Filler + 0.30×WPM + 0.30×Pause",
            "sub_scores": [
                {
                    "key": "filler",
                    "label": "Filler ratio",
                    "weight": 0.40,
                    "score": verbal_inputs["filler_sub_score"],
                    "inputs": {
                        "filler_word_count": verbal_inputs["filler_count"],
                        "total_words": verbal_inputs["total_words"],
                        "filler_ratio": verbal_inputs["filler_ratio"],
                    },
                    "formula": "max(0, 100 − filler_ratio × 300), filler_ratio = filler_count / total_words",
                },
                {
                    "key": "wpm",
                    "label": "WPM pacing",
                    "weight": 0.30,
                    "score": verbal_inputs["wpm_sub_score"],
                    "inputs": {
                        "overall_wpm": verbal_inputs["overall_wpm"],
                        "target_band": verbal_inputs["wpm_target_band"],
                    },
                    "formula": "100 when 130 ≤ WPM ≤ 160; otherwise max(0, 100 − 1.5 × WPM distance outside the band)",
                },
                {
                    "key": "pause",
                    "label": "Pause & repetition",
                    "weight": 0.30,
                    "score": verbal_inputs["pause_sub_score"],
                    "inputs": {
                        "pause_deduction": verbal_inputs["pause_deduction"],
                        "repetition_penalty": verbal_inputs["repetition_penalty"],
                    },
                    "formula": "100 − Σ pause deductions (5s→5, 4–6s→10, ≥6s→15) − 5 × repetition_count",
                },
            ],
        }
    else:
        breakdown["verbal"] = {
            "available": False,
            "weight": 0.40,
            "value": None,
            "reason": "Speech analysis is missing for this session; its weight is re-distributed.",
        }

    # --- Non-Verbal (40%) ---
    if visual_analysis is not None and non_verbal_inputs is not None:
        posture_used = non_verbal_inputs.get("posture_weight_mode") == "standard"
        head_used = non_verbal_inputs.get("head_weight_mode") == "standard"
        missing_nv = []
        if not posture_used:
            missing_nv.append("posture")
        if not head_used:
            missing_nv.append("head movement")
        terms = ["0.35×Eye"]
        if posture_used:
            terms.append("0.30×Posture")
        terms.append("0.20×Gesture")
        if head_used:
            terms.append("0.15×Head")
        divisor = non_verbal_inputs.get("non_verbal_weight_divisor", 1.0)
        breakdown["non_verbal"] = {
            "available": True,
            "weight": 0.40,
            "value": non_verbal_score,
            "aggregation": (
                "Non-Verbal = 0.35×Eye + 0.30×Posture + 0.20×Gesture + 0.15×Head"
                if not missing_nv else
                f"Non-Verbal = ({' + '.join(terms)}) / {divisor} "
                f"({' + '.join(missing_nv)} missing — weight redistributed proportionally)"
            ),
            "sub_scores": [
                {
                    "key": "eye_contact",
                    "label": "Eye contact",
                    "weight": 0.35,
                    "score": non_verbal_inputs["eye_contact_percentage"],
                    "inputs": {"eye_contact_percentage": non_verbal_inputs["eye_contact_percentage"]},
                    "formula": "eye_contact_percentage clipped to [0, 100]",
                },
                {
                    "key": "posture",
                    "label": "Posture",
                    "weight": 0.30 if posture_used else 0.0,
                    "score": non_verbal_inputs["posture_score"],
                    "inputs": {
                        "posture_score": non_verbal_inputs["posture_score"],
                        "mode": non_verbal_inputs["posture_weight_mode"],
                    },
                    "formula": (
                        "posture_score from analyzed frames, clipped to [0, 100]"
                        if posture_used else
                        "excluded — no posture frames analyzed; weight redistributed"
                    ),
                },
                {
                    "key": "gesture",
                    "label": "Gesture usage",
                    "weight": 0.20,
                    "score": non_verbal_inputs["gesture_sub_score"],
                    "inputs": {"classification": non_verbal_inputs["gesture_classification"]},
                    "formula": "average → 100, too_few → 60, too_many → 65 (else 80)",
                },
                {
                    "key": "head_movement",
                    "label": "Head movement",
                    "weight": 0.15 if head_used else 0.0,
                    "score": non_verbal_inputs["head_movement_score"],
                    "inputs": {
                        "head_movement_score": non_verbal_inputs["head_movement_score"],
                        "mode": non_verbal_inputs.get("head_weight_mode", "standard"),
                    },
                    "formula": (
                        "head_movement_score clipped to [0, 100]"
                        if head_used else
                        "excluded — no reliable landmark head pose; weight redistributed"
                    ),
                },
            ],
        }
    else:
        breakdown["non_verbal"] = {
            "available": False,
            "weight": 0.40,
            "value": None,
            "reason": "Visual analysis is missing for this session; its weight is re-distributed.",
        }

    # --- ML Confidence (20%, gating-approved) ---
    conf_inputs: Dict[str, Any] = {}
    if confidence_analysis is not None:
        conf_inputs = {
            "confidence_score": raw_conf,
            "label_distribution": confidence_analysis.get("label_distribution"),
            "frames_analyzed": confidence_analysis.get("frames_analyzed"),
            "wrist_visibility_mean": confidence_analysis.get("wrist_visibility_mean"),
            "wrist_visible_frame_pct": confidence_analysis.get("wrist_visible_frame_pct"),
            "hip_visibility_mean": confidence_analysis.get("hip_visibility_mean"),
        }
    included_conf = ml_confidence_score is not None
    if confidence_reliable is False:
        conf_status = "gated"
        conf_reason = f"Confidence not reliable for this framing: {confidence_gate_reason}."
    elif confidence_analysis is None or raw_conf is None:
        conf_status = "missing"
        conf_reason = "Confidence analysis is missing for this session; its weight is re-distributed."
    elif confidence_reliable is None:
        conf_status = "included"
        conf_reason = (
            "Framing-visibility stats not recorded for this session "
            "(analyzed before reliability gating); confidence counts toward the index."
        )
    else:
        conf_status = "included"
        conf_reason = "Framing reliability within criteria (mean wrist visibility ≥ 0.60 and ≥ 70% of frames with both wrists > 0.3)."
    breakdown["confidence"] = {
        "available": confidence_analysis is not None and raw_conf is not None,
        "included": included_conf,
        "weight": 0.20,
        "value": ml_confidence_score,
        "raw_score": raw_conf,
        "status": conf_status,
        "reliable": confidence_reliable,
        "reason": conf_reason,
        "gating_criteria": (
            "Exclude confidence when mean wrist visibility < 0.60 or fewer than "
            "70% of frames show both wrists above 0.3; its 20% weight is "
            "proportionally re-weighted across the remaining components."
        ),
        "formula": "score = clip(trained classifier confidence_score, 0, 100)",
        "inputs": conf_inputs,
    }

    # --- Final weighted fusion ---
    fusion_components = []
    for key, weight, score in components:
        included = score is not None
        entry: Dict[str, Any] = {
            "key": key,
            "label": _COMPONENT_LABELS.get(key, key),
            "weight": weight,
            "included": included,
            "score": score,
            "effective_weight": round(weight / total_weight, 4)
            if (included and total_weight > 0) else 0.0,
        }
        if not included:
            if key == "ml_confidence" and confidence_reliable is False:
                entry["excluded_reason"] = f"Gated out: {confidence_gate_reason}."
            elif key == "ml_confidence" and (confidence_analysis is None or raw_conf is None):
                entry["excluded_reason"] = "Confidence analysis missing for this session."
            elif key == "verbal":
                entry["excluded_reason"] = "Speech analysis missing for this session."
            else:
                entry["excluded_reason"] = "Visual analysis missing for this session."
        fusion_components.append(entry)

    breakdown["fusion"] = {
        "components": fusion_components,
        "total_weight": round(total_weight, 4),
        "formula": "SmartSpeak Index = Σ(weight_i × score_i) / Σ(weight_i)",
        "reweighted": any(not c["included"] for c in fusion_components),
        "value": composite_index,
    }

    # --- Grade mapping ---
    breakdown["grade"] = {
        "value": composite_index,
        "grade": grade,
        "thresholds": GRADE_THRESHOLDS,
        "mapping": "grade = first threshold whose minimum the index meets or exceeds",
    }

    return breakdown


def compute_composite_scores(
    speech_analysis: Optional[Dict[str, Any]],
    visual_analysis: Optional[Dict[str, Any]],
    confidence_analysis: Optional[Dict[str, Any]]
) -> Dict[str, Any]:
    """
    STEP 3 — COMPOSITE SCORING & SMART SPEAK INDEX:
    
    Defensible mathematical scoring formula:
      - Verbal Score (40% weight):
          * 40% Filler Ratio Score: max(0, 100 - (filler_ratio * 300))
          * 30% WPM Pacing Score: max(0, 100 - 1.5 * |WPM - target|) [target: 130-160 WPM]
          * 30% Pause/Repetition Score: max(0, 100 - pause_deductions)
      - Non-Verbal Score (40% weight):
          * 35% Eye Contact Percentage (0-100)
          * 30% Posture Score (0-100)
          * 20% Gesture Classification (Average=100, Too Few=60, Too Many=65)
          * 15% Head Movement Score (0-100)
      - ML Confidence Score (20% weight):
          * Direct score from trained confidence model (0-100)
    
    DYNAMIC PROPORTIONAL RE-WEIGHTING:
    If any component is None or missing, its weight is proportionally redistributed
    across the remaining available components:
      Index = sum(Weight_i * Score_i) / sum(Weight_i for valid components)
    
    GRADE BOUNDARIES:
      Executive: >= 85.0
      Polished:  70.0 - 84.9
      Competent: 50.0 - 69.9
      Needs Practice: < 50.0

    CONFIDENCE GATING (approved):
      When the session records framing-visibility stats and they fail the
      reliability criteria (mean wrist visibility < 0.60 or < 70% of frames
      with both wrists > 0.3), the ML Confidence component is treated as
      missing: it is excluded and its 20% weight is re-weighted across the
      remaining components via the existing proportional mechanism. Sessions
      without visibility stats keep historical behavior.

    The returned dict additionally carries "score_breakdown": a fully
    traceable, server-computed explanation (weights, inputs, formulas,
    gating, grade mapping) rendered verbatim by the frontend's "How is this
    calculated?" panel — there is exactly one scoring implementation.
    """
    verbal_score: Optional[float] = None
    non_verbal_score: Optional[float] = None
    ml_confidence_score: Optional[float] = None
    # Exact sub-score inputs captured for the explainability breakdown.
    verbal_inputs: Optional[Dict[str, Any]] = None
    non_verbal_inputs: Optional[Dict[str, Any]] = None

    # --- 1. Verbal Delivery Sub-Score ---
    if speech_analysis is not None:
        wpm_data = speech_analysis.get("wpm_data", {})
        total_words = int(wpm_data.get("total_words", 0))
        speaking_duration = float(wpm_data.get("total_speaking_duration_seconds", 0.0))
        filler_count = int(speech_analysis.get("filler_word_count", 0))
        
        # A. Filler Ratio Score (40% of Verbal)
        # Recalibrated formula: max(0, 100 - (filler_ratio * 300))
        # 2% -> 94.0, 5% -> 85.0, 7.7% -> 76.9, 10% -> 70.0, 20% -> 40.0
        if total_words > 0:
            filler_ratio = filler_count / total_words
            s_filler = max(0.0, 100.0 - (filler_ratio * 300.0))
        else:
            s_filler = 100.0 if filler_count == 0 else 0.0

        # B. WPM Pacing Score (30% of Verbal)
        # Target conversational public speaking rate: 130 - 160 WPM
        wpm = float(wpm_data.get("overall_wpm", 0.0))
        if total_words == 0:
            s_wpm = 50.0 if speaking_duration > 0.0 else 100.0
        else:
            if 130.0 <= wpm <= 160.0:
                s_wpm = 100.0
            elif wpm < 130.0:
                s_wpm = max(0.0, 100.0 - 1.5 * (130.0 - wpm))
            else:
                s_wpm = max(0.0, 100.0 - 1.5 * (wpm - 160.0))

        # C. Pause & Fluency Score (30% of Verbal)
        # Deduct 5 per minor pause (2-4s), 10 per medium pause (4-6s), 15 per long pause (>6s), 5 per repetition
        s_pause = 100.0
        pause_deduction = 0.0
        for p in speech_analysis.get("long_pauses", []):
            dur = float(p.get("duration", 0.0))
            if dur >= 6.0:
                ded = 15.0
            elif dur >= 4.0:
                ded = 10.0
            elif dur >= 2.0:
                ded = 5.0
            else:
                ded = 0.0
            pause_deduction += ded
            s_pause -= ded

        repetition_penalty = 0.0
        for r in speech_analysis.get("repetitions", []):
            pen = 5.0 * int(r.get("count", 1))
            repetition_penalty += pen
            s_pause -= pen

        s_pause = max(0.0, s_pause)

        verbal_score = round(0.40 * s_filler + 0.30 * s_wpm + 0.30 * s_pause, 1)
        verbal_inputs = {
            "filler_count": filler_count,
            "total_words": total_words,
            "filler_ratio": round(filler_count / total_words, 4) if total_words else None,
            "filler_sub_score": round(s_filler, 2),
            "overall_wpm": round(wpm, 1),
            "wpm_target_band": [130.0, 160.0],
            "wpm_sub_score": round(s_wpm, 2),
            "pause_deduction": round(pause_deduction, 1),
            "repetition_penalty": round(repetition_penalty, 1),
            "pause_sub_score": round(s_pause, 2),
        }

    # --- 2. Non-Verbal Delivery Sub-Score ---
    if visual_analysis is not None:
        eye_data = visual_analysis.get("eye_contact", {})
        posture_data = visual_analysis.get("posture", {})
        gesture_data = visual_analysis.get("gesture", {})
        head_data = visual_analysis.get("head_movement", {})

        s_eye = float(eye_data.get("eye_contact_percentage", 100.0))
        s_eye = min(100.0, max(0.0, s_eye))

        # Head movement may be None when no reliable landmark pose was
        # available (see app/services/head_movement.py). A missing score must
        # never be read as a perfect 100: the 0.15 weight is redistributed
        # over the remaining components instead.
        raw_head = head_data.get("head_movement_score")
        s_head: Optional[float]
        if raw_head is None:
            s_head = None
        else:
            s_head = min(100.0, max(0.0, float(raw_head)))

        # Gestures
        g_class = gesture_data.get("gesture_usage_classification", "average")
        if g_class == "average":
            s_gesture = 100.0
        elif g_class == "too_few":
            s_gesture = 60.0
        elif g_class == "too_many":
            s_gesture = 65.0
        else:
            s_gesture = 80.0

        # Posture
        total_posture_frames = int(posture_data.get("total_frames_analyzed", 0))
        raw_posture_score = posture_data.get("posture_score")
        s_posture: Optional[float] = None

        if total_posture_frames > 0 and raw_posture_score is not None:
            s_posture = min(100.0, max(0.0, float(raw_posture_score)))

        # Standard weights: Eye (35%), Posture (30%), Gesture (20%), Head (15%).
        # Components without reliable data are excluded and the remaining
        # weights renormalized over their sum — the same missing-data
        # reweighting that already applied to posture now also applies to a
        # null head score. When everything is present the divisor is 1.0 and
        # the arithmetic is bit-for-bit the historical formula.
        weighted = {
            "eye": (0.35, s_eye),
            "posture": (0.30, s_posture),
            "gesture": (0.20, s_gesture),
            "head": (0.15, s_head),
        }
        active = {k: (w, v) for k, (w, v) in weighted.items() if v is not None}
        total_weight = sum(w for w, _ in active.values())
        non_verbal_score = round(
            sum(w * v for w, v in active.values()) / total_weight, 1
        )
        posture_weight_mode = "standard" if s_posture is not None else "redistributed"

        non_verbal_inputs = {
            "eye_contact_percentage": round(s_eye, 2),
            "posture_score": round(s_posture, 2) if s_posture is not None else None,
            "gesture_classification": g_class,
            "gesture_sub_score": round(s_gesture, 2),
            "head_movement_score": round(s_head, 2) if s_head is not None else None,
            "posture_weight_mode": posture_weight_mode,
            "head_weight_mode": "standard" if s_head is not None else "redistributed",
            "non_verbal_weight_divisor": round(total_weight, 2),
        }

    # --- 3. ML Confidence Sub-Score ---
    confidence_reliable: Optional[bool] = None
    confidence_gate_reason: Optional[str] = None
    raw_conf: Optional[float] = None
    if confidence_analysis is not None:
        raw_conf = confidence_analysis.get("confidence_score")
        if raw_conf is not None:
            confidence_reliable, confidence_gate_reason = _confidence_reliability(confidence_analysis)
            if confidence_reliable is not False:
                ml_confidence_score = round(min(100.0, max(0.0, float(raw_conf))), 1)
            # Gated (False): ml_confidence_score stays None → excluded from the
            # index below and its 0.20 weight is proportionally re-weighted.

    # --- 4. Composite SmartSpeak Index & Proportional Re-Weighting ---
    weights = []
    scores = []
    components = [
        ("verbal", 0.40, verbal_score),
        ("non_verbal", 0.40, non_verbal_score),
        ("ml_confidence", 0.20, ml_confidence_score),
    ]
    for _key, _weight, _score in components:
        if _score is not None:
            weights.append(_weight)
            scores.append(_score)

    total_weight = sum(weights)
    if total_weight > 0:
        composite_index = round(sum(w * s for w, s in zip(weights, scores)) / total_weight, 1)
    else:
        composite_index = 0.0

    # Grade Label Mapping
    if composite_index >= 85.0:
        grade = "Executive"
    elif composite_index >= 70.0:
        grade = "Polished"
    elif composite_index >= 50.0:
        grade = "Competent"
    else:
        grade = "Needs Practice"

    score_breakdown = _build_score_breakdown(
        speech_analysis=speech_analysis,
        visual_analysis=visual_analysis,
        confidence_analysis=confidence_analysis,
        verbal_inputs=verbal_inputs,
        non_verbal_inputs=non_verbal_inputs,
        verbal_score=verbal_score,
        non_verbal_score=non_verbal_score,
        ml_confidence_score=ml_confidence_score,
        raw_conf=raw_conf,
        confidence_reliable=confidence_reliable,
        confidence_gate_reason=confidence_gate_reason,
        components=components,
        total_weight=total_weight,
        composite_index=composite_index,
        grade=grade,
    )

    return {
        "smartspeak_index": composite_index,
        "grade": grade,
        "verbal_score": verbal_score if verbal_score is not None else 0.0,
        "non_verbal_score": non_verbal_score if non_verbal_score is not None else 0.0,
        "ml_confidence_score": ml_confidence_score if ml_confidence_score is not None else 0.0,
        "score_breakdown": score_breakdown,
    }


def correlate_speech_and_gestures(
    speech_analysis: Optional[Dict[str, Any]],
    visual_analysis: Optional[Dict[str, Any]],
    max_insights: int = 12,
) -> List[MistakeItem]:
    """
    Cross-modal correlation between hand gestures and speech fluency.

    For each contiguous gesture-active segment, checks whether speech in and
    around it was fluent or struggled (filler words / long pauses), producing
    coaching insights:
      - gestures + several fillers  → "gesturing while verbal fluency drops"
      - gestures + overlapping pauses → "hands emphasize while speech stalls"
      - gestures + clean speech     → positive reinforcement (well-timed)
    """
    if not speech_analysis or not visual_analysis:
        return []

    gesture_data = visual_analysis.get("gesture", {}) or {}
    ranges = gesture_data.get("gesture_active_ranges") or []
    if not ranges:
        return []

    filler_ts = [
        float(fw.get("timestamp", 0.0))
        for fw in (speech_analysis.get("filler_words") or [])
    ]
    pause_spans = [
        (float(p.get("start_time", 0.0)), float(p.get("end_time", 0.0)))
        for p in (speech_analysis.get("long_pauses") or [])
    ]

    window = 2.0  # seconds of tolerance around each gesture segment
    insights: List[MistakeItem] = []

    for r in ranges:
        s = float(r.get("start_time", 0.0))
        e = float(r.get("end_time", 0.0))
        fillers_near = sum(1 for t in filler_ts if (s - window) <= t <= (e + window))
        pauses_near = sum(
            1 for (ps, pe) in pause_spans if ps <= (e + window) and pe >= (s - window)
        )
        # Pauses that actually OVERLAP this gesture segment (strict interior
        # intersection — touching boundaries do not count as overlap). A
        # gesture moment inside a detected pause can never be called fluent.
        pause_overlaps = sum(
            1 for (ps, pe) in pause_spans if min(e, pe) - max(s, ps) > 0.0
        )

        if fillers_near >= 3:
            insights.append(MistakeItem(
                timestamp=round((s + e) / 2, 2),
                category="compound",
                description=(
                    f"Gestured while saying {fillers_near} filler "
                    f"{'word' if fillers_near == 1 else 'words'}"
                ),
                severity="medium" if fillers_near >= 5 else "minor",
                events=["gesture_active", "filler_words"],
            ))
        elif pauses_near >= 2 or pause_overlaps >= 1:
            stall_count = max(pauses_near, pause_overlaps)
            insights.append(MistakeItem(
                timestamp=round((s + e) / 2, 2),
                category="compound",
                description=(
                    f"Gestured through {stall_count} long "
                    f"{'pause' if stall_count == 1 else 'pauses'}"
                ),
                severity="minor",
                events=["gesture_active", "long_pause"],
            ))
        else:
            insights.append(MistakeItem(
                timestamp=round((s + e) / 2, 2),
                category="compound",
                description="Good gestures with fluent speech",
                severity="minor",
                events=["gesture_active", "fluent"],
            ))

        if len(insights) >= max_insights:
            break

    return insights


def pick_focus_goal(actions) -> Optional[str]:
    """The single worst metric (highest-impact action) becomes the focus goal."""
    return actions[0].metric if actions else None


async def get_previous_focus_goal(
    sessions_col, exclude_session_id: str, profile_id: Optional[str] = None
) -> Optional[str]:
    """
    Focus goal of the most recent other completed session, so a new report can
    show progress against the prior session's goal. Tolerates stores whose
    find().sort().limit() chain is unavailable.

    profile_id scopes the lookup to the same person profile (person-data
    isolation): the previous goal is never taken from another profile's
    session. None keeps the legacy unscoped behavior for callers/sessions
    without a profile.
    """
    query: Dict[str, Any] = {
        "session_id": {"$ne": exclude_session_id},
        "status": SessionStatus.FUSION_COMPLETE,
        "fusion_report.focus_goal": {"$ne": None},
    }
    if profile_id is not None:
        query["profile_id"] = profile_id
    try:
        prior_cursor = (
            sessions_col.find(query)
            .sort("upload_timestamp", -1)
            .limit(1)
        )
        prior_docs = await prior_cursor.to_list(1)
        if prior_docs:
            return (prior_docs[0].get("fusion_report") or {}).get("focus_goal")
    except Exception as exc:
        logger.warning(f"Previous focus-goal lookup failed: {exc}")
    return None


def generate_fusion_report_sync(
    speech_analysis: Optional[Dict[str, Any]],
    visual_analysis: Optional[Dict[str, Any]],
    confidence_analysis: Optional[Dict[str, Any]],
    previous_focus_goal: Optional[str] = None,
    include_rewrites: bool = True,
) -> FusionReportResult:
    """Synchronously creates the complete FusionReportResult.

    include_rewrites=False skips T5 rewrite generation. The pipeline and the
    GET path both use it and attach the rewrites later through
    generate_rewrites_task.
    """
    mistakes = detect_mistakes(speech_analysis, visual_analysis)
    scores = compute_composite_scores(speech_analysis, visual_analysis, confidence_analysis)
    speech_gesture_correlation = correlate_speech_and_gestures(speech_analysis, visual_analysis)

    improvement_plan = compute_improvement_plan(speech_analysis, visual_analysis)
    focus_goal = pick_focus_goal(improvement_plan)
    delivery_dynamics = compute_delivery_dynamics(speech_analysis)

    # Vocal tension: shown beside the index, never scored. Its drill is added
    # after the focus goal is chosen so it never displaces a scored metric.
    stress_analysis = {}
    try:
        stress_analysis = build_stress_analysis(speech_analysis, visual_analysis)
    except Exception as exc:
        logger.warning(f"Stress analysis failed; continuing without it: {exc}")
    tension_action = build_tension_action(stress_analysis)
    if tension_action:
        improvement_plan = [*improvement_plan, tension_action]

    # Confidence: an estimate beside the index, never part of it.
    confidence_report = {}
    try:
        confidence_report = compute_confidence_report(speech_analysis, visual_analysis, scores)
    except Exception as exc:
        logger.warning(f"Confidence score failed; continuing without it: {exc}")

    # AI rewrites of flagged speech segments. Purely additive and failure-safe:
    # any problem here degrades to an empty list, never a failed report.
    rewrites = []
    if include_rewrites:
        try:
            rewrites = generate_rewrites(speech_analysis, mistakes)
        except Exception as exc:
            logger.warning(f"Rewrite generation failed; continuing without rewrites: {exc}")

    return FusionReportResult(
        mistakes=mistakes,
        smartspeak_index=scores["smartspeak_index"],
        grade=scores["grade"],
        verbal_score=scores["verbal_score"],
        non_verbal_score=scores["non_verbal_score"],
        ml_confidence_score=scores["ml_confidence_score"],
        speech_gesture_correlation=speech_gesture_correlation,
        improvement_plan=improvement_plan,
        focus_goal=focus_goal,
        previous_focus_goal=previous_focus_goal,
        delivery_dynamics=delivery_dynamics,
        rewrites=rewrites,
        score_breakdown=scores.get("score_breakdown", {}),
        stress_analysis=stress_analysis,
        confidence_report=confidence_report,
        analyzed_at=datetime.now(timezone.utc)
    )


# --- Background rewrite generation (after the report is stored) -------------------
async def generate_rewrites_task(session_id: str) -> None:
    """Generate the AI rewrites for a stored report off the request path.

    T5 model load + inference costs tens of seconds; the report itself
    (scores, mistakes, plan) is already persisted, so clients get it
    immediately and pick the rewrites up on a later poll (the session keeps
    `rewrites_pending=True` while this runs). Always clears the flag so a
    failed/empty run can't wedge clients in a polling loop.
    """
    sessions_col = Database.get_collection("sessions")
    try:
        doc = await sessions_col.find_one({"session_id": session_id})
        if not doc or not doc.get("fusion_report"):
            return
        speech = doc.get("speech_analysis")
        fusion = dict(doc["fusion_report"])
        mistakes = [m if isinstance(m, dict) else m for m in fusion.get("mistakes", [])]
        rewrites = []
        if speech is not None:
            from app.services.rewrite_engine import generate_rewrites
            mistake_items = [MistakeItem(**m) for m in mistakes]
            # T5 inference: must not run on the event loop.
            rewrites = await asyncio.to_thread(generate_rewrites, speech, mistake_items)
        fusion["rewrites"] = [r.model_dump(mode="json") for r in rewrites]
        await sessions_col.update_one(
            {"session_id": session_id},
            {"$set": {"fusion_report": fusion, "rewrites_pending": False}},
        )
        logger.info("Rewrites attached for session %s (%d items).", session_id, len(rewrites))
    except Exception:
        logger.exception("Background rewrite generation failed for %s.", session_id)
        try:
            await sessions_col.update_one(
                {"session_id": session_id}, {"$set": {"rewrites_pending": False}}
            )
        except Exception:
            pass


async def process_fusion_session(session_id: str) -> bool:
    """
    Background orchestrator that loads the session document from MongoDB,
    generates the Feature Fusion and Mistake Detection report,
    and updates session status to FUSION_COMPLETE.

    The report is stored without the AI rewrites first: scoring takes well
    under a second, T5 can take a minute, and the score must not wait for it.
    """
    logger.info(f"[{session_id}] Starting Feature Fusion & Mistake Detection engine...")
    sessions_col = Database.get_collection("sessions")
    session_doc = await sessions_col.find_one({"session_id": session_id})
    if not session_doc:
        logger.error(f"[{session_id}] Session not found for fusion analysis.")
        return False

    speech_analysis = session_doc.get("speech_analysis")
    visual_analysis = session_doc.get("visual_analysis")
    confidence_analysis = session_doc.get("confidence_analysis")

    try:
        # Look up the previous completed session's focus goal so the report can
        # show progress against it — scoped to this session's person profile.
        previous_focus_goal = await get_previous_focus_goal(
            sessions_col, session_id, profile_id=session_doc.get("profile_id")
        )

        # CPU-bound (scoring, and now T5 rewrite inference): MUST run off the
        # event loop or every concurrent request (status polling, video
        # streaming) freezes for the duration of fusion.
        fusion_result = await asyncio.to_thread(
            generate_fusion_report_sync,
            speech_analysis, visual_analysis, confidence_analysis,
            previous_focus_goal=previous_focus_goal,
            include_rewrites=False,
        )
        fusion_dict = fusion_result.model_dump(mode="json")

        await sessions_col.update_one(
            {"session_id": session_id},
            {
                "$set": {
                    "fusion_report": fusion_dict,
                    "status": SessionStatus.FUSION_COMPLETE,
                    "error_reason": None,
                    "progress_stage": "done",
                    "rewrites_pending": speech_analysis is not None,
                },
                "$unset": {"speech_progress": "", "visual_progress": ""}
            }
        )

        logger.info(
            f"[{session_id}] Feature Fusion complete and stored in MongoDB.\n"
            f"  -> SmartSpeak Index: {fusion_result.smartspeak_index}/100 ({fusion_result.grade})\n"
            f"  -> Verbal Score: {fusion_result.verbal_score}/100\n"
            f"  -> Non-Verbal Score: {fusion_result.non_verbal_score}/100\n"
            f"  -> ML Confidence Score: {fusion_result.ml_confidence_score}/100\n"
            f"  -> Total Mistakes Detected: {len(fusion_result.mistakes)}"
        )
        if speech_analysis is not None:
            await generate_rewrites_task(session_id)  # never raises
        return True

    except Exception as exc:
        logger.exception(f"[{session_id}] Feature Fusion failed: {exc}")
        await sessions_col.update_one(
            {"session_id": session_id},
            {
                "$set": {
                    "status": SessionStatus.FAILED,
                    "error_reason": f"Feature Fusion failed: {str(exc)}"
                }
            }
        )
        return False
