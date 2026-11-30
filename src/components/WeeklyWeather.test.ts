import { flushPromises, mount } from '@vue/test-utils'
import { expect, test, vi } from 'vitest'
import type { Forecast } from '../data/forecast'

// 지금 시각 기준으로 7일·24시간 예보를 만든다(weekDays·nextHours가 오늘 이후만 고르기 때문).
const { forecast } = vi.hoisted(() => {
  const kst = (ms: number) => new Date(ms + 9 * 3600_000).toISOString()
  const hour = kst(Date.now()).slice(0, 13) // "YYYY-MM-DDTHH"
  const hourMs = Date.parse(`${hour}:00:00Z`)
  const today = hour.slice(0, 10)
  const dayCode = [71, 0, 2, 3, 63, 81, 95]
  const data = {
    fetchedAt: Date.now(),
    current: { time: `${hour}:00`, temp: -3, feels: -7, humidity: 62, isDay: true, code: 71, snowfall: 0.2, wind: 3.1, windDir: 270, gust: 6.2 },
    hourly: Array.from({ length: 24 }, (_, i) => {
      const t = new Date(hourMs + i * 3600_000).toISOString().slice(0, 13)
      const night = i < 3 // 첫 세 시간은 밤 — 맑음(0)이면 밤 아이콘이어야 한다
      return {
        time: `${t}:00`,
        temp: -3 - i * 0.1,
        feels: -8,
        pop: 20,
        snow: 0.1,
        snowDepthCm: 12.4,
        code: night ? 0 : 63,
        isDay: !night,
        wind: 2.5,
        gust: 5,
        visibilityM: 8000,
      }
    }),
    daily: dayCode.map((code, i) => {
      const date = new Date(Date.parse(`${today}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10)
      return {
        date,
        code,
        max: i - 2,
        min: -9 + i,
        feelsMax: -5,
        feelsMin: -12,
        pop: 30,
        snow: 1.2,
        wind: 4,
        gust: 8,
        sunrise: `${date}T07:30`,
        sunset: `${date}T17:10`,
      }
    }),
  }
  return { forecast: data as Forecast }
})

vi.mock('../data/forecast', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../data/forecast')>()
  return { ...actual, getForecast: async () => forecast, readCache: () => null }
})

const WeeklyWeather = (await import('./WeeklyWeather.vue')).default
const base = import.meta.env.BASE_URL

async function open() {
  const wx = mount(WeeklyWeather, {
    props: { resortId: 'yongpyong', name: '모나용평', lat: 37.5, lon: 128.6 },
  })
  await flushPromises()
  return wx
}

test('the folded weekly bar shows one icon per day, using the day icon for the code', async () => {
  const wx = await open()

  const icons = wx.findAll('.wx-days .d-icon')
  expect(icons).toHaveLength(7)
  expect(icons[0].attributes('src')).toBe(`${base}weather-icons/23-snow-light.webp`)
  expect(icons[1].attributes('src')).toBe(`${base}weather-icons/01-clear.webp`) // 주간 예보는 낮 기준
  expect(icons.map((i) => i.attributes('width'))).toEqual(Array(7).fill('24'))
  expect(wx.get('.wx-bar').text()).not.toContain('❄️') // 이모지는 더 이상 쓰지 않는다
})

test('today detail shows a big icon, its Korean name, and keeps the resort statistics', async () => {
  const wx = await open()

  const now = wx.get('.now')
  const icon = now.get('.now-icon')
  expect(icon.attributes('src')).toBe(`${base}weather-icons/23-snow-light.webp`)
  expect(icon.attributes('width')).toBe('36')
  expect(icon.attributes('alt')).toBe('약한 눈')
  expect(now.get('.now-label').text()).toBe('약한 눈')

  // 손대지 않은 기능: 체감온도·오늘 예상 강설·기상청 기준 안내
  expect(now.text()).toContain('체감온도')
  expect(now.text()).toContain('오늘 예상 강설')
  expect(wx.text()).toContain('Open-Meteo')
})

test('the hourly strip switches to the night icon for hours after sunset', async () => {
  const wx = await open()

  const hours = wx.findAll('.hours .hour')
  expect(hours).toHaveLength(24)
  expect(hours[0].get('.h-icon').attributes('src')).toBe(`${base}weather-icons/07-clear-night.webp`)
  expect(hours[0].get('.h-icon').attributes('width')).toBe('26')
  expect(hours[5].get('.h-icon').attributes('src')).toBe(`${base}weather-icons/14-rain.webp`)
})

test('the 7-day detail list shows an icon for every day', async () => {
  const wx = await open()

  const icons = wx.findAll('.week .wk-icon')
  expect(icons).toHaveLength(7)
  expect(icons.map((i) => i.attributes('src'))).toEqual([
    `${base}weather-icons/23-snow-light.webp`,
    `${base}weather-icons/01-clear.webp`,
    `${base}weather-icons/03-partly-cloudy.webp`,
    `${base}weather-icons/04-overcast.webp`,
    `${base}weather-icons/14-rain.webp`,
    `${base}weather-icons/17-showers.webp`,
    `${base}weather-icons/30-thunderstorm.webp`,
  ])
})

test('nothing else in the card changed: the folded bar still opens on press', async () => {
  const wx = await open()

  expect(wx.get('.wx').classes()).not.toContain('open')
  await wx.get('.wx-toggle').trigger('click')
  expect(wx.get('.wx').classes()).toContain('open')
  expect(wx.get('.wx-toggle').attributes('aria-expanded')).toBe('true')
})
