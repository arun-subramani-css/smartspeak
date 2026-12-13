"""
Practice drills: catalogue, impromptu questions, results and per-profile
progress (personal bests, attempts, pass counts, daily streak).

The drills themselves run over the live WebSocket (start message with a
`drill`); this router only stores and summarizes their results, which are
kept in data/drill_results.json, scoped by profile.
"""
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.db.mongodb import MongoDB
from app.services.drills import DRILLS, catalog, random_question, streak_days

router = APIRouter(prefix="/api/v1/drills", tags=["Practice drills"])


class DrillResultRequest(BaseModel):
    profile_id: str = Field(min_length=1, max_length=64)
    drill_id: str
    score: int = Field(ge=0, le=100)
    passed: bool
    duration: float = Field(ge=0, le=600)
    local_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    question: Optional[str] = Field(default=None, max_length=300)
    details: Dict[str, Any] = Field(default_factory=dict)


def _results():
    return MongoDB.get_collection("drill_results")


@router.get("")
async def list_drills():
    return {"drills": catalog()}


@router.get("/question")
async def get_question(exclude: str = Query("", description="comma-separated question ids to avoid")):
    return random_question([x for x in exclude.split(",") if x])


@router.post("/results", status_code=status.HTTP_201_CREATED)
async def save_result(body: DrillResultRequest):
    if body.drill_id not in DRILLS:
        raise HTTPException(status_code=400, detail=f"Unknown drill '{body.drill_id}'.")
    previous = await _results().find({"profile_id": body.profile_id, "drill_id": body.drill_id}).to_list(length=None)
    best_before = max((r["score"] for r in previous), default=None)
    # Keep the stored details small: drop long lists, keep scalars and short lists.
    details = {k: v for k, v in body.details.items()
               if isinstance(v, (int, float, str, bool, type(None))) or (isinstance(v, list) and len(v) <= 10)}
    doc = {
        "result_id": uuid.uuid4().hex,
        **body.model_dump(exclude={"details"}),
        "details": details,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await _results().insert_one(doc)
    return {
        "result": doc,
        "personal_best": best_before is None or body.score > best_before,
        "previous_best": best_before,
    }


@router.get("/summary")
async def summary(profile_id: str = Query(..., min_length=1), today: str = Query(..., pattern=r"^\d{4}-\d{2}-\d{2}$")):
    rows: List[Dict[str, Any]] = await _results().find({"profile_id": profile_id}).to_list(length=None)
    rows.sort(key=lambda r: r.get("created_at", ""), reverse=True)
    per_drill = {}
    for drill_id in DRILLS:
        mine = [r for r in rows if r["drill_id"] == drill_id]
        per_drill[drill_id] = {
            "attempts": len(mine),
            "passes": sum(1 for r in mine if r["passed"]),
            "best": max((r["score"] for r in mine), default=None),
            "last": mine[0]["score"] if mine else None,
            "last_at": mine[0]["created_at"] if mine else None,
        }
    return {
        "profile_id": profile_id,
        "total_attempts": len(rows),
        "today_count": sum(1 for r in rows if r.get("local_date") == today),
        "streak_days": streak_days([r.get("local_date") for r in rows], today),
        "drills": per_drill,
        "recent": [
            {k: r.get(k) for k in ("result_id", "drill_id", "score", "passed", "duration", "question", "created_at", "local_date")}
            for r in rows[:10]
        ],
    }
