// 슬로프 현황 JSON(public/data/slopes.json)을 읽어 카드에 보일 한 줄 배지로 만든다.
// 수집은 scripts/collect_slopes.py가 GitHub Actions에서 담당한다.
import { mixHex } from './themes'


export interface SlopeRow {
  name: string
  day?: string | null
  night?: string | null
  state?: string | null // 휘팍처럼 주간/야간을 한 칸(state)으로 주는 경우
  slot?: string | null // 휘팍: 같은 슬로프가 주간/야간 행으로 나뉠 때의 구분
  level?: string | null // 스키장 공식 난이도(초급·초중급·중급·…·파크·익스트림)
  suspended?: boolean | null // 수집기가 '임시중단'으로 표시한 행(collect_slopes.py SUSPENDED_SLOPES). 슬로프 네비도 같은 값을 읽는다
}

export interface SlopeHour {
  label: string
  value: string
  off?: boolean // 지금 그 시간대가 미운영(개장 전·야간 운영 전)
  from?: string // 이 시간대 운영 시작일(YYYY-MM-DD). 오늘보다 뒤면 미운영으로 표시한다
  note?: string // 값 아래 작은 안내(예: '12월 18일 시작')
  offNote?: string // 미운영일 때만 붙는 안내(예: '12월 4일부터'). 그 시간대가 켜지면 저절로 사라진다
}

export type SlopeStatusCode = 'ok' | 'partial' | 'stale' | 'error' | 'skipped'

export interface ResortSlopeStatus {
  id: string
  status: SlopeStatusCode
  sourceDate: string | null // 사이트가 밝힌 기준일 (YYYY-MM-DD), 없으면 null
  fetchedAt: string | null // 조회 시각 ISO (+09:00)
  hours: SlopeHour[]
  slopes: SlopeRow[]
  note: string | null
  nightOpen?: boolean // 오늘 야간 슬로프가 열렸는지 (평일 미운영·주말 운영이 섞임)
}

export interface SlopesFile {
  generatedAt: string
  timezone: string
  resorts: ResortSlopeStatus[]
}

const isOpen = (row: SlopeRow) => row.day === 'OPEN' || row.night === 'OPEN' || row.state === 'OPEN'

// 지금 열린 슬로프 이름들. 휘팍은 한 슬로프가 주간/야간 레코드로 나뉘므로 이름으로 중복을 없앤다.
const openNamesOf = (slopes: SlopeRow[]): string[] =>
  [...new Set(slopes.filter(isOpen).map((s) => s.name))]

export interface SlopeHourLine extends SlopeHour {
  off?: boolean // 지금 그 시간대가 미운영(예: 평일 야간)
}

// ───────── 리조트가 공지한 월별 운영일정(날짜별 주간·야간·심야) ─────────

// 공홈 '월별 운영일정' 달력 한 장을 그대로 옮긴다(웰리힐리 2026년 12월, 사용자 캡처 2026-12-01).
// 화면은 오늘 날짜가 어느 구간에 들었는지 보고 그날 운영하는 시간대만 켠다
// (예: 12/6~10 주간만 → 야간 미운영, 12/11 야간 재개, 12/25·26 심야).
// 달력에 없는 날은 값이 없음(모르는 것)이라 기존 표시를 그대로 둔다 — 지어내지 않는다.
export interface ScheduleRange {
  from: string // YYYY-MM-DD (포함)
  to: string // YYYY-MM-DD (포함)
  day: boolean
  night: boolean
  dawn?: boolean // 심야
}

export interface MonthSchedule {
  month: string // YYYY-MM — 이 달에만 적용한다
  summary: string // 달력 안내 한 줄(공지 내용 그대로)
  ranges: ScheduleRange[]
}

// 오늘 운영하는 시간대. 달력이 없거나 오늘이 구간 밖이면 null.
export interface DayPlan {
  day: boolean
  night: boolean
  dawn: boolean
}

export function dayPlan(schedule: MonthSchedule | undefined, today: string): DayPlan | null {
  if (!schedule || !today.startsWith(`${schedule.month}-`)) return null
  const range = schedule.ranges.find((r) => r.from <= today && today <= r.to)
  return range ? { day: range.day, night: range.night, dawn: range.dawn === true } : null
}

