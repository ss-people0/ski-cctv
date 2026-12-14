import { expect, test } from 'vitest'
import { asOfLine, buildSlopeBoard, dayPlan, dayPlanLine, formatNightStart, formatPromo, formatSlopeBadge, formatUpcoming, levelColor, operatingSignals, withManualHours, withOffLines, type ResortSlopeStatus, type SlopeHour } from './slopeStatus'
import { resorts } from './cams'

const TODAY = '2026-11-25'

const make = (over: Partial<ResortSlopeStatus>): ResortSlopeStatus => ({
  id: 'r',
  status: 'ok',
  sourceDate: null,
  fetchedAt: '2026-11-25T16:30:12+09:00',
  hours: [],
  slopes: [],
  note: null,
  ...over,
})

test('today ok lists the open slope names and keeps hours as separate lines', () => {
  const badge = formatSlopeBadge(
    make({
      status: 'ok',
      sourceDate: TODAY,
      hours: [
        { label: '주간', value: '08:30~16:30' },
        { label: '정설', value: '16:30~18:00' },
      ],
      slopes: [
        { name: '핑크', day: 'OPEN', night: 'CLOSE' },
        { name: '뉴레드', day: 'OPEN', night: 'CLOSE' },
        { name: '블루', day: 'CLOSE', night: 'CLOSE' },
      ],
    }),
    TODAY,
  )
  expect(badge).toEqual({
    summary: '핑크, 뉴레드 운영 중',
    hours: [
      { label: '주간', value: '08:30~16:30', off: false },
      { label: '정설', value: '16:30~18:00', off: false },
    ],
  })
})

test('marks the 야간 line as off when night is not operating', () => {
  const badge = formatSlopeBadge(
    make({
      status: 'ok',
      sourceDate: TODAY,
      nightOpen: false,
      hours: [
        { label: '주간', value: '09:00~16:00' },
        { label: '야간', value: '18:00~22:00' },
      ],
      slopes: [{ name: '핑크', day: 'OPEN', night: 'CLOSE' }],
    }),
    TODAY,
  )
  expect(badge!.hours).toEqual([
    { label: '주간', value: '09:00~16:00', off: false },
    { label: '야간', value: '18:00~22:00', off: true },
  ])
})

test('no source date (하이원/휘닉스) still lists open slope names', () => {
  const badge = formatSlopeBadge(
    make({ sourceDate: null, slopes: [{ name: '제우스Ⅲ-1', day: 'OPEN', night: null }] }),
    TODAY,
  )
  expect(badge).toEqual({ summary: '제우스Ⅲ-1 운영 중', hours: [] })
})

test('past-season source date is hidden until this season opens', () => {
  const badge = formatSlopeBadge(
    make({ status: 'ok', sourceDate: '2026-03-01', slopes: [{ name: '1', day: 'OPEN', night: null }] }),
    TODAY,
  )
  expect(badge).toBeNull()
})

test('stale status is hidden', () => {
  const badge = formatSlopeBadge(
    make({ status: 'stale', sourceDate: '2026-03-03', slopes: [{ name: '알파', day: 'CLOSE', night: 'CLOSE' }] }),
    TODAY,
  )
  expect(badge).toBeNull()
})

test('empty data (강촌) is hidden, not shown as all-closed', () => {
  expect(formatSlopeBadge(make({ status: 'partial', sourceDate: TODAY, slopes: [] }), TODAY)).toBeNull()
})

test('lists open slopes from the state field and de-dupes by name (휘팍)', () => {
  const badge = formatSlopeBadge(
    make({
      sourceDate: null,
      hours: [{ label: '주간', value: '09:00~16:00' }],
      slopes: [
        { name: '도도', state: 'OPEN' }, // 주간 레코드
        { name: '도도', state: 'OPEN' }, // 야간 레코드 → 같은 슬로프라 한 번만
        { name: '호크', state: 'OPEN' },
        { name: '펭귄', state: 'CLOSE' },
      ],
    }),
    TODAY,
  )
  expect(badge).toEqual({ summary: '도도, 호크 운영 중', hours: [{ label: '주간', value: '09:00~16:00', off: false }] })
})

test('error and skipped hide the line entirely', () => {
  expect(formatSlopeBadge(make({ status: 'error' }), TODAY)).toBeNull()
  expect(formatSlopeBadge(make({ status: 'skipped' }), TODAY)).toBeNull()
  expect(formatSlopeBadge(undefined, TODAY)).toBeNull()
})

test('upcoming opening shows the absolute date (no D-day) and is removed from the opening day', () => {
  const yellow = [{ name: '옐로우', date: '2026-11-27', time: '08:30' }]
  // '내일/오늘/D-n'은 자정을 넘기면 헷갈리므로 날짜만 쓴다.
  expect(formatUpcoming(yellow, '2026-11-26')).toEqual(['옐로우 11월 27일 08:30 오픈 예정'])
  expect(formatUpcoming(yellow, '2026-11-27')).toEqual([]) // 오픈 당일부터 지운다
  expect(formatUpcoming(undefined, '2026-11-26')).toEqual([])
  // 공지에 시각이 없으면 날짜만(강촌).
  expect(formatUpcoming([{ name: '스키장', date: '2026-11-28' }], '2026-11-26')).toEqual(['스키장 11월 28일 오픈 예정'])
})

test('upcoming line uses the label word instead of the date when given (high1 3주차)', () => {
  const week = [{ name: '제우스Ⅲ', date: '2026-12-20', label: '12월 3주차' }]
  expect(formatUpcoming(week, '2026-12-15')).toEqual(['제우스Ⅲ 12월 3주차 오픈 예정'])
  expect(formatUpcoming(week, '2026-12-19')).toEqual(['제우스Ⅲ 12월 3주차 오픈 예정'])
  expect(formatUpcoming(week, '2026-12-20')).toEqual([]) // 표시가 빠지는 기준(날짜)은 그대로
  // label이 없는 항목은 기존처럼 날짜로 보여 준다(다른 리조트).
  expect(formatUpcoming([{ name: '펭귄', date: '2026-12-18' }], '2026-12-15')).toEqual(['펭귄 12월 18일 오픈 예정'])
  // label + time이면 label 뒤에 시각이 붙는다.
  expect(formatUpcoming([{ name: '옐로우', date: '2026-12-20', time: '08:30', label: '12월 3주차' }], '2026-12-15')).toEqual([
    '옐로우 12월 3주차 08:30 오픈 예정',
  ])
})

