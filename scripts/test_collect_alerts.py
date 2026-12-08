"""python3 -m unittest discover scripts"""
import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path

import io
import urllib.error
from unittest import mock

import collect_alerts
from collect_alerts import (KST, ZONE_ALL, ZONE_MOUNTAIN, ZONE_PLAIN, PermanentError, TransientError,
                            build_alerts, fetch, parse_now_data, starts_at, write_if_changed, zone_matches)

HEAD = "#START7777\n# REG_UP  REG_UP_KO  REG_ID  REG_KO  TM_FC  TM_EF  WRN  LVL  CMD  ED_TM\n"
# 실제 응답(2026-11-29)에서 옮긴 줄: 평창군산지 강풍 '예비'는 아직 발효 전이라 띄우지 않는다.
REAL = (
    "L1022400, 평창군                                  , L1022420, 평창군산지                              , 202611290400, 202611300558, 강풍  , 예비    , 발표,  ,=\n"
    "L1022600, 정선군                                  , L1022620, 정선군산지                              , 202611290400, 202611300558, 강풍  , 예비    , 발표,  ,=\n"
    "S1130000, 동해남부전해상                          , S1132220, 동해남부북쪽바깥먼바다                  , 202611290600, 202611290800, 풍랑  , 주의    , 변경, 29일 밤(21시~24시),=\n"
)
NOW = dt.datetime(2026, 11, 30, 9, 0, tzinfo=KST)


def row(wrn="대설", lvl="주의", zone="평창군산지", fc="202611300600", ef="202611300600", cmd="발표"):
    # 아래 줄은 형식만 실제와 같고 값은 시험용으로 만든 것이다.
    return f"L1022400, 평창군, L1022420, {zone}, {fc}, {ef}, {wrn}, {lvl}, {cmd}, ,=\n"


class ParseTest(unittest.TestCase):
    def test_parses_real_rows_and_strips_padding(self):
        rows = parse_now_data(HEAD + REAL)
        self.assertEqual(len(rows), 3)
        self.assertEqual(rows[0]["reg_ko"], "평창군산지")
        self.assertEqual(rows[0]["lvl"], "예비")
        self.assertEqual(rows[2]["ed_tm"], "29일 밤(21시~24시)")

    def test_rejects_non_response(self):
        with self.assertRaises(ValueError):
            parse_now_data("<html>401 Unauthorized</html>")

    def test_empty_current_status_is_valid(self):
        self.assertEqual(parse_now_data(HEAD), [])


