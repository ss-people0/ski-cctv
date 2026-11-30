import { expect, test } from 'vitest'
import { weatherFrom } from './weather'
import { resorts } from './cams'

test('clear sky shows the sun icon by day and the clear-night icon by night, temperature rounded', () => {
  expect(weatherFrom(0, 2.6, true)).toEqual({ temp: 3, code: 0, isDay: true, icon: '01-clear.webp', label: '맑음' })
  expect(weatherFrom(0, -3.4, false)).toEqual({
    temp: -3,
    code: 0,
    isDay: false,
    icon: '07-clear-night.webp',
    label: '맑은 밤',
  })
})

test('snow codes keep their own icons — light, snow, heavy, grains and showers are not one blob', () => {
  expect(weatherFrom(71, -5, true).icon).toBe('23-snow-light.webp')
  expect(weatherFrom(73, -5, true).icon).toBe('24-snow.webp')
  expect(weatherFrom(75, -5, true).icon).toBe('25-snow-heavy.webp')
  expect(weatherFrom(77, -5, true).icon).toBe('26-snow-grains.webp')
  expect(weatherFrom(85, -5, true).label).toBe('약한 소낙눈')
  expect(weatherFrom(86, -5, true).label).toBe('강한 소낙눈')
})

test('overcast and rain map correctly', () => {
  expect(weatherFrom(3, 1, true)).toMatchObject({ icon: '04-overcast.webp', label: '흐림' })
  expect(weatherFrom(63, 4, true).icon).toBe('14-rain.webp')
})

test('every resort has coordinates for weather lookup', () => {
  resorts.forEach((resort) => {
    expect(resort.coord, resort.id).toBeTruthy()
    expect(resort.coord!.lat).toBeGreaterThan(33)
    expect(resort.coord!.lat).toBeLessThan(39)
  })
})

test('snow and rain icons are visibly different', () => {
  expect(weatherFrom(73, -2, true).icon).not.toBe(weatherFrom(63, 2, true).icon)
  expect(weatherFrom(85, -2, true).icon).not.toBe(weatherFrom(81, 2, true).icon)
})
