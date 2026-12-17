<script setup lang="ts">
import { nextTick, onUnmounted, ref, watch } from 'vue'
import { GOOGLE_CLIENT_ID, signInWithCredential, signOut, user } from '../data/account'
import { renderGoogleButton } from '../data/googleSignIn'
import { moveTo } from '../data/resortOrder'
import { theme, toggleTheme } from '../useTheme'

const props = defineProps<{ resorts: readonly { id: string; name: string }[] }>()
// reorder: 끄는 동안 목록만 바꾼다 · reorderEnd: 손을 뗐을 때 한 번만(저장은 여기서)
const emit = defineEmits<{ reorder: [ids: string[]]; reorderEnd: []; resetOrder: []; signedIn: []}>()

const open = ref(false)
const editing = ref(false)
const googleSlot = ref<HTMLElement | null>(null)
const loginFailed = ref(false)
const googleUnavailable = ref(false)

async function onCredential(credential: string) {
  loginFailed.value = !(await signInWithCredential(credential))
  if (!loginFailed.value) emit('signedIn')
}

const listEl = ref<HTMLElement | null>(null)
const dragId = ref<string | null>(null)
const currentIds = () => props.resorts.map((resort) => resort.id)

// 손잡이를 잡고 끄는 동안: 손가락이 올라 있는 줄 자리로 그 항목을 옮긴다.
// 줄이 움직여도 끊기지 않게 포인터 캡처 대신 window에서 움직임을 받는다.
function dragOver(event: PointerEvent) {
  if (!dragId.value || !listEl.value) return
  const rows = [...listEl.value.querySelectorAll<HTMLElement>('.order-item')]
  const to = rows.findIndex((row) => {
    const box = row.getBoundingClientRect()
    return event.clientY >= box.top && event.clientY < box.bottom
  })
  const from = currentIds().indexOf(dragId.value)
  if (to >= 0 && to !== from) emit('reorder', moveTo(currentIds(), from, to))
}

function endDrag() {
  window.removeEventListener('pointermove', dragOver)
  window.removeEventListener('pointerup', endDrag)
  window.removeEventListener('pointercancel', endDrag)
  if (!dragId.value) return
  dragId.value = null
  emit('reorderEnd')
}

function startDrag(id: string) {
  dragId.value = id
  window.addEventListener('pointermove', dragOver)
  window.addEventListener('pointerup', endDrag)
  window.addEventListener('pointercancel', endDrag)
}

// 키보드: 손잡이에서 ↑/↓로 한 칸씩
function nudge(index: number, delta: -1 | 1) {
  if (index + delta < 0 || index + delta >= props.resorts.length) return
  emit('reorder', moveTo(currentIds(), index, index + delta))
  emit('reorderEnd')
}

// 메뉴가 열려 있는 동안 뒤쪽 페이지 스크롤을 잠근다. PC에서는 스크롤바가 사라지는 폭만큼 화면이 옆으로 밀리므로 그만큼 오른쪽 여백을 채운다.
function lockPageScroll(lock: boolean) {
  const root = document.documentElement
  if (lock && !root.classList.contains('menu-open')) {
    root.style.setProperty('--menu-scrollbar', `${Math.max(0, window.innerWidth - root.clientWidth)}px`)
  }
  root.classList.toggle('menu-open', lock)
  if (!lock) root.style.removeProperty('--menu-scrollbar')
}

const closeOnEscape = (event: KeyboardEvent) => {
  if (event.key === 'Escape') open.value = false
}

watch([open, user], ([isOpen, current]) => {
  if (isOpen) document.addEventListener('keydown', closeOnEscape)
  else document.removeEventListener('keydown', closeOnEscape)
  lockPageScroll(isOpen)
  if (!current) editing.value = false // 로그아웃하면 편집 화면도 닫는다
})

// 메뉴가 열려 있고 로그인 전이면 구글 버튼을 그린다(스크립트는 이때 처음 불러온다). 주야간을 바꾸면 버튼 색도 다시 그린다.
watch([open, user, theme], async ([isOpen, current]) => {
  if (!isOpen || current || !GOOGLE_CLIENT_ID) return
  await nextTick()
  if (!googleSlot.value) return
  googleSlot.value.replaceChildren()
  // 버튼 폭을 탭 안쪽 폭에 맞춰 그린다(구글 버튼은 가로 200~400px만 받는다) → 탭의 가운데에 꽉 차게 놓인다.
  const width = googleSlot.value.clientWidth
  googleUnavailable.value = !(await renderGoogleButton(googleSlot.value, GOOGLE_CLIENT_ID, onCredential, theme.value === 'dark', width))
})
onUnmounted(() => {
  document.removeEventListener('keydown', closeOnEscape)
  lockPageScroll(false)
  endDrag()
})
</script>

