# 하이원 중계 복구 · 15초 제한 해제 작업 (2026-12-14)

## 한 줄 결론
- **하이원 = 서울에서 실행되는 Cloudflare Worker**(`ski-cctv-relay`, region `aws:ap-northeast-2`) · 15초 미리보기 · 첫 화면 대기 25초.
- **곤지암·무주·오투 = 오라클 도쿄 VM** · 15초 제한 해제(라이브 이어 붙이기) · 10분에서 끊김(`liveMaxSec 600`).
- 서버(VM) 쪽 수정은 **아직 VM에 안 올렸다**(SSH가 집 IP에서만 열림) → 집에서 올릴 것(아래).

## 배경
- 2026-12-09 밤 하이원 원본(`http://59.30.12.195:1935/live/chN.stream/...`)이 VM IP(168.110.4.96)를 막아 502 → 하이원은 새 창 링크로 우회 중이었다.
- 차단 원인은 **확정하지 못했다**(요청 수 / 6갈래 동시 연결 / 데이터센터 IP 후보). 기록 없음.

## 측정으로 알아낸 것 (조각 하나 ≈ 3.8MB = 영상 10초 분량)
| 경로 | 조각 받는 시간 |
|---|---|
| 도쿄 VM, 연결 1개 | 29.5초 (4갈래 8.8 · 6갈래 6.1 · 8갈래 4.2) |
| Cloudflare Worker 기본(LA에서 실행) | 24~48초 |
| **Cloudflare Worker 서울 배치(`cf-placement: remote-ICN`)** | **2.3~8.9초** (시험 때 2.3~5.7, 배포본 ch7 7.2·8.9) |
| snowpan(서울 Vercel) 연결 1개 | 5.0~5.9초 |
- 해외에서 연결 1개로 받으면 약 140KB/s로 느리고, 서울에서 받으면 빠르다 → **조각을 10초 안에 받으려면 서울에서 받아야 한다.**
- 6갈래 쪼개기는 원본에 캠당 10초마다 요청 7건(HEAD 1 + Range 6)을 보낸다 — 시청자 1명의 약 6~7배.
- 측정은 LA에 있는 맥에서 했다(LA↔서울 구간 포함). 한국 네트워크에서는 더 빠를 수 있으나 **한국에서 직접 재지 못했다.**

## snowpan.kr 조사
- `snowpan.kr/cam/high1/live/_definst_/chN.stream/playlist.m3u8` = **서울 Vercel(icn1)이 하이원 원본으로 그대로 전달**. `cache-control: no-store`, `x-vercel-cache: MISS` — 캐시·요청 합치기 없음(시청자 수만큼 원본 요청). 1080p 약 3Mbps, 10초 조각.
- 우리 Vercel 중계(`relay-rho-pearl.vercel.app`)는 **무료 한도 초과로 402 DEPLOYMENT_DISABLED** → Vercel 경로는 쓸 수 없다.

## 바뀐 코드
- `relay/worker/wrangler.jsonc`: `placement: { region: "aws:ap-northeast-2" }` (host 힌트는 분석이 안 끝나 적용 안 됨, region 힌트는 즉시 적용).
- `src/data/cams.ts`: 하이원 18캠 url → `https://ski-cctv-relay.tjdals3126.workers.dev/api/high1?ch=N&f=playlist.m3u8`, `loadTimeoutSec: 25`. 곤지암·무주·오투 24캠 `previewOnly` → `liveMaxSec: 600`.
- `HlsPlayer.vue`: `maxTotalSec`(연속 재생이어도 N초에서 끊음), `loadTimeoutSec`(첫 화면 대기, 없으면 `playLimitSec`). `HeroPlayer.vue`가 캠 값을 넘긴다.
- `relay/lib.js`: `createTextCache`(재생 목록 3초 캐시 + 합치기 + 원본 실패 시 30초 옛 목록), `createOriginGuard`(원본이 3번 연속 막히면 60초 쉼, 404·400은 안 셈).
- `relay/vm/server.mjs`: 위 둘을 적용, 조각 캐시 TTL 45→60초.
- 테스트 230개 통과(새 테스트: 목록 캐시·차단기·`maxTotalSec`·`loadTimeoutSec`·하이원 캠 설정).

## ⚠ 집에서 해야 할 일 (VM 서버 파일 올리기)
VM의 22번 포트가 집 IP에서만 열려 있다. 집 와이파이에서:
```
cd ~/Desktop/playground/ski-cctv/relay
ssh -i ~/.ssh/ski-relay-ed25519 opc@168.110.45.62 'sudo cp -a /opt/ski-relay /home/opc/ski-relay-backup'
scp -i ~/.ssh/ski-relay-ed25519 lib.js vm/server.mjs opc@168.110.45.62:/tmp/
ssh -i ~/.ssh/ski-relay-ed25519 opc@168.110.45.62 'sudo install -m 644 /tmp/lib.js /tmp/server.mjs /opt/ski-relay/ && sudo systemctl restart ski-relay && curl -s 127.0.0.1:3000/health'
```
- 되돌리기: `/home/opc/ski-relay-backup`의 파일을 `/opt/ski-relay/`에 다시 복사 → `sudo systemctl restart ski-relay`.
- **올리기 전까지**: 곤지암·무주·오투는 목록 캐시·차단기 없이 10분 라이브가 돈다(기존 서버도 조각 캐시·동시요청 합치기는 있다).
- 올린 뒤: 곤지암·무주·오투 한 캠씩 재생해 보고, `journalctl -u ski-relay --since today`에서 403·502가 없는지 본다.
- **집에서 같이 할 것**: 한국 네트워크에서 하이원 조각 받는 시간 재기:
  `curl -s -H "Origin: https://ss-people0.github.io" -o /dev/null -w "%{time_total}\n" "https://ski-cctv-relay.tjdals3126.workers.dev/api/high1?ch=7&f=<media_...ts>"` (조각 이름은 playlist → chunklist에서 얻는다).

