"""Vocal tension indicator: synthetic audio, scoring rules, fusion contract."""
import math
import wave

import numpy as np
import pytest

from app.services.fusion_engine import compute_composite_scores, generate_fusion_report_sync
from app.services.improvement_plan import build_tension_action
from app.services.vocal_stress import (
    TENSION_RULES,
    analyze_vocal_stress,
    build_stress_analysis,
    pace_variation_cv,
    score_tension,
)

SR = 16000


def _write_wav(path, samples):
    data = np.clip(samples, -1.0, 1.0)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((data * 32767).astype("<i2").tobytes())
    return path


def _voice(f0_track):
    """Harmonic-rich 'voice' following a per-sample F0 track (Hz)."""
    phase = 2 * np.pi * np.cumsum(f0_track) / SR
    sig = sum((0.6 / k) * np.sin(k * phase) for k in range(1, 6))
    return 0.5 * sig / np.max(np.abs(sig))


def _steady(seconds, hz=150.0):
    return _voice(np.full(int(seconds * SR), hz))


def test_steady_tone_has_low_jitter_and_no_rise(tmp_path):
    result = analyze_vocal_stress(_write_wav(tmp_path / "a.wav", _steady(15)))
    assert result is not None
    f = result["features"]
    assert abs(f["median_pitch_hz"] - 150.0) < 3.0
    assert f["jitter_pct"] < 1.0
    assert abs(f["pitch_rise_semitones"]) < 0.3
    assert result["level"] in {"calm", "moderate", "elevated"}


def test_wobbly_pitch_raises_jitter(tmp_path):
    rng = np.random.default_rng(7)
    seconds = 15
    # A new random pitch every 20 ms: unsteady, shaky voice.
    steps = rng.uniform(120.0, 180.0, int(seconds / 0.02))
    track = np.repeat(steps, int(0.02 * SR))
    wobbly = analyze_vocal_stress(_write_wav(tmp_path / "w.wav", _voice(track)))
    steady = analyze_vocal_stress(_write_wav(tmp_path / "s.wav", _steady(seconds)))
    assert wobbly["features"]["jitter_pct"] > steady["features"]["jitter_pct"] + 3.0
    jitter_pts = lambda r: next(c["points"] for c in r["breakdown"]["contributions"] if c["cue"] == "jitter")
    assert jitter_pts(wobbly) > jitter_pts(steady) == 0.0


def test_climbing_pitch_is_detected(tmp_path):
    seconds = 15
    track = np.linspace(120.0, 180.0, seconds * SR)  # ~7 semitones up
    result = analyze_vocal_stress(_write_wav(tmp_path / "r.wav", _voice(track)))
    assert result["features"]["pitch_rise_semitones"] > 4.0
    rise = next(c for c in result["breakdown"]["contributions"] if c["cue"] == "pitch_rise")
    assert rise["points"] == rise["max_points"]


@pytest.mark.parametrize("samples", [
    np.zeros(15 * SR),            # silence
    _steady(5),                   # too short to estimate
])
def test_not_enough_voiced_speech_returns_none(tmp_path, samples):
    assert analyze_vocal_stress(_write_wav(tmp_path / "n.wav", samples)) is None


def test_frames_outside_transcribed_words_are_ignored(tmp_path):
    path = _write_wav(tmp_path / "x.wav", _steady(20))
    # Only 4 s of the 20 s tone falls inside words: below the 10 s minimum.
    words = [{"word": "hi", "start": 1.0, "end": 5.0}]
    assert analyze_vocal_stress(path, words=words) is None
    assert analyze_vocal_stress(path, words=[{"word": "hi", "start": 0.0, "end": 19.0}]) is not None


def test_breakdown_reproduces_score():
    features = {
        "jitter_pct": 6.0, "shimmer_pct": 21.0, "pitch_rise_semitones": 1.75,
        "pitch_range_semitones": 1.4, "pace_variation_cv": 0.425,
    }
    out = score_tension(features)
    contribs = out["breakdown"]["contributions"]
    assert sum(c["points"] for c in contribs) == pytest.approx(out["breakdown"]["raw_points"], abs=0.2)
    assert out["score"] == pytest.approx(100 * out["breakdown"]["raw_points"] / 100.0, abs=0.1)
    # Every cue sits exactly halfway between calm and tense -> half points.
    for c in contribs:
        assert c["points"] == pytest.approx(c["max_points"] / 2, abs=0.1)
    assert out["level"] == "moderate"


