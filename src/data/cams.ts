// 스키장 웹캠 데이터
// - 시즌마다 주소가 바뀌므로 코드가 아니라 이 파일만 고치면 되게 관리한다.
// - status: 'active'(사용 중) | 'pending'(주소 미공개/오픈 전) | 'investigate'(방식 확인 필요)
import type { CatalogSlope, MonthSchedule, NightStart, NoticeOpen, PromoNotice, SlopeHour, SuspendedSlopeEntry, UpcomingOpening } from './slopeStatus';

export type CamStatus = 'active' | 'pending' | 'investigate';

// 헬멧 착용 기준(스노우라이브 '26/27 스키장 헬멧 착용 기준' 표).
// level: 'required' = 전 구역 착용 필수 / 'optional' = 착용 자율
// rainbowRequired: 자율인 곳에서 레인보우존만 착용 필수(모나용평)
export interface HelmetPolicy {
  level: 'required' | 'optional';
  rainbowRequired?: boolean;
}

export type Cam = { id: string; name: string; status: CamStatus; group?: string } & ( // group: 상세 CCTV 목록 묶음 이름
  | { type: 'hls'; url: string; playLimitSec: number; popupUrl?: string; previewOnly?: true; liveMaxSec?: number; loadTimeoutSec?: number } // previewOnly: 상단 플레이어에서도 playLimitSec 뒤 멈춘다(중계 캠, 트래픽 절감). .m3u8 스트림 → video.js(VHS), iPhone Safari처럼 MSE가 없는 곳은 네이티브 HLS 재생
  | { type: 'vivaldi'; channel: number; serial: string; playLimitSec: number } // 비발디파크: hls가 아니라 소노 WESP SDK(WebSocket)로 재생한다
  | { type: 'youtube'; videoId: string }
  | { type: 'link'; url: string | null }               // 직접 재생 불가 → 새 창 링크 (null이면 officialPage)
);

// 통합시즌권 이름. 지금은 X6+(26/27 시즌 6개 스키장 이용권) 하나뿐이다.
export type SeasonPass = 'X6+';

export interface Resort {
  id: string;
  name: string;
  region: string;
  officialPage: string; // 공식 홈페이지(또는 스키 메인). 웹캠·CCTV 페이지가 아니라 사이트 대문으로 둔다(2026-12-01 사용자 요청)
  seasonPass?: SeasonPass; // 이 스키장이 들어가는 통합시즌권. 있으면 목록 카드·상세 일러스트에 배지가 붙는다
  note?: string;
  coord?: { lat: number; lon: number }; // 날씨 조회용 스키장 위치
  emergency?: { label: string; tels: string[] }[]; // 사고 시 스키장 내 연락처(라벨당 번호 1개 이상)
  navi?: string; // 슬로프 네비(beta) 주소. 있으면 사고 시 연락처 카드 제목 줄 오른쪽에 버튼이 붙는다(2026-12-02: 용평·웰리힐리, 2026-12-03: 하이원, 2026-12-05: 지산 추가)
  symbol?: string; // 상세 상단의 공식 페이지 링크에 쓰는 리조트 심볼(public 기준 경로). 없으면 링크를 숨긴다
  helmetPolicy?: HelmetPolicy; // 상세 이름 줄 오른쪽에 붙는 헬멧 착용 기준 배지
  hours?: SlopeHour[]; // 공식 공지에서 옮긴 운영시간. 자동 수집(slopes.json)이 없는 리조트에만 쓴다
  preopen?: boolean; // 이번 시즌 개장 전(개장일이 아직 공지되지 않은 곳). 화면은 주간·정설까지 모두 '미운영'으로 내리고,
  // 공식 현황에서 개방 슬로프가 하나라도 잡히면(수집 성공) 이 값을 지우지 않아도 저절로 운영 중으로 바뀐다.
  hoursNote?: string; // 운영시간의 기준 안내(예: '전시즌(25/26) 기준'). 수집값이 있으면 화면에서 뺀다
  season?: string; // 시즌 안내 한 줄(개장일·첫 개방 슬로프 등 공식 공지 사실). 자동 수집이 없는 리조트에만 쓴다
  upcoming?: UpcomingOpening[]; // 공지된 슬로프 오픈 예정(손으로 입력, 날짜 지나면 화면에서 자동으로 빠짐)
  nightStart?: NightStart; // 공지된 야간 운영 시작일(손으로 입력, 시작일이 되면 화면에서 자동으로 빠짐)
  noticeOpen?: NoticeOpen; // 공식 현황이 비어 있는 동안 공지 기준으로 보여 줄 개방 슬로프(강촌). 공식 값이 들어오면 자동으로 안 씀
  suspendedSlopes?: SuspendedSlopeEntry[]; // 기상·정설 등으로 임시 중단된 슬로프 이름. 공식 현황(slopes.json) 표기와 글자까지 같게 적는다.
  // 공식 현황에서 그 슬로프가 다시 OPEN으로 잡히면 화면에서 저절로 '개방'으로 바뀐다(재개 공지가 나오면 이 줄을 지운다).
  // 재개일이 정해져 있으면 { name, until }로 적는다 — 그 기간에는 공식 현황이 OPEN이어도 '✕ 임시중단'으로 보여 준다
  // (하이원처럼 '한 번 연 슬로프는 시즌 끝까지' 규칙으로 수집값이 CLOSE로 내려오지 않는 곳). until이 지나면 손입력이 저절로 풀린다.
  promo?: PromoNotice; // 기간이 정해진 할인·이벤트 안내(끝나는 조건이 오면 자동으로 빠짐)
  slopeCatalog?: CatalogSlope[]; // 공식 슬로프 안내에서 옮긴 전체 목록. 실시간 목록이 비어 있을 때만 화면에 쓴다
  monthSchedule?: MonthSchedule; // 공홈 월별 운영일정 달력(날짜별 주간·야간·심야). 오늘 시간대의 '미운영'을 이걸로 정한다
  camsNotice?: string; // 라이브 캠 목록 위에 작게 띄우는 안내(그 리조트에만). 캠 버튼은 그대로 살려 둔다
  cams: Cam[];
}

// 용평 공식 플레이어가 트래픽 절감을 위해 15초 뒤 스트림을 끊으므로 웰리힐리에도 같은 제한을 쓴다.
const PLAY_LIMIT_SEC = 15;
// 하이원도 중계(도쿄 VM, relay/vm/)로 받으므로 중계 캠과 같은 15초만 보여 준다(2026-11-28 사용자 요청, 이전 30초).
const HIGH1_PLAY_LIMIT_SEC = 15;
// 오라클 VM 중계(relay/vm/). 하이원은 2026-12-09 원본이 옛 IP를 막아 중계를 뺐다가, 2026-12-15 새 예약 IP로 바꾼 뒤 VM 중계로 되돌렸다
// (한 번에 연결 1개·재생 목록 8초 캐시·동시 캠 상한 5개 — relay/vm/server.mjs `createCamGovernor`). 막히면 url을 원본 http로 되돌리면 새 창(popupUrl)으로 열린다.
export const RELAY = 'https://168-110-45-62.sslip.io/api';
// 곤지암·무주·오투도 같은 중계(relay/api/konjiam·muju·o2.js)로 http 원본을 https로 받는다.
const KONJIAM_RELAY = `${RELAY}/konjiam`;
const MUJU_RELAY = `${RELAY}/muju`;
const O2_RELAY = `${RELAY}/o2`;
// 중계를 거치는 캠은 중계 서버 트래픽을 아끼려고 미리보기 시간 뒤 멈춘다.
// 2026-11-28 사용자 요청으로 30초 → 15초(하이원·곤지암·무주·오투). 비발디(WESP)·직접 재생 캠은 그대로.
const RELAY_PLAY_LIMIT_SEC = 15;
// 곤지암·무주·오투는 15초 제한을 풀어 라이브처럼 이어 붙이되(HlsPlayer continuous), 켜 둔 채 잊은 화면이 트래픽을 먹지 않게 10분에서 끊는다.
// 하이원은 원본 차단이 풀려 중계로 되돌릴 때 previewOnly 대신 이 값을 쓴다.
const RELAY_LIVE_MAX_SEC = 600;
// 하이원은 원본이 느려 첫 조각이 7~13초 걸린다(2026-12-14 실측) → 첫 화면을 기다리는 시간만 25초로 늘린다(미리보기 15초는 영상이 뜬 뒤부터 센다).
const HIGH1_LOAD_TIMEOUT_SEC = 25;
// 비발디파크 공식 온라인캠은 20초 뒤 스스로 끊지만 그건 공식 페이지의 타이머일 뿐, 소노 서버는 65초 넘게도 영상을 계속 준다(2026-12-18 실측).
// 그래서 곤지암·무주·오투(RELAY_LIVE_MAX_SEC)처럼 10분 라이브로 두고, 켜 둔 채 잊은 화면이 소노 서버에 붙어 있지 않게 10분에서 끊는다(2026-12-18 사용자 요청, 이전 30초).
const VIVALDI_PLAY_LIMIT_SEC = RELAY_LIVE_MAX_SEC;
// 비발디파크 온라인캠은 소노호텔리조트 페이지에 평문으로 박힌 고정 라이선스 문자열을 그대로 쓴다(WESP SDK용).
const VIVALDI_TOKEN =
  ';b64707e34a200ee658255a03b96b6fb175ab8122aaed3462f8bb9f162ceab445e2ea8e66c0a0e7035c03354d7df4ff4b0a25a4519cbd8a11a5851fd6f71fef597d786574210744785c5bced6b51b7295da116039f706d42e87001761f1ba197ba91707dfb5f8ef49643e10ca4510cdcdbbfe7dbca96af5961b7265c27533c0fde1bbb7d09fe329b921da6b36a37ded7851cd4e1c7ed48db6e7a08f693331782c';
export { VIVALDI_TOKEN };
// 강촌 공식 페이지와 open-ski-data에 공개된 서명 토큰(2027-10-30 만료). 막히면 링크로 되돌린다.
const GANGCHON_TOKEN =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJwYXRoIjoiL21haW4uc3RyZWFtIiwiZXhwIjoxODI0ODcyNDAwfQ.ZQxQ30C3ZxdlaA88LHJTN1dhdMhxxjPUAEI1ymZnB1g';

