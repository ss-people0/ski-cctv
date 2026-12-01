import { mount } from '@vue/test-utils'
import { expect, test } from 'vitest'
import type { SlopeBoard } from '../data/slopeStatus'
import SlopeStatusCard from './SlopeStatusCard.vue'

const board: SlopeBoard = {
  openCount: 1,
  total: 3,
  groups: [
    { level: '초급', chips: [{ name: '옐로우', status: 'upcoming', nightOnly: false }] },
    {
      level: '상급',
      chips: [
        { name: '뉴레드', status: 'open', nightOnly: true },
        { name: '레드', status: 'closed', nightOnly: false },
      ],
    },
  ],
  hours: [
    { label: '주간', value: '08:30~16:30', off: false },
    { label: '야간', value: '19:00~23:00', off: true },
  ],
  preseason: false,
}

test('shows open/total count, level labels, status chips with text labels, legend and hours', () => {
  const card = mount(SlopeStatusCard, { props: { board, upcomingLines: [] } })

  expect(card.get('.slope-count').text()).toBe('1 / 3개 개방')
  expect(card.findAll('.level').map((l) => l.text())).toEqual(['초급', '상급'])
  expect(card.findAll('.chips .chip').map((c) => c.classes()[1])).toEqual(['upcoming', 'open', 'closed'])
  expect(card.get('.chip.open').text()).toContain('개방') // 색 말고 글자로도 상태를 알 수 있다
  expect(card.get('.chip.open').text()).toContain('🌙')
  expect(card.findAll('.legend li')).toHaveLength(4)
  expect(card.findAll('.hours > div').map((h) => h.text())).toEqual(['주간08:30~16:30', '야간19:00~23:00미운영'])
})

test('all slopes open says so instead of a fraction', () => {
  const card = mount(SlopeStatusCard, { props: { board: { ...board, openCount: 3 }, upcomingLines: [] } })
  expect(card.get('.slope-count').text()).toBe('전 슬로프 개방')
})

test('starts collapsed (count, bar and hours only); one toggle shows chips and legend; re-entering starts collapsed again', async () => {
  const card = mount(SlopeStatusCard, { props: { board, upcomingLines: [] }, attachTo: document.body }) // isVisible은 문서에 붙어야 판정된다
  const head = card.get('button.slope-head')
  expect(head.attributes('aria-expanded')).toBe('false') // 들어올 때마다 접힌 상태
  expect(card.get('.slope-list').isVisible()).toBe(false)
  expect(card.get('.slope-count').isVisible()).toBe(true)
  expect(card.get('.progress').isVisible()).toBe(true)
  expect(card.get('.hours').isVisible()).toBe(true)

  await head.trigger('click')

  expect(head.attributes('aria-expanded')).toBe('true')
  expect(card.get('.slope-list').isVisible()).toBe(true)
  card.unmount() // 뒤로 가기

  const again = mount(SlopeStatusCard, { props: { board, upcomingLines: [] } }) // 다시 들어오기
  expect(again.get('button.slope-head').attributes('aria-expanded')).toBe('false')
})

test('shows the night operation start line with the moon when given', () => {
  const card = mount(SlopeStatusCard, { props: { board, upcomingLines: [], nightLine: '야간 운영 12월 4일 시작' } })
  expect(card.get('.slope-upcoming.night').text()).toContain('🌙')
  expect(card.get('.slope-upcoming.night').text()).toContain('12월 4일 시작')
  const plain = mount(SlopeStatusCard, { props: { board, upcomingLines: [] } })
  expect(plain.find('.slope-upcoming.night').exists()).toBe(false)
})

test('without board data shows the placeholder and still shows upcoming lines', () => {
  const card = mount(SlopeStatusCard, { props: { board: null, upcomingLines: ['옐로우 11월 27일 08:30 오픈 예정'] } })
  expect(card.classes()).toContain('empty')
  expect(card.text()).toContain('정보가 없어요')
  expect(card.get('.slope-upcoming').text()).toContain('11월 27일')
})

test('no collection yet (pre-season) still uses the normal format: 0 / N, bar, closed chips and legend', () => {
  const notCollected: SlopeBoard = {
    openCount: 0,
    total: 2,
    groups: [
      { level: '초급', chips: [{ name: 'I', status: 'closed', nightOnly: false }] },
      { level: '중급', chips: [{ name: 'F', status: 'closed', nightOnly: false }] },
    ],
    hours: [],
    preseason: true,
  }
  const card = mount(SlopeStatusCard, { props: { board: notCollected, hours: [{ label: '주간', value: '09:00~17:00' }], upcomingLines: [] } })
  expect(card.get('.slope-count').text()).toBe('0 / 2개 개방')
  expect(card.findAll('.chips .chip').map((c) => c.classes()[1])).toEqual(['closed', 'closed'])
  expect(card.get('.chip.closed').text()).toContain('–')
  expect(card.get('.chip.closed').text()).toContain('미개방')
  expect(card.find('.progress').exists()).toBe(true)
  expect(card.find('.legend').exists()).toBe(true)
  expect(card.get('.preseason').text()).toContain('시즌 오픈 전')
  expect(card.find('.hours').exists()).toBe(true) // 손으로 넣은 공식 운영시간은 그대로
})

