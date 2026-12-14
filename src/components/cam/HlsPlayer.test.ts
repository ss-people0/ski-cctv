import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import HlsPlayer from './HlsPlayer.vue'

const PROPS = { url: 'https://example.test/live.m3u8', playLimitSec: 15, label: '테스트 캠' }

// jsdom의 document.hidden은 읽기 전용이라 테스트에서 갈아 끼운다.
function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
}

// jsdom에는 HLS(MSE)가 없어 늘 '지원 안 함' 경로로 간다. 여기서는 네이티브 재생 경로로 고정해
// src를 비우는 정리 동작까지 확인한다(load()는 jsdom에 구현이 없어 막아 둔다).
beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe')
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  setHidden(false)
})

async function playFor(continuous: boolean, seconds: number) {
  vi.useFakeTimers()
  const player = mount(HlsPlayer, { props: { ...PROPS, continuous } })
  await player.get('video').trigger('loadedmetadata') // 영상이 들어온 순간부터 시간을 잰다
  vi.advanceTimersByTime(seconds * 1000)
  await player.vm.$nextTick()
  return player
}

test('without continuous the preview ends after playLimitSec', async () => {
  const player = await playFor(false, 15)

  expect(player.emitted('end')).toHaveLength(1)
})

test('continuous keeps chaining 15-second segments and shows LIVE instead of a countdown', async () => {
  const player = await playFor(true, 60)

  expect(player.emitted('end')).toBeUndefined()
  expect(player.get('.countdown').text()).toContain('LIVE')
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
  expect(player.get('video').attributes('src')).toBe(PROPS.url)
  await player.get('video').trigger('loadedmetadata')
  vi.advanceTimersByTime(3_000) // 3초쯤 보고 있다가

  setHidden(true)
  document.dispatchEvent(new Event('visibilitychange'))
  await player.vm.$nextTick()

  expect(player.emitted('end')).toHaveLength(1) // 바로 끝난다(부모가 플레이어를 걷어 낸다)
  expect(player.get('video').attributes('src')).toBeUndefined() // 남은 요청도 끊는다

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
  await player.get('video').trigger('error')
  vi.advanceTimersByTime(20_000)

  expect(player.emitted('ready')).toBeUndefined()
  expect(player.emitted('end')).toHaveLength(ends)
  expect(player.emitted('error')).toBeUndefined()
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
