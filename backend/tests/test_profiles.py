"""Person-profile regression tests.

Covers:
- Profile CRUD + documented validation/conflict policy (400/404/409).
- Profile deletion policy B: sessions move to Unassigned, never deleted.
- Idempotent migration of legacy/dangling sessions.
- Person-data isolation: history scoping, cross-profile compare rejection,
  profile-scoped previous focus goal.
- Upload/pairing profile assignment (including the unknown-id 400 and the
  documented Unassigned default).
"""
import asyncio
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.db.database import Database
from app.main import app
from app.services import profile_service
from app.services.fusion_engine import get_previous_focus_goal


# --------------------------------------------------------------------------- #
# Fixtures
# --------------------------------------------------------------------------- #

@pytest.fixture
def isolated_store(tmp_path, monkeypatch):
    """Run against a fresh local store under tmp_path (no real data touched)."""
    monkeypatch.setattr(settings, "STORAGE_DIR", str(tmp_path))
    monkeypatch.setattr(Database, "collections", {})
    monkeypatch.setattr(Database, "collection", None)
    monkeypatch.setattr(Database, "fallback_collection", None)
    return tmp_path


@pytest.fixture
def client(isolated_store, monkeypatch):
    """TestClient with lifespan (startup migration runs) but without model prewarm."""
    monkeypatch.setattr(settings, "PREWARM_MODELS", False)
    with TestClient(app) as c:
        yield c


def _session_doc(session_id, profile_id=None, upload_ts=None, fusion=True):
    return {
        "session_id": session_id,
        "original_filename": f"{session_id}.mp4",
        "upload_timestamp": upload_ts or datetime.now(timezone.utc),
        "file_size": 1024,
        "content_type": "video/mp4",
        "status": "fusion_complete",
        "profile_id": profile_id,
        **(
            {"fusion_report": {"smartspeak_index": 70.0, "grade": "Polished", "focus_goal": "wpm"}}
            if fusion else {}
        ),
    }


# --------------------------------------------------------------------------- #
# CRUD + validation policy
# --------------------------------------------------------------------------- #

def test_create_list_rename_profile(client):
    created = client.post("/api/v1/profiles", json={"name": "  Alice  "})
    assert created.status_code == 201
    alice = created.json()
    assert alice["name"] == "Alice"  # stripped
    assert alice["profile_id"]

    listed = client.get("/api/v1/profiles")
    assert listed.status_code == 200
    body = listed.json()
    assert body["total"] >= 1
    assert any(p["profile_id"] == alice["profile_id"] for p in body["profiles"])

    renamed = client.patch(f"/api/v1/profiles/{alice['profile_id']}", json={"name": "Alicia"})
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Alicia"


def test_create_duplicate_name_is_409_case_insensitive(client):
    assert client.post("/api/v1/profiles", json={"name": "Bob"}).status_code == 201
    dup = client.post("/api/v1/profiles", json={"name": "BOB "})
    assert dup.status_code == 409
    assert "already exists" in dup.json()["detail"]


def test_create_invalid_names_400(client):
    empty = client.post("/api/v1/profiles", json={"name": "   "})
    assert empty.status_code == 400
    assert "empty" in empty.json()["detail"]

    too_long = client.post("/api/v1/profiles", json={"name": "x" * 51})
    assert too_long.status_code == 400
    assert "50" in too_long.json()["detail"]


def test_rename_unknown_profile_404(client):
    resp = client.patch("/api/v1/profiles/nope", json={"name": "New"})
    assert resp.status_code == 404


def test_rename_duplicate_409(client):
    a = client.post("/api/v1/profiles", json={"name": "Alpha"}).json()
    client.post("/api/v1/profiles", json={"name": "Beta"})
    resp = client.patch(f"/api/v1/profiles/{a['profile_id']}", json={"name": "Beta"})
    assert resp.status_code == 409


def test_rename_conflicting_name_ok_for_same_profile(client):
    """Renaming a profile to its current name is not a self-conflict."""
    a = client.post("/api/v1/profiles", json={"name": "Gamma"}).json()
    resp = client.patch(f"/api/v1/profiles/{a['profile_id']}", json={"name": "gamma"})
    assert resp.status_code == 200


# --------------------------------------------------------------------------- #
# Deletion policy B: sessions -> Unassigned, profile removed, data preserved
# --------------------------------------------------------------------------- #

