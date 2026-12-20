import asyncio
from datetime import datetime, timezone
import logging
from pathlib import Path
import re
from typing import Any, Dict, List, Tuple, Union

from app.config import settings
from app.db.mongodb import MongoDB
from app.models.session import (
    FillerWordItem,
    PauseItem,
    RepetitionItem,
    SessionStatus,
    SpeechAnalysisResult,
    WindowedWPM,
    WordTimestamp,
    WPMData,
)

logger = logging.getLogger(__name__)

# Global cached instances to avoid re-loading weights on every call
_whisper_model_cache = {}
_spacy_nlp_cache = None


def get_spacy_nlp():
    """Load and cache spaCy English model for POS-tagging."""
    global _spacy_nlp_cache
    if _spacy_nlp_cache is None:
        try:
            import spacy
            _spacy_nlp_cache = spacy.load("en_core_web_sm")
            logger.info("spaCy 'en_core_web_sm' model loaded into memory.")
        except Exception as e:
            logger.warning(f"Could not load spaCy model en_core_web_sm: {e}")
            _spacy_nlp_cache = False
    return _spacy_nlp_cache if _spacy_nlp_cache is not False else None


def _get_whisper_model(model_name: str):
    """
    ENGINE TRADEOFF NOTE:
    - openai-whisper: Official PyTorch implementation by OpenAI. Highly reliable, standard, cross-platform.
    - faster-whisper: CTranslate2 re-implementation. Up to 4x faster and uses ~50% less memory.
      (Note: If faster-whisper is used, set vad_filter=False or min_silence_duration_ms=1000 to avoid stripping short filler bursts like 'um').
    We use openai-whisper with model size specified by settings.WHISPER_MODEL (default: 'base').
    """
    global _whisper_model_cache
    if model_name not in _whisper_model_cache:
        import whisper
        logger.info(f"Loading Whisper model '{model_name}' into memory...")
        _whisper_model_cache[model_name] = whisper.load_model(model_name)
    return _whisper_model_cache[model_name]


def clean_text(word: str) -> str:
    """Normalize word text by stripping punctuation and converting to lowercase."""
    return re.sub(r"[^\w\s']", "", word.strip()).lower()


def classify_filler_context(word_text: str, pos_tag: str, surrounding_text: str = "") -> bool:
    """
    Determines if a contextual word ("like", "actually", "basically", "you know")
    is acting as a filler word or as a legitimate grammatical part of speech.
    - ALWAYS_FILLER ("um", "uh") skip this check and always return True.
    - "like": Flagged ONLY when NOT a verb (VERB) or preposition (ADP/SCONJ).
    - "actually" / "basically": Flagged ONLY when standalone sentence openers or set off by commas.
    """
    word_clean = clean_text(word_text)
    always_set = {clean_text(w) for w in settings.ALWAYS_FILLER}

    # ALWAYS_FILLER words always flag, no exceptions
    if word_clean in always_set:
        return True

    pos_upper = pos_tag.upper() if pos_tag else ""

    if word_clean == "like":
        # Do NOT flag "like" if it's used as a verb ("I like your project") or preposition ("looks like a cat")
        if pos_upper in ["VERB", "ADP", "SCONJ"]:
            return False
        # Flag if tagged as interjection/discourse marker (INTJ), adverb (ADV), particle (PART), or set off by commas
        if pos_upper in ["INTJ", "ADV", "PART", "X"]:
            return True
        if re.search(r",\s*like\b|\blike\s*,", surrounding_text, re.IGNORECASE):
            return True
        # Fallback: if not explicitly a verb or preposition, treat as filler
        return True

    if word_clean in ["actually", "basically"]:
        # Flag only when standalone sentence opener or set off by commas, not when integrated grammatically ("that's actually correct")
        if pos_upper in ["INTJ", "X"]:
            return True
        if re.search(r"(?:^|[.!?,\n])\s*(?:actually|basically)\b|\b(?:actually|basically)\s*,", surrounding_text, re.IGNORECASE):
            return True
        return False

    if word_clean == "you know":
        if pos_upper in ["INTJ", "X"] or re.search(r",\s*you know\b|\byou know\s*,", surrounding_text, re.IGNORECASE):
            return True
        return True

    return False


