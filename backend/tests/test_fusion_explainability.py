"""Score explainability + fusion GET cost-policy regression tests.

Covers:
- compute_composite_scores now returns a fully traceable `score_breakdown`
  whose values reproduce the reported scores (weights, inputs, formulas,
  reweighting, grade mapping) — the single source of truth rendered by the
  frontend "How is this calculated?" panel.
- Approved confidence gating: wrist-visibility criteria exclude the ML
  Confidence component and its weight is re-weighted; sessions without
  visibility stats keep historical behavior.
- GET /fusion-report cost policy: report computed without inline T5, rewrites
  handed to a background task (`rewrites_pending`), per-session dedup so a
  second GET never recomputes, and cheap score_breakdown backfill for legacy
  stored reports.
"""
import asyncio
from datetime import datetime, timezone
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.db.mongodb import MongoDB
from app.db.database import Database
from app.services.fusion_engine import compute_composite_scores
from app.models.session import RewriteItem


# --------------------------------------------------------------------------- #
# Fixtures (same schema-agnostic mock pattern as the other endpoint suites)
# --------------------------------------------------------------------------- #

class MockMongoDBCollection:
    def __init__(self):
        self.docs = {}

    class _Cursor:
        def __init__(self, docs):
            self._docs = list(docs)

        def sort(self, key, direction=1):
            self._docs.sort(key=lambda d: str(d.get(key) or ""), reverse=(direction == -1))
            return self

        def limit(self, n):
            self._docs = self._docs[:n]
            return self

        async def to_list(self, n=None):
            docs = [d.copy() for d in self._docs]
            return docs[:n] if n else docs

    @staticmethod
    def _dotted(doc, key):
        cur = doc
        for part in key.split("."):
            if not isinstance(cur, dict) or part not in cur:
                return None
            cur = cur[part]
        return cur

    def find(self, query=None):
        q = query or {}

        def matches(doc):
            for k, v in q.items():
                actual = self._dotted(doc, k)
                if isinstance(v, dict) and "$ne" in v:
                    if actual == v["$ne"]:
                        return False
                elif actual != v:
                    return False
            return True

        return self._Cursor([d for d in self.docs.values() if matches(d)])

    async def insert_one(self, doc):
        key = doc.get("session_id") or doc.get("profile_id")
        self.docs[key] = doc.copy()
        return MagicMock(inserted_id=key)

    async def find_one(self, query):
        if "session_id" in query:
            doc = self.docs.get(query["session_id"])
            if doc is None:
                return None
        else:
            doc = None
            for candidate in self.docs.values():
                if all(candidate.get(k) == v for k, v in query.items()):
                    doc = candidate
                    break
            if doc is None:
                return None
        for key, val in query.items():
            if isinstance(val, dict) and "$ne" in val:
                if self._dotted(doc, key) == val["$ne"]:
                    return None
            elif self._dotted(doc, key) != val:
                return None
        return doc.copy()

    async def update_one(self, query, update):
        doc = await self.find_one(query)
        if not doc:
            return MagicMock(modified_count=0)
        key = doc.get("session_id") or doc.get("profile_id")
        if "$set" in update:
            self.docs[key].update(update["$set"])
        return MagicMock(modified_count=1)


@pytest.fixture(autouse=True)
def mock_mongodb(monkeypatch):
    mock_col = MockMongoDBCollection()
    monkeypatch.setattr("app.db.database.Database.get_collection", lambda name="sessions": mock_col)
    monkeypatch.setattr(MongoDB, "get_collection", lambda name="sessions": mock_col)

    async def mock_connect():
        pass

    monkeypatch.setattr("app.db.database.Database.connect", mock_connect)
    return mock_col


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


# --------------------------------------------------------------------------- #
# Shared fixtures for scoring inputs
# --------------------------------------------------------------------------- #

def speech_fixture(filler_count=5, total_words=100, wpm=145.0):
    return {
        "transcript_text": "sample",
        "words": [],
        "filler_words": [{"word": "um", "timestamp": 1.0}] * filler_count,
        "filler_word_count": filler_count,
        "wpm_data": {
            "overall_wpm": wpm,
            "total_words": total_words,
            "total_speaking_duration_seconds": round(total_words / (wpm / 60.0), 2),
            "windowed_wpm": [],
        },
        "long_pauses": [
            {"start_time": 5.0, "end_time": 8.0, "duration": 3.0},
            {"start_time": 12.0, "end_time": 17.5, "duration": 5.5},
        ],
        "repetitions": [{"phrase": "i think", "timestamp": 3.0, "count": 2}],
        "analyzed_at": datetime.now(timezone.utc).isoformat(),
    }


