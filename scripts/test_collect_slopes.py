"""python3 -m unittest discover scripts"""
import json
import os
import re
import tempfile
import unittest
from unittest import mock

import datetime as dt

import collect_slopes
from collect_slopes import (
    elysian,
    alpensia_current_season,
    apply_yongpyong_lifts,
    keep_uncollected,
    mark_failures,
    konjiam_slope_name,
    muju_slope_name,
    o2_slope_name,
    oakvalley,
    parse_alpensia_records,
    parse_jisan_hours,
    parse_jisan_slopes,
    parse_konjiam_rows,
    parse_muju_courses,
    parse_nuxt_payload,
    parse_o2_rows,
    parse_oakvalley,
    parse_vivaldi_courses,
    parse_vivaldi_hours,
    parse_wellihilli,
    parse_yongpyong_hours,
    parse_yongpyong_lifts,
    parse_yongpyong_rows,
    stick_open,
    WELLI_SLOPES,
    welli_source_date,
    wellihilli,
)


class ElysianTest(unittest.TestCase):
    """엘리시안 강촌 API의 DIVISION은 시간대가 아니라 난이도다(2026-11-29 수정)."""

    RESPONSE = {
        "data": [
            {"SLOPE": "드래곤/래빗", "DIVISION": "초급", "WEEKLY": "1", "AFTERNOON_A": "0",
             "NIGHT_TIME": "0", "LATE_AT_NIGHT": "0", "EARLY_DAWN": "0"},
            {"SLOPE": "호스/제브라", "DIVISION": "중급", "WEEKLY": "0", "AFTERNOON_A": "0",
             "NIGHT_TIME": "0", "LATE_AT_NIGHT": "0", "EARLY_DAWN": "0"},
            {"SLOPE": "레퍼드", "DIVISION": "최상급", "WEEKLY": "0", "AFTERNOON_A": "0",
             "NIGHT_TIME": "0", "LATE_AT_NIGHT": "0", "EARLY_DAWN": "0"},
        ]
    }

    def collect(self, body=None):
        payload = json.dumps(self.RESPONSE if body is None else body)
        with mock.patch.object(collect_slopes, "get", return_value=(200, payload)):
            return elysian()

    def test_fills_level_from_division_and_no_slot(self):
        out = self.collect()
        self.assertEqual(out["httpStatus"], 200)
        self.assertEqual(
            [(s["name"], s["level"]) for s in out["slopes"]],
            [("드래곤/래빗", "초급"), ("호스/제브라", "중급"), ("레퍼드", "최상급")],
        )
        # 난이도를 slot에 담으면 화면(slopeStatus.ts)이 난이도별로 묶지 못한다.
        self.assertTrue(all("slot" not in s for s in out["slopes"]))
        self.assertEqual(out["slopes"][0]["day"], "OPEN")
        self.assertEqual(out["slopes"][0]["night"], "CLOSE")

    def test_empty_data_is_partial_not_all_closed(self):
        out = self.collect({"data": []})
        self.assertEqual(out["status"], "partial")
        self.assertEqual(out["slopes"], [])

    def test_night_open_follows_the_night_slots(self):
        # 야간(NIGHT_TIME) 슬로프가 하나라도 열렸으면 화면이 야간 줄을 켠다.
        self.assertFalse(self.collect()["nightOpen"])
        night = json.loads(json.dumps(self.RESPONSE))
        night["data"][0]["NIGHT_TIME"] = "1"
        self.assertTrue(self.collect(night)["nightOpen"])


class AlpensiaSourceDateTest(unittest.TestCase):
    """갱신일이 오늘 이전이어도 기간이 이번 시즌이면 기준일은 오늘이다(화면에 낡은 날짜가 뜨지 않게)."""

    def collect(self, open_day, close_day, updated="2026-11-27"):
        rec = lambda title, data: {"ski700ConditionStatusTitle": title, "ski700ConditionStatusData": data,
                                    "lastUpdusrPnttm": updated}
        records = [
            rec("알파 - 난이도", "초급"),
            rec("알파 - 주간 - 오픈일", open_day),
            rec("알파 - 주간 - 종료일", close_day),
        ]
        html = "var json = $.parseJSON('%s');" % json.dumps(records)
        with mock.patch.object(collect_slopes, "get", return_value=(200, html)):
            return collect_slopes.alpensia()

    def test_current_season_uses_today_as_the_basis_date(self):
        # 2026-12-01: 알파 주간이 11/28~12/07이라 오늘 값은 계산으로 나온다 → 화면에 "11월 27일 기준"을 띄우지 않는다.
        with mock.patch.object(collect_slopes, "today_kst", return_value=dt.date(2026, 12, 1)):
            out = self.collect("2026-11-28", "2026-12-07")
        self.assertEqual(out["status"], "ok")
        self.assertEqual(out["sourceDate"], "2026-12-01")
        self.assertEqual(out["lastUpdate"], ["2026-11-27"])  # 사이트 갱신일은 남겨 둔다
        self.assertIn("2026-11-27", out["note"])
        self.assertEqual(out["slopes"][0]["day"], "OPEN")

    def test_official_hours_are_attached_so_the_navi_can_tell_day_from_night(self):
        with mock.patch.object(collect_slopes, "today_kst", return_value=dt.date(2026, 12, 1)):
            out = self.collect("2026-11-28", "2026-12-07")
        self.assertEqual([(h["label"], h["value"]) for h in out["hours"]],
                         [("주간", "09:00~17:00"), ("정설", "17:00~18:30"), ("야간", "18:30~21:30")])
        out["hours"][0]["value"] = "x"  # 호출마다 새 사본이라 상수가 바뀌지 않는다
        self.assertEqual(collect_slopes.ALPENSIA_HOURS[0]["value"], "09:00~17:00")

    def test_last_season_values_stay_stale_with_their_own_date(self):
        with mock.patch.object(collect_slopes, "today_kst", return_value=dt.date(2026, 12, 1)):
            out = self.collect("2026-02-24", "2026-03-02")
        self.assertEqual(out["status"], "stale")
        self.assertEqual(out["sourceDate"], "2026-11-27")


class ParseJisanHoursTest(unittest.TestCase):
    """지산 운영시간: 표 위 '개장시간/정설시간'과 표 안 '주간/야간/심야' 줄 이름을 라벨로 쓴다."""

    HEAD = """
    <div class="time_box">
      <dl><dt>개장시간</dt><dd>09:00 ~ 17:00</dd></dl>
      <dl><dt>정설시간</dt><dd>17:00 ~ 18:30</dd></dl>
    </div>
    """
    TABLE = """
<table class="slope_table">
<tbody>
<tr><td class="tit">주간<br/>(09:00~17:00)</td><td></td></tr>
<tr><td class="tit">야간<br/>(18:30~24:00)</td><td></td></tr>
<tr><td class="tit">심야<br/>(24:00~02:00)</td><td></td></tr>
</tbody>
</table>
"""

    def test_labels_each_time_band_once(self):
        # 예전엔 라벨이 모두 '운영시간'이라 같은 이름 세 줄이 떴다(2026-11-29 수정).
        self.assertEqual(parse_jisan_hours(self.HEAD + self.TABLE, self.TABLE), [
            {"label": "주간", "value": "09:00~17:00"},
            {"label": "정설", "value": "17:00~18:30"},
            {"label": "야간", "value": "18:30~24:00"},
            {"label": "심야", "value": "24:00~02:00"},
        ])

    def test_falls_back_to_unnamed_ranges_when_the_labels_are_gone(self):
        out = parse_jisan_hours("", "<table class='slope_table'>09:00~17:00 / 18:30~24:00</table>")
        self.assertEqual([h["label"] for h in out], ["운영시간", "운영시간"])
        self.assertEqual([h["value"] for h in out], ["09:00~17:00", "18:30~24:00"])