// 오늘 운영 시간대를 한 줄로(운영시간 줄의 '미운영'이 왜인지 함께 보이게). 달력에 없는 날은 null.
export function dayPlanLine(schedule: MonthSchedule | undefined, today: string): string | null {
  const plan = dayPlan(schedule, today)
  if (!plan) return null
  const slots = [plan.day ? '주간' : null, plan.night ? '야간' : null, plan.dawn ? '심야' : null].filter(Boolean)
  if (!slots.length) return '오늘은 운영하지 않아요'
  if (slots.length === 1) return `오늘은 ${slots[0]}만 운영해요`
  return `오늘은 ${slots.join('·')} 운영해요`
}

// ───────── 오늘 그 스키장이 운영 중인지 (운영시간 줄의 '미운영' 표시) ─────────

// 운영시간 줄을 판단할 때 쓰는 오늘의 상태. 값이 없으면(undefined) 모르는 것이라 기존 표시를 그대로 둔다.
export interface OperatingSignals {
  closed: boolean // 오늘 이 스키장은 운영하지 않는다 → 주간·정설·야간·심야를 모두 미운영으로 내린다
  dayOpen?: boolean // 당일 주간 슬로프가 하나라도 개방됐는지
  nightOpen?: boolean // 당일 야간 슬로프가 하나라도 개방됐는지(야간 운영일인지)
}

const DAY_LABEL = /주간|오전|오후/ // 주간(오전)·오후처럼 나뉜 곳(오투·에덴밸리)도 주간으로 본다
const NIGHT_LABEL = /^야간$/ // 심야는 'from'(시작일)으로만 판단한다
const DAWN_LABEL = /^심야$/

// 오늘 그 스키장이 실제로 운영 중인지 판단한다(2026-11-29 사용자 요청).
// - 개방 슬로프가 하나라도 잡히면 운영 중 → 주간은 당일 주간 슬로프가, 야간은 당일 야간 슬로프가 열렸는지로 줄을 켜고 끈다.
//   지난 시즌 값(기준일 7일 넘음)·stale은 board가 preseason이라 여기서 개방으로 세지 않는다(오크밸리 오판 방지).
// - 개장 전(공지된 개장일 전이거나, 개장일 미공지 + preopen)이면 미운영 → 주간·정설까지 모두 내린다.
// - 수집이 실패했거나 그 스키장을 수집하지 않아 판단할 수 없으면 기존 표시를 그대로 둔다.
export function operatingSignals(
  board: SlopeBoard | null,
  entry: ResortSlopeStatus | undefined,
  today: string,
  resort?: { preopen?: boolean; upcoming?: readonly UpcomingOpening[] },
): OperatingSignals {
  const chips = board && !board.preseason ? board.groups.flatMap((g) => g.chips) : []
  const openChips = chips.filter((c) => c.status === 'open')
  if (openChips.length) {
    const nightBySlope = openChips.some((c) => c.nightOnly)
    return {
      closed: false,
      dayOpen: openChips.some((c) => !c.nightOnly),
      nightOpen: nightBySlope || entry?.nightOpen === true ? true : entry?.nightOpen === false ? false : undefined,
    }
  }

  // 공지된 스키장 개장일('스키장' 오픈 예정)이 아직이면 개장 전이다.
  const opensOn = resort?.upcoming?.find((u) => u.name === RESORT_OPENING)?.date
  if (opensOn && opensOn > today) return { closed: true }
  // 개장일이 아직 공지되지 않은 곳(지산·곤지암·에덴밸리)은 cams.ts preopen으로 표시한다.
  if (resort?.preopen === true) return { closed: true }

  const usable = entry && entry.status !== 'error' && entry.status !== 'skipped' ? entry : undefined
  // 지난 시즌 값만 걸려 있는 곳(지산)·stale(오크밸리)은 개장 전이다.
  if (usable && (usable.status === 'stale' || (usable.sourceDate !== null && isLastSeason(usable.sourceDate, today)))) {
    return { closed: true }
  }
  // 개장일이 지났으면 그날 아침 수집 전이어도 켜 둔다(개장일 9시에 '미운영'으로 보이지 않게).
  if (opensOn) return { closed: false }
  // 이번 시즌 값인데 개방 슬로프가 하나도 없고 상태 칸이 다 채워져 있으면(곤지암) 미운영이다.
  // '임시중단'(suspended)도 닫힌 상태다 — 비발디처럼 suspendedSlopes가 섞여 있어도 전 슬로프가 닫히면 미운영으로 내린다(2026-12-08).
  if (chips.length && chips.every((c) => c.status === 'closed' || c.status === 'upcoming' || c.status === 'suspended')) {
    return { closed: true }
  }
  return { closed: false }
}

