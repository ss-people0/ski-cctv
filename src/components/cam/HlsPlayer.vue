<script setup lang="ts">
import videojs from 'video.js'
import type Hls from 'hls.js'
import type Player from 'video.js/dist/types/player'
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef } from 'vue'
import { hlsJsMode, isSafariUa, managedMediaSourceMode, previewHlsConfig, previewVhsConfig } from './hlsConfig'

// continuous: 미리보기 시간이 끝나도 끊지 않고 다음 구간을 이어 붙인다(라이브처럼, 사용자 요청 2026-11-28).
// loadTimeoutSec: 첫 화면을 기다리는 시간(없으면 playLimitSec). 원본이 느린 하이원만 길게 준다.
// maxTotalSec: continuous여도 이만큼 보면 끊는다(켜 둔 채 잊은 화면이 중계 트래픽을 계속 먹지 않게). 없으면 안 끊는다.
const props = defineProps<{ url: string; playLimitSec: number; label: string; continuous?: boolean; maxTotalSec?: number; loadTimeoutSec?: number }>()
const emit = defineEmits<{ end: []; error: []; ready: [] }>()

// HLS(.m3u8)는 video.js(VHS)로 재생한다(2026-12-16 hls.js에서 전환 — 오크밸리 5캠 디코드 오류 해결).
// VHS는 mux.js로 세그먼트를 다시 포장해 Chrome의 MSE에 넣는다. iPhone Safari처럼 MSE가 없는 곳은
// video.js가 알아서 네이티브 HLS 재생으로 물러난다.
const HLS_TYPE = 'application/x-mpegURL'
// error가 나면 바로 죽지 않고 잠시 뒤 소스를 다시 붙여 본다. 횟수(MAX_RETRIES)나 첫 화면 한도
// (loadTimeoutSec ?? playLimitSec)를 넘겨도 첫 화면이 안 뜨면 그때 최종 error를 알린다.
const RETRY_DELAY_MS = 800
const MAX_RETRIES = 5