class ParseAlpensiaRecordsTest(unittest.TestCase):
    def test_reads_official_level_and_day_night_state_and_skips_sled_area(self):
        rec = lambda title, data: {"ski700ConditionStatusTitle": title, "ski700ConditionStatusData": data}
        records = [
            rec("구분 - 난이도 - 주간", "주간\\n(09:00 ~ 17:00)"),
            rec("알파 - 난이도", "초급"),
            rec("알파 - 주간 - 오픈일", "2026-11-20"),
            rec("알파 - 주간 - 종료일", "2027-03-01"),
            rec("알파 - 야간 - 오픈일", "2026-12-20"),
            rec("알파 - 야간 - 종료일", "2027-02-17"),
            rec("눈썰매장 - 난이도", "-"),
            rec("눈썰매장 - 주간 - 오픈일", "2026-11-20"),
            rec("눈썰매장 - 주간 - 종료일", "2027-03-01"),
        ]
        self.assertEqual(parse_alpensia_records(records, "2026-11-26"), [{
            "name": "알파", "level": "초급",
            "주간": "OPEN", "주간Range": "2026-11-20~2027-03-01",
            "야간": "CLOSE", "야간Range": "2026-12-20~2027-02-17",
            "day": "OPEN", "night": "CLOSE",
        }])

    def test_current_season_is_recognised_even_when_the_update_date_is_older(self):
        # 2026-11-29: 갱신일은 11/27인데 알파 주간 기간이 11/28~12/07이라 26/27 값이다.
        slopes = [{"주간Range": "2026-11-28~2026-12-07", "야간Range": "2025-12-20~2026-02-17"}]
        self.assertTrue(alpensia_current_season(slopes, "2026-11-29"))
        # 지난 시즌 기간만 남아 있으면(모두 이미 끝났다) 현재 시즌이 아니다.
        last_season = [{"주간Range": "2026-02-24~2026-03-02", "야간Range": "None~None"}]
        self.assertFalse(alpensia_current_season(last_season, "2026-11-29"))

# 용평 공식 표 구조(2026-11-26) 축약: 난이도는 rowspan th에만 있고, 그룹 첫 행은 class에 lineBold가 붙는다.
YONGPYONG_TABLE = """
<tbody id="slopeStatus">
<tr>
  <th scope="row" rowspan="2" class=" brln conLeft"> <em class="ico beginners"></em> 초급</th>
  <td class=" conLeft"><em class="ico yellow"></em>옐로우</td>
  <td class=""><em class="ico close">CLOSE</em> </td><td class=""><em class="ico close">CLOSE</em> </td><td class=""></td>
</tr>
<tr>
  <td class=" conLeft"><em class="ico yellow"></em>뉴옐로우</td>
  <td class=""><em class="ico open">OPEN</em> </td><td class=""><em class="ico close">CLOSE</em> </td><td class=""></td>
</tr>
<tr>
  <th scope="row" rowspan="1" class="lineBold brln conLeft"> <em class="ico intermediate"></em> 중급</th>
  <td class="lineBold conLeft"><em class="ico gold"></em>골드파라다이스</td>
  <td class="lineBold"><em class="ico close">CLOSE</em> </td><td class="lineBold"><em class="ico open">OPEN</em> </td><td class="lineBold">미운영</td>
</tr>
<tr>
  <th scope="row" rowspan="1" class="lineBold brln conLeft"> <em class="ico extreme"></em> 익스트림</th>
  <td class="lineBold conLeft"><em class="ico purple"></em>드래곤파크</td>
  <td class="lineBold"><em class="ico close">CLOSE</em> </td><td class="lineBold"><em class="ico close">CLOSE</em> </td><td class="lineBold"></td>
</tr>
</tbody>
"""


class ParseYongpyongRowsTest(unittest.TestCase):
    def test_reads_every_slope_with_its_official_level_including_bold_group_rows(self):
        rows = parse_yongpyong_rows(YONGPYONG_TABLE)
        self.assertEqual(rows, [
            {"name": "옐로우", "level": "초급", "day": "CLOSE", "night": "CLOSE"},
            {"name": "뉴옐로우", "level": "초급", "day": "OPEN", "night": "CLOSE"},
            {"name": "골드파라다이스", "level": "중급", "day": "CLOSE", "night": "OPEN"},
            {"name": "드래곤파크", "level": "익스트림", "day": "CLOSE", "night": "CLOSE"},
        ])


# 용평 「리프트 운행 현황」 표 구조(2026-11-28) 축약: 이름 칸에 탑승인원이 붙고, 이름 칸 class에 conLeft가 있다.
YONGPYONG_LIFT_TABLE = """
<tbody id="liftStatus">
<tr>
  <th scope="row" rowspan="3" class="brln conLeft"> 골드존</th>
  <td class="conLeft"> <em class="ico gold"></em> 골드(6인승)</td>
  <td><em class="ico close">CLOSE</em> </td><td><em class="ico close">CLOSE</em> </td><td class="conLeft"></td>
</tr>
<tr>
  <td class="conLeft"> <em class="ico gold"></em> 뉴골드(4인승)</td>
  <td><em class="ico close">CLOSE</em> </td><td><em class="ico close">CLOSE</em> </td><td class="conLeft"></td>
</tr>
<tr>
  <td class="conLeft"> <em class="ico gold"></em> 브릿지(2인승)</td>
  <td><em class="ico close">CLOSE</em> </td><td><em class="ico close">CLOSE</em> </td><td class="conLeft"></td>
</tr>
<tr>
  <th scope="row" rowspan="2" class="brln conLeft"> 레드존</th>
  <td class="conLeft"> <em class="ico red"></em> 레드(4인승)</td>
  <td><em class="ico open">OPEN</em> </td><td><em class="ico close">CLOSE</em> </td><td class="conLeft"></td>
</tr>
<tr>
  <td class="conLeft"> <em class="ico yellow"></em> 뉴옐로우(4인승)</td>
  <td><em class="ico open">OPEN</em> </td><td><em class="ico close">CLOSE</em> </td><td class="conLeft"></td>
</tr>
</tbody>
"""


class ParseYongpyongLiftsTest(unittest.TestCase):
    """리프트 표는 이름에서 탑승인원 표기를 떼어 슬로프 이름과 맞춘다."""

    def test_drops_the_capacity_suffix_and_reads_day_and_night(self):
        lifts = parse_yongpyong_lifts(YONGPYONG_LIFT_TABLE)
        self.assertEqual([l["name"] for l in lifts], ["골드", "뉴골드", "브릿지", "레드", "뉴옐로우"])
        self.assertEqual(lifts[4], {"name": "뉴옐로우", "day": "OPEN", "night": "CLOSE"})
        self.assertEqual(lifts[0], {"name": "골드", "day": "CLOSE", "night": "CLOSE"})

    def test_empty_body_is_no_lifts(self):
        self.assertEqual(parse_yongpyong_lifts(""), [])


class ApplyYongpyongLiftsTest(unittest.TestCase):
    """슬로프 표가 CLOSE여도 그 슬로프를 오르는 리프트가 OPEN이면 개방으로 올린다(2026-11-28 뉴옐로우)."""

    def test_closed_slope_goes_open_when_its_own_lift_runs(self):
        slopes = [
            {"name": "옐로우", "level": "초급", "day": "OPEN", "night": "CLOSE"},
            {"name": "뉴옐로우", "level": "초급", "day": "CLOSE", "night": "CLOSE"},
        ]
        lifts = [{"name": "뉴옐로우", "day": "OPEN", "night": "CLOSE"}]
        self.assertEqual(apply_yongpyong_lifts(slopes, lifts), [
            {"name": "옐로우", "level": "초급", "day": "OPEN", "night": "CLOSE"},
            {"name": "뉴옐로우", "level": "초급", "day": "OPEN", "night": "CLOSE", "byLift": True},
        ])

    def test_stays_closed_when_the_lift_is_closed_and_follows_each_slot(self):
        slopes = [{"name": "뉴옐로우", "level": "초급", "day": "CLOSE", "night": "CLOSE"}]
        self.assertEqual(
            apply_yongpyong_lifts(slopes, [{"name": "뉴옐로우", "day": "CLOSE", "night": "CLOSE"}]),
            slopes,
        )
        # 주간은 닫혀 있고 야간만 리프트가 돌면 야간만 연다.
        self.assertEqual(
            apply_yongpyong_lifts(slopes, [{"name": "뉴옐로우", "day": "CLOSE", "night": "OPEN"}]),
            [{"name": "뉴옐로우", "level": "초급", "day": "CLOSE", "night": "OPEN", "byLift": True}],
        )

    def test_only_the_confirmed_pair_is_lifted_not_every_same_named_lift(self):
        # 레드(4인승) 리프트가 열려 있어도 이름이 같은 레드 슬로프는 표 값을 그대로 둔다.
        slopes = [{"name": "레드", "level": "최상급", "day": "CLOSE", "night": "CLOSE"}]
        lifts = [{"name": "레드", "day": "OPEN", "night": "CLOSE"}]
        self.assertEqual(apply_yongpyong_lifts(slopes, lifts), slopes)


