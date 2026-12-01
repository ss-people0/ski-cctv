#!/bin/bash
# 재발 방지: 배경 업데이터 중지 + 스왑 1GB 확보 + 중계 메모리 상한 축소
set -uo pipefail

echo "== 1. 배경 업데이터/타이머 =="
for u in dnf-makecache.timer dnf-makecache.service dnf-automatic.timer dnf-automatic-install.timer dnf-automatic-install.service dnf-automatic-download.timer packagekit.service; do
  if systemctl list-unit-files "$u" >/dev/null 2>&1 && systemctl list-unit-files "$u" 2>/dev/null | grep -q "$u"; then
    sudo systemctl disable --now "$u" 2>&1 | sed "s/^/  $u: /"
    sudo systemctl mask "$u" >/dev/null 2>&1 && echo "  $u: masked"
  fi
done
# oracle-cloud-agent-updater(DNF를 부르는 주범 후보) — 자동 업데이트만 끄고 서비스는 두되 중지
if systemctl list-unit-files oracle-cloud-agent-updater.service >/dev/null 2>&1; then
  sudo systemctl stop oracle-cloud-agent-updater.service 2>&1 | sed 's/^/  updater stop: /'
  sudo systemctl disable oracle-cloud-agent-updater.service 2>&1 | sed 's/^/  updater disable: /'
fi
echo "  남은 dnf 프로세스:"; pgrep -a dnf || echo "   (없음)"

echo "== 2. 스왑 =="
swapon --show
free -m
if [ ! -f /swapfile ] && [ ! -f /swap.img ]; then
  sudo dd if=/dev/zero of=/swapfile bs=1M count=1024 status=none
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile >/dev/null
  sudo swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
  echo "  /swapfile 1GB 추가"
else
  echo "  기존 스왑 파일 유지: $(ls -lh /swapfile /swap.img 2>/dev/null)"
fi
swapon --show
free -m

echo "== 3. 중계 캐시 상한 32MB =="
grep -n "CACHE_MAX_BYTES = " /opt/ski-relay/server.mjs
sudo -u opc sed -i "s/const CACHE_MAX_BYTES = 64 \* 1024 \* 1024.*/const CACHE_MAX_BYTES = 32 * 1024 * 1024 \/\/ VM RAM이 작아 32MB까지만/" /opt/ski-relay/server.mjs
grep -n "CACHE_MAX_BYTES = " /opt/ski-relay/server.mjs

echo "== 4. 서비스 메모리 상한/힙 축소 =="
sudo sed -i 's/--max-old-space-size=200/--max-old-space-size=160/' /etc/systemd/system/ski-relay.service
sudo sed -i 's/^MemoryHigh=.*/MemoryHigh=250M/; s/^MemoryMax=.*/MemoryMax=320M/' /etc/systemd/system/ski-relay.service
grep -E "ExecStart|MemoryHigh|MemoryMax" /etc/systemd/system/ski-relay.service
sudo systemctl daemon-reload
sudo systemctl restart ski-relay
sleep 3
systemctl --no-pager --full status ski-relay | head -10
echo "== 5. 로컬 확인 =="
curl -s -m 8 http://127.0.0.1:3000/health; echo
curl -s -m 8 http://127.0.0.1:3000/api/_diag?r=high1\&ch=3\&f=playlist.m3u8; echo
free -m