const video = shallowRef<HTMLVideoElement>()
// 임시 진단: 재생이 시작된 뒤 첫 조각 하나를 직접 받아 걸린 시간·속도를 로그에 남긴다(네트워크가 느린지, 재생기가 느린지 가르기 위함).
// 임시 진단: 재생기가 직접 요청한 목록·조각(.m3u8/.ts)의 시작 시각(@)과 걸린 시간(d)을 남긴다. 한 줄도 없으면 사파리 자체 재생기가 받는 중이다.
function debugResourceTimes() {
  const rows = performance.getEntriesByType('resource').filter((e) => e.startTime >= debugStart && /\.(ts|m3u8)/.test(e.name) && !e.name.includes('dbg=1'))
  const text = rows.map((e) => `${e.name.includes('.m3u8') ? 'p' : 't'}${Math.round(e.startTime - debugStart)}+${Math.round(e.duration)}`).join(' ')
  debugLog.value = [...debugLog.value.slice(-14), `R ${text || '(재생기 요청 없음: 사파리 자체 재생기)'}`]
}
// 임시 진단: 아이폰 ManagedMediaSource의 시작·중단 신호(startstreaming/endstreaming)와 버퍼 추가·삭제(bufferedchange)를 로그에 남긴다.
interface DebugMediaSource {
  addEventListener(name: string, fn: (e: Event & { addedRanges?: TimeRanges; removedRanges?: TimeRanges }) => void): void
  sourceBuffers?: DebugMediaSource & { length: number; [index: number]: DebugMediaSource }
}
function debugHookMediaSource() {
  const note = (text: string) => { debugLog.value = [...debugLog.value.slice(-14), `+${Math.round(performance.now() - debugStart)}ms ${text}`] }
  const fmt = (r?: TimeRanges) => (r ? Array.from({ length: r.length }, (_, i) => `${r.start(i).toFixed(1)}-${r.end(i).toFixed(1)}`).join(',') : '')
  const hooked = new WeakSet<object>()
  const tryHook = () => {
    const ms = (player as unknown as { tech?: (safe: boolean) => { vhs?: { playlistController_?: { mediaSource?: DebugMediaSource } } } } | undefined)?.tech?.(true)?.vhs?.playlistController_?.mediaSource
    if (!ms || hooked.has(ms)) return !!ms
    hooked.add(ms)
    for (const name of ['startstreaming', 'endstreaming', 'sourceopen', 'sourceended']) ms.addEventListener(name, () => note(`MS ${name}`))
    ms.sourceBuffers?.addEventListener('addsourcebuffer', () => {
      const list = ms.sourceBuffers!
      for (let i = 0; i < list.length; i++) {
        const sb = list[i]
        if (hooked.has(sb)) continue
        hooked.add(sb)
        sb.addEventListener('bufferedchange', (e) => note(`bc +[${fmt(e.addedRanges)}] -[${fmt(e.removedRanges)}]`))
      }
    })
    return true
  }
  const poll = setInterval(() => { if (tryHook()) clearInterval(poll) }, 20)
  setTimeout(() => clearInterval(poll), 3000)
}
async function debugFetchTest() {
  const push = (t: string) => { debugLog.value = [...debugLog.value.slice(-14), t] }
  try {
    const rel = (base: string, path: string) => new URL(path, base).toString()
    const firstUri = (txt: string) => txt.split('\n').find((l) => l && !l.startsWith('#'))!.trim()
    const master = rel(location.href, props.url) + '?dbg=1'
    const chunk = rel(master, firstUri(await (await fetch(master, { cache: 'no-store' })).text()))
    const seg = rel(chunk, firstUri(await (await fetch(chunk + (chunk.includes('?') ? '&' : '?') + 'dbg=1', { cache: 'no-store' })).text()))
    const t0 = performance.now()
    const res = await fetch(seg + (seg.includes('?') ? '&' : '?') + 'dbg=1', { cache: 'no-store' })
    const ttfb = Math.round(performance.now() - t0)
    const bytes = (await res.arrayBuffer()).byteLength
    const total = Math.round(performance.now() - t0)
    push(`FETCH ${Math.round(bytes / 1024)}KB ttfb=${ttfb}ms total=${total}ms ${Math.round((bytes * 8) / total)}kbps`)
  } catch (e) {
    push(`FETCH fail ${(e as Error).message}`)
  }
}
// 임시 진단: 주소 끝에 ?camdebug를 붙이면 영상 위에 재생 이벤트와 마운트 후 경과 시간(ms)을 띄운다. 확인이 끝나면 지울 것.
const debugOn = typeof location !== 'undefined' && /[?&]camdebug/.test(location.search)
// 아이폰(ManagedMediaSource만 있는 기기)은 사파리 자체 재생기 대신 video.js(VHS)로 재생한다. 자세한 건 hlsConfig.ts.
const mmsMode = managedMediaSourceMode()
// 웰리힐리는 사파리에서 hls.js로 재생한다. 이유는 hlsConfig.ts `hlsJsMode`.
const useHlsJs = hlsJsMode(props.url)
// 사파리(맥·아이폰)는 가끔 첫 조각이 버퍼에 제대로 남지 않아 재생이 약 10초 멈췄다 시작한다(2026-12-17 웰리힐리 실측, 원인 미확정).
// 소스를 다시 붙이면 대개 1~2초에 시작하므로, 3초 안에 재생이 안 시작되면 최대 2번 다시 붙인다.
const startWatchOn = mmsMode || isSafariUa()
const START_WATCH_MS = 3000
const MAX_START_REATTACH = 2
const debugLog = shallowRef<string[]>([])
const debugStart = performance.now()
function logDebug(name: string, el: HTMLVideoElement) {
  const ms = Math.round(performance.now() - debugStart)
  const buf = Array.from({ length: el.buffered.length }, (_, i) => `${el.buffered.start(i).toFixed(1)}-${el.buffered.end(i).toFixed(1)}`).join(',')
  const line = `+${ms}ms ${name} rs=${el.readyState} err=${el.error?.code ?? '-'} t=${el.currentTime.toFixed(1)} b=[${buf}]`
  debugLog.value = [...debugLog.value.slice(-14), line]
}
const remaining = shallowRef(props.playLimitSec)
const started = shallowRef(false)
// 첫 프레임이 들어왔는지. 그때까지는 영상을 감추고(뒤 일러스트가 보이게) 로딩 카드를 띄운다.
const ready = shallowRef(false)
let player: Player | undefined
let hls: Hls | undefined // 웰리힐리(사파리)용 hls.js 재생기. 그 밖에는 video.js `player`.
let timer: ReturnType<typeof setInterval> | undefined // 시청 제한 카운트다운
let loadTimer: ReturnType<typeof setTimeout> | undefined // 첫 화면(ready)까지 기다리는 한도
let retryTimer: ReturnType<typeof setTimeout> | undefined // error 뒤 소스를 다시 붙이기 전 기다림
let startWatch: ReturnType<typeof setTimeout> | undefined // 재생이 3초 안에 안 시작되면 소스를 다시 붙이는 감시
let startReattaches = 0
let retries = 0
// 정리(화면 꺼짐·언마운트) 뒤에 늦게 도착하는 이벤트는 무시한다.
let stopped = false
// 최종 실패를 한 번만 알리기 위한 깃발.
let failed = false

