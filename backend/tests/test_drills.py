"""Practice drills: evaluators, pass rules, streaks, results API and live wiring."""
import base64

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.db.database import Database
from app.routers import live as live_router
from app.services import drills as D
from app.services.live_analyzer import LiveSession


def words_at(times, word="word"):
    return [{"word": word, "start": t, "end": t + 0.3} for t in times]


def test_no_filler_counts_clean_time_until_the_first_filler():
    w = words_at([i * 0.5 for i in range(120)])
    clean = D.eval_no_filler(w, [], 60.0)
    assert clean["score"] == 100 and clean["passed"] and clean["clean_seconds"] == 60
    slipped = D.eval_no_filler(w, [{"word": "um", "timestamp": 21.4}], 60.0)
    assert slipped["clean_seconds"] == 21.4 and slipped["score"] == 36 and not slipped["passed"]


def test_no_filler_needs_actual_talking_to_pass():
    assert not D.eval_no_filler(words_at([1, 2, 3]), [], 60.0)["passed"]
    assert not D.eval_no_filler(words_at([i * 0.5 for i in range(120)]), [], 40.0)["passed"]  # not finished


def _pace(wpms, seconds=30):
    out = []
    for stage, wpm in enumerate(wpms):
        n = int(wpm * seconds / 60)
        out += words_at([stage * seconds + i * seconds / n for i in range(n)])
    return out


def test_pace_ladder_scores_each_stage_against_its_target():
    good = D.eval_pace_ladder(_pace([130, 146, 158]), 90.0)
    assert good["passed"] and good["score"] == 100
    assert [s["in_band"] for s in good["stages"]] == [True, True, True]
    off = D.eval_pace_ladder(_pace([130, 146, 140]), 90.0)  # last stage 20 WPM short
    assert not off["passed"]
    assert off["stages"][2]["score"] == pytest.approx(100 - 4 * (20 - 12))
    way_off = D.eval_pace_ladder(_pace([130, 146, 100]), 90.0)
    assert way_off["stages"][2]["score"] == 0  # clamped, never negative


def test_pace_ladder_tracks_the_current_stage_mid_drill():
    mid = D.eval_pace_ladder(_pace([130, 146]), 45.0)
    assert mid["current_stage"] == 1 and mid["target"] == 145 and mid["current_wpm"] is not None
    assert not mid["passed"]


def test_eye_hold_measures_share_and_longest_unbroken_hold():
    step = 0.25
    recs = [(i * step, "eye_contact") for i in range(60)]           # 15 s hold
    recs += [(15 + i * step, "looking_down") for i in range(8)]      # 2 s away
    recs += [(17 + i * step, "eye_contact") for i in range(112)]     # 28 s hold
    r = D.eval_eye_hold(recs, 45.0, step)
    assert r["longest_hold"] == pytest.approx(28.0)
    assert r["eye_contact"] == pytest.approx(95.6, abs=0.1)
    assert r["passed"] and r["score"] == 97


def test_impromptu_scales_the_live_score_by_how_long_you_spoke():
    w = words_at([5 + i for i in range(31)])  # spoke 30.3 s
    r = D.eval_impromptu(w, 80.0, {"fillers": 1})
    assert r["score"] == round(80 * 30.3 / 60) and not r["passed"]
    long = D.eval_impromptu(words_at([i for i in range(70)]), 75.0, {})
    assert long["score"] == 75 and long["passed"]


def test_parse_drill_accepts_known_drills_only():
    assert D.parse_drill({"id": "eye_hold"}) == {"id": "eye_hold"}
    assert D.parse_drill({"id": "impromptu", "question": "Why?"}) == {"id": "impromptu", "question": "Why?"}
    assert D.parse_drill({"id": "nope"}) is None and D.parse_drill(None) is None


def test_streak_counts_back_from_today_or_yesterday():
    days = ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-08"]
    assert D.streak_days(days, "2026-12-12") == 3
    assert D.streak_days(days, "2026-12-13") == 3   # nothing yet today: streak still alive
    assert D.streak_days(days, "2026-12-14") == 0
    assert D.streak_days([], "2026-12-14") == 0


def test_random_question_avoids_recent_ones():
    ids = [q["id"] for q in D.QUESTIONS[:-1]]
    assert D.random_question(ids)["id"] == D.QUESTIONS[-1]["id"]


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "STORAGE_DIR", str(tmp_path))
    monkeypatch.setattr(settings, "PREWARM_MODELS", False)
    monkeypatch.setattr(Database, "collections", {})
    monkeypatch.setattr(Database, "collection", None)
    monkeypatch.setattr(Database, "fallback_collection", None)
    from app.main import app
    with TestClient(app) as c:
        yield c


def result(**kw):
    base = {"profile_id": "p1", "drill_id": "no_filler", "score": 50, "passed": False,
            "duration": 60, "local_date": "2026-12-12", "details": {"fillers": 2, "big": list(range(50))}}
    return {**base, **kw}


def test_results_flag_personal_bests_and_summarize(client):
    assert len(client.get("/api/v1/drills").json()["drills"]) == 4
    first = client.post("/api/v1/drills/results", json=result()).json()
    assert first["personal_best"] and "big" not in first["result"]["details"]
    assert not client.post("/api/v1/drills/results", json=result(score=40)).json()["personal_best"]
    again = client.post("/api/v1/drills/results", json=result(score=90, passed=True, local_date="2026-12-13")).json()
    assert again["personal_best"] and again["previous_best"] == 50
    client.post("/api/v1/drills/results", json=result(profile_id="p2", score=99))

    s = client.get("/api/v1/drills/summary?profile_id=p1&today=2026-12-13").json()
    assert s["drills"]["no_filler"] == {**s["drills"]["no_filler"], "attempts": 3, "passes": 1, "best": 90, "last": 90}
    assert s["streak_days"] == 2 and s["today_count"] == 1 and s["total_attempts"] == 3
    assert s["drills"]["eye_hold"]["attempts"] == 0


@pytest.mark.parametrize("bad", [result(drill_id="nap"), result(score=101), result(local_date="13/12/2026"), result(profile_id="")])
def test_invalid_results_are_rejected(client, bad):
    assert client.post("/api/v1/drills/results", json=bad).status_code in (400, 422)


def test_live_socket_reports_drill_progress(client, monkeypatch):
    script = [[("Today", 0.1, 0.4, 0.9), ("um", 0.6, 0.8, 0.9), ("we", 1.0, 1.2, 0.9)]]
    monkeypatch.setattr(live_router, "session_factory",
                        lambda: LiveSession(transcriber=lambda a, p: script.pop(0) if script else []))
    silence = base64.b64encode(bytes(16000 * 2 * 2)).decode()
    with client.websocket_connect("/api/v1/live/ws") as ws:
        ws.send_json({"type": "start", "drill": {"id": "no_filler"}})
        assert ws.receive_json()["type"] == "ready"
        ws.send_json({"type": "audio", "t0": 0.0, "data": silence})
        ws.send_json({"type": "stop"})
        final = None
        while final is None:
            msg = ws.receive_json()
            final = msg if msg["type"] == "final" else None
    drill = final["drill"]
    assert drill["id"] == "no_filler" and drill["fillers"] == 1
    assert drill["clean_seconds"] == pytest.approx(0.6) and not drill["passed"]
