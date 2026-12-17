// ski-cctv 중계 서버 (Oracle Cloud 도쿄 VM, Node 22).
// Cloudflare Workers 판(relay/worker/index.js)과 같은 경로·허용 목록을 제공한다.
//   /api/high1?ch=3&f=playlist.m3u8      (하이원, http 원본 :1935)
//   /api/konjiam?cam=cam01&f=...         (곤지암, http 원본 :80)
//   /api/muju?cam=07&f=...               (무주, http 원본 :80 + 9시간 서명 토큰)
//   /api/o2?ch=0&f=...                   (오투, http 원본 :8080)
//   /api/_diag?r=high1&ch=3&f=...        (원본 응답속도·캐시 상태 JSON)
//   /health
//
// VM 메모리가 498MB뿐이라 .ts 세그먼트만 인메모리에 64MB까지(FIFO-LRU, TTL 45초) 담고,
// 같은 세그먼트를 동시에 여러 명이 요청하면 원본에는 한 번만 가도록 in-flight Promise를 공유한다.
import http from 'node:http'
import { FETCH_OPTS, corsHeaders, createCamGovernor, createOriginGuard, createTextCache, fetchRanged, upstreamUrl as high1Url, rewritePlaylist as high1Playlist } from './lib.js'
import { neutralizeSei } from './tsfix.js'
import { createGoogleVerifier, createOrderStore, loadOrCreateSecret, sanitizeOrder, signSession, verifySession } from './account.js'
import { upstreamUrl as konjiamUrl, rewritePlaylist as konjiamPlaylist } from './konjiam.js'
import { MUJU_PAGE, extractStream, upstreamUrl as mujuUrl, rewritePlaylist as mujuPlaylist } from './muju.js'
import { O2_PAGE, extractCamFile, isChannel as isO2Channel, upstreamUrl as o2Url, rewritePlaylist as o2Playlist } from './o2.js'

const PORT = Number(process.env.PORT || 3000)
const HOST = process.env.HOST || '127.0.0.1'

const CACHE_MAX_BYTES = 32 * 1024 * 1024 // VM RAM이 작아 32MB까지만
const CACHE_TTL_MS = 60 * 1000
const PLAYLIST_TTL_MS = 3 * 1000 // 재생 목록은 3초 안이면 원본에 안 간다(시청자가 몇 명이든 캠당 3초에 최대 1번)
const PLAYLIST_STALE_MS = 30 * 1000 // 원본이 막히면 30초까지는 직전 목록으로 버틴다
const playlistCache = createTextCache({ ttlMs: PLAYLIST_TTL_MS, staleMs: PLAYLIST_STALE_MS })
// 원본이 3번 연속 막히면(차단 신호) 60초 동안 원본을 부르지 않는다 — 막힌 채로 계속 두드려 차단이 길어지는 것을 막는다.
const originGuard = createOriginGuard({ maxFails: 3, cooldownMs: 60_000 })
const guarded = (src, fn) => originGuard(new URL(src).host, fn)
const MAX_SEGMENT_BYTES = 8 * 1024 * 1024 // 이보다 큰 조각은 캐시하지 않고 그대로 흘려보낸다
const HIGH1_SEGMENT_TIMEOUT_MS = 25_000 // 하이원 조각 대기 상한(기본 9초에서 늘림)
// 하이원 조각을 동시에 몇 구간으로 받을지(1이면 나누지 않음). 2026-12-08 VM에서 실측한 조각(약 4.1MB) 수신 시간:
// 1구간 29.5초 · 4구간 8.8초 · 6구간 6.1초 · 8구간 4.2초 — 조각이 10초 분량이라 4는 여유가 없고 8은 원본에 연결을 너무 많이 연다.
// 2026-12-15 새 IP에서는 연결 1개로도 조각이 2.9~8.7초에 온다(옛 IP는 연결당 140~220KB/s로 쓰로틀됐다) → 기본 1(시청자 1명과 같은 방식, HEAD도 안 보낸다).
// 느려지면 서버 코드를 고치지 않고 환경변수 HIGH1_PARTS=4~6으로 올린다.
const HIGH1_PARTS = Math.max(1, Math.min(8, Number(process.env.HIGH1_PARTS) || 1))
const HIGH1_PLAYLIST_TTL_MS = 8 * 1000 // 하이원 재생 목록은 시청자 1명이 받는 주기(약 10초)에 맞춘다
const HIGH1_MAX_CAMS = Math.max(1, Number(process.env.HIGH1_MAX_CAMS) || 5) // 동시에 켜지는 서로 다른 하이원 캠 상한
const high1Playlists = createTextCache({ ttlMs: HIGH1_PLAYLIST_TTL_MS, staleMs: PLAYLIST_STALE_MS })
const high1Cams = createCamGovernor({ maxCams: HIGH1_MAX_CAMS })
const MAX_UPSTREAM = 6 // 원본에 동시에 열어 두는 요청 수(메모리 상한)
const MUJU_TOKEN_TTL_MS = 5 * 60 * 1000
const O2_FILE_TTL_MS = 10 * 60 * 1000