// clearTimeout과 clearInterval은 같은 id 목록을 공유하므로 둘 다 호출해도 안전하다.
function clearTimer() {
  clearTimeout(timer)
  clearInterval(timer)
  clearTimeout(loadTimer)
  clearTimeout(retryTimer)
  clearTimeout(startWatch)
  timer = undefined
  loadTimer = undefined
  retryTimer = undefined
  startWatch = undefined
}

// loadeddata: 첫 프레임이 왔다. 사파리·아이폰의 자체 재생기는 이때 readyState가 2(첫 프레임뿐)이고 실제 재생은 몇 초 뒤에야 시작한다(하이원 5~8초).
// 그동안 로딩 카드를 걷으면 멈춘 화면처럼 보이므로, 아직 재생할 수 없으면(readyState 2) canplay·playing이 올 때까지 카드를 둔다.
function onLoadedData(event: Event) {
  if ((event.target as HTMLVideoElement).readyState === 2) return
  markReady()
}

// 영상이 실제로 그려질 수 있는 순간에 로딩 화면을 걷는다. 상위(상단 플레이어)에도 알린다.
function markReady() {
  if (ready.value || stopped) return
  ready.value = true
  // 첫 화면이 왔으니 더 이상 첫 화면 한도(error)로 보지 않는다.
  clearTimeout(loadTimer)
  clearTimeout(retryTimer)
  clearTimeout(startWatch)
  loadTimer = undefined
  retryTimer = undefined
  startWatch = undefined
  retries = 0
  emit('ready')
}

// 재연결에 성공해 다시 재생이 흐르면(playing) 재시도 예산을 채워 둔다.
let countedFromPlaying = false
function onPlaying() {
  if (stopped) return
  clearTimeout(retryTimer)
  retryTimer = undefined
  retries = 0
  markReady()
  // 사파리·아이폰의 자체 HLS 재생기는 영상 정보(loadedmetadata)를 몇 초 일찍 주고, 실제 재생(playing)은 첫 조각을 다 받은 뒤에야 시작한다
  // → 정보 시점부터 세면 로딩 시간만큼 미리보기가 깎인다(실측: 15초 중 8초). 이미 세고 있었다면 재생이 시작된 순간부터 처음부터 다시 센다.
  if (!countedFromPlaying && started.value) {
    countedFromPlaying = true
    startLimit()
  }
}

