from datetime import datetime, timedelta, timezone
import logging
import os
import shutil
from pathlib import Path
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from app.config import settings
from app.db.mongodb import MongoDB

logger = logging.getLogger(__name__)

scheduler = AsyncIOScheduler()


async def cleanup_expired_sessions() -> int:
    """
    Finds sessions older than RETENTION_DAYS (default 30 days) and deletes
    their MEDIA ONLY (staging video, extracted audio, frame images):

    - The session document is preserved, including metrics, transcript,
      speech/visual analysis, fusion report, profile link and timestamps, so
      history, reports, compare and progress trends keep working (the privacy
      commitment covers media; long-term progress data must survive).
    - Media references (audio_path / file_path) are cleared and
      media_deleted=True is set so the UI can hide unavailable media.
    - Idempotent: sessions already flagged are skipped; missing files and
      repeated runs are safe. Only this session's own staging glob and
      processed directory are touched — never another session's files.
    """
    logger.info("Running scheduled data retention cleanup...")
    try:
        sessions_col = MongoDB.get_collection("sessions")
        cutoff_date = datetime.now(timezone.utc) - timedelta(days=settings.RETENTION_DAYS)

        # Query expired session records
        expired_cursor = sessions_col.find({"upload_timestamp": {"$lt": cutoff_date}})
        expired_sessions = await expired_cursor.to_list(length=1000)

        cleaned_count = 0
        for session in expired_sessions:
            session_id = session.get("session_id")
            if not session_id:
                continue
            if session.get("media_deleted"):
                continue  # already cleaned on a previous run (idempotent)

            logger.info(f"Purging media for expired session {session_id} uploaded at {session.get('upload_timestamp')}")

            # Delete staging video files
            for staging_file in settings.staging_dir.glob(f"{session_id}.*"):
                try:
                    if staging_file.is_file():
                        staging_file.unlink()
                except Exception as e:
                    logger.error(f"Failed to delete staging file {staging_file}: {e}")

            # Delete processed folder (/processed/{session_id})
            processed_session_dir = settings.processed_dir / session_id
            if processed_session_dir.exists() and processed_session_dir.is_dir():
                try:
                    shutil.rmtree(processed_session_dir)
                except Exception as e:
                    logger.error(f"Failed to delete processed folder {processed_session_dir}: {e}")

            # Keep the record: metrics/report/history are long-term data; only
            # drop the media references and mark the media as gone.
            await sessions_col.update_one(
                {"session_id": session_id},
                {
                    "$set": {
                        "media_deleted": True,
                        "audio_path": None,
                        "file_path": None,
                    }
                },
            )
            cleaned_count += 1

        logger.info(f"Retention cleanup finished. Cleaned media for {cleaned_count} expired session(s) (records preserved).")
        return cleaned_count

    except Exception as exc:
        logger.error(f"Error during retention cleanup: {exc}")
        return 0


def start_retention_scheduler():
    """Start APScheduler background job for automatic periodic retention cleanup."""
    if not scheduler.running:
        scheduler.add_job(
            cleanup_expired_sessions,
            "interval",
            hours=settings.CLEANUP_INTERVAL_HOURS,
            id="retention_cleanup_job",
            replace_existing=True
        )
        scheduler.start()
        logger.info(f"Retention scheduler started (runs every {settings.CLEANUP_INTERVAL_HOURS} hours).")


def stop_retention_scheduler():
    """Stop APScheduler background job."""
    if scheduler.running:
        scheduler.shutdown(wait=False)
        logger.info("Retention scheduler stopped.")