test('yesterday\'s values carry their date, and the promise of a morning refresh is not kept after 8am', () => {
  const yesterday = { ...board, asOf: '2026-11-30' }
  const lateMorning = new Date('2026-12-01T02:21:00Z') // 12-01 11:21 KST
  const card = mount(SlopeStatusCard, { props: { board: yesterday, upcomingLines: [], now: lateMorning } })
  expect(card.get('.preseason').text()).toBe('어제(11월 30일) 기준 현황이에요. 오늘 현황은 아직 안 올라왔어요.')
  // 아침 8시 전에 열면 오늘 값이 아침에 바뀐다고 알려 준다.
  const early = mount(SlopeStatusCard, { props: { board: yesterday, upcomingLines: [], now: new Date('2026-11-30T22:30:00Z') } })
  expect(early.get('.preseason').text()).toContain('아침 8시쯤 바뀌어요')
  // 오늘 값이면 기준일 안내가 없다.
  const fresh = mount(SlopeStatusCard, { props: { board, upcomingLines: [], now: lateMorning } })
  expect(fresh.find('.preseason').exists()).toBe(false)
})

test('a board whose official feed has no open values says so instead of claiming all closed', () => {
  const unverified: SlopeBoard = {
    openCount: 0,
    total: 2,
    groups: [{ level: '초심', chips: [{ name: '블루스', status: 'unknown', nightOnly: false }, { name: '발라드', status: 'unknown', nightOnly: false }] }],
    hours: [],
    preseason: false,
  }
  const card = mount(SlopeStatusCard, { props: { board: unverified, upcomingLines: [] } })
  expect(card.get('.slope-count').text()).toBe('0 / 2개 개방')
  expect(card.get('.preseason').text()).toContain('개방 값이 아직 없어요')
  expect(card.findAll('.chips .chip').map((c) => c.classes()[1])).toEqual(['unknown', 'unknown'])
})

test('pre-season board says the season has not opened and has no hours', () => {
  const card = mount(SlopeStatusCard, { props: { board: { ...board, openCount: 0, hours: [], preseason: true }, upcomingLines: [] } })
  expect(card.get('.slope-count').text()).toBe('0 / 3개 개방')
  expect(card.get('.preseason').text()).toContain('시즌 오픈 전')
  expect(card.find('.hours').exists()).toBe(false)
})

test('hours show a smaller note (why it is off) and the timetable basis under the grid', () => {
  const card = mount(SlopeStatusCard, {
    props: {
      board: null,
      hours: [{ label: '야간', value: '18:30~22:00', off: true, note: '개장 후' }],
      hoursNote: '전시즌(25/26) 공식 운영시간 기준 · 26/27 운영시간은 아직 공지 전이에요',
      season: '12월 중 개장 예정',
      upcomingLines: [],
    },
  })
  expect(card.get('.hours > div').text()).toContain('야간')
  expect(card.get('.hours > div').text()).toContain('미운영 · 개장 후')
  expect(card.get('.hours > div').classes()).toContain('off')
  expect(card.get('.hours-note').text()).toContain('전시즌(25/26)')
})

test('an off line carries when it starts (offNote), and that note goes away once the band is on', () => {
  const off = mount(SlopeStatusCard, {
    props: {
      board: null,
      hours: [
        { label: '주간', value: '08:30~16:30', off: false },
        { label: '야간', value: '18:00~22:00', off: true, from: '2026-12-04', offNote: '12월 4일부터' },
      ],
      upcomingLines: [],
    },
  })
  expect(off.findAll('.hours > div').map((row) => row.text())).toEqual(['주간08:30~16:30', '야간18:00~22:00미운영 · 12월 4일부터'])
  const on = mount(SlopeStatusCard, {
    props: { board: null, hours: [{ label: '야간', value: '18:00~22:00', off: false, from: '2026-12-04', offNote: '12월 4일부터' }], upcomingLines: [] },
  })
  expect(on.get('.hours > div').text()).toBe('야간18:00~22:00') // 켜지면 미운영·시작 안내가 모두 사라진다
})

test('without a basis note there is no note line', () => {
  const card = mount(SlopeStatusCard, { props: { board, upcomingLines: [] } })
  expect(card.find('.hours-note').exists()).toBe(false)
})

test('a board filled from the opening notice says so, and the promo line is highlighted', () => {
  const card = mount(SlopeStatusCard, {
    props: {
      board: { ...board, openCount: 3, byNotice: true },
      promo: '11월 29일~드래곤 슬로프 개장 전까지 리프트·장비 대여 50% 할인',
      upcomingLines: [],
    },
  })
  expect(card.get('.preseason').text()).toContain('개장 공지 기준')
  expect(card.get('.promo').text()).toContain('50% 할인')
  expect(card.find('.promo').exists()).toBe(true)
})

test('without a promo there is no promo line', () => {
  const card = mount(SlopeStatusCard, { props: { board, upcomingLines: [] } })
  expect(card.find('.promo').exists()).toBe(false)
})