<template>
  <div class="menu">
    <button type="button" class="menu-button" aria-label="메뉴" aria-controls="app-menu" :aria-expanded="open" @click="open = !open">
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" /></svg>
    </button>

    <Teleport to="body">
      <template v-if="open">
        <div class="menu-backdrop" @click="open = false" @touchmove.prevent></div>
        <div id="app-menu" class="menu-panel" role="dialog" aria-label="메뉴">
          <section class="menu-section">
            <h2 class="menu-title">로그인</h2>
            <div v-if="user" class="menu-user">
              <img v-if="user.picture" class="menu-avatar" :src="user.picture" alt="" width="36" height="36" referrerpolicy="no-referrer" />
              <span class="menu-name">{{ user.name || '로그인됨' }}</span>
              <button type="button" class="menu-link" @click="signOut">로그아웃</button>
            </div>
            <template v-else>
              <p v-if="!GOOGLE_CLIENT_ID" class="menu-hint">구글 로그인은 준비 중이에요.</p>
              <div v-else ref="googleSlot" class="menu-google"></div>
              <p v-if="googleUnavailable" class="menu-error">구글 로그인 버튼을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.</p>
              <p v-if="loginFailed" class="menu-error">로그인하지 못했어요. 잠시 뒤 다시 시도해 주세요.</p>
            </template>
          </section>

          <section class="menu-section">
            <h2 class="menu-title">스키장 순서</h2>
            <button type="button" class="menu-row" :disabled="!user" :aria-expanded="editing" @click="editing = !editing">
              <span>스키장 순서 편집</span>
              <span class="menu-row-state">{{ !user ? '로그인 필요' : editing ? '닫기' : '열기' }}</span>
            </button>
            <p v-if="!user" class="menu-hint">로그인하면 스키장 순서를 내 마음대로 바꾸고, 다른 기기에서도 같은 순서로 볼 수 있어요.</p>
            <template v-if="editing && user">
              <p class="menu-hint">오른쪽 ≡ 손잡이를 잡고 위아래로 끌어 옮기세요.</p>
              <ol ref="listEl" class="order-list">
                <li v-for="(resort, index) in resorts" :key="resort.id" class="order-item" :class="{ dragging: dragId === resort.id }">
                  <span class="order-name">{{ resort.name }}</span>
                  <button
                    type="button"
                    class="order-handle"
                    :aria-label="`${resort.name} 순서 옮기기 (위·아래 방향키)`"
                    @pointerdown.prevent="startDrag(resort.id)"
                    @keydown.up.prevent="nudge(index, -1)"
                    @keydown.down.prevent="nudge(index, 1)"
                  >
                    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M5 8h14M5 12h14M5 16h14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" /></svg>
                  </button>
                </li>
              </ol>
              <button type="button" class="menu-link" @click="emit('resetOrder')">기본 순서로</button>
              <p class="menu-hint">이 계정에 자동으로 저장돼요.</p>
            </template>
          </section>

          <section class="menu-section">
            <h2 class="menu-title">화면 모드</h2>
            <!-- 스위치: 켜진 쪽(주간/야간) 글자만 보이고, 동그란 손잡이가 좌우로 넘어간다. -->
            <button type="button" class="theme-switch" role="switch" :aria-checked="theme === 'dark'" aria-label="야간 모드" @click="toggleTheme">
              <span class="ts-label ts-day">주간</span>
              <span class="ts-label ts-night">야간</span>
              <span class="ts-knob" aria-hidden="true">{{ theme === 'dark' ? '🌙' : '☀️' }}</span>
            </button>
          </section>
        </div>
      </template>
    </Teleport>
  </div>
</template>

