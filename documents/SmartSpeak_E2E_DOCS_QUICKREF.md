# SmartSpeak — End-to-End Quick Reference

One-page companion to `SmartSpeak_E2E_DOCS.md`. Use it when you need the formulas, thresholds, endpoints, and module responsibilities fast.

---

## Core score formula

- Verbal = 0.40 * filler + 0.30 * wpm + 0.30 * pause
- Non-verbal = weighted average of eye, posture, gesture, head; renormalized when components are missing
- Confidence = clipped classifier confidence score when gating passes
- Index = sum(weight * score) / sum(active weights)
- Grade bands:
  - Executive >= 85
  - Polished >= 70
  - Competent >= 50
  - Needs Practice < 50

---

## Sub-score formulas

- Filler sub-score = max(0, 100 - filler_ratio * 300)
- WPM sub-score = 100 in band 130–160; else max(0, 100 - 1.5 * distance outside band)
- Pause sub-score = 100 - pause deductions - 5 * repetition count
  - 2–4s pause = 5
  - 4–6s pause = 10
  - >= 6s pause = 15
- Eye sub-score = eye contact % clipped to 0–100
- Posture sub-score = posture score clipped to 0–100 when analyzed
- Gesture sub-score = 100 average, 60 too_few, 65 too_many, else 80
- Head sub-score = head movement score clipped to 0–100 when reliable

---

## Non-verbal standard weights

- Eye 0.35
- Posture 0.30
- Gesture 0.20
- Head 0.15

If posture or head is missing, renormalize over remaining weights.

---

## Confidence gating

Exclude confidence when:
- mean wrist visibility < 0.60, or
- wrist-visible frame percentage < 70%

Otherwise include it. If visibility stats are absent, keep historical behavior.

---

## Key thresholds

- Long pause: 2.0s
- WPM window: 15.0s
- WPM step: 5.0s
- WPM target band: 130–160
- Eye-contact sampling: 2.5 fps
- Body/frame sampling: 1.0 fps
- Looking-away min duration: 2.0s
- Head velocity threshold: 45.0 deg/s
- Head event merge: 1.0s
- Head spike reject net: 8.0 deg
- Head min landmark samples: 8
- Head min coverage: 10.0%
- Posture shoulder tilt: 10.0 deg
- Posture spine angle: 15.0 deg
- Gesture too_few: 15.0%
- Gesture too_many: 60.0%
- Max upload: 500 MB
- Retention: 30 days
- Pairing token TTL: 600s

---

## Delivery dynamics

- Energy peak placement:
  - ideal near 0.70
  - tolerance 0.25
  - score decays with distance from ideal
- Rhythm entropy:
  - pace bands relative to session median
  - slow < 0.75 * median
  - fast > 1.25 * median
  - Shannon entropy over band transitions, normalized by log2(3)
- Momentum recovery:
  - post-pause WPM vs local pre-pause baseline
  - full recovery near ratio >= 1.0
  - tolerance 0.85

---

## Endpoint map

Upload and pairing:
- POST /api/v1/upload
- POST /api/v1/pairing
- GET /api/v1/pairing/{token}
- DELETE /api/v1/pairing/{token}
- POST /api/v1/pairing/{token}/upload

Sessions:
- GET /api/v1/sessions/history
- GET /api/v1/sessions/compare
- GET /api/v1/sessions/{id}/status
- GET /api/v1/sessions/{id}/speech-analysis
- POST /api/v1/sessions/{id}/analyze-speech
- GET /api/v1/sessions/{id}/visual-analysis
- POST /api/v1/sessions/{id}/analyze-visual
- GET /api/v1/sessions/{id}/confidence-analysis
- GET /api/v1/sessions/{id}/fusion-report
- POST /api/v1/sessions/{id}/fuse
- GET /api/v1/sessions/{id}/video
- GET /api/v1/sessions/{id}/video/status

Profiles:
- GET /api/v1/profiles
- POST /api/v1/profiles
- GET /api/v1/profiles/{id}/summary
- PATCH /api/v1/profiles/{id}
- DELETE /api/v1/profiles/{id}

Scoreboard and system:
- GET /api/v1/scoreboard
- GET /api/v1/config
- GET /health
- GET /version

---

## Module responsibilities

- `main.py`: app, middleware, mounts, public endpoints
- `config.py`: all runtime knobs
- `middleware.py`: security headers and upload rate limiting
- `database.py`: local async document store
- `upload.py`: upload entrypoint
- `pairing.py`: phone pairing tokens and upload
- `sessions.py`: history, compare, status
- `profiles.py`: profile CRUD and summary
- `scoreboard.py`: scoreboard endpoint
- `speech_analysis.py`: speech read/trigger
- `visual_analysis.py`: visual and confidence reads/triggers
- `fusion.py`: fusion report get/trigger
- `media.py`: video streaming and status
- `ingest.py`: shared ingest path
- `file_validator.py`: extension and header checks
- `video_processor.py`: audio and frame extraction, auto-chain
- `speech_analyzer.py`: transcription and speech metrics
- `visual_analyzer.py`: eye/head, posture, gesture, confidence passes
- `head_movement.py`: velocity-based head stability
- `fusion_engine.py`: correlation, scoring, breakdown, gating
- `delivery_dynamics.py`: energy, entropy, recovery
- `improvement_plan.py`: ranked drills and focus goal
- `rewrite_engine.py`: clause extraction and T5 rewrites
- `profile_service.py`: profile CRUD and migration
- `profile_stats.py`: profile summary and scoreboard ranking
- `compare_service.py`: snapshots, deltas, focus-goal progress
- `pairing.py` (service): token lifecycle and LAN URL
- `progress.py`: per-session progress and stage
- `retention.py`: media cleanup scheduler

---

## Where models live

- `models/confidence_model.pkl`
- `models/posture_model.pkl`
- `models/confidence_model_report.md`
- `models/posture_model_report.md`
- `models/shap_summary.png`
- `models/posture_shap_summary.png`

---

## Frontend entry points

- `main.jsx`: mount and phone-pair route
- `App.jsx`: router and shell
- `ProfileContext.jsx`: profile state
- `api/client.js`: API helper
- `pages/`: route pages
- `components/`: UI pieces

---

## Privacy and safety notes

- No third-party cloud API during analysis.
- Pairing tokens are single-use and scrubbed from logs.
- Localhost is not used for phone URLs.
- Compare requires same profile.
- Scoreboard excludes Unassigned and unreliable sessions.
*End of quick reference.*
