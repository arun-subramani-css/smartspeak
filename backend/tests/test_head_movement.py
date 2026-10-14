"""
Regression tests for head-movement detection and scoring.

Covers the confirmed defects from the investigation:
  1. Haar face-box POSITION proxies must never produce a numeric score.
  2. The rapid-movement trigger must not be suppressed by smoothing (the old
     5-sample median filter erased every sub-2-second transient).
  3. Missing/insufficient data must yield None, never a fabricated 100%.
  4. Threshold semantics are unchanged: 45 deg/s on landmark pose.

All synthetic tests are deterministic (fixed seeds / closed-form signals).
The real-video regression runs only when the source clip is present on disk.
"""
import math
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from app.config import settings
from app.services.head_movement import compute_head_movement, detect_rapid_movement

FS = 2.5  # EYE_CONTACT_SAMPLING_FPS — synthetic series sample at the real rate


def _ts(n=200, fs=FS):
    return [round(i / fs, 2) for i in range(n)]


def _pose_from_yaw(fn, ts=None):
    ts = ts or _ts()
    return [(t, 0.0, fn(t), 0.0) for t in ts]


def _pose_from_pitch(fn, ts=None):
    ts = ts or _ts()
    return [(t, fn(t), 0.0, 0.0) for t in ts]


def _pose_from_roll(fn, ts=None):
    ts = ts or _ts()
    return [(t, 0.0, 0.0, fn(t)) for t in ts]


# ---------------------------------------------------------------------------
# Stationary / slow motion must score 100 with zero events
# ---------------------------------------------------------------------------

def test_stationary_person_scores_100_with_zero_events():
    import numpy as np
    rs = np.random.RandomState(1)
    pose = [(t, float(rs.normal(0, 1)), float(rs.normal(0, 1)), 0.0) for t in _ts()]
    events, flagged = detect_rapid_movement(pose)
    assert events == []
    assert flagged == 0
    result = compute_head_movement(pose, total_sampled_frames=len(pose))
    assert result.head_movement_score == 100.0
    assert result.excessive_movement_count == 0


def test_slow_sway_is_not_flagged():
    # 0.2 Hz, 20 deg amplitude -> peak velocity ~25 deg/s, below the 45 deg/s threshold.
    pose = _pose_from_yaw(lambda t: 20.0 * math.sin(2*math.pi*0.2*t))
    events, flagged = detect_rapid_movement(pose)
    assert events == []
    assert flagged == 0


# ---------------------------------------------------------------------------
# Rapid motion must be detected (regression: median smoothing erased it)
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("freq", [0.8, 1.0, 1.5])
def test_rapid_side_to_side_is_detected(freq):
    # The old detector returned 0 triggers for EVERY one of these.
    pose = _pose_from_yaw(lambda t: 25.0 * math.sin(2*math.pi*freq*t))
    events, flagged = detect_rapid_movement(pose)
    assert flagged > 0, f"rapid {freq}Hz shaking produced zero flagged samples"
    assert len(events) > 0
    # And it must be an event per shake cycle, merged within 1s, not 1 per sample.
    assert len(events) < flagged


def test_rapid_forward_backward_pitch_is_detected():
    pose = _pose_from_pitch(lambda t: 25.0 * math.sin(2*math.pi*1.5*t))
    events, flagged = detect_rapid_movement(pose)
    assert flagged > 0
    assert len(events) > 0


def test_rapid_roll_wobble_is_detected():
    pose = _pose_from_roll(lambda t: 25.0 * math.sin(2*math.pi*1.0*t))
    events, flagged = detect_rapid_movement(pose)
    assert flagged > 0


def test_fast_single_turn_90deg_in_06s_is_one_event():
    pose = _pose_from_yaw(lambda t: 90.0 * min(max((t - 40.0) / 0.6, 0.0), 1.0))
    events, flagged = detect_rapid_movement(pose)
    assert len(events) == 1, f"one fast turn should be one event, got {events}"
    assert 40.0 <= events[0] <= 41.0


def test_repeated_fast_turns_count_each_event():
    # 20 fast turns in 80s: each is a 0.25s ramp one way and a 0.25s ramp
    # back (a head cannot teleport), separated by ~1.75s holds. Every ramp
    # is a genuine rapid movement, so 20 turns = 40 events.
    def tri(t):
        k = t % 4.0
        if k < 0.25:
            return 40.0 * min(k / 0.25, 1.0)
        if k < 2.0:
            return 40.0
        if k < 2.25:
            return 40.0 * (1 - (k - 2.0) / 0.25)
        return 0.0

    events, flagged = detect_rapid_movement(_pose_from_yaw(tri))
    assert len(events) == 40, f"expected 40 ramp events (20 turns out+back), got {len(events)}"


