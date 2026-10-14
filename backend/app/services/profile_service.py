"""Person-profile CRUD + migration services.

All functions are async and operate through the shared local document
database (Database.get_collection("profiles") / ("sessions")).

Documented validation & conflict policy:
- Name must be non-empty after stripping whitespace and <= 50 characters
  (HTTP 400 otherwise).
- Names are unique case-insensitively ("Bob" == "bob"); a violating create or
  rename returns HTTP 409 with a clear message.
- HTTP 404 for unknown profile ids (create is id generation, never 409).
- HTTP 400 when attempting to delete or rename the reserved "Unassigned"
  profile (it is the migration/default sink and must stay discoverable by
  its reserved name).

Profile deletion policy (approved option B): sessions are NOT deleted. They
are reassigned to the Unassigned profile and the profile document is removed,
so reports, history and trends remain available.
"""
from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import HTTPException, status

from app.db.database import Database
from app.models.profile import (
    MAX_PROFILE_NAME_LENGTH,
    UNASSIGNED_PROFILE_NAME,
)

logger = logging.getLogger(__name__)


def _profiles_col():
    return Database.get_collection("profiles")


def _sessions_col():
    return Database.get_collection("sessions")


def validate_profile_name(raw_name: str) -> str:
    """Strip and validate a profile name per the documented policy."""
    name = (raw_name or "").strip()
    if not name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Profile name cannot be empty.",
        )
    if len(name) > MAX_PROFILE_NAME_LENGTH:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Profile name must be {MAX_PROFILE_NAME_LENGTH} characters or fewer.",
        )
    return name


async def _find_by_name(name: str) -> Optional[Dict[str, Any]]:
    """Case-insensitive exact-name lookup (local store has no $regex)."""
    wanted = name.casefold()
    for prof in await _profiles_col().find({}).to_list():
        if str(prof.get("name", "")).casefold() == wanted:
            return prof
    return None


async def _find_unassigned() -> Optional[Dict[str, Any]]:
    return await _find_by_name(UNASSIGNED_PROFILE_NAME)


async def get_profile(profile_id: str) -> Dict[str, Any]:
    prof = await _profiles_col().find_one({"profile_id": profile_id})
    if prof is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Profile not found.",
        )
    return prof


async def profile_exists(profile_id: str) -> bool:
    return await _profiles_col().find_one({"profile_id": profile_id}) is not None


async def list_profiles() -> List[Dict[str, Any]]:
    profiles = await _profiles_col().find({}).to_list()
    # Defensive shape filter: only real profile documents count (a shared
    # collection in tests may also hold non-profile docs).
    profiles = [
        p for p in profiles
        if p.get("profile_id") and p.get("name") is not None
    ]
    # Deterministic ordering: creation time, then id for ties.
    profiles.sort(key=lambda p: (str(p.get("created_at", "")), p.get("profile_id", "")))
    return profiles


async def create_profile(raw_name: str) -> Dict[str, Any]:
    name = validate_profile_name(raw_name)
    if await _find_by_name(name) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f'A profile named "{name}" already exists. Choose a different name.',
        )
    doc = {
        "profile_id": str(uuid.uuid4()),
        "name": name,
        "created_at": datetime.now(timezone.utc),
    }
    await _profiles_col().insert_one(doc)
    logger.info("Profile created: %s", doc["profile_id"])
    return doc


async def rename_profile(profile_id: str, raw_name: str) -> Dict[str, Any]:
    name = validate_profile_name(raw_name)
    prof = await get_profile(profile_id)
    if str(prof.get("name", "")).casefold() == UNASSIGNED_PROFILE_NAME.casefold():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f'The default "{UNASSIGNED_PROFILE_NAME}" profile cannot be renamed.',
        )
    clash = await _find_by_name(name)
    if clash is not None and clash.get("profile_id") != profile_id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f'A profile named "{name}" already exists. Choose a different name.',
        )
    await _profiles_col().update_one(
        {"profile_id": profile_id}, {"$set": {"name": name}}
    )
    prof["name"] = name
    return prof


