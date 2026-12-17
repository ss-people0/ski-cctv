// 웹캠 중계 규칙. https 사이트에서 막히는 http 스트림을 https로 넘겨주기 위한 것.
// 공개 프록시가 되지 않도록 리조트별로 정해진 채널·파일 이름만 통과시킨다.

export const ORIGIN = 'http://59.30.12.195:1935/live'

// 우리 사이트(배포·로컬 개발)에서만 브라우저가 읽을 수 있게 한다.
export const ALLOWED_ORIGINS = [/^https:\/\/ss-people0\.github\.io$/, /^http:\/\/localhost:\d+$/, /^http:\/\/192\.168\.\d+\.\d+:\d+$/]

const CHANNEL = /^([1-9]|1[0-8])$/ // 하이원 캠 ch1~ch18
const FILE = /^(playlist|chunklist_w\d+)\.m3u8$|^media_w\d+_\d+\.ts$/

/** ch·f가 허용된 값이면 하이원 원본 주소, 아니면 null */
export function upstreamUrl(ch, f) {
  if (typeof ch !== 'string' || typeof f !== 'string') return null
  if (!CHANNEL.test(ch) || !FILE.test(f)) return null
  return `${ORIGIN}/ch${ch}.stream/${f}`
}

/** m3u8 안의 파일 이름 줄을 다시 이 중계 주소(high1?ch=..&f=..)로 바꾼다. 허용 안 되는 줄은 지운다. */
export function rewritePlaylist(text, ch) {
  return text
    .split('\n')
    .map((line) => {
      const name = line.trim()
      if (!name || name.startsWith('#')) return line
      return upstreamUrl(ch, name) ? `high1?ch=${ch}&f=${encodeURIComponent(name)}` : ''
    })
    .join('\n')
}

export function allowOrigin(origin) {
  return typeof origin === 'string' && ALLOWED_ORIGINS.some((re) => re.test(origin)) ? origin : null
}

/**
 * 중계를 불러도 되는 출처에서 온 요청인지 판정한다(2026-12-18).
 * Origin 또는 Referer의 출처가 ALLOWED_ORIGINS에 있으면 통과한다.
 * Safari 네이티브 HLS <video> 요청은 Origin 없이 Referer만 보내므로 한쪽만 있어도 허용하고,
 * curl처럼 둘 다 없거나 허용 밖 출처이면 false(중계 로직을 타지 못하게 막는다).
 */
export function isAllowedSource(headers) {
  if (allowOrigin(headers.get('origin'))) return true
  const referer = headers.get('referer')
  if (!referer) return false
  try {
    return allowOrigin(new URL(referer).origin) !== null
  } catch {
    return false
  }
}

/** 응답 헤더용 CORS. 허용 목록에 없는 출처에는 우리 사이트 주소만 적어 준다(브라우저가 막는다). */
export function corsHeaders(origin) {
  return { 'Access-Control-Allow-Origin': allowOrigin(origin) ?? 'https://ss-people0.github.io', Vary: 'Origin' }
}

/** m3u8 목록의 한 줄에서 실제 파일 이름만 뽑는다. 무주는 줄 끝에 ?e=..&h=.. 토큰이 붙어 온다. */
export function playlistName(line) {
  const trimmed = typeof line === 'string' ? line.trim() : ''
  if (!trimmed || trimmed.startsWith('#')) return null
  return trimmed.split('?')[0]
}

/** m3u8 안의 파일 이름 줄을 toRelay가 돌려주는 중계 주소로 바꾼다. null이면 그 줄을 지운다. */
export function rewriteTo(text, toRelay) {
  return text
    .split('\n')
    .map((line) => {
      if (!line.trim() || line.trim().startsWith('#')) return line
      return toRelay(playlistName(line)) ?? ''
    })
    .join('\n')
}

class RangeUnsupported extends Error {}

