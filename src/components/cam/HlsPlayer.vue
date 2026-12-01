<script setup lang="ts">
import Hls from 'hls.js'
import { onBeforeUnmount, onMounted, shallowRef } from 'vue'
import { previewHlsConfig } from './hlsConfig'

// continuous: 미리보기 시간이 끝나도 끊지 않고 다음 구간을 이어 붙인다(라이브처럼, 사용자 요청 2026-11-28).
const props = defineProps<{ url: string; playLimitSec: number; label: string; continuous?: boolean }>()
const emit = defineEmits<{ end: []; error: []; ready: [] }>()

const video = shallowRef<HTMLVideoElement>()
const remaining = shallowRef(props.playLimitSec)
const started = shallowRef(false)
// 첫 프레임이 들어왔는지. 그때까지는 영상을 감추고(뒤 일러스트가 보이게) 로딩 카드를 띄운다.
const ready = shallowRef(false)
let hls: Hls | undefined
let timer: ReturnType<typeof setInterval> | undefined
// 정리(화면 꺼짐·언마운트) 뒤에 늦게 도착하는 이벤트는 무시한다.
let stopped = false

// clearTimeout과 clearInterval은 같은 id 목록을 공유하므로 둘 다 호출해도 안전하다.
function clearTimer() {
  clearTimeout(timer)
  clearInterval(timer)
}

// 영상이 실제로 그려질 수 있는 순간(첫 프레임)에 로딩 화면을 걷는다. 상위(상단 플레이어)에도 알린다.
function markReady() {
  if (ready.value || stopped) return
  ready.value = true
  emit('ready')
}

// 타이머와 다운로드를 멈추고 플레이어를 정리한다. 두 번 불러도 한 번만 정리한다.
function stopPlayback() {
  if (stopped) return
  stopped = true
  clearTimer()
  hls?.destroy()
  hls = undefined
  const el = video.value
  if (!el) return
  el.pause()
  // 네이티브 재생은 src를 비워야 남은 요청이 멈춘다.
  el.removeAttribute('src')
  el.load()
}

// 화면을 끄거나 다른 앱·탭으로 가면(visibilitychange) 즉시 멈춘다: 안 보이는 채로 계속 받아오지 않게.
// 부모(HeroPlayer·CamCard)는 end를 받아 플레이어를 걷어 내므로 카운트다운도 함께 정리된다.
function stopWhenHidden() {
  if (!document.hidden || stopped) return
  stopPlayback()
  emit('end')
}

// 정리 중 src를 비우며 나는 error는 알리지 않는다.
function onError() {
  if (!stopped) emit('error')
}

// 전체화면: 브라우저 기본 재생바 대신 오른쪽 아래 버튼 하나만 쓴다.
// iOS Safari의 <video>는 표준 requestFullscreen이 없거나 거절되므로 webkitEnterFullscreen으로 연다.
function enterFullscreen() {
  const el = video.value
  if (!el) return
  const media = el as HTMLVideoElement & {
    webkitEnterFullscreen?: () => void
    webkitRequestFullscreen?: () => void
  }
  try {
    const request = el.requestFullscreen?.bind(el) ?? media.webkitRequestFullscreen?.bind(media)
    if (request) {
      const result = request() as Promise<void> | void
      // 표준 API가 거절되면(iOS Safari 등) 네이티브 전체화면으로 넘어간다.
      if (result && typeof (result as Promise<void>).catch === 'function') {
        ;(result as Promise<void>).catch(() => media.webkitEnterFullscreen?.())
      }
      return
    }
  } catch {
    // 아래 webkitEnterFullscreen 경로로 넘어간다.
  }
  media.webkitEnterFullscreen?.()
}

// 메타데이터가 오면 시청 제한 카운트다운을 시작한다.
function startLimit() {
  if (stopped) return
  clearTimer()
  started.value = true
  remaining.value = props.playLimitSec
  timer = setInterval(() => {
    remaining.value -= 1
    if (remaining.value <= 0) {
      if (props.continuous) {
        remaining.value = props.playLimitSec
        return
      }
      clearTimer()
      emit('end')
    }
  }, 1000)
}

onMounted(() => {
  const el = video.value!
  // 로딩이 멈춰도 요청이 계속되지 않게 같은 시간 안에 끊는다.
  timer = setTimeout(() => emit('error'), props.playLimitSec * 1000)
  document.addEventListener('visibilitychange', stopWhenHidden)
  if (Hls.isSupported()) {
    // 미리보기는 볼 시간만큼만 미리 받는다(continuous 라이브는 hls.js 기본 버퍼 정책).
    hls = new Hls(previewHlsConfig(props.playLimitSec, props.continuous))
    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (data.fatal && !stopped) emit('error')
    })
    hls.loadSource(props.url)
    hls.attachMedia(el)
  } else if (el.canPlayType('application/vnd.apple.mpegurl')) {
    el.src = props.url
  } else {
    emit('error')
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', stopWhenHidden)
  stopPlayback()
})
</script>