test('upcoming line is removed early once the official feed shows it open', () => {
  const today = '2026-11-26'
  const yellow = [{ name: '옐로우', date: '2026-11-27', time: '08:30' }]
  const resort = [{ name: '스키장', date: '2026-11-28' }]
  const board = (rows: { name: string; day: string }[]) => buildSlopeBoard(make({ sourceDate: today, slopes: rows }), today)

  // 슬로프 단위: 그 슬로프가 개방으로 잡히면 지운다.
  expect(formatUpcoming(yellow, today, board([{ name: '옐로우', day: 'OPEN' }]))).toEqual([])
  expect(formatUpcoming(yellow, today, board([{ name: '옐로우', day: 'CLOSE' }, { name: '핑크', day: 'OPEN' }]))).toHaveLength(1)
  // 스키장 단위: 개방 슬로프가 하나라도 잡히면 지운다.
  expect(formatUpcoming(resort, today, board([{ name: '래빗', day: 'OPEN' }]))).toEqual([])
  expect(formatUpcoming(resort, today, board([{ name: '래빗', day: 'CLOSE' }]))).toHaveLength(1)
  // 지난 시즌 값(개장 전)의 OPEN은 무시한다.
  const lastSeason = buildSlopeBoard(make({ status: 'stale', sourceDate: '2026-03-03', slopes: [{ name: '래빗', day: 'OPEN' }] }), today)
  expect(formatUpcoming(resort, today, lastSeason)).toHaveLength(1)
})

test('night operation start line shows the date, then disappears from that day or once night slopes open', () => {
  const night = { date: '2026-12-04' }
  expect(formatNightStart(night, '2026-11-27')).toBe('야간 운영 12월 4일 시작')
  expect(formatNightStart(night, '2026-12-03')).toBe('야간 운영 12월 4일 시작')
  expect(formatNightStart(night, '2026-12-04')).toBeNull() // 시작일부터는 안 띄운다
  expect(formatNightStart(night, '2026-12-10', true)).toBeNull() // 공식 현황에서 야간이 열렸으면 바로 빠진다
  expect(formatNightStart(undefined, '2026-11-27')).toBeNull()
})

test('slope board groups every slope by official level in source order with status per slope', () => {
  const board = buildSlopeBoard(
    make({
      sourceDate: TODAY,
      hours: [{ label: '주간', value: '08:30~16:30' }],
      slopes: [
        { name: '옐로우', level: '초급', day: 'CLOSE', night: 'CLOSE' },
        { name: '핑크', level: '초중급', day: 'OPEN', night: 'CLOSE' },
        { name: '레드', level: '최상급', day: 'CLOSE', night: 'OPEN' },
        { name: '실버', level: '최상급', day: null, night: null },
      ],
    }),
    TODAY,
  )
  expect(board?.openCount).toBe(2)
  expect(board?.total).toBe(4)
  expect(board?.groups).toEqual([
    { level: '초급', chips: [{ name: '옐로우', status: 'closed', nightOnly: false }] },
    { level: '초중급', chips: [{ name: '핑크', status: 'open', nightOnly: false }] },
    {
      level: '최상급',
      chips: [
        { name: '레드', status: 'open', nightOnly: true },
        { name: '실버', status: 'unknown', nightOnly: false }, // 상태값 없음 ≠ 미개방
      ],
    },
  ])
  expect(board?.hours).toEqual([{ label: '주간', value: '08:30~16:30', off: false }])
})

test('slope board merges day/night slot rows of the same slope (phoenix)', () => {
  const board = buildSlopeBoard(
    make({
      slopes: [
        { name: '호크', level: '중급', slot: '주간', state: 'CLOSE' },
        { name: '호크', level: '중급', slot: '야간', state: 'OPEN' },
        { name: '키위', level: '중급', state: 'CLOSE' },
      ],
    }),
    TODAY,
  )
  expect(board?.total).toBe(2)
  expect(board?.groups[0].chips).toEqual([
    { name: '호크', status: 'open', nightOnly: true },
    { name: '키위', status: 'closed', nightOnly: false },
  ])
})

test('upcoming slope shows as upcoming only while still closed (no duplicate when already open)', () => {
  const upcoming = [{ name: '옐로우', date: '2026-11-26', time: '08:30' }] // TODAY(11-25) 다음 날 오픈
  const slopes = (state: string) => [{ name: '옐로우', level: '초급', day: state, night: 'CLOSE' }]
  expect(buildSlopeBoard(make({ slopes: slopes('CLOSE') }), TODAY, upcoming)?.groups[0].chips[0].status).toBe('upcoming')
  expect(buildSlopeBoard(make({ slopes: slopes('OPEN') }), TODAY, upcoming)?.groups[0].chips[0].status).toBe('open')
  // 오픈 당일엔 실제로 열리기 전까지 칩은 '개방 예정'(문구는 당일에 빠짐), 다음 날부터는 실제 상태.
  const onTheDay = make({ sourceDate: '2026-11-26', slopes: slopes('CLOSE') })
  expect(buildSlopeBoard(onTheDay, '2026-11-26', upcoming)?.groups[0].chips[0].status).toBe('upcoming')
  expect(formatUpcoming(upcoming, '2026-11-26')).toEqual([])
  const dayAfter = make({ sourceDate: '2026-11-27', slopes: slopes('CLOSE') })
  expect(buildSlopeBoard(dayAfter, '2026-11-27', upcoming)?.groups[0].chips[0].status).toBe('closed')
})

// 2026-12-04: 열었다가 기상 때문에 잠깐 닫은 슬로프를 회색 '미개방'과 구분해 빨간 '✕ 임시중단'으로 보여 준다.
// 비발디 '재즈', 휘닉스 '익스트림 파크(킥커 존)·(파크 존)'처럼 공식 현황에 CLOSE로 올라오는 슬로프가 대상이다.
test('suspended slopes show as suspended only while the official feed says closed, and come back open by themselves', () => {
  const rows = (state: string | null) => [{ name: '재즈', level: '중급', day: state, night: state }]
  const board = (state: string | null, suspended: string[] = ['재즈']) =>
    buildSlopeBoard(make({ sourceDate: TODAY, slopes: rows(state) }), TODAY, undefined, undefined, undefined, suspended)

  expect(board('CLOSE')?.groups[0].chips[0]).toEqual({ name: '재즈', status: 'suspended', nightOnly: false })
  // 목록에 없는 이름(글자가 다름)은 아무것도 바꾸지 않는다.
  expect(board('CLOSE', ['재즈 '])?.groups[0].chips[0].status).toBe('closed')
  expect(board('CLOSE', [])?.groups[0].chips[0].status).toBe('closed')
  // 다시 OPEN이 되면 손입력(suspendedSlopes)을 지우지 않아도 개방으로 보인다.
  expect(board('OPEN')?.groups[0].chips[0].status).toBe('open')
  // 개방 수에는 잡히지 않는다(0 / 1개 개방).
  expect(board('CLOSE')?.openCount).toBe(0)
  expect(board('CLOSE')?.total).toBe(1)
  // 상태값이 아예 없는 자료는 '정보 미확인'으로 둔다(미개방을 단정하지 않는 기존 규칙 그대로).
  expect(board(null)?.groups[0].chips[0].status).toBe('unknown')
  // 지난 시즌 값만 있는 개장 전에는 임시중단을 붙이지 않는다.
  const lastSeason = buildSlopeBoard(make({ sourceDate: '2026-03-01', slopes: rows('CLOSE') }), TODAY, undefined, undefined, undefined, ['재즈'])
  expect(lastSeason?.groups[0].chips[0].status).toBe('closed')
})

