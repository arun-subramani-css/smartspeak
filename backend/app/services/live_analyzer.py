"""
Live practice analysis.

While the speaker records, the browser streams ~4 frames per second and
~3-second 16 kHz audio chunks over a WebSocket. This module turns that stream
into a running report using the SAME building blocks as the offline pipeline:

  * video  : MediaPipe FaceMesh head pose (solvePnP), baseline-relative eye
             contact, the trained posture classifier (threshold fallback),
             MediaPipe Hands activity, velocity-based head movement;
  * speech : faster-whisper on each chunk with word timestamps, then the
             offline filler / WPM / pause / repetition detectors over all
             words so far;
  * score  : fusion_engine.compute_composite_scores and detect_mistakes.

Live numbers are an estimate of where the take is heading: frames are
sampled more sparsely than the offline pass, chunk boundaries can split a
word, and there is no confidence model. The full report is still produced
from the recorded file when the take ends.
"""
from __future__ import annotations

import logging
import math
import threading
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

import numpy as np

from app.config import settings
from app.models.session import WordTimestamp

logger = logging.getLogger("smartspeak.live")

AUDIO_SAMPLE_RATE = 16000
# Classic absolute thresholds used before enough samples exist for a
# speaker-relative baseline (same values as the offline per-frame pass).
ABS_DOWN_PITCH = -12.0
ABS_AWAY_DEG = 15.0
BASELINE_MIN_SAMPLES = 8
NUDGE_WINDOW_SECONDS = 3.0
FILLER_PROMPT = "Transcribe speech accurately including natural pauses and filler words like um and uh."

Transcriber = Callable[[np.ndarray, str], List[Tuple[str, float, float, Optional[float]]]]


def whisper_transcriber(audio: np.ndarray, prompt: str) -> List[Tuple[str, float, float, Optional[float]]]:
    """faster-whisper on an in-memory 16 kHz float32 chunk (times relative to the chunk)."""
    from app.services.speech_analyzer import _get_faster_model

    model = _get_faster_model(settings.WHISPER_MODEL)
    segments, _info = model.transcribe(
        audio,
        language="en",
        beam_size=1,
        # Single greedy pass: temperature fallback re-decodes looping chunks
        # several times (10-17 s per 3 s chunk), far over the live budget.
        # Loops are cleaned up by sanitize_chunk_words instead.
        temperature=0.0,
        condition_on_previous_text=False,
        word_timestamps=True,
        vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 300, "speech_pad_ms": 300},
        initial_prompt=prompt,
    )
    out = []
    for seg in segments:
        for w in (getattr(seg, "words", None) or []):
            text = (getattr(w, "word", "") or "").strip()
            if text:
                out.append((text, float(w.start), float(w.end), getattr(w, "probability", None)))
    return out


MAX_WORDS_PER_SECOND = 6.0   # faster than any real speaker
MAX_SAME_WORD_RUN = 2         # keeps genuine stutters ("I I"), drops loops


def sanitize_chunk_words(found, chunk_seconds: float):
    """Guards against Whisper hallucination loops on short chunks: collapse
    runs of one repeated word to MAX_SAME_WORD_RUN and cap the chunk at a
    humanly possible word rate."""
    out = []
    prev, run = None, 0
    for item in found:
        key = "".join(ch for ch in str(item[0]).lower() if ch.isalnum())
        if not key:  # punctuation-only tokens ("." "-") are not words
            continue
        run = run + 1 if key == prev else 1
        prev = key
        if run <= MAX_SAME_WORD_RUN:
            out.append(item)
    cap = max(1, int(MAX_WORDS_PER_SECOND * chunk_seconds))
    return out[:cap]


def _merge_ranges(samples: Sequence[Tuple[float, str]], target: Callable[[str], bool],
                  min_duration: float, step: float) -> List[Dict[str, Any]]:
    """Runs of consecutive samples matching `target`, kept when long enough."""
    ranges: List[Dict[str, Any]] = []
    start = None
    cat = None
    last_t = None
    for t, c in samples:
        if target(c):
            if start is None:
                start, cat = t, c
            last_t = t
        else:
            if start is not None:
                ranges.append((start, last_t + step, cat))
                start = None
    if start is not None:
        ranges.append((start, last_t + step, cat))
    return [
        {"start_time": round(s, 2), "end_time": round(e, 2), "duration": round(e - s, 2), "category": c}
        for s, e, c in ranges if e - s >= min_duration
    ]


