#!/bin/bash
# 부하 테스트: 5채널 x 8회 동시 요청(채널별 최신 세그먼트 1개)
B=http://127.0.0.1:3000
for ch in 1 3 5 7 9; do
  SEG=$(curl -s -m 10 "$B/api/high1?ch=$ch&f=playlist.m3u8" | grep -m1 "chunklist")
  T=$(curl -s -m 10 "$B/api/$SEG" | grep -m1 "^high1")
  echo "ch$ch -> $T"
  for i in 1 2 3 4 5 6 7 8; do curl -s -o /dev/null -w "%{http_code} " -m 30 "$B/api/$T" & done
done
wait
echo
echo "== stats =="
curl -s -m 15 "$B/api/_diag?r=high1&ch=3&f=playlist.m3u8"; echo
free -m
ps -o pid,rss,cmd -C node 2>/dev/null | head -3