class ParseYongpyongHoursTest(unittest.TestCase):
    """용평 운영시간은 슬로프 표 머리글에서 읽는다(발권가능시간 아님)."""

    def test_reads_day_hours_from_table_header_and_ignores_ticketing_hours(self):
        html = """
        <table><thead>
        <tr><th scope="col">주간</th><th scope="col">야간</th></tr>
        <tr><th scope="col"> 08:30~16:30</th><th scope="col"> </th></tr>
        </thead><tbody id="slopeStatus"></tbody></table>
        <li><strong>[주간] Daytime</strong> 08:00 ~ 16:00</li>
        """
        self.assertEqual(parse_yongpyong_hours(html), [
            {"label": "주간", "value": "08:30~16:30"},
            {"label": "정설", "value": "16:30~18:00"},
            {"label": "야간", "value": "18:00~22:00"},
        ])

    def test_uses_the_night_hours_once_the_table_shows_them(self):
        html = """
        <table><thead>
        <tr><th scope="col">주간</th><th scope="col">야간</th></tr>
        <tr><th scope="col"> 08:30~16:30</th><th scope="col"> 18:30~22:00</th></tr>
        </thead><tbody id="slopeStatus"></tbody></table>
        """
        self.assertEqual(parse_yongpyong_hours(html)[2], {"label": "야간", "value": "18:30~22:00"})

    def test_falls_back_to_official_26_27_hours_when_the_header_has_no_time(self):
        self.assertEqual(parse_yongpyong_hours("<tbody id=\"slopeStatus\"></tbody>"), [
            {"label": "주간", "value": "08:30~16:30"},
            {"label": "정설", "value": "16:30~18:00"},
            {"label": "야간", "value": "18:00~22:00"},
        ])


class ParseJisanSlopesTest(unittest.TestCase):
    """지산 표: 코스 이름은 첫 머리글 줄, 난이도는 둘째 줄(class=colorN)에서 읽고, '1-1'은 '1·1'로 쓴다."""

    TABLE = """
<table class="slope_table">
<thead>
<tr>
  <th scope="col" class="tit" rowspan="2">구분</th>
  <th scope="col">1-1</th>
  <th scope="col">2</th>
  <th scope="col" class="txt">3(어린이 전용)</th>
</tr>
<tr class="bg_white">
  <th scope="col" class="color1"><span>초급</span></th>
  <th scope="col" class="color2"><span>중급</span></th>
  <th scope="col" class="color2"><span>중급</span></th>
</tr>
</thead>
<tbody>
<tr>
  <td class="tit">주간<br/>(09:00~17:00)</td>
  <td><img src='../../asset/images/sub/ski/slope_open.png' alt=''></td>
  <td><img src='../../asset/images/sub/ski/slope_close.png' alt=''></td>
  <td><img src='../../asset/images/sub/ski/slope_close.png' alt=''></td>
</tr>
<tr>
  <td class="tit">야간<br/>(18:30~24:00)</td>
  <td><img src='../../asset/images/sub/ski/slope_close.png' alt=''></td>
  <td><img src='../../asset/images/sub/ski/slope_close.png' alt=''></td>
  <td><img src='../../asset/images/sub/ski/slope_close.png' alt=''></td>
</tr>
</tbody>
</table>
"""

    def test_reads_level_per_slope_and_uses_the_middle_dot_in_1_1(self):
        rows = parse_jisan_slopes(self.TABLE)
        self.assertEqual(rows, [
            {"name": "1·1 (레몬)", "slot": "주간", "state": "OPEN", "level": "초급"},
            {"name": "2 (오렌지)", "slot": "주간", "state": "CLOSE", "level": "중급"},
            {"name": "3 (뉴오렌지·어린이 전용)", "slot": "주간", "state": "CLOSE", "level": "중급"},
            {"name": "1·1 (레몬)", "slot": "야간", "state": "CLOSE", "level": "초급"},
            {"name": "2 (오렌지)", "slot": "야간", "state": "CLOSE", "level": "중급"},
            {"name": "3 (뉴오렌지·어린이 전용)", "slot": "야간", "state": "CLOSE", "level": "중급"},
        ])

    def test_keeps_going_when_the_level_row_is_missing(self):
        table = self.TABLE.split("<thead>")[0] + "<thead>" + \
            self.TABLE.split("<thead>")[1].split("<tr class=\"bg_white\">")[0] + "</tr></thead>" + \
            self.TABLE.split("</thead>")[1]
        rows = parse_jisan_slopes(table)
        self.assertEqual([r["name"] for r in rows], ["1·1 (레몬)", "2 (오렌지)", "3 (뉴오렌지·어린이 전용)"] * 2)
        self.assertNotIn("level", rows[0])


# 비발디파크 공홈 '오늘의 스키장' 상세 API(2026-12-01 개편). 시간대마다 코스 목록이 다시 오고,
# 코스마다 붙은 dateCourseTimezoneList[](아이콘 st-sun/st-moon/st-allNight)가 그 시간대의 운영/운휴다.
def vivaldi_course(name, cd_name, day, night, dawn):
    def slot(icon, open_cd):
        return {"iconPath": f"/assets/img/icon/{icon}", "openCd": open_cd, "openCdNm": "운영" if open_cd == "OPEN" else "운휴"}
    return {
        "courseNm": name,
        "courseCdNm": cd_name,
        "dateCourseTimezoneList": [
            slot("st-sun.svg", day),
            slot("st-moon.svg", night),
            slot("st-allNight.svg", dawn),
        ],
    }


VIVALDI_BODY = {
    "statusYmd": "20261201",
    "dateTimezoneList": [
        {
            "statusTimezoneCd": "DAY",
            "statusTimezoneNm": "주간",
            "openYn": "Y",
            "bgnTime": "0900",
            "endTime": "1730",
            "courseList": [
                vivaldi_course("블루스", "초심", "CLOSE", "CLOSE", "CLOSE"),
                vivaldi_course("발라드", "초급", "OPEN", "OPEN", "CLOSE"),
                vivaldi_course("테크노Ⅰ", "상급", "OPEN", "OPEN", "CLOSE"),
                vivaldi_course("락", "최상급", "CLOSE", "CLOSE", "CLOSE"),
            ],
        },
        {
            "statusTimezoneCd": "NIGHT",
            "statusTimezoneNm": "야간",
            "openYn": "Y",
            "bgnTime": "1900",
            "endTime": "2300",
            "courseList": [
                vivaldi_course("블루스", "초심", "CLOSE", "CLOSE", "CLOSE"),
                vivaldi_course("발라드", "초급", "OPEN", "OPEN", "CLOSE"),
                vivaldi_course("테크노Ⅰ", "상급", "OPEN", "OPEN", "CLOSE"),
                vivaldi_course("락", "최상급", "CLOSE", "CLOSE", "CLOSE"),
            ],
        },
        {
            "statusTimezoneCd": "ALL_NIGHT",
            "statusTimezoneNm": "심야",
            "openYn": "N",
            # 심야 칸의 시각은 09:00/18:00 더미 값이다 — 시간표에 쓰면 안 된다.
            "bgnTime": "0900",
            "endTime": "1800",
            "courseList": [
                vivaldi_course("블루스", "초심", "CLOSE", "CLOSE", "CLOSE"),
                vivaldi_course("발라드", "초급", "OPEN", "OPEN", "CLOSE"),
                vivaldi_course("테크노Ⅰ", "상급", "OPEN", "OPEN", "CLOSE"),
                vivaldi_course("락", "최상급", "CLOSE", "CLOSE", "CLOSE"),
            ],
        },
    ],
}


