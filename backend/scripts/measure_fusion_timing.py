"""Diagnostic: per-stage timing of the fusion report generation path (A1).

Loads a real session document from the local store and times each stage of
generate_fusion_report_sync without modifying anything. Run:
    cd backend && python scripts/measure_fusion_timing.py [session_id]
"""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.delivery_dynamics import compute_delivery_dynamics
from app.services.fusion_engine import (
    correlate_speech_and_gestures,
    detect_mistakes,
    compute_composite_scores,
)
from app.services.improvement_plan import compute_improvement_plan, pick_focus_goal
from app.services.rewrite_engine import _get_rewrite_model, generate_rewrites


def main():
    store_path = Path(__file__).resolve().parents[1] / "data" / "sessions.json"
    with open(store_path, encoding="utf-8") as f:
        store = json.load(f)

    sid = sys.argv[1] if len(sys.argv) > 1 else None
    candidates = [
        (k, v) for k, v in store.items()
        if v.get("speech_analysis") and v.get("visual_analysis")
        and (sid is None or k == sid)
    ]
    if not candidates:
        print("No suitable session found", file=sys.stderr)
        return 1
    # default: latest complete session
    candidates.sort(key=lambda kv: kv[1].get("upload_timestamp", ""))
    session_id, doc = candidates[-1]
    speech = doc["speech_analysis"]
    visual = doc["visual_analysis"]
    conf = doc.get("confidence_analysis")

    print(f"session={session_id} words={len(speech.get('words') or [])} "
          f"fillers={speech.get('filler_word_count')} reps={len(speech.get('repetitions') or [])} "
          f"pauses={len(speech.get('long_pauses') or [])}")

    stages = []

    def timed(name, fn):
        t0 = time.perf_counter()
        out = fn()
        dt = time.perf_counter() - t0
        stages.append((name, dt))
        return out

    mistakes = timed("detect_mistakes", lambda: detect_mistakes(speech, visual))
    scores = timed("compute_composite_scores", lambda: compute_composite_scores(speech, visual, conf))
    corr = timed("correlate_speech_and_gestures", lambda: correlate_speech_and_gestures(speech, visual))
    plan = timed("compute_improvement_plan", lambda: compute_improvement_plan(speech, visual))
    dyn = timed("compute_delivery_dynamics", lambda: compute_delivery_dynamics(speech))

    t0 = time.perf_counter()
    model_pair = _get_rewrite_model()
    stages.append(("rewrite_model_load (once per process)", time.perf_counter() - t0))

    t0 = time.perf_counter()
    rewrites = generate_rewrites(speech, mistakes) if model_pair else []
    stages.append(("generate_rewrites (T5 inference)", time.perf_counter() - t0))

    print(f"qualifying mistakes: {sum(1 for m in mistakes if m.category in ('speech', 'compound'))}, rewrites={len(rewrites)}")
    print(f"index={scores['smartspeak_index']} grade={scores['grade']} plan_actions={len(plan)}")
    total = 0.0
    for name, dt in stages:
        total += dt
        print(f"  {name:45s} {dt*1000:9.1f} ms")
    print(f"  {'TOTAL':45s} {total*1000:9.1f} ms")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
