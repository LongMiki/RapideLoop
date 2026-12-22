#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
PYTHON="${PYTHON:-python3}"

echo "Creating the project virtual environment (.venv)..."
"$PYTHON" -m venv .venv
"$PWD/.venv/bin/python" -m pip install -r worker/requirements.txt
"$PWD/.venv/bin/python" -m pip install -r worker/requirements-vector.txt

echo
echo "Worker dependencies installed into .venv."
echo "Now run: ./start-demo.sh"
echo "start-demo prefers .venv automatically."
