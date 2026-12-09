import { shallowRef } from 'vue'

// 야간(다크) 모드. 저장한 선택이 있으면 그걸, 없으면 기기 설정(prefers-color-scheme)을 따른다.
// index.html의 첫 줄 스크립트가 같은 규칙으로 data-theme을 미리 달아 둔다(첫 화면이 하얗게 번쩍이지 않게).
export type ThemeName = 'light' | 'dark'

const STORAGE_KEY = 'ski-cctv-theme'
const BROWSER_BAR_COLOR: Record<ThemeName, string> = { light: '#ffffff', dark: '#000000' } // 사이트 배경색(주간 흰색·야간 검정)과 같게 — 앱 상단 상태바가 이 값을 따라간다

const dark = window.matchMedia?.('(prefers-color-scheme: dark)')

function savedChoice(): ThemeName | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null // 사생활 보호 모드 등에서 저장소가 막힌 경우
  }
}

export const theme = shallowRef<ThemeName>(savedChoice() ?? (dark?.matches ? 'dark' : 'light'))

function apply(name: ThemeName) {
  document.documentElement.dataset.theme = name
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BROWSER_BAR_COLOR[name])
}

export function setTheme(name: ThemeName) {
  theme.value = name
  apply(name)
  try {
    localStorage.setItem(STORAGE_KEY, name)
  } catch {
    // 저장 못 해도 이번 방문에는 적용된다
  }
}

export const toggleTheme = () => setTheme(theme.value === 'dark' ? 'light' : 'dark')

apply(theme.value)
// 직접 고른 적이 없으면 기기 설정이 바뀔 때 같이 바뀐다.
dark?.addEventListener?.('change', (event) => {
  if (savedChoice()) return
  theme.value = event.matches ? 'dark' : 'light'
  apply(theme.value)
})
