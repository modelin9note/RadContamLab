#!/bin/sh
# 로컬 확인용 서버. 지침서(guide/)는 file:// 로 열리지 않으므로 이 서버나 https 주소가 필요합니다.
# 사용: sh tools/serve.sh [포트]   → http://localhost:8080/   (끝낼 때 Ctrl+C)
cd "$(dirname "$0")/.." || exit 1
PORT="${1:-8080}"
echo "RadContam Lab: http://localhost:${PORT}/"
exec python3 -m http.server "${PORT}" --bind 127.0.0.1
