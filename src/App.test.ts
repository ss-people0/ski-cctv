/// <reference types="node" />
import { existsSync } from 'node:fs'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { nextTick } from 'vue'
import App from './App.vue'
import { resorts } from './data/cams'
import { playingCamId } from './playingCam'
import { REOPEN_GUARD_MS } from './useAlertDropdown'

// 특보가 떠 있는 상태를 테스트에서 만들기 위해 alertsFor만 갈아 끼운다(jsdom에는 fetch가 없어 실제 파일은 늘 비어 있다).
const { alertFixture } = vi.hoisted(() => ({ alertFixture: { on: false, many: false } }))
vi.mock('./data/alerts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./data/alerts')>()
  return {
    ...actual,
    alertsFor: (file: Parameters<typeof actual.alertsFor>[0], resortId: string, now?: number) =>
      alertFixture.on
        ? [
            { resortId, kind: 'snow' as const, level: 'watch' as const, issuedAt: '2026-12-01T09:30', zone: '강원 평창군' },
            ...(alertFixture.many
              ? [
                  { resortId, kind: 'wind' as const, level: 'preliminary' as const, issuedAt: '2026-12-01T09:30', zone: '강원 평창군' },
                  { resortId, kind: 'cold' as const, level: 'watch' as const, issuedAt: '2026-12-01T09:30', zone: '강원 평창군' },
                ]
              : []),
          ]
        : actual.alertsFor(file, resortId, now),
  }
})

enableAutoUnmount(afterEach)
afterEach(() => {
  vi.useRealTimers()
})
beforeEach(() => {
  playingCamId.value = null
  alertFixture.on = false
  alertFixture.many = false
  history.replaceState(null, '') // 앞 테스트가 남긴 히스토리 상태가 화면을 열지 않게
})

const ORDER = [
  '모나용평',
  '지산리조트',
  '휘닉스 평창',
  '하이원리조트',
  '웰리힐리파크',
  '알펜시아',
  '엘리시안강촌',
  '비발디파크',
  '무주 덕유산',
  '오투',
  '곤지암',
  '오크밸리',
  '에덴밸리',
]

test('the main screen opens with the brand slogan instead of the old question', () => {
  const app = mount(App)
  expect(app.get('.lead').text()).toBe('Watch Your Ride')
})

// 공식 인스타그램(@ski_cctv): 목록 헤더 바로 아래 한 줄(눈 소식·휴장 알림)로, 새 창에서 연다. 상세 화면엔 없다.
test('the list shows the official @ski_cctv link right under the header, opening in a new tab; the detail has none', async () => {
  const app = mount(App)

  const strip = app.get('a.insta-strip')
  expect(strip.attributes('href')).toBe('https://www.instagram.com/ski_cctv/')
  expect(strip.attributes('target')).toBe('_blank')
  expect(strip.attributes('rel')).toContain('noopener')
  expect(strip.text()).toContain('@ski_cctv')
  expect(strip.text()).toContain('눈 소식·휴장 알림')
  expect(strip.find('svg').exists()).toBe(true) // 인스타 글리프
  // 헤더와 목록 사이, 한 곳에만 있다.
  const kids = [...app.get('main').element.children].map((el) => el.className.split(' ')[0])
  expect(kids.slice(0, 3)).toEqual(['topbar', 'insta-strip', 'resort-list'])
  expect(app.findAll('a.insta-strip')).toHaveLength(1)

  await app.findAll('.resort-row')[0].trigger('click')
  expect(app.find('.insta-strip').exists()).toBe(false)
})

test('the main screen lists every resort as a symbol + name row, in the chosen order', () => {
  const app = mount(App)
  const rows = app.findAll('.resort-row')

  expect(rows).toHaveLength(resorts.length)
  expect(rows.map((r) => r.get('.resort-name').text())).toEqual(ORDER)
  expect(app.find('.resort-detail').exists()).toBe(false)
  expect(app.find('.cam-picks').exists()).toBe(false) // 목록에서는 CCTV를 깔지 않는다
})

test('every resort has an illustration, and a symbol file where one is registered', () => {
  const app = mount(App)

  resorts.forEach((resort) => {
    expect(existsSync(`public/illustrations/${resort.id}.jpg`), `illustration ${resort.id}`).toBe(true)
    if (resort.symbol) expect(existsSync(`public/${resort.symbol}`), `symbol ${resort.id}`).toBe(true)
  })
  // 스키장 순서는 데이터 순서 그대로다(sortResorts는 캠만 정렬). X6+ 로고(.row-pass)는 빼고 본다.
  expect(app.findAll('.row-art > img:not(.row-pass)').map((img) => img.attributes('src'))).toEqual(
    resorts.map((resort) => `illustrations/${resort.id}.jpg`),
  )
})

const listedIds = (app: ReturnType<typeof mount>) =>
  app.findAll('.row-art > img:not(.row-pass)').map((img) => img.attributes('src')?.replace('illustrations/', '').replace('.jpg', ''))

