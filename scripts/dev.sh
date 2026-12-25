#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
# Native CSS and SWC binaries must match the architecture of Node.
if [[ "$(uname -s)" == Darwin && "$(node -p process.arch)" == x64 && -d "$root/node_modules/lightningcss-darwin-arm64" && ! -d "$root/node_modules/lightningcss-darwin-x64" ]]; then
  for runtime in /opt/homebrew/bin/node "${NVM_DIR:-$HOME/.nvm}"/versions/node/*/bin/node; do
    if [[ -x "$runtime" ]] && "$runtime" -e 'process.exit(process.arch === "arm64" && parseInt(process.versions.node) >= 22 ? 0 : 1)'; then
      export PATH="$(dirname "$runtime"):$PATH"
      break
    fi
  done
fi
cd "$root"
node scripts/build-preview.mjs
cd "$root/server"
if [[ -f data/postgres.enabled && -z "${FOLIO_POSTGRES_DSN:-}" ]]; then
  export PYTHONPATH="$PWD/data/pg-runtime${PYTHONPATH:+:$PYTHONPATH}"
  pgctl="$PWD/data/pg-runtime/pgserver/pginstall/bin/pg_ctl"
  cluster="$PWD/data/pg-local"
  if ! "$pgctl" -D "$cluster" status >/dev/null; then
    "$pgctl" -D "$cluster" -l "$cluster/server.log" start
  fi
  python3 -c 'import psycopg'
fi
if [ -x .venv/bin/python ] && .venv/bin/python -c "import oauthlib, pyotp, qrcode, argon2, dns.resolver, fastapi, uvicorn, google.oauth2.id_token, cryptography.hazmat.primitives.ciphers.aead" >/dev/null 2>&1; then
  uvicorn=(.venv/bin/uvicorn)
elif python3 -c "import oauthlib, pyotp, qrcode, argon2, dns.resolver, fastapi, uvicorn, google.oauth2.id_token, cryptography.hazmat.primitives.ciphers.aead" >/dev/null 2>&1; then
  uvicorn=(python3 -m uvicorn)
elif python3 -m venv .venv >/dev/null 2>&1; then
  .venv/bin/pip install -q -r requirements.txt
  uvicorn=(.venv/bin/uvicorn)
else
  rm -rf .venv
  python3 -m pip install --user -q -r requirements.txt
  uvicorn=(python3 -m uvicorn)
fi
FOLIO_LOCAL_DEV=1 "${uvicorn[@]}" app.main:app --host 127.0.0.1 --port 3848 --no-access-log &
api_pid=$!
trap 'kill "$api_pid"' EXIT
cd "$root"
node node_modules/next/dist/bin/next dev -H 127.0.0.1 -p 3847
