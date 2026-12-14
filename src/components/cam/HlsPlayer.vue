<script setup lang="ts">
import Hls from 'hls.js'
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef } from 'vue'
import { previewHlsConfig } from './hlsConfig'

// continuous: 미리보기 시간이 끝나도 끊지 않고 다음 구간을 이어 붙인다(라이브처럼, 사용자 요청 2026-11-28).
// loadTimeoutSec: 첫 화면을 기다리는 시간(없으면 playLimitSec). 원본이 느린 하이원만 길게 준다.
// maxTotalSec: continuous여도 이만큼 보면 끊는다(켜 둔 채 잊은 화면이 중계 트래픽을 계속 먹지 않게). 없으면 안 끊는다.
const props = defineProps<{ url: string; playLimitSec: number; label: string; continuous?: boolean; maxTotalSec?: number; loadTimeoutSec?: number }>()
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

// 전체화면(2026-12-12 사용자 요청): 일러스트 → [전체화면] 세로 전체화면 → [화면 전환] 가로 전체화면 → [화면 전환] 세로 전체화면
// → 뒤로가기(또는 ✕) → 일러스트. 가로는 폰을 안 돌려도 CSS로 90° 눕혀서 보여 준다(iOS는 웹에서 방향 잠금이 막혀 있다).
// 화면은 영상을 position: fixed로 덮는 방식이라 어느 기기에서나 같다. 가능한 곳(안드로이드·PC)은 브라우저 주소창도 숨긴다.
// 칸에서 화면으로, 세로↔가로로 바뀔 때는 영상 상자가 부드럽게 커지고 돌아간다(`animateBox`).
type FullscreenMode = 'off' | 'portrait' | 'landscape'
const fullscreenMode = shallowRef<FullscreenMode>('off')
const isFullscreen = computed(() => fullscreenMode.value !== 'off')
// 닫는 애니메이션이 도는 동안은 영상을 아직 화면 위에 두고, 조작 버튼과 중복 닫기만 막는다.
const closing = shallowRef(false)
const controls = shallowRef<HTMLElement>()
const backdrop = shallowRef<HTMLElement>()

const MOVE_MS = 320
const MOVE_EASING = 'cubic-bezier(0.2, 0, 0, 1)'

// type(interface 아님): Web Animations 키프레임 자리에 그대로 넘길 수 있게 한다.
type Box = {
  top: string
  left: string
  width: string
  height: string
  transform: string
  borderRadius: string
}

function reducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

// 일러스트 칸 안(position이 fixed가 아닌) 영상의 현재 상자: 화면 좌표 그대로.
function boxOfRect(rect: DOMRect, borderRadius: string): Box {
  return { top: `${rect.top}px`, left: `${rect.left}px`, width: `${rect.width}px`, height: `${rect.height}px`, transform: 'none', borderRadius }
}

// 화면에 fixed로 덮여 있는 요소의 현재 상자.
function boxOfFixed(el: HTMLElement): Box {
  const { top, left, width, height, transform, borderRadius } = getComputedStyle(el)
  return { top, left, width, height, transform, borderRadius }
}

// 영상이 돌아갈 자리: 바로 위 .player는 display: contents라 상자가 없으니, 상자가 있는 첫 조상을 쓴다.
function slotOf(el: HTMLElement): HTMLElement | null {
  let host = el.parentElement
  while (host && getComputedStyle(host).display === 'contents') host = host.parentElement
  return host
}

// 일러스트 칸의 모서리 둥글기: 영상이 칸으로 돌아갈 때 같이 맞춘다.
function heroRadius(el: HTMLElement): string {
  const host = el.closest('.detail-hero') ?? el.parentElement
  return host ? getComputedStyle(host).borderRadius : '0px'
}

// from → to 상자로 부드럽게 옮긴다. 애니메이션을 못 쓰거나 '동작 줄이기'면 바로 끝낸다. 끝나면 done을 부른다.
function animateBox(el: HTMLElement | undefined, from: Box, to: Box, done?: () => void) {
  if (!el || typeof el.animate !== 'function' || reducedMotion()) return done?.()
  const animation = el.animate([from, to], { duration: MOVE_MS, easing: MOVE_EASING })
  if (done) void animation.finished.then(done, done)
}

function fadeIn(el: HTMLElement | undefined) {
  if (!el || typeof el.animate !== 'function' || reducedMotion()) return
  el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MOVE_MS, easing: MOVE_EASING })
}

function fadeOut(el: HTMLElement | undefined) {
  if (!el || typeof el.animate !== 'function' || reducedMotion()) return
  el.animate([{ opacity: getComputedStyle(el).opacity }, { opacity: 0 }], { duration: MOVE_MS, easing: MOVE_EASING, fill: 'forwards' })
}

