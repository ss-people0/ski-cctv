import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// video.js는 jsdom에 MSE·디코더가 없어 실제로 재생할 수 없다. 여기서는 HlsPlayer가 만드는
// player 옵션·source·error 처리·정리만 확인하므로 video.js를 가짜 플레이어로 바꿔 끼운다.
const { videojsMock, playerMock } = vi.hoisted(() => {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
  const playerMock = {
    listeners,
    on: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      listeners.set(event, [...(listeners.get(event) ?? []), listener])
    }),
    off: vi.fn(),
    src: vi.fn(),
    play: vi.fn(() => Promise.resolve()),
    error: vi.fn(),
    dispose: vi.fn(),
    reset: vi.fn(),
    el: vi.fn(() => document.createElement('div')),
    // 테스트에서 video.js의 error 이벤트를 일으킨다.
    emitError() {
      for (const listener of [...(listeners.get('error') ?? [])]) listener()
    },
  }
  const videojsMock = vi.fn((_el: HTMLVideoElement, _options?: Record<string, unknown>) => playerMock)
  return { videojsMock, playerMock }
})
vi.mock('video.js', () => ({ default: videojsMock }))

// hls.js도 jsdom에선 재생할 수 없어 가짜로 바꿔 끼운다: 만든 옵션·소스·오류 처리·정리만 확인한다.
const { HlsMock, hlsInstance } = vi.hoisted(() => {
  const handlers = new Map<string, Array<(...args: unknown[]) => void>>()
  const hlsInstance = {
    handlers,
    on: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
      handlers.set(event, [...(handlers.get(event) ?? []), handler])
    }),
    loadSource: vi.fn(),
    attachMedia: vi.fn(),
    startLoad: vi.fn(),
    stopLoad: vi.fn(),
    destroy: vi.fn(),
    emitError(fatal: boolean) {
      for (const handler of [...(handlers.get('hlsError') ?? [])]) handler('hlsError', { fatal })
    },
  }
  const HlsMock = Object.assign(
    vi.fn(function () {
      return hlsInstance
    }),
    { isSupported: vi.fn(() => true), Events: { ERROR: 'hlsError' } },
  )
  return { HlsMock, hlsInstance }
})
vi.mock('hls.js', () => ({ default: HlsMock }))

import HlsPlayer from './HlsPlayer.vue'

const PROPS = { url: 'https://example.test/live.m3u8', playLimitSec: 15, label: '테스트 캠' }
const HLS_SOURCE = { src: PROPS.url, type: 'application/x-mpegURL' }

// jsdom의 document.hidden은 읽기 전용이라 테스트에서 갈아 끼운다.
function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
}

beforeEach(() => {
  videojsMock.mockClear()
  playerMock.on.mockClear()
  playerMock.off.mockClear()
  playerMock.src.mockClear()
  playerMock.play.mockClear()
  playerMock.play.mockImplementation(() => Promise.resolve())
  playerMock.error.mockClear()
  playerMock.dispose.mockClear()
  playerMock.reset.mockClear()
  playerMock.el.mockClear()
  playerMock.listeners.clear()
  HlsMock.mockClear()
  HlsMock.isSupported.mockReturnValue(true)
  hlsInstance.on.mockClear()
  hlsInstance.loadSource.mockClear()
  hlsInstance.attachMedia.mockClear()
  hlsInstance.startLoad.mockClear()
  hlsInstance.stopLoad.mockClear()
  hlsInstance.destroy.mockClear()
  hlsInstance.handlers.clear()
  // jsdom에는 load()·pause() 구현이 없어 막아 둔다(정리 동작은 그대로 확인한다).
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  setHidden(false)
  Reflect.deleteProperty(window, 'MediaSource')
})
// 앞 테스트가 남긴 플레이어가 visibilitychange 등에 함께 반응하지 않게 매 테스트 뒤 자동 언마운트한다.
enableAutoUnmount(afterEach)

async function playFor(continuous: boolean, seconds: number) {
  vi.useFakeTimers()
  const player = mount(HlsPlayer, { props: { ...PROPS, continuous } })
  await player.get('video').trigger('loadedmetadata') // 영상이 들어온 순간부터 시간을 잰다
  await player.get('video').trigger('loadeddata') // 첫 화면이 떠서 첫 화면 한도가 풀린 상태
  vi.advanceTimersByTime(seconds * 1000)
  await player.vm.$nextTick()
  return player
}

