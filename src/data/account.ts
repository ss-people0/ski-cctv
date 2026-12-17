import { shallowRef } from 'vue'
import { RELAY } from './cams'

// 구글 로그인 + 계정에 묶인 스키장 순서. 서버(오라클 VM 중계 relay/account.js)가 구글 토큰을 확인하고
// 30일짜리 우리 세션 토큰을 준다. 이후 순서 조회·저장은 그 토큰으로만 한다.
// OAuth 클라이언트 ID는 비밀값이 아니라서 코드에 둔다(구글 클라우드 콘솔 프로젝트 ski-cctv-app, 승인된 원본: ss-people0.github.io·localhost:5173).
// 다른 ID로 시험하려면 VITE_GOOGLE_CLIENT_ID로 덮어쓴다.
const DEFAULT_GOOGLE_CLIENT_ID = '903546709769-esg1aaigg275l90lp6ach21n0e5l395d.apps.googleusercontent.com'
export const GOOGLE_CLIENT_ID: string = import.meta.env.VITE_GOOGLE_CLIENT_ID || DEFAULT_GOOGLE_CLIENT_ID

const SESSION_KEY = 'ski-cctv-session'
const REQUEST_TIMEOUT_MS = 8000

export interface AccountUser {
  readonly token: string
  readonly name: string
  readonly picture: string
}

function loadSession(): AccountUser | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null')
    if (!saved || typeof saved !== 'object') return null
    const { token, name, picture } = saved as Record<string, unknown>
    return typeof token === 'string' && token ? { token, name: String(name ?? ''), picture: safePicture(picture) } : null
  } catch {
    return null
  }
}

// 프로필 사진은 https 주소만 쓴다(서버가 준 값이라도 img src에 그대로 넣지 않는다).
const safePicture = (value: unknown): string => (typeof value === 'string' && value.startsWith('https://') ? value : '')

export const user = shallowRef<AccountUser | null>(loadSession())

function setUser(next: AccountUser | null) {
  user.value = next
  try {
    if (next) localStorage.setItem(SESSION_KEY, JSON.stringify(next))
    else localStorage.removeItem(SESSION_KEY)
  } catch {
    // 저장 못 해도 이번 방문에는 로그인 상태가 유지된다
  }
}

export const signOut = () => setUser(null)

const request = (path: string, init: RequestInit) => fetch(`${RELAY}${path}`, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })

/** 구글이 준 ID 토큰을 서버에 보내 세션을 받는다. 성공하면 true. */
export async function signInWithCredential(credential: string): Promise<boolean> {
  try {
    const res = await request('/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential }) })
    if (!res.ok) return false
    const data: Record<string, unknown> = await res.json()
    if (typeof data.token !== 'string' || !data.token) return false
    setUser({ token: data.token, name: String(data.name ?? ''), picture: safePicture(data.picture) })
    return true
  } catch {
    return false // 네트워크 오류·시간 초과
  }
}

const authHeader = (current: AccountUser) => ({ Authorization: `Bearer ${current.token}` })

/** 서버에 저장된 내 순서. 저장한 적 없거나 실패하면 null. 세션이 만료됐으면(401) 로그아웃 처리한다. */
export async function fetchRemoteOrder(): Promise<string[] | null> {
  const current = user.value
  if (!current) return null
  try {
    const res = await request('/order', { headers: authHeader(current) })
    if (res.status === 401) return signOut(), null
    if (!res.ok) return null
    const data: { order?: unknown } = await res.json()
    return Array.isArray(data.order) && data.order.every((id) => typeof id === 'string') ? data.order : null
  } catch {
    return null
  }
}

/** 내 순서를 서버에 저장한다. 성공하면 true(로그인 안 했거나 실패하면 false — 이 기기에는 이미 저장돼 있다). */
export async function saveRemoteOrder(order: readonly string[]): Promise<boolean> {
  const current = user.value
  if (!current) return false
  try {
    const res = await request('/order', { method: 'PUT', headers: { ...authHeader(current), 'Content-Type': 'application/json' }, body: JSON.stringify({ order }) })
    if (res.status === 401) signOut()
    return res.ok
  } catch {
    return false
  }
}
