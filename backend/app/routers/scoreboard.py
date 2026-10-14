"""Scoreboard endpoint (Part 3): ranked profile aggregates.

GET /api/v1/scoreboard returns one row per eligible profile: rank, name,
sessions counted, sessions excluded by the visual-reliability rule, latest /
best / last-3-average SmartSpeak Index and change vs previous.

Only aggregates and profile names are exposed — no session ids, filenames
or metrics belonging to a specific session, so the scoreboard never becomes
a cross-profile session view (cross-profile compare stays refused). Rows
are driven by the profiles collection: Unassigned is skipped and deleted
profiles disappear.
"""
from fastapi import APIRouter

from app.models.profile import ScoreboardResponse
from app.services.profile_stats import build_scoreboard

router = APIRouter(prefix="/api/v1", tags=["Scoreboard"])


@router.get("/scoreboard", response_model=ScoreboardResponse)
async def get_scoreboard():
    """Ranked cross-profile aggregates over eligible (reliable) sessions."""
    return ScoreboardResponse(**await build_scoreboard())
