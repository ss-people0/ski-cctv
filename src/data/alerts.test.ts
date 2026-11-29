import { expect, test } from 'vitest'
import { alertsFor, alertSummary, alertText, alertTitle, ALERT_STALE_MS, topLevel, type AlertsFile, type WeatherAlert } from './alerts'

const now = Date.parse('2026-12-01T12:00:00Z')
const fresh = new Date(now - 60_000).toISOString()
const file = (alerts: WeatherAlert[], updatedAt: string | null = fresh): AlertsFile => ({ updatedAt, alerts })
const a = (kind: WeatherAlert['kind'], level: WeatherAlert['level'], resortId = 'yongpyong'): WeatherAlert => ({ resortId, kind, level, issuedAt: null })

test('returns only that resort, warnings first, then by kind order', () => {
  const list = alertsFor(file([a('wind', 'watch'), a('cold', 'warning'), a('snow', 'watch'), a('snow', 'warning', 'jisan')]), 'yongpyong', now)
  expect(list.map(alertTitle)).toEqual(['한파경보', '대설주의보', '강풍주의보'])
  expect(topLevel(list)).toBe('warning')
  expect(alertsFor(file([a('snow', 'watch')]), 'muju', now)).toEqual([])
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

test('card summary joins kinds and folds the rest', () => {
  expect(alertSummary([a('snow', 'watch')])).toBe('대설주의보 발효중')
  expect(alertSummary([a('snow', 'warning')])).toBe('대설경보 발효중')
  expect(alertSummary([a('snow', 'watch'), a('cold', 'watch'), a('snow', 'warning')])).toBe('대설·한파특보 발효중')
  expect(alertSummary([a('snow', 'watch'), a('cold', 'watch'), a('wind', 'watch')])).toBe('대설·한파 외 1건 특보 발효중')
})
