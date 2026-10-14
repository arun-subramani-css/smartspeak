"""Person-profile endpoints (create / list / rename / delete).

Profiles are the scoping container for all person-specific data: history,
trends, compare, previous focus goals and new uploads are filtered by
profile_id. Profiles are a scoping/ownership boundary for the app UI — they
are not an authentication mechanism.
"""
import logging

from fastapi import APIRouter, status

from app.models.profile import (
    ProfileCreateRequest,
    ProfileDeleteResponse,
    ProfileListResponse,
    ProfileResponse,
    ProfileSummaryResponse,
    ProfileUpdateRequest,
)
from app.services import profile_service, profile_stats

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/profiles", tags=["Profiles"])


@router.get("", response_model=ProfileListResponse)
async def list_profiles():
    """All profiles in deterministic creation order (for the picker)."""
    profiles = await profile_service.list_profiles()
    return ProfileListResponse(
        profiles=[ProfileResponse(**p) for p in profiles],
        total=len(profiles),
    )


@router.post("", response_model=ProfileResponse, status_code=status.HTTP_201_CREATED)
async def create_profile(body: ProfileCreateRequest):
    """Create a profile. 400 for empty/overlong names, 409 for duplicates."""
    prof = await profile_service.create_profile(body.name)
    return ProfileResponse(**prof)


@router.get("/{profile_id}/summary", response_model=ProfileSummaryResponse)
async def profile_summary(profile_id: str):
    """Progress summary for one profile (Part 2).

    Session count (completed analyses, including sessions whose media was
    deleted), latest / best / last-3 average index, change vs previous,
    key-metric latest-vs-previous chips (compare_service semantics), and
    the current focus goal plus whether the previous goal was met.
    404 for unknown profile ids.
    """
    profile = await profile_service.get_profile(profile_id)  # 404 when unknown
    return ProfileSummaryResponse(**await profile_stats.build_profile_summary(profile))


@router.patch("/{profile_id}", response_model=ProfileResponse)
async def rename_profile(profile_id: str, body: ProfileUpdateRequest):
    """Rename a profile. 404 unknown id, 400 invalid name, 409 duplicate name."""
    prof = await profile_service.rename_profile(profile_id, body.name)
    return ProfileResponse(**prof)


@router.delete("/{profile_id}", response_model=ProfileDeleteResponse)
async def delete_profile(profile_id: str):
    """Delete a profile using the approved policy (B): its sessions are
    reassigned to the Unassigned profile — reports and history are kept.

    404 for unknown ids; 400 when trying to delete Unassigned itself.
    """
    result = await profile_service.delete_profile(profile_id)
    return ProfileDeleteResponse(**result)
