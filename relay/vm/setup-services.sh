#!/bin/bash
# ski-relay + caddy systemd 등록 스크립트 (VM에서 1회 실행)
set -euo pipefail

echo "== 1. 수동 실행 중인 node 정리 =="
pkill -f "server[.]mjs" || true
sleep 1
pgrep -af "server[.]mjs" || echo "stopped"

echo "== 2. ski-relay.service =="
sudo install -m 644 /tmp/vm/ski-relay.service /etc/systemd/system/ski-relay.service
sudo systemctl daemon-reload
sudo systemctl enable ski-relay.service
sudo systemctl restart ski-relay.service
sleep 2
systemctl --no-pager --full status ski-relay.service | head -12

echo "== 3. 로컬 헬스체크 =="
curl -s -m 5 http://127.0.0.1:3000/health; echo

echo "== 4. SELinux: caddy가 127.0.0.1:3000에 붙을 수 있게 =="
sudo setsebool -P httpd_can_network_connect 1
getsebool httpd_can_network_connect

echo "== 5. Caddyfile =="
sudo mkdir -p /etc/caddy /var/lib/caddy
sudo install -m 644 /tmp/vm/Caddyfile /etc/caddy/Caddyfile
sudo /usr/local/bin/caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile 2>&1 | tail -5

echo "== 6. caddy 전용 계정 + caddy.service (root가 아닌 caddy 계정으로 돌린다) =="
getent passwd caddy >/dev/null || sudo useradd --system --user-group --home-dir /var/lib/caddy --no-create-home --shell /sbin/nologin caddy
sudo chown -R caddy:caddy /var/lib/caddy && sudo chmod 750 /var/lib/caddy
sudo install -m 644 /tmp/vm/caddy.service /etc/systemd/system/caddy.service
sudo systemctl daemon-reload
sudo systemctl enable caddy.service
sudo systemctl restart caddy.service
sleep 5
systemctl --no-pager --full status caddy.service | head -12
