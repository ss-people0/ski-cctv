import { beforeEach, describe, expect, it, vi } from 'vitest'

async function load() {
  vi.resetModules()
  return import('./useTheme')
}

describe('useTheme', () => {
  beforeEach(() => {
    localStorage.clear()
    delete document.documentElement.dataset.theme
  })

  it('저장한 선택이 없으면 라이트로 시작한다', async () => {
    const { theme } = await load()
    expect(theme.value).toBe('light')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('저장한 선택이 있으면 그대로 따른다', async () => {
    localStorage.setItem('ski-cctv-theme', 'dark')
    const { theme } = await load()
    expect(theme.value).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('토글하면 화면에 적용되고 저장된다', async () => {
    const { theme, toggleTheme } = await load()
    toggleTheme()
    expect(theme.value).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('ski-cctv-theme')).toBe('dark')
  })

  it('엉뚱한 저장값은 무시한다', async () => {
    localStorage.setItem('ski-cctv-theme', 'sepia')
    const { theme } = await load()
    expect(theme.value).toBe('light')
  })
})