// 수집값(slopes.json) 시간표에 손입력(cams.ts) hours의 '공지에서만 아는' 부분만 라벨로 덮어쓴다.
// - 시간 값(value)은 공식 페이지의 오늘 값(수집값)이 우선이다.
// - 야간 운영 시작일(from)·미운영 안내(offNote)·요일/기간 안내(note)처럼 공식 표에 없는 공지는
//   손입력이 우선이다(모나용평 야간 12/4, 휘닉스 심야 12/25, 무주 야간 금·토 — 2026-11-29).
// - 수집 표에 없는 시간대(휘닉스 심야처럼 공지로만 아는 줄)는 손입력 줄을 뒤에 붙인다.
//   같은 라벨이 수집값에 생기면 그때부터는 수집값이 그 줄을 맡는다.
export function withManualHours(
  collected: readonly SlopeHour[] | undefined,
  manual: readonly SlopeHour[] | undefined,
): SlopeHour[] {
  if (!collected?.length) return [...(manual ?? [])]
  if (!manual?.length) return [...collected]
  const byLabel = new Map(manual.map((hour) => [hour.label, hour]))
  const merged: SlopeHour[] = collected.map((hour) => {
    const m = byLabel.get(hour.label)
    if (!m) return hour
    return {
      ...hour,
      ...(m.from ? { from: m.from } : {}),
      ...(m.offNote ? { offNote: m.offNote } : {}),
      ...(m.note ? { note: m.note } : {}),
    }
  })
  // 공지에만 있는 줄(비발디 정설·심야)은 공지 순서상 앞 줄 **바로 뒤**에 끼워 넣는다.
  // 수집값 순서는 그대로 두고, 위치만 공지를 따른다(2026-12-01 라이브에서 정설이 야간 뒤로 밀렸다).
  const present = new Set(merged.map((hour) => hour.label))
  manual.forEach((hour, index) => {
    if (present.has(hour.label)) return
    let insertAt = merged.length
    for (let i = index - 1; i >= 0; i -= 1) {
      const at = merged.findIndex((row) => row.label === manual[i].label)
      if (at >= 0) {
        insertAt = at + 1
        break
      }
    }
    merged.splice(insertAt, 0, hour)
    present.add(hour.label)
  })
  return merged
}

// 운영시간 표시: 수집값(slopes.json)·손으로 넣은 값(cams.ts) 모두 이 함수를 거쳐 '미운영'을 정한다.
// - 개장 전이거나 오늘 운영하지 않는 날이면 시간표 전체를 미운영으로 내린다(2026-11-29 사용자 요청).
// - 'from'(운영 시작일)이 아직 안 된 줄(야간·심야)은 그 전까지 미운영, 시작일이 지나면 저절로 켜진다.
// - 운영 중인데 당일 그 시간대 슬로프가 하나도 안 열렸으면 미운영(평일 야간 등).
// plan(공지한 월별 운영일정)이 오늘을 덮으면 그날 운영하는 시간대만 켠다. 달력은 공지라 수집값보다 우선한다
// (웰리힐리는 수집을 못 해 signals가 비어 있어 시간대 판단을 달력에 맡긴다).
export function withOffLines(
  hours: readonly SlopeHour[] | undefined,
  today: string,
  signals?: OperatingSignals,
  plan?: DayPlan | null,
): SlopeHourLine[] {
  return (hours ?? []).map((hour) => {
    const off = hourOff(hour, today, signals, plan)
    // 달력이 이유를 말해 주는 날에는 '12월 4일부터' 같은 시작일 안내가 그날의 이유가 아니다 → 지운다
    // (12/6~10 야간이 '미운영 · 12월 4일부터'로 보이던 것을 막는다).
    const staleFrom = plan && off && hour.from !== undefined && hour.from <= today
    return { ...hour, off, ...(staleFrom ? { offNote: undefined } : {}) }
  })
}

function hourOff(hour: SlopeHour, today: string, signals?: OperatingSignals, plan?: DayPlan | null): boolean {
  if (signals?.closed) return true
  if (hour.from !== undefined && hour.from > today) return true
  if (plan) {
    if (DAY_LABEL.test(hour.label)) return !plan.day
    if (NIGHT_LABEL.test(hour.label)) return !plan.night
    if (DAWN_LABEL.test(hour.label)) return !plan.dawn
    return hour.off === true
  }
  if (signals?.dayOpen === false && DAY_LABEL.test(hour.label)) return true
  if (NIGHT_LABEL.test(hour.label)) {
    if (signals?.nightOpen === true) return false // 야간 슬로프가 열렸으면 켠다
    if (signals?.nightOpen === false) return true
  }
  return hour.off === true
}

