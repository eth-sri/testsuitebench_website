#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
exec python3 -u -m http.server --bind 127.0.0.1 "${1:-8000}"
