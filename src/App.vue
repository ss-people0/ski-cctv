<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, shallowRef, watch } from 'vue'
import AlertBanner from './components/AlertBanner.vue'
import CamPickList from './components/cam/CamPickList.vue'
import HeroPlayer from './components/cam/HeroPlayer.vue'
import SlopeStatusCard from './components/SlopeStatusCard.vue'
import WeatherIcon from './components/WeatherIcon.vue'
import WeeklyWeather from './components/WeeklyWeather.vue'
import SnowFall from './components/SnowFall.vue'
import X6Mark from './components/X6Mark.vue'
import { alertsFor, alertSummary, loadAlerts, topLevel, type AlertsFile, type WeatherAlert } from './data/alerts'
import { resorts, type Resort } from './data/cams'
import { sortResorts } from './data/sortResorts'
import { buildSlopeBoard, dayPlan, dayPlanLine, formatNightStart, formatPromo, formatUpcoming, loadSlopeStatus, operatingSignals, todayKst, withManualHours, withOffLines, type ResortSlopeStatus } from './data/slopeStatus'
import { themeOf } from './data/themes'
import { getForecast } from './data/forecast'
import { fetchWeather, weatherFrom, type Weather } from './data/weather'
import { playingCamId } from './playingCam'
import { useAlertDropdown } from './useAlertDropdown'
import { theme } from './useTheme'
import MenuDrawer from './components/MenuDrawer.vue'
import { fetchRemoteOrder, saveRemoteOrder, user } from './data/account'
import { applyOrder, clearLocalOrder, loadLocalOrder, saveLocalOrder } from './data/resortOrder'

const allResorts = sortResorts(resorts) // 기본 순서(스키장을 id로 찾을 때 쓴다)

// 스키장 순서는 로그인한 사람만 바꾸고 본다. 계정(서버)에 저장하고, 이 기기에는 빨리 보이도록 복사본만 둔다.
// 로그인 안 한 상태로 남은 복사본은 지운다(같은 기기를 다른 사람이 써도 순서가 넘어가지 않게).
if (!user.value) clearLocalOrder()
const savedOrder = shallowRef<string[] | null>(user.value ? loadLocalOrder() : null)
const sortedResorts = computed(() => applyOrder(allResorts, user.value ? savedOrder.value : null))

// 로그아웃(세션 만료 포함)하면 기본 순서로 돌아가고 이 기기의 복사본도 지운다.
watch(user, (current) => {
  if (current) return
  savedOrder.value = null
  clearLocalOrder()
})

// 끄는 동안(여러 번 불린다): 화면과 이 기기 복사본만. 서버 저장은 손을 뗀 뒤 commitOrder에서 한 번.
function changeOrder(ids: string[]) {
  if (!user.value) return
  savedOrder.value = ids
  saveLocalOrder(ids)
}

async function commitOrder() {
  if (user.value && savedOrder.value) await saveRemoteOrder(savedOrder.value)
}

function resetOrder() {
  if (!user.value) return
  savedOrder.value = null
  clearLocalOrder()
  void saveRemoteOrder(allResorts.map((resort) => resort.id))
}

// 로그인 직후·앱을 열 때: 계정에 저장된 순서가 있으면 그걸 따르고, 없으면 이 기기의 순서를 계정에 올린다.
async function syncOrderWithAccount() {
  if (!user.value) return
  const remote = await fetchRemoteOrder()
  if (remote) {
    savedOrder.value = remote
    saveLocalOrder(remote)
  } else if (savedOrder.value && user.value) {
    await saveRemoteOrder(savedOrder.value)
  }
}
onMounted(syncOrderWithAccount)

const slopeStatus = shallowRef<Map<string, ResortSlopeStatus>>(new Map())
onMounted(async () => {
  slopeStatus.value = await loadSlopeStatus(import.meta.env.BASE_URL)
})

// 기상청 대설특보(수집 파일). 비었거나 낡았으면 띠가 안 뜬다.
const alertsFile = shallowRef<AlertsFile>({ updatedAt: null, alerts: [] })
onMounted(async () => {
  alertsFile.value = await loadAlerts(import.meta.env.BASE_URL)
})
// 개발 서버에서만 ?alertDemo=watch|warning|prelim|multi|mixed 로 띠 모양을 미리 본다(배포 빌드에는 없다).
const demoLevel = import.meta.env.DEV ? new URLSearchParams(location.search).get('alertDemo') : null