export interface SlopeSummary {
  summary: string // 지금 운영 중인 슬로프 (예: "핑크, 뉴레드 운영 중")
  hours: SlopeHourLine[] // 주간/정설/야간 — 화면에서 줄마다 하나씩 표시
}

// 기준일이 며칠 지난 정도(밤사이·아침 수집 전, 수집 누락)는 아직 같은 시즌 값이다. 그보다 오래되면 지난 시즌 값.
const SAME_SEASON_DAYS = 7
const DAY_MS = 24 * 60 * 60 * 1000
const isLastSeason = (sourceDate: string, today: string): boolean =>
  Date.parse(today) - Date.parse(sourceDate) > SAME_SEASON_DAYS * DAY_MS

// 슬로프 현황. 보여 줄 게 없으면 null → 설명란에 안내 문구를 대신 띄운다.
export function formatSlopeBadge(entry: ResortSlopeStatus | undefined, todayKst: string): SlopeSummary | null {
  if (!entry || entry.status === 'error' || entry.status === 'skipped') return null

  // 아직 올 시즌 오픈 예정일이 안 나온 곳(지난 시즌 값 그대로거나 데이터 비어 있음)은 당분간 숨긴다.
  // 리조트가 올 시즌 값을 올리면(status ok + 오늘 기준일) 자동으로 다시 표시된다.
  if (entry.status === 'stale') return null
  if (entry.sourceDate !== null && isLastSeason(entry.sourceDate, todayKst)) return null
  if (entry.slopes.length === 0) return null

  const openNames = openNamesOf(entry.slopes)
  const summary = openNames.length ? `${openNames.join(', ')} 운영 중` : '운영 중인 슬로프 없음'
  // 야간 줄은 오늘 야간 슬로프가 안 열렸으면 미운영으로 표시한다.
  const hours = entry.hours.map((h) => ({
    ...h,
    off: h.label === '야간' && entry.nightOpen === false,
  }))
  return { summary, hours }
}

export interface UpcomingOpening {
  name: string // 슬로프 이름
  date: string // 오픈일 YYYY-MM-DD (KST)
  time?: string // 오픈 시각 HH:MM(공지에 없으면 생략)
  // 화면에 쓸 때 날짜 대신 보여 줄 문구(예: '12월 3주차'). 공지가 주차까지만 알려 줄 때 쓴다(하이원 3차, 2026-12-15).
  // date는 그대로 둔다 — '◷ 개방 예정' 칩과 만료 기준(date <= today)·개방 감지가 이 값을 본다.
  label?: string
}

// 이 이름이면 슬로프 하나가 아니라 스키장 전체 개장 안내다.
export const RESORT_OPENING = '스키장'

// 야간 운영 시작일(공지). 슬로프 오픈과 달리 '야간'이라는 슬로프가 없으니 따로 둔다.
export interface NightStart {
  date: string // 시작일 YYYY-MM-DD (KST)
}

// 오픈 예정 안내 문구. 손으로 넣은 데이터를 안 지워도 화면에서 저절로 빠진다:
// - 오픈 당일부터(date <= today)
// - 그 전이라도 공식 현황(board)에서 그 슬로프가 개방으로 잡히면 / '스키장'은 개방 슬로프가 하나라도 잡히면
// '내일/오늘/D-n'은 자정을 넘기면 헷갈리므로 날짜만 쓴다. YYYY-MM-DD 문자열 비교로 충분하다.
// label이 적힌 항목은 날짜 대신 그 문구를 쓴다(공지가 '12월 3주차'처럼 주차까지만 알려 준 경우).
export function formatUpcoming(
  items: readonly UpcomingOpening[] | undefined,
  today: string,
  board?: SlopeBoard | null,
): string[] {
  const live = board && !board.preseason ? board : null // 지난 시즌 값의 OPEN은 믿지 않는다
  const openNames = new Set(live?.groups.flatMap((g) => g.chips).filter((c) => c.status === 'open').map((c) => c.name))
  const isOpenNow = (name: string) => (name === RESORT_OPENING ? (live?.openCount ?? 0) > 0 : openNames.has(name))
  return (items ?? [])
    .filter(({ name, date }) => date > today && !isOpenNow(name))
    .map(({ name, date, time, label }) => {
      // label이 있으면 날짜 대신 그 문구를 쓴다('제우스Ⅲ 12월 3주차 오픈 예정'). 시각이 있으면 뒤에 붙인다.
      const when = label
        ? `${label}${time ? ` ${time}` : ''}`
        : `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일${time ? ` ${time}` : ''}`
      return `${name} ${when} 오픈 예정`
    })
}

