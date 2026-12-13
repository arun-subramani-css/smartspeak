"""Profile summary + scoreboard tests (Parts 2 & 3).

Covers:
- summary values (count, latest, best, last-3 average, change vs previous),
  key-metric chips with compare_service verdicts, focus goal + met flag,
  media-deleted sessions still counted, unknown profile -> 404,
  per-profile scoping (no stale/cross data between profiles).
- scoreboard: ranking + tie-break (avg last-3 -> session count -> name),
  minimum eligible sessions, Unassigned excluded, deleted profiles
  disappearing, unreliable sessions excluded (both rule conditions),
  aggregates-only rows (no session-level access), pre-fix marking.
"""
import asyncio
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.db.database import Database
from app.main import app
from app.services import profile_service


# --------------------------------------------------------------------------- #
# Fixtures (same isolation pattern as test_profiles.py)
# --------------------------------------------------------------------------- #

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


BASE_TS = datetime(2026, 9, 20, 12, 0, tzinfo=timezone.utc)


def _session(
    session_id, profile_id, upload_ts, index, *,
    goal="wpm", prev_goal_marker=None,
    conf=90.0, fb=1, nd=0, frames=60, landmark=True,
    wpm=142.0, fillers=2, pauses=1, reps=1,
    eye=72.0, posture=88.0, gesture=64.0, head=85.0, confidence=76.0,
    media_deleted=False,
):
    """A completed session document shaped like the real pipeline output."""
    eye_contact = {
        "eye_contact_percentage": eye,
        "average_detection_confidence": conf,
        "fallback_frame_count": fb,
        "no_detection_frame_count": nd,
    }
    if conf is None:
        # Face detection never succeeded: counters/percent may be absent.
        eye_contact = {
            "average_detection_confidence": None,
            "fallback_frame_count": None,
            "no_detection_frame_count": None,
        }
    visual = {
        "eye_contact": eye_contact,
        "posture": {"posture_score": posture, "total_frames_analyzed": frames},
        "gesture": {"active_hand_percentage": gesture, "session_duration_seconds": 60.0},
        "head_movement": {
            "head_movement_score": head,
            **({"landmark_frame_count": 40} if landmark else {}),
        },
    }
    doc = {
        "session_id": session_id,
        "original_filename": f"{session_id}.mp4",
        "upload_timestamp": upload_ts,
        "file_size": 1024,
        "content_type": "video/mp4",
        "status": "fusion_complete",
        "profile_id": profile_id,
        "speech_analysis": {
            "transcript_text": "hello world",
            "filler_word_count": fillers,
            "filler_words": [{"word": "um"}] * fillers,
            "repetitions": [{"phrase": "x", "count": 2}] * reps,
            "long_pauses": [{"start": 1.0, "duration": 4.0}] * pauses,
            "wpm_data": {
                "overall_wpm": wpm,
                "total_words": 100,
                "total_speaking_duration_seconds": 60.0,
            },
        },
        "visual_analysis": visual,
        "fusion_report": {
            "smartspeak_index": index,
            "grade": "Polished",
            "focus_goal": goal,
            "ml_confidence_score": confidence,
        },
    }
    if media_deleted:
        doc["media_deleted"] = True
    return doc


def _insert(doc):
    asyncio.run(Database.get_collection("sessions").insert_one(doc))


def _create(client, name):
    return client.post("/api/v1/profiles", json={"name": name}).json()


def _chip(summary, metric):
    return next(c for c in summary["metrics"] if c["metric"] == metric)


# --------------------------------------------------------------------------- #
# Profile summary endpoint
# --------------------------------------------------------------------------- #