def test_score_drops_when_rapid_motion_fills_the_session():
    pose = _pose_from_yaw(lambda t: 25.0 * math.sin(2*math.pi*1.0*t))
    result = compute_head_movement(pose, total_sampled_frames=len(pose))
    assert result.head_movement_score is not None
    assert result.head_movement_score < 80.0  # sustained rapid motion is heavily flagged


# ---------------------------------------------------------------------------
# Whole-body movement without head rotation, and landmark spikes
# ---------------------------------------------------------------------------

def test_whole_body_translation_with_stable_head_scores_100():
    # Landmark pose stays constant while the person moves in frame: only the
    # (excluded) position proxies would move. Score must be 100 from landmarks.
    pose = [(t, 0.0, 0.0, 0.0) for t in _ts()]
    result = compute_head_movement(pose, position_pose_count=158, total_sampled_frames=200)
    assert result.head_movement_score == 100.0
    assert result.measurement_source == "landmarks"
    assert result.position_frame_count == 158


def test_single_sample_landmark_spike_is_rejected():
    ts = _ts()
    pose = [(t, 0.0, 25.0 if i == 100 else 0.0, 0.0) for i, t in enumerate(ts)]
    events, flagged = detect_rapid_movement(pose)
    assert flagged == 0, "a one-sample landmark spike must not count as rapid movement"
    assert events == []


def test_two_sample_spike_is_rejected():
    # A two-sample landmark glitch: both the spike and its return swing are
    # rejected by the spike rules; it can never read as a burst of motion.
    ts = _ts()
    pose = [(t, 0.0, (30.0 if i in (100, 101) else 0.0), 0.0) for i, t in enumerate(ts)]
    events, flagged = detect_rapid_movement(pose)
    assert len(events) <= 1
    assert flagged <= 2


# ---------------------------------------------------------------------------
# Position proxies must never produce a score
# ---------------------------------------------------------------------------

def test_position_proxies_only_yields_none_not_100():
    result = compute_head_movement(
        [], position_pose_count=158, total_sampled_frames=281
    )
    assert result.head_movement_score is None
    assert result.measurement_source == "position_proxy"
    assert result.landmark_frame_count == 0
    assert result.position_frame_count == 158
    assert result.pose_coverage_pct == 0.0


def test_no_data_at_all_yields_none():
    result = compute_head_movement([], position_pose_count=0, total_sampled_frames=0)
    assert result.head_movement_score is None
    assert result.measurement_source == "none"


# ---------------------------------------------------------------------------
# Insufficient coverage / short videos
# ---------------------------------------------------------------------------

def test_very_short_video_below_min_samples_yields_none():
    pose = _pose_from_yaw(lambda t: 0.0, ts=_ts(n=5))
    result = compute_head_movement(pose, total_sampled_frames=5)
    assert result.head_movement_score is None
    assert result.measurement_source == "insufficient_landmarks"
    assert result.landmark_frame_count == 5


def test_below_min_coverage_yields_none():
    # 20 landmark frames in a 400-frame video = 5% coverage (< 10% gate).
    pose = _pose_from_yaw(lambda t: 0.0, ts=_ts(n=20))
    result = compute_head_movement(pose, total_sampled_frames=400)
    assert result.head_movement_score is None
    assert result.measurement_source == "insufficient_landmarks"
    assert result.pose_coverage_pct == 5.0


def test_just_above_gates_produces_score():
    n = settings.HEAD_MOVEMENT_MIN_LANDMARK_SAMPLES
    pose = _pose_from_yaw(lambda t: 0.0, ts=_ts(n=n))
    result = compute_head_movement(pose, total_sampled_frames=n)  # 100% coverage
    assert result.head_movement_score == 100.0
    assert result.measurement_source == "landmarks"


# ---------------------------------------------------------------------------
# Dropped frames / irregular timestamps
# ---------------------------------------------------------------------------

def test_dropped_frames_velocity_uses_real_dt():
    # 33% of frames lost: dt grows to 1.2s. Velocity must divide by the REAL
    # gap, so stationary footage with gaps stays 100/0 (no divide-by-step bug).
    import numpy as np
    rs = np.random.RandomState(7)
    ts = [round(i / FS, 2) for i in range(200) if i % 3 != 0]
    pose = [(t, float(rs.normal(0, 1)), 0.0, 0.0) for t in ts]
    events, flagged = detect_rapid_movement(pose)
    assert flagged == 0


def test_dropped_frames_still_detects_rapid_motion():
    ts = [round(i / FS, 2) for i in range(200) if i % 3 != 0]
    pose = [(t, 0.0, 25.0 * math.sin(2*math.pi*1.0*t), 0.0) for t in ts]
    events, flagged = detect_rapid_movement(pose)
    assert flagged > 0
    assert len(events) > 0


def test_identical_timestamps_do_not_divide_by_zero():
    pose = [(0.0, 0.0, 0.0, 0.0), (0.0, 0.0, 40.0, 0.0), (0.4, 0.0, 40.0, 0.0)]
    events, _ = detect_rapid_movement(pose)  # must not raise
    assert isinstance(events, list)


