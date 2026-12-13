"""The calibration and retraining scripts run end to end on small synthetic data."""
import importlib.util
import json
import random
import sys
from pathlib import Path

import pytest

from app.config import settings

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"


def load(name):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_vocal_tension_calibration_report(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "STORAGE_DIR", str(tmp_path / "data"))
    (tmp_path / "data").mkdir()
    rng = random.Random(3)
    store = {}
    for i in range(30):
        rating = rng.randint(1, 5)
        jitter = 2 + rating * 1.2 + rng.random()  # tension cue rises with the rating
        store[f"s{i}"] = {
            "profile_id": f"p{i % 8}",
            "speech_analysis": {"vocal_stress": {
                "vocal_tension_score": rating * 15 + rng.random() * 10,
                "features": {"jitter_pct": jitter, "shimmer_pct": 12 + rng.random() * 5,
                             "pitch_rise_semitones": rng.random(), "pitch_range_semitones": 3 + rng.random(),
                             "pace_variation_cv": 0.2 + rng.random() * 0.2},
            }},
            "ratings": [{"rater": "self", "felt_tension": rating},
                        {"rater": "observer", "felt_tension": max(1, min(5, rating + rng.choice([-1, 0, 1])))}],
        }
    (tmp_path / "data" / "sessions.json").write_text(json.dumps(store), encoding="utf-8")
    monkeypatch.setattr(sys, "argv", ["calibrate", "--out", str(tmp_path / "out")])
    assert load("calibrate_vocal_tension").main() == 0
    report = (tmp_path / "out" / "vocal_tension_calibration.md").read_text(encoding="utf-8")
    assert "Rated takes: **30** from **8** people" in report
    assert "Speaker vs observer agreement" in report
    assert "leave-one-person-out" in report
    assert "| jitter |" in report
    assert "## Recommendation" in report


def test_calibration_waits_for_enough_data(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(settings, "STORAGE_DIR", str(tmp_path))
    (tmp_path / "sessions.json").write_text("{}", encoding="utf-8")
    monkeypatch.setattr(sys, "argv", ["calibrate", "--out", str(tmp_path / "out")])
    assert load("calibrate_vocal_tension").main() == 0
    assert "Need at least 20 rated takes" in capsys.readouterr().out
    assert not (tmp_path / "out" / "vocal_tension_calibration.md").exists()


@pytest.mark.skipif(not (Path(__file__).resolve().parents[2] / "human_verification" / "human_verified_posture_labels.csv").exists(),
                    reason="legacy posture labels not present")
def test_posture_retraining_writes_candidate_and_fair_report(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "STORAGE_DIR", str(tmp_path))
    monkeypatch.setattr(sys, "argv", ["retrain", "--out", str(tmp_path / "out")])
    assert load("retrain_posture").main() == 0
    assert (tmp_path / "out" / "posture_model.candidate.pkl").exists()
    report = (tmp_path / "out" / "posture_retrain_report.md").read_text(encoding="utf-8")
    assert "holds out whole people" in report
    assert "its score on them is optimistic" in report
    assert "Not enough app-labeled frames yet" in report


def test_confidence_retraining_waits_for_labels(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(settings, "STORAGE_DIR", str(tmp_path))
    monkeypatch.setattr(sys, "argv", ["retrain", "--out", str(tmp_path / "out")])
    assert load("retrain_confidence").main() == 0
    assert "Need at least 30 labeled clips" in capsys.readouterr().out


def test_hands_free_features_need_no_wrists_or_hips():
    from types import SimpleNamespace as P
    from app.services.calibration_features import HANDS_FREE_FEATURES, hands_free_features
    lm = [P(x=0.5, y=0.5)] * 33
    lm = list(lm)
    lm[0], lm[2], lm[5] = P(x=0.5, y=0.3), P(x=0.47, y=0.28), P(x=0.53, y=0.28)
    lm[11], lm[12] = P(x=0.4, y=0.5), P(x=0.6, y=0.5)
    feats = hands_free_features(lm)
    assert set(feats) == set(HANDS_FREE_FEATURES)
    assert not any(k.startswith(("wrist", "hip", "arm", "body_lean")) for k in feats)
