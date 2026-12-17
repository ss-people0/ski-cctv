// 구글 로그인 버튼(Google Identity Services). 메뉴를 처음 열 때만 스크립트를 불러온다.
const GSI_SRC = 'https://accounts.google.com/gsi/client'

interface GoogleIdApi {
  initialize(config: { client_id: string; callback: (response: { credential?: string }) => void }): void
  renderButton(parent: HTMLElement, options: Record<string, string | number>): void
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdApi } }
  }
}

let scriptReady: Promise<GoogleIdApi> | null = null

function loadGoogleScript(): Promise<GoogleIdApi> {
  if (scriptReady) return scriptReady
  scriptReady = new Promise<GoogleIdApi>((resolve, reject) => {
    const existing = window.google?.accounts.id
    if (existing) return resolve(existing)
    const script = document.createElement('script')
    script.src = GSI_SRC
    script.async = true
    script.onload = () => {
      const api = window.google?.accounts.id
      return api ? resolve(api) : reject(new Error('google script loaded without api'))
    }
    script.onerror = () => reject(new Error('google script failed to load'))
    document.head.append(script)
  }).catch((error: unknown) => {
    scriptReady = null // 다음에 메뉴를 열 때 다시 시도할 수 있게
    throw error
  })
  return scriptReady
}

/** parent 안에 구글 로그인 버튼을 그린다. 로그인되면 onCredential(구글 ID 토큰)을 부른다. 불러오기에 실패하면 false. */
export async function renderGoogleButton(parent: HTMLElement, clientId: string, onCredential: (credential: string) => void, dark = false, width = 240): Promise<boolean> {
  try {
    const api = await loadGoogleScript()
    api.initialize({ client_id: clientId, callback: ({ credential }) => credential && onCredential(credential) })
    // 야간 모드에서는 검은 버튼(흰 버튼은 어두운 메뉴에서 눈에 띄게 튄다)
    api.renderButton(parent, { type: 'standard', theme: dark ? 'filled_black' : 'outline', size: 'large', text: 'signin_with', shape: 'pill', locale: 'ko', width: Math.min(400, Math.max(200, Math.floor(width))) })
    return true
  } catch {
    return false
  }
}
