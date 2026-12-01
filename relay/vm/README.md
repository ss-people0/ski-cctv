# 도쿄 VM 중계 서버 (Oracle Cloud Always Free)

스키장 웹캠의 http 원본을 https로 넘겨주는 중계. Cloudflare Workers 판(`relay/worker/`)과
같은 경로·허용 목록(`relay/lib.js`·`konjiam.js`·`muju.js`·`o2.js`)을 그대로 쓴다.

- 서버: Oracle Cloud `VM.Standard.E2.1.Micro` (ap-tokyo-1), Oracle Linux 9.8, RAM 498MB + Swap 497MB
- 공인 IP: `168.110.4.96` · 주소: `https://168-110-4-96.sslip.io` (Caddy가 Let's Encrypt 인증서 자동 발급·갱신)
- Node 22 `/usr/local/bin/node`, Caddy 2.9 `/usr/local/bin/caddy`

## 경로

| 경로 | 원본 |
| --- | --- |
| `GET/HEAD /api/high1?ch=1~18&f=…` | `http://59.30.12.195:1935/live/chN.stream/…` (하이원) |
| `GET/HEAD /api/konjiam?cam=cam01~05&f=…` | `http://konjiam.live.cdn.cloudn.co.kr/konjiam/…` |
| `GET/HEAD /api/muju?cam=01~11&f=…` | `http://muju.cache.cdn.cloudn.co.kr/…` + 9시간 서명 토큰(5분 캐시, 400·403이면 1회 재발급) |
| `GET/HEAD /api/o2?ch=0~7&f=…` | `http://118.46.149.144:8080/ramdisk/…` (파일 이름 10분 캐시) |
| `GET /api/_diag?r=high1\|konjiam\|muju\|o2&…` | 원본 응답속도(TTFB)·캐시 상태 JSON |
| `GET /health` | 중계 살아 있는지 확인 |

## 메모리 (RAM 498MB)

`.ts` 조각만 인메모리에 **최대 64MB**, TTL 45초, 오래된 것부터 제거(LRU).
같은 조각을 동시에 여러 명이 요청하면 원본에는 한 번만 가고(in-flight Promise 공유) 나머지는 그 결과를 받는다.
원본 동시 요청은 6개로 제한하고, 8MB가 넘는 조각은 캐시하지 않는다.
Node는 `--max-old-space-size=200`, systemd는 `MemoryHigh=300M`/`MemoryMax=400M`로 묶어 두었다.

## 배포·운영

```bash
# 서버 파일(/opt/ski-relay) 갱신 후
sudo systemctl restart ski-relay
sudo systemctl status ski-relay
journalctl -u ski-relay -n 50 --no-pager

# 중계 확인
curl -s https://168-110-4-96.sslip.io/health
curl -s "https://168-110-4-96.sslip.io/api/high1?ch=1&f=playlist.m3u8"
curl -s "https://168-110-4-96.sslip.io/api/_diag?r=konjiam&cam=cam01&f=playlist.m3u8"

# Caddy (인증서는 자동 발급·갱신)
sudo systemctl status caddy
```

SELinux가 enforcing이라 Caddy가 `127.0.0.1:3000`에 붙으려면 `httpd_can_network_connect`가 켜져 있어야 한다:

```bash
sudo setsebool -P httpd_can_network_connect 1
```

## 파일

- `server.mjs` — 중계 서버 본체(위 경로 전부)
- `ski-relay.service`, `caddy.service` — systemd 유닛
- `Caddyfile` — `168-110-4-96.sslip.io` → `127.0.0.1:3000` (flush_interval -1로 HLS 지연 없이 흘려보냄)
- `setup-services.sh` — 유닛 설치·시작(1회용)
- `ssh.py` — SSH/SFTP 도우미(키는 저장소 밖 `downloads/ssh-key-2026-12-01.key`)
- `verify-https.sh`, `test-load.sh`, `test-dedup.sh` — 공인 HTTPS 실측·부하·요청 합치기 확인
