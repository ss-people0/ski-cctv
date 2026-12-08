<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { asOfLine, levelColor, type ChipStatus, type SlopeBoard, type SlopeHourLine } from '../data/slopeStatus'

// 상세 화면 슬로프 운영 현황: 개방 수·진행률 → 난이도별 칩(전체 하나의 토글로 접힘) → 범례 → 운영시간.
// hours는 자동 수집값(board.hours)이 없을 때 Resort에 손으로 넣은 공식 운영시간이다.
const props = defineProps<{
  board: SlopeBoard | null
  hours?: SlopeHourLine[]
  hoursNote?: string | null
  season?: string | null
  promo?: string | null
  upcomingLines: string[]
  nightLine?: string | null
  planLine?: string | null // 오늘 운영 시간대 한 줄(공홈 월별 운영일정 달력 기준)
  scheduleNote?: string | null // 이 달 전체 운영일정 안내
  now?: Date // 기준일 안내('오늘 현황은 아침 8시쯤…')를 판단할 시각. 테스트에서 고정한다
}>()

// 색만으로 구분하지 않도록 칩마다 기호 + 숨김 글자를 붙인다.
const STATUS: Record<ChipStatus, { icon: string; label: string }> = {
  open: { icon: '✓', label: '개방' },
  suspended: { icon: '✕', label: '임시중단' }, // 열었다가 기상·정설 때문에 잠깐 닫은 슬로프(빨강)
  closed: { icon: '–', label: '미개방' },
  upcoming: { icon: '◷', label: '개방 예정' },
  unknown: { icon: '?', label: '정보 미확인' },
}
const LEGEND = Object.entries(STATUS) as [ChipStatus, { icon: string; label: string }][]

// 상세에 들어올 때마다 접힌 상태로 시작한다(CCTV까지 빨리 내려가도록). 상태는 기억하지 않는다.
const collapsed = shallowRef(true)
const toggle = () => {
  collapsed.value = !collapsed.value
}

// 운영시간: 넘겨받은 값(자동 수집이 없는 스키장의 공식 시간)이 있으면 그걸, 없으면 수집값(board.hours).
const hourRows = computed<SlopeHourLine[]>(() => (props.hours?.length ? props.hours : (props.board?.hours ?? [])))

// 운영시간 값 아래 작은 줄: 미운영이면 '미운영' + 안내(offNote 우선), 운영 중이면 note만.
// offNote는 그 시간대가 켜지면 사라진다('12월 4일부터' → 12/4 이후 야간이 열리면 안내 없이 시간만).
const hourSmall = (hour: SlopeHourLine): string | null => {
  const note = hour.off ? (hour.offNote ?? hour.note) : hour.note
  if (hour.off) return note ? `미운영 · ${note}` : '미운영'
  return note ?? null
}

const countText = computed(() => {
  const b = props.board
  if (!b) return ''
  return b.openCount === b.total ? '전 슬로프 개방' : `${b.openCount} / ${b.total}개 개방`
})
// 공식 현황이 개방 값을 비워 둔 곳은 수집기가 공식 화면처럼 CLOSE로 적으므로(비발디파크) 보통은 개방 수 0이 사실이다.
// 상태 칸 자체가 없는 자료(옛 날짜 파일·사이트 개편)만 0/N이 '전부 미개방'으로 오해되지 않게 알린다.
const unverified = computed(
  () => !!props.board && !props.board.preseason && props.board.groups.every((g) => g.chips.every((c) => c.status === 'unknown')),
)
const asOfText = computed(() => asOfLine(props.board?.asOf, props.now))
const percent = computed(() => (props.board?.total ? (props.board.openCount / props.board.total) * 100 : 0))
</script>

