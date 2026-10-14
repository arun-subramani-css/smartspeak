"""Diagnostic B2: controlled vad_filter=True vs False comparison.

Transcribes the same audio.wav twice with faster-whisper using identical
settings except vad_filter, then reports final word timestamp, word counts,
transcript length and wall time. Run:
    cd backend && python scripts/vad_comparison.py [session_id]
"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import settings
from app.services.speech_analyzer import _get_faster_model


def transcribe(model, audio: Path, vad: bool):
    t0 = time.perf_counter()
    segments, info = model.transcribe(
        str(audio),
        language="en",
        beam_size=settings.WHISPER_BEAM_SIZE,
        temperature=0.0,
        condition_on_previous_text=settings.WHISPER_CONDITION_ON_PREVIOUS_TEXT,
        word_timestamps=True,
        vad_filter=vad,
        vad_parameters={"min_silence_duration_ms": 500},
        initial_prompt="Transcribe speech accurately including natural pauses and filler words like um and uh.",
    )
    words = []
    text_parts = []
    seg_count = 0
    for seg in segments:
        seg_count += 1
        if (seg.text or "").strip():
            text_parts.append(seg.text.strip())
        for w in (seg.words or []):
            if (w.word or "").strip():
                words.append((w.word.strip(), float(w.start), float(w.end)))
    dt = time.perf_counter() - t0
    text = " ".join(text_parts)
    return {
        "words": words,
        "text": text,
        "time": dt,
        "segments": seg_count,
        "info_duration": float(getattr(info, "duration", 0.0) or 0.0),
    }


def main():
    data = Path(__file__).resolve().parents[1] / "data" / "processed"
    sid = sys.argv[1] if len(sys.argv) > 1 else "9f4ad661-9985-4eda-aeb2-a25534d5c31c"
    audio = data / sid / "audio.wav"
    if not audio.exists():
        print(f"missing {audio}")
        return 1

    import wave
    with wave.open(str(audio), "rb") as w:
        dur = w.getnframes() / w.getframerate()
    print(f"session={sid} audio_duration={dur:.2f}s model={settings.WHISPER_MODEL}")

    model = _get_faster_model(settings.WHISPER_MODEL)

    on = transcribe(model, audio, True)
    off = transcribe(model, audio, False)

    for name, r in (("vad_filter=True", on), ("vad_filter=False", off)):
        last_end = max((e for _, _, e in r["words"]), default=0.0)
        print(f"\n{name}:")
        print(f"  words={len(r['words'])} segments={r['segments']} text_chars={len(r['text'])} wall={r['time']:.1f}s")
        print(f"  last_word_end={last_end:.2f}s  (audio {dur:.2f}s, delta {last_end - dur:+.2f}s)")
        print(f"  text: {r['text'][:300]}")

    on_words = {w[0].lower().strip(".,!?") for w in on["words"]}
    off_words = {w[0].lower().strip(".,!?") for w in off["words"]}
    print("\nwords only in vad=False (dropped by VAD):", sorted(off_words - on_words)[:40])
    print("words only in vad=True:", sorted(on_words - off_words)[:40])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
