// @vitest-environment node
import { generateKeyPairSync, createSign } from 'node:crypto'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
// @ts-expect-error 중계 코드는 순수 JS 모듈이다
import { createGoogleVerifier, createOrderStore, loadOrCreateSecret, sanitizeOrder, signSession, verifySession, SESSION_TTL_SEC } from './account.js'

const CLIENT_ID = 'test-client.apps.googleusercontent.com'
const NOW = Date.parse('2026-12-17T00:00:00Z')

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')

function idToken(overrides: Record<string, unknown> = {}, kid = 'k1', key = privateKey): string {
  const payload = { iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: 'user-1', name: '홍길동', picture: 'https://example.com/p.png', exp: NOW / 1000 + 3600, ...overrides }
  const signed = `${b64({ alg: 'RS256', kid })}.${b64(payload)}`
  const signature = createSign('RSA-SHA256').update(signed).sign(key).toString('base64url')
  return `${signed}.${signature}`
}

const verifier = () => createGoogleVerifier({ clientId: CLIENT_ID, fetchJwks: async () => ({ keys: [jwk] }), now: () => NOW })

describe('구글 ID 토큰 확인', () => {
  test('올바른 토큰이면 사용자 정보를 돌려준다', async () => {
    const user = await verifier()(idToken())
    expect(user).toEqual({ sub: 'user-1', name: '홍길동', picture: 'https://example.com/p.png' })
  })

  test.each([
    ['다른 앱용 토큰(aud)', { aud: 'other' }],
    ['만료된 토큰', { exp: NOW / 1000 - 1 }],
    ['발급자가 다른 토큰', { iss: 'https://evil.example' }],
    ['sub 없는 토큰', { sub: '' }],
  ])('%s은 거절한다', async (_label, overrides) => {
    expect(await verifier()(idToken(overrides))).toBeNull()
  })

  test('다른 키로 서명한 토큰은 거절한다', async () => {
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
    expect(await verifier()(idToken({}, 'k1', other))).toBeNull()
  })

  test('모르는 kid와 깨진 문자열은 거절한다', async () => {
    expect(await verifier()(idToken({}, 'nope'))).toBeNull()
    expect(await verifier()('not-a-jwt')).toBeNull()
    expect(await verifier()(undefined as unknown as string)).toBeNull()
  })

  test('클라이언트 ID가 설정되지 않았으면 모두 거절한다', async () => {
    const unset = createGoogleVerifier({ clientId: '', fetchJwks: async () => ({ keys: [jwk] }), now: () => NOW })
    expect(await unset(idToken())).toBeNull()
  })
})

describe('세션 토큰', () => {
  const secret = 'a'.repeat(64)

  test('서명한 토큰은 같은 사용자로 확인된다', () => {
    expect(verifySession(signSession('user-1', secret, NOW), secret, NOW + 1000)).toBe('user-1')
  })

  test('만료·변조·다른 비밀값은 거절한다', () => {
    const token = signSession('user-1', secret, NOW)
    expect(verifySession(token, secret, NOW + (SESSION_TTL_SEC + 1) * 1000)).toBeNull()
    expect(verifySession(token, 'b'.repeat(64), NOW)).toBeNull()
    const [body, sig] = token.split('.')
    const forged = `${Buffer.from(JSON.stringify({ sub: 'admin', exp: NOW / 1000 + 999999 })).toString('base64url')}.${sig}`
    expect(verifySession(forged, secret, NOW)).toBeNull()
    expect(verifySession(`${body}.${sig}.x`, secret, NOW)).toBeNull()
    expect(verifySession(undefined as unknown as string, secret, NOW)).toBeNull()
  })
})

describe('순서 저장', () => {
  test('sanitizeOrder는 중복을 빼고 잘못된 모양은 null', () => {
    expect(sanitizeOrder(['jisan', 'yongpyong', 'jisan'])).toEqual(['jisan', 'yongpyong'])
    expect(sanitizeOrder(['../etc'])).toBeNull()
    expect(sanitizeOrder([1])).toBeNull()
    expect(sanitizeOrder('yongpyong')).toBeNull()
    expect(sanitizeOrder(Array.from({ length: 31 }, (_, i) => `r${i}`))).toBeNull()
  })

  test('저장한 순서를 사용자별로 다시 읽는다', async () => {
    const store = createOrderStore(await mkdtemp(join(tmpdir(), 'order-')))
    expect(await store.load('user-1')).toBeNull()
    await store.save('user-1', ['jisan', 'yongpyong'])
    await store.save('user-2', ['high1'])
    expect(await store.load('user-1')).toEqual(['jisan', 'yongpyong'])
    expect(await store.load('user-2')).toEqual(['high1'])
  })

  test('세션 비밀값은 한 번 만들면 다시 켜도 같다', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'secret-'))
    const first = await loadOrCreateSecret(dir)
    expect(first.length).toBeGreaterThanOrEqual(32)
    expect(await loadOrCreateSecret(dir)).toBe(first)
  })
})
