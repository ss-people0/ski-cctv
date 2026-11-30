<script setup lang="ts">
// X6+ 통합시즌권 로고 마크(2026-11-30 사용자 요청).
// 사용자가 보내 준 공식 X6+ 로고에 흰 스티커 테두리와 검은색 외곽 그림자를 입힌 이미지
// (public/x6-mark.png, 372×318 RGBA)를 그대로 쓴다. 박스·글자 없이 로고만 두고, 시인성은 이미지 자체의
// 테두리·그림자가 맡는다(쓰는 쪽에서 CSS drop-shadow를 걸지 않는다).
// 거의 정사각형이라 크기는 쓰는 쪽(.row-pass 28px / .hero-pass 42px)이 정하고, 여기서는 비율만 지킨다.
</script>

<template>
  <img class="x6-mark" :src="'x6-mark.png'" alt="X6+" decoding="async" />
</template>

<style scoped>
.x6-mark { display: block; width: auto; object-fit: contain; }
</style>