# Copies in a row that no speaker produces: below these it may be a stutter or
# a deliberate "me, me, me", above them Whisper is stuck in a loop.
LOOP_MIN_WORD_COPIES = 6
LOOP_MIN_PHRASE_COPIES = 5


def collapse_transcription_loops(words: List[WordTimestamp]) -> List[WordTimestamp]:
    """Keep one copy of a word or phrase that Whisper hallucinated many times.

    On unclear audio Whisper can repeat one phrase dozens of times. Those words
    were never spoken, and would count as repetitions, fillers and pace.
    """
    tokens = [clean_text(w.word) for w in words]
    n = len(tokens)
    keep: List[WordTimestamp] = []
    i = 0
    while i < n:
        skip_to = None
        for size in range(1, 13):
            phrase = tokens[i : i + size]
            if len(phrase) < size or not any(phrase):
                continue
            copies = 1
            while tokens[i + copies * size : i + (copies + 1) * size] == phrase:
                copies += 1
            if copies >= (LOOP_MIN_WORD_COPIES if size == 1 else LOOP_MIN_PHRASE_COPIES):
                keep.extend(words[i : i + size])
                skip_to = i + copies * size
                break
        if skip_to is None:
            keep.append(words[i])
            i += 1
        else:
            i = skip_to
    return keep


def transcribe_audio_sync(audio_path: Path, model_name: str, progress_cb=None) -> Tuple[str, List[WordTimestamp]]:
    """Transcribe and clean up: returns (transcript text, timed words)."""
    text, words = _run_transcription(audio_path, model_name, progress_cb=progress_cb)
    cleaned = collapse_transcription_loops(words)
    if len(cleaned) == len(words):
        return text, words
    logger.warning("Dropped %d looped words from the transcript of %s.", len(words) - len(cleaned), audio_path.name)
    return " ".join(w.word.strip() for w in cleaned), cleaned


def _run_transcription(audio_path: Path, model_name: str, progress_cb=None) -> Tuple[str, List[WordTimestamp]]:
    """
    Transcribe audio, returning full text and word-level timestamps.

    Engine selection (WHISPER_ENGINE):
      - "faster": faster-whisper (CTranslate2, int8 CPU). Typically 3-4x faster
        than openai-whisper on CPU with equal or better accuracy, plus built-in
        VAD filtering that skips non-speech chunks.
      - "openai": original openai-whisper (PyTorch).
    Falls back to openai-whisper automatically if faster-whisper is unavailable
    or fails, so transcription never hard-depends on the optional package.
    """
    if not audio_path.exists():
        raise FileNotFoundError(f"Audio file not found at {audio_path}")

    if settings.WHISPER_ENGINE == "faster":
        try:
            return _transcribe_with_faster_whisper(audio_path, model_name, progress_cb=progress_cb)
        except Exception as exc:
            logger.warning(f"faster-whisper transcription failed ({exc}); falling back to openai-whisper.")
    return _transcribe_with_openai_whisper(audio_path, model_name)


_faster_model_cache = {}


def _get_faster_model(model_name: str):
    """Cache and return a faster-whisper WhisperModel (int8 on CPU)."""
    if model_name not in _faster_model_cache:
        from faster_whisper import WhisperModel
        logger.info(f"Loading faster-whisper model '{model_name}' (int8 CPU)...")
        _faster_model_cache[model_name] = WhisperModel(
            model_name,
            device="cpu",
            compute_type="int8",
        )
    return _faster_model_cache[model_name]


