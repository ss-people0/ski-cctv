import { expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { resorts } from './cams'
import { dayPlan, dayPlanLine, formatPromo, formatUpcoming, withOffLines } from './slopeStatus'

// X6+ 통합시즌권은 26/27 시즌 6개 스키장만 들어간다(2026-11-30 사용자 확인).
// 배지는 이 값을 보고 붙으므로, 목록에 6곳 밖의 스키장이 끼면 여기서 먼저 걸린다.
test('X6+ 통합시즌권은 용평·하이원·지산·웰리힐리·강촌·알펜시아 6곳에만 붙는다', () => {
  const pass = resorts.filter((r) => r.seasonPass).map((r) => r.id)
  expect(pass).toEqual(['yongpyong', 'jisan', 'high1', 'wellihilli', 'alpensia', 'gangchon'])
  // 나머지 7곳(휘닉스·비발디·무주·오투·곤지암·오크밸리·에덴밸리)은 비어 있다.
  expect(resorts.length).toBe(13)
  expect(pass).toHaveLength(6)
  for (const resort of resorts) {
    if (pass.includes(resort.id)) expect(resort.seasonPass).toBe('X6+')
    else expect(resort.seasonPass).toBeUndefined()
  }
})

// 손으로 넣는 오픈 예정 데이터가 화면 문구까지 제대로 이어지는지 확인한다.
test('오픈 예정은 날짜와 시각을 함께 보여준다', () => {
  expect(formatUpcoming([{ name: '스키장', date: '2026-12-04', time: '09:00' }], '2026-12-02')).toEqual([
    '스키장 12월 4일 09:00 오픈 예정',
  ])
})

// 2026-12-04 사용자 지시로 칩은 그대로 두고 하단만 개방이라는 사실을 season 문구로 알렸는데,
// 2026-12-11 공식 현황에서 제브라(호스/제브라)가 CLOSE로 내려와 문구를 '팬더·래빗'으로 줄였다(칩이 사실을 보여 준다).
// 2026-12-15: 12/14 공식 공지로 래빗(A리프트)만 운영 — 팬더는 수집기가 임시중단으로 표시하고 문구도 래빗만 적는다.
// 2026-12-19: 공식 슬로프 오픈 현황 API가 팬더를 12/19~20(토·일) OPEN으로 내려(12/14~18은 CLOSE) 문구를 주말·평일로 나눠 적는다.
test('엘리시안강촌은 지금 열린 슬로프만 문구로 알린다(제브라 하단 안내는 닫혀 빠짐)', () => {
  const gangchon = resorts.find((r) => r.id === 'gangchon')!
  expect(gangchon.season).toBe('주말(토·일) 팬더·래빗 운영 · 평일은 래빗만')
  expect(gangchon.noticeOpen?.slopes).toEqual(['팬더', '래빗', '제브라'])
})

// 2026-12-18 공식 인스타그램(@yongpyongresort_official, https://www.instagram.com/p/DhE4urvyXq_/):
//   본문 "[❄SLOPE OPEN❄] 2026.12.21.Mon. 08:30AM RED PARADISE, OPEN" → 레드파라다이스 12/21 08:30 확정.
//   공식 고정 댓글: 다음은 메가그린이고 "최대한 12/24까지는 오픈하는걸 목표" — 확정 날짜가 아니며 확정되면 따로 공지한다.
// → 레드파라다이스는 날짜+시각, 메가그린은 사용자 방침대로 주차 표기('12월 4주차', date는 목표일 12/24)로 담는다.
test('모나용평 오픈 예정은 레드파라다이스 12/21 08:30·메가그린 12월 4주차(목표)다', () => {
  const yongpyong = resorts.find((r) => r.id === 'yongpyong')!
  expect(yongpyong.upcoming).toEqual([
    { name: '레드파라다이스', date: '2026-12-21', time: '08:30' },
    { name: '메가그린', date: '2026-12-24', label: '12월 4주차' },
  ])
  expect(formatUpcoming(yongpyong.upcoming, '2026-12-18')).toEqual([
    '레드파라다이스 12월 21일 08:30 오픈 예정',
    '메가그린 12월 4주차 오픈 예정',
  ])
  // 레드파라다이스는 오픈 당일(12/21) 문구가 빠지고, 메가그린은 목표일(12/24)부터 빠진다.
  expect(formatUpcoming(yongpyong.upcoming, '2026-12-21')).toEqual(['메가그린 12월 4주차 오픈 예정'])
  expect(formatUpcoming(yongpyong.upcoming, '2026-12-24')).toEqual([])
})

// 오픈 예정 이름도 공식 슬로프 현황(slopes.json) 표기와 글자까지 같아야 칩에 '◷ 개방 예정'이 붙는다(모나용평 2026-12-18).
test('모나용평 오픈 예정 이름은 공식 슬로프 현황 표기와 같다', () => {
  const file = JSON.parse(readFileSync('public/data/slopes.json', 'utf8')) as {
    resorts: { id: string; slopes: { name: string }[] }[]
  }
  const yongpyong = resorts.find((r) => r.id === 'yongpyong')!
  const entry = file.resorts.find((r) => r.id === 'yongpyong')!
  const names = new Set(entry.slopes.map((s) => s.name))
  expect(yongpyong.upcoming?.map((u) => u.name)).toEqual(['레드파라다이스', '메가그린'])
  for (const u of yongpyong.upcoming ?? []) expect(names.has(u.name), u.name).toBe(true)
})

// 2026-12-02 기준으로 이미 지난 오픈 예정 공지를 데이터에 남기지 않는다(날짜가 지나도 이 검사는 그대로 유효).
test('지난 날짜의 오픈 예정 공지는 남기지 않는다', () => {
  const past = resorts.flatMap((r) => (r.upcoming ?? []).filter((u) => u.date < '2026-12-02'))
  expect(past).toEqual([])
})

// 2026-12-04: 웰리힐리·휘닉스가 모두 개장해 시각이 붙은 오픈 예정이 없어졌다. 형식은 함수로 계속 지킨다.
test('오픈 예정 시각은 HH:MM 형식으로만 적는다', () => {
  expect(formatUpcoming([{ name: '스키장', date: '2026-12-04', time: '09:00' }], '2026-12-01')).toEqual([
    '스키장 12월 4일 09:00 오픈 예정',
  ])
  const times = resorts.flatMap((r) => (r.upcoming ?? []).map((u) => u.time).filter((t): t is string => t != null))
  for (const time of times) expect(time).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/)
})

