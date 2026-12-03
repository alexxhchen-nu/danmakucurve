#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [ -f "web/dist/index.html" ]; then
  if [ -x ".venv/bin/python" ]; then
    exec .venv/bin/python api.py --open
  else
    exec python3 api.py --open
  fi
else
  if [ -x ".venv/bin/python" ]; then
    exec .venv/bin/python app.py
  else
    exec python3 app.py
  fi
fi
