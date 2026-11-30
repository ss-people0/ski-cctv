<script setup lang="ts">
// X6+ 통합시즌권 로고 마크(2026-11-30 사용자 요청).
// 사용자가 보내 준 실제 X6+ 로고를 투명 배경 + 흰 스티커 테두리로 떠 둔 이미지(public/x6-mark.png, 627×327)를
// 그대로 쓴다. 박스·글자 없이 로고만, 어떤 배경에서도 흰 테두리 덕분에 보인다.
// 크기는 쓰는 쪽(.row-pass 22px / .hero-pass 34px)이 정하고, 여기서는 비율만 지킨다.
</script>

<template>
  <img class="x6-mark" :src="'x6-mark.png'" alt="X6+" decoding="async" />
</template>

<style scoped>
.x6-mark { display: block; width: auto; object-fit: contain; }
</style>