test('오픈 예정 날짜는 YYYY-MM-DD 형식으로만 적는다', () => {
  const dates = resorts.flatMap((r) => (r.upcoming ?? []).map((u) => u.date))
  expect(dates.length).toBeGreaterThan(0)
  for (const date of dates) expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
})

test('시각이 없는 개장 공지는 날짜만 보여준다', () => {
  expect(formatUpcoming([{ name: '스키장', date: '2026-11-28' }], '2026-11-27')).toEqual(['스키장 11월 28일 오픈 예정'])
})

// 2026-12-04 사용자가 공유한 하이원 26/27 슬로프 오픈 계획서: 3차는 제우스Ⅲ·아테나Ⅱ.
// 2026-12-07 공식 공지 「슬로프 운영 변경안내」가 3차를 '2026년 12월 3주차'로 밀었다.
// 2026-12-14 공식 인스타 재안내: 3차 아테나2 = 12월 20일(일) 주·야간 / 제우스3 = 12월 4주차.
//   → 날짜가 확정된 아테나는 날짜로, 주차만 나온 제우스Ⅲ는 label로 적는다(date = 그 주 마지막 날 12/27).
// 4차 이후는 "하나씩만 공개" 요청대로 아직 넣지 않는다.
test('하이원 3차 오픈 예정은 아테나Ⅱ 12/20·제우스Ⅲ 12월 4주차로 담는다', () => {
  const high1 = resorts.find((r) => r.id === 'high1')!
  expect(high1.upcoming).toEqual([
    { name: '아테나Ⅱ', date: '2026-12-20' },
    { name: '제우스Ⅲ', date: '2026-12-27', label: '12월 4주차' },
  ])
  expect(formatUpcoming(high1.upcoming, '2026-12-15')).toEqual([
    '아테나Ⅱ 12월 20일 오픈 예정',
    '제우스Ⅲ 12월 4주차 오픈 예정',
  ])
  // 아테나Ⅱ는 오픈 당일(12/20)부터 문구가 저절로 빠지고, 제우스Ⅲ는 그 주가 끝날 때까지 남는다.
  expect(formatUpcoming(high1.upcoming, '2026-12-20')).toEqual(['제우스Ⅲ 12월 4주차 오픈 예정'])
  expect(formatUpcoming(high1.upcoming, '2026-12-28')).toEqual([])
})

// 2026-12-07 공지·공식 인스타: 이상기온으로 아폴로Ⅵ 12/8~12/18 일시중단, 12/19 재오픈 예정. 슬로프 2면 운영 동안 50% 할인.
// 2026-12-10 저녁 공식 인스타(@high1_resort, 12/09 게시·12/10 수정): 아폴로6 재오픈 **목표**가 12월 15일(화)로 앞당겨졌다.
// 2026-12-13 저녁 공식 인스타: 강우·영상권 기온으로 설면이 유실돼 재오픈이 12월 19일(토)로 다시 연기됐다.
// → 안내는 12/18까지만 보이고, 아폴로Ⅵ이 3면으로 실제 개방되면(untilSlope) 그날 바로 빠진다.
test('하이원 아폴로Ⅵ 일시중단 안내는 재오픈일 전날(12/18)까지만 보인다', () => {
  const high1 = resorts.find((r) => r.id === 'high1')!
  expect(high1.promo?.untilDate).toBe('2026-12-18')
  expect(high1.promo?.untilSlope).toBe('아폴로Ⅵ')
  for (const part of ['12월 8일', '18일', '아폴로Ⅵ', '12월 19일', '50%']) expect(high1.promo?.text).toContain(part)
  expect(formatPromo(high1.promo, null, '2026-12-07')).toBe(high1.promo?.text)
  expect(formatPromo(high1.promo, null, '2026-12-18')).toBe(high1.promo?.text)
  expect(formatPromo(high1.promo, null, '2026-12-19')).toBeNull() // 공지 기간 끝(12/19 0시)부터 빠진다
})

// 2026-12-10 저녁 공식 인스타(@high1_resort): 26/27 야간 운영 2026-12-12(토)~2027-02-28(일) 18:00~22:00.
// 12월 12일 야간 슬로프는 제우스3-1·아테나3 → 그전까지 야간 칸은 '미운영 · 12월 12일부터'.
test('하이원 야간은 12월 12일부터 켜지고 그전에는 시작일을 적는다', () => {
  const high1 = resorts.find((r) => r.id === 'high1')!
  const night = high1.hours?.find((h) => h.label === '야간')!
  expect(night.from).toBe('2026-12-12')
  expect(night.offNote).toBe('12월 12일부터')
  expect(night.offNote).not.toContain('미공지')
  const before = withOffLines([night], '2026-12-11')
  expect(before[0].off).toBe(true)
  expect(before[0].offNote).toBe('12월 12일부터')
  const after = withOffLines([night], '2026-12-12', { closed: false })
  expect(after[0].off).toBe(false)
})

// 개장일이 지난 '스키장 개장' 공지는 데이터에서도 지운다(2026-11-30 사용자 요청).
test('개장한 리조트의 지난 개장 공지는 남기지 않는다', () => {
  const past = resorts.flatMap((r) => (r.upcoming ?? []).filter((u) => u.name === '스키장' && u.date <= '2026-11-30'))
  expect(past).toEqual([])
})