// 야간 운영 시작 안내. 시작일이 지나거나 공식 현황에서 야간이 열리면 저절로 빠진다.
export function formatNightStart(start: NightStart | undefined, today: string, nightOpen?: boolean): string | null {
  if (!start || start.date <= today || nightOpen) return null
  return `야간 운영 ${Number(start.date.slice(5, 7))}월 ${Number(start.date.slice(8, 10))}일 시작`
}

// ───────── 상세 화면 슬로프 운영 현황(난이도별 칩) ─────────

// suspended: 기상·정설 등으로 열었다가 잠깐 닫은 슬로프. 미개방(closed)과 구분해 빨간색으로 보여 준다.
export type ChipStatus = 'open' | 'suspended' | 'closed' | 'upcoming' | 'unknown'

export interface SlopeChip {
  name: string
  status: ChipStatus
  nightOnly: boolean // 야간에만 열림(🌙 표시)
}

export interface LevelGroup {
  level: string // 공식 난이도. 데이터에 없으면 ''(이름표 없이 표시)
  chips: SlopeChip[]
}

export interface SlopeBoard {
  openCount: number
  total: number // 공식 표에 있는 전체 슬로프 수(같은 이름의 주간/야간 행은 하나로 셈)
  groups: LevelGroup[]
  hours: SlopeHourLine[]
  preseason: boolean // 사이트에 지난 시즌 값만 있거나 수집값이 없음 → 올 시즌 오픈 전으로 보고 전부 미개방
  asOf?: string // 오늘 값이 아니면 그 기준일(YYYY-MM-DD) → 화면에 asOfLine() 안내 표시
  byNotice?: boolean // 공식 현황이 비어 있어 개장 공지에 적힌 슬로프로 대신 채웠다(강촌)
}

// 공식 슬로프 현황이 비어 있는 동안(강촌 26/27) 공지에 적힌 슬로프만 개방으로 보여 주기 위한 값.
// 공식 API에 실제 값이 들어오면 그쪽이 우선이라 이 목록은 쓰이지 않는다.
export interface NoticeOpen {
  from: string // 이 날(개장일)부터 공지 기준으로 본다(YYYY-MM-DD)
  slopes: readonly string[] // 공지에 적힌 개방 슬로프 이름 — cams.ts slopeCatalog와 똑같이 적는다
}

// 손으로 적는 '✕ 임시중단' 항목.
// - 문자열만 적으면 지금까지처럼 '공식 현황이 그 슬로프를 CLOSE로 내려 줄 때만' 임시중단으로 보이고,
//   다시 OPEN으로 올라오면 저절로 개방이 된다.
// - 재개일이 정해져 있으면 until을 함께 적는다. 그 기간에는 공식 현황이 OPEN이어도 임시중단으로 보여 준다 —
//   하이원처럼 수집기가 '한 번 연 슬로프는 시즌 끝까지'(stick_open)를 적용해 CLOSE 값을 어제의 OPEN으로
//   덮어쓰는 곳은 공식 값을 그대로 믿을 수 없기 때문이다. 기한이 지나면 손입력을 풀고 공식 현황을 따른다.
export interface SuspendedSlope {
  name: string
  until?: string // 이 날(YYYY-MM-DD, KST)까지 임시중단으로 보여 준다. 다음 날부터 손입력을 풀린다
}
export type SuspendedSlopeEntry = string | SuspendedSlope

// 할인·이벤트처럼 기간이 정해진 안내. 끝나는 조건(예: 드래곤 슬로프 개장, 12/4 하루 특가)이 오면 화면에서 저절로 빠진다.
export interface PromoNotice {
  text: string
  untilSlope?: string // 이 슬로프가 개방으로 잡히면 안내를 뺀다
  untilDate?: string // 이 날(YYYY-MM-DD, KST)까지 보여 주고 다음 날 0시부터 뺀다(개장일 하루 특가 등)
  fromDate?: string // 이 날(YYYY-MM-DD, KST)부터 보여 준다. 하루짜리 안내가 그 전 날짜 화면에 미리 뜨지 않게 한다
}

