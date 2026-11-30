<script setup lang="ts">
import { computed } from 'vue'
import { alertText, alertTitle, topLevel, type AlertLevel, type WeatherAlert } from '../data/alerts'

// 상세 일러스트 맨 위에 붙는 얇은 특보 띠. 글이 길어도 오른쪽에서 왼쪽으로 흘러 끝까지 읽힌다.
// 움직임을 줄인 기기(prefers-reduced-motion)에서는 흐르지 않고 줄바꿈으로 전부 보여 준다.
// 경보는 빨강, 주의보는 노랑, 예비특보(아직 발효 전 예고)는 초록.
// 여러 특보가 동시에 발효 중이면 가장 심한 것이 라벨에 오고, 흐르는 글에는 전부 이어서 나온다.
// flow: 절대 위치가 아니라 위에서 아래로 쌓이는 한 줄(두 건 이상일 때 펼친 드롭다운 안의 줄).
// summary: 접힌 드롭다운 머리글. 설명 글 없이 "대설경보 외 2건 ▾"만 보이고, 누르면 toggle을 보낸다.
// tone: 이 줄의 색을 정해 준 단계로 고정한다(접힌 드롭다운 머리글이 가장 센 단계 한 색). 주면 라벨의 어두운 색 블록을 없앤다.
const props = defineProps<{ alerts: WeatherAlert[]; flow?: boolean; summary?: boolean; tone?: AlertLevel }>()
const emit = defineEmits<{ toggle: [] }>()
const activate = () => {
  if (props.summary) emit('toggle')
}

const level = computed(() => props.tone ?? topLevel(props.alerts))
const text = computed(() => props.alerts.map(alertText).join('   ┃   '))
const title = computed(() => `${alertTitle(props.alerts[0])}${props.alerts.length > 1 ? ` 외 ${props.alerts.length - 1}건` : ''}`)
// 글이 길수록 천천히(글자당 약 0.22초, 최소 12초) — 읽을 시간이 같게.
const speed = computed(() => `${Math.max(12, Math.round(text.value.length * 0.22))}s`)
</script>

<template>
  <div
    class="alert-bar"
    :class="[level, { flow, summary, unified: !!tone }]"
    :role="summary ? 'button' : 'status'"
    :tabindex="summary ? 0 : undefined"
    :aria-expanded="summary ? false : undefined"
    :aria-label="summary ? `${title} — 눌러서 전체 보기` : `${title}: ${text}`"
    @click="activate"
    @keydown.enter.prevent="activate"
    @keydown.space.prevent="activate"
  >
    <span class="alert-tag" aria-hidden="true"><span class="alert-icon">⚠️</span>{{ title }}</span>
    <span v-if="summary" class="alert-chevron" aria-hidden="true">▾</span>
    <span v-else class="alert-view" aria-hidden="true">
      <span class="alert-track" :style="{ animationDuration: speed }">
        <span class="alert-copy">{{ text }}</span>
        <span class="alert-copy">{{ text }}</span>
      </span>
    </span>
  </div>
</template>

<style scoped>
.alert-bar { position: absolute; top: 0; right: 0; left: 0; z-index: 4; display: flex; align-items: stretch; height: var(--alert-bar-h); font-size: 0.78rem; font-weight: 800; letter-spacing: -0.01em; pointer-events: none; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.22); }
.alert-bar.warning { background: #cf3b40; color: #fff; }
.alert-bar.watch { background: #f5b82e; color: #3b2a00; }
.alert-bar.preliminary { background: #1f8353; color: #fff; }

/* 드롭다운 안에서 위에서 아래로 쌓이는 줄(절대 위치 아님). 그림자는 드롭다운이 대신 낸다. 일러스트 카드의 둥근 모서리는 카드가 깎는다 */
.alert-bar.flow { position: relative; box-shadow: none; }

/* 왼쪽 고정 라벨: 흐르는 글과 따로 두어 무슨 특보인지는 항상 보인다 */
.alert-tag { position: relative; z-index: 1; display: flex; flex: none; align-items: center; justify-content: center; gap: 4px; padding: 0 10px 0 12px; white-space: nowrap; }
.warning .alert-tag { background: #a82a2f; }
.watch .alert-tag { background: #dc9b0d; }
.preliminary .alert-tag { background: #17663f; }
.alert-icon { display: inline-block; animation: alert-pulse 1s ease-in-out infinite; }
@keyframes alert-pulse { 50% { transform: scale(1.25); opacity: 0.55; } }

/* 한 색 통일(tone): 라벨 배경을 줄 색과 같게 둔다.
   줄이 바뀔 때 투명하게 시작하는 효과는 쓰지 않는다 — 그 순간 아래 일러스트(연한 하늘색)가 비쳐 흰 화면처럼 번쩍인다. */
.alert-bar.unified .alert-tag { background: transparent; box-shadow: inset -1px 0 0 color-mix(in srgb, currentColor 35%, transparent); }

/* 접힌 머리글: 누를 수 있다(다른 띠는 일러스트 위라 클릭을 통과시킨다). 글은 줄 전체의 가운데, ▾는 오른쪽 끝 */
.alert-bar.summary { pointer-events: auto; cursor: pointer; }
.alert-bar.summary .alert-tag { flex: 1; box-shadow: none; padding: 0 36px; }
.alert-chevron { position: absolute; top: 0; right: 0; bottom: 0; display: flex; align-items: center; padding: 0 14px; font-size: 1rem; }
.alert-view { flex: 1; min-width: 0; overflow: hidden; display: flex; align-items: center; }
.alert-track { display: flex; flex: none; animation: alert-scroll linear infinite; will-change: transform; }
.alert-copy { flex: none; padding-right: 3rem; white-space: nowrap; }
@keyframes alert-scroll { to { transform: translateX(-50%); } } /* 같은 글 두 벌 → 반만 밀면 끊김 없이 이어진다 */

@media (prefers-reduced-motion: reduce) {
  .alert-bar { height: auto; min-height: var(--alert-bar-h); }
  .alert-view { padding: 4px 10px 4px 0; }
  .alert-track { animation: none; flex-direction: column; }
  .alert-copy { padding-right: 0; white-space: normal; }
  .alert-copy + .alert-copy { display: none; }
  .alert-icon { animation: none; }
}
</style>