// 2026-12-01 사용자 승인: 알펜시아 50% 할인 · 웰리힐리 12/4 개장 특가 · 휘닉스 챔피온 12/11 예정.
// 2026-12-07 저녁 공식 공지 10762: 우천·기상으로 12/8~12/11 스키장 임시 휴장.
// 2026-12-10 오전 공지 10772: 스키장 12/12(토) 재개장 — 재개장일은 upcoming이 맡고 휴장 박스는 12/11까지.
// 2026-12-08 사용자 요청으로 '브라보 개장 전까지 50% 할인' 문구는 season 줄에서 지웠고,
// 이어서 '알파 슬로프 개방 중 · 다음은 브라보' 문구까지 지워 season 줄 자체를 없앴다 — 휴장 안내만 promo에 남는다.
test('알펜시아 12/8~11 임시 휴장은 12/11까지만 보이고, season 줄은 없다', () => {
  const alpensia = resorts.find((r) => r.id === 'alpensia')!
  expect(alpensia.promo?.untilDate).toBe('2026-12-11')
  expect(alpensia.promo?.untilSlope).toBeUndefined()
  for (const part of ['12월 8일', '11일', '임시 휴장']) expect(alpensia.promo?.text).toContain(part)
  expect(formatPromo(alpensia.promo, null, '2026-12-07')).toBe(alpensia.promo?.text)
  expect(formatPromo(alpensia.promo, null, '2026-12-11')).toBe(alpensia.promo?.text) // 휴장 마지막 날까지
  expect(formatPromo(alpensia.promo, null, '2026-12-12')).toBeNull() // 재개일 0시부터 빠진다
  // 재개장일은 🎿 오픈 예정 줄이 맡는다 — 당일이 되거나 개방 슬로프가 잡히면 저절로 빠진다.
  expect(alpensia.upcoming).toEqual([{ name: '스키장', date: '2026-12-12' }])
  expect(formatUpcoming(alpensia.upcoming, '2026-12-11')).toEqual(['스키장 12월 12일 오픈 예정'])
  expect(formatUpcoming(alpensia.upcoming, '2026-12-12')).toEqual([])
  // 개방 상황은 공식 현황 칩이 보여 주므로 season 한 줄은 두지 않는다(2026-12-08 사용자 요청).
  expect(alpensia.season).toBeUndefined()
})

// 2026-12-06 무주 공식 공지 "스키장 휴장 안내": 기상 악화로 12월 6일부터 별도 공지 시까지 임시휴장.
// 끝나는 날이 없어 untilDate 없이 두고, 재개 공지가 나오면 사람이 지운다.
test('무주 12/6 임시휴장 안내는 날짜로 끝나지 않고 공지 문구를 담는다', () => {
  const muju = resorts.find((r) => r.id === 'muju')!
  expect(muju.promo?.untilDate).toBeUndefined()
  expect(muju.promo?.untilSlope).toBeUndefined()
  for (const part of ['기상 악화', '12월 6일', '임시휴장']) expect(muju.promo?.text).toContain(part)
  expect(formatPromo(muju.promo, null, '2026-12-06')).toBe(muju.promo?.text)
  expect(formatPromo(muju.promo, null, '2026-12-20')).toBe(muju.promo?.text) // 별도 공지 시까지 유지
})

// 2026-12-18 17:39 공홈 새 공지 228699 「스키장 & 스노위랜드 운영 안내」(본문 이미지: work/check-2026-12-18/raw-pm20/vivaldi-228699-body.webp):
//   스키장 — 12/19(토) 스키학교 오픈 / 12/21(월)~ 야간스키(09:00~23:00) / 12/22(화)~ 테크노 슬로프 오픈(회원 55%·일반 40%) /
//   12/23(수)~ 블루스 슬로프 오픈·심야스키(정상가, 09:00~익일 03:00) / 12/24(목)~ 재즈 슬로프 오픈.
//   스노위랜드 — 12/22(화)~ 재오픈 / 12/24(목)~ 야간 운영(09:00~20:00, 매주 금·토·공휴일 전날).
// 12/17 공지 228600(보강 제설)을 대신한다 → 슬로프 칩은 upcoming, 야간·심야 시작일은 hours, 전체 일정은 promo(12/18~12/24)로 담는다.
test('비발디 12/18 공지의 오픈 예정과 야간·심야 시작일을 반영한다', () => {
  const vivaldi = resorts.find((r) => r.id === 'vivaldi')!
  expect(vivaldi.upcoming).toEqual([
    { name: '테크노Ⅰ', date: '2026-12-22' },
    { name: '테크노Ⅱ', date: '2026-12-22' },
    { name: '블루스', date: '2026-12-23' },
    { name: '재즈', date: '2026-12-24' },
  ])
  expect(formatUpcoming(vivaldi.upcoming, '2026-12-18')).toEqual([
    '테크노Ⅰ 12월 22일 오픈 예정',
    '테크노Ⅱ 12월 22일 오픈 예정',
    '블루스 12월 23일 오픈 예정',
    '재즈 12월 24일 오픈 예정',
  ])
  // 당일이 되면 그 날짜 문구는 빠진다(칩은 그날까지 '개방 예정').
  expect(formatUpcoming(vivaldi.upcoming, '2026-12-22')).toEqual([
    '블루스 12월 23일 오픈 예정',
    '재즈 12월 24일 오픈 예정',
  ])
  expect(formatUpcoming(vivaldi.upcoming, '2026-12-23')).toEqual(['재즈 12월 24일 오픈 예정'])
  expect(formatUpcoming(vivaldi.upcoming, '2026-12-24')).toEqual([])
  // 시간표: 주간 09:00~17:30 · 정설 17:30~19:00은 그대로, 야간은 12/21부터, 심야는 12/23부터(월요일 제외).
  const hour = (label: string) => vivaldi.hours!.find((h) => h.label === label)!
  expect(hour('주간').value).toBe('09:00~17:30')
  expect(hour('정설').value).toBe('17:30~19:00')
  expect(hour('야간')).toMatchObject({ value: '19:00~23:00', from: '2026-12-21', offNote: '12월 21일부터' })
  expect(hour('심야')).toMatchObject({ value: '23:00~03:00', from: '2026-12-23', offNote: '12월 23일부터', note: '월요일 제외' })
  // 재즈는 임시중단이 아니라 개방 예정(upcoming)으로 옮긴다.
  expect(vivaldi.suspendedSlopes).toBeUndefined()
  // 요약 줄은 공지일(12/18)부터 재즈 오픈일(12/24)까지 보인다.
  expect(vivaldi.promo?.fromDate).toBe('2026-12-18')
  expect(vivaldi.promo?.untilDate).toBe('2026-12-24')
  for (const part of ['12월 19일(토)', '스키학교', '12월 21일(월)', '야간스키', '12월 22일(화)', '테크노', '스노위랜드', '12월 23일(수)', '블루스', '심야스키', '12월 24일(목)', '재즈']) {
    expect(vivaldi.promo?.text).toContain(part)
  }
  expect(formatPromo(vivaldi.promo, null, '2026-12-17')).toBeNull() // 시작 전에는 뜨지 않는다
  expect(formatPromo(vivaldi.promo, null, '2026-12-18')).toBe(vivaldi.promo?.text)
  expect(formatPromo(vivaldi.promo, null, '2026-12-24')).toBe(vivaldi.promo?.text)
  expect(formatPromo(vivaldi.promo, null, '2026-12-25')).toBeNull()
})