// 같은 스트림을 다시 붙인다. player.reset()은 <video>를 새로 만들어 Vue가 쥔 요소가 DOM에서 떨어지므로
// 쓰지 않고, video.js 오류 상태를 지운 뒤 src만 다시 걸어 VHS가 같은 요소에 새로 붙게 한다.
function attachSource() {
  if (stopped) return
  if (hls) {
    try {
      // 치명 오류 뒤에는 같은 재생기에 소스를 다시 걸어 처음부터 받는다.
      hls.stopLoad()
      hls.loadSource(props.url)
      hls.startLoad()
      // 자동재생이 막혀도 오류로 보지 않는다(play()가 약속을 안 돌려주는 환경도 있다).
      void video.value?.play?.()?.catch?.(() => {})
    } catch {
      fail()
    }
    return
  }
  if (!player) return
  try {
    player.error(null)
    player.src({ src: props.url, type: HLS_TYPE })
    const playback = player.play()
    // 자동재생이 막혀도(error와 별개) 오류로 보지 않는다.
    void playback?.catch?.(() => {})
  } catch {
    fail()
  }
}

// 사파리에서 재생이 3초 안에 시작되지 않으면 같은 소스를 다시 붙인다(최대 MAX_START_REATTACH번). 첫 화면이 뜨면(ready) 멈춘다.
function armStartWatch() {
  if (!startWatchOn) return
  clearTimeout(startWatch)
  startWatch = setTimeout(() => {
    startWatch = undefined
    if (stopped || failed || ready.value || startReattaches >= MAX_START_REATTACH) return
    startReattaches += 1
    if (debugOn) debugLog.value = [...debugLog.value.slice(-14), `+${Math.round(performance.now() - debugStart)}ms REATTACH ${startReattaches}`]
    attachSource()
    armStartWatch()
  }, START_WATCH_MS)
}

// 최종 실패: 더 기다리지 않고 정리한 뒤 한 번만 알린다.
function fail() {
  if (stopped || failed) return
  failed = true
  stopPlayback()
  emit('error')
}

// video.js(VHS) error가 나면 잠시 뒤 소스를 다시 붙여 본다. 횟수를 넘기면 최종 실패한다.
// 첫 화면 전이든, 이미 재생 중이던 화면의 순간 오류든 바로 죽이지 않는다.
function scheduleRetry() {
  if (stopped || failed || retryTimer) return
  if (retries >= MAX_RETRIES) {
    fail()
    return
  }
  retries += 1
  retryTimer = setTimeout(() => {
    retryTimer = undefined
    attachSource()
  }, RETRY_DELAY_MS)
}

function onPlayerError() {
  if (stopped || failed) return
  scheduleRetry()
}

// 타이머와 다운로드를 멈추고 플레이어를 정리한다. 두 번 불러도 한 번만 정리한다.
function stopPlayback() {
  if (stopped) return
  stopped = true
  clearTimer()
  const current = player
  player = undefined
  try {
    hls?.destroy()
    hls = undefined
    current?.dispose()
  } catch {
    // 이미 정리된 플레이어
  }
  const el = video.value
  if (!el) return
  try {
    el.pause()
    // 네이티브 재생은 src를 비워야 남은 요청이 멈춘다.
    el.removeAttribute('src')
    el.load()
  } catch {
    // video.js가 이미 요소를 걷어 냈으면 할 일이 없다.
  }
}