// 세로로 든 폰에서 영상을 눕힐 때 "화면의 높이 × 화면의 너비" 상자가 필요하다. 주소창이 접히고 펴져도 맞도록 직접 잰다.
function syncViewportSize() {
  const root = document.documentElement
  root.style.setProperty('--fs-w', `${root.clientWidth}px`)
  root.style.setProperty('--fs-h', `${root.clientHeight}px`)
}

// 세로 전체화면에서 화면을 아래로 끌면 손가락을 따라 내려오고, 충분히 끌고 놓으면 닫혀 일러스트(영상 재생 화면)로 돌아간다.
// 덜 끌고 놓으면 제자리로 돌아간다.
const SWIPE_CLOSE_PX = 90
const DRAG_RANGE_PX = 260 // 이만큼 끌면 가장 작아진다
const DRAG_SHRINK = 0.4 // 가장 작아졌을 때 줄어드는 비율(원래 크기의 60%)
let swipeStart: { x: number; y: number } | null = null
let dragDy = 0
let dragBoxes: { full: Box; slotRadius: string } | null = null

function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t
}

// 끄는 동안의 영상 상자: 중심이 손가락(끈 거리)을 그대로 따라 내려가며 조금씩 작아지고, 모서리는 칸처럼 둥글어진다.
function dragBox(full: Box, slotRadius: string, dy: number, t: number): Box {
  const n = (value: string) => parseFloat(value) || 0
  const scale = 1 - DRAG_SHRINK * t
  const width = n(full.width) * scale
  const height = n(full.height) * scale
  return {
    top: `${n(full.top) + dy + (n(full.height) - height) / 2}px`,
    left: `${n(full.left) + (n(full.width) - width) / 2}px`,
    width: `${width}px`,
    height: `${height}px`,
    transform: 'none',
    borderRadius: `${lerp(n(full.borderRadius), n(slotRadius), t)}px`,
  }
}

// 끈 만큼 영상이 손가락을 따라 내려오며 작아지고, 버튼과 배경은 옅어진다. 손을 떼면 일러스트 칸으로 간다(`closeFullscreen`).
function applyDrag(dy: number) {
  const el = video.value
  if (!el) return
  if (!dragBoxes) dragBoxes = { full: boxOfFixed(el), slotRadius: heroRadius(el) }
  dragDy = dy
  const t = Math.min(1, dy / DRAG_RANGE_PX)
  Object.assign(el.style, dragBox(dragBoxes.full, dragBoxes.slotRadius, dy, t))
  if (controls.value) controls.value.style.opacity = String(Math.max(0, 1 - t * 2))
  if (backdrop.value) backdrop.value.style.opacity = String(1 - t)
}

function clearDrag() {
  dragDy = 0
  dragBoxes = null
  const el = video.value
  if (el) Object.assign(el.style, { top: '', left: '', width: '', height: '', transform: '', borderRadius: '' })
  for (const other of [controls.value, backdrop.value]) if (other) other.style.opacity = ''
}

// 놓았는데 덜 내려왔으면 지금 크기에서 전체화면으로 부드럽게 돌아온다.
function snapBack() {
  const el = video.value
  const from = el ? boxOfFixed(el) : null
  const fades = [controls.value, backdrop.value].map((other) => (other ? getComputedStyle(other).opacity : '1'))
  clearDrag()
  if (reducedMotion()) return
  if (el && from) animateBox(el, from, boxOfFixed(el))
  ;[controls.value, backdrop.value].forEach((other, i) => {
    if (other && typeof other.animate === 'function') other.animate([{ opacity: fades[i] }, { opacity: 1 }], { duration: MOVE_MS, easing: MOVE_EASING })
  })
}

// 전체화면 중에는 뒤쪽 페이지가 스크롤되지 않게 모든 터치 이동을 막는다. 세로 전체화면이면 끈 만큼 화면을 내린다.
function onFullscreenTouchMove(event: TouchEvent) {
  event.preventDefault()
  const touch = event.touches?.[0]
  if (!swipeStart || !touch || event.touches.length !== 1 || fullscreenMode.value !== 'portrait' || closing.value) return
  applyDrag(Math.max(0, touch.clientY - swipeStart.y))
}

function onSwipeStart(event: TouchEvent) {
  const touch = event.touches[0]
  swipeStart = event.touches.length === 1 && touch ? { x: touch.clientX, y: touch.clientY } : null
}

function onSwipeEnd(event: TouchEvent) {
  const start = swipeStart
  const touch = event.changedTouches[0]
  swipeStart = null
  const dy = dragDy
  if (!start || !touch || fullscreenMode.value !== 'portrait' || closing.value) return clearDrag()
  const dx = Math.abs(touch.clientX - start.x)
  if (dy > SWIPE_CLOSE_PX && dy > dx * 1.5) return closeFullscreen()
  if (dy > 0) snapBack()
}

function onFullscreenKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') closeFullscreen()
}

// 뒤로가기: 우리가 쌓은 히스토리 칸이 사라졌으면 전체화면만 닫는다(목록으로는 안 나간다).
function onFullscreenPopState() {
  if (!history.state?.fullscreen) closeFullscreen(false)
}

// 시스템 동작(안드로이드 뒤로가기 제스처 등)으로 브라우저 전체화면이 풀리면 우리 전체화면도 닫는다.
function onBrowserFullscreenChange() {
  if (!document.fullscreenElement) closeFullscreen()
}

function listenWhileFullscreen(on: boolean) {
  const toggle = on ? document.addEventListener.bind(document) : document.removeEventListener.bind(document)
  toggle('keydown', onFullscreenKeydown as EventListener)
  toggle('touchmove', onFullscreenTouchMove as EventListener, on ? { passive: false } : undefined)
  toggle('touchstart', onSwipeStart as EventListener, on ? { passive: true } : undefined)
  toggle('touchend', onSwipeEnd as EventListener)
  toggle('fullscreenchange', onBrowserFullscreenChange)
  const toggleWindow = on ? window.addEventListener.bind(window) : window.removeEventListener.bind(window)
  toggleWindow('popstate', onFullscreenPopState)
  toggleWindow('resize', syncViewportSize)
}

function openFullscreen() {
  const el = video.value
  if (!el || isFullscreen.value) return
  const from = boxOfRect(el.getBoundingClientRect(), heroRadius(el))
  fullscreenMode.value = 'portrait'
  document.documentElement.classList.add('fake-fs-open')
  syncViewportSize()
  // 현재 스키장 정보(resortId)를 그대로 복사해 쌓는다: App의 뒤로가기 처리가 "같은 화면"으로 보고 가만히 둔다.
  history.pushState({ ...history.state, fullscreen: true }, '')
  listenWhileFullscreen(true)
  // 주소창까지 숨기는 진짜 전체화면은 되는 곳(iPhone Safari는 안 됨)에서만 덤으로 켠다. 실패해도 위 화면 덮기가 그대로 쓰인다.
  try {
    void document.documentElement.requestFullscreen?.()?.catch(() => {})
  } catch {
    // 지원하지 않는 브라우저
  }
  void nextTick().then(() => {
    animateBox(el, from, { ...boxOfFixed(el), borderRadius: '0px' })
    fadeIn(controls.value)
    fadeIn(backdrop.value)
  })
}

// popHistory=false: 이미 뒤로가기로 히스토리 칸이 빠진 경우.
function closeFullscreen(popHistory = true) {
  const el = video.value
  if (!isFullscreen.value || closing.value) return
  listenWhileFullscreen(false)
  if (document.fullscreenElement) void document.exitFullscreen?.()?.catch(() => {})
  if (popHistory && history.state?.fullscreen) history.back()
  const finish = () => {
    fullscreenMode.value = 'off'
    closing.value = false
    document.documentElement.classList.remove('fake-fs-open')
    document.documentElement.style.removeProperty('--fs-w')
    document.documentElement.style.removeProperty('--fs-h')
  }
  const slot = el ? slotOf(el) : null
  if (!el || !slot) return finish()
  // 영상이 돌아갈 일러스트 칸 자리로 줄어들고, 끝나면 칸 안으로 돌아온다.
  closing.value = true
  // 끌어내리다 놓은 위치(transform 포함)에서 출발해 칸으로 줄어든다.
  const from = boxOfFixed(el)
  fadeOut(backdrop.value)
  clearDrag()
  animateBox(el, from, boxOfRect(slot.getBoundingClientRect(), heroRadius(el)), finish)
}

// 컴포넌트가 사라질 때는 애니메이션 없이 바로 정리한다.
function closeFullscreenNow() {
  if (!isFullscreen.value) return
  listenWhileFullscreen(false)
  fullscreenMode.value = 'off'
  closing.value = false
  const root = document.documentElement
  root.classList.remove('fake-fs-open')
  root.style.removeProperty('--fs-w')
  root.style.removeProperty('--fs-h')
  if (document.fullscreenElement) void document.exitFullscreen?.()?.catch(() => {})
  if (history.state?.fullscreen) history.back()
}

function rotateFullscreen() {
  const el = video.value
  const bar = controls.value
  if (!el || !bar || closing.value) return
  const from = boxOfFixed(el)
  const barFrom = boxOfFixed(bar)
  fullscreenMode.value = fullscreenMode.value === 'portrait' ? 'landscape' : 'portrait'
  void nextTick().then(() => {
    animateBox(el, from, boxOfFixed(el))
    animateBox(bar, barFrom, boxOfFixed(bar))
  })
}

