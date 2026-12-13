"""History API pagination and filtering regression tests.

Verifies:
1. Profile filtering is applied BEFORE pagination/limit so sessions from
   other profiles cannot consume the selected profile's page limit.
2. Completed-only filtering is applied BEFORE pagination/limit so incomplete
   sessions cannot crowd out completed session history.
3. Pagination (`limit`, `skip`, `offset`) returns the expected records in
   strictly newest-first order.
4. Filename filtering works before pagination and case-insensitively.
5. Backward compatibility: requests without profile_id continue to return
   all sessions across profiles up to the requested limit.
6. API response schema and summary fields match the contract.
"""
import asyncio
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.db.database import Database
from app.main import app


@pytest.fixture
def isolated_store(tmp_path, monkeypatch):
    """Run against a fresh local store under tmp_path."""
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


def _make_session_doc(session_id, profile_id=None, upload_ts=None, completed=True, filename=None):
    return {
        "session_id": session_id,
        "original_filename": filename or f"{session_id}.mp4",
        "upload_timestamp": upload_ts or datetime.now(timezone.utc),
        "file_size": 2048,
        "content_type": "video/mp4",
        "status": "fusion_complete" if completed else "processing",
        "profile_id": profile_id,
        **(
            {
                "fusion_report": {
                    "smartspeak_index": 78.5,
                    "grade": "Polished",
                    "focus_goal": "filler_words",
                }
            }
            if completed
            else {}
        ),
    }


def test_other_profiles_do_not_consume_page_limit(client):
    """
    Core bug regression: Profile A has 5 completed sessions uploaded earlier.
    Profile B uploads 40 sessions uploaded later (exceeding page limit).
    Profile A requesting history with limit=5 must receive all 5 of Profile A's sessions.
    """
    sessions = Database.get_collection("sessions")
    prof_a = "prof-alpha-123"
    prof_b = "prof-beta-456"
    base_time = datetime(2026, 10, 1, 12, 0, 0, tzinfo=timezone.utc)

    # Insert Profile A's 5 sessions (Day 1)
    for i in range(5):
        ts = base_time + timedelta(hours=i)
        asyncio.run(
            sessions.insert_one(
                _make_session_doc(
                    f"sess-a-{i}",
                    profile_id=prof_a,
                    upload_ts=ts,
                    completed=True,
                )
            )
        )

    # Insert Profile B's 40 sessions (Day 2)
    for j in range(40):
        ts = base_time + timedelta(days=1, hours=j)
        asyncio.run(
            sessions.insert_one(
                _make_session_doc(
                    f"sess-b-{j}",
                    profile_id=prof_b,
                    upload_ts=ts,
                    completed=True,
                )
            )
        )

    # Query Profile A with limit=5
    resp = client.get("/api/v1/sessions/history", params={"profile_id": prof_a, "limit": 5})
    assert resp.status_code == 200
    data = resp.json()

    assert data["total"] == 5
    assert len(data["sessions"]) == 5
    # Newest first: sess-a-4 down to sess-a-0
    returned_ids = [s["session_id"] for s in data["sessions"]]
    assert returned_ids == ["sess-a-4", "sess-a-3", "sess-a-2", "sess-a-1", "sess-a-0"]
    assert not any(s["session_id"].startswith("sess-b") for s in data["sessions"])


def test_completed_only_filtering_before_pagination(client):
    """
    Regression: When completed_only=True is requested, in-progress or failed sessions
    must not consume the limit and crowd out completed sessions.
    """
    sessions = Database.get_collection("sessions")
    prof_id = "prof-charlie-789"
    base_time = datetime(2026, 10, 5, 8, 0, 0, tzinfo=timezone.utc)

    # 3 completed sessions (older)
    for i in range(3):
        ts = base_time + timedelta(hours=i)
        asyncio.run(
            sessions.insert_one(
                _make_session_doc(
                    f"done-{i}",
                    profile_id=prof_id,
                    upload_ts=ts,
                    completed=True,
                )
            )
        )

    # 20 incomplete sessions (newer)
    for j in range(20):
        ts = base_time + timedelta(days=1, hours=j)
        asyncio.run(
            sessions.insert_one(
                _make_session_doc(
                    f"pending-{j}",
                    profile_id=prof_id,
                    upload_ts=ts,
                    completed=False,
                )
            )
        )

    # Request completed_only with limit=3
    resp = client.get(
        "/api/v1/sessions/history",
        params={"profile_id": prof_id, "completed_only": "true", "limit": 3},
    )
    assert resp.status_code == 200
    data = resp.json()

    assert len(data["sessions"]) == 3
    assert [s["session_id"] for s in data["sessions"]] == ["done-2", "done-1", "done-0"]
    for s in data["sessions"]:
        assert s["has_fusion_report"] is True
        assert s["smartspeak_index"] == 78.5
        assert s["grade"] == "Polished"
        assert s["focus_goal"] == "filler_words"


