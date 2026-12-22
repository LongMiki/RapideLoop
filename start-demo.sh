#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORT="${PORT:-4173}"
WORKER_PORT="${WORKER_PORT:-8790}"

if [ ! -f "${ROOT}/frontend/dist/index.html" ]; then
  echo "frontend/dist is missing; installing and building the frontend..."
  (cd "${ROOT}/frontend" && npm install && npm run build)
fi

exec node "${ROOT}/start-demo.cjs" --port "${PORT}" --worker-port "${WORKER_PORT}"
