// 기상청 특보(대설·한파·강풍 …)를 상세 일러스트 경보 띠와 목록 카드 문구로 보여 주기 위한 데이터 계층.
// 특보 자체는 기상청 API허브(키 필요)에서 Actions가 받아 public/data/alerts.json 에 써 두는 구조다.
// 파일이 비어 있거나 낡았으면 띠는 뜨지 않는다 — 해제된 특보를 계속 보여 주는 것보다 안전하다.
// 기준 문구는 기상청 '기상특보 발표기준'(weather.go.kr/w/forecast/guide/standard.do) 원문에서 옮겼다.

export type AlertLevel = 'preliminary' | 'watch' | 'warning' // 예비특보(발효 전 예고) | 주의보 | 경보
export type AlertKind = 'snow' | 'cold' | 'wind' | 'rain' | 'dry' | 'heat' | 'dust' | 'fog' | 'typhoon'

export interface WeatherAlert {
  resortId: string
  kind: AlertKind
  level: AlertLevel
  issuedAt: string | null // 기상청 발표 시각(KST, "YYYY-MM-DDTHH:mm")
  zone?: string // 특보 구역 이름(예: 강원 평창군) — 있으면 문구에 넣는다
  startsAt?: string // 예비특보만: 발효 예정 시간대 문구(예: '11월 30일 새벽(0~6시)')
}

export interface AlertsFile {
  updatedAt: string | null // 수집 시각 ISO. null이면 아직 수집된 적 없음
  alerts: WeatherAlert[]
}

// 수집이 이 시간 넘게 멈췄으면 지금 상태를 모르는 것이므로 띠를 숨긴다.
export const ALERT_STALE_MS = 3 * 60 * 60 * 1000

// 순서 = 같은 단계일 때 앞에 보여 주는 순서(스키장에 영향이 큰 것부터).
const KINDS: Record<AlertKind, { name: string; watch: string | null; warning: string | null }> = {
  snow: { name: '대설', watch: '24시간 동안 눈 5cm 이상 예상', warning: '24시간 동안 눈 20cm 이상(산지 30cm 이상) 예상' },
  cold: {
    name: '한파',
    watch: '아침 최저기온이 전날보다 10℃ 이상 떨어져 3℃ 이하(평년보다 3℃ 이상 낮음)이거나 -12℃ 이하가 2일 이상 예상',
    warning: '아침 최저기온이 전날보다 15℃ 이상 떨어져 3℃ 이하(평년보다 3℃ 이상 낮음)이거나 -15℃ 이하가 2일 이상 예상',
  },
  wind: {
    name: '강풍',
    watch: '풍속 14m/s 이상 또는 순간풍속 20m/s 이상 예상(산지 17m/s·25m/s)',
    warning: '풍속 21m/s 이상 또는 순간풍속 26m/s 이상 예상(산지 24m/s·30m/s)',
  },
  rain: { name: '호우', watch: '3시간 60mm 이상 또는 12시간 110mm 이상 예상', warning: '3시간 90mm 이상 또는 12시간 180mm 이상 예상' },
  typhoon: {
    name: '태풍',
    watch: '태풍으로 강풍·풍랑·호우·폭풍해일이 주의보 기준에 도달할 것으로 예상',
    warning: '태풍으로 강풍·풍랑·폭풍해일이 경보 기준에 도달하거나 총 강우량 200mm 이상 예상',
  },
  dry: { name: '건조', watch: '실효습도 35% 이하가 2일 이상 예상', warning: '실효습도 25% 이하가 2일 이상 예상' },
  heat: { name: '폭염', watch: '일 최고 체감온도 33℃ 이상이 2일 이상 예상', warning: '일 최고 체감온도 35℃ 이상이 2일 이상 예상' },
  dust: { name: '황사', watch: null, warning: '1시간 평균 미세먼지(PM-10) 800㎍/㎥ 이상이 2시간 이상 예상' },
  fog: { name: '안개', watch: null, warning: null }, // 발표기준 원문을 확인하지 못해 수치를 적지 않는다
}
const KIND_ORDER = Object.keys(KINDS) as AlertKind[]
const LEVEL_NAME: Record<AlertLevel, string> = { preliminary: '예비특보', watch: '주의보', warning: '경보' }
const LEVEL_RANK: Record<AlertLevel, number> = { warning: 0, watch: 1, preliminary: 2 } // 작을수록 먼저