// ───────────────────────── 구글 로그인 + 스키장 순서 저장 ─────────────────────────
// POST /api/auth  {credential: 구글 ID 토큰} → {token(30일), name, picture}
// GET  /api/order (Authorization: Bearer 세션 토큰)        → {order: string[] | null}
// PUT  /api/order (Authorization + {order: string[]})      → {order}
// GOOGLE_CLIENT_ID가 없으면 두 경로 모두 503. 저장 위치는 systemd StateDirectory(/var/lib/ski-relay).
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || ''
const STATE_DIR = process.env.STATE_DIRECTORY || process.env.STATE_DIR || './state'
const MAX_BODY_BYTES = 8 * 1024
const verifyGoogleIdToken = createGoogleVerifier({ clientId: GOOGLE_CLIENT_ID })
const orderStore = createOrderStore(STATE_DIR)
const sessionSecret = GOOGLE_CLIENT_ID ? await loadOrCreateSecret(STATE_DIR) : ''
const isAccountPath = (path) => path === '/api/auth' || path === '/api/order'

const jsonResult = (status, data) => ({ status, headers: { ...JSON_HEADERS, 'Cache-Control': 'no-store' }, body: JSON.stringify(data) })

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) return null
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return null
  }
}

async function handleAccount(req, path) {
  if (!GOOGLE_CLIENT_ID) return jsonResult(503, { error: 'login not configured' })

  if (path === '/api/auth') {
    if (req.method !== 'POST') return jsonResult(405, { error: 'method not allowed' })
    const body = await readJsonBody(req)
    const user = await verifyGoogleIdToken(body?.credential).catch(() => null)
    if (!user) return jsonResult(401, { error: 'invalid google token' })
    return jsonResult(200, { token: signSession(user.sub, sessionSecret), name: user.name, picture: user.picture })
  }

  const sub = verifySession((req.headers.authorization ?? '').replace(/^Bearer\s+/i, ''), sessionSecret)
  if (!sub) return jsonResult(401, { error: 'login required' })
  if (req.method === 'GET') return jsonResult(200, { order: await orderStore.load(sub) })
  if (req.method === 'PUT') {
    const order = sanitizeOrder((await readJsonBody(req))?.order)
    if (!order) return jsonResult(400, { error: 'invalid order' })
    await orderStore.save(sub, order)
    return jsonResult(200, { order })
  }
  return jsonResult(405, { error: 'method not allowed' })
}

const M3U8_HEADERS = { 'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8', 'Cache-Control': 'no-cache' }
const SEGMENT_HEADERS = { 'Content-Type': 'video/mp2t' }
const TEXT_HEADERS = { 'Content-Type': 'text/plain; charset=utf-8' }
const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8' }

// ───────────────────────── .ts 캐시 (LRU + TTL) ─────────────────────────

