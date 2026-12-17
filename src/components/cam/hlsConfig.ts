// Video.js의 HLS 엔진(VHS = http-streaming) 설정.
//
// 2026-12-16: hls.js → video.js(VHS)로 전환했다. 오크밸리 KT CDN 5캠(cctv-oak9.ktcdn.co.kr)은
// 세그먼트 타임스탬프가 불규칙해(hls.js가 첫 프레임부터 PIPELINE_ERROR_DECODE로 실패) Chrome에서
// 재생되지 않았는데, 같은 스트림을 VHS(mux.js로 다시 포장)로 받으면 Chrome에서도 정상 재생된다.
//
// - enableLowInitialPlaylist: 첫 재생 목록을 낮은 화질에서 시작해 첫 화면이 빨리 뜬다.
// - smoothQualityChange: 화질을 바꿀 때 현재 버퍼를 유지한 채 이어 붙인다.
// - overrideNative: Chrome 등은 VHS(MSE)로 재생한다. **Safari(맥·아이폰)는 false** — 사파리 자체 HLS 재생기를 쓴다.
//   하이원 영상을 맥 사파리에서 VHS(mux.js→MSE)로 돌리면 버퍼가 비며 계속 끊기는데(2026-12-16 실측: 8초 정지·buf=0 반복),
//   같은 영상을 자체 재생기로 돌리면 끊김 없이 이어졌다. 아이폰은 MediaSource가 없어 원래부터 자체 재생기다.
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
  experimentalUseMMS?: boolean
  maxPlaylistRetries?: number
}

// Chrome·Edge·Firefox·안드로이드 UA에도 'Safari'가 들어 있어 그것들을 뺀다. (iOS의 Chrome·Firefox는 CriOS·FxiOS)
export function isSafariUa(ua: string = typeof navigator === 'undefined' ? '' : navigator.userAgent): boolean {
  return /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|Edg|OPR|Android/i.test(ua)
}

// iPhone Safari(iOS 17.1+)는 MediaSource가 없고 ManagedMediaSource만 있다. 이런 기기는 사파리 자체 재생기 대신
// video.js(VHS)가 ManagedMediaSource로 직접 재생하게 한다(2026-12-17 아이폰 실측: 웰리힐리 시작이 자체 재생기는 늘 약 10초,
// 이 방식은 대부분 1~2초). 주소에 ?nomms가 있으면 끄고, ?mms는 ManagedMediaSource가 있는 기기에서 강제로 켠다(시험용).
export function managedMediaSourceMode(
  search: string = typeof location === 'undefined' ? '' : location.search,
  hasMediaSource: boolean = typeof window !== 'undefined' && 'MediaSource' in window,
  hasManagedMediaSource: boolean = typeof window !== 'undefined' && 'ManagedMediaSource' in window,
): boolean {
  if (/[?&]nomms\b/.test(search)) return false
  if (/[?&]mms\b/.test(search)) return hasManagedMediaSource
  return !hasMediaSource && hasManagedMediaSource
}

export function previewVhsConfig(continuous = false, safari = isSafariUa(), mms = false): PreviewVhsConfig {
  const base = {
    enableLowInitialPlaylist: true,
    smoothQualityChange: true,
    overrideNative: mms || !safari,
    ...(mms ? { experimentalUseMMS: true } : {}),
  }
  return continuous ? base : { ...base, maxPlaylistRetries: 1 }
}
