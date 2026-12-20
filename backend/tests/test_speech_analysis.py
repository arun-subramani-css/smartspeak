from datetime import datetime, timezone
from pathlib import Path
import pytest
from unittest.mock import AsyncMock, MagicMock, patch

from app.config import settings
from app.db.mongodb import MongoDB
from app.models.session import SessionStatus, WordTimestamp
from app.services.speech_analyzer import (
    calculate_wpm_data,
    classify_filler_context,
    detect_filler_words,
    detect_long_pauses,
    detect_repetitions,
    process_speech_analysis_session,
)


class MockMongoDBCollection:
    def __init__(self):
        self.docs = {}

    async def insert_one(self, doc):
        self.docs[doc["session_id"]] = doc.copy()
        return MagicMock(inserted_id=doc["session_id"])

    async def find_one(self, query):
        session_id = query.get("session_id")
        if not session_id or session_id not in self.docs:
            return None
        doc = self.docs[session_id]

        for key, val in query.items():
            if key == "session_id":
                continue
            if isinstance(val, dict) and "$ne" in val:
                target_ne = val["$ne"]
                if doc.get(key) == target_ne:
                    return None
            elif doc.get(key) != val:
                return None

        return doc.copy()

    async def update_one(self, query, update):
        matched_doc = await self.find_one(query)
        if not matched_doc:
            return MagicMock(modified_count=0)

        session_id = matched_doc["session_id"]
        if "$set" in update:
            self.docs[session_id].update(update["$set"])
        return MagicMock(modified_count=1)

    async def delete_one(self, query):
        session_id = query.get("session_id")
        if session_id in self.docs:
            del self.docs[session_id]
        return MagicMock(deleted_count=1)

    def create_index(self, *args, **kwargs):
        pass


@pytest.fixture(autouse=True)
def mock_mongodb(monkeypatch):
    mock_col = MockMongoDBCollection()
    monkeypatch.setattr("app.db.database.Database.get_collection", lambda name="sessions": mock_col)
    monkeypatch.setattr(MongoDB, "get_collection", lambda name="sessions": mock_col)
    async def mock_connect():
        pass
    monkeypatch.setattr("app.db.database.Database.connect", mock_connect)
    return mock_col


def test_classify_filler_context_always_fillers():
    assert classify_filler_context("um", "INTJ") is True
    assert classify_filler_context("Um,", "NOUN") is True
    assert classify_filler_context("uh", "VERB") is True


def test_classify_filler_context_like_verb_vs_filler():
    # "I like your project" -> "like" as VERB -> Should NOT be flagged as filler
    assert classify_filler_context("like", "VERB", "I like your project") is False

    # "it was, like, really good" -> "like" set off by commas / discourse marker -> SHOULD be flagged as filler
    assert classify_filler_context("like", "INTJ", "it was, like, really good") is True
    assert classify_filler_context("like", "ADV", "it was, like, really good") is True


def test_detect_contextual_like_filler_in_sentences():
    # Sentence 1: "I like your project" -> 0 fillers
    sentence_verb = [
        WordTimestamp(word="I", start=0.0, end=0.3),
        WordTimestamp(word="like", start=0.4, end=0.7),
        WordTimestamp(word="your", start=0.8, end=1.0),
        WordTimestamp(word="project", start=1.1, end=1.5),
    ]
    fillers_verb, count_verb = detect_filler_words(sentence_verb)
    assert count_verb == 0

    # Sentence 2: "it was, like, really good" -> 1 filler ("like")
    sentence_filler = [
        WordTimestamp(word="it", start=0.0, end=0.2),
        WordTimestamp(word="was,", start=0.3, end=0.5),
        WordTimestamp(word="like,", start=0.6, end=0.9),
        WordTimestamp(word="really", start=1.0, end=1.3),
        WordTimestamp(word="good", start=1.4, end=1.7),
    ]
    fillers_filler, count_filler = detect_filler_words(sentence_filler)
    assert count_filler == 1
    assert fillers_filler[0].word == "like"
    assert fillers_filler[0].timestamp == 0.6


