"""
Practice drills: short, single-skill exercises scored live.

Each drill runs on the live engine (app/services/live_analyzer.py): the same
transcript, filler detection, pace and eye-contact measures as a full report.
An evaluator turns the session state into progress for the drill's readout
and a 0-100 score with a pass rule. Evaluators are pure functions of the
words, eye-contact samples and elapsed time, so they are easy to test.
"""
import random
from typing import Any, Dict, List, Optional, Sequence, Tuple

DRILLS: Dict[str, Dict[str, Any]] = {
    "no_filler": {
        "id": "no_filler",
        "title": "No-filler minute",
        "duration": 60,
        "summary": "Talk for a minute about anything without a single um, uh or like.",
        "how": "Pick any topic. When you feel a filler coming, pause silently instead.",
        "pass_rule": "No fillers for the full 60 seconds, at a natural speaking pace.",
    },
    "pace_ladder": {
        "id": "pace_ladder",
        "title": "Pace ladder",
        "duration": 90,
        "stages": [130, 145, 160],
        "stage_seconds": 30,
        "tolerance": 12,
        "summary": "Hold three speeds for 30 seconds each: 130, 145, then 160 words per minute.",
        "how": "Keep talking on one topic; the readout shows your current pace against the target.",
        "pass_rule": "Each stage within 12 WPM of its target.",
    },
    "eye_hold": {
        "id": "eye_hold",
        "title": "Eye-contact hold",
        "duration": 45,
        "summary": "Keep your eyes on the camera while you talk for 45 seconds.",
        "how": "Speak to the lens as if it were one person. Glance away only briefly.",
        "pass_rule": "At least 80% eye contact, with one unbroken hold of 10 seconds or more.",
    },
    "impromptu": {
        "id": "impromptu",
        "title": "Impromptu answer",
        "duration": 90,
        "prep_seconds": 30,
        "summary": "Get a random question, take 30 seconds to think, then answer for 90 seconds.",
        "how": "Make one point, give one example, then close. You can ask for the full report afterwards.",
        "pass_rule": "Speak for at least 60 seconds with a live score of 70 or more.",
    },
}

QUESTIONS: List[Dict[str, str]] = [
    {"id": "q01", "category": "Personal", "text": "What is a skill you learned recently, and how did you learn it?"},
    {"id": "q02", "category": "Personal", "text": "Describe a place that changed the way you think."},
    {"id": "q03", "category": "Personal", "text": "What is the best advice you have ever ignored?"},
    {"id": "q04", "category": "Personal", "text": "Tell us about a time you changed your mind about something important."},
    {"id": "q05", "category": "Personal", "text": "What is a small habit that makes your day better?"},
    {"id": "q06", "category": "Personal", "text": "Who is someone you admire who is not famous, and why?"},
    {"id": "q07", "category": "Work", "text": "Explain what you do, or what you study, to a ten-year-old."},
    {"id": "q08", "category": "Work", "text": "Describe a mistake at work or school and what it taught you."},
    {"id": "q09", "category": "Work", "text": "What makes a meeting worth attending?"},
    {"id": "q10", "category": "Work", "text": "How would you convince a team to try a new tool?"},
    {"id": "q11", "category": "Work", "text": "Describe the best team you have been part of."},
    {"id": "q12", "category": "Work", "text": "What would you change first if you ran your school or company for a day?"},
    {"id": "q13", "category": "Interview", "text": "Tell me about yourself in under two minutes."},
    {"id": "q14", "category": "Interview", "text": "Why should we pick you for this role?"},
    {"id": "q15", "category": "Interview", "text": "Describe a time you handled a disagreement with a colleague."},
    {"id": "q16", "category": "Interview", "text": "What is a project you are proud of, and what was your part in it?"},
    {"id": "q17", "category": "Interview", "text": "Where do you want to be in three years?"},
    {"id": "q18", "category": "Interview", "text": "Tell me about a time you worked under pressure."},
    {"id": "q19", "category": "Opinion", "text": "Should schools teach public speaking as a core subject?"},
    {"id": "q20", "category": "Opinion", "text": "Is it better to be a specialist or a generalist?"},
    {"id": "q21", "category": "Opinion", "text": "Will remote work make teams stronger or weaker?"},
    {"id": "q22", "category": "Opinion", "text": "What technology do you wish had never been invented?"},
    {"id": "q23", "category": "Opinion", "text": "Is failure overrated as a teacher?"},
    {"id": "q24", "category": "Opinion", "text": "Should everyone learn to code?"},
    {"id": "q25", "category": "Explain", "text": "Explain how the internet gets a web page to your screen."},
    {"id": "q26", "category": "Explain", "text": "Explain your favourite sport or game to someone who has never seen it."},
    {"id": "q27", "category": "Explain", "text": "Explain why the sky is blue, as simply as you can."},
    {"id": "q28", "category": "Explain", "text": "Walk us through how to cook a dish you know well."},
    {"id": "q29", "category": "Explain", "text": "Explain a news story from this week and why it matters."},
    {"id": "q30", "category": "Explain", "text": "Teach us one useful phrase in a language you know."},
    {"id": "q31", "category": "Persuade", "text": "Convince us to read your favourite book."},
    {"id": "q32", "category": "Persuade", "text": "Pitch a new holiday that everyone should celebrate."},
    {"id": "q33", "category": "Persuade", "text": "Convince a skeptic to take a walk every day."},
    {"id": "q34", "category": "Persuade", "text": "Make the case for visiting your hometown."},
    {"id": "q35", "category": "Persuade", "text": "Persuade us that a boring object is actually fascinating."},
    {"id": "q36", "category": "Persuade", "text": "Convince your past self to start one habit earlier."},
    {"id": "q37", "category": "Story", "text": "Tell the story of your most memorable journey."},
    {"id": "q38", "category": "Story", "text": "Describe a moment you were proud of someone else."},
    {"id": "q39", "category": "Story", "text": "Tell us about a time something went wrong but turned out well."},
    {"id": "q40", "category": "Story", "text": "Describe the first time you spoke in front of a group."},
]