test('저장된 스키장 순서는 로그인 전에는 무시하고 이 기기에서도 지운다', async () => {
  localStorage.setItem('ski-cctv-resort-order', JSON.stringify(['jisan', 'yongpyong']))
  const app = mount(App)
  await nextTick()

  expect(listedIds(app)).toEqual(resorts.map((resort) => resort.id)) // 기본 순서
  expect(localStorage.getItem('ski-cctv-resort-order')).toBeNull()
})

test('로그인하면 저장된 순서로 보이고, 로그아웃하면 기본 순서로 돌아가며 순서 복사본도 지운다', async () => {
  const { user } = await import('./data/account')
  localStorage.setItem('ski-cctv-resort-order', JSON.stringify(['jisan', 'yongpyong']))
  user.value = { token: 't', name: '홍길동', picture: '' }
  try {
    const app = mount(App)
    await nextTick()
    const rest = resorts.map((resort) => resort.id).filter((id) => id !== 'jisan' && id !== 'yongpyong')
    expect(listedIds(app)).toEqual(['jisan', 'yongpyong', ...rest])

    user.value = null
    await nextTick()
    expect(listedIds(app)).toEqual(resorts.map((resort) => resort.id))
    expect(localStorage.getItem('ski-cctv-resort-order')).toBeNull()
  } finally {
    user.value = null
  }
})

test('clicking a resort opens only its detail: name, slope info, cams, and a back button', async () => {
  const app = mount(App)

  await app.findAll('.resort-row')[0].trigger('click') // 모나용평

  expect(app.find('.resort-list').exists()).toBe(false)
  const detail = app.get('.resort-detail')
  expect(detail.get('h2').text()).toBe('모나용평')
  expect(app.find('.topbar .topbar-back').exists()).toBe(true)
  expect(detail.find('.slope-info').exists()).toBe(true)
  const yongpyong = resorts.find((r) => r.id === 'yongpyong')!
  expect(detail.findAll('.pick')).toHaveLength(yongpyong.cams.length) // 카드 대신 이름 목록
})

test('yongpyong: tapping a cam name plays it in the hero (pinned under the header), closing brings the illustration back', async () => {
  const app = mount(App, { global: { stubs: { HlsPlayer: true } } })
  await app.findAll('.resort-row')[0].trigger('click') // 모나용평
  const hero = () => app.get('.detail-hero')
  expect(hero().classes()).not.toContain('playing') // 영상 전에는 그냥 일러스트(스크롤하면 같이 올라감)
  expect(app.find('.play').exists()).toBe(false) // 재생 버튼 없음
  expect(hero().find('.hero-player').exists()).toBe(false)

  await app.findAll('.pick')[1].trigger('click') // 핑크 슬로프
  expect(playingCamId.value).toBe('yongpyong-cam10')
  expect(hero().get('.now-name').text()).toBe('핑크 슬로프')
  expect(hero().classes()).toContain('playing') // 헤더 + 영상 둘 다 고정
  expect(app.findAll('.pick')[1].classes()).toContain('on')

  await app.findAll('.pick')[2].trigger('click') // 다른 이름을 누르면 바로 바뀐다
  expect(hero().get('.now-name').text()).toBe('옐로우 슬로프')

  await hero().get('.close').trigger('click')
  expect(playingCamId.value).toBeNull()
  expect(hero().find('.hero-player').exists()).toBe(false)
  expect(hero().find('.hero-art').exists()).toBe(true)
  expect(hero().classes()).not.toContain('playing')
})

test('yongpyong: the hero keeps the illustration visible with a loading card until the first frame, then turns black', async () => {
  const app = mount(App, { global: { stubs: { HlsPlayer: true } } })
  await app.findAll('.resort-row')[0].trigger('click') // 모나용평
  await app.findAll('.pick')[1].trigger('click') // 핑크 슬로프

  const heroPlayer = () => app.get('.hero-player')
  expect(heroPlayer().classes()).toContain('preloading') // 검은 판 대신 일러스트가 비친다

  app.getComponent({ name: 'HlsPlayer' }).vm.$emit('ready')
  await app.vm.$nextTick()
  expect(heroPlayer().classes()).not.toContain('preloading') // 첫 프레임 → 영상이 보인다

  await app.findAll('.pick')[2].trigger('click') // 다른 캠은 다시 로딩부터
  expect(heroPlayer().classes()).toContain('preloading')
})

test('youtube cams do not use the loading layer (they keep their own black frame)', async () => {
  const app = mount(App)
  const index = resorts.findIndex((r) => r.cams.some((c) => c.type === 'youtube' && c.status === 'active'))
  if (index < 0) return
  await app.findAll('.resort-row')[index].trigger('click')
  const camIndex = resorts[index].cams.findIndex((c) => c.type === 'youtube')
  await app.findAll('.pick')[camIndex].trigger('click')

  expect(app.get('.hero-player').classes()).not.toContain('preloading')
})