def test_delete_profile_reassigns_sessions_to_unassigned(client):
    alice = client.post("/api/v1/profiles", json={"name": "Alice"}).json()
    sessions = Database.get_collection("sessions")
    doc = _session_doc("sess-alice-1", profile_id=alice["profile_id"])
    doc["speech_analysis"] = {"transcript_text": "hello world", "wpm_data": {"total_words": 2}}
    asyncio.run(sessions.insert_one(doc))
    asyncio.run(profile_service.run_profile_migration())  # creates Unassigned

    resp = client.delete(f"/api/v1/profiles/{alice['profile_id']}")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "deleted"
    assert body["reassigned_sessions"] == 1
    assert body["unassigned_profile_id"]

    # Profile gone, session PRESERVED and now owned by Unassigned.
    listed = client.get("/api/v1/profiles").json()["profiles"]
    assert alice["profile_id"] not in [p["profile_id"] for p in listed]
    assert not any(p["name"] == "Alice" for p in listed)

    kept = asyncio.run(sessions.find_one({"session_id": "sess-alice-1"}))
    assert kept is not None, "profile deletion must not delete sessions"
    assert kept["profile_id"] == body["unassigned_profile_id"]
    assert kept["speech_analysis"]["transcript_text"] == "hello world"
    assert kept["fusion_report"]["smartspeak_index"] == 70.0


def test_delete_unassigned_profile_400(client):
    unassigned = asyncio.run(profile_service.get_or_create_unassigned())
    resp = client.delete(f"/api/v1/profiles/{unassigned['profile_id']}")
    assert resp.status_code == 400
    assert "cannot be deleted" in resp.json()["detail"]


def test_rename_unassigned_profile_400(client):
    unassigned = asyncio.run(profile_service.get_or_create_unassigned())
    resp = client.patch(
        f"/api/v1/profiles/{unassigned['profile_id']}", json={"name": "Renamed"}
    )
    assert resp.status_code == 400
    assert "cannot be renamed" in resp.json()["detail"]


def test_delete_unknown_profile_404(client):
    assert client.delete("/api/v1/profiles/does-not-exist").status_code == 404


# --------------------------------------------------------------------------- #
# Migration: idempotent, only fixes invalid profile links
# --------------------------------------------------------------------------- #

def test_migration_assigns_missing_and_dangling_only(client):
    sessions = Database.get_collection("sessions")
    profiles = Database.get_collection("profiles")

    keep = asyncio.run(profile_service.create_profile("Keep"))
    asyncio.run(profiles.insert_one({
        "profile_id": "ghost-profile", "name": "Ghost",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }))

    asyncio.run(sessions.insert_one(_session_doc("m-valid", profile_id=keep["profile_id"])))
    asyncio.run(sessions.insert_one(_session_doc("m-none", profile_id=None)))
    asyncio.run(sessions.insert_one(_session_doc("m-dangling", profile_id="ghost-profile")))
    # dangling profile_id references a profile document that doesn't exist
    asyncio.run(profiles.delete_one({"profile_id": "ghost-profile"}))

    result = asyncio.run(profile_service.run_profile_migration())
    unassigned_id = result["unassigned_profile_id"]
    assert result["reassigned_sessions"] == 2

    valid = asyncio.run(sessions.find_one({"session_id": "m-valid"}))
    assert valid["profile_id"] == keep["profile_id"], "valid links must be untouched"

    none_doc = asyncio.run(sessions.find_one({"session_id": "m-none"}))
    dang = asyncio.run(sessions.find_one({"session_id": "m-dangling"}))
    assert none_doc["profile_id"] == unassigned_id
    assert dang["profile_id"] == unassigned_id
    # all other data untouched
    assert none_doc["upload_timestamp"] is not None
    assert none_doc["fusion_report"]["grade"] == "Polished"

    # Idempotent: second run changes nothing.
    again = asyncio.run(profile_service.run_profile_migration())
    assert again["reassigned_sessions"] == 0


# --------------------------------------------------------------------------- #
# Person-data isolation: history / compare / previous focus goal
# --------------------------------------------------------------------------- #

def test_history_scoped_by_profile(client):
    alice = client.post("/api/v1/profiles", json={"name": "Alice"}).json()
    bob = client.post("/api/v1/profiles", json={"name": "Bob"}).json()
    sessions = Database.get_collection("sessions")
    asyncio.run(sessions.insert_one(_session_doc("h-alice", profile_id=alice["profile_id"])))
    asyncio.run(sessions.insert_one(_session_doc("h-bob", profile_id=bob["profile_id"])))

    alice_list = client.get("/api/v1/sessions/history", params={"profile_id": alice["profile_id"]}).json()
    ids = [s["session_id"] for s in alice_list["sessions"]]
    assert "h-alice" in ids
    assert "h-bob" not in ids, "history must never show another profile's sessions"

    bob_list = client.get("/api/v1/sessions/history", params={"profile_id": bob["profile_id"]}).json()
    bob_ids = [s["session_id"] for s in bob_list["sessions"]]
    assert "h-bob" in bob_ids
    assert "h-alice" not in bob_ids


