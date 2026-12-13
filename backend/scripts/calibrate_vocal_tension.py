"""Check the vocal tension score against how takes actually felt.

Uses every session that has both a vocal tension reading and at least one
"How tense did it feel?" rating (self and/or observers; observers are averaged
with the speaker). Writes models/vocal_tension_calibration.md with:

  * how well the current score tracks the ratings (Spearman rho, p-value),
  * how well each cue tracks them,
  * whether speakers and observers agree (the ceiling for any model),
  * a leave-one-person-out test of a model fitted on the cues, so the result
    reflects people it was not fitted on,
  * suggested calm/tense thresholds per cue from the rated takes,
  * a recommendation: add to the SmartSpeak Index or keep it informational.

Nothing in the app changes; thresholds and any index weight are edited by
hand in app/services/vocal_stress.py and app/services/fusion_engine.py.

    cd backend && python scripts/calibrate_vocal_tension.py
"""
import json
import statistics
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np  # noqa: E402
from scipy.stats import spearmanr  # noqa: E402

from app.config import settings  # noqa: E402
from app.services.vocal_stress import TENSION_RULES  # noqa: E402

MIN_TAKES = 20
MIN_PEOPLE = 5
INCLUDE_RHO = 0.5      # held-out correlation needed before the score may count
INCLUDE_PEOPLE = 8
REPORT = Path(__file__).resolve().parents[2] / "models" / "vocal_tension_calibration.md"


def load_rows(store):
    rows = []
    for sid, doc in store.items():
        vs = (doc.get("speech_analysis") or {}).get("vocal_stress")
        ratings = [r for r in (doc.get("ratings") or []) if r.get("felt_tension")]
        if not vs or not ratings:
            continue
        self_r = [r["felt_tension"] for r in ratings if r.get("rater") == "self"]
        obs_r = [r["felt_tension"] for r in ratings if r.get("rater") == "observer"]
        rows.append({
            "session_id": sid,
            "person": doc.get("profile_id") or sid,
            "score": float(vs["vocal_tension_score"]),
            "features": vs.get("features") or {},
            "rating": statistics.mean(self_r + obs_r),
            "self": statistics.mean(self_r) if self_r else None,
            "observer": statistics.mean(obs_r) if obs_r else None,
        })
    return rows


def rho(x, y):
    if len(x) < 3 or len(set(x)) < 2 or len(set(y)) < 2:
        return None, None
    r, p = spearmanr(x, y)
    return float(r), float(p)


def leave_one_person_out(rows, keys):
    from sklearn.linear_model import Ridge

    people = sorted({r["person"] for r in rows})
    preds, truth = [], []
    for person in people:
        train = [r for r in rows if r["person"] != person and all(r["features"].get(k) is not None for k in keys)]
        test = [r for r in rows if r["person"] == person and all(r["features"].get(k) is not None for k in keys)]
        if len(train) < 5 or not test:
            continue
        X = np.array([[r["features"][k] for k in keys] for r in train])
        mu, sd = X.mean(0), X.std(0) + 1e-9
        model = Ridge(alpha=1.0).fit((X - mu) / sd, [r["rating"] for r in train])
        Xt = np.array([[r["features"][k] for k in keys] for r in test])
        preds.extend(model.predict((Xt - mu) / sd))
        truth.extend(r["rating"] for r in test)
    return rho(preds, truth), len(truth)


def suggest(rows, key, calm_at, tense_at):
    calm = [r["features"][key] for r in rows if r["rating"] <= 2 and r["features"].get(key) is not None]
    tense = [r["features"][key] for r in rows if r["rating"] >= 4 and r["features"].get(key) is not None]
    if len(calm) < 3 or len(tense) < 3:
        return "too few calm (1-2) or tense (4-5) takes"
    c, t = statistics.median(calm), statistics.median(tense)
    same_direction = (t - c) * (tense_at - calm_at) > 0
    note = "" if same_direction else " (opposite direction to the current rule: this cue may not signal tension)"
    return f"calm_at {c:.2f}, tense_at {t:.2f}{note}"


def main():
    import argparse
    global REPORT
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=REPORT.parent, help="folder for the report (default: models/)")
    out = ap.parse_args().out
    out.mkdir(parents=True, exist_ok=True)
    REPORT = out / REPORT.name
    store = json.loads((settings.base_storage_path / "sessions.json").read_text(encoding="utf-8"))
    rows = load_rows(store)
    people = {r["person"] for r in rows}
    print(f"Rated takes with a vocal tension reading: {len(rows)} from {len(people)} people")
    if len(rows) < MIN_TAKES or len(people) < MIN_PEOPLE:
        print(f"Need at least {MIN_TAKES} rated takes from {MIN_PEOPLE} people before calibrating. "
              "Collect ratings with the \"How did this take feel?\" card on each report.")
        return 0

    overall = rho([r["score"] for r in rows], [r["rating"] for r in rows])
    pairs = [(r["self"], r["observer"]) for r in rows if r["self"] is not None and r["observer"] is not None]
    agreement = rho([a for a, _ in pairs], [b for _, b in pairs]) if pairs else (None, None)
    keys = [k for _, k, *_ in TENSION_RULES]
    (held_out, _p), n_held = leave_one_person_out(rows, keys)

    lines = [
        "# Vocal tension calibration report", "",
        f"Rated takes: **{len(rows)}** from **{len(people)}** people. Ratings are 1 (calm) to 5 (very tense);",
        "where both the speaker and observers rated a take, their ratings are averaged.", "",
        "## Does the current score track the ratings?", "",
        f"- Spearman rho, current score vs rating: **{overall[0]:.2f}** (p = {overall[1]:.3f})" if overall[0] is not None else "- Not computable (no variation in scores or ratings).",
        f"- Speaker vs observer agreement: **{agreement[0]:.2f}** over {len(pairs)} takes (the ceiling any model can reach)" if agreement[0] is not None else "- Speaker vs observer agreement: not enough takes rated by both.",
        f"- Model fitted on the cues, tested on people it never saw (leave-one-person-out): **{held_out:.2f}** over {n_held} takes" if held_out is not None else "- Leave-one-person-out test: not enough data per person.",
        "", "## Per cue", "", "| Cue | rho vs rating | Current calm / tense | Suggested from rated takes |", "|---|---|---|---|",
    ]
    for cue, key, calm_at, tense_at, _pts in TENSION_RULES:
        vals = [(r["features"].get(key), r["rating"]) for r in rows if r["features"].get(key) is not None]
        r_, _ = rho([v for v, _ in vals], [t for _, t in vals])
        lines.append(f"| {cue} | {'—' if r_ is None else f'{r_:.2f}'} | {calm_at} / {tense_at} | {suggest(rows, key, calm_at, tense_at)} |")

    include = (held_out is not None and held_out >= INCLUDE_RHO and len(people) >= INCLUDE_PEOPLE
               and overall[1] is not None and overall[1] < 0.05)
    lines += ["", "## Recommendation", ""]
    if include:
        lines.append(f"The cues predict tension for unseen people (rho {held_out:.2f} ≥ {INCLUDE_RHO}). "
                     "Adding vocal tension to the SmartSpeak Index at a small weight (5–10%) is supported. "
                     "Update the thresholds above first, then re-run this report.")
    else:
        lines.append(f"Keep vocal tension informational. Inclusion needs a held-out rho of at least {INCLUDE_RHO}, "
                     f"p < 0.05 and at least {INCLUDE_PEOPLE} people.")
    REPORT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines[-1:]))
    print(f"Report written to {REPORT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