<template>
  <div class="player">
    <video
      ref="video"
      tabindex="0"
      :aria-label="label"
      autoplay
      muted
      playsinline
      :class="{ 'is-ready': ready }"
      @loadedmetadata="startLimit"
      @loadeddata="markReady"
      @playing="markReady"
      @error="onError"
    />
    <!-- 로딩 안내: 영상이 준비되면 즉시 사라진다. 왼쪽 위 이름·오른쪽 위 닫기/카운트다운과 겹치지 않게 가운데에만 둔다. -->
    <div v-if="!ready" class="loading" role="status">
      <div class="loading-card">
        <span class="spinner" aria-hidden="true" />
        <span class="loading-text">
          <strong>영상을 불러오는 중이에요...</strong>
          <span>잠시만 기다려 주세요 (보통 3~10초)</span>
        </span>
      </div>
    </div>
    <!-- 브라우저 기본 재생바가 없으니, 첫 프레임이 뜬 뒤 오른쪽 아래에 전체화면 버튼만 둔다. -->
    <button v-if="ready" class="fullscreen" type="button" aria-label="전체화면" @click="enterFullscreen">
      <!-- 글자 ⛶는 폰트 베이스라인·좌우 여백 때문에 원 안에서 치우쳐 보여(2026-12-01 사용자 지적),
           좌우·상하 대칭인 도형을 직접 그려 어떤 기기·폰트에서도 정중앙에 오게 한다. -->
      <svg class="fullscreen-icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path
          d="M9 4H5a1 1 0 0 0-1 1v4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M4 15v4a1 1 0 0 0 1 1h4"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </button>
    <span v-if="started && continuous" class="countdown live" aria-hidden="true">● LIVE</span>
    <span v-else-if="started" class="countdown" aria-hidden="true">미리보기 {{ remaining }}초</span>
  </div>
</template>

<style scoped>
.player { display: contents; }
/* 첫 프레임 전에는 영상을 투명하게: 검은 판 대신 뒤 스키장 일러스트가 그대로 보인다. */
.player video { opacity: 0; pointer-events: none; transition: opacity 0.25s ease; }
.player video.is-ready { opacity: 1; pointer-events: auto; }
.loading { position: absolute; inset: 0; z-index: 2; display: grid; place-items: center; padding: 12px; pointer-events: none; }
.loading-card { display: flex; box-sizing: border-box; max-width: 100%; align-items: center; gap: 11px; padding: 12px 16px 13px; border: 1px solid rgba(255, 255, 255, 0.16); border-radius: 16px; background: rgba(24, 26, 51, 0.88); box-shadow: 0 12px 30px rgba(10, 12, 30, 0.35); color: #fff; }
.spinner { flex: none; width: 26px; height: 26px; border: 3px solid rgba(255, 255, 255, 0.24); border-top-color: #c9b8ff; border-radius: 50%; animation: spin 0.9s linear infinite; }
.loading-text { display: flex; min-width: 0; flex-direction: column; gap: 2px; }
.loading-text strong { font-size: 0.92rem; font-weight: 800; letter-spacing: -0.01em; }
.loading-text span { color: rgba(255, 255, 255, 0.72); font-size: 0.76rem; font-weight: 600; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .player video { transition: none; } .spinner { animation: none; border-top-color: rgba(255, 255, 255, 0.55); } }
.countdown.live { color: #ff8a8e; }
.countdown { position: absolute; top: 8px; left: 8px; padding: 3px 10px; border-radius: 999px; background: #0009; color: #fff; font-size: 0.75rem; font-weight: 700; pointer-events: none; }
/* 전체화면 버튼: 부모(HeroPlayer의 영상 판·CamCard의 화면)를 기준으로 오른쪽 아래에 붙는다.
   .player가 display: contents라 기준 상자가 없어, 닫기(✕) 버튼과 같은 반투명 원 스타일로 맞춘다. */
.fullscreen { position: absolute; right: 12px; bottom: 12px; z-index: 3; display: flex; align-items: center; justify-content: center; width: 40px; height: 40px; padding: 0; border: 0; border-radius: 999px; background: #000a; color: #fff; line-height: 0; cursor: pointer; transition: background 0.15s, opacity 0.15s; }
/* SVG는 인라인 기준선에 앉아 아래로 몇 px 밀리므로 block으로 바꿔 flex 중앙 정렬만 따르게 한다. */
.fullscreen-icon { display: block; }
.fullscreen:hover, .fullscreen:focus-visible { background: #000c; }
</style>
