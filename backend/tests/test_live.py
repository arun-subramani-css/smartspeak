"""Live practice analysis: snapshot maths, chunk handling and the WebSocket protocol."""
import base64

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.models.session import WordTimestamp
from app.routers import live as live_router
from app.services.fusion_engine import compute_composite_scores
from app.services.live_analyzer import LiveSession, _merge_ranges


def fake_transcriber(script):
    """Returns the next chunk's words from `script` (times relative to the chunk)."""
    chunks = list(script)

    def transcribe(_audio, _prompt):
        return chunks.pop(0) if chunks else []
    return transcribe


def blank_jpeg(w=320, h=240):
    ok, buf = cv2.imencode(".jpg", np.full((h, w, 3), 30, dtype=np.uint8))
    assert ok
    return buf.tobytes()


def silence(seconds):
    return np.zeros(int(16000 * seconds), dtype="<i2").tobytes()


def test_audio_chunks_are_offset_and_overlaps_dropped():
    s = LiveSession(transcriber=fake_transcriber([
        [("Hello", 0.2, 0.6, 0.9), ("everyone", 0.7, 1.3, 0.9)],
        # second chunk starts at 3.0; its first word repeats the tail of chunk 1
        [("everyone", -1.8, -1.6, 0.5), ("um", 0.4, 0.6, 0.8), ("today", 0.9, 1.4, 0.9)],
    ]))
    s.process_audio(silence(3), 0.0)
    s.process_audio(silence(3), 3.0)
    assert [w.word for w in s.words] == ["Hello", "everyone", "um", "today"]
    assert s.words[2].start == pytest.approx(3.4)
    assert s.elapsed == pytest.approx(6.0)


def test_tiny_audio_chunks_are_ignored():
    calls = []
    s = LiveSession(transcriber=lambda a, p: calls.append(1) or [])
    s.process_audio(silence(0.1), 0.0)
    assert calls == []


def _seed(session):
    words = []
    t = 0.5
    for i, w in enumerate("so um today I want to show you how we work um basically".split()):
        words.append(WordTimestamp(word=w, start=round(t, 2), end=round(t + 0.3, 2), probability=0.9))
        t += 0.4 if i != 5 else 3.0  # one long pause after "to"
    session.words = words
    # 30 s of head pose: mostly facing the camera, a 3 s look-down from t=10
    session.head_pose = [(i * 0.25, -20.0 if 10 <= i * 0.25 < 13 else 0.0, 0.0, 0.0) for i in range(120)]
    session.posture = [(i * 0.25, "good" if i % 10 else "poor") for i in range(120)]
    session.body_frames = 120
    session.hand_frames = 40
    session.frames_seen = 120
    session.elapsed = 30.0


def test_snapshot_matches_the_offline_scorer():
    s = LiveSession(transcriber=fake_transcriber([]))
    _seed(s)
    speech, visual = s.build_analyses()
    snap = s.snapshot()

    expected = compute_composite_scores(speech, visual, None)
    assert snap["smartspeak_index"] == expected["smartspeak_index"]
    assert snap["grade"] == expected["grade"]
    assert snap["metrics"]["fillers"] == speech["filler_word_count"] >= 1
    assert snap["metrics"]["long_pauses"] == 1
    assert snap["metrics"]["gestures"] == "average"  # 40 / 120 hands active
    away = visual["eye_contact"]["looking_away_ranges"]
    assert len(away) == 1 and away[0]["category"] == "looking_down"
    assert away[0]["start_time"] == pytest.approx(10.0)
    assert any(m["category"] == "visual" for m in snap["mistakes"])


def test_nudges_reflect_only_the_last_few_seconds():
    s = LiveSession(transcriber=fake_transcriber([]))
    _seed(s)
    s.head_pose += [(30 + i * 0.25, -25.0, 0.0, 0.0) for i in range(12)]
    s.elapsed = 33.0
    keys = {n["key"] for n in s.snapshot()["nudges"]}
    assert "eye" in keys
    assert "posture" not in keys  # only 1 in 10 posture samples was poor


def test_empty_session_snapshot_is_safe():
    snap = LiveSession(transcriber=fake_transcriber([])).snapshot()
    assert snap["smartspeak_index"] is None and snap["mistakes"] == [] and snap["metrics"] == {}


