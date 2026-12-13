"""
AI Rewrite Engine — objective #3: "generate AI-based fluent rewrites of
affected speech segments".

Takes the timestamped mistakes produced by the fusion engine and, for each
QUALIFYING mistake (category "speech" or "compound" carrying a filler_word or
repetition event), rewrites only the flagged transcript clause — never the
whole transcript, never an unflagged span.

Two-stage rewrite per segment:
  1. Deterministic cleanup — strip standalone filler words ("um", "uh") and
     collapse immediately repeated words/phrases.
  2. Grammar/fluency correction via a locally-run T5 seq2seq checkpoint
     (settings.REWRITE_MODEL_NAME, default "vennify/t5-base-grammar-correction").
     No external API, no cost, no data leaves the machine.

Storage shape: a list of RewriteItem(original_segment, rewritten_segment,
mistake_type, timestamp) that is added alongside the transcript inside
fusion_report.rewrites. The transcript itself is never modified.

Graceful degradation (spec'd in STEP 6 of the objective):
  - transformers not installed, checkpoint unavailable/failed to load,
    or rewrites disabled -> empty list (never an exception);
  - per-segment inference failure -> that segment is skipped, the rest
    are still returned.
"""
import logging
import re
from typing import Any, Dict, List, Optional, Tuple

from app.config import settings
from app.models.session import RewriteItem

logger = logging.getLogger("smartspeak.rewrite_engine")

# Module-level singleton. None = not loaded yet; False = load failed
# (sentinel so a broken checkpoint is not re-downloaded on every segment).
_rewrite_model_cache = None

# Segment-extraction heuristics. Whisper word timestamps have no reliable
# punctuation at word level, so clause boundaries are approximated by long
# inter-word gaps plus sentence punctuation when present.
_WINDOW_SECONDS = 6.0        # candidate words must start within +/-6s of the mistake
_WORD_GAP_SECONDS = 1.2      # a gap this long marks a clause boundary
_SENTENCE_END = re.compile(r"[.?!]['\"]?$")
_WORD_STRIP = re.compile(r"[^\w']")

# Qualifying event labels carried in MistakeItem.events, e.g.
# "filler_word: um", "repetition: i am", or compounds with an "(x2)" suffix.
_QUALIFIER = re.compile(r"^(filler_word|repetition):")
_COUNT_SUFFIX = re.compile(r"\s*\(x\d+\)$")


def _get_rewrite_model():
    """Load (once) and return the local T5 grammar-correction (tokenizer, model).

    Returns None whenever the model is unusable: settings disabled,
    transformers missing, download/load failed. A failure caches a False
    sentinel so we never retry per segment. Mirrors _get_posture_model().
    """
    global _rewrite_model_cache
    if not settings.REWRITES_ENABLED:
        return None
    if _rewrite_model_cache is None:
        try:
            from transformers import AutoModelForSeq2SeqLM, AutoTokenizer

            name = settings.REWRITE_MODEL_NAME
            logger.info(
                f"Loading Rewrite Model '{name}' (one-time download, then cached)..."
            )
            tokenizer = AutoTokenizer.from_pretrained(name)
            model = AutoModelForSeq2SeqLM.from_pretrained(name)
            model.eval()
            _rewrite_model_cache = (tokenizer, model)
            logger.info(f"Rewrite Model '{name}' loaded and ready.")
        except Exception as exc:
            logger.warning(f"Rewrite Model unavailable ({exc}); rewrites disabled.")
            _rewrite_model_cache = False
    return _rewrite_model_cache or None


def _extract_mistake_targets(mistake) -> Tuple[Optional[str], List[str], List[str]]:
    """Return (primary_qualifying_type, target_fillers, target_repetitions).

    Qualifies: category "speech" or "compound" AND its event labels include a
    filler_word or repetition event. long_pause and visual-only events never
    qualify (there is no spoken text to rewrite).
    """
    if getattr(mistake, "category", None) not in ("speech", "compound"):
        return None, [], []

    primary_type = None
    target_fillers: List[str] = []
    target_repetitions: List[str] = []

    for raw in (getattr(mistake, "events", None) or []):
        label = _COUNT_SUFFIX.sub("", str(raw)).strip()
        m = re.match(r"^(filler_word|repetition)(?::\s*(.*))?$", label, re.IGNORECASE)
        if m:
            event_type = m.group(1).lower()
            target_str = (m.group(2) or "").strip()
            if primary_type is None:
                primary_type = event_type
            if event_type == "filler_word" and target_str:
                target_fillers.append(target_str)
            elif event_type == "repetition" and target_str:
                target_repetitions.append(target_str)

    return primary_type, target_fillers, target_repetitions


def _qualifying_event(mistake) -> Optional[str]:
    """Return "filler_word" | "repetition" when the mistake qualifies for a
    rewrite, else None.

    Qualifies: category "speech" or "compound" AND its event labels include a
    filler_word or repetition event. long_pause and visual-only events never
    qualify (there is no spoken text to rewrite).
    """
    primary_type, _, _ = _extract_mistake_targets(mistake)
    return primary_type


