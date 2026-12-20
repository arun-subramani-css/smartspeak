"""How confident a speaker comes across: one score from four parts.

Eyes, voice, words and body are each scored 0-100 from measurements the report
already has, then combined with fixed weights. A measurement that could not be
taken is left out and the remaining weights are rescaled; with fewer than
MIN_PARTS parts there is no score at all.

This is an ESTIMATE: the weights are coaching judgement and have not been
checked against how confident real audiences rate real speakers. It is shown
beside the SmartSpeak Index and never changes it (the index already counts
most of these measurements).

The trained body-language model gets a small share on purpose: it was trained
on few speakers and gives near-zero scores to some upright, steady ones.
"""
from typing import Any, Dict, List, Optional

MIN_PARTS = 3
MIN_FACE_SAMPLES = 8
LEVELS = [("confident", 85.0), ("mostly_confident", 60.0), ("unsure", 0.0)]
HELPED_MIN = 80.0
LOWERED_MAX = 70.0
# Too unreliable on new speakers to be given as a reason or as advice.
NEVER_A_REASON = {"body_language"}

PART_WEIGHTS = {"eyes": 0.30, "voice": 0.25, "words": 0.25, "body": 0.20}
PART_LABELS = {"eyes": "Eyes", "voice": "Voice", "words": "Words", "body": "Body"}

# What to do about the measure that cost the most; `drill` is an id from drills.py.
ADVICE = {
    "eye_contact": ("Keep your eyes on the camera until you finish each sentence.", "eye_hold"),
    "head_steadiness": ("Plant your head: move it to make a point, then bring it back to still.", "eye_hold"),
    "calm_voice": ("Take four slow breaths before you start, and begin at a low, comfortable pitch.", None),
    "pace": ("Hold a steady 130 to 160 words per minute, and pause between points.", "pace_ladder"),
    "fillers": ("Replace each um or uh with a short silence.", "no_filler"),
    "fluency": ("Finish the thought before you start the next one, so you don't restart phrases or stall.", "impromptu"),
    "posture": ("Stand or sit tall with level shoulders before you say the first word.", None),
}


def _num(value: Any) -> Optional[float]:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value)


def _ramp(value: Optional[float], low: float, high: float) -> Optional[float]:
    """0 at `low`, 100 at `high`, straight line between."""
    if value is None:
        return None
    return min(100.0, max(0.0, 100.0 * (value - low) / (high - low)))


def _measures(
    speech: Optional[Dict[str, Any]],
    visual: Optional[Dict[str, Any]],
    scores: Dict[str, Any],
) -> List[Dict[str, Any]]:
    """Every measure with its 0-100 score (None when it could not be taken)."""
    breakdown = scores.get("score_breakdown") or {}
    out: List[Dict[str, Any]] = []

    def add(part, key, label, share, score, value, unit=""):
        out.append({"part": part, "key": key, "label": label, "share": share, "score": score,
                    "value": value, "unit": unit})

    visual = visual or {}
    head = visual.get("head_movement") or {}
    faces = head.get("landmark_frame_count")
    # Reports without a face count predate it; trust their percentage.
    face_seen = bool(visual) and (faces is None or int(faces) >= MIN_FACE_SAMPLES)
    eye = _num((visual.get("eye_contact") or {}).get("eye_contact_percentage")) if face_seen else None
    steady = _num(head.get("head_movement_score"))
    add("eyes", "eye_contact", "Eye contact", 0.75, _ramp(eye, 20, 80), eye, "%")
    add("eyes", "head_steadiness", "Head steadiness", 0.25, _ramp(steady, 50, 95), steady, "%")

    speech = speech or {}
    wpm_data = speech.get("wpm_data") or {}
    spoke = int(wpm_data.get("total_words") or 0) > 0
    tension = _num((speech.get("vocal_stress") or {}).get("vocal_tension_score"))
    wpm = _num(wpm_data.get("overall_wpm")) if spoke else None
    subs = (breakdown.get("verbal") or {}).get("sub_scores") or []
    verbal = {row["key"]: _num(row.get("score")) for row in subs} if spoke else {}
    add("voice", "calm_voice", "Voice tension", 0.6, None if tension is None else _ramp(tension, 70, 10),
        tension, "/100")
    add("voice", "pace", "Pace", 0.4, verbal.get("wpm"), wpm, " WPM")
    fillers = _num(speech.get("filler_word_count")) if spoke else None
    stumbles = float(len(speech.get("long_pauses") or []) + len(speech.get("repetitions") or [])) if spoke else None
    add("words", "fillers", "Filler words", 0.5, verbal.get("filler"), fillers)
    add("words", "fluency", "Long pauses and repeats", 0.5, verbal.get("pause"), stumbles)

    posture = visual.get("posture") or {}
    posture_score = _num(posture.get("posture_score")) if int(posture.get("total_frames_analyzed") or 0) else None
    # scores["ml_confidence_score"] is 0.0 when the model was left out (hands out
    # of view), so ask the breakdown whether it really counted.
    model = breakdown.get("confidence") or {}
    body_model = _num(model.get("value")) if model.get("included") else None
    add("body", "posture", "Posture", 0.7, _ramp(posture_score, 20, 90), posture_score, "%")
    add("body", "body_language", "Body-language model", 0.3, body_model, body_model, "/100")
    return out


