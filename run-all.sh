#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

cleanup() {
  echo ""
  echo "Stopping Divide servers..."
  if [ -n "${BACKEND_PID:-}" ]; then
    kill "$BACKEND_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

"$ROOT_DIR/backend/run.sh" &
BACKEND_PID=$!

echo "Starting Divide React PWA on http://localhost:5173..."
npm --prefix "$ROOT_DIR/frontend" run dev -- --host