// 오늘(today, KST) 기준으로 보여 줄 안내 문구. 보여 줄 게 없으면 null.
// - untilDate는 그날 당일까지 보이고(next day 0시부터 사라짐), 문자열 비교로 충분하다.
// - untilSlope는 슬로프 현황(board)에서 그 이름이 개방으로 잡히면 사라진다.
export function formatPromo(
  promo: PromoNotice | undefined,
  board?: SlopeBoard | null,
  today: string = todayKst(),
): string | null {
  if (!promo) return null
  if (promo.fromDate && today < promo.fromDate) return null
  if (promo.untilDate && today > promo.untilDate) return null
  const open = new Set(
    (board?.groups ?? []).flatMap((g) => g.chips).filter((c) => c.status === 'open').map((c) => c.name),
  )
  if (promo.untilSlope && open.has(promo.untilSlope)) return null
  return promo.text
}

const LEVEL_ORDER = ['초심', '초급', '초중급', '중급', '중상급', '상급', '최상급']

const isKnown = (row: SlopeRow) => [row.day, row.night, row.state].some((v) => v != null)
const isNightRow = (row: SlopeRow) => row.night === 'OPEN' || (row.slot?.includes('야간') && row.state === 'OPEN')
const isDayRow = (row: SlopeRow) => row.day === 'OPEN' || (!row.slot?.includes('야간') && row.state === 'OPEN')

function toChip(
  name: string,
  rows: SlopeRow[],
  upcomingNames: ReadonlySet<string>,
  suspendedNames: ReadonlySet<string>,
  suspendedOverridesOpen: ReadonlySet<string>,
): SlopeChip {
  const open = rows.some(isOpen)
  const nightOnly = open && rows.some(isNightRow) && !rows.some(isDayRow)
  // 임시 중단: 공식 현황에 상태값이 있고 닫혀 있을 때만(자료가 비어 있으면 '정보 미확인' 그대로 둔다).
  // 다시 OPEN으로 올라오면 이 이름을 지우지 않아도 저절로 풀린다.
  // 다만 재개일(until)을 적어 둔 항목은 공식 현황이 OPEN이어도 임시중단이 이긴다 — 하이원 아폴로Ⅵ처럼
  // 수집기가 CLOSE를 어제의 OPEN으로 덮어써(stick_open) 공식 값을 믿을 수 없는 경우를 위한 길이다.
  // 수집기가 행에 직접 붙인 표시(suspended: true)도 같은 뜻이다 — cams.ts 손입력 없이 slopes.json 한 곳에서 네비와 같이 정해진다.
  const suspended = (suspendedNames.has(name) || rows.some((r) => r.suspended === true)) && rows.some(isKnown)
  if (suspended && (!open || suspendedOverridesOpen.has(name))) return { name, status: 'suspended', nightOnly: false }
  if (open) return { name, status: 'open', nightOnly }
  if (upcomingNames.has(name)) return { name, status: 'upcoming', nightOnly: false }
  return { name, status: rows.some(isKnown) ? 'closed' : 'unknown', nightOnly: false }
}

// 공식 슬로프 안내(맵)에서 옮긴 고정 목록. 실시간 목록이 비어 있을 때만 쓴다(cams.ts slopeCatalog).
export interface CatalogSlope {
  name: string
  level: string
}

