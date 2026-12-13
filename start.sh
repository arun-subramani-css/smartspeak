#!/usr/bin/env sh
# Starts SmartSpeak: backend on :8000 and frontend on :5173 in this terminal.
# Ctrl+C stops both. Install dependencies once beforehand:
#   pip install -r backend/requirements.txt && (cd frontend && npm install)
set -e
root="$(cd "$(dirname "$0")" && pwd)"

(cd "$root/backend" && python -m uvicorn app.main:app --host 0.0.0.0 --port 8000) &
backend_pid=$!
trap 'kill $backend_pid 2>/dev/null' EXIT INT TERM

cd "$root/frontend"
npm run dev