## 2026-12-14 밤 추가: Worker 캐시·합치기 (운영 적용)
- `relay/worker/index.js`의 하이원: 재생 목록 3초·조각 60초(24MB) 메모리 캐시 + 같은 조각 동시 요청은 원본에 한 번만(`X-Relay-Cache: hit|miss|shared`). 첫 시청자는 받는 대로 흘려보내고(tee) 완성본만 뒤에서 복사한다.
- 시험(시험용 Worker): 같은 조각 재요청 1.8초(hit), 동시 요청 1건은 `shared`, 처음 받는 시간은 캐시 유무와 차이 없음(캐시 6.2~9.9초 vs 없음 8.4~11.8초).
- **한계**: 캐시는 Worker 인스턴스별이라 연달아 요청해도 `miss`가 나올 수 있다(인스턴스가 여러 개일 때). 확실히 하려면 Durable Objects.
- **원본 속도는 시간대별로 편차가 크다**: 같은 서울 배치에서 조각 하나가 2.3~5.7초였다가 6~12초(한 번 17초)까지 나왔다. 첫 화면 대기 25초는 이 편차 때문.
- 이 변경은 VM 서버와 무관하게 Worker 배포(`cd relay/worker && npx wrangler deploy`)만으로 적용된다(wrangler 로그인 필요: `npx wrangler login`).

## 위험 · 모르는 것
- Worker는 캐시·합치기가 없어 **시청자 수만큼 하이원 원본에 요청이 간다**(snowpan과 같은 구조). 15초 미리보기라 지금은 부담이 작지만, 도쿄 VM이 막혔던 이유가 확정이 아니라 **Cloudflare 서울 IP도 막힐 수 있다.** 막히면 하이원 캠 url을 원본 http로 되돌려 새 창 링크로.
- 서울 배치여도 조각이 7~9초 걸린 때가 있다(원본이 느린 날 최대 13초) → 15초 미리보기 도중 끊김 가능, 첫 화면 대기는 25초로 늘렸다.
- 원본 부담을 한 명 수준으로 줄이려면 Worker 앞 캐시가 필요: 도메인(연 1만원 안팎)+Cloudflare 캐시 또는 Durable Objects. **도메인 없이 가기로 해서 안 했다.** CDN으로 영상 조각을 대량 제공하는 것이 무료 플랜 약관에 맞는지는 확인 못 했다.
- 하이원 연속 재생(15초 제한 해제)은 아직 안 한다. 원본 부담이 총 시청 시간에 비례해 늘기 때문(차단 위험).
- 아이폰 Safari 실기기 재생은 확인하지 못했다.

## 되돌리는 법
- 하이원 중계 끄기: `cams.ts`의 하이원 `url`을 `http://59.30.12.195:1935/live/chN.stream/playlist.m3u8`로(https에서 새 창 링크로 동작).
- 곤지암·무주·오투 15초로 되돌리기: `liveMaxSec: RELAY_LIVE_MAX_SEC`를 `previewOnly: true`로.

## 2026-12-15 갱신: 하이원을 다시 오라클 VM 중계로 (이 문서의 위 내용보다 최신)
- Worker는 동시 접속에서 CPU 한도(무료 10ms)로 조각이 중간에 잘려(24h 오류율 45%, 8캠 동시 시험 전부 잘림) 쓰지 않는다. 오라클 VM을 **새 예약 IP 168.110.45.62**로 바꿨고(`https://168-110-45-62.sslip.io/api`), 새 IP에서는 하이원 원본이 막히지 않는다.
- 새 IP 단일 연결 조각 2.9·3.7·8.7초 → 6갈래 쪼개기 불필요(옛 IP는 연결당 140~220KB/s로 쓰로틀 후 차단). VM 중계 시험: 4캠 동시(연결 1개씩) 3.4~5.7초, VM CPU idle 72~96%(20명 동시 캐시 수신 중).
- 재차단 방지: 연결 1개 · 목록 8초 캐시 · 동시 캠 5개 상한(503) · 느림 2연속 시 새 캠 5분 쉼. 자세한 값은 CLAUDE.md "하이원 재차단 방지".
- 알려진 것: ch5는 2026-12-15 원본이 404(채널이 꺼져 있거나 이름이 바뀜, 미확인). 상한이 걸리면 사이트에는 "영상을 볼 수 없어요"가 뜬다(503 전용 문구는 아직 없음).
