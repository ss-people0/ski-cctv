// @vitest-environment node
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, test } from 'vitest'
// @ts-expect-error 중계 코드는 순수 JS 모듈이다
import { fetchRanged } from './lib.js'

const SIZE = 2_000_000
const body = Buffer.from(Array.from({ length: SIZE }, (_, i) => i % 251))

interface Behavior {
  acceptRanges?: boolean // HEAD 응답에 accept-ranges: bytes 를 줄지
  honorRange?: boolean // Range 요청에 206 으로 답할지(false 면 200 으로 통째로)
  headStatus?: number
  bytesPerSec?: number // 연결 하나당 보내는 속도(원본이 연결당 제한을 거는 상황)
  rejectStartAt?: number // 이 위치에서 시작하는 구간 요청은 500 으로
  killStartAt?: number // 이 위치에서 시작하는 구간 요청은 연결을 끊는다
  size?: number
}

let server: Server | undefined
let requests: { method: string; range?: string }[] = []

async function origin(opts: Behavior = {}): Promise<string> {
  const { acceptRanges = true, honorRange = true, headStatus = 200, size = SIZE } = opts
  const data = body.subarray(0, size)
  requests = []
  const created = createServer((req: IncomingMessage, res: ServerResponse) => {
    const range = req.headers.range
    requests.push({ method: req.method ?? '', range })
    if (req.method === 'HEAD') {
      res.writeHead(headStatus, { 'content-length': String(data.length), ...(acceptRanges ? { 'accept-ranges': 'bytes' } : {}) })
      res.end()
      return
    }
    const match = /^bytes=(\d+)-(\d+)$/.exec(range ?? '')
    if (match && honorRange) {
      const start = Number(match[1])
      const end = Number(match[2])
      if (opts.rejectStartAt === start) {
        res.writeHead(500).end()
        return
      }
      if (opts.killStartAt === start) {
        res.socket?.destroy()
        return
      }
      send(res, 206, data.subarray(start, end + 1), opts.bytesPerSec)
      return
    }
    send(res, 200, data, opts.bytesPerSec)
  })
  server = created
  await new Promise<void>((resolve) => created.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(created.address() as AddressInfo).port}/media_w1_1.ts`
}

function send(res: ServerResponse, status: number, chunk: Buffer, bytesPerSec?: number) {
  res.writeHead(status, { 'content-length': String(chunk.length) })
  if (!bytesPerSec) {
    res.end(chunk)
    return
  }
  const step = 100_000
  let offset = 0
  const tick = () => {
    if (res.destroyed) return
    if (offset >= chunk.length) {
      res.end()
      return
    }
    res.write(chunk.subarray(offset, offset + step))
    offset += step
    setTimeout(tick, (step / bytesPerSec) * 1000)
  }
  tick()
}

async function wholeGet(url: string): Promise<Buffer> {
  return Buffer.from(await (await fetch(url)).arrayBuffer())
}

afterEach(async () => {
  const current = server
  server = undefined
  if (!current) return
  current.closeAllConnections?.()
  await new Promise<void>((resolve) => current.close(() => resolve()))
})

describe('fetchRanged', () => {
  test('네 구간을 따로 받아 원래 조각과 똑같이 이어 붙인다', async () => {
    const url = await origin()
    const out = await fetchRanged(url, { parts: 4 })
    expect(out.equals(body)).toBe(true)
    const ranges = requests.filter((r) => r.method === 'GET').map((r) => r.range)
    expect(requests.filter((r) => r.method === 'HEAD')).toHaveLength(1)
    expect(ranges).toHaveLength(4)
    expect(new Set(ranges).size).toBe(4) // 구간이 서로 겹치지 않는다
  })

  test('크기가 구간 수로 나누어떨어지지 않아도 틀리지 않는다', async () => {
    const url = await origin({ size: 1_000_003 })
    const out = await fetchRanged(url, { parts: 4 })
    expect(out.equals(body.subarray(0, 1_000_003))).toBe(true)
  })

  test('원본이 연결당 속도를 제한하면 한 번에 받는 것보다 훨씬 빠르다', async () => {
    const url = await origin({ bytesPerSec: 4_000_000 })
    const t0 = Date.now()
    await wholeGet(url)
    const single = Date.now() - t0
    const t1 = Date.now()
    const out = await fetchRanged(url, { parts: 4 })
    const ranged = Date.now() - t1
    expect(out.equals(body)).toBe(true)
    expect(ranged).toBeLessThan(single * 0.6)
  }, 15000)

  test('accept-ranges가 없으면 null이고 조각을 받지 않는다', async () => {
    const url = await origin({ acceptRanges: false })
    expect(await fetchRanged(url, {})).toBeNull()
    expect(requests.filter((r) => r.method === 'GET')).toHaveLength(0)
  })

  test('조각이 작으면 나누지 않는다(null)', async () => {
    const url = await origin({ size: 100_000 })
    expect(await fetchRanged(url, {})).toBeNull()
    expect(requests.filter((r) => r.method === 'GET')).toHaveLength(0)
  })

  test('원본이 Range를 무시하고 200으로 통째로 답하면 null이다(기존 방식으로 되돌린다)', async () => {
    const url = await origin({ honorRange: false })
    expect(await fetchRanged(url, {})).toBeNull()
  })

  test('조각이 아직 없으면(HEAD 404) null이라 호출한 쪽의 기존 오류 처리를 그대로 탄다', async () => {
    const url = await origin({ headStatus: 404 })
    expect(await fetchRanged(url, {})).toBeNull()
  })

  test('구간 하나가 거절되면(500) null로 되돌려 통째 받기가 맡는다', async () => {
    const url = await origin({ rejectStartAt: 500_000 })
    expect(await fetchRanged(url, { parts: 4 })).toBeNull()
  })

  test('구간 하나의 연결이 끊기면 멈추지 않고 오류를 던진다', async () => {
    const url = await origin({ killStartAt: 500_000 })
    await expect(fetchRanged(url, { parts: 4 })).rejects.toThrow()
  }, 10000)

  test('maxBytes보다 큰 조각은 오류다', async () => {
    const url = await origin()
    await expect(fetchRanged(url, { maxBytes: 1_000_000 })).rejects.toThrow('segment too large')
  })

  test('부른 쪽의 시간 제한(signal)이 지나면 중단한다', async () => {
    const url = await origin({ bytesPerSec: 200_000 })
    await expect(fetchRanged(url, { parts: 4, signal: AbortSignal.timeout(300) })).rejects.toThrow()
  }, 10000)
})
