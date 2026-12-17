import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { GOOGLE_CLIENT_ID, user } from '../data/account'
import { renderGoogleButton } from '../data/googleSignIn'
import { setTheme } from '../useTheme'
import MenuDrawer from './MenuDrawer.vue'

// 구글 스크립트를 실제로 불러오지 않는다.
vi.mock('../data/googleSignIn', () => ({ renderGoogleButton: vi.fn().mockResolvedValue(true) }))

const resorts = [
  { id: 'a', name: '가' },
  { id: 'b', name: '나' },
  { id: 'c', name: '다' },
]

let wrapper: VueWrapper
const panel = () => document.body.querySelector('#app-menu')

async function openMenu() {
  wrapper = mount(MenuDrawer, { props: { resorts }, attachTo: document.body })
  await wrapper.find('.menu-button').trigger('click')
  await nextTick()
}

describe('MenuDrawer', () => {
  beforeEach(() => {
    localStorage.clear()
    delete document.documentElement.dataset.theme
  })
  afterEach(() => {
    wrapper?.unmount()
    user.value = null
    vi.mocked(renderGoogleButton).mockClear()
  })

  it('햄버거 버튼을 누르면 로그인 · 스키장 순서 · 화면 모드 순서로 열린다', async () => {
    await openMenu()
    const titles = [...document.body.querySelectorAll('.menu-title')].map((el) => el.textContent)
    expect(titles).toEqual(['로그인', '스키장 순서', '화면 모드'])
    expect(wrapper.find('.menu-button').attributes('aria-expanded')).toBe('true')
  })

  it('바깥 배경을 누르거나 Esc를 누르면 닫힌다', async () => {
    await openMenu()
    ;(document.body.querySelector('.menu-backdrop') as HTMLElement).click()
    await nextTick()
    expect(panel()).toBeNull()

    await wrapper.find('.menu-button').trigger('click')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    expect(panel()).toBeNull()
  })

  it('메뉴가 열려 있는 동안은 뒤쪽 페이지 스크롤을 잠그고, 닫으면 푼다', async () => {
    const root = document.documentElement
    await openMenu()
    expect(root.classList.contains('menu-open')).toBe(true)

    // 뒤쪽(어두운 배경)을 손가락으로 끌어도 페이지가 따라 움직이지 않는다
    const touch = new Event('touchmove', { bubbles: true, cancelable: true })
    document.body.querySelector('.menu-backdrop')?.dispatchEvent(touch)
    expect(touch.defaultPrevented).toBe(true)

    ;(document.body.querySelector('.menu-backdrop') as HTMLElement).click()
    await nextTick()
    expect(root.classList.contains('menu-open')).toBe(false)
  })

  it('로그인 전에는 구글 로그인 버튼을 우리 클라이언트 ID로 그린다', async () => {
    await openMenu()
    await nextTick()
    const slot = document.body.querySelector('.menu-google')
    expect(slot).not.toBeNull()
    expect(renderGoogleButton).toHaveBeenCalledWith(slot, GOOGLE_CLIENT_ID, expect.any(Function), false, expect.any(Number))
    expect(GOOGLE_CLIENT_ID).toMatch(/\.apps\.googleusercontent\.com$/)
    expect(panel()?.textContent).not.toContain('준비 중')
  })

  it('야간 모드에서는 검은 구글 버튼으로 그리고, 주야간을 바꾸면 다시 그린다', async () => {
    setTheme('dark')
    await openMenu()
    await nextTick()
    expect(renderGoogleButton).toHaveBeenLastCalledWith(expect.anything(), GOOGLE_CLIENT_ID, expect.any(Function), true, expect.any(Number))

    setTheme('light')
    await nextTick()
    await nextTick()
    expect(renderGoogleButton).toHaveBeenLastCalledWith(expect.anything(), GOOGLE_CLIENT_ID, expect.any(Function), false, expect.any(Number))
  })

  it('로그인 전에는 순서 편집이 잠겨 있고 안내가 보인다', async () => {
    await openMenu()
    const row = document.body.querySelector('.menu-row') as HTMLButtonElement
    expect(row.disabled).toBe(true)
    expect(row.textContent).toContain('로그인 필요')
    expect(panel()?.textContent).toContain('로그인하면 스키장 순서를')

    row.click()
    await nextTick()
    expect(document.body.querySelector('.order-list')).toBeNull()
  })

  it('편집 중에 로그아웃하면 편집 화면이 닫힌다', async () => {
    const handles = await openOrderEditor()
    expect(handles).toHaveLength(3)
    user.value = null
    await nextTick()
    expect(document.body.querySelector('.order-list')).toBeNull()
  })

  async function openOrderEditor() {
    user.value = { token: 't', name: '홍길동', picture: '' }
    await openMenu()
    ;(document.body.querySelector('.menu-row') as HTMLElement).click()
    await nextTick()
    return [...document.body.querySelectorAll<HTMLElement>('.order-handle')]
  }

  it('순서 편집: 손잡이를 잡고 끌면 새 순서를 알리고, 손을 떼면 끝났다고 한 번 알린다', async () => {
    const handles = await openOrderEditor()
    // jsdom은 레이아웃이 없어서 줄마다 높이 40px 자리를 흉내 낸다.
    document.body.querySelectorAll<HTMLElement>('.order-item').forEach((row, index) => {
      row.getBoundingClientRect = () => ({ top: index * 40, bottom: index * 40 + 40 }) as DOMRect
    })

    handles[0].dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }))
    window.dispatchEvent(new MouseEvent('pointermove', { clientY: 50 })) // 두 번째 줄 위
    expect(wrapper.emitted('reorder')?.[0]).toEqual([['b', 'a', 'c']])
    expect(wrapper.emitted('reorderEnd')).toBeUndefined() // 아직 끄는 중 — 서버 저장 전

    window.dispatchEvent(new MouseEvent('pointerup'))
    window.dispatchEvent(new MouseEvent('pointerup')) // 두 번 떼도 한 번만
    expect(wrapper.emitted('reorderEnd')).toHaveLength(1)

    window.dispatchEvent(new MouseEvent('pointermove', { clientY: 90 })) // 손을 뗀 뒤 움직임은 무시
    expect(wrapper.emitted('reorder')).toHaveLength(1)
  })

  it('순서 편집: 손잡이에서 방향키로도 옮기고, 맨 위에서 위로는 안 움직인다', async () => {
    const handles = await openOrderEditor()
    handles[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    expect(wrapper.emitted('reorder')?.[0]).toEqual([['b', 'a', 'c']])
    expect(wrapper.emitted('reorderEnd')).toHaveLength(1)

    handles[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    expect(wrapper.emitted('reorder')).toHaveLength(1)
    const reset = [...document.body.querySelectorAll<HTMLElement>('.menu-panel .menu-link')].find((el) => el.textContent === '기본 순서로')
    reset?.click()
    expect(wrapper.emitted('resetOrder')).toHaveLength(1)
  })

  it('화면 모드 스위치로 주간/야간을 바꾼다', async () => {
    await openMenu()
    const toggle = document.body.querySelector('.theme-switch') as HTMLElement
    const before = toggle.getAttribute('aria-checked')
    toggle.click()
    await nextTick()
    expect(toggle.getAttribute('aria-checked')).not.toBe(before)
  })
})
