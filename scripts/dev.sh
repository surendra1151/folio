#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root/server"
if python3 -m venv .venv >/dev/null 2>&1; then
  .venv/bin/pip install -q -r requirements.txt
  uvicorn=(.venv/bin/uvicorn)
else
  rm -rf .venv
  python3 -m pip install --user -q -r requirements.txt
  uvicorn=(python3 -m uvicorn)
fi
"${uvicorn[@]}" app.main:app --host 127.0.0.1 --port 3848 &
api_pid=$!
trap 'kill "$api_pid"' EXIT
cd "$root"
exec npx next dev -H 127.0.0.1 -p 3847