def random_question(exclude: Sequence[str] = (), rng: Optional[random.Random] = None) -> Dict[str, str]:
    pool = [q for q in QUESTIONS if q["id"] not in set(exclude)] or QUESTIONS
    return (rng or random).choice(pool)


def catalog() -> List[Dict[str, Any]]:
    return [dict(d) for d in DRILLS.values()]


def _clamp_score(x: float) -> int:
    return int(round(max(0.0, min(100.0, x))))


# ------------------------------------------------------------------ evaluators
def eval_no_filler(words: List[Dict[str, Any]], fillers: List[Dict[str, Any]], elapsed: float) -> Dict[str, Any]:
    d = DRILLS["no_filler"]["duration"]
    first = min((float(f["timestamp"]) for f in fillers), default=None)
    clean = min(d, first if first is not None else elapsed)
    done = elapsed >= d - 0.5
    enough_words = len(words) >= d * 0.6  # ~36 words a minute: actually talking
    return {
        "clean_seconds": round(clean, 1),
        "fillers": len(fillers),
        "filler_words": [{"word": f.get("word"), "timestamp": f.get("timestamp")} for f in fillers][:10],
        "words": len(words),
        "score": _clamp_score(100.0 * clean / d),
        "passed": done and not fillers and enough_words,
        "headline": f"{clean:.0f}s clean",
    }


