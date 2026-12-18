#!/usr/bin/env python3
"""스키장 「오늘 슬로프 운영 현황」 수집기.

- 목적: GitHub Actions(파이썬 표준 라이브러리만 사용)에서 각 스키장의
  슬로프 OPEN/CLOSE + (있으면) 운영시간을 모아 `public/data/slopes.json`으로 저장한다.
- 에덴밸리는 수집 불가 → `skipped`로만 남긴다(화면은 공식 코스 목록으로 형식을 갖춘다).
  에덴밸리: 사이트 개편 중, 스키 페이지 본문 비어 있음(2026-11-27 실측).
- 웰리힐리파크는 2026-12-05부터 공홈 '슬로프 오픈현황'(Nuxt SSR `window.__NUXT__`)에서 수집한다.

사용법
    python3 scripts/collect_slopes.py                 # 전부
    python3 scripts/collect_slopes.py yongpyong jisan # 일부만
    python3 scripts/collect_slopes.py --out public/data/slopes.json

설계 메모
- 외부 패키지(requests, bs4) 없이 urllib + re 만 쓴다. Actions 러너에서 설치 단계가 필요 없다.
- 리조트별 함수는 서로 독립이다. 마크업이 바뀌면 그 함수만 고치면 된다.
- 결과에는 항상 `fetchedAt`(조회 시각, KST)과 `sourceDate`(사이트가 밝힌 기준일, 없으면 null)를
  같이 담는다. 지산·알펜시아처럼 사이트가 지난 시즌 값을 그대로 두는 곳이 있어
  "언제 기준 정보인지"를 화면에 표시하지 않으면 오늘 값으로 오해된다.
- 실패는 예외를 밖으로 던지지 않고 `status: "error"`로 담는다(한 곳이 죽어도 나머지는 수집).
"""
from __future__ import annotations

import argparse
import datetime as dt
import gzip
import json
import os
import re
import sys
import urllib.error
import urllib.request
from typing import Any

# ------------------------------------------------------------------ 공통 설정

# 리조트가 WAF/봇 판별에 UA 문자열을 쓰는 곳이 있다(지산: curl UA → 400, 엘리시안 API: curl UA → 403).
# Actions 기본 UA를 쓰지 말고 브라우저 UA를 넣는다.
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
TIMEOUT = 15  # 사이트별. Actions에서는 전체 60초 예산을 잡는 것을 권장.

# 엘리시안은 사이트 JS 번들에 박힌 공개 키가 필요하다. 번들이 바뀌면 이 값도 바뀔 수 있으므로
# 환경변수로 덮어쓸 수 있게 두고, 갱신 지점을 여기 한 곳으로 모은다.
ELYSIAN_API_KEY = os.environ.get("ELYSIAN_API_KEY", "7Ji067mE64OQIOuCmOyLnOuCmOuniA==")

KST = dt.timezone(dt.timedelta(hours=9))


def now_kst() -> dt.datetime:
    return dt.datetime.now(KST)


def today_kst() -> dt.date:
    return now_kst().date()


