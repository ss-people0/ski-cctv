import { expect, test } from 'vitest'
import { alertsFor, alertSummary, alertText, alertTitle, ALERT_STALE_MS, topLevel, type AlertsFile, type WeatherAlert } from './alerts'

const now = Date.parse('2026-12-01T12:00:00Z')
const fresh = new Date(now - 60_000).toISOString()
const file = (alerts: WeatherAlert[], updatedAt: string | null = fresh): AlertsFile => ({ updatedAt, alerts })
const a = (kind: WeatherAlert['kind'], level: WeatherAlert['level'], resortId = 'yongpyong'): WeatherAlert => ({ resortId, kind, level, issuedAt: null })
const pre = (kind: WeatherAlert['kind']): WeatherAlert => ({ ...a(kind, 'preliminary'), startsAt: '11월 30일 새벽(0~6시)', issuedAt: '2026-11-29T04:00' })

test('returns only that resort, warnings first, then by kind order', () => {
  const list = alertsFor(file([a('wind', 'watch'), a('cold', 'warning'), a('snow', 'watch'), a('snow', 'warning', 'jisan')]), 'yongpyong', now)
  expect(list.map(alertTitle)).toEqual(['한파경보', '대설주의보', '강풍주의보'])
  expect(topLevel(list)).toBe('warning')
  expect(alertsFor(file([a('snow', 'watch')]), 'muju', now)).toEqual([])
})

test('preliminary alerts rank last, show the start slot and never read as in effect', () => {
  const list = alertsFor(file([pre('wind'), a('snow', 'watch')]), 'yongpyong', now)
  expect(list.map(alertTitle)).toEqual(['대설주의보', '강풍예비특보'])
  expect(topLevel([pre('wind')])).toBe('preliminary')
  expect(topLevel(list)).toBe('watch')
  const t = alertText(pre('wind'))
  expect(t).toContain('강풍예비특보 · 11월 30일 새벽(0~6시) 발효 예정')
  expect(t).not.toContain('발효 중')
})

test('ignores unknown kinds and levels from a bad file', () => {
  const bad = { resortId: 'yongpyong', kind: 'meteor', level: 'warning', issuedAt: null } as unknown as WeatherAlert
  expect(alertsFor(file([bad, a('snow', 'watch')]), 'yongpyong', now)).toHaveLength(1)
})

test('hides alerts when the file was never collected or is stale', () => {
  expect(alertsFor(file([a('snow', 'watch')], null), 'yongpyong', now)).toEqual([])
  expect(alertsFor(file([a('snow', 'watch')], new Date(now - ALERT_STALE_MS - 1).toISOString()), 'yongpyong', now)).toEqual([])
})

test('text names the alert, the official rule, the issue time and the source', () => {
  const t = alertText({ resortId: 'yongpyong', kind: 'snow', level: 'watch', issuedAt: '2026-12-01T09:30', zone: '강원 평창군' })
  expect(t).toContain('강원 평창군 대설주의보 발효 중')
  expect(t).toContain('5cm')
  expect(t).toContain('12월 1일 09:30 발표')
  expect(alertText(a('cold', 'warning'))).toContain('-15℃')
  expect(alertText(a('fog', 'watch'))).not.toContain('undefined')
})

test('card summary names the strongest alert and counts the rest', () => {
  expect(alertSummary([a('snow', 'watch')])).toBe('대설주의보 발효중')
  expect(alertSummary([a('snow', 'warning')])).toBe('대설경보 발효중') // 한 건
  expect(alertSummary([a('snow', 'warning'), a('cold', 'watch'), a('wind', 'watch')])).toBe('대설경보 외 2건 발효중')
  expect(alertSummary([a('cold', 'watch'), a('snow', 'warning')])).toBe('대설경보 외 1건 발효중') // 입력 순서와 상관없이 가장 센 것
  expect(alertSummary([a('cold', 'watch'), a('wind', 'watch')])).toBe('한파주의보 외 1건 발효중') // 같은 단계면 앞에 온 것
  // 예비특보: 단독이면 "예비특보", 발효 중인 특보와 섞이면 카드엔 발효 중인 것만
  expect(alertSummary([pre('wind')])).toBe('강풍예비특보')
  expect(alertSummary([pre('wind'), pre('cold')])).toBe('강풍예비특보 외 1건')
  expect(alertSummary([pre('wind'), a('snow', 'watch')])).toBe('대설주의보 발효중')
})
