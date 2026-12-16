// 하이원 영상 조각(MPEG-TS) 안의 깨진 SEI를 사파리·아이폰이 무시하게 만든다.
//
// 배경(2026-12-16): 하이원 Wowza가 보내는 H.264에는 길이가 모자란 SEI(`SEI type 128 size 128 truncated`)가 프레임마다 들어 있다.
// 크롬은 이를 무시하지만 사파리·아이폰(VideoToolbox)은 "Media failed to decode"(code 3)로 재생을 포기한다.
// 사파리에서 SEI를 지운 조각은 바로 재생됐고, SEI의 NAL 헤더 한 바이트만 필러 데이터(type 12)로 바꿔도 같았다.
//
// 방식: 영상 PID 페이로드를 한 바이트씩 훑으며 시작 코드(00 00 01) 다음 NAL 헤더가 type 6(SEI)이면 type 12(필러 = 디코더가 버림)로 바꾼다.
// 길이·패킷 구조·타임스탬프는 그대로라 다시 포장(remux)이 필요 없고, CPU 1/8코어 VM에서도 조각당 수십 ms다.
// 입력 버퍼는 건드리지 않고 복사본을 돌려준다.

const PACKET = 188
const SYNC = 0x47
const H264_STREAM_TYPE = 0x1b
const NAL_SEI = 6
const NAL_FILLER = 12

/** 188바이트 패킷의 PID. */
function pidAt(buf, offset) {
  return ((buf[offset + 1] & 0x1f) << 8) | buf[offset + 2]
}

/** 패킷 페이로드 시작 위치(없으면 -1). 적응 필드가 있으면 건너뛴다. */
function payloadAt(buf, offset) {
  const control = (buf[offset + 3] >> 4) & 3
  if (control === 0 || control === 2) return -1
  const start = offset + 4 + (control === 3 ? 1 + buf[offset + 4] : 0)
  return start < offset + PACKET ? start : -1
}

/** PAT → PMT를 읽어 H.264 영상의 PID를 찾는다(없으면 -1). */
function findVideoPid(buf) {
  let pmtPid = -1
  for (let offset = 0; offset + PACKET <= buf.length; offset += PACKET) {
    const start = payloadAt(buf, offset)
    if (start < 0 || !(buf[offset + 1] & 0x40)) continue // 섹션이 시작하는 패킷만
    const pid = pidAt(buf, offset)
    const table = start + 1 + buf[start] // pointer_field 뒤
    if (pid === 0 && pmtPid < 0) {
      pmtPid = ((buf[table + 10] & 0x1f) << 8) | buf[table + 11]
    } else if (pid === pmtPid) {
      const sectionLength = ((buf[table + 1] & 0x0f) << 8) | buf[table + 2]
      const programInfoLength = ((buf[table + 10] & 0x0f) << 8) | buf[table + 11]
      const end = Math.min(table + 3 + sectionLength - 4, offset + PACKET)
      for (let q = table + 12 + programInfoLength; q + 5 <= end; ) {
        if (buf[q] === H264_STREAM_TYPE) return ((buf[q + 1] & 0x1f) << 8) | buf[q + 2]
        q += 5 + (((buf[q + 3] & 0x0f) << 8) | buf[q + 4])
      }
      return -1
    }
  }
  return -1
}

/**
 * TS 조각의 SEI NAL 헤더를 필러로 바꾼 복사본을 돌려준다. TS가 아니거나 영상을 못 찾으면 그대로 돌려준다.
 * @param {Buffer} input
 * @returns {Buffer}
 */
export function neutralizeSei(input) {
  const out = Buffer.from(input)
  if (out.length < PACKET || out.length % PACKET !== 0 || out[0] !== SYNC) return out
  const videoPid = findVideoPid(out)
  if (videoPid < 0) return out

  let zeros = 0 // 직전까지 이어진 0x00 개수
  let headerNext = false // 방금 시작 코드(00 00 01)를 지났다 — 다음 바이트가 NAL 헤더
  for (let offset = 0; offset + PACKET <= out.length; offset += PACKET) {
    if (out[offset] !== SYNC || pidAt(out, offset) !== videoPid) continue
    const start = payloadAt(out, offset)
    if (start < 0) continue
    for (let i = start; i < offset + PACKET; i++) {
      const byte = out[i]
      if (headerNext) {
        if ((byte & 0x1f) === NAL_SEI) out[i] = (byte & 0xe0) | NAL_FILLER
        headerNext = false
        zeros = 0
      } else if (byte === 0) {
        zeros++
      } else {
        headerNext = byte === 1 && zeros >= 2
        zeros = 0
      }
    }
  }
  return out
}