test('비발디파크 오픈 예정 이름은 공식 슬로프 현황 표기와 같다', () => {
  const file = JSON.parse(readFileSync('public/data/slopes.json', 'utf8')) as {
    resorts: { id: string; slopes: { name: string }[] }[]
  }
  const vivaldi = resorts.find((r) => r.id === 'vivaldi')!
  const entry = file.resorts.find((r) => r.id === 'vivaldi')!
  const names = new Set(entry.slopes.map((s) => s.name))
  for (const u of vivaldi.upcoming ?? []) expect(names.has(u.name), u.name).toBe(true)
})

// 공식 공지 「스키장 운영일정 및 요금 안내」(seq 942, 2026-12-17 15:29): 12/19(토)부터 주간 09:00~16:30·야간 18:30~22:00,
// 오픈슬로프 B2(13시 오픈)·D1(브라보(13시 오픈), 델타). 12/9 공지의 '별도 공지 시까지 야간 미운영'이 이 공지로 풀렸다.
// 공지가 올라온 12/17부터 보이고, B2가 실제 개방으로 잡히면 저절로 빠진다.
test('웰리힐리 12월 19일 B2·야간 재개 안내는 공지일부터 B2 개방 전까지 보인다', () => {
  const wellihilli = resorts.find((r) => r.id === 'wellihilli')!
  expect(wellihilli.promo?.fromDate).toBe('2026-12-17')
  expect(wellihilli.promo?.untilSlope).toBe('B2')
  expect(formatPromo(wellihilli.promo, null, '2026-12-16')).toBeNull()
  expect(formatPromo(wellihilli.promo, null, '2026-12-17')).toBe(wellihilli.promo?.text)
  const text = wellihilli.promo?.text ?? ''
  for (const part of ['12월 19일', 'B2', '18:30~22:00']) expect(text).toContain(part)
  // 시간표(상시 일정)는 그대로 두고, 야간 줄은 12/19부터 켜진다.
  expect(wellihilli.hours!.find((h) => h.label === '주간')!.value).toBe('09:00~16:30')
  expect(wellihilli.hours!.find((h) => h.label === '야간')!.from).toBe('2026-12-19')
})

// 공식 공지 idx 840(2026-12-01)로 에덴밸리 운영시간이 10:00~22:00(정설 16:30~18:00)으로 바뀌었다.
test('에덴밸리는 12월 1일 공지의 변경된 운영시간(10:00~22:00)을 쓴다', () => {
  const eden = resorts.find((r) => r.id === 'edenvalley')!
  const hours = Object.fromEntries(eden.hours!.map((h) => [h.label, h.value]))
  expect(hours).toEqual({ 주간: '10:00~16:30', 정설: '16:30~18:00', 야간: '18:00~22:00' })
  expect(eden.season).toContain('쥬피터')
})

// 공지 14515(2026-11-26)의 12/11 챔피언. 공식 슬로프 현황 표의 칩 이름('챔피온')에 '개방 예정'이 붙도록 이름을 맞춰 둔다.
// 2026-12-14 정정: 공식 공지(id 3511327)가 개장 목표를 12월 24일(목)로 밝혔다(12/11 이데일리의 12/17 예정·연기 검토를 대체).
// 확정 전이라 주간·정설·야간 시작일을 모두 12/24로 맞춘다.
test('오크밸리는 12월 24일(목) 개장 목표로 안내하고 주간·정설·야간을 모두 그날부터 켠다', () => {
  const oakvalley = resorts.find((r) => r.id === 'oakvalley')!
  for (const label of ['주간', '정설', '야간']) {
    const hour = oakvalley.hours!.find((h) => h.label === label)!
    expect(hour.from).toBe('2026-12-24')
    expect(hour.off).toBeUndefined()
    expect(hour.offNote).toBe('12/24부터')
  }
  expect(oakvalley.hoursNote).toBeUndefined() // 26/27 시간표가 공지로 확정돼 '지난 시즌 기준' 안내를 뺐다
  expect(oakvalley.upcoming).toEqual([{ name: '스키장', date: '2026-12-24' }]) // 개장 전 판정·'오픈 예정' 줄이 이 날짜를 쓴다
  expect(oakvalley.season).toContain('12월 24일(목) 개장 목표')
  expect(oakvalley.season).toContain('변경될 수 있음')
  expect(formatUpcoming(oakvalley.upcoming, '2026-12-23')).toEqual(['스키장 12월 24일 오픈 예정'])
  // 개장일이 되면 '오픈 예정' 줄은 저절로 빠진다.
  expect(formatUpcoming(oakvalley.upcoming, '2026-12-24')).toEqual([])
})

