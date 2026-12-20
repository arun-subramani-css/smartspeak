from datetime import datetime
from enum import Enum
from pydantic import BaseModel, Field


class SessionStatus(str, Enum):
    UPLOADED = "uploaded"
    PROCESSING = "processing"
    PROCESSED = "processed"
    SPEECH_ANALYSIS_COMPLETE = "speech_analysis_complete"
    VISUAL_ANALYSIS_COMPLETE = "visual_analysis_complete"
    READY_FOR_FUSION = "ready_for_fusion"
    FUSION_COMPLETE = "fusion_complete"
    FAILED = "failed"


# --- Speech Analysis Models ---

class WordTimestamp(BaseModel):
    word: str
    start: float
    end: float
    probability: float | None = None


class FillerWordItem(BaseModel):
    word: str
    timestamp: float


class PauseItem(BaseModel):
    start_time: float
    end_time: float
    duration: float


class RepetitionItem(BaseModel):
    phrase: str
    timestamp: float
    count: int
    end: float | None = None


class WindowedWPM(BaseModel):
    window_start: float
    window_end: float
    wpm: float


class WPMData(BaseModel):
    overall_wpm: float
    total_words: int
    total_speaking_duration_seconds: float
    windowed_wpm: list[WindowedWPM] = []


class SpeechAnalysisResult(BaseModel):
    transcript_text: str
    words: list[WordTimestamp] = []
    filler_words: list[FillerWordItem] = []
    filler_word_count: int = 0
    wpm_data: WPMData
    long_pauses: list[PauseItem] = []
    repetitions: list[RepetitionItem] = []
    analyzed_at: datetime
    average_transcription_confidence: float | None = None
    # Threshold actually used when this analysis was computed (seconds).
    # Additive: legacy stored documents read as None and the UI falls back
    # to generic wording instead of guessing a number.
    long_pause_threshold_seconds: float | None = None
    # WPM window geometry actually used (seconds). None on legacy documents.
    wpm_window_seconds: float | None = None
    wpm_window_step_seconds: float | None = None
    # Filler vocabulary and STT engine actually used for this analysis.
    # Additive: legacy documents read as None/empty.
    filler_vocabulary: list[str] = []
    whisper_model: str | None = None
    # Vocal tension indicator (app/services/vocal_stress.py). None on legacy
    # documents or when there was too little voiced speech to estimate it.
    vocal_stress: dict | None = None


# --- Visual Analysis Models ---

class EyeContactRange(BaseModel):
    start_time: float
    end_time: float
    duration: float
    category: str = "looking_away"  # "looking_away" or "looking_down"


class EyeContactData(BaseModel):
    eye_contact_percentage: float
    looking_away_count: int
    looking_down_count: int = 0
    looking_away_ranges: list[EyeContactRange] = []
    average_detection_confidence: float | None = None
    fallback_frame_count: int = 0
    no_detection_frame_count: int = 0


class PostureRange(BaseModel):
    start_time: float
    end_time: float
    duration: float


class PostureData(BaseModel):
    posture_score: float
    poor_posture_ranges: list[PostureRange] = []
    total_frames_analyzed: int = 0
    good_posture_count: int = 0
    average_detection_confidence: float | None = None
    fallback_frame_count: int = 0
    no_detection_frame_count: int = 0


class GestureRange(BaseModel):
    start_time: float
    end_time: float
    duration: float


class GestureData(BaseModel):
    gesture_frequency_count: int
    active_hand_percentage: float
    gesture_usage_classification: str  # "too_few", "average", "too_many"
    average_detection_confidence: float | None = None
    fallback_frame_count: int = 0
    no_detection_frame_count: int = 0
    gesture_active_ranges: list[GestureRange] = []
    session_duration_seconds: float = 0.0


class HeadMovementData(BaseModel):
    # None = no reliable landmark-derived head pose for this session; the UI
    # must show "unavailable" instead of a fabricated 100%. Only landmark
    # (FaceMesh solvePnP) pose produces a score; Haar face-box position
    # proxies are recorded in position_frame_count but never scored.
    head_movement_score: float | None = None
    excessive_movement_timestamps: list[float] = []
    excessive_movement_count: int = 0
    # Provenance / coverage (additive fields — existing stored documents
    # simply lack them and read as the defaults below).
    measurement_source: str = "unknown"  # "landmarks" | "position_proxy" | "insufficient_landmarks" | "none"
    landmark_frame_count: int = 0
    position_frame_count: int = 0
    pose_coverage_pct: float | None = None


class VisualAnalysisResult(BaseModel):
    eye_contact: EyeContactData
    posture: PostureData
    gesture: GestureData
    head_movement: HeadMovementData
    analyzed_at: datetime
    # Actual sampling geometry used for this analysis (additive: legacy
    # stored documents read as None and the UI shows generic wording).
    # face/head pass samples the raw video at EYE_CONTACT_SAMPLING_FPS;
    # posture/gesture/confidence run on the extracted-frame stream at
    # FRAME_SAMPLE_RATE_FPS.
    face_sampling_fps: float | None = None
    body_sampling_fps: float | None = None


