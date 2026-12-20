"""The combined confidence score: eyes, voice, words, body."""
import copy

import pytest

from app.services.fusion_engine import compute_composite_scores, generate_fusion_report_sync

SPEECH = {
    "words": [], "wpm_data": {"total_words": 200, "overall_wpm": 145.0, "total_speaking_duration_seconds": 80.0},
    "filler_word_count": 0, "filler_words": [], "long_pauses": [], "repetitions": [],
    "vocal_stress": {"vocal_tension_score": 10.0, "level": "calm"},
}
VISUAL = {
    "eye_contact": {"eye_contact_percentage": 85.0, "looking_away_ranges": []},
    "posture": {"total_frames_analyzed": 60, "posture_score": 95.0},
    "gesture": {"gesture_usage_classification": "average"},
    "head_movement": {"head_movement_score": 96.0, "landmark_frame_count": 150},
}
BODY = {"confidence_score": 100.0, "wrist_visibility_mean": 0.9, "wrist_visible_frame_pct": 95.0}


def report(speech=SPEECH, visual=VISUAL, body=BODY):
    return generate_fusion_report_sync(speech, visual, body, include_rewrites=False).confidence_report


def changed(base, **sections):
    out = copy.deepcopy(base)
    for key, value in sections.items():
        out[key] = {**out[key], **value} if isinstance(value, dict) else value
    return out


def measures(rep):
    return {m["key"]: m for p in rep["parts"] for m in p["measures"]}


def test_strong_take_scores_high():
    rep = report()
    assert rep["score"] == 100.0 and rep["level"] == "confident"
    assert rep["lowered"] == [] and rep["next_step"] is None and rep["not_measured"] == []
    assert rep["estimate"] is True and rep["included_in_index"] is False


def test_shown_numbers_reproduce_the_score():
    rep = report(speech=changed(SPEECH, filler_word_count=14, wpm_data={"overall_wpm": 190.0}),
                 visual=changed(VISUAL, eye_contact={"eye_contact_percentage": 45.0}))
    assert sum(m["weight"] for m in measures(rep).values()) == pytest.approx(1.0, abs=0.001)
    assert sum(m["weight"] * m["score"] for m in measures(rep).values()) == pytest.approx(rep["score"], abs=0.2)


@pytest.mark.parametrize("key, kwargs", [
    ("eye_contact", {"visual": changed(VISUAL, eye_contact={"eye_contact_percentage": 25.0})}),
    ("calm_voice", {"speech": changed(SPEECH, vocal_stress={"vocal_tension_score": 70.0})}),
    ("fillers", {"speech": changed(SPEECH, filler_word_count=50)}),
    ("posture", {"visual": changed(VISUAL, posture={"posture_score": 20.0})}),
])
def test_each_weakness_lowers_the_score_and_is_named(key, kwargs):
    rep = report(**kwargs)
    assert rep["score"] < 95
    assert rep["lowered"][0] == key == rep["next_step"]["measure"]


def test_hidden_hands_are_left_out_not_scored_zero():
    rep = report(body={**BODY, "confidence_score": 5.0, "wrist_visibility_mean": 0.2, "wrist_visible_frame_pct": 10.0})
    assert rep["score"] == 100.0
    assert rep["not_measured"] == ["Body-language model"]


def test_body_model_has_a_small_share():
    """It gives near-zero scores to some steady, upright speakers."""
    rep = report(body={**BODY, "confidence_score": 0.0})
    assert rep["score"] >= 93
    assert rep["lowered"] == [] and rep["next_step"] is None


def test_no_face_leaves_out_the_eyes():
    rep = report(visual=changed(VISUAL, eye_contact={"eye_contact_percentage": 0.0},
                                head_movement={"head_movement_score": None, "landmark_frame_count": 0}))
    assert [p["key"] for p in rep["parts"]] == ["voice", "words", "body"]
    assert "Eye contact" in rep["not_measured"]


def test_too_little_data_gives_no_score():
    silent = changed(SPEECH, wpm_data={"total_words": 0, "overall_wpm": 0.0}, vocal_stress=None)
    assert report(speech=silent) == {}
    assert report(speech=None) == {}
    assert report(visual=None, body=None) == {}


def test_never_changes_the_index():
    full = generate_fusion_report_sync(SPEECH, VISUAL, BODY, include_rewrites=False)
    assert full.smartspeak_index == compute_composite_scores(SPEECH, VISUAL, BODY)["smartspeak_index"]
