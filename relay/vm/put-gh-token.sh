#!/bin/bash
# 맥 클립보드의 GitHub 토큰(github_pat_…)을 서버의 /etc/ski-relay/gh-header 로 옮긴다.
# 토큰은 화면·명령줄에 찍지 않고, 끝나면 클립보드도 비운다. 사용법: 토큰을 복사한 뒤
#   bash relay/vm/put-gh-token.sh
set -euo pipefail

token="$(pbpaste | tr -d '[:space:]')"
case "$token" in
  github_pat_*) ;;
  *)
    echo "클립보드에 토큰이 없어요 (github_pat_ 로 시작해야 해요). 토큰을 다시 복사하고 다시 실행하세요."
    exit 1
    ;;
esac

printf 'Authorization: Bearer %s\n' "$token" | ssh -i "$HOME/.ssh/ski-relay-ed25519" -o IdentitiesOnly=yes opc@168.110.45.62 \
  'sudo install -d -m 700 /etc/ski-relay && sudo tee /etc/ski-relay/gh-header >/dev/null && sudo chmod 600 /etc/ski-relay/gh-header && echo 서버에 저장됨'

printf '' | pbcopy
echo "클립보드도 비웠어요."