class ConfidenceAnalysisResult(BaseModel):
    confidence_score: float
    label_distribution: str
    frames_analyzed: int
    frames_skipped: int
    # Framing-reliability inputs (recorded from MediaPipe landmark
    # visibility). Absent (None) on sessions analyzed before gating shipped;
    # gating only evaluates when at least one value is present so historical
    # scores are never silently changed.
    wrist_visibility_mean: float | None = None
    wrist_visible_frame_pct: float | None = None  # % of frames with both wrists > 0.3
    hip_visibility_mean: float | None = None


class ConfidenceAnalysisResponse(BaseModel):
    session_id: str
    status: SessionStatus
    confidence_analysis: ConfidenceAnalysisResult


# --- Fusion & Mistake Detection Models ---

class SessionSummary(BaseModel):
    """Lightweight per-session summary for the history/list views."""
    session_id: str
    original_filename: str
    upload_timestamp: datetime
    status: str
    file_size: int
    content_type: str = "video/mp4"
    has_fusion_report: bool = False
    smartspeak_index: float | None = None
    grade: str | None = None
    focus_goal: str | None = None


class SessionHistoryResponse(BaseModel):
    sessions: list[SessionSummary] = []
    total: int = 0


# --- Session comparison ---

class SessionMetricSnapshot(BaseModel):
    """Normalized metric values for one session, used for side-by-side comparison."""
    session_id: str
    original_filename: str
    upload_timestamp: datetime | None = None
    smartspeak_index: float | None = None
    grade: str | None = None
    eye_contact: float | None = None
    posture: float | None = None
    gesture_active: float | None = None
    head_movement: float | None = None
    wpm: float | None = None
    filler_count: int | None = None
    filler_ratio: float | None = None  # fillers per 100 words
    repetition_count: int | None = None
    long_pause_count: int | None = None
    longest_pause: float | None = None
    duration_seconds: float | None = None
    # ML delivery-confidence score (0-100) when gated in; None otherwise.
    confidence: float | None = None
    focus_goal: str | None = None


class SessionMetricDelta(BaseModel):
    metric: str
    label: str
    unit: str = ""
    older: float | None = None
    newer: float | None = None
    delta: float | None = None
    direction: str  # "improved" | "regressed" | "same" | "neutral"
    verdict: str    # short human summary of the change


class FocusGoalProgress(BaseModel):
    goal_metric: str
    goal_label: str
    older_value: float | None = None
    newer_value: float | None = None
    improved: bool
    summary: str


class SessionCompareResponse(BaseModel):
    older: SessionMetricSnapshot
    newer: SessionMetricSnapshot
    score_delta: float
    score_direction: str  # "improved" | "regressed" | "same"
    deltas: list[SessionMetricDelta]
    focus_goal_progress: FocusGoalProgress | None = None


class MistakeItem(BaseModel):
    timestamp: float
    category: str  # "speech", "visual", "compound"
    description: str
    severity: str  # "minor", "medium", "high"
    events: list[str] | None = None


class RewriteItem(BaseModel):
    """AI-suggested fluent rewrite of one flagged speech segment.

    The original transcript is never modified — this is a suggestion stored
    alongside it in fusion_report.rewrites.
    """
    original_segment: str
    rewritten_segment: str
    mistake_type: str  # "filler_word" | "repetition"
    timestamp: float   # matches the timestamp of the originating mistake


class ImprovementAction(BaseModel):
    """One prioritized coaching action derived from the session's real numbers."""
    metric: str          # "wpm", "fillers", "pauses", "repetitions", "eye_contact", "posture", "gestures", "head_movement"
    title: str           # short drill name
    drill: str           # concrete, numbers-driven instruction
    severity: float      # impact 0-100 (higher = further from target)
    current_value: float # this session's measured value
    target_value: float  # the value that removes the penalty