class BuildTest(unittest.TestCase):
    def build(self, *lines):
        return build_alerts(parse_now_data(HEAD + "".join(lines)), NOW)

    def test_real_preliminary_wind_shows_for_pyeongchang_and_jeongseon_but_sea_alert_does_not(self):
        # 2026-11-29 저녁 실제 응답: 평창군산지·정선군산지 강풍 예비(발효 예정 11/30 새벽), 동해 풍랑은 바다라 제외
        # 평창군산지는 진부면·대관령면만이라 봉평면의 휘닉스는 받지 않는다(2026-12-08)
        alerts = build_alerts(parse_now_data(HEAD + REAL), dt.datetime(2026, 11, 29, 18, 0, tzinfo=KST))
        self.assertEqual(sorted(a["resortId"] for a in alerts), ["alpensia", "high1", "yongpyong"])
        one = next(a for a in alerts if a["resortId"] == "yongpyong")
        self.assertEqual((one["kind"], one["level"], one["startsAt"], one["issuedAt"]), ("wind", "preliminary", "11월 30일 새벽(0~6시)", "2026-11-29T04:00"))

    def test_preliminary_whose_start_has_passed_is_dropped(self):
        self.assertEqual(self.build(row(lvl="예비", ef="202611300558")), [])  # NOW=11/30 09:00 → 이미 지난 예비

    def test_watch_beats_preliminary_of_same_kind(self):
        alerts = self.build(row(lvl="예비", ef="202611301759"), row(lvl="주의"))
        self.assertEqual({(a["kind"], a["level"]) for a in alerts}, {("snow", "watch")})

    def test_in_effect_watch_in_zone(self):
        alerts = self.build(row())
        self.assertIn({"resortId": "yongpyong", "kind": "snow", "level": "watch", "issuedAt": "2026-11-30T06:00", "zone": "평창군산지"}, alerts)
        # 같은 평창군산지는 알펜시아에도 해당하고, 봉평면의 휘닉스(평지)에는 해당하지 않는다
        self.assertEqual(sorted(a["resortId"] for a in alerts), ["alpensia", "yongpyong"])

    def test_warning_beats_watch_of_same_kind(self):
        alerts = self.build(row(lvl="주의"), row(lvl="경보", fc="202611300700"))
        self.assertEqual({(a["kind"], a["level"]) for a in alerts}, {("snow", "warning")})

    def test_not_yet_effective_watch_and_cancelled_are_hidden(self):
        self.assertEqual(self.build(row(ef="202611301200")), [])
        self.assertEqual(self.build(row(cmd="해제")), [])

    def test_other_zones_are_ignored(self):
        self.assertEqual(self.build(row(zone="영월군산지")), [])

    def test_mountain_resort_skips_plain_zone_but_city_wide_resort_takes_both(self):
        plain = {a["resortId"] for a in self.build(row(zone="평창군평지"))}
        self.assertEqual(plain, {"phoenix"})  # 용평·알펜시아는 산지 구역만, 휘닉스(봉평면)는 평지
        self.assertEqual({a["resortId"] for a in self.build(row(zone="홍천군평지"))}, {"vivaldi"})
        self.assertEqual({a["resortId"] for a in self.build(row(zone="태백시"))}, {"o2"})

    def test_phoenix_takes_pyeongchang_plain_but_not_mountain(self):
        # 평창군산지는 진부면·대관령면만 — 봉평면 휘닉스는 평지 특보만 받는다(2026-12-08 사용자 지적)
        self.assertEqual({a["resortId"] for a in self.build(row(zone="평창군산지"))}, {"alpensia", "yongpyong"})
        self.assertEqual({a["resortId"] for a in self.build(row(zone="평창군평지"))}, {"phoenix"})
        self.assertEqual({a["resortId"] for a in self.build(row(zone="평창군"))}, {"alpensia", "phoenix", "yongpyong"})

    def test_starts_at_decodes_the_slot_table(self):
        self.assertEqual(starts_at("202612011759"), "12월 1일 늦은 오후(15~18시)")
        self.assertEqual(starts_at("202612012358"), "12월 1일 밤(18~24시)")
        self.assertEqual(starts_at("202612011230"), "12월 1일 12:30")  # 표에 없으면 시각 그대로

    def test_zone_name_matching(self):
        self.assertTrue(zone_matches("평창군산지", "평창군", ZONE_MOUNTAIN))
        self.assertFalse(zone_matches("평창군평지", "평창군", ZONE_MOUNTAIN))
        self.assertTrue(zone_matches("이천시", "이천시"))
        self.assertFalse(zone_matches("광주광역시", "광주시"))  # 경기 광주와 광주광역시는 다르다

    def test_plain_zone_matching_skips_mountain(self):
        # 비발디(홍천군 서면): 홍천군산지는 내면만 해당하므로 산지 특보를 받으면 안 된다(2026-12-08)
        self.assertFalse(zone_matches("홍천군산지", "홍천군", ZONE_PLAIN))
        self.assertTrue(zone_matches("홍천군평지", "홍천군", ZONE_PLAIN))
        self.assertTrue(zone_matches("홍천군", "홍천군", ZONE_PLAIN))

    def test_vivaldi_takes_hongcheon_plain_but_not_mountain(self):
        self.assertEqual({a["resortId"] for a in self.build(row(zone="홍천군산지"))}, set())
        self.assertEqual({a["resortId"] for a in self.build(row(zone="홍천군평지"))}, {"vivaldi"})
        self.assertEqual({a["resortId"] for a in self.build(row(zone="홍천군"))}, {"vivaldi"})
        # 다른 시군 산지는 그대로(춘천시·횡성군은 시군 전체를 보는 ZONE_ALL)
        self.assertEqual({a["resortId"] for a in self.build(row(zone="정선군산지"))}, {"high1"})

    def test_several_kinds_kept(self):
        kinds = sorted(a["kind"] for a in self.build(row("대설"), row("한파"), row("강풍")))
        self.assertEqual(sorted(set(kinds)), ["cold", "snow", "wind"])