def test_compare_rejects_cross_profile_sessions(client):
    alice = client.post("/api/v1/profiles", json={"name": "Alice"}).json()
    bob = client.post("/api/v1/profiles", json={"name": "Bob"}).json()
    sessions = Database.get_collection("sessions")
    ts = datetime.now(timezone.utc)
    asyncio.run(sessions.insert_one(_session_doc("c-alice-old", profile_id=alice["profile_id"], upload_ts=ts - timedelta(days=2))))
    asyncio.run(sessions.insert_one(_session_doc("c-bob-new", profile_id=bob["profile_id"], upload_ts=ts)))

    resp = client.get(
        "/api/v1/sessions/compare",
        params={"older": "c-alice-old", "newer": "c-bob-new"},
    )
    assert resp.status_code == 400
    assert "different profiles" in resp.json()["detail"]


def test_compare_same_profile_allowed(client):
    alice = client.post("/api/v1/profiles", json={"name": "Alice"}).json()
    sessions = Database.get_collection("sessions")
    ts = datetime.now(timezone.utc)
    asyncio.run(sessions.insert_one(_session_doc("c2-old", profile_id=alice["profile_id"], upload_ts=ts - timedelta(days=2))))
    asyncio.run(sessions.insert_one(_session_doc("c2-new", profile_id=alice["profile_id"], upload_ts=ts)))

    resp = client.get(
        "/api/v1/sessions/compare",
        params={"older": "c2-old", "newer": "c2-new"},
    )
    assert resp.status_code == 200


@pytest.mark.asyncio
async def test_previous_focus_goal_scoped_to_profile(isolated_store):
    sessions = Database.get_collection("sessions")
    ts = datetime.now(timezone.utc)
    # Bob's session is NEWER, but Alice's report must see Alice's prior goal.
    await sessions.insert_one(_session_doc("p-alice-prior", profile_id="alice", upload_ts=ts - timedelta(days=1)))
    await sessions.update_one(
        {"session_id": "p-alice-prior"},
        {"$set": {"fusion_report": {"smartspeak_index": 70.0, "grade": "Polished", "focus_goal": "wpm"}}},
    )
    await sessions.insert_one(_session_doc("p-bob-prior", profile_id="bob", upload_ts=ts))
    await sessions.update_one(
        {"session_id": "p-bob-prior"},
        {"$set": {"fusion_report": {"smartspeak_index": 60.0, "grade": "Competent", "focus_goal": "posture"}}},
    )
    await sessions.insert_one(_session_doc("p-alice-current", profile_id="alice", upload_ts=ts + timedelta(days=1)))

    goal = await get_previous_focus_goal(sessions, "p-alice-current", profile_id="alice")
    assert goal == "wpm", "previous focus goal must come from the same profile, not the global newest"


# --------------------------------------------------------------------------- #
# Upload / pairing profile assignment
# --------------------------------------------------------------------------- #

_MP4_HEADER = b"\x00\x00\x00\x1cftypisom\x00\x00\x00\x00isomiso2avc1mp41" + b"\x00" * 200


def _no_pipeline(session_id):
    """Background processing stub for upload tests (pipeline itself is covered elsewhere)."""
    return None


def test_upload_without_profile_lands_in_unassigned(client, monkeypatch):
    monkeypatch.setattr("app.services.ingest.process_video_session", _no_pipeline)
    resp = client.post(
        "/api/v1/upload",
        files={"video": ("clip.mp4", _MP4_HEADER, "video/mp4")},
    )
    assert resp.status_code == 201
    sid = resp.json()["session_id"]

    stored = asyncio.run(Database.get_collection("sessions").find_one({"session_id": sid}))
    unassigned = asyncio.run(profile_service.get_or_create_unassigned())
    assert stored["profile_id"] == unassigned["profile_id"]


def test_upload_with_valid_profile(client, monkeypatch):
    monkeypatch.setattr("app.services.ingest.process_video_session", _no_pipeline)
    prof = client.post("/api/v1/profiles", json={"name": "Uploader"}).json()
    resp = client.post(
        "/api/v1/upload",
        data={"profile_id": prof["profile_id"]},
        files={"video": ("clip.mp4", _MP4_HEADER, "video/mp4")},
    )
    assert resp.status_code == 201
    sid = resp.json()["session_id"]
    stored = asyncio.run(Database.get_collection("sessions").find_one({"session_id": sid}))
    assert stored["profile_id"] == prof["profile_id"]


