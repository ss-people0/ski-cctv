#!/bin/bash
# 공인 HTTPS 경로에서 4개 리조트 실측 (외부 클라이언트 관점)
B=https://168-110-45-62.sslip.io/api
TSBYTE() { od -An -tx1 -N1 "$1" | tr -d ' \n'; }

# $1 label, $2 첫 playlist 경로, $3 두 번째 단계가 필요한지(master|media)
probe() {
  local label=$1 pl=$2 kind=$3 media seg
  echo "── $label ──"
  curl -s -o /tmp/pl.m3u8 -w "  playlist : HTTP %{http_code} %{time_total}s %{size_download}B\n" -m 20 "$B/$pl"
  if [ "$kind" = "master" ]; then
    media=$(grep -m1 -o "[a-z0-9]*?[a-z]*=[^&]*&f=[^&[:space:]]*\.m3u8" /tmp/pl.m3u8 | head -1)
    [ -z "$media" ] && media=$(grep -m1 -v '^#' /tmp/pl.m3u8 | tr -d '\r')
    curl -s -o /tmp/media.m3u8 -w "  chunklist: HTTP %{http_code} %{time_total}s %{size_download}B\n" -m 20 "$B/$media"
  else
    cp /tmp/pl.m3u8 /tmp/media.m3u8
  fi
  seg=$(grep -m1 -v '^#' /tmp/media.m3u8 | tr -d '\r')
  local c1 t1 s1 c2 t2 s2
  read -r c1 t1 s1 < <(curl -s -o /tmp/s1.bin -w "%{http_code} %{time_total} %{size_download}" -m 30 "$B/$seg")
  read -r c2 t2 s2 < <(curl -s -o /tmp/s2.bin -w "%{http_code} %{time_total} %{size_download}" -m 30 "$B/$seg")
  echo "  segment  : $seg"
  echo "    1st(miss) : HTTP $c1 ${t1}s ${s1}B"
  echo "    2nd(cache): HTTP $c2 ${t2}s ${s2}B   identical=$(cmp -s /tmp/s1.bin /tmp/s2.bin && echo yes || echo no)  ts_sync=0x$(TSBYTE /tmp/s1.bin)"
}

probe "하이원 ch1" "high1?ch=1&f=playlist.m3u8" master
probe "곤지암 cam01" "konjiam?cam=cam01&f=playlist.m3u8" master
probe "무주 cam07" "muju?cam=07&f=playlist.m3u8" master
probe "오투 ch0" "o2?ch=0&f=playlist.m3u8" media

echo
echo "== HEAD (하이원) =="
curl -s -o /dev/null -D - -m 15 -I "$B/high1?ch=1&f=playlist.m3u8" | head -1
echo "== 허용 목록 밖 요청 =="
for u in "high1?ch=0&f=playlist.m3u8" "konjiam?cam=cam09&f=playlist.m3u8" "muju?cam=12&f=playlist.m3u8" "o2?ch=8&f=playlist.m3u8"; do
  printf "  %-34s -> %s\n" "$u" "$(curl -s -o /dev/null -w '%{http_code}' -m 15 "$B/$u")"
done
