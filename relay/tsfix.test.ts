// @vitest-environment node
import { describe, expect, test } from 'vitest'
// @ts-expect-error 중계 코드는 순수 JS 모듈이다
import { neutralizeSei } from './tsfix.js'

const PKT = 188
const VIDEO_PID = 0x100
const PMT_PID = 0x1000

// 188바이트 TS 패킷 하나를 만든다. 페이로드가 모자라면 적응 필드 0xFF로 채운다.
function packet(pid: number, payload: number[], pusi = false, counter = 0): Buffer {
  const out = Buffer.alloc(PKT, 0xff)
  out[0] = 0x47
  out[1] = (pusi ? 0x40 : 0) | ((pid >> 8) & 0x1f)
  out[2] = pid & 0xff
  const stuffing = PKT - 4 - payload.length
  if (stuffing <= 0) {
    out[3] = 0x10 | (counter & 0x0f)
    Buffer.from(payload).copy(out, 4)
  } else {
    out[3] = 0x30 | (counter & 0x0f) // 적응 필드 + 페이로드
    out[4] = stuffing - 1
    if (stuffing > 1) out[5] = 0x00
    Buffer.from(payload).copy(out, 4 + stuffing)
  }
  return out
}

function pat(): Buffer {
  // pointer 0, table_id 0, section_length 13, ts_id, version, section 0/0, program 1 -> PMT_PID, CRC(검증 안 함)
  return packet(0, [0, 0x00, 0xb0, 0x0d, 0x00, 0x01, 0xc1, 0x00, 0x00, 0x00, 0x01, 0xe0 | (PMT_PID >> 8), PMT_PID & 0xff, 0, 0, 0, 0], true)
}

function pmt(): Buffer {
  // H.264(0x1b) 영상 + ID3(0x15) 데이터 두 줄
  const body = [0x02, 0xb0, 0x17, 0x00, 0x01, 0xc1, 0x00, 0x00, 0xe1, 0x00, 0xf0, 0x00, 0x1b, 0xe0 | (VIDEO_PID >> 8), VIDEO_PID & 0xff, 0xf0, 0x00, 0x15, 0xe1, 0x01, 0xf0, 0x00, 0, 0, 0, 0]
  return packet(PMT_PID, [0, ...body], true)
}

// 영상 PES 한 개를 여러 패킷으로 쪼갠다(NAL이 패킷 경계에 걸리게).
function videoPackets(es: number[]): Buffer[] {
  const pes = [0x00, 0x00, 0x01, 0xe0, 0x00, 0x00, 0x80, 0x00, 0x00, ...es]
  const out: Buffer[] = []
  for (let i = 0, n = 0; i < pes.length; i += 184, n++) out.push(packet(VIDEO_PID, pes.slice(i, i + 184), i === 0, n))
  return out
}

function stream(es: number[]): Buffer {
  return Buffer.concat([pat(), pmt(), ...videoPackets(es)])
}

// ES: AUD(type 9) · SEI(type 6) · IDR 슬라이스(type 5)
const AUD = [0x00, 0x00, 0x00, 0x01, 0x09, 0xf0]
const SEI = [0x00, 0x00, 0x01, 0x06, 0x80, 0x80, 0x01, 0x02]
const IDR = [0x00, 0x00, 0x01, 0x65, 0x88, 0x84, 0x00, 0x10]

describe('neutralizeSei', () => {
  test('changes SEI NAL headers to filler data and keeps size and everything else', () => {
    const input = stream([...AUD, ...SEI, ...IDR])
    const output = neutralizeSei(input)

    expect(output.length).toBe(input.length)
    const changed = [...output].map((b, i) => (b === input[i] ? -1 : i)).filter((i) => i >= 0)
    expect(changed).toHaveLength(1)
    expect(input[changed[0]] & 0x1f).toBe(6)
    expect(output[changed[0]] & 0x1f).toBe(12) // 필러 데이터: 디코더가 무시한다
    expect(output[changed[0]] & 0xe0).toBe(input[changed[0]] & 0xe0) // nal_ref_idc는 그대로
  })

  test('also finds an SEI whose start code is split across TS packets', () => {
    // 첫 패킷 페이로드 184바이트 중 PES 머리 9바이트를 빼면 ES는 175바이트 → 시작 코드(00 00 01)와 헤더 사이에서 패킷이 끊긴다
    const padding = Array(175 - 3).fill(0xaa)
    const input = stream([...padding, 0x00, 0x00, 0x01, 0x06, 0x01, 0x02, ...IDR])
    const output = neutralizeSei(input)
    // 시작 코드와 NAL 헤더 사이에 다음 패킷의 TS 머리 4바이트가 끼어 있다 → 파일에서 바뀐 바이트를 직접 비교한다
    const changed = [...output].map((b, i) => (b === input[i] ? -1 : i)).filter((i) => i >= 0)
    expect(changed).toHaveLength(1)
    expect(changed[0] % PKT).toBeGreaterThanOrEqual(4) // 두 번째 영상 패킷의 페이로드 쪽
    expect(input[changed[0]] & 0x1f).toBe(6)
    expect(output[changed[0]] & 0x1f).toBe(12)
  })

  test('does not touch the original buffer and returns the same bytes when there is no SEI', () => {
    const noSei = stream([...AUD, ...IDR])
    expect(Buffer.compare(neutralizeSei(noSei), noSei)).toBe(0)

    const input = stream([...AUD, ...SEI, ...IDR])
    const before = Buffer.from(input)
    neutralizeSei(input)
    expect(Buffer.compare(input, before)).toBe(0)
  })

  test('leaves data it cannot understand alone', () => {
    const junk = Buffer.from('not a transport stream')
    expect(Buffer.compare(neutralizeSei(junk), junk)).toBe(0)
    expect(neutralizeSei(Buffer.alloc(0)).length).toBe(0)
    const noVideo = Buffer.concat([pat(), pmt()])
    expect(Buffer.compare(neutralizeSei(noVideo), noVideo)).toBe(0)
  })
})
