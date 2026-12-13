"""
Vocal tension indicator.

Pure numpy, no model and no new dependency. Reads the session's extracted
16 kHz mono WAV, tracks pitch on speech frames only, and turns a handful of
well-known acoustic tension cues into a transparent 0-100 score where
0 = calm and 100 = very tense.

Cues (each contributes a capped number of points, see TENSION_RULES):
  * jitter      - frame-to-frame pitch perturbation (%). A shaky, unsteady
                  voice raises it. This is a frame-level approximation of
                  clinical cycle-to-cycle jitter, not a medical measurement.
  * shimmer     - frame-to-frame loudness perturbation (%).
  * pitch rise  - how far the voice climbs from the first third of the talk
                  to the last third (semitones). Nerves tend to push pitch up.
  * narrow range- a flat, constricted pitch range (semitone spread).
  * pace swings - coefficient of variation of the windowed WPM.

This is a coaching cue. It is reported next to the SmartSpeak Index and is
deliberately NOT part of it, so existing scores and the scoreboard stay
comparable. Every number in the result is reproducible from `breakdown`.
"""
from __future__ import annotations

import logging
import math
import wave
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence

import numpy as np

logger = logging.getLogger("smartspeak.vocal_stress")

FRAME_SECONDS = 0.040
HOP_SECONDS = 0.010
F0_MIN_HZ = 75.0
F0_MAX_HZ = 400.0
# Normalized autocorrelation peak needed to call a frame voiced.
VOICING_THRESHOLD = 0.45
# Frames quieter than this fraction of the loud (95th percentile) level are
# treated as silence/background.
SILENCE_RATIO = 0.08
# Below this much voiced audio the estimate is too noisy to show.
MIN_VOICED_SECONDS = 10.0

# (cue, input key, calm_at, tense_at, max_points). Points ramp linearly from
# 0 at calm_at to max_points at tense_at (calm_at > tense_at means "lower is
# tenser", used for the pitch range).
TENSION_RULES = [
    ("jitter", "jitter_pct", 3.0, 9.0, 30.0),
    ("shimmer", "shimmer_pct", 12.0, 30.0, 20.0),
    ("pitch_rise", "pitch_rise_semitones", 0.5, 3.0, 20.0),
    ("narrow_range", "pitch_range_semitones", 2.0, 0.8, 15.0),
    ("pace_swings", "pace_variation_cv", 0.25, 0.60, 15.0),
]
# Calibrated on this project's own recordings (24 sessions): ordinary takes
# sit around jitter 2-3.5 %, shimmer 10-12 %, pitch spread 2.6-5 st and
# windowed-WPM CV 0.17-0.47 (short clips have few windows, so CV runs high).

LEVELS = [  # (upper bound exclusive, level)
    (30.0, "calm"),
    (55.0, "moderate"),
    (math.inf, "elevated"),
]


# --------------------------------------------------------------------------
# Audio helpers
# --------------------------------------------------------------------------