def visual_fixture():
    return {
        "eye_contact": {
            "eye_contact_percentage": 78.0,
            "looking_away_count": 3,
            "looking_down_count": 1,
            "looking_away_ranges": [],
        },
        "posture": {
            "posture_score": 82.0,
            "poor_posture_ranges": [],
            "total_frames_analyzed": 60,
            "good_posture_count": 49,
        },
        "gesture": {
            "gesture_frequency_count": 12,
            "active_hand_percentage": 34.0,
            "gesture_usage_classification": "average",
            "gesture_active_ranges": [],
            "session_duration_seconds": 60.0,
        },
        "head_movement": {
            "head_movement_score": 90.0,
            "excessive_movement_timestamps": [],
            "excessive_movement_count": 0,
        },
        "analyzed_at": datetime.now(timezone.utc).isoformat(),
    }


def conf_fixture(mean_vis=0.9, frame_pct=95.0):
    return {
        "confidence_score": 88.0,
        "label_distribution": "70% frames Confident, 20% Neutral, 10% Low",
        "frames_analyzed": 50,
        "frames_skipped": 2,
        "wrist_visibility_mean": mean_vis,
        "wrist_visible_frame_pct": frame_pct,
        "hip_visibility_mean": 0.95,
    }


def _recompute_from_breakdown(bd):
    """Reproduce the reported index from the breakdown's own effective weights."""
    comps = [c for c in bd["fusion"]["components"] if c["included"]]
    total = sum(c["effective_weight"] for c in comps)
    assert total > 0
    return sum(c["score"] * c["effective_weight"] for c in comps) / total


# --------------------------------------------------------------------------- #
# C1: score breakdown traceability
# --------------------------------------------------------------------------- #

def test_score_breakdown_reproduces_reported_scores():
    speech, visual, conf = speech_fixture(), visual_fixture(), conf_fixture()
    scores = compute_composite_scores(speech, visual, conf)
    bd = scores["score_breakdown"]

    # Component values equal the reported scores.
    assert bd["verbal"]["available"] is True
    assert bd["verbal"]["value"] == scores["verbal_score"]
    assert bd["non_verbal"]["value"] == scores["non_verbal_score"]
    assert bd["confidence"]["value"] == scores["ml_confidence_score"]
    assert bd["fusion"]["value"] == scores["smartspeak_index"]
    assert bd["grade"]["grade"] == scores["grade"]

    # The reported index is reproducible from the breakdown's own weights.
    assert abs(_recompute_from_breakdown(bd) - scores["smartspeak_index"]) <= 0.2

    # Weights and aggregation formulas are exposed.
    assert bd["verbal"]["weight"] == 0.40
    assert bd["non_verbal"]["weight"] == 0.40
    assert bd["confidence"]["weight"] == 0.20
    verbal_subs = {s["key"]: s for s in bd["verbal"]["sub_scores"]}
    assert set(verbal_subs) == {"filler", "wpm", "pause"}
    assert verbal_subs["filler"]["weight"] == 0.40
    assert verbal_subs["wpm"]["weight"] == 0.30
    assert verbal_subs["pause"]["weight"] == 0.30
    assert "filler_ratio" in verbal_subs["filler"]["formula"]
    assert bd["non_verbal"]["aggregation"].startswith("Non-Verbal =")
    assert "Σ(weight_i × score_i)" in bd["fusion"]["formula"]

    # Every displayed input traces back to the analysis data.
    filler_inputs = verbal_subs["filler"]["inputs"]
    assert filler_inputs["filler_word_count"] == speech["filler_word_count"]
    assert filler_inputs["total_words"] == 100
    assert filler_inputs["filler_ratio"] == pytest.approx(5 / 100, abs=1e-4)
    wpm_inputs = verbal_subs["wpm"]["inputs"]
    assert wpm_inputs["overall_wpm"] == 145.0
    assert wpm_inputs["target_band"] == [130.0, 160.0]
    pause_inputs = verbal_subs["pause"]["inputs"]
    assert pause_inputs["pause_deduction"] == pytest.approx(15.0)   # 3.0s -> 5, 5.5s -> 10
    assert pause_inputs["repetition_penalty"] == pytest.approx(10.0)  # count 2 * 5

    nonverbal_subs = {s["key"]: s for s in bd["non_verbal"]["sub_scores"]}
    assert nonverbal_subs["eye_contact"]["score"] == 78.0
    assert nonverbal_subs["posture"]["score"] == 82.0
    assert nonverbal_subs["posture"]["inputs"]["mode"] == "standard"
    assert nonverbal_subs["gesture"]["score"] == 100.0   # "average"
    assert nonverbal_subs["head_movement"]["score"] == 90.0

    conf_bd = bd["confidence"]
    assert conf_bd["raw_score"] == 88.0
    assert conf_bd["inputs"]["wrist_visibility_mean"] == 0.9
    assert conf_bd["inputs"]["wrist_visible_frame_pct"] == 95.0
    assert conf_bd["inputs"]["hip_visibility_mean"] == 0.95
    assert conf_bd["inputs"]["label_distribution"].startswith("70% frames Confident")

    # Grade mapping is exposed with thresholds.
    grade_bd = bd["grade"]
    assert grade_bd["value"] == scores["smartspeak_index"]
    thresholds = {t["grade"]: t["min"] for t in grade_bd["thresholds"]}
    assert thresholds["Executive"] == 85.0
    assert thresholds["Polished"] == 70.0
    assert thresholds["Competent"] == 50.0
    expected_grade = (
        "Executive" if scores["smartspeak_index"] >= 85
        else "Polished" if scores["smartspeak_index"] >= 70
        else "Competent" if scores["smartspeak_index"] >= 50
        else "Needs Practice"
    )
    assert grade_bd["grade"] == expected_grade


