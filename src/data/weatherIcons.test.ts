/// <reference types="node" />
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import {
  DAY_ICONS,
  FALLBACK_ICON,
  ICON_DIR,
  ICON_FILES,
  ICON_LABELS,
  NIGHT_ICONS,
  SPECIAL_ICON_FILES,
  iconFor,
  iconLabelFor,
  iconUrl,
  type IconFile,
} from './weatherIcons'

// 사용자가 준 weather-map.json의 29개 코드 매핑. 이 표가 바뀌면 아이콘이 바뀐 것이다.
const EXPECTED_DAY: Record<number, string> = {
  0: '01-clear.webp',
  1: '02-mostly-clear.webp',
  2: '03-partly-cloudy.webp',
  3: '04-overcast.webp',
  45: '05-fog.webp',
  48: '06-rime-fog.webp',
  51: '10-drizzle-light.webp',
  53: '11-drizzle.webp',
  55: '12-drizzle-heavy.webp',
  61: '13-rain-light.webp',
  63: '14-rain.webp',
  65: '15-rain-heavy.webp',
  80: '16-showers-light.webp',
  81: '17-showers.webp',
  82: '18-showers-heavy.webp',
  56: '19-freezing-drizzle-light.webp',
  57: '20-freezing-drizzle-heavy.webp',
  66: '21-freezing-rain-light.webp',
  67: '22-freezing-rain-heavy.webp',
  71: '23-snow-light.webp',
  73: '24-snow.webp',
  75: '25-snow-heavy.webp',
  77: '26-snow-grains.webp',
  85: '27-snow-showers-light.webp',
  86: '28-snow-showers-heavy.webp',
  95: '30-thunderstorm.webp',
  97: '31-thunderstorm-heavy.webp',
  96: '32-thunderstorm-hail.webp',
  99: '32-thunderstorm-hail.webp',
}

// VP8L(무손실) 헤더에서 가로·세로·알파 사용 여부를 읽는다.
function webpInfo(file: string) {
  const buf = readFileSync(`${process.cwd()}/public/${ICON_DIR}${file}`)
  const riff = buf.subarray(0, 4).toString('ascii')
  const webp = buf.subarray(8, 12).toString('ascii')
  const chunk = buf.subarray(12, 16).toString('ascii')
  const v = buf.readUInt32LE(21)
  return { riff, webp, chunk, width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1, alpha: ((v >> 28) & 1) === 1 }
}

test('all 39 icon files are in public/weather-icons as 128×128 transparent WebP', () => {
  expect(ICON_FILES).toHaveLength(39)
  expect(new Set(ICON_FILES).size).toBe(39) // 이름이 겹치지 않는다

  const hashes = new Set<string>()
  for (const file of ICON_FILES) {
    const path = `public/${ICON_DIR}${file}`
    expect(existsSync(path), file).toBe(true)
    const info = webpInfo(file)
    expect([info.riff, info.webp, info.chunk], file).toEqual(['RIFF', 'WEBP', 'VP8L'])
    expect([info.width, info.height, info.alpha], file).toEqual([128, 128, true])
    hashes.add(createHash('sha256').update(readFileSync(path)).digest('hex'))
  }
  // 39장이 모두 다른 그림이어야 한다(같은 파일을 이름만 바꿔 넣은 경우를 잡는다).
  expect(hashes.size).toBe(39)
})

test('the 29 Open-Meteo weather codes map exactly to the icon table the user gave', () => {
  expect(Object.keys(DAY_ICONS)).toHaveLength(29)
  const actual = Object.fromEntries(Object.entries(DAY_ICONS).map(([code, file]) => [Number(code), file]))
  expect(actual).toEqual(EXPECTED_DAY)
  for (const file of Object.values(DAY_ICONS)) expect(ICON_FILES, file).toContain(file)
})

test('0/1/2 switch to night icons after dark; every other code keeps its day icon', () => {
  expect(NIGHT_ICONS).toEqual({ 0: '07-clear-night.webp', 1: '08-mostly-clear-night.webp', 2: '09-partly-cloudy-night.webp' })
  for (const [code, night] of Object.entries(NIGHT_ICONS)) {
    expect(iconFor(Number(code), false), `code ${code}`).toBe(night)
    expect(iconFor(Number(code), true), `code ${code}`).toBe(DAY_ICONS[Number(code)])
  }
  for (const code of Object.keys(DAY_ICONS).map(Number)) {
    if (code <= 2) continue
    expect(iconFor(code, false), `code ${code}`).toBe(iconFor(code, true))
  }
})