<template>
  <div class="slope-info" :class="{ empty: !board }">
    <template v-if="board">
      <button
        type="button"
        class="slope-head"
        :aria-expanded="!collapsed"
        aria-controls="slope-list"
        @click="toggle"
      >
        <span class="slope-title">슬로프 운영 현황</span>
        <span class="slope-count">{{ countText }}</span>
        <span class="arrow" :class="{ up: !collapsed }" aria-hidden="true">▾</span>
      </button>
      <div class="progress" aria-hidden="true"><span :style="{ width: `${percent}%` }" /></div>
      <!-- 지난 시즌 값만 있어 '개장 전'으로 보이는 곳이라도, 지금 걸려 있는 안내(휴장 등)가 있으면 개장 전이라고 말하지 않는다.
           알펜시아 12/8~11 임시 휴장 첫날(2026-12-08): 사이트 갱신일(11/27)이 낡아 preseason이 되면서 휴장 중인데도
           '올 시즌 오픈 전'이라는 줄이 "알파 슬로프 개방 중"과 나란히 떠 모순이었다. -->
      <p v-if="board.preseason && promo" class="preseason">오늘은 운영하는 슬로프가 없어요. 아래 안내를 확인해 주세요.</p>
      <p v-else-if="board.preseason" class="preseason">올 시즌 오픈 전이에요. 공식 현황이 올라오면 자동으로 바뀌어요.</p>
      <p v-else-if="unverified" class="preseason">공식 사이트에 오늘 슬로프별 개방 값이 아직 없어요.</p>
      <p v-else-if="board.byNotice" class="preseason">개장 공지에 적힌 슬로프 기준으로 보여 드려요.</p>
      <p v-else-if="asOfText" class="preseason">{{ asOfText }}</p>

      <!-- 접힘/펼침: 높이를 grid 행으로 부드럽게(0.25초). 접힌 동안은 보이지도 포커스되지도 않게 한다. -->
      <div class="slope-wrap" :class="{ open: !collapsed }">
      <div id="slope-list" class="slope-list" :style="{ visibility: collapsed ? 'hidden' : 'visible' }" :inert="collapsed">
        <div v-for="group in board.groups" :key="group.level" class="level-row" :class="{ 'no-level': !group.level }">
          <span v-if="group.level" class="level" :style="{ color: levelColor(group.level) }">{{ group.level }}</span>
          <ul class="chips">
            <li v-for="chip in group.chips" :key="chip.name" class="chip" :class="chip.status">
              <span aria-hidden="true">{{ STATUS[chip.status].icon }}</span>{{ chip.name
              }}<span v-if="chip.nightOnly" title="야간만 개방"> 🌙</span>
              <span class="sr-only">{{ STATUS[chip.status].label }}</span>
            </li>
          </ul>
        </div>
        <ul class="legend" aria-label="운영 상태 범례">
          <li v-for="[status, s] in LEGEND" :key="status" class="chip" :class="status">
            <span aria-hidden="true">{{ s.icon }}</span>{{ s.label }}
          </li>
        </ul>
      </div>
      </div>
    </template>
    <template v-else>
      <p class="slope-title static">슬로프 운영 현황</p>
      <span v-if="!season">아직 오픈 현황 정보가 없어요.</span>
    </template>
    <p v-if="season" class="season-note">{{ season }}</p>
    <p v-if="promo" class="promo">🎟️ {{ promo }}</p>
    <dl v-if="hourRows.length" class="hours">
      <div v-for="hour in hourRows" :key="hour.label" :class="{ off: hour.off }">
        <dt>{{ hour.label }}</dt>
        <dd>
          {{ hour.value }}<small v-if="hourSmall(hour)">{{ hourSmall(hour) }}</small>
        </dd>
      </div>
    </dl>
    <p v-if="planLine" class="plan-line">🗓️ {{ planLine }}</p>
    <p v-if="hoursNote" class="hours-note">{{ hoursNote }}</p>
    <p v-if="scheduleNote" class="hours-note">{{ scheduleNote }}</p>
    <p v-if="nightLine" class="slope-upcoming night">🌙 {{ nightLine }}</p>
    <p v-for="line in upcomingLines" :key="line" class="slope-upcoming">🎿 {{ line }}</p>
  </div>
</template>