def test_summary_values_last3_average_and_change(client):
    prof = _create(client, "Alice")
    pid = prof["profile_id"]
    _insert(_session("s1", pid, BASE_TS, 60.0, goal="fillers", fillers=5, wpm=110.0, confidence=70.0))
    _insert(_session("s2", pid, BASE_TS + timedelta(hours=1), 70.0, goal="fillers", fillers=5, wpm=110.0, confidence=70.0))
    _insert(_session("s3", pid, BASE_TS + timedelta(hours=2), 82.0, goal="posture", fillers=1, wpm=142.0, confidence=76.0))

    resp = client.get(f"/api/v1/profiles/{pid}/summary")
    assert resp.status_code == 200
    s = resp.json()

    assert s["name"] == "Alice"
    assert s["session_count"] == 3
    assert s["latest_index"] == 82.0
    assert s["best_index"] == 82.0
    assert s["last3_average"] == pytest.approx(70.7, abs=0.05)  # (60+70+82)/3
    assert s["change_vs_previous"] == 12.0
    assert s["latest"]["session_id"] == "s3"
    assert s["previous"]["session_id"] == "s2"

    # Key-metric chips reuse compare_service semantics (band-aware wpm).
    wpm_chip = _chip(s, "wpm")
    assert wpm_chip["previous"] == 110.0
    assert wpm_chip["latest"] == 142.0
    assert wpm_chip["direction"] == "improved"  # 142 is inside the ideal band
    conf_chip = _chip(s, "confidence")
    assert conf_chip["delta"] == 6.0
    assert conf_chip["direction"] == "improved"

    # Current focus goal = latest session's goal; met = previous goal achieved.
    assert s["focus_goal"] == "posture"
    assert s["focus_goal_progress"]["goal_metric"] == "fillers"
    assert s["focus_goal_met"] is True  # fillers 5 -> 1 (lower is better)


def test_summary_average_window_is_last_three_of_more(client):
    prof = _create(client, "Window")
    pid = prof["profile_id"]
    for i, idx in enumerate([50.0, 60.0, 70.0, 80.0]):
        _insert(_session(f"w{i}", pid, BASE_TS + timedelta(hours=i), idx))

    s = client.get(f"/api/v1/profiles/{pid}/summary").json()
    assert s["session_count"] == 4
    assert s["last3_average"] == pytest.approx(70.0)  # (60+70+80)/3
    assert s["best_index"] == 80.0
    assert s["latest_index"] == 80.0
    assert s["change_vs_previous"] == 10.0


def test_summary_single_session_is_baseline(client):
    prof = _create(client, "Solo")
    pid = prof["profile_id"]
    _insert(_session("solo-1", pid, BASE_TS, 66.0))

    s = client.get(f"/api/v1/profiles/{pid}/summary").json()
    assert s["session_count"] == 1
    assert s["latest_index"] == 66.0
    assert s["last3_average"] == 66.0
    assert s["previous"] is None
    assert s["change_vs_previous"] is None
    assert s["focus_goal_met"] is None
    # Chips with no previous side are unavailable but still carry the latest.
    assert _chip(s, "eye_contact")["direction"] == "unavailable"
    assert _chip(s, "eye_contact")["latest"] == 72.0


def test_summary_counts_sessions_whose_media_was_deleted(client):
    prof = _create(client, "Kept")
    pid = prof["profile_id"]
    _insert(_session("k1", pid, BASE_TS, 55.0, media_deleted=True))
    _insert(_session("k2", pid, BASE_TS + timedelta(hours=1), 75.0))

    s = client.get(f"/api/v1/profiles/{pid}/summary").json()
    assert s["session_count"] == 2, "analytics survive media deletion"
    assert s["best_index"] == 75.0
    assert s["change_vs_previous"] == 20.0


def test_summary_unknown_profile_is_404(client):
    assert client.get("/api/v1/profiles/no-such-profile/summary").status_code == 404


