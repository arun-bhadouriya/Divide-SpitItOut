#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

cleanup() {
  echo ""
  echo "Stopping Divide servers..."
  if [ -n "${BACKEND_PID:-}" ]; then
    kill "$BACKEND_PID" 2>/dev/null || true
  fi
  if [ -n "${TX_PID:-}" ]; then
    kill "$TX_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

"$ROOT_DIR/backend/run.sh" &
BACKEND_PID=$!

echo "Starting Divide Transaction Service on port 8081..."
(
  cd "$ROOT_DIR/transaction-service"
  if [ -d "/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home" ]; then
    export JAVA_HOME="/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home"
  fi
  exec mvn spring-boot:run
) &
TX_PID=$!

echo "Starting Divide React PWA on http://localhost:5173..."
npm --prefix "$ROOT_DIR/frontend" run dev -- --host
