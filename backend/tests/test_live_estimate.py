"""Live estimate: parsing, storage with the upload, and the status response."""

import json

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.db.database import Database
from app.main import app
from app.services.live_estimate import MAX_RAW_CHARS, parse_live_estimate

_MP4_HEADER = b"\x00\x00\x00\x1cftypisom\x00\x00\x00\x00isomiso2avc1mp41" + b"\x00" * 200

_SNAPSHOT = {
    "type": "final",
    "smartspeak_index": 71.46,
    "grade": "Polished",
    "verbal_score": 80,
    "non_verbal_score": 62.2,
    "elapsed": 63.4,
    "metrics": {"wpm": 142.3, "fillers": 4, "eye_contact": 77.7, "posture": 90, "gestures": "moderate"},
    "transcript_tail": [{"word": "hello", "start": 0.4}],
    "mistakes": [{"kind": "filler"}],
}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "STORAGE_DIR", str(tmp_path))
    monkeypatch.setattr(Database, "collections", {})
    monkeypatch.setattr(Database, "collection", None)
    monkeypatch.setattr(Database, "fallback_collection", None)
    monkeypatch.setattr(settings, "PREWARM_MODELS", False)
    monkeypatch.setattr("app.services.ingest.process_video_session", lambda session_id: None)
    with TestClient(app) as c:
        yield c


def test_parse_keeps_only_compared_fields():
    est = parse_live_estimate(json.dumps(_SNAPSHOT))
    assert est == {
        "smartspeak_index": 71.5,
        "verbal_score": 80.0,
        "non_verbal_score": 62.2,
        "elapsed": 63.4,
        "grade": "Polished",
        "metrics": {"wpm": 142.3, "fillers": 4.0, "eye_contact": 77.7, "posture": 90.0},
    }


@pytest.mark.parametrize("raw", [
    None,
    "",
    "not json",
    "[1, 2]",
    json.dumps({"grade": "Polished"}),           # no index, nothing to compare
    json.dumps({"smartspeak_index": "71"}),      # strings are not numbers
    json.dumps({"smartspeak_index": True}),
    "x" * (MAX_RAW_CHARS + 1),
])
def test_parse_rejects_unusable_values(raw):
    assert parse_live_estimate(raw) is None


def test_parse_clamps_and_drops_bad_fields():
    est = parse_live_estimate(json.dumps({
        "smartspeak_index": 140,
        "verbal_score": -5,
        "grade": "<script>",
        "metrics": {"wpm": 9999, "eye_contact": None, "posture": "good"},
    }))
    assert est == {"smartspeak_index": 100.0, "verbal_score": 0.0, "metrics": {"wpm": 600.0}}


def test_parse_drops_non_finite_numbers():
    est = parse_live_estimate('{"smartspeak_index": 50, "verbal_score": NaN, "elapsed": Infinity}')
    assert est == {"smartspeak_index": 50.0}


def test_upload_stores_estimate_and_status_returns_it(client):
    resp = client.post(
        "/api/v1/upload",
        data={"live_estimate": json.dumps(_SNAPSHOT)},
        files={"video": ("live-take.mp4", _MP4_HEADER, "video/mp4")},
    )
    assert resp.status_code == 201, resp.text
    sid = resp.json()["session_id"]

    status = client.get(f"/api/v1/sessions/{sid}/status").json()
    assert status["live_estimate"]["smartspeak_index"] == 71.5
    assert status["live_estimate"]["metrics"]["fillers"] == 4.0
    assert "transcript_tail" not in status["live_estimate"]


def test_upload_with_bad_estimate_still_succeeds(client):
    resp = client.post(
        "/api/v1/upload",
        data={"live_estimate": "{broken"},
        files={"video": ("clip.mp4", _MP4_HEADER, "video/mp4")},
    )
    assert resp.status_code == 201
    status = client.get(f"/api/v1/sessions/{resp.json()['session_id']}/status").json()
    assert status["live_estimate"] is None


def test_regular_upload_has_no_estimate(client):
    resp = client.post("/api/v1/upload", files={"video": ("clip.mp4", _MP4_HEADER, "video/mp4")})
    sid = resp.json()["session_id"]
    assert client.get(f"/api/v1/sessions/{sid}/status").json()["live_estimate"] is None