const cache = new Map() // key -> { buf, at }
let cacheBytes = 0
let cacheHits = 0
let cacheMisses = 0
let cacheShared = 0

function cacheDelete(key) {
  const entry = cache.get(key)
  if (!entry) return
  cache.delete(key)
  cacheBytes -= entry.buf.length
}

function cacheTake(key) {
  const entry = cache.get(key)
  if (!entry) return null
  if (Date.now() - entry.at > CACHE_TTL_MS) {
    cacheDelete(key)
    return null
  }
  // 최근에 쓴 것을 Map 끝으로 옮겨 둔다(오래된 것부터 버리는 LRU).
  cache.delete(key)
  cache.set(key, entry)
  return entry.buf
}

function cachePut(key, buf) {
  if (buf.length > MAX_SEGMENT_BYTES) return
  cacheDelete(key)
  cache.set(key, { buf, at: Date.now() })
  cacheBytes += buf.length
  while (cacheBytes > CACHE_MAX_BYTES && cache.size > 0) {
    cacheDelete(cache.keys().next().value)
  }
}

// 만료된 항목을 주기적으로 걷어내 GC가 한 번에 큰 메모리를 붙잡지 않게 한다.
setInterval(() => {
  const now = Date.now()
  for (const [key, entry] of cache) if (now - entry.at > CACHE_TTL_MS) cacheDelete(key)
}, 30 * 1000).unref()

// ───────────────────────── 동시 요청 합치기 ─────────────────────────

const inflight = new Map() // key -> Promise

/** 같은 key를 여러 요청이 동시에 부르면 Promise 하나를 공유한다. */
async function share(key, loader) {
  let pending = inflight.get(key)
  if (pending) {
    cacheShared++
    return { value: await pending, cache: 'shared' }
  }
  pending = loader()
  inflight.set(key, pending)
  try {
    const value = await pending
    return { value, cache: 'miss' }
  } finally {
    inflight.delete(key)
  }
}

// 원본에 한꺼번에 몰리지 않도록 동시 요청 수를 제한한다.
let activeUpstream = 0
const waiting = []

async function slot() {
  if (activeUpstream >= MAX_UPSTREAM) await new Promise((resolve) => waiting.push(resolve))
  activeUpstream++
}

function release() {
  activeUpstream--
  const next = waiting.shift()
  if (next) next()
}

// ───────────────────────── 원본 받아오기 ─────────────────────────

class UpstreamError extends Error {
  constructor(message, status = 502) {
    super(message)
    this.status = status
  }
}

async function fetchText(src, { headers = {}, timeout = 10000 } = {}, { counted = true } = {}) {
  if (counted) await slot()
  try {
    return await guarded(src, async () => {
      const res = await fetch(src, {
        ...FETCH_OPTS,
        headers: { ...FETCH_OPTS.headers, ...headers },
        signal: AbortSignal.timeout(timeout),
      })
      if (!res.ok) {
        try {
          await res.body?.cancel()
        } catch {}
        throw new UpstreamError(`upstream ${res.status}`, res.status)
      }
      return await res.text()
    })
  } finally {
    if (counted) release()
  }
}

// 한 번에 통째로 받는다. 동시 요청 슬롯은 부른 쪽이 잡는다.
async function downloadWhole(src, headers, signal) {
  const res = await fetch(src, {
    ...FETCH_OPTS,
    headers: { ...FETCH_OPTS.headers, ...headers },
    signal,
  })
  if (!res.ok) {
    try {
      await res.body?.cancel()
    } catch {}
    throw new UpstreamError(`upstream ${res.status}`, res.status)
  }
  const declared = Number(res.headers.get('content-length') || 0)
  if (declared > MAX_SEGMENT_BYTES) {
    try {
      await res.body?.cancel()
    } catch {}
    throw new UpstreamError('segment too large', 502)
  }
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length > MAX_SEGMENT_BYTES) throw new UpstreamError('segment too large', 502)
  return buf
}