/**
 * 조각 하나를 Range로 나눠 동시에 받는다(2026-12-08).
 * 하이원 원본은 연결 하나당 속도를 제한한다(실측 초당 약 220KB → 3.8MB 조각이 17초). 4개 연결로 나눠 받으면 5.7초였다.
 * 조각이 10초 분량인데 받는 데 그보다 오래 걸리면 중계가 502로 포기하거나 화면이 계속 뒤처진다.
 *
 * 돌려주는 값: 이어 붙인 Buffer. 나눠 받을 수 없으면 null — 호출한 쪽이 기존처럼 한 번에 받는다
 * (HEAD가 안 되거나 Range를 안 지원하거나 조각이 작은 경우, 구간 요청에 200으로 통째로 답하는 경우).
 * 한 구간이라도 실패하면 나머지를 바로 취소하고 오류를 그대로 던진다. 너무 큰 조각은 오류.
 */
export async function fetchRanged(src, { headers = {}, parts = 4, minBytes = 512 * 1024, maxBytes = 8 * 1024 * 1024, signal } = {}) {
  let head
  try {
    head = await fetch(src, { method: 'HEAD', headers, signal, redirect: 'follow' })
  } catch (e) {
    if (signal?.aborted) throw e
    return null
  }
  const size = Number(head.headers.get('content-length') || 0)
  const usable = head.ok && /bytes/i.test(head.headers.get('accept-ranges') || '') && size >= minBytes
  try {
    await head.body?.cancel()
  } catch {}
  if (!usable) return null
  if (size > maxBytes) throw new Error('segment too large')

  const step = Math.ceil(size / parts)
  const stop = new AbortController()
  const combined = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal
  try {
    const chunks = await Promise.all(
      Array.from({ length: parts }, async (_, i) => {
        const start = i * step
        const end = Math.min(size, start + step) - 1
        if (start > end) return Buffer.alloc(0)
        const res = await fetch(src, { headers: { ...headers, Range: `bytes=${start}-${end}` }, signal: combined, redirect: 'follow' })
        if (res.status !== 206) {
          try {
            await res.body?.cancel()
          } catch {}
          throw new RangeUnsupported()
        }
        const buf = Buffer.from(await res.arrayBuffer())
        if (buf.length !== end - start + 1) throw new Error('short range response')
        return buf
      }),
    )
    return Buffer.concat(chunks, size)
  } catch (e) {
    stop.abort()
    if (e instanceof RangeUnsupported) return null
    throw e
  }
}

/**
 * 재생 목록(.m3u8) 캐시: ttlMs 안이면 원본에 안 가고, 원본이 실패하면 staleMs 안의 옛 목록을 대신 돌려준다.
 * 같은 key의 동시 요청은 load 하나를 공유한다(원본에는 key당 ttlMs마다 최대 1번).
 */
export function createTextCache({ ttlMs, staleMs, now = Date.now }) {
  const entries = new Map() // key -> { text, at }
  const pending = new Map() // key -> Promise
  return async function get(key, load) {
    const hit = entries.get(key)
    if (hit && now() - hit.at < ttlMs) return hit.text
    let promise = pending.get(key)
    if (!promise) {
      promise = load().finally(() => pending.delete(key))
      pending.set(key, promise)
    }
    try {
      const text = await promise
      entries.set(key, { text, at: now() })
      return text
    } catch (error) {
      if (hit && now() - hit.at < staleMs) return hit.text
      throw error
    }
  }
}