test('yongpyong: the hero plays continuously (live) and stops when the screen is hidden', async () => {
  const app = mount(App, { global: { stubs: { HlsPlayer: true } } }) // jsdom엔 HLS 재생이 없어 진짜 플레이어는 바로 오류를 낸다
  await app.findAll('.resort-row')[0].trigger('click')
  await app.findAll('.pick')[0].trigger('click')

  expect(app.getComponent({ name: 'HlsPlayer' }).props('continuous')).toBe(true)

  Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
  document.dispatchEvent(new Event('visibilitychange'))
  await app.vm.$nextTick()
  expect(playingCamId.value).toBeNull()
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
})

test('yongpyong: a cam stopped by the screen going dark leaves no "preview over" notice', async () => {
  const app = mount(App, { global: { stubs: { HlsPlayer: true } } })
  await app.findAll('.resort-row')[0].trigger('click')
  await app.findAll('.pick')[0].trigger('click')

  Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
  document.dispatchEvent(new Event('visibilitychange'))
  app.getComponent({ name: 'HlsPlayer' }).vm.$emit('end') // 플레이어의 end가 뒤이어 와도 안내는 남기지 않는다
  await app.vm.$nextTick()

  expect(playingCamId.value).toBeNull()
  expect(app.find('.hero-notice').exists()).toBe(false)
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
})

test('high1: the hero stops after the 15s preview instead of looping (relay traffic)', async () => {
  const app = mount(App, { global: { stubs: { HlsPlayer: true } } })
  await app.findAll('.resort-row').find((r) => r.text().includes('하이원'))!.trigger('click')
  // 2026-11-29 캠을 묶으면서 목록 첫 항목은 ch=3(하이원탑)이다 — ch=1 캠을 이름으로 골라 누른다.
  await app.findAll('.pick').find((p) => p.text().includes('제우스 2번 슬로프 입구'))!.trigger('click')

  const player = app.getComponent({ name: 'HlsPlayer' })
  expect(player.props('continuous')).toBe(false)
  expect(player.props('playLimitSec')).toBe(15)
  // 2026-12-09 원본이 VM을 막아 중계를 빼고 원본 주소를 쓴다(https 페이지에선 새 창으로 열림).
  expect(player.props('url')).toBe('https://168-110-45-62.sslip.io/api/high1?ch=1&f=playlist.m3u8')

  player.vm.$emit('end')
  await app.vm.$nextTick()
  expect(playingCamId.value).toBeNull()
  expect(app.find('.hero-notice').text()).toContain('미리보기가 끝났어요')
})

test('yongpyong: a stream error shows a notice until the next tap', async () => {
  const app = mount(App, { global: { stubs: { HlsPlayer: true } } })
  await app.findAll('.resort-row')[0].trigger('click')
  await app.findAll('.pick')[0].trigger('click')

  app.getComponent({ name: 'HlsPlayer' }).vm.$emit('error')
  await app.vm.$nextTick()

  expect(playingCamId.value).toBeNull()
  expect(app.get('.hero-notice').text()).toContain('볼 수 없어요')
  await app.findAll('.pick')[0].trigger('click')
  expect(app.find('.hero-notice').exists()).toBe(false)
})

test('every resort with cams uses the same name list + top player as 용평', async () => {
  const app = mount(App)

  for (const [index, resort] of resorts.entries()) {
    if (!resort.cams.length) continue
    await app.findAll('.resort-row')[index].trigger('click')
    expect(app.findAll('.pick'), resort.id).toHaveLength(resort.cams.length)
    expect(app.find('.card').exists(), resort.id).toBe(false) // 예전 카드(▶재생 버튼)는 없다
    await app.get('.topbar-back').trigger('click')
  }
})

test('a cam that cannot play here links out instead of playing (하이원 popup or official page)', async () => {
  const app = mount(App)
  const index = resorts.findIndex((r) => r.cams.some((c) => c.status === 'active' && c.type === 'link'))
  if (index < 0) return // 지금 데이터에 링크 전용 캠이 없으면 건너뜀
  await app.findAll('.resort-row')[index].trigger('click')

  const link = app.findAll('a.pick')[0]
  expect(link.attributes('target')).toBe('_blank')
  expect(link.attributes('rel')).toContain('noopener')
})

test('the detail symbol links to the official page in a new tab', async () => {
  const app = mount(App)

  await app.findAll('.resort-row')[0].trigger('click')

  const link = app.get('.topbar a.bar-symbol') // 상세 헤더: ← · 이름 · 로고
  expect(link.attributes('href')).toBe(resorts.find((r) => r.id === 'yongpyong')!.officialPage)
  expect(link.attributes('target')).toBe('_blank')
  expect(link.attributes('rel')).toContain('noopener')
  expect(link.find('img.symbol').exists()).toBe(true)
})

test('every resort now has a symbol, and a newly added one links its official page', async () => {
  resorts.forEach((resort) => expect(resort.symbol, `symbol ${resort.id}`).toBeTruthy())

  const app = mount(App)
  const index = resorts.findIndex((r) => r.id === 'konjiam')
  await app.findAll('.resort-row')[index].trigger('click')

  const link = app.get('.topbar a.bar-symbol')
  expect(link.attributes('href')).toBe(resorts[index].officialPage)
  expect(link.find('img.symbol').attributes('src')).toBe(resorts[index].symbol)
})

