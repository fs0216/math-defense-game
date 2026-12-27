#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
PORT="${PORT:-8090}"
URL="http://127.0.0.1:${PORT}"

(
  sleep 0.7
  if command -v open >/dev/null 2>&1; then
    open "$URL" >/dev/null 2>&1 || true
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$URL" >/dev/null 2>&1 || true
  fi
) &

echo "数星球已启动：$URL"
echo "按 Ctrl+C 结束本地服务。"
exec python3 -m http.server "$PORT" --bind 127.0.0.1