test('without continuous the preview ends after playLimitSec', async () => {
  const player = await playFor(false, 15)

  expect(player.emitted('end')).toHaveLength(1)
})

test('the preview countdown restarts when playback really starts so slow loading does not eat the preview (Safari gives metadata early)', async () => {
  vi.useFakeTimers()
  const player = mount(HlsPlayer, { props: { ...PROPS, continuous: false } })
  await player.get('video').trigger('loadedmetadata') // 사파리: 정보는 일찍 온다
  vi.advanceTimersByTime(6000) // 첫 화면까지 6초 걸림
  await player.vm.$nextTick()
  expect(player.get('.countdown').text()).toContain('미리보기 9초')

  await player.get('video').trigger('loadeddata') // 첫 화면(아직 재생은 아님)
  vi.advanceTimersByTime(2000)
  await player.vm.$nextTick()
  expect(player.get('.countdown').text()).toContain('미리보기 7초') // 계속 세는 중
  await player.get('video').trigger('playing') // 실제 재생 시작
  expect(player.get('.countdown').text()).toContain('미리보기 15초') // 처음부터 다시

  vi.advanceTimersByTime(14000)
  await player.vm.$nextTick()
  expect(player.emitted('end')).toBeUndefined() // 첫 화면부터 15초를 다 보여 준다
  vi.advanceTimersByTime(1000)
  expect(player.emitted('end')).toHaveLength(1)
})

test('continuous keeps chaining 15-second segments and shows LIVE instead of a countdown', async () => {
  const player = await playFor(true, 60)

  expect(player.emitted('end')).toBeUndefined()
  expect(player.get('.countdown').text()).toContain('LIVE')
})

test('on Safari the loading card stays until playback is really possible, not just until the first frame (readyState 2)', async () => {
  const player = mount(HlsPlayer, { props: PROPS })
  const video = player.get('video').element as HTMLVideoElement
  Object.defineProperty(video, 'readyState', { configurable: true, get: () => 2 }) // HAVE_CURRENT_DATA: 첫 프레임뿐

  await player.get('video').trigger('loadeddata')
  expect(player.find('.loading').exists()).toBe(true) // 아직 재생할 수 없다 → 로딩 카드 유지
  expect(player.emitted('ready')).toBeUndefined()

  Object.defineProperty(video, 'readyState', { configurable: true, get: () => 4 })
  await player.get('video').trigger('canplay')
  expect(player.find('.loading').exists()).toBe(false)
  expect(player.emitted('ready')).toHaveLength(1)
})

test('the loading card stays until the first frame arrives and then disappears', async () => {
  const player = mount(HlsPlayer, { props: PROPS })

  const card = player.get('.loading')
  expect(card.text()).toContain('영상을 불러오는 중이에요...')
  expect(card.text()).toContain('잠시만 기다려 주세요 (보통 3~10초)')
  expect(player.find('.spinner').exists()).toBe(true) // 회전 스피너
  expect(player.get('video').classes()).not.toContain('is-ready') // 영상은 아직 감춰 둔다

  await player.get('video').trigger('loadedmetadata') // 메타데이터만으로는 화면이 아직 없다
  expect(player.find('.loading').exists()).toBe(true)

  await player.get('video').trigger('loadeddata')
  expect(player.find('.loading').exists()).toBe(false)
  expect(player.get('video').classes()).toContain('is-ready')
  expect(player.emitted('ready')).toHaveLength(1)
})

test('playing also clears the loading card, and ready is reported only once', async () => {
  const player = mount(HlsPlayer, { props: PROPS })

  await player.get('video').trigger('playing')
  await player.get('video').trigger('loadeddata')

  expect(player.find('.loading').exists()).toBe(false)
  expect(player.emitted('ready')).toHaveLength(1)
})

