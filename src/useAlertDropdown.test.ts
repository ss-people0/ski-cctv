import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { defineComponent } from 'vue'
import { REOPEN_GUARD_MS, SCROLL_SLACK_PX, SETTLE_MS, useAlertDropdown } from './useAlertDropdown'

function setScrollY(y: number) {
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true, writable: true })
}

// onBeforeUnmount가 있어 컴포넌트 안에서 불러야 한다.
function mountDropdown() {
  let api!: ReturnType<typeof useAlertDropdown>
  const wrapper = mount(
    defineComponent({
      setup() {
        api = useAlertDropdown()
        return () => null
      },
    }),
  )
  return { api, wrapper }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(0)
  setScrollY(0)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

test('starts collapsed and opens on expand', () => {
  const { api } = mountDropdown()
  expect(api.open.value).toBe(false)
  api.expand()
  expect(api.open.value).toBe(true)
})

test('collapses when the page scrolls more than the slack after settling', () => {
  const { api } = mountDropdown()
  api.expand()
  vi.setSystemTime(SETTLE_MS + 1)

  setScrollY(SCROLL_SLACK_PX) // 한계 이내 — 그대로
  window.dispatchEvent(new Event('scroll'))
  expect(api.open.value).toBe(true)

  setScrollY(SCROLL_SLACK_PX + 1) // 조금이라도 넘으면 접힌다
  window.dispatchEvent(new Event('scroll'))
  expect(api.open.value).toBe(false)
})

test('ignores the scroll adjustment that follows opening, then uses the new position as the baseline', () => {
  const { api } = mountDropdown()
  api.expand()
  setScrollY(60) // 펼치며 레이아웃이 밀려 브라우저가 보정한 스크롤
  vi.setSystemTime(SETTLE_MS - 1)
  window.dispatchEvent(new Event('scroll'))
  expect(api.open.value).toBe(true)

  vi.setSystemTime(SETTLE_MS + 1) // 보정된 위치가 기준이라 같은 자리에서는 접히지 않는다
  window.dispatchEvent(new Event('scroll'))
  expect(api.open.value).toBe(true)
})

test('collapses on any press, including on the banner itself', () => {
  const { api } = mountDropdown()
  api.expand()
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  expect(api.open.value).toBe(false)
})

test('collapses when the window loses focus', () => {
  const { api } = mountDropdown()
  api.expand()
  window.dispatchEvent(new Event('blur'))
  expect(api.open.value).toBe(false)
})

test('collapses when the tab becomes hidden but not when it becomes visible', () => {
  const { api } = mountDropdown()
  const visibility = vi.spyOn(document, 'visibilityState', 'get')
  api.expand()

  visibility.mockReturnValue('visible')
  document.dispatchEvent(new Event('visibilitychange'))
  expect(api.open.value).toBe(true)

  visibility.mockReturnValue('hidden')
  document.dispatchEvent(new Event('visibilitychange'))
  expect(api.open.value).toBe(false)
})

test('stops listening once collapsed and when the component unmounts', () => {
  const remove = vi.spyOn(window, 'removeEventListener')
  const { api, wrapper } = mountDropdown()
  api.expand()
  wrapper.unmount()
  expect(api.open.value).toBe(false)
  expect(remove).toHaveBeenCalledWith('scroll', expect.any(Function), expect.anything())
})

test('ignores an expand request right after collapsing, so the touch that folded it cannot reopen it', () => {
  const { api } = mountDropdown()
  api.expand()
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })) // 접으려는 터치
  expect(api.open.value).toBe(false)

  api.expand() // 같은 터치의 click이 아래 깔린 접힌 줄에 닿아 펼치기를 요청해도
  expect(api.open.value).toBe(false)

  vi.setSystemTime(REOPEN_GUARD_MS + 1) // 시간이 지나면 다시 펼 수 있다
  api.expand()
  expect(api.open.value).toBe(true)
})
