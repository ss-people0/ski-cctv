<script setup lang="ts">
import { computed, onMounted, shallowRef } from 'vue'
import WeatherIcon from './WeatherIcon.vue'
import { describeWeather } from '../data/weather'
import {
  getForecast,
  hourAt,
  isFresh,
  nextHours,
  readCache,
  weekdayOf,
  weekDays,
  windDirText,
  todayKstDate,
  type Forecast,
} from '../data/forecast'

// 상세 화면 주간 날씨: 접힌 7일 바 → 누르면 오늘 상세·시간대별·일주일 상세.
// 데이터는 App이 상단 날씨 칩에 쓰는 것과 같은 getForecast 한 번(캐시·중복요청 공유)에서 온다.
const props = defineProps<{ resortId: string; name: string; lat: number; lon: number }>()

const open = shallowRef(false) // 들어올 때마다 접힌 상태
const forecast = shallowRef<Forecast | null>(null)
const status = shallowRef<'loading' | 'ready' | 'error'>('loading')

async function load(force = false) {
  status.value = 'loading'
  const cached = readCache(props.resortId)
  if (cached) forecast.value = cached // 네트워크가 느려도 캐시를 먼저 보여 준다
  const fresh = await getForecast(props.resortId, props.lat, props.lon, force)
  if (fresh) forecast.value = fresh
  status.value = fresh ? 'ready' : 'error'
}
onMounted(() => load())

const stale = computed(() => !!forecast.value && (status.value === 'error' || !isFresh(forecast.value)))
const days = computed(() => (forecast.value ? weekDays(forecast.value) : []))
const today = computed(() => days.value.find((d) => d.date === todayKstDate()) ?? null)
const hours = computed(() => (forecast.value ? nextHours(forecast.value) : []))
const nowHour = computed(() => (forecast.value ? hourAt(forecast.value) : null))
const cur = computed(() => forecast.value?.current ?? null)
const curWeather = computed(() => (cur.value ? describeWeather(cur.value.code, cur.value.isDay) : null))

// 7일 전체 기준의 공통 눈금(미니 온도 그래프)
const scale = computed(() => {
  const mins = days.value.map((d) => d.min).filter((v): v is number => v !== null)
  const maxs = days.value.map((d) => d.max).filter((v): v is number => v !== null)
  return mins.length && maxs.length ? { lo: Math.min(...mins), hi: Math.max(...maxs) } : null
})
function barStyle(min: number | null, max: number | null) {
  if (!scale.value || min === null || max === null) return null
  const range = Math.max(scale.value.hi - scale.value.lo, 1)
  const left = ((min - scale.value.lo) / range) * 100
  const width = Math.max(((max - min) / range) * 100, 8)
  return { left: `${Math.min(left, 100 - width)}%`, width: `${width}%` }
}