// 목록 카드에 보여줄 스키장별 현재 날씨(한 번에 받아둔다).
const cardWeather = shallowRef<Map<string, Weather>>(new Map())
onMounted(async () => {
  const entries = await Promise.all(
    allResorts.map(
      async (r) => [r.id, r.coord ? await fetchWeather(r.coord.lat, r.coord.lon) : null] as const,
    ),
  )
  cardWeather.value = new Map(entries.filter((e): e is [string, Weather] => e[1] !== null))
})


// null = 스키장 목록 화면, 값이 있으면 그 스키장 상세 화면
const selectedId = shallowRef<string | null>(null)
const currentResort = computed(() => allResorts.find((resort) => resort.id === selectedId.value) ?? null)

// 목록 카드와 상세 일러스트 띠가 같은 판정을 쓴다.
function alertsOf(resortId: string): WeatherAlert[] {
  const mk = (kind: WeatherAlert['kind'], level: WeatherAlert['level']): WeatherAlert => ({ resortId, kind, level, issuedAt: '2026-12-01T09:30', zone: resorts.find((r) => r.id === resortId)?.region })
  if (demoLevel === 'watch' || demoLevel === 'warning') return [mk('snow', demoLevel)]
  if (demoLevel === 'prelim') return [{ ...mk('wind', 'preliminary'), startsAt: '11월 30일 새벽(0~6시)', issuedAt: '2026-11-29T04:00' }]
  if (demoLevel === 'multi') return [mk('snow', 'warning'), mk('cold', 'watch'), mk('wind', 'watch')]
  // mixed: 용평은 3건, 지산은 경보 1건, 나머지는 없음 — 건수가 다른 스키장을 한 화면에서 비교한다.
  if (demoLevel === 'mixed') return resortId === 'yongpyong' ? [mk('snow', 'warning'), mk('cold', 'watch'), mk('wind', 'watch')] : resortId === 'jisan' ? [mk('snow', 'warning')] : []
  return alertsFor(alertsFile.value, resortId)
}
const currentAlerts = computed(() => (currentResort.value ? alertsOf(currentResort.value.id) : []))
// 두 건 이상이면 접힌 한 줄("대설경보 외 2건 ▾")로 시작하고, 누르면 일러스트 안에서 특보 한 건당 한 줄로 펼쳐진다
// (화면은 밀리지 않는다. 스크롤·다른 곳 누름 등으로 다시 접힘). 용평에서 확인한 뒤 13곳 모두 같다(2026-11-30). 한 건이면 기존 흐르는 한 줄.
// 색: 접힌 머리글만 가장 센 단계 한 색(alertTone), 펼치면 줄마다 자기 단계 색(경보 빨강·주의보 노랑·예비 초록).
const { open: alertsOpen, expand: expandAlerts, collapse: collapseAlerts } = useAlertDropdown()
const stacked = computed(() => currentAlerts.value.length > 1)
const alertLines = computed(() => (stacked.value ? currentAlerts.value.map((a) => [a]) : []))
const alertTone = computed(() => (stacked.value ? topLevel(currentAlerts.value) : undefined))
watch(() => currentResort.value?.id, collapseAlerts) // 다른 화면으로 가면 접는다

// 캠이 있는 스키장은 모두: 아래 이름 목록에서 누르면 위 화면(HeroPlayer)에서 재생한다.
const heroMode = computed(() => !!currentResort.value?.cams.length)

// PC 2단 상세(왼쪽 2/3 = 일러스트·슬로프·날씨·연락처, 오른쪽 1/3 = 라이브 캠). 모든 스키장 상세에 켠다(2026-12-01, 용평에서 확인 뒤 확대).
// 실제 2단은 style.css의 1024px 이상 규칙에서만 걸리고, 모바일·태블릿은 예전 한 줄 배치 그대로다.
const pcSplit = computed(() => !!currentResort.value)