test('a resort with no cam yet shows the 준비 중 notice instead of an empty cam list', async () => {
  const app = mount(App)

  // 무주·곤지암은 2026-11-28 캠을 붙였으므로, 아직 캠이 없는 에덴밸리로 확인한다.
  const index = resorts.findIndex((r) => r.id === 'edenvalley')
  await app.findAll('.resort-row')[index].trigger('click')

  expect(app.find('.cam-picks').exists()).toBe(false)
  const notice = app.get('.cams-soon')
  expect(notice.text()).toContain('최대한 빨리 작업중입니다!!')
  expect(notice.get('a').attributes('href')).toBe(resorts.find((r) => r.id === 'edenvalley')!.officialPage)
})

test('a resort without cam points out on the list card that its cam is coming', () => {
  const app = mount(App)

  const rows = app.findAll('.resort-row')
  const index = resorts.findIndex((r) => r.id === 'edenvalley')
  expect(rows[index].get('.row-sub').text()).toContain('캠 준비 중')
  expect(rows[0].get('.row-sub').text()).not.toContain('캠 준비 중')
})

test('the back button returns to the list', async () => {
  const app = mount(App)
  await app.findAll('.resort-row')[1].trigger('click')

  await app.get('.topbar-back').trigger('click')

  expect(app.find('.resort-detail').exists()).toBe(false)
  expect(app.findAll('.resort-row')).toHaveLength(resorts.length)
})

test('the browser back button returns to the list, forward reopens the resort', async () => {
  const app = mount(App)
  await app.findAll('.resort-row')[1].trigger('click')
  expect(history.state?.resortId).toBeTruthy()
  const openedState = history.state

  history.replaceState(null, '') // 브라우저 뒤로가기 = 목록 항목으로 돌아간 상태
  window.dispatchEvent(new PopStateEvent('popstate'))
  await nextTick()
  expect(app.find('.resort-detail').exists()).toBe(false)

  history.replaceState(openedState, '') // 앞으로가기 = 상세 항목
  window.dispatchEvent(new PopStateEvent('popstate'))
  await nextTick()
  expect(app.find('.resort-detail').exists()).toBe(true)
})

test('브라우저 뒤로가기(스와이프)는 전환 효과 없이 목록을 서서히 띄우고, ← 버튼은 전환 효과를 쓴다', async () => {
  const startViewTransition = vi.fn((update: () => Promise<void>) => ({ updateCallbackDone: Promise.resolve(update()) }))
  Object.assign(document, { startViewTransition })
  try {
    const app = mount(App)
    await app.findAll('.resort-row')[1].trigger('click')
    await flushPromises()
    startViewTransition.mockClear()

    history.replaceState(null, '') // 스와이프 뒤로가기 = 목록 항목으로 돌아온 상태
    window.dispatchEvent(new PopStateEvent('popstate'))
    await flushPromises()
    expect(startViewTransition).not.toHaveBeenCalled() // 브라우저 전환과 겹치지 않게 건너뛴다
    expect(app.find('.resort-detail').exists()).toBe(false)
    expect(app.get('main').classes()).toContain('list-reveal') // 목록이 서서히 나타난다
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(app.get('main').classes()).not.toContain('list-reveal') // 끝나면 표시를 뗀다

    await app.findAll('.resort-row')[1].trigger('click')
    await flushPromises()
    startViewTransition.mockClear()
    await app.get('.topbar-back').trigger('click')
    await flushPromises()
    expect(startViewTransition).toHaveBeenCalledTimes(1) // ← 버튼은 그림이 카드로 줄어드는 전환
    expect(app.get('main').classes()).not.toContain('list-reveal')
  } finally {
    Reflect.deleteProperty(document, 'startViewTransition')
  }
})

test('reloading while a resort is open keeps that resort open', async () => {
  const target = resorts[1]
  history.replaceState({ resortId: target.id }, '') // 새로고침 후에도 남아 있는 히스토리 상태

  const app = mount(App)
  await nextTick()

  expect(app.get('.resort-detail h2').text()).toBe(target.name)
})

test('navigating stops any cam that was playing', async () => {
  const app = mount(App, { global: { stubs: { HeroPlayer: true } } })

  playingCamId.value = 'yongpyong-cam08'
  await app.findAll('.resort-row')[3].trigger('click') // 다른 스키장으로 이동
  expect(playingCamId.value).toBeNull()

  playingCamId.value = 'anything'
  await app.get('.topbar-back').trigger('click')
  expect(playingCamId.value).toBeNull()
})

test('detail shows a placeholder when slope data is unavailable', async () => {
  const app = mount(App, { global: { stubs: { HeroPlayer: true } } }) // jsdom엔 fetch가 없어 슬로프 데이터가 비어 있다

  await app.findAll('.resort-row')[0].trigger('click')

  const info = app.get('.slope-info')
  expect(info.classes()).toContain('empty')
  expect(info.text()).toContain('정보가 없어요')
})