// 화면에는 이 순서대로 나온다.
export const resorts: readonly Resort[] = [
  // ───────────────────────── 모나용평 ─────────────────────────
  {
    id: 'yongpyong',
    name: '모나용평',
    region: '강원 평창',
    helmetPolicy: { level: 'optional', rainbowRequired: true }, // 레인보우존만 착용 필수
    officialPage: 'https://www.yongpyong.co.kr/',
    seasonPass: 'X6+', // 2026-11-30 사용자 확인: X6+ 통합시즌권 6곳
    coord: { lat: 37.64429, lon: 128.67924 }, // 평창 대관령면
    symbol: 'symbols/yongpyong.png',
    navi: 'https://ss-people0.github.io/ski-navi-preview/',
    emergency: [
      { label: '본부', tels: ['033-330-7362'] },
      { label: '상황실', tels: ['033-330-8253'] },
      { label: '레인보우', tels: ['033-330-7195'] },
    ],
    // 레드는 2026-12-02 08:30에 개방됐다(공식 슬로프 현황 레드 OPEN, 2026-12-02 확인) → 오픈 예정에서 뺐다.
    // 2026-12-18 공식 인스타그램(@yongpyongresort_official, https://www.instagram.com/p/DhE4urvyXq_/) 공지:
    //   본문 "[❄SLOPE OPEN❄] 2026.12.21.Mon. 08:30AM RED PARADISE, OPEN" → 레드파라다이스 12/21(월) 08:30 오픈 확정.
    //   공식 고정 댓글 "레드 파라다이스 빨리 마무리하고, 그 다음 오픈 예정 슬로프는 메가그린인데요! 메가그린은 최대한 12/24까지는 오픈하는걸 목표로 잡고 맹렬하게 작업중입니다... 메가그린도 날짜가 확정되는대로 바로 '슬로프 오픈 공지'로 알려드리겠습니다!"
    //   → 메가그린은 확정 날짜가 아니라 목표(최대 12/24)라 사용자 방침대로 주차 표기('12월 4주차')로 보여 주고, date는 목표일 12/24로 둔다
    //     (문구는 목표일 전날까지, '◷ 개방 예정' 칩은 목표일 당일까지). 날짜가 확정된 오픈 공지가 나오면 날짜 표기로 바꾼다.
    // 이름은 slopes.json 표기('레드파라다이스'·'메가그린') 그대로 — 그래야 칩에 '◷ 개방 예정'이 붙는다.
    upcoming: [
      { name: '레드파라다이스', date: '2026-12-21', time: '08:30' },
      { name: '메가그린', date: '2026-12-24', label: '12월 4주차' },
    ],
    // 운영시간: 공식 26/27시즌 리프트&렌탈요금 안내(rentCharge.do) 기준, 2026-11-28 확인.
    // '스키장 운영시간은 08:30-22:00이며, 정설 시간(16:30~18:00)에는 이용이 불가합니다.'
    // (같은 페이지의 '발권 가능 시간 08:00~21:00'은 무인발권기 시간이라 운영시간이 아니다.)
    // 자동 수집(slopes.json)이 있으면 그쪽이 우선이고, 수집이 실패한 날 이 값을 쓴다.
    hours: [
      { label: '주간', value: '08:30~16:30' },
      { label: '정설', value: '16:30~18:00' },
      // 야간 18:00~22:00은 26/27 개장 보도(2026-11-22, "야간 운영은 12월 4일부터") 기준 **12월 4일부터**다.
      // 수집값(slopes.json)에 야간 줄이 오므로 시작일은 withManualHours가 그 줄에 덮어쓴다 → 당일 야간 슬로프가 열리면 켜진다.
      // 12/4이 지나 '12월 4일부터' 안내(offNote)는 뺐다(2026-12-04) — 12/6~10 야간 미운영은 날짜별 일정(monthSchedule)이 정한다.
      { label: '야간', value: '18:00~22:00', from: '2026-12-04' },
    ],
    // 2026-12-04 12:48 공식 인스타그램(@yongpyongresort_official, https://www.instagram.com/p/DggxiiahzmI/) 공지:
    // "기온 상승과 우천·강풍 등 기상 악화로 안전한 슬로프 환경 조성을 위한 작업 시간 확보" — 12/4(금)~5(토) 야간 운영 /
    // 12/6(일)~10(목) 야간 미운영(5일간 중단) / 12/11(금)~ 야간 상시 운영.
    // 공지가 말한 12/4~10만 달력에 넣는다 — 달력에 없는 날(12/11~)은 값이 없는 것으로 두고 공식 현황(slopes.json)의 야간 값을 그대로 쓴다.
    // 달력이 있으면 수집값이 야간 OPEN으로 남아 있어도 그날의 야간 운영 여부는 공지가 이긴다(수집 지연·게시판 미반영 방지).
    monthSchedule: {
      month: '2026-12',
      summary: '12월 운영일정 — 6~10일은 기상 악화로 야간 미운영 · 11일(금)~ 야간 상시 운영',
      ranges: [
        { from: '2026-12-04', to: '2026-12-05', day: true, night: true },
        { from: '2026-12-06', to: '2026-12-10', day: true, night: false },
      ],
    },
    // 2026-12-17 15:14 공식 인스타그램 스토리·공식 슬로프 현황(openStatusBoard.do) 확인:
    //   "2026. 12. 17(목) 발왕산 관광케이블카는 현재 강풍으로 금일 영업 조기 종료하였습니다" — 평균 풍속 20~23 m/s·순간 최대 26 m/s.
    //   같은 페이지 리프트 표의 '발왕산케이블카(8인승)'도 주·야간 CLOSE에 '★ 관광케이블카 강풍으로 조기 영업종료★'로 표시된다.
    //   스키 슬로프·리프트(뉴옐로우)는 평소대로 OPEN이라 운영 변경은 없고, 케이블카만 오늘 하루 조기 종료다 → fromDate·untilDate로 12/17에만 보이고 자정에 저절로 뺀다.
    //   캡처: browser/ig-story-yongpyong-view-2026-12-17-151508.png · work/check-2026-12-17/raw-pm15/yp-status.html
    promo: {
      text: '12월 17일(목) 강풍(평균 20~23m/s·순간 최대 26m/s)으로 발왕산 관광케이블카 오늘 영업 조기 종료',
      fromDate: '2026-12-17',
      untilDate: '2026-12-17',
    },
    // 2026-12-05 오후(비) 공식 슬로프 현황에서 뉴옐로우만 닫혔다 — 아침까지 열려 있었으므로 '미개방'이 아니라 빨간 '✕ 임시중단'으로 보여 준다.
    // 공식 현황이 다시 OPEN으로 올리면 이 이름을 지우지 않아도 저절로 풀린다.
    suspendedSlopes: ['뉴옐로우'],
    note: 'cam09·03·07은 공식 웹캠 페이지에 없고 SkiWatch(open-ski-data)에서 확인한 주소다(2026-11-24). 언제든 막힐 수 있다.',
    cams: [
      { id: 'yongpyong-cam08', group: '슬로프', name: '베이스전경 / 레드 슬로프', type: 'hls', status: 'active', url: 'https://live.yongpyong.co.kr/cam08/index.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'yongpyong-cam10', group: '슬로프', name: '핑크 슬로프', type: 'hls', status: 'active', url: 'https://live.yongpyong.co.kr/cam10/index.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'yongpyong-cam11', group: '슬로프', name: '옐로우 슬로프', type: 'hls', status: 'active', url: 'https://live.yongpyong.co.kr/cam11/index.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'yongpyong-cam04', group: '슬로프', name: '메가그린 슬로프', type: 'hls', status: 'active', url: 'https://live.yongpyong.co.kr/cam04/index.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'yongpyong-cam09', group: '베이스·정상', name: '골드 베이스', type: 'hls', status: 'active', url: 'https://live.yongpyong.co.kr/cam09/index.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'yongpyong-cam03', group: '베이스·정상', name: '골드 정상', type: 'hls', status: 'active', url: 'https://live.yongpyong.co.kr/cam03/index.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'yongpyong-cam07', group: '베이스·정상', name: '레인보우 베이스', type: 'hls', status: 'active', url: 'https://live.yongpyong.co.kr/cam07/index.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'yongpyong-cam01', group: '발왕산·진입로', name: '발왕산 氣 스카이워크', type: 'hls', status: 'active', url: 'https://live.yongpyong.co.kr/cam01/index.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'yongpyong-cam02', group: '발왕산·진입로', name: '발왕산 천년주목숲길', type: 'hls', status: 'active', url: 'https://live.yongpyong.co.kr/cam02/index.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'yongpyong-cam05', group: '발왕산·진입로', name: '모나용평 진입로', type: 'hls', status: 'active', url: 'https://live.yongpyong.co.kr/cam05/index.m3u8', playLimitSec: PLAY_LIMIT_SEC },
    ],
  },

  // ───────────────────────── 지산리조트 ─────────────────────────
  {
    id: 'jisan',
    name: '지산리조트',
    region: '경기 이천',
    helmetPolicy: { level: 'optional' },
    officialPage: 'https://www.jisanresort.co.kr/w/ski/', // 도메인 루트는 골프(/w/golf/)로 보내서 스키 섹션을 쓴다
    seasonPass: 'X6+',
    coord: { lat: 37.2145, lon: 127.3435 }, // 이천 마장면 지산 슬로프 중심(길안내 resort.json center, 2026-12-05). 예전 값(37.2566,127.3607)은 슬로프 북쪽 약 4km 골프장 쪽이었다
    symbol: 'symbols/jisan.png',
    emergency: [{ label: '응급후송', tels: ['031-644-1570'] }],
    navi: 'https://ss-people0.github.io/ski-navi-preview/jisan/',
    // 공식 '슬로프 오픈 현황' 표의 난이도 줄 + '슬로프 맵' 코스 소개에서 옮김(2026-11-27 확인).
    // 자동 수집이 같은 표를 읽으므로 실시간 목록이 있으면 그쪽을 쓰고, 없을 때만 이 목록을 쓴다.
    // 코스 이름의 하이픈은 코스 구분처럼 보여 화면에서는 가운뎃점으로 쓴다(1-1 → 1·1). 수집기도 같은 이름으로 맞춘다.
    // 숫자만으로는 어느 구역인지 알기 어려워 공식 표 아래 문구
    // "슬로프(레몬-1, 1-1 / 오렌지-2 / 뉴오렌지-3 / 블루-5 / 실버-6, 7)"를 근거로 리프트 이름을 함께 적는다.
    // 리프트 안내 표로는 오렌지·뉴오렌지 리프트가 2·3번, 블루·실버 리프트가 5·6·7번을 함께 오른다.
    slopeCatalog: [
      { name: '1·1 (레몬)', level: '초급' },
      { name: '1 (레몬)', level: '초급' },
      { name: '2 (오렌지)', level: '중급' },
      { name: '뉴 오렌지', level: '중급' },
      { name: '3 (뉴오렌지·어린이 전용)', level: '중급' },
      { name: '5 (블루)', level: '상급' },
      { name: '6 (실버)', level: '최상급' },
      { name: '7 (실버)', level: '중상급' },
    ],
    // 운영시간: 26/27 시즌 운영시간 공지가 아직 없다. 공식 '슬로프 오픈 현황'에 남아 있는 25/26 기준 표
    // (2026년 3월 1일 슬로프 운영안내: 주간 09:00~17:00 / 정설 17:00~18:30 / 야간 18:30~24:00 / 심야 24:00~02:00)를
    // 그대로 옮기고 전시즌 기준임을 화면에 밝힌다. 26/27 공지가 올라오면 이 시간표를 교체한다.
    // 26/27 시즌권 약관은 심야 운영을 12월 20일 전후~2월 중순 예정으로 안내한다 → 심야는 그날부터 저절로 켜진다.
    // 정설은 공식 표 그대로 넣는다(2026-11-29).
    hours: [
      { label: '주간', value: '09:00~17:00' },
      { label: '정설', value: '17:00~18:30' },
      { label: '야간', value: '18:30~24:00' },
      { label: '심야', value: '24:00~02:00', from: '2026-12-20', note: '12월 20일 전후~2월 중순' },
    ],
    // 26/27 개장일은 아직 공지가 없다(공식 페이지도 "26/27시즌에 뵙겠습니다" 상태, 2026-11-29). 개장 전에는
    // 주간·정설·야간을 모두 미운영으로 내린다. 공식 현황에 개방 슬로프가 잡히면 이 값과 상관없이 저절로 운영 중이 된다.
    preopen: true,
    hoursNote: '전시즌(25/26) 공식 운영시간 기준 · 26/27 운영시간은 아직 공지 전이에요',
    note: 'jisan1~3 스트림(livecity)은 신호가 들어와 재생한다(2026-11-24, CORS *). 공식 버튼은 아직 "26/27시즌에 뵙겠습니다"로 막혀 있다. 블루·실버는 공식 페이지 cam_sel(4)/(5) 순서대로 jisan4·5(2026-11-26 신호·CORS * 확인).',
    cams: [
      { id: 'jisan-lemon',  name: '레몬 탑승장',            type: 'hls',  status: 'active',  url: 'https://ant.livecity.co.kr:5443/jisancam/streams/jisan1.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'jisan-orange', name: '오렌지/뉴오렌지 탑승장', type: 'hls',  status: 'active',  url: 'https://ant.livecity.co.kr:5443/jisancam/streams/jisan2.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'jisan-5-6',    name: '5·6번 슬로프 (블루·실버)', type: 'hls',  status: 'active',  url: 'https://ant.livecity.co.kr:5443/jisancam/streams/jisan3.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'jisan-blue',   name: '블루 탑승장',            type: 'hls',  status: 'active',  url: 'https://ant.livecity.co.kr:5443/jisancam/streams/jisan4.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'jisan-silver', name: '실버 탑승장',            type: 'hls',  status: 'active',  url: 'https://ant.livecity.co.kr:5443/jisancam/streams/jisan5.m3u8', playLimitSec: PLAY_LIMIT_SEC },
    ],
  },

  // ───────────────────────── 휘닉스 평창 ─────────────────────────
  {
    id: 'phoenix',
    name: '휘닉스 평창',
    region: '강원 평창',
    helmetPolicy: { level: 'optional' },
    officialPage: 'https://phoenixhnr.co.kr/',
    coord: { lat: 37.58311, lon: 128.32451 }, // 평창 봉평면
    symbol: 'symbols/phoenix.svg',
    emergency: [{ label: '패트롤', tels: ['033-330-3126', '033-330-3127', '033-330-6373'] }],
    navi: 'https://ss-people0.github.io/ski-navi-preview/phoenix/',
    note: 'HLS(streaming.phoenixhnr.co.kr), CORS *. 주소는 사용자가 준 목록(2026-11-24, 7개 모두 신호 확인). 심볼은 공식 사이트 헤더 로고(logo_ph_wh.svg)의 벡터를 사이트 글자색으로 바꿔 쓴다(2026-11-29) — 어두운 앱 아이콘 사진 대신 투명 배경이라 라이트 화면에 맞는다.',
    // 운영시간: 공식 공지 14515(2026-11-26)의 표 그대로.
    // 야간 18:00~22:00은 12/4(금)~ 주중·주말, 정설 16:00~18:00.
    // 심야 22:00~23:40은 12/25(금)~ 예정, 호크1·펭귄 슬로프만 금·토(12/31 목요일은 미운영).
    // 2026-12-03: 챔피언 슬로프는 같은 12/4부터 야간 운영 시작. 챔피언 자체 시간은 금·토 09:00~22:00 / 일 09:00~16:00(공식 인스타 12/2 공지).
    // 수집값(slopes.json)은 주간·정설·야간 세 줄만 주므로, 공지로만 아는 시작일과 심야 줄은 이 손입력이 맡는다(2026-11-29).
    hours: [
      { label: '주간', value: '09:00~16:00' },
      { label: '정설', value: '16:00~18:00' },
      // 2026-12-11 사용자 요청: 챔피온이 12/7부터 운영 중단(재오픈 미정)이라 이 칸의 챔피온 시간 문구가 현재 상태와 어긋나 혼동을 줘 뺐다.
      // 되살릴 때는 note: '챔피온은 금·토 09:00~22:00 · 일 09:00~16:00' (챔피온 재오픈 공지가 나오면).
      { label: '야간', value: '18:00~22:00', from: '2026-12-04' },
      { label: '심야', value: '22:00~23:40', from: '2026-12-25', offNote: '12월 25일부터', note: '금·토 · 12/31 제외' },
    ],
    // 2026-12-05 공홈 공지 14516 "휘닉스 스노우파크 슬로프/리프트 운영 변경 안내(12/5~12/10)":
    // - 12/5(토) 금일: 야간까지 정상 운영 · 주간 정설 작업 미실시 · 챔피언 슬로프 야간 미오픈
    // - 12/6(일)~12/10(목): 주간 영업만 운영(야간 미운영)
    // - 12/7(월)부터: 챔피언 슬로프 및 콘돌·곤돌라 운영 중단 · 재오픈 일정 미정
    // - 12/8(화)부터: 도도 슬로프 미운영(불새게이트 미운영)
    // - 12/10(목) 야간부터 보강 제설 실시 → 12/11(금)부터 야간 운영 재개(야간 슬로프: 호크1·스패로우)
    // 공지가 말한 12/5~11만 달력에 넣었었는데, 그 날짜가 모두 지나 2026-12-16에 뺐다(사용자 요청: 지난 날짜 정리).
    // 이제 야간 운영 여부는 slopes.json의 nightOpen(수집값)이 정한다.
    // 개장일(11/22)이 지나 화면에서 뺐다(2026-11-30 사용자 요청: 지난 개장일 공지는 삭제). 순차 개방 중이라는 사실만 남긴다.
    // 같은 공지의 슬로프/리프트 오픈 일정: 11/22 도도·호크1 → 11/27 스패로우 → 12/4 챔피언(12/2 인스타로 앞당겨짐) …
    season: '도도·호크1부터 순차 개방 중',
    // 2026-12-11: 사용자가 보낸 @misoffpiste 정리표(12/10 기준)를 공식 공지 14515(2026-11-26) 표와 대조 → 날짜가 모두 같다(바뀐 것 없음).
    // 2026-12-17: 같은 @misoffpiste가 12/16에 올린 '휘닉스파크 슬로프 오픈 일정 업데이트' 캡처(사용자 전달)로 앞 일정이 밀렸다 —
    //   이번 주 펭귄 오픈(12/18)이 연기돼 12/24에 펭귄·환타지·파노라마 세 면이 함께 오픈 예정(펭귄·환타지는 운영 여건 충족 시 조기 오픈).
    //   그대로 두면 사라진 '12/18 펭귄'이 화면에 남으므로 12/24 세 면으로 바꾼다.
    //   캡처의 뒤 일정(12/31 디지·파라다이스 → 1/9 호크2·익스트림 파크 → 1/16 키위·슬로프스타일·듀크·마스터즈
    //   → 1/23 모글·밸리 → 1/30 하프파이프)은 사용자 지시("아 일단 처음꺼만")대로 이번에 넣지 않는다.
    // 공지에도 "기상 및 현장 상황에 따라 운영 일정이 변경될 수 있습니다"가 붙어 있어 확정이 아니라 예정이다(사용자: "예상정보로 둬야 할꺼야").
    // 하이원과 같은 방침("지금꺼 이후 하나씩만")대로 다음 차례(12/24)만 올린다 — 그날 개방이 잡히면 목록에서 저절로 빠진다.
    upcoming: [
      { name: '펭귄', date: '2026-12-24' },
      { name: '환타지', date: '2026-12-24' },
      { name: '파노라마', date: '2026-12-24' },
    ],
    // 공식 인스타 @phoenixpark_ex(12/3 오전) "12월 3일(목)부터 임시파크 운영이 중단됩니다" — 비 예보가 이어져 파크 컨디션 유지가 어렵다.
    // 공지 범위는 익스트림파크 두 존만이고 일반 슬로프는 정상 운영이다. 실시간 현황(slopes.json) 표기와 글자까지 같게 적는다
    // (2026-12-04 확인). 파크가 다시 OPEN으로 잡히면 빨간 '✕ 임시중단'이 저절로 풀린다.
    // 2026-12-07: 공지 14516이 말한 날이 되어 공식 현황에서 '챔피온'이 CLOSE로 내려왔다(12/4~6 주간 개방 뒤 기상 악화).
    // 개장했다가 기상으로 닫힌 슬로프라 '미개방'이 아니라 '✕ 임시중단'으로 보여 준다 — 재오픈해 OPEN이 잡히면 저절로 풀린다.
    // (이름은 slopes.json 표기 '챔피온' 그대로 — 공지 글자의 '챔피언'이 아니다)
    // 2026-12-12 오전: 공식 현황에서 챔피온(주간 11:00~15:50·야간 18:00~21:50)과 도도(주간 10:00~16:00)가 다시 OPEN으로
    // 잡혀 둘을 목록에서 뺐다. 익스트림파크 두 존만 12/3부터의 운영 중단이 이어져 남긴다.
    suspendedSlopes: ['익스트림 파크(킥커 존)', '익스트림 파크(파크 존)'],
    // 2026-12-03: 공식 인스타그램 @phoenixpark_ex(휘닉스 익스트림파크팀, 12/3 오전 게시) — "📢 12월 3일(목)부터 임시파크 운영이 중단됩니다.
    // 어젯밤부터 계속해서 비가 내리고 있으며, 다음 주 화요일까지도 비 예보가 이어지고 있어 현재 파크 컨디션을 유지하기 어려울 것으로 판단됩니다 …
    // 추후 파크 운영 일정 및 변동 사항은 정리되는 대로 다시 공지" (https://www.instagram.com/p/Dgdyrq0k2PA/). 공지 범위는 파크뿐이고 일반 슬로프는 정상 운영이다.
    // 끝나는 날이 정해지지 않았으니 untilDate 없이 둔다 — 파크 재개 공지가 나오면 이 줄을 지운다.
    // 2026-12-05 저녁 공지 14516이 12/6~10 야간 미운영과 12/7부터 챔피언·콘돌·곤돌라 중단을 알려 같은 박스에 함께 적는다.
    // 2026-12-10 낮: 같은 공지가 12/11(금)부터 야간 운영 재개(호크1·스패로우)를 밝혀, 지난 기간 표현을 빼고 앞으로의 일정으로 바꿨다
    // (12/11 0시가 지나면 '12월 6~10일 야간 미운영'이 지난 날짜가 되므로 12시 점검에서 정리).
    // 2026-12-11 저녁 공식 인스타그램 "야간 운영 및 챔피언 슬로프 재개 안내": 야간 운영 재개 오늘(12/11) 밤부터 18:00~22:00,
    // 챔피언 슬로프 재개 12월 12일(토) 오전 11시부터(제설팀이 11일 오전 제설기 가동 준비, 저녁 기온·습도가 맞춰지는 대로 가동).
    // 그래서 '챔피언 재오픈 미정'을 재개 일시로 바꾸고, 아직 미정인 콘돌·곤돌라만 남긴다. 칩은 공식 현황이 OPEN을 주면 저절로 풀린다.
    // 2026-12-12 오전 공식 현황: 챔피온 주간 11:00~15:50·야간 18:00~21:50, 도도 주간 10:00~16:00,
    // 곤돌라·콘돌도 주간·야간 시간이 다시 올라와 재개가 확인됐다(12/11 밤 야간 재개 포함).
    // 예정·미정 문구를 실제 운영으로 바꾸고, 12/3부터 이어지는 임시파크(익스트림파크) 중단만 남긴다.
    // 2026-12-13 낮 12:03 공식 현황: 챔피온 주간 09:00~15:50(11:00에서 앞당김), 도도 주간 09:00~16:00(10:00에서 앞당김).
    // 시간이 바뀌었으니 박스 안 챔피언 시간도 09:00으로 맞춘다(야간 18:00~21:50은 그대로).
    // 2026-12-16 사용자 요청("휘팍 날짜지난거 정리하고"): 12/11 야간·12/12 챔피언·곤돌라·콘돌 재개는 이미 지나간 일이라 뺐다.
    // 지금도 유효한 제한은 익스트림파크(임시파크) 운영 중단 하나라 그것만 남긴다.
    promo: {
      text: '익스트림파크(임시파크)는 12월 3일부터 운영 중단 지속',
    },
    // 공지 14515(2026-11-26)는 12/11 챔피언이었으나, 공식 인스타 12/2 게시물이 "기존 일정보다 앞당겨" 12/4(금) 개방으로 확정했고,
    // 당일(2026-12-04) 공식 슬로프 현황에서 챔피온이 주간·야간 모두 OPEN으로 잡혀 개방과 야간 시작을 확인했다 → 오픈 예정에서 뺐다.
    // 다음 슬로프 개방 공지가 나오면 여기에 한 줄 추가한다.
    cams: [
      { id: 'phoenix-bulsae', name: '불새마루', type: 'hls', status: 'active', url: 'https://streaming.phoenixhnr.co.kr/hls/ht_01_01.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'phoenix-penguin', name: '펭귄', type: 'hls', status: 'active', url: 'https://streaming.phoenixhnr.co.kr/hls/bc_01.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'phoenix-hawk', name: '호크/스패로우', type: 'hls', status: 'active', url: 'https://streaming.phoenixhnr.co.kr/hls/yh_02_02.m3u8', playLimitSec: PLAY_LIMIT_SEC }, // 11-25 저녁~11-26 오후 끊겼다가 17:43 복구 확인
      { id: 'phoenix-snowvillage', name: '스노우 빌리지', type: 'hls', status: 'active', url: 'https://streaming.phoenixhnr.co.kr/hls/yh_01_01.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'phoenix-dodo', name: '도도', type: 'hls', status: 'active', url: 'https://streaming.phoenixhnr.co.kr/hls/sp_01_01.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'phoenix-montblanc', name: '몽블랑 광장', type: 'hls', status: 'active', url: 'https://streaming.phoenixhnr.co.kr/hls/mb_03_02.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'phoenix-base', name: '베이스', type: 'hls', status: 'active', url: 'https://streaming.phoenixhnr.co.kr/hls/bc_02_01.m3u8', playLimitSec: PLAY_LIMIT_SEC },
    ],
  },

  // ───────────────────────── 하이원리조트 ─────────────────────────
  {
    id: 'high1',
    name: '하이원리조트',
    region: '강원 정선',
    helmetPolicy: { level: 'required' },
    officialPage: 'https://www.high1.com/ski/index.do',
    seasonPass: 'X6+',
    coord: { lat: 37.2081, lon: 128.8259 }, // 정선 고한읍 마운틴허브 슬로프 기준(2026-12-08 카카오 지도 '고한리 산 350')
    symbol: 'symbols/high1.png',
    navi: 'https://ss-people0.github.io/ski-navi-preview/high1/',
    emergency: [{ label: '패트롤', tels: ['033-590-7119'] }],
    // 인스타그램(@high1_resort) 2026-11-24 "26/27시즌 하이원 스키장 OPEN" · 공식 슬로프 오픈 안내(11/26)는 차수별 개방 일정.
    // 개장일(11/24)이 지나 화면에서 뺐다(2026-11-30 사용자 요청: 지난 개장일 공지는 삭제).
    season: '슬로프 순차 개방 중',
    // 26/27 슬로프 오픈 계획(사용자 공유 계획서, 2026-12-04): 1차 11/27 제우스Ⅲ-1 · 2차 12/4 아테나Ⅲ·아폴로Ⅵ · 3차 제우스Ⅲ·아테나Ⅱ.
    // 2026-12-07 공식 공지 「슬로프 운영 변경안내」: 3차를 '2026년 12월 3주차'로 적었다(계획서의 12/11에서 밀림).
    // 2026-12-15 09:2x 공식 인스타(@high1_resort, 12/14 게시) 「26/27 하이원 스키장 주·야간 슬로프 운영 재안내」 + 카드뉴스 표:
    //   2차 아폴로6 12월 19일(토) / 3차 **아테나2 12월 20일(일)** / 3차 **제우스3 12월 4주차** / 4차 아폴로1·제우스2 12월 5주차 /
    //   5차 스노우월드 12/24(부분)·12/31(전체). 할인은 '2면 50% · 3면 정상요금'.
    //   → 아테나Ⅱ는 날짜가 확정돼 날짜로 적고, 제우스Ⅲ는 아직 주차만이라 label(12월 4주차)로 적는다.
    //   주차는 리조트가 12월 1일이 든 주를 1주차로 세는 방식(3주차 12/14~20에 아테나2 12/20, 5주차 12/28~31에 4차)이라
    //   4주차 마지막 날 12/27을 date로 둬 '◷ 개방 예정' 칩이 그 주 내내 유지되게 한다(사용자 방침: 주차 마지막 날 = date).
    //   date는 '◷ 개방 예정' 칩과 만료 기준(date <= today)·실제 개방 감지가 이 값을 본다.
    // 4차 이후(12월 5주차 아폴로Ⅰ·제우스Ⅱ, 12/20 스노우월드 부분·12/31 전체)는
    // 사용자 요청("지금꺼 이후 하나씩만 공개하자")대로 다음 차수가 다가오면 하나씩 넣는다.
    // 이름은 아래 공식 현황 표의 칩 이름(제우스Ⅲ·아테나Ⅱ)과 글자까지 맞춘다 — 그래야 칩에 '개방 예정'이 붙고, 그날 실제 개방되면 저절로 빠진다.
    upcoming: [
      { name: '아테나Ⅱ', date: '2026-12-20' },
      { name: '제우스Ⅲ', date: '2026-12-27', label: '12월 4주차' },
    ],
    // 2026-12-07 공지·공식 인스타: 이상기온과 폭우로 아폴로Ⅵ의 눈이 녹아 12/8~12/18 일시중단, 12/19 재오픈 예정.
    // 2026-12-10 저녁 공식 인스타(@high1_resort, 12/09 게시·12/10 수정): 아폴로6 슬로프는 12월 15일(화) 재오픈을 **목표**로 준비 중.
    // 2026-12-13 저녁 공식 인스타(@high1_resort, 12/13 19시경 게시·수정): 강우와 영상권 기온으로 제설이 어렵고 조성해 둔 설면까지 일부 유실돼
    //   아폴로6 오픈을 **12월 15일(화) → 12월 19일(토)로 연기**. 리프트·장비 50% 할인은 '슬로프 2면 운영 기간'까지(3면 운영 시 정상요금) 그대로.
    // 아폴로Ⅵ 임시중단은 수집기(collect_slopes.py SUSPENDED_SLOPES)가 slopes.json 행에 표시해 현황 카드·슬로프 네비가 같은 값을 읽는다(여기엔 안 적는다).
    // 슬로프 2면 운영 동안 리프트·장비 렌탈 50% 할인(공식 공지·인스타: 3면 운영 시 정상요금).
    // → 아폴로Ⅵ이 실제 개방으로 잡히면(3면) 안내를 바로 빼고, 늦어져도 공지 기간 끝(12/18)까지만 보여 준다.
    //   2026-12-14 공식 인스타 재안내도 같은 기준(2면 50% · 3면 정상요금)이라 문구는 그대로 둔다.
    promo: { text: '이상기온으로 12월 8일~18일 아폴로Ⅵ 일시중단 · 12월 19일(토) 재오픈 예정 · 2면 운영 동안 리프트·장비 50%', untilDate: '2026-12-18', untilSlope: '아폴로Ⅵ' },
    // 운영시간은 공식 이용요금 안내 기준 고정값(수집기도 같은 값).
    // 2026-12-10 저녁 공식 인스타(@high1_resort): 26/27 야간 운영 2026-12-12(토)~2027-02-28(일) 18:00~22:00,
    //   12월 12일 야간 슬로프는 제우스3-1·아테나3. 그전까지는 '미운영 · 12월 12일부터'로 보이고 시작일이 지나면 저절로 켜진다.
    hours: [
      { label: '주간', value: '09:00~16:00' },
      { label: '정설', value: '16:00~18:00' },
      { label: '야간', value: '18:00~22:00', from: '2026-12-12', offNote: '12월 12일부터' },
    ],
    note: '원본 HLS가 http+IP(:1935)라 https에서 막혀, 중계(Cloudflare Workers, relay/worker/)를 거쳐 https로 받는다. 중계가 죽으면 원본 url로 되돌리면 popupUrl 새 창으로 돌아간다.',
    // 캠 18개를 이름·위치로 묶는다(2026-11-29). 채널 위치는 공식 팝업(pop_webcam.do?ch=N)과 코스 구조 기준.
    // 화면은 group이 처음 나온 순서대로 소제목을 만들고, 그룹 안은 아래 순서 그대로 보여 준다(정상 → 하단).
    // 묶음 순서: 전경(정상·베이스) → 초급 제우스 → 초·중급 아테나 → 중·상급 헤라·빅토리아·아폴로.
    cams: [
      // 정상·베이스: 하이원탑에서 내려오며 마주치는 허브·베이스 전경.
      { id: 'high1-ch3',  group: '정상·베이스', name: '하이원탑',              type: 'hls', status: 'active', url: `${RELAY}/high1?ch=3&f=playlist.m3u8`, playLimitSec: HIGH1_PLAY_LIMIT_SEC, previewOnly: true, loadTimeoutSec: HIGH1_LOAD_TIMEOUT_SEC, popupUrl: 'http://www.high1.com/webcam/pop_webcam.do?ch=3' },
      { id: 'high1-ch5',  group: '정상·베이스', name: '마운틴 허브 베이스',     type: 'hls', status: 'active', url: `${RELAY}/high1?ch=5&f=playlist.m3u8`, playLimitSec: HIGH1_PLAY_LIMIT_SEC, previewOnly: true, loadTimeoutSec: HIGH1_LOAD_TIMEOUT_SEC, popupUrl: 'http://www.high1.com/webcam/pop_webcam.do?ch=5' },
      { id: 'high1-ch7',  group: '정상·베이스', name: '마운틴 베이스',          type: 'hls', status: 'active', url: `${RELAY}/high1?ch=7&f=playlist.m3u8`, playLimitSec: HIGH1_PLAY_LIMIT_SEC, previewOnly: true, loadTimeoutSec: HIGH1_LOAD_TIMEOUT_SEC, popupUrl: 'http://www.high1.com/webcam/pop_webcam.do?ch=7' },
      { id: 'high1-ch11', group: '정상·베이스', name: '밸리 허브 베이스',       type: 'hls', status: 'active', url: `${RELAY}/high1?ch=11&f=playlist.m3u8`, playLimitSec: HIGH1_PLAY_LIMIT_SEC, previewOnly: true, loadTimeoutSec: HIGH1_LOAD_TIMEOUT_SEC, popupUrl: 'http://www.high1.com/webcam/pop_webcam.do?ch=11' },
      { id: 'high1-ch16', group: '정상·베이스', name: '아폴로 베이스',          type: 'hls', status: 'active', url: `${RELAY}/high1?ch=16&f=playlist.m3u8`, playLimitSec: HIGH1_PLAY_LIMIT_SEC, previewOnly: true, loadTimeoutSec: HIGH1_LOAD_TIMEOUT_SEC, popupUrl: 'http://www.high1.com/webcam/pop_webcam.do?ch=16' },
      { id: 'high1-ch18', group: '정상·베이스', name: '밸리 베이스',            type: 'hls', status: 'active', url: `${RELAY}/high1?ch=18&f=playlist.m3u8`, playLimitSec: HIGH1_PLAY_LIMIT_SEC, previewOnly: true, loadTimeoutSec: HIGH1_LOAD_TIMEOUT_SEC, popupUrl: 'http://www.high1.com/webcam/pop_webcam.do?ch=18' },
      // 제우스(초급): 제우스 2번은 하이원탑에서, 3번은 밸리 허브에서 시작해 아래로 이어진다.
      { id: 'high1-ch1',  group: '제우스',      name: '제우스 2번 슬로프 입구', type: 'hls', status: 'active', url: `${RELAY}/high1?ch=1&f=playlist.m3u8`, playLimitSec: HIGH1_PLAY_LIMIT_SEC, previewOnly: true, loadTimeoutSec: HIGH1_LOAD_TIMEOUT_SEC, popupUrl: 'http://www.high1.com/webcam/pop_webcam.do?ch=1' },
      { id: 'high1-ch10', group: '제우스',      name: '제우스 2번',             type: 'hls', status: 'active', url: `${RELAY}/high1?ch=10&f=playlist.m3u8`, playLimitSec: HIGH1_PLAY_LIMIT_SEC, previewOnly: true, loadTimeoutSec: HIGH1_LOAD_TIMEOUT_SEC, popupUrl: 'http://www.high1.com/webcam/pop_webcam.do?ch=10' },
      { id: 'high1-ch13', group: '제우스',      name: '제우스 3번 슬로프',      type: 'hls', status: 'active', url: `${RELAY}/high1?ch=13&f=playlist.m3u8`, playLimitSec: HIGH1_PLAY_LIMIT_SEC, previewOnly: true, loadTimeoutSec: HIGH1_LOAD_TIMEOUT_SEC, popupUrl: 'http://www.high1.com/webcam/pop_webcam.do?ch=13' },
      { id: 'high1-ch14', group: '제우스',      name: '제우스 3번 중단부',      type: 'hls', status: 'active', url: `${RELAY}/high1?ch=14&f=playlist.m3u8`, playLimitSec: HIGH1_PLAY_LIMIT_SEC, previewOnly: true, loadTimeoutSec: HIGH1_LOAD_TIMEOUT_SEC, popupUrl: 'http://www.high1.com/webcam/pop_webcam.do?ch=14' },
      { id: 'high1-ch17', group: '제우스',      name: '제우스 3번 하단',        type: 'hls', status: 'active', url: `${RELAY}/high1?ch=17&f=playlist.m3u8`, playLimitSec: HIGH1_PLAY_LIMIT_SEC, previewOnly: true, loadTimeoutSec: HIGH1_LOAD_TIMEOUT_SEC, popupUrl: 'http://www.high1.com/webcam/pop_webcam.do?ch=17' },
      // 아테나(초·중급): 마운틴 허브에서 시작해 마운틴 베이스로 내려온다.
      { id: 'high1-ch4',  group: '아테나',      name: '아테나 1번 슬로프',      type: 'hls', status: 'active', url: `${RELAY}/high1?ch=4&f=playlist.m3u8`, playLimitSec: HIGH1_PLAY_LIMIT_SEC, previewOnly: true, loadTimeoutSec: HIGH1_LOAD_TIMEOUT_SEC, popupUrl: 'http://www.high1.com/webcam/pop_webcam.do?ch=4' },
      { id: 'high1-ch6',  group: '아테나',      name: '아테나 2번 슬로프',      type: 'hls', status: 'active', url: `${RELAY}/high1?ch=6&f=playlist.m3u8`, playLimitSec: HIGH1_PLAY_LIMIT_SEC, previewOnly: true, loadTimeoutSec: HIGH1_LOAD_TIMEOUT_SEC, popupUrl: 'http://www.high1.com/webcam/pop_webcam.do?ch=6' },
      { id: 'high1-ch8',  group: '아테나',      name: '아테나 2번 슬로프 하단', type: 'hls', status: 'active', url: `${RELAY}/high1?ch=8&f=playlist.m3u8`, playLimitSec: HIGH1_PLAY_LIMIT_SEC, previewOnly: true, loadTimeoutSec: HIGH1_LOAD_TIMEOUT_SEC, popupUrl: 'http://www.high1.com/webcam/pop_webcam.do?ch=8' },
      // 헤라·빅토리아·아폴로(중·상급): 하이원탑·밸리탑에서 내려오는 급경사 구역.
      { id: 'high1-ch2',  group: '헤라·빅토리아·아폴로', name: '헤라 2번 슬로프 입구', type: 'hls', status: 'active', url: `${RELAY}/high1?ch=2&f=playlist.m3u8`, playLimitSec: HIGH1_PLAY_LIMIT_SEC, previewOnly: true, loadTimeoutSec: HIGH1_LOAD_TIMEOUT_SEC, popupUrl: 'http://www.high1.com/webcam/pop_webcam.do?ch=2' },
      { id: 'high1-ch9',  group: '헤라·빅토리아·아폴로', name: '빅토리아 상단',          type: 'hls', status: 'active', url: `${RELAY}/high1?ch=9&f=playlist.m3u8`, playLimitSec: HIGH1_PLAY_LIMIT_SEC, previewOnly: true, loadTimeoutSec: HIGH1_LOAD_TIMEOUT_SEC, popupUrl: 'http://www.high1.com/webcam/pop_webcam.do?ch=9' },
      { id: 'high1-ch12', group: '헤라·빅토리아·아폴로', name: '빅토리아 1번 슬로프',    type: 'hls', status: 'active', url: `${RELAY}/high1?ch=12&f=playlist.m3u8`, playLimitSec: HIGH1_PLAY_LIMIT_SEC, previewOnly: true, loadTimeoutSec: HIGH1_LOAD_TIMEOUT_SEC, popupUrl: 'http://www.high1.com/webcam/pop_webcam.do?ch=12' },
      { id: 'high1-ch15', group: '헤라·빅토리아·아폴로', name: '아폴로 4번 중단부',      type: 'hls', status: 'active', url: `${RELAY}/high1?ch=15&f=playlist.m3u8`, playLimitSec: HIGH1_PLAY_LIMIT_SEC, previewOnly: true, loadTimeoutSec: HIGH1_LOAD_TIMEOUT_SEC, popupUrl: 'http://www.high1.com/webcam/pop_webcam.do?ch=15' },
    ],
  },

  // ───────────────────────── 웰리힐리파크 ─────────────────────────
  {
    id: 'wellihilli',
    name: '웰리힐리파크',
    region: '강원 횡성',
    helmetPolicy: { level: 'optional' },
    officialPage: 'https://www.wellihillipark.com/',
    seasonPass: 'X6+',
    coord: { lat: 37.49073, lon: 128.24944 }, // 횡성 둔내면 웰리힐리파크 베이스/콘도 기준(2026-12-08 카카오 지도 '둔내면 고원로 451')
    symbol: 'symbols/wellihilli.png',
    navi: 'https://ss-people0.github.io/ski-navi-preview/wellihilli/',
    emergency: [{ label: '패트롤실', tels: ['033-340-3696'] }],
    // 공식 공지 "26/27 WINTER SEASON OPEN 2026.12.4. FRI. 09:00"(사용자 휴대폰 캡처, 2026-11-26)대로 2026-12-04 09:00 개장했다.
    // 개장일이 지나 upcoming에서 뺐다(2026-12-04 확인 — 공식 '스키장 운영일정' 12월 달력에 4일이 '주간·야간').
    // 개장일 슬로프는 D1(초급)·B2(중급), 리프트는 델타·뉴브라보, 패밀리 리프트는 12/5부터(공식 인스타그램 오픈 공지, 2026-11-30).
    // 칩 이름은 아래 slopeCatalog와 글자까지 맞춘다(공식 슬로프안내의 'B2').
    // 2026-12-05부터 공홈 '슬로프 오픈현황'을 collect_slopes.py가 자동 수집한다 → 슬로프 칩·개방 수는 slopes.json이 유일한 기준이다
    // (손으로 넣던 noticeOpen은 지웠다. 수집이 실패하면 수집기가 지난 값을 그대로 남기고, 그것도 없을 때만 카탈로그로 '개장 전' 형식을 갖춘다).
    // 2026-12-09 12:57 공홈 공지 「스노우파크 운영 안내」(seq 934, 이미지): 기상 여건으로 슬로프 정비·설질 유지가 어려워
    //   12월 9일(수)~별도 공지 시까지 델타1 슬로프·델타1 리프트만 운영, 주간 운영·야간 미운영.
    //   (12/5부터 알린 패밀리 리프트 운영 안내는 이 공지로 대체됐다. B2·D+는 슬로프 현황이 ✕ 임시중단으로 보여 준다.)
    // 2026-12-17 15:29 공홈 공지 「스키장 운영일정 및 요금 안내」(seq 942, 이미지):
    //   12/17~18 주간 09:00~16:30·오픈슬로프 D1(델타) / 12/19~ 주간 09:00~16:30·야간 18:30~22:00,
    //   오픈슬로프 B2(13시 오픈)·D1(브라보(13시 오픈), 델타). 12/9 공지의 '별도 공지 시까지 야간 미운영'이 풀렸다.
    season: '개장 · 12월 17~18일 델타1만 주간 운영, 12월 19일부터 B2 오픈·야간 운영 재개',
    // 2026-12-05 오후(비) 공식 '슬로프 오픈현황'(사이트 갱신 14:52)에서 B2·D+가 닫혔다 — 개장 때 연 슬로프라 '미개방'이 아니라 '✕ 임시중단'으로 보여 준다.
    // 다시 OPEN으로 올라오면 저절로 풀린다(D1은 주·야간 계속 OPEN).
    suspendedSlopes: ['B2', 'D+'],
    // 개장 공지 포스터의 운영시간 "주간 09:00~16:30 / 야간 18:30~22:00"(2026-11-27 인스타그램 @wellihillipark). 개장일부터 야간 운영.
    // 26/27 스노우파크 오픈 안내(2026-11-26)와 개장 보도(11/27): 주간 09:00~16:30, 정설 16:30~18:30, 야간 18:30~22:00.
    // 심야는 26/27 공지에 아직 없다(지난 시즌 금·토·공휴일 전날 22:30~24:00) → 시간표에 넣지 않고 안내로만 남긴다.
    hours: [
      { label: '주간', value: '09:00~16:30' },
      { label: '정설', value: '16:30~18:30' },
      // 12/9 공지로 껐던 야간이 12/19부터 다시 열린다(seq 942). 그 전 날짜에는 '미운영 · 12월 19일부터'로 보인다.
      { label: '야간', value: '18:30~22:00', from: '2026-12-19', offNote: '12월 19일부터' },
    ],
    // 공식 '스키장 운영일정'의 운영시간 표(2026-12-04 확인): 주간 09:00~16:30 / 야간 18:30~22:00 / 심야 22:00~24:00(12/31은 23:30까지).
    // 주중 야간(일~목)은 정상·S1·S2 슬로프가 21:00까지다. 심야 시각이 확정돼 안내 문구를 바꿨다.
    hoursNote: '26/27 공식 운영일정 기준 · 심야는 12월 25~26일만 22:00~24:00',
    // 2026-12-12 10:58 공식 공지 「금일(12일) 스키장 운영 안내」(seq 938, 이미지):
    //   기상 악화로 추가 슬로프 오픈이 늦어져 오늘(12/12)만 주간 운영을 09:00~16:30 → 09:00~18:00로 1시간 30분 연장.
    //   (같은 날 공지 「스키장 운영일정 및 요금안내 (12일~)」(seq 936)도 12/12~ 주간 09:00~16:30·오픈슬로프 D1(델타)에
    //    '12/12(토) 1시간 30분 연장 09:00~18:00'을 함께 적고 있다. 3면 오픈 전까지 이벤트 특가 요금도 그대로다.)
    // 오늘 하루짜리 안내라 untilDate로 다음 날 0시(KST)부터 저절로 뺀다. 시간표(주간 09:00~16:30)는 상시 일정이라 그대로 두고
    // 이 줄이 오늘의 예외를 알린다. (12/7 공지의 '3면 개장 전 특가' 줄은 공지 기간 12/10이 지나 뺐다.)
    // 2026-12-17 15:29 공지(seq 942)로 12/19부터 B2(13:00 오픈)·야간(18:30~22:00)이 시작된다.
    // 공지가 올라온 오늘(12/17)부터 보여 주고, B2가 실제로 개방으로 잡히면(untilSlope) 저절로 뺀다.
    // (12/12 하루 연장 안내는 기간이 지나 지웠다 — 그 예외는 공지와 함께 끝났다.)
    promo: {
      text: '12월 19일(토)부터 B2 슬로프 13:00 오픈 · 야간 운영 18:30~22:00 재개',
      fromDate: '2026-12-17',
      untilSlope: 'B2',
    },
    // 공홈 '월별 운영일정' 달력(2026년 12월, 사용자 캡처 2026-12-01). 날짜별로 주간·야간·심야가 정해져 있다:
    // 12/1~3 미개장 · 12/4~5 주간+야간 · 12/6~10 주간만(야간 미운영) · 12/11~24 주간+야간 ·
    // 12/25~26 주간+야간+심야 · 12/27~31 주간+야간. hours의 야간 줄은 이 달력으로 켜고 끈다(withOffLines).
    // 2026-12-09 공지 「스노우파크 운영 안내」가 '별도 공지 시까지 야간 미운영'을 걸어 달력의 12/11 이후 야간·심야를 껐다.
    // 야간·심야 재개 공지가 오면 달력 값을 되돌린다(위 공지 주석 참고). 심야 시각은 아직 공지가 없어 시간표에 넣지 않는다.
    monthSchedule: {
      month: '2026-12',
      summary: '12월 운영일정 — 4~5일 주간·야간 / 6~18일 주간만 / 19일부터 주간·야간 (12월 17일 공지로 야간 재개)',
      ranges: [
        { from: '2026-12-04', to: '2026-12-05', day: true, night: true },
        { from: '2026-12-06', to: '2026-12-10', day: true, night: false },
        { from: '2026-12-11', to: '2026-12-18', day: true, night: false, dawn: false },
        { from: '2026-12-19', to: '2026-12-31', day: true, night: true, dawn: false },
      ],
    },
    // 공식 홈페이지 '슬로프안내' 표에서 옮김(사용자 휴대폰 캡처, 2026-11-26). 19면 이름·난이도의 정본이다 —
    // 수집기(collect_slopes.py `WELLI_SLOPES`)가 같은 이름으로 상태를 넣고, 난이도는 여기 값을 채운다.
    // (공홈 '슬로프 오픈현황' 표는 A1·C2 난이도 표기가 달라서 상태만 받고 난이도는 이 목록을 쓴다)
    slopeCatalog: [
      { name: 'A1 펀파크', level: '최상급' },
      { name: 'A2 비기너파크', level: '초급' },
      { name: 'A3 펀슬로프', level: '초급' },
      { name: 'B1', level: '중급' },
      { name: 'B2', level: '중급' },
      { name: 'C1', level: '최상급' },
      { name: 'C2', level: '최상급' },
      { name: 'C3', level: '최상급' },
      { name: 'C4', level: '상급' },
      { name: 'C5', level: '상급' },
      { name: 'D1', level: '초급' },
      { name: 'D2 하프파이프', level: '최상급' },
      { name: 'D3', level: '상급' },
      { name: 'D+', level: '초급' },
      { name: 'E1', level: '최상급' },
      { name: 'E2', level: '상급' },
      { name: 'E3', level: '최상급' },
      { name: 'S1', level: '중급' },
      { name: 'S2', level: '초급' },
    ],
    note: 'HLS(Wowza), CORS * (2026-11-24 확인). 공홈 실시간 HD웹캠 6대의 주소(cam02~cam07)를 그대로 쓴다 — 공식 CAM4「정상광장」이 cam05다(2026-12-01 공홈에서 1080p로 재생되는 것을 확인). cam01은 목록에 없음.',
    cams: [
      { id: 'wellihilli-d1',     name: 'D1',        type: 'hls', status: 'active', url: 'https://live.wellihillipark.com/wellihillipark/_definst_/cam02.stream/playlist.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'wellihilli-base',   name: '베이스 광장', type: 'hls', status: 'active', url: 'https://live.wellihillipark.com/wellihillipark/_definst_/cam03.stream/playlist.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'wellihilli-b2',     name: 'B2',        type: 'hls', status: 'active', url: 'https://live.wellihillipark.com/wellihillipark/_definst_/cam04.stream/playlist.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      // 11월에는 404였고(investigate), 12/1 공홈에서 정상 재생 → active로 바꿨다(2026-12-01 사용자 요청).
      { id: 'wellihilli-top',    name: '정상광장',   type: 'hls', status: 'active', url: 'https://live.wellihillipark.com/wellihillipark/_definst_/cam05.stream/playlist.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'wellihilli-dplus',  name: 'D+',        type: 'hls', status: 'active', url: 'https://live.wellihillipark.com/wellihillipark/_definst_/cam06.stream/playlist.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'wellihilli-water',  name: '워터 플라넷', type: 'hls', status: 'active', url: 'https://live.wellihillipark.com/wellihillipark/_definst_/cam07.stream/playlist.m3u8', playLimitSec: PLAY_LIMIT_SEC },
    ],
  },

  // ───────────────────────── 알펜시아 ─────────────────────────
  {
    id: 'alpensia',
    name: '알펜시아',
    region: '강원 평창',
    helmetPolicy: { level: 'optional' },
    officialPage: 'https://www.alpensia.com/',
    seasonPass: 'X6+',
    coord: { lat: 37.6563, lon: 128.6733 }, // 평창 대관령면 알펜시아 스키하우스 기준(2026-12-08 카카오 지도 '솔봉로 325')
    symbol: 'symbols/alpensia.png',
    emergency: [{ label: '패트롤 상황실', tels: ['033-339-0305'] }],
    navi: 'https://ss-people0.github.io/ski-navi-preview/alpensia/',
    // 공식 공지 10734(2026-11-27) "26/27 동계시즌 스키장 운영 일정 안내": 스키장 2026.11.28(토)~2027.3.7(일).
    // 인스타그램(@alpensia_official)도 같은 날 "드디어 내일 개장" 공지. 시각은 어디에도 없음.
    // 개장일(11/28)이 지나 upcoming에서 뺐다(2026-11-30 사용자 요청: 지난 개장일 공지는 삭제).
    // 2026-11-28 개장. 인스타그램(@alpensia_official) 11/27 게시물도 "11월 28일 개장", 다음은 브라보 슬로프(날짜 미정).
    // 운영시간: 공식 '종합이용요금' 페이지(2026-11-29 확인)의 26/27 시즌 기준.
    // 주간 09:00~17:00(오픈일~12/18, 2/14~3/7), 정설 17:00~18:30, 야간 18:30~21:30(12/19~2/13만 운영).
    hours: [
      { label: '주간', value: '09:00~17:00' },
      { label: '정설', value: '17:00~18:30' },
      { label: '야간', value: '18:30~21:30', from: '2026-12-19', offNote: '12월 19일부터', note: '12/19~2/13' },
    ],
    // 야간 운영 기간은 공식 종합이용요금 기준 2026-12-19~2027-02-13. 그 밖의 날은 주간만 운영한다.
    // 2026-12-07 저녁 공식 공지 10762 「26/27 동계시즌 스키장 임시 휴장 안내」(이미지 공지, 17:08 작성):
    //   최근 우천·기상으로 슬로프 정비와 안전한 이용 환경 조성을 위해 12월 8일(화)~12월 11일(금) 스키장 임시 휴장.
    //   재개 일정은 기상 상황·슬로프 상태에 따라 변동. 문의 033-339-0318.
    // 11월 29일부터 걸어 둔 '브라보 개장 전까지 리프트·장비 50% 할인'은 2026-12-08 사용자 요청("알펜시아 브라보 개장전 할인은 없애자")으로 지웠다.
    // 12/8~11 휴장은 날짜로 끝나는 promo가 맡는다.
    // 2026-12-10 10:09 공식 공지 10772 「26/27 동계시즌 스키장 재개장 및 눈썰매장 정상 운영 안내」(이미지 공지):
    //   스키장 재개장 2026년 12월 12일(토), 슬라이딩 파크(눈썰매장)는 정상 운영 중. 문의 033-339-0318.
    //   → 재개장일은 upcoming이 맡고(당일·개방되면 저절로 빠진다), 휴장 박스는 12/11까지 그대로 둔다.
    // 2026-12-08 사용자 요청("알펜 알파슬로프 개방중 다음은 브라보 이건 없애야될꺼같은데")으로 season 줄을 지웠다.
    // 지금 어느 슬로프가 열려 있는지는 아래 공식 현황(slopes.json)의 칩이 보여 주고, 브라보 개장 공지가 오면 그때 다시 적는다.
    // (용평·지산처럼 season을 아예 두지 않는 구조다 — 있으면 상세 카드에 한 줄로 붙고, 없으면 그 줄이 나오지 않는다.)
    promo: { text: '우천·기상으로 12월 8일(화)~11일(금) 스키장 임시 휴장 · 재개는 기상에 따라 변동', untilDate: '2026-12-11' },
    upcoming: [{ name: '스키장', date: '2026-12-12' }], // 공지 10772(2026-12-10) 재개장
    note: '방송이 새로 시작되면 videoId가 바뀔 수 있다. 채널: UCrmFQpznvkrLQSjJG1wGdGg',
    cams: [
      // 2026-12-14 교체: kE62d_yM-t8 방송 종료되어 새 라이브 mNElgJ0XYTU로 교체.
      // 이전 이력: IBGo-_Y3-g4 종료 → 2026-11-24 11:11 UTC 시작한 hU6FtSnVEyw → 2026-12-03 kE62d_yM-t8 → 2026-12-14 종료·mNElgJ0XYTU.
      { id: 'alpensia-live', name: '알펜시아 실시간', type: 'youtube', status: 'active', videoId: 'mNElgJ0XYTU' },
    ],
  },

  // ───────────────────────── 엘리시안강촌 ─────────────────────────
  {
    id: 'gangchon',
    name: '엘리시안강촌',
    region: '강원 춘천',
    helmetPolicy: { level: 'required' },
    officialPage: 'https://www.elysian.co.kr/about-gangchon/ski', // 루트는 강촌·제주 선택 인트로라 강촌 스키 메인을 쓴다
    seasonPass: 'X6+',
    coord: { lat: 37.82055, lon: 127.58929 }, // 춘천 남산면 엘리시안강촌 스키장 기준(2026-12-08 카카오 지도 '북한강변길 688')
    symbol: 'symbols/gangchon.png',
    emergency: [{ label: '패트롤', tels: ['033-260-2000'] }],
    // 26/27 시즌은 당초 12/4 개장 예정이던 것을 6일 앞당겨 11/28에 조기 개장했다.
    // 개장 초기에는 팬더·래빗·제브라 하단 3면만 09:00~17:00에 운영한다(공식 개장 안내, 2026-11-26 보도자료·공식 슬로프 오픈 현황).
    // 개장일(11/28)이 지나 화면에서 뺐다(2026-11-30 사용자 요청: 지난 개장일 공지는 삭제).
    // 2026-12-04 사용자 지시: 제브라는 하단만 개방된 상태라, 칩은 '✓ 제브라' 그대로 두고 이 문구로 알린다.
    // 2026-12-11 공식 슬로프 현황: 팬더·래빗 OPEN, 호스/제브라 CLOSE → 제브라 문구를 뺐다(12/4 지시의 '제브라 하단만'은 그사이 닫힘).
    // 2026-12-14 공식 공지(「26/27 동계시즌 슬로프 운영 변경 안내」, 12/14~별도 공지 시까지): 슬로프 품질 유지·안전을 위해
    // 래빗(A리프트)만 운영하고 팬더는 닫았다. 공식 API도 팬더 CLOSE를 주는데 '한 번 열리면 유지'(stick_open)가 12/13의
    // OPEN을 붙잡아 화면이 2면 개방으로 남았다 → 수집기 SUSPENDED_SLOPES에 gangchon 팬더를 넣어 ✕ 임시중단으로 보여 준다.
    // 팬더가 다시 OPEN으로 잡히면 칩은 저절로 개방으로 돌아오고, 이 한 줄만 손보면 된다.
    // 2026-12-19(토) 공식 슬로프 오픈 현황 API: 팬더·래빗 주간 OPEN — 팬더는 12/14~18 CLOSE, 12/19~20 OPEN(주말만 개방).
    // → 평일은 래빗만, 주말(토·일)은 팬더·래빗으로 안내한다. 수집기 SUSPENDED_SLOPES에 gangchon 팬더가 남아 있어
    //   평일에 공식 표가 CLOSE로 돌아오면 다시 ✕ 임시중단으로 보이고, OPEN인 날은 저절로 개방 칩이 된다.
    season: '주말(토·일) 팬더·래빗 운영 · 평일은 래빗만',
    // 11/29부터 드래곤 슬로프 개장 전까지 리프트·장비 대여 50% 할인(공식 보도자료 2026-11-26).
    // 드래곤이 공식 현황에서 개방으로 잡히면 이 줄은 화면에서 저절로 빠진다.
    promo: { text: '11월 29일~드래곤 슬로프 개장 전까지 리프트·장비 대여 50% 할인', untilSlope: '드래곤' },
    // 공식 슬로프 오픈 현황 표(09:00~17:00 / 정설 17:00~18:30 / 야간 18:30~22:00)와 개장 공지의 '09:00~17:00'을 옮김.
    // 개장 초기에는 야간을 운영하지 않아 미운영으로 둔다(야간 운영 공지가 오면 off를 뺀다).
    // 표에는 심야(22:00~00:00)·새벽(00:00~03:00) 칸도 있지만 공지된 시간이 없어 넣지 않는다.
    hours: [
      { label: '주간', value: '09:00~17:00' },
      { label: '정설', value: '17:00~18:30' },
      { label: '야간', value: '18:30~22:00', off: true, note: '개장 초기' },
    ],
    // 공식 슬로프 현황 API(api.elysian.co.kr …slope-list)가 26/27 값을 비워 둔 날(data: [])에는
    // 위 개장 공지에 적힌 3면만 개방으로 보여 준다(비발디파크와 같은 방식). 공지의 '제브라 하단'은
    // 카탈로그가 '제브라' 한 면이라 그 이름으로 적는다. 공식 API에 값이 들어오면 자동으로 그쪽을 쓴다.
    noticeOpen: { from: '2026-11-28', slopes: ['팬더', '래빗', '제브라'] },
    // 공식 스키장 소개 > 슬로프 맵의 난이도 필터(초급/중급/최상급)에서 옮김(2026-11-26). "전체 10면, 초·중급 8면"과 일치.
    // 26/27 슬로프 현황 API가 값을 비워 두므로, 값이 들어오기 전까지 이 목록으로 '3 / 10개 개방'을 보여준다.
    slopeCatalog: [
      { name: '래빗', level: '초급' },
      { name: '팬더', level: '초급' },
      { name: '드래곤', level: '중급' },
      { name: '퓨마', level: '중급' },
      { name: '호스', level: '중급' },
      { name: '디어', level: '중급' },
      { name: '페가수스', level: '중급' },
      { name: '제브라', level: '중급' },
      { name: '재규어', level: '최상급' },
      { name: '래퍼드', level: '최상급' },
    ],
    note: 'HLS에 공식이 발급한 서명 토큰이 필요. 토큰은 공식 페이지와 open-ski-data에 공개돼 있고 2027-10-30까지 유효하다(2026-11-24 확인). 만료/교체되면 재생이 끊기니 GANGCHON_TOKEN을 갱신한다.',
    cams: [
      { id: 'gangchon-webcam01', name: '챌린지하우스 광장', type: 'hls', status: 'active', url: `https://webcam01.elysian.co.kr/main.stream/playlist.m3u8?token=${GANGCHON_TOKEN}`, playLimitSec: PLAY_LIMIT_SEC },
      { id: 'gangchon-webcam02', name: '페가수스 슬로프', type: 'hls', status: 'active', url: `https://webcam02.elysian.co.kr/main.stream/playlist.m3u8?token=${GANGCHON_TOKEN}`, playLimitSec: PLAY_LIMIT_SEC },
      { id: 'gangchon-webcam03', name: '디어 슬로프', type: 'hls', status: 'active', url: `https://webcam03.elysian.co.kr/main.stream/playlist.m3u8?token=${GANGCHON_TOKEN}`, playLimitSec: PLAY_LIMIT_SEC },
      { id: 'gangchon-webcam04', name: '래빗 슬로프', type: 'hls', status: 'active', url: `https://webcam04.elysian.co.kr/main.stream/playlist.m3u8?token=${GANGCHON_TOKEN}`, playLimitSec: PLAY_LIMIT_SEC },
      { id: 'gangchon-webcam05', name: '드래곤 슬로프', type: 'hls', status: 'active', url: `https://webcam05.elysian.co.kr/main.stream/playlist.m3u8?token=${GANGCHON_TOKEN}`, playLimitSec: PLAY_LIMIT_SEC },
      { id: 'gangchon-webcam06', name: '알프하우스 광장', type: 'hls', status: 'active', url: `https://webcam06.elysian.co.kr/main.stream/playlist.m3u8?token=${GANGCHON_TOKEN}`, playLimitSec: PLAY_LIMIT_SEC },
    ],
  },

  // ───────────────────────── 비발디파크 ─────────────────────────
  // 2026-11-27 추가. 라이브 캠 주소는 아직 없어서 캠 자리에 준비 중 안내를 띄운다.
  {
    id: 'vivaldi',
    name: '비발디파크',
    region: '강원 홍천',
    helmetPolicy: { level: 'required' },
    officialPage: 'https://www.sonohotelsresorts.com/skiboard',
    coord: { lat: 37.64486, lon: 127.68287 }, // 홍천 서면 팔봉리
    symbol: 'symbols/vivaldi.png',
    // 공식 스키&보드 이용안내(2026-11-27 확인, 2026-12-18 재확인): 운영기간 2026.11.27~2027.3.1, 정설 매일 17:30~19:00,
    //   심야스키는 매주 월요일 23:00~화요일 03:00 미운영(2027-02-08은 정상 운영).
    // 2026-12-18 17:39 공홈 공지 228699 「스키장 & 스노위랜드 운영 안내」: 야간스키 12/21(월)~, 심야스키 12/23(수)~ 시작.
    //   그전에는 시작일 안내가 '미운영 · 12월 21일부터 / 12월 23일부터'로 보이고, 시작일이 지나면 저절로 켜진다.
    hours: [
      { label: '주간', value: '09:00~17:30' },
      { label: '정설', value: '17:30~19:00' },
      { label: '야간', value: '19:00~23:00', from: '2026-12-21', offNote: '12월 21일부터' },
      { label: '심야', value: '23:00~03:00', from: '2026-12-23', offNote: '12월 23일부터', note: '월요일 제외' },
    ],
    // 개장일(11/27)이 지나 화면에서 뺐다(2026-11-30 사용자 요청: 지난 개장일 공지는 삭제). 시즌 종료일만 남긴다.
    // 2026-12-02: 재즈가 기상 상황으로 임시 중단돼 '발라드·재즈부터 개방' 문구는 더 이상 맞지 않아 뺐다(수집값이 슬로프별로 보여 준다).
    season: '3월 1일까지 운영',
    // 2026-12-18 17:39 공홈 공지 228699 「스키장 & 스노위랜드 운영 안내」(본문 이미지: work/check-2026-12-18/raw-pm20/vivaldi-228699-body.webp):
    //   스키장 — 12/19(토) 스키학교 오픈 / 12/21(월)~ 야간스키(09:00~23:00) / 12/22(화)~ 테크노 슬로프 오픈(회원 55%·일반 40%) /
    //   12/23(수)~ 블루스 슬로프 오픈·심야스키(정상가, 09:00~익일 03:00) / 12/24(목)~ 재즈 슬로프 오픈. ※ 슬로프 추가 오픈 시 별도 공지.
    //   스노위랜드 — 12/22(화)~ 재오픈(어트랙션 4종: 미니·키즈·뉴키즈·레이싱) / 12/24(목)~ 야간 운영(09:00~20:00, 매주 금·토·공휴일 전날).
    //   이름은 공식 슬로프 현황 표기(테크노Ⅰ·테크노Ⅱ·블루스·재즈)와 글자까지 맞춘다 — 그래야 칩에 '◷ 개방 예정'이 붙는다.
    upcoming: [
      { name: '테크노Ⅰ', date: '2026-12-22' },
      { name: '테크노Ⅱ', date: '2026-12-22' },
      { name: '블루스', date: '2026-12-23' },
      { name: '재즈', date: '2026-12-24' },
    ],
    // 공홈 공지 227699(12/1 게시, 적용 12.02~): 기상 상황으로 재즈 슬로프 임시 중단 → 2026-12-04 사용자 요청으로 빨간 '✕ 임시중단' 표시.
    // 2026-12-18 공지 228699가 재즈를 12/24 오픈 예정으로 밝혀, 임시중단 목록에서 빼고 upcoming으로 옮겼다(칩은 '◷ 개방 예정').
    // 2026-12-07 저녁: 공홈 공지 227699 「비발디파크 스키장·스노위랜드 임시 운영 중단 안내」가 이날 16:39에 고쳐 올라왔다.
    //   적용일자 2026.12.08(화)~추후 안내 시까지 / 스키장·스노위랜드 미운영 / 운영재개 추후 별도 안내.
    //   (낮에는 사용자가 공유한 스키어스 아카데미(@skius_academy) 게시물로 먼저 알았고, 저녁에 공식 공지로 확인됐다.)
    // 그래서 12/2부터 걸려 있던 55%·40% 할인 안내는 지우고, 무주(12/6 임시휴장)와 같은 방식으로 사유 한 줄만 둔다.
    // 2026-12-12 확인: 같은 공지(227699, 등록일 표기는 2026.12.01 그대로)의 본문 이미지가 12월 15일(화) 재개장 안내로 교체돼 있었다.
    //   운영 일자 12월 15일(화)~ / 운영 시간 09:00~23:00(정설 17:30~19:00) / 운영 슬로프 발라드(1면) /
    //   비고 12월 18일(금)부터 스노위랜드 운영 예정, 기상·슬로프 상황에 따라 변동 가능.
    //   캡처: browser/vivaldi-notice-227699-body-2026-12-12-123746.png.
    // 2026-12-13 15:07 재확인: 같은 공지 이미지가 또 고쳐져 **운영 시간 09:00~17:30**(야간 없음) / **비고 '스노위랜드·스키학교 운영 일정 추후 공지'**
    //   (12/18 스노위랜드 문구 사라짐). 재개 첫날은 주간만 연다는 뜻이라 문구를 그 값으로 바꾼다.
    //   캡처: work/check-2026-12-13/pm15/vivaldi-227699-body-1213.png.
    // 재개일 전날(12/14)까지 이 줄을 보이고, 12/15 0시부터는 저절로 빠져 그날부터 공식 현황(slopes.json)의 개방 칩이 상태를 보여 준다.
    // (재개가 미뤄지면 그날 확인에서 사유 줄을 다시 적는다.) 공지의 운영 슬로프가 발라드 1면뿐이라 재즈 임시중단은 그대로 둔다.
    //   → 2026-12-18 공지 228699가 재즈 12/24 오픈을 밝혀 위 upcoming으로 옮겼다.
    // 2026-12-17 14:50 공지 228600 「스키장 슬로프 보강 제설 안내」는 12/18 17:39 새 공지 228699(스키장 & 스노위랜드 운영 안내)로 대체됐다
    //   (228600은 공지 목록에서 빠졌다). 228699의 일정을 한 줄로 요약해 12/18 공지일부터 12/24(재즈 오픈일)까지 보여 주고,
    //   다음 날 0시부터 저절로 뺀다. 슬로프 칩은 upcoming, 야간·심야 시작일은 hours가 맡는다.
    //   캡처: work/check-2026-12-18/raw-pm20/vivaldi-228699-body.webp
    promo: {
      text: '12월 19일(토) 스키학교 오픈 · 12월 21일(월)부터 야간스키 · 12월 22일(화) 테크노 슬로프 오픈·스노위랜드 재오픈 · 12월 23일(수) 블루스 슬로프 오픈·심야스키 · 12월 24일(목) 재즈 슬로프 오픈',
      fromDate: '2026-12-18',
      untilDate: '2026-12-24',
    },
    // 사용자 요청(2026-12-01): "비발디 cctv 안돼도 버튼 죽이지 말고 살려놓고 cctv상단에 작게 공지만 띄워주면 될꺼같음".
    // 캠 버튼은 전부 그대로 누를 수 있게 두고, 목록 위에 이 한 줄만 조용히 띄운다.
    camsNotice: '공홈 웹캠 연동 특성상 아이폰 등 모바일 환경에서는 재생이 안 될 수 있어요.',
    // 공식 '스키&보드 소개 > 슬로프 안내' 표에서 옮김(2026-11-27 확인). 난이도는 공식 표기 그대로.
    // 블루스는 공식 표기가 '초심'이라 그대로 두고, 락은 24/25 시즌부터 미운영이라 이름에 붙여 둔다.
    slopeCatalog: [
      { name: '블루스', level: '초심' },
      { name: '발라드', level: '초급' },
      { name: '재즈', level: '중급' },
      { name: '레게', level: '중상급' },
      { name: '클래식', level: '중상급' },
      { name: '펑키', level: '중상급' },
      { name: '테크노Ⅰ', level: '중상급' },
      { name: '테크노Ⅱ', level: '상급' },
      { name: '힙합Ⅰ', level: '중상급' },
      { name: '힙합Ⅱ', level: '중상급' },
      { name: '락(미운영)', level: '최상급' },
    ],
    // 패트롤: 슬로프 안내판·현수막의 '부상자 발생 제보 전화 033-439-8484'.
    // 리프트권 안내 후기(2023.02), 렌탈샵 후기(2025.02), 사고 후기 현수막 사진(2026.02)에서 같은 번호 확인.
    emergency: [
      { label: '패트롤', tels: ['033-439-8484'] },
      { label: '리조트 대표', tels: ['1588-4888'] },
    ],
    note: '공식 온라인캠 16대 중 클래식은 레게와 같은 카메라(채널·시리얼 동일)라 15개만 보여 준다. hls가 아니라 소노 WESP SDK로 WebSocket 영상을 그리며, 10분 라이브 뒤 멈춘다(2026-12-18, 이전엔 30초 미리보기). 2026-12-10 이후 SDK는 영상을 JPEG 이미지로 보낸다.',
    // 공식 카메라 목록 API(mice.sonohotelsresorts.com front.main.getCamListDataAjax)의 chn·remark를 그대로 썼다.
    // 한 카메라를 여러 각도로 쓰는 곳(블루스·재즈 상단 등)은 시리얼이 달라 따로 재생된다.
    cams: [
      { id: 'vivaldi-skiworld', group: '슬로프', name: '슬로프 전경(Ski World)', type: 'vivaldi', status: 'active', channel: 8, serial: 'TW0014A15451', playLimitSec: VIVALDI_PLAY_LIMIT_SEC },
      { id: 'vivaldi-ballad-top', group: '슬로프', name: '발라드 상단', type: 'vivaldi', status: 'active', channel: 11, serial: 'TD0314A17496', playLimitSec: VIVALDI_PLAY_LIMIT_SEC },
      { id: 'vivaldi-ballad-bottom', group: '슬로프', name: '발라드 하단', type: 'vivaldi', status: 'active', channel: 2, serial: 'TW0014A15451', playLimitSec: VIVALDI_PLAY_LIMIT_SEC },
      { id: 'vivaldi-jazz-top', group: '슬로프', name: '재즈 상단', type: 'vivaldi', status: 'active', channel: 4, serial: 'XU0121A37907', playLimitSec: VIVALDI_PLAY_LIMIT_SEC },
      { id: 'vivaldi-jazz-bottom', group: '슬로프', name: '재즈 하단', type: 'vivaldi', status: 'active', channel: 1, serial: 'TW0014A15451', playLimitSec: VIVALDI_PLAY_LIMIT_SEC },
      { id: 'vivaldi-techno-top', group: '슬로프', name: '테크노 상단', type: 'vivaldi', status: 'active', channel: 2, serial: 'XU0121A37904', playLimitSec: VIVALDI_PLAY_LIMIT_SEC },
      { id: 'vivaldi-techno-bottom', group: '슬로프', name: '테크노 하단', type: 'vivaldi', status: 'active', channel: 5, serial: 'XU0121A37904', playLimitSec: VIVALDI_PLAY_LIMIT_SEC },
      { id: 'vivaldi-blues', group: '슬로프', name: '블루스', type: 'vivaldi', status: 'active', channel: 4, serial: 'TW0014A15451', playLimitSec: VIVALDI_PLAY_LIMIT_SEC },
      { id: 'vivaldi-reggae', group: '슬로프', name: '레게', type: 'vivaldi', status: 'active', channel: 10, serial: 'TD0314A17496', playLimitSec: VIVALDI_PLAY_LIMIT_SEC },
      { id: 'vivaldi-funky-top', group: '슬로프', name: '펑키 상단', type: 'vivaldi', status: 'active', channel: 5, serial: 'TW0014A15451', playLimitSec: VIVALDI_PLAY_LIMIT_SEC },
      { id: 'vivaldi-funky-bottom', group: '슬로프', name: '펑키 하단', type: 'vivaldi', status: 'active', channel: 8, serial: 'XU0121A37904', playLimitSec: VIVALDI_PLAY_LIMIT_SEC },
      { id: 'vivaldi-hiphop', group: '슬로프', name: '힙합', type: 'vivaldi', status: 'active', channel: 6, serial: 'TW0014A15451', playLimitSec: VIVALDI_PLAY_LIMIT_SEC },
      { id: 'vivaldi-summit', group: '정상', name: '스키월드 정상', type: 'vivaldi', status: 'active', channel: 9, serial: 'TW0014A15451', playLimitSec: VIVALDI_PLAY_LIMIT_SEC },
      { id: 'vivaldi-snowyland1', group: '스노위랜드', name: '스노위랜드 1', type: 'vivaldi', status: 'active', channel: 16, serial: 'TD0314A17496', playLimitSec: VIVALDI_PLAY_LIMIT_SEC },
      { id: 'vivaldi-snowyland2', group: '스노위랜드', name: '스노위랜드 2', type: 'vivaldi', status: 'active', channel: 12, serial: 'TD0314A17496', playLimitSec: VIVALDI_PLAY_LIMIT_SEC },
    ],
  },

  // ───────────────────────── 무주덕유산리조트 ─────────────────────────
  {
    id: 'muju',
    name: '무주 덕유산',
    region: '전북 무주',
    helmetPolicy: { level: 'required' },
    officialPage: 'https://www.mdysresort.com/',
    coord: { lat: 35.88928, lon: 127.74351 }, // 무주 설천면 심곡리
    symbol: 'symbols/muju.png',
    // 공식 홈페이지 공지(2026-11-25 17:30): 11/27(금) 09:00 오픈, 오픈 슬로프 '설천 스피츠 하단', 09:00~22:00.
    // 정설 16:00~18:00, 주간 09:00~16:00 / 야간 18:00~22:00.
    // 공식 '슬로프 오픈일정' popup(convert_main_slope_221207.asp)의 시간표가 주간 09:00~16:00·야간 18:00~22:00,
    // 요금안내(m.mdysresort.com/price/price_01.asp)가 '정설시간(16:00~18:00)'으로 밝힌다(2026-11-27 확인).
    // 새벽 07:00~09:00·자정 22:00~24:00은 시즌별 운영이라 넣지 않는다.
    // 개장 안내(11/27~12/10): 일~목 09:00~16:00, 금·토 09:00~22:00 → 야간은 지금 금·토에 운영 중이다.
    hours: [
      { label: '주간', value: '09:00~16:00' },
      { label: '정설', value: '16:00~18:00' },
      // 공식 공지 1890 "야간 휴장 안내"(2026-12-03): 기상 악화로 12/4(금)~12/5(토) 야간 휴장, 주간(09:00~16:00)만 운영(슬로프 스피츠 하단·커넥션).
      // 12/5 야간이 끝난 2026-12-05 밤에 휴장 문구를 지우고 '개장 초기(12/10까지) 금·토 운영'만 남겼다.
      // 개장 초기(12/10까지) 금·토 운영 안내는 기간이 지나 지웠다(2026-12-11). 휴장 중이라 시간표는 미운영으로 내려간다.
      { label: '야간', value: '18:00~22:00' },
    ],
    // 공식 공지 "스키장 휴장 안내"(2026-12-06, 홈 공지사항 최상단·홈 현장소식 07:10):
    // "기상 악화로 인하여 부득이하게 스키장 운영을 임시 중지합니다. 기간: 12월 6일 ~ 별도공지시까지".
    // 그날 공식 오픈슬로프 현황도 25면 전부 주·야간 CLOSE라 운영시간은 자동으로 '미운영'이 된다.
    // 재개 공지가 나오면 이 줄을 지운다(공지에 끝 날짜가 없어 untilDate 없이 둔다).
    promo: { text: '기상 악화로 12월 6일(일)부터 스키장 임시휴장 · 재개 일정은 별도 공지' },
    // 개장일(11/27)이 지나 화면에서 뺐다(2026-11-30 사용자 요청: 지난 개장일 공지는 삭제).
    season: '이번 시즌 25면 · 안단테 19년 만에 재개장',
    // 공식 '오픈슬로프 현황' popup(convert_main_slope_221207.asp)의 코스 목록에서 옮김(2026-11-27 확인).
    // 수집기(collect_slopes.py muju)와 이름·난이도를 똑같이 맞춰 두어야 칩이 한 슬로프로 묶인다
    // (상단·하단은 띄어 쓰고, 이번 시즌 새로 여는 '안단테' 포함 25면).
    slopeCatalog: [
      { name: '이스턴 하단', level: '초급' },
      { name: '서역기행 상단', level: '초급' },
      { name: '서역기행 하단', level: '초급' },
      { name: '스피츠 하단', level: '초급' },
      { name: '스키학교 강습장', level: '초급' },
      { name: '이스턴 상단', level: '중급' },
      { name: '웨스턴', level: '중급' },
      { name: '실크로드 상단', level: '중급' },
      { name: '실크로드 하단', level: '중급' },
      { name: '루키힐', level: '중급' },
      { name: '터보', level: '중급' },
      { name: '커넥션', level: '중급' },
      { name: '미뉴에트', level: '상급' },
      { name: '프리웨이', level: '상급' },
      { name: '야마가', level: '상급' },
      { name: '파노라마', level: '상급' },
      { name: '레이더스 하단', level: '상급' },
      { name: '왈츠', level: '상급' },
      { name: '알레그로', level: '상급' },
      { name: '썬다운', level: '상급' },
      { name: '레이더스 상단', level: '최상급' },
      { name: '폴카', level: '최상급' },
      { name: '카덴자', level: '최상급' },
      { name: '안단테', level: '최상급' },
      { name: '모차르트', level: '최상급' },
    ],
    // 공식 '슬로프119' 페이지(현재): 안내 패트롤 7331 / 의무실 7330, 부상자 제보전화 063-320-7333.
    // 7332(만선본부)는 2003년 '주요 전화번호 안내'에만 있어 현재 확인되지 않아 넣지 않았다.
    emergency: [
      { label: '패트롤', tels: ['063-320-7331'] },
      { label: '패트롤 제보', tels: ['063-320-7333'] },
      { label: '의무실', tels: ['063-320-7330'] },
      { label: '리조트 대표', tels: ['063-322-9000'] },
    ],
    note: '원본이 http라 https에서 막혀 중계(Cloudflare Workers, relay/worker/)를 거친다. 주소에 붙는 9시간짜리 서명 토큰은 중계가 팝업 페이지에서 그때그때 뽑아 쓴다. 공식 팝업(30초)도 함께 열 수 있다.',
    // 공식 웹캠 페이지(webcam.asp)의 이름과 cam_num 그대로(2026-11-28 확인). 무주는 밤에도 화면이 밝게 나온다.
    cams: [
      { id: 'muju-cam01', name: '만선하우스', type: 'hls', status: 'active', url: `${MUJU_RELAY}?cam=01&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC, popupUrl: 'http://www.mdysresort.com/guide/webcam_popup_jh.asp?cam_num=01' },
      { id: 'muju-cam02', name: '만선봉 정상', type: 'hls', status: 'active', url: `${MUJU_RELAY}?cam=02&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC, popupUrl: 'http://www.mdysresort.com/guide/webcam_popup_jh.asp?cam_num=02' },
      { id: 'muju-cam03', name: '하이디 하우스', type: 'hls', status: 'active', url: `${MUJU_RELAY}?cam=03&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC, popupUrl: 'http://www.mdysresort.com/guide/webcam_popup_jh.asp?cam_num=03' },
      { id: 'muju-cam04', name: '서역기행·썬다운', type: 'hls', status: 'active', url: `${MUJU_RELAY}?cam=04&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC, popupUrl: 'http://www.mdysresort.com/guide/webcam_popup_jh.asp?cam_num=04' },
      { id: 'muju-cam05', name: '설천하우스', type: 'hls', status: 'active', url: `${MUJU_RELAY}?cam=05&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC, popupUrl: 'http://www.mdysresort.com/guide/webcam_popup_jh.asp?cam_num=05' },
      { id: 'muju-cam06', name: '설천상단슬로프', type: 'hls', status: 'active', url: `${MUJU_RELAY}?cam=06&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC, popupUrl: 'http://www.mdysresort.com/guide/webcam_popup_jh.asp?cam_num=06' },
      { id: 'muju-cam07', name: '설천봉 정상', type: 'hls', status: 'active', url: `${MUJU_RELAY}?cam=07&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC, popupUrl: 'http://www.mdysresort.com/guide/webcam_popup_jh.asp?cam_num=07' },
      { id: 'muju-cam08', name: '모차르트·미뉴에트', type: 'hls', status: 'active', url: `${MUJU_RELAY}?cam=08&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC, popupUrl: 'http://www.mdysresort.com/guide/webcam_popup_jh.asp?cam_num=08' },
      { id: 'muju-cam09', name: '폴카', type: 'hls', status: 'active', url: `${MUJU_RELAY}?cam=09&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC, popupUrl: 'http://www.mdysresort.com/guide/webcam_popup_jh.asp?cam_num=09' },
      { id: 'muju-cam10', name: '실크로드', type: 'hls', status: 'active', url: `${MUJU_RELAY}?cam=10&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC, popupUrl: 'http://www.mdysresort.com/guide/webcam_popup_jh.asp?cam_num=10' },
      { id: 'muju-cam11', name: '커넥션', type: 'hls', status: 'active', url: `${MUJU_RELAY}?cam=11&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC, popupUrl: 'http://www.mdysresort.com/guide/webcam_popup_jh.asp?cam_num=11' },
    ],
  },

  // ───────────────────────── 오투리조트 ─────────────────────────
  {
    id: 'o2',
    name: '오투',
    region: '강원 태백',
    helmetPolicy: { level: 'required' },
    officialPage: 'https://o2resort.com/',
    coord: { lat: 37.1776, lon: 128.94666 }, // 태백 서학로
    symbol: 'symbols/o2.png',
    // 공식 슬로프 오픈현황: 주간(오전) 09:00~13:00 / (오후) 12:30~16:30 / 야간 18:00~21:30.
    // 야간은 금·토·공휴일 전날만 운영한다(공식 스키 종합이용요금). 11/26 09:00 개장(드림1부터), 11/28 글로리2 추가.
    hours: [
      { label: '주간(오전)', value: '09:00~13:00' },
      { label: '주간(오후)', value: '12:30~16:30' },
      // 2026-12-08 공지 「2627시즌 야간개장 안내」: 12월 18일(금)부터 야간 운영, 종료일은 추후 공지.
      { label: '야간', value: '18:00~21:30', from: '2026-12-18', offNote: '12월 18일부터', note: '금·토·공휴일 전날만' },
    ],
    // 개장일(11/26)이 지나 화면에서 뺐다(2026-11-30 사용자 요청: 지난 개장일 공지는 삭제).
    season: '드림1부터 순차 개방 · 챌린지2·3 신설',
    // 공식 '슬로프 오픈현황' 페이지의 슬로프 제원 표에서 옮김(2026-11-27 확인).
    // 표에 함께 있는 하프파이프·눈썰매장·익스트림파크는 슬로프가 아니라 뺀다.
    slopeCatalog: [
      { name: '드림1', level: '초급' },
      { name: '드림2', level: '초급' },
      { name: '헤드', level: '중급' },
      { name: '해피', level: '중급' },
      { name: '글로리1', level: '상급' },
      { name: '글로리2', level: '상급' },
      { name: '글로리3', level: '상급' },
      { name: '패션1', level: '최상급' },
      { name: '패션2', level: '최상급' },
      { name: '첼린지1', level: '최상급' },
      { name: '첼린지2', level: '최상급' },
      { name: '첼린지3', level: '최상급' },
    ],
    emergency: [
      { label: '패트롤', tels: ['033-580-7420'] },
      { label: '의무실', tels: ['033-580-7412'] },
    ],
    note: '원본이 http:8080이라 중계(Cloudflare Workers, relay/worker/)를 거친다. 채널 이름은 SkiWatch(open-ski-data) 목록에서 옮겼다(2026-11-28).',
    // 공식 웹캠 페이지는 깨졌지만 플레이어 페이지(streamhls2.jsp?ch=0~7)는 살아 있다(2026-11-28 확인).
    // ch0~3 → cam0~3, ch4~7 → cam20~23처럼 번호가 이어지지 않아 중계가 페이지에서 실제 파일 이름을 확인해 준다.
    // 공식 웹캠 팝업(cam-01~12.htm)이 모두 404라 채널 이름은 공식 자료로 확인할 수 없어, SkiWatch(powder-nomad/SkiWatch)의 오투 채널 목록에서 옮겼다(2026-11-28).
    cams: [
      { id: 'o2-ch0', name: '스키하우스', type: 'hls', status: 'active', url: `${O2_RELAY}?ch=0&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC, popupUrl: 'http://118.46.149.144:8080/streaming/streamhls2.jsp?ch=0' },
      { id: 'o2-ch1', name: '드림1', type: 'hls', status: 'active', url: `${O2_RELAY}?ch=1&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC, popupUrl: 'http://118.46.149.144:8080/streaming/streamhls2.jsp?ch=1' },
      { id: 'o2-ch2', name: '버금마루', type: 'hls', status: 'active', url: `${O2_RELAY}?ch=2&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC, popupUrl: 'http://118.46.149.144:8080/streaming/streamhls2.jsp?ch=2' },
      { id: 'o2-ch3', name: '으뜸마루', type: 'hls', status: 'active', url: `${O2_RELAY}?ch=3&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC, popupUrl: 'http://118.46.149.144:8080/streaming/streamhls2.jsp?ch=3' },
      { id: 'o2-ch4', name: '글로리1', type: 'hls', status: 'active', url: `${O2_RELAY}?ch=4&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC, popupUrl: 'http://118.46.149.144:8080/streaming/streamhls2.jsp?ch=4' },
      { id: 'o2-ch5', name: '해피', type: 'hls', status: 'active', url: `${O2_RELAY}?ch=5&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC, popupUrl: 'http://118.46.149.144:8080/streaming/streamhls2.jsp?ch=5' },
      { id: 'o2-ch6', name: '드림2', type: 'hls', status: 'active', url: `${O2_RELAY}?ch=6&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC, popupUrl: 'http://118.46.149.144:8080/streaming/streamhls2.jsp?ch=6' },
      { id: 'o2-ch7', name: '글로리3', type: 'hls', status: 'active', url: `${O2_RELAY}?ch=7&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC, popupUrl: 'http://118.46.149.144:8080/streaming/streamhls2.jsp?ch=7' },
    ],
  },

  // ───────────────────────── 곤지암리조트 ─────────────────────────
  {
    id: 'konjiam',
    name: '곤지암',
    region: '경기 광주',
    helmetPolicy: { level: 'required' },
    officialPage: 'https://www.konjiamresort.co.kr/',
    coord: { lat: 37.33699, lon: 127.29214 }, // 광주 도척면
    symbol: 'symbols/konjiam.png',
    // 공식 공지(2026-11-19): 개장 일정은 제설·기상·안전 점검 후 공지 → 11-29 기준 날짜 미공지. 지금은 개장 전이라 야간·심야가 미운영이다.
    // 공식 스키장 안내: 개장일~12/27 08:00~24:00(정설 18:00~19:00), 12/28~ 주중 08:00·주말/공휴일 07:00에 열어 다음 날 01:00까지.
    // 개장하면 야간도 운영(정설 뒤 19:00~24:00) → 별도 off 없이 개장 여부로 켜지고, 심야는 공식 12/28부터 자동으로 켜진다.
    hours: [
      { label: '주간', value: '08:00~18:00' },
      { label: '정설', value: '18:00~19:00' },
      { label: '야간', value: '19:00~24:00' },
      { label: '심야', value: '24:00~01:00', from: '2026-12-28', offNote: '12/28부터' },
    ],
    preopen: true, // 개장일 미공지(12월 중, 2026-11-29) → 개장 전에는 주간·정설도 미운영. 개방 슬로프가 잡히면 저절로 켜진다.
    hoursNote: '26/27 공식 스키장 안내 기준 · 개장일~12/27은 자정까지, 12/28부터 새벽 1시까지',
    // 2026-12-09 공식 공지 「스키장 운영 준비 현황 안내」: 기온 상승·겨울 장마로 개장 준비가 지연, 개장일은 추후 홈페이지 공지.
    season: '12월 9일 공지 · 기상으로 개장 준비 지연, 개장일 추후 공지',
    // 공식 '슬로프/리프트' 표(이용자수준)에서 옮김(2026-11-27 확인). 표의 '초/중급'·'중/상급'은 초중급·중상급으로 쓴다.
    slopeCatalog: [
      { name: '그램', level: '초급' },
      { name: '익시오', level: '초중급' },
      { name: '씽큐1', level: '상급' },
      { name: '씽큐2', level: '중급' },
      { name: '홈봇 1/2', level: '중상급' },
      { name: '홈봇 3', level: '초중급' },
      { name: '홈봇 4', level: '중급' },
      { name: 'CNP 1', level: '초중급' },
      { name: 'CNP 2', level: '상급' },
    ],
    // 공식 '안내 동영상'(스키장 이용 에티켓): 충돌·부상 시 SOS 번호 031-8026-5678.
    // 공식 '고객문의': 의무실 031-8026-5766(스키하우스 1F).
    emergency: [
      { label: '패트롤(SOS)', tels: ['031-8026-5678'] },
      { label: '의무실', tels: ['031-8026-5766'] },
      { label: '리조트 대표', tels: ['1661-8787'] },
    ],
    note: '원본이 http라 https에서 막혀 중계(Cloudflare Workers, relay/worker/)를 거친다(하이원과 같은 방식). 공식 웹캠은 24시간 송출한다.',
    // 공식 웹캠 페이지(m.konjiamresort.co.kr/ski/skiLveCam.dev)의 이름과 cam 번호 그대로(2026-11-28 확인).
    cams: [
      { id: 'konjiam-cam01', name: '정상 휴게소', type: 'hls', status: 'active', url: `${KONJIAM_RELAY}?cam=cam01&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC },
      { id: 'konjiam-cam02', name: '정상부 슬로프', type: 'hls', status: 'active', url: `${KONJIAM_RELAY}?cam=cam02&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC },
      { id: 'konjiam-cam05', name: '중간 슬로프', type: 'hls', status: 'active', url: `${KONJIAM_RELAY}?cam=cam05&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC },
      { id: 'konjiam-cam03', name: '초중급 베이스', type: 'hls', status: 'active', url: `${KONJIAM_RELAY}?cam=cam03&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC },
      { id: 'konjiam-cam04', name: '중상급 베이스', type: 'hls', status: 'active', url: `${KONJIAM_RELAY}?cam=cam04&f=playlist.m3u8`, playLimitSec: RELAY_PLAY_LIMIT_SEC, liveMaxSec: RELAY_LIVE_MAX_SEC },
    ],
  },

  // ───────────────────────── 오크밸리 ─────────────────────────
  {
    id: 'oakvalley',
    name: '오크밸리',
    region: '강원 원주',
    helmetPolicy: { level: 'optional' },
    officialPage: 'https://oakvalley.co.kr/', // www는 301로 한 번 더 넘어간다
    coord: { lat: 37.40662, lon: 127.80949 }, // 원주 지정면 오크밸리 스키장 기준(2026-12-08 카카오 지도 '판대리 577-2')
    symbol: 'symbols/oakvalley.png',
    // 2026-12-14 정정: 공식 공지 「오크밸리 스키장·눈놀이동산 오픈 예정일 안내」(공지 id 3511327, 2026-12-14 12:44)가
    //  스키장 개장 목표를 **12월 24일(목)**(눈놀이동산 '쿠키런 스위트랜드'는 12/25)로 밝혔다 — 12/11 이데일리가 전한 12/17 개장·연기 검토를 대체한다.
    //  공지 원문: "온화한 날씨가 이어지는 가운데 … 기상 여건이 갖춰지는 대로 제설 작업을 진행해 가능한 한 빠르게 개장" · "※ 개장 일정은 기상 여건과 제설 상황에 따라 달라질 수 있습니다."
    //  공식 슬로프 API(api.oakvalley.co.kr/api/v1/skis/slopes) 설명에는 아직 "12/11 (금) 야간 개장 예정"이 남아 있어 API 값은 쓰지 않는다.
    //  개장일이 확정되지 않았으므로 주간·정설·야간 시작일을 모두 개장 목표일(12/24)로 맞춘다. 새 공지가 나오면 날짜만 고친다.
    // (활주 I·F·G + I-1 퍼니런파크·D 게이트, 리프트 2기 구성은 그대로.)
    upcoming: [{ name: '스키장', date: '2026-12-24' }],
    // 개장 목표일(12/24) 전에는 셋 다 미운영이고, 그날부터 저절로 켜진다(개장일 당일은 개장 전 판정으로 '미운영 · 12/24부터'가 남는다).
    hours: [
      { label: '주간', value: '09:00~17:00', from: '2026-12-24', offNote: '12/24부터' }, // 카드 칸에 한 줄로 들어가는 짧은 표기(전체 날짜는 season·오픈 예정 줄이 맡는다)
      { label: '정설', value: '17:00~18:30', from: '2026-12-24', offNote: '12/24부터' },
      { label: '야간', value: '18:30~22:00', from: '2026-12-24', offNote: '12/24부터' },
    ],
    season: '12월 24일(목) 개장 목표 · 기상·제설 상황에 따라 변경될 수 있음',
    // 공식 '슬로프 / 리프트' 표에서 옮김(2026-11-27 확인). 슬로프는 I·F·G 3면(+I-1 퍼니런파크는 파크라 뺀다).
    slopeCatalog: [
      { name: 'I', level: '초급' },
      { name: 'F', level: '중급' },
      { name: 'G', level: '중급' },
    ],
    emergency: [{ label: '리조트 대표', tels: ['033-730-3500'] }],
    // 2026-12-16 추가: KT CDN 공식 HTTPS HLS 5개. 원본이 CORS `*`라 중계 서버 없이 브라우저에서 바로 받는다(용평과 같은 라이브 형식).
    // 채널 이름은 오크밸리 공식 「실시간 웹캠/날씨」 페이지(oakvalley.co.kr/ski/introduction/realtime)가 영상에 붙인 이름 그대로다
    // (ch1 스노우파크 옥탑 · ch2 플라워 정상 · ch3 I · ch4 F · ch5 G).
    // 2026-12-16 확인: 5개 모두 타임스탬프가 불규칙해(PTS가 1ms 간격으로 겹침) hls.js는 Chrome에서 PIPELINE_ERROR_DECODE로
    //    첫 프레임부터 실패했다. 플레이어를 video.js(VHS)로 바꾼 뒤 Chrome에서도 5개 모두 정상 재생된다.
    //    iPhone Safari처럼 MSE(MediaSource)가 없는 곳은 video.js가 네이티브 HLS로 재생한다.
    note: 'KT CDN 직접 HLS 5개(중계 불필요, CORS `*`). video.js(VHS)로 재생. 2026-12-16.',
    cams: [
      { id: 'oakvalley-ch1', name: '스노우파크 옥탑', type: 'hls', status: 'active', url: 'https://cctv-oak9.ktcdn.co.kr/ch1.stream/playlist.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'oakvalley-ch2', name: '플라워 정상', type: 'hls', status: 'active', url: 'https://cctv-oak9.ktcdn.co.kr/ch2.stream/playlist.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'oakvalley-ch3', name: 'I 슬로프 전경', type: 'hls', status: 'active', url: 'https://cctv-oak9.ktcdn.co.kr/ch3.stream/playlist.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'oakvalley-ch4', name: 'F 슬로프 전경', type: 'hls', status: 'active', url: 'https://cctv-oak9.ktcdn.co.kr/ch4.stream/playlist.m3u8', playLimitSec: PLAY_LIMIT_SEC },
      { id: 'oakvalley-ch5', name: 'G 슬로프 전경', type: 'hls', status: 'active', url: 'https://cctv-oak9.ktcdn.co.kr/ch5.stream/playlist.m3u8', playLimitSec: PLAY_LIMIT_SEC },
    ],
  },

  // ───────────────────────── 에덴밸리 ─────────────────────────
  {
    id: 'edenvalley',
    name: '에덴밸리',
    region: '경남 양산',
    helmetPolicy: { level: 'optional' },
    officialPage: 'https://www.edenvalley.co.kr/main.asp', // 루트는 골프 사이트로 넘어가서 리조트 메인을 쓴다
    coord: { lat: 35.42795, lon: 128.98449 }, // 양산 원동면 어실로
    symbol: 'symbols/edenvalley.png',
    // 공식 공지 「2026-27 시즌 스키장 운영시간 변경에 따른 시즌권 1차 판매 연장 안내」(2026-12-01 14:26, idx 840)로
    // 운영시간이 10:00~22:00(정설 16:30~18:00)으로 바뀌었다 — 이전 값 '13:30~23:00(정설 17:30~19:00)'을 대체한다.
    // ⚠️ 이 공지의 본문은 이미지 한 장(golf.edenvalley.co.kr/images/2026-12-07.png)인데 '1차 판매 마감' 팝업이 덮인 채
    //    블러 처리돼 있어 본문 글자를 읽을 수 없다(2026-12-12 확인). 시각은 리조트 직영 스키스쿨 사이트(26/27 기준
    //    주간 10:00~16:30 · 정설 16:30~18:00 · 야간 18:00~22:00)와 이 공지를 옮긴 정리글들로 맞췄다.
    // 개장일이 아직 '12월 중순'이라 개장 전에는 주간·정설까지 미운영으로 내린다.
    hours: [
      { label: '주간', value: '10:00~16:30' },
      { label: '정설', value: '16:30~18:00' },
      { label: '야간', value: '18:00~22:00' },
    ],
    // 개장일이 '12월 중순'으로만 공지돼 날짜를 지어내지 않는다(2026-11-29). 개장 현황 수집이 되살아나 개방 슬로프가
    // 잡히면 저절로 풀리므로, 그때까지는 이 값으로 개장 전 표시를 유지한다.
    preopen: true,
    season: '12월 중순 개장 예정 · 베이직·쥬피터·우라누스 3면',
    // 공식 스키장 소개의 '슬로프 제원' 표에서 옮김(2026-11-27 확인). 새턴은 표에 '루지트랙으로 변경'이라 빼다.
    slopeCatalog: [
      { name: '베이직', level: '초급' },
      { name: '메인', level: '초급' },
      { name: '쥬피터', level: '중급' },
      { name: '우라누스', level: '중급' },
      { name: '머큐리', level: '상급' },
      { name: '비너스', level: '상급' },
    ],
    emergency: [
      { label: '종합안내', tels: ['055-379-8159', '055-379-8160'] },
      { label: '리조트 대표', tels: ['055-379-8000'] },
    ],
    cams: [],
  },
];