test('hiding the screen stops the preview at once and the countdown does not keep running', async () => {
  vi.useFakeTimers()
  const player = mount(HlsPlayer, { props: PROPS })
  expect(playerMock.src).toHaveBeenLastCalledWith(HLS_SOURCE)
  await player.get('video').trigger('loadedmetadata')
  vi.advanceTimersByTime(3_000) // 3초쯤 보고 있다가

  setHidden(true)
  document.dispatchEvent(new Event('visibilitychange'))
  await player.vm.$nextTick()

  expect(player.emitted('end')).toHaveLength(1) // 바로 끝난다(부모가 플레이어를 걷어 낸다)
  expect(playerMock.dispose).toHaveBeenCalledTimes(1) // 남은 요청도 끊는다
  expect(player.get('video').attributes('src')).toBeUndefined()

  vi.advanceTimersByTime(30_000)
  expect(player.emitted('end')).toHaveLength(1) // 멈춘 뒤에는 카운트다운이 더 돌지 않는다
})

test('a late frame after the screen was hidden reports neither ready nor error', async () => {
  vi.useFakeTimers()
  const player = mount(HlsPlayer, { props: PROPS })
  setHidden(true)
  document.dispatchEvent(new Event('visibilitychange'))
  await player.vm.$nextTick()
  const ends = player.emitted('end')?.length ?? 0

  await player.get('video').trigger('playing')
  playerMock.emitError() // 정리 뒤 늦게 도착한 video.js 오류
  vi.advanceTimersByTime(20_000)

  expect(player.emitted('ready')).toBeUndefined()
  expect(player.emitted('end')).toHaveLength(ends)
  expect(player.emitted('error')).toBeUndefined()
})

test('mounts video.js with muted inline autoplay, no built-in controls and the VHS options for HLS', () => {
  const player = mount(HlsPlayer, { props: PROPS })

  expect(videojsMock).toHaveBeenCalledTimes(1)
  const [el, options] = videojsMock.mock.calls[0]
  expect(options).toBeDefined()
  expect(el).toBe(player.get('video').element)
  expect(options).toMatchObject({
    autoplay: true,
    muted: true,
    controls: false, // 브라우저 기본 재생바 없이 커스텀 전체화면 버튼만
    playsinline: true,
    html5: {
      vhs: {
        enableLowInitialPlaylist: true,
        smoothQualityChange: true,
        overrideNative: true,
        maxPlaylistRetries: 1,
      },
      nativeVideoTracks: false,
      nativeAudioTracks: false,
    },
  })
  // 우리 UX만 보이게 video.js 기본 UI 컴포넌트는 만들지 않는다.
  expect(options).toMatchObject({ controlBar: false, bigPlayButton: false, loadingSpinner: false, errorDisplay: false })
  expect(playerMock.on).toHaveBeenCalledWith('error', expect.any(Function))
  // 우리 CSS가 video.js 래퍼 상자를 꽉 채우게 하려고 .video-js 클래스를 붙인다.
  expect(playerMock.el.mock.results[0]?.value).toBeInstanceOf(HTMLElement)
  expect((playerMock.el.mock.results[0]?.value as HTMLElement).classList.contains('video-js')).toBe(true)
  expect(playerMock.src).toHaveBeenCalledWith(HLS_SOURCE)
  expect(playerMock.play).toHaveBeenCalled()
})

test('a player error before the first frame reconnects the same source shortly after instead of failing at once', async () => {
  vi.useFakeTimers()
  const player = mount(HlsPlayer, { props: PROPS })
  expect(playerMock.src).toHaveBeenCalledTimes(1)

  playerMock.emitError()
  expect(player.emitted('error')).toBeUndefined() // 바로 죽지 않는다

  vi.advanceTimersByTime(799)
  expect(playerMock.src).toHaveBeenCalledTimes(1)

  vi.advanceTimersByTime(1)
  expect(playerMock.src).toHaveBeenCalledTimes(2)
  expect(playerMock.src).toHaveBeenLastCalledWith(HLS_SOURCE)
  expect(playerMock.error).toHaveBeenCalledWith(null) // 이전 오류 상태를 지운다
  expect(playerMock.play).toHaveBeenCalledTimes(2)
  expect(playerMock.reset).not.toHaveBeenCalled() // reset은 <video>를 새로 만들어 Vue 참조를 끊는다
  expect(player.emitted('error')).toBeUndefined()
  player.unmount()
})

