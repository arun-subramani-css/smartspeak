"""Regression tests for the public config endpoint and additive analysis
metadata (PHASE 3/4/5 of the UI-transparency work).

Covers:
- GET /api/v1/config returns the REAL settings values and leaks no secrets.
- SpeechAnalysisResult carries the long-pause threshold, WPM window geometry,
  filler vocabulary and whisper model actually used.
- VisualAnalysisResult carries the actual face/body sampling rates.
- Legacy stored documents (without the new fields) still parse with None.
"""
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.db.database import Database
from app.main import app
from app.models.session import SpeechAnalysisResult, VisualAnalysisResult


@pytest.fixture
def isolated_store(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "STORAGE_DIR", str(tmp_path))
    monkeypatch.setattr(Database, "collections", {})
    monkeypatch.setattr(Database, "collection", None)
    monkeypatch.setattr(Database, "fallback_collection", None)
    return tmp_path


@pytest.fixture
def client(isolated_store, monkeypatch):
    monkeypatch.setattr(settings, "PREWARM_MODELS", False)
    with TestClient(app) as c:
        yield c


def test_config_endpoint_returns_real_settings(client):
    res = client.get("/api/v1/config")
    assert res.status_code == 200
    data = res.json()
    # Values must mirror the live settings, not hardcoded UI copies.
    assert data["whisper_model"] == settings.WHISPER_MODEL
    assert data["long_pause_threshold_seconds"] == settings.LONG_PAUSE_THRESHOLD_SECONDS
    assert data["wpm_window_seconds"] == settings.WPM_WINDOW_SECONDS
    assert data["wpm_window_step_seconds"] == settings.WPM_WINDOW_STEP_SECONDS
    assert data["eye_contact_sampling_fps"] == settings.EYE_CONTACT_SAMPLING_FPS
    assert data["body_frame_sample_rate_fps"] == settings.FRAME_SAMPLE_RATE_FPS
    assert data["looking_away_min_duration_seconds"] == settings.LOOKING_AWAY_MIN_DURATION_SECONDS
    assert data["filler_vocabulary"] == settings.FILLER_WORDS
    assert data["retention_days"] == settings.RETENTION_DAYS


def test_config_endpoint_leaks_no_secrets(client):
    res = client.get("/api/v1/config")
    assert res.status_code == 200
    text = res.text
    # No storage paths, URIs or model directories in the public payload.
    assert "mongodb://" not in text
    assert str(settings.base_storage_path) not in text
    assert "MONGODB_URI" not in text


def test_speech_analysis_model_accepts_analysis_geometry():
    """New fields are recorded; a full model dump round-trips them."""
    result = SpeechAnalysisResult(
        transcript_text="hello world",
        wpm_data={"overall_wpm": 120.0, "total_words": 2,
                   "total_speaking_duration_seconds": 1.0, "windowed_wpm": []},
        analyzed_at="2026-10-01T00:00:00Z",
        long_pause_threshold_seconds=settings.LONG_PAUSE_THRESHOLD_SECONDS,
        wpm_window_seconds=settings.WPM_WINDOW_SECONDS,
        wpm_window_step_seconds=settings.WPM_WINDOW_STEP_SECONDS,
        filler_vocabulary=list(settings.FILLER_WORDS),
        whisper_model=settings.WHISPER_MODEL,
    )
    dumped = result.model_dump()
    assert dumped["long_pause_threshold_seconds"] == settings.LONG_PAUSE_THRESHOLD_SECONDS
    assert dumped["wpm_window_seconds"] == settings.WPM_WINDOW_SECONDS
    assert dumped["filler_vocabulary"] == settings.FILLER_WORDS
    assert dumped["whisper_model"] == settings.WHISPER_MODEL


def test_speech_analysis_legacy_document_still_parses():
    """Stored documents from before this change read the new fields as None."""
    legacy = SpeechAnalysisResult(
        transcript_text="old session",
        wpm_data={"overall_wpm": 100.0, "total_words": 2,
                   "total_speaking_duration_seconds": 1.0, "windowed_wpm": []},
        analyzed_at="2025-01-01T00:00:00Z",
    )
    assert legacy.long_pause_threshold_seconds is None
    assert legacy.wpm_window_seconds is None
    assert legacy.whisper_model is None
    assert legacy.filler_vocabulary == []


def test_visual_analysis_sampling_rates_recorded():
    result = VisualAnalysisResult(
        eye_contact={"eye_contact_percentage": 80.0, "looking_away_count": 1,
                      "looking_down_count": 0},
        posture={"posture_score": 90.0, "total_frames_analyzed": 10,
                  "good_posture_count": 9},
        gesture={"gesture_frequency_count": 5, "active_hand_percentage": 40.0,
                  "gesture_usage_classification": "average"},
        head_movement={"head_movement_score": 88.0},
        analyzed_at="2026-10-01T00:00:00Z",
        face_sampling_fps=settings.EYE_CONTACT_SAMPLING_FPS,
        body_sampling_fps=settings.FRAME_SAMPLE_RATE_FPS,
    )
    dumped = result.model_dump()
    assert dumped["face_sampling_fps"] == settings.EYE_CONTACT_SAMPLING_FPS
    assert dumped["body_sampling_fps"] == settings.FRAME_SAMPLE_RATE_FPS


def test_visual_analysis_legacy_document_still_parses():
    legacy = VisualAnalysisResult(
        eye_contact={"eye_contact_percentage": 80.0, "looking_away_count": 1,
                      "looking_down_count": 0},
        posture={"posture_score": 90.0, "total_frames_analyzed": 10,
                  "good_posture_count": 9},
        gesture={"gesture_frequency_count": 5, "active_hand_percentage": 40.0,
                  "gesture_usage_classification": "average"},
        head_movement={"head_movement_score": None},
        analyzed_at="2025-01-01T00:00:00Z",
    )
    assert legacy.face_sampling_fps is None
    assert legacy.body_sampling_fps is None