<style>
.menu-button { display: grid; place-items: center; flex: none; width: 38px; height: 38px; padding: 0; border: 1px solid var(--line); border-radius: 999px; background: var(--surface); color: var(--text); cursor: pointer; }
.menu-backdrop { position: fixed; inset: 0; z-index: 3000; background: rgba(0, 0, 0, 0.28); touch-action: none; }
/* 메뉴가 열려 있는 동안 뒤쪽 페이지는 스크롤되지 않는다. padding-right는 사라진 스크롤바 폭을 채워 화면이 옆으로 밀리지 않게 한다(lockPageScroll이 값을 넣는다). */
html.menu-open, html.menu-open body { overflow: hidden; overscroll-behavior: none; }
html.menu-open { padding-right: var(--menu-scrollbar, 0px); }
.menu-panel { overscroll-behavior: contain; } /* 탭 안에서 끝까지 스크롤해도 뒤쪽 페이지로 넘어가지 않는다 */
/* 탭 색 = 그 모드의 상징색(--point: 주간 청록 · 야간 주황). 그 위 글자는 대비가 나오게 주간 흰색 · 야간 검정. */
.menu-panel { --menu-fg: #fff; --menu-muted: rgba(255, 255, 255, 0.78); --menu-hover: rgba(255, 255, 255, 0.16); position: fixed; z-index: 3001; top: 84px; right: max(16px, calc((100vw - 880px) / 2 + 16px)); box-sizing: border-box; width: min(320px, calc(100vw - 32px)); max-height: calc(100dvh - 100px); overflow-y: auto; padding: 4px 16px 12px; border: 0; border-radius: 18px; background: var(--point); color: var(--menu-fg); box-shadow: 0 12px 32px rgba(0, 0, 0, 0.18); }
:root[data-theme='dark'] .menu-panel { --menu-fg: #121212; --menu-muted: rgba(0, 0, 0, 0.68); --menu-hover: rgba(0, 0, 0, 0.12); }
.menu-panel :focus-visible { outline-color: var(--menu-fg); }
.menu-panel { scrollbar-width: thin; scrollbar-color: var(--menu-muted) transparent; } /* 길어져 스크롤될 때 하얀 기본 스크롤바가 튀지 않게 */
/* 구분선 대신 간격으로 나눈다 */
.menu-section { padding-bottom: 6px; }
.menu-title { margin: 16px 0 8px; font-size: 0.78rem; font-weight: 800; letter-spacing: -0.01em; color: var(--menu-muted); }
.menu-user { display: flex; align-items: center; gap: 10px; }
.menu-avatar { border-radius: 50%; object-fit: cover; }
.menu-name { flex: 1; min-width: 0; overflow: hidden; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
/* 구글 버튼은 밝은 화면 전용 iframe이라, 야간 모드(color-scheme: dark)와 어긋나면 브라우저가 버튼 뒤에 불투명한 흰 판을 깐다 → 이 칸만 밝은 화면으로 둔다. */
/* 높이를 고정한다: 구글 버튼이 뜰 때 자리가 4px 줄어 탭이 한 번 튕기던 것을 막는다. 가운데 정렬. */
.menu-google { display: flex; align-items: center; justify-content: center; height: 44px; color-scheme: light; }
.menu-row:disabled { cursor: default; }
.menu-row:disabled > span:first-child { color: var(--menu-muted); }
.menu-hint, .menu-error { margin: 8px 0 0; font-size: 0.8rem; line-height: 1.4; color: var(--menu-muted); }
.menu-error { color: var(--menu-fg); font-weight: 700; }
.menu-link { padding: 6px 0; border: 0; background: none; color: var(--menu-fg); font: inherit; font-size: 0.85rem; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.menu-row { display: flex; align-items: center; justify-content: space-between; width: 100%; padding: 10px 0; border: 0; background: none; color: inherit; font: inherit; font-weight: 700; cursor: pointer; }
.menu-row-state { font-size: 0.8rem; color: var(--menu-muted); }
.order-list { margin: 0 0 4px; padding: 0; list-style: none; }
.order-item { display: flex; align-items: center; gap: 6px; padding: 2px 0 2px 8px; border-radius: 12px; }
.order-item.dragging { background: var(--menu-hover); }
.order-name { flex: 1; min-width: 0; overflow: hidden; font-size: 0.92rem; text-overflow: ellipsis; white-space: nowrap; }
/* 손잡이: 터치 영역 44px, touch-action: none이라 끌 때 화면이 같이 스크롤되지 않는다 */
.order-handle { display: grid; place-items: center; flex: none; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 12px; background: none; color: var(--menu-muted); cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; }
.order-item.dragging .order-handle { color: var(--menu-fg); cursor: grabbing; }
:root[data-theme='dark'] .menu-panel { box-shadow: 0 12px 32px rgba(0, 0, 0, 0.6); }
:root[data-theme='dark'] .menu-backdrop { background: rgba(0, 0, 0, 0.55); }
</style>