test('a resort without collected slope data still shows its official hours and season note', async () => {
  const app = mount(App, { global: { stubs: { HeroPlayer: true } } })

  const index = resorts.findIndex((r) => r.id === 'vivaldi')
  await app.findAll('.resort-row')[index].trigger('click')

  const info = app.get('.slope-info')
  // 개장일(11/27)이 지난 공지는 화면에서 지웠다(2026-11-30). 시즌 종료일 안내만 남는다.
  expect(info.get('.season-note').text()).toContain('3월 1일까지')
  const hours = info.findAll('.hours > div').map((row) => row.text())
  expect(hours).toContain('주간09:00~17:30')
})

// 2026-12-04 모나용평 공식 인스타그램 공지: 12/4~5 야간 운영 · 12/6~10 야간 미운영 · 12/11(금)~ 야간 상시 운영.
test('yongpyong: 12/6~10은 야간이 미운영으로 보이고 공지·일정 안내가 함께 뜬다', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date('2026-12-06T10:00:00+09:00'))
  const app = mount(App, { global: { stubs: { HeroPlayer: true } } })

  const index = resorts.findIndex((r) => r.id === 'yongpyong')
  await app.findAll('.resort-row')[index].trigger('click')

  const info = app.get('.slope-info')
  const night = info.findAll('.hours > div').find((row) => row.text().startsWith('야간'))!
  expect(night.text()).toContain('18:00~22:00')
  expect(night.text()).toContain('미운영')
  expect(night.classes()).toContain('off')
  expect(night.text()).not.toContain('12월 4일부터') // 시작일 안내가 아니라 오늘의 이유가 보여야 한다
  expect(info.get('.plan-line').text()).toContain('오늘은 주간만 운영해요')
  // 12/4~10 야간 미운영 공지의 promo 줄은 지났고, 12/17 하루짜리 케이블카 안내는 아직 뜨지 않는다.
  expect(info.find('.promo').exists()).toBe(false)
})

test('yongpyong: 12/11에는 야간이 다시 켜지고 공지·일정 줄이 사라진다', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date('2026-12-11T10:00:00+09:00'))
  const app = mount(App, { global: { stubs: { HeroPlayer: true } } })

  const index = resorts.findIndex((r) => r.id === 'yongpyong')
  await app.findAll('.resort-row')[index].trigger('click')

  const info = app.get('.slope-info')
  const night = info.findAll('.hours > div').find((row) => row.text().startsWith('야간'))!
  expect(night.text()).toContain('18:00~22:00')
  expect(night.classes()).not.toContain('off')
  expect(info.find('.plan-line').exists()).toBe(false) // 공지가 말한 기간(12/4~10)이 끝나 달력 안내도 없다
  expect(info.find('.promo').exists()).toBe(false)
})

test('jisan: the timetable it has is last season\'s, so it says so and greys every time band until it opens', async () => {
  const app = mount(App, { global: { stubs: { HeroPlayer: true } } })

  const index = resorts.findIndex((r) => r.id === 'jisan')
  await app.findAll('.resort-row')[index].trigger('click')

  const info = app.get('.slope-info')
  expect(info.get('.hours-note').text()).toContain('전시즌(25/26)')
  const rows = info.findAll('.hours > div')
  // 개장 전이라 주간·정설까지 모두 미운영으로 내려간다(2026-11-29 사용자 요청: "미운영중인 스키장은 주간 정설도 다 꺼버리고").
  expect(rows.map((row) => row.text())).toContain('주간09:00~17:00미운영')
  for (const row of rows) {
    expect(row.classes(), row.text()).toContain('off')
    expect(row.text()).toContain('미운영')
  }
  expect(rows.find((row) => row.text().startsWith('심야'))!.text()).toContain('12월 20일 전후~2월 중순')
})

test('detail shows the resort emergency contact as a tap-to-call link', async () => {
  const app = mount(App, { global: { stubs: { HeroPlayer: true } } })

  await app.findAll('.resort-row')[0].trigger('click') // 모나용평

  const emergency = app.get('.emergency')
  expect(emergency.text()).toContain('사고 시 연락처')
  const yongpyong = resorts.find((r) => r.id === 'yongpyong')!
  const rows = emergency.findAll('.emergency-row')
  expect(rows).toHaveLength(yongpyong.emergency!.length)
  const firstTel = yongpyong.emergency![0].tels[0]
  expect(rows[0].text()).toContain(firstTel)
  expect(rows[0].get('.e-tel').attributes('href')).toBe(`tel:${firstTel}`)
})

test('the detail header matches the folded bar: back, resort name, logo; main header keeps the brand', async () => {
  const app = mount(App)
  expect(app.get('.topbar').text()).toContain('스키장 CCTV')

  await app.findAll('.resort-row')[1].trigger('click') // 지산
  const bar = app.get('.topbar')
  expect(bar.find('.topbar-back').exists()).toBe(true)
  expect(bar.get('.topbar-name').text()).toBe('지산리조트')
  expect(bar.text()).not.toContain('스키장 CCTV')
})

test('footer notes this is an unaffiliated personal page', () => {
  const credit = mount(App).get('.credit')

  expect(credit.text()).toContain('개인 페이지')
})