def test_detect_long_pauses_threshold_2_seconds():
    words = [
        WordTimestamp(word="First", start=0.0, end=1.0),
        # Gap of 2.2 seconds (1.0 to 3.2) -> Exceeds 2.0s threshold!
        WordTimestamp(word="Second", start=3.2, end=4.0),
        # Gap of 1.0 second (4.0 to 5.0) -> Does not exceed 2.0s
        WordTimestamp(word="Third", start=5.0, end=6.0),
    ]
    pauses = detect_long_pauses(words, threshold=2.0)

    assert len(pauses) == 1
    assert pauses[0].start_time == 1.0
    assert pauses[0].end_time == 3.2
    assert pauses[0].duration == 2.2


def test_detect_repetitions():
    words = [
        WordTimestamp(word="the", start=0.0, end=0.3),
        WordTimestamp(word="the", start=0.4, end=0.7),
        WordTimestamp(word="project", start=0.8, end=1.2),
        WordTimestamp(word="I", start=2.0, end=2.2),
        WordTimestamp(word="think", start=2.3, end=2.5),
        WordTimestamp(word="I", start=3.0, end=3.2),
        WordTimestamp(word="think", start=3.3, end=3.5),
    ]
    reps = detect_repetitions(words)

    phrases = [r.phrase for r in reps]
    assert "the" in phrases
    assert "i think" in phrases


def test_silent_audio_handling():
    words = []
    fillers, count = detect_filler_words(words)
    wpm_data = calculate_wpm_data(words)
    pauses = detect_long_pauses(words)
    reps = detect_repetitions(words)

    assert count == 0
    assert wpm_data.overall_wpm == 0.0
    assert len(pauses) == 0
    assert len(reps) == 0


@pytest.mark.asyncio
async def test_speech_analysis_overwrite_on_rerun(mock_mongodb, monkeypatch):
    session_id = "test-rerun-overwrite-session"
    audio_file = settings.processed_dir / session_id / "audio.wav"
    audio_file.parent.mkdir(parents=True, exist_ok=True)
    audio_file.write_bytes(b"RIFF\x24\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x80\x3e\x00\x00\x00\x7d\x00\x00\x02\x00\x10\x00data\x00\x00\x00\x00")

    initial_doc = {
        "session_id": session_id,
        "original_filename": "speech.mp4",
        "upload_timestamp": datetime.now(timezone.utc),
        "file_size": 1000,
        "content_type": "video/mp4",
        "status": SessionStatus.PROCESSED,
        "audio_path": f"processed/{session_id}/audio.wav",
        "speech_analysis": {
            "transcript_text": "Old transcript version 1",
            "words": [],
            "filler_words": [],
            "filler_word_count": 0,
            "wpm_data": {"overall_wpm": 100.0, "total_words": 5, "total_speaking_duration_seconds": 3.0, "windowed_wpm": []},
            "long_pauses": [],
            "repetitions": [],
            "analyzed_at": datetime.now(timezone.utc).isoformat()
        }
    }
    await mock_mongodb.insert_one(initial_doc)

    mock_words = [
        WordTimestamp(word="New", start=0.0, end=0.4),
        WordTimestamp(word="transcript", start=0.5, end=1.0),
        WordTimestamp(word="version", start=1.1, end=1.5),
        WordTimestamp(word="two", start=1.6, end=2.0)
    ]
    monkeypatch.setattr(
        "app.services.speech_analyzer.transcribe_audio_sync",
        lambda audio_path, model_name, progress_cb=None: ("New transcript version two", mock_words)
    )

    success = await process_speech_analysis_session(session_id)
    assert success is True

    updated_doc = await mock_mongodb.find_one({"session_id": session_id})
    assert updated_doc["status"] == SessionStatus.SPEECH_ANALYSIS_COMPLETE
    assert updated_doc["speech_analysis"]["transcript_text"] == "New transcript version two"
    assert len(updated_doc["speech_analysis"]["words"]) == 4

    if audio_file.exists():
        audio_file.unlink()


