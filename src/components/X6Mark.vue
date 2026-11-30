<script setup lang="ts">
// X6+ 통합시즌권 로고 마크(2026-11-30 사용자 요청).
// X의 오른쪽 다리가 아래로 내려가 6의 둥근 배에 잇대고, 6은 X의 상단 높이까지 올라간 기둥이
// 오른쪽으로 살짝 꺾이며 끝난다. 오른쪽 위에 +. 박스·글자 없이 로고만 그린다.
//
// 외곽선은 획을 두 겹으로 그려 만든다: 아래 `<g class="x6-halo">`가 같은 획을 흰색으로 4.5씩 더 굵게 깔아
// 테두리가 되고, 위 `<g class="x6-body">`가 딥네이비로 다시 그린다. 두 겹이 겹치는 곳(X와 6이 만나는 자리)에는
// 흰 선이 끼어들지 않고 한 덩어리로 이어진다. 흰 눈 위에서는 네이비가, 어두운 나무·건물 위에서는 흰 테두리가 살린다.
const strokes = [
  'M 0 96 L 54 32', // X의 / 획 — 왼쪽 아래에서 오른쪽 위로
  'M 4 16 L 89 88', // X의 \ 획 — 아래로 내려가 6의 배 왼쪽으로 잇는다
  'M 91 77 L 91 31 C 91 20 99 13 111 13', // 6의 기둥 — 배 왼쪽에서 X 상단 높이까지 올라가 오른쪽으로 꺾인다
  'M 91 77 a 25 25 0 1 0 50 0 a 25 25 0 1 0 -50 0', // 6의 배(고리)
]
const plus = [
  'M 150 20 H 190', // + 가로획
  'M 170 4 V 36', // + 세로획
]
</script>

<template>
  <svg class="x6-mark" viewBox="-16 -6 220 124" role="img" aria-label="X6+">
    <!-- 1겹: 흰 외곽선(획보다 4.5씩 두껍다) -->
    <g class="x6-halo">
      <path v-for="d in strokes" :key="d" class="x6-letter" :d="d" />
      <path v-for="d in plus" :key="d" class="x6-plus" :d="d" />
    </g>
    <!-- 2겹: 딥네이비 본체 -->
    <g class="x6-body">
      <path v-for="d in strokes" :key="d" class="x6-letter" :d="d" />
      <path v-for="d in plus" :key="d" class="x6-plus" :d="d" />
    </g>
  </svg>
</template>

<style scoped>
.x6-mark { display: block; overflow: visible; }
.x6-mark path { fill: none; stroke-linecap: round; stroke-linejoin: round; }
.x6-halo path { stroke: #fff; }
.x6-halo .x6-letter { stroke-width: 26.5; }
.x6-halo .x6-plus { stroke-width: 19.5; }
.x6-body path { stroke: #243048; }
.x6-body .x6-letter { stroke-width: 17.5; }
.x6-body .x6-plus { stroke-width: 10.5; }
</style>