// X6+ 통합시즌권 로고(X6Mark.vue): 목록은 일러스트(.row-art) 안쪽 우측 하단, 상세는 일러스트 우측 하단.
// 일러스트 박스 '안'에 있어야 카드 오른쪽으로 튀어나가지 않는다(overflow: hidden + 안쪽 여백).
// 박스·'통합시즌권' 글자 없이 로고(SVG)만 그린다(2026-11-30 사용자 요청).
test('the list card shows the X6+ logo mark only on the six pass resorts, inside the illustration box', () => {
  const app = mount(App)
  const rows = app.findAll('.resort-row')

  const withBadge = rows.filter((row) => row.find('.row-pass').exists())
  expect(withBadge).toHaveLength(6)
  expect(withBadge.map((row) => row.get('.resort-name').text())).toEqual([
    '모나용평',
    '지산리조트',
    '하이원리조트',
    '웰리힐리파크',
    '알펜시아',
    '엘리시안강촌',
  ])
  for (const row of withBadge) {
    const art = row.get('.row-art')
    const mark = art.get('.row-pass')
    expect(mark.element.tagName.toLowerCase()).toBe('img') // 카드 밖으로 나가지 않게 일러스트 박스 안쪽에 붙는다
    expect(mark.attributes('alt')).toBe('X6+')
    expect(mark.attributes('src')).toBe('x6-mark.png') // 사용자가 떠 준 실제 로고 이미지(흰 스티커 테두리)
    expect(mark.text()).toBe('') // 박스·'통합시즌권' 글자 없이 로고만
    expect(row.text()).not.toContain('통합시즌권')
  }
  // 나머지 7곳에는 없다 — 휘닉스만 예로 들어 확인한다.
  expect(rows.find((row) => row.text().includes('휘닉스'))!.find('.row-pass').exists()).toBe(false)
})

test('the detail illustration shows the X6+ logo mark opposite the weather chip, and hides it while a cam plays', async () => {
  const app = mount(App, { global: { stubs: { HlsPlayer: true } } })
  const rowOf = (name: string) => app.findAll('.resort-row').find((row) => row.text().includes(name))!

  await rowOf('모나용평').trigger('click')
  const mark = app.get('.detail-hero .hero-pass')
  expect(mark.element.tagName.toLowerCase()).toBe('img')
  expect(mark.attributes('alt')).toBe('X6+')
  expect(mark.attributes('src')).toBe('x6-mark.png')
  expect(app.get('.detail-hero').text()).not.toContain('통합시즌권')

  // 영상을 켜면 일러스트가 가려지므로 로고도 숨긴다.
  await app.findAll('.pick')[0].trigger('click')
  expect(app.find('.detail-hero .hero-pass').exists()).toBe(false)
  await app.get('.detail-hero .close').trigger('click')
  expect(app.find('.detail-hero .hero-pass').exists()).toBe(true)

  // X6+가 아닌 스키장(휘닉스 평창)에서는 상세에도 안 붙는다.
  await app.get('.topbar-back').trigger('click')
  await rowOf('휘닉스').trigger('click')
  expect(app.find('.detail-hero .hero-pass').exists()).toBe(false)
})