// 2026-12-09: 수집기가 행에 `suspended: true`를 붙이면(collect_slopes.py SUSPENDED_SLOPES) cams.ts 손입력 없이도 빨간 임시중단이다.
// 슬로프 네비는 같은 행의 CLOSE를 읽어 닫힘으로 본다.
test('수집기가 suspended 표시를 붙인 행은 임시중단 칩이 되고 개방 수에 안 잡힌다', () => {
  const slopes = [
    { name: '아폴로Ⅵ', level: '상급', day: 'CLOSE', night: 'CLOSE', suspended: true },
    { name: '아폴로Ⅴ', level: '상급', day: 'OPEN', night: 'CLOSE' },
    { name: '아테나Ⅱ', level: '상급', day: 'CLOSE', night: 'CLOSE' },
  ]
  const board = buildSlopeBoard(make({ slopes }), '2026-12-09')
  expect(board?.groups[0].chips).toEqual([
    { name: '아폴로Ⅵ', status: 'suspended', nightOnly: false },
    { name: '아폴로Ⅴ', status: 'open', nightOnly: false },
    { name: '아테나Ⅱ', status: 'closed', nightOnly: false }, // 표시 없는 닫힌 슬로프는 그대로 미개방
  ])
  expect(board?.openCount).toBe(1)
})

// 2026-12-08: 하이원 아폴로Ⅵ — 수집기가 '한 번 연 슬로프는 시즌 끝까지'(stick_open)를 적용해 공식 현황이 CLOSE로
// 내려와도 어제의 OPEN을 덮어쓰기 때문에, 공식 값만 보고는 '✕ 임시중단'을 보여 줄 수 없었다.
// 재개일(until)을 적어 둔 항목은 그 기간 동안 공식 OPEN보다 우선하고, 기한이 지나면 저절로 손입력이 풀린다.
test('재개일(until)을 적은 임시중단은 공식 현황이 OPEN이어도 임시중단으로 보이고, 기한이 지나면 저절로 풀린다', () => {
  const slopes = [
    { name: '아폴로Ⅵ', level: '상급', day: 'OPEN', night: 'CLOSE' }, // stick_open이 어제의 OPEN을 붙잡은 값
    { name: '아폴로Ⅴ', level: '상급', day: 'OPEN', night: 'CLOSE' },
    { name: '아테나Ⅱ', level: '상급', day: 'CLOSE', night: 'CLOSE' },
  ]
  const suspended = [{ name: '아폴로Ⅵ', until: '2026-12-18' }]
  const board = (today: string, list: (string | { name: string; until?: string })[] = suspended) =>
    buildSlopeBoard(make({ slopes }), today, undefined, undefined, undefined, list)

  // 중단 기간(12/8~12/18)에는 공식 현황이 OPEN이어도 빨간 '✕ 임시중단'이고 개방 수에도 잡히지 않는다.
  const during = board('2026-12-08')
  expect(during?.groups[0].chips).toEqual([
    { name: '아폴로Ⅵ', status: 'suspended', nightOnly: false },
    { name: '아폴로Ⅴ', status: 'open', nightOnly: false },
    { name: '아테나Ⅱ', status: 'closed', nightOnly: false },
  ])
  expect(during?.openCount).toBe(1)
  expect(during?.total).toBe(3)
  expect(board('2026-12-18')?.groups[0].chips[0].status).toBe('suspended') // 재개일 전날까지는 중단
  // 재개일(12/19)부터는 손입력이 풀려 공식 현황(OPEN)을 그대로 따른다.
  expect(board('2026-12-19')?.groups[0].chips[0].status).toBe('open')
  // 기한이 없는 기존 항목은 지금까지처럼 공식 OPEN이 이긴다(다른 리조트 동작 그대로).
  expect(board('2026-12-08', ['아폴로Ⅵ'])?.groups[0].chips[0].status).toBe('open')
  // 목록에 없는 이름·글자가 다른 이름은 아무것도 바꾸지 않는다.
  expect(board('2026-12-08', [{ name: '아폴로ⅵ', until: '2026-12-18' }])?.groups[0].chips[0].status).toBe('open')
})

test('last-season data (pre-season) shows the official list all closed, ignoring old states and old hours', () => {
  const lastSeason = make({
    status: 'ok',
    sourceDate: '2026-03-01', // 지산: 지난 시즌 마지막 안내가 그대로 걸려 있음
    hours: [{ label: '운영시간', value: '09:00~17:00' }],
    slopes: [
      { name: '1', slot: '주간', state: 'OPEN' },
      { name: '1', slot: '야간', state: 'CLOSE' },
      { name: '2', slot: '주간', state: 'CLOSE' },
    ],
  })
  const board = buildSlopeBoard(lastSeason, TODAY)
  expect(board).toEqual({
    openCount: 0,
    total: 2,
    preseason: true,
    groups: [{ level: '', chips: [{ name: '1', status: 'closed', nightOnly: false }, { name: '2', status: 'closed', nightOnly: false }] }],
    hours: [],
  })
  expect(buildSlopeBoard(make({ status: 'stale', sourceDate: '2026-03-03', slopes: [{ name: 'a', day: 'OPEN' }] }), TODAY)?.openCount).toBe(0)
})

test('slope board is hidden when there is no official slope list or the fetch failed', () => {
  expect(buildSlopeBoard(undefined, TODAY)).toBeNull()
  expect(buildSlopeBoard(make({ status: 'partial', sourceDate: TODAY, slopes: [] }), TODAY)).toBeNull() // 강촌: 빈 응답
  expect(buildSlopeBoard(make({ status: 'error', slopes: [{ name: 'a', day: 'OPEN' }] }), TODAY)).toBeNull()
})

