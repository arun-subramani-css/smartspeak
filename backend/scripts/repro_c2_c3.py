"""Diagnostic C2/C3: reproduction cases for repetition dedup and
pause-aware gesture-speech correlation. Run:
    cd backend && python scripts/repro_c2_c3.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.models.session import WordTimestamp
from app.services.speech_analyzer import detect_repetitions
from app.services.fusion_engine import correlate_speech_and_gestures, detect_mistakes


def c2():
    # One actual repetition of "the cat" (words 0-1 repeated as words 3-4),
    # plus an overlapping phrase "cat sat" (words 1-2 repeated as 4-5).
    words = []
    text = ["the", "cat", "sat", "on", "the", "cat", "sat", "today"]
    t = 0.0
    for w in text:
        words.append(WordTimestamp(word=w, start=t, end=t + 0.3))
        t += 0.5
    reps = detect_repetitions(words)
    print("C2 — words:", text)
    for r in reps:
        print("   rep:", r.model_dump())
    print(f"   -> {len(reps)} repetition events for overlapping phrase windows\n")

    # Immediate triple word repetition: one actual event
    text2 = ["i", "i", "i", "agree"]
    words2, t = [], 0.0
    for w in text2:
        words2.append(WordTimestamp(word=w, start=t, end=t + 0.3))
        t += 0.5
    reps2 = detect_repetitions(words2)
    print("C2 — words:", text2, "->", [r.model_dump() for r in reps2])

    # Legit distinct repetitions must be kept: same phrase at two separate times
    text3 = ["so", "so", "i", "agree", "and", "so", "so", "i", "agree"]
    words3, t = [], 0.0
    for w in text3:
        words3.append(WordTimestamp(word=w, start=t, end=t + 0.3))
        t += 0.5
    reps3 = detect_repetitions(words3)
    print("C2 — words:", text3, "->")
    for r in reps3:
        print("   rep:", r.model_dump())


def c3():
    speech = {
        "filler_words": [{"word": "um", "timestamp": 10.0}],
        "long_pauses": [{"start_time": 9.0, "end_time": 13.0, "duration": 4.0}],
        "repetitions": [],
    }
    visual = {
        "gesture": {
            "gesture_active_ranges": [
                # entirely inside the pause
                {"start_time": 10.0, "end_time": 12.0, "duration": 2.0},
                # fully outside the pause, no fillers nearby
                {"start_time": 40.0, "end_time": 42.0, "duration": 2.0},
                # boundary: touches pause start
                {"start_time": 8.5, "end_time": 9.0, "duration": 0.5},
            ]
        }
    }
    insights = correlate_speech_and_gestures(speech, visual)
    print("\nC3 — gesture-speech correlation for a session with a 4s pause at 9-13s:")
    for i in insights:
        print(f"   @{i.timestamp}s events={i.events} :: {i.description}")


if __name__ == "__main__":
    c2()
    c3()
