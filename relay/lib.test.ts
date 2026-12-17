import { expect, test } from 'vitest'
// @ts-expect-error 중계 코드는 Vercel용 순수 JS 모듈이다
import { allowOrigin, createByteCache, createCamGovernor, createOriginGuard, createTextCache, isAllowedSource, rewritePlaylist, upstreamUrl } from './lib.js'

test('only Hi1 cams 1-18 and their own file names are relayed (not an open proxy)', () => {
  expect(upstreamUrl('1', 'playlist.m3u8')).toBe('http://59.30.12.195:1935/live/ch1.stream/playlist.m3u8')
  expect(upstreamUrl('5', 'media_w1103570177_4.ts')).toBe('http://59.30.12.195:1935/live/ch5.stream/media_w1103570177_4.ts')
  expect(upstreamUrl('19', 'playlist.m3u8')).toBeNull()
  expect(upstreamUrl('18', 'playlist.m3u8')).toBe('http://59.30.12.195:1935/live/ch18.stream/playlist.m3u8')
  expect(upstreamUrl('0', 'playlist.m3u8')).toBeNull()
  expect(upstreamUrl('1', '../../etc/passwd')).toBeNull()
  expect(upstreamUrl('1', 'http://evil.example/x.m3u8')).toBeNull()
  expect(upstreamUrl(null, 'playlist.m3u8')).toBeNull()
})

test('playlist file names are rewritten to go back through the relay', () => {
  const master = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=3084634\nchunklist_w420334151.m3u8\n'
  const chunks = '#EXTM3U\n#EXTINF:9.532,\nmedia_w1103570177_4.ts\nhttp://evil.example/x.ts\n'

  expect(rewritePlaylist(master, '2')).toBe('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=3084634\nhigh1?ch=2&f=chunklist_w420334151.m3u8\n')
  expect(rewritePlaylist(chunks, '2')).toBe('#EXTM3U\n#EXTINF:9.532,\nhigh1?ch=2&f=media_w1103570177_4.ts\n\n')
})

test('only our site may read the relay from a browser', () => {
  expect(allowOrigin('https://ss-people0.github.io')).toBe('https://ss-people0.github.io')
  expect(allowOrigin('http://localhost:5199')).toBe('http://localhost:5199')
  expect(allowOrigin('https://evil.example')).toBeNull()
})

test('only requests from our site pass the source guard; bare curl (no Origin/Referer) and other sites are blocked', () => {
  const h = (init: Record<string, string> = {}) => new Headers(init)

  // 우리 사이트 페이지에서 온 요청
  expect(isAllowedSource(h({ origin: 'https://ss-people0.github.io' }))).toBe(true)
  expect(isAllowedSource(h({ origin: 'http://localhost:5173' }))).toBe(true)
  expect(isAllowedSource(h({ origin: 'http://192.168.0.10:5173' }))).toBe(true)
  // Safari 네이티브 HLS: Origin 없이 Referer만
  expect(isAllowedSource(h({ referer: 'https://ss-people0.github.io/ski-cctv/' }))).toBe(true)
  expect(isAllowedSource(h({ referer: 'http://localhost:5173/' }))).toBe(true)

  // 직접 호출·외부 사이트
  expect(isAllowedSource(h())).toBe(false) // curl: 둘 다 없음
  expect(isAllowedSource(h({ origin: 'https://evil.example' }))).toBe(false)
  expect(isAllowedSource(h({ origin: 'null' }))).toBe(false)
  expect(isAllowedSource(h({ referer: 'https://evil.example/page' }))).toBe(false)
  expect(isAllowedSource(h({ referer: 'https://ss-people0.github.io.evil.example/' }))).toBe(false)
  expect(isAllowedSource(h({ referer: 'not a url' }))).toBe(false)
})

test('playlist cache: viewers within the TTL and simultaneous viewers cost one origin call; stale list covers an outage', async () => {
  let clock = 0
  let calls = 0
  let fail = false
  const get = createTextCache({ ttlMs: 3000, staleMs: 30000, now: () => clock })
  const load = async () => {
    calls++
    if (fail) throw new Error('blocked')
    return `list-${calls}`
  }

  const first = await Promise.all([get('cam', load), get('cam', load), get('cam', load)]) // 동시 3명
  expect(first).toEqual(['list-1', 'list-1', 'list-1'])
  clock = 2999
  expect(await get('cam', load)).toBe('list-1') // TTL 안
  expect(calls).toBe(1)

  clock = 3001
  fail = true
  expect(await get('cam', load)).toBe('list-1') // 원본 실패 → 직전 목록으로 버팀
  clock = 40000
  await expect(get('cam', load)).rejects.toThrow('blocked') // 30초 넘으면 더는 안 속인다
})

