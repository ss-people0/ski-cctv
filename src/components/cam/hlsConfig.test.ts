import { expect, test } from 'vitest'
import { previewVhsConfig } from './hlsConfig'

test('VHS plays HLS in Chrome and Safari with low initial playlist and smooth quality changes', () => {
  expect(previewVhsConfig(false)).toMatchObject({
    enableLowInitialPlaylist: true, // 첫 화면을 빨리 띄우는 낮은 화질부터
    smoothQualityChange: true, // 화질 전환 때 끊기지 않게
    overrideNative: true, // Safari에서도 VHS(MSE)를 쓴다(iOS처럼 MSE가 없으면 알아서 네이티브로)
  })
})

test('preview mode caps VHS playlist retries so HlsPlayer can reconnect the source promptly', () => {
  expect(previewVhsConfig(false).maxPlaylistRetries).toBe(1)
})

test('continuous live keeps the VHS default retry policy so the top player never gives up on a transient error', () => {
  expect(previewVhsConfig(true)).toEqual({
    enableLowInitialPlaylist: true,
    smoothQualityChange: true,
    overrideNative: true,
  })
})