def eval_pace_ladder(words: List[Dict[str, Any]], elapsed: float) -> Dict[str, Any]:
    spec = DRILLS["pace_ladder"]
    seconds, tol = spec["stage_seconds"], spec["tolerance"]
    stages = []
    for i, target in enumerate(spec["stages"]):
        start = i * seconds
        span = min(seconds, max(0.0, elapsed - start))
        n = sum(1 for w in words if start <= float(w["start"]) < start + seconds)
        wpm = round(n * 60.0 / span, 1) if span >= 5 else None
        score = None
        if wpm is not None:
            dev = abs(wpm - target)
            score = 100.0 if dev <= tol else max(0.0, 100.0 - 4.0 * (dev - tol))
        stages.append({
            "target": target, "wpm": wpm, "in_band": wpm is not None and abs(wpm - target) <= tol,
            "complete": elapsed >= start + seconds - 0.5, "score": None if score is None else round(score, 1),
        })
    current = min(len(stages) - 1, int(elapsed // seconds))
    scored = [s["score"] for s in stages if s["score"] is not None]
    all_done = all(s["complete"] for s in stages)
    return {
        "stages": stages,
        "current_stage": current,
        "target": stages[current]["target"],
        "current_wpm": stages[current]["wpm"],
        "score": _clamp_score(sum(scored) / len(stages)) if scored else 0,
        "passed": all_done and all(s["in_band"] for s in stages),
        "headline": f"Stage {current + 1}: aim for {stages[current]['target']} WPM",
    }


def eval_eye_hold(records: Sequence[Tuple[float, str]], elapsed: float, frame_step: float) -> Dict[str, Any]:
    d = DRILLS["eye_hold"]["duration"]
    records = sorted(records)
    total = len(records)
    looking = sum(1 for _, c in records if c == "eye_contact")
    pct = round(100.0 * looking / total, 1) if total else 0.0
    longest = current = 0.0
    run_start = prev = None
    for t, c in records:
        if c == "eye_contact" and prev is not None and run_start is not None and t - prev <= 3 * frame_step:
            current = t - run_start + frame_step
        elif c == "eye_contact":
            run_start, current = t, frame_step
        else:
            run_start, current = None, 0.0
        prev = t
        longest = max(longest, current)
    return {
        "eye_contact": pct,
        "longest_hold": round(longest, 1),
        "current_hold": round(current, 1),
        "score": _clamp_score(0.6 * pct + 40.0 * min(1.0, longest / 15.0)) if total else 0,
        "passed": elapsed >= d - 0.5 and pct >= 80 and longest >= 10,
        "headline": f"{current:.0f}s hold",
    }


def eval_impromptu(words: List[Dict[str, Any]], index: Optional[float], metrics: Dict[str, Any]) -> Dict[str, Any]:
    spoke = (float(words[-1]["end"]) - float(words[0]["start"])) if words else 0.0
    score = _clamp_score((index or 0.0) * min(1.0, spoke / 60.0))
    return {
        "spoke_seconds": round(spoke, 1),
        "live_index": index,
        "fillers": metrics.get("fillers", 0),
        "wpm": metrics.get("wpm"),
        "eye_contact": metrics.get("eye_contact"),
        "score": score,
        "passed": index is not None and index >= 70 and spoke >= 60,
        "headline": f"{spoke:.0f}s spoken",
    }


def evaluate(drill: Dict[str, Any], *, words, fillers, eye_records, elapsed, frame_step, index, metrics) -> Dict[str, Any]:
    drill_id = drill.get("id")
    spec = DRILLS[drill_id]
    if drill_id == "no_filler":
        body = eval_no_filler(words, fillers, elapsed)
    elif drill_id == "pace_ladder":
        body = eval_pace_ladder(words, elapsed)
    elif drill_id == "eye_hold":
        body = eval_eye_hold(eye_records, elapsed, frame_step)
    else:
        body = eval_impromptu(words, index, metrics)
    return {
        "id": drill_id,
        "title": spec["title"],
        "duration": spec["duration"],
        "elapsed": round(elapsed, 1),
        "remaining": round(max(0.0, spec["duration"] - elapsed), 1),
        "question": drill.get("question"),
        **body,
    }


def parse_drill(raw: Any) -> Optional[Dict[str, Any]]:
    """Validates the start message's drill field; None for a plain live take."""
    if not isinstance(raw, dict) or raw.get("id") not in DRILLS:
        return None
    out = {"id": raw["id"]}
    if raw["id"] == "impromptu" and isinstance(raw.get("question"), str):
        out["question"] = raw["question"][:300]
    return out


# ----------------------------------------------------------------- summary
def streak_days(local_dates: Sequence[str], today: str) -> int:
    """Consecutive days with at least one drill, ending today or yesterday."""
    from datetime import date, timedelta

    days = set()
    for d in local_dates:
        try:
            days.add(date.fromisoformat(d))
        except (TypeError, ValueError):
            continue
    try:
        cursor = date.fromisoformat(today)
    except (TypeError, ValueError):
        return 0
    if cursor not in days:
        cursor -= timedelta(days=1)
    count = 0
    while cursor in days:
        count += 1
        cursor -= timedelta(days=1)
    return count
