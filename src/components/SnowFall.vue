<script setup lang="ts">
// 눈 오는 스키장 상세 배경: 화면 전체에 눈송이가 천천히 내린다(클릭은 통과).
// 주간엔 흰 눈이 안 보이므로 회색 그림자를 깔고, 야간엔 은은한 흰 빛으로 그린다.
import { onBeforeUnmount, onMounted, ref } from 'vue'

const canvas = ref<HTMLCanvasElement | null>(null)

interface Flake { x: number; y: number; r: number; vy: number; phase: number; sway: number }

const MIN_FLAKES = 45
const MAX_FLAKES = 110
const AREA_PER_FLAKE = 12000 // px² — 화면이 클수록 눈이 많아진다

let raf = 0
let flakes: Flake[] = []
let width = 0
let height = 0
let lastTime = 0

const makeFlake = (spread: boolean): Flake => ({
  x: Math.random() * width,
  y: spread ? Math.random() * height : -8,
  r: 1.4 + Math.random() * 2.6,
  vy: 22 + Math.random() * 38, // px/초
  phase: Math.random() * Math.PI * 2,
  sway: 8 + Math.random() * 16,
})

function resize() {
  const el = canvas.value
  if (!el) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  width = window.innerWidth
  height = window.innerHeight
  el.width = Math.round(width * dpr)
  el.height = Math.round(height * dpr)
  el.getContext('2d')?.setTransform(dpr, 0, 0, dpr, 0, 0)
  const count = Math.min(MAX_FLAKES, Math.max(MIN_FLAKES, Math.round((width * height) / AREA_PER_FLAKE)))
  flakes = Array.from({ length: count }, () => makeFlake(true))
}

function draw(time: number, step: boolean) {
  const ctx = canvas.value?.getContext('2d')
  if (!ctx) return
  const dt = Math.min((time - lastTime) / 1000, 0.05)
  lastTime = time
  const night = document.documentElement.dataset.theme === 'dark'
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = night ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.98)'
  ctx.shadowColor = night ? 'rgba(255,255,255,0.15)' : 'rgba(70,76,92,0.95)' // 주간엔 회색 그림자로 흰 눈을 띄운다
  ctx.shadowBlur = night ? 3 : 3.5
  flakes = flakes.map((flake) => {
    const moved = step ? { ...flake, y: flake.y + flake.vy * dt, phase: flake.phase + dt * 1.2 } : flake
    return moved.y > height + 8 ? makeFlake(false) : moved
  })
  for (const flake of flakes) {
    const x = flake.x + Math.sin(flake.phase) * flake.sway
    ctx.beginPath()
    ctx.arc(x, flake.y, flake.r, 0, Math.PI * 2)
    ctx.fill()
  }
}

function loop(time: number) {
  draw(time, true)
  raf = requestAnimationFrame(loop)
}

function onVisibility() {
  cancelAnimationFrame(raf)
  if (!document.hidden) {
    lastTime = performance.now()
    raf = requestAnimationFrame(loop)
  }
}

onMounted(() => {
  resize()
  window.addEventListener('resize', resize)
  document.addEventListener('visibilitychange', onVisibility)
  // 움직임을 줄여 달라는 기기 설정이면 멈춘 눈만 한 장 그린다.
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) draw(performance.now(), false)
  else onVisibility()
})
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  window.removeEventListener('resize', resize)
  document.removeEventListener('visibilitychange', onVisibility)
})
</script>

<template>
  <canvas ref="canvas" class="snowfall" aria-hidden="true"></canvas>
</template>

<style scoped>
/* 영상(25)·상단 바·특보 아래, 카드 위. 클릭은 전부 통과시킨다. */
.snowfall { position: fixed; inset: 0; z-index: 8; width: 100vw; height: 100vh; pointer-events: none; }
</style>