def _transcribe_with_faster_whisper(audio_path: Path, model_name: str, progress_cb=None) -> Tuple[str, List[WordTimestamp]]:
    """faster-whisper (CTranslate2) transcription with word timestamps.

    vad_filter=True skips non-speech chunks (music, silence, noise) before the
    acoustic model runs, which both speeds up transcription and removes the
    classic Whisper hallucination-on-silence failure mode.

    speech_pad_ms=2000 (VAD padding, documented A/B comparison):
    faster-whisper's Silero VAD trimmed the beginning/end of speech with only
    the default 0ms padding. On a stored session (105 words with
    vad_filter=False), the production config returned just 41 words — the VAD
    was discarding ~60% of the speech, cutting transcript coverage and
    dragging every final-word timestamp away from the true audio duration.
    With speech_pad_ms=2000 the same config returned the full 105 words,
    matching vad_filter=False while keeping the hallucination protection.
    The comparison runs are reproducible via scripts/vad_comparison.py.
    """
    model = _get_faster_model(model_name)

    segments, _info = model.transcribe(
        str(audio_path),
        language="en",
        beam_size=settings.WHISPER_BEAM_SIZE,
        temperature=0.0,
        condition_on_previous_text=settings.WHISPER_CONDITION_ON_PREVIOUS_TEXT,
        word_timestamps=True,
        vad_filter=True,
        vad_parameters={
            "min_silence_duration_ms": 500,
            # Keep 2s of context around detected speech so the VAD never
            # clips the first/last words of an utterance (see docstring).
            "speech_pad_ms": 2000,
        },
        initial_prompt="Transcribe speech accurately including natural pauses and filler words like um and uh.",
    )

    transcript_parts: List[str] = []
    words_data: List[WordTimestamp] = []
    total_duration = float(getattr(_info, "duration", 0.0) or 0.0)

    for segment in segments:
        seg_start = float(getattr(segment, "start", 0.0) or 0.0)
        seg_end = float(getattr(segment, "end", 0.0) or 0.0)
        seg_text = (getattr(segment, "text", "") or "").strip()
        if seg_text:
            transcript_parts.append(seg_text)

        if progress_cb and total_duration > 0:
            progress_cb(min(95.0, 100.0 * seg_end / total_duration), f"transcribed {seg_end:.0f}s / {total_duration:.0f}s")

        seg_words = list(getattr(segment, "words", None) or [])
        if seg_words:
            for w in seg_words:
                w_text = (getattr(w, "word", "") or "").strip()
                if not w_text:
                    continue
                words_data.append(
                    WordTimestamp(
                        word=w_text,
                        start=round(float(getattr(w, "start", seg_start)), 2),
                        end=round(float(getattr(w, "end", seg_end)), 2),
                        probability=float(w.probability) if getattr(w, "probability", None) is not None else None,
                    )
                )
        elif seg_text:
            # Word timestamps missing for this segment: distribute tokens evenly.
            tokens = seg_text.split()
            duration = max(0.1, seg_end - seg_start)
            step = duration / len(tokens)
            for idx, t in enumerate(tokens):
                words_data.append(
                    WordTimestamp(
                        word=t,
                        start=round(seg_start + idx * step, 2),
                        end=round(seg_start + (idx + 1) * step, 2),
                        probability=1.0,
                    )
                )

    return " ".join(transcript_parts).strip(), words_data