def test_summary_switching_profiles_shows_no_stale_data(client):
    alice = _create(client, "AliceS")
    bob = _create(client, "BobS")
    _insert(_session("a1", alice["profile_id"], BASE_TS, 90.0))
    _insert(_session("b1", bob["profile_id"], BASE_TS, 40.0))
    _insert(_session("b2", bob["profile_id"], BASE_TS + timedelta(hours=1), 45.0))

    first = client.get(f"/api/v1/profiles/{alice['profile_id']}/summary").json()
    assert first["session_count"] == 1
    assert first["latest_index"] == 90.0

    second = client.get(f"/api/v1/profiles/{bob['profile_id']}/summary").json()
    assert second["session_count"] == 2
    assert second["latest_index"] == 45.0
    assert second["name"] == "BobS"

    # Re-requesting the first profile returns its own data again — nothing
    # leaked between calls and nothing cached from Bob.
    again = client.get(f"/api/v1/profiles/{alice['profile_id']}/summary").json()
    assert again["latest_index"] == 90.0
    assert again["latest"]["session_id"] == "a1"


# --------------------------------------------------------------------------- #
# Scoreboard endpoint
# --------------------------------------------------------------------------- #

def _scoreboard(client):
    resp = client.get("/api/v1/scoreboard")
    assert resp.status_code == 200
    return resp.json()


def test_scoreboard_ranking_and_tiebreak(client):
    ben = _create(client, "Ben")
    zoe = _create(client, "Zoe")
    amy = _create(client, "Amy")

    # All three average 75.0 over their last-3 window:
    # Ben has 3 eligible sessions -> first; Amy before Zoe by name.
    for i, idx in enumerate([75.0, 75.0, 75.0]):
        _insert(_session(f"ben{i}", ben["profile_id"], BASE_TS + timedelta(hours=i), idx))
    for i, idx in enumerate([70.0, 80.0]):
        _insert(_session(f"zoe{i}", zoe["profile_id"], BASE_TS + timedelta(hours=i), idx))
        _insert(_session(f"amy{i}", amy["profile_id"], BASE_TS + timedelta(hours=i), idx))

    board = _scoreboard(client)
    names = [r["name"] for r in board["rows"]]
    assert names == ["Ben", "Amy", "Zoe"]
    assert [r["rank"] for r in board["rows"]] == [1, 2, 3]

    ben_row = board["rows"][0]
    assert ben_row["last3_average"] == 75.0
    assert ben_row["sessions_counted"] == 3
    assert ben_row["latest"] == 75.0
    assert ben_row["best"] == 75.0
    assert ben_row["change_vs_previous"] == 0.0

    zoe_row = board["rows"][2]
    assert zoe_row["last3_average"] == 75.0
    assert zoe_row["sessions_counted"] == 2
    assert zoe_row["change_vs_previous"] == 10.0


def test_scoreboard_requires_one_eligible_session(client):
    solo = _create(client, "Solo2")
    _insert(_session("solo2-1", solo["profile_id"], BASE_TS, 88.0))
    # A second session that is unreliable -> still only one eligible,
    # which is enough to rank (minimum is 1).
    _insert(_session("solo2-2", solo["profile_id"], BASE_TS + timedelta(hours=1), 99.0, conf=None))

    board = _scoreboard(client)
    assert [r["name"] for r in board["rows"]] == ["Solo2"]
    assert board["rows"][0]["sessions_counted"] == 1
    assert board["min_sessions"] == 1

    # A profile whose only session is unreliable has zero eligible
    # sessions and stays unranked.
    none_left = _create(client, "NoneLeft")
    _insert(_session("nl-1", none_left["profile_id"], BASE_TS, 70.0, conf=None))
    board = _scoreboard(client)
    assert "NoneLeft" not in [r["name"] for r in board["rows"]]
    assert board["profiles_below_minimum"] >= 1


def test_scoreboard_excludes_unassigned(client):
    unassigned = asyncio.run(profile_service.get_or_create_unassigned())
    for i, idx in enumerate([60.0, 70.0, 80.0]):
        _insert(_session(f"un{i}", unassigned["profile_id"], BASE_TS + timedelta(hours=i), idx))

    board = _scoreboard(client)
    assert all(r["name"].casefold() != "unassigned" for r in board["rows"])