test('keeps reconnecting across repeated errors and gives up with one final error after the retry limit', async () => {
  vi.useFakeTimers()
  const player = mount(HlsPlayer, { props: PROPS })
  expect(playerMock.src).toHaveBeenCalledTimes(1)

  let guard = 0
  while (player.emitted('error') === undefined && guard < 20) {
    playerMock.emitError()
    vi.advanceTimersByTime(800)
    await player.vm.$nextTick()
    guard += 1
  }

  expect(player.emitted('error')).toHaveLength(1)
  expect(playerMock.src).toHaveBeenCalledTimes(6) // 처음 1번 + 재시도 5번
  expect(playerMock.dispose).toHaveBeenCalledTimes(1)

  vi.advanceTimersByTime(30_000) // 한도(15초)나 늦은 오류로 또 알리지 않는다
  expect(player.emitted('error')).toHaveLength(1)
})

test('gives up at the load timeout when the first frame never arrives even without an error event', async () => {
  vi.useFakeTimers()
  const player = mount(HlsPlayer, { props: PROPS })

  vi.advanceTimersByTime(14_999)
  expect(player.emitted('error')).toBeUndefined()

  vi.advanceTimersByTime(1)
  expect(player.emitted('error')).toHaveLength(1)
  expect(playerMock.dispose).toHaveBeenCalledTimes(1)
})

test('a brief error after the first frame has shown reconnects without the loading card coming back or the load deadline firing', async () => {
  vi.useFakeTimers()
  const player = mount(HlsPlayer, { props: PROPS })
  await player.get('video').trigger('loadedmetadata')
  await player.get('video').trigger('loadeddata')
  await player.get('video').trigger('playing') // 실제로는 첫 화면과 함께 재생이 시작된다(이때 미리보기 시간을 다시 센다)
  vi.advanceTimersByTime(5_000) // 미리보기 중
  expect(playerMock.src).toHaveBeenCalledTimes(1)

  playerMock.emitError()
  expect(player.find('.loading').exists()).toBe(false) // 화면은 그대로 둔다
  vi.advanceTimersByTime(800)
  expect(playerMock.src).toHaveBeenCalledTimes(2) // 소스를 다시 붙여 살려 본다
  await player.get('video').trigger('playing') // 다시 재생이 흐르면 재시도 예산도 회복
  await player.vm.$nextTick()

  vi.advanceTimersByTime(9_200) // 재생 시작에서 15초(loadTimeoutSec 기본값과 같은 시점)
  expect(player.emitted('error')).toBeUndefined() // 이미 첫 화면이 떴으니 첫 화면 한도로 실패하지 않는다
  expect(player.emitted('end')).toHaveLength(1) // 미리보기는 제시간에 끝난다
})

test('the browser default playback bar is gone, and a fullscreen button appears only after the first frame', async () => {
  const player = mount(HlsPlayer, { props: PROPS })
  const video = player.get('video')

  expect(video.attributes('controls')).toBeUndefined()
  expect(video.attributes('autoplay')).toBeDefined()
  expect((video.element as HTMLVideoElement).muted).toBe(true) // 소리 없이 자동 재생
  expect(video.attributes('playsinline')).toBeDefined()
  expect(player.find('button.fullscreen').exists()).toBe(false) // 아직 로딩 중

  await video.trigger('loadeddata')

  const button = player.get('button.fullscreen')
  expect(button.attributes('aria-label')).toBe('전체화면')
  // 글자(⛶) 대신 정중앙에 오는 4모서리 SVG 아이콘을 쓴다(2026-12-01 사용자 지적: 아이콘이 치우쳐 보임).
  const icon = button.get('svg.fullscreen-icon')
  expect(icon.attributes('width')).toBe('18')
  expect(icon.attributes('height')).toBe('18')
  expect(icon.attributes('viewBox')).toBe('0 0 24 24')
  expect(icon.attributes('aria-hidden')).toBe('true') // 낭독기에는 버튼 이름(aria-label)만 들린다
  expect(icon.get('path').attributes('stroke')).toBe('currentColor')
  expect(button.text()).toBe('') // 글리프가 남아 있지 않다
})

async function openFullscreen() {
  const player = mount(HlsPlayer, { props: PROPS })
  await player.get('video').trigger('loadeddata')
  await player.get('button.fullscreen').trigger('click')
  return player
}