def _transcribe_with_openai_whisper(audio_path: Path, model_name: str) -> Tuple[str, List[WordTimestamp]]:
    """
    Synchronous openai-whisper transcription returning full text and word-level timestamps.
    Biases transcription toward filler words verbatim using initial_prompt and condition_on_previous_text=False.
    Robustly handles PyTorch 2.x timing hook exceptions with segment-level fallback.
    """
    model = _get_whisper_model(model_name)

    # Decoding tuned for noisy real-world recordings:
    #   beam_size (default 1) -> beam search explores multiple hypotheses per word,
    #                        recovering words lost to noise, at ~3x the CPU time.
    #                        Leave at 1 when audio is denoised upstream (the
    #                        quality difference is negligible once the filter
    #                        chain has run) and raise it only for very noisy
    #                        single-channel recordings via WHISPER_BEAM_SIZE.
    #   condition_on_previous_text=False -> prevents error cascades where an early
    #                        mis-recognition poisons the context for the rest of the audio
    #   temperature=0.0   -> deterministic, most-likely decoding for consistency
    transcribe_kwargs = dict(
        word_timestamps=True,
        language="en",
        fp16=False,
        temperature=0.0,
        initial_prompt="Transcribe speech accurately including natural pauses and filler words like um and uh.",
        condition_on_previous_text=settings.WHISPER_CONDITION_ON_PREVIOUS_TEXT,
        beam_size=settings.WHISPER_BEAM_SIZE,
    )

    try:
        result = model.transcribe(str(audio_path), **transcribe_kwargs)
    except TypeError:
        # Compatibility guard: very old whisper builds may not expose beam_size
        transcribe_kwargs.pop("beam_size", None)
        result = model.transcribe(str(audio_path), **transcribe_kwargs)
    except Exception as exc:
        logger.warning(f"Whisper word_timestamps=True failed ({exc}); falling back to segment-level transcription.")
        try:
            result = model.transcribe(str(audio_path), **{**transcribe_kwargs, "word_timestamps": False})
        except TypeError:
            kwargs_no_beam = {k: v for k, v in transcribe_kwargs.items() if k != "beam_size"}
            result = model.transcribe(str(audio_path), **{**kwargs_no_beam, "word_timestamps": False})

    transcript_text = result.get("text", "").strip()
    words_data: List[WordTimestamp] = []

    segments = result.get("segments", [])
    for segment in segments:
        seg_start = float(segment.get("start", 0.0))
        seg_end = float(segment.get("end", 0.0))
        segment_words = segment.get("words", [])

        if segment_words:
            for w in segment_words:
                w_text = w.get("word", "").strip()
                if not w_text:
                    continue
                words_data.append(
                    WordTimestamp(
                        word=w_text,
                        start=float(w.get("start", seg_start)),
                        end=float(w.get("end", seg_end)),
                        probability=float(w.get("probability")) if w.get("probability") is not None else None
                    )
                )
        else:
            # Estimate word timestamps evenly across segment if word_timestamps array is missing
            tokens = segment.get("text", "").strip().split()
            if tokens:
                duration = max(0.1, seg_end - seg_start)
                step = duration / len(tokens)
                for idx, t in enumerate(tokens):
                    words_data.append(
                        WordTimestamp(
                            word=t,
                            start=round(seg_start + idx * step, 2),
                            end=round(seg_start + (idx + 1) * step, 2),
                            probability=1.0
                        )
                    )

    return transcript_text, words_data


