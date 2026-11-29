<script setup lang="ts">
import { computed } from 'vue'
import { alertText, alertTitle, topLevel, type WeatherAlert } from '../data/alerts'

// 상세 일러스트 맨 위에 붙는 얇은 특보 띠. 글이 길어도 오른쪽에서 왼쪽으로 흘러 끝까지 읽힌다.
// 움직임을 줄인 기기(prefers-reduced-motion)에서는 흐르지 않고 줄바꿈으로 전부 보여 준다.
// 경보는 빨강, 주의보는 노랑, 예비특보(아직 발효 전 예고)는 초록.
// 여러 특보가 동시에 발효 중이면 가장 심한 것이 라벨에 오고, 흐르는 글에는 전부 이어서 나온다.
const props = defineProps<{ alerts: WeatherAlert[] }>()

const level = computed(() => topLevel(props.alerts))
const text = computed(() => props.alerts.map(alertText).join('   ┃   '))
const title = computed(() => `${alertTitle(props.alerts[0])}${props.alerts.length > 1 ? ` 외 ${props.alerts.length - 1}건` : ''}`)
// 글이 길수록 천천히(글자당 약 0.22초, 최소 12초) — 읽을 시간이 같게.
const speed = computed(() => `${Math.max(12, Math.round(text.value.length * 0.22))}s`)
</script>

<template>
  <div class="alert-bar" :class="level" role="status" :aria-label="`${title}: ${text}`">
    <span class="alert-tag" aria-hidden="true"><span class="alert-icon">⚠️</span>{{ title }}</span>
    <span class="alert-view" aria-hidden="true">
      <span class="alert-track" :style="{ animationDuration: speed }">
        <span class="alert-copy">{{ text }}</span>
        <span class="alert-copy">{{ text }}</span>
      </span>
    </span>
  </div>
</template>

<style scoped>
.alert-bar { position: absolute; top: 0; right: 0; left: 0; z-index: 4; display: flex; align-items: stretch; height: 30px; font-size: 0.78rem; font-weight: 800; letter-spacing: -0.01em; pointer-events: none; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.22); }
.alert-bar.warning { background: #cf3b40; color: #fff; }
.alert-bar.watch { background: #f5b82e; color: #3b2a00; }
.alert-bar.preliminary { background: #1f8353; color: #fff; }

/* 왼쪽 고정 라벨: 흐르는 글과 따로 두어 무슨 특보인지는 항상 보인다 */
.alert-tag { position: relative; z-index: 1; display: flex; flex: none; align-items: center; gap: 4px; padding: 0 10px 0 12px; white-space: nowrap; }
.warning .alert-tag { background: #a82a2f; }
.watch .alert-tag { background: #dc9b0d; }
.preliminary .alert-tag { background: #17663f; }
.alert-icon { display: inline-block; animation: alert-pulse 1s ease-in-out infinite; }
@keyframes alert-pulse { 50% { transform: scale(1.25); opacity: 0.55; } }

.alert-view { flex: 1; min-width: 0; overflow: hidden; display: flex; align-items: center; }
.alert-track { display: flex; flex: none; animation: alert-scroll linear infinite; will-change: transform; }
.alert-copy { flex: none; padding-right: 3rem; white-space: nowrap; }
@keyframes alert-scroll { to { transform: translateX(-50%); } } /* 같은 글 두 벌 → 반만 밀면 끊김 없이 이어진다 */

@media (prefers-reduced-motion: reduce) {
  .alert-bar { height: auto; min-height: 30px; }
  .alert-view { padding: 4px 10px 4px 0; }
  .alert-track { animation: none; flex-direction: column; }
  .alert-copy { padding-right: 0; white-space: normal; }
  .alert-copy + .alert-copy { display: none; }
  .alert-icon { animation: none; }
}
</style>
