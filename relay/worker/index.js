// Cloudflare Workers 중계. Vercel의 relay/api/*.js와 같은 경로를 그대로 제공한다.
//   /api/high1?ch=3&f=playlist.m3u8      (하이원, http 원본 :1935)
//   /api/konjiam?cam=cam01&f=...         (곤지암, http 원본 :80)
//   /api/muju?cam=07&f=...               (무주, http 원본 :80 + 9시간 서명 토큰)
//   /api/o2?ch=0&f=...                   (오투, http 원본 :8080)
// 허용 목록·CORS·토큰 캐시 규칙은 relay/lib.js·konjiam.js·muju.js·o2.js를 그대로 쓴다.
//
// 하이원(:1935)·오투(:8080)는 표준 포트가 아니라서 Workers의 fetch()가 포트를 무시하거나
// 실패할 수 있다. 그래서 fetch()를 먼저 시도하고, 실패하면 cloudflare:sockets로 직접
// HTTP/1.1 요청을 보내 응답을 흘려보낸다. (테스트용으로 &via=socket|fetch를 붙여 한쪽만 쓸 수 있다.)
import { connect } from 'cloudflare:sockets'
import { FETCH_OPTS, corsHeaders, createByteCache, createTextCache, isAllowedSource, rewritePlaylist as high1Playlist, upstreamUrl as high1Url } from '../lib.js'
import { rewritePlaylist as konjiamPlaylist, upstreamUrl as konjiamUrl } from '../konjiam.js'
import { MUJU_PAGE, extractStream, rewritePlaylist as mujuPlaylist, upstreamUrl as mujuUrl } from '../muju.js'
import { O2_PAGE, extractCamFile, isChannel as isO2Channel, rewritePlaylist as o2Playlist, upstreamUrl as o2Url } from '../o2.js'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
const HEADER_LIMIT = 64 * 1024