async function fetchBuffer(src, { headers = {}, timeout = 9000 } = {}) {
  await slot()
  try {
    return await guarded(src, () => downloadWhole(src, headers, AbortSignal.timeout(timeout)))
  } finally {
    release()
  }
}

// 하이원 조각용(2026-12-08): 원본이 연결 하나당 속도를 제한하므로(약 220KB/s) Range로 나눠 동시에 받는다 — 실측 17초 → 5.7초.
// 슬롯은 조각 하나당 1개만 잡는다(동시 요청 상한·메모리 사용량은 그대로). 나눠 받을 수 없으면 기존처럼 한 번에 받는다.
// HIGH1_PARTS=1 이면 나누지 않는다(서버 코드를 고치지 않고 되돌리는 스위치).
async function fetchBufferRanged(src, { headers = {}, timeout = 9000, parts = HIGH1_PARTS } = {}) {
  await slot()
  try {
    const signal = AbortSignal.timeout(timeout)
    return await guarded(src, async () => {
      if (parts > 1) {
        const ranged = await fetchRanged(src, { headers: { ...FETCH_OPTS.headers, ...headers }, parts, maxBytes: MAX_SEGMENT_BYTES, signal })
        if (ranged) return ranged
      }
      return await downloadWhole(src, headers, signal)
    })
  } finally {
    release()
  }
}

/** .ts 조각: 캐시 → 같은 파일 동시 요청은 한 번만 원본에 간다. */
async function segment(key, loader) {
  const hit = cacheTake(key)
  if (hit) {
    cacheHits++
    return { buf: hit, cache: 'hit' }
  }
  const { value, cache: how } = await share(key, async () => {
    cacheMisses++
    const buf = await loader()
    cachePut(key, buf)
    return buf
  })
  return { buf: value, cache: how }
}

// ───────────────────────── 무주 토큰 / 오투 파일 이름 ─────────────────────────

const mujuTokens = new Map() // cam -> { e, h, at }

async function mujuToken(cam, fresh = false) {
  const hit = mujuTokens.get(cam)
  if (!fresh && hit && Date.now() - hit.at < MUJU_TOKEN_TTL_MS) return hit
  const html = await fetchText(MUJU_PAGE(cam), { headers: { Referer: 'http://www.mdysresort.com/guide/webcam.asp' } })
  const stream = extractStream(html)
  if (!stream) throw new UpstreamError('muju popup has no stream url')
  const token = { e: stream.e, h: stream.h, at: Date.now() }
  mujuTokens.set(cam, token)
  return token
}

const o2Files = new Map() // ch -> { file, at }

async function o2File(ch, fresh = false) {
  const hit = o2Files.get(ch)
  if (!fresh && hit && Date.now() - hit.at < O2_FILE_TTL_MS) return hit.file
  const html = await fetchText(O2_PAGE(ch), {}, { counted: true })
  const file = extractCamFile(html)
  if (!file) throw new UpstreamError('o2 page has no stream file')
  o2Files.set(ch, { file, at: Date.now() })
  return file
}

// ───────────────────────── 경로별 처리 ─────────────────────────

function badRequest() {
  return { status: 400, body: 'not allowed' }
}

function m3u8(text) {
  return { status: 200, headers: { ...M3U8_HEADERS }, body: text }
}

function segmentResponse({ buf, cache: how }) {
  return {
    status: 200,
    headers: { ...SEGMENT_HEADERS, 'Cache-Control': 'public, max-age=30', 'Content-Length': String(buf.length), 'X-Relay-Cache': how },
    body: buf,
  }
}