// 2026-12-05: 공홈 '슬로프 오픈현황'을 collect_slopes.py가 자동 수집하게 되면서 손입력 noticeOpen을 지웠다.
// 슬로프 칩·개방 수는 slopes.json이 유일한 기준이고, 공지는 기간이 있는 안내(패밀리 리프트)만 남긴다.
test('웰리힐리는 자동 수집을 기준으로 두고 손입력 개방 목록을 두지 않는다', () => {
  const wellihilli = resorts.find((r) => r.id === 'wellihilli')!
  expect(wellihilli.noticeOpen).toBeUndefined()
  // 개장 공지에서만 아는 안내는 그대로 남는다(12/9 공지 — 델타1만 주간 운영, D+는 슬로프 현황이 보여 준다).
  expect(wellihilli.season).toContain('델타1')
  expect(wellihilli.upcoming ?? []).toEqual([])
  expect(formatUpcoming(wellihilli.upcoming, '2026-12-05')).toEqual([])
  // 수집기가 내는 이름과 카탈로그가 1:1이라야 칩이 19면으로 맞는다(scripts/test_collect_slopes.py가 전체 이름을 검사한다).
  expect(wellihilli.slopeCatalog).toHaveLength(19)
})

// 2026-12-04 당일 공식 슬로프 현황에서 챔피온이 주간·야간 모두 OPEN → 오픈 예정에서 빼고,
// 12/3부터의 임시파크 중단 안내는 2026-12-05 공지 14516의 야간·챔피언 중단과 한 박스에 함께 남긴다.
// 2026-12-11 저녁 공식 인스타 재개 공지(챔피언 12/12 11:00)로 '챔피언 재오픈 미정'은 재개 일시로 바꿨고,
// 2026-12-12 오전 공식 현황에서 챔피온·도도·곤돌라·콘돌이 실제로 OPEN으로 올라와 예정 문구를 재개로 바꿨다.
// 2026-12-13 낮 공식 현황에서 챔피온 주간이 11:00→09:00, 도도가 10:00→09:00으로 앞당겨져 박스 시간을 고쳤다.
// 2026-12-16 사용자 요청("휘팍 날짜지난거 정리하고"): 이미 지난 12/11 야간·12/12 챔피언·곤돌라·콘돌 재개 안내는 뺐고,
// 지금도 유효한 익스트림파크(임시파크) 중단만 남긴다.
test('휘닉스는 챔피온이 개방돼 오픈 예정에서 빠지고 지난 재개 안내 없이 익스트림파크 중단만 남는다', () => {
  const phoenix = resorts.find((r) => r.id === 'phoenix')!
  expect(phoenix.upcoming ?? []).not.toContainEqual({ name: '챔피온', date: '2026-12-04' })
  expect(formatUpcoming(phoenix.upcoming, '2026-12-01')).not.toContain('챔피온 12월 4일 오픈 예정')
  const text = phoenix.promo?.text ?? ''
  for (const part of ['임시파크', '익스트림파크', '운영 중단', '12월 3일']) expect(text).toContain(part)
  for (const gone of ['12월 11일', '12월 12일', '재개', '챔피언', '곤돌라', '콘돌']) expect(text).not.toContain(gone)
})

// 2026-12-17 사용자가 보낸 @misoffpiste 캡처(12/16 게시, '휘닉스파크 슬로프 오픈 일정 업데이트')로 앞 일정이 밀렸다:
// 펭귄 12/18·환타지 12/22 → 12/24로 연기되고, 그날 파노라마까지 세 면이 함께 오픈 예정이다
// (펭귄·환타지는 운영 여건 충족 시 조기 오픈).
// 하이원처럼 "지금꺼 이후 하나씩만" 올리는 방침대로 이번 차례(12/24) 세 면만 담고, 12/31 이후는 그때 넣는다(사용자: "아 일단 처음꺼만").
test('휘닉스 다음 개방 예정은 12월 24일 펭귄·환타지·파노라마 세 면이다', () => {
  const phoenix = resorts.find((r) => r.id === 'phoenix')!
  expect(phoenix.upcoming).toEqual([
    { name: '펭귄', date: '2026-12-24' },
    { name: '환타지', date: '2026-12-24' },
    { name: '파노라마', date: '2026-12-24' },
  ])
  expect(formatUpcoming(phoenix.upcoming, '2026-12-17')).toEqual([
    '펭귄 12월 24일 오픈 예정',
    '환타지 12월 24일 오픈 예정',
    '파노라마 12월 24일 오픈 예정',
  ])
  expect(formatUpcoming(phoenix.upcoming, '2026-12-24')).toEqual([]) // 오픈 당일부터 빠진다
  // 연기 전 날짜(12/18 펭귄·12/22 환타지)는 남지 않는다.
  const old = formatUpcoming(phoenix.upcoming, '2026-12-11').join(' ')
  for (const gone of ['12월 18일', '12월 22일']) expect(old).not.toContain(gone)
  // 캡처의 뒤 일정은 이번에 넣지 않는다.
  const names = (phoenix.upcoming ?? []).map((u) => u.name)
  for (const later of ['디지', '파라다이스', '호크2', '익스트림 파크', '키위', '듀크', '모글(MO)', '밸리', '하프파이프(HP)']) {
    expect(names).not.toContain(later)
  }
  expect((phoenix.upcoming ?? []).every((u) => u.date === '2026-12-24')).toBe(true)
})

// 2026-12-03: 공식 인스타 @phoenixpark_ex(익스트림파크팀) — 어젯밤부터 이어진 비와 다음 주 화요일까지의 비 예보로
// 12월 3일(목)부터 임시파크 운영 중단. 재개 일정이 없어 untilDate 없이 두고, 파크 재개 공지가 나오면 사람이 지운다.
test('휘닉스는 12/3부터 임시파크 운영 중단을 안내한다', () => {
  const phoenix = resorts.find((r) => r.id === 'phoenix')!
  const text = phoenix.promo?.text ?? ''
  for (const part of ['12월 3일', '임시파크', '익스트림파크', '운영 중단']) expect(text).toContain(part)
  expect(phoenix.promo?.untilDate).toBeUndefined()
  expect(phoenix.promo?.untilSlope).toBeUndefined()
  expect(formatPromo(phoenix.promo, null, '2026-12-03')).toBe(text)
  expect(formatPromo(phoenix.promo, null, '2026-12-20')).toBe(text) // 재개 공지 전까지 유지
})