// 메타데이터가 오면 시청 제한 카운트다운을 시작한다.
function startLimit() {
  if (stopped) return
  clearTimer()
  started.value = true
  remaining.value = props.playLimitSec
  let watchedSec = 0
  timer = setInterval(() => {
    remaining.value -= 1
    watchedSec += 1
    if (props.continuous && props.maxTotalSec && watchedSec >= props.maxTotalSec) {
      clearTimer()
      emit('end')
      return
    }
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
  timer = setTimeout(() => emit('error'), (props.loadTimeoutSec ?? props.playLimitSec) * 1000)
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
  closeFullscreenNow()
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
      :class="{ 'is-ready': ready, fs: isFullscreen, [`fs-${fullscreenMode}`]: isFullscreen }"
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
    <button v-if="ready && !isFullscreen" class="fullscreen" type="button" aria-label="전체화면" @click="openFullscreen">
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
    <div v-if="isFullscreen" ref="backdrop" class="fs-backdrop" aria-hidden="true" />
    <!-- 전체화면 조작: 영상과 같은 상자·같은 회전을 받아, 가로로 눕혀도 버튼이 영상의 오른쪽 아래에 붙는다. -->
    <div v-if="isFullscreen && !closing" ref="controls" class="fs-controls" :class="`fs-${fullscreenMode}`">
      <!-- 일러스트 칸에서 보이던 것 그대로: 왼쪽 위 = 캠 이름, 오른쪽 위 = LIVE(또는 미리보기 남은 시간). -->
      <span class="fs-name">{{ label }}</span>
      <span v-if="started && continuous" class="fs-status live">● LIVE</span>
      <span v-else-if="started" class="fs-status">미리보기 {{ remaining }}초</span>
      <button class="fs-rotate" type="button" aria-label="화면 전환" @click="rotateFullscreen">
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M4 12a8 8 0 0 1 14-5.3M20 4v4h-4M20 12a8 8 0 0 1-14 5.3M4 20v-4h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <button class="fs-close" type="button" aria-label="전체화면 닫기" @click="closeFullscreen()">
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
        </svg>
      </button>
    </div>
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
/* 전체화면: 영상을 화면 전체에 fixed로 덮는다. 세로(portrait)는 그대로, 가로(landscape)는 세로로 든 기기에서 90° 눕힌다
   (폭=화면 높이, 높이=화면 폭). 조작 버튼 상자(.fs-controls)도 영상과 똑같이 눕혀 같은 모서리에 붙인다.
   shortcut: 조상에 transform/filter/view-transition-name이 있으면 fixed가 그 상자에 갇힌다 — 일러스트 칸은 style.css가 풀어 준다. */
.player video.fs, .fs-controls { position: fixed; top: 0; left: 0; transform-origin: center; }
.fs-backdrop { position: fixed; inset: 0; z-index: 999; background: #000; pointer-events: none; }
.player video.fs { z-index: 1000; background: #000; object-fit: contain; touch-action: none; }
.fs-controls { z-index: 1001; pointer-events: none; }
.player video.fs-portrait, .fs-controls.fs-portrait { width: 100%; height: 100%; }
@media (orientation: portrait) {
  .player video.fs-landscape, .fs-controls.fs-landscape { top: calc((var(--fs-h, 100vh) - var(--fs-w, 100vw)) / 2); left: calc((var(--fs-w, 100vw) - var(--fs-h, 100vh)) / 2); width: var(--fs-h, 100vh); height: var(--fs-w, 100vw); transform: rotate(90deg); }
}
@media (orientation: landscape) {
  .player video.fs-landscape, .fs-controls.fs-landscape { width: 100%; height: 100%; }
}
.fs-name, .fs-status { position: absolute; top: 16px; padding: 4px 12px; border-radius: 999px; background: #0009; color: #fff; font-size: 0.8rem; font-weight: 700; pointer-events: none; }
.fs-name { left: 16px; max-width: calc(100% - 140px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fs-status { right: 16px; }
.fs-status.live { color: #ff8a8e; }
.fs-controls.fs-portrait .fs-name, .fs-controls.fs-portrait .fs-status { top: calc(16px + env(safe-area-inset-top, 0px)); }
.fs-controls button { position: absolute; bottom: 16px; display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 999px; background: #000a; color: #fff; line-height: 0; cursor: pointer; pointer-events: auto; }
.fs-controls.fs-portrait button { bottom: calc(16px + env(safe-area-inset-bottom, 0px)); }
.fs-controls button:hover, .fs-controls button:focus-visible { background: #000c; }
.fs-controls svg { display: block; }
.fs-close { right: 16px; }
.fs-rotate { right: 72px; }
</style>