def extract_segment(words: List[Dict[str, Any]], timestamp: float,
                    window_seconds: float = _WINDOW_SECONDS) -> str:
    """Extract the transcript clause around `timestamp` from word-level data.

    `words` are stored WordTimestamp dicts ({word, start, end}). The anchor is
    the word starting closest to the mistake timestamp; the clause then expands
    outward until a sentence-ending word, a >1.2s inter-word gap, or the
    extraction window edge is hit. Returns "" when nothing sensible exists.
    """
    if not words:
        return ""
    lo, hi = timestamp - window_seconds, timestamp + window_seconds
    candidates = [
        (i, w) for i, w in enumerate(words)
        if lo <= float(w.get("start", 0.0)) <= hi
    ]
    if not candidates:
        return ""

    # Anchor: in-window word closest to the mistake timestamp.
    anchor_pos = min(range(len(candidates)),
                     key=lambda k: abs(float(candidates[k][1].get("start", 0.0)) - timestamp))
    anchor_idx = candidates[anchor_pos][0]

    # Expand left: stop at a previous word that ends a sentence, or a long gap.
    left = anchor_idx
    while left > 0:
        prev = words[left - 1]
        if _SENTENCE_END.search(str(prev.get("word", ""))):
            break
        if float(words[left].get("start", 0.0)) - float(prev.get("end", 0.0)) > _WORD_GAP_SECONDS:
            break
        if float(prev.get("start", 0.0)) < lo:
            break
        left -= 1

    # Expand right: include a word that ends a sentence, stop at a long gap.
    right = anchor_idx
    while right < len(words) - 1:
        if _SENTENCE_END.search(str(words[right].get("word", ""))):
            break
        nxt = words[right + 1]
        if float(nxt.get("start", 0.0)) - float(words[right].get("end", 0.0)) > _WORD_GAP_SECONDS:
            break
        if float(nxt.get("start", 0.0)) > hi:
            break
        right += 1

    return " ".join(str(w.get("word", "")).strip() for w in words[left:right + 1]).strip()


def _norm(text: str) -> str:
    """Case/whitespace/punctuation-normalized comparison key so that changes that
    only alter punctuation, capitalization, or spacing are recognized as identical
    and not mistaken for real rewrite improvements."""
    clean = re.sub(r"[^\w\s]", " ", text)
    return " ".join(clean.lower().split())


def _deterministic_clean(
    segment: str,
    target_fillers: Optional[List[str]] = None,
    target_repetitions: Optional[List[str]] = None,
) -> str:
    """Stage 1: rule-based cleanup that needs no model.

    Drops ALWAYS_FILLER tokens ("um", "uh") and any targeted filler phrases
    (e.g. "you know", "like", "actually"), collapses adjacent duplicate words
    and repeated phrases (including repetitions separated by pauses, commas, or
    ellipses), and tidies spacing/capitalization/punctuation.
    """
    if not segment:
        return ""

    text = segment.strip()

    # 1. Fillers: settings.ALWAYS_FILLER + any explicit target fillers.
    all_fillers = list(settings.ALWAYS_FILLER or [])
    if target_fillers:
        all_fillers.extend(target_fillers)

    # Sort fillers by word count descending so multi-word phrases ("you know")
    # match before individual words ("you").
    sorted_fillers = sorted(
        set(f.strip() for f in all_fillers if f and f.strip()),
        key=lambda f: len(f.split()),
        reverse=True,
    )

    for filler in sorted_fillers:
        pattern = re.compile(
            r"(?:\b|(?<=[\s,]))" + re.escape(filler) + r"(?=\b|[\s,.?!])",
            flags=re.IGNORECASE,
        )
        text = pattern.sub("", text)

    # Clean standalone single tokens that match ALWAYS_FILLER
    tokens = text.split()
    always_set = {str(f).lower() for f in (settings.ALWAYS_FILLER or [])}
    tokens = [t for t in tokens if _WORD_STRIP.sub("", t).lower() not in always_set]
    text = " ".join(tokens)

    # 2. Targeted repetition cleanup: if specific repetition targets were flagged
    if target_repetitions:
        for rep in target_repetitions:
            r_clean = rep.strip()
            if not r_clean:
                continue
            # Collapse immediate repetition of the target phrase
            rep_pat = re.compile(
                r"(\b" + re.escape(r_clean) + r"\b)(?:[\s,\.\-]+)*\b" + re.escape(r_clean) + r"\b",
                flags=re.IGNORECASE,
            )
            text = rep_pat.sub(r"\1", text)

            # Collapse subsequent non-adjacent occurrences in the same clause
            matches = list(re.finditer(r"\b" + re.escape(r_clean) + r"\b", text, flags=re.IGNORECASE))
            if len(matches) >= 2:
                for m in reversed(matches[1:]):
                    start, end = m.span()
                    prefix = text[:start]
                    prefix_clean = re.sub(r"[,;\.\-\s]+$", " ", prefix)
                    text = prefix_clean + text[end:]

    # 3. Collapse adjacent duplicate words: "i i am" -> "i am", or "word, word" -> "word"
    text = re.sub(r"\b(\w+)(?:[\s,\.\-]+)\1\b", r"\1", text, flags=re.IGNORECASE)

    # 4. Collapse immediately repeated n-grams ("i am i am" -> "i am"), to fixpoint
    previous = None
    while previous != text:
        previous = text
        text = re.sub(
            r"\b((?:\w+[ ']+)+\w+)(?:[\s,\.\-]+)\1\b",
            r"\1",
            text,
            flags=re.IGNORECASE,
        )

    # 5. Clean punctuation, duplicate commas/periods, and whitespace
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r",\s*,+", ",", text)
    text = re.sub(r",\s*\.", ".", text)
    text = re.sub(r"\s+([,.?!])", r"\1", text)
    text = re.sub(r"^[,\s\.\-]+", "", text).strip()

    if text:
        text = text[0].upper() + text[1:]
    return text