// 2026-12-05 공홈 14516 "휘닉스 스노우파크 슬로프/리프트 운영 변경 안내(12/5~12/10)"로 넣었던 12/5~11 달력(monthSchedule)은
// 그 날짜가 모두 지나 화면에 쓰이지 않게 돼 2026-12-16에 뺐다(사용자 요청: 지난 날짜 정리).
// 2026-12-11: 휘닉스를 자동 수집에서 빼고 손입력으로 옮겼다(공식 API가 해외·데이터센터 IP를 막아 타임아웃).
// 이제 달력 없이 slopes.json의 nightOpen이 야간 줄을 정한다 — nightOpen true면 야간 운영으로 보여야 한다.
test('휘닉스는 지난 달력이 빠지고 수집값 nightOpen이 야간을 켠다', () => {
  const phoenix = resorts.find((r) => r.id === 'phoenix')!
  expect(phoenix.monthSchedule).toBeUndefined() // 12/5~11 달력은 날짜가 모두 지나 2026-12-16에 뺐다
  const nightOf = (nightOpen: boolean) =>
    withOffLines(phoenix.hours, '2026-12-16', { closed: false, nightOpen }, dayPlan(phoenix.monthSchedule, '2026-12-16')).find((h) => h.label === '야간')!
  expect(nightOf(true)).toMatchObject({ off: false })
  expect(nightOf(false)).toMatchObject({ off: true })
  expect(dayPlanLine(phoenix.monthSchedule, '2026-12-16')).toBeNull() // 달력에 없는 날은 지어내지 않는다
})

// 상세 CCTV 목록은 cam.group이 처음 나온 순서대로 소제목을 만든다(CamPickList).
// 같은 그룹은 한 덩어리로 이어져야 하고, 그룹을 쓰는 리조트는 모든 캠에 그룹이 있어야 한다.
test('캠 묶음(group)은 이름마다 한 덩어리로 이어지고, 묶는 리조트는 빠진 캠이 없다', () => {
  for (const resort of resorts) {
    const grouped = resort.cams.some((c) => c.group)
    if (!grouped) continue
    expect(resort.cams.every((c) => c.group)).toBe(true)
    const runs = resort.cams.map((c) => c.group).filter((g, i, all) => g !== all[i - 1])
    expect(new Set(runs).size, resort.id).toBe(runs.length) // 같은 그룹이 두 번 나오면 소제목이 갈라진다
  }
})

test('하이원 18개 캠은 정상·베이스 → 제우스 → 아테나 → 헤라·빅토리아·아폴로 순서로 묶인다', () => {
  const high1 = resorts.find((r) => r.id === 'high1')!
  expect(high1.cams.map((c) => c.group)).toEqual([
    ...Array(6).fill('정상·베이스'),
    ...Array(5).fill('제우스'),
    ...Array(3).fill('아테나'),
    ...Array(4).fill('헤라·빅토리아·아폴로'),
  ])
})

// 묶는 순서를 바꿔도 채널 주소는 그대로여야 한다(ch=1~18, 팝업도 같은 번호).
test('하이원 채널 1~18은 id·원본 주소·팝업 번호가 서로 맞는다', () => {
  const high1 = resorts.find((r) => r.id === 'high1')!
  expect(high1.cams.map((c) => c.id).sort()).toEqual(
    Array.from({ length: 18 }, (_, i) => `high1-ch${i + 1}`).sort(),
  )
  for (const cam of high1.cams) {
    const ch = cam.id.replace('high1-ch', '')
    expect(cam.type).toBe('hls')
    if (cam.type !== 'hls') continue
    expect(cam.url).toBe(`https://168-110-45-62.sslip.io/api/high1?ch=${ch}&f=playlist.m3u8`)
    expect(cam.popupUrl).toBe(`http://www.high1.com/webcam/pop_webcam.do?ch=${ch}`)
  }
})

// 2026-12-01 사용자 요청: "웰팍 정상광장까지 확인해줭 공홈은 잘나온다".
// 공홈 실시간 HD웹캠의 CAM4「정상광장」이 cam05 스트림이고(공홈에서 1080p로 재생 확인), 11월의 404는 풀렸다.
test('웰리힐리 정상광장은 공홈과 같은 cam05 주소로 바로 재생된다', () => {
  const welli = resorts.find((r) => r.id === 'wellihilli')!
  const top = welli.cams.find((c) => c.id === 'wellihilli-top')!
  expect(top.name).toBe('정상광장')
  expect(top.status).toBe('active')
  expect(top.type).toBe('hls')
  if (top.type === 'hls') {
    expect(top.url).toBe('https://live.wellihillipark.com/wellihillipark/_definst_/cam05.stream/playlist.m3u8')
  }
})

// 공홈 '월별 운영일정' 달력(2026년 12월, 사용자 캡처)을 그대로 옮겼는지 확인한다.
// 2026-12-09 공지 「스노우파크 운영 안내」로 12/11 이후 야간이 꺼졌다가, 2026-12-17 공지(seq 942)로 12/19부터 다시 켜졌다.
test('웰리힐리 12월 운영일정은 공홈 달력과 같다', () => {
  const schedule = resorts.find((r) => r.id === 'wellihilli')!.monthSchedule!
  expect(schedule.month).toBe('2026-12')
  expect(schedule.summary).toContain('12월 운영일정')
  // 12/4~31은 주간이 모두 있고, 야간은 12/4~5와 12/19~31에 있다.
  for (const day of ['04', '05', '06', '10', '11', '24', '25', '26', '27', '31']) {
    expect(dayPlan(schedule, `2026-12-${day}`), day).not.toBeNull()
  }
  expect(dayPlan(schedule, '2026-12-03')).toBeNull() // 12/1~3 미개장
  const range = (from: string) => schedule.ranges.find((r) => r.from === from)!
  expect(range('2026-12-04')).toMatchObject({ to: '2026-12-05', day: true, night: true })
  expect(range('2026-12-06')).toMatchObject({ to: '2026-12-10', day: true, night: false })
  expect(range('2026-12-11')).toMatchObject({ to: '2026-12-18', day: true, night: false })
  expect(range('2026-12-19')).toMatchObject({ to: '2026-12-31', day: true, night: true })
  expect(dayPlan(schedule, '2026-12-18')).toEqual({ day: true, night: false, dawn: false })
  expect(dayPlan(schedule, '2026-12-25')).toEqual({ day: true, night: true, dawn: false })
})

