import { beforeEach, describe, expect, it } from 'vitest'
import { applyOrder, clearLocalOrder, loadLocalOrder, moveTo, saveLocalOrder } from './resortOrder'

const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
const ids = (list: { id: string }[]) => list.map((item) => item.id)

describe('applyOrder', () => {
  it('저장한 순서가 없으면 기본 순서 그대로', () => {
    expect(ids(applyOrder(items, null))).toEqual(['a', 'b', 'c'])
    expect(ids(applyOrder(items, []))).toEqual(['a', 'b', 'c'])
  })

  it('저장한 순서대로 앞에 놓는다', () => {
    expect(ids(applyOrder(items, ['c', 'a', 'b']))).toEqual(['c', 'a', 'b'])
  })

  it('새로 생긴 스키장은 뒤에, 없어진 id는 무시한다', () => {
    expect(ids(applyOrder(items, ['c', 'gone']))).toEqual(['c', 'a', 'b'])
  })

  it('원본 배열을 바꾸지 않는다', () => {
    applyOrder(items, ['c', 'b', 'a'])
    expect(ids(items)).toEqual(['a', 'b', 'c'])
  })
})

describe('moveTo', () => {
  it('항목을 원하는 칸으로 옮기고 사이 항목은 한 칸씩 민다', () => {
    expect(moveTo(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c'])
    expect(moveTo(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(moveTo(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'b', 'c'])
  })

  it('범위를 벗어나면 그대로이고 원본은 바뀌지 않는다', () => {
    const original = ['a', 'b']
    expect(moveTo(original, 0, 5)).toEqual(['a', 'b'])
    expect(moveTo(original, -1, 0)).toEqual(['a', 'b'])
    expect(original).toEqual(['a', 'b'])
  })
})

describe('local storage', () => {
  beforeEach(() => localStorage.clear())

  it('저장하고 다시 읽는다', () => {
    saveLocalOrder(['b', 'a'])
    expect(loadLocalOrder()).toEqual(['b', 'a'])
  })

  it('지우면 다시 읽을 때 null', () => {
    saveLocalOrder(['b', 'a'])
    clearLocalOrder()
    expect(loadLocalOrder()).toBeNull()
  })

  it('깨진 값은 null', () => {
    localStorage.setItem('ski-cctv-resort-order', '{oops')
    expect(loadLocalOrder()).toBeNull()
    localStorage.setItem('ski-cctv-resort-order', '[1,2]')
    expect(loadLocalOrder()).toBeNull()
  })
})
