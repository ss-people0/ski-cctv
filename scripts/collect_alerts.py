"""기상청 API허브 '특보현황 조회'(wrn_now_data)를 받아 public/data/alerts.json 을 만든다.

- 인증키는 환경변수 KMA_AUTH_KEY(GitHub 비밀값)로만 받는다. 로그·화면에 주소/키를 찍지 않는다.
- 스키장 → 특보구역 연결은 RESORT_AREAS 한 곳(시·군 + 구역 종류로 찾는다).
- 받기에 실패하면 파일을 건드리지 않는다(화면은 수집 시각이 3시간 넘으면 알아서 띠를 숨긴다).
- 실행: KMA_AUTH_KEY=... python3 scripts/collect_alerts.py --out public/data/alerts.json
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

URL = "https://apihub.kma.go.kr/api/typ01/url/wrn_now_data.php"
KST = dt.timezone(dt.timedelta(hours=9))

# 스키장 id → (시·군, 볼 구역 종류). 기상청은 특보를 시·군 단위로 내고, 강원 등은 '평창군산지'·'평창군평지'처럼
# 구역을 나눈다(읍면동이 어느 쪽인지 알려 주는 자료는 API에 없다). 그래서 구역 이름(REG_KO)으로 찾는다:
#  - ZONE_MOUNTAIN: '시군'·'시군산지'만(고지대 스키장 — 평지 특보는 해당 없음)
#  - ZONE_PLAIN: '시군'·'시군평지'만(평지 스키장 — 산지 특보는 해당 없음). 홍천군은 산지가 내면뿐이고
#    비발디파크는 서면이라 산지 특보를 받으면 안 된다(2026-12-08 사용자 지적). 평창군산지도 진부면·대관령면만이라
#    봉평면의 휘닉스는 평지 구역으로 본다(같은 날 사용자 지적).
#  - ZONE_ALL: 그 시군의 모든 구역('시군', '시군산지', '시군평지')
# 산지로 둔 곳은 스키장이 높은 산(해발 700m 이상 슬로프)에 있는 경우다. 나머지는 확실치 않아 시군 전체를 본다.
ZONE_MOUNTAIN = "mountain"
ZONE_PLAIN = "plain"
ZONE_ALL = "all"

RESORT_AREAS: dict[str, tuple[str, str]] = {
    "yongpyong": ("평창군", ZONE_MOUNTAIN),  # 대관령면 — 2026-11-29 응답에서 '평창군산지' 확인
    "alpensia": ("평창군", ZONE_MOUNTAIN),  # 대관령면(용평과 같은 구역)
    "phoenix": ("평창군", ZONE_PLAIN),  # 봉평면 → 평창군평지(산지는 진부면·대관령면만)
    "high1": ("정선군", ZONE_MOUNTAIN),  # 고한읍
    "wellihilli": ("횡성군", ZONE_ALL),  # 둔내면
    "gangchon": ("춘천시", ZONE_ALL),
    "vivaldi": ("홍천군", ZONE_PLAIN),  # 서면 — 홍천군산지는 내면만 해당(2026-12-08)
    "oakvalley": ("원주시", ZONE_ALL),
    "jisan": ("이천시", ZONE_ALL),
    "konjiam": ("광주시", ZONE_ALL),  # 경기 광주(광주광역시 아님 — 이름이 달라 섞이지 않는다)
    "muju": ("무주군", ZONE_ALL),
    "o2": ("태백시", ZONE_ALL),  # 2026-11-29 응답에서 '태백시'는 나뉘지 않은 한 구역
    "edenvalley": ("양산시", ZONE_ALL),
}


def zone_matches(reg_ko: str, city: str, zones: str = ZONE_ALL) -> bool:
    if zones == ZONE_MOUNTAIN:
        return reg_ko in (city, f"{city}산지")
    if zones == ZONE_PLAIN:
        return reg_ko in (city, f"{city}평지")
    return reg_ko.startswith(city)


# 응답의 특보종류(한글) → 화면 쪽 종류 코드(src/data/alerts.ts AlertKind). 풍랑·해일 같은 바다 특보는 뺀다.
KINDS = {"대설": "snow", "한파": "cold", "강풍": "wind", "호우": "rain", "건조": "dry",
         "폭염": "heat", "황사": "dust", "안개": "fog", "태풍": "typhoon"}

# 특보가 계속 유효해도 이 시간마다 수집 시각을 갱신해 둔다(화면은 3시간 넘은 파일을 믿지 않는다).
HEARTBEAT = dt.timedelta(minutes=90)

LEVEL_RANK = {"preliminary": 0, "watch": 1, "warning": 2}  # 같은 종류가 겹치면 센 쪽이 이긴다

FIELDS = ["reg_up", "reg_up_ko", "reg_id", "reg_ko", "tm_fc", "tm_ef", "wrn", "lvl", "cmd", "ed_tm"]


def level_of(lvl: str) -> str | None:
    """특보수준 → preliminary/watch/warning. '예비'는 아직 발효 전 예고(특보)다."""
    if lvl.startswith("예비"):
        return "preliminary"
    if lvl.startswith("주의"):
        return "watch"
    if lvl in ("경보", "중대경보"):
        return "warning"
    return None


# 예비특보의 발효시각(TM_EF)은 시각이 아니라 시간대를 뜻한다(응답 머리말의 매칭표).
PRELIMINARY_SLOTS = {
    "0259": "새벽(0~3시)", "0559": "새벽(3~6시)", "0859": "아침(6~9시)", "1159": "오전(9~12시)",
    "1459": "낮(12~15시)", "1759": "늦은 오후(15~18시)", "2059": "저녁(18~21시)", "2359": "밤(21~24시)",
    "1158": "오전(6~12시)", "1758": "오후(12~18시)", "0558": "새벽(0~6시)", "2358": "밤(18~24시)", "1458": "오후(12~18시)",
}


def starts_at(tm_ef: str) -> str | None:
    """'202611300558' → '11월 30일 새벽(0~6시)'. 표에 없는 시각이면 'HH:MM'."""
    if len(tm_ef) != 12 or not tm_ef.isdigit():
        return None
    slot = PRELIMINARY_SLOTS.get(tm_ef[8:12], f"{tm_ef[8:10]}:{tm_ef[10:12]}")
    return f"{int(tm_ef[4:6])}월 {int(tm_ef[6:8])}일 {slot}"


def parse_now_data(text: str) -> list[dict[str, str]]:
    """응답 본문 → 행 목록. 형식이 아니면(오류 페이지 등) ValueError."""
    if "#START7777" not in text:
        raise ValueError("특보현황 응답 형식이 아닙니다")
    rows = []
    for line in text.splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        parts = [p.strip() for p in line.split(",")]
        if len(parts) < len(FIELDS):
            continue
        rows.append(dict(zip(FIELDS, parts)))
    return rows


def fmt_time(tm: str) -> str | None:
    """'202611290600' → '2026-11-29T06:00'"""
    if len(tm) != 12 or not tm.isdigit():
        return None
    return f"{tm[0:4]}-{tm[4:6]}-{tm[6:8]}T{tm[8:10]}:{tm[10:12]}"


def build_alerts(rows: list[dict[str, str]], now: dt.datetime) -> list[dict]:
    """스키장별 현재 유효한 특보와 예비특보. 같은 종류가 겹치면 경보 > 주의보 > 예비, 같으면 최근 발표."""
    now_key = now.astimezone(KST).strftime("%Y%m%d%H%M")
    best: dict[tuple[str, str], dict] = {}
    for r in rows:
        kind = KINDS.get(r["wrn"])
        level = level_of(r["lvl"])
        if kind is None or level is None or "해제" in r["cmd"]:
            continue
        # 주의보·경보는 발효시각이 지난 것만, 예비특보는 반대로 발효 예정(미래)인 것만 띄운다.
        if (level == "preliminary") != (r["tm_ef"] > now_key):
            continue
        for resort_id, (city, zones) in RESORT_AREAS.items():
            if not zone_matches(r["reg_ko"], city, zones):
                continue
            alert = {"resortId": resort_id, "kind": kind, "level": level, "issuedAt": fmt_time(r["tm_fc"]), "zone": r["reg_ko"]}
            if level == "preliminary":
                alert["startsAt"] = starts_at(r["tm_ef"])
            old = best.get((resort_id, kind))
            if old is None or (LEVEL_RANK[level], r["tm_fc"]) > (LEVEL_RANK[old["level"]], old["_fc"]):
                best[(resort_id, kind)] = {**alert, "_fc": r["tm_fc"]}
    return [{k: v for k, v in a.items() if k != "_fc"} for a in best.values()]


def write_if_changed(path: Path, alerts: list[dict], now: dt.datetime) -> bool:
    """바뀐 게 있거나(또는 특보가 있는데 수집 시각이 낡았으면) 쓴다. 쓰면 True."""
    previous: dict = {}
    if path.exists():
        try:
            previous = json.loads(path.read_text(encoding="utf-8"))
        except ValueError:
            previous = {}
    same = previous.get("alerts") == alerts
    stamp = previous.get("updatedAt")
    fresh = bool(stamp) and now - dt.datetime.fromisoformat(stamp) < HEARTBEAT
    if same and (not alerts or fresh):
        return False  # 특보가 계속 없으면 매번 커밋하지 않는다
    data = {"updatedAt": now.astimezone(dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"), "alerts": alerts}
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return True


class TransientError(Exception):
    """기상청이 잠깐 느리거나 오류를 낸 경우(시간 초과·5xx). 다음 실행에서 다시 받으면 된다."""


class PermanentError(Exception):
    """키 오류(401·403)처럼 다시 해도 소용없는 경우."""


ATTEMPTS = 3
TIMEOUT_SEC = 30
# 기상청 API허브가 GitHub 서버에서 가끔 수십 초씩 걸리거나 5xx를 낸다(2026-11-29 실측). 브라우저 이름으로 받으면 더 안정적이었다.
USER_AGENT = "Mozilla/5.0 (compatible; ski-cctv-alerts)"


def fetch(key: str) -> str:
    last: Exception | None = None
    for attempt in range(1, ATTEMPTS + 1):
        req = urllib.request.Request(f"{URL}?authKey={key}", headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_SEC) as res:
                raw = res.read()
        except urllib.error.HTTPError as e:  # URLError보다 먼저(HTTPError가 하위 클래스)
            if e.code in (401, 403):
                raise PermanentError(f"HTTP {e.code} (인증키/활용신청 확인)") from None
            last = e
        except (urllib.error.URLError, OSError) as e:  # 시간 초과·연결 끊김
            last = e
        else:
            try:
                return raw.decode("utf-8")
            except UnicodeDecodeError:
                return raw.decode("euc-kr", errors="replace")  # 기상청 텍스트 응답은 EUC-KR
        if attempt < ATTEMPTS:
            time.sleep(5 * attempt)
    raise TransientError(f"{ATTEMPTS}번 모두 실패: {type(last).__name__}")


def main() -> int:
    ap = argparse.ArgumentParser(description="기상청 특보현황 → alerts.json")
    ap.add_argument("--out", required=True, help="결과 JSON 경로")
    args = ap.parse_args()

    key = os.environ.get("KMA_AUTH_KEY", "").strip()
    if not key:
        print("KMA_AUTH_KEY 환경변수가 없습니다.", file=sys.stderr)
        return 1
    try:
        rows = parse_now_data(fetch(key))
    except TransientError as e:
        # 일시 오류는 실패로 표시하지 않는다(5분마다 실패 알림이 쌓이지 않게). 파일은 그대로, 3시간 넘으면 화면이 띠를 숨긴다.
        print(f"::warning::특보현황 수집을 건너뜀: {e}")
        return 0
    except Exception as e:  # 주소(키 포함)가 새지 않게 예외 문구만 적는다
        print(f"특보현황 수집 실패: {type(e).__name__}: {e}", file=sys.stderr)
        return 1
    now = dt.datetime.now(KST)
    alerts = build_alerts(rows, now)
    changed = write_if_changed(Path(args.out), alerts, now)
    print(f"특보 {len(rows)}건 중 우리 스키장 {len(alerts)}건, {'파일 갱신' if changed else '변경 없음'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