class ParseVivaldiCoursesTest(unittest.TestCase):
    def test_reads_open_cd_per_timezone_and_keeps_the_catalog_levels(self):
        rows = parse_vivaldi_courses(VIVALDI_BODY)
        self.assertEqual(rows, [
            {"name": "블루스", "level": "초심", "day": "CLOSE", "night": "CLOSE", "dawn": "CLOSE"},
            {"name": "발라드", "level": "초급", "day": "OPEN", "night": "OPEN", "dawn": "CLOSE"},
            # 공홈 API는 테크노Ⅰ을 '상급'으로 주지만 우리 카탈로그(중상급)를 쓴다 — 칩 색이 섞이지 않게.
            {"name": "테크노Ⅰ", "level": "중상급", "day": "OPEN", "night": "OPEN", "dawn": "CLOSE"},
            {"name": "락(미운영)", "level": "최상급", "day": "CLOSE", "night": "CLOSE", "dawn": "CLOSE"},
        ])

    def test_finds_the_timezone_slot_by_icon_even_when_the_order_changes(self):
        course = vivaldi_course("재즈", "중급", "CLOSE", "OPEN", "CLOSE")
        course["dateCourseTimezoneList"].reverse()  # allNight → moon → sun
        body = {"dateTimezoneList": [{"statusTimezoneCd": "DAY", "courseList": [course]}]}
        self.assertEqual(parse_vivaldi_courses(body)[0]["day"], "CLOSE")
        body = {"dateTimezoneList": [{"statusTimezoneCd": "NIGHT", "courseList": [course]}]}
        self.assertEqual(parse_vivaldi_courses(body)[0]["night"], "OPEN")

    def test_dawn_only_course_counts_as_open(self):
        course = vivaldi_course("심야코스", "중급", "CLOSE", "CLOSE", "OPEN")
        body = {"dateTimezoneList": [{"statusTimezoneCd": "ALL_NIGHT", "courseList": [course]}]}
        self.assertEqual(parse_vivaldi_courses(body)[0]["state"], "OPEN")

    def test_unknown_course_keeps_the_official_level(self):
        course = vivaldi_course("새코스", "중급", "OPEN", "CLOSE", "CLOSE")
        rows = parse_vivaldi_courses({"dateTimezoneList": [{"statusTimezoneCd": "DAY", "courseList": [course]}]})
        self.assertEqual(rows, [{"name": "새코스", "level": "중급", "day": "OPEN"}])


class VivaldiHoursTest(unittest.TestCase):
    def test_takes_day_and_night_times_and_skips_the_dawn_dummy(self):
        self.assertEqual(parse_vivaldi_hours(VIVALDI_BODY["dateTimezoneList"]), [
            {"label": "주간", "value": "09:00~17:30"},
            {"label": "야간", "value": "19:00~23:00"},
        ])


class VivaldiCollectTest(unittest.TestCase):
    def collect(self, body):
        payload = {"success": True, "error": None, "body": body}
        with mock.patch.object(collect_slopes, "get", return_value=(200, json.dumps(payload))):
            return collect_slopes.vivaldi()

    def test_source_date_hours_and_night_from_the_new_api(self):
        out = self.collect(VIVALDI_BODY)
        self.assertEqual(out["status"], "ok")
        self.assertEqual(out["sourceDate"], "2026-12-01")  # statusYmd '20261201'
        self.assertEqual([h["label"] for h in out["hours"]], ["주간", "야간"])
        self.assertTrue(out["nightOpen"])

    def test_night_zone_closed_turns_night_off_even_if_a_course_says_open(self):
        body = json.loads(json.dumps(VIVALDI_BODY))
        body["dateTimezoneList"][1]["openYn"] = "N"
        self.assertFalse(self.collect(body)["nightOpen"])

    def test_missing_body_is_an_error_not_an_empty_board(self):
        with mock.patch.object(collect_slopes, "get", return_value=(200, json.dumps({"success": False, "body": None}))):
            out = collect_slopes.vivaldi()
        self.assertEqual(out["status"], "error")

    def test_empty_course_list_is_partial(self):
        body = {"statusYmd": "20261201", "dateTimezoneList": [{"statusTimezoneCd": "DAY", "courseList": []}]}
        out = self.collect(body)
        self.assertEqual(out["status"], "partial")


# 무주 오픈슬로프 popup: 코스마다 5칸(새벽·오전·오후·야간·자정), 열린 칸에만 class="on". 난이도는 앞 주석.
MUJU_HTML = """
<div class="course_list">
  <ul>
    <!-- 초급자용 코스(스피츠하단) -->
    <li>
      <p>스피츠하단</p>
      <ul class="color_check">
        <li><!--새벽스키--></li>
        <li class="on"><!--오전스키--></li>
        <li class="on"><!--오후스키--></li>
        <li class="on"><!--야간스키--></li>
        <li><!--자정스키--></li>
      </ul>
    </li>
    <!-- 최상급자용 코스(안단테) -->
    <li>
      <p>안단테</p>
      <ul class="color_check">
        <li><!--새벽스키--></li>
        <li><!--오전스키--></li>
        <li><!--오후스키--></li>
        <li><!--야간스키--></li>
        <li><!--자정스키--></li>
      </ul>
    </li>
  </ul>
</div>
<section class="schedule"></section>
"""


class ParseMujuCoursesTest(unittest.TestCase):
    def test_reads_am_pm_as_day_night_slot_and_level_from_the_comment(self):
        self.assertEqual(parse_muju_courses(MUJU_HTML), [
            {"name": "스피츠 하단", "level": "초급", "day": "OPEN", "night": "OPEN"},
            {"name": "안단테", "level": "최상급", "day": "CLOSE", "night": "CLOSE"},
        ])

    def test_puts_a_space_before_top_bottom_only_when_missing(self):
        self.assertEqual(muju_slope_name("스피츠하단"), "스피츠 하단")
        self.assertEqual(muju_slope_name("레이더스상단"), "레이더스 상단")
        self.assertEqual(muju_slope_name("이스턴 하단"), "이스턴 하단")
        self.assertEqual(muju_slope_name("웨스턴"), "웨스턴")

    def test_missing_list_is_empty_not_an_exception(self):
        self.assertEqual(parse_muju_courses("<html></html>"), [])


# 오투 슬로프 오픈현황: 왼쪽 제원 표(난이도 rowspan)와 오른쪽 아이콘 표가 같은 순서.
O2_HTML = """
<div class="skiLeftBox">
<table class="tblBasic tdCen">
  <tr><th>난이도</th><th colspan="2">슬로프명</th><th>연장(m)</th></tr>
  <tr class="slopeLV1"><td rowspan="2">초급</td><td>1</td><td>드림1 (DREAM1)</td><td>556</td></tr>
  <tr class="slopeLV1"><td>2</td><td>드림2 (DREAM2)</td><td>963</td></tr>
  <tr class="slopeLV2"><td>중급</td><td>3</td><td>헤드 (HEAD)</td><td>1,155</td></tr>
  <tr class="slopeFacil"><td colspan="2">하프파이프</td><td>345(160)</td></tr>
</table>
</div>
<div class="skiRightBox">
<table class="tblBasic tdCen">
  <tr><th colspan="3">오픈현황</th></tr>
  <tr><th class="sub">주간</th><th class="sub last">야간</th></tr>
  <tr class="slopeLV1"><td><img src="/common/images/ski/icon_slope_open.jpg"></td><td class="last"><img src="/common/images/ski/icon_slope_closed.jpg"></td></tr>
  <tr class="slopeLV1"><td><img src="/common/images/ski/icon_slope_closed.jpg"></td><td class="last"><img src="/common/images/ski/icon_slope_closed.jpg"></td></tr>
  <tr class="slopeLV1"><td><img src="/common/images/ski/icon_slope_closed.jpg"></td><td class="last"><img src="/common/images/ski/icon_slope_closed.jpg"></td></tr>
  <tr class="slopeLV1"><td><img src="/common/images/ski/icon_slope_closed.jpg"></td><td class="last"><img src="/common/images/ski/icon_slope_closed.jpg"></td></tr>
</table>
</div>
"""


class ParseO2RowsTest(unittest.TestCase):
    def test_pairs_names_with_the_icon_rows_and_drops_facilities(self):
        self.assertEqual(parse_o2_rows(O2_HTML), [
            {"name": "드림1", "level": "초급", "day": "OPEN", "night": "CLOSE"},
            {"name": "드림2", "level": "초급", "day": "CLOSE", "night": "CLOSE"},
            {"name": "헤드", "level": "중급", "day": "CLOSE", "night": "CLOSE"},
        ])

    def test_strips_the_english_name(self):
        self.assertEqual(o2_slope_name("드림1 (DREAM1)"), "드림1")
        self.assertEqual(o2_slope_name("첼린지3 (CHALLENGE3)"), "첼린지3")


# 곤지암 슬로프현황: 칸 순서 주간·야간·백야, 값은 Open/Close 글자.
KONJIAM_HTML = """
<table class="chart-a1">
<thead><tr><th>슬로프</th><th>수준</th><th>주간</th><th>야간</th><th>백야</th></tr></thead>
<tbody>
  <tr>
    <td class="first td-slope"><span class="slope-a">그램(구 하늬)</span></td>
    <td>초급</td>
    <td class="open">Open</td>
    <td class="close">Close</td>
    <td class="close">Close</td>
  </tr>
  <tr>
    <td class="first td-slope"><span class="slope-c">씽큐 1 (구 제타)</span></td>
    <td>초/중급</td>
    <td class="close">Close</td>
    <td class="close">Close</td>
    <td class="open">Open</td>
  </tr>
</tbody>
</table>
"""