def test_score_breakdown_marks_missing_components_and_reweighting():
    """Missing visual analysis -> component excluded, weights re-distributed."""
    scores = compute_composite_scores(speech_fixture(), None, None)
    bd = scores["score_breakdown"]

    assert bd["non_verbal"]["available"] is False
    assert bd["confidence"]["available"] is False
    conf_entry = next(c for c in bd["fusion"]["components"] if c["key"] == "ml_confidence")
    assert conf_entry["included"] is False
    assert "missing" in conf_entry["excluded_reason"].lower()
    assert bd["fusion"]["reweighted"] is True

    # Verbal carries the whole index alone.
    verbal_entry = next(c for c in bd["fusion"]["components"] if c["key"] == "verbal")
    assert verbal_entry["effective_weight"] == pytest.approx(1.0)
    assert abs(_recompute_from_breakdown(bd) - scores["smartspeak_index"]) <= 0.2


def test_posture_missing_redistribution_is_explained():
    visual = visual_fixture()
    visual["posture"]["total_frames_analyzed"] = 0
    scores = compute_composite_scores(speech_fixture(), visual, conf_fixture())
    bd = scores["score_breakdown"]
    posture_sub = next(s for s in bd["non_verbal"]["sub_scores"] if s["key"] == "posture")
    assert posture_sub["weight"] == 0.0
    assert posture_sub["inputs"]["mode"] == "redistributed"
    assert "redistributed" in bd["non_verbal"]["aggregation"]


# --------------------------------------------------------------------------- #
# C2: approved confidence gating
# --------------------------------------------------------------------------- #

def test_confidence_gated_on_low_wrist_visibility_mean():
    scores = compute_composite_scores(
        speech_fixture(), visual_fixture(), conf_fixture(mean_vis=0.4)
    )
    assert scores["ml_confidence_score"] == 0.0  # excluded -> reported fallback
    bd = scores["score_breakdown"]
    assert bd["confidence"]["reliable"] is False
    assert bd["confidence"]["included"] is False
    assert bd["confidence"]["status"] == "gated"
    assert "wrist visibility" in bd["confidence"]["reason"]

    conf_entry = next(c for c in bd["fusion"]["components"] if c["key"] == "ml_confidence")
    assert conf_entry["included"] is False
    assert "Gated out" in conf_entry["excluded_reason"]

    # Index equals the verbal/non-verbal 50/50 re-weighted average.
    expected = round((scores["verbal_score"] + scores["non_verbal_score"]) / 2.0, 1)
    assert scores["smartspeak_index"] == pytest.approx(expected, abs=0.1)
    assert abs(_recompute_from_breakdown(bd) - scores["smartspeak_index"]) <= 0.2


def test_confidence_gated_on_low_wrist_frame_percentage():
    scores = compute_composite_scores(
        speech_fixture(), visual_fixture(), conf_fixture(mean_vis=0.9, frame_pct=50.0)
    )
    bd = scores["score_breakdown"]
    assert bd["confidence"]["reliable"] is False
    assert bd["confidence"]["included"] is False
    assert "frames show both wrists" in bd["confidence"]["reason"]