def test_frames_without_a_person_are_counted_but_not_scored():
    s = LiveSession(transcriber=fake_transcriber([]))
    s.process_frame(blank_jpeg(), 0.25)
    s.process_frame(b"not a jpeg", 0.5)
    assert s.frames_seen == 1
    assert s.head_pose == [] and s.posture == []


def test_merge_ranges_keeps_only_long_enough_runs():
    samples = [(i * 0.5, "away" if 2 <= i <= 7 else "ok") for i in range(12)]
    ranges = _merge_ranges(samples, lambda c: c == "away", 2.0, 0.5)
    assert ranges == [{"start_time": 1.0, "end_time": 4.0, "duration": 3.0, "category": "away"}]


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "STORAGE_DIR", str(tmp_path))
    monkeypatch.setattr(settings, "PREWARM_MODELS", False)
    script = [[("Hello", 0.1, 0.5, 0.9), ("um", 0.7, 0.9, 0.9), ("everyone", 1.0, 1.6, 0.9)]]
    monkeypatch.setattr(live_router, "session_factory", lambda: LiveSession(transcriber=fake_transcriber(script)))
    from app.main import app
    with TestClient(app) as c:
        yield c


def test_websocket_protocol_start_stream_stop(client):
    b64 = lambda raw: base64.b64encode(raw).decode()
    with client.websocket_connect("/api/v1/live/ws") as ws:
        ws.send_json({"type": "frame", "t": 0, "data": b64(blank_jpeg())})
        assert ws.receive_json()["type"] == "error"  # must start first

        ws.send_json({"type": "start"})
        assert ws.receive_json()["type"] == "ready"
        ws.send_json({"type": "frame", "t": 0.25, "data": b64(blank_jpeg())})
        ws.send_json({"type": "frame", "t": 0.5, "data": "%%%not-base64"})
        ws.send_json({"type": "audio", "t0": 0.0, "data": b64(silence(2))})
        ws.send_json({"type": "stop"})

        final = None
        while final is None:
            msg = ws.receive_json()
            if msg["type"] == "final":
                final = msg
    assert [w["word"] for w in final["transcript_tail"]] == ["Hello", "um", "everyone"]
    assert final["metrics"]["fillers"] >= 1
    assert final["smartspeak_index"] is not None


def test_hallucination_loops_are_collapsed_and_rates_capped():
    from app.services.live_analyzer import sanitize_chunk_words
    loop = [("you.", 0.1 * i, 0.1 * i + 0.05, 0.4) for i in range(120)]
    assert len(sanitize_chunk_words(loop, 3.0)) == 2
    stutter = [("I", 0.1, 0.2, 0.9), ("I", 0.3, 0.4, 0.9), ("think", 0.5, 0.8, 0.9)]
    assert [w[0] for w in sanitize_chunk_words(stutter, 3.0)] == ["I", "I", "think"]
    fast = [(f"w{i}", 0.01 * i, 0.01 * i + 0.01, 0.9) for i in range(40)]
    assert len(sanitize_chunk_words(fast, 3.0)) == 18
    dots = [(".", 0.01 * i, 0.01 * i + 0.01, 0.2) for i in range(200)] + [("then", 2.0, 2.3, 0.9)]
    assert [w[0] for w in sanitize_chunk_words(dots, 3.0)] == ["then"]


def test_a_looping_chunk_does_not_inflate_the_word_count():
    looping = [("you.", 0.02 * i, 0.02 * i + 0.01, 0.3) for i in range(116)]
    s = LiveSession(transcriber=fake_transcriber([[("Hello", 0.1, 0.4, 0.9)], looping]))
    s.process_audio(silence(3), 0.0)
    s.process_audio(silence(3), 3.0)
    assert [w.word for w in s.words] == ["Hello", "you.", "you."]


def test_context_prompt_is_dropped_after_a_looping_chunk():
    prompts = []
    chunks = [[("Hello", 0.1, 0.4, 0.9)], [("you.", 0.02 * i, 0.02 * i + 0.01, 0.3) for i in range(50)], [("ok", 0.1, 0.3, 0.9)], []]

    def transcriber(_audio, prompt):
        prompts.append(prompt)
        return chunks.pop(0)
    s = LiveSession(transcriber=transcriber)
    for i in range(4):
        s.process_audio(silence(3), 3.0 * i)
    assert "Hello" in prompts[1]          # normal: context carried
    assert "you." not in prompts[2]       # after the loop: context reset
    assert "ok" in prompts[3]             # and restored once clean