def detect_filler_words(words: List[WordTimestamp], filler_list: List[str] = None) -> Tuple[List[FillerWordItem], int]:
    """
    Detects single-word and multi-word filler phrases from word-level timestamps.
    ALWAYS_FILLER words ('um', 'uh') are always flagged.
    CONTEXTUAL_FILLER words ('like', 'actually', 'basically', 'you know') use spaCy POS-tagging context rules.
    """
    if filler_list is None:
        filler_list = settings.FILLER_WORDS

    detected: List[FillerWordItem] = []
    if not words or not filler_list:
        return [], 0

    always_fillers = {clean_text(f) for f in settings.ALWAYS_FILLER}
    contextual_fillers = {clean_text(f) for f in settings.CONTEXTUAL_FILLER}
    multi_fillers = [[clean_text(t) for t in f.split()] for f in filler_list if " " in f]

    # Build full transcript sentence and run spaCy POS-tagger if available
    full_sentence = " ".join(w.word for w in words)
    nlp = get_spacy_nlp()

    word_pos_map = {}
    if nlp and full_sentence:
        try:
            doc = nlp(full_sentence)
            for token in doc:
                word_pos_map[token.i] = token.pos_
        except Exception as e:
            logger.warning(f"spaCy POS-tagging error: {e}")

    cleaned_words = [clean_text(w.word) for w in words]
    used_indices = set()

    # 1. Detect multi-word filler phrases (e.g. "you know")
    for phrase_tokens in multi_fillers:
        phrase_len = len(phrase_tokens)
        phrase_str = " ".join(phrase_tokens)
        for i in range(len(cleaned_words) - phrase_len + 1):
            if any(idx in used_indices for idx in range(i, i + phrase_len)):
                continue
            if cleaned_words[i: i + phrase_len] == phrase_tokens:
                pos_tag = word_pos_map.get(i, "")
                surrounding = " ".join(w.word for w in words[max(0, i-2): min(len(words), i+phrase_len+2)])
                if classify_filler_context(phrase_str, pos_tag, surrounding):
                    detected.append(
                        FillerWordItem(
                            word=phrase_str,
                            timestamp=round(words[i].start, 2)
                        )
                    )
                    for idx in range(i, i + phrase_len):
                        used_indices.add(idx)

    # 2. Detect single-word fillers (ALWAYS_FILLER and CONTEXTUAL_FILLER)
    for i, w in enumerate(words):
        if i in used_indices:
            continue
        cleaned = cleaned_words[i]

        # ALWAYS_FILLER: Flag immediately without POS check
        if cleaned in always_fillers:
            detected.append(
                FillerWordItem(
                    word=cleaned,
                    timestamp=round(w.start, 2)
                )
            )
            used_indices.add(i)
        # CONTEXTUAL_FILLER: Apply POS tag and context classification
        elif cleaned in contextual_fillers:
            pos_tag = word_pos_map.get(i, "")
            surrounding = " ".join(word_obj.word for word_obj in words[max(0, i-2): min(len(words), i+3)])
            if classify_filler_context(w.word, pos_tag, surrounding):
                detected.append(
                    FillerWordItem(
                        word=cleaned,
                        timestamp=round(w.start, 2)
                    )
                )
                used_indices.add(i)

    detected.sort(key=lambda item: item.timestamp)
    return detected, len(detected)


def calculate_wpm_data(
    words: List[WordTimestamp],
    window_seconds: float = 15.0,
    step_seconds: float = 5.0,
    long_pause_threshold: float = None
) -> WPMData:
    """
    Calculates overall WPM (excluding long silences) and rolling windowed WPM.
    """
    if long_pause_threshold is None:
        long_pause_threshold = settings.LONG_PAUSE_THRESHOLD_SECONDS

    total_words = len(words)
    if total_words == 0:
        return WPMData(
            overall_wpm=0.0,
            total_words=0,
            total_speaking_duration_seconds=0.0,
            windowed_wpm=[]
        )

    first_start = words[0].start
    last_end = words[-1].end
    raw_duration = max(0.1, last_end - first_start)

    long_pauses_total = 0.0
    for i in range(len(words) - 1):
        gap = words[i + 1].start - words[i].end
        if gap >= long_pause_threshold:
            long_pauses_total += gap

    actual_speaking_duration = max(0.1, raw_duration - long_pauses_total)
    overall_wpm = round((total_words / (actual_speaking_duration / 60.0)), 1)

    windowed_wpm_list: List[WindowedWPM] = []
    max_time = last_end

    t = 0.0
    while t < max_time:
        win_end = t + window_seconds
        w_count = sum(1 for w in words if t <= w.start < win_end)
        wpm_val = round((w_count / (window_seconds / 60.0)), 1)
        windowed_wpm_list.append(
            WindowedWPM(
                window_start=round(t, 1),
                window_end=round(win_end, 1),
                wpm=wpm_val
            )
        )
        t += step_seconds

    return WPMData(
        overall_wpm=overall_wpm,
        total_words=total_words,
        total_speaking_duration_seconds=round(actual_speaking_duration, 2),
        windowed_wpm=windowed_wpm_list
    )