def test_upload_with_unknown_profile_400(client, monkeypatch):
    monkeypatch.setattr("app.services.ingest.process_video_session", _no_pipeline)
    resp = client.post(
        "/api/v1/upload",
        data={"profile_id": "unknown-profile-id"},
        files={"video": ("clip.mp4", _MP4_HEADER, "video/mp4")},
    )
    assert resp.status_code == 400
    assert "Unknown profile_id" in resp.json()["detail"]


def test_pairing_create_validates_profile(client):
    good = client.post("/api/v1/pairing", json={"profile_id": None})
    assert good.status_code == 201  # no profile -> Unassigned at ingest time

    prof = client.post("/api/v1/profiles", json={"name": "Phone"}).json()
    ok = client.post("/api/v1/pairing", json={"profile_id": prof["profile_id"]})
    assert ok.status_code == 201

    bad = client.post("/api/v1/pairing", json={"profile_id": "nope"})
    assert bad.status_code == 400
    assert "Unknown profile_id" in bad.json()["detail"]


def test_legacy_client_history_without_profile_still_works(client):
    """Backward compatibility: no profile_id param keeps the old all-sessions behavior."""
    alice = client.post("/api/v1/profiles", json={"name": "Alice"}).json()
    sessions = Database.get_collection("sessions")
    asyncio.run(sessions.insert_one(_session_doc("legacy-h", profile_id=alice["profile_id"])))
    resp = client.get("/api/v1/sessions/history")
    assert resp.status_code == 200
    assert "legacy-h" in [s["session_id"] for s in resp.json()["sessions"]]


def test_history_other_profiles_cannot_consume_page_limit(client):
    """
    Regression: When multiple profiles have sessions, newer sessions from other
    profiles must NOT consume the page limit for the selected profile.

    Before the fix, Mongo queried with empty filter {} and .limit(25), returning
    only Bob's 25 newest sessions. The in-memory filter then discarded all of
    Bob's sessions, returning 0 sessions for Alice even though Alice had 5 sessions.

    With profile filtering applied before pagination/limit:
    Alice querying limit=5 must return all 5 of Alice's sessions.
    """
    alice = client.post("/api/v1/profiles", json={"name": "Alice"}).json()
    bob = client.post("/api/v1/profiles", json={"name": "Bob"}).json()
    sessions = Database.get_collection("sessions")
    base_ts = datetime.now(timezone.utc)

    # Insert Alice's 5 sessions (older)
    for i in range(5):
        ts = base_ts - timedelta(days=10, hours=i)
        asyncio.run(sessions.insert_one(_session_doc(f"alice-{i}", profile_id=alice["profile_id"], upload_ts=ts)))

    # Insert Bob's 30 sessions (newer)
    for j in range(30):
        ts = base_ts - timedelta(days=1, hours=j)
        asyncio.run(sessions.insert_one(_session_doc(f"bob-{j}", profile_id=bob["profile_id"], upload_ts=ts)))

    # Alice requests limit=5
    resp = client.get("/api/v1/sessions/history", params={"profile_id": alice["profile_id"], "limit": 5})
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["sessions"]) == 5
    assert data["total"] == 5
    # All returned sessions must belong to Alice and be sorted newest first
    expected_ids = [f"alice-{i}" for i in range(5)]
    actual_ids = [s["session_id"] for s in data["sessions"]]
    assert actual_ids == expected_ids
    assert not any("bob" in sid for sid in actual_ids)

    # Bob requests limit=10
    bob_resp = client.get("/api/v1/sessions/history", params={"profile_id": bob["profile_id"], "limit": 10})
    assert bob_resp.status_code == 200
    bob_data = bob_resp.json()
    assert len(bob_data["sessions"]) == 10
    assert not any("alice" in s["session_id"] for s in bob_data["sessions"])


