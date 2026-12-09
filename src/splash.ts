// index.html의 #splash(JS 없이 먼저 그려지는 시작 화면)를 걷어 낸다.
// 애니메이션이 끝나기 전에 앱이 준비돼도 이 시간까지는 기다린다(페이지가 열린 시각 기준).
export const SPLASH_MIN_MS = 1700
const FADE_MS = 400

export function hideSplash(now: () => number = () => performance.now()): void {
  const splash = document.getElementById('splash')
  if (!splash) return
  const wait = Math.max(0, SPLASH_MIN_MS - now())
  window.setTimeout(() => {
    splash.classList.add('hide')
    window.setTimeout(() => splash.remove(), FADE_MS + 50)
  }, wait)
}