def detect_long_pauses(words: List[WordTimestamp], threshold: float = None) -> List[PauseItem]:
    """
    Detects gaps between consecutive spoken words exceeding the threshold in seconds (default: 2.0s).
    """
    if threshold is None:
        threshold = settings.LONG_PAUSE_THRESHOLD_SECONDS

    pauses: List[PauseItem] = []
    if len(words) < 2:
        return pauses

    for i in range(len(words) - 1):
        start_time = words[i].end
        end_time = words[i + 1].start
        gap = end_time - start_time
        if gap >= threshold:
            pauses.append(
                PauseItem(
                    start_time=round(start_time, 2),
                    end_time=round(end_time, 2),
                    duration=round(gap, 2)
                )
            )

    return pauses


def are_cyclic_rotations(
    tokens1: Union[List[str], Tuple[str, ...]],
    tokens2: Union[List[str], Tuple[str, ...]]
) -> bool:
    """
    Checks if tokens1 and tokens2 are cyclic rotations of each other.
    Returns False for 1-word tokens (single words) so distinct single-word
    occurrences are never falsely suppressed as rotations.
    """
    if len(tokens1) != len(tokens2) or len(tokens1) < 2:
        return False
    t1 = tuple(tokens1)
    t2 = tuple(tokens2)
    return any(t1[r:] + t1[:r] == t2 for r in range(len(t1)))


# Longest phrase checked for an immediate repeat, in words.
MAX_REPEAT_PHRASE_WORDS = 12
# Said twice on purpose ("very very good") or by grammar ("I know that that
# works"). Three in a row still counts.
DELIBERATE_DOUBLES = {"very", "really", "many", "much", "had", "that"}