class ParseKonjiamRowsTest(unittest.TestCase):
    def test_reads_day_night_and_counts_a_late_night_opening_as_night_open(self):
        self.assertEqual(parse_konjiam_rows(KONJIAM_HTML), [
            {"name": "그램", "level": "초급", "day": "OPEN", "night": "CLOSE"},
            {"name": "씽큐1", "level": "초중급", "day": "CLOSE", "night": "OPEN"},
        ])

    def test_maps_old_names_and_removes_the_slash_in_levels(self):
        self.assertEqual(konjiam_slope_name("홈봇 1/2(구 윈디)"), "홈봇 1/2")
        self.assertEqual(konjiam_slope_name("CNP 2(구 게일)"), "CNP 2")


class ParseOakvalleyTest(unittest.TestCase):
    def test_keeps_only_this_seasons_three_slopes_with_their_level(self):
        data = {"data": {"groups": [
            {"levelCategoryValue": "초급", "items": [{"name": "I", "open": True}]},
            {"levelCategoryValue": "중급", "items": [
                {"name": "A", "open": False},
                {"name": "D", "open": False},
                {"name": "F", "open": True},
                {"name": "G", "open": False},
            ]},
            {"levelCategoryValue": "상급", "items": [{"name": "B", "open": False}]},
        ]}}
        self.assertEqual(parse_oakvalley(data), [
            {"name": "I", "level": "초급", "day": "OPEN"},
            {"name": "F", "level": "중급", "day": "OPEN"},
            {"name": "G", "level": "중급", "day": "CLOSE"},
        ])

    def test_missing_data_is_empty(self):
        self.assertEqual(parse_oakvalley({}), [])


class OakvalleyCollectTest(unittest.TestCase):
    """2026-12-14 정정: 오크밸리 개장 목표일은 12/24(목)(공식 공지 id 3511327). 그전까지 API는 지난 시즌 기본값(전 코스 open)을 준다."""

    RESPONSE = {"data": {"groups": [{"levelCategoryValue": "초급", "items": [{"name": "I", "open": True}]}]}}

    def collect(self, day: dt.date):
        with mock.patch.object(collect_slopes, "get", return_value=(200, json.dumps(self.RESPONSE))), \
             mock.patch.object(collect_slopes, "today_kst", return_value=day):
            return oakvalley()

    def test_last_season_values_stay_stale_through_the_opening_day(self):
        before = self.collect(dt.date(2026, 12, 23))
        self.assertEqual(before["status"], "stale")
        self.assertIn("2026-12-24", before["note"])
        # 개장 목표일 주간에도 잔여값(전 코스 open)을 '운영 중'으로 올리지 않는다.
        self.assertEqual(self.collect(dt.date(2026, 12, 24))["status"], "stale")

    def test_next_day_uses_the_live_values(self):
        out = self.collect(dt.date(2026, 12, 25))
        self.assertEqual(out["status"], "ok")
        self.assertEqual(out["slopes"], [{"name": "I", "level": "초급", "day": "OPEN"}])

    def test_api_failure_is_an_error(self):
        with mock.patch.object(collect_slopes, "get", return_value=(503, "")):
            self.assertEqual(oakvalley()["status"], "error")


class KeepUncollectedTest(unittest.TestCase):
    def write(self, data):
        fd, path = tempfile.mkstemp(suffix=".json")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(data if isinstance(data, str) else json.dumps(data))
        self.addCleanup(os.remove, path)
        return path

    def test_keeps_previous_entry_for_resort_not_collected_this_run(self):
        path = self.write({"resorts": [{"id": "phoenix", "v": "old"}, {"id": "yongpyong", "v": "old"}]})
        merged = keep_uncollected([{"id": "yongpyong", "v": "new"}], path)
        self.assertEqual(merged, [{"id": "yongpyong", "v": "new"}, {"id": "phoenix", "v": "old"}])

    def test_returns_new_entries_when_previous_file_missing_or_broken(self):
        new = [{"id": "yongpyong"}]
        self.assertEqual(keep_uncollected(new, "/nonexistent/slopes.json"), new)
        self.assertEqual(keep_uncollected(new, self.write("{broken")), new)