async function handleHigh1(url) {
  const ch = url.searchParams.get('ch')
  const f = url.searchParams.get('f')
  const src = high1Url(ch, f)
  if (!src) return badRequest()
  const headers = { Referer: 'http://www.high1.com/' }

  // 새 캠이 동시 상한을 넘거나 원본이 느려진 직후(차단 전조)면 원본에 가기 전에 돌려보낸다. 이미 켜진 캠은 항상 통과.
  const gate = high1Cams.admit(ch)
  if (!gate.ok) return { status: 503, headers: { ...TEXT_HEADERS, 'Retry-After': '30' }, body: `busy (${gate.reason})` }

  if (f.endsWith('.m3u8')) {
    return m3u8(high1Playlist(await high1Playlists(`high1|${ch}|${f}`, () => fetchText(src, { headers })), ch))
  }
  // 하이원 원본이 느려 조각(≈3.7MB)이 10초를 넘기는 날이 있다(2026-12-08 실측 3~13초) → 조각만 25초까지 기다린다.
  return segmentResponse(
    await segment(`high1|${ch}|${f}`, async () => {
      const started = Date.now()
      const buf = await fetchBufferRanged(src, { headers, timeout: HIGH1_SEGMENT_TIMEOUT_MS })
      high1Cams.noteDownload(buf.length, Date.now() - started) // 느린 응답이 이어지면 새 캠을 잠시 쉰다
      // 원본 H.264의 깨진 SEI를 사파리·아이폰이 무시하게 바꾼다(없으면 'Media failed to decode'). 캐시에는 고친 조각이 들어간다.
      return neutralizeSei(buf)
    }),
  )
}

async function handleKonjiam(url) {
  const cam = url.searchParams.get('cam')
  const f = url.searchParams.get('f')
  const src = konjiamUrl(cam, f)
  if (!src) return badRequest()

  if (f.endsWith('.m3u8')) {
    return m3u8(konjiamPlaylist(await playlistCache(`konjiam|${cam}|${f}`, () => fetchText(src)), cam))
  }
  return segmentResponse(await segment(`konjiam|${cam}|${f}`, () => fetchBuffer(src)))
}

async function handleMuju(url) {
  const cam = url.searchParams.get('cam')
  const f = url.searchParams.get('f')
  if (!mujuUrl(cam, f, { e: '0', h: '0' })) return badRequest()

  // 토큰이 만료됐으면(400·403) 새로 뽑아 한 번만 더 시도한다. 단, 조각 캐시에 넣기 전에 확인한다.
  const load = async () => {
    let upstream = null
    for (const fresh of [false, true]) {
      try {
        const token = await mujuToken(cam, fresh)
        const src = mujuUrl(cam, f, token)
        if (f.endsWith('.m3u8')) {
          const text = await fetchText(src, {}, { counted: true })
          return text
        }
        upstream = await fetchBuffer(src)
      } catch (error) {
        if (error?.status === 400 || error?.status === 403) {
          mujuTokens.delete(cam)
          if (!fresh) continue
        }
        throw error
      }
      if (upstream) return upstream
    }
    throw new UpstreamError('muju upstream failed')
  }

  if (f.endsWith('.m3u8')) {
    return m3u8(mujuPlaylist(await playlistCache(`muju|${cam}|${f}`, load), cam))
  }
  return segmentResponse(await segment(`muju|${cam}|${f}`, () => load()))
}

async function handleO2(url) {
  const ch = url.searchParams.get('ch')
  const f = url.searchParams.get('f')
  // f=playlist.m3u8은 "이 채널의 첫 요청"이라는 뜻이고, 실제 파일 이름은 아래에서 확인한다.
  if (!isO2Channel(ch) || !(f === 'playlist.m3u8' || o2Url(f))) return badRequest()

  const resolve = async () => {
    try {
      const file = await o2File(ch)
      return o2Url(f === 'playlist.m3u8' ? file : f)
    } catch (error) {
      o2Files.delete(ch)
      throw error
    }
  }

  if (f.endsWith('.m3u8')) {
    return m3u8(o2Playlist(await playlistCache(`o2|${ch}|${f}`, async () => fetchText(await resolve())), ch))
  }
  const { value } = await share(`o2|${ch}|${f}`, resolve) // 파일 이름 확인은 요청마다 다시 하지 않는다
  return segmentResponse(await segment(`o2|${ch}|${f}`, () => fetchBuffer(value)))
}