test('origin guard: 3 blocked calls in a row stop calling the origin for the cooldown; 404 does not count; success resets', async () => {
  let clock = 0
  const run = createOriginGuard({ maxFails: 3, cooldownMs: 60000, now: () => clock })
  const blocked = () => Promise.reject(Object.assign(new Error('403'), { status: 403 }))
  const gone = () => Promise.reject(Object.assign(new Error('404'), { status: 404 }))

  for (let i = 0; i < 5; i++) await expect(run('h', gone)).rejects.toThrow('404') // 404는 몇 번이든 차단 안 함
  await expect(run('h', blocked)).rejects.toThrow('403')
  await expect(run('h', blocked)).rejects.toThrow('403')
  await expect(run('h', async () => 'ok')).resolves.toBe('ok') // 성공하면 처음으로
  for (let i = 0; i < 3; i++) await expect(run('h', blocked)).rejects.toThrow('403')

  let touched = false
  await expect(run('h', async () => (touched = true))).rejects.toMatchObject({ status: 503 }) // 쉬는 중엔 원본을 안 부른다
  expect(touched).toBe(false)
  clock = 60001
  await expect(run('h', async () => 'back')).resolves.toBe('back')
})

test('byte cache: expires after the TTL, evicts the least recently used when over the byte limit, ignores oversize entries', () => {
  let clock = 0
  const cache = createByteCache({ ttlMs: 1000, maxBytes: 10, now: () => clock })
  const bytes = (n: number) => new Uint8Array(n)

  cache.put('a', bytes(4))
  cache.put('b', bytes(4))
  expect(cache.get('a')).not.toBeNull() // a를 써서 b가 가장 오래 안 쓴 것이 된다
  cache.put('c', bytes(4)) // 합계 12 > 10 → b가 밀려난다
  expect(cache.get('b')).toBeNull()
  expect(cache.get('a')).not.toBeNull()
  expect(cache.get('c')).not.toBeNull()

  cache.put('big', bytes(11)) // 한도보다 큰 것은 아예 안 담는다
  expect(cache.get('big')).toBeNull()

  clock = 1001
  expect(cache.get('a')).toBeNull() // TTL 지남
})

test('cam governor: caps distinct cams, always lets running cams through, frees idle cams, and pauses new cams after repeated slow downloads', () => {
  let clock = 0
  const gov = createCamGovernor({ maxCams: 2, activeMs: 60_000, slowBytesPerSec: 300_000, slowStreak: 2, pauseMs: 300_000, now: () => clock })

  expect(gov.admit('1').ok).toBe(true)
  expect(gov.admit('2').ok).toBe(true)
  expect(gov.admit('3')).toEqual({ ok: false, reason: 'full' }) // 세 번째 새 캠은 거절
  expect(gov.admit('1').ok).toBe(true) // 켜진 캠은 시청자가 늘어도 통과
  expect(gov.active).toBe(2)

  clock = 61_000 // 1분 넘게 아무도 안 본 캠은 자리를 비운다
  expect(gov.active).toBe(0)
  expect(gov.admit('3').ok).toBe(true)

  gov.noteDownload(3_800_000, 2_000) // 빠름: 연속 느림이 끊긴다
  gov.noteDownload(3_800_000, 30_000) // 느림 1번(127KB/s)
  gov.noteDownload(3_800_000, 2_000) // 빠름 → 처음부터
  gov.noteDownload(3_800_000, 30_000)
  expect(gov.admit('4').ok).toBe(true) // 느림이 이어지지 않아 아직 안 쉰다
  gov.noteDownload(3_800_000, 30_000) // 느림이 2번 연속
  clock += 1000
  expect(gov.admit('5')).toEqual({ ok: false, reason: 'paused' }) // 새 캠은 쉼
  expect(gov.admit('3').ok).toBe(true) // 켜진 캠은 계속

  clock += 300_001
  expect(gov.admit('5').ok).toBe(true) // 쉬는 시간이 끝나면 다시 받는다
})
