#!/bin/bash
# in-flight dedup + 부하 테스트
pkill -f "server[.]mjs"
sleep 1
pgrep -af "server[.]mjs" || echo "stopped"
cd /opt/ski-relay || exit 1
nohup /usr/local/bin/node --max-old-space-size=200 server.mjs > /tmp/relay2.log 2>&1 &
sleep 2
B=http://127.0.0.1:3000
SEG=$(curl -s -m 10 "$B/api/high1?ch=5&f=playlist.m3u8" | grep -m1 "chunklist")
CL=$(curl -s -m 10 "$B/api/$SEG" | grep -m1 "^high1")
echo "seg: $CL"
for i in 1 2 3 4 5; do
  curl -s -o "/tmp/p$i.bin" -w "req$i code=%{http_code} t=%{time_total} size=%{size_download}\n" -m 20 "$B/api/$CL" &
done
wait
echo "== dedup log (miss/shared counts) =="
grep -c " miss" /tmp/relay2.log
grep -c " shared" /tmp/relay2.log
echo "distinct bodies: $(md5sum /tmp/p*.bin | awk '{print $1}' | sort -u | wc -l)"
echo "== 부하: 5개 세그먼트 x 8회 동시 =="
for ch in 1 3 5 7 9; do
  S=$(curl -s -m 10 "$B/api/high1?ch=$ch&f=playlist.m3u8" | grep -m1 "chunklist")
  T=$(curl -s -m 10 "$B/api/high1?ch=$ch&f=$S" | grep -m1 "^high1")
  for i in 1 2 3 4 5 6 7 8; do curl -s -o /dev/null -w "%{http_code} " -m 25 "$B/api/$T" & done
done
wait
echo
echo "== stats =="
curl -s -m 15 "$B/api/_diag?r=high1&ch=3&f=playlist.m3u8"; echo
free -m
systemctl status node 2>/dev/null | head -3
