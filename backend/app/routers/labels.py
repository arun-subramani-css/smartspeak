"""
Human ratings and labels that calibrate SmartSpeak's models.

* Take ratings  — after a take, the speaker (or an observer) rates how tense
  it felt and how confident it came across, 1-5. Used to validate the vocal
  tension score (scripts/calibrate_vocal_tension.py).
* Posture labels — Good / Poor on sampled frames from many people, for
  retraining the posture classifier (scripts/retrain_posture.py).
* Confidence labels — Low / Neutral / Confident on 10-second clips, for a
  confidence model that does not need visible hands
  (scripts/retrain_confidence.py).

Labels live in data/labels.json, ratings on the session document. Sampling
rotates across profiles so the data covers many people, not many frames
of one person.
"""
from datetime import datetime, timezone
from itertools import zip_longest
from typing import Any, Dict, List

from fastapi import APIRouter, HTTPException, Query, status

from app.config import settings
from app.db.mongodb import MongoDB
from app.models.session import (
    ConfidenceLabelRequest,
    PostureLabelRequest,
    TakeRating,
    TakeRatingRequest,
    TakeRatingsResponse,
)
from app.routers.media import _find_session_video

router = APIRouter(prefix="/api/v1", tags=["Ratings and labels"])

FRAMES_PER_SESSION = 10      # spread across the take, never consecutive frames
SEGMENTS_PER_SESSION = 6
SEGMENT_SECONDS = 10.0

# What "enough data" means for each calibration (shown on the labeling page).
TARGETS = {
    "rated_takes": {"items": 40, "people": 8},
    "posture_frames": {"items": 500, "people": 15},
    "confidence_clips": {"items": 300, "people": 15},
}


def _labels():
    return MongoDB.get_collection("labels")


async def _all(collection, query=None) -> List[Dict[str, Any]]:
    return await collection.find(query or {}).to_list(length=None)


# ------------------------------------------------------------------ ratings
@router.post("/sessions/{session_id}/ratings", response_model=TakeRatingsResponse, status_code=status.HTTP_201_CREATED)
async def add_rating(session_id: str, body: TakeRatingRequest):
    if body.felt_tension is None and body.felt_confidence is None:
        raise HTTPException(status_code=400, detail="Rate at least one of tension or confidence.")
    sessions = MongoDB.get_collection("sessions")
    doc = await sessions.find_one({"session_id": session_id})
    if not doc:
        raise HTTPException(status_code=404, detail=f"Session '{session_id}' was not found.")
    ratings = list(doc.get("ratings") or [])
    entry = TakeRating(**body.model_dump(), created_at=datetime.now(timezone.utc)).model_dump(mode="json")
    # One self-rating per take: a new one replaces the previous self-rating.
    if body.rater == "self":
        ratings = [r for r in ratings if r.get("rater") != "self"]
    ratings.append(entry)
    await sessions.update_one({"session_id": session_id}, {"$set": {"ratings": ratings}})
    return TakeRatingsResponse(session_id=session_id, ratings=ratings)


@router.get("/sessions/{session_id}/ratings", response_model=TakeRatingsResponse)
async def get_ratings(session_id: str):
    doc = await MongoDB.get_collection("sessions").find_one({"session_id": session_id})
    if not doc:
        raise HTTPException(status_code=404, detail=f"Session '{session_id}' was not found.")
    return TakeRatingsResponse(session_id=session_id, ratings=doc.get("ratings") or [])


# ----------------------------------------------------------------- sampling
def _round_robin(groups: Dict[str, List[Any]], count: int) -> List[Any]:
    """Interleave per-profile lists so consecutive items come from different people."""
    out = []
    for row in zip_longest(*groups.values()):
        out.extend(x for x in row if x is not None)
        if len(out) >= count:
            break
    return out[:count]


def _spread(items: List[Any], k: int) -> List[Any]:
    if len(items) <= k:
        return items
    step = len(items) / k
    return [items[int(i * step)] for i in range(k)]


def _session_duration(doc: Dict[str, Any]) -> float:
    words = ((doc.get("speech_analysis") or {}).get("words")) or []
    end = max((float(w.get("end") or 0) for w in words), default=0.0)
    gesture = ((doc.get("visual_analysis") or {}).get("gesture")) or {}
    return max(end, float(gesture.get("session_duration_seconds") or 0.0))