class WriteTest(unittest.TestCase):
    def setUp(self):
        self.path = Path(tempfile.mkdtemp()) / "alerts.json"
        self.alert = [{"resortId": "yongpyong", "kind": "snow", "level": "watch", "issuedAt": None, "zone": "평창군산지"}]

    def test_no_alerts_twice_writes_nothing_after_first(self):
        self.assertTrue(write_if_changed(self.path, [], NOW))
        self.assertFalse(write_if_changed(self.path, [], NOW + dt.timedelta(hours=5)))

    def test_active_alert_refreshes_stamp_only_when_old(self):
        self.assertTrue(write_if_changed(self.path, self.alert, NOW))
        self.assertFalse(write_if_changed(self.path, self.alert, NOW + dt.timedelta(minutes=30)))
        self.assertTrue(write_if_changed(self.path, self.alert, NOW + dt.timedelta(minutes=100)))

    def test_clearing_alerts_is_written(self):
        write_if_changed(self.path, self.alert, NOW)
        self.assertTrue(write_if_changed(self.path, [], NOW + dt.timedelta(minutes=30)))
        self.assertEqual(json.loads(self.path.read_text())["alerts"], [])


class FetchTest(unittest.TestCase):
    """기상청이 가끔 느리거나 5xx를 내서 재시도한다. 키 오류는 재시도하지 않는다."""

    @staticmethod
    def ok(body: bytes):
        res = mock.MagicMock()
        res.read.return_value = body
        res.__enter__.return_value = res
        return res

    def http_error(self, code):
        return urllib.error.HTTPError("https://example.invalid", code, "x", None, io.BytesIO())

    def run_fetch(self, side_effect):
        with mock.patch.object(collect_alerts.urllib.request, "urlopen", side_effect=side_effect) as m, mock.patch.object(collect_alerts.time, "sleep"):
            try:
                return fetch("KEY"), m.call_count
            except Exception as e:
                return e, m.call_count

    def test_retries_timeouts_then_succeeds_and_decodes_euc_kr(self):
        body = "#START7777\n특보현황\n".encode("euc-kr")
        result, calls = self.run_fetch([TimeoutError(), self.http_error(504), self.ok(body)])
        self.assertEqual(calls, 3)
        self.assertIn("특보현황", result)

    def test_gives_up_after_three_attempts_as_transient(self):
        err, calls = self.run_fetch([TimeoutError()] * 3)
        self.assertEqual(calls, 3)
        self.assertIsInstance(err, TransientError)
        self.assertNotIn("KEY", str(err))

    def test_bad_key_fails_immediately_without_retry(self):
        err, calls = self.run_fetch([self.http_error(401), self.ok(b"x")])
        self.assertEqual(calls, 1)
        self.assertIsInstance(err, PermanentError)


class MainTest(unittest.TestCase):
    def run_main(self, fetch_effect, key="KEY"):
        out = Path(tempfile.mkdtemp()) / "alerts.json"
        env = {"KMA_AUTH_KEY": key} if key else {}
        with mock.patch.dict("os.environ", env, clear=True), mock.patch.object(collect_alerts, "fetch", side_effect=fetch_effect), mock.patch("sys.argv", ["x", "--out", str(out)]):
            return collect_alerts.main(), out

    def test_transient_failure_exits_ok_and_leaves_file_alone(self):
        code, out = self.run_main(TransientError("3번 모두 실패"))
        self.assertEqual(code, 0)
        self.assertFalse(out.exists())

    def test_bad_key_and_missing_key_fail_the_run(self):
        self.assertEqual(self.run_main(PermanentError("HTTP 401"))[0], 1)
        self.assertEqual(self.run_main(None, key="")[0], 1)

    def test_garbage_response_fails_the_run(self):
        self.assertEqual(self.run_main(["<html>점검 중</html>"])[0], 1)


if __name__ == "__main__":
    unittest.main()
