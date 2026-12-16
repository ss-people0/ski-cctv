// Video.js의 HLS 엔진(VHS = http-streaming) 설정.
//
// 2026-12-16: hls.js → video.js(VHS)로 전환했다. 오크밸리 KT CDN 5캠(cctv-oak9.ktcdn.co.kr)은
// 세그먼트 타임스탬프가 불규칙해(hls.js가 첫 프레임부터 PIPELINE_ERROR_DECODE로 실패) Chrome에서
// 재생되지 않았는데, 같은 스트림을 VHS(mux.js로 다시 포장)로 받으면 Chrome에서도 정상 재생된다.
//
// - enableLowInitialPlaylist: 첫 재생 목록을 낮은 화질에서 시작해 첫 화면이 빨리 뜬다.
// - smoothQualityChange: 화질을 바꿀 때 현재 버퍼를 유지한 채 이어 붙인다.
// - overrideNative: Safari에서도 VHS(MSE)를 쓴다. 다만 iPhone Safari처럼 MSE(MediaSource)가 없는
//   곳에서는 VHS가 스스로 물러나 네이티브 HLS로 재생한다.
// - 미리보기 모드(continuous 아님)는 VHS의 재생 목록 재시도를 1로 묶어 오류를 빨리 드러내고,
//   컴포넌트(HlsPlayer)가 소스를 다시 붙이는 재시도를 한다. 상단 라이브(continuous)는 끊김이
//   없어야 해서 VHS 기본 재시도 정책(제한 없음)을 그대로 쓴다.
//
// 참고: hls.js 때 쓰던 maxBufferLength·maxMaxBufferLength·liveSyncDurationCount·backBufferLength는
// VHS 3(video.js 8)에 같은 이름의 옵션이 없어 뺐다(버퍼 목표는 내부 상수 30초). 미리보기가 끝나거나
// 화면을 끄면 stopPlayback()이 플레이어를 dispose해 남은 요청을 끊는다.
export interface PreviewVhsConfig {
  enableLowInitialPlaylist: boolean
  smoothQualityChange: boolean
  overrideNative: boolean
  maxPlaylistRetries?: number
}

export function previewVhsConfig(continuous = false): PreviewVhsConfig {
  const base = {
    enableLowInitialPlaylist: true,
    smoothQualityChange: true,
    overrideNative: true,
  }
  return continuous ? base : { ...base, maxPlaylistRetries: 1 }
}
