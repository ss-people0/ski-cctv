# 도쿄 VM 중계 서버 (Oracle Cloud Always Free)

스키장 웹캠의 http 원본을 https로 넘겨주는 중계. Cloudflare Workers 판(`relay/worker/`)과
같은 경로·허용 목록(`relay/lib.js`·`konjiam.js`·`muju.js`·`o2.js`)을 그대로 쓴다.

- 서버: Oracle Cloud `VM.Standard.E2.1.Micro` (ap-tokyo-1, CPU 1/8코어), Oracle Linux 9.8, RAM 498MB + 스왑 1.5GB
- 공인 IP: `168.110.45.62` · 주소: `https://168-110-45-62.sslip.io` (Caddy가 Let's Encrypt 인증서 자동 발급·갱신)
- Node 22.23.5 `/usr/local/bin/node`, Caddy 2.11.9 `/usr/local/bin/caddy` (둘 다 수동 설치 — 패키지 자동 업데이트 없음, 2026-12-01 갱신. 백업: `node.bak-22.14.0`·`caddy.bak-2.9.1`)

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

`.ts` 조각만 인메모리에 **최대 32MB**, TTL 45초, 오래된 것부터 제거(LRU).
같은 조각을 동시에 여러 명이 요청하면 원본에는 한 번만 가고(in-flight Promise 공유) 나머지는 그 결과를 받는다.
원본 동시 요청은 6개로 제한하고, 8MB가 넘는 조각은 캐시하지 않는다.
Node는 `--max-old-space-size=160`, systemd는 `MemoryHigh=250M`/`MemoryMax=320M`로 묶어 두었다.

### 2026-12-01 사고와 재발 방지

가동 20분 만에 VM이 응답 불능이 되었다. 원인은 중계가 아니라 **`oracle-cloud-agent-updater`가 띄운 `dnf`**(RSS 114MB)가
498MB RAM에서 스왑 스래싱(초당 2~7MB 스왑 인/아웃)을 일으킨 것이다. SSH는 TCP 22만 열린 채 배너가 오지 않았고,
OCI 콘솔에서 Reboot을 걸어 약 20분 뒤(강제 전원 차단 후) 복구했다. 이후 아래를 적용했다.

- `dnf-makecache.timer`·`dnf-makecache.service`·`packagekit.service` → disable + mask
- `oracle-cloud-agent-updater.service` → stop + disable (패키지 자동 업데이트 중지. 관리 에이전트 본체는 그대로 둔다)
- 스왑 1GB 추가: 기존 `/.swapfile` 498MB + `/swapfile` 1024MB = 총 1.5GB (`/etc/fstab` 등록)
- 중계 캐시 64MB → 32MB, `--max-old-space-size` 200 → 160, `MemoryHigh=250M`/`MemoryMax=320M`

복구·점검이 필요하면 `harden.sh`(위 설정을 다시 적용)와 `stability.sh`(3라운드 부하 + 메모리 샘플)를 쓴다.
`free -m`에서 `available`이 100MB 아래로 떨어지고 스왑 사용이 계속 늘면 같은 증상이 다시 오는 중이다.

## 보안 구성 (2026-12-01 점검·적용)

- **SSH**: 비밀번호 로그인 꺼짐, 열쇠만 허용. 열쇠는 `~/.ssh/ski-relay-ed25519`(저장소 **밖**, 맥에만 있음 — 잃어버리면 OCI 콘솔 인스턴스 콘솔 연결로 복구). 옛 RSA 열쇠(`ssh-key-2026-12-01`)는 서버에서 삭제(opc·root 모두)했고 맥에서도 `~/.ssh/revoked/`로 치웠다. 저장소에는 `*.key`·`*.pem`이 `.gitignore`에 있다.
- **OCI 보안 목록**: 22번은 **내 집 IP 하나**(`/32`)만 허용(80·443은 전체). 집 IP가 바뀌면 콘솔에서 22번 줄의 소스 CIDR만 고친다.
- **OS 방화벽(firewalld)**: ssh·http·https만. 외부에 열린 포트는 22·80·443뿐, 3000(중계)·2019(Caddy 관리)는 127.0.0.1 전용.
- **서비스 권한**: Caddy는 전용 계정 `caddy`(포트 80/443 여는 권한 하나만), 중계는 `DynamicUser`(`ski-relay`) + systemd 보호 옵션. `systemd-analyze security` 점수 Caddy 9.6→3.6, 중계 8.7→3.0. 되돌리기 백업: `caddy.service.bak-root-20261201`·`ski-relay.service.bak-opc-20261201`.
- **중계 서버(`server.mjs`)**: 접속자(IP)당 1분 240회 제한(넘으면 429), `/api/_diag`와 `?debug=1`은 VM 안(`127.0.0.1:3000`)에서 직접 부를 때만(밖에서는 404·숨김), HSTS·nosniff·CORP 헤더. 내부 호출인지는 Caddy가 붙이는 `X-Forwarded-For` 유무로 판단한다 — 헤더가 없으면 Caddy를 거치지 않은 호출.
- **끈 서비스(삭제 아님)**: `pmcd`·`pmlogger`·`pmie`와 예약 타이머 6개, `rpcbind`, `atd`, `libstoragemgmt`, `mcelog`, `mlocate-updatedb.timer`. `iscsi`·`multipath`·`lvm`·`sssd`는 부팅·로그인에 닿아 일부러 안 건드렸다.
- **로그인 기록**: 2026-12-01 10:26~10:42·14:38~14:40(KST)에 아마존 IP(`34.217.69.158`·`34.211.50.74`)에서 같은 열쇠로 성공 로그인이 있었다 — **피클 AI에게 맡긴 서버 설정 작업**(`harden.sh`와 일치하는 sudo 기록)이라 정상. 이후 열쇠를 교체했다.
- **OS 보안 패치는 아직 안 했다(사용자 결정, 2026-12-01)**: 보안 업데이트 84개 대기(glibc·curl·krb5·libxml2·expat·UEK 커널 6.12.0-208.112.5.4 등, OL 9.8→9.9 올림). 적용하려면 **재부팅**이 필요하고 CPU 1/8코어라 10~20분 걸린다 → 먼저 OCI 콘솔에서 **부트 볼륨 백업**을 만들고, `dnf`는 메모리 상한을 건 `systemd-run`으로(전체 저장소는 250MB를 넘겨 강제 종료됨; `ol9_baseos_latest`+`ol9_UEKR8`만, 380MB 상한이면 끝까지 돈다). 일반 커널(`kernel`)·`cockpit`은 쓰지 않으니 제외.
- 반복 점검: 한 달에 한 번쯤 위 OS 패치와 Node·Caddy 새 버전을 확인한다.

## 5분 수집 신호 (cron-job.org 대체, 2026-12-01)

GitHub 예약 실행은 자주 빠져서 `Collect weather alerts`를 5분마다 깨우던 cron-job.org를 이 서버의 systemd 타이머로 바꿨다.

- `ski-alerts-dispatch.timer`(5분마다) → `ski-alerts-dispatch.service`(oneshot): GitHub API `POST …/actions/workflows/collect-alerts.yml/dispatches`, 성공은 **HTTP 204**(`journalctl -u ski-alerts-dispatch` 에 `dispatch http=204`).
- 토큰: fine-grained PAT(저장소 `ski-cctv`만, **Actions: Read and write**, **만료 1년 → 2027-12-01쯤 갱신**)를 서버 `/etc/ski-relay/gh-header`(root 전용 600, 한 줄 `Authorization: Bearer …`)에 둔다. 서비스는 `LoadCredential`로만 읽어 명령줄에 안 나온다. **토큰을 대화·저장소에 붙여 넣지 말 것.** 갱신: 새 토큰을 복사한 뒤 맥에서 `bash relay/vm/put-gh-token.sh`(클립보드 → 서버, 끝나면 클립보드 비움).
- 서버가 멈추면 수집도 멈춘다(3시간 넘으면 화면이 특보 띠를 숨김 — 틀린 정보를 안 보여 줌). 급하면 cron-job.org 작업의 정지를 풀거나 새 토큰으로 다시 만든다.

## 슬로프 수집 신호 (2026-12-05)

`Collect slope status`도 GitHub 예약이 빠져서(12-05 15:17 실행 누락 → 비 닫힘 반영 지연) VM 타이머로 깨운다. 알림용과 같은 토큰(`gh-header`)을 쓴다.

- `ski-slopes-dispatch@.service`(템플릿, `%i` = 워크플로 입력 `resorts`) + 타이머 둘:
  - `ski-slopes-dispatch-others.timer` → `@exclude-phoenix`: 휘팍 뺀 곳, 08~18시 KST **02·17·32·47분**
  - `ski-slopes-dispatch-phoenix.timer` → `@phoenix`: 휘팍만, 08~18시 KST **10·40분** — **2026-12-11부터 할 일 없음**: 휘팍을 손입력으로 옮겨 워크플로가 이 입력을 받으면 아무것도 안 하고 끝난다(초록, 메일·커밋 없음). 끄려면 `sudo systemctl disable --now ski-slopes-dispatch-phoenix.timer`.
- 성공은 **HTTP 204**(`journalctl -u 'ski-slopes-dispatch@*'`).
- 옛 대응(휘팍이 연속 2번 실패하면 Actions가 빨개져 메일 → 타이머 끄고 워크플로 주석의 휘팍 cron을 되살리기)은 2026-12-11 손입력 전환으로 끝났다 — 휘팍 슬로프 값은 이제 정기 점검 때 사람이 `public/data/slopes.json`에 직접 넣는다(저장소 `CLAUDE.md` "2026-12-11" 절).
- 설치: `sudo cp relay/vm/ski-slopes-dispatch* /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now ski-slopes-dispatch-others.timer ski-slopes-dispatch-phoenix.timer`

## 배포·운영

```bash
# 서버 파일(/opt/ski-relay) 갱신 후
sudo systemctl restart ski-relay
sudo systemctl status ski-relay
journalctl -u ski-relay -n 50 --no-pager

# 중계 확인
curl -s https://168-110-45-62.sslip.io/health
curl -s "https://168-110-45-62.sslip.io/api/high1?ch=1&f=playlist.m3u8"
curl -s "http://127.0.0.1:3000/api/_diag?r=konjiam&cam=cam01&f=playlist.m3u8"  # VM 안에서만(밖에서는 404)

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
- `Caddyfile` — `168-110-45-62.sslip.io` → `127.0.0.1:3000` (flush_interval -1로 HLS 지연 없이 흘려보냄)
- `setup-services.sh` — 유닛 설치·시작(1회용)
- `ssh.py` — SSH/SFTP 도우미(열쇠는 저장소 밖 `~/.ssh/ski-relay-ed25519`)
- `ski-alerts-dispatch.service`·`ski-alerts-dispatch.timer` — 5분 수집 신호(위 섹션), `put-gh-token.sh` — 그 토큰을 서버로 옮기는 스크립트
- 서버에 올릴 때: `scp`로 `/tmp`에 올리고 `sudo install -m 644 … /etc/systemd/system/` → `sudo systemctl daemon-reload` → `sudo systemctl enable --now ski-alerts-dispatch.timer`
- `verify-https.sh`, `test-load.sh`, `test-dedup.sh` — 공인 HTTPS 실측·부하·요청 합치기 확인
- `harden.sh` — 배경 업데이터 중지·스왑 1GB·캐시 32MB 적용(사고 뒤 재적용할 때)
- `stability.sh` — 3라운드 부하(6채널×6동시) + 메모리 샘플

## 구글 로그인 + 스키장 순서 저장 (2026-12-17 구현, **아직 서버에 안 올림**)

- 코드: `relay/account.js`(구글 토큰 확인·세션·순서 파일 저장) + `server.mjs`의 `POST /api/auth`·`GET/PUT /api/order`. 테스트 `relay/account.test.ts`. 화면 쪽은 `src/components/MenuDrawer.vue`·`src/data/account.ts`.
- 구글 토큰(서명·발급자·대상·만료)을 확인한 뒤 우리 세션 토큰(30일)을 준다. 순서는 사용자별 JSON 파일로 `/var/lib/ski-relay`에 저장(파일 이름은 사용자 id 해시). 비밀값(`session-secret`)은 처음 켤 때 자동 생성(권한 600).
- **올리는 순서(집에서 SSH 가능할 때)**
  1. 구글 클라우드 콘솔에서 OAuth 클라이언트 ID(웹 애플리케이션) 만들기 — 승인된 JavaScript 원본에 `https://ss-people0.github.io`, `http://localhost:5173`.
  2. `ski-relay.service`의 `Environment=GOOGLE_CLIENT_ID=`에 그 ID를 적는다(비밀값 아님). **2026-12-17에 이미 적어 뒀다**(콘솔 프로젝트 `ski-cctv-app`, 클라이언트 `ski-cctv-web`) — 서버에 설치만 하면 된다.
  3. `/opt/ski-relay`에 `account.js`와 새 `server.mjs`를 올린다(`lib.js` 등과 같은 폴더 — 평평하게). 서비스 파일은 `/etc/systemd/system/`에 설치 → `sudo systemctl daemon-reload && sudo systemctl restart ski-relay`.
  4. 확인: `curl -s localhost:3000/api/order`가 `login required`(401)이면 정상. ID가 비어 있으면 `login not configured`(503).
  5. 화면 쪽은 같은 ID가 `src/data/account.ts`에 기본값으로 들어 있어 따로 줄 것이 없다(다른 ID로 시험할 때만 `VITE_GOOGLE_CLIENT_ID`). **3~4번(서버)이 끝나기 전에 사이트를 배포하면 메뉴에 구글 버튼이 보이는데 로그인이 실패한다** — 서버를 먼저 올린 뒤 배포. 구글 콘솔 "대상"에서 앱을 "프로덕션"으로 게시해야 테스트 사용자 외에도 로그인된다.
- 서버를 이전 버전으로 되돌리려면 백업해 둔 `server.mjs`로 바꾸고 재시작하면 된다(`account.js`는 남겨 둬도 무해). 저장된 순서는 `/var/lib/ski-relay`에 남는다.
