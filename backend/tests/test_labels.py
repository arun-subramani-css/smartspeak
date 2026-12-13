"""Take ratings and calibration labels: storage, sampling across people, stats."""
import asyncio
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.db.database import Database
from app.main import app


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "STORAGE_DIR", str(tmp_path))
    monkeypatch.setattr(settings, "PREWARM_MODELS", False)
    monkeypatch.setattr(Database, "collections", {})
    monkeypatch.setattr(Database, "collection", None)
    monkeypatch.setattr(Database, "fallback_collection", None)
    with TestClient(app) as c:
        yield c


def add_session(sid, profile, frames=0, video_seconds=0.0):
    doc = {
        "session_id": sid, "profile_id": profile, "original_filename": f"{sid}.mp4",
        "upload_timestamp": datetime.now(timezone.utc), "file_size": 1, "content_type": "video/mp4",
        "status": "fusion_complete",
        "speech_analysis": {"words": [{"word": "hi", "start": 0.0, "end": video_seconds}]} if video_seconds else None,
    }
    asyncio.run(Database.get_collection("sessions").insert_one(doc))
    if frames:
        d = settings.processed_dir / sid / "frames"
        d.mkdir(parents=True)
        for i in range(1, frames + 1):
            (d / f"frame_{i:04d}.jpg").write_bytes(b"jpg")
    if video_seconds:
        settings.staging_dir.mkdir(parents=True, exist_ok=True)
        (settings.staging_dir / f"{sid}.mp4").write_bytes(b"video")


def test_self_rating_replaces_previous_and_observers_add(client):
    add_session("s1", "p1")
    assert client.post("/api/v1/sessions/s1/ratings", json={"felt_tension": 4}).status_code == 201
    client.post("/api/v1/sessions/s1/ratings", json={"felt_tension": 2, "felt_confidence": 4})
    client.post("/api/v1/sessions/s1/ratings", json={"felt_tension": 3, "rater": "observer", "rater_name": "Ben"})
    ratings = client.get("/api/v1/sessions/s1/ratings").json()["ratings"]
    assert [(r["rater"], r["felt_tension"]) for r in ratings] == [("self", 2), ("observer", 3)]


@pytest.mark.parametrize("body", [{}, {"felt_tension": 6}, {"felt_tension": 3, "rater": "coach"}])
def test_invalid_ratings_are_rejected(client, body):
    add_session("s1", "p1")
    assert client.post("/api/v1/sessions/s1/ratings", json=body).status_code in (400, 422)


def test_rating_unknown_session_is_404(client):
    assert client.post("/api/v1/sessions/nope/ratings", json={"felt_tension": 3}).status_code == 404


def test_posture_frames_are_spread_and_rotate_between_people(client):
    add_session("a1", "alice", frames=40)
    add_session("b1", "ben", frames=40)
    items = client.get("/api/v1/labeling/posture/next?count=6").json()["items"]
    assert [i["session_id"] for i in items] == ["a1", "b1", "a1", "b1", "a1", "b1"]
    alice_frames = [i["frame"] for i in items if i["session_id"] == "a1"]
    assert alice_frames == ["frame_0001.jpg", "frame_0005.jpg", "frame_0009.jpg"]  # every 4th of 40

    assert client.post("/api/v1/labeling/posture", json={"session_id": "a1", "frame": "frame_0001.jpg", "label": "good"}).status_code == 201
    again = client.get("/api/v1/labeling/posture/next?count=50").json()["items"]
    assert {"session_id": "a1", "frame": "frame_0001.jpg"} not in [{k: i[k] for k in ("session_id", "frame")} for i in again]
    assert len(again) == 19


def test_posture_label_validation(client):
    add_session("a1", "alice", frames=2)
    bad = [
        {"session_id": "a1", "frame": "../secret.jpg", "label": "good"},
        {"session_id": "a1", "frame": "frame_0001.jpg", "label": "great"},
    ]
    for body in bad:
        assert client.post("/api/v1/labeling/posture", json=body).status_code == 422
    missing = {"session_id": "a1", "frame": "frame_0099.jpg", "label": "good"}
    assert client.post("/api/v1/labeling/posture", json=missing).status_code == 404


def test_confidence_clips_and_stats(client):
    add_session("a1", "alice", video_seconds=65)
    add_session("b1", "ben", frames=3)  # no video: not offered for clips
    item = client.get("/api/v1/labeling/confidence/next").json()["item"]
    assert item["session_id"] == "a1" and item["end"] - item["start"] == 10
    assert item["video_url"] == "/api/v1/sessions/a1/video"

    client.post("/api/v1/labeling/confidence", json={**{k: item[k] for k in ("session_id", "start", "end")}, "label": "confident"})
    client.post("/api/v1/labeling/posture", json={"session_id": "b1", "frame": "frame_0002.jpg", "label": "poor"})
    client.post("/api/v1/labeling/posture", json={"session_id": "b1", "frame": "frame_0003.jpg", "label": "skip"})
    client.post("/api/v1/sessions/a1/ratings", json={"felt_tension": 2})

    stats = client.get("/api/v1/labeling/stats").json()
    assert stats["confidence_clips"]["items"] == 1
    assert stats["posture_frames"] == {"items": 1, "people": 1, "target": {"items": 500, "people": 15}}
    assert stats["rated_takes"]["items"] == 1
    nxt = client.get("/api/v1/labeling/confidence/next").json()["item"]
    assert nxt["start"] != item["start"]
