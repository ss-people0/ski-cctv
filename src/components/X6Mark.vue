<script setup lang="ts">
// X6+ 통합시즌권 로고 마크(2026-11-30 사용자 요청).
// X의 오른쪽 다리가 아래로 말려 6의 몸통이 되고, 오른쪽 위에 +가 붙는 형태. 박스·글자 없이 로고만 그린다.
// 어떤 배경(흰 눈밭·어두운 나무·갈색 건물·하늘)에서도 보이도록, 같은 획을 흰색으로 더 굵게 먼저 깔고(외곽선)
// 그 위에 딥네이비로 다시 그린다. 획 굵기를 바꾸면 외곽선도 같이 따라간다(외곽선 = 획 + 9).
const letters = [
  'M -1 92 L 90 15', // X의 / 획 — 왼쪽 아래에서 오른쪽 위로
  'M 4 13 L 80 84.5', // X의 \ 획 — 아래로 내려가 6의 왼쪽 벽에 잇는다
  'M 75 70 A 24 24 0 1 0 88.86 48.25', // 6의 몸통(고리)
]
const plus = [
  'M 134 16 H 170', // + 가로획
  'M 152 0 V 32', // + 세로획
]
</script>

<template>
  <svg class="x6-mark" viewBox="-16 -12 202 126" role="img" aria-label="X6+">
    <g class="x6-halo">
      <g class="x6-letter"><path v-for="d in letters" :key="d" :d="d" /></g>
      <g class="x6-plus"><path v-for="d in plus" :key="d" :d="d" /></g>
    </g>
    <g class="x6-body">
      <g class="x6-letter"><path v-for="d in letters" :key="d" :d="d" /></g>
      <g class="x6-plus"><path v-for="d in plus" :key="d" :d="d" /></g>
    </g>
  </svg>
</template>

<style scoped>
.x6-mark { display: block; overflow: visible; }
.x6-mark path { fill: none; stroke-linecap: round; stroke-linejoin: round; }
/* 바깥쪽 흰 외곽선(획보다 4.5씩 두껍다) */
.x6-halo path { stroke: #fff; }
.x6-halo .x6-letter path { stroke-width: 28.5; }
.x6-halo .x6-plus path { stroke-width: 19.5; }
/* 안쪽 딥네이비 */
.x6-body path { stroke: #243048; }
.x6-body .x6-letter path { stroke-width: 19.5; }
.x6-body .x6-plus path { stroke-width: 10.5; }
</style>