def test_confidence_included_when_criteria_pass():
    scores = compute_composite_scores(
        speech_fixture(), visual_fixture(), conf_fixture(mean_vis=0.9, frame_pct=95.0)
    )
    assert scores["ml_confidence_score"] == 88.0
    bd = scores["score_breakdown"]
    assert bd["confidence"]["reliable"] is True
    assert bd["confidence"]["included"] is True
    assert bd["confidence"]["status"] == "included"


def test_confidence_legacy_session_without_stats_keeps_historical_behavior():
    conf = conf_fixture()
    conf.pop("wrist_visibility_mean")
    conf.pop("wrist_visible_frame_pct")
    conf.pop("hip_visibility_mean")
    scores = compute_composite_scores(speech_fixture(), visual_fixture(), conf)
    # Not evaluable -> confidence still counts (no silent historical change).
    assert scores["ml_confidence_score"] == 88.0
    bd = scores["score_breakdown"]
    assert bd["confidence"]["reliable"] is None
    assert bd["confidence"]["included"] is True
    assert "not recorded" in bd["confidence"]["reason"]


# --------------------------------------------------------------------------- #
# GET /fusion-report cost policy
# --------------------------------------------------------------------------- #

def _seed_ready_session(mock_col, session_id="ready-sess"):
    mock_col.docs[session_id] = {
        "session_id": session_id,
        "original_filename": "ready.mp4",
        "upload_timestamp": datetime.now(timezone.utc),
        "file_size": 1000,
        "content_type": "video/mp4",
        "status": "ready_for_fusion",
        "speech_analysis": speech_fixture(),
        "visual_analysis": visual_fixture(),
        "confidence_analysis": conf_fixture(),
    }
    return session_id


def test_fusion_get_generates_report_without_inline_rewrites(client, mock_mongodb, monkeypatch):
    calls = []

    def fake_rewrites(speech, mistakes):
        calls.append(1)
        return [RewriteItem(
            original_segment="i think it is fine",
            rewritten_segment="I think it is fine.",
            mistake_type="filler_word",
            timestamp=1.0,
        )]

    monkeypatch.setattr("app.services.rewrite_engine.generate_rewrites", fake_rewrites)

    session_id = _seed_ready_session(mock_mongodb)
    resp = client.get(f"/api/v1/sessions/{session_id}/fusion-report")
    assert resp.status_code == 200
    body = resp.json()

    # Report is complete and instantly usable — no T5 output inline.
    report = body["fusion_report"]
    assert report["smartspeak_index"] > 0
    assert report["rewrites"] == []
    assert body["rewrites_pending"] is True
    assert report["score_breakdown"]["grade"]["grade"] == report["grade"]
    assert body["status"] == "fusion_complete"

    # Background task attached the rewrites after the response was built:
    # proof the T5 work ran off the GET path.
    stored = mock_mongodb.docs[session_id]
    assert [r["rewritten_segment"] for r in stored["fusion_report"]["rewrites"]] == ["I think it is fine."]
    assert stored["rewrites_pending"] is False
    assert calls == [1]


def test_fusion_get_never_recomputes_or_reruns_rewrites(client, mock_mongodb, monkeypatch):
    calls = []

    def fake_rewrites(speech, mistakes):
        calls.append(1)
        return []

    monkeypatch.setattr("app.services.rewrite_engine.generate_rewrites", fake_rewrites)

    session_id = _seed_ready_session(mock_mongodb)
    first = client.get(f"/api/v1/sessions/{session_id}/fusion-report")
    assert first.status_code == 200
    assert first.json()["rewrites_pending"] is True

    second = client.get(f"/api/v1/sessions/{session_id}/fusion-report")
    assert second.status_code == 200
    # Stored report returned as-is; no second computation, no duplicate T5 run.
    assert second.json()["fusion_report"]["smartspeak_index"] == first.json()["fusion_report"]["smartspeak_index"]
    assert calls == [1]
    # Pending flag cleared once the background task finished.
    assert mock_mongodb.docs[session_id]["rewrites_pending"] is False