# --------------------------------------------------------------------------- #
# Repetition deduplication across overlapping detection windows (C2 fix)
# --------------------------------------------------------------------------- #

def _words(tokens, start=0.0, step=0.5):
    out = []
    t = start
    for tok in tokens:
        out.append(WordTimestamp(word=tok, start=round(t, 2), end=round(t + 0.3, 2)))
        t += step
    return out


def test_detect_long_pauses_threshold_boundaries():
    """A gap of exactly the threshold counts as a long pause; just under does not."""
    exact = [
        WordTimestamp(word="one", start=0.0, end=1.0),
        WordTimestamp(word="two", start=3.0, end=3.4),   # gap exactly 2.0s
    ]
    just_under = [
        WordTimestamp(word="one", start=0.0, end=1.0),
        WordTimestamp(word="two", start=2.99, end=3.4),  # gap 1.99s
    ]
    assert len(detect_long_pauses(exact, threshold=2.0)) == 1
    assert len(detect_long_pauses(just_under, threshold=2.0)) == 0

    # Pauses never extend past the transcript: boundaries come from real word times.
    pauses = detect_long_pauses(exact, threshold=2.0)
    assert pauses[0].start_time == 1.0
    assert pauses[0].end_time == 3.0


def test_detect_repetitions_overlapping_windows_single_event():
    """One underlying repetition must yield exactly one event, not one per
    overlapping phrase window ("the cat" + "cat sat" + "the cat sat")."""
    words = _words(["the", "cat", "sat", "um", "the", "cat", "sat", "today"])
    reps = detect_repetitions(words)

    assert len(reps) == 1, f"expected 1 deduplicated event, got {[r.phrase for r in reps]}"
    assert reps[0].phrase == "the cat sat"
    assert reps[0].count == 2
    assert reps[0].timestamp == 0.0


def test_detect_repetitions_keeps_distinct_repetitions():
    """Dedup must not swallow genuinely separate repetitions (disjoint spans)."""
    words = _words(["so", "so", "i", "agree", "and", "so", "so", "i", "agree"])
    reps = detect_repetitions(words)

    phrases = [r.phrase for r in reps]
    assert phrases.count("so") == 2, "the two separate 'so so' runs are distinct events"
    assert len(reps) == 2, "'i agree' comes back after other words, so it is not a stumble"
    # Chronological order preserved.
    assert [r.timestamp for r in reps] == sorted(r.timestamp for r in reps)


def test_detect_repetitions_longest_phrase_wins_when_overlapping():
    words = _words(["in", "my", "opinion", "uh", "in", "my", "opinion", "today"])
    reps = detect_repetitions(words)
    # 'in my opinion' (len 3) is the informative event; 'my opinion'/'opinion i'
    # windows overlapping the same occurrences must not stack.
    assert len(reps) == 1
    assert reps[0].phrase == "in my opinion"


# --------------------------------------------------------------------------- #
# VAD configuration regression (B2 fix: speech_pad_ms keeps speech)
# --------------------------------------------------------------------------- #

def test_faster_whisper_vad_config_keeps_speech(monkeypatch, tmp_path):
    """Production transcription config: VAD on (hallucination protection) but
    with 2s speech padding so detected speech is never clipped — the padding
    that the documented A/B comparison showed restores full word coverage."""
    import types
    from app.services import speech_analyzer as sa

    captured = {}

    class _StubModel:
        def transcribe(self, path, **kwargs):
            captured.update(kwargs)
            return [], types.SimpleNamespace(duration=5.0)

    monkeypatch.setattr(sa, "_get_faster_model", lambda name: _StubModel())
    audio = tmp_path / "audio.wav"
    audio.write_bytes(b"RIFF")

    text, words_out = sa._transcribe_with_faster_whisper(audio, "small")

    assert captured["vad_filter"] is True
    assert captured["vad_parameters"]["speech_pad_ms"] == 2000
    assert captured["vad_parameters"]["min_silence_duration_ms"] == 500
    assert text == ""
    assert words_out == []


