import { mount } from '@vue/test-utils'
import { afterEach, expect, test, vi } from 'vitest'
import HlsPlayer from './HlsPlayer.vue'

afterEach(() => vi.useRealTimers())

const PROPS = { url: 'https://example.test/live.m3u8', playLimitSec: 15, label: '테스트 캠' }

async function playFor(continuous: boolean, seconds: number) {
  vi.useFakeTimers()
  const player = mount(HlsPlayer, { props: { ...PROPS, continuous } })
  await player.get('video').trigger('loadedmetadata') // 영상이 들어온 순간부터 시간을 잰다
  vi.advanceTimersByTime(seconds * 1000)
  await player.vm.$nextTick()
  return player
}

test('without continuous the preview ends after playLimitSec', async () => {
  const player = await playFor(false, 15)

  expect(player.emitted('end')).toHaveLength(1)
})

test('continuous keeps chaining 15-second segments and shows LIVE instead of a countdown', async () => {
  const player = await playFor(true, 60)

  expect(player.emitted('end')).toBeUndefined()
  expect(player.get('.countdown').text()).toContain('LIVE')
})

test('the loading card stays until the first frame arrives and then disappears', async () => {
  const player = mount(HlsPlayer, { props: PROPS })

  const card = player.get('.loading')
  expect(card.text()).toContain('영상을 불러오는 중이에요...')
  expect(card.text()).toContain('잠시만 기다려 주세요 (보통 3~10초)')
  expect(player.find('.spinner').exists()).toBe(true) // 회전 스피너
  expect(player.get('video').classes()).not.toContain('is-ready') // 영상은 아직 감춰 둔다

  await player.get('video').trigger('loadedmetadata') // 메타데이터만으로는 화면이 아직 없다
  expect(player.find('.loading').exists()).toBe(true)

  await player.get('video').trigger('loadeddata')
  expect(player.find('.loading').exists()).toBe(false)
  expect(player.get('video').classes()).toContain('is-ready')
  expect(player.emitted('ready')).toHaveLength(1)
})

test('playing also clears the loading card, and ready is reported only once', async () => {
  const player = mount(HlsPlayer, { props: PROPS })

  await player.get('video').trigger('playing')
  await player.get('video').trigger('loadeddata')

  expect(player.find('.loading').exists()).toBe(false)
  expect(player.emitted('ready')).toHaveLength(1)
})