// 화면을 끄거나 다른 앱·탭으로 가면(visibilitychange) 즉시 멈춘다: 안 보이는 채로 계속 받아오지 않게.
// 부모(HeroPlayer·CamCard)는 end를 받아 플레이어를 걷어 내므로 카운트다운도 함께 정리된다.
function stopWhenHidden() {
  if (!document.hidden || stopped) return
  stopPlayback()
  emit('end')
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
// (첫 화면 한도 loadTimer와 재시도 예약 retryTimer는 건드리지 않는다 — 화면(ready)이 뜨기 전까지 계속 지켜본다.)
function startLimit() {
  if (stopped) return
  clearInterval(timer)
  started.value = true
  remaining.value = props.playLimitSec
  let watchedSec = 0
  timer = setInterval(() => {
    remaining.value -= 1
    watchedSec += 1
    if (props.continuous && props.maxTotalSec && watchedSec >= props.maxTotalSec) {
      clearInterval(timer)
      emit('end')
      return
    }
    if (remaining.value <= 0) {
      if (props.continuous) {
        remaining.value = props.playLimitSec
        return
      }
      clearInterval(timer)
      emit('end')
    }
  }, 1000)
}

// video.js(VHS)로 재생한다: 크롬·엣지·안드로이드·아이폰의 웰리힐리 밖 스키장, 그리고 hls.js를 못 쓰는 기기.
function startVideoJs(el: HTMLVideoElement) {
  try {
    player = videojs(el, {
      autoplay: true,
      muted: true,
      controls: false, // 브라우저 기본 재생바 없이(우리 전체화면 버튼만)
      playsinline: true,
      preload: 'auto',
      // 우리 UX(로딩 카드·전체화면 버튼·카운트다운)만 보이게 video.js 기본 UI는 만들지 않는다.
      posterImage: false,
      titleBar: false,
      textTrackDisplay: false,
      loadingSpinner: false,
      bigPlayButton: false,
      liveTracker: false,
      controlBar: false,
      errorDisplay: false,
      textTrackSettings: false,
      resizeManager: false,
      html5: {
        vhs: previewVhsConfig(props.continuous, undefined, mmsMode),
        nativeVideoTracks: false,
        nativeAudioTracks: false,
      },
    })
    player.on('error', onPlayerError)
    // video.js 8은 <video> 태그로 만들 때 감싸는 상자에 .video-js 클래스를 자동으로 붙이지 않아 직접 붙인다
    // (우리 CSS가 이 상자를 부모 영상 판에 꽉 차게 만든다).
    player.el?.()?.classList.add('video-js')
    attachSource()
    armStartWatch()
    if (debugOn) debugHookMediaSource()
  } catch {
    fail()
  }
}

// 웰리힐리(사파리)는 hls.js로 재생한다. hls.js 코드는 이때만 내려받는다. 불러오지 못하거나 이 기기에서 못 쓰면 video.js로 물러난다.
async function startHlsJs(el: HTMLVideoElement) {
  let Lib: typeof Hls
  try {
    Lib = (await import('hls.js')).default
  } catch {
    if (!stopped) startVideoJs(el)
    return
  }
  if (stopped) return
  if (!Lib.isSupported()) {
    startVideoJs(el)
    return
  }
  try {
    hls = new Lib(previewHlsConfig(props.playLimitSec, props.continuous))
    hls.on(Lib.Events.ERROR, (_event, data) => {
      if (data.fatal) onPlayerError()
    })
    // 감싸는 상자에 .video-js를 붙여 video.js 경로와 같은 크기·위치를 쓴다.
    el.parentElement?.classList.add('video-js')
    hls.loadSource(props.url)
    hls.attachMedia(el)
    void el.play?.()?.catch?.(() => {})
  } catch {
    fail()
  }
}

onMounted(() => {
  const el = video.value!
  document.addEventListener('visibilitychange', stopWhenHidden)
  if (debugOn) {
    const w = window as unknown as { MediaSource?: unknown; ManagedMediaSource?: unknown }
    debugLog.value = [`MSE=${!!w.MediaSource} MMS=${!!w.ManagedMediaSource} mms-mode=${mmsMode} watch=${startWatchOn} hls.js=${useHlsJs} ${props.label}`]
    for (const name of ['loadedmetadata', 'loadeddata', 'canplay', 'playing', 'stalled', 'emptied', 'abort', 'error']) {
      el.addEventListener(name, () => logDebug(name, el))
    }
    el.addEventListener('playing', () => void debugFetchTest(), { once: true })
    el.addEventListener('playing', () => setTimeout(debugResourceTimes, 500), { once: true })
  }
  // 첫 화면이 오지 않으면(또는 재시도가 모두 실패하면) 이 시간 안에 최종 실패로 넘긴다.
  loadTimer = setTimeout(fail, (props.loadTimeoutSec ?? props.playLimitSec) * 1000)
  el.muted = true // 소리 없이 자동 재생(iOS·Chrome 정책)
  // iPhone Safari는 MSE 대신 ManagedMediaSource를 쓰는데, 영상 태그에 원격 재생(AirPlay) 끔 표시나 대체 <source>가 없으면
  // 열기를 포기해 로딩에서 멈춘다(2026-12-16 오크밸리 아이폰). 끔 표시로 열게 한다.
  el.disableRemotePlayback = true
  el.setAttribute('disableremoteplayback', '')
  if (useHlsJs) void startHlsJs(el)
  else startVideoJs(el)
})

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', stopWhenHidden)
  closeFullscreenNow()
  stopPlayback()
})
</script>