def test_history_pagination_returns_expected_records(client):
    """
    Regression: Verify pagination (limit, skip, and offset) returns the exact expected
    records in chronological order (newest first) without leakage across pages or profiles.
    """
    alice = client.post("/api/v1/profiles", json={"name": "Alice"}).json()
    bob = client.post("/api/v1/profiles", json={"name": "Bob"}).json()
    sessions = Database.get_collection("sessions")
    base_ts = datetime.now(timezone.utc)

    # Alice has 6 sessions: sess-5 (newest) down to sess-0 (oldest)
    for i in range(6):
        ts = base_ts + timedelta(minutes=i * 10)
        asyncio.run(sessions.insert_one(_session_doc(f"sess-{i}", profile_id=alice["profile_id"], upload_ts=ts)))

    # Bob has interleaved sessions
    for j in range(3):
        ts = base_ts + timedelta(minutes=j * 15)
        asyncio.run(sessions.insert_one(_session_doc(f"bob-sess-{j}", profile_id=bob["profile_id"], upload_ts=ts)))

    # Page 1 (limit 2, skip 0): newest sessions sess-5, sess-4
    p1 = client.get("/api/v1/sessions/history", params={"profile_id": alice["profile_id"], "limit": 2, "skip": 0}).json()
    assert [s["session_id"] for s in p1["sessions"]] == ["sess-5", "sess-4"]

    # Page 2 (limit 2, skip 2): sessions sess-3, sess-2
    p2 = client.get("/api/v1/sessions/history", params={"profile_id": alice["profile_id"], "limit": 2, "skip": 2}).json()
    assert [s["session_id"] for s in p2["sessions"]] == ["sess-3", "sess-2"]

    # Page 3 via offset (limit 2, offset 4): sessions sess-1, sess-0
    p3 = client.get("/api/v1/sessions/history", params={"profile_id": alice["profile_id"], "limit": 2, "offset": 4}).json()
    assert [s["session_id"] for s in p3["sessions"]] == ["sess-1", "sess-0"]

    # Page 4 (limit 2, skip 6): empty
    p4 = client.get("/api/v1/sessions/history", params={"profile_id": alice["profile_id"], "limit": 2, "skip": 6}).json()
    assert p4["sessions"] == []
    assert p4["total"] == 0


def test_history_completed_only_filtered_before_pagination(client):
    """
    Regression: Completed-only filtering must happen before limit so incomplete
    sessions do not consume the page limit.
    """
    alice = client.post("/api/v1/profiles", json={"name": "Alice"}).json()
    sessions = Database.get_collection("sessions")
    base_ts = datetime.now(timezone.utc)

    # Alice has 5 completed sessions (older)
    for i in range(5):
        ts = base_ts - timedelta(days=2, hours=i)
        asyncio.run(sessions.insert_one(_session_doc(f"completed-{i}", profile_id=alice["profile_id"], upload_ts=ts, fusion=True)))

    # Alice has 10 incomplete sessions (newer, no fusion report)
    for j in range(10):
        ts = base_ts - timedelta(hours=j)
        asyncio.run(sessions.insert_one(_session_doc(f"incomplete-{j}", profile_id=alice["profile_id"], upload_ts=ts, fusion=False)))

    # Request completed_only=True with limit=5
    resp = client.get("/api/v1/sessions/history", params={
        "profile_id": alice["profile_id"],
        "completed_only": "true",
        "limit": 5,
    })
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["sessions"]) == 5
    assert all(s["has_fusion_report"] is True for s in data["sessions"])
    assert [s["session_id"] for s in data["sessions"]] == [f"completed-{i}" for i in range(5)]


def test_history_filename_filter_before_pagination(client):
    """
    Regression: Filename filter is applied before pagination so non-matching
    filenames do not consume the page limit.
    """
    alice = client.post("/api/v1/profiles", json={"name": "Alice"}).json()
    sessions = Database.get_collection("sessions")
    base_ts = datetime.now(timezone.utc)

    # 10 recent "demo" sessions
    for i in range(10):
        ts = base_ts - timedelta(hours=i)
        doc = _session_doc(f"demo-{i}", profile_id=alice["profile_id"], upload_ts=ts)
        doc["original_filename"] = f"demo_video_{i}.mp4"
        asyncio.run(sessions.insert_one(doc))

    # 5 older "keynote" sessions
    for j in range(5):
        ts = base_ts - timedelta(days=1, hours=j)
        doc = _session_doc(f"keynote-{j}", profile_id=alice["profile_id"], upload_ts=ts)
        doc["original_filename"] = f"keynote_speech_{j}.mp4"
        asyncio.run(sessions.insert_one(doc))

    resp = client.get("/api/v1/sessions/history", params={
        "profile_id": alice["profile_id"],
        "filename": "keynote",
        "limit": 5,
    })
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["sessions"]) == 5
    assert all("keynote" in s["original_filename"].lower() for s in data["sessions"])
    assert [s["session_id"] for s in data["sessions"]] == [f"keynote-{j}" for j in range(5)]