/** 진단용: 정해진 리조트·파일 하나만 받아 보고 응답 시간을 JSON으로 돌려준다(임의 주소는 받지 않는다). */
async function handleDiag(url) {
  const r = url.searchParams.get('r') || 'high1'
  const f = url.searchParams.get('f') || 'playlist.m3u8'
  let src = null
  let headers = {}
  if (r === 'high1') {
    src = high1Url(url.searchParams.get('ch') || '3', f)
    headers = { Referer: 'http://www.high1.com/' }
  } else if (r === 'konjiam') {
    src = konjiamUrl(url.searchParams.get('cam') || 'cam01', f)
  } else if (r === 'muju') {
    try {
      const cam = url.searchParams.get('cam') || '07'
      src = mujuUrl(cam, f, await mujuToken(cam))
    } catch (error) {
      return json({ error: String(error?.message ?? error) }, 502)
    }
  } else if (r === 'o2') {
    try {
      src = o2Url(f === 'playlist.m3u8' ? await o2File(url.searchParams.get('ch') || '0') : f)
    } catch (error) {
      return json({ error: String(error?.message ?? error) }, 502)
    }
  }
  if (!src) return json({ error: 'unsupported' }, 400)

  const t0 = Date.now()
  try {
    const res = await fetch(src, { ...FETCH_OPTS, headers: { ...FETCH_OPTS.headers, ...headers }, signal: AbortSignal.timeout(10000) })
    const ttfb = Date.now() - t0
    const body = await res.arrayBuffer()
    return json({ station: 'tokyo-vm', src, status: res.status, ttfbMs: ttfb, totalMs: Date.now() - t0, bytes: body.byteLength, ...stats() })
  } catch (error) {
    return json({ src, error: String(error?.message ?? error), totalMs: Date.now() - t0, ...stats() }, 502)
  }
}

function stats() {
  const mem = process.memoryUsage()
  return {
    cache: { entries: cache.size, bytes: cacheBytes, maxBytes: CACHE_MAX_BYTES, ttlSec: CACHE_TTL_MS / 1000, hits: cacheHits, misses: cacheMisses, shared: cacheShared },
    mem: { rssMB: Math.round(mem.rss / 1048576), heapUsedMB: Math.round(mem.heapUsed / 1048576) },
    uptimeSec: Math.round(process.uptime()),
  }
}

function json(data, status = 200) {
  return { status, headers: { ...JSON_HEADERS }, body: JSON.stringify(data) }
}

// ───────────────────────── 보안: 횟수 제한 · 내부 전용 · 보안 헤더 ─────────────────────────

const RATE_WINDOW_MS = 60 * 1000
const RATE_MAX_PER_WINDOW = 240 // 한 사람이 1분에 240번(영상 1개 ≈ 60번)까지. 같은 와이파이 여럿이 봐도 넉넉하다
const RATE_MAX_CLIENTS = 5000 // 장부가 메모리를 먹지 않게 상한

const rateBook = new Map() // ip -> { count, resetAt }

/** Caddy가 붙여 주는 X-Forwarded-For의 마지막 값 = 실제 접속자. 헤더가 없으면 Caddy를 안 거친 내부 호출(VM 안에서 직접). */
function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for']
  if (!forwarded) return null
  return String(forwarded).split(',').pop().trim() || null
}

/** 내부 호출(VM 안에서 curl 127.0.0.1:3000)만 true. 밖에서 오는 요청은 항상 Caddy를 거쳐 헤더가 붙는다. */
function isInternal(req) {
  return clientIp(req) === null
}

/** 한도를 넘으면 true. 내부 호출은 제한하지 않는다. */
function overRateLimit(req) {
  const ip = clientIp(req)
  if (ip === null) return false
  const now = Date.now()
  let entry = rateBook.get(ip)
  if (!entry || now >= entry.resetAt) {
    if (!entry && rateBook.size >= RATE_MAX_CLIENTS) return true // 장부가 가득 차면 새 접속자는 거절(폭주 방어)
    entry = { count: 0, resetAt: now + RATE_WINDOW_MS }
    rateBook.set(ip, entry)
  }
  entry.count++
  return entry.count > RATE_MAX_PER_WINDOW
}

