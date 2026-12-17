import { mount } from '@vue/test-utils'
import { afterEach, expect, test, vi } from 'vitest'
import VivaldiPlayer from './VivaldiPlayer.vue'

// 비발디파크는 hls가 아니라 소노 WESP SDK로 재생한다. 실제 SDK는 800KB 스크립트라
// 테스트에서는 같은 모양의 가짜 컨트롤러를 window에 꽂아 두고 확인한다.
class FakeController {
  disposed = false
  layouts: [number, number][] = []
  private onReady?: () => void
  private id: string
  constructor(id: string) {
    this.id = id
    sdk.controllers.push(this)
  }
  init(onReady: () => void) {
    this.onReady = onReady
  }
  /** SDK가 로그인을 마치고 콜백을 부른 상태(아직 영상이 없을 수도 있다). */
  ready(withFrames: boolean | 'jpeg' = true) {
    const host = document.getElementById(this.id)
    if (withFrames === 'jpeg') {
      // 2026-12-10 이후 SDK는 영상을 <video>가 아니라 JPEG <img>로 보낸다(<video>는 비어 있다).
      const video = document.createElement('video')
      const img = document.createElement('img')
      img.className = '__video-jpeg-image'
      Object.defineProperty(img, 'naturalWidth', { value: 640 })
      host?.append(video, img)
    } else if (withFrames) {
      const video = document.createElement('video')
      Object.defineProperty(video, 'readyState', { value: 4 })
      host?.appendChild(video)
    }
    this.onReady?.()
  }
  changeLayout(count: number, first: number) {
    this.layouts.push([count, first])
  }
  dispose() {
    this.disposed = true
  }
}

const sdk = {
  controllers: [] as FakeController[],
  install() {
    this.controllers = []
    ;(window as unknown as { WespJSSDK?: unknown }).WespJSSDK = { MonitorUIController: FakeController }
  },
}

const PROPS = { channel: 8, serial: 'TW0014A15451', token: ';test', label: '비발디파크 블루스', playLimitSec: 30, fallbackUrl: 'https://example.test/cam' }

afterEach(() => {
  delete (window as unknown as { WespJSSDK?: unknown }).WespJSSDK
  vi.useRealTimers()
})

test('플레이어가 준비되면 한 채널만 보여 주고 미리보기 시간을 센다', async () => {
  vi.useFakeTimers()
  sdk.install()
  const player = mount(VivaldiPlayer, { props: PROPS, attachTo: document.body })
  await vi.waitFor(() => expect(sdk.controllers).toHaveLength(1))

  sdk.controllers[0].ready()
  await player.vm.$nextTick()
  expect(sdk.controllers[0].layouts).toEqual([[1, 7]]) // 채널 8 → SDK 인덱스 7
  expect(player.get('.countdown').text()).toContain('미리보기 30초')

  vi.advanceTimersByTime(30_000)
  await player.vm.$nextTick()
  expect(player.emitted('end')).toHaveLength(1)
  player.unmount()
})

test('10분 라이브는 남은 시간을 분:초로 보여 주고 시간이 다 되면 끝낸다', async () => {
  vi.useFakeTimers()
  sdk.install()
  const player = mount(VivaldiPlayer, { props: { ...PROPS, playLimitSec: 600 }, attachTo: document.body })
  await vi.waitFor(() => expect(sdk.controllers).toHaveLength(1))

  sdk.controllers[0].ready()
  await player.vm.$nextTick()
  expect(player.get('.countdown').text()).toBe('● LIVE 10:00')

  vi.advanceTimersByTime(65_000)
  await player.vm.$nextTick()
  expect(player.get('.countdown').text()).toBe('● LIVE 8:55')

  vi.advanceTimersByTime(535_000)
  await player.vm.$nextTick()
  expect(player.emitted('end')).toHaveLength(1)
  player.unmount()
})

test('화면에서 사라지면 SDK 플레이어를 정리한다(dispose)', async () => {
  sdk.install()
  const player = mount(VivaldiPlayer, { props: PROPS, attachTo: document.body })
  await vi.waitFor(() => expect(sdk.controllers).toHaveLength(1))

  player.unmount()
  expect(sdk.controllers[0].disposed).toBe(true)
})

test('재생은 시작됐는데 화면이 안 들어오면 8초 뒤 안내로 바꾼다', async () => {
  vi.useFakeTimers()
  sdk.install()
  const player = mount(VivaldiPlayer, { props: PROPS, attachTo: document.body })
  await vi.waitFor(() => expect(sdk.controllers).toHaveLength(1))

  sdk.controllers[0].ready(false) // 프레임 없이 콜백만 온 상태
  vi.advanceTimersByTime(8500)
  await player.vm.$nextTick()
  expect(player.find('.note.error').exists()).toBe(true)
  player.unmount()
})

test('영상이 JPEG 이미지로만 들어와도 재생 중으로 본다(오류 안내로 바꾸지 않는다)', async () => {
  vi.useFakeTimers()
  sdk.install()
  const player = mount(VivaldiPlayer, { props: PROPS, attachTo: document.body })
  await vi.waitFor(() => expect(sdk.controllers).toHaveLength(1))

  sdk.controllers[0].ready('jpeg')
  vi.advanceTimersByTime(9000)
  await player.vm.$nextTick()
  expect(player.find('.note.error').exists()).toBe(false)
  player.unmount()
})

test('SDK가 플레이어를 만들지 못하면 안내와 다시 시도·공식 페이지 링크를 보여 준다', async () => {
  ;(window as unknown as { WespJSSDK?: unknown }).WespJSSDK = {
    MonitorUIController: class {
      constructor() {
        throw new Error('no player')
      }
    },
  }
  const player = mount(VivaldiPlayer, { props: PROPS, attachTo: document.body })
  await vi.waitFor(() => expect(player.find('.note.error').exists()).toBe(true))

  expect(player.get('.note.error').text()).toContain('지금은 영상을 볼 수 없어요')
  expect(player.get('.fallback button').text()).toContain('다시 시도')
  expect(player.get('.fallback a').attributes('href')).toBe(PROPS.fallbackUrl)
  player.unmount()
})