const M3U8_HEADERS = { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-cache' }
const SEGMENT_HEADERS = { 'Content-Type': 'video/mp2t' }

const encoder = new TextEncoder()
const decoder = new TextDecoder()

// ───────────────────────── 유틸 ─────────────────────────

function concat(a, b) {
  const out = new Uint8Array(a.length + b.length)
  out.set(a, 0)
  out.set(b, a.length)
  return out
}

/** \r\n\r\n이 시작하는 위치. 없으면 -1 */
function headerEnd(bytes) {
  for (let i = 0; i + 3 < bytes.length; i++) {
    if (bytes[i] === 13 && bytes[i + 1] === 10 && bytes[i + 2] === 13 && bytes[i + 3] === 10) return i
  }
  return -1
}

function crlf(bytes) {
  for (let i = 0; i + 1 < bytes.length; i++) if (bytes[i] === 13 && bytes[i + 1] === 10) return i
  return -1
}

function m3u8(body, cors) {
  return new Response(body, { headers: { ...cors, ...M3U8_HEADERS } })
}

function segment(stream, cors, maxAge = 60, how) {
  const tag = how ? { 'X-Relay-Cache': how, 'Access-Control-Expose-Headers': 'X-Relay-Cache' } : {}
  return new Response(stream, { headers: { ...cors, ...SEGMENT_HEADERS, ...tag, 'Cache-Control': `public, s-maxage=${maxAge}, max-age=${maxAge}` } })
}

/** &via=fetch|socket 이면 그 방법만 쓴다(배포 후 두 방식을 각각 확인할 때만 씀). */
function viaMode(url) {
  const via = url.searchParams.get('via')
  return via === 'socket' || via === 'fetch' ? via : null
}

// ───────────────────── TCP 소켓으로 직접 받기 ─────────────────────

/** 본문을 content-length만큼(없으면 끝까지) 그대로 흘려보낸다. */
function passthrough(reader, initial, length, cleanup) {
  let buf = initial
  let sent = 0
  return new ReadableStream({
    async pull(controller) {
      while (true) {
        if (buf.length) {
          const piece = length == null ? buf : buf.subarray(0, Math.max(0, Math.min(buf.length, length - sent)))
          buf = length == null ? new Uint8Array(0) : buf.subarray(piece.length)
          sent += piece.length
          if (piece.length) controller.enqueue(piece)
          if (length != null && sent >= length) {
            cleanup()
            controller.close()
          }
          return
        }
        if (length != null && sent >= length) {
          cleanup()
          controller.close()
          return
        }
        const { value, done } = await reader.read()
        if (done) {
          cleanup()
          controller.close()
          return
        }
        buf = value
      }
    },
    cancel() {
      cleanup()
    },
  })
}

/** Transfer-Encoding: chunked 응답을 조각 크기 줄을 떼며 흘려보낸다. */
function dechunk(reader, initial, cleanup) {
  let buf = initial
  const readMore = async () => {
    const { value, done } = await reader.read()
    if (value) buf = concat(buf, value)
    return !done
  }
  return new ReadableStream({
    async pull(controller) {
      while (true) {
        const line = crlf(buf)
        if (line < 0) {
          if (await readMore()) continue
          cleanup()
          controller.error(new Error('chunked body ended before a size line'))
          return
        }
        const size = parseInt(decoder.decode(buf.subarray(0, line)).split(';')[0].trim(), 16)
        if (!Number.isFinite(size)) {
          cleanup()
          controller.error(new Error('bad chunk size'))
          return
        }
        if (size === 0) {
          cleanup()
          controller.close()
          return
        }
        const start = line + 2
        if (buf.length < start + size) {
          if (await readMore()) continue
          cleanup()
          controller.error(new Error('chunked body ended inside a chunk'))
          return
        }
        const data = buf.slice(start, start + size)
        buf = buf.subarray(start + size)
        if (buf.length >= 2 && buf[0] === 13 && buf[1] === 10) buf = buf.subarray(2)
        controller.enqueue(data)
        return
      }
    },
    cancel() {
      cleanup()
    },
  })
}

/**
 * cloudflare:sockets로 HTTP/1.1 GET을 보내고 응답을 Response로 만든다.
 * 원본이 HTTP/1.0으로 닫아 버리면 content-length 없이 EOF까지로 읽는다.
 */
async function socketFetch(url, headers = {}, timeoutMs = 8000) {
  const u = new URL(url)
  const port = Number(u.port || (u.protocol === 'https:' ? 443 : 80))
  const socket = connect({ hostname: u.hostname, port }, { secureTransport: u.protocol === 'https:' ? 'on' : 'off', allowHalfOpen: true })

  const writer = socket.writable.getWriter()
  const lines = [
    `GET ${u.pathname}${u.search} HTTP/1.1`,
    `Host: ${u.hostname}${u.port ? `:${u.port}` : ''}`,
    `User-Agent: ${UA}`,
    'Accept: */*',
    'Accept-Encoding: identity',
    'Connection: close',
  ]
  for (const [key, value] of Object.entries(headers || {})) {
    const lower = key.toLowerCase()
    if (!value || lower === 'host' || lower === 'connection' || lower === 'accept-encoding' || lower === 'user-agent') continue
    lines.push(`${key}: ${value}`)
  }
  lines.push('', '')
  await writer.write(encoder.encode(lines.join('\r\n')))

  const reader = socket.readable.getReader()
  let closed = false
  const cleanup = () => {
    if (closed) return
    closed = true
    try {
      reader.releaseLock()
    } catch {}
    try {
      socket.close()
    } catch {}
  }

  let buf = new Uint8Array(0)
  const timer = setTimeout(() => {
    try {
      socket.close()
    } catch {}
  }, timeoutMs)
  let end = -1
  try {
    while (end < 0) {
      const { value, done } = await reader.read()
      if (value) buf = concat(buf, value)
      end = headerEnd(buf)
      if (end >= 0) break
      if (buf.length > HEADER_LIMIT) throw new Error('response headers too large')
      if (done) throw new Error('socket closed before the response headers')
    }
  } finally {
    clearTimeout(timer)
  }

  const [statusLine, ...rest] = decoder.decode(buf.subarray(0, end)).split('\r\n')
  const status = Number(statusLine.split(' ')[1])
  const resHeaders = new Headers()
  for (const line of rest) {
    const at = line.indexOf(':')
    if (at > 0) resHeaders.append(line.slice(0, at).trim(), line.slice(at + 1).trim())
  }

  const body = buf.subarray(end + 4)
  const chunked = /chunked/i.test(resHeaders.get('transfer-encoding') || '')
  const length = resHeaders.has('content-length') && !chunked ? Number(resHeaders.get('content-length')) : null
  const stream = chunked ? dechunk(reader, body, cleanup) : passthrough(reader, body, length, cleanup)

  // 본문 길이·연결 관련 헤더는 우리가 다시 붙이므로 넘기지 않는다.
  const passthroughHeaders = new Headers()
  for (const [key, value] of resHeaders) {
    if (['content-length', 'transfer-encoding', 'connection', 'keep-alive'].includes(key.toLowerCase())) continue
    passthroughHeaders.set(key, value)
  }

  return new Response(status === 204 || status === 304 ? null : stream, { status, headers: passthroughHeaders })
}

/**
 * 원본 받아오기. 표준 포트(80·443)면 fetch()만 쓴다.
 * 비표준 포트(:1935, :8080)는 fetch()가 포트를 버리고 80번으로 붙어 엉뚱한 응답(403 등)을
 * 받아 오므로, 처음부터 소켓으로 직접 받는다. (&via=fetch 는 그 현상을 확인할 때만 쓴다.)
 */
async function upstreamFetch(url, options = {}) {
  const u = new URL(url)
  const customPort = u.port && u.port !== '80' && u.port !== '443'
  const { via, ...opts } = options
  if (!customPort) return fetch(url, opts)
  if (via === 'fetch') return fetch(url, opts)
  return socketFetch(url, opts.headers, 8000)
}

/** 중계 실패 응답. ?debug=1 이면 원인 메시지를 함께 보여 준다(배포 후 확인용). */
function upstreamFail(cors, url, error, status = 502) {
  const detail = url.searchParams.get('debug') ? `: ${error?.message ?? error}` : ''
  return new Response(`upstream unreachable${detail}`, { status, headers: cors })
}

/**
 * 진단용(/api/_diag): 정해진 리조트·파일 하나만 받아 보고, 어느 콜로에서 몇 ms 걸렸는지 JSON으로 돌려준다.
 * 임의 주소를 받지 않으므로 프록시로 쓸 수 없다. (배포·속도 확인용)
 */
async function handleDiag(url, request, cors) {
  const r = url.searchParams.get('r') || 'high1'
  const f = url.searchParams.get('f') || 'playlist.m3u8'
  let src = null
  let extra = {}
  if (r === 'high1') {
    src = high1Url(url.searchParams.get('ch') || '3', f)
    extra = { Referer: 'http://www.high1.com/' }
  } else if (r === 'konjiam') {
    src = konjiamUrl(url.searchParams.get('cam') || 'cam01', f)
  } else if (r === 'o2') {
    src = o2Url(f)
  }
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
  if (!src) return json({ error: 'unsupported' }, 400)

  const t0 = Date.now()
  try {
    const res = await upstreamFetch(src, { headers: { ...extra, 'User-Agent': UA } })
    const ttfb = Date.now() - t0
    const body = await res.arrayBuffer()
    return json({
      colo: request.cf?.colo ?? null,
      ray: request.headers.get('cf-ray'),
      src,
      status: res.status,
      ttfbMs: ttfb,
      totalMs: Date.now() - t0,
      bytes: body.byteLength,
    })
  } catch (error) {
    return json({ colo: request.cf?.colo ?? null, src, error: String(error?.message ?? error), totalMs: Date.now() - t0 }, 502)
  }
}

// ───────────────────────── 경로별 처리 ─────────────────────────

// 하이원 캐시(같은 Worker 인스턴스 안에서만 공유된다 — shortcut: 인스턴스가 여러 개면 일부 요청은 못 맞춘다, 시청자가 몰리면 Durable Objects로).
// 목록은 3초, 조각은 60초 기억하고 같은 요청이 동시에 오면 원본에는 한 번만 간다. 첫 시청자는 받는 대로 흘려보낸다(첫 화면이 늦어지지 않게).
const high1Playlists = createTextCache({ ttlMs: 3000, staleMs: 30000 })
const high1Segments = createByteCache({ ttlMs: 60_000, maxBytes: 24 * 1024 * 1024 }) // 인스턴스 메모리 128MB 안에서
const high1Inflight = new Map() // 조각 key -> Promise<Uint8Array>(받는 중)

async function readAll(stream) {
  const chunks = []
  let size = 0
  const reader = stream.getReader()
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.length
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.length
  }
  return out
}