async def get_or_create_unassigned() -> Dict[str, Any]:
    """Return the reserved Unassigned profile, creating it on first use.

    This is the only auto-creation path: sessions uploaded without an explicit
    profile and legacy sessions during migration land here — never on an
    arbitrary person's profile.
    """
    existing = await _find_unassigned()
    if existing is not None:
        return existing
    doc = {
        "profile_id": str(uuid.uuid4()),
        "name": UNASSIGNED_PROFILE_NAME,
        "created_at": datetime.now(timezone.utc),
    }
    await _profiles_col().insert_one(doc)
    logger.info("Default '%s' profile created.", UNASSIGNED_PROFILE_NAME)
    return doc


async def delete_profile(profile_id: str) -> Dict[str, Any]:
    """Delete a profile (approved policy B).

    Sessions are reassigned to Unassigned; only the profile document is
    removed. Reports, metrics and trend history are preserved. The reserved
    Unassigned profile itself cannot be deleted (HTTP 400).
    """
    prof = await get_profile(profile_id)
    if str(prof.get("name", "")).casefold() == UNASSIGNED_PROFILE_NAME.casefold():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f'The default "{UNASSIGNED_PROFILE_NAME}" profile cannot be deleted.',
        )

    unassigned = await get_or_create_unassigned()

    # Reassign this profile's sessions to Unassigned (preserve all data).
    reassigned = 0
    sessions = await _sessions_col().find({"profile_id": profile_id}).to_list()
    for doc in sessions:
        await _sessions_col().update_one(
            {"session_id": doc["session_id"]},
            {"$set": {"profile_id": unassigned["profile_id"]}},
        )
        reassigned += 1

    await _profiles_col().delete_one({"profile_id": profile_id})
    logger.info(
        "Profile %s deleted; %d session(s) moved to %s.",
        profile_id, reassigned, unassigned["profile_id"],
    )
    return {
        "profile_id": profile_id,
        "status": "deleted",
        "reassigned_sessions": reassigned,
        "unassigned_profile_id": unassigned["profile_id"],
    }


async def resolve_profile_id(profile_id: Optional[str]) -> str:
    """Validate an externally supplied profile_id for session creation.

    - None/"" -> Unassigned (backward-compatible default for clients that do
      not send a profile; this is the documented sink, not an arbitrary
      profile).
    - Unknown id -> HTTP 400. Sessions are never silently assigned to an
      unrelated profile.
    """
    if not profile_id:
        unassigned = await get_or_create_unassigned()
        return str(unassigned["profile_id"])
    if not await profile_exists(profile_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unknown profile_id. Create the profile before uploading to it.",
        )
    return profile_id


async def run_profile_migration() -> Dict[str, Any]:
    """Idempotent one-time migration + startup safety net.

    1. Ensures the Unassigned profile exists.
    2. Reassigns every session without a *valid* profile_id (missing OR
       dangling to a deleted profile) to Unassigned.

    Repeat runs are no-ops once data is migrated; nothing else on the
    document (metrics, reports, timestamps, profile links of valid profiles)
    is touched.
    """
    unassigned = await get_or_create_unassigned()
    unassigned_id = str(unassigned["profile_id"])

    valid_ids = {str(p["profile_id"]) for p in await list_profiles()}

    reassigned = 0
    for doc in await _sessions_col().find({}).to_list():
        if not doc.get("session_id"):
            continue  # not a session document
        pid = doc.get("profile_id")
        if pid and pid in valid_ids:
            continue
        await _sessions_col().update_one(
            {"session_id": doc["session_id"]},
            {"$set": {"profile_id": unassigned_id}},
        )
        reassigned += 1

    if reassigned:
        logger.info(
            "Profile migration: reassigned %d session(s) to %s.",
            reassigned, unassigned_id,
        )
    return {
        "unassigned_profile_id": unassigned_id,
        "reassigned_sessions": reassigned,
    }