# --------------------------------------------------------------------------- #
# Repetition run collapsing and cyclic rotation deduplication (Part B1)
# --------------------------------------------------------------------------- #

def test_detect_repetitions_collapses_27x_hallucination_to_single_event():
    phrase = ["i", "am", "the", "rune", "chita"]
    words = _words(phrase * 27, start=0.0, step=0.3)
    reps = detect_repetitions(words)

    assert len(reps) == 1
    assert reps[0].phrase == "i am the rune chita"
    assert reps[0].count == 27
    assert reps[0].timestamp == words[0].start
    assert reps[0].end == words[-1].end


def test_detect_repetitions_rotations_not_duplicated():
    # Consecutive repetitions with cyclic rotations (e.g. "a b c" repeated)
    words = _words(["a", "b", "c"] * 4, start=0.0, step=0.5)
    reps = detect_repetitions(words)

    assert len(reps) == 1
    assert reps[0].phrase == "a b c"
    assert reps[0].count == 4

    # Also test non-identical alternating rotations do not create separate events
    words_rot = _words(["a", "b", "c", "a", "b", "c", "b", "c", "a", "b", "c", "a"], start=0.0, step=0.5)
    reps_rot = detect_repetitions(words_rot)
    assert len(reps_rot) == 1


def test_detect_repetitions_keeps_real_2x_repeat():
    words = _words(["thank", "you", "thank", "you"], start=0.0, step=0.5)
    reps = detect_repetitions(words)

    assert len(reps) == 1
    assert reps[0].phrase == "thank you"
    assert reps[0].count == 2
    assert reps[0].timestamp == words[0].start
    assert reps[0].end == words[3].end


@pytest.mark.parametrize("sentence", [
    "a paper written without any motivation without any effort",
    "things that interest you things that inspire you",
    "why do i have to do this why do i have to put in the time",
    "we use machine learning and deep learning",
    "motivation is the underlying factor and this is the key",
    "it was very very good",
    "i know that that works",
])
def test_ordinary_speech_is_not_a_repetition(sentence):
    assert detect_repetitions(_words(sentence.split())) == []


@pytest.mark.parametrize("sentence, phrase, count", [
    ("we help the people the people in need", "the people", 2),
    ("we help the people um uh the people in need", "the people", 2),
    ("i i went home", "i", 2),
    ("it was very very very good", "very", 3),
    ("i am a professor at the university of america and i am a professor at the university of america and more",
     "i am a professor at the university of america and", 2),
])
def test_stumbles_are_repetitions(sentence, phrase, count):
    reps = detect_repetitions(_words(sentence.split()))
    assert [(r.phrase, r.count) for r in reps] == [(phrase, count)]


def test_hesitations_are_fillers_not_repetitions():
    assert detect_repetitions(_words(["um", "um", "uh", "uh", "hello"])) == []


def test_transcription_loops_collapse_to_one_copy():
    from app.services.speech_analyzer import collapse_transcription_loops

    looped = _words(["hello"] + ["my", "strength", "is", "to"] * 55 + ["help", "people"])
    assert [w.word for w in collapse_transcription_loops(looped)] == \
        ["hello", "my", "strength", "is", "to", "help", "people"]
    assert len(collapse_transcription_loops(_words(["uh"] * 222 + ["so"]))) == 2


def test_human_repeats_are_not_loops():
    from app.services.speech_analyzer import collapse_transcription_loops

    for tokens in (["me"] * 5 + ["first"], ["please", "don't", "call", "on", "me"] * 3, ["i", "i", "went"]):
        assert len(collapse_transcription_loops(_words(tokens))) == len(tokens)


def test_transcribe_rebuilds_text_after_a_loop(monkeypatch, tmp_path):
    from app.services import speech_analyzer as sa

    monkeypatch.setattr(sa, "_run_transcription", lambda *a, **k: ("raw", _words(["so"] + ["you", "know"] * 9 + ["yes"])))
    text, words = sa.transcribe_audio_sync(tmp_path / "a.wav", "base")
    assert text == "so you know yes"
    assert len(words) == 4