// 2026-12-17 15:14 모나용평 공식 인스타그램 스토리·공식 슬로프 현황: 강풍(평균 20~23m/s·순간 최대 26m/s)으로
// 발왕산 관광케이블카 금일 영업 조기 종료. 하루짜리 안내라 12/17에만 보이고 12/18 0시부터 빠진다.
// (12/4~10 야간 미운영 공지는 기간이 지나 2026-12-17에 지웠다 — 그 기간은 monthSchedule이 그대로 들고 있다.)
test('모나용평 케이블카 강풍 조기 종료 안내는 12/17 하루만 보인다', () => {
  const yongpyong = resorts.find((r) => r.id === 'yongpyong')!
  const text = yongpyong.promo?.text ?? ''
  expect(text).toContain('발왕산 관광케이블카 오늘 영업 조기 종료')
  expect(yongpyong.promo?.fromDate).toBe('2026-12-17')
  expect(yongpyong.promo?.untilDate).toBe('2026-12-17')
  expect(formatPromo(yongpyong.promo, null, '2026-12-16')).toBeNull() // 하루짜리 안내가 전날 화면에 미리 뜨지 않는다
  expect(formatPromo(yongpyong.promo, null, '2026-12-17')).toBe(text)
  expect(formatPromo(yongpyong.promo, null, '2026-12-18')).toBeNull() // 다음 날 0시부터 빠진다
})

// 공지가 말한 12/4~10만 달력에 넣는다 — 달력에 없는 날(12/11~)은 '모르는 날'이라 기존 표시(공식 현황)를 그대로 둔다.
test('모나용평 12월 일정: 12/6~10은 야간이 꺼지고 12/11부터는 달력이 정하지 않는다', () => {
  const yongpyong = resorts.find((r) => r.id === 'yongpyong')!
  const schedule = yongpyong.monthSchedule!
  expect(schedule.month).toBe('2026-12')
  expect(dayPlan(schedule, '2026-12-04')).toEqual({ day: true, night: true, dawn: false })
  expect(dayPlan(schedule, '2026-12-05')).toEqual({ day: true, night: true, dawn: false })
  expect(dayPlan(schedule, '2026-12-06')).toEqual({ day: true, night: false, dawn: false })
  expect(dayPlan(schedule, '2026-12-10')).toEqual({ day: true, night: false, dawn: false })
  expect(dayPlan(schedule, '2026-12-11')).toBeNull()
  expect(dayPlan(schedule, '2026-12-03')).toBeNull()
})

// 12/6~10에 야간 줄이 '미운영 · 12월 4일부터'처럼 모순되게 보이지 않는지(수집값이 야간 OPEN으로 남아 있어도 공지가 이긴다).
test('모나용평 야간 줄은 12/6~10에 \'미운영\'만 보이고 시작일 안내를 붙이지 않는다', () => {
  const yongpyong = resorts.find((r) => r.id === 'yongpyong')!
  const plan = (today: string) => dayPlan(yongpyong.monthSchedule, today)
  const nightOf = (today: string, nightOpen: boolean) =>
    withOffLines(yongpyong.hours, today, { closed: false, nightOpen }, plan(today)).find((h) => h.label === '야간')!
  expect(nightOf('2026-12-06', true)).toMatchObject({ off: true })
  expect(nightOf('2026-12-06', true).offNote).toBeUndefined()
  expect(nightOf('2026-12-09', false)).toMatchObject({ off: true })
  expect(nightOf('2026-12-04', false)).toMatchObject({ off: false }) // 공지가 12/4~5 야간 운영
  expect(nightOf('2026-12-05', false)).toMatchObject({ off: false })
})

// 사용자 요청: "비발디 cctv 안돼도 버튼 죽이지 말고 살려놓고 cctv상단에 작게 공지만".
test('비발디는 캠 버튼을 모두 살린 채 목록 위에 작은 안내만 띄운다', () => {
  const vivaldi = resorts.find((r) => r.id === 'vivaldi')!
  expect(vivaldi.cams.every((c) => c.status === 'active')).toBe(true)
  expect(vivaldi.cams).toHaveLength(15)
  expect(vivaldi.camsNotice).toContain('모바일 환경에서는 재생이 안 될 수 있어요')
  // 안내는 비발디에만 붙는다.
  expect(resorts.filter((r) => r.camsNotice).map((r) => r.id)).toEqual(['vivaldi'])
})

