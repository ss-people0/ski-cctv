import { mount } from '@vue/test-utils'
import { expect, test } from 'vitest'
import WeatherIcon from './WeatherIcon.vue'

const base = import.meta.env.BASE_URL

test('shows the icon that matches the weather code and size, with a Korean alt name', () => {
  const icon = mount(WeatherIcon, { props: { code: 71, size: 36 } })

  const img = icon.get('img')
  expect(img.attributes('src')).toBe(`${base}weather-icons/23-snow-light.webp`)
  expect(img.attributes('width')).toBe('36')
  expect(img.attributes('height')).toBe('36')
  expect(img.attributes('alt')).toBe('약한 눈')
})

test('night codes get the night picture, and a missing code gets the unknown one', () => {
  expect(mount(WeatherIcon, { props: { code: 2, isDay: false } }).get('img').attributes('src')).toBe(
    `${base}weather-icons/09-partly-cloudy-night.webp`,
  )
  expect(mount(WeatherIcon, { props: { code: null } }).get('img').attributes('src')).toBe(
    `${base}weather-icons/38-unknown.webp`,
  )
})

test('the alt name can be blanked when the text next to it already says the weather', () => {
  expect(mount(WeatherIcon, { props: { code: 0, label: '' } }).get('img').attributes('alt')).toBe('')
})

test('a picture that fails to load falls back once — it does not ask for the broken file again', async () => {
  const icon = mount(WeatherIcon, { props: { code: 63 } })
  const img = icon.get('img')
  expect(img.attributes('src')).toContain('14-rain.webp')

  await img.trigger('error')
  expect(icon.get('img').attributes('src')).toBe(`${base}weather-icons/38-unknown.webp`)

  // fallback 그림까지 실패해도 다시 부르지 않는다(무한 재호출 방지).
  await icon.get('img').trigger('error')
  await icon.get('img').trigger('error')
  expect(icon.get('img').attributes('src')).toBe(`${base}weather-icons/38-unknown.webp`)
})

test('a new weather code retries a picture after a failure', async () => {
  const icon = mount(WeatherIcon, { props: { code: 63 } })

  await icon.get('img').trigger('error')
  expect(icon.get('img').attributes('src')).toContain('38-unknown.webp')

  await icon.setProps({ code: 45 })
  expect(icon.get('img').attributes('src')).toBe(`${base}weather-icons/05-fog.webp`)
})