setInterval(() => {
  const now = Date.now()
  for (const [ip, entry] of rateBook) if (now >= entry.resetAt) rateBook.delete(ip)
}, RATE_WINDOW_MS).unref()

const SECURITY_HEADERS = {
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'cross-origin', // 우리 사이트(다른 출처)가 영상을 가져가야 한다
}

// ───────────────────────── HTTP 서버 ─────────────────────────

function send(req, res, result, cors) {
  const headers = { ...SECURITY_HEADERS, ...cors, ...(result.headers || {}) }
  if (result.body == null) {
    res.writeHead(result.status, headers)
    res.end()
    return
  }
  res.writeHead(result.status, headers)
  if (req.method === 'HEAD') res.end()
  else res.end(result.body)
}

const server = http.createServer(async (req, res) => {
  const started = Date.now()
  const origin = req.headers.origin
  const cors = { ...corsHeaders(origin), 'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, OPTIONS', 'Access-Control-Allow-Headers': 'Range, Authorization, Content-Type', 'Access-Control-Expose-Headers': 'X-Relay-Cache, Content-Length' }
  let result
  const url = new URL(req.url, 'http://relay.local')

  if (req.method === 'OPTIONS') {
    res.writeHead(204, { ...SECURITY_HEADERS, ...cors })
    res.end()
    return
  }
  if (overRateLimit(req)) {
    send(req, res, { status: 429, headers: { ...TEXT_HEADERS, 'Retry-After': '30' }, body: 'too many requests' }, cors)
    return
  }
  const path = url.pathname.replace(/\/+$/, '')
  if (req.method !== 'GET' && req.method !== 'HEAD' && !(isAccountPath(path) && (req.method === 'POST' || req.method === 'PUT'))) {
    result = { status: 405, headers: TEXT_HEADERS, body: 'method not allowed' }
    send(req, res, result, cors)
    return
  }

  try {
    switch (path) {
      case '/api/auth':
      case '/api/order':
        result = await handleAccount(req, path)
        break
      case '/api/high1':
        result = await handleHigh1(url)
        break
      case '/api/konjiam':
        result = await handleKonjiam(url)
        break
      case '/api/muju':
        result = await handleMuju(url)
        break
      case '/api/o2':
        result = await handleO2(url)
        break
      case '/api/_diag':
        // 서버 내부 상태·원본 주소가 나오므로 VM 안에서 직접 부를 때만 열어 둔다.
        result = isInternal(req) ? await handleDiag(url) : { status: 404, headers: TEXT_HEADERS, body: 'not found' }
        break
      case '':
      case '/health':
        result = { status: 200, headers: TEXT_HEADERS, body: 'ski-cctv relay (tokyo vm) ok' }
        break
      default:
        result = { status: 404, headers: TEXT_HEADERS, body: 'not found' }
    }
  } catch (error) {
    const status = error instanceof UpstreamError ? error.status : 502
    const detail = isInternal(req) && url.searchParams.get('debug') ? `: ${error?.message ?? error}` : ''
    result = { status, headers: TEXT_HEADERS, body: `upstream unreachable${detail}` }
  }

  const cacheTag = result.headers?.['X-Relay-Cache'] ? ` ${result.headers['X-Relay-Cache']}` : ''
  console.log(`${req.method} ${path}${url.search} ${result.status} ${Date.now() - started}ms${cacheTag}`)
  send(req, res, result, cors)
})

server.keepAliveTimeout = 65_000
server.headersTimeout = 70_000
server.listen(PORT, HOST, () => console.log(`ski-cctv relay listening on http://${HOST}:${PORT}`))

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    console.log(`${signal}: shutting down`)
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 5000).unref()
  })
}
process.on('unhandledRejection', (error) => console.error('unhandledRejection', error))
