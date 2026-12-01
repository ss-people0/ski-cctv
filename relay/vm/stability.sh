#!/bin/bash
# 안정화 확인: 3라운드 부하 + 메모리 샘플
B=http://127.0.0.1:3000
for round in 1 2 3; do
  echo "── round $round ($(date +%H:%M:%S)) ──"
  start=$(date +%s)
  for ch in 1 3 5 7 9 11; do
    SEG=$(curl -s -m 10 "$B/api/high1?ch=$ch&f=playlist.m3u8" | grep -m1 "chunklist")
    T=$(curl -s -m 10 "$B/api/$SEG" | grep -m1 "^high1")
    for i in 1 2 3 4 5 6; do curl -s -o /dev/null -w "%{http_code} " -m 30 "$B/api/$T" & done
  done
  wait
  echo
  echo "  elapsed: $(( $(date +%s) - start ))s"
  free -m | sed -n '2,3p'
  curl -s -m 10 "$B/api/_diag?r=high1&ch=3&f=playlist.m3u8" | python3 -c 'import sys,json; d=json.load(sys.stdin); print("  cache:",d["cache"]["entries"],"entries",round(d["cache"]["bytes"]/1048576,1),"MB  rss:",d["mem"]["rssMB"],"MB  ttfb:",d["ttfbMs"],"ms")'
  sleep 5
done
echo "── 최종 ──"
free -m
uptime
sudo journalctl -u ski-relay --since "-15 min" -p warning --no-pager | tail -5