// 지금 눈이 오는 스키장 상세에서만 눈 내림 + 카드 위 쌓인 눈을 보여 준다(Open-Meteo 눈 코드: 약·보통·강한 눈, 싸락눈, 소낙눈).
// 개발 서버에서는 ?snowDemo=1 로 날씨와 상관없이 미리 본다(배포 빌드에는 없다).
const SNOW_CODES = new Set([71, 73, 75, 77, 85, 86])
const snowDemo = import.meta.env.DEV && new URLSearchParams(location.search).get('snowDemo') === '1'
const snowing = computed(() => !!currentResort.value && (snowDemo || (weather.value?.code != null && SNOW_CODES.has(weather.value.code))))
// 영상을 켜면 상단 화면(=플레이어)이 헤더 바로 아래에 같이 붙는다.
const heroPlaying = computed(() => heroMode.value && !!playingCamId.value)

// 상세 슬로프 현황과, 그 현황으로 걸러낸 오픈 예정 안내(이미 열렸거나 당일이 된 건 빠진다).
const currentSlopes = computed(() => {
  const resort = currentResort.value
  if (!resort) return null
  const today = todayKst()
  const entry = slopeStatus.value.get(resort.id)
  const board = buildSlopeBoard(entry, today, resort.upcoming, resort.slopeCatalog, resort.noticeOpen, resort.suspendedSlopes)
  // 오늘 운영 중인지(개장 전인지) + 당일 주간·야간 슬로프가 열렸는지. 운영시간 줄의 '미운영'을 이걸로 정한다.
  const signals = operatingSignals(board, entry, today, resort)
  // 공홈 '월별 운영일정' 달력이 오늘을 덮으면 그날 운영하는 시간대만 켠다(웰리힐리 12월).
  const plan = dayPlan(resort.monthSchedule, today)
  return {
    board,
    // 자동 수집이 없는 스키장(지산·알펜시아·웰리힐리와 11/27 추가한 6곳)은 공식 공지에서 옮긴 운영시간을 그대로 쓴다.
    // 수집값이 있는 스키장(용평 등)도 시작일·미운영 안내처럼 공지에서만 아는 부분은 cams.ts에서 덮어쓴다(withManualHours).
    // 개장 전이면 주간·정설까지 모두 미운영, 운영 중이면 당일 그 시간대 슬로프가 열렸는지에 맞춰 켜고 끈다.
    hours: withOffLines(withManualHours(board?.hours, resort.hours), today, signals, plan),
    // 운영시간의 기준 안내(전시즌 기준 등). 수집값이 있으면 그쪽이 우선이라 손으로 쓴 안내는 뺀다.
    hoursNote: board?.hours.length ? null : (resort.hoursNote ?? null),
    season: resort.season ?? null,
    // 오늘 운영 시간대 한 줄과, 이 달 전체 일정 안내(달력이 있을 때만).
    planLine: dayPlanLine(resort.monthSchedule, today),
    scheduleNote: plan ? (resort.monthSchedule?.summary ?? null) : null,
    // 기간이 정해진 할인·이벤트 안내. 끝나는 조건(드래곤 개장·12/4 당일 특가 등)이 오면 저절로 빠진다.
    promo: formatPromo(resort.promo, board, today),
    upcomingLines: formatUpcoming(resort.upcoming, today, board),
    nightLine: formatNightStart(resort.nightStart, today, entry?.nightOpen),
  }
})

// 스키장을 열 때마다 그 위치의 현재 날씨를 실시간으로 받아온다(Open-Meteo).
const weather = shallowRef<Weather | null>(null)

// 글리치 문구: 화면을 나갔다(다른 앱·탭·잠금) 돌아오면 key가 바뀌어 효과가 처음부터 다시 돈다.
const glitchTick = shallowRef(0)
function replayGlitch() {
  if (!document.hidden) glitchTick.value += 1
}
onMounted(() => document.addEventListener('visibilitychange', replayGlitch))
onUnmounted(() => document.removeEventListener('visibilitychange', replayGlitch))