// 사용자 요청(2026-12-01): 상세 상단 로고와 '공식 페이지에서 보기'가 웹캠·CCTV 페이지가 아니라
// 각 스키장 공식 홈페이지(또는 스키 메인)로 열려야 한다. 캠 주소는 cams[].url이 맡는다.
test('공식 페이지 링크는 웹캠·CCTV 페이지가 아니라 스키장 공식 홈페이지로 간다', () => {
  const deepLink = /(webcam|cctv|web-cam|sketchMovie|slopeView|slopeOpen|skiLift|realTimeNews)/i
  for (const resort of resorts) {
    expect(resort.officialPage, resort.id).toMatch(/^https:\/\//)
    expect(deepLink.test(resort.officialPage), `${resort.id} → ${resort.officialPage}`).toBe(false)
  }
  // 13곳 모두 서로 다른 대문을 가리킨다(복붙 실수 방지).
  expect(new Set(resorts.map((r) => r.officialPage)).size).toBe(resorts.length)
})

// 2026-12-04: 빨간 '✕ 임시중단' 표시는 공식 현황(slopes.json)의 슬로프 이름과 글자까지 같아야 칩에 붙는다.
// 이름을 고치거나 공식 표기가 바뀌면 조용히 안 붙는 대신 여기서 먼저 걸리게 한다.
// 2026-12-05: 같은 표시를 상시 중단(비발디 재즈·휘닉스 익스트림파크)에 더해, 그날 비로 닫힌 슬로프에도 쓴다
// (모나용평 뉴옐로우 · 웰리힐리 B2·D+). 공식 현황이 다시 OPEN이 되면 저절로 풀리므로 목록에 남아 있어도 된다.
// 하이원은 수집기(SUSPENDED_SLOPES)가 행에 표시하므로 여기엔 없다(2026-12-09).
test('임시중단 슬로프 이름은 공식 슬로프 현황 표기와 같고, 지금은 휘닉스·모나용평·웰리힐리 세 곳이다', () => {
  const file = JSON.parse(readFileSync('public/data/slopes.json', 'utf8')) as {
    resorts: { id: string; slopes: { name: string }[] }[]
  }
  const suspended = resorts.filter((r) => r.suspendedSlopes?.length)
  expect(suspended.map((r) => r.id).sort()).toEqual(['phoenix', 'wellihilli', 'yongpyong'])
  const suspendedNames = (r: { suspendedSlopes?: (string | { name: string })[] }) =>
    (r.suspendedSlopes ?? []).map((s) => (typeof s === 'string' ? s : s.name))
  for (const resort of suspended) {
    const entry = file.resorts.find((r) => r.id === resort.id)
    expect(entry, `${resort.id}: slopes.json에 없다`).toBeTruthy()
    const names = new Set(entry!.slopes.map((s) => s.name))
    for (const name of suspendedNames(resort)) expect(names.has(name), `${resort.id}: '${name}'`).toBe(true)
  }
  // 비발디 재즈는 2026-12-18 공지 228699로 12/24 오픈 예정(upcoming)이 되어 임시중단 목록에서 빠졌다.
  expect(resorts.find((r) => r.id === 'vivaldi')!.suspendedSlopes).toBeUndefined()
  expect(resorts.find((r) => r.id === 'phoenix')!.suspendedSlopes).toEqual([
    '익스트림 파크(킥커 존)',
    '익스트림 파크(파크 존)',
  ])
  expect(resorts.find((r) => r.id === 'yongpyong')!.suspendedSlopes).toEqual(['뉴옐로우'])
  expect(resorts.find((r) => r.id === 'wellihilli')!.suspendedSlopes).toEqual(['B2', 'D+'])
  // 하이원 아폴로Ⅵ는 여기 적지 않는다(2026-12-09): 수집기(SUSPENDED_SLOPES)가 slopes.json 행에 표시해 네비와 같은 값을 쓴다.
  expect(resorts.find((r) => r.id === 'high1')!.suspendedSlopes).toBeUndefined()
})

// 슬로프 네비(beta) 버튼은 지금 만든 용평·지산·하이원·웰리힐리·알펜시아·휘닉스 평창에만 붙는다(2026-12-02 사용자 요청, 12-03 하이원, 12-05 지산, 12-12 알펜시아, 12-17 휘닉스 평창 추가). 다른 스키장은 아직 네비가 없다.
test('슬로프 네비 주소는 용평·지산·하이원·웰리힐리·알펜시아·휘닉스 평창에만 있고 우리 미리보기 사이트를 가리킨다', () => {
  const withNavi = resorts.filter((r) => r.navi)
  expect(withNavi.map((r) => r.id)).toEqual(['yongpyong', 'jisan', 'phoenix', 'high1', 'wellihilli', 'alpensia'])
  for (const r of withNavi) {
    expect(r.navi, r.id).toMatch(/^https:\/\/ss-people0\.github\.io\/ski-navi-preview\//)
    expect(r.emergency?.length, `${r.id}: 버튼은 사고 시 연락처 카드 안에 붙는다`).toBeGreaterThan(0)
  }
})

// 2026-12-05: 상세 이름 줄의 헬멧 배지는 이 표(스노우라이브 '26/27 헬멧 착용 기준')를 그대로 그린다.
// 새 리조트가 배지 없이 들어오거나 필수/자율이 뒤바뀌면 화면에서 조용히 틀리지 않게 여기서 먼저 잡는다.
test('헬멧 착용 기준은 13곳 모두 있고, 필수 6곳·모나용평만 레인보우 필수다', () => {
  expect(resorts).toHaveLength(13)
  for (const resort of resorts) expect(resort.helmetPolicy, resort.id).toBeTruthy()
  const required = resorts.filter((r) => r.helmetPolicy!.level === 'required').map((r) => r.id)
  expect(required).toEqual(['high1', 'gangchon', 'vivaldi', 'muju', 'o2', 'konjiam'])
  const optional = resorts.filter((r) => r.helmetPolicy!.level === 'optional').map((r) => r.id)
  expect(optional).toEqual(['yongpyong', 'jisan', 'phoenix', 'wellihilli', 'alpensia', 'oakvalley', 'edenvalley'])
  const rainbow = resorts.filter((r) => r.helmetPolicy!.rainbowRequired).map((r) => r.id)
  expect(rainbow).toEqual(['yongpyong'])
})

test('하이원 캠은 서울 Worker 중계로 15초 미리보기를 하되 첫 화면은 25초까지 기다린다', () => {
  const high1 = resorts.find((r) => r.id === 'high1')!
  for (const cam of high1.cams) {
    if (cam.type !== 'hls') throw new Error('hls expected')
    expect(cam.previewOnly).toBe(true)
    expect(cam.playLimitSec).toBe(15)
    expect(cam.loadTimeoutSec).toBe(25)
  }
})