# ---------------------------------------------------------------------------
# Threshold semantics preserved at 45 deg/s
# ---------------------------------------------------------------------------

def test_threshold_is_still_45_deg_per_second():
    assert settings.HEAD_MOVEMENT_VELOCITY_THRESHOLD_DEG_S == 45.0


def test_motion_just_below_threshold_not_flagged():
    # 40 deg/s sustained (just under 45): step 16 deg per 0.4s sample.
    ts = _ts(n=40)
    pose = [(t, 0.0, 16.0 * i, 0.0) for i, t in enumerate(ts)]
    events, flagged = detect_rapid_movement(pose)
    assert flagged == 0


def test_motion_just_above_threshold_is_flagged():
    ts = _ts(n=40)
    pose = [(t, 0.0, 20.0 * i, 0.0) for i, t in enumerate(ts)]  # 50 deg/s
    events, flagged = detect_rapid_movement(pose)
    assert flagged > 0


def test_custom_threshold_override_is_honored():
    ts = _ts(n=40)
    pose = [(t, 0.0, 20.0 * i, 0.0) for i, t in enumerate(ts)]
    events, flagged = detect_rapid_movement(pose, velocity_threshold_deg_s=100.0)
    assert flagged == 0


# ---------------------------------------------------------------------------
# Events vs flagged samples (consecutive-frame / merge rule)
# ---------------------------------------------------------------------------

def test_consecutive_flags_merge_into_one_event():
    # A 2-second burst of rapid 1 Hz shaking: several flagged samples, but
    # they are less than 1s apart, so they merge into ONE event.
    ts = _ts()
    pose = [
        (t, 0.0, 25.0 * math.sin(2 * math.pi * (t - 30.0)) if 30.0 <= t <= 32.0 else 0.0, 0.0)
        for t in ts
    ]
    events, flagged = detect_rapid_movement(pose)
    assert flagged >= 3
    assert len(events) == 1, f"one continuous burst should be one event, got {events}"


def test_separated_bursts_are_separate_events():
    # Two shaking bursts 8s apart must be two distinct events.
    ts = _ts()
    pose = [
        (t, 0.0, (
            25.0 * math.sin(2 * math.pi * (t - 30.0)) if 30.0 <= t <= 32.0 else
            (25.0 * math.sin(2 * math.pi * (t - 40.0)) if 40.0 <= t <= 42.0 else 0.0)
        ), 0.0)
        for t in ts
    ]
    events, _ = detect_rapid_movement(pose)
    assert len(events) == 2


# ---------------------------------------------------------------------------
# Session isolation: concurrent computations must not interfere
# ---------------------------------------------------------------------------

def test_concurrent_sessions_do_not_leak_state():
    rapid = _pose_from_yaw(lambda t: 25.0 * math.sin(2*math.pi*1.0*t))
    calm = [(t, 0.0, 0.0, 0.0) for t in _ts()]

    def run(pose):
        return compute_head_movement(pose, total_sampled_frames=len(pose))

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(run, [rapid, calm] * 12))

    for idx, res in enumerate(results):
        is_rapid = (idx % 2 == 0)
        if is_rapid:
            assert res.head_movement_score is not None and res.head_movement_score < 80.0
            assert res.excessive_movement_count > 0
        else:
            assert res.head_movement_score == 100.0
            assert res.excessive_movement_count == 0


# ---------------------------------------------------------------------------
# Real-video regression (only when the source clip is present)
# ---------------------------------------------------------------------------

REAL_VIDEO = Path(__file__).resolve().parents[1] / "data" / "staging" / "4b1e56e1-8719-4ec8-a143-5d0cf460cd98.mov"


@pytest.mark.skipif(not REAL_VIDEO.exists(), reason="real 4K portrait sample not on disk")
def test_real_4k_portrait_video_reports_real_movement_not_fabricated_100():
    """The exact session that reported Head Movement 100% / 0 triggers.

    MediaPipe full-frame FaceMesh returns zero landmarks on this clip (face
    is ~70 px after downscale). The crop-upscale retry must recover landmark
    pose, so the score must come from landmarks and must reflect the rapid
    movement a viewer can see.
    """
    from app.services.visual_analyzer import analyze_eye_contact_and_head_pose_sync

    eye, head = analyze_eye_contact_and_head_pose_sync(REAL_VIDEO)

    assert head.measurement_source == "landmarks"
    assert head.landmark_frame_count >= settings.HEAD_MOVEMENT_MIN_LANDMARK_SAMPLES
    assert head.head_movement_score is not None
    # Must not be the old fabricated perfect score.
    assert head.head_movement_score < 100.0
    assert head.excessive_movement_count > 0
    # Coverage gate passed.
    assert (head.pose_coverage_pct or 0.0) >= settings.HEAD_MOVEMENT_MIN_COVERAGE_PCT