function high1Fetch(url, src) {
  return upstreamFetch(src, { headers: { Referer: 'http://www.high1.com/' }, signal: AbortSignal.timeout(8000), via: viaMode(url) })
}

async function handleHigh1(url, cors, ctx) {
  const ch = url.searchParams.get('ch')
  const f = url.searchParams.get('f')
  const src = high1Url(ch, f)
  if (!src) return new Response('not allowed', { status: 400, headers: cors })

  if (f.endsWith('.m3u8')) {
    try {
      const text = await high1Playlists(`${ch}|${f}`, async () => {
        const upstream = await high1Fetch(url, src)
        if (!upstream.ok) throw Object.assign(new Error('upstream error'), { status: upstream.status })
        return upstream.text()
      })
      return m3u8(high1Playlist(text, ch), cors)
    } catch (error) {
      return error?.status ? new Response('upstream error', { status: error.status, headers: cors }) : upstreamFail(cors, url, error)
    }
  }

  const key = `${ch}|${f}`
  const cached = high1Segments.get(key)
  if (cached) return segment(cached, cors, 60, 'hit')
  const pending = high1Inflight.get(key)
  if (pending) {
    try {
      return segment(await pending, cors, 60, 'shared')
    } catch {
      // 받던 쪽이 실패했으면 아래에서 직접 받는다
    }
  }

  let upstream
  try {
    upstream = await high1Fetch(url, src)
  } catch (error) {
    return upstreamFail(cors, url, error)
  }
  if (!upstream.ok) return new Response('upstream error', { status: upstream.status, headers: cors })

  const [toViewer, toCache] = upstream.body.tee()
  const filled = readAll(toCache).then((buf) => {
    high1Segments.put(key, buf)
    return buf
  })
  high1Inflight.set(key, filled)
  const done = filled.finally(() => high1Inflight.delete(key))
  done.catch(() => {}) // 실패는 위 'shared' 쪽에서 처리한다
  ctx?.waitUntil(done)
  return segment(toViewer, cors, 60, 'miss')
}