// 공유 요소 전환: 목록 카드 그림 ↔ 상세 상단 그림이 같은 요소처럼 늘어나고 줄어든다(View Transitions).
// 지원 안 하는 브라우저·'동작 줄이기' 설정이면 그냥 바로 바꾼다.
const sharedId = shallowRef<string | null>(null)
async function withTransition(update: () => Promise<void>) {
  const start = (document as Document & { startViewTransition?: (cb: () => Promise<void>) => { updateCallbackDone: Promise<void> } }).startViewTransition
  if (!start || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return update()
  await start.call(document, update).updateCallbackDone
}

// 목록에서 스키장을 열 때의 스크롤 위치. ←로 돌아오면 여기로 되돌린다.
let listScrollY = 0

// 화면을 옮길 때는 재생 중인 영상을 멈춘다(보이지 않는 채 재생 방지).
async function openResort(id: string, pushHistory = true) {
  playingCamId.value = null
  listScrollY = window.scrollY
  if (pushHistory) history.pushState({ resortId: id }, '') // 브라우저 뒤로가기로 목록에 돌아오게
  sharedId.value = id
  if (pushHistory) {
    await nextTick() // 누른 카드 그림에 이름표가 붙은 뒤에 '이전 화면'을 찍는다
    await withTransition(async () => {
      selectedId.value = id
      weather.value = null
      await nextTick()
      window.scrollTo({ top: 0 })
    })
  } else {
    // 새로고침·브라우저 앞으로가기는 효과 없이 바로 연다.
    selectedId.value = id
    weather.value = null
    window.scrollTo({ top: 0 })
  }
  const resort = allResorts.find((r) => r.id === id)
  if (!resort?.coord) return
  // 상단 칩과 주간 날씨 카드가 같은 예보 한 번(캐시·진행 중 요청 공유)을 쓴다.
  const f = await getForecast(id, resort.coord.lat, resort.coord.lon)
  const c = f?.current
  const result = c && c.temp !== null && c.code !== null ? weatherFrom(c.code, c.temp, c.isDay) : null
  if (selectedId.value === id) weather.value = result // 늦게 온 응답이 다른 스키장에 안 뜨게
}
// ← 버튼: 화면은 바로 바꾸고, 쌓아둔 히스토리 한 칸도 같이 되돌린다.
function goBack() {
  showList()
  if (history.state?.resortId) history.back()
}

// 브라우저 뒤로/앞으로(스와이프 뒤로가기 포함): 히스토리 상태에 맞춰 화면을 맞춘다.
// 브라우저가 이미 자기 화면 전환을 보여 준 뒤라 우리 전환 효과(그림이 카드로 줄어듦)는 겹치지 않게 건너뛴다.
function onPopState() {
  const id: string | null = history.state?.resortId ?? null
  if (id === selectedId.value) return
  if (id) void openResort(id, false)
  else void showList(false)
}
onMounted(() => {
  history.scrollRestoration = 'manual' // 스크롤 복원은 showList가 맡는다
  window.addEventListener('popstate', onPopState)
  // 새로고침해도 히스토리 상태는 남아 있으니, 상세를 보던 중이었다면 그 스키장을 다시 연다.
  const savedId: unknown = history.state?.resortId
  if (typeof savedId === 'string' && allResorts.some((r) => r.id === savedId)) void openResort(savedId, false)
})
onUnmounted(() => window.removeEventListener('popstate', onPopState))

const HERO_VISIBLE_MIN_PX = 80 // 일러스트 아랫단이 화면 위에서 이만큼도 안 남으면 '안 보임'
let leaving = false // ← 버튼과 뒤로가기 신호가 연달아 와도 전환은 한 번만
const LIST_REVEAL_MS = 320
const listReveal = shallowRef(false) // 스와이프로 돌아올 때 목록이 배경에서 서서히 나타나게(main에 붙는 표시)
let listRevealTimer: ReturnType<typeof setTimeout> | undefined
onUnmounted(() => clearTimeout(listRevealTimer))

// animated=false: 브라우저 뒤로가기·스와이프. 그림이 줄어드는 전환 대신 목록을 서서히 띄운다.
async function showList(animated = true) {
  if (leaving) return
  leaving = true
  playingCamId.value = null
  // 일러스트가 화면 밖(위)으로 스크롤돼 있으면 카드로 날아오는 효과가 '위에서 내려오는' 것처럼 보인다 → 이동 대신 부드러운 겹침 전환.
  const heroBottom = document.querySelector('.detail-hero')?.getBoundingClientRect().bottom ?? 0
  const heroOffscreen = heroBottom < HERO_VISIBLE_MIN_PX
  if (heroOffscreen) document.documentElement.classList.add('vt-plain')
  const update = async () => {
    if (heroOffscreen || !animated) sharedId.value = null
    selectedId.value = null
    weather.value = null
    await nextTick() // 목록이 다시 그려진 뒤에야 스크롤 높이가 생긴다
    window.scrollTo({ top: listScrollY })
  }
  try {
    if (animated) {
      await withTransition(update)
    } else {
      listReveal.value = true
      await update()
      clearTimeout(listRevealTimer)
      listRevealTimer = setTimeout(() => (listReveal.value = false), LIST_REVEAL_MS)
    }
  } finally {
    leaving = false
    document.documentElement.classList.remove('vt-plain')
  }
}

// 홈 화면 추가: 안드로이드 크롬은 설치창을 바로 띄울 수 있고, 아이폰 사파리는 방법 안내뿐이다(공유 → 홈 화면에 추가).
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
}
const installEvent = shallowRef<InstallPromptEvent | null>(null)
const showGuide = shallowRef(false)
const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent)
const isInstalled = shallowRef(
  !!window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true,
)
onMounted(() => {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    installEvent.value = e as InstallPromptEvent
  })
  window.addEventListener('appinstalled', () => {
    isInstalled.value = true
  })
})
async function addToHome() {
  const event = installEvent.value
  if (!event) {
    showGuide.value = !showGuide.value
    return
  }
  installEvent.value = null // 설치창은 한 번만 쓸 수 있다
  await event.prompt()
}