def detect_repetitions(words: List[WordTimestamp]) -> List[RepetitionItem]:
    """
    Detects stumbles: a word or phrase (1-12 words) said again straight away.

    Only "um"/"uh" may sit between the copies ("the people, uh, the people").
    A phrase that comes back after other words is ordinary speech or a
    rhetorical device ("without any motivation, without any effort") and is
    not a repetition.

    Runs of identical copies (e.g. Whisper hallucinating 27 copies of a
    phrase) collapse into ONE RepetitionItem {phrase, count, timestamp, end}.
    Cyclic rotations of the same phrase never produce separate events.
    """
    hesitations = {clean_text(f) for f in settings.ALWAYS_FILLER}
    # Hesitations are already counted as fillers; skip over them here.
    spoken = [(clean_text(w.word), w) for w in words]
    spoken = [(token, w) for token, w in spoken if token not in hesitations]
    tokens = [token for token, _ in spoken]
    n = len(tokens)

    candidate_runs: List[Dict[str, Any]] = []
    for i in range(n - 1):
        for phrase_length in range(1, min(MAX_REPEAT_PHRASE_WORDS, (n - i) // 2) + 1):
            phrase_tokens = tuple(tokens[i : i + phrase_length])
            if not all(phrase_tokens):
                break

            k = 1
            while tuple(tokens[i + k * phrase_length : i + (k + 1) * phrase_length]) == phrase_tokens:
                k += 1
            if k < 2 or (k == 2 and phrase_length == 1 and phrase_tokens[0] in DELIBERATE_DOUBLES):
                continue

            candidate_runs.append({
                "start_tok": i,
                "end_tok": i + k * phrase_length,  # exclusive token index
                "phrase_tokens": phrase_tokens,
                "phrase_len": phrase_length,
                "count": k,
                "total_tokens": k * phrase_length,
            })

    # Longest coverage first, then the smallest phrase (minimal period), then the earliest start
    candidate_runs.sort(key=lambda r: (-r["total_tokens"], r["phrase_len"], r["start_tok"]))

    accepted_runs: List[Dict[str, Any]] = []
    for r in candidate_runs:
        if any(r["start_tok"] < a["end_tok"] and a["start_tok"] < r["end_tok"] for a in accepted_runs):
            continue
        if any(are_cyclic_rotations(r["phrase_tokens"], a["phrase_tokens"]) for a in accepted_runs):
            continue
        accepted_runs.append(r)

    result_items: List[RepetitionItem] = [
        RepetitionItem(
            phrase=" ".join(r["phrase_tokens"]),
            timestamp=round(spoken[r["start_tok"]][1].start, 2),
            count=r["count"],
            end=round(spoken[r["end_tok"] - 1][1].end, 2),
        )
        for r in accepted_runs
    ]

    # Post-processing / deduplication:
    # 1. Dedup items by (timestamp, phrase)
    # 2. Suppress any item that is a cyclic rotation of another item
    final_items: List[RepetitionItem] = []
    seen_keys = set()
    for item in sorted(result_items, key=lambda r: (r.timestamp, -r.count)):
        key = (item.timestamp, item.phrase)
        if key in seen_keys:
            continue
        tokens = item.phrase.split()
        if any(are_cyclic_rotations(tokens, f.phrase.split()) for f in final_items):
            continue
        seen_keys.add(key)
        final_items.append(item)

    final_items.sort(key=lambda r: r.timestamp)
    return final_items


async def process_speech_analysis_session(session_id: str) -> bool:
    """
    Background worker function for speech analysis.
    Offloads synchronous Whisper transcription to thread pool executor to avoid blocking asyncio event loop.
    Updates MongoDB session document with speech_analysis sub-document.
    """
    sessions_col = MongoDB.get_collection("sessions")

    from app.services import progress as progress_svc

    session_doc = await sessions_col.find_one({"session_id": session_id})
    if not session_doc:
        matches = list(settings.staging_dir.glob(f"{session_id}.*"))
        if matches:
            staging_file = matches[0]
            ext = staging_file.suffix
            session_doc = {
                "session_id": session_id,
                "original_filename": f"video{ext}",
                "upload_timestamp": datetime.now(timezone.utc),
                "file_size": staging_file.stat().st_size,
                "content_type": f"video/{ext.lstrip('.')}",
                "status": SessionStatus.PROCESSING,
                "file_path": str(staging_file)
            }
            await sessions_col.insert_one(session_doc)
            logger.info(f"Auto-recovered speech session document in DB for {session_id}")
        else:
            logger.error(f"[{session_id}] Session not found for speech analysis.")
            return False

    await sessions_col.update_one(
        {"session_id": session_id},
        {"$set": {"status": SessionStatus.PROCESSING}}
    )

    try:
        audio_rel_path = session_doc.get("audio_path")
        if not audio_rel_path:
            audio_path = settings.processed_dir / session_id / "audio.wav"
        else:
            audio_path = settings.base_storage_path / audio_rel_path

        if not audio_path.exists():
            raise FileNotFoundError(f"Processed audio file missing at {audio_path}")

        logger.info(f"[{session_id}] Running Whisper STT offloaded to thread pool executor...")
        loop = asyncio.get_running_loop()

        transcript_text, words = await loop.run_in_executor(
            None,
            lambda: transcribe_audio_sync(
                audio_path,
                settings.WHISPER_MODEL,
                progress_cb=lambda pct, msg: progress_svc.report_progress(session_id, "speech_progress", pct, msg),
            ),
        )

        logger.info(f"[{session_id}] Raw Whisper transcript: '{transcript_text}'")
        logger.info(f"[{session_id}] Extracted word tokens ({len(words)}): {[w.word for w in words]}")

        filler_words, filler_count = detect_filler_words(words, settings.FILLER_WORDS)
        wpm_data = calculate_wpm_data(
            words,
            window_seconds=settings.WPM_WINDOW_SECONDS,
            step_seconds=settings.WPM_WINDOW_STEP_SECONDS,
            long_pause_threshold=settings.LONG_PAUSE_THRESHOLD_SECONDS
        )
        long_pauses = detect_long_pauses(words, threshold=settings.LONG_PAUSE_THRESHOLD_SECONDS)
        repetitions = detect_repetitions(words)

        logger.info(f"[{session_id}] Filler detection result: {filler_count} fillers found -> {[f.model_dump() for f in filler_words]}")

        valid_probs = [w.probability for w in words if w.probability is not None]
        avg_confidence = round(sum(valid_probs) / len(valid_probs), 4) if valid_probs else None

        # Vocal tension indicator: informational, failure-safe. A problem here
        # must never fail the speech pass.
        vocal_stress = None
        try:
            from app.services.vocal_stress import analyze_vocal_stress, stress_audio_for
            # Only the unfiltered copy is measured: the denoised audio inflates
            # jitter ~3x, so sessions without it (processed before the copy
            # existed) get no reading rather than an overstated one.
            stress_audio = stress_audio_for(audio_path)
            if stress_audio is None:
                logger.info(f"[{session_id}] No unfiltered audio copy; skipping vocal tension.")
            else:
                vocal_stress = await loop.run_in_executor(
                    None,
                    lambda: analyze_vocal_stress(
                        stress_audio,
                        [w.model_dump() for w in words],
                        [w.model_dump() for w in (wpm_data.windowed_wpm or [])],
                    ),
                )
                if vocal_stress:
                    vocal_stress["audio_source"] = "raw"
        except Exception as exc:
            logger.warning(f"[{session_id}] Vocal stress estimation failed; continuing without it: {exc}")

        analysis_result = SpeechAnalysisResult(
            transcript_text=transcript_text,
            words=words,
            filler_words=filler_words,
            filler_word_count=filler_count,
            wpm_data=wpm_data,
            long_pauses=long_pauses,
            repetitions=repetitions,
            analyzed_at=datetime.now(timezone.utc),
            average_transcription_confidence=avg_confidence,
            # Record the analysis geometry actually used so the UI explains
            # the real thresholds instead of a hardcoded guess.
            long_pause_threshold_seconds=settings.LONG_PAUSE_THRESHOLD_SECONDS,
            wpm_window_seconds=settings.WPM_WINDOW_SECONDS,
            wpm_window_step_seconds=settings.WPM_WINDOW_STEP_SECONDS,
            filler_vocabulary=list(settings.FILLER_WORDS),
            whisper_model=settings.WHISPER_MODEL,
            vocal_stress=vocal_stress,
        )

        speech_dict = analysis_result.model_dump(mode="json")

        # Atomic symmetric update: check if visual_analysis is already present in DB
        res = await sessions_col.update_one(
            {
                "session_id": session_id,
                "visual_analysis": {"$ne": None}
            },
            {
                "$set": {
                    "speech_analysis": speech_dict,
                    "status": SessionStatus.READY_FOR_FUSION,
                    "error_reason": None
                }
            }
        )

        if res.modified_count == 0:
            # Visual analysis is not completed yet, set status to SPEECH_ANALYSIS_COMPLETE
            await sessions_col.update_one(
                {"session_id": session_id},
                {
                    "$set": {
                        "speech_analysis": speech_dict,
                        "status": SessionStatus.SPEECH_ANALYSIS_COMPLETE,
                        "error_reason": None
                    }
                }
            )

        logger.info(
            f"[{session_id}] Speech analysis complete and stored in MongoDB.\n"
            f"  -> Average Transcription (STT) Confidence: {avg_confidence if avg_confidence is not None else 'N/A'}"
        )
        return True

    except Exception as exc:
        err_reason = str(exc)
        logger.exception(f"[{session_id}] Speech analysis failed: {err_reason}")
        await sessions_col.update_one(
            {"session_id": session_id},
            {
                "$set": {
                    "status": SessionStatus.FAILED,
                    "error_reason": f"Speech Analysis Error: {err_reason}"
                }
            }
        )
        return False