test('the fullscreen button opens a portrait fullscreen first, with rotate and close buttons', async () => {
  const player = await openFullscreen()

  expect(player.get('video').classes()).toEqual(expect.arrayContaining(['fs', 'fs-portrait']))
  expect(document.documentElement.classList.contains('fake-fs-open')).toBe(true)
  expect(player.find('button.fullscreen').exists()).toBe(false) // 일러스트용 버튼은 숨는다
  expect(player.get('button.fs-rotate').attributes('aria-label')).toBe('화면 전환')
  expect(player.get('button.fs-close').attributes('aria-label')).toBe('전체화면 닫기')
  expect(history.state?.fullscreen).toBe(true) // 뒤로가기로 닫으려고 쌓아 둔 칸
  player.unmount()
})

test('fullscreen keeps the cam name on the left and LIVE on the right, like the illustration view', async () => {
  const player = mount(HlsPlayer, { props: { ...PROPS, continuous: true } })
  await player.get('video').trigger('loadeddata')
  await player.get('video').trigger('loadedmetadata')
  await player.get('button.fullscreen').trigger('click')

  expect(player.get('.fs-name').text()).toBe(PROPS.label)
  expect(player.get('.fs-status').text()).toBe('● LIVE')
  player.unmount()
})

test('fullscreen shows the remaining preview seconds when the cam is not continuous', async () => {
  const player = mount(HlsPlayer, { props: PROPS })
  await player.get('video').trigger('loadeddata')
  await player.get('video').trigger('loadedmetadata')
  await player.get('button.fullscreen').trigger('click')

  expect(player.get('.fs-status').text()).toMatch(/^미리보기 \d+초$/)
  expect(player.get('.fs-status').classes()).not.toContain('live')
  player.unmount()
})

test('the rotate button switches between portrait and landscape fullscreen', async () => {
  const player = await openFullscreen()

  await player.get('button.fs-rotate').trigger('click')
  expect(player.get('video').classes()).toContain('fs-landscape')
  expect(player.get('.fs-controls').classes()).toContain('fs-landscape') // 버튼 상자도 같이 눕는다

  await player.get('button.fs-rotate').trigger('click')
  expect(player.get('video').classes()).toContain('fs-portrait')
  player.unmount()
})

test('the browser back button closes fullscreen only, back to the illustration view', async () => {
  const player = await openFullscreen()
  const resortState = { resortId: 'yongpyong' }

  history.replaceState(resortState, '') // 우리가 쌓은 칸이 빠진 뒤의 상태
  window.dispatchEvent(new PopStateEvent('popstate'))
  await player.vm.$nextTick()

  expect(player.get('video').classes()).not.toContain('fs')
  expect(player.find('.fs-controls').exists()).toBe(false)
  expect(player.find('button.fullscreen').exists()).toBe(true)
  expect(document.documentElement.classList.contains('fake-fs-open')).toBe(false)
  player.unmount()
})

test('the close button and Escape both close fullscreen', async () => {
  const player = await openFullscreen()
  await player.get('button.fs-close').trigger('click')
  expect(player.get('video').classes()).not.toContain('fs')

  await player.get('button.fullscreen').trigger('click')
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  await player.vm.$nextTick()
  expect(player.get('video').classes()).not.toContain('fs')
  player.unmount()
})

test('touch scrolling is blocked while fullscreen so the page behind does not move', async () => {
  const player = await openFullscreen()
  const move = new Event('touchmove', { cancelable: true })

  document.dispatchEvent(move)
  expect(move.defaultPrevented).toBe(true)

  await player.get('button.fs-close').trigger('click')
  const after = new Event('touchmove', { cancelable: true })
  document.dispatchEvent(after)
  expect(after.defaultPrevented).toBe(false) // 닫으면 다시 스크롤된다
  player.unmount()
})

function touch(type: string, y: number): Event {
  const event = new Event(type, { cancelable: true })
  const point = { clientX: 100, clientY: y }
  Object.assign(event, { touches: type === 'touchend' ? [] : [point], changedTouches: [point] })
  return event
}

test('dragging down in portrait fullscreen moves the screen with the finger, and letting go early snaps back', async () => {
  const player = await openFullscreen()
  const video = player.get('video').element as HTMLElement

  document.dispatchEvent(touch('touchstart', 100))
  document.dispatchEvent(touch('touchmove', 160))
  const controls = player.get('.fs-controls').element as HTMLElement
  expect(video.style.width).not.toBe('') // 끈 만큼 영상이 일러스트 칸 쪽으로 줄어든다
  expect(controls.style.opacity).not.toBe('')

  document.dispatchEvent(touch('touchend', 160)) // 90px 미만이라 제자리로
  expect(video.style.width).toBe('')
  expect(controls.style.opacity).toBe('')
  expect(player.get('video').classes()).toContain('fs')
  player.unmount()
})