def test_pagination_paging_with_skip_and_offset(client):
    """
    Pagination test: 8 sessions ordered chronologically, navigated page by page.
    Verifies skip and offset parameter equivalence, page sizing, and boundary conditions.
    """
    sessions = Database.get_collection("sessions")
    prof_id = "prof-david-101"
    base_time = datetime(2026, 10, 10, 10, 0, 0, tzinfo=timezone.utc)

    # 8 sessions: t0 (oldest) to t7 (newest)
    for i in range(8):
        ts = base_time + timedelta(hours=i)
        asyncio.run(
            sessions.insert_one(
                _make_session_doc(
                    f"d-{i}",
                    profile_id=prof_id,
                    upload_ts=ts,
                    completed=True,
                )
            )
        )

    # Page 1: limit 3, skip 0 -> d-7, d-6, d-5
    p1 = client.get("/api/v1/sessions/history", params={"profile_id": prof_id, "limit": 3, "skip": 0}).json()
    assert [s["session_id"] for s in p1["sessions"]] == ["d-7", "d-6", "d-5"]
    assert p1["total"] == 3

    # Page 2: limit 3, skip 3 -> d-4, d-3, d-2
    p2 = client.get("/api/v1/sessions/history", params={"profile_id": prof_id, "limit": 3, "skip": 3}).json()
    assert [s["session_id"] for s in p2["sessions"]] == ["d-4", "d-3", "d-2"]
    assert p2["total"] == 3

    # Page 3: limit 3, offset 6 -> d-1, d-0
    p3 = client.get("/api/v1/sessions/history", params={"profile_id": prof_id, "limit": 3, "offset": 6}).json()
    assert [s["session_id"] for s in p3["sessions"]] == ["d-1", "d-0"]
    assert p3["total"] == 2

    # Page 4: limit 3, skip 9 -> empty
    p4 = client.get("/api/v1/sessions/history", params={"profile_id": prof_id, "limit": 3, "skip": 9}).json()
    assert p4["sessions"] == []
    assert p4["total"] == 0


def test_filename_filter_before_pagination(client):
    """
    Verifies that filename filtering happens before pagination, so non-matching
    files do not consume the page limit.
    """
    sessions = Database.get_collection("sessions")
    prof_id = "prof-emma-202"
    base_time = datetime(2026, 10, 12, 12, 0, 0, tzinfo=timezone.utc)

    # 10 recent "meeting" files
    for i in range(10):
        ts = base_time + timedelta(hours=i + 5)
        asyncio.run(
            sessions.insert_one(
                _make_session_doc(
                    f"m-{i}",
                    profile_id=prof_id,
                    upload_ts=ts,
                    filename=f"Staff_Meeting_Record_{i}.mp4",
                )
            )
        )

    # 4 older "rehearsal" files
    for j in range(4):
        ts = base_time + timedelta(hours=j)
        asyncio.run(
            sessions.insert_one(
                _make_session_doc(
                    f"r-{j}",
                    profile_id=prof_id,
                    upload_ts=ts,
                    filename=f"Tedx_Rehearsal_Take_{j}.mp4",
                )
            )
        )

    # Query for "rehearsal" case-insensitively with limit=10
    resp = client.get(
        "/api/v1/sessions/history",
        params={"profile_id": prof_id, "filename": "rehearsal", "limit": 10},
    )
    assert resp.status_code == 200
    data = resp.json()

    assert len(data["sessions"]) == 4
    assert [s["session_id"] for s in data["sessions"]] == ["r-3", "r-2", "r-1", "r-0"]


def test_legacy_unscoped_history_preserves_all_sessions(client):
    """
    Backward compatibility: When profile_id is not provided, history returns sessions
    across all profiles newest first up to the limit.
    """
    sessions = Database.get_collection("sessions")
    base_time = datetime(2026, 10, 13, 10, 0, 0, tzinfo=timezone.utc)

    asyncio.run(sessions.insert_one(_make_session_doc("leg-1", profile_id="p-1", upload_ts=base_time)))
    asyncio.run(sessions.insert_one(_make_session_doc("leg-2", profile_id="p-2", upload_ts=base_time + timedelta(minutes=1))))
    asyncio.run(sessions.insert_one(_make_session_doc("leg-3", profile_id=None, upload_ts=base_time + timedelta(minutes=2))))

    resp = client.get("/api/v1/sessions/history", params={"limit": 10})
    assert resp.status_code == 200
    data = resp.json()

    returned_ids = [s["session_id"] for s in data["sessions"]]
    assert returned_ids == ["leg-3", "leg-2", "leg-1"]


def test_status_reports_the_configured_retention_window(client, monkeypatch):
    """The report UI names the retention window from the status payload,
    so it must follow settings instead of a hardcoded 30 days."""
    monkeypatch.setattr(settings, "RETENTION_DAYS", 14)
    sessions = Database.get_collection("sessions")
    asyncio.run(sessions.insert_one(_make_session_doc("sess-retention", completed=True)))

    res = client.get("/api/v1/sessions/sess-retention/status")
    assert res.status_code == 200
    assert res.json()["retention_days"] == 14
