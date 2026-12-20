# SmartSpeak — AI Public Speaking Coach

[![CI](https://github.com/arun-subramani-css/smartspeak/actions/workflows/ci.yml/badge.svg)](https://github.com/arun-subramani-css/smartspeak/actions/workflows/ci.yml)

Record or upload a practice talk and get a coaching report you can replay: pacing, filler words,
long pauses, repetitions, eye contact, posture, hand gestures, head movement and vocal tension,
each pinned to a timecode that jumps the video to that moment. A fusion engine correlates what you
said with what your body was doing, suggests fluent rewrites of flagged sentences, and builds a
ranked improvement plan. Everything runs on your own machine.

## How it works

```
Upload (.mp4/.avi/.mov, ≤500 MB)
   │  extension + container-header validation
   ▼
FFmpeg extraction ──► denoised audio for Whisper + an unfiltered copy for voice
   │                    acoustics (16 kHz mono WAV) + 1 fps frames
   │
   ├──► Speech analysis   Whisper (faster-whisper by default) → transcript, WPM windows,
   │                      filler words, long pauses, repetitions, STT confidence,
   │                      vocal tension (pitch/loudness wobble, pitch climb, range, pace swings)
   ├──► Visual analysis    MediaPipe FaceMesh/Pose/Hands → eye contact (baseline-calibrated),
   │                      posture (trained Random Forest classifier), gestures + ranges,
   │                      head-movement velocity
   ▼
Fusion engine ──► SmartSpeak Index (0–100), grade, explainable score breakdown,
                  correlated mistakes, gesture ↔ speech insights, improvement plan,
                  T5 sentence rewrites, timeline data
```

**Live practice** streams ~4 frames per second and 3-second 16 kHz audio chunks over a
WebSocket (`/api/v1/live/ws`) to the same local models: MediaPipe head pose, posture and hands
per frame, faster-whisper per chunk, then the offline filler / pace / pause / repetition
detectors and the same scoring formula. On a laptop CPU a frame takes ~55 ms and a 3 s chunk
~0.9 s, so updates arrive every second or two. Whisper's occasional repetition loops on short
chunks are collapsed before they reach the counts. Nothing leaves the machine.

Processing runs in background threads with live per-stage progress; the UI polls and shows
progress bars per stage. Everything is stored locally (JSON document store) with a 30-day
retention scheduler.

## What's in the app

- **Report workspace** — the session video pinned beside the report. The SmartSpeak Index
  (verbal 40% / non-verbal 40% / confidence 20%) with its grade and a "How is this calculated?"
  breakdown rendered from the server's own numbers.
- **Confidence score** — an estimate of how confident you come across, from eyes, voice, words
  and body, with what helped, what lowered it and the drill to practice next. It is shown beside
  the SmartSpeak Index and never changes it.
- **Timecoded notes** — every flagged moment (fillers, pauses, repetitions, glances away,
  correlated speech + body cues) as a list of timecodes; click one to watch it. Suggested
  rewrites sit under the speech notes.
- **Session timeline** — WPM curve with the 110–160 band and lanes for pauses, looking away,
  posture and gestures; every mark seeks the video and is keyboard-reachable.
- **Vocal tension** — a coaching cue from the voice itself. Shown beside the index, never part
  of it.
- **Improvement plan** — the top actions ranked by impact on the score, with a focus goal carried
  to the next session.
- **Profiles, history and progress** — every recording belongs to a profile; History shows the
  profile's score trend, key-metric direction and all sessions. Compare any two takes metric by
  metric. A scoreboard ranks profiles on their last three reliable sessions.
- **Live practice** — the score, pace, fillers, eye contact, posture and head stability update
  while you speak, with on-screen nudges ("Look back at the camera", "Slow down a little") and
  the latest notes. Stop, and the take is analyzed in full like any upload; the report then
  shows how close the live estimate came to the final score.
- **Practice drills** — short single-skill exercises scored live: a no-filler minute, a pace
  ladder (hold 130, 145 and 160 WPM for 30 s each), an eye-contact hold, and impromptu answers
  to a random question with 30 s to prepare. Personal bests, a daily streak and recent results
  per profile; an impromptu answer can be sent for the full report.
- **Practice in the browser or on your phone** — record with the webcam, or pair a phone by QR.
- **Delivery over time** — energy curve against the ideal peak, rhythm variety and momentum
  recovery after pauses. Informational, not part of the index.
- **Light and dark themes** — follows the system by default; switch on the Settings page.
- **Download PDF** — print-optimized export of the report.

## Running

One command, once dependencies are installed (`pip install -r backend/requirements.txt`,
`npm install` in `frontend/`):

```powershell
.\start.ps1        # Windows: backend and frontend in two windows, opens the app
./start.sh         # macOS / Linux: both in one terminal, Ctrl+C stops them
```

Or start each side yourself:

```bash
# Backend (FastAPI) — http://localhost:8000  (Swagger at /docs)
cd backend
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000

# Frontend (Vite + React) — http://localhost:5173 (proxies /api → :8000)
cd frontend
npm install
npm run dev
```

Models (Whisper, spaCy, MediaPipe, posture classifier) are prewarmed at startup so the first
upload doesn't pay load latency.

### Phone camera mode (laptops without a webcam)

Practice mode has a **“Use phone camera”** option (it also appears automatically when no camera
is found). It shows a QR code; scanning it opens a mobile page on your phone that records the
take and uploads it into the same local analysis pipeline. The laptop then opens the normal
report automatically.

For the phone to reach the frontend, run both sides on the LAN:

```bash
cd backend  && uvicorn app.main:app --host 0.0.0.0 --port 8000
cd frontend && npm run dev        # vite --host, listens on 0.0.0.0:5173
```

- **Windows firewall**: on first run, accept the prompt for **node.exe** — otherwise the phone
  can't load the page. The QR uses the LAN URL Vite/Windows report (never `localhost`).
- **Scan from the URL Vite prints** (`http://192.168.x.x:5173`) if no QR appears — it means no
  LAN address was detected.
- **Venue Wi-Fi may block device-to-device traffic** (AP/client isolation). If the phone can't
  load the page, turn on your **phone's hotspot**, reconnect the laptop to it, and restart the
  dev server — the QR regenerates with the new address.
- **Optional HTTPS**: plain-HTTP LAN is not a secure context, so the phone page falls back to a
  native “Record with your camera” button (OS camera app, no browser permission needed). For an
  in-browser recorder on the phone, terminate HTTPS in front of Vite (`mkcert` for a trusted
  local cert, or a tunnel like `ngrok`/`cloudflared`). HTTPS is optional for v1.

Pairing codes are single-use, expire after 10 minutes, and never leave the local network — the
phone uploads straight to the laptop through the Vite proxy. Override the QR base URL with
`LAN_BASE_URL` in `backend/.env` when auto-detection picks the wrong interface (e.g. VPN).

### Sessions analyzed before vocal tension existed

```bash
cd backend
python scripts/backfill_vocal_stress.py --dry-run   # what would change
python scripts/backfill_vocal_stress.py             # stop the backend first; backs up sessions.json
```

It adds the vocal tension reading to older sessions whose video is still on disk, without
changing their scores.

### Improving the models with your own labels

1. **Rate takes.** Each report ends with "How did this take feel?" (1–5 for tension and for
   confidence). Someone watching can add their own rating.
2. **Label frames and clips.** Settings → *Open the labeling page* (`/label`): posture frames
   Good / Poor (keys G, P, S) and 10-second clips Low / Neutral / Confident (keys 1, 2, 3, S;
   R replays). Items rotate across profiles; progress toward each target is shown at the top.
3. **Run the scripts** (stop the backend first; nothing is overwritten):

```bash
cd backend
python scripts/calibrate_vocal_tension.py   # needs 20+ rated takes from 5+ people
python scripts/retrain_posture.py           # legacy 180 frames + app labels, held out by person
python scripts/retrain_confidence.py        # hands-free model from labeled clips (30+ clips)
```

Each writes a report to `models/` explaining whether the result is good enough to use and how
to promote it. Evaluation always holds out whole people, so the numbers reflect speakers the
model has never seen.

## Configuration (`backend/.env`)

| Variable | Default | Purpose |
|---|---|---|
| `MONGODB_URI` | local fallback store | Mongo connection (falls back to atomic JSON store) |
| `WHISPER_ENGINE` | `faster` | `faster` (faster-whisper, ~2.6× faster, int8) or `openai` |
| `WHISPER_MODEL` | `base` | Whisper size — `small` is affordable with the faster engine |
| `WHISPER_DEVICE` / `WHISPER_COMPUTE_TYPE` | `cpu` / `int8` | faster-whisper device + quantization |
| `MAX_UPLOAD_SIZE_MB` | `500` | Upload cap (enforced while streaming) |
| `CORS_ALLOW_ORIGINS` | localhost dev origins | Comma-separated list; use your deploy URL in production |
| `RETENTION_DAYS` | `30` | Media (video/audio/frames) removal window; reports and scores are kept. The report names the window in force |
| `FRAME_SAMPLE_FPS` etc. | see `backend/app/config.py` | Sampling rates and detection thresholds |

See `backend/.env.example` and `frontend/.env.example` for the full list.

## Testing & quality

```bash
cd backend  && python -m pytest tests/ -q   # 273 tests — pipeline, fusion, scoring, vocal tension, live, drills, labels, profiles, pairing
cd frontend && npm run lint                 # ESLint 9 (React hooks + strict rules)
cd frontend && npm test                     # 149 tests — components, routing, report, profiles, theme, live, labeling, drills (vitest)
cd frontend && npm run test:e2e             # 22 tests — real browser, mocked API and live socket, drills, light and dark (Playwright + installed Chrome)
```

The end-to-end suite runs the built app in Chrome against a mocked API, so it needs no backend,
models or recordings. It fails on any console error and checks every page for horizontal
overflow at phone width. CI (`.github/workflows/ci.yml`) runs backend pytest and frontend lint,
vitest, build and the end-to-end suite on every push and PR to `main`. The frontend API layer is centralized in `frontend/src/api/client.js`
(timeouts + normalized errors); the backend ships security headers and per-IP upload rate
limiting via `backend/app/middleware.py`.

## Project layout

```
backend/
  app/
    routers/        upload, pairing, profiles, scoreboard, sessions, speech/visual analysis,
                    fusion, media, live (WebSocket)
    services/       speech_analyzer, vocal_stress, live_analyzer, visual_analyzer, head_movement,
                    fusion_engine, improvement_plan, rewrite_engine, delivery_dynamics,
                    profile_service, profile_stats, compare_service, video_processor,
                    file_validator, ingest, pairing, retention, progress
    db/             MongoDB client + atomic JSON fallback
    models/         session, profile and pairing schemas
  scripts/          posture classifier training (human-verified labels)
models/             confidence + posture models and training reports
frontend/
  src/pages/        Dashboard, Analyze, Session report, History, Compare, Scoreboard, Settings
  src/components/   StatusTracker (report shell), report/ (score, notes, speech, body
                    language, source media), TimelineChart, ImprovementPlan,
                    VocalTensionCard, VideoUploader, PracticeRecorder, LivePractice,
                    PhonePair, Header
  src/index.css     design tokens: graphite neutrals, one burgundy accent, IBM Plex
  e2e/              Playwright suite + mocked API
documents/          project reports, audits and review decks
```

## Privacy

Video, audio, frames, and reports stay on your machine. Nothing is sent to third-party services;
the only network calls during analysis are local.
