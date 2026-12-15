#!/bin/bash
# 맥에서 더블클릭하면 AvDict를 켠다(윈도우의 start-web.cmd와 같은 일).
cd "$(dirname "$0")" || exit 1
export PATH="$PATH:/usr/local/bin:/opt/homebrew/bin"

failed() {
  read -n 1 -s -r -p "아무 키나 누르면 창이 닫힙니다."
  echo
  exit 1
}

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js가 없습니다. https://nodejs.org 에서 Node.js 22를 설치하세요."
  failed
fi
if [ ! -d node_modules ]; then
  echo "처음 실행이라 필요한 파일을 받습니다."
  if ! npm ci --omit=dev; then
    echo "필요한 파일을 받지 못했습니다. 인터넷 연결을 확인하고 다시 실행하세요."
    failed
  fi
fi
node web/start.js || failed