test('clear sky (code 0) is a normal sunny icon, not the fallback', () => {
  expect(iconFor(0, true)).toBe('01-clear.webp')
  expect(iconFor(0, true)).not.toBe(FALLBACK_ICON)
  expect(iconFor(0, false)).not.toBe(FALLBACK_ICON)
})

test('missing or unknown weather codes fall back to 38-unknown', () => {
  for (const code of [null, undefined, Number.NaN, 4, 9, 100, -1]) {
    expect(iconFor(code, true), `code ${String(code)}`).toBe('38-unknown.webp')
    expect(iconFor(code, false), `code ${String(code)}`).toBe('38-unknown.webp')
  }
  expect(iconLabelFor(null)).toBe('날씨 정보 없음')
})

test('fog, rime fog, drizzle, rain, freezing rain and snow are all told apart', () => {
  expect(iconFor(45)).toBe('05-fog.webp')
  expect(iconFor(48)).toBe('06-rime-fog.webp')
  expect(iconFor(45)).not.toBe(iconFor(48))

  // 이슬비(51/53/55) vs 비(61/63/65) vs 어는 비(66/67) — 예전 이모지에서는 같은 그림이었다
  expect(new Set([51, 53, 55].map((c) => iconFor(c))).size).toBe(3)
  expect(new Set([61, 63, 65].map((c) => iconFor(c))).size).toBe(3)
  expect(new Set([66, 67].map((c) => iconFor(c))).size).toBe(2)
  expect(iconFor(53)).not.toBe(iconFor(63))
  expect(iconFor(63)).not.toBe(iconFor(66))
  expect(iconFor(56)).not.toBe(iconFor(51))

  // 소나기(80/81/82)와 소낙눈(85/86)은 서로 다르다
  expect(iconFor(81)).not.toBe(iconFor(85))
})

test('the special icons are stored but never attached to a weather code', () => {
  const used = new Set<string>([...Object.values(DAY_ICONS), ...Object.values(NIGHT_ICONS)])
  for (const special of SPECIAL_ICON_FILES) {
    expect(ICON_FILES, special).toContain(special)
    expect(used.has(special), special).toBe(false)
  }
  // 화면에 쓰이는 fallback은 보조 아이콘 38 하나뿐이다
  expect(FALLBACK_ICON).toBe('38-unknown.webp')
  // 진눈깨비(29)·우박(39)은 그림은 있지만 Open-Meteo 기본 코드로는 확인되지 않아 붙이지 않는다
  expect(ICON_LABELS['29-sleet.webp']).toBe('진눈깨비')
  expect(ICON_LABELS['39-hail.webp']).toBe('우박')
  expect(iconLabelFor(63)).not.toBe('진눈깨비')
  expect(iconLabelFor(71)).not.toBe('진눈깨비')
})

test('each weather code gets its own Korean name (only 96/99 share one picture and name)', () => {
  const labels = Object.keys(DAY_ICONS).map((code) => iconLabelFor(Number(code)))
  expect(new Set(labels).size).toBe(28) // 29개 코드 − 우박 뇌우(96·99)
  expect(iconLabelFor(45)).toBe('안개')
  expect(iconLabelFor(48)).toBe('착빙 안개')
  expect(iconLabelFor(51)).toBe('약한 이슬비')
  expect(iconLabelFor(63)).toBe('비')
  expect(iconLabelFor(66)).toBe('약한 어는 비')
  expect(iconLabelFor(85)).toBe('약한 소낙눈')
})

test('every icon has a Korean name, and the file URL keeps the GitHub Pages base path', () => {
  expect(Object.keys(ICON_LABELS)).toHaveLength(39)
  for (const file of ICON_FILES) expect(ICON_LABELS[file as IconFile].length, file).toBeGreaterThan(0)
  expect(iconUrl('01-clear.webp')).toBe(`${import.meta.env.BASE_URL}weather-icons/01-clear.webp`)
})