// 값이 없으면 지어내지 않고 '–'
const deg = (n: number | null | undefined) => (n == null ? '–' : `${Math.round(n)}°`)
const pct = (n: number | null | undefined) => (n == null ? '–' : `${Math.round(n)}%`)
const ms = (n: number | null | undefined) => (n == null ? '–' : `${n.toFixed(1)}m/s`)
const cm = (n: number | null | undefined) => (n == null ? '–' : `${n.toFixed(1)}cm`)
const visibility = (m: number | null | undefined) => (m == null ? '–' : m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${Math.round(m)}m`)
const clock = (iso: string | null | undefined) => (iso ? iso.slice(11, 16) : '–')
const dayLabel = (date: string, i: number) => (i === 0 ? '오늘' : weekdayOf(date))
const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`
const fetchedText = computed(() => {
  if (!forecast.value) return ''
  const t = new Date(forecast.value.fetchedAt + 9 * 3600_000).toISOString() // KST로 표시
  return `${Number(t.slice(5, 7))}월 ${Number(t.slice(8, 10))}일 ${t.slice(11, 16)}`
})
const placeText = computed(() => `${props.name} 대표 위치(${props.lat.toFixed(2)}°N, ${props.lon.toFixed(2)}°E)`)
const ariaSummary = computed(() =>
  days.value
    .map((d, i) => `${dayLabel(d.date, i)} ${d.code === null ? '' : describeWeather(d.code, true).label} 최고 ${deg(d.max)}`)
    .join(', '),
)
</script>

<template>
  <section class="wx" :class="{ open }" aria-label="주간 날씨">
    <!-- 불러오는 중(캐시 없음): 접힌 바와 같은 높이의 스켈레톤이라 화면이 밀리지 않는다 -->
    <div v-if="!forecast && status === 'loading'" class="wx-bar" aria-busy="true">
      <span class="wx-title">주간 날씨</span>
      <span class="sk-row"><i v-for="n in 7" :key="n" /></span>
    </div>

    <div v-else-if="!forecast" class="wx-bar" role="alert">
      <span class="wx-title">주간 날씨</span>
      <span class="err-row">
        <span>날씨 정보를 불러올 수 없습니다</span>
        <button type="button" class="retry" @click="load(true)">다시 시도</button>
      </span>
    </div>

    <template v-else>
      <button
        type="button"
        class="wx-bar wx-toggle"
        :aria-expanded="open"
        aria-controls="wx-panel"
        :aria-label="`주간 날씨, ${open ? '접기' : '펼치기'}. ${ariaSummary}`"
        @click="open = !open"
      >
        <span class="wx-head">
          <span class="wx-title">주간 날씨</span>
          <svg class="chev" :class="{ up: open }" viewBox="0 0 12 8" width="12" height="8" aria-hidden="true">
            <path d="M1 1.5 6 6.5 11 1.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </span>
        <span class="wx-days">
          <span v-for="(d, i) in days" :key="d.date" class="wx-day" :class="{ today: i === 0 }">
            <span class="d-name">{{ dayLabel(d.date, i) }}</span>
            <WeatherIcon class="d-icon" :code="d.code" :size="24" label="" />
            <span class="d-temp">{{ deg(d.max) }}</span>
          </span>
        </span>
      </button>

      <div class="wx-wrap" :class="{ open }">
        <div id="wx-panel" class="wx-panel" :inert="!open">
          <p v-if="stale" class="wx-stale" role="status">
            ⚠️ 최신 정보가 아니에요 · 마지막 조회 {{ fetchedText }}
            <button type="button" class="retry" @click="load(true)">다시 시도</button>
          </p>

          <!-- 오늘 상세 -->
          <div v-if="cur" class="now">
            <div class="now-main">
              <WeatherIcon class="now-icon" :code="cur.code" :is-day="cur.isDay" :size="36" />
              <div>
                <p class="now-temp">{{ deg(cur.temp) }}</p>
                <p class="now-label">{{ curWeather?.label ?? '정보 없음' }}</p>
              </div>
              <p class="now-range">
                <span class="hi">최고 {{ deg(today?.max) }}</span>
                <span class="lo">최저 {{ deg(today?.min) }}</span>
              </p>
            </div>

            <ul class="key-stats">
              <li><span>체감온도</span><b>{{ deg(cur.feels) }}</b></li>
              <li class="snow"><span>오늘 예상 강설</span><b>{{ cm(today?.snow) }}</b></li>
              <li><span>풍속</span><b>{{ ms(cur.wind) }}</b></li>
              <li><span>최대 돌풍</span><b>{{ ms(today?.gust) }}</b></li>
            </ul>

            <dl class="stats">
              <div><dt>강수확률</dt><dd>{{ pct(today?.pop) }}</dd></div>
              <div><dt>습도</dt><dd>{{ pct(cur.humidity) }}</dd></div>
              <div><dt>풍향</dt><dd>{{ windDirText(cur.windDir) ?? '–' }}</dd></div>
              <div><dt>현재 강설</dt><dd class="snow-t">{{ cm(cur.snowfall) }}/h</dd></div>
              <div><dt>지면 적설(모델)</dt><dd class="snow-t">{{ cm(nowHour?.snowDepthCm) }}</dd></div>
              <div><dt>가시거리</dt><dd>{{ visibility(nowHour?.visibilityM) }}</dd></div>
              <div><dt>일출</dt><dd>{{ clock(today?.sunrise) }}</dd></div>
              <div><dt>일몰</dt><dd>{{ clock(today?.sunset) }}</dd></div>
            </dl>
          </div>

          <!-- 시간대별(현재 이후 24시간, 가로 스와이프) -->
          <h4 class="sub">시간대별 예보</h4>
          <ul class="hours" aria-label="시간대별 예보, 좌우로 넘겨 보세요">
            <li v-for="(h, i) in hours" :key="h.time" class="hour" :class="{ first: i === 0, newday: h.dayLabel }">
              <span class="h-time">{{ h.dayLabel ?? (i === 0 ? '지금' : `${Number(h.time.slice(11, 13))}시`) }}</span>
              <span v-if="h.dayLabel" class="h-sub">{{ Number(h.time.slice(11, 13)) }}시</span>
              <WeatherIcon class="h-icon" :code="h.code" :is-day="h.isDay" :size="26" />
              <span class="h-temp">{{ deg(h.temp) }}</span>
              <span class="h-pop">{{ pct(h.pop) }}</span>
              <span class="h-snow">{{ h.snow ? `${h.snow.toFixed(1)}cm` : '–' }}</span>
              <span class="h-wind">{{ h.wind == null ? '–' : h.wind.toFixed(1) }}<small>m/s</small></span>
            </li>
          </ul>
          <p class="legend-h">위에서부터 기온 · 강수확률 · 강설량 · 풍속</p>

          <!-- 일주일 상세 -->
          <h4 class="sub">일주일 예보</h4>
          <ul class="week">
            <li v-for="(d, i) in days" :key="d.date" class="wk" :class="{ today: i === 0 }">
              <div class="wk-main">
                <span class="wk-day">{{ dayLabel(d.date, i) }}<small>{{ md(d.date) }}</small></span>
                <WeatherIcon class="wk-icon" :code="d.code" :size="24" />
                <span class="wk-lo">{{ deg(d.min) }}</span>
                <span class="track" aria-hidden="true"><i v-if="barStyle(d.min, d.max)" :style="barStyle(d.min, d.max)!" /></span>
                <span class="wk-hi">{{ deg(d.max) }}</span>
              </div>
              <p class="wk-meta">
                <span>💧 {{ pct(d.pop) }}</span>
                <span class="snow-t"><i class="emo-snow">❄️</i> {{ cm(d.snow) }}</span>
                <span><i class="emo-gray">💨</i> {{ ms(d.wind) }} <small>(돌풍 {{ ms(d.gust) }})</small></span>
              </p>
            </li>
          </ul>

          <p class="credit-w">
            예보 기준 위치: {{ placeText }}<br />
            마지막 조회: {{ fetchedText }}<br />
            기상정보 제공:
            <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> (CC BY 4.0)<br />
            기상모델 기반 예보이며 실제 슬로프 기상상황과 다를 수 있어요. 강설량·적설은 모델 예상값이에요(인공제설·현장 적설 아님).
          </p>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.wx { margin-top: 12px; min-width: 0; border: 1px solid var(--line); border-radius: 18px; background: var(--surface); box-shadow: 0 6px 18px rgba(0, 0, 0, 0.06); overflow: hidden; }
.wx-bar { display: block; width: 100%; min-height: 82px; padding: 8px 10px; border: 0; background: none; color: inherit; font: inherit; text-align: left; }
.wx-toggle { cursor: pointer; -webkit-tap-highlight-color: transparent; }
.wx-toggle:focus-visible { outline: 2px solid var(--blue); outline-offset: -2px; border-radius: 18px; }
.wx-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 2px; padding: 0 2px; }
.wx-title { font-size: 0.78rem; font-weight: 800; letter-spacing: -0.02em; }
.chev { color: var(--muted); transition: transform 0.25s ease; }
.chev.up { transform: rotate(180deg); }

