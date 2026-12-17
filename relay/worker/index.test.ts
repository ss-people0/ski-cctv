// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'

// Workers 전용 모듈이라 Node 테스트에서는 부른 적이 없도록 막아 둔다.
vi.mock('cloudflare:sockets', () => ({ connect: vi.fn() }))

// @ts-expect-error Worker 코드는 Cloudflare 전용 순수 JS 모듈이다
import worker from './index.js'

const call = (path: string, headers: Record<string, string> = {}) =>
  worker.fetch(new Request(`https://ski-cctv-relay.example${path}`, { headers }), {}, { waitUntil() {} })

describe('relay worker source guard (2026-12-18)', () => {
  test('curl without Origin/Referer is blocked with 403 before any relay logic', async () => {
    const res = await call('/api/high1?ch=3&f=playlist.m3u8')
    expect(res.status).toBe(403)
    const res2 = await call('/api/high1?ch=3&file=playlist.m3u8') // 400이 될 파라미터라도 먼저 막힌다
    expect(res2.status).toBe(403)
  })

  test('other sites are blocked; Safari-style Referer-only requests pass', async () => {
    expect((await call('/api/high1?ch=3&f=playlist.m3u8', { origin: 'https://evil.example' })).status).toBe(403)
    expect((await call('/api/high1?ch=3&f=playlist.m3u8', { referer: 'https://evil.example/x' })).status).toBe(403)
    // 출처가 통과하면 파라미터 검증 단계까지 가서 400이 된다
    expect((await call('/api/high1?ch=3&file=playlist.m3u8', { origin: 'https://ss-people0.github.io' })).status).toBe(400)
    expect((await call('/api/high1?ch=3&file=playlist.m3u8', { referer: 'https://ss-people0.github.io/ski-cctv/' })).status).toBe(400)
  })

  test('/health and / stay open for monitoring', async () => {
    expect((await call('/health')).status).toBe(200)
    expect((await call('/')).status).toBe(200)
  })
})
