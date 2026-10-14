"""Retention regression tests.

The retention contract (change from the original behavior): sessions older
than RETENTION_DAYS lose their MEDIA (staging video, extracted audio, frames)
but the session document — metrics, transcript, fusion report, profile link,
timestamps — is preserved so history, reports, compare and progress trends
keep working. Cleanup is idempotent and only ever touches the expired
session's own files.
"""
import asyncio
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from app.config import settings
from app.db.database import Database
from app.services.retention import cleanup_expired_sessions


@pytest.fixture
def store(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "STORAGE_DIR", str(tmp_path))
    monkeypatch.setattr(Database, "collections", {})
    monkeypatch.setattr(Database, "collection", None)
    monkeypatch.setattr(Database, "fallback_collection", None)
    return tmp_path


def _mk_media(session_id: str) -> None:
    """Create the on-disk media a processed session owns."""
    staging = settings.staging_dir / f"{session_id}.mp4"
    staging.write_bytes(b"fake-video-bytes")
    frames_dir = settings.processed_dir / session_id / "frames"
    frames_dir.mkdir(parents=True, exist_ok=True)
    (settings.processed_dir / session_id / "audio.wav").write_bytes(b"RIFF")
    (frames_dir / "frame_001.jpg").write_bytes(b"\xff\xd8")


def _seed(session_id: str, age_days: int, profile_id: str = "prof-1") -> dict:
    _mk_media(session_id)
    return {
        "session_id": session_id,
        "original_filename": f"{session_id}.mp4",
        "upload_timestamp": datetime.now(timezone.utc) - timedelta(days=age_days),
        "file_size": 16,
        "content_type": "video/mp4",
        "status": "fusion_complete",
        "profile_id": profile_id,
        "audio_path": f"processed/{session_id}/audio.wav",
        "file_path": str(settings.staging_dir / f"{session_id}.mp4"),
        "frame_count": 1,
        "media_deleted": False,
        "speech_analysis": {
            "transcript_text": "kept forever",
            "words": [],
            "filler_words": [],
            "filler_word_count": 0,
            "wpm_data": {"overall_wpm": 140.0, "total_words": 10, "total_speaking_duration_seconds": 5.0},
            "long_pauses": [],
            "repetitions": [],
            "analyzed_at": datetime.now(timezone.utc).isoformat(),
        },
        "fusion_report": {
            "mistakes": [],
            "smartspeak_index": 77.5,
            "grade": "Polished",
            "verbal_score": 80.0,
            "non_verbal_score": 78.0,
            "ml_confidence_score": 72.0,
            "focus_goal": "wpm",
            "analyzed_at": datetime.now(timezone.utc).isoformat(),
        },
    }


@pytest.mark.asyncio
async def test_cleanup_deletes_media_but_preserves_record(store):
    col = Database.get_collection("sessions")
    old = _seed("old-session", age_days=40)
    await col.insert_one(old)

    before = await col.count_documents({})
    cleaned = await cleanup_expired_sessions()
    assert cleaned == 1

    # Media gone.
    assert not (settings.staging_dir / "old-session.mp4").exists()
    assert not (settings.processed_dir / "old-session").exists()

    # Record + analytics preserved.
    after = await col.count_documents({})
    assert after == before, "cleanup must not delete session documents"

    kept = await col.find_one({"session_id": "old-session"})
    assert kept is not None
    assert kept["media_deleted"] is True
    assert kept["audio_path"] is None
    assert kept["file_path"] is None
    assert kept["speech_analysis"]["transcript_text"] == "kept forever"
    assert kept["fusion_report"]["smartspeak_index"] == 77.5
    assert kept["fusion_report"]["grade"] == "Polished"
    assert kept["profile_id"] == "prof-1"
    assert kept["upload_timestamp"] is not None
    assert kept["frame_count"] == 1, "frame_count is a report statistic, not media"


@pytest.mark.asyncio
async def test_cleanup_leaves_fresh_sessions_and_unrelated_files_alone(store):
    col = Database.get_collection("sessions")
    await col.insert_one(_seed("old-a", age_days=40, profile_id="p-old"))
    await col.insert_one(_seed("fresh-b", age_days=5, profile_id="p-fresh"))
    unrelated = settings.staging_dir / "someone-elses-recording.mp4"
    unrelated.write_bytes(b"unrelated")

    cleaned = await cleanup_expired_sessions()
    assert cleaned == 1

    # Fresh session untouched.
    fresh = await col.find_one({"session_id": "fresh-b"})
    assert fresh.get("media_deleted") in (None, False)
    assert fresh["audio_path"] == "processed/fresh-b/audio.wav"
    assert (settings.staging_dir / "fresh-b.mp4").exists()
    assert (settings.processed_dir / "fresh-b").exists()

    # Unrelated staging file (not owned by the expired session) untouched.
    assert unrelated.exists()


@pytest.mark.asyncio
async def test_cleanup_is_idempotent_with_missing_files(store):
    col = Database.get_collection("sessions")
    await col.insert_one(_seed("old-c", age_days=90))

    assert await cleanup_expired_sessions() == 1

    # Second run: already flagged + files gone -> nothing to do, record alive.
    assert await cleanup_expired_sessions() == 0
    kept = await col.find_one({"session_id": "old-c"})
    assert kept is not None
    assert kept["media_deleted"] is True
    assert kept["fusion_report"]["smartspeak_index"] == 77.5


@pytest.mark.asyncio
async def test_cleanup_survives_pre_deleted_files(store):
    """A session whose media was removed manually still gets flagged safely."""
    col = Database.get_collection("sessions")
    doc = _seed("old-d", age_days=45)
    # Simulate files already gone (but not flagged).
    (settings.staging_dir / "old-d.mp4").unlink()
    import shutil
    shutil.rmtree(settings.processed_dir / "old-d")
    await col.insert_one(doc)

    cleaned = await cleanup_expired_sessions()
    assert cleaned == 1
    kept = await col.find_one({"session_id": "old-d"})
    assert kept["media_deleted"] is True