<style scoped>
.slope-head { display: grid; grid-template-columns: 1fr auto auto; align-items: center; gap: 8px; width: 100%; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.slope-title { font-size: 1rem; font-weight: 800; letter-spacing: -0.02em; }
.slope-count { color: #316D50; font-size: 0.9rem; font-weight: 700; }
.arrow { color: var(--muted); transition: transform 0.2s; }
.arrow.up { transform: rotate(180deg); }
.slope-wrap { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 0.25s ease; }
.slope-wrap.open { grid-template-rows: 1fr; }
.slope-list { min-height: 0; overflow: hidden; transition: visibility 0.25s; }
@media (prefers-reduced-motion: reduce) { .slope-wrap, .slope-list, .arrow { transition: none; } }
.progress { height: 4px; margin: 8px 0 10px; border-radius: 999px; background: #EFEFF1; overflow: hidden; }
.progress span { display: block; height: 100%; border-radius: inherit; background: #4FA77A; transition: width 0.6s ease; animation: slope-fill 0.9s cubic-bezier(0.2, 0.7, 0.2, 1) 0.15s backwards; }
/* 상세에 들어와 카드가 처음 뜰 때만 0%에서 차오른다(접고 펼 때는 다시 안 움직인다) */
@keyframes slope-fill { from { width: 0; } }
@media (prefers-reduced-motion: reduce) { .progress span { animation: none; transition: none; } }

.level-row { display: grid; grid-template-columns: 3.6em 1fr; align-items: start; gap: 6px; padding: 3px 0; }
.level-row.no-level { grid-template-columns: 1fr; } /* 난이도 정보가 없는 곳(지산)은 칩을 왼쪽부터 */
.level { padding-top: 3px; font-size: 0.8rem; font-weight: 800; white-space: nowrap; }
.chips, .legend { display: flex; flex-wrap: wrap; gap: 4px; margin: 0; padding: 0; list-style: none; }
.chip { display: inline-flex; align-items: center; gap: 3px; padding: 3px 8px; border-radius: 8px; font-size: 0.8rem; font-weight: 600; line-height: 1.3; }
.chip.open { background: #E4F2E9; color: #316D50; }
.chip.suspended { background: #FCE7E7; color: #B3261E; box-shadow: inset 0 0 0 1px rgba(179, 38, 30, 0.16); } /* 임시중단: 미개방(회색)과 바로 구분되게 빨강 */
.chip.closed { background: #EFEFF1; color: #92909A; }
.chip.upcoming { background: #FFF0D9; color: #A87532; }
.chip.unknown { background: #E8EDF3; color: #64748B; }
.legend { margin: 8px 0 2px; padding-top: 8px; border-top: 1px solid var(--line); }
.legend .chip { padding: 1px 6px; font-size: 0.72rem; }

.hours { display: grid; grid-template-columns: repeat(auto-fit, minmax(92px, 1fr)); gap: 6px; margin: 10px 0 0; }
.hours > div { padding: 6px 8px; border-radius: 10px; background: var(--ice-light); }
.hours dt { color: var(--muted); font-size: 0.75rem; font-weight: 700; }
.hours dd { margin: 0; font-size: 0.85rem; font-weight: 700; }
.hours .off dd { color: #b4b4ba; }
.hours small { display: block; font-size: 0.7rem; font-weight: 600; }
.hours-note { margin: 6px 0 0; color: var(--muted); font-size: 0.75rem; font-weight: 600; word-break: keep-all; }
.plan-line { margin: 8px 0 0; color: var(--blue-dark); font-size: 0.85rem; font-weight: 800; }
.preseason { margin: -4px 0 8px; color: var(--muted); font-size: 0.8rem; }
.season-note { margin: 8px 0 0; color: var(--text); font-size: 0.85rem; font-weight: 600; word-break: keep-all; }
.promo { margin: 8px 0 0; padding: 7px 10px; border-radius: 10px; background: #FFF3DC; color: #8A5A16; font-size: 0.86rem; font-weight: 800; line-height: 1.35; word-break: keep-all; }
.slope-title.static { display: block; margin: 0 0 4px; }
.slope-upcoming { margin: 8px 0 0; color: var(--blue-dark); font-size: 0.9rem; font-weight: 700; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

/* 야간(다크) 모드 */
:root[data-theme='dark'] .slope-count { color: #7fd1a3; }
:root[data-theme='dark'] .progress { background: #2c2c2e; }
:root[data-theme='dark'] .chip.open { background: #1d3a2c; color: #8fdcb1; }
:root[data-theme='dark'] .chip.suspended { background: #3d2024; color: #ff9a94; box-shadow: inset 0 0 0 1px rgba(255, 154, 148, 0.2); }
:root[data-theme='dark'] .chip.closed { background: #2c2c2e; color: #8e8e93; }
:root[data-theme='dark'] .chip.upcoming { background: #3b2f1a; color: #e8b66b; }
:root[data-theme='dark'] .chip.unknown { background: #2a2a2c; color: #94a3b8; }
:root[data-theme='dark'] .hours .off dd { color: #707076; }
:root[data-theme='dark'] .promo { background: #3b2f1a; color: #f0c27a; }
</style>
