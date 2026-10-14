"""
Head-movement detection and scoring.

This module is deliberately pure (no MediaPipe, no OpenCV, no I/O) so the
detector can be unit-tested with deterministic synthetic pose series.

Design (replaces the old 5-sample median-smoothing detector, which erased
exactly the sub-2-second transients that "rapid head movement" means):

1. Provenance gate. A numeric score is produced ONLY from landmark-derived
   head pose (solvePnP on MediaPipe FaceMesh landmarks). Haar face-box
   position proxies are recorded for eye-contact fallback but are NOT head
   rotation and never produce a score.

2. Trigger. For consecutive landmark samples, angular velocity is
   ||Δ(pitch, yaw, roll)|| / Δt using real timestamps. A sample exceeds the
   threshold (45 deg/s, unchanged) when velocity > threshold AND the motion
   is not a single-sample landmark spike: a spike is rejected when the net
   displacement across it (pose[i+1] - pose[i-1]) is below
   HEAD_MOVEMENT_SPIKE_REJECT_NET_DEG.

3. Events. Consecutive flagged samples within HEAD_MOVEMENT_EVENT_MERGE_SECONDS
   count as ONE rapid-movement event (Rapid Movement Triggers).

4. Score. head_movement_score = 100 * (1 - flagged_samples / landmark_samples),
   clamped to [0, 100]. It is a stability ratio over landmark frames only.

5. No fabricated 100%. The score is None ("unavailable") when:
   - no landmark samples exist, or
   - landmark samples < HEAD_MOVEMENT_MIN_LANDMARK_SAMPLES, or
   - landmark coverage (landmark frames / sampled frames) < MIN_COVERAGE_PCT.

Sampling limitation (documented, not silently fixed): the eye/head pass samples
at EYE_CONTACT_SAMPLING_FPS (2.5 fps). Motion whose apparent period aliases to
exactly two samples (~1.25 Hz apparent) is indistinguishable from a landmark
spike and is rejected; motion faster than the Nyquist limit aliases to slower
apparent motion. Raising the sampling rate is a pipeline change requiring
separate approval.
"""
from typing import Any, Dict, List, Optional, Sequence, Tuple

from app.config import settings
from app.models.session import HeadMovementData

# A pose sample is (timestamp_seconds, pitch_deg, yaw_deg, roll_deg).
PoseSample = Tuple[float, float, float, float]


def _delta(a: PoseSample, b: PoseSample) -> float:
    """Euclidean angular displacement between two pose samples (degrees)."""
    return (
        (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 + (a[3] - b[3]) ** 2
    ) ** 0.5


def detect_rapid_movement(
    pose: Sequence[PoseSample],
    velocity_threshold_deg_s: Optional[float] = None,
    event_merge_seconds: Optional[float] = None,
    spike_reject_net_deg: Optional[float] = None,
) -> Tuple[List[float], int]:
    """Flag rapid-movement samples in a landmark pose series.

    Returns (event_timestamps, flagged_sample_count). Pure and deterministic.
    """
    if velocity_threshold_deg_s is None:
        velocity_threshold_deg_s = settings.HEAD_MOVEMENT_VELOCITY_THRESHOLD_DEG_S
    if event_merge_seconds is None:
        event_merge_seconds = settings.HEAD_MOVEMENT_EVENT_MERGE_SECONDS
    if spike_reject_net_deg is None:
        spike_reject_net_deg = settings.HEAD_MOVEMENT_SPIKE_REJECT_NET_DEG

    flagged: List[int] = []
    event_timestamps: List[float] = []
    last_event_ts = float("-inf")

    for i in range(1, len(pose)):
        dt = max(1e-3, pose[i][0] - pose[i - 1][0])
        velocity = _delta(pose[i], pose[i - 1]) / dt
        if velocity <= velocity_threshold_deg_s:
            continue
        # Two spike-rejection rules keep landmark glitches out without
        # suppressing real motion (validated against a synthetic battery:
        # rapid 0.8-1.5 Hz shaking, fast turns, stationary jitter, whole-body
        # movement, and dropped frames all behave correctly):
        #  (a) the motion returned to its starting pose by the next sample
        #      (a single-sample spike had no duration), or
        #  (b) the pose settled immediately after AND the net displacement
        #      across the whole excursion (i-2 -> i) is negligible — the
        #      "return swing" of a spike, which (a) alone would miss.
        if i + 1 < len(pose):
            if _delta(pose[i + 1], pose[i - 1]) < spike_reject_net_deg:
                continue
            if (
                i - 2 >= 0
                and pose[i + 1][1:] == pose[i][1:]
                and _delta(pose[i], pose[i - 2]) < spike_reject_net_deg
            ):
                continue
        flagged.append(i)
        if pose[i][0] - last_event_ts >= event_merge_seconds:
            event_timestamps.append(round(float(pose[i][0]), 2))
            last_event_ts = pose[i][0]

    return event_timestamps, len(flagged)


def compute_head_movement(
    landmark_pose: Sequence[PoseSample],
    position_pose_count: int = 0,
    total_sampled_frames: int = 0,
) -> HeadMovementData:
    """Build HeadMovementData from landmark pose samples with provenance.

    `position_pose_count` is the number of frames where only a Haar face-box
    position proxy was available (recorded for transparency, never scored).
    `total_sampled_frames` is every frame the eye pass examined (face frames
    + no-detection frames) and drives the coverage gate.
    """
    landmark_count = len(landmark_pose)
    coverage: Optional[float] = None
    if total_sampled_frames > 0:
        coverage = round(100.0 * landmark_count / total_sampled_frames, 2)

    if landmark_count == 0:
        source = "position_proxy" if position_pose_count > 0 else "none"
        return HeadMovementData(
            head_movement_score=None,
            excessive_movement_timestamps=[],
            excessive_movement_count=0,
            measurement_source=source,
            landmark_frame_count=0,
            position_frame_count=position_pose_count,
            pose_coverage_pct=coverage,
        )

    reliable = (
        landmark_count >= settings.HEAD_MOVEMENT_MIN_LANDMARK_SAMPLES
        and (
            coverage is None
            or coverage >= settings.HEAD_MOVEMENT_MIN_COVERAGE_PCT
        )
    )
    if not reliable:
        return HeadMovementData(
            head_movement_score=None,
            excessive_movement_timestamps=[],
            excessive_movement_count=0,
            measurement_source="insufficient_landmarks",
            landmark_frame_count=landmark_count,
            position_frame_count=position_pose_count,
            pose_coverage_pct=coverage,
        )

    event_timestamps, flagged_count = detect_rapid_movement(landmark_pose)
    score = max(0.0, round(100.0 * (1.0 - flagged_count / landmark_count), 2))

    return HeadMovementData(
        head_movement_score=score,
        excessive_movement_timestamps=event_timestamps,
        excessive_movement_count=len(event_timestamps),
        measurement_source="landmarks",
        landmark_frame_count=landmark_count,
        position_frame_count=position_pose_count,
        pose_coverage_pct=coverage,
    )
