import type { HlsConfig } from 'hls.js'

// 미리보기는 화면에 보이는 시간(보통 15초)만 재생하고 끈다. 그런데 hls.js 기본값은 VOD처럼
// 30초 넘게(최대 maxMaxBufferLength 600초) 미리 받아 두므로, 미리보기 모드에서는 실제로 볼
// 구간만 받도록 버퍼 상한을 줄인다(2026-12-01, 데이터 소모 절감).
// - maxBufferLength 30 → 15(미리보기 길이)
// - maxMaxBufferLength 600 → 20(미리보기 길이 + 5초 여유)
// - liveSyncDurationCount 3 → 2(라이브 끝에 더 가까운 구간부터: 처음 받는 양이 준다)
// - backBufferLength 30 → 0(이미 본 구간은 남기지 않는다)
// 상단 라이브(continuous, 용평)는 끊김 없이 계속 이어 붙이는 것이 우선이라 hls.js 기본 버퍼
// 정책을 그대로 쓴다. 느린 회선(10초 세그먼트)에서도 2구간(20초)은 버퍼에 남아 15초 미리보기가
// 끊기지 않는다.
export function previewHlsConfig(playLimitSec: number, continuous = false): Partial<HlsConfig> {
  if (continuous) return {}
  const limit = Math.max(1, Math.floor(playLimitSec))
  return {
    maxBufferLength: Math.min(limit, 15),
    maxMaxBufferLength: Math.min(limit + 5, 20),
    liveSyncDurationCount: 2,
    backBufferLength: 0,
  }
}