// "033-330-3126~7, 033-330-6373"처럼 여러 번호가 있으면 첫 번호로 전화를 건다.
const firstTel = (tel: string) => tel.match(/[\d-]+/)?.[0] ?? tel

// 카드 이름 영역에 스키장 테마색(배경/글자)을 CSS 변수로 넘긴다.
// 일러스트: 야간 모드에선 `{id}-night.jpg`를 먼저 찾고, 아직 안 그린 곳은 낮 그림으로 대신한다.
const dayArt = (id: string) => `illustrations/${id}.jpg`
const artSrc = (id: string) => (theme.value === 'dark' ? `illustrations/${id}-night.jpg` : dayArt(id))
// 다 받아진 일러스트만 보여준다(받는 동안은 반짝이는 자리표시). 조각조각 그려지는 모습이 안 보인다.
const loadedArt = reactive(new Set<string>())
const markArtLoaded = (id: string) => loadedArt.add(artSrc(id))
function useDayArtInstead(event: Event, id: string) {
  const img = event.target as HTMLImageElement
  if (!img.src.endsWith(dayArt(id))) img.src = dayArt(id)
  else markArtLoaded(id) // 낮 그림마저 못 받으면 빈칸 대신 자리표시 배경을 그대로 둔다
}

const themeVars = (id: string) => ({ '--theme-bg': themeOf(id).background, '--theme-fg': themeOf(id).foreground })

// 헬멧 착용 기준 배지: 누끼 아이콘 + 짧은 말. 모나용평은 '자율'과 '레인보우' 둘을 나란히 붙인다.
type HelmetBadge = { kind: 'required' | 'optional' | 'rainbow'; text: string; title: string }
const helmetBadges = (resort: Resort): HelmetBadge[] => {
  const policy = resort.helmetPolicy
  if (!policy) return []
  const badges: HelmetBadge[] = [
    policy.level === 'required'
      ? { kind: 'required', text: '필수', title: '헬멧 착용 필수' }
      : { kind: 'optional', text: '자율', title: '헬멧 착용 자율' },
  ]
  if (policy.rainbowRequired) {
    badges.push({ kind: 'rainbow', text: '레인보우', title: '레인보우존은 헬멧 착용 필수' })
  }
  return badges
}
</script>

