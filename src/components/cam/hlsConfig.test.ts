import { expect, test } from 'vitest'
import { previewHlsConfig } from './hlsConfig'

test('preview mode prefetches only what the 15s preview shows, starting two segments behind live', () => {
  expect(previewHlsConfig(15)).toEqual({
    maxBufferLength: 15, // hls.js 기본 30초 → 15초
    maxMaxBufferLength: 20, // 기본 600초 → 20초(5초 여유)
    liveSyncDurationCount: 2, // 기본 3
    backBufferLength: 0, // 기본 30초 → 이미 본 구간은 버린다
  })
})

test('a shorter preview shortens the buffer with it, and longer previews stay capped at 15/20', () => {
  expect(previewHlsConfig(10)).toMatchObject({ maxBufferLength: 10, maxMaxBufferLength: 15 })
  expect(previewHlsConfig(30)).toMatchObject({ maxBufferLength: 15, maxMaxBufferLength: 20 })
  expect(previewHlsConfig(0)).toMatchObject({ maxBufferLength: 1 }) // 0·음수도 1초로 막는다
})

test('continuous live keeps the hls.js default buffer policy so the top player never stalls', () => {
  expect(previewHlsConfig(15, true)).toEqual({})
})