def get(url: str, *, data: bytes | None = None, headers: dict[str, str] | None = None) -> tuple[int, str]:
    """GET/POST 한 번. (status, body_text)를 돌려주고 HTTP 오류도 상태코드로 돌려준다."""
    h = {"User-Agent": UA, "Accept-Language": "ko,en;q=0.8"}
    h.update(headers or {})
    req = urllib.request.Request(url, data=data, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            raw = r.read()
            if r.headers.get("Content-Encoding") == "gzip":
                raw = gzip.decompress(raw)
            charset = r.headers.get_content_charset() or "utf-8"
            return r.status, raw.decode(charset, "replace")
    except urllib.error.HTTPError as e:  # 400/403/404 등
        body = e.read().decode("utf-8", "replace")
        return e.code, body


def strip_tags(s: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", s)).replace("&nbsp;", " ").strip()


def strip_comments(html: str) -> str:
    """HTML 주석을 지운다. 주석 안에 옛 운영시간·지난 시즌 일정이 남아 있는 사이트가 있어
    (용평 야간 18:30~22:00, 하이원 '운영시간: 주중 09:00~19:00') 먼저 걷어내야 옛 값을 줍지 않는다."""
    return re.sub(r"<!--.*?-->", "", html, flags=re.S)


def base(resort_id: str, name: str, source_url: str) -> dict[str, Any]:
    return {
        "id": resort_id,
        "name": name,
        "sourceUrl": source_url,
        "fetchedAt": now_kst().isoformat(timespec="seconds"),
        "sourceDate": None,   # 사이트가 밝힌 기준일 (없으면 null)
        "status": "ok",       # ok | partial | error
        "hours": [],          # [{"label": "주간", "value": "08:30~16:30"}]
        "slopes": [],         # [{"name": "핑크", "level": "초급", "day": "OPEN", "night": "CLOSE"}]
        "lifts": [],          # [{"name": "뉴레드", "day": "OPEN"}]
        "note": None,
        "error": None,
    }


# ------------------------------------------------------------------ 1. 모나용평
def parse_yongpyong_rows(body: str) -> list[dict[str, Any]]:
    """용평 표 행 → [{name, level, day, night}]. 공식 표 순서와 난이도 이름을 그대로 쓴다.

    - 난이도는 그룹 첫 행의 rowspan <th>에만 있어 다음 행들에 물려준다.
    - 그룹 첫 행은 이름 칸 class가 "lineBold conLeft"라서 " conLeft"만 찾으면 3면(골드파라다이스·블루·
      드래곤파크)을 놓친다(2026-11-26 발견) → class에 conLeft가 들어간 첫 <td>를 이름 칸으로 쓴다.
    """
    rows: list[dict[str, Any]] = []
    level = None
    for row in re.split(r"<tr[^>]*>", body)[1:]:
        th = re.search(r"<th[^>]*>(.*?)</th>", row, re.S)
        if th:
            level = strip_tags(th.group(1)) or level
        cell = re.search(r'<td class="[^"]*conLeft[^"]*">(.*?)</td>', row, re.S)
        states = re.findall(r'<em class="ico (open|close)">(OPEN|CLOSE)</em>', row)
        name = re.sub(r"^(OPEN|CLOSE)\s*", "", strip_tags(cell.group(1))).strip() if cell else ""
        if not name or not states:
            continue
        rows.append({
            "name": name,
            "level": level,
            "day": states[0][1],
            "night": states[1][1] if len(states) > 1 else None,
        })
    return rows


# 슬로프 표가 CLOSE여도 그 슬로프를 직접 오르는 리프트가 돌면 실제로는 탈 수 있다 → 슬로프도 OPEN으로 본다.
# 2026-11-28 현장 확인(성민 님): 공홈 슬로프 표는 `뉴옐로우` CLOSE인데 `뉴옐로우(4인승)` 리프트는 주간 OPEN이었고
# 실제로 그 리프트를 타고 내려왔다. 다만 리프트 이름만 보고 자동으로 이어 붙이면 안 되는 짝이 있다 —
# `레드(4인승)` 리프트는 뉴레드 쪽을 오르는 리프트라서, 이름이 같은 `레드` 슬로프(상급·미개방)까지 열려 버린다.
# 그래서 "이 리프트가 이 슬로프를 직접 오른다"가 확인된 짝만 여기에 적는다. 새로 확인되면 한 줄 추가하면 된다.
# (왼쪽: 슬로프 이름, 오른쪽: 그 슬로프를 오르는 리프트 이름 — 리프트 이름은 탑승인원 표기를 뗀 이름)
YONGPYONG_LIFT_OPENS_SLOPE: dict[str, str] = {"뉴옐로우": "뉴옐로우"}


def parse_yongpyong_lifts(body: str) -> list[dict[str, Any]]:
    """용평 「리프트 운행 현황」 표 행 → [{name, day, night}].

    이름 칸은 `<em class="ico red"></em>\t레드(4인승)</td>`처럼 탑승인원이 붙어 있다. 슬로프 이름과
    맞춰야 하므로 `(4인승)` 표기는 떼고 쓴다. 상태는 슬로프 표와 같은 `<em class="ico open|close">`.
    """
    rows: list[dict[str, Any]] = []
    for row in re.split(r"<tr[^>]*>", body)[1:]:
        cell = re.search(r'<td class="[^"]*conLeft[^"]*">(.*?)</td>', row, re.S)
        states = re.findall(r'<em class="ico (open|close)">(OPEN|CLOSE)</em>', row)
        if not cell or not states:
            continue
        name = re.sub(r"\s*\(\d+인승\)$", "", strip_tags(cell.group(1))).strip()
        if not name:
            continue
        rows.append({
            "name": name,
            "day": states[0][1],
            "night": states[1][1] if len(states) > 1 else None,
        })
    return rows


def apply_yongpyong_lifts(slopes: list[dict[str, Any]], lifts: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """`YONGPYONG_LIFT_OPENS_SLOPE`의 짝에서, 리프트가 OPEN인 칸(주간/야간 각각)만 슬로프를 OPEN으로 올린다.

    리프트가 CLOSE면 표 값을 그대로 둔다. 올린 행에는 `byLift: True`를 남겨, 왜 표와 다른지 파일에서 바로 보이게 한다.
    """
    by_name = {lift.get("name"): lift for lift in lifts}
    rows: list[dict[str, Any]] = []
    for slope in slopes:
        row = dict(slope)
        lift = by_name.get(YONGPYONG_LIFT_OPENS_SLOPE.get(row.get("name") or ""))
        if lift:
            for slot in ("day", "night"):
                if row.get(slot) == "CLOSE" and lift.get(slot) == "OPEN":
                    row[slot] = "OPEN"
                    row["byLift"] = True
        rows.append(row)
    return rows


def parse_yongpyong_hours(html: str) -> list[dict[str, str]]:
    """슬로프 표 머리글의 오늘 운영시간 → [{label, value}].

    머리글의 둘째 줄에 사이트가 그날 값으로 바꾸는 시간이 박혀 있다
    (`<th scope="col"> 08:30~16:30</th>`, 야간 칸은 미운영이면 비어 있다).
    같은 페이지의 `[주간] Daytime 08:00 ~ 16:00`은 무인발권기 '발권가능시간'이라
    리프트 운영시간이 아니다 — 2026-11-28 이 칸을 잘못 읽던 것을 표 머리글로 바꿨다.
    정설·야간은 표에 없어 공식 26/27시즌 리프트&렌탈요금 안내(rentCharge.do) 기준으로 채운다:
    운영 08:30~22:00, 정설 16:30~18:00.
    """
    start = html.find('id="slopeStatus"')
    head = html[html.rfind("<table", 0, start) : start] if start >= 0 else ""
    times = re.findall(r"(\d{2}:\d{2})\s*[~∼]\s*(\d{2}:\d{2})", head)
    day = f"{times[0][0]}~{times[0][1]}" if times else "08:30~16:30"
    night = f"{times[1][0]}~{times[1][1]}" if len(times) > 1 else "18:00~22:00"
    return [
        {"label": "주간", "value": day},
        {"label": "정설", "value": "16:30~18:00"},
        {"label": "야간", "value": night},
    ]


def yongpyong() -> dict[str, Any]:
    """SSR 표. 가장 깔끔한 케이스 — 표 제목에 서버가 만든 오늘 날짜가 찍힌다."""
    url = "https://yongpyong.co.kr/kor/skiNboard/slope/openStatusBoard.do"
    out = base("yongpyong", "모나용평", url)
    status, html = get(url)
    out["httpStatus"] = status
    if status != 200:
        out["status"] = "error"
        out["error"] = f"HTTP {status}"
        return out
    html = strip_comments(html)

    m = re.search(r"슬로프 오픈 현황 \((\d{4}-\d{2}-\d{2})\)", html)
    out["sourceDate"] = m.group(1) if m else None

    # 표 본문만 자른다. 표 밖에 "3월 슬로프 운영일정" 같은 시즌 문구가 함께 있어 전체 파싱은 위험.
    start = html.find('id="slopeStatus"')
    body = html[start : html.find("</tbody>", start)] if start >= 0 else ""

    out["slopes"] = parse_yongpyong_rows(body)

    # 같은 페이지의 「리프트 운행 현황」 표도 읽어, 슬로프 표가 늦게 여는 코스를 리프트 운행으로 보정한다.
    lift_start = html.find('id="liftStatus"')
    lift_body = html[lift_start : html.find("</tbody>", lift_start)] if lift_start >= 0 else ""
    out["lifts"] = parse_yongpyong_lifts(lift_body)
    if out["lifts"]:
        out["slopes"] = apply_yongpyong_lifts(out["slopes"], out["lifts"])

    # 주간·야간은 사이트 표 머리글의 오늘 값을 쓴다(비수기·성수기에 따라 바뀜). 정설은 공식 요금안내 고정값.
    out["hours"] = parse_yongpyong_hours(html)
    # 야간 슬로프가 하나라도 열렸는지(평일 미운영·주말 운영이 섞여 매일 달라짐).
    out["nightOpen"] = any(s.get("night") == "OPEN" for s in out["slopes"])

    if not out["slopes"]:
        out["status"] = "partial"
        out["note"] = "표는 받았지만 슬로프 행을 찾지 못함(마크업 변경 의심)"
    return out


# ------------------------------------------------------------------ 2. 하이원
HIGH1_SLOPE = "https://www.high1.com/ski/slopeView.do?key=748&mode=p"
HIGH1_LIFT = "https://www.high1.com/ski/slopeView.do?key=749&mode=g"


def high1() -> dict[str, Any]:
    """SSR 표 2장(슬로프 + 리프트). 페이지에 '오늘 날짜'와 '운영시간'이 없다.

    운영시간은 HTML 주석(`<!-- <p>운영시간: 주중 09:00~19:00(정설없음)</p>-->`)으로만 남아 있어
    파싱해도 옛 값이다. 시간은 넣지 말고 OPEN/CLOSE만 쓰는 것이 정확하다.
    """
    out = base("high1", "하이원리조트", HIGH1_SLOPE)
    # 페이지에 운영시간이 없어(주석 처리된 옛 값뿐) 공식 이용요금 안내 기준으로 고정한다.
    # 주간 09:00~16:00 · 정설(슬로프 정비) 16:00~18:00 · 야간 18:00~22:00(12/4~).
    # 스키장 운영시간은 시즌마다 거의 안 바뀌므로 고정값으로 둔다. 바뀌면 여기만 고친다.
    out["hours"] = [
        {"label": "주간", "value": "09:00~16:00"},
        {"label": "정설", "value": "16:00~18:00"},
        {"label": "야간", "value": "18:00~22:00"},
    ]
    out["note"] = "운영시간은 공식 이용요금 안내 기준(고정). 슬로프·리프트 OPEN/CLOSE는 실시간."

    # 슬로프 표: 그룹명이 rowspan 칸("<td rowspan=\"4\">제우스<br> (Zeus)</td>")에만 나오고
    # 번호(Ⅰ, Ⅲ-1)가 다음 칸. 이어지는 행에는 그룹 칸이 없으므로 직전 그룹명을 물려준다.
    # 리프트 표: "<th scope=\"row\" rowspan=\"6\">리프트</th><th scope=\"row\">주피터(JUPITER)</th>".
    CODE = re.compile(r"^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩA-Za-z0-9\-]{1,4}$")
    CELL = re.compile(r"<t([dh])([^>]*)>(.*?)</t\1>", re.S)

    def parse(url: str) -> tuple[int, list[dict[str, Any]]]:
        status, html = get(url)
        rows: list[dict[str, Any]] = []
        if status != 200:
            return status, rows
        group = ""
        for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", strip_comments(html), re.S):
            states = re.findall(r"<span class='slope_open (open|close)'>(OPEN|CLOSE)</span>", tr)
            if not states:
                continue
            cells = CELL.findall(tr)  # [(tag, attrs, inner), ...]
            state_at = [i for i, (_, _, inner) in enumerate(cells) if "slope_open" in inner]
            if not state_at:
                continue
            before = [strip_tags(inner) for _, _, inner in cells[: state_at[0]]]
            after = [strip_tags(inner) for _, _, inner in cells[state_at[-1] + 1 :]]

            if before and CODE.match(before[-1] or ""):
                # 슬로프 행: 마지막 칸이 번호. 그룹명은 바로 앞 칸(있을 때만)
                if len(before) >= 2:
                    group = before[-2].split("(")[0].strip()
                name = f"{group}{before[-1]}"
                level = after[0] if after else None
            else:
                # 리프트 행: ["리프트", "주피터(JUPITER)", "6", "950", "약4분", "초급"] 형태.
                # 첫 칸이 구분(리프트/케이블카)이면 두 번째 칸이 이름, 이어지는 행은 첫 칸이 이름.
                group_cell = before[0] if before else ""
                if group_cell in ("리프트", "케이블카", "구분"):
                    name = before[1] if len(before) > 1 else ""
                    group = group_cell
                else:
                    name = group_cell
                level = before[-1] if len(before) > 1 and before[-1] != name else None
            if not name:
                continue
            row: dict[str, Any] = {
                "name": name,
                "day": states[0][1],
                "night": states[1][1] if len(states) > 1 else None,
            }
            if level:
                row["level"] = level
            rows.append(row)
        return status, rows

    s1, slopes = parse(HIGH1_SLOPE)
    s2, lifts = parse(HIGH1_LIFT)
    out["httpStatus"] = [s1, s2]
    out["slopes"] = slopes
    out["lifts"] = lifts
    out["nightOpen"] = any(s.get("night") == "OPEN" for s in slopes)
    if s1 != 200 or s2 != 200:
        out["status"] = "partial" if slopes or lifts else "error"
        out["error"] = f"slope HTTP {s1} / lift HTTP {s2}"
    return out


# ------------------------------------------------------------------ 3. 지산
JISAN_HEADER_SKIP = ("구분", "초급", "중급", "상급", "최상급", "중상급")


# 지산 표의 머리글은 숫자뿐이라 어느 구역(리프트)인지 알기 어렵다. 공식 표 아래 문구
# "슬로프(레몬-1, 1-1 / 오렌지-2 / 뉴오렌지-3 / 블루-5 / 실버-6, 7)"를 그대로 옮겨 숫자 옆에 리프트 이름을 붙인다.
# 리프트 안내 표로는 오렌지·뉴오렌지 리프트가 2·3번, 블루·실버 리프트가 5·6·7번을 함께 오른다.
# 이름은 cams.ts slopeCatalog와 글자까지 똑같이 맞춰야 수집값과 고정 목록이 한 슬로프로 묶인다.
JISAN_SLOPE_LABEL = {
    "1-1": "1·1 (레몬)",
    "1": "1 (레몬)",
    "2": "2 (오렌지)",
    "뉴 오렌지": "뉴 오렌지",  # 코스 이름이 이미 색 이름이다(중급, 별도 코스)
    "3(어린이 전용)": "3 (뉴오렌지·어린이 전용)",
    "5": "5 (블루)",
    "6": "6 (실버)",
    "7": "7 (실버)",
}


def jisan_slope_name(raw: str) -> str:
    """지산 표의 '1-1'은 하이픈이 코스 구분처럼 보여 화면에서는 가운뎃점으로 쓴다(1·1).

    숫자 코스에는 공식 문구의 리프트 이름을 함께 붙인다('1·1' → '1·1 (레몬)').
    같은 이름을 cams.ts slopeCatalog와 맞춰 두어야 수집값과 고정 목록이 한 슬로프로 묶인다.
    """
    key = re.sub(r"\s+", " ", raw).strip()
    if key in JISAN_SLOPE_LABEL:
        return JISAN_SLOPE_LABEL[key]
    return key.replace("-", "·")


def parse_jisan_slopes(table: str) -> list[dict[str, Any]]:
    """지산 슬로프 표 → [{name, slot, state, level}].

    첫 머리글 줄이 코스 이름, 둘째 줄(class="colorN")이 코스별 난이도다.
    난이도는 같은 표에서 바로 읽으므로 따로 손으로 관리하지 않는다.
    """
    headers = [strip_tags(h) for h in re.findall(r'<th scope="col"[^>]*>(.*?)</th>', table, re.S)]
    names = [jisan_slope_name(h) for h in headers if h and not h.startswith(JISAN_HEADER_SKIP)]
    levels = [strip_tags(v) for v in re.findall(r'<th scope="col" class="color\d+"[^>]*>(.*?)</th>', table, re.S)]

    rows: list[dict[str, Any]] = []
    for row in re.split(r"<tr>", table)[1:]:
        t = re.search(r'<td class="tit">\s*([^<]*)<br', row)
        if not t:
            continue
        slot = t.group(1).strip()
        states = []
        for src in re.findall(r"<td[^>]*>\s*<img src='([^']+)'", row):
            if "slope_open" in src:
                states.append("OPEN")
            elif "slope_ready" in src:
                states.append("READY")
            elif "slope_close" in src:
                states.append("CLOSE")
            else:
                states.append("?")
        for i, st in enumerate(states):
            if i >= len(names):
                break
            item: dict[str, Any] = {"name": names[i], "slot": slot, "state": st}
            if i < len(levels) and levels[i]:
                item["level"] = levels[i]
            rows.append(item)
    return rows


# 슬로프 오픈 현황의 시간대 이름 → 화면 라벨. 표 위의 '개장시간/정설시간'과 표 안 행 이름
# '주간/야간/심야'를 함께 읽는다. 순서가 화면 표시 순서다.
JISAN_HOURS = (("개장시간", "주간"), ("정설시간", "정설"), ("주간", "주간"), ("야간", "야간"), ("심야", "심야"))


def parse_jisan_hours(html: str, table: str) -> list[dict[str, str]]:
    """지산 운영시간 → [{label, value}].

    표 위에 '개장시간 09:00 ~ 17:00 / 정설시간 17:00 ~ 18:30', 표 안 행 이름에
    '주간 (09:00~17:00) / 야간 (18:30~24:00) / 심야 (24:00~02:00)'이 있다.
    예전엔 표 안 숫자만 긁어 라벨이 모두 '운영시간'이라 화면에 같은 이름이 세 줄 떴다
    (2026-11-29 수정 — 라벨이 있어야 개장 전 '미운영' 표시·야간 판단이 줄마다 맞는다).
    """
    start = html.find('<table class="slope_table')
    head = strip_tags(strip_comments(html[:start] if start >= 0 else ""))[-1500:]
    body = strip_tags(strip_comments(table))
    found: dict[str, str] = {}
    for text in (head, body):
        for name, label in JISAN_HOURS:
            if label in found:
                continue
            m = re.search(name + r"\s*[\((（]?\s*(\d{2}:\d{2})\s*~\s*(\d{2}:\d{2})", text)
            if m:
                found[label] = f"{m.group(1)}~{m.group(2)}"
    if not found:
        # 시간대 이름을 못 찾은 날(마크업 개편)에는 예전처럼 숫자만 담는다.
        return [
            {"label": "운영시간", "value": v.replace(" ", "")}
            for v in dict.fromkeys(re.findall(r"(\d{2}:\d{2}\s*~\s*\d{2}:\d{2})", table))
        ]
    labels: list[str] = []
    for _, label in JISAN_HOURS:
        if label in found and label not in labels:
            labels.append(label)
    return [{"label": label, "value": found[label]} for label in labels]


def jisan() -> dict[str, Any]:
    """SSR이지만 상태가 이미지 파일명. WAF가 UA를 본다(브라우저 UA 필수).

    현재 페이지에는 지난 시즌(폐장일) 운영안내가 걸려 있다 → sourceDate(안내 기준일)를 반드시 표시.
    """
    url = "https://www.jisanresort.co.kr/w/ski/slopes/info.asp"
    out = base("jisan", "지산리조트", url)
    status, html = get(url, headers={"Referer": "https://www.jisanresort.co.kr/w/ski/"})
    out["httpStatus"] = status
    if status != 200:
        out["status"] = "error"
        out["error"] = f"HTTP {status} (브라우저 UA 확인)"
        return out

    # 탭 제목이 곧 안내 기준일: "2026년 3월 1일 슬로프 운영안내"
    m = re.search(r'<li class="on">\s*<a[^>]*>([^<]*운영안내[^<]*)</a>', html)
    label = m.group(1).strip() if m else None
    if label:
        d = re.search(r"(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일", label)
        out["sourceDate"] = f"{d.group(1)}-{int(d.group(2)):02d}-{int(d.group(3)):02d}" if d else None
        out["note"] = f"안내 기준일: {label}"
    else:
        out["status"] = "partial"
        out["note"] = "운영안내 탭 제목을 찾지 못함"

    start = html.find('<table class="slope_table')
    table = html[start : html.find("</table>", start)] if start >= 0 else ""
    out["slopes"] = parse_jisan_slopes(table)
    out["hours"] = parse_jisan_hours(html, table)
    # 표의 야간 줄(state)에서 야간 슬로프가 열렸는지 본다 → 화면이 야간 운영일인지 판단한다.
    out["nightOpen"] = any("야간" in (s.get("slot") or "") and s.get("state") == "OPEN" for s in out["slopes"])
    return out


# ------------------------------------------------------------------ 4. 휘닉스 평창 (2026-12-11부터 손입력)
def phoenix() -> dict[str, Any]:
    """내부 JSON API. 응답에 기준 날짜가 없어 fetchedAt으로 대신한다.

    주의: 공식 robots.txt가 `Disallow: /api/`. 2026-12-09부터 해외·데이터센터 IP를 막아
    이 수집기에서도 GitHub 러너에서도 타임아웃만 난다 → 자동 수집에서 빼고(MANUAL_RESORTS)
    정기 점검 때 브라우저로 확인해 slopes.json을 직접 고친다. 이 함수는 진단용으로 남긴다.
    """
    url = "https://www.phoenixhnr.co.kr/api/snowpark/slope"
    out = base("phoenix", "휘닉스 평창", url)
    out["note"] = "응답에 기준 날짜 필드가 없음 → 조회 시각(fetchedAt) 표시"
    status, body = get(url, headers={"Accept": "application/json"})
    out["httpStatus"] = status
    if status != 200:
        out["status"] = "error"
        out["error"] = f"HTTP {status}"
        return out
    try:
        data = json.loads(body)
    except json.JSONDecodeError:
        out["status"] = "error"
        out["error"] = "JSON 아님(차단/개편 의심)"
        return out

    for d in data:
        # slopeOpenYn 필드 자체가 없으면 미운영(주간/야간 슬롯이 아예 등록되지 않은 상태)
        out["slopes"].append({
            "name": d.get("slopeNm"),
            "slot": d.get("slopeOpenDivNm"),
            "level": d.get("dfflyNm"),
            "state": "OPEN" if d.get("slopeOpenYn") == "Y" else "CLOSE",
            "hours": d.get("slopeOpenTime"),
        })
    # 응답의 slopeOpenTime 대신, 사이트가 안 주는 정설·야간까지 공식 공지 기준으로 고정한다.
    # 주간 09:00~16:00 · 정설 16:00~18:00 · 야간 18:00~22:00. 시즌마다 거의 안 바뀜. 바뀌면 여기만 고친다.
    out["hours"] = [
        {"label": "주간", "value": "09:00~16:00"},
        {"label": "정설", "value": "16:00~18:00"},
        {"label": "야간", "value": "18:00~22:00"},
    ]
    # 야간 슬롯(slot) 슬로프가 열렸는지로 야간 운영 여부를 판단한다.
    out["nightOpen"] = any("야간" in (s.get("slot") or "") and s.get("state") == "OPEN" for s in out["slopes"])
    return out


# ------------------------------------------------------------------ 5. 엘리시안 강촌
def elysian() -> dict[str, Any]:
    """REST POST. 헤더 3종(브라우저 UA + Origin + x-api-key)이 모두 필요하다.

    응답 `data: []`(빈 배열)은 "전부 CLOSE"가 아니라 "아직 데이터 없음"이다.
    두 경우를 구분해 표시해야 하므로 rows=0이면 status="partial"로 내려보낸다.
    """
    url = "https://api.elysian.co.kr/api/v1/resort-Intro/slope-list"
    out = base("gangchon", "엘리시안 강촌", url)
    out["sourceDate"] = today_kst().isoformat()  # 요청 날짜로 조회하는 구조
    payload = json.dumps({"ASLOPE_DATE": today_kst().isoformat()}).encode()
    status, body = get(url, data=payload, headers={
        "Content-Type": "application/json;charset=UTF-8",
        "Accept": "application/json",
        "Origin": "https://www.elysian.co.kr",
        "Referer": "https://www.elysian.co.kr/",
        "x-api-key": ELYSIAN_API_KEY,
    })
    out["httpStatus"] = status
    if status != 200:
        out["status"] = "error"
        out["error"] = f"HTTP {status}: {body[:120]}"
        out["note"] = "403이면 UA/Origin/x-api-key 중 하나가 바뀐 것(키는 JS 번들에서 갱신)"
        return out
    try:
        j = json.loads(body)
    except json.JSONDecodeError:
        out["status"] = "error"
        out["error"] = "JSON 아님"
        return out

    rows = j.get("data") or []
    def on(v: Any) -> str:
        return "OPEN" if str(v) == "1" else "CLOSE"

    for r in rows:
        # DIVISION은 시간대가 아니라 **공식 난이도**(초급·중급·최상급)다. slot으로 담으면
        # 화면이 난이도 없이 한 덩어리로 묶어 버린다(2026-11-29 수정).
        out["slopes"].append({
            "name": r.get("SLOPE"),
            "level": r.get("DIVISION"),
            "day": on(r.get("WEEKLY")),
            "afternoon": on(r.get("AFTERNOON_A")),
            "night": on(r.get("NIGHT_TIME")),
            "lateNight": on(r.get("LATE_AT_NIGHT")),
            "dawn": on(r.get("EARLY_DAWN")),
        })
    if not rows:
        out["status"] = "partial"
        out["note"] = "응답 data가 빈 배열 — '전부 CLOSE'가 아니라 '26/27 정보 미입력'"
    else:
        # 오늘 야간 슬로프(NIGHT_TIME)가 하나라도 열렸는지 → 화면이 야간 운영일인지 판단한다.
        out["nightOpen"] = any(s.get("night") == "OPEN" for s in out["slopes"])
    return out


# ------------------------------------------------------------------ 6. 알펜시아
SLOT_KEY = {"주간": "day", "야간": "night"}  # 화면 공통 필드명
ALPENSIA_DATE = re.compile(r"\d{4}-\d{2}-\d{2}$")  # 기간 종료일(YYYY-MM-DD)만 인정
# 공식 시간표(cams.ts hours와 같은 값). 슬로프 네비가 '지금이 주간/야간인지'를 이 줄로 정한다.
# 야간 시작일(12/19~2/13)은 슬로프별 야간 기간(`야간Range`)이 이미 반영하므로 여기엔 시각만 둔다.
# shortcut: 시즌 중 시간표가 바뀌면 여기와 cams.ts를 같이 고친다.
ALPENSIA_HOURS = [
    {"label": "주간", "value": "09:00~17:00"},
    {"label": "정설", "value": "17:00~18:30"},
    {"label": "야간", "value": "18:30~21:30"},
]


def parse_alpensia_records(records: list[dict[str, Any]], today: str) -> list[dict[str, Any]]:
    """내장 JSON → 슬로프별 {name, level, 주간/야간 OPEN·CLOSE(오픈~종료일 기준), day, night}.

    "알파 - 난이도" 레코드가 공식 난이도다. 난이도가 "-"인 항목(눈썰매장)은 슬로프가 아니라 뺀다.
    """
    per: dict[str, dict[str, Any]] = {}
    for r in records:
        parts = [p.strip() for p in (r.get("ski700ConditionStatusTitle") or "").split(" - ")]
        data = r.get("ski700ConditionStatusData")
        if len(parts) == 2 and parts[1] == "난이도" and parts[0] != "구분":
            per.setdefault(parts[0], {"slots": {}})["level"] = data
        elif len(parts) == 3 and parts[2] in ("오픈일", "종료일"):
            per.setdefault(parts[0], {"slots": {}})["slots"].setdefault(parts[1], {})[parts[2]] = data

    slopes = []
    for name, info in per.items():
        if info.get("level") == "-":
            continue
        item: dict[str, Any] = {"name": name, "level": info.get("level")}
        for slot, rng in info["slots"].items():
            s, e = rng.get("오픈일"), rng.get("종료일")
            item[slot] = "OPEN" if (s and e and s <= today <= e) else "CLOSE"
            item[f"{slot}Range"] = f"{s}~{e}"
        for slot, key in SLOT_KEY.items():
            if slot in item:
                item[key] = item[slot]
        slopes.append(item)
    return slopes


def alpensia_current_season(slopes: list[dict[str, Any]], today: str) -> bool:
    """슬로프 기간(오픈일~종료일)에 오늘 이후 종료일이 있으면 이번 시즌 값으로 본다.

    사이트의 갱신일(lastUpdusrPnttm)은 관리자가 값을 고친 날이라, 개장 뒤 며칠 지나면 오늘보다 이전이다.
    그것만으로 '지난 시즌'이라 단정하면 26/27 값(알파 주간 2026-11-28~12-07)까지 숨는다(2026-11-29 확인).
    지난 시즌 값은 모든 종료일이 이미 지나 있어 이 검사에 걸리지 않는다.
    """
    for s in slopes:
        for slot in ("주간", "야간"):
            _, sep, end = (s.get(f"{slot}Range") or "").partition("~")
            end = end.strip()
            if sep and ALPENSIA_DATE.fullmatch(end) and end >= today:
                return True
    return False


def alpensia() -> dict[str, Any]:
    """HTML에 박힌 JSON(슬로프별 오픈일~종료일). 오늘 상태는 우리가 계산한다.

    갱신일이 오늘 이전이어도 슬로프 기간이 이번 시즌이면(종료일이 오늘 이후) 현재 값으로 쓴다.
    지난 시즌 기간만 남아 있으면 stale로 두어 화면이 '지난 시즌'으로 숨긴다.
    """
    url = "https://www.alpensia.com/ski/slope-now.do"
    out = base("alpensia", "알펜시아", url)
    status, html = get(url)
    out["httpStatus"] = status
    if status != 200:
        out["status"] = "error"
        out["error"] = f"HTTP {status}"
        return out

    m = re.search(r"var json = \$\.parseJSON\('(\[.*?\])'\);", html, re.S)
    if not m:
        out["status"] = "error"
        out["error"] = "내장 JSON을 찾지 못함(개편 의심)"
        return out
    raw = m.group(1).replace("\\'", "'")
    try:
        records = json.loads(raw)
    except json.JSONDecodeError as e:
        out["status"] = "error"
        out["error"] = f"내장 JSON 파싱 실패: {e}"
        return out

    updates = sorted({r.get("lastUpdusrPnttm") for r in records if r.get("lastUpdusrPnttm")})
    out["lastUpdate"] = updates
    updated = updates[-1][:10] if updates else None  # 사이트가 값을 마지막으로 고친 날
    out["sourceDate"] = updated

    today = today_kst().isoformat()
    out["slopes"] = parse_alpensia_records(records, today)
    out["hours"] = [dict(row) for row in ALPENSIA_HOURS]

    if updated and updated < today:
        if alpensia_current_season(out["slopes"], today):
            # 갱신일은 지났어도 기간이 이번 시즌이다 → 지난 시즌으로 숨기지 않는다.
            # 슬로프별 기간으로 오늘 운영 여부를 계산했으므로 화면의 기준일은 오늘이다
            # (갱신일을 그대로 두면 "11월 27일 기준이에요"처럼 낡은 날짜가 뜬다 — 2026-12-01 사용자 지적).
            out["sourceDate"] = today
            out["note"] = f"갱신일 {updated} · 슬로프별 기간으로 오늘 운영 여부를 계산"
        else:
            out["status"] = "stale"
            out["note"] = f"사이트 값이 {updated} 갱신 이후 그대로 — 지난 시즌 값일 수 있음"
    return out


# ------------------------------------------------------------------ 7. 웰리힐리파크
# 2026-12-05: 개장 뒤 공홈 '슬로프 오픈현황'이 평범한 GET 200으로 열려 자동 수집으로 바꿨다.
# Nuxt 2가 HTML에 심는 `window.__NUXT__`의 `data[0].slopeStatus`에 슬로프별 주간(`aftn`)·
# 야간/심야(`mngt`·`angt`) Y/N과 갱신 시각(`modYmd`·`modHis`)이 그대로 들어 있다.
# 화면 표의 칸도 같은 값으로 그린다(페이지 청크 `operatingTimes`: 주간=`aftn`, 야간/심야=`mngt`+`angt`).
# 11/25에 '개발자 도구 차단'으로 skip 했던 것은 개장 전 렌더 청크가 404였던 시기의 일이다.
WELLI_PAGE = "https://www.wellihillipark.com/snowpark/ski-school/schedule/open-slope"
# 공식 시간표(cams.ts hours와 같은 값). 슬로프 네비가 '지금이 주간/야간인지'를 이 줄로 정한다.
# shortcut: 면마다 다른 시간(19:00~21:00 등)은 반영 안 함, 공홈이 시간표를 바꾸면 여기와 cams.ts를 같이 고친다.
WELLI_HOURS = [
    {"label": "주간", "value": "09:00~16:30"},
    {"label": "정설", "value": "16:30~18:30"},
    {"label": "야간", "value": "18:30~22:00"},
]

# 공홈 갱신이 하루 늦은 날 — 공지로 오늘 운영이 확인된 그날에만 기준일을 오늘로 올린다.
# key: 공홈이 밝힌 마지막 갱신일, value: (보정해 줄 날, 근거). 보정해 줄 날이 아니면 원시 값을 그대로 쓴다.
# 2026-12-11: 12/9 공지(별도 공지까지 델타1=D1 주간 운영, 야간·심야 미운영)대로 오늘도 같은 운영인데
#   공홈 '슬로프 오픈현황'이 12/10 00:04:41 값에서 멈춰 있어 화면이 '어제(12/10) 기준'으로 떴다(사용자 요청).
#   → 그날 하루만 오늘 기준으로 올리고, 원시 갱신 시각은 `siteUpdatedAt`과 note에 그대로 남긴다.
#   공홈이 12/11 이후 값으로 갱신되면 이 표가 걸리지 않아 원시 값을 따른다(12/12 이후엔 아무 효과가 없다).
# 2026-12-16: 공홈 '슬로프 오픈현황'이 12/15 07:45:34에서 멈춰 있어 화면이 '어제(12/15) 기준'으로 떴다(사용자 요청).
#   12/12 공지(seq 939)가 12/13~ 주간 09:00~16:30 · 오픈슬로프 D1이라 어제 값(D1 주간·델타 리프트)이 오늘도 그대로다.
#   → 12/16 하루만 오늘 기준으로 올렸다.
# 2026-12-17: 공홈 갱신 시각이 아직 12/15 07:45:34 그대로(12/17 08:00 아침 확인, 공지 seq 941 이후 휴장·변경 공지 없음).
#   12/12 공지(seq 939) 운영(D1 주간 09:00~16:30)이 오늘도 그대로라 → 12/17 하루만 오늘 기준으로 올린다.
#   공홈이 12/16 이후 값으로 갱신되면 표가 걸리지 않고, 12/18부터는 아무 효과가 없다.
# 2026-12-18: 공홈 '슬로프 오픈현황'이 12/17 11:10:02에서 멈춰 있어 화면이 '어제(12/17) 기준'으로 떴다(09:15 확인).
#   12/17 공지(seq 942)가 12/17~18 주간 09:00~16:30 · 오픈슬로프 D1(델타)이라 어제 값(D1 주간)이 오늘도 그대로다.
#   → 12/18 하루만 오늘 기준으로 올린다. 공홈이 12/18 값으로 갱신되면 표가 걸리지 않고, 12/19부터는 아무 효과가 없다.
WELLI_SOURCE_DATE_CARRY_OVER: dict[str, tuple[str, str]] = {
    "2026-12-10": ("2026-12-11", "12/9 공지(델타1 주간 운영)"),
    "2026-12-15": ("2026-12-17", "12/12 공지(오픈슬로프 D1·주간 09:00~16:30)"),
    "2026-12-17": ("2026-12-18", "12/17 공지(942 · 12/17~18 주간 D1·09:00~16:30)"),
}


# 공식 표에 실제로 나오는 19면. 응답에는 `E+`·`Z1` 레코드도 있지만 공식 표에도 cams.ts 카탈로그에도 없어 뺀다.
# 값은 cams.ts `slopeCatalog`의 이름과 글자까지 같아야 화면이 한 면으로 묶는다(그래서 난이도는 여기서 주지 않고
# 카탈로그가 채우게 둔다 — 공식 표와 카탈로그의 난이도 표기가 A1·C2에서 다르다).
WELLI_SLOPES: dict[str, str] = {
    "a1": "A1 펀파크",
    "a2": "A2 비기너파크",
    "a3": "A3 펀슬로프",
    "b1": "B1",
    "b2": "B2",
    "c1": "C1",
    "c2": "C2",
    "c3": "C3",
    "c4": "C4",
    "c5": "C5",
    "d1": "D1",
    "d2": "D2 하프파이프",
    "d3": "D3",
    "d+": "D+",
    "e1": "E1",
    "e2": "E2",
    "e3": "E3",
    "s1": "S1",
    "s2": "S2",
}

# ── Nuxt 2 `window.__NUXT__` 풀이 ────────────────────────────────────────────
# 페이로드는 `(function(a,b,c,…){return {…}}(null,"N","",…));` 꼴이다. 값은 인자 이름으로 줄여 심고
# (빈 문자열·"N"처럼 반복되는 값), 키는 `"e+"`처럼 따옴표로 싸이기도 한다. 그래서 JSON으로 바로 못 읽고
# JS 값 문법을 아주 조금만 아는 파서로 읽는다(문자열·숫자·true/false/null·객체·배열·식별자).
_JS_NUMBER = re.compile(r"-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?")
_JS_IDENT = re.compile(r"[A-Za-z_$][A-Za-z0-9_$]*")
_JS_ESCAPE = {"n": "\n", "t": "\t", "r": "\r", "b": "\b", "f": "\f", "v": "\v", "0": "\0"}
_NUXT_HEAD = re.compile(r"window\.__NUXT__\s*=\s*\(function\s*\(([^)]*)\)\s*\{\s*return\s*", re.S)


def _js_string(text: str, i: int) -> tuple[str, int]:
    """i가 여는 따옴표일 때 JS 문자열 하나를 읽어 (값, 다음 위치). `\u002F` 같은 이스케이프를 푼다."""
    quote = text[i]
    i += 1
    out: list[str] = []
    while i < len(text):
        ch = text[i]
        if ch == "\\":
            nxt = text[i + 1]
            if nxt == "u":
                out.append(chr(int(text[i + 2 : i + 6], 16)))
                i += 6
                continue
            if nxt == "x":
                out.append(chr(int(text[i + 2 : i + 4], 16)))
                i += 4
                continue
            out.append(_JS_ESCAPE.get(nxt, nxt))
            i += 2
            continue
        if ch == quote:
            return "".join(out), i + 1
        out.append(ch)
        i += 1
    raise ValueError("따옴표가 닫히지 않음")


def _js_value(text: str, i: int, env: dict[str, Any]) -> tuple[Any, int]:
    """JS 값 하나를 읽어 (값, 다음 위치). 식별자는 env(인자)에서 꺼내고 모르는 이름은 None."""
    while i < len(text) and text[i].isspace():
        i += 1
    if i >= len(text):
        raise ValueError("값이 일찍 끝남")
    ch = text[i]
    if ch in "'\"":
        return _js_string(text, i)
    if ch == "{":
        return _js_object(text, i, env)
    if ch == "[":
        return _js_array(text, i, env)
    m = _JS_NUMBER.match(text, i)
    if m:
        raw = m.group(0)
        return (float(raw) if any(c in raw for c in ".eE") else int(raw)), m.end()
    m = _JS_IDENT.match(text, i)
    if m:
        name = m.group(0)
        if name == "true":
            return True, m.end()
        if name == "false":
            return False, m.end()
        if name in ("null", "undefined"):
            return None, m.end()
        return env.get(name), m.end()
    raise ValueError(f"알 수 없는 값: {text[i:i + 20]!r}")


def _js_object(text: str, i: int, env: dict[str, Any]) -> tuple[dict[str, Any], int]:
    """i가 여는 `{`일 때 객체 하나를 읽어 (dict, 다음 위치)."""
    obj: dict[str, Any] = {}
    i += 1
    while True:
        while i < len(text) and (text[i].isspace() or text[i] == ","):
            i += 1
        if i >= len(text):
            raise ValueError("객체가 닫히지 않음")
        if text[i] == "}":
            return obj, i + 1
        if text[i] in "'\"":
            key, i = _js_string(text, i)
        else:
            m = _JS_IDENT.match(text, i)
            if not m:
                raise ValueError(f"키를 읽지 못함: {text[i:i + 20]!r}")
            key, i = m.group(0), m.end()
        while i < len(text) and text[i].isspace():
            i += 1
        if i >= len(text) or text[i] != ":":
            raise ValueError(f"키 뒤에 ':'가 없음: {text[i:i + 20]!r}")
        obj[key], i = _js_value(text, i + 1, env)


def _js_array(text: str, i: int, env: dict[str, Any]) -> tuple[list[Any], int]:
    """i가 여는 `[`일 때 배열 하나를 읽어 (list, 다음 위치)."""
    arr: list[Any] = []
    i += 1
    while True:
        while i < len(text) and (text[i].isspace() or text[i] == ","):
            i += 1
        if i >= len(text):
            raise ValueError("배열이 닫히지 않음")
        if text[i] == "]":
            return arr, i + 1
        value, i = _js_value(text, i, env)
        arr.append(value)


def parse_nuxt_payload(html: str) -> Any:
    """Nuxt 2가 HTML에 심은 `window.__NUXT__` 페이로드를 dict로 푼다(페이지 구조가 그대로면 값이 바뀌어도 된다).

    인자 목록을 먼저 읽어 이름→값 표를 만든 뒤 본문을 다시 읽는다. 실패는 ValueError로 올려
    호출한 리조트 함수가 `status: "error"`로 담게 한다(다른 리조트 수집은 계속된다).
    """
    m = _NUXT_HEAD.search(html)
    if not m:
        raise ValueError("window.__NUXT__ 를 찾지 못함(개편 의심)")
    params = [p.strip() for p in m.group(1).split(",") if p.strip()]
    # 1) 본문 끝 위치만 알아낸다(값은 아직 인자를 몰라 비어 있다).
    _, body_end = _js_value(html, m.end(), {})
    tail = re.match(r"\s*\}\s*\(", html[body_end:])
    if not tail:
        raise ValueError("__NUXT__ 인자 목록을 찾지 못함")
    start = body_end + tail.end()
    depth, j, quote = 1, start, ""
    while j < len(html):
        ch = html[j]
        if quote:
            if ch == "\\":
                j += 2
                continue
            if ch == quote:
                quote = ""
        elif ch in "'\"":
            quote = ch
        elif ch in "([{":
            depth += 1
        elif ch in ")]}":
            depth -= 1
            if depth == 0:
                break
        j += 1
    values: list[Any] = []
    env: dict[str, Any] = {}
    k = start
    while k < j:
        if html[k].isspace() or html[k] == ",":
            k += 1
            continue
        value, k = _js_value(html, k, env)
        values.append(value)
        if len(values) <= len(params):
            env[params[len(values) - 1]] = value
    data, _ = _js_value(html, m.end(), dict(zip(params, values)))
    return data


def _welli_flag(raw: Any) -> str | None:
    """공식 표의 Y/N → OPEN/CLOSE. 모르는 값(빈칸)은 None(정보 없음)."""
    text = str(raw or "").strip().upper()
    if text == "Y":
        return "OPEN"
    return "CLOSE" if text == "N" else None


def _welli_slot(record: dict[str, Any], *keys: str) -> str | None:
    """`keys`(주간=aftn / 야간·심야=mngt·angt) 중 하나라도 Y면 OPEN, 모두 N이면 CLOSE, 값이 모자라면 None."""
    states = [_welli_flag(record.get(key)) for key in keys]
    if "OPEN" in states:
        return "OPEN"
    return "CLOSE" if all(state is not None for state in states) else None


def _welli_stamp(record: dict[str, Any]) -> str | None:
    """`modYmd`("20261205")·`modHis`("075141") → "2026-12-05 07:51:41"."""
    ymd = str(record.get("modYmd") or "")
    if len(ymd) != 8 or not ymd.isdigit():
        return None
    his = str(record.get("modHis") or "")
    stamp = f"{ymd[:4]}-{ymd[4:6]}-{ymd[6:]}"
    return f"{stamp} {his[:2]}:{his[2:4]}:{his[4:]}" if len(his) == 6 and his.isdigit() else stamp


def parse_wellihilli(payload: Any) -> tuple[list[dict[str, Any]], list[dict[str, Any]], str | None]:
    """`__NUXT__` 페이로드 → (슬로프 행, 리프트 행, 사이트 갱신 시각).

    슬로프 행은 카탈로그 19면 순서로 모두 돌려준다. 응답에 빠진 코드는 상태 칸 없이(화면은 '정보 미확인') 둔다.
    """
    try:
        page = (payload.get("data") or [{}])[0] or {}
        slope_status = page.get("slopeStatus") or {}
        lift_status = page.get("liftStatus") or {}
    except (AttributeError, IndexError, TypeError) as e:
        raise ValueError(f"__NUXT__ 구조가 다름(개편 의심): {e}") from e
    if not isinstance(slope_status, dict) or not slope_status:
        raise ValueError("__NUXT__ 에 slopeStatus 가 없음(개편 의심)")

    records = {str(key).strip().lower(): value for key, value in slope_status.items() if isinstance(value, dict)}
    slopes: list[dict[str, Any]] = []
    for code, name in WELLI_SLOPES.items():
        record = records.get(code)
        if record is None:
            slopes.append({"name": name})  # 상태 칸 없이 → 화면은 '정보 미확인'
            continue
        slopes.append({
            "name": name,
            "day": _welli_slot(record, "aftn"),
            "night": _welli_slot(record, "mngt", "angt"),
        })
    lifts: list[dict[str, Any]] = []
    if isinstance(lift_status, dict):
        for name, record in lift_status.items():
            if not isinstance(record, dict):
                continue
            lifts.append({
                "name": str(name),
                "day": _welli_slot(record, "aftn"),
                "night": _welli_slot(record, "mngt", "angt"),
            })
    stamps = sorted(s for s in (_welli_stamp(r) for r in records.values()) if s)
    return slopes, lifts, (stamps[-1] if stamps else None)


def welli_source_date(stamp: str | None, today: dt.date) -> tuple[str | None, str | None]:
    """공홈이 밝힌 갱신 시각 → 화면에 쓸 기준일. (기준일, 보정 근거)를 돌려주고, 보정하지 않았으면 근거는 None.

    갱신일이 `WELLI_SOURCE_DATE_CARRY_OVER`의 key이고 그 값이 오늘이면 오늘로 올린다(공지로 확인된 그날 하루만).
    """
    if not stamp:
        return None, None
    raw = stamp[:10]
    target, reason = WELLI_SOURCE_DATE_CARRY_OVER.get(raw, ("", ""))
    return (target, reason) if target == today.isoformat() else (raw, None)


def wellihilli() -> dict[str, Any]:
    """공홈 '슬로프 오픈현황'(Nuxt SSR). 표와 같은 값을 `window.__NUXT__`에서 읽는다.

    운영시간은 슬로프마다 따로 적혀 있어(특정 면만 19:00~21:00 등) 공홈에서 읽지 않고, 공식 시간표(`WELLI_HOURS`,
    cams.ts와 같은 값)를 고정으로 싣는다. 슬로프 네비가 주간/야간을 가리려면 `hours`가 있어야 한다.
    """
    out = base("wellihilli", "웰리힐리파크", WELLI_PAGE)
    status, html = get(WELLI_PAGE)
    out["httpStatus"] = status
    if status != 200:
        out["status"] = "error"
        out["error"] = f"HTTP {status}"
        return out
    try:
        payload = parse_nuxt_payload(html)
        slopes, lifts, stamp = parse_wellihilli(payload)
    except (ValueError, TypeError, IndexError, KeyError) as e:
        out["status"] = "error"
        out["error"] = f"슬로프 오픈현황 파싱 실패: {e}"
        return out

    out["slopes"] = slopes
    out["lifts"] = lifts
    out["hours"] = [dict(row) for row in WELLI_HOURS]
    source_date, carried = welli_source_date(stamp, today_kst())
    out["sourceDate"] = source_date
    if stamp:
        out["siteUpdatedAt"] = stamp
    out["nightOpen"] = any(row.get("night") == "OPEN" for row in slopes)
    note = f"공홈 '슬로프 오픈현황' 실시간 수집 — 사이트 갱신 {stamp}" if stamp else "공홈 '슬로프 오픈현황' 실시간 수집(갱신 시각 없음)"
    if carried:
        # 화면은 오늘 기준으로 보여 주되, 공홈이 멈춘 시작과 그 근거는 여기 남긴다.
        note += f" · 공홈 갱신이 {stamp[:10]}에서 멈춤 — {carried} 확인되어 오늘 기준으로 표시"
    missing = [row["name"] for row in slopes if "day" not in row]
    if missing:
        out["status"] = "partial"
        note += f" · 표에 없는 슬로프: {', '.join(missing)}"
    out["note"] = note
    return out


# ------------------------------------------------------------------ 8. 비발디파크
# 2026-12-01 소노 새 사이트(https://www.sonohotelsresorts.com/skiboard)로 개편. 공홈 '운영상황'이 쓰는
# JSON을 그대로 부른다(인증·쿠키·토큰 없이 평범한 GET 200). 구 사이트 API(dmparse)는 개방 값(daytimeYn 등)이
# 전부 null로 돌아와서 슬로프별 현황을 더는 주지 못한다.
VIVALDI_PAGE = "https://www.sonohotelsresorts.com/skiboard"
VIVALDI_API = (
    "https://www.sonohotelsresorts.com/api/hms/user/management/statusSki/"
    "mainTodayDetail/SKI_BOARD_VP?lang=ko&deviceType=PC&mobileAppYn=N"
)

# 공홈 API는 코스마다 난이도(courseCdNm)를 주지만, 우리 칩 색은 cams.ts slopeCatalog(공식 슬로프 안내 표)를
# 정본으로 쓴다 — 공홈 API는 테크노Ⅰ·펑키를 '상급'으로 주는 등 두 곳이 달라서 그대로 쓰면 칩 색이 섞인다
# (2026-12-01 사용자 요청). 락은 24/25 시즌부터 미운영이라 카탈로그 이름에 그렇게 붙어 있어 이름도 맞춘다
# (안 맞추면 같은 코스가 두 줄로 갈라진다).
VIVALDI_CATALOG: dict[str, tuple[str, str]] = {
    "블루스": ("블루스", "초심"),
    "발라드": ("발라드", "초급"),
    "재즈": ("재즈", "중급"),
    "레게": ("레게", "중상급"),
    "클래식": ("클래식", "중상급"),
    "펑키": ("펑키", "중상급"),
    "테크노Ⅰ": ("테크노Ⅰ", "중상급"),
    "테크노Ⅱ": ("테크노Ⅱ", "상급"),
    "힙합Ⅰ": ("힙합Ⅰ", "중상급"),
    "힙합Ⅱ": ("힙합Ⅱ", "중상급"),
    "락": ("락(미운영)", "최상급"),
}

# 시간대: dateTimezoneList[]의 statusTimezoneCd가 주간(DAY)·야간(NIGHT)·심야(ALL_NIGHT),
# 코스마다 dateCourseTimezoneList[]의 칸은 아이콘으로 어느 시간대인지 알아본다(응답 순서에 기대지 않는다).
VIVALDI_TZ_BY_CODE = {"DAY": "day", "NIGHT": "night", "ALL_NIGHT": "dawn"}
VIVALDI_TZ_BY_ICON = {"st-sun.svg": "day", "st-moon.svg": "night", "st-allnight.svg": "dawn"}


def _vivaldi_zone_field(zone: dict[str, Any]) -> str:
    """시간대 항목 → day/night/dawn. 모르는 코드면 빈 값."""
    return VIVALDI_TZ_BY_CODE.get((zone.get("statusTimezoneCd") or "").upper(), "")


def _vivaldi_slot_field(slot: dict[str, Any]) -> str:
    """코스에 붙은 시간대 칸(아이콘 st-sun/st-moon/st-allNight) → day/night/dawn. 모르는 아이콘이면 빈 값."""
    icon = (slot.get("iconPath") or "").rsplit("/", 1)[-1].lower()
    return VIVALDI_TZ_BY_ICON.get(icon, "")


def _hhmm(raw: Any) -> str | None:
    """'0900' → '09:00'. 숫자 네 자리가 아니면 None."""
    digits = re.sub(r"\D", "", str(raw or ""))
    return f"{digits[:2]}:{digits[2:]}" if len(digits) == 4 else None


def parse_vivaldi_hours(zones: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """오늘의 주간·야간 시각 → [{'label': '주간', 'value': '09:00~17:30'}].

    심야는 시각이 09:00/18:00 더미로 오므로 시간표에 넣지 않는다(운영 여부만 openYn으로 본다).
    """
    hours: list[dict[str, Any]] = []
    for zone in zones:
        field = _vivaldi_zone_field(zone)
        if field not in ("day", "night"):
            continue
        bgn, end = _hhmm(zone.get("bgnTime")), _hhmm(zone.get("endTime"))
        if not bgn or not end:
            continue
        hours.append({"label": "주간" if field == "day" else "야간", "value": f"{bgn}~{end}"})
    return hours


def parse_vivaldi_courses(body: dict[str, Any]) -> list[dict[str, Any]]:
    """오늘의 스키장 상세 JSON(body) → [{name, level, day, night, dawn}].

    코스마다 dateCourseTimezoneList[]의 openCd가 그 시간대의 운영(OPEN)/운휴(CLOSE)다.
    같은 코스가 시간대마다 courseList에 다시 나오므로 이름으로 한 줄로 모은다(순서는 주간 목록 그대로).
    """
    zones = [z for z in (body.get("dateTimezoneList") or []) if _vivaldi_zone_field(z)]
    rows: list[dict[str, Any]] = []
    index: dict[str, dict[str, Any]] = {}
    for zi, zone in enumerate(zones):
        field = _vivaldi_zone_field(zone)
        for course in zone.get("courseList") or []:
            name = (course.get("courseNm") or "").strip()
            if not name:
                continue
            row = index.get(name)
            if row is None:
                display, level = VIVALDI_CATALOG.get(
                    name, (name, (course.get("courseCdNm") or "").strip())
                )
                row = {"name": display}
                if level:
                    row["level"] = level
                index[name] = row
                rows.append(row)
            slots = course.get("dateCourseTimezoneList") or []
            slot = next((s for s in slots if _vivaldi_slot_field(s) == field), None)
            if slot is None and len(slots) == len(zones):  # 아이콘이 낯설 때만 응답 순서로 대신 찾는다
                slot = slots[zi]
            if slot is None:
                continue
            row[field] = "OPEN" if (slot.get("openCd") or "").upper() == "OPEN" else "CLOSE"
    # 심야만 여는 날은 화면이 그 줄을 '개방'으로 보여 줄 수 있게 state로도 넘긴다(옛 수집기와 같은 규칙).
    for row in rows:
        if row.get("dawn") == "OPEN" and row.get("night") != "OPEN" and row.get("day") != "OPEN":
            row["state"] = "OPEN"
    return rows


def vivaldi() -> dict[str, Any]:
    """공홈 '오늘의 스키장' 상세 API(JSON). 오늘 기준일·운영시간·코스별 개방을 한 번에 준다."""
    out = base("vivaldi", "비발디파크", VIVALDI_PAGE)
    status, raw = get(VIVALDI_API, headers={
        "Referer": VIVALDI_PAGE,
        "Accept": "application/json",
    })
    out["httpStatus"] = status
    if status != 200:
        out["status"] = "error"
        out["error"] = f"HTTP {status}"
        return out
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        out["status"] = "error"
        out["error"] = "JSON 아님(개편 의심)"
        return out

    body = data.get("body") if isinstance(data, dict) else None
    if not isinstance(body, dict) or not body:
        out["status"] = "error"
        out["error"] = "응답에 오늘 현황(body)이 없음(개편 의심)"
        return out

    # statusYmd는 'YYYYMMDD'로 온다 → 사이트가 밝힌 기준일(YYYY-MM-DD)로 적는다.
    ymd = re.sub(r"\D", "", str(body.get("statusYmd") or ""))
    if len(ymd) == 8:
        out["sourceDate"] = f"{ymd[:4]}-{ymd[4:6]}-{ymd[6:]}"

    zones = body.get("dateTimezoneList") or []
    out["hours"] = parse_vivaldi_hours(zones)
    out["slopes"] = parse_vivaldi_courses(body)
    # 야간: 공홈이 야간 시간대를 닫았다고 하면 오늘 야간은 운영하지 않는다.
    night = next((z for z in zones if _vivaldi_zone_field(z) == "night"), None)
    out["nightOpen"] = any(s.get("night") == "OPEN" for s in out["slopes"])
    if night is not None and (night.get("openYn") or "").upper() != "Y":
        out["nightOpen"] = False

    if not out["slopes"]:
        out["status"] = "partial"
        out["note"] = "코스 목록이 비어 있음(개편 의심)"
    elif not any(k in s for s in out["slopes"] for k in ("day", "night", "dawn")):
        out["status"] = "partial"
        out["note"] = "코스에 시간대별 운영 값이 없음(개편 의심)"
    return out


# ------------------------------------------------------------------ 9. 무주덕유산리조트
MUJU_POPUP = "https://www.mdysresort.com/convert_main_slope_221207.asp"
MUJU_LEVEL = {"초급자용": "초급", "중급자용": "중급", "상급자용": "상급", "최상급자용": "최상급"}


def muju_slope_name(raw: str) -> str:
    """'스피츠하단' → '스피츠 하단'. 상세 화면·slopeCatalog와 이름을 맞춰야 칩이 한 슬로프로 묶인다."""
    name = re.sub(r"\s+", " ", raw).strip()
    if name.endswith(("상단", "하단")) and not name.endswith((" 상단", " 하단")):
        name = f"{name[:-2]} {name[-2:]}"
    return name


def parse_muju_courses(html: str) -> list[dict[str, Any]]:
    """오픈슬로프 popup의 코스 목록 → [{name, level, day, night}].

    코스마다 `<p>이름</p><ul class="color_check">` 아래 칸이 5개(새벽·오전·오후·야간·자정)이고
    열린 칸에만 class="on"이 붙는다. 난이도는 코스 앞 HTML 주석('<!-- 초급자용 코스(...) -->')에 있다.
    """
    start = html.find('<div class="course_list">')
    if start < 0:
        return []
    end = html.find('<section class="schedule">', start)
    seg = html[start : end if end > start else len(html)]
    rows: list[dict[str, Any]] = []
    level = None
    # 난이도 주석과 코스 한 칸을 문서 순서대로 한 번에 찾는다(칸 안의 주석 때문에 잘라서 보면 안 된다).
    pattern = re.compile(
        r'<!--\s*(초급자용|중급자용|상급자용|최상급자용)\s*코스|<p>([^<]+)</p>\s*<ul class="color_check">(.*?)</ul>',
        re.S,
    )
    for m in pattern.finditer(seg):
        if m.group(1):
            level = MUJU_LEVEL[m.group(1)]
            continue
        cells = re.findall(r"<li([^>]*)>", m.group(3))
        on = ['class="on"' in c for c in cells]
        row: dict[str, Any] = {"name": muju_slope_name(m.group(2))}
        if level:
            row["level"] = level
        if len(on) >= 5:
            row["day"] = "OPEN" if (on[1] or on[2]) else "CLOSE"
            row["night"] = "OPEN" if on[3] else "CLOSE"
        rows.append(row)
    return rows


def muju() -> dict[str, Any]:
    """SSR popup. `n_date`로 그날 운영표를 보여 주고, 화면에 기준일이 그대로 찍힌다."""
    date = today_kst().isoformat()
    url = f"{MUJU_POPUP}?g=S&n_date={date}"
    out = base("muju", "무주 덕유산", url)
    status, html = get(url)
    out["httpStatus"] = status
    if status != 200:
        out["status"] = "error"
        out["error"] = f"HTTP {status}"
        return out

    m = re.search(r'<p class="day_txt">\s*(\d{4}-\d{2}-\d{2})', html)
    out["sourceDate"] = m.group(1) if m else None
    out["slopes"] = parse_muju_courses(html)
    out["nightOpen"] = any(s.get("night") == "OPEN" for s in out["slopes"])
    if not out["slopes"]:
        out["status"] = "partial"
        out["note"] = "코스 목록을 찾지 못함(마크업 변경 의심)"
    return out


# ------------------------------------------------------------------ 10. 오투리조트
O2_STATUS = "https://o2resort.com/SKI/slopeOpen.jsp"


def o2_slope_name(raw: str) -> str:
    """'드림1 (DREAM1)' → '드림1'. slopeCatalog와 같은 이름으로 맞춘다."""
    return re.sub(r"\s*\([^)]*\)\s*$", "", raw).strip()


def parse_o2_rows(html: str) -> list[dict[str, Any]]:
    """왼쪽 제원 표(이름·난이도)와 오른쪽 오픈현황 표(주간·야간 아이콘)를 순서대로 짝지어 읽는다.

    오른쪽 표는 왼쪽 표와 같은 순서이고, 슬로프 12면 뒤에 부대시설 3칸이 더 있다 → 앞 12칸만 쓴다.
    """
    i = html.find("skiLeftBox")
    if i < 0:
        return []
    left = html[i : html.find("</table>", i)]
    names: list[tuple[str, str | None]] = []
    level = None
    for attrs, row in re.findall(r"<tr([^>]*)>(.*?)</tr>", left, re.S)[1:]:
        if "slopeFacil" in attrs or "slopeFacil" in row:  # 하프파이프·눈썰매장·익스트림파크
            continue
        cells = [strip_tags(c) for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", row, re.S)]
        if not cells or cells[0].startswith("슬로프"):
            continue
        if cells[0] in ("초급", "중급", "상급", "최상급"):
            level = cells[0]
            cells = cells[1:]
        if len(cells) < 2:
            continue
        name = o2_slope_name(cells[1])
        if name:
            names.append((name, level))

    j = html.find("skiRightBox")
    status_rows = re.findall(r"<tr[^>]*>(.*?)</tr>", html[j : html.find("</table>", j)], re.S)[2:] if j >= 0 else []

    rows: list[dict[str, Any]] = []
    for k, (name, level) in enumerate(names):
        row: dict[str, Any] = {"name": name}
        if level:
            row["level"] = level
        if k < len(status_rows):
            states = re.findall(r"icon_slope_(open|closed)\.jpg", status_rows[k])
            if states:
                row["day"] = "OPEN" if states[0] == "open" else "CLOSE"
                if len(states) > 1:
                    row["night"] = "OPEN" if states[1] == "open" else "CLOSE"
        rows.append(row)
    return rows


def o2() -> dict[str, Any]:
    """SSR 표 2장. 페이지에 기준일이 없어 fetchedAt으로 대신한다."""
    out = base("o2", "오투", O2_STATUS)
    status, html = get(O2_STATUS)
    out["httpStatus"] = status
    if status != 200:
        out["status"] = "error"
        out["error"] = f"HTTP {status}"
        return out
    html = strip_comments(html)
    out["slopes"] = parse_o2_rows(html)
    out["nightOpen"] = any(s.get("night") == "OPEN" for s in out["slopes"])
    if not out["slopes"]:
        out["status"] = "partial"
        out["note"] = "슬로프 표를 찾지 못함(마크업 변경 의심)"
    return out


# ------------------------------------------------------------------ 11. 곤지암리조트
KONJIAM_STATUS = "https://www.konjiamresort.co.kr/ski/slopeOpenClose.dev"
# 사이트가 옛 이름을 괄호로 붙여 쓴다('씽큐 1 (구 제타)') → 우리 목록 이름으로 되돌린다.
KONJIAM_NAMES = {
    "그램(구 하늬)": "그램",
    "익시오(구 휘슬)": "익시오",
    "씽큐 1 (구 제타)": "씽큐1",
    "씽큐 2 (구 제타)": "씽큐2",
    "홈봇 1/2(구 윈디)": "홈봇 1/2",
    "홈봇 3(구 윈디)": "홈봇 3",
    "홈봇 4(구 윈디)": "홈봇 4",
    "CNP 1(구 게일)": "CNP 1",
    "CNP 2(구 게일)": "CNP 2",
}


def konjiam_slope_name(raw: str) -> str:
    if raw in KONJIAM_NAMES:
        return KONJIAM_NAMES[raw]
    return re.sub(r"\s+", " ", re.sub(r"\s*\([^)]*\)\s*$", "", raw)).strip()


def parse_konjiam_rows(html: str) -> list[dict[str, Any]]:
    """슬로프현황 표 → [{name, level, day, night}]. 칸 순서는 주간·야간·백야이고 값은 Open/Close 글자다.

    백야만 열린 날도 개방으로 보이도록 night에 합친다(야간 칸과 백야 칸 중 하나라도 Open).
    """
    i = html.find('<table class="chart-a1">')
    if i < 0:
        return []
    table = html[i : html.find("</table>", i)]
    rows: list[dict[str, Any]] = []
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", table, re.S):
        m = re.search(r'<span class="slope-[a-z]+">([^<]+)</span>', tr)
        if not m:
            continue
        cells = re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S)
        states = re.findall(r'<td class="(open|close)"[^>]*>', tr)
        row: dict[str, Any] = {"name": konjiam_slope_name(m.group(1))}
        level = strip_tags(cells[1]).replace("/", "") if len(cells) > 1 else ""
        if level:
            row["level"] = level
        if len(states) >= 2:
            row["day"] = "OPEN" if states[0] == "open" else "CLOSE"
            night = states[1] == "open" or (len(states) > 2 and states[2] == "open")
            row["night"] = "OPEN" if night else "CLOSE"
        rows.append(row)
    return rows


def konjiam() -> dict[str, Any]:
    """SSR 표. PC 사이트의 '슬로프/리프트 현황'(slopeOpenClose.dev). 기준일 표기는 없다."""
    out = base("konjiam", "곤지암", KONJIAM_STATUS)
    status, html = get(KONJIAM_STATUS)
    out["httpStatus"] = status
    if status != 200:
        out["status"] = "error"
        out["error"] = f"HTTP {status}"
        return out
    html = strip_comments(html)
    out["slopes"] = parse_konjiam_rows(html)
    out["nightOpen"] = any(s.get("night") == "OPEN" for s in out["slopes"])
    if not out["slopes"]:
        out["status"] = "partial"
        out["note"] = "슬로프 표를 찾지 못함(마크업 변경 의심)"
    return out


# ------------------------------------------------------------------ 12. 오크밸리
OAK_API = "https://api.oakvalley.co.kr/api/v1/skis/slopes"
# 26/27 운영 코스는 I·F·G 3면(+I-1 퍼니런파크·D 게이트). API에는 옛 코스 A·B도 남아 있어 3면만 쓴다.
OAK_SLOPES = ("I", "F", "G")
OAK_SEASON_START = dt.date(2026, 12, 24)  # 26/27 개장 목표일(공식 공지 id 3511327, 2026-12-14 — 기상·제설 상황에 따라 변경될 수 있음)


def parse_oakvalley(data: dict[str, Any]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for group in (data.get("data") or {}).get("groups") or []:
        level = group.get("levelCategoryValue") or None
        for item in group.get("items") or []:
            name = (item.get("name") or "").strip()
            if name not in OAK_SLOPES:
                continue
            row: dict[str, Any] = {"name": name, "day": "OPEN" if item.get("open") else "CLOSE"}
            if level:
                row["level"] = level
            rows.append(row)
    return rows


def oakvalley() -> dict[str, Any]:
    """SPA가 쓰는 공개 JSON API. 개장 전에는 지난 시즌 값(전 코스 open=true)이 그대로 남아 있다."""
    out = base("oakvalley", "오크밸리", OAK_API)
    status, body = get(OAK_API, headers={
        "Origin": "https://oakvalley.co.kr",
        "Referer": "https://oakvalley.co.kr/",
        "Accept": "application/json",
    })
    out["httpStatus"] = status
    if status != 200:
        out["status"] = "error"
        out["error"] = f"HTTP {status}"
        return out
    try:
        data = json.loads(body)
    except json.JSONDecodeError:
        out["status"] = "error"
        out["error"] = "JSON 아님(개편 의심)"
        return out

    out["slopes"] = parse_oakvalley(data)
    if today_kst() <= OAK_SEASON_START:
        # 개장 예정일까지 API가 지난 시즌 기본값(전 코스 개방)을 그대로 준다 → 화면에서 '개장 전 → 전부 미개방'으로 보이게 stale.
        # 개장 목표일(2026-12-24)도 사이트가 새 값으로 바뀌기 전까지는 같은 값이라, 그날 주간에 '운영 중'으로 새지 않도록 함께 묶는다.
        # 개장이 연기되면 OAK_SEASON_START도 함께 미룬다.
        out["status"] = "stale"
        out["note"] = f"개장 전({OAK_SEASON_START.isoformat()}) — API 값은 지난 시즌 기본값"
    elif not out["slopes"]:
        out["status"] = "partial"
        out["note"] = "슬로프 목록을 찾지 못함(개편 의심)"
    return out


# ------------------------------------------------------------------ 13. 에덴밸리 (제외)
def edenvalley() -> dict[str, Any]:
    """수집 불가. 공식 사이트(edenvalley.co.kr)가 골프 사이트로 넘어가고, 스키 페이지 본문이 비어 있다.

    2026-11-27 확인: 메인은 golf.edenvalley.co.kr로 리다이렉트, 스키 요금·학교 페이지는 '개편 중'으로
    본문이 없고, 슬로프·리프트 개방 현황 페이지 자체가 없다. 개장(12월 중순) 뒤 다시 확인.
    """
    out = base("edenvalley", "에덴밸리", "https://www.edenvalley.co.kr/")
    out["status"] = "skipped"
    out["note"] = "사이트 개편 중 — 스키 페이지 본문이 비어 있고 슬로프 현황 페이지가 없음(개장 후 재확인)"
    return out


RESORTS = {
    "yongpyong": yongpyong,
    "high1": high1,
    "jisan": jisan,
    "phoenix": phoenix,
    "gangchon": elysian,
    "alpensia": alpensia,
    "wellihilli": wellihilli,
    "vivaldi": vivaldi,
    "muju": muju,
    "o2": o2,
    "konjiam": konjiam,
    "oakvalley": oakvalley,
    "edenvalley": edenvalley,  # skip 상태로만 출력
}


# 자동 수집에서 빼고 손으로 넣는 리조트 (2026-12-11 사용자 결정 "수집기에서 휘팍을 빼버리고 휘팍만 너가 수동으로 넣는거").
# 휘팍 공식 API가 2026-12-09부터 해외·데이터센터 IP(우리 작업 환경도 GitHub 러너도)를 막아 늘 타임아웃이 났고,
# 30분마다 실행이 빨갛게 끝나(exit 3) 실패 메일이 계속 왔다. 그래서 자동 수집에서 아예 빼고,
# 하루 4번(09·12·15·20시) 정기 점검 때 브라우저로 공식 값을 확인해 slopes.json의 phoenix 항목만 손으로 고친다.
# 손으로 고친 값은 keep_uncollected가 그대로 남긴다(아래 main()).
# 진단이 필요하면 `python3 scripts/collect_slopes.py phoenix`처럼 이름을 직접 줘서 그때만 긁어 본다.
MANUAL_RESORTS = {"phoenix"}

# 수집이 실패해도 stick_open이 지난 값을 남겨 겉으론 티가 안 난다 → 실패를 따로 세어 둔다.
# 연속 실패가 ALERT_STREAK 번이면 실행을 실패로 끝낸다(exit 3 → GitHub 메일).
# 지금은 감시하는 곳이 없다: 휘팍을 2026-12-11에 손입력으로 옮기면서 비웠다(위 MANUAL_RESORTS).
# 다시 자동으로 긁는 곳이 생겨 실패를 메일로 받고 싶으면 그 id를 여기 넣는다.
WATCHED_RESORTS: set[str] = set()
ALERT_STREAK = 2
EXIT_WATCHED_FAILED = 3


def mark_failures(
    raw: list[dict[str, Any]],
    final: list[dict[str, Any]],
    previous: dict[str, dict[str, Any]],
    watched: set[str] | None = None,
) -> list[dict[str, Any]]:
    """감시 리조트가 이번에 실패했으면 failStreak(연속 실패)·lastError를 붙인다. 성공하면 새 값에 없으니 저절로 지워진다."""
    watched = WATCHED_RESORTS if watched is None else watched
    failed = {r["id"]: r for r in raw if r["id"] in watched and r.get("status") == "error"}
    marked = []
    for r in final:
        f = failed.get(r["id"])
        if f is None:
            marked.append(r)
            continue
        streak = (previous.get(r["id"]) or {}).get("failStreak", 0) + 1
        marked.append({**r, "failStreak": streak, "lastError": f.get("error"), "lastErrorAt": now_kst().isoformat(timespec="seconds")})
    return marked


def keep_uncollected(collected: list[dict[str, Any]], previous_path: str) -> list[dict[str, Any]]:
    """이번에 안 모은 리조트(휘팍은 손입력, 나머지는 실행에 따라)는 기존 파일 값을 남겨 화면에서 사라지지 않게 한다."""
    try:
        with open(previous_path, encoding="utf-8") as f:
            previous = json.load(f).get("resorts", [])
    except (OSError, ValueError) as e:
        print(f"기존 파일을 못 읽어 새 값만 저장: {e}", file=sys.stderr)
        return collected
    ids = {r["id"] for r in collected}
    kept = [r for r in previous if isinstance(r, dict) and r.get("id") not in ids]
    order = list(RESORTS)
    # 실행마다 모으는 곳이 달라도 파일 속 순서가 같게 유지한다.
    return sorted(collected + kept, key=lambda r: order.index(r["id"]) if r["id"] in order else len(order))


# 한 번 연 슬로프는 시즌 내내 열려 있다 → 시즌 중엔 사이트의 일시적 CLOSE·수집 실패로 화면이 흔들리지 않게 개방을 유지한다.
# 3월부터는 슬로프가 하나씩 닫히므로 실시간 그대로. 야간은 요일마다 달라 실시간 그대로.
STICKY_MONTHS = {11, 12, 1, 2}
SAME_SEASON_DAYS = 7  # 화면(slopeStatus.ts)과 같은 기준: 이보다 오래된 기준일은 지난 시즌 값

# 공홈이 그날의 운영/운휴를 실시간으로 내려 주는 리조트는 '한 번 연 슬로프는 계속 개방' 규칙에서 뺀다.
# 2026-12-02: 비발디파크가 기상 상황으로 재즈를 임시 중단했는데(공지 227699 · 공홈 API는 재즈 CLOSE)
# stick_open이 어제의 OPEN을 붙잡아 사이트에 계속 운영 중으로 떴다. 이 API는 statusYmd(오늘)와
# 코스별 openCd를 그대로 주므로 그 값을 쓴다 → 재즈가 다시 OPEN으로 돌아오면 그날 저절로 운영 중이 된다.
# 수집이 실패했을 때 지난 값을 남기는 동작은 그대로다(화면이 비지 않게).
# 2026-12-05: 웰리힐리도 같은 이유로 넣었다 — 공홈 '슬로프 오픈현황'이 그날 값을 그대로 주므로,
# 날씨로 닫은 면을 어제의 OPEN으로 붙잡으면 안 된다(사이트 갱신일이 오늘일 때만 적용).
LIVE_STATUS_RESORTS = {"vivaldi", "wellihilli"}
# 2026-12-09: 임시중단 슬로프 목록(손으로 고치는 곳은 여기 한 곳). 나머지 슬로프는 '한 번 열리면 유지'(stick_open) 그대로 — 저녁에 공식 표가
# 전부 CLOSE로 돌아가도 그날 현황은 열린 채 남는다. 목록에 있는 슬로프만 유지하지 않고 공식 값을 그대로 쓰며, 닫혀 있으면 행에 `suspended: true`를 붙인다.
# → slopes.json을 읽는 현황 카드(빨간 임시중단)와 슬로프 네비(닫힘) 둘 다 같은 값을 본다. 공식 표가 OPEN으로 바뀌면 이 목록을 안 고쳐도 그날 저절로 열린다.
# 재개된 뒤 시간이 지나면 이름만 지운다. (하이원 아폴로Ⅵ: 이상기온으로 12/8~, 공식 표는 CLOSE인데 stick_open이 어제의 OPEN을 붙잡아 '운영중'으로 떴다.)
SUSPENDED_SLOPES: dict[str, tuple[str, ...]] = {"high1": ("아폴로Ⅵ",), "gangchon": ("팬더",)}
# 2026-12-15: 강촌 팬더 — 12/14 공식 공지(「26/27 동계시즌 슬로프 운영 변경 안내」)로 '래빗(A리프트)만 운영'으로 바뀌었고
# 공식 API도 팬더 CLOSE를 준다. stick_open이 12/13의 OPEN을 붙잡아 '운영 중'으로 뜨던 것을 이 목록으로 바로잡는다.


def _is_this_season(entry: dict[str, Any], today: dt.date) -> bool:
    if entry.get("status") not in ("ok", "partial") or not entry.get("slopes"):
        return False
    source = entry.get("sourceDate")
    return source is None or (today - dt.date.fromisoformat(source)).days <= SAME_SEASON_DAYS


def _keep_day_open(row: dict[str, Any], prev_rows: dict[tuple, dict[str, Any]]) -> dict[str, Any]:
    prev = prev_rows.get((row.get("name"), row.get("slot")))
    if not prev:
        return row
    kept = {**row}
    if prev.get("day") == "OPEN":
        kept["day"] = "OPEN"
    if prev.get("state") == "OPEN" and "야간" not in (row.get("slot") or ""):
        kept["state"] = "OPEN"
    return kept


def stick_open(
    new: dict[str, Any], prev: dict[str, Any] | None, today: dt.date, resort_id: str | None = None
) -> dict[str, Any]:
    """시즌 중(STICKY_MONTHS)엔 지난 수집에서 연 주간 슬로프를 개방으로 유지하고, 수집이 실패하면 지난 값을 그대로 둔다.

    `LIVE_STATUS_RESORTS`(공홈이 오늘 값을 실시간으로 주는 곳)는 오늘 날짜로 수집됐으면 CLOSE도 그대로 쓴다.
    """
    if today.month not in STICKY_MONTHS or prev is None or not _is_this_season(prev, today):
        return new
    if new.get("status") in ("error", "skipped") or not new.get("slopes"):
        return prev
    if resort_id in LIVE_STATUS_RESORTS and new.get("sourceDate") == today.isoformat():
        return new
    prev_rows = {(r.get("name"), r.get("slot")): r for r in prev["slopes"]}
    suspended = set(SUSPENDED_SLOPES.get(resort_id or "", ()))
    rows = [
        (r if r.get("day") == "OPEN" else {**r, "suspended": True}) if r.get("name") in suspended else _keep_day_open(r, prev_rows)
        for r in new["slopes"]
    ]
    return {**new, "slopes": rows}


def read_previous(path: str) -> dict[str, dict[str, Any]]:
    try:
        with open(path, encoding="utf-8") as f:
            return {r["id"]: r for r in json.load(f).get("resorts", []) if isinstance(r, dict) and "id" in r}
    except (OSError, ValueError):
        return {}  # 없거나 깨졌으면 keep_uncollected가 이유를 출력한다


def main() -> int:
    ap = argparse.ArgumentParser(description="스키장 슬로프 현황 프로토타입 수집")
    ap.add_argument("resorts", nargs="*", help=f"수집할 리조트 id (기본: 자동 수집 대상 = 손입력 리조트 빼고) {list(RESORTS)}")
    ap.add_argument("--out", help="결과 JSON 저장 경로 (없으면 표준출력). 이번에 안 모은 리조트는 기존 값 유지")
    ap.add_argument("--exclude", nargs="*", default=[], help="이번에 뺄 리조트 id (예: alpensia)")
    ap.add_argument("--compact", action="store_true", help="한 줄 JSON")
    args = ap.parse_args()

    # 이름을 주지 않으면 '자동 수집 대상'만 긁는다 — 손입력 리조트(휘팍)는 빼고, 그 값은 keep_uncollected가 지킨다.
    asked = args.resorts or [k for k in RESORTS if k not in MANUAL_RESORTS]
    ids = [k for k in asked if k not in args.exclude]
    if args.resorts:
        for rid in ids:
            if rid in MANUAL_RESORTS:
                print(f"{rid}는 손입력 리조트 — 이름을 직접 줬으니 이번 한 번만 긁어 본다(자동 수집 아님)", file=sys.stderr)
    result: dict[str, Any] = {
        "generatedAt": now_kst().isoformat(timespec="seconds"),
        "timezone": "Asia/Seoul",
        "resorts": [],
    }
    for rid in ids:
        fn = RESORTS.get(rid)
        if fn is None:
            print(f"알 수 없는 리조트: {rid} (가능: {list(RESORTS)})", file=sys.stderr)
            continue
        try:
            result["resorts"].append(fn())
        except Exception as e:  # 한 곳이 죽어도 나머지는 계속
            item = base(rid, rid, "")
            item["status"] = "error"
            item["error"] = f"{type(e).__name__}: {e}"
            result["resorts"].append(item)

    if args.out:
        previous = read_previous(args.out)
        today = today_kst()
        raw = result["resorts"]
        stuck = [stick_open(r, previous.get(r["id"]), today, r["id"]) for r in raw]
        result["resorts"] = mark_failures(raw, keep_uncollected(stuck, args.out), previous)
    text = json.dumps(result, ensure_ascii=False, indent=None if args.compact else 1)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(text + "\n")
        print(f"{args.out} 에 저장 ({len(result['resorts'])}곳)", file=sys.stderr)
    else:
        print(text)
    collected = {r["id"] for r in raw} if args.out else set()
    down = [r for r in result["resorts"] if r["id"] in collected and r.get("failStreak", 0) >= ALERT_STREAK]
    for r in down:
        print(f"::error::{r['name']} 수집이 {r['failStreak']}번 연속 실패: {r.get('lastError')} (지난 값을 유지 중)", file=sys.stderr)
    return EXIT_WATCHED_FAILED if down else 0


if __name__ == "__main__":
    raise SystemExit(main())