class StickOpenTest(unittest.TestCase):
    """한 번 연 슬로프는 시즌 중(11~2월) 닫히지 않는다 — 사이트가 잠깐 CLOSE를 띄워도 개방 유지."""
    TODAY = dt.date(2026, 11, 27)

    def entry(self, slopes, **over):
        return {"id": "yongpyong", "status": "ok", "sourceDate": "2026-11-26", "slopes": slopes, **over}

    def test_keeps_day_open_but_leaves_night_realtime(self):
        prev = self.entry([{"name": "핑크", "day": "OPEN", "night": "OPEN"}, {"name": "옐로우", "day": "CLOSE", "night": "CLOSE"}])
        new = self.entry([{"name": "핑크", "day": "CLOSE", "night": "CLOSE"}, {"name": "옐로우", "day": "OPEN", "night": "CLOSE"}],
                         sourceDate="2026-11-27")
        out = stick_open(new, prev, self.TODAY)
        self.assertEqual(out["slopes"], [{"name": "핑크", "day": "OPEN", "night": "CLOSE"}, {"name": "옐로우", "day": "OPEN", "night": "CLOSE"}])
        self.assertEqual(new["slopes"][0]["day"], "CLOSE")  # 원본은 건드리지 않는다

    def test_keeps_slot_state_open_only_for_day_slots(self):
        prev = self.entry([{"name": "A", "slot": "주간", "state": "OPEN"}, {"name": "A", "slot": "야간", "state": "OPEN"}], sourceDate=None)
        new = self.entry([{"name": "A", "slot": "주간", "state": "CLOSE"}, {"name": "A", "slot": "야간", "state": "CLOSE"}], sourceDate=None)
        self.assertEqual([s["state"] for s in stick_open(new, prev, self.TODAY)["slopes"]], ["OPEN", "CLOSE"])

    def test_keeps_previous_entry_when_fetch_failed(self):
        prev = self.entry([{"name": "핑크", "day": "OPEN"}])
        failed = {"id": "yongpyong", "status": "error", "error": "HTTP 500", "slopes": []}
        self.assertEqual(stick_open(failed, prev, self.TODAY), prev)

    # 2026-12-02: 비발디파크 재즈가 기상 상황으로 임시 중단됐는데 stick_open이 어제의 OPEN을 붙잡아
    # 사이트에 계속 운영 중으로 떴다. 공홈 API가 오늘 날짜로 CLOSE를 주므로 그 값을 그대로 쓴다.
    def test_live_status_resort_takes_todays_close(self):
        prev = self.entry([{"name": "재즈", "day": "OPEN", "night": "OPEN"}, {"name": "발라드", "day": "OPEN"}], sourceDate="2026-12-01")
        new = self.entry([{"name": "재즈", "day": "CLOSE", "night": "CLOSE"}, {"name": "발라드", "day": "OPEN"}], sourceDate="2026-12-02")
        self.assertEqual(
            [s["day"] for s in stick_open(new, prev, dt.date(2026, 12, 2), "vivaldi")["slopes"]],
            ["CLOSE", "OPEN"],
        )

    # 재즈가 다시 OPEN으로 돌아오면 그날 저절로 운영 중으로 표시된다(자동 해제).
    def test_live_status_resort_opens_again_by_itself(self):
        prev = self.entry([{"name": "재즈", "day": "CLOSE", "night": "CLOSE"}], sourceDate="2026-12-02")
        back = self.entry([{"name": "재즈", "day": "OPEN", "night": "OPEN"}], sourceDate="2026-12-03")
        out = stick_open(back, prev, dt.date(2026, 12, 3), "vivaldi")
        self.assertEqual(out["slopes"], [{"name": "재즈", "day": "OPEN", "night": "OPEN"}])

    def test_live_status_resort_still_keeps_values_on_failure_or_old_date(self):
        prev = self.entry([{"name": "재즈", "day": "OPEN"}], sourceDate="2026-12-01")
        failed = {"id": "vivaldi", "status": "error", "error": "HTTP 500", "slopes": []}
        self.assertEqual(stick_open(failed, prev, self.TODAY, "vivaldi"), prev)
        # 공홈이 오늘 날짜를 안 밝힌 값은 실시간으로 믿지 않고 기존 규칙(어제 개방 유지)을 쓴다.
        stale = self.entry([{"name": "재즈", "day": "CLOSE"}], sourceDate=None)
        self.assertEqual(stick_open(stale, prev, self.TODAY, "vivaldi")["slopes"][0]["day"], "OPEN")

    # 2026-12-05: 웰리힐리도 공홈 '슬로프 오픈현황'이 그날 값을 그대로 주는 곳이라 같은 규칙을 쓴다.
    # 날씨로 닫은 면을 어제의 OPEN으로 붙잡으면 사이트가 거짓말을 한다(갱신일이 오늘일 때만 적용).
    def test_wellihilli_takes_todays_close(self):
        prev = {"id": "wellihilli", "status": "ok", "sourceDate": "2026-12-04",
                "slopes": [{"name": "D+", "day": "OPEN", "night": "OPEN"}]}
        new = {"id": "wellihilli", "status": "ok", "sourceDate": "2026-12-05",
               "slopes": [{"name": "D+", "day": "CLOSE", "night": "CLOSE"}, {"name": "S2", "day": "OPEN", "night": "CLOSE"}]}
        out = stick_open(new, prev, dt.date(2026, 12, 5), "wellihilli")
        self.assertEqual([s["day"] for s in out["slopes"]], ["CLOSE", "OPEN"])

    # 2026-12-09: 임시중단 목록(SUSPENDED_SLOPES)의 슬로프만 유지하지 않고 공식 값을 쓴다. 나머지는 '한 번 열리면 유지'(저녁에 공식 표가 CLOSE가 돼도 그날 현황 유지).
    def high1(self, slopes):
        return {"id": "high1", "status": "ok", "sourceDate": None, "slopes": slopes}

    def test_suspended_slope_takes_official_close_and_is_flagged_while_others_stay_open(self):
        prev = self.high1([{"name": "아폴로Ⅵ", "day": "OPEN", "night": "CLOSE"}, {"name": "제우스Ⅲ-1", "day": "OPEN", "night": "CLOSE"}])
        new = self.high1([{"name": "아폴로Ⅵ", "day": "CLOSE", "night": "CLOSE"}, {"name": "제우스Ⅲ-1", "day": "CLOSE", "night": "CLOSE"}])
        out = stick_open(new, prev, dt.date(2026, 12, 9), "high1")["slopes"]
        self.assertEqual(out[0], {"name": "아폴로Ⅵ", "day": "CLOSE", "night": "CLOSE", "suspended": True})
        self.assertEqual(out[1], {"name": "제우스Ⅲ-1", "day": "OPEN", "night": "CLOSE"})  # 저녁 CLOSE에도 유지

    def test_suspended_slope_opens_by_itself_when_the_official_table_turns_open(self):
        prev = self.high1([{"name": "아폴로Ⅵ", "day": "CLOSE", "night": "CLOSE", "suspended": True}])
        new = self.high1([{"name": "아폴로Ⅵ", "day": "OPEN", "night": "CLOSE"}])
        self.assertEqual(stick_open(new, prev, dt.date(2026, 12, 19), "high1")["slopes"][0], {"name": "아폴로Ⅵ", "day": "OPEN", "night": "CLOSE"})

    # 2026-12-15: 강촌 팬더 — 12/14 공지로 래빗만 운영, 공식 API는 팬더 CLOSE. stick_open이 12/13의 OPEN을 붙잡지 않게 한다.
    def gangchon(self, slopes):
        return {"id": "gangchon", "status": "ok", "sourceDate": "2026-12-15", "slopes": slopes}

    def test_gangchon_panda_takes_official_close_while_rabbit_stays_open(self):
        prev = self.gangchon([{"name": "팬더", "day": "OPEN", "night": "CLOSE"}, {"name": "래빗", "day": "OPEN", "night": "CLOSE"}])
        new = self.gangchon([{"name": "팬더", "day": "CLOSE", "night": "CLOSE"}, {"name": "래빗", "day": "OPEN", "night": "CLOSE"}])
        out = stick_open(new, prev, dt.date(2026, 12, 15), "gangchon")["slopes"]
        self.assertEqual(out[0], {"name": "팬더", "day": "CLOSE", "night": "CLOSE", "suspended": True})
        self.assertEqual(out[1], {"name": "래빗", "day": "OPEN", "night": "CLOSE"})

    def test_suspended_list_is_per_resort(self):
        prev = {"id": "yongpyong", "status": "ok", "slopes": [{"name": "아폴로Ⅵ", "day": "OPEN"}]}
        new = {"id": "yongpyong", "status": "ok", "slopes": [{"name": "아폴로Ⅵ", "day": "CLOSE"}]}
        self.assertEqual(stick_open(new, prev, dt.date(2026, 12, 9), "yongpyong")["slopes"][0]["day"], "OPEN")

    def test_other_resorts_keep_the_sticky_rule(self):
        prev = self.entry([{"name": "핑크", "day": "OPEN"}], sourceDate="2026-12-01")
        new = self.entry([{"name": "핑크", "day": "CLOSE"}], sourceDate="2026-12-02")
        self.assertEqual(stick_open(new, prev, dt.date(2026, 12, 2), "yongpyong")["slopes"][0]["day"], "OPEN")

    def test_ignores_last_season_values_and_off_season(self):
        last_season = self.entry([{"name": "1", "slot": "주간", "state": "OPEN"}], sourceDate="2026-03-01")
        new = self.entry([{"name": "1", "slot": "주간", "state": "CLOSE"}], sourceDate="2026-11-27")
        self.assertEqual(stick_open(new, last_season, self.TODAY), new)
        prev = self.entry([{"name": "핑크", "day": "OPEN"}], sourceDate="2027-03-10")
        closing = self.entry([{"name": "핑크", "day": "CLOSE"}], sourceDate="2027-03-11")
        self.assertEqual(stick_open(closing, prev, dt.date(2027, 3, 11)), closing)  # 3월부턴 닫히는 것도 보여 준다
        self.assertEqual(stick_open(new, None, self.TODAY), new)


class ParseNuxtPayloadTest(unittest.TestCase):
    """Nuxt 2가 HTML에 심는 `window.__NUXT__` — 값은 인자 이름으로 줄고 키는 따옴표로 싸이기도 한다."""

    # 실제 페이지에서 본 모양: `"e+"` 키, `\u002F` 이스케이프, 반복 값을 인자(b·h)로 뺀 값.
    NUXT = (
        '<script>window.__NUXT__=(function(a,b,c,d,e,f,g,h){return '
        '{layout:"default",data:[{slopeStatus:{"d+":{seq:34601,dtlTp:"D+",mng:b,aftn:h},"a1":{seq:34588,dtlTp:"A1",aftn:b}},'
        'liftStatus:{},sledStatus:{}}],fetch:[],error:a,state:{loading:false,weather:{TEMP:4,SKYCODE:4,PTYCODE:"0"}},'
        'serverRendered:true,routePath:"\\u002Fsnowpark\\u002Fski-school",config:{}}}'
        '(null,"N","","20093018","박상훈","20261205","075141","Y"));</script>'
    )

    def test_resolves_arguments_and_nested_values(self):
        payload = parse_nuxt_payload(self.NUXT)
        page = payload["data"][0]
        self.assertEqual(page["slopeStatus"]["d+"], {"seq": 34601, "dtlTp": "D+", "mng": "N", "aftn": "Y"})
        self.assertEqual(page["slopeStatus"]["a1"]["aftn"], "N")
        self.assertEqual(payload["state"]["weather"], {"TEMP": 4, "SKYCODE": 4, "PTYCODE": "0"})
        self.assertEqual(payload["routePath"], "/snowpark/ski-school")  # \u002F 이스케이프
        self.assertTrue(payload["serverRendered"])
        self.assertIsNone(payload["error"])

    def test_raises_when_payload_missing(self):
        with self.assertRaises(ValueError):
            parse_nuxt_payload("<html><body>개편된 페이지</body></html>")