def _correct_with_model(text: str, tokenizer, model) -> Optional[str]:
    """Stage 2: T5 grammar/fluency correction. Returns None on any failure so
    the caller keeps the deterministic result."""
    try:
        import torch

        inputs = tokenizer(
            f"{settings.REWRITE_MODEL_INPUT_PREFIX}{text}",
            return_tensors="pt",
            truncation=True,
            max_length=128,
        )
        with torch.no_grad():
            output_ids = model.generate(
                **inputs, max_length=128, num_beams=4, early_stopping=True
            )
        corrected = tokenizer.decode(output_ids[0], skip_special_tokens=True).strip()
        return corrected or None
    except Exception as exc:
        logger.warning(f"Rewrite model inference failed: {exc}")
        return None


def generate_rewrites(
    speech_analysis: Optional[Dict[str, Any]],
    mistakes: List[Any],
) -> List[RewriteItem]:
    """Produce one RewriteItem per qualifying mistake (deduped per clause).

    Contract (STEP 3/6 of the objective):
      - only mistakes with category "speech"/"compound" carrying a filler_word
        or repetition event are rewritten;
      - the input speech_analysis (the transcript) is read-only;
      - empty list — never an exception — when the rewrite model is
        unavailable, disabled, or no qualifying segments exist.
    """
    if not speech_analysis or not mistakes:
        return []
    words = speech_analysis.get("words") or []
    if not words:
        return []

    model_pair = _get_rewrite_model()
    if model_pair is None:
        # Model unavailable/disabled: graceful empty output, no crash.
        return []
    tokenizer, model = model_pair

    rewrites: List[RewriteItem] = []
    seen_segments = set()
    for mistake in mistakes:
        mistake_type, target_fillers, target_repetitions = _extract_mistake_targets(mistake)
        if mistake_type is None:
            continue

        original = extract_segment(words, float(mistake.timestamp))
        if not original or original.lower() in seen_segments:
            continue
        seen_segments.add(original.lower())

        rewritten = _deterministic_clean(
            original,
            target_fillers=target_fillers,
            target_repetitions=target_repetitions,
        )

        if tokenizer is not None and rewritten:
            corrected = _correct_with_model(rewritten, tokenizer, model)
            if corrected:
                corrected_raw = corrected.strip()
                # Check whether the raw model output reintroduced any targeted filler or repetition
                reintroduced_filler = any(
                    re.search(r"\b" + re.escape(tf) + r"\b", corrected_raw, re.IGNORECASE)
                    for tf in (target_fillers + list(settings.ALWAYS_FILLER or []))
                    if tf.strip()
                )
                reintroduced_rep = any(
                    len(re.findall(r"\b" + re.escape(tr) + r"\b", corrected_raw, re.IGNORECASE)) >= 2
                    for tr in target_repetitions
                    if tr.strip()
                )
                if not reintroduced_filler and not reintroduced_rep:
                    # Clean punctuation/spacing/hallucinations on model output
                    corrected_clean = _deterministic_clean(
                        corrected_raw,
                        target_fillers=target_fillers,
                        target_repetitions=target_repetitions,
                    )
                    if _norm(corrected_clean) != _norm(original):
                        rewritten = corrected_clean

        # Emit nothing when the rewrite is empty (e.g. the whole clause was
        # fillers) or not a genuine lexical improvement over the original.
        if not rewritten.strip() or _norm(rewritten) == _norm(original):
            continue

        rewrites.append(RewriteItem(
            original_segment=original,
            rewritten_segment=rewritten,
            mistake_type=mistake_type,
            timestamp=round(float(mistake.timestamp), 2),
        ))
    return rewrites