<template>
  <main :class="{ 'pc-split-page': pcSplit, 'list-reveal': listReveal }">
    <SnowFall v-if="snowing" />
    <!-- 상세 헤더: ← · 스키장 이름 · 로고. 스크롤해도 화면 맨 위에 붙어 있다. -->
    <header v-if="currentResort" class="topbar detail-bar" :class="{ 'with-player': heroPlaying }">
      <button type="button" class="topbar-back" aria-label="스키장 목록으로" @click="goBack">←</button>
      <span class="topbar-name">{{ currentResort.name }}</span>
      <a
        v-if="currentResort.symbol"
        class="bar-symbol"
        :href="currentResort.officialPage"
        target="_blank"
        rel="noopener noreferrer"
        :aria-label="`${currentResort.name} 공식 홈페이지 바로가기, 새 창`"
      >
        <img class="symbol" :data-resort="currentResort.id" :src="currentResort.symbol" alt="" />
      </a>
    </header>
    <header v-else class="topbar">
      <div class="brand-lockup">
        <!-- 라이트는 윤곽선형(B), 야간 모드는 채움형(A). -->
        <picture class="brand-mark">
          <img :src="theme === 'dark' ? 'brand/logo-solid-78.png' : 'brand/logo-outline-78.png'" alt="" width="25" height="26" decoding="async" />
        </picture>
        <span class="brand">스키장 CCTV</span>
      </div>
      <!-- 스위치: 켜진 쪽(주간/야간) 글자만 보이고, 동그란 손잡이가 좌우로 넘어간다. -->
      <MenuDrawer :resorts="sortedResorts" @reorder="changeOrder" @reorder-end="commitOrder" @reset-order="resetOrder" @signed-in="syncOrderWithAccount" />
    </header>

    <!-- 공식 인스타그램(@ski_cctv): 하루 400~600명 들어오는 방문자가 눈 소식·휴장 알림을 받아 볼 수 있게
         목록 화면 맨 위(헤더 바로 아래)에 한 줄로 둔다. 상세 화면에는 넣지 않는다(헤더가 ←·이름·로고로 꽉 참). -->
    <a
      v-if="!currentResort"
      class="insta-strip"
      href="https://www.instagram.com/ski_cctv/"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="인스타그램 @ski_cctv, 눈 소식·휴장 알림 (새 창)"
    >
      <span class="insta-tile" aria-hidden="true">
        <svg viewBox="0 0 24 24" focusable="false">
          <rect x="3" y="3" width="18" height="18" rx="5.4" fill="none" stroke="currentColor" stroke-width="2" />
          <circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="2" />
          <circle cx="17.2" cy="6.9" r="1.3" fill="currentColor" />
        </svg>
      </span>
      <span class="insta-copy">
        <span class="insta-handle">@ski_cctv</span>
        <span class="insta-sub">눈 소식·휴장 알림</span>
      </span>
      <span class="insta-cta" aria-hidden="true">팔로우</span>
    </a>

    <nav v-if="!currentResort" class="resort-list" aria-label="스키장 목록">
      <p :key="`lead-${glitchTick}`" class="lead glitch" data-text="Watch Your Ride">Watch Your Ride</p>
      <button
        v-for="resort in sortedResorts"
        :key="resort.id"
        type="button"
        class="resort-row"
        @click="openResort(resort.id)"
      >
        <span class="row-art" :style="sharedId === resort.id ? { viewTransitionName: 'resort-art' } : undefined"
          ><img class="art-img" :class="{ loaded: loadedArt.has(artSrc(resort.id)) }" :src="artSrc(resort.id)" alt="" loading="lazy" decoding="async" @load="markArtLoaded(resort.id)" @error="useDayArtInstead($event, resort.id)" />
          <span v-if="alertsOf(resort.id).length" class="row-alert" :class="topLevel(alertsOf(resort.id))"
            ><span class="row-alert-icon" aria-hidden="true">⚠️</span>{{ alertSummary(alertsOf(resort.id)) }}</span
          >
          <!-- X6+ 통합시즌권: 일러스트 안쪽 우측 하단에 로고만. 카드 밖으로 나가지 않게 안쪽 여백만큼만 띄운다. -->
          <X6Mark v-if="resort.seasonPass" class="row-pass" /></span
        >
        <span class="row-label" :style="themeVars(resort.id)">
          <span class="row-text">
            <span class="resort-name">{{ resort.name }}</span>
            <span class="row-sub">{{ resort.region }}<template v-if="!resort.cams.length"> · 캠 준비 중</template></span>
          </span>
          <span v-if="cardWeather.get(resort.id)" class="card-weather"
            ><WeatherIcon
              :code="cardWeather.get(resort.id)!.code"
              :is-day="cardWeather.get(resort.id)!.isDay"
              :size="18"
              :label="cardWeather.get(resort.id)!.label"
            />{{ cardWeather.get(resort.id)!.temp }}°</span
          >
        </span>
      </button>
      <!-- 13곳이라 마지막 줄(에덴밸리) 옆 빈 칸에 들어간다. 이미 홈 화면 앱이면 숨긴다. -->
      <button v-if="!isInstalled" type="button" class="add-home" @click="addToHome">
        <span class="add-home-icon" aria-hidden="true">＋</span>
        <span class="add-home-title">홈 화면에 추가</span>
        <span v-if="showGuide" class="add-home-guide">
          {{ isIos ? '사파리 아래 공유 버튼(□↑) → ‘홈 화면에 추가’' : '브라우저 메뉴(⋮) → ‘홈 화면에 추가’' }}
        </span>
        <span v-else class="add-home-guide">앱처럼 바로 열어요</span>
      </button>
    </nav>

    <section v-if="currentResort" class="resort-detail" :class="{ 'pc-split': pcSplit, snowing }">
      <!-- 일러스트·이름·슬로프·날씨·연락처(PC 왼쪽 2/3). 모바일에서는 상자를 만들지 않아 예전처럼 한 줄로 이어진다(style.css .detail-main). -->
      <div class="detail-main">
        <div class="detail-hero" :class="{ playing: heroPlaying }">
          <img class="hero-art art-img" :class="{ loaded: loadedArt.has(artSrc(currentResort.id)) }" :src="artSrc(currentResort.id)" alt="" @load="markArtLoaded(currentResort.id)" @error="useDayArtInstead($event, currentResort.id)" />
          <!-- 영상 재생 중엔 플레이어 버튼이 윗부분을 쓰므로 일러스트가 보일 때만 띄운다(두 건 이상이어도 전부 사라지고 끄면 돌아온다) -->
          <template v-if="currentAlerts.length && !heroPlaying">
            <AlertBanner v-if="!stacked" :alerts="currentAlerts" />
            <template v-else>
              <!-- 접힌 머리글은 펼쳐진 동안에도 아래에 그대로 둔다: 줄이 내려오며 덮고 접힐 때 다시 드러나, 그 사이 일러스트가 비치지 않는다 -->
              <AlertBanner
                summary
                :alerts="currentAlerts"
                :tone="alertTone"
                v-bind="alertsOpen ? { inert: true, 'aria-hidden': true } : {}"
                @toggle="expandAlerts"
              />
              <div
                class="alert-drop"
                :class="{ open: alertsOpen }"
                :style="{ '--alert-lines': alertLines.length }"
                v-bind="alertsOpen ? {} : { inert: true }"
                :aria-hidden="!alertsOpen"
              >
                <AlertBanner v-for="line in alertLines" :key="line[0].kind" flow :alerts="line" />
              </div>
            </template>
          </template>
          <span v-if="weather" class="weather-chip" :title="weather.label"
            ><WeatherIcon :code="weather.code" :is-day="weather.isDay" :size="26" :label="weather.label" />{{
              weather.temp
            }}°</span
          >
          <!-- X6+ 통합시즌권: 일러스트가 보일 때만 우측 하단에 로고만 띄워 왼쪽 아래 날씨 칩과 균형을 맞춘다(영상 재생 중엔 숨김). -->
          <X6Mark v-if="currentResort.seasonPass && !heroPlaying" class="hero-pass" />
          <HeroPlayer v-if="heroMode" :resort="currentResort" />
        </div>
        <div class="detail-head">
          <h2 :key="`h2-${glitchTick}`" class="glitch glitch-once" :data-text="currentResort.name">{{ currentResort.name }}</h2>
          <span class="region">{{ currentResort.region }}</span>
          <!-- 헬멧 착용 기준: 이름·지역 줄의 오른쪽 빈 자리 -->
          <span v-if="helmetBadges(currentResort).length" class="helmet-row">
            <span
              v-for="badge in helmetBadges(currentResort)"
              :key="badge.kind"
              class="helmet-badge"
              :class="badge.kind"
              :aria-label="badge.title"
              :title="badge.title"
            >
              <img :src="`helmet/helmet-${badge.kind}.png`" alt="" width="18" height="18" />
              <span>{{ badge.text }}</span>
            </span>
          </span>
        </div>

        <div class="detail-body">
          <SlopeStatusCard
            v-if="currentSlopes"
            :board="currentSlopes.board"
            :hours="currentSlopes.hours"
            :hours-note="currentSlopes.hoursNote"
            :season="currentSlopes.season"
            :promo="currentSlopes.promo"
            :upcoming-lines="currentSlopes.upcomingLines"
            :night-line="currentSlopes.nightLine"
            :plan-line="currentSlopes.planLine"
            :schedule-note="currentSlopes.scheduleNote"
          />

          <!-- 주간 날씨: 좌표가 있는 모든 스키장 -->
          <WeeklyWeather
            v-if="currentResort.coord"
            :key="currentResort.id"
            :resort-id="currentResort.id"
            :name="currentResort.name"
            :lat="currentResort.coord.lat"
            :lon="currentResort.coord.lon"
          />

          <div v-if="currentResort.emergency?.length" class="emergency-wrap">
            <div class="emergency">
              <span class="emergency-title">🚨 사고 시 연락처</span>
              <div v-for="contact in currentResort.emergency" :key="contact.label" class="emergency-row">
                <span class="e-label">{{ contact.label }}</span>
                <span class="e-tels">
                  <a v-for="tel in contact.tels" :key="tel" class="e-tel" :href="`tel:${firstTel(tel)}`">{{ tel }}</a>
                </span>
              </div>
            </div>
            <!-- 슬로프 네비(beta): 연락처 카드 오른쪽 큰 카드. 좁은 화면에서는 아래로 내려온다. 지금은 용평·웰리힐리만. -->
            <a v-if="currentResort.navi" class="navi-card" :href="currentResort.navi" target="_blank" rel="noopener noreferrer">
              <img class="navi-icon" :src="'navi/navi-arrow.png'" alt="" aria-hidden="true" width="30" height="30" />
              <span class="navi-text">
                <span class="navi-name">슬로프 네비</span>
                <span class="navi-beta">beta</span>
                <span class="navi-sub">어디로 갈지 길을 알려줘요</span>
              </span>
              <span class="navi-go" aria-hidden="true">›</span>
            </a>
          </div>
        </div>
      </div>

      <!-- 라이브 캠(PC 오른쪽 1/3). 모바일에서는 본문 바로 아래에 이어진다. -->
      <div class="detail-cams">
        <h3 class="cams-title">라이브 캠</h3>
        <template v-if="heroMode">
          <p class="cams-hint">이름을 누르면 <span class="hint-up">위</span><span class="hint-left">왼쪽</span> 화면에서 바로 나와요</p>
          <!-- 리조트가 적어 둔 캠 안내(비발디: 모바일에서 WESP 재생이 안 될 수 있음). 캠 버튼은 그대로 살려 둔다. -->
          <p v-if="currentResort.camsNotice" class="cams-notice">{{ currentResort.camsNotice }}</p>
          <CamPickList :resort="currentResort" />
        </template>
        <!-- 캠 주소를 아직 찾지 못한 스키장: 빈 목록 대신 준비 중 안내 + 공식 페이지 링크 -->
        <div v-else class="cams-soon">
          <span class="soon-mark" aria-hidden="true">🚧</span>
          <p class="soon-title">최대한 빨리 작업중입니다!!</p>
          <p class="soon-text">
            이 스키장 라이브 캠을 준비하고 있어요. 준비되면 여기서 바로 볼 수 있어요.
          </p>
          <a class="soon-link" :href="currentResort.officialPage" target="_blank" rel="noopener noreferrer"
            >공식 페이지에서 보기 ↗</a
          >
        </div>
      </div>
    </section>

    <footer class="credit">
      날씨: <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> · 특보: <a href="https://apihub.kma.go.kr/" target="_blank" rel="noopener noreferrer">기상청</a> · 배경은 직접 그린 일러스트입니다.
      심볼은 각 리조트의 상표이며, 이 페이지는 리조트와 관련이 없는 개인 페이지입니다.
    </footer>
  </main>
</template>
