"""Person-profile (speaker) models.

A profile is the first-class container for sessions: every person-specific
view (history list, trends, compare, previous focus goal, upload) is scoped
by profile_id. A special ``Unassigned`` profile is the migration sink for
legacy sessions with no profile.
"""
from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, Field

from app.models.session import FocusGoalProgress, SessionMetricSnapshot

# Reserved profile name: the default sink for sessions that arrive without a
# profile (legacy sessions and clients that don't send profile_id). It cannot
# be deleted, so there is always a valid target when sessions are reassigned.
UNASSIGNED_PROFILE_NAME = "Unassigned"

MAX_PROFILE_NAME_LENGTH = 50


class ProfileDocument(BaseModel):
    profile_id: str
    name: str
    created_at: datetime = Field(default_factory=lambda: datetime.now())


class ProfileCreateRequest(BaseModel):
    name: str


class ProfileUpdateRequest(BaseModel):
    name: str


class ProfileResponse(BaseModel):
    profile_id: str
    name: str
    created_at: datetime


class ProfileListResponse(BaseModel):
    profiles: List[ProfileResponse]
    total: int


class ProfileDeleteResponse(BaseModel):
    profile_id: str
    status: str  # "deleted"
    # Sessions moved to the Unassigned profile (profile-deletion policy B:
    # sessions are preserved, only the profile link changes).
    reassigned_sessions: int
    unassigned_profile_id: Optional[str] = None


class ProfileMetricChip(BaseModel):
    """One key metric, latest session vs the previous one (STEP 2).

    direction reuses compare_service verdicts: "improved" | "regressed" |
    "same", plus "unavailable" when either side lacks the metric.
    """
    metric: str
    label: str
    unit: str = ""
    latest: Optional[float] = None
    previous: Optional[float] = None
    delta: Optional[float] = None
    direction: str = "unavailable"
    verdict: Optional[str] = None


class ProfileSummaryResponse(BaseModel):
    """GET /profiles/{id}/summary — progress overview for one profile."""
    profile_id: str
    name: str
    # Completed sessions (fusion report present) owned by this profile.
    session_count: int
    latest: Optional[SessionMetricSnapshot] = None
    previous: Optional[SessionMetricSnapshot] = None
    latest_index: Optional[float] = None
    best_index: Optional[float] = None
    last3_average: Optional[float] = None
    change_vs_previous: Optional[float] = None
    metrics: List[ProfileMetricChip]
    # Current focus goal = the latest session's goal; focus_goal_met reports
    # whether the goal set before it was achieved (approved STEP 0 semantics).
    focus_goal: Optional[str] = None
    focus_goal_progress: Optional[FocusGoalProgress] = None
    focus_goal_met: Optional[bool] = None


class ScoreboardRow(BaseModel):
    """One profile's aggregate ranking row. Aggregates only — no session ids
    or filenames, so the scoreboard never exposes session-level data across
    profiles."""
    rank: int
    profile_id: str
    name: str
    sessions_counted: int      # eligible (reliable) sessions
    sessions_excluded: int     # excluded by the reliability rule
    latest: Optional[float] = None
    best: Optional[float] = None
    last3_average: Optional[float] = None
    change_vs_previous: Optional[float] = None
    # Counted sessions analyzed before the head-movement pipeline fix (no
    # landmark_frame_count) — surfaced as a caveat, not excluded (STEP 0c).
    pre_fix_sessions: int = 0


class ScoreboardResponse(BaseModel):
    rows: List[ScoreboardRow]
    min_sessions: int
    profiles_considered: int        # non-Unassigned profiles examined
    profiles_below_minimum: int     # hidden for having < min eligible sessions
