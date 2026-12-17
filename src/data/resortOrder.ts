// 사용자가 정한 스키장 순서. 저장된 id 목록을 기본 순서 위에 덮어 쓴다.
// 목록에 없는 스키장(새로 추가됨)은 기본 순서 그대로 뒤에 붙고, 없어진 id는 무시한다.
const STORAGE_KEY = 'ski-cctv-resort-order'

interface HasId {
  readonly id: string
}

export function applyOrder<T extends HasId>(items: readonly T[], order: readonly string[] | null): T[] {
  if (!order?.length) return [...items]
  const rank = new Map(order.map((id, index) => [id, index]))
  const known = items.filter((item) => rank.has(item.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!)
  const rest = items.filter((item) => !rank.has(item.id))
  return [...known, ...rest]
}

/** ids에서 from 칸의 항목을 빼서 to 칸에 끼운 새 배열(사이 항목은 한 칸씩 밀린다). 범위를 벗어나면 그대로. */
export function moveTo(ids: readonly string[], from: number, to: number): string[] {
  if (from < 0 || from >= ids.length || to < 0 || to >= ids.length) return [...ids]
  const next = ids.filter((_, index) => index !== from)
  next.splice(to, 0, ids[from])
  return next
}

export function loadLocalOrder(): string[] | null {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    return Array.isArray(parsed) && parsed.every((id) => typeof id === 'string') ? parsed : null
  } catch {
    return null // 저장소가 막혔거나 값이 깨진 경우
  }
}

export function saveLocalOrder(order: readonly string[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(order))
  } catch {
    // 저장 못 해도 이번 방문에는 적용된다
  }
}

/** 이 기기에 남은 순서를 지운다(로그아웃할 때 — 같은 기기를 다른 사람이 써도 순서가 넘어가지 않게). */
export function clearLocalOrder(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // 저장소가 막혀 있으면 지울 것도 없다
  }
}
