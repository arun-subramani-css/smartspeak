"""Backfill the vocal tension reading for sessions analyzed before it existed.

For each stored session that has a transcript but no `vocal_stress`, and whose
original video is still in staging (not yet removed by retention):
  1. extract the unfiltered audio copy (processed/<id>/audio_raw.wav),
  2. run the vocal tension analysis on it with the stored word timings,
  3. store it on speech_analysis and refresh fusion_report.stress_analysis
     (plus the breathing drill when the level is elevated).

Nothing else in the stored report changes: scores, grade and focus goal are
untouched. Sessions whose video is gone are skipped and listed.

Stop the backend first (the JSON store is single-writer). Run from backend/:
    python scripts/backfill_vocal_stress.py --dry-run
    python scripts/backfill_vocal_stress.py
A timestamped backup of sessions.json is written before any change.
"""
import argparse
import json
import shutil
import subprocess
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import settings  # noqa: E402
from app.services.improvement_plan import build_tension_action  # noqa: E402
from app.services.video_processor import get_ffmpeg_binary  # noqa: E402
from app.services.vocal_stress import analyze_vocal_stress, build_stress_analysis  # noqa: E402


def find_video(doc, sid):
    path = doc.get("file_path")
    if path and Path(path).exists():
        return Path(path)
    matches = list(settings.staging_dir.glob(f"{sid}.*"))
    return matches[0] if matches else None


def extract_raw(video: Path, out: Path) -> bool:
    out.parent.mkdir(parents=True, exist_ok=True)
    res = subprocess.run(
        [get_ffmpeg_binary(), "-y", "-loglevel", "error", "-i", str(video), "-vn",
         "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(out)],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    return res.returncode == 0 and out.exists()


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--dry-run", action="store_true", help="report what would change, write nothing")
    args = parser.parse_args()

    store_path = settings.base_storage_path / "sessions.json"
    if not store_path.exists():
        print(f"No session store at {store_path}")
        return 1
    store = json.loads(store_path.read_text(encoding="utf-8"))

    filled, skipped_no_video, skipped_short, already = [], [], [], 0
    for sid, doc in store.items():
        speech = doc.get("speech_analysis")
        if not speech or not speech.get("words"):
            continue
        if speech.get("vocal_stress"):
            already += 1
            continue
        video = find_video(doc, sid)
        if video is None:
            skipped_no_video.append(sid)
            continue
        if args.dry_run:
            filled.append((sid, None))
            continue

        raw = settings.processed_dir / sid / "audio_raw.wav"
        if not raw.exists() and not extract_raw(video, raw):
            skipped_no_video.append(sid)
            continue
        result = analyze_vocal_stress(
            raw, speech.get("words"), (speech.get("wpm_data") or {}).get("windowed_wpm"),
        )
        if not result:
            skipped_short.append(sid)
            continue
        result["audio_source"] = "raw"
        speech["vocal_stress"] = result

        report = doc.get("fusion_report")
        if report:
            stress = build_stress_analysis(speech, doc.get("visual_analysis"))
            report["stress_analysis"] = stress
            action = build_tension_action(stress)
            plan = report.setdefault("improvement_plan", [])
            if action and not any(a.get("metric") == "vocal_tension" for a in plan):
                plan.append(action.model_dump())
        filled.append((sid, result["vocal_tension_score"]))

    verb = "Would fill" if args.dry_run else "Filled"
    print(f"{verb}: {len(filled)}  |  already had a reading: {already}  |  "
          f"video gone: {len(skipped_no_video)}  |  too little speech: {len(skipped_short)}")
    for sid, score in filled:
        print(f"  {sid}" + ("" if score is None else f"  tension {score}"))

    if args.dry_run or not filled:
        return 0
    backup = store_path.with_name(f"sessions.backup-{datetime.now():%Y%m%d-%H%M%S}.json")
    shutil.copyfile(store_path, backup)
    tmp = store_path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(store, indent=2, default=str), encoding="utf-8")
    tmp.replace(store_path)
    print(f"Saved. Backup of the previous store: {backup}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