// 공식 표 전체를 난이도별 칩으로. 수집 실패·목록 없음이면 null.
// 지난 시즌 값만 걸린 곳(지산·알펜시아·개장 전 오크밸리)과 아직 수집값이 없는 곳(에덴밸리 등)은
// 공식 코스 목록으로 '전부 미개방'을 보여준다 — 기존 7곳과 같은 형식(0 / N개 개방).
// 공식 현황이 슬로프 이름만 주고 개방 값을 비워 두는 곳(비발디파크)은 수집기가 공식 화면과 같이 CLOSE로 적는다
// (2026-11-28, 그전에는 '정보 미확인(?)'). 상태 칸이 아예 없는 자료(옛 날짜 파일·사이트 개편)만 '미개방'으로 단정하지 않는다.
export function buildSlopeBoard(
  entry: ResortSlopeStatus | undefined,
  today: string,
  upcoming?: readonly UpcomingOpening[],
  catalog?: readonly CatalogSlope[],
  noticeOpen?: NoticeOpen,
  suspendedSlopes?: readonly SuspendedSlopeEntry[],
): SlopeBoard | null {
  // 수집 실패는 '미개방'으로 보이면 안 되지만, 공식 코스 목록(catalog)이 있으면 그 목록으로 형식을 갖춰 보여준다.
  const usable = entry && entry.status !== 'error' && entry.status !== 'skipped' ? entry : undefined
  const live = usable && usable.slopes.length > 0 ? usable : undefined
  if (!live && !catalog?.length) return null
  // 공식 현황 목록 자체가 비어 있는 곳(강촌 26/27 API `data: []`)은 개장 공지에 적힌 슬로프만 개방으로 본다.
  // 공식 값이 하나라도 들어오면 live가 생기므로 이 목록은 자동으로 쓰이지 않는다.
  const notice = !live && noticeOpen && noticeOpen.from <= today ? new Set(noticeOpen.slopes) : null
  // 수집값에 난이도가 비어 있으면 공식 안내 목록에서 이름으로 채운다(지산: 수집 표에 난이도가 없던 시절 값·강촌).
  const catalogLevel = new Map((catalog ?? []).map(({ name, level }) => [name, level]))
  const fillLevel = (row: SlopeRow): SlopeRow =>
    row.level || !catalogLevel.has(row.name) ? row : { ...row, level: catalogLevel.get(row.name) }
  const slopes: readonly SlopeRow[] = live?.slopes.map(fillLevel) ?? catalog!.map(({ name, level }) => ({ name, level }))
  const badge = live ? formatSlopeBadge(live, today) : null
  // 개장일이 된 뒤에도 공식 현황 목록이 비어 있는 곳(강촌: 26/27 API가 빈 배열)은 '오픈 전'이 아니다.
  // 그날 수집된 자료인데 목록만 비었으면 '전부 미개방'이 아니라 '정보 미확인(?)'으로 보여 준다.
  const openedWithoutRows = !!usable && !live && usable.status === 'partial' && usable.sourceDate === today && !notice
  const preseason = badge === null && !openedWithoutRows && !notice
  const toBoardChip = (
    name: string,
    rows: SlopeRow[],
    upcomingNames: ReadonlySet<string>,
    suspendedNames: ReadonlySet<string>,
    suspendedOverridesOpen: ReadonlySet<string>,
  ): SlopeChip => {
    if (preseason) return { name, status: upcomingNames.has(name) ? 'upcoming' : 'closed', nightOnly: false }
    // 공지에 있는 3면만 개방, 나머지는 미개방. 공지에 없는 코스를 '정보 미확인(?)'으로 남기지 않는다.
    // 공지 목록에 아직 없지만 오픈 예정으로 올린 슬로프는 '미개방'이 아니라 노란 '개방 예정'으로 보여 준다(웰리힐리 D+ 12/5).
    if (notice)
      return {
        name,
        status: notice.has(name) ? 'open' : upcomingNames.has(name) ? 'upcoming' : 'closed',
        nightOnly: false,
      }
    return toChip(name, rows, upcomingNames, suspendedNames, suspendedOverridesOpen)
  }

  // 기상 등으로 임시 중단된 슬로프(손입력 cams.ts). 이름은 공식 현황 표기와 글자까지 같아야 붙는다.
  // until이 지난 항목은 손입력을 풀고(공식 현황을 그대로 따름), until이 있는 항목은 공식 OPEN보다 우선한다.
  const suspendedNames = new Set<string>()
  const suspendedOverridesOpen = new Set<string>()
  for (const item of suspendedSlopes ?? []) {
    if (typeof item === 'string') {
      suspendedNames.add(item)
      continue
    }
    if (item.until && item.until < today) continue
    suspendedNames.add(item.name)
    if (item.until) suspendedOverridesOpen.add(item.name)
  }

  const byName = new Map<string, SlopeRow[]>()
  for (const row of slopes) byName.set(row.name, [...(byName.get(row.name) ?? []), row])
  // 오픈 당일까지 '개방 예정'. 실제로 열리면 toChip이 개방을 먼저 보여준다.
  const upcomingNames = new Set((upcoming ?? []).filter((u) => u.date >= today).map((u) => u.name))

  // 같은 난이도는 한 줄로 모은다(하이원은 공식 표가 구역 순이라 난이도가 섞여 나온다). 줄 안은 공식 표 순서.
  const byLevel = new Map<string, SlopeChip[]>()
  for (const [name, rows] of byName) {
    const level = rows[0].level ?? ''
    byLevel.set(level, [...(byLevel.get(level) ?? []), toBoardChip(name, rows, upcomingNames, suspendedNames, suspendedOverridesOpen)])
  }
  const rank = (level: string) => (LEVEL_ORDER.includes(level) ? LEVEL_ORDER.indexOf(level) : LEVEL_ORDER.length)
  const groups = [...byLevel] // sort는 안정 정렬이라 모르는 등급끼리는 처음 나온 순서가 유지된다
    .map(([level, chips]) => ({ level, chips }))
    .sort((a, b) => rank(a.level) - rank(b.level))
  const chips = groups.flatMap((g) => g.chips)
  return {
    openCount: chips.filter((c) => c.status === 'open').length,
    total: chips.length,
    groups,
    hours: badge?.hours ?? [],
    preseason,
    ...(!preseason && live?.sourceDate && live.sourceDate !== today ? { asOf: live.sourceDate } : {}),
    ...(notice ? { byNotice: true } : {}),
  }
}