async function handleKonjiam(url, cors) {
  const cam = url.searchParams.get('cam')
  const f = url.searchParams.get('f')
  const src = konjiamUrl(cam, f)
  if (!src) return new Response('not allowed', { status: 400, headers: cors })

  let upstream
  try {
    upstream = await upstreamFetch(src, { signal: AbortSignal.timeout(10000), via: viaMode(url) })
  } catch (error) {
    return upstreamFail(cors, url, error)
  }
  if (!upstream.ok) return new Response('upstream error', { status: upstream.status, headers: cors })

  if (f.endsWith('.m3u8')) return m3u8(konjiamPlaylist(await upstream.text(), cam), cors)
  return segment(upstream.body, cors, 60)
}

// 무주: 서명 토큰(9시간)은 팝업 페이지에서 뽑아 5분 재사용한다(아이솔레이트마다 따로 캐시).
const MUJU_TOKEN_TTL_MS = 5 * 60 * 1000
const mujuTokens = new Map()

async function mujuToken(cam, fresh = false) {
  const hit = mujuTokens.get(cam)
  if (!fresh && hit && Date.now() - hit.at < MUJU_TOKEN_TTL_MS) return hit
  const res = await fetch(MUJU_PAGE(cam), { ...FETCH_OPTS, headers: { ...FETCH_OPTS.headers, Referer: 'http://www.mdysresort.com/guide/webcam.asp' } })
  if (!res.ok) throw new Error(`muju popup ${res.status}`)
  const stream = extractStream(await res.text())
  if (!stream) throw new Error('muju popup has no stream url')
  const token = { e: stream.e, h: stream.h, at: Date.now() }
  mujuTokens.set(cam, token)
  return token
}