class ParseWellihilliTest(unittest.TestCase):
    """공홈 '슬로프 오픈현황' — 주간(aftn)·야간/심야(mngt·angt) Y/N을 카탈로그 19면 순서로."""

    def payload(self, slopes: dict[str, tuple[str, str]], lifts: dict[str, tuple[str, str]] | None = None,
                mod: str = "20261205", his: str = "075141") -> dict:
        """Nuxt가 심는 모양 그대로 페이로드를 만든다(실제 페이지의 인자·필드 이름을 그대로 쓴다)."""
        def flag(value: str) -> str:
            return {"Y": "h", "N": "b"}.get(value, "c")  # h='Y' · b='N' · c=''

        def body(code: str, aftn: str, mngt: str) -> str:
            return (
                '{seq:1,dtlTp:"%s",mng:b,aftn:%s,nght:b,mngt:%s,angt:b,aftnStrt:j,aftnEnd:k,mngtStrt:l,mngtEnd:i,'
                'modYmd:f,modHis:g,rmrk:c}' % (code, flag(aftn), flag(mngt))
            )

        def entry(code: str) -> str:
            return '%s:%s' % (code if code.isalnum() else '"%s"' % code, body(code, *slopes[code]))

        def lift(name: str) -> str:
            return '"%s":%s' % (name, body(name, *lifts[name]))

        slope_part = ",".join(entry(code) for code in slopes)
        lift_part = ",".join(lift(name) for name in (lifts or {}))
        html = (
            '<script>window.__NUXT__=(function(a,b,c,d,e,f,g,h,i,j,k,l){return {layout:"default",data:[{'
            'slopeStatus:{%s},liftStatus:{%s},sledStatus:{}}],fetch:[],error:a,state:{loading:false},'
            'serverRendered:true}}' % (slope_part, lift_part)
        )
        args = '(null,"N","","20093018","박상훈","%s","%s","Y","22:00","09:00","16:30","18:30"));' % (mod, his)
        return parse_nuxt_payload(html + args + "</script>")

    def test_reads_every_catalog_slope_in_order(self):
        states = {code: ("N", "N") for code in WELLI_SLOPES}
        states.update({"b2": ("Y", "Y"), "d1": ("Y", "Y"), "d+": ("Y", "Y")})
        slopes, _lifts, stamp = parse_wellihilli(self.payload(states))
        self.assertEqual([s["name"] for s in slopes], list(WELLI_SLOPES.values()))
        self.assertEqual(len(slopes), 19)
        self.assertEqual([s["name"] for s in slopes if s["day"] == "OPEN"], ["B2", "D1", "D+"])
        self.assertEqual([s["name"] for s in slopes if s["night"] == "OPEN"], ["B2", "D1", "D+"])
        self.assertEqual(stamp, "2026-12-05 07:51:41")

    def test_night_is_open_when_only_simya_angt_is_y(self):
        # 표의 '야간/심야' 칸은 mngt(야간)·angt(심야) 중 하나라도 Y면 운영으로 그린다.
        states = {code: ("N", "N") for code in WELLI_SLOPES}
        payload = self.payload(states)
        payload["data"][0]["slopeStatus"]["s2"]["angt"] = "Y"
        slopes, _, _ = parse_wellihilli(payload)
        self.assertEqual([s["name"] for s in slopes if s["night"] == "OPEN"], ["S2"])

    def test_missing_code_keeps_a_row_without_state(self):
        # 사이트가 코드를 빼거나 이름이 바뀌면 그 면은 '정보 미확인'으로 두고 나머지는 그대로 보여 준다.
        slopes, _, _ = parse_wellihilli(self.payload({"b2": ("Y", "Y")}))
        self.assertEqual(len(slopes), 19)
        self.assertEqual(slopes[4], {"name": "B2", "day": "OPEN", "night": "OPEN"})
        self.assertEqual(slopes[0], {"name": "A1 펀파크"})

    def test_collects_lifts_and_reports_unknown_structure(self):
        payload = self.payload({"b2": ("Y", "Y")}, {"델타": ("Y", "Y"), "곤돌라": ("N", "N")})
        _, lifts, _ = parse_wellihilli(payload)
        self.assertEqual(lifts, [
            {"name": "델타", "day": "OPEN", "night": "OPEN"},
            {"name": "곤돌라", "day": "CLOSE", "night": "CLOSE"},
        ])
        with self.assertRaises(ValueError):
            parse_wellihilli({"data": [{}]})


class WellihilliCollectTest(unittest.TestCase):
    """네트워크·페이지 구조 문제는 예외가 아니라 `status: error`로 담아 다른 리조트 수집을 살린다."""

    HTML = (
        '<script>window.__NUXT__=(function(a,b,c,d,e,f,g,h,i,j,k,l){return {layout:"default",data:[{'
        'slopeStatus:{"d+":{seq:1,dtlTp:"D+",mng:b,aftn:h,mngt:h,angt:b,modYmd:f,modHis:g}},'
        'liftStatus:{},sledStatus:{}}],error:a,serverRendered:true}}'
        '(null,"N","","20093018","박상훈","20261205","075141","Y","22:00","09:00","16:30","18:30"));</script>'
    )

    def collect(self, body: str | None = None, status: int = 200):
        with mock.patch.object(collect_slopes, "get", return_value=(status, self.HTML if body is None else body)):
            return wellihilli()

    def test_collects_statuses_source_date_and_update_time(self):
        out = self.collect()
        self.assertEqual(out["status"], "partial")  # 픽스처엔 D+ 한 면만 있다 → 나머지는 '표에 없는 슬로프'
        self.assertEqual(out["sourceDate"], "2026-12-05")
        self.assertEqual(out["siteUpdatedAt"], "2026-12-05 07:51:41")
        self.assertTrue(out["nightOpen"])
        self.assertEqual(out["slopes"][13], {"name": "D+", "day": "OPEN", "night": "OPEN"})
        self.assertIn("A1 펀파크", out["note"])

    def test_carries_official_day_and_night_hours_for_the_navi(self):
        labels = {row["label"]: row["value"] for row in self.collect()["hours"]}
        self.assertEqual(labels["주간"], "09:00~16:30")
        self.assertEqual(labels["야간"], "18:30~22:00")

    def test_source_date_follows_the_raw_stamp_on_every_other_day(self):
        self.assertEqual(welli_source_date("2026-12-11 08:02:11", dt.date(2026, 12, 11)), ("2026-12-11", None))
        self.assertEqual(welli_source_date(None, dt.date(2026, 12, 11)), (None, None))
        # 공지로 확인한 하루(12/11)만 올린다 — 다음 날부터는 공홈 갱신일 그대로(어제 기준으로 정직하게 표시).
        self.assertEqual(welli_source_date("2026-12-10 00:04:41", dt.date(2026, 12, 12)), ("2026-12-10", None))

    def test_carries_the_yesterdays_stamp_to_today_only_on_the_confirmed_day(self):
        self.assertEqual(
            welli_source_date("2026-12-10 00:04:41", dt.date(2026, 12, 11)),
            ("2026-12-11", "12/9 공지(델타1 주간 운영)"),
        )

    def test_carries_1215_stamp_to_1217_only_and_not_after(self):
        # 12/17 하루만 — 공홈이 12/15 07:45에서 멈춰 있었고 12/12 공지대로 오늘도 D1 주간 운영이 같다.
        self.assertEqual(
            welli_source_date("2026-12-15 07:45:34", dt.date(2026, 12, 17)),
            ("2026-12-17", "12/12 공지(오픈슬로프 D1·주간 09:00~16:30)"),
        )
        self.assertEqual(welli_source_date("2026-12-15 07:45:34", dt.date(2026, 12, 15)), ("2026-12-15", None))
        # 보정 하루 전(12/16)과 다음 날(12/18)에는 보정하지 않는다 — 어제 값을 오늘로 속이지 않는다.
        self.assertEqual(welli_source_date("2026-12-15 07:45:34", dt.date(2026, 12, 16)), ("2026-12-15", None))
        self.assertEqual(welli_source_date("2026-12-15 07:45:34", dt.date(2026, 12, 18)), ("2026-12-15", None))
        # 공홈이 12/16 값으로 갱신되면 표가 걸리지 않는다.
        self.assertEqual(welli_source_date("2026-12-16 07:44:02", dt.date(2026, 12, 17)), ("2026-12-16", None))

    def test_carries_1217_stamp_to_1218_only_and_not_after(self):
        # 12/18 하루만 — 공홈이 12/17 11:10에서 멈춰 있었고 12/17 공지(942)대로 12/17~18 모두 D1 주간 운영이 같다.
        self.assertEqual(
            welli_source_date("2026-12-17 11:10:02", dt.date(2026, 12, 18)),
            ("2026-12-18", "12/17 공지(942 · 12/17~18 주간 D1·09:00~16:30)"),
        )
        self.assertEqual(welli_source_date("2026-12-17 11:10:02", dt.date(2026, 12, 17)), ("2026-12-17", None))
        # 다음 날(12/19)부터는 보정하지 않는다 — 어제 값을 오늘로 속이지 않는다.
        self.assertEqual(welli_source_date("2026-12-17 11:10:02", dt.date(2026, 12, 19)), ("2026-12-17", None))
        # 공홈이 12/18 값으로 갱신되면 표가 걸리지 않는다.
        self.assertEqual(welli_source_date("2026-12-18 07:40:11", dt.date(2026, 12, 18)), ("2026-12-18", None))

    def test_yesterday_stamp_is_carried_to_today_with_the_raw_time_kept_in_note(self):
        body = self.HTML.replace('"20261205"', '"20261210"').replace('"075141"', '"000441"')
        with mock.patch.object(collect_slopes, "today_kst", return_value=dt.date(2026, 12, 11)):
            out = self.collect(body)
        self.assertEqual(out["sourceDate"], "2026-12-11")
        self.assertEqual(out["siteUpdatedAt"], "2026-12-10 00:04:41")  # 원시 값은 그대로 남긴다
        self.assertIn("2026-12-10 00:04:41", out["note"])
        self.assertIn("12/9 공지", out["note"])
        self.assertEqual(out["slopes"][13], {"name": "D+", "day": "OPEN", "night": "OPEN"})

    def test_http_error_is_reported_not_raised(self):
        out = self.collect(status=503)
        self.assertEqual(out["status"], "error")
        self.assertEqual(out["error"], "HTTP 503")
        self.assertEqual(out["slopes"], [])

    def test_changed_page_is_reported_not_raised(self):
        out = self.collect("<html><body>페이지가 바뀌었어요</body></html>")
        self.assertEqual(out["status"], "error")
        self.assertIn("파싱 실패", out["error"])


