import { expect, test } from 'vitest'
import { hlsJsMode, isSafariUa, managedMediaSourceMode, previewHlsConfig, previewVhsConfig } from './hlsConfig'

test('VHS plays HLS in Chrome and Safari with low initial playlist and smooth quality changes', () => {
  expect(previewVhsConfig(false)).toMatchObject({
    enableLowInitialPlaylist: true, // 첫 화면을 빨리 띄우는 낮은 화질부터
    smoothQualityChange: true, // 화질 전환 때 끊기지 않게
    overrideNative: true, // Chrome 등은 VHS(MSE)
  })
})

test('Safari uses its own native HLS player instead of VHS', () => {
  expect(previewVhsConfig(false, true).overrideNative).toBe(false)
  expect(previewVhsConfig(true, true).overrideNative).toBe(false)
})

test('isSafariUa tells Safari apart from Chrome-family browsers', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
  const ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
  const chrome = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
  const crios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1'
  expect([isSafariUa(mac), isSafariUa(ios), isSafariUa(chrome), isSafariUa(crios)]).toEqual([true, true, false, false])
})

test('preview mode caps VHS playlist retries so HlsPlayer can reconnect the source promptly', () => {
  expect(previewVhsConfig(false).maxPlaylistRetries).toBe(1)
})

test('continuous live keeps the VHS default retry policy so the top player never gives up on a transient error', () => {
  expect(previewVhsConfig(true, false)).toEqual({
    enableLowInitialPlaylist: true,
    smoothQualityChange: true,
    overrideNative: true,
  })
})

test('iPhone-like browsers (ManagedMediaSource only) play through VHS, desktop browsers keep their own path', () => {
  expect(managedMediaSourceMode('', false, true)).toBe(true) // 아이폰: MediaSource 없음, ManagedMediaSource 있음
  expect(managedMediaSourceMode('', true, true)).toBe(false) // 맥 사파리: 둘 다 있음 → 자체 재생기 유지
  expect(managedMediaSourceMode('', true, false)).toBe(false) // 크롬: MediaSource만
  expect(managedMediaSourceMode('', false, false)).toBe(false) // 오래된 iOS: 둘 다 없음
})

test('?nomms turns the iPhone path off and ?mms forces it only where ManagedMediaSource exists', () => {
  expect(managedMediaSourceMode('?camdebug&nomms', false, true)).toBe(false)
  expect(managedMediaSourceMode('?mms', true, true)).toBe(true)
  expect(managedMediaSourceMode('?camdebug&mms&v=4', true, true)).toBe(true)
  expect(managedMediaSourceMode('?mms', true, false)).toBe(false)
})

test('the ManagedMediaSource path forces VHS over native playback and opts into MMS', () => {
  expect(previewVhsConfig(false, true, true)).toMatchObject({ overrideNative: true, experimentalUseMMS: true })
  expect(previewVhsConfig(true, true, true)).toMatchObject({ overrideNative: true, experimentalUseMMS: true })
  expect(previewVhsConfig(false, true, false)).not.toHaveProperty('experimentalUseMMS')
})

const IOS_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const MAC_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
const CHROME_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const WELLI = 'https://live.wellihillipark.com/wellihillipark/_definst_/cam03.stream/playlist.m3u8'

test('only Wellihilli on Safari with MediaSource/ManagedMediaSource plays through hls.js', () => {
  expect(hlsJsMode(WELLI, MAC_UA, true)).toBe(true)
  expect(hlsJsMode(WELLI, IOS_UA, true)).toBe(true)
  expect(hlsJsMode(WELLI, IOS_UA, false)).toBe(false) // MSE도 MMS도 없는 옛 iOS
  expect(hlsJsMode(WELLI, CHROME_UA, true)).toBe(false) // 크롬은 video.js
  expect(hlsJsMode('https://live.yongpyong.co.kr/cam08/index.m3u8', MAC_UA, true)).toBe(false) // 다른 스키장은 그대로
  expect(hlsJsMode('https://168-110-45-62.sslip.io/api/high1?ch=3&f=playlist.m3u8', IOS_UA, true)).toBe(false)
})

test('previews buffer only about the preview length, while continuous live keeps the hls.js defaults', () => {
  expect(previewHlsConfig(15)).toEqual({ maxBufferLength: 15, maxMaxBufferLength: 20, liveSyncDurationCount: 2, backBufferLength: 0 })
  expect(previewHlsConfig(8)).toMatchObject({ maxBufferLength: 8, maxMaxBufferLength: 13 })
  expect(previewHlsConfig(0)).toMatchObject({ maxBufferLength: 1 })
  expect(previewHlsConfig(15, true)).toEqual({})
})