// 특보가 두 건 이상이면 접힌 한 줄("대설주의보 외 2건 ▾")로 시작하고, 누르면 일러스트 안에서 한 건당 한 줄로 펼쳐진다.
// 펼친 줄(드롭다운)은 접힌 머리글 위를 덮고 화면은 밀지 않는다. 색은 접힌 머리글만 한 색, 펼치면 줄마다 자기 단계 색.
// 어디든 누르면 접히고, 영상을 켜면 전부 사라진다. 13곳 모두 같고(용평에서 확인한 뒤 확대, 2026-11-30), 한 건이면 기존 흐르는 한 줄이다.
test('two or more alerts start collapsed, unfold inside the illustration one line per alert, and fold on any press', async () => {
  alertFixture.on = true
  alertFixture.many = true // 대설주의보(주의보) · 강풍예비특보(예비) · 한파주의보(주의보)
  vi.useFakeTimers({ toFake: ['Date'] }) // 접힌 직후 되펴기 방지 시간을 건너뛰려고 시계만 가짜로
  const app = mount(App, { global: { stubs: { HlsPlayer: true } } })

  const rowOfName = (name: string) => app.findAll('.resort-row').find((row) => row.text().includes(name))!
  await rowOfName('모나용평').trigger('click')

  // 접힌 상태: 일러스트 안 요약 한 줄, 드롭다운은 닫혀 있다(누르지도 보이지도 않음)
  const head = app.get('.detail-hero .alert-bar.summary')
  expect(head.text()).toContain('대설주의보 외 2건')
  expect(head.find('.alert-view').exists()).toBe(false) // 설명 글 없음
  expect(head.classes()).toContain('unified') // 접힌 머리글은 가장 센 단계 한 색(여기선 주의보)
  expect(head.classes()).toContain('watch')
  expect(head.attributes('inert')).toBeUndefined()
  expect(app.get('.alert-drop').classes()).not.toContain('open')
  expect(app.get('.alert-drop').attributes('inert')).toBeDefined()
  expect(app.find('.resort-detail > .alert-drop').exists()).toBe(false) // 일러스트 밖으로 나오지 않는다
  expect(app.find('.detail-hero .alert-drop').exists()).toBe(true)

  // 펼친 상태: 한 건당 한 줄, 접힌 머리글은 아래에 남되 가려져 있다
  await head.trigger('click')
  const drop = app.get('.alert-drop')
  expect(drop.classes()).toContain('open')
  expect(drop.attributes('inert')).toBeUndefined()
  expect(drop.attributes('style')).toContain('--alert-lines: 3')
  const rows = drop.findAll('.alert-bar')
  expect(rows.map((row) => row.get('.alert-tag').text())).toEqual(['⚠️대설주의보', '⚠️강풍예비특보', '⚠️한파주의보'])
  // 펼치면 줄마다 자기 단계 색: 주의보 노랑 · 예비특보 초록 · 주의보 노랑 (한 색 통일은 접힌 머리글만)
  expect(rows.map((row) => row.classes().find((c) => ['warning', 'watch', 'preliminary'].includes(c)))).toEqual(['watch', 'preliminary', 'watch'])
  for (const row of rows) expect(row.classes()).not.toContain('unified')
  expect(head.attributes('inert')).toBeDefined() // 가려진 머리글은 눌리지도 읽히지도 않게
  expect(head.attributes('aria-hidden')).toBe('true')

  // 어디든 누르면 다시 접힌다. 같은 터치의 click이 아래 깔린 접힌 줄에 닿아도 다시 펼쳐지지 않는다(터치 기기에서 "안 접히던" 원인)
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  await app.vm.$nextTick()
  expect(app.get('.alert-drop').classes()).not.toContain('open')
  expect(app.get('.detail-hero .alert-bar.summary').attributes('inert')).toBeUndefined()
  await app.get('.detail-hero .alert-bar.summary').trigger('click')
  expect(app.get('.alert-drop').classes()).not.toContain('open')
  vi.setSystemTime(Date.now() + REOPEN_GUARD_MS + 1) // 잠시 뒤에는 다시 펼 수 있다

  // 펼친 채 영상을 켜면(누르는 순간 접힌다) 전부 사라지고, 끄면 접힌 상태로 돌아온다
  await app.get('.detail-hero .alert-bar.summary').trigger('click')
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  await app.findAll('.pick')[0].trigger('click')
  expect(app.find('.alert-bar').exists()).toBe(false)
  expect(app.find('.alert-drop').exists()).toBe(false)
  await app.get('.detail-hero .close').trigger('click')
  expect(app.get('.alert-drop').classes()).not.toContain('open')
  expect(app.get('.detail-hero .alert-bar.summary').text()).toContain('대설주의보 외 2건')

  // 다른 스키장도 같다(휘닉스 3건 → 접힌 머리글 + 드롭다운)
  await app.get('.topbar-back').trigger('click')
  await rowOfName('휘닉스').trigger('click')
  expect(app.get('.detail-hero .alert-bar.summary').text()).toContain('대설주의보 외 2건')
  expect(app.find('.alert-drop').exists()).toBe(true)

  // 한 건이면(지산) 드롭다운 없이 기존 흐르는 한 줄
  alertFixture.many = false
  await app.get('.topbar-back').trigger('click')
  await rowOfName('지산').trigger('click')
  expect(app.findAll('.alert-bar')).toHaveLength(1)
  expect(app.get('.alert-bar').classes()).not.toContain('summary')
  expect(app.find('.alert-view').exists()).toBe(true) // 설명이 흐른다
  expect(app.find('.alert-drop').exists()).toBe(false)
})

// 플레이어 안쪽 특보는 뺐다(2026-11-30 사용자 지시) — 목록 카드와 재생 전 일러스트 띠가 이미 알리고 있다.
test('a playing cam draws no alert badge inside the player itself', async () => {
  alertFixture.on = true
  const app = mount(App, { global: { stubs: { HlsPlayer: true } } })

  const yongpyong = app.findAll('.resort-row').find((row) => row.text().includes('모나용평'))!
  expect(yongpyong.get('.row-alert').text()).toContain('대설주의보') // 목록 카드 배지는 그대로
  await yongpyong.trigger('click')
  expect(app.find('.detail-hero .alert-bar').exists()).toBe(true) // 재생 전 일러스트 띠는 그대로

  await app.findAll('.pick')[0].trigger('click')
  expect(app.find('.detail-hero .alert-bar').exists()).toBe(false)
  expect(app.find('.hero-alert').exists()).toBe(false) // 플레이어 안에는 특보가 없다
})

