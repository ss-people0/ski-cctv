import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const okJson = (data: unknown) => new Response(JSON.stringify(data), { status: 200 })

async function load() {
  vi.resetModules()
  return import('./account')
}

describe('account', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.unstubAllGlobals())

  it('로그인에 성공하면 세션을 저장하고 새로고침해도 유지한다', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okJson({ token: 't1', name: '홍길동', picture: 'https://x/p.png' })))
    const first = await load()
    expect(await first.signInWithCredential('google-token')).toBe(true)
    expect(first.user.value).toEqual({ token: 't1', name: '홍길동', picture: 'https://x/p.png' })

    const reloaded = await load()
    expect(reloaded.user.value?.token).toBe('t1')
  })

  it('서버가 거절하거나 네트워크가 끊기면 로그인하지 않는다', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 401 })))
    const { signInWithCredential, user } = await load()
    expect(await signInWithCredential('bad')).toBe(false)
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    expect(await signInWithCredential('bad')).toBe(false)
    expect(user.value).toBeNull()
  })

  it('https가 아닌 프로필 사진 주소는 버린다', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okJson({ token: 't1', name: 'a', picture: 'javascript:alert(1)' })))
    const { signInWithCredential, user } = await load()
    await signInWithCredential('g')
    expect(user.value?.picture).toBe('')
  })

  it('로그인 상태에서 순서를 서버에서 읽고 저장한다', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(okJson({ token: 't1', name: 'a', picture: '' })).mockResolvedValueOnce(okJson({ order: ['jisan', 'yongpyong'] })).mockResolvedValueOnce(okJson({ order: ['a'] }))
    vi.stubGlobal('fetch', fetchMock)
    const { signInWithCredential, fetchRemoteOrder, saveRemoteOrder } = await load()
    await signInWithCredential('g')
    expect(await fetchRemoteOrder()).toEqual(['jisan', 'yongpyong'])
    expect(await saveRemoteOrder(['a'])).toBe(true)
    const [, init] = fetchMock.mock.calls[2]
    expect(init.method).toBe('PUT')
    expect(init.headers.Authorization).toBe('Bearer t1')
    expect(init.body).toBe('{"order":["a"]}')
  })

  it('로그인 안 했으면 서버를 부르지 않는다', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { fetchRemoteOrder, saveRemoteOrder } = await load()
    expect(await fetchRemoteOrder()).toBeNull()
    expect(await saveRemoteOrder(['a'])).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('세션이 만료되면(401) 로그아웃된다', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(okJson({ token: 't1', name: 'a', picture: '' })).mockResolvedValueOnce(new Response('{}', { status: 401 })))
    const { signInWithCredential, fetchRemoteOrder, user } = await load()
    await signInWithCredential('g')
    expect(await fetchRemoteOrder()).toBeNull()
    expect(user.value).toBeNull()
    expect(localStorage.getItem('ski-cctv-session')).toBeNull()
  })
})