def test_missing_cue_is_excluded_and_rescaled():
    features = {"jitter_pct": 9.0, "shimmer_pct": 30.0, "pitch_rise_semitones": 3.0,
                "pitch_range_semitones": 0.8, "pace_variation_cv": None}
    out = score_tension(features)
    assert out["score"] == 100.0
    assert out["breakdown"]["available_max_points"] == sum(r[4] for r in TENSION_RULES) - 15.0
    assert out["level"] == "elevated"


def test_pace_variation_needs_three_windows():
    assert pace_variation_cv([{"wpm": 100}, {"wpm": 120}]) is None
    assert pace_variation_cv([{"wpm": 100}, {"wpm": 100}, {"wpm": 100}]) == 0.0


SPEECH = {
    "wpm_data": {"total_words": 100, "overall_wpm": 145.0, "total_speaking_duration_seconds": 40.0},
    "filler_word_count": 2, "filler_words": [{"word": "um", "timestamp": 3.0}],
    "long_pauses": [], "repetitions": [],
}
VISUAL = {
    "eye_contact": {"eye_contact_percentage": 40.0, "looking_away_ranges": []},
    "posture": {"total_frames_analyzed": 20, "posture_score": 95.0},
    "gesture": {"gesture_usage_classification": "too_many"},
    "head_movement": {"head_movement_score": 60.0},
}
ELEVATED = {
    "vocal_tension_score": 72.0, "level": "elevated", "features": {},
    "breakdown": {"contributions": [
        {"cue": "jitter", "points": 30.0, "max_points": 30.0},
        {"cue": "shimmer", "points": 5.0, "max_points": 20.0},
    ]},
}


def test_vocal_stress_never_changes_the_index():
    with_stress = {**SPEECH, "vocal_stress": ELEVATED}
    a = compute_composite_scores(SPEECH, VISUAL, None)
    b = compute_composite_scores(with_stress, VISUAL, None)
    assert a["smartspeak_index"] == b["smartspeak_index"]
    assert a["grade"] == b["grade"]


def test_fusion_report_carries_stress_block_and_keeps_focus_goal():
    base = generate_fusion_report_sync(SPEECH, VISUAL, None, include_rewrites=False)
    report = generate_fusion_report_sync({**SPEECH, "vocal_stress": ELEVATED}, VISUAL, None, include_rewrites=False)
    sa = report.stress_analysis
    assert sa["included_in_index"] is False
    assert {c["cue"] for c in sa["visual_cues"]} == {"restless_head", "fidgety_hands", "avoided_gaze"}
    assert report.focus_goal == base.focus_goal
    assert report.improvement_plan[-1].metric == "vocal_tension"
    assert "pitch wobbled" in report.improvement_plan[-1].drill
    assert report.smartspeak_index == base.smartspeak_index


def test_legacy_session_has_empty_stress_block():
    report = generate_fusion_report_sync(SPEECH, VISUAL, None, include_rewrites=False)
    assert report.stress_analysis == {}
    assert all(a.metric != "vocal_tension" for a in report.improvement_plan)
    assert build_stress_analysis(None, VISUAL) == {}


def test_tension_drill_only_when_elevated():
    assert build_tension_action({**ELEVATED, "level": "moderate"}) is None
    assert build_tension_action({}) is None
    action = build_tension_action(ELEVATED)
    assert action.current_value == 72.0 and action.target_value == 30.0


def test_stress_audio_is_only_the_unfiltered_copy(tmp_path):
    from app.services.vocal_stress import stress_audio_for
    enhanced = _write_wav(tmp_path / "audio.wav", _steady(1))
    # No raw copy: no reading, never the denoised file.
    assert stress_audio_for(enhanced) is None
    raw = _write_wav(tmp_path / "audio_raw.wav", _steady(1))
    assert stress_audio_for(enhanced) == raw