<template>
  <div class="player">
    <!-- data-vjs-player: video.js가 <video>를 복제·교체하지 않고 그대로 쓰게 한다. 없으면 iPhone Safari는 태그를 옮길 수 없어
         복제본으로 갈아 끼우는데, 그러면 우리가 듣던 원본 태그는 버려져 이벤트가 하나도 안 와 로딩에서 멈춘다(2026-12-16 오크밸리 아이폰). -->
    <div data-vjs-player class="vjs-box">
      <video
        ref="video"
        tabindex="0"
        :aria-label="label"
        autoplay
        muted
        playsinline
        crossorigin="anonymous"
        :class="{ 'is-ready': ready, fs: isFullscreen, [`fs-${fullscreenMode}`]: isFullscreen }"
        @loadedmetadata="startLimit"
        @loadeddata="onLoadedData"
        @canplay="markReady"
        @playing="onPlaying"
      />
    </div>
    <!-- 로딩 안내: 영상이 준비되면 즉시 사라진다. 왼쪽 위 이름·오른쪽 위 닫기/카운트다운과 겹치지 않게 가운데에만 둔다. -->
    <pre v-if="debugOn" class="cam-debug">{{ debugLog.join('\n') }}</pre>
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
/* video.js가 <video>를 감싸는 상자(.video-js)를 만들어 넣으므로, 부모(상단 영상 판·카드 .screen)를 꽉 채우게 한다.
   .player가 display: contents라 가장 가까운 위치 기준 조상(둘 다 position이 있다)을 따라간다. */
.player :deep(.video-js) { position: absolute; inset: 0; width: 100%; height: 100%; background: transparent; }
/* 첫 프레임 전에는 영상을 투명하게: 검은 판 대신 뒤 스키장 일러스트가 그대로 보인다. */
/* 완전 투명(0)이면 iPhone Safari가 '안 보이는 영상'으로 보고 자동재생을 막아 로딩에서 멈출 수 있어 0.01로 둔다(2026-12-16). */
.player video { opacity: 0.01; pointer-events: none; transition: opacity 0.25s ease; }
.player video.is-ready { opacity: 1; pointer-events: auto; }
.loading { position: absolute; inset: 0; z-index: 2; display: grid; place-items: center; padding: 12px; pointer-events: none; }
.loading-card { display: flex; box-sizing: border-box; max-width: 100%; align-items: center; gap: 11px; padding: 12px 16px 13px; border: 1px solid rgba(255, 255, 255, 0.16); border-radius: 16px; background: rgba(24, 26, 51, 0.88); box-shadow: 0 12px 30px rgba(10, 12, 30, 0.35); color: #fff; }
.spinner { flex: none; width: 26px; height: 26px; border: 3px solid rgba(255, 255, 255, 0.24); border-top-color: #c9b8ff; border-radius: 50%; animation: spin 0.9s linear infinite; }
.loading-text { display: flex; min-width: 0; flex-direction: column; gap: 2px; }
.loading-text strong { font-size: 0.92rem; font-weight: 800; letter-spacing: -0.01em; }
.loading-text span { color: rgba(255, 255, 255, 0.72); font-size: 0.76rem; font-weight: 600; }
.cam-debug { position: absolute; left: 0; right: 0; top: 0; z-index: 9; margin: 0; padding: 4px 6px; overflow: hidden; background: #000c; color: #7f7; font: 10px/1.3 monospace; white-space: pre-wrap; pointer-events: none; }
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
