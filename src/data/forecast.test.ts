import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forecastUrl, getForecast, nextHours, parseForecast, readCache, weekdayOf, windDirText } from './forecast'

const hours = Array.from({ length: 48 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 10, 29, i))
  return d.toISOString().slice(0, 13) + ':00'
})
const raw = {
  current: { time: '2026-11-29T22:15', temperature_2m: -1.2, is_day: 0, weather_code: 0, wind_speed_10m: 3, relative_humidity_2m: 70, apparent_temperature: -5, snowfall: 0, wind_direction_10m: 270, wind_gusts_10m: 8 },
  hourly: {
    time: hours,
    temperature_2m: hours.map(() => -2),
    snow_depth: hours.map(() => 0.123),
    visibility: hours.map(() => 20000),
    weather_code: hours.map(() => 3),
    is_day: hours.map(() => 0),
  },
  daily: { time: ['2026-11-29', '2026-11-30'], weather_code: [3, null], temperature_2m_max: [2, null], snowfall_sum: [0, 1.5] },
}

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('parse converts snow depth m to cm and keeps missing values null', () => {
  const f = parseForecast(raw, 1)!
  expect(f.hourly[0].snowDepthCm).toBe(12.3)
  expect(f.daily[1].max).toBeNull()
  expect(f.daily[1].snow).toBe(1.5)
  expect(parseForecast({}, 1)).toBeNull()
})

test('next 24 hours start now and label the date after midnight', () => {
  const f = parseForecast(raw, 1)!
  const now = Date.parse('2026-11-29T22:15:00+09:00')
  // 데이터 시각은 KST 문자열이라 UTC 변환 없이 22시부터 24칸
  const list = nextHours({ ...f, hourly: f.hourly.map((p) => ({ ...p })) }, now)
  expect(list).toHaveLength(24)
  expect(list[0].time.slice(0, 13)).toBe('2026-11-29T22')
  expect(list[0].dayLabel).toBeNull()
  expect(list[2].dayLabel).toBe('11/30 월')
})

test('weekday is computed from the KST date string', () => {
  expect(weekdayOf('2026-11-29')).toBe('일')
  expect(windDirText(270)).toBe('서풍')
  expect(windDirText(null)).toBeNull()
})

test('request asks for all needed fields in KST with m/s', () => {
  const u = forecastUrl(37.6, 128.6)
  expect(u).toContain('forecast_days=7')
  expect(u).toContain('snow_depth')
  expect(u).toContain('wind_speed_unit=ms')
  expect(u).toContain('timezone=Asia%2FSeoul')
})

test('shares in-flight requests and reuses fresh cache', async () => {
  const fetchMock = vi.fn(async () => ({ ok: true, json: async () => raw }))
  vi.stubGlobal('fetch', fetchMock)
  const [a, b] = await Promise.all([getForecast('y', 1, 2), getForecast('y', 1, 2)])
  expect(a).toBe(b)
  await getForecast('y', 1, 2)
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(readCache('y')).not.toBeNull()
})

test('old cache without new fields is refreshed', async () => {
  localStorage.setItem('forecast:v1:y', JSON.stringify({ fetchedAt: Date.now(), current: {}, hourly: [{}], daily: [{}] }))
  const fetchMock = vi.fn(async () => ({ ok: true, json: async () => raw }))
  vi.stubGlobal('fetch', fetchMock)
  await getForecast('y', 1, 2)
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

test('failure returns null so the stale cache can be shown', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })))
  expect(await getForecast('z', 1, 2)).toBeNull()
})