def read_wav_mono(path: Path) -> tuple[np.ndarray, int]:
    """Return (float32 samples in [-1, 1], sample_rate)."""
    with wave.open(str(path), "rb") as w:
        sr = w.getframerate()
        channels = w.getnchannels()
        width = w.getsampwidth()
        raw = w.readframes(w.getnframes())
    if width == 2:
        data = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0
    elif width == 4:
        data = np.frombuffer(raw, dtype="<i4").astype(np.float32) / 2147483648.0
    elif width == 1:
        data = (np.frombuffer(raw, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
    else:
        raise ValueError(f"Unsupported WAV sample width: {width}")
    if channels > 1:
        data = data.reshape(-1, channels).mean(axis=1)
    return data, sr


def _frame(signal: np.ndarray, frame_len: int, hop: int) -> np.ndarray:
    if len(signal) < frame_len:
        return np.empty((0, frame_len), dtype=np.float32)
    n = 1 + (len(signal) - frame_len) // hop
    idx = np.arange(frame_len)[None, :] + hop * np.arange(n)[:, None]
    return signal[idx]


def track_pitch(signal: np.ndarray, sr: int) -> Dict[str, np.ndarray]:
    """Frame-wise F0 (Hz, NaN when unvoiced), RMS and frame centre times."""
    frame_len = int(round(FRAME_SECONDS * sr))
    hop = int(round(HOP_SECONDS * sr))
    frames = _frame(signal.astype(np.float32), frame_len, hop)
    n = frames.shape[0]
    times = (np.arange(n) * hop + frame_len / 2.0) / sr
    if n == 0:
        empty = np.empty(0)
        return {"f0": empty, "rms": empty, "times": empty}

    frames = frames - frames.mean(axis=1, keepdims=True)
    rms = np.sqrt(np.mean(frames ** 2, axis=1))

    min_lag = max(2, int(sr / F0_MAX_HZ))
    max_lag = min(frame_len - 2, int(sr / F0_MIN_HZ))
    window = np.hanning(frame_len).astype(np.float32)
    nfft = 1 << int(math.ceil(math.log2(2 * frame_len)))

    f0 = np.full(n, np.nan)
    strength = np.zeros(n)
    chunk = 2048
    for s in range(0, n, chunk):
        block = frames[s:s + chunk] * window
        spec = np.fft.rfft(block, n=nfft, axis=1)
        acf = np.fft.irfft(np.abs(spec) ** 2, n=nfft, axis=1)[:, : max_lag + 2]
        energy = acf[:, 0:1]
        energy[energy <= 1e-12] = 1e-12
        norm = acf / energy
        seg = norm[:, min_lag: max_lag + 1]
        best = np.argmax(seg, axis=1)
        peak = seg[np.arange(len(best)), best]
        lag = best + min_lag
        # Parabolic interpolation around the peak for sub-sample lag.
        left = norm[np.arange(len(lag)), lag - 1]
        right = norm[np.arange(len(lag)), lag + 1]
        denom = left - 2 * peak + right
        with np.errstate(divide="ignore", invalid="ignore"):
            shift = np.where(np.abs(denom) > 1e-9, 0.5 * (left - right) / denom, 0.0)
        shift = np.clip(shift, -0.5, 0.5)
        f0[s:s + chunk] = sr / (lag + shift)
        strength[s:s + chunk] = peak

    loud = np.percentile(rms, 95) if n else 0.0
    voiced = (strength >= VOICING_THRESHOLD) & (rms >= SILENCE_RATIO * loud) & (rms > 1e-4)
    f0[~voiced] = np.nan
    return {"f0": f0, "rms": rms, "times": times}


def _restrict_to_words(times: np.ndarray, f0: np.ndarray, words: Sequence[Any]) -> np.ndarray:
    """Drop voiced frames outside transcribed word spans (noise, music, coughs)."""
    spans = []
    for w in words or []:
        start = w.get("start") if isinstance(w, dict) else getattr(w, "start", None)
        end = w.get("end") if isinstance(w, dict) else getattr(w, "end", None)
        if start is None or end is None or end <= start:
            continue
        spans.append((float(start), float(end)))
    if not spans:
        return f0
    mask = np.zeros(len(times), dtype=bool)
    for start, end in spans:
        mask |= (times >= start) & (times <= end)
    out = f0.copy()
    out[~mask] = np.nan
    return out


def _clean_octave_errors(f0: np.ndarray) -> np.ndarray:
    """Median-smooth each voiced run and drop frames more than an octave
    away from the session median (classic halving/doubling errors)."""
    out = f0.copy()
    voiced = ~np.isnan(out)
    if voiced.sum() < 5:
        return out
    med = np.nanmedian(out)
    far = voiced & (np.abs(12.0 * np.log2(out / med)) > 12.0)
    out[far] = np.nan
    # 5-frame median within voiced runs
    smoothed = out.copy()
    for i in np.flatnonzero(~np.isnan(out)):
        win = out[max(0, i - 2): i + 3]
        win = win[~np.isnan(win)]
        if len(win) >= 3:
            smoothed[i] = float(np.median(win))
    return smoothed


def _runs(mask: np.ndarray) -> List[tuple[int, int]]:
    """[start, end) index pairs of consecutive True values."""
    runs = []
    i, n = 0, len(mask)
    while i < n:
        if mask[i]:
            j = i
            while j < n and mask[j]:
                j += 1
            runs.append((i, j))
            i = j
        else:
            i += 1
    return runs


# --------------------------------------------------------------------------
# Features and scoring
# --------------------------------------------------------------------------

def extract_features(
    f0: np.ndarray,
    rms: np.ndarray,
    raw_f0: Optional[np.ndarray] = None,
) -> Optional[Dict[str, float]]:
    voiced = ~np.isnan(f0)
    voiced_seconds = float(voiced.sum()) * HOP_SECONDS
    if voiced_seconds < MIN_VOICED_SECONDS:
        return None

    # Jitter/shimmer are measured on the unsmoothed track (smoothing would
    # erase exactly the perturbation being measured), within voiced runs.
    jit_src = raw_f0 if raw_f0 is not None else f0
    jit_src = np.where(voiced, jit_src, np.nan)
    period_diffs, periods, amp_diffs, amps = [], [], [], []
    for a, b in _runs(voiced):
        if b - a < 3:
            continue
        p = 1.0 / jit_src[a:b]
        p = p[~np.isnan(p)]
        if len(p) >= 2:
            period_diffs.append(np.abs(np.diff(p)))
            periods.append(p)
        amp = rms[a:b]
        amp_diffs.append(np.abs(np.diff(amp)))
        amps.append(amp)
    if not periods:
        return None
    jitter = 100.0 * float(np.concatenate(period_diffs).mean() / np.concatenate(periods).mean())
    shimmer = 100.0 * float(np.concatenate(amp_diffs).mean() / max(np.concatenate(amps).mean(), 1e-9))

    hz = f0[voiced]
    median_hz = float(np.median(hz))
    semis = 12.0 * np.log2(hz / median_hz)
    # Robust spread: half the 10-90 percentile span.
    p10, p90 = np.percentile(semis, [10, 90])
    pitch_range = float((p90 - p10) / 2.0)

    idx = np.flatnonzero(voiced)
    third = len(idx) // 3
    if third >= 50:
        first = float(np.median(f0[idx[:third]]))
        last = float(np.median(f0[idx[-third:]]))
        pitch_rise = 12.0 * math.log2(last / first)
    else:
        pitch_rise = 0.0

    return {
        "voiced_seconds": round(voiced_seconds, 1),
        "median_pitch_hz": round(median_hz, 1),
        "pitch_range_semitones": round(pitch_range, 2),
        "pitch_rise_semitones": round(pitch_rise, 2),
        "jitter_pct": round(jitter, 2),
        "shimmer_pct": round(shimmer, 2),
    }


def pace_variation_cv(windowed_wpm: Optional[Sequence[Any]]) -> Optional[float]:
    values = []
    for w in windowed_wpm or []:
        v = w.get("wpm") if isinstance(w, dict) else getattr(w, "wpm", None)
        if isinstance(v, (int, float)) and v > 0:
            values.append(float(v))
    if len(values) < 3:
        return None
    mean = sum(values) / len(values)
    var = sum((v - mean) ** 2 for v in values) / len(values)
    return round(math.sqrt(var) / mean, 3) if mean > 0 else None


def _ramp(value: float, calm_at: float, tense_at: float, max_points: float) -> float:
    if calm_at < tense_at:
        frac = (value - calm_at) / (tense_at - calm_at)
    else:
        frac = (calm_at - value) / (calm_at - tense_at)
    return round(max_points * min(1.0, max(0.0, frac)), 1)


def score_tension(features: Dict[str, Optional[float]]) -> Dict[str, Any]:
    contributions = []
    total = 0.0
    max_total = 0.0
    for cue, key, calm_at, tense_at, max_points in TENSION_RULES:
        value = features.get(key)
        if value is None:
            contributions.append({
                "cue": cue, "input": key, "value": None,
                "calm_at": calm_at, "tense_at": tense_at,
                "max_points": max_points, "points": None,
            })
            continue
        pts = _ramp(float(value), calm_at, tense_at, max_points)
        total += pts
        max_total += max_points
        contributions.append({
            "cue": cue, "input": key, "value": value,
            "calm_at": calm_at, "tense_at": tense_at,
            "max_points": max_points, "points": pts,
        })
    # A missing cue (e.g. too few WPM windows) is excluded and the remaining
    # points are rescaled to 0-100, the same re-weighting idea as the index.
    score = round(100.0 * total / max_total, 1) if max_total > 0 else 0.0
    level = next(lvl for bound, lvl in LEVELS if score < bound)
    return {
        "score": score,
        "level": level,
        "breakdown": {
            "formula": "score = 100 * sum(points) / sum(max_points of available cues)",
            "raw_points": round(total, 1),
            "available_max_points": max_total,
            "contributions": contributions,
            "levels": {"calm": "< 30", "moderate": "30 - 54.9", "elevated": ">= 55"},
        },
    }


def stress_audio_for(audio_path: Path) -> Optional[Path]:
    """The unfiltered audio_raw.wav next to the session's audio, or None.

    The denoised audio.wav is never a fallback: its frame-to-frame artifacts
    roughly triple measured jitter, which would overstate tension.
    """
    raw = Path(audio_path).with_name("audio_raw.wav")
    return raw if raw.exists() else None


def analyze_vocal_stress(
    audio_path: Path,
    words: Optional[Sequence[Any]] = None,
    windowed_wpm: Optional[Sequence[Any]] = None,
) -> Optional[Dict[str, Any]]:
    """Full pipeline. Returns None when there is not enough voiced speech."""
    signal, sr = read_wav_mono(Path(audio_path))
    track = track_pitch(signal, sr)
    raw = _restrict_to_words(track["times"], track["f0"], words or [])
    clean = _clean_octave_errors(raw)
    features = extract_features(clean, track["rms"], raw_f0=np.where(np.isnan(clean), np.nan, raw))
    if features is None:
        return None
    features["pace_variation_cv"] = pace_variation_cv(windowed_wpm)
    scored = score_tension(features)
    return {
        "vocal_tension_score": scored["score"],
        "level": scored["level"],
        "features": features,
        "breakdown": scored["breakdown"],
        "method": "autocorrelation pitch tracking on transcribed speech frames",
        "version": 1,
    }


def corroborating_visual_cues(visual_analysis: Optional[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Non-verbal signals that often accompany nerves. Shown, never scored."""
    cues: List[Dict[str, Any]] = []
    if not visual_analysis:
        return cues
    head = (visual_analysis.get("head_movement") or {}).get("head_movement_score")
    if isinstance(head, (int, float)) and head < 70:
        cues.append({"cue": "restless_head", "label": "Restless head movement",
                     "value": round(float(head), 1)})
    gesture = (visual_analysis.get("gesture") or {}).get("gesture_usage_classification")
    if gesture == "too_many":
        cues.append({"cue": "fidgety_hands", "label": "Busy, fidgety hands", "value": None})
    eye = (visual_analysis.get("eye_contact") or {}).get("eye_contact_percentage")
    if isinstance(eye, (int, float)) and eye < 50:
        cues.append({"cue": "avoided_gaze", "label": "Avoided the camera",
                     "value": round(float(eye), 1)})
    return cues


def build_stress_analysis(
    speech_analysis: Optional[Dict[str, Any]],
    visual_analysis: Optional[Dict[str, Any]],
) -> Dict[str, Any]:
    """Fusion-report block. Empty dict when the speech pass had no estimate."""
    vocal = (speech_analysis or {}).get("vocal_stress")
    if not vocal:
        return {}
    return {
        **vocal,
        "visual_cues": corroborating_visual_cues(visual_analysis),
        "included_in_index": False,
    }