def compute_confidence_report(
    speech_analysis: Optional[Dict[str, Any]],
    visual_analysis: Optional[Dict[str, Any]],
    scores: Dict[str, Any],
) -> Dict[str, Any]:
    """Fusion-report block; empty when too little could be measured."""
    measures = _measures(speech_analysis, visual_analysis, scores)
    parts: List[Dict[str, Any]] = []
    missing: List[str] = []
    for key, weight in PART_WEIGHTS.items():
        own = [m for m in measures if m["part"] == key]
        taken = [m for m in own if m["score"] is not None]
        missing += [m["label"] for m in own if m["score"] is None]
        if not taken:
            continue
        share = sum(m["share"] for m in taken)
        parts.append({
            "key": key,
            "label": PART_LABELS[key],
            "weight": weight,
            "score": sum(m["share"] * m["score"] for m in taken) / share,
            "_taken": [(m, m["share"] / share) for m in taken],
        })
    if len(parts) < MIN_PARTS:
        return {}

    total = sum(p["weight"] for p in parts)
    score = sum(p["weight"] * p["score"] for p in parts) / total

    flat: List[Dict[str, Any]] = []
    for p in parts:
        p["weight"] = round(p["weight"] / total, 4)
        p["measures"] = []
        for m, share in p.pop("_taken"):
            weight = p["weight"] * share
            row = {
                "key": m["key"], "label": m["label"], "score": round(m["score"], 1),
                "value": round(m["value"], 1) if m["value"] is not None else None, "unit": m["unit"],
                "weight": round(weight, 4), "points_lost": round(weight * (100.0 - m["score"]), 1),
            }
            p["measures"].append(row)
            flat.append(row)
        p["score"] = round(p["score"], 1)

    lowered = sorted((m for m in flat if m["score"] < LOWERED_MAX and m["key"] not in NEVER_A_REASON), key=lambda m: -m["points_lost"])[:3]
    helped = sorted((m for m in flat if m["score"] >= HELPED_MIN and m["key"] not in NEVER_A_REASON), key=lambda m: -m["weight"] * m["score"])[:3]
    next_step = None
    if lowered:
        text, drill = ADVICE[lowered[0]["key"]]
        next_step = {"measure": lowered[0]["key"], "text": text, "drill_id": drill}

    score = round(score, 1)
    return {
        "score": score,
        "level": next(name for name, floor in LEVELS if score >= floor),
        "levels": dict(LEVELS),
        "estimate": True,
        "included_in_index": False,
        "parts": parts,
        "helped": [m["key"] for m in helped],
        "lowered": [m["key"] for m in lowered],
        "next_step": next_step,
        "not_measured": missing,
        "formula": "score = sum(part weight x part score); parts that could not be measured are left out",
    }