def test_fusion_get_backfills_legacy_report_without_blocking_on_t5(client, mock_mongodb, monkeypatch):
    calls = []

    def fake_rewrites(speech, mistakes):
        calls.append(1)
        return [RewriteItem(
            original_segment="legacy",
            rewritten_segment="legacy rewritten",
            mistake_type="repetition",
            timestamp=2.0,
        )]

    monkeypatch.setattr("app.services.rewrite_engine.generate_rewrites", fake_rewrites)

    speech, visual, conf = speech_fixture(), visual_fixture(), conf_fixture()
    # Consistent legacy report: stored scores are exactly what the production
    # scoring implementation computes from these analyses (as in real data).
    stored_scores = compute_composite_scores(speech, visual, conf)

    session_id = "legacy-sess"
    mock_mongodb.docs[session_id] = {
        "session_id": session_id,
        "original_filename": "legacy.mp4",
        "upload_timestamp": datetime.now(timezone.utc),
        "file_size": 1000,
        "content_type": "video/mp4",
        "status": "fusion_complete",
        "speech_analysis": speech,
        "visual_analysis": visual,
        "confidence_analysis": conf,
        "fusion_report": {
            "mistakes": [],
            "smartspeak_index": stored_scores["smartspeak_index"],
            "grade": stored_scores["grade"],
            "verbal_score": stored_scores["verbal_score"],
            "non_verbal_score": stored_scores["non_verbal_score"],
            "ml_confidence_score": stored_scores["ml_confidence_score"],
            "analyzed_at": datetime.now(timezone.utc).isoformat(),
            # legacy shape: no improvement_plan / delivery_dynamics /
            # score_breakdown / rewrites keys
        },
    }

    resp = client.get(f"/api/v1/sessions/{session_id}/fusion-report")
    assert resp.status_code == 200
    body = resp.json()
    report = body["fusion_report"]

    # Cheap grafts available immediately; T5 handed to the background task.
    assert report["improvement_plan"] != []
    assert report["score_breakdown"]["grade"]["grade"] == report["grade"]
    assert report["score_breakdown"]["fusion"]["value"] == pytest.approx(
        report["smartspeak_index"], abs=0.15
    )
    assert report["rewrites"] == []
    assert body["rewrites_pending"] is True

    stored = mock_mongodb.docs[session_id]["fusion_report"]
    assert stored["rewrites"][0]["rewritten_segment"] == "legacy rewritten"
    assert mock_mongodb.docs[session_id]["rewrites_pending"] is False
    assert calls == [1]


def test_improvement_plan_repetition_count_matches_event_chips():
    """The plan's repetition action must report exactly the number of
    repetition events shown as chips in the report UI (same source list)."""
    from app.services.improvement_plan import compute_improvement_plan

    speech = speech_fixture()
    speech["repetitions"] = [
        {"phrase": "the cat sat", "timestamp": 0.0, "count": 2},
        {"phrase": "i agree", "timestamp": 4.0, "count": 2},
    ]
    plan = compute_improvement_plan(speech, visual_fixture())
    rep_actions = [a for a in plan if a.metric == "repetitions"]
    assert len(rep_actions) == 1
    assert rep_actions[0].current_value == float(len(speech["repetitions"]))

    # No repetitions -> no repetition action at all (no phantom counts).
    speech["repetitions"] = []
    plan_clean = compute_improvement_plan(speech, visual_fixture())
    assert not [a for a in plan_clean if a.metric == "repetitions"]


def test_fusion_get_still_400_before_analyses_exist(client, mock_mongodb):
    mock_mongodb.docs["not-ready"] = {
        "session_id": "not-ready",
        "original_filename": "x.mp4",
        "upload_timestamp": datetime.now(timezone.utc),
        "file_size": 1,
        "content_type": "video/mp4",
        "status": "processing",
    }
    resp = client.get("/api/v1/sessions/not-ready/fusion-report")
    assert resp.status_code == 400
    assert "Analysis must complete first" in resp.json()["detail"]


def test_pipeline_stores_score_before_rewrites(mock_mongodb, monkeypatch):
    """The score must be readable while the slow T5 rewrites still run."""
    import asyncio

    from app.services.fusion_engine import process_fusion_session

    session_id = _seed_ready_session(mock_mongodb)
    seen = {}

    def fake_rewrites(speech, mistakes):
        doc = mock_mongodb.docs[session_id]
        seen["status"] = doc["status"]
        seen["index"] = doc["fusion_report"]["smartspeak_index"]
        seen["pending"] = doc["rewrites_pending"]
        raise RuntimeError("T5 unavailable")

    monkeypatch.setattr("app.services.rewrite_engine.generate_rewrites", fake_rewrites)

    assert asyncio.run(process_fusion_session(session_id)) is True
    assert seen["status"] == "fusion_complete"
    assert seen["index"] > 0
    assert seen["pending"] is True
    # A failed rewrite run leaves the report intact and clears the flag.
    stored = mock_mongodb.docs[session_id]
    assert stored["status"] == "fusion_complete"
    assert stored["rewrites_pending"] is False