async function handleMuju(url, cors) {
  const cam = url.searchParams.get('cam')
  const f = url.searchParams.get('f')
  if (!mujuUrl(cam, f, { e: '0', h: '0' })) return new Response('not allowed', { status: 400, headers: cors })

  let upstream = null
  try {
    for (const fresh of [false, true]) {
      const token = await mujuToken(cam, fresh)
      upstream = await upstreamFetch(mujuUrl(cam, f, token), { ...FETCH_OPTS, via: viaMode(url) })
      // 토큰이 만료됐으면(400·403) 새로 뽑아 한 번만 더 시도한다.
      if (upstream.ok || (upstream.status !== 400 && upstream.status !== 403) || fresh) break
      try {
        await upstream.body?.cancel()
      } catch {}
    }
  } catch (error) {
    mujuTokens.delete(cam)
    return upstreamFail(cors, url, error)
  }
  if (!upstream || !upstream.ok) return new Response('upstream error', { status: upstream?.status ?? 502, headers: cors })

  if (f.endsWith('.m3u8')) return m3u8(mujuPlaylist(await upstream.text(), cam), cors)
  return segment(upstream.body, cors, 30)
}

// 오투: 채널 번호와 파일 이름이 따로 놀아 채널 플레이어 페이지에서 실제 이름을 확인해 10분 재사용한다.
const O2_FILE_TTL_MS = 10 * 60 * 1000
const o2Files = new Map()

async function o2File(ch, fresh = false) {
  const hit = o2Files.get(ch)
  if (!fresh && hit && Date.now() - hit.at < O2_FILE_TTL_MS) return hit.file
  const res = await upstreamFetch(O2_PAGE(ch), { ...FETCH_OPTS, via: 'auto' })
  if (!res.ok) throw new Error(`o2 page ${res.status}`)
  const file = extractCamFile(await res.text())
  if (!file) throw new Error('o2 page has no stream file')
  o2Files.set(ch, { file, at: Date.now() })
  return file
}

async function handleO2(url, cors) {
  const ch = url.searchParams.get('ch')
  const f = url.searchParams.get('f')
  // f=playlist.m3u8은 "이 채널의 첫 요청"이라는 뜻이고, 실제 파일 이름은 아래에서 확인한다.
  if (!isO2Channel(ch) || !(f === 'playlist.m3u8' || o2Url(f))) return new Response('not allowed', { status: 400, headers: cors })

  let upstream
  try {
    const file = await o2File(ch)
    upstream = await upstreamFetch(o2Url(f === 'playlist.m3u8' ? file : f), { ...FETCH_OPTS, via: viaMode(url) })
  } catch (error) {
    o2Files.delete(ch)
    return upstreamFail(cors, url, error)
  }
  if (!upstream.ok) {
    o2Files.delete(ch)
    return new Response('upstream error', { status: upstream.status, headers: cors })
  }

  if (f.endsWith('.m3u8')) return m3u8(o2Playlist(await upstream.text(), ch), cors)
  // 오투는 2초짜리 작은 조각이라 짧게만 캐시한다.
  return segment(upstream.body, cors, 30)
}

export default {
  async fetch(request, _env, ctx) {
    const url = new URL(request.url)
    const cors = corsHeaders(request.headers.get('origin'))
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('method not allowed', { status: 405, headers: cors })

    const path = url.pathname.replace(/\/+$/, '')
    // 우리 사이트가 아닌 직접 호출(curl·외부 사이트 등 Origin/Referer 없는 요청)은 원본 요청·파싱을 타지 않고 바로 막는다(2026-12-18).
    // /health와 / 는 상태 확인용으로 연다.
    if (path.startsWith('/api/') && !isAllowedSource(request.headers)) {
      return new Response('forbidden', { status: 403, headers: { Vary: 'Origin', 'Content-Type': 'text/plain; charset=utf-8' } })
    }

    switch (path) {
      case '/api/high1':
        return handleHigh1(url, cors, ctx)
      case '/api/konjiam':
        return handleKonjiam(url, cors)
      case '/api/muju':
        return handleMuju(url, cors)
      case '/api/o2':
        return handleO2(url, cors)
      case '/api/_diag':
        return handleDiag(url, request, cors)
      case '':
      case '/health':
        return new Response('ski-cctv relay (cloudflare workers) ok', { headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } })
      default:
        return new Response('not found', { status: 404, headers: cors })
    }
  },
}