test('dragging down far enough in portrait fullscreen closes it', async () => {
  const player = await openFullscreen()

  document.dispatchEvent(touch('touchstart', 100))
  document.dispatchEvent(touch('touchmove', 260))
  document.dispatchEvent(touch('touchend', 260))
  await player.vm.$nextTick()

  expect(player.get('video').classes()).not.toContain('fs')
  player.unmount()
})

test('dragging does nothing in landscape fullscreen', async () => {
  const player = await openFullscreen()
  await player.get('button.fs-rotate').trigger('click')

  document.dispatchEvent(touch('touchstart', 100))
  document.dispatchEvent(touch('touchmove', 300))
  document.dispatchEvent(touch('touchend', 300))

  expect((player.get('video').element as HTMLElement).style.transform).toBe('')
  expect(player.get('video').classes()).toContain('fs-landscape')
  player.unmount()
})

test('becoming visible again does not restart a stopped preview', async () => {
  vi.useFakeTimers()
  const player = mount(HlsPlayer, { props: PROPS })
  await player.get('video').trigger('loadedmetadata')
  setHidden(true)
  document.dispatchEvent(new Event('visibilitychange'))

  setHidden(false)
  document.dispatchEvent(new Event('visibilitychange'))
  vi.advanceTimersByTime(15_000)

  expect(player.emitted('end')).toHaveLength(1)
})

test('continuous live with maxTotalSec still ends once the total watch time is reached', async () => {
  vi.useFakeTimers()
  const player = mount(HlsPlayer, { props: { ...PROPS, continuous: true, maxTotalSec: 600 } })
  await player.get('video').trigger('loadedmetadata')
  await player.get('video').trigger('loadeddata')

  vi.advanceTimersByTime(599 * 1000)
  expect(player.emitted('end')).toBeUndefined() // 15초 구간이 수십 번 이어져도 10분 전까지는 계속 LIVE

  vi.advanceTimersByTime(1000)
  expect(player.emitted('end')).toHaveLength(1)
})

test('loadTimeoutSec gives the first frame longer than the preview length before failing', async () => {
  vi.useFakeTimers()
  const player = mount(HlsPlayer, { props: { ...PROPS, loadTimeoutSec: 25 } })

  vi.advanceTimersByTime(24_000) // 미리보기는 15초지만 첫 화면은 25초까지 기다린다
  expect(player.emitted('error')).toBeUndefined()

  vi.advanceTimersByTime(1_000)
  expect(player.emitted('error')).toHaveLength(1)
})

test('without loadTimeoutSec the first frame wait stays as long as playLimitSec', async () => {
  vi.useFakeTimers()
  const player = mount(HlsPlayer, { props: PROPS })

  vi.advanceTimersByTime(15_000)
  expect(player.emitted('error')).toHaveLength(1)
})

test('unmounting disposes the video.js player', () => {
  const player = mount(HlsPlayer, { props: PROPS })

  player.unmount()

  expect(playerMock.dispose).toHaveBeenCalledTimes(1)
})

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'

test('on Safari, a start that does not begin within 3 seconds reattaches the source, at most twice', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE_UA)
  vi.useFakeTimers()
  mount(HlsPlayer, { props: { ...PROPS, loadTimeoutSec: 60 } })
  expect(playerMock.src).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(3000)
  expect(playerMock.src).toHaveBeenCalledTimes(2)
  expect(playerMock.src).toHaveBeenLastCalledWith(HLS_SOURCE)
  vi.advanceTimersByTime(3000)
  expect(playerMock.src).toHaveBeenCalledTimes(3)
  vi.advanceTimersByTime(30000)
  expect(playerMock.src).toHaveBeenCalledTimes(3) // 두 번까지만
})

test('on Safari, no reattach happens once playback has started in time', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE_UA)
  vi.useFakeTimers()
  const player = mount(HlsPlayer, { props: { ...PROPS, loadTimeoutSec: 60 } })
  vi.advanceTimersByTime(1500)
  await player.get('video').trigger('playing')
  vi.advanceTimersByTime(30000)
  expect(playerMock.src).toHaveBeenCalledTimes(1)
})