test('level colors follow the design guide and blend for in-between levels', () => {
  expect(levelColor('초급')).toBe('#399165')
  expect(levelColor('최상급')).toBe('#505160')
  expect(levelColor('초심')).toMatch(/^#[0-9A-F]{6}$/) // 비발디파크 공식 등급
  expect(levelColor('초심')).not.toBe(levelColor('초급'))
  expect(levelColor('초중급')).toMatch(/^#[0-9A-F]{6}$/)
  expect(levelColor('초중급')).not.toBe(levelColor('초급'))
  expect(levelColor('알 수 없는 등급')).toBe('#64748B')
})

test('levels are grouped once each in difficulty order even when the official table interleaves them (high1)', () => {
  const board = buildSlopeBoard(
    make({
      slopes: [
        { name: '제우스Ⅰ', level: '초급', day: 'OPEN' },
        { name: '빅토리아Ⅰ', level: '상급', day: 'CLOSE' },
        { name: '헤라Ⅰ', level: '중급', day: 'CLOSE' },
        { name: '아폴로Ⅵ', level: '상급', day: 'OPEN' },
        { name: '익스트림', level: '파크', day: 'CLOSE' },
        { name: '아테나Ⅲ', level: '초급', day: 'CLOSE' },
      ],
    }),
    TODAY,
  )
  expect(board?.groups.map((g) => [g.level, g.chips.map((c) => c.name)])).toEqual([
    ['초급', ['제우스Ⅰ', '아테나Ⅲ']],
    ['중급', ['헤라Ⅰ']],
    ['상급', ['빅토리아Ⅰ', '아폴로Ⅵ']],
    ['파크', ['익스트림']], // 모르는 등급은 정해진 등급 뒤에, 처음 나온 순서대로
  ])
})

test('resort with no collected entry shows the official course list as 0 / N all closed, like the other resorts', () => {
  const catalog = [
    { name: 'G', level: '중급' },
    { name: 'I', level: '초급' },
    { name: '블루스', level: '초심' },
  ]
  const board = buildSlopeBoard(undefined, TODAY, undefined, catalog)
  expect(board).toEqual({
    openCount: 0,
    total: 3,
    preseason: true,
    groups: [
      { level: '초심', chips: [{ name: '블루스', status: 'closed', nightOnly: false }] }, // 초심은 초급보다 앞
      { level: '초급', chips: [{ name: 'I', status: 'closed', nightOnly: false }] },
      { level: '중급', chips: [{ name: 'G', status: 'closed', nightOnly: false }] },
    ],
    hours: [],
  })
  // 수집값이라도 지난 시즌 값이면 '개방 전 → 전부 미개방'으로 본다.
  const lastSeason = make({ status: 'partial', sourceDate: '2026-03-01', slopes: [] })
  expect(buildSlopeBoard(lastSeason, TODAY, undefined, catalog)?.preseason).toBe(true)
})

test('today\'s collection with an empty list (강촌 26/27) is 정보 미확인, not 개방 전', () => {
  const catalog = [{ name: '래빗', level: '초급' }, { name: '재규어', level: '최상급' }]
  const board = buildSlopeBoard(make({ status: 'partial', sourceDate: TODAY, slopes: [] }), TODAY, undefined, catalog)

  expect(board?.preseason).toBe(false) // 개장일이 지났으니 '올 시즌 오픈 전'이 아니다
  expect(board?.openCount).toBe(0)
  expect(board?.total).toBe(2)
  expect(board?.groups.flatMap((g) => g.chips).map((c) => c.status)).toEqual(['unknown', 'unknown'])
})

test('slopes listed without any state value stay 정보 미확인, not 미개방 (missing keys / old file)', () => {
  const board = buildSlopeBoard(
    make({
      status: 'partial',
      slopes: [{ name: '블루스', level: '초심' }, { name: '발라드', level: '초급' }],
    }),
    TODAY,
  )
  expect(board?.preseason).toBe(false) // 개장한 곳이라 '올 시즌 오픈 전'이 아니다
  expect(board?.openCount).toBe(0)
  expect(board?.total).toBe(2)
  expect(board?.groups.flatMap((g) => g.chips).map((c) => c.status)).toEqual(['unknown', 'unknown'])
})

test('a failed fetch still shows the official course list all closed when there is one', () => {
  const catalog = [{ name: 'I', level: '초급' }]
  const failed = make({ status: 'error', slopes: [] })
  expect(buildSlopeBoard(failed, TODAY, undefined, catalog)?.groups[0].chips[0]).toEqual({ name: 'I', status: 'closed', nightOnly: false })
  expect(buildSlopeBoard(failed, TODAY)).toBeNull()
})

test('catalog levels fill live rows that have no level of their own (jisan)', () => {
  const catalog = [{ name: '2', level: '중급' }, { name: '7', level: '중상급' }]
  const board = buildSlopeBoard(
    make({ sourceDate: '2026-03-01', slopes: [{ name: '2', slot: '주간', state: 'OPEN' }, { name: '7', slot: '주간', state: 'OPEN' }] }),
    TODAY,
    undefined,
    catalog,
  )
  expect(board?.groups.map((g) => [g.level, g.chips.map((c) => c.name)])).toEqual([
    ['중급', ['2']],
    ['중상급', ['7']],
  ])
})

test('official slope catalog fills in when the live feed has no list yet (gangchon before opening)', () => {
  const catalog = [
    { name: '래빗', level: '초급' },
    { name: '재규어', level: '최상급' },
  ]
  // 개장 전(수집값이 지난 시즌)에는 공식 코스 목록을 '전부 미개방'으로 보여 준다.
  const empty = make({ status: 'partial', sourceDate: '2026-03-01', slopes: [] })
  expect(buildSlopeBoard(empty, TODAY, undefined, catalog)).toEqual({
    openCount: 0,
    total: 2,
    preseason: true,
    groups: [
      { level: '초급', chips: [{ name: '래빗', status: 'closed', nightOnly: false }] },
      { level: '최상급', chips: [{ name: '재규어', status: 'closed', nightOnly: false }] },
    ],
    hours: [],
  })
  expect(buildSlopeBoard(undefined, TODAY, undefined, catalog)?.total).toBe(2) // 수집 안 하는 곳도 목록은 보인다
  // 실시간 목록이 들어오면 그걸 쓴다(카탈로그는 비어 있을 때만).
  const live = make({ sourceDate: TODAY, slopes: [{ name: '래빗', level: '초급', day: 'OPEN' }] })
  expect(buildSlopeBoard(live, TODAY, undefined, catalog)?.total).toBe(1)
})

test('yesterday data (before the morning collection) keeps the real state and shows its date, not "preseason"', () => {
  // 2026-11-27 새벽: 용평 값이 11-26 기준이라 "올 시즌 오픈 전 + 전부 미개방"으로 잘못 보였다.
  const yesterday = make({ sourceDate: '2026-11-24', slopes: [{ name: '핑크', day: 'OPEN' }, { name: '옐로우', day: 'CLOSE' }] })
  const board = buildSlopeBoard(yesterday, TODAY)
  expect(board?.preseason).toBe(false)
  expect(board?.openCount).toBe(1)
  expect(board?.asOf).toBe('2026-11-24')
  expect(buildSlopeBoard(make({ sourceDate: TODAY, slopes: [{ name: 'a', day: 'OPEN' }] }), TODAY)?.asOf).toBeUndefined()
})

test('the basis-date line says whose date it is and whether today\'s values are up yet', () => {
  // 2026-12-01 11:21 KST: 강촌 값이 어제(11/30) 것 — 아침 8시는 이미 지났으니 '아직 안 올라왔다'.
  const lateMorning = new Date('2026-12-01T02:21:00Z')
  expect(asOfLine('2026-11-30', lateMorning)).toBe('어제(11월 30일) 기준 현황이에요. 오늘 현황은 아직 안 올라왔어요.')
  // 아침 8시 전에는 오늘 값이 아침에 올라온다고 알려 준다.
  const beforeEight = new Date('2026-11-30T22:30:00Z') // 12-01 07:30 KST
  expect(asOfLine('2026-11-30', beforeEight)).toBe('어제(11월 30일) 기준 현황이에요. 오늘 현황은 아침 8시쯤 바뀌어요.')
  // 이틀 이상 지난 값은 날짜만 말하고, 기준일이 없으면 줄 자체가 없다.
  expect(asOfLine('2026-11-28', lateMorning)).toBe('11월 28일 기준 현황이에요. 오늘 현황은 아직 안 올라왔어요.')
  expect(asOfLine(undefined, lateMorning)).toBeNull()
})

test('manual notes merge into a collected timetable: the 야간 run stays off until its notice date and turns on by itself', () => {
  // 모나용평: 수집값(slopes.json)에 야간 18:00~22:00 줄이 오고, 시작일은 개장 공지(12/4)로만 안다(2026-11-29).
  const collected = [
    { label: '주간', value: '08:30~16:30' },
    { label: '정설', value: '16:30~18:00' },
    { label: '야간', value: '18:00~22:00' },
  ]
  const manual = [{ label: '야간', value: '18:00~22:00', from: '2026-12-04', offNote: '12월 4일부터' }]
  const merged = withManualHours(collected, manual)
  expect(merged.map((h) => h.value)).toEqual(['08:30~16:30', '16:30~18:00', '18:00~22:00']) // 시간 값은 수집값 그대로
  expect(merged[2]).toMatchObject({ from: '2026-12-04', offNote: '12월 4일부터' })
  expect(merged[0].from).toBeUndefined() // 라벨이 맞는 줄에만 붙는다
  // 시작일 전에는 미운영, 그날부터는 당일 야간 슬로프가 열렸는지로 정해진다.
  expect(withOffLines(merged, '2026-11-29', { closed: false, nightOpen: false })[2]).toMatchObject({ off: true, offNote: '12월 4일부터' })
  expect(withOffLines(merged, '2026-12-04', { closed: false, nightOpen: false })[2].off).toBe(true)
  expect(withOffLines(merged, '2026-12-04', { closed: false, nightOpen: true })[2].off).toBe(false)
  // 수집값이 없으면 손입력 시간표를, 손입력이 없으면 수집값을 그대로 쓴다.
  expect(withManualHours(undefined, manual)).toEqual(manual)
  const kept = withManualHours(collected, [{ label: '주간', value: '09:00~17:00' }])
  expect(kept.map((h) => h.value)).toEqual(['08:30~16:30', '16:30~18:00', '18:00~22:00']) // 수집값이 있으면 시간 값은 수집값
})

test('a band only the notice knows (휘닉스 심야) is appended after the collected rows', () => {
  // 휘닉스: 수집값은 주간·정설·야간 세 줄뿐이고, 심야 22:00~23:40은 공지(12/25~ 금·토)로만 안다(2026-11-29).
  const collected = [
    { label: '주간', value: '09:00~16:00' },
    { label: '정설', value: '16:00~18:00' },
    { label: '야간', value: '18:00~22:00' },
  ]
  const manual = [
    { label: '주간', value: '09:00~16:00' },
    { label: '정설', value: '16:00~18:00' },
    { label: '야간', value: '18:00~22:00', from: '2026-12-04', offNote: '12월 4일부터' },
    { label: '심야', value: '22:00~23:40', from: '2026-12-25', offNote: '12월 25일부터', note: '금·토 · 12/31 제외' },
  ]
  const merged = withManualHours(collected, manual)
  expect(merged.map((h) => h.label)).toEqual(['주간', '정설', '야간', '심야']) // 같은 라벨은 수집값 줄, 없는 라벨만 뒤에 붙는다
  expect(merged[3]).toMatchObject({ value: '22:00~23:40', from: '2026-12-25', offNote: '12월 25일부터', note: '금·토 · 12/31 제외' })
  const lines = withOffLines(merged, '2026-11-29', { closed: false, nightOpen: false })
  expect(lines.map((h) => h.off)).toEqual([false, false, true, true])
  expect(lines[3].offNote).toBe('12월 25일부터')
  const after = withOffLines(merged, '2026-12-26', { closed: false, nightOpen: true })
  expect(after[3]).toMatchObject({ off: false, note: '금·토 · 12/31 제외' }) // 시작일이 지나면 기간·요일 안내가 남는다
})

test('a notice note (요일·기간) reaches the cell even when the feed already has that band', () => {
  // 무주 야간 '개장 초기(12/10까지) 금·토 운영', 지산 심야 '12월 20일 전후~2월 중순'처럼 공지에만 있는 안내.
  const collected = [
    { label: '주간', value: '09:00~16:00' },
    { label: '야간', value: '18:00~22:00' },
  ]
  const merged = withManualHours(collected, [
    { label: '야간', value: '18:00~22:00', note: '개장 초기(12/10까지) 금·토 운영' },
  ])
  expect(merged[1].note).toBe('개장 초기(12/10까지) 금·토 운영')
  expect(withOffLines(merged, '2026-11-29', { closed: false, nightOpen: false })[1]).toMatchObject({
    off: true,
    note: '개장 초기(12/10까지) 금·토 운영',
  })
})

test('manual hours: a run whose start date has not come is shown as off, and turns on by itself on that day', () => {
  const hours = [
    { label: '주간', value: '09:00~17:00' },
    { label: '야간', value: '18:30~22:00', from: '2026-12-04' },
    { label: '심야', value: '23:00~03:00', off: true, note: '월요일 제외' },
  ]
  expect(withOffLines(hours, '2026-11-29').map((h) => h.off)).toEqual([false, true, true])
  expect(withOffLines(hours, '2026-12-04').map((h) => h.off)).toEqual([false, false, true])
  expect(withOffLines(hours, '2026-12-04')[2].note).toBe('월요일 제외') // 안내 문구는 그대로 남는다
  expect(withOffLines(undefined, '2026-11-29')).toEqual([])
})

// ── 개장 전에는 주간·정설까지 미운영, 운영 중이면 당일 주·야간 운영 여부에 맞춘다(2026-11-29 사용자 요청) ──

const HOURS = [
  { label: '주간', value: '09:00~16:00' },
  { label: '정설', value: '16:00~18:00' },
  { label: '야간', value: '18:00~22:00', note: '금·토 운영' },
]

const offOf = (hours: SlopeHour[], signals: Parameters<typeof withOffLines>[2]) =>
  withOffLines(hours, TODAY, signals).map((h) => h.off)

test('a resort before its announced opening day greys every time band, and turns them on by itself on that day', () => {
  // 웰리힐리: 개장 공지 12/4 09:00 → 그 전에는 주간·정설·야간 모두 미운영.
  const upcoming = [{ name: '스키장', date: '2026-12-04', time: '09:00' }]
  const hours = [{ label: '주간', value: '09:00~16:30' }, { label: '정설', value: '16:30~18:30' }, ...HOURS.slice(2)]
  expect(operatingSignals(null, undefined, TODAY, { upcoming })).toEqual({ closed: true })
  expect(offOf(hours, operatingSignals(null, undefined, TODAY, { upcoming }))).toEqual([true, true, true])
  // 개장일이 되면 수집이 돌기 전이라도 켜진다.
  const opening = '2026-12-04'
  expect(offOf(hours, operatingSignals(null, undefined, opening, { upcoming }))).toEqual([false, false, false])
})

test('an operating resort keeps 주간·정설 on and greys 야간 on a day without night slopes', () => {
  const sunday = make({ sourceDate: TODAY, nightOpen: false, slopes: [{ name: '스피츠 하단', day: 'OPEN', night: 'CLOSE' }] })
  expect(offOf(HOURS, operatingSignals(buildSlopeBoard(sunday, TODAY), sunday, TODAY))).toEqual([false, false, true])
  // 야간 슬로프가 열린 날은 야간 줄을 켠다.
  const saturday = make({ sourceDate: TODAY, nightOpen: true, slopes: [{ name: '스피츠 하단', day: 'OPEN', night: 'OPEN' }] })
  expect(offOf(HOURS, operatingSignals(buildSlopeBoard(saturday, TODAY), saturday, TODAY))).toEqual([false, false, false])
})

test('when only night slopes are open the 주간 line is off and 야간 is on', () => {
  const entry = make({ sourceDate: TODAY, slopes: [{ name: '레드', day: 'CLOSE', night: 'OPEN' }] })
  expect(offOf(HOURS, operatingSignals(buildSlopeBoard(entry, TODAY), entry, TODAY))).toEqual([true, false, false])
})

test('last season values (지산) and a stale API (오크밸리) are never taken as operating', () => {
  const jisan = make({ status: 'ok', sourceDate: '2026-03-01', slopes: [{ name: '1 (레몬)', day: 'OPEN', night: 'CLOSE' }] })
  expect(operatingSignals(buildSlopeBoard(jisan, TODAY), jisan, TODAY)).toEqual({ closed: true })
  // 개장 전인데 API가 지난 시즌 기본값(전 코스 open)을 주는 곳 — OPEN을 믿으면 안 된다.
  const oak = make({ status: 'stale', slopes: [{ name: 'I', day: 'OPEN' }] })
  expect(operatingSignals(buildSlopeBoard(oak, TODAY), oak, TODAY)).toEqual({ closed: true })
})

// 2026-12-14 정정: 오크밸리 개장 목표일은 12월 24일(목) — 공식 공지 id 3511327(기상·제설 상황에 따라 변경될 수 있음).
// 개장 전·개장 목표일 주간에 지난 시즌 API 잔여값(I·G·F open)이 '운영 중'으로 새면 안 된다.
test('오크밸리 개장 전·목표일(12/24)에는 지난 시즌 값이 새지 않고 그날부터 시간표가 켜진다', () => {
  const oakvalley = resorts.find((r) => r.id === 'oakvalley')!
  const stale = make({
    id: 'oakvalley',
    status: 'stale',
    slopes: [{ name: 'I', day: 'OPEN' }, { name: 'F', day: 'OPEN' }, { name: 'G', day: 'OPEN' }],
  })
  const hours = oakvalley.hours ?? []
  const render = (today: string, entry: ResortSlopeStatus) => {
    const board = buildSlopeBoard(entry, today, oakvalley.upcoming, oakvalley.slopeCatalog)
    return { board, lines: withOffLines(hours, today, operatingSignals(board, entry, today, oakvalley)) }
  }

  // 개장 전(12/23): 주간·정설·야간 모두 미운영 + 시작일 안내.
  const before = render('2026-12-23', stale)
  expect(before.board?.preseason).toBe(true)
  expect(before.board?.openCount).toBe(0)
  expect(before.lines.map((h) => h.off)).toEqual([true, true, true])
  expect(before.lines.map((h) => h.offNote)).toEqual(['12/24부터', '12/24부터', '12/24부터'])

  // 개장 목표일(12/24)에도 지난 시즌 잔여값은 미개방·미운영이다.
  const opening = render('2026-12-24', stale)
  expect(opening.board?.preseason).toBe(true)
  expect(opening.board?.openCount).toBe(0)
  expect(operatingSignals(opening.board ?? null, stale, '2026-12-24', oakvalley)).toEqual({ closed: true })
  expect(opening.lines.map((h) => h.off)).toEqual([true, true, true])

  // 다음 날(12/25)부터 이번 시즌 값으로 주간·정설이 켜지고, 야간은 그날 야간 슬로프가 열렸는지에 따른다.
  const live = make({ id: 'oakvalley', status: 'ok', sourceDate: '2026-12-25', nightOpen: false, slopes: [{ name: 'I', day: 'OPEN' }] })
  expect(render('2026-12-25', live).lines.map((h) => h.off)).toEqual([false, false, true])
})

test('this season with every slope closed is not operating, but missing state values leave the timetable alone', () => {
  const konjiam = make({ sourceDate: null, slopes: [{ name: '그램', day: 'CLOSE', night: 'CLOSE' }] })
  expect(operatingSignals(buildSlopeBoard(konjiam, TODAY), konjiam, TODAY)).toEqual({ closed: true })
  // 상태 칸 자체가 없는 자료(옛 파일·사이트 개편)는 '전부 미개방'으로 단정하지 않는다.
  const unknown = make({ status: 'partial', slopes: [{ name: '블루스' }] })
  expect(operatingSignals(buildSlopeBoard(unknown, TODAY), unknown, TODAY)).toEqual({ closed: false })
  // 수집이 실패한 날도 시간표를 회색으로 만들지 않는다.
  expect(operatingSignals(null, make({ status: 'error' }), TODAY)).toEqual({ closed: false })
})

// 2026-12-08: 비발디파크 임시 휴장 — 전 슬로프가 CLOSE인데 suspendedSlopes(['재즈']) 때문에 한 칩이 '임시중단'이 되면서
// '전부 닫힘' 판정을 빠져나가 주간·정설이 켜진 채로 남았다. '임시중단'도 닫힌 상태로 센다.
test('a resort closed for a temporary shutdown still counts 임시중단 chips as closed and greys every time band', () => {
  const vivaldiHours = [
    { label: '주간', value: '09:00~17:30' },
    { label: '정설', value: '17:30~19:00' },
    { label: '야간', value: '19:00~23:00' },
    { label: '심야', value: '23:00~03:00', from: '2026-12-18', note: '12/18~2/13 · 월요일 제외' },
  ]
  const shutdown = make({
    sourceDate: TODAY,
    nightOpen: false,
    slopes: [
      { name: '블루스', level: '초심', day: 'CLOSE', night: 'CLOSE' },
      { name: '재즈', level: '중급', day: 'CLOSE', night: 'CLOSE' },
      { name: '락(미운영)', level: '최상급', day: 'CLOSE', night: 'CLOSE' },
    ],
  })
  const board = buildSlopeBoard(shutdown, TODAY, undefined, undefined, undefined, ['재즈'])
  expect(board?.groups.flatMap((g) => g.chips).map((c) => c.status)).toEqual(['closed', 'suspended', 'closed'])
  expect(operatingSignals(board, shutdown, TODAY)).toEqual({ closed: true })
  expect(offOf(vivaldiHours, operatingSignals(board, shutdown, TODAY))).toEqual([true, true, true, true])
  // 재개되면(수집값이 OPEN으로 돌아오면) 손입력을 지우지 않아도 저절로 켜진다.
  const reopened = make({
    sourceDate: TODAY,
    nightOpen: false,
    slopes: [
      { name: '블루스', level: '초심', day: 'OPEN', night: 'CLOSE' },
      { name: '재즈', level: '중급', day: 'OPEN', night: 'CLOSE' },
    ],
  })
  const reopenedBoard = buildSlopeBoard(reopened, TODAY, undefined, undefined, undefined, ['재즈'])
  expect(operatingSignals(reopenedBoard, reopened, TODAY)).toMatchObject({ closed: false })
  expect(offOf(vivaldiHours, operatingSignals(reopenedBoard, reopened, TODAY))).toEqual([false, false, true, true])
})

test('a preopen resort (개장일 미공지) turns operating by itself once a slope shows up open', () => {
  const resort = { preopen: true }
  expect(operatingSignals(null, undefined, TODAY, resort)).toEqual({ closed: true })
  const open = make({ sourceDate: TODAY, slopes: [{ name: '알파', day: 'OPEN', night: 'CLOSE' }] })
  expect(operatingSignals(buildSlopeBoard(open, TODAY), open, TODAY, resort)).toEqual({
    closed: false,
    dayOpen: true,
    nightOpen: undefined,
  })
})

test('an empty official list with a notice (강촌) shows the notice slopes open and the rest closed', () => {
  const catalog = [
    { name: '래빗', level: '초급' },
    { name: '팬더', level: '초급' },
    { name: '드래곤', level: '중급' },
    { name: '제브라', level: '중급' },
  ]
  const notice = { from: '2026-11-28', slopes: ['팬더', '래빗', '제브라'] }
  const day = '2026-11-29' // 개장(11/28) 다음 날
  const board = buildSlopeBoard(make({ status: 'partial', sourceDate: day, slopes: [] }), day, undefined, catalog, notice)

  expect(board?.preseason).toBe(false) // 개장일이 지났으니 '올 시즌 오픈 전'이 아니다
  expect(board?.byNotice).toBe(true)
  expect(board?.openCount).toBe(3)
  expect(board?.total).toBe(4)
  expect(board?.groups.flatMap((g) => g.chips).map((c) => [c.name, c.status])).toEqual([
    ['래빗', 'open'],
    ['팬더', 'open'],
    ['드래곤', 'closed'],
    ['제브라', 'open'],
  ])
  // 개장일 전에는 공지 기준을 쓰지 않는다(그때는 '오픈 전').
  const before = buildSlopeBoard(make({ status: 'partial', sourceDate: TODAY, slopes: [] }), '2026-11-27', undefined, catalog, notice)
  expect(before?.byNotice).toBeUndefined()
  expect(before?.preseason).toBe(true)
})

// 2026-12-04 웰리힐리: 개장 공지 기준으로 보여 주는 중에 D+(12/5 오픈 예정)를 올렸다.
// 공지 목록에 없는 슬로프라도 오픈 예정이면 회색 '미개방'이 아니라 노란 '개방 예정'이어야 한다.
test('a slope that is only upcoming shows as upcoming inside the notice list, not as closed', () => {
  const catalog = [
    { name: 'D1', level: '초급' },
    { name: 'D+', level: '초급' },
    { name: 'B2', level: '중급' },
  ]
  const notice = { from: '2026-12-04', slopes: ['D1', 'B2'] }
  const upcoming = [{ name: 'D+', date: '2026-12-05' }]
  const entry = make({ status: 'partial', sourceDate: '2026-12-04', slopes: [] })
  const board = buildSlopeBoard(entry, '2026-12-04', upcoming, catalog, notice)

  expect(board?.byNotice).toBe(true)
  expect(board?.openCount).toBe(2)
  expect(board?.groups.flatMap((g) => g.chips).map((c) => [c.name, c.status])).toEqual([
    ['D1', 'open'],
    ['D+', 'upcoming'],
    ['B2', 'open'],
  ])
  // 안내 문구도 함께 나간다. 오픈 당일(12/5)부터는 문구가 빠진다(칩은 개방될 때까지 '개방 예정').
  expect(formatUpcoming(upcoming, '2026-12-04', board)).toEqual(['D+ 12월 5일 오픈 예정'])
  expect(formatUpcoming(upcoming, '2026-12-05', board)).toEqual([])
})

test('the notice list is ignored as soon as the official site reports slopes of its own', () => {
  const catalog = [{ name: '팬더', level: '초급' }, { name: '래빗', level: '초급' }, { name: '드래곤', level: '중급' }]
  const notice = { from: '2026-11-28', slopes: ['팬더', '래빗'] }
  const live = make({ sourceDate: TODAY, slopes: [{ name: '드래곤', day: 'OPEN' }] })
  const board = buildSlopeBoard(live, TODAY, undefined, catalog, notice)
  expect(board?.byNotice).toBeUndefined()
  expect(board?.groups.flatMap((g) => g.chips).map((c) => [c.name, c.status])).toEqual([
    ['드래곤', 'open'],
  ])
})

test('a promo line disappears once the slope that ends it opens', () => {
  const catalog = [{ name: '드래곤', level: '중급' }, { name: '래빗', level: '초급' }]
  const promo = { text: '11월 29일~드래곤 슬로프 개장 전까지 리프트·장비 대여 50% 할인', untilSlope: '드래곤' }
  const notice = { from: '2026-11-28', slopes: ['래빗'] }
  const open = buildSlopeBoard(make({ status: 'partial', sourceDate: TODAY, slopes: [] }), TODAY, undefined, catalog, notice)
  expect(formatPromo(promo, open, TODAY)).toBe(promo.text)

  const live = make({ sourceDate: TODAY, slopes: [{ name: '드래곤', day: 'OPEN' }, { name: '래빗', day: 'OPEN' }] })
  expect(formatPromo(promo, buildSlopeBoard(live, TODAY), TODAY)).toBeNull()
  expect(formatPromo(undefined, open, TODAY)).toBeNull()
})

// 개장일 하루짜리 특가처럼 날짜로 끝나는 안내(2026-12-01 사용자 승인, 웰리힐리 12/4).
test('an end date keeps a promo visible through that day, then hides it from the next day', () => {
  const promo = { text: '12월 4일(금) 개장 특가', untilDate: '2026-12-04' }
  expect(formatPromo(promo, null, '2026-12-01')).toBe(promo.text)
  expect(formatPromo(promo, null, '2026-12-04')).toBe(promo.text) // 특가 당일까지는 보인다
  expect(formatPromo(promo, null, '2026-12-05')).toBeNull() // 12/5 0시(KST)부터 사라진다
  // 날짜 조건이 없으면 오늘이 언제든 그대로 보인다(강촌처럼 슬로프 개장으로만 끝나는 안내).
  expect(formatPromo({ text: '상시 할인' }, null, '2027-02-01')).toBe('상시 할인')
})

test('a promo ends at whichever comes first, the slope opening or its end date', () => {
  const promo = { text: '브라보 개장 전까지 50% 할인', untilSlope: '브라보', untilDate: '2026-12-20' }
  const rows = (bravo: string) => make({ sourceDate: TODAY, slopes: [{ name: '알파', day: 'OPEN' }, { name: '브라보', day: bravo }] })
  const closed = buildSlopeBoard(rows('CLOSE'), TODAY)
  expect(formatPromo(promo, closed, '2026-12-01')).toBe(promo.text)
  expect(formatPromo(promo, buildSlopeBoard(rows('OPEN'), TODAY), '2026-12-01')).toBeNull() // 슬로프가 먼저 열리면 날짜 전이라도 빠진다
  expect(formatPromo(promo, closed, '2026-12-21')).toBeNull() // 날짜가 지나도 빠진다
})

// 웰리힐리 공홈 '월별 운영일정' 달력(2026년 12월, 사용자 캡처 2026-12-01): 날짜별 주간·야간·심야.
const WELLI_DEC = {
  month: '2026-12',
  summary: '12월 운영일정',
  ranges: [
    { from: '2026-12-04', to: '2026-12-05', day: true, night: true },
    { from: '2026-12-06', to: '2026-12-10', day: true, night: false },
    { from: '2026-12-11', to: '2026-12-24', day: true, night: true },
    { from: '2026-12-25', to: '2026-12-26', day: true, night: true, dawn: true },
    { from: '2026-12-27', to: '2026-12-31', day: true, night: true },
  ],
}

test('월별 운영일정: 날짜마다 오늘 운영하는 시간대가 달라진다', () => {
  expect(dayPlan(WELLI_DEC, '2026-12-04')).toEqual({ day: true, night: true, dawn: false })
  expect(dayPlan(WELLI_DEC, '2026-12-06')).toEqual({ day: true, night: false, dawn: false }) // 주간만
  expect(dayPlan(WELLI_DEC, '2026-12-10')).toEqual({ day: true, night: false, dawn: false })
  expect(dayPlan(WELLI_DEC, '2026-12-11')).toEqual({ day: true, night: true, dawn: false }) // 야간 재개
  expect(dayPlan(WELLI_DEC, '2026-12-25')).toEqual({ day: true, night: true, dawn: true }) // 심야
  expect(dayPlan(WELLI_DEC, '2026-12-26')).toEqual({ day: true, night: true, dawn: true })
  expect(dayPlan(WELLI_DEC, '2026-12-27')).toEqual({ day: true, night: true, dawn: false })
})

test('월별 운영일정: 달력에 없는 날·다른 달은 아무것도 정하지 않는다', () => {
  expect(dayPlan(WELLI_DEC, '2026-12-03')).toBeNull() // 개장 전(달력에 비어 있다)
  expect(dayPlan(WELLI_DEC, '2027-01-05')).toBeNull() // 다른 달 — 다음 달 달력이 오면 그때 반영한다
  expect(dayPlan(undefined, '2026-12-11')).toBeNull()
})

test('월별 운영일정: 오늘 운영 시간대를 한 줄로 알려 준다', () => {
  expect(dayPlanLine(WELLI_DEC, '2026-12-04')).toBe('오늘은 주간·야간 운영해요')
  expect(dayPlanLine(WELLI_DEC, '2026-12-07')).toBe('오늘은 주간만 운영해요')
  expect(dayPlanLine(WELLI_DEC, '2026-12-25')).toBe('오늘은 주간·야간·심야 운영해요')
  expect(dayPlanLine(WELLI_DEC, '2026-12-03')).toBeNull()
})

test('월별 운영일정: 주간만 운영하는 날 야간 줄은 미운영, 시작일 안내는 지운다', () => {
  // 웰리힐리 12/4 개장 공지의 야간 줄(18:30~22:00, 12월 4일부터). 달력이 이유를 말해 주는 날에는
  // '12월 4일부터'를 붙이지 않는다(12/6~10이 '미운영 · 12월 4일부터'로 보이면 안 된다).
  const hours: SlopeHour[] = [
    { label: '주간', value: '09:00~16:30' },
    { label: '정설', value: '16:30~18:30' },
    { label: '야간', value: '18:30~22:00', from: '2026-12-04', offNote: '12월 4일부터' },
  ]
  const planOf = (today: string) => dayPlan(WELLI_DEC, today)
  const sat = withOffLines(hours, '2026-12-07', { closed: false }, planOf('2026-12-07'))
  expect(sat.map((h) => h.off)).toEqual([false, false, true])
  expect(sat[2].offNote).toBeUndefined() // 달력이 이유를 말한다
  const fri = withOffLines(hours, '2026-12-11', { closed: false }, planOf('2026-12-11'))
  expect(fri.map((h) => h.off)).toEqual([false, false, false])
  // 개장 전(12/1~3)은 개장일 전이라 그대로 '12월 4일부터'
  const before = withOffLines(hours, '2026-12-02', { closed: true })
  expect(before[2]).toMatchObject({ off: true, offNote: '12월 4일부터' })
})

test('월별 운영일정: 달력에 심야가 있는 날만 심야 줄을 켠다', () => {
  const hours: SlopeHour[] = [
    { label: '야간', value: '18:30~22:00' },
    { label: '심야', value: '22:30~24:00' },
  ]
  const plan = (today: string) => dayPlan(WELLI_DEC, today)
  expect(withOffLines(hours, '2026-12-25', { closed: false }, plan('2026-12-25')).map((h) => h.off)).toEqual([false, false])
  expect(withOffLines(hours, '2026-12-27', { closed: false }, plan('2026-12-27')).map((h) => h.off)).toEqual([false, true])
})

// 비발디: 수집값은 주간·야간만 주고, 정설·심야는 공지(cams.ts hours)에만 있다.
// 화면 순서는 공지 순서(주간 → 정설 → 야간 → 심야)를 따라야 한다(2026-12-01 라이브에서 정설이 야간 뒤로 밀렸다).
test('공지에만 있는 시간대는 그 자리에 끼어 들어간다(주간·정설·야간·심야 순)', () => {
  const collected = [
    { label: '주간', value: '09:00~17:30' },
    { label: '야간', value: '19:00~23:00' },
  ]
  const manual = [
    { label: '주간', value: '09:00~17:30' },
    { label: '정설', value: '17:30~19:00' },
    { label: '야간', value: '19:00~23:00' },
    { label: '심야', value: '23:00~03:00', from: '2026-12-18' },
  ]
  expect(withManualHours(collected, manual).map((h) => h.label)).toEqual(['주간', '정설', '야간', '심야'])
})