class FusionReportResult(BaseModel):
    mistakes: list[MistakeItem] = []
    smartspeak_index: float
    grade: str  # "Needs Practice", "Competent", "Polished", "Executive"
    verbal_score: float
    non_verbal_score: float
    ml_confidence_score: float
    speech_gesture_correlation: list[MistakeItem] = []
    improvement_plan: list[ImprovementAction] = []
    focus_goal: str | None = None          # metric key of the single worst metric
    previous_focus_goal: str | None = None # focus goal of the prior completed session
    # Higher-order delivery metrics: energy-curve peak placement, rhythm
    # entropy, momentum recovery after pauses. Empty for legacy/short sessions.
    delivery_dynamics: dict = {}
    # AI-suggested fluent rewrites of flagged speech segments (fillers,
    # repetitions). Empty when the rewrite model is unavailable or disabled.
    rewrites: list[RewriteItem] = []
    # Traceable, server-computed explanation of how every displayed score was
    # derived (weights, sub-scores, inputs, formulas, gating, grade mapping).
    # Produced by fusion_engine.compute_composite_scores — the frontend only
    # renders it, so there is exactly one scoring implementation.
    score_breakdown: dict = {}
    # Vocal tension indicator plus corroborating non-verbal cues. Informational
    # only: never part of smartspeak_index. Empty for legacy sessions.
    stress_analysis: dict = {}
    # How confident the speaker comes across, from eyes, voice, words and body
    # (app/services/confidence_score.py). An estimate, never part of the index.
    # Empty for legacy sessions or when too little could be measured.
    confidence_report: dict = {}
    analyzed_at: datetime


# --- Session Base & Document Models ---

class SessionBase(BaseModel):
    session_id: str
    original_filename: str
    upload_timestamp: datetime
    file_size: int
    content_type: str


class SessionDocument(SessionBase):
    status: SessionStatus = SessionStatus.UPLOADED
    error_reason: str | None = None
    processed_at: datetime | None = None
    audio_path: str | None = None
    frame_count: int | None = None
    file_path: str | None = None
    speech_analysis: SpeechAnalysisResult | None = None
    visual_analysis: VisualAnalysisResult | None = None
    confidence_analysis: ConfidenceAnalysisResult | None = None
    fusion_report: FusionReportResult | None = None
    # Person-profile scoping: which profile owns this session. Set at upload
    # time (Unassigned when the client sends none) and by the profile
    # migration for legacy documents.
    profile_id: str | None = None
    # True once retention has removed this session's media files. All
    # analytics (speech/visual/fusion, metrics, trends) are preserved; only
    # audio/video/frame files are gone.
    media_deleted: bool = False
    # Last live-practice snapshot sent with a live take's upload
    # (app/services/live_estimate.py). None for every other upload.
    live_estimate: dict | None = None


# --- Response Models ---

class UploadResponse(BaseModel):
    session_id: str
    status: SessionStatus
    message: str
    original_filename: str
    file_size: int
    upload_timestamp: datetime


class StageProgress(BaseModel):
    percent: float
    detail: str = ""
    updated_at: datetime | None = None


class StatusResponse(BaseModel):
    session_id: str
    status: SessionStatus
    original_filename: str
    upload_timestamp: datetime
    file_size: int
    content_type: str
    error_reason: str | None = None
    processed_at: datetime | None = None
    audio_path: str | None = None
    frame_count: int | None = None
    has_speech_analysis: bool = False
    has_visual_analysis: bool = False
    has_fusion_report: bool = False
    media_deleted: bool = False
    progress_stage: str | None = None
    speech_progress: StageProgress | None = None
    visual_progress: StageProgress | None = None
    # Media retention window in force, so the UI can say exactly when
    # video/audio/frames were (or will be) removed.
    retention_days: int | None = None
    # What live practice estimated while the take was recorded, for the
    # report's live-vs-final comparison. None unless it was a live take.
    live_estimate: dict | None = None


class SpeechAnalysisResponse(BaseModel):
    session_id: str
    status: SessionStatus
    speech_analysis: SpeechAnalysisResult


class VisualAnalysisResponse(BaseModel):
    session_id: str
    status: SessionStatus
    visual_analysis: VisualAnalysisResult


class FusionReportResponse(BaseModel):
    session_id: str
    status: SessionStatus
    fusion_report: FusionReportResult
    # True when AI rewrites are still being generated in the background for
    # this report (they run off the GET path). Clients may poll until false.
    rewrites_pending: bool = False



# --- Human ratings and labels (model calibration data) ---

class TakeRatingRequest(BaseModel):
    """How a take felt (self) or came across (observer), on 1-5 scales."""
    felt_tension: int | None = Field(default=None, ge=1, le=5)
    felt_confidence: int | None = Field(default=None, ge=1, le=5)
    rater: str = Field(default="self", pattern="^(self|observer)$")
    rater_name: str | None = Field(default=None, max_length=40)


class TakeRating(TakeRatingRequest):
    created_at: datetime


class TakeRatingsResponse(BaseModel):
    session_id: str
    ratings: list[TakeRating] = []


class PostureLabelRequest(BaseModel):
    session_id: str
    frame: str = Field(pattern=r"^frame_\d{4}\.jpg$")
    label: str = Field(pattern="^(good|poor|skip)$")


class ConfidenceLabelRequest(BaseModel):
    session_id: str
    start: float = Field(ge=0)
    end: float = Field(gt=0)
    label: str = Field(pattern="^(low|neutral|confident|skip)$")
