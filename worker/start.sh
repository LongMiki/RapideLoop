#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$(cd .. && pwd)"
if [ -x "$ROOT/.venv/bin/python" ]; then PYTHON="${PYTHON:-$ROOT/.venv/bin/python}"; else PYTHON="${PYTHON:-python3}"; fi
HOST="${RL_WORKER_HOST:-127.0.0.1}"
PORT="${RL_WORKER_PORT:-8790}"
echo "Starting RapideLoop floor-plan worker on http://${HOST}:${PORT} (health: /health, recognize: /recognize)"
exec "$PYTHON" -m uvicorn app:app --host "$HOST" --port "$PORT"