class WellihilliCatalogTest(unittest.TestCase):
    """수집기가 내는 이름이 cams.ts `slopeCatalog`와 1:1이어야 칩이 한 면으로 묶이고 총 개수가 19로 맞는다."""

    def test_names_match_cams_catalog_exactly(self):
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "data", "cams.ts")
        with open(path, encoding="utf-8") as f:
            source = f.read()
        block = re.search(r"id: 'wellihilli'.*?slopeCatalog: \[(.*?)\n    \]", source, re.S)
        self.assertIsNotNone(block, "cams.ts에서 웰리힐리 slopeCatalog를 찾지 못함")
        names = re.findall(r"\{ name: '([^']+)', level:", block.group(1))
        self.assertEqual(len(names), 19)
        self.assertEqual(sorted(names), sorted(WELLI_SLOPES.values()))


class MarkFailuresTest(unittest.TestCase):
    """감시 목록에 든 곳이 수집에 실패하면 연속 실패 횟수를 남긴다(지난 값은 그대로 두고).

    2026-12-11부터 휘팍을 손입력으로 옮기면서 감시 목록(WATCHED_RESORTS)은 비었다.
    기구 자체는 남겨 두고 테스트는 감시 목록을 직접 넘긴다(다시 자동으로 긁는 곳이 생길 때를 위해).
    """

    WATCH = {"phoenix"}

    def test_error_counts_up_from_previous_streak(self):
        raw = [{"id": "phoenix", "status": "error", "error": "HTTP 403"}]
        final = [{"id": "phoenix", "status": "ok", "slopes": [1]}]  # stick_open이 지난 값을 돌려준 상태
        previous = {"phoenix": {"failStreak": 1}}
        out = mark_failures(raw, final, previous, self.WATCH)
        self.assertEqual(out[0]["failStreak"], 2)
        self.assertEqual(out[0]["lastError"], "HTTP 403")
        self.assertEqual(out[0]["slopes"], [1])  # 화면에 쓰는 값은 그대로
        self.assertNotIn("failStreak", final[0])  # 원본은 바꾸지 않는다

    def test_first_failure_starts_at_one(self):
        raw = [{"id": "phoenix", "status": "error", "error": "x"}]
        out = mark_failures(raw, [{"id": "phoenix", "status": "ok"}], {}, self.WATCH)
        self.assertEqual(out[0]["failStreak"], 1)

    def test_success_and_unwatched_resorts_are_untouched(self):
        raw = [{"id": "phoenix", "status": "ok"}, {"id": "jisan", "status": "error", "error": "x"}]
        final = [{"id": "phoenix", "status": "ok"}, {"id": "jisan", "status": "error"}]
        self.assertEqual(mark_failures(raw, final, {"phoenix": {"failStreak": 5}}, self.WATCH), final)

    def test_nothing_is_watched_now(self):
        # 휘팍이 손입력으로 가면 수집이 실패해도 실행이 빨개지지 않는다(exit 3 없음).
        self.assertEqual(collect_slopes.WATCHED_RESORTS, set())
        raw = [{"id": "phoenix", "status": "error", "error": "timeout"}]
        final = [{"id": "phoenix", "status": "ok"}]
        self.assertEqual(mark_failures(raw, final, {}), final)


class ManualResortsTest(unittest.TestCase):
    """휘팍은 자동 수집에서 빠지고, 기존 손입력 값은 실행 뒤에도 그대로 남아야 한다(2026-12-11)."""

    PREVIOUS = {
        "generatedAt": "2026-12-11T15:00:00+09:00",
        "timezone": "Asia/Seoul",
        "resorts": [
            {"id": "yongpyong", "name": "모나용평", "status": "ok", "slopes": [{"name": "핑크", "day": "OPEN"}]},
            {"id": "phoenix", "name": "휘닉스 평창", "status": "ok", "slopes": [{"name": "스패로우", "slot": "야간", "state": "OPEN"}]},
        ],
    }

    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.path = os.path.join(self.dir, "slopes.json")
        with open(self.path, "w", encoding="utf-8") as f:
            json.dump(self.PREVIOUS, f, ensure_ascii=False)

    def fake_resorts(self, called):
        def fake_yongpyong():
            called.append("yongpyong")
            return {"id": "yongpyong", "name": "모나용평", "status": "ok", "hours": [], "slopes": [{"name": "레드", "day": "OPEN"}]}

        def fake_phoenix():
            called.append("phoenix")
            return {"id": "phoenix", "name": "휘닉스 평창", "status": "ok", "hours": [], "slopes": [{"name": "호크", "slot": "주간", "state": "OPEN"}]}

        return {"yongpyong": fake_yongpyong, "phoenix": fake_phoenix}

    def run_main(self, argv, called):
        with mock.patch.object(collect_slopes, "RESORTS", self.fake_resorts(called)), \
             mock.patch.object(collect_slopes, "MANUAL_RESORTS", {"phoenix"}), \
             mock.patch.object(collect_slopes, "today_kst", return_value=dt.date(2026, 12, 11)), \
             mock.patch("sys.argv", ["collect_slopes.py", *argv, "--out", self.path]):
            return collect_slopes.main()

    def read(self):
        with open(self.path, encoding="utf-8") as f:
            return json.load(f)

    def test_default_run_skips_phoenix_and_keeps_its_previous_value(self):
        called = []
        self.assertEqual(self.run_main([], called), 0)
        self.assertEqual(called, ["yongpyong"])  # 휘팍은 안 긁는다
        out = {r["id"]: r for r in self.read()["resorts"]}
        self.assertEqual(out["phoenix"]["slopes"], [{"name": "스패로우", "slot": "야간", "state": "OPEN"}])
        self.assertEqual(out["yongpyong"]["slopes"], [{"name": "레드", "day": "OPEN"}])
        # 손입력 값에는 실패 표시를 붙이지 않는다.
        self.assertNotIn("failStreak", out["phoenix"])

    def test_explicit_phoenix_still_runs_once(self):
        called = []
        self.assertEqual(self.run_main(["phoenix"], called), 0)
        self.assertEqual(called, ["phoenix"])
        out = {r["id"]: r for r in self.read()["resorts"]}
        self.assertEqual(out["phoenix"]["slopes"], [{"name": "호크", "slot": "주간", "state": "OPEN"}])
        self.assertIn("yongpyong", out)  # 이번에 안 긁은 곳은 그대로 남는다

    def test_explicit_phoenix_failure_keeps_manual_value_and_stays_green(self):
        def boom():
            raise TimeoutError("timed out")

        resorts = self.fake_resorts([])
        resorts["phoenix"] = boom
        with mock.patch.object(collect_slopes, "RESORTS", resorts), \
             mock.patch.object(collect_slopes, "MANUAL_RESORTS", {"phoenix"}), \
             mock.patch.object(collect_slopes, "today_kst", return_value=dt.date(2026, 12, 11)), \
             mock.patch("sys.argv", ["collect_slopes.py", "phoenix", "--out", self.path]):
            self.assertEqual(collect_slopes.main(), 0)  # 예전처럼 exit 3으로 빨개지지 않는다
        out = {r["id"]: r for r in self.read()["resorts"]}
        self.assertEqual(out["phoenix"]["slopes"], [{"name": "스패로우", "slot": "야간", "state": "OPEN"}])
        self.assertNotIn("failStreak", out["phoenix"])


if __name__ == "__main__":
    unittest.main()
