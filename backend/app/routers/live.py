"""
Live practice WebSocket: /api/v1/live/ws

Protocol (JSON text messages):
  client -> {"type": "start", "drill"?: {"id": "no_filler"|"pace_ladder"|"eye_hold"|"impromptu", "question"?: str}}
  server -> {"type": "ready"}                 models loaded, start streaming
  client -> {"type": "frame", "t": 1.25, "data": "<base64 jpeg>"}
  client -> {"type": "audio", "t0": 3.0, "data": "<base64 pcm16le, 16 kHz mono>"}
  server -> {"type": "update", ...snapshot}   after each audio chunk, ~1/s for video
  client -> {"type": "stop"}
  server -> {"type": "final", ...snapshot}    then the socket closes

Frames are dropped while the previous one is still being analyzed (the live
view only needs the latest), audio is queued and never dropped. The browser
records the take at the same time and uploads it for the full report.
"""
import asyncio
import base64
import binascii
import logging
from concurrent.futures import ThreadPoolExecutor

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.services.drills import parse_drill
from app.services.live_analyzer import LiveSession

logger = logging.getLogger("smartspeak.live")
router = APIRouter(prefix="/api/v1/live", tags=["Live practice"])

MAX_FRAME_BYTES = 2 * 1024 * 1024
MAX_AUDIO_BYTES = 16000 * 2 * 15          # 15 s of pcm16 per chunk
MAX_SESSION_SECONDS = 20 * 60
UPDATE_INTERVAL_S = 1.0

# Tests swap this for a fake transcriber so no speech model is loaded.
session_factory = LiveSession


@router.websocket("/ws")
async def live_ws(ws: WebSocket):
    await ws.accept()
    loop = asyncio.get_running_loop()
    frame_pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="live-frames")
    audio_pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="live-audio")
    send_lock = asyncio.Lock()
    session = None
    frame_busy = False
    last_update = 0.0
    audio_queue: asyncio.Queue = asyncio.Queue()
    audio_task = None

    async def send(message):
        async with send_lock:
            await ws.send_json(message)

    async def push_update(kind="update"):
        nonlocal last_update
        last_update = loop.time()
        snap = await loop.run_in_executor(audio_pool if kind == "final" else frame_pool, session.snapshot)
        await send({"type": kind, **snap})

    async def audio_worker():
        while True:
            item = await audio_queue.get()
            if item is None:
                return
            pcm, t0 = item
            await loop.run_in_executor(audio_pool, session.process_audio, pcm, t0)
            await push_update()

    async def handle_frame(data: bytes, t: float):
        nonlocal frame_busy
        try:
            await loop.run_in_executor(frame_pool, session.process_frame, data, t)
            if loop.time() - last_update >= UPDATE_INTERVAL_S:
                await push_update()
        except Exception as exc:
            logger.warning(f"Live frame failed: {exc}")
        finally:
            frame_busy = False

    def decode(payload, limit):
        try:
            raw = base64.b64decode(payload or "", validate=True)
        except (binascii.Error, ValueError):
            return None
        return raw if 0 < len(raw) <= limit else None

    try:
        while True:
            msg = await ws.receive_json()
            kind = msg.get("type")

            if kind == "start":
                if session is None:
                    session = session_factory()
                    session.drill = parse_drill(msg.get("drill"))
                    await loop.run_in_executor(frame_pool, session.warm_up)
                    audio_task = asyncio.create_task(audio_worker())
                await send({"type": "ready"})

            elif session is None:
                await send({"type": "error", "message": "Send a start message first."})

            elif kind == "frame":
                t = float(msg.get("t") or 0.0)
                if t > MAX_SESSION_SECONDS:
                    continue
                data = decode(msg.get("data"), MAX_FRAME_BYTES)
                if data is not None and not frame_busy:
                    frame_busy = True
                    asyncio.create_task(handle_frame(data, t))

            elif kind == "audio":
                t0 = float(msg.get("t0") or 0.0)
                data = decode(msg.get("data"), MAX_AUDIO_BYTES)
                if data is not None and t0 <= MAX_SESSION_SECONDS:
                    await audio_queue.put((data, t0))

            elif kind == "stop":
                await audio_queue.put(None)
                if audio_task:
                    await audio_task
                    audio_task = None
                await push_update("final")
                await ws.close()
                return

    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.warning(f"Live session ended with an error: {exc}")
        try:
            await ws.send_json({"type": "error", "message": "Live analysis stopped unexpectedly."})
            await ws.close()
        except Exception:
            pass
    finally:
        if audio_task and not audio_task.done():
            audio_task.cancel()
        if session is not None:
            frame_pool.submit(session.close)
        frame_pool.shutdown(wait=False)
        audio_pool.shutdown(wait=False)