@router.get("/labeling/posture/next")
async def next_posture_frames(count: int = Query(12, ge=1, le=50)):
    done = {d["label_id"] for d in await _all(_labels(), {"kind": "posture"})}
    groups: Dict[str, List[Dict[str, Any]]] = {}
    for doc in await _all(MongoDB.get_collection("sessions")):
        sid = doc.get("session_id")
        frames_dir = settings.processed_dir / sid / "frames"
        if not sid or doc.get("media_deleted") or not frames_dir.is_dir():
            continue
        frames = sorted(p.name for p in frames_dir.glob("frame_*.jpg"))
        picks = [f for f in _spread(frames, FRAMES_PER_SESSION) if f"posture:{sid}:{f}" not in done]
        if picks:
            groups.setdefault(doc.get("profile_id") or "unassigned", []).extend(
                {"session_id": sid, "frame": f, "url": f"/data/processed/{sid}/frames/{f}"} for f in picks
            )
    return {"items": _round_robin(groups, count)}


@router.post("/labeling/posture", status_code=status.HTTP_201_CREATED)
async def save_posture_label(body: PostureLabelRequest):
    doc = await MongoDB.get_collection("sessions").find_one({"session_id": body.session_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Session not found.")
    if not (settings.processed_dir / body.session_id / "frames" / body.frame).exists():
        raise HTTPException(status_code=404, detail="That frame is no longer on disk.")
    await _labels().insert_one({
        "label_id": f"posture:{body.session_id}:{body.frame}",
        "kind": "posture",
        "session_id": body.session_id,
        "profile_id": doc.get("profile_id"),
        "frame": body.frame,
        "label": body.label,
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    return {"ok": True}


@router.get("/labeling/confidence/next")
async def next_confidence_clip():
    done = {d["label_id"] for d in await _all(_labels(), {"kind": "confidence"})}
    groups: Dict[str, List[Dict[str, Any]]] = {}
    for doc in await _all(MongoDB.get_collection("sessions")):
        sid = doc.get("session_id")
        if not sid or doc.get("media_deleted") or _find_session_video(sid) is None:
            continue
        duration = _session_duration(doc)
        if duration < SEGMENT_SECONDS:
            continue
        starts = [i * SEGMENT_SECONDS for i in range(int(duration // SEGMENT_SECONDS))]
        picks = [s for s in _spread(starts, SEGMENTS_PER_SESSION) if f"confidence:{sid}:{s:.0f}" not in done]
        if picks:
            groups.setdefault(doc.get("profile_id") or "unassigned", []).extend(
                {"session_id": sid, "start": s, "end": s + SEGMENT_SECONDS,
                 "video_url": f"/api/v1/sessions/{sid}/video"} for s in picks
            )
    items = _round_robin(groups, 1)
    return {"item": items[0] if items else None}


@router.post("/labeling/confidence", status_code=status.HTTP_201_CREATED)
async def save_confidence_label(body: ConfidenceLabelRequest):
    if body.end <= body.start:
        raise HTTPException(status_code=400, detail="end must be after start.")
    doc = await MongoDB.get_collection("sessions").find_one({"session_id": body.session_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Session not found.")
    await _labels().insert_one({
        "label_id": f"confidence:{body.session_id}:{body.start:.0f}",
        "kind": "confidence",
        "session_id": body.session_id,
        "profile_id": doc.get("profile_id"),
        "start": body.start,
        "end": body.end,
        "label": body.label,
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    return {"ok": True}


@router.get("/labeling/stats")
async def labeling_stats():
    labels = await _all(_labels())
    sessions = await _all(MongoDB.get_collection("sessions"))

    def summarize(rows, profile_key="profile_id"):
        return {"items": len(rows), "people": len({r.get(profile_key) for r in rows if r.get(profile_key)})}

    rated = [s for s in sessions if any(r.get("felt_tension") for r in (s.get("ratings") or []))]
    posture = [lb for lb in labels if lb.get("kind") == "posture" and lb.get("label") != "skip"]
    confidence = [lb for lb in labels if lb.get("kind") == "confidence" and lb.get("label") != "skip"]
    return {
        "rated_takes": {**summarize(rated), "target": TARGETS["rated_takes"]},
        "posture_frames": {**summarize(posture), "target": TARGETS["posture_frames"]},
        "confidence_clips": {**summarize(confidence), "target": TARGETS["confidence_clips"]},
    }