/** 바이트 캐시(조각용): ttlMs가 지나면 버리고, 합계가 maxBytes를 넘으면 오래 안 쓴 것부터 버린다. */
export function createByteCache({ ttlMs, maxBytes, now = Date.now }) {
  const entries = new Map() // key -> { buf, at }
  let bytes = 0
  const drop = (key) => {
    const entry = entries.get(key)
    if (!entry) return
    entries.delete(key)
    bytes -= entry.buf.length
  }
  return {
    get(key) {
      const entry = entries.get(key)
      if (!entry) return null
      if (now() - entry.at > ttlMs) {
        drop(key)
        return null
      }
      entries.delete(key) // 최근에 쓴 것을 맨 뒤로(LRU)
      entries.set(key, entry)
      return entry.buf
    },
    put(key, buf) {
      if (buf.length > maxBytes) return
      drop(key)
      entries.set(key, { buf, at: now() })
      bytes += buf.length
      while (bytes > maxBytes && entries.size > 0) drop(entries.keys().next().value)
    },
  }
}

/**
 * 캠 수문장(하이원용): 원본에는 "동시에 켜진 서로 다른 캠 수"만큼의 요청이 가므로 그 수를 막는다.
 * - 이미 켜진 캠(activeMs 안에 요청이 있었던 캠)은 시청자가 늘어도 요청이 늘지 않으니 항상 통과.
 * - 새 캠은 maxCams를 넘으면 거절(full), 원본이 느려졌다는 신호(차단 전조)가 있으면 pauseMs 동안 거절(paused).
 * - noteDownload: 원본에서 조각을 받은 속도가 slowBytesPerSec 미만인 일이 slowStreak번 이어지면 쉰다.
 */
export function createCamGovernor({ maxCams = 5, activeMs = 60_000, slowBytesPerSec = 300_000, slowStreak = 2, pauseMs = 5 * 60_000, now = Date.now } = {}) {
  const seen = new Map() // cam -> 마지막 요청 시각
  let slow = 0
  let pausedUntil = 0
  const prune = () => {
    const t = now()
    for (const [cam, at] of seen) if (t - at > activeMs) seen.delete(cam)
  }
  return {
    admit(cam) {
      prune()
      if (seen.has(cam)) {
        seen.set(cam, now())
        return { ok: true }
      }
      if (now() < pausedUntil) return { ok: false, reason: 'paused' }
      if (seen.size >= maxCams) return { ok: false, reason: 'full' }
      seen.set(cam, now())
      return { ok: true }
    },
    noteDownload(bytes, ms) {
      const bytesPerSec = bytes / Math.max(ms / 1000, 0.001)
      if (bytesPerSec >= slowBytesPerSec) {
        slow = 0
        return
      }
      slow += 1
      if (slow >= slowStreak) {
        pausedUntil = now() + pauseMs
        slow = 0
      }
    },
    get active() {
      prune()
      return seen.size
    },
  }
}

/**
 * 원본 보호 차단기: 같은 원본(host)이 maxFails번 연속 막히면(403·429·5xx·시간 초과) cooldownMs 동안 아예 부르지 않는다.
 * 404·400은 정상 흐름(지나간 조각·만료 토큰)이라 세지 않는다. 한 번 성공하면 처음으로 돌아간다.
 */
export function createOriginGuard({ maxFails = 3, cooldownMs = 60_000, now = Date.now } = {}) {
  const state = new Map() // host -> { fails, until }
  return async function run(host, fn) {
    const s = state.get(host)
    if (s && now() < s.until) throw Object.assign(new Error('origin cooling down'), { status: 503 })
    try {
      const value = await fn()
      state.delete(host)
      return value
    } catch (error) {
      if (error?.status === 404 || error?.status === 400) throw error
      const fails = (s?.fails ?? 0) + 1
      state.set(host, { fails, until: fails >= maxFails ? now() + cooldownMs : 0 })
      throw error
    }
  }
}

/** 중계가 원본을 받아올 때 쓰는 공통 설정(원본이 브라우저 User-Agent를 요구하는 곳이 있다). */
export const FETCH_OPTS = {
  headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' },
  redirect: 'follow',
  // 요청마다 새 10초 타이머(한 번 만든 signal을 재사용하면 함수가 살아 있는 동안 10초 뒤부터 모든 요청이 즉시 실패한다).
  get signal() { return AbortSignal.timeout(10000) },
}
