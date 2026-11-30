import { onBeforeUnmount, ref, type Ref } from 'vue'

// 특보 띠 드롭다운: 펼치면 아래 중 하나라도 일어나는 순간 접힌다(화면 포커스가 조금이라도 틀어지는 경우).
//  - 스크롤(SCROLL_SLACK_PX 넘게 움직임) · 어디든 누름(띠 자신 포함) · 창이 포커스를 잃음 · 탭이 가려짐
// 펼치는 순간 아래 내용이 밀리면서 브라우저가 스크롤 위치를 보정해 scroll 이벤트가 따라올 수 있다 —
// 펼친 직후 SETTLE_MS 동안의 스크롤은 기준 위치만 다시 잡고 접지 않는다.
// 접으려는 터치가 접힌 직후 같은 터치의 click으로 아래 깔린 접힌 줄에 닿으면 곧바로 다시 펼쳐져 "안 접히는" 것처럼 보인다.
// 접힌 뒤 REOPEN_GUARD_MS 동안은 펼치기 요청을 무시한다(진짜로 바로 다시 열려는 터치는 드물다).
export const SCROLL_SLACK_PX = 4
export const SETTLE_MS = 300
export const REOPEN_GUARD_MS = 400

export function useAlertDropdown(): { open: Ref<boolean>; expand: () => void; collapse: () => void } {
  const open = ref(false)
  let openedAt = 0
  let collapsedAt = -REOPEN_GUARD_MS // 처음엔 바로 열 수 있다
  let baselineY = 0

  const onScroll = () => {
    if (Date.now() - openedAt < SETTLE_MS) {
      baselineY = window.scrollY
      return
    }
    if (Math.abs(window.scrollY - baselineY) > SCROLL_SLACK_PX) collapse()
  }
  const onPointerDown = () => collapse()
  const onHidden = () => {
    if (document.visibilityState === 'hidden') collapse()
  }

  function listen(add: boolean) {
    const method = add ? 'addEventListener' : 'removeEventListener'
    window[method]('scroll', onScroll, { passive: true })
    window[method]('blur', onPointerDown)
    document[method]('pointerdown', onPointerDown, { capture: true })
    document[method]('visibilitychange', onHidden)
  }

  function expand() {
    if (open.value || Date.now() - collapsedAt < REOPEN_GUARD_MS) return
    open.value = true
    openedAt = Date.now()
    baselineY = window.scrollY
    listen(true)
  }

  function collapse() {
    if (!open.value) return
    open.value = false
    collapsedAt = Date.now()
    listen(false)
  }

  onBeforeUnmount(collapse)
  return { open, expand, collapse }
}