test('outside Safari the start is never reattached', () => {
  vi.useFakeTimers()
  mount(HlsPlayer, { props: { ...PROPS, loadTimeoutSec: 60 } })
  vi.advanceTimersByTime(20000)
  expect(playerMock.src).toHaveBeenCalledTimes(1)
})

const WELLI_URL = 'https://live.wellihillipark.com/wellihillipark/_definst_/cam03.stream/playlist.m3u8'

// 사파리 + MediaSource가 있는 기기를 흉내 낸다(jsdom에는 둘 다 없다).
function pretendSafariWithMse() {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE_UA)
  Object.defineProperty(window, 'MediaSource', { configurable: true, value: class {} })
}

async function mountWelliOnSafari(props: Record<string, unknown> = {}) {
  pretendSafariWithMse()
  const player = mount(HlsPlayer, { props: { ...PROPS, url: WELLI_URL, ...props } })
  await vi.dynamicImportSettled()
  await flushPromises()
  return player
}

test('Wellihilli on Safari plays through hls.js with the preview buffer limits, not video.js', async () => {
  const player = await mountWelliOnSafari()
  expect(videojsMock).not.toHaveBeenCalled()
  expect(HlsMock).toHaveBeenCalledWith({ maxBufferLength: 15, maxMaxBufferLength: 20, liveSyncDurationCount: 2, backBufferLength: 0 })
  expect(hlsInstance.loadSource).toHaveBeenCalledWith(WELLI_URL)
  expect(hlsInstance.attachMedia).toHaveBeenCalledWith(player.get('video').element)
  expect(player.get('.vjs-box').classes()).toContain('video-js') // video.js 경로와 같은 크기·위치
})

test('Wellihilli continuous live on Safari keeps the hls.js default buffer policy', async () => {
  await mountWelliOnSafari({ continuous: true })
  expect(HlsMock).toHaveBeenCalledWith({})
})

test('other resorts on Safari and Wellihilli outside Safari stay on video.js, hls.js is never created', async () => {
  pretendSafariWithMse()
  mount(HlsPlayer, { props: PROPS }) // 사파리지만 웰리힐리가 아님
  vi.restoreAllMocks()
  mount(HlsPlayer, { props: { ...PROPS, url: WELLI_URL } }) // 웰리힐리지만 사파리가 아님(jsdom)
  await vi.dynamicImportSettled()
  await flushPromises()
  expect(videojsMock).toHaveBeenCalledTimes(2)
  expect(HlsMock).not.toHaveBeenCalled()
})

test('when hls.js cannot run on this device, Wellihilli falls back to video.js', async () => {
  HlsMock.isSupported.mockReturnValue(false)
  await mountWelliOnSafari()
  expect(videojsMock).toHaveBeenCalledTimes(1)
  expect(hlsInstance.loadSource).not.toHaveBeenCalled()
})

test('a fatal hls.js error reconnects the source shortly after, and a non-fatal one is ignored', async () => {
  await mountWelliOnSafari({ loadTimeoutSec: 60 })
  vi.useFakeTimers()
  hlsInstance.emitError(false)
  vi.advanceTimersByTime(5000)
  expect(hlsInstance.loadSource).toHaveBeenCalledTimes(1)
  hlsInstance.emitError(true)
  vi.advanceTimersByTime(800)
  expect(hlsInstance.loadSource).toHaveBeenCalledTimes(2)
  expect(hlsInstance.loadSource).toHaveBeenLastCalledWith(WELLI_URL)
  expect(hlsInstance.startLoad).toHaveBeenCalledTimes(1)
})

test('repeated fatal hls.js errors end with one final error', async () => {
  const player = await mountWelliOnSafari({ loadTimeoutSec: 60 })
  vi.useFakeTimers()
  for (let i = 0; i < 8; i++) {
    hlsInstance.emitError(true)
    vi.advanceTimersByTime(800)
  }
  expect(player.emitted('error')).toHaveLength(1)
})

test('unmounting destroys the hls.js player', async () => {
  const player = await mountWelliOnSafari()
  player.unmount()
  expect(hlsInstance.destroy).toHaveBeenCalledTimes(1)
})