export async function loadAlerts(baseUrl: string): Promise<AlertsFile> {
  const empty: AlertsFile = { updatedAt: null, alerts: [] }
  if (typeof fetch !== 'function') return empty
  try {
    const res = await fetch(`${baseUrl}data/alerts.json`, { cache: 'no-store' })
    if (!res.ok) return empty
    const data = (await res.json()) as Partial<AlertsFile>
    return { updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : null, alerts: Array.isArray(data.alerts) ? data.alerts : [] }
  } catch {
    return empty // 파일 없음·네트워크 실패 → 띠만 안 뜨고 페이지는 그대로
  }
}

// 그 스키장의 현재 특보 전부. 경보 → 주의보 → 예비특보 순, 같은 단계면 KIND_ORDER 순.
export function alertsFor(file: AlertsFile, resortId: string, now = Date.now()): WeatherAlert[] {
  if (!file.updatedAt || now - Date.parse(file.updatedAt) > ALERT_STALE_MS) return []
  const rank = (a: WeatherAlert) => LEVEL_RANK[a.level] * 100 + KIND_ORDER.indexOf(a.kind)
  return file.alerts
    .filter((a) => a.resortId === resortId && a.kind in KINDS && a.level in LEVEL_RANK)
    .sort((a, b) => rank(a) - rank(b))
}

// 가장 높은 단계(경보 빨강 / 주의보 초록 / 예비특보 노랑을 정하는 값)
export const topLevel = (list: WeatherAlert[]): AlertLevel => list.reduce<AlertLevel>((top, a) => (LEVEL_RANK[a.level] < LEVEL_RANK[top] ? a.level : top), 'preliminary')

export const alertTitle = (a: WeatherAlert) => `${KINDS[a.kind].name}${LEVEL_NAME[a.level]}` // 대설주의보 · 강풍예비특보

// 띠에 흐르는 한 문장(길어도 흘러가며 끝까지 보인다).
export function alertText(a: WeatherAlert): string {
  const when = a.issuedAt ? ` · 기상청 ${Number(a.issuedAt.slice(5, 7))}월 ${Number(a.issuedAt.slice(8, 10))}일 ${a.issuedAt.slice(11, 16)} 발표` : ''
  const zone = a.zone ? `${a.zone} ` : ''
  if (a.level === 'preliminary') return `${zone}${alertTitle(a)}${a.startsAt ? ` · ${a.startsAt} 발효 예정` : ' · 발효 예정'}${when} · 출처 기상청`
  const rule = KINDS[a.kind][a.level]
  return `${zone}${alertTitle(a)} 발효 중${rule ? ` · ${rule}` : ''}${when} · 출처 기상청`
}

// 목록 카드의 작은 문구. 발효 중인 특보가 있으면 그것만(예비특보는 상세 띠에서 보여 준다), 없으면 예비특보.
//  한 건: "대설주의보 발효중" / "대설경보 발효중" / "강풍예비특보". 여러 건: "대설·한파특보 발효중"(예비만이면 "대설·한파 예비특보"),
//  종류가 셋 이상이면 "대설·한파 외 1건 특보 발효중". 색은 가장 심한 단계.
export function alertSummary(list: WeatherAlert[]): string {
  const inEffect = list.filter((a) => a.level !== 'preliminary')
  const shown = inEffect.length ? inEffect : list
  if (shown.length === 1) return `${alertTitle(shown[0])}${inEffect.length ? ' 발효중' : ''}`
  const names = [...new Set(shown.map((a) => KINDS[a.kind].name))]
  const head = names.slice(0, 2).join('·') + (names.length > 2 ? ` 외 ${names.length - 2}건` : '')
  return inEffect.length ? `${head}${names.length > 2 ? ' ' : ''}특보 발효중` : `${head} 예비특보`
}
