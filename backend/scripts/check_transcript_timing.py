"""Diagnostic B1: compare final transcript word timestamp vs audio duration.

For every stored session with an extracted audio.wav and word timestamps,
prints audio duration, final word end, and the delta. Run:
    cd backend && python scripts/check_transcript_timing.py
"""
import json
import sys
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

DATA = Path(__file__).resolve().parents[1] / "data"
PROCESSED = DATA / "processed"


def audio_duration(path: Path) -> float:
    with wave.open(str(path), "rb") as w:
        return w.getnframes() / float(w.getframerate())


def main():
    store = json.loads((DATA / "sessions.json").read_text(encoding="utf-8"))
    rows = []
    for sid, doc in store.items():
        speech = doc.get("speech_analysis")
        if not speech:
            continue
        words = speech.get("words") or []
        if not words:
            continue
        wav = PROCESSED / sid / "audio.wav"
        if not wav.exists():
            continue
        try:
            dur = audio_duration(wav)
        except Exception as exc:
            print(f"{sid}: cannot read wav: {exc}")
            continue
        last_end = max(float(w.get("end", 0.0)) for w in words)
        last_start = max(float(w.get("start", 0.0)) for w in words)
        first_start = min(float(w.get("start", 0.0)) for w in words)
        rows.append((sid, dur, first_start, last_start, last_end, len(words)))

    rows.sort(key=lambda r: r[1])
    print(f"{'session':38s} {'audio_s':>8s} {'first_w':>8s} {'last_w_s':>8s} {'last_w_e':>8s} {'delta_s':>8s} {'words':>5s}")
    over = 0
    for sid, dur, fs, ls, le, n in rows:
        delta = le - dur
        flag = "  <-- OVER" if delta > 0.05 else ""
        if delta > 0.05:
            over += 1
        print(f"{sid:38s} {dur:8.2f} {fs:8.2f} {ls:8.2f} {le:8.2f} {delta:8.2f} {n:5d}{flag}")
    print(f"\n{over}/{len(rows)} sessions have final word end beyond audio duration by >50ms")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