def test_scoreboard_excludes_unreliable_sessions(client):
    det = _create(client, "NoDetect")
    _insert(_session("nd0", det["profile_id"], BASE_TS, 80.0))
    _insert(_session("nd1", det["profile_id"], BASE_TS + timedelta(hours=1), 60.0))
    _insert(_session("nd2", det["profile_id"], BASE_TS + timedelta(hours=2), 99.0, conf=None))

    fb = _create(client, "HighFallback")
    _insert(_session("hf0", fb["profile_id"], BASE_TS, 70.0))
    _insert(_session("hf1", fb["profile_id"], BASE_TS + timedelta(hours=1), 50.0))
    # 500 bad frames in 60 analyzed frame-seconds -> 8.3/s >> 2.0 limit.
    _insert(_session("hf2", fb["profile_id"], BASE_TS + timedelta(hours=2), 10.0, fb=500))

    legacy = _create(client, "NoVisual")
    _insert(_session("nv0", legacy["profile_id"], BASE_TS, 65.0))
    _insert(_session("nv1", legacy["profile_id"], BASE_TS + timedelta(hours=1), 75.0))
    bad = _session("nv2", legacy["profile_id"], BASE_TS + timedelta(hours=2), 95.0)
    bad["visual_analysis"] = None  # face detection never ran
    _insert(bad)

    board = _scoreboard(client)
    by_name = {r["name"]: r for r in board["rows"]}

    nod = by_name["NoDetect"]
    assert nod["sessions_counted"] == 2
    assert nod["sessions_excluded"] == 1
    assert nod["latest"] == 60.0, "the unreliable 99 must not count as latest"
    assert nod["best"] == 80.0
    assert nod["last3_average"] == pytest.approx(70.0)  # (80+60)/2

    hf = by_name["HighFallback"]
    assert hf["sessions_counted"] == 2
    assert hf["sessions_excluded"] == 1
    assert hf["best"] == 70.0, "the high-fallback 10 must be excluded"
    assert hf["change_vs_previous"] == -20.0

    nv = by_name["NoVisual"]
    assert nv["sessions_counted"] == 2
    assert nv["sessions_excluded"] == 1
    assert nv["best"] == 75.0


def test_scoreboard_deleted_profile_disappears(client):
    temp = _create(client, "Temp")
    for i, idx in enumerate([60.0, 70.0, 80.0]):
        _insert(_session(f"t{i}", temp["profile_id"], BASE_TS + timedelta(hours=i), idx))

    assert [r["name"] for r in _scoreboard(client)["rows"]] == ["Temp"]

    assert client.delete(f"/api/v1/profiles/{temp['profile_id']}").status_code == 200
    board = _scoreboard(client)
    # Sessions moved to Unassigned; the deleted profile is gone and
    # Unassigned is never ranked, so the board is empty.
    assert board["rows"] == []


def test_scoreboard_rows_are_aggregates_only(client):
    prof = _create(client, "Agg")
    for i, idx in enumerate([60.0, 70.0]):
        _insert(_session(f"agg{i}", prof["profile_id"], BASE_TS + timedelta(hours=i), idx))

    board = _scoreboard(client)
    row = board["rows"][0]
    allowed = {
        "rank", "profile_id", "name", "sessions_counted", "sessions_excluded",
        "latest", "best", "last3_average", "change_vs_previous", "pre_fix_sessions",
    }
    assert set(row.keys()) <= allowed, "no session-level data may leak cross-profile"


def test_scoreboard_marks_pre_fix_sessions(client):
    prof = _create(client, "Era")
    # Two pre-fix (no landmark_frame_count) + one post-fix, all eligible.
    _insert(_session("e0", prof["profile_id"], BASE_TS, 60.0, landmark=False))
    _insert(_session("e1", prof["profile_id"], BASE_TS + timedelta(hours=1), 70.0, landmark=False))
    _insert(_session("e2", prof["profile_id"], BASE_TS + timedelta(hours=2), 75.0, landmark=True))

    row = _scoreboard(client)["rows"][0]
    assert row["pre_fix_sessions"] == 2
    assert row["sessions_counted"] == 3
