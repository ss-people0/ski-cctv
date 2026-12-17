// 구글 로그인 확인 + 사용자별 스키장 순서 저장 (오라클 VM 중계용, 순수 함수 위주).
// 흐름: 브라우저가 구글 ID 토큰을 보냄 → verifyGoogleIdToken으로 진짜인지 확인 → 우리 쪽 세션 토큰(30일)을 돌려줌
//       → 이후 순서 조회·저장은 세션 토큰으로만 한다(구글 토큰은 1시간이면 만료되어 매일 다시 로그인해야 하므로).
import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export const SESSION_TTL_SEC = 30 * 24 * 60 * 60
export const MAX_ORDER_LENGTH = 30
const ORDER_ID = /^[a-z0-9-]{1,32}$/
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com']
const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
const JWKS_TTL_MS = 60 * 60 * 1000
const JWKS_RETRY_MS = 60 * 1000 // 모르는 키(kid)가 와도 구글에는 1분에 한 번만 다시 물어본다

const b64url = (buf) => Buffer.from(buf).toString('base64url')
const parseJson = (text) => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

// ───────────────────────── 구글 ID 토큰 확인 ─────────────────────────

export async function fetchGoogleJwks() {
  const res = await fetch(GOOGLE_JWKS_URL, { signal: AbortSignal.timeout(5000) })
  if (!res.ok) throw new Error(`jwks ${res.status}`)
  return res.json()
}

/** 토큰 서명·발급자·대상(우리 클라이언트 ID)·만료를 모두 확인하는 함수를 만든다. 통과하면 {sub,name,picture}, 아니면 null. */
export function createGoogleVerifier({ clientId, fetchJwks = fetchGoogleJwks, now = () => Date.now() }) {
  let keys = []
  let fetchedAt = 0

  async function keyFor(kid) {
    const found = () => keys.find((key) => key.kid === kid)
    const fresh = now() - fetchedAt < JWKS_TTL_MS
    if (found() && fresh) return found()
    if (now() - fetchedAt < JWKS_RETRY_MS) return found()
    keys = (await fetchJwks()).keys ?? []
    fetchedAt = now()
    return found()
  }

  return async function verifyGoogleIdToken(token) {
    if (!clientId || typeof token !== 'string') return null
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const header = parseJson(Buffer.from(parts[0], 'base64url').toString())
    const payload = parseJson(Buffer.from(parts[1], 'base64url').toString())
    if (!header || !payload || header.alg !== 'RS256') return null

    const jwk = await keyFor(header.kid)
    if (!jwk) return null
    const signedOk = verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2], 'base64url'))
    if (!signedOk) return null

    if (!GOOGLE_ISSUERS.includes(payload.iss) || payload.aud !== clientId) return null
    if (typeof payload.exp !== 'number' || payload.exp * 1000 <= now()) return null
    if (typeof payload.sub !== 'string' || !payload.sub) return null
    return { sub: payload.sub, name: String(payload.name ?? '').slice(0, 60), picture: String(payload.picture ?? '').slice(0, 300) }
  }
}

// ───────────────────────── 우리 쪽 세션 토큰 ─────────────────────────

const mac = (body, secret) => createHmac('sha256', secret).update(body).digest()

export function signSession(sub, secret, nowMs = Date.now()) {
  const body = b64url(JSON.stringify({ sub, exp: Math.floor(nowMs / 1000) + SESSION_TTL_SEC }))
  return `${body}.${b64url(mac(body, secret))}`
}

/** 서명이 맞고 만료 전이면 사용자 id(sub), 아니면 null. */
export function verifySession(token, secret, nowMs = Date.now()) {
  if (typeof token !== 'string') return null
  const [body, sig, extra] = token.split('.')
  if (!body || !sig || extra !== undefined) return null
  const expected = mac(body, secret)
  const given = Buffer.from(sig, 'base64url')
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  const payload = parseJson(Buffer.from(body, 'base64url').toString())
  if (!payload || typeof payload.sub !== 'string' || typeof payload.exp !== 'number') return null
  return payload.exp * 1000 > nowMs ? payload.sub : null
}

// ───────────────────────── 순서 저장 ─────────────────────────

/** 문자열 id 배열만 받아 중복을 빼고 모양·개수를 검사한다. 잘못된 입력이면 null. */
export function sanitizeOrder(input) {
  if (!Array.isArray(input) || input.length > MAX_ORDER_LENGTH) return null
  if (!input.every((id) => typeof id === 'string' && ORDER_ID.test(id))) return null
  return [...new Set(input)]
}

/** 사용자 한 명당 JSON 파일 하나. 파일 이름은 sub의 해시라 경로 조작이 불가능하다. */
export function createOrderStore(dir) {
  const fileOf = (sub) => join(dir, `order-${createHash('sha256').update(sub).digest('hex').slice(0, 32)}.json`)
  return {
    async load(sub) {
      try {
        return sanitizeOrder(parseJson(await readFile(fileOf(sub), 'utf8'))?.order) ?? null
      } catch {
        return null // 파일이 없으면 저장한 순서가 없는 것
      }
    },
    async save(sub, order) {
      await mkdir(dir, { recursive: true })
      const file = fileOf(sub)
      const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`
      await writeFile(tmp, JSON.stringify({ order, savedAt: new Date().toISOString() }), { mode: 0o600 })
      await rename(tmp, file) // 쓰다 끊겨도 옛 파일이 깨지지 않게
    },
  }
}

/** 세션 서명 비밀값: 파일에 있으면 쓰고, 없으면 새로 만들어 저장한다(서버를 다시 켜도 로그인이 유지된다). */
export async function loadOrCreateSecret(dir) {
  const file = join(dir, 'session-secret')
  try {
    const saved = (await readFile(file, 'utf8')).trim()
    if (saved.length >= 32) return saved
  } catch {
    // 처음 실행
  }
  await mkdir(dir, { recursive: true })
  const secret = randomBytes(32).toString('hex')
  await writeFile(file, secret, { mode: 0o600 })
  return secret
}