// 난이도 이름 색(디자인 가이드). 사이 등급은 앞뒤 색을 섞고, 파크·익스트림 같은 특수 구역은 별도 색.
const LEVEL_BASE: Readonly<Record<string, string>> = {
  초심: '#6C9440', // 초급보다 연한 연두. 비발디파크가 공식으로 쓰는 등급명이다.
  초급: '#399165',
  중급: '#467DBB',
  상급: '#CB625E',
  최상급: '#505160',
}
const SPECIAL_LEVEL = '#7A6F9B'
const UNKNOWN_LEVEL = '#64748B'

export function levelColor(level: string): string {
  if (LEVEL_BASE[level]) return LEVEL_BASE[level]
  if (level === '초중급') return mixHex(LEVEL_BASE.초급, LEVEL_BASE.중급, 0.5)
  if (level === '중상급') return mixHex(LEVEL_BASE.중급, LEVEL_BASE.상급, 0.5)
  if (/파크|익스트림|하프|모글/.test(level)) return SPECIAL_LEVEL
  return UNKNOWN_LEVEL
}

// 오늘 날짜(KST) YYYY-MM-DD
export function todayKst(now: Date = new Date()): string {
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000)
  return kst.toISOString().slice(0, 10)
}

// 지금 시각의 시간(0~23, KST)
export function kstHour(now: Date = new Date()): number {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).getUTCHours()
}

// 기준일 안내 한 줄(오늘 값이 아닐 때). 그 값이 언제 것인지와 오늘 값이 왔는지를 함께 적는다.
// - 어제 값이면 '어제(11월 30일)'처럼 말한다.
// - 오늘 값은 아침 8시쯤 올라오므로, 8시 전에는 그렇게 알려 주고 8시가 지나면 '아직 안 올라왔다'고 적는다
//   (지난 시각을 미래처럼 이르던 문구를 바로잡음 — 2026-12-01).
export function asOfLine(asOf: string | null | undefined, now: Date = new Date()): string | null {
  if (!asOf) return null
  const today = todayKst(now)
  const yesterday = new Date(Date.parse(today) - DAY_MS).toISOString().slice(0, 10)
  const label = `${Number(asOf.slice(5, 7))}월 ${Number(asOf.slice(8, 10))}일`
  const when = asOf === yesterday ? `어제(${label})` : label
  const tail = kstHour(now) < 8 ? '오늘 현황은 아침 8시쯤 바뀌어요.' : '오늘 현황은 아직 안 올라왔어요.'
  return `${when} 기준 현황이에요. ${tail}`
}

// 정적 JSON을 읽어 리조트 id → 상태 맵으로. 파일이 없거나 실패하면 빈 맵(페이지는 그대로 동작).
export async function loadSlopeStatus(baseUrl: string): Promise<Map<string, ResortSlopeStatus>> {
  const result = new Map<string, ResortSlopeStatus>()
  if (typeof fetch !== 'function') return result
  try {
    const res = await fetch(`${baseUrl}data/slopes.json`, { cache: 'no-store' })
    if (!res.ok) return result
    const data = (await res.json()) as SlopesFile
    for (const resort of data.resorts) result.set(resort.id, resort)
  } catch {
    // 네트워크 실패·파일 없음 → 슬로프 줄만 안 보이게 두고 넘어간다.
  }
  return result
}