.wx-days { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 2px; text-align: center; }
.wx-day { display: flex; flex-direction: column; align-items: center; gap: 0; min-width: 0; padding: 2px 0; border-radius: 10px; }
.wx-day.today { background: #075056; }
.d-name { color: var(--muted); font-size: 0.7rem; font-weight: 700; }
.today .d-name { color: var(--blue-dark); font-weight: 800; }
/* 주간: 오늘·오늘 예상 강설·지금 칸은 포인트 청록 바탕에 흰 글자 */
.wx-day.today *, .hour.first * { color: #fff; }
.d-icon { margin: 1px 0; }
.d-temp { font-size: 0.8rem; font-weight: 800; }

/* 접힘/펼침: 높이를 grid 행으로 부드럽게(아래 카드를 자연스럽게 밀어낸다) */
.wx-wrap { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 0.25s ease; }
.wx-wrap.open { grid-template-rows: 1fr; }
.wx-panel { min-height: 0; overflow: hidden; padding: 0 14px; visibility: hidden; transition: visibility 0.25s; }
.wx-wrap.open .wx-panel { visibility: visible; padding-bottom: 14px; }

/* 스켈레톤·오류: 접힌 바와 같은 높이 */
.sk-row { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; margin-top: 6px; }
.sk-row i { height: 42px; border-radius: 10px; background: linear-gradient(90deg, #f0f0f1, #e8e8ea, #f0f0f1); background-size: 200% 100%; animation: sk 1.2s linear infinite; }
@keyframes sk { to { background-position: -200% 0; } }
.err-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 12px; color: var(--muted); font-size: 0.85rem; font-weight: 600; }
.retry { padding: 4px 10px; border: 1px solid var(--line); border-radius: 999px; background: var(--ice-light); color: var(--blue-dark); font: inherit; font-size: 0.8rem; font-weight: 800; cursor: pointer; }
.wx-stale { margin: 0 0 10px; padding: 6px 10px; border-radius: 10px; background: #fff3dc; color: #8a5a16; font-size: 0.78rem; font-weight: 700; }
.wx-stale .retry { margin-left: 6px; }

/* 오늘 상세 */
.now { padding-top: 10px; border-top: 1px solid var(--line); }
.now-main { display: flex; align-items: center; gap: 10px; }
.now-icon { margin-right: 2px; }
.now-temp { margin: 0; font-size: 2rem; font-weight: 800; letter-spacing: -0.03em; line-height: 1.05; }
.now-label { margin: 0; color: var(--muted); font-size: 0.85rem; font-weight: 700; }
.now-range { display: flex; flex-direction: column; margin: 0 0 0 auto; text-align: right; font-size: 0.85rem; font-weight: 800; }
.now-range .hi { color: #c8743a; }
.now-range .lo { color: #6b6b70; }
.key-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; margin: 12px 0 8px; padding: 0; list-style: none; }
.key-stats li { display: flex; flex-direction: column; gap: 2px; padding: 8px 2px; border-radius: 12px; background: var(--ice-light); text-align: center; }
.key-stats span { color: var(--muted); font-size: 0.68rem; font-weight: 700; word-break: keep-all; }
.key-stats b { font-size: 1rem; font-weight: 800; letter-spacing: -0.02em; }
.key-stats .snow { background: #075056; }
.key-stats .snow b, .key-stats .snow span { color: #fff; }
.stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px 6px; margin: 0; }
.stats div { min-width: 0; text-align: center; }
.stats dt { color: var(--muted); font-size: 0.68rem; font-weight: 700; word-break: keep-all; }
.stats dd { margin: 0; font-size: 0.85rem; font-weight: 700; }
.emo-snow, .emo-gray { font-style: normal; }
.emo-gray { filter: grayscale(1); }
.emo-snow { filter: grayscale(1) brightness(3) drop-shadow(0 0 0.6px #6b6b70) drop-shadow(0 0 0.6px #6b6b70); }
.snow-t { color: #48484c; }

.sub { margin: 16px 0 6px; font-size: 0.8rem; font-weight: 800; }

/* 시간대별: 가로 스와이프, 스크롤바 숨김 */
.hours { display: flex; gap: 6px; margin: 0 -14px; padding: 2px 14px 4px; list-style: none; overflow-x: auto; scroll-snap-type: x proximity; scroll-padding: 0 14px; /* 스냅이 첫 칸을 가장자리로 끌어당겨 왼쪽 여백이 사라지던 것을 막는다 */ -webkit-overflow-scrolling: touch; scrollbar-width: none; overscroll-behavior-x: contain; }
.hours::-webkit-scrollbar { display: none; }
.hour { flex: 0 0 auto; display: flex; flex-direction: column; align-items: center; gap: 2px; width: 52px; padding: 8px 0; border-radius: 12px; background: var(--ice-light); scroll-snap-align: start; font-size: 0.78rem; }
.hour.first { background: #075056; }
.hour.newday { background: #f9f9fa; }
.h-time { font-size: 0.74rem; font-weight: 800; white-space: nowrap; }
.h-sub { margin-top: -2px; color: var(--muted); font-size: 0.66rem; font-weight: 700; }
.h-icon { margin: 1px 0; }
.h-temp { font-weight: 800; }
.h-pop { color: #6b6b70; font-size: 0.72rem; font-weight: 700; }
.h-snow { color: #48484c; font-size: 0.7rem; font-weight: 700; }
.h-wind { color: var(--muted); font-size: 0.72rem; font-weight: 700; }
.h-wind small { font-size: 0.6rem; }
.legend-h { margin: 4px 0 0; color: var(--muted); font-size: 0.68rem; }

/* 일주일 상세 + 미니 온도 그래프(7일 공통 눈금) */
.week { margin: 0; padding: 0; list-style: none; }
.wk { padding: 8px 0; border-top: 1px solid var(--line); }
.wk:first-child { border-top: 0; }
.wk-main { display: grid; grid-template-columns: 3.2em 26px 2.2em minmax(0, 1fr) 2.2em; align-items: center; gap: 6px; }
.wk-day { display: flex; flex-direction: column; font-size: 0.88rem; font-weight: 800; line-height: 1.15; }
.wk-day small { color: var(--muted); font-size: 0.66rem; font-weight: 600; }
.wk.today .wk-day { color: var(--blue-dark); }
.wk-icon { justify-self: center; }
.wk-lo { color: #6b6b70; font-size: 0.88rem; font-weight: 700; text-align: right; }
.wk-hi { font-size: 0.88rem; font-weight: 800; }
.track { position: relative; height: 5px; border-radius: 999px; background: #efeff1; }
.track i { position: absolute; top: 0; bottom: 0; border-radius: inherit; background: linear-gradient(90deg, #b4b4ba, #f2b27a); }
.wk-meta { display: flex; flex-wrap: wrap; gap: 2px 12px; margin: 4px 0 0 calc(3.2em + 6px); color: var(--muted); font-size: 0.72rem; font-weight: 600; }
.wk-meta small { font-size: 0.66rem; }

.credit-w { margin: 12px 0 0; padding-top: 10px; border-top: 1px solid var(--line); color: var(--muted); font-size: 0.68rem; line-height: 1.5; word-break: keep-all; }
.credit-w a { color: var(--blue-dark); }

@media (prefers-reduced-motion: reduce) {
  .wx-wrap, .chev, .wx-panel { transition: none; }
  .sk-row i { animation: none; }
}

/* 야간(다크) 모드 */
:root[data-theme='dark'] .wx-day.today, :root[data-theme='dark'] .hour.first { background: #2c2c2f; }
:root[data-theme='dark'] .sk-row i { background: linear-gradient(90deg, #222224, #2c2c2e, #222224); background-size: 200% 100%; }
:root[data-theme='dark'] .wx-stale { background: #3b2f1a; color: #f0c27a; }
:root[data-theme='dark'] .now-range .hi { color: #f0a878; }
:root[data-theme='dark'] .now-range .lo, :root[data-theme='dark'] .h-pop, :root[data-theme='dark'] .wk-lo { color: #d0d0d4; }
:root[data-theme='dark'] .key-stats .snow, :root[data-theme='dark'] .hour.newday { background: #2b2b2d; }
:root[data-theme='dark'] .key-stats .snow b, :root[data-theme='dark'] .snow-t, :root[data-theme='dark'] .h-snow { color: #d0d0d4; }
:root[data-theme='dark'] .track { background: #2c2c2e; }
/* 야간: 오늘·오늘 예상 강설·지금 칸은 선명한 주황으로 강조한다(글자는 어둡게 — 주황 위 흰 글자는 대비가 낮다). */
:root[data-theme='dark'] .wx-day.today, :root[data-theme='dark'] .key-stats .snow, :root[data-theme='dark'] .hour.first { background: #f07a26; }
:root[data-theme='dark'] .wx-day.today *, :root[data-theme='dark'] .key-stats .snow *, :root[data-theme='dark'] .key-stats .snow span, :root[data-theme='dark'] .key-stats .snow b, :root[data-theme='dark'] .hour.first * { color: #000; }
</style>