// 사용자 요청(2026-12-01): "비발디 cctv 안돼도 버튼 죽이지 말고 살려놓고 cctv상단에 작게 공지만 띄워주면 될꺼같음".
test('비발디 상세는 캠 버튼을 모두 살려 두고 목록 위에 작은 안내만 띄운다', async () => {
  const app = mount(App)
  const vivaldi = resorts.find((r) => r.id === 'vivaldi')!
  await app.findAll('.resort-row')[resorts.findIndex((r) => r.id === 'vivaldi')].trigger('click')

  expect(app.get('.cams-notice').text()).toContain('모바일 환경에서는 재생이 안 될 수 있어요')
  expect(app.findAll('.pick')).toHaveLength(vivaldi.cams.length) // 캠 버튼은 하나도 죽이지 않는다
  // 다른 스키장에는 이 안내가 없다.
  await app.get('.topbar-back').trigger('click')
  await app.findAll('.resort-row')[0].trigger('click')
  expect(app.find('.cams-notice').exists()).toBe(false)
})

// 웰리힐리 공홈 '월별 운영일정' 달력(2026년 12월): 12/6~10 주간만.
// 2026-12-09 공지 「스노우파크 운영 안내」로 12/11 이후도 야간 미운영(별도 공지 시까지).
test('월별 운영일정이 지나간 날(12/7)에는 웰리힐리 상세의 야간이 미운영으로 보인다', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date('2026-12-07T10:00:00+09:00'))
  const app = mount(App)
  await app.findAll('.resort-row')[resorts.findIndex((r) => r.id === 'wellihilli')].trigger('click')

  expect(app.get('.plan-line').text()).toContain('오늘은 주간만 운영해요')
  const night = app.findAll('.hours > div').find((d) => d.text().includes('야간'))!
  expect(night.classes()).toContain('off')
  // 미운영 안내는 달력이 말해 준다('12월 4일부터'를 그대로 붙이지 않는다).
  expect(night.text()).not.toContain('12월 4일부터')
  expect(app.findAll('.hours-note').some((n) => n.text().includes('12월 운영일정'))).toBe(true)
})

test('12월 9일 공지 뒤에는 12/11에도 웰리힐리 상세의 야간이 꺼져 있다', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date('2026-12-11T10:00:00+09:00'))
  const app = mount(App)
  await app.findAll('.resort-row')[resorts.findIndex((r) => r.id === 'wellihilli')].trigger('click')

  expect(app.get('.plan-line').text()).toContain('오늘은 주간만 운영해요')
  const night = app.findAll('.hours > div').find((d) => d.text().includes('야간'))!
  expect(night.classes()).toContain('off')
  expect(night.text()).not.toContain('12월 4일부터')
})

// ───────── PC 2단 상세(용평 먼저 시험): 왼쪽 2/3 = 일러스트·슬로프·날씨·연락처, 오른쪽 1/3 = 라이브 캠 ─────────

test('detail: live cams sit in their own column (.detail-cams) after the main block, so mobile order stays hero → body → cams', async () => {
  const app = mount(App)
  await app.findAll('.resort-row')[0].trigger('click') // 모나용평

  const detail = app.get('.resort-detail')
  const parts = detail.element.children
  expect([...parts].map((el) => el.className.split(' ')[0])).toEqual(['detail-main', 'detail-cams'])
  expect(app.find('.detail-main .detail-hero').exists()).toBe(true)
  expect(app.find('.detail-main .detail-body .slope-info').exists()).toBe(true)
  expect(app.find('.detail-cams .cams-title').exists()).toBe(true)
  expect(app.find('.detail-cams .cam-picks').exists()).toBe(true)
  expect(app.find('.detail-main .cam-picks').exists()).toBe(false) // 캠 목록은 본문 안에 없다
  expect(app.find('.detail-main .cams-title').exists()).toBe(false)
})

test('detail: a resort with no cams still shows the "soon" notice inside .detail-cams', async () => {
  const noCam = resorts.findIndex((r) => !r.cams.length)
  expect(noCam).toBeGreaterThanOrEqual(0)
  const app = mount(App)
  const target = resorts.filter((r) => !r.cams.length)[0]
  await app.findAll('.resort-row').find((row) => row.text().includes(target.name))!.trigger('click')

  expect(app.find('.detail-cams .cams-soon').exists()).toBe(true)
  expect(app.find('.detail-main .cams-soon').exists()).toBe(false)
})

test('PC two-column layout applies to every resort detail (pc-split on the page and the detail), not to the list', async () => {
  const app = mount(App)
  expect(app.get('main').classes()).not.toContain('pc-split-page') // 목록 화면엔 붙지 않는다

  const rows = app.findAll('.resort-row')
  expect(rows).toHaveLength(resorts.length)
  for (let i = 0; i < rows.length; i++) {
    await app.findAll('.resort-row')[i].trigger('click')
    expect(app.get('.resort-detail').classes(), `${i}번째 스키장`).toContain('pc-split')
    expect(app.get('main').classes()).toContain('pc-split-page')
    expect(app.find('.detail-cams .cams-title').exists()).toBe(true) // 캠이 없는 곳도 오른쪽 칸에 안내가 들어간다
    expect(app.find('.detail-main .cams-title').exists()).toBe(false)
    await app.get('.topbar-back').trigger('click')
  }
  expect(app.get('main').classes()).not.toContain('pc-split-page')
})