class LiveSession:
    """State for one live take. process_frame runs on one worker thread (the
    MediaPipe graphs are not thread-safe), process_audio on another; the
    lock guards the shared measurement lists."""

    def __init__(self, transcriber: Optional[Transcriber] = None, frame_step: float = 0.25):
        self.transcriber = transcriber or whisper_transcriber
        self.frame_step = frame_step
        self._lock = threading.Lock()
        self._face_mesh = None
        self._pose = None
        self._hands = None
        self._posture_model = None
        self._models_ready = False

        self.frames_seen = 0
        self.head_pose: List[Tuple[float, float, float, float]] = []  # (t, pitch, yaw, roll)
        self.posture: List[Tuple[float, str]] = []                     # (t, good|poor)
        self.body_frames = 0
        self.hand_frames = 0
        self.words: List[WordTimestamp] = []
        self.elapsed = 0.0
        # Practice drill in progress ({"id": ..., "question"?: ...}) or None.
        self.drill: Optional[Dict[str, Any]] = None
        self._last_chunk_looped = False

    # ------------------------------------------------------------------ models
    def _ensure_models(self):
        if self._models_ready:
            return
        import mediapipe as mp

        sol = getattr(mp, "solutions", None)
        if sol is not None:
            if hasattr(sol, "face_mesh"):
                self._face_mesh = sol.face_mesh.FaceMesh(
                    static_image_mode=False, max_num_faces=1,
                    min_detection_confidence=0.5, min_tracking_confidence=0.5,
                )
            if hasattr(sol, "pose"):
                self._pose = sol.pose.Pose(static_image_mode=False, min_detection_confidence=0.5)
            if hasattr(sol, "hands"):
                self._hands = sol.hands.Hands(static_image_mode=False, max_num_hands=2, min_detection_confidence=0.5)
        if settings.POSTURE_USE_MODEL:
            from app.services.visual_analyzer import _get_posture_model
            self._posture_model = _get_posture_model()
        self._models_ready = True

    def warm_up(self):
        """Load MediaPipe graphs and the speech model before the take starts."""
        self._ensure_models()
        # The filler detector's spaCy model takes seconds to load on first
        # use; load it now so the first live update is not delayed.
        from app.services.speech_analyzer import get_spacy_nlp
        get_spacy_nlp()
        if self.transcriber is whisper_transcriber:
            from app.services.speech_analyzer import _get_faster_model
            _get_faster_model(settings.WHISPER_MODEL)

    def close(self):
        for g in (self._face_mesh, self._pose, self._hands):
            try:
                if g is not None:
                    g.close()
            except Exception:  # pragma: no cover - best effort cleanup
                pass

    # ------------------------------------------------------------------ frames
    def process_frame(self, jpeg: bytes, t: float) -> None:
        import cv2

        self._ensure_models()
        img = cv2.imdecode(np.frombuffer(jpeg, dtype=np.uint8), cv2.IMREAD_COLOR)
        if img is None:
            return
        h, w = img.shape[:2]
        if w > 640:
            scale = 640.0 / w
            img = cv2.resize(img, (640, int(round(h * scale))))
            h, w = img.shape[:2]
        rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)

        pose_sample = None
        if self._face_mesh is not None:
            res = self._face_mesh.process(rgb)
            if res.multi_face_landmarks:
                from app.services.visual_analyzer import _estimate_head_pose_from_landmarks
                pitch, yaw, roll = _estimate_head_pose_from_landmarks(res.multi_face_landmarks[0].landmark, w, h)
                pose_sample = (t, pitch, yaw, roll)

        posture_verdict = None
        if self._pose is not None:
            res = self._pose.process(rgb)
            if res.pose_landmarks:
                posture_verdict = self._posture_verdict(res.pose_landmarks.landmark, w, h)

        hand_active = False
        if self._hands is not None and posture_verdict is not None:
            res = self._hands.process(rgb)
            hand_active = bool(res.multi_hand_landmarks)

        with self._lock:
            self.frames_seen += 1
            self.elapsed = max(self.elapsed, t)
            if pose_sample is not None:
                self.head_pose.append(pose_sample)
            if posture_verdict is not None:
                self.posture.append((t, posture_verdict))
                self.body_frames += 1
                if hand_active:
                    self.hand_frames += 1

    def _posture_verdict(self, lm, w: int, h: int) -> str:
        """Same features and rule as the offline posture pass."""
        l_sh, r_sh, l_hip, r_hip = lm[11], lm[12], lm[23], lm[24]
        shoulder_tilt = abs(math.atan2(r_sh.y - l_sh.y, abs(r_sh.x - l_sh.x)) * 180.0 / math.pi)
        sx, sy = (l_sh.x + r_sh.x) / 2.0, (l_sh.y + r_sh.y) / 2.0
        hx, hy = (l_hip.x + r_hip.x) / 2.0, (l_hip.y + r_hip.y) / 2.0
        spine_angle = abs(math.atan2(sx - hx, -(sy - hy)) * 180.0 / math.pi)
        if self._posture_model is not None:
            try:
                import pandas as pd
                row = pd.DataFrame([{
                    "shoulder_tilt": shoulder_tilt,
                    "spine_angle": spine_angle,
                    "shoulder_y_diff": abs(l_sh.y - r_sh.y),
                    "shoulder_span": math.hypot((r_sh.x - l_sh.x) * w, (r_sh.y - l_sh.y) * h),
                }])
                return "poor" if int(self._posture_model.predict(row)[0]) == 0 else "good"
            except Exception as exc:  # fall back to the fixed thresholds
                logger.debug(f"Live posture model failed: {exc}")
        poor = (shoulder_tilt > settings.POSTURE_SHOULDER_TILT_THRESHOLD
                or spine_angle > settings.POSTURE_SPINE_ANGLE_THRESHOLD)
        return "poor" if poor else "good"

    # ------------------------------------------------------------------- audio
    def process_audio(self, pcm16: bytes, t0: float) -> None:
        audio = np.frombuffer(pcm16, dtype="<i2").astype(np.float32) / 32768.0
        if audio.size < AUDIO_SAMPLE_RATE * 0.3:
            return
        with self._lock:
            # Recent words give the decoder context, unless the previous
            # chunk looped: feeding garbage back in makes the loop persist.
            tail = "" if self._last_chunk_looped else " ".join(w.word for w in self.words[-12:])
        prompt = f"{FILLER_PROMPT} {tail}".strip()
        try:
            found = self.transcriber(audio, prompt)
        except Exception as exc:
            logger.warning(f"Live transcription failed for chunk at {t0:.1f}s: {exc}")
            return
        raw_count = len(found)
        found = sanitize_chunk_words(found, audio.size / AUDIO_SAMPLE_RATE)
        self._last_chunk_looped = raw_count - len(found) > 3
        if len(found) < raw_count:
            logger.info(f"Live chunk at {t0:.1f}s: dropped {raw_count - len(found)} looped/implausible words.")
        new_words = [
            WordTimestamp(word=text, start=round(t0 + s, 2), end=round(t0 + e, 2),
                          probability=float(p) if p is not None else None)
            for text, s, e, p in found
        ]
        with self._lock:
            # Drop words that overlap what an earlier chunk already produced.
            last_end = self.words[-1].end if self.words else -1.0
            self.words.extend(w for w in new_words if w.start >= last_end - 0.05)
            self.elapsed = max(self.elapsed, t0 + audio.size / AUDIO_SAMPLE_RATE)

    # ---------------------------------------------------------------- snapshot
    def _eye_records(self, poses) -> List[Tuple[float, str]]:
        if not poses:
            return []
        use_baseline = settings.EYE_CONTACT_BASELINE_RELATIVE and len(poses) >= BASELINE_MIN_SAMPLES
        if use_baseline:
            bp = float(np.median([p for _, p, _, _ in poses]))
            by = float(np.median([y for _, _, y, _ in poses]))
        out = []
        for t, pitch, yaw, _ in poses:
            if use_baseline:
                dp, dy = pitch - bp, yaw - by
                if dp < -settings.EYE_CONTACT_PITCH_DOWN_TOLERANCE_DEG:
                    c = "looking_down"
                elif abs(dy) > settings.EYE_CONTACT_YAW_TOLERANCE_DEG or dp > settings.EYE_CONTACT_PITCH_DOWN_TOLERANCE_DEG:
                    c = "looking_away"
                else:
                    c = "eye_contact"
            else:
                if pitch < ABS_DOWN_PITCH:
                    c = "looking_down"
                elif abs(yaw) > ABS_AWAY_DEG or abs(pitch) > ABS_AWAY_DEG:
                    c = "looking_away"
                else:
                    c = "eye_contact"
            out.append((t, c))
        return out

    def build_analyses(self) -> Tuple[Optional[Dict[str, Any]], Optional[Dict[str, Any]]]:
        """Speech and visual dicts in the offline pipeline's shapes."""
        from app.services.head_movement import compute_head_movement
        from app.services.speech_analyzer import (
            calculate_wpm_data, detect_filler_words, detect_long_pauses, detect_repetitions,
        )

        with self._lock:
            words = list(self.words)
            poses = list(self.head_pose)
            posture = list(self.posture)
            frames_seen, body_frames, hand_frames = self.frames_seen, self.body_frames, self.hand_frames

        speech = None
        if words:
            fillers, filler_count = detect_filler_words(words, settings.FILLER_WORDS)
            wpm = calculate_wpm_data(
                words,
                window_seconds=settings.WPM_WINDOW_SECONDS,
                step_seconds=settings.WPM_WINDOW_STEP_SECONDS,
                long_pause_threshold=settings.LONG_PAUSE_THRESHOLD_SECONDS,
            )
            speech = {
                "transcript_text": " ".join(w.word for w in words),
                "words": [w.model_dump() for w in words],
                "filler_words": [f.model_dump() for f in fillers],
                "filler_word_count": filler_count,
                "wpm_data": wpm.model_dump(),
                "long_pauses": [p.model_dump() for p in detect_long_pauses(words, threshold=settings.LONG_PAUSE_THRESHOLD_SECONDS)],
                "repetitions": [r.model_dump() for r in detect_repetitions(words)],
            }

        visual = None
        if poses or posture:
            records = self._eye_records(poses)
            looking = sum(1 for _, c in records if c == "eye_contact")
            eye_pct = round(100.0 * looking / len(records), 2) if records else 0.0
            min_dur = settings.LOOKING_AWAY_MIN_DURATION_SECONDS
            away = _merge_ranges(records, lambda c: c != "eye_contact", min_dur, self.frame_step)
            good = sum(1 for _, v in posture if v == "good")
            poor_ranges = _merge_ranges(posture, lambda v: v == "poor", min_dur, self.frame_step)
            active_pct = round(100.0 * hand_frames / body_frames, 2) if body_frames else 0.0
            if active_pct < settings.GESTURE_TOO_FEW_THRESHOLD_PCT:
                gesture_class = "too_few"
            elif active_pct > settings.GESTURE_TOO_MANY_THRESHOLD_PCT:
                gesture_class = "too_many"
            else:
                gesture_class = "average"
            head = compute_head_movement(poses, 0, frames_seen).model_dump()
            visual = {
                "eye_contact": {
                    "eye_contact_percentage": eye_pct,
                    "looking_away_count": len(away),
                    "looking_away_ranges": away,
                },
                "posture": {
                    "posture_score": round(100.0 * good / len(posture), 2) if posture else None,
                    "total_frames_analyzed": len(posture),
                    "good_posture_count": good,
                    "poor_posture_ranges": [{**r, "category": "poor_posture"} for r in poor_ranges],
                },
                "gesture": {
                    "gesture_usage_classification": gesture_class if body_frames else "average",
                    "active_hand_percentage": active_pct,
                    "gesture_frequency_count": hand_frames,
                },
                "head_movement": head,
            }
        return speech, visual

    def snapshot(self) -> Dict[str, Any]:
        from app.services.fusion_engine import compute_composite_scores, detect_mistakes

        speech, visual = self.build_analyses()
        with self._lock:
            elapsed = round(self.elapsed, 1)
            poses = list(self.head_pose)
            posture = list(self.posture)

        scores = None
        if speech or visual:
            scores = compute_composite_scores(speech, visual, None)
        mistakes = detect_mistakes(speech, visual) if (speech or visual) else []
        mistakes = sorted(mistakes, key=lambda m: m.timestamp, reverse=True)[:12]

        metrics: Dict[str, Any] = {}
        if speech:
            windows = speech["wpm_data"].get("windowed_wpm") or []
            metrics.update({
                "wpm": speech["wpm_data"].get("overall_wpm"),
                "current_wpm": windows[-1]["wpm"] if windows else None,
                "words": len(speech["words"]),
                "fillers": speech["filler_word_count"],
                "long_pauses": len(speech["long_pauses"]),
                "repetitions": len(speech["repetitions"]),
            })
        if visual:
            metrics.update({
                "eye_contact": visual["eye_contact"]["eye_contact_percentage"],
                "posture": visual["posture"]["posture_score"],
                "gestures": visual["gesture"]["gesture_usage_classification"],
                "head_stability": visual["head_movement"].get("head_movement_score"),
            })

        drill = None
        if self.drill:
            from app.services.drills import evaluate
            drill = evaluate(
                self.drill,
                words=speech["words"] if speech else [],
                fillers=speech["filler_words"] if speech else [],
                eye_records=self._eye_records(poses),
                elapsed=elapsed,
                frame_step=self.frame_step,
                index=scores["smartspeak_index"] if scores else None,
                metrics=metrics,
            )

        return {
            "drill": drill,
            "elapsed": elapsed,
            "smartspeak_index": scores["smartspeak_index"] if scores else None,
            "grade": scores["grade"] if scores else None,
            "verbal_score": scores["verbal_score"] if scores and speech else None,
            "non_verbal_score": scores["non_verbal_score"] if scores and visual else None,
            "metrics": metrics,
            "transcript_tail": [
                {"word": w["word"], "start": w["start"]} for w in (speech["words"][-30:] if speech else [])
            ],
            "filler_times": [f["timestamp"] for f in (speech["filler_words"] if speech else [])][-30:],
            "mistakes": [m.model_dump() for m in mistakes],
            "nudges": self._nudges(speech, poses, posture, elapsed),
        }

    def _nudges(self, speech, poses, posture, now) -> List[Dict[str, str]]:
        """What to fix right now, from the last few seconds only."""
        out: List[Dict[str, str]] = []
        recent_eye = [c for t, c in self._eye_records(poses) if t >= now - NUDGE_WINDOW_SECONDS]
        if len(recent_eye) >= 4 and sum(c != "eye_contact" for c in recent_eye) / len(recent_eye) > 0.6:
            down = sum(c == "looking_down" for c in recent_eye) > len(recent_eye) / 2
            out.append({"key": "eye", "text": "Look up at the camera" if down else "Look back at the camera"})
        recent_posture = [v for t, v in posture if t >= now - NUDGE_WINDOW_SECONDS]
        if len(recent_posture) >= 4 and sum(v == "poor" for v in recent_posture) / len(recent_posture) > 0.6:
            out.append({"key": "posture", "text": "Straighten up"})
        if speech:
            windows = speech["wpm_data"].get("windowed_wpm") or []
            if windows:
                cur = windows[-1]["wpm"]
                if cur > 170:
                    out.append({"key": "pace", "text": "Slow down a little"})
                elif 0 < cur < 100:
                    out.append({"key": "pace", "text": "Pick up the pace"})
            if any(f["timestamp"] >= now - 6.0 for f in speech["filler_words"]):
                out.append({"key": "filler", "text": "Pause silently instead of a filler"})
        return out
