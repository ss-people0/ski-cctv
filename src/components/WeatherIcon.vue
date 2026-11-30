<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { FALLBACK_ICON, iconFor, iconLabelFor, iconUrl } from '../data/weatherIcons'

// 39종 전용 날씨 아이콘 한 장. 코드만 주면 낮/밤까지 알아서 고른다.
// 크기는 부르는 쪽에서 px로 정하고, 그림은 비율 그대로(object-fit: contain) 줄이기만 한다.
const props = withDefaults(
  defineProps<{
    code: number | null | undefined
    isDay?: boolean
    size?: number
    label?: string | null // 화면 낭독용 이름. 인접한 글자가 이미 이름을 말하면 빈 문자열로 숨긴다
  }>(),
  { isDay: true, size: 24, label: null },
)

const failed = ref(false)
// 다른 코드로 바뀌면 다시 시도한다. 같은 파일이 또 실패하면 fallback 그림에서 멈춘다(무한 재호출 없음).
watch(
  () => [props.code, props.isDay],
  () => {
    failed.value = false
  },
)

const file = computed(() => (failed.value ? FALLBACK_ICON : iconFor(props.code, props.isDay)))
const src = computed(() => iconUrl(file.value))
const alt = computed(() => (props.label === null ? iconLabelFor(props.code, props.isDay) : props.label))

function onError() {
  if (!failed.value) failed.value = true
}
</script>

<template>
  <img class="weather-icon" :src="src" :width="size" :height="size" :alt="alt" decoding="async" @error="onError" />
</template>

<style scoped>
/* 배경·테두리·그림자·필터 없이 그림만. 자리(칸)가 흔들리지 않게 width/height를 늘 갖는다. */
.weather-icon {
  display: block;
  flex: none;
  object-fit: contain;
}
</style>
