import { expect, test } from 'vitest'
import { isSafariUa, previewVhsConfig } from './hlsConfig'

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
