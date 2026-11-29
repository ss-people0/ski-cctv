// Open-Meteo 한 번의 호출로 현재·시간대별·일별 예보를 모두 받아 스키장별로 캐시한다.
// 상단 날씨 칩·주간 날씨 바·상세·시간대별·일주일 목록이 이 한 응답을 같이 쓴다.
// 데이터는 기상모델 예보이며 슬로프 현장 실측이 아니다. 출처 표기: Open-Meteo(CC BY 4.0).

export interface CurrentNow {
  time: string // KST "YYYY-MM-DDTHH:mm"
  temp: number | null
  feels: number | null
  humidity: number | null
  isDay: boolean
  code: number | null
  snowfall: number | null // cm (직전 1시간)
  wind: number | null // m/s
  windDir: number | null // 도
  gust: number | null // m/s
}

export interface HourPoint {
  time: string
  temp: number | null
  feels: number | null
  pop: number | null // 강수확률 %
  snow: number | null // cm
  snowDepthCm: number | null // 지면 적설(m → cm)
  code: number | null
  isDay: boolean
  wind: number | null
  gust: number | null
  visibilityM: number | null
}

export interface DayPoint {
  date: string // KST "YYYY-MM-DD"
  code: number | null
  max: number | null
  min: number | null
  feelsMax: number | null
  feelsMin: number | null
  pop: number | null
  snow: number | null // 일 합계 cm
  wind: number | null
  gust: number | null
  sunrise: string | null
  sunset: string | null
}

export interface Forecast {
  fetchedAt: number
  current: CurrentNow
  hourly: HourPoint[]
  daily: DayPoint[]
}

export const CACHE_MS = 30 * 60 * 1000
const CACHE_VERSION = 1 // 응답 구조를 넓히면 올린다 → 옛 캐시는 자동으로 버려진다
const cacheKey = (id: string) => `forecast:v${CACHE_VERSION}:${id}`

const CURRENT = 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,precipitation,snowfall,wind_speed_10m,wind_direction_10m,wind_gusts_10m'
const HOURLY = 'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation_probability,precipitation,snowfall,snow_depth,weather_code,is_day,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility'
const DAILY = 'weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,precipitation_probability_max,precipitation_sum,snowfall_sum,wind_speed_10m_max,wind_gusts_10m_max,sunrise,sunset'

export const forecastUrl = (lat: number, lon: number) =>
  `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
  `&current=${CURRENT}&hourly=${HOURLY}&daily=${DAILY}` +
  `&forecast_days=7&timezone=Asia%2FSeoul&temperature_unit=celsius&wind_speed_unit=ms&precipitation_unit=mm`

type Col = (number | string | null)[] | undefined
const num = (col: Col, i: number): number | null => {
  const v = col?.[i]
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}
const str = (col: Col, i: number): string | null => {
  const v = col?.[i]
  return typeof v === 'string' ? v : null
}

// 응답을 화면용 구조로 바꾼다. 빠진 값은 null로 두고 절대 만들어 내지 않는다.
export function parseForecast(raw: unknown, fetchedAt: number): Forecast | null {
  const d = raw as {
    current?: Record<string, number | string | null>
    hourly?: Record<string, Col>
    daily?: Record<string, Col>
  }
  const c = d?.current
  const h = d?.hourly
  const dl = d?.daily
  if (!c || !h?.time || !dl?.time || typeof c.time !== 'string') return null
  const cn = (k: string) => (typeof c[k] === 'number' ? (c[k] as number) : null)
  const depthCm = (i: number) => {
    const m = num(h.snow_depth, i)
    return m === null ? null : Math.round(m * 1000) / 10 // m → cm, 소수 1자리
  }
  return {
    fetchedAt,
    current: {
      time: c.time,
      temp: cn('temperature_2m'),
      feels: cn('apparent_temperature'),
      humidity: cn('relative_humidity_2m'),
      isDay: c.is_day === 1,
      code: cn('weather_code'),
      snowfall: cn('snowfall'),
      wind: cn('wind_speed_10m'),
      windDir: cn('wind_direction_10m'),
      gust: cn('wind_gusts_10m'),
    },
    hourly: h.time.map((t, i) => ({
      time: String(t),
      temp: num(h.temperature_2m, i),
      feels: num(h.apparent_temperature, i),
      pop: num(h.precipitation_probability, i),
      snow: num(h.snowfall, i),
      snowDepthCm: depthCm(i),
      code: num(h.weather_code, i),
      isDay: num(h.is_day, i) === 1,
      wind: num(h.wind_speed_10m, i),
      gust: num(h.wind_gusts_10m, i),
      visibilityM: num(h.visibility, i),
    })),
    daily: dl.time.map((t, i) => ({
      date: String(t),
      code: num(dl.weather_code, i),
      max: num(dl.temperature_2m_max, i),
      min: num(dl.temperature_2m_min, i),
      feelsMax: num(dl.apparent_temperature_max, i),
      feelsMin: num(dl.apparent_temperature_min, i),
      pop: num(dl.precipitation_probability_max, i),
      snow: num(dl.snowfall_sum, i),
      wind: num(dl.wind_speed_10m_max, i),
      gust: num(dl.wind_gusts_10m_max, i),
      sunrise: str(dl.sunrise, i),
      sunset: str(dl.sunset, i),
    })),
  }
}

// 신규 필드가 없는 옛 캐시/깨진 캐시는 못 쓴다.
const isUsable = (f: unknown): f is Forecast => {
  const x = f as Forecast | null
  return (
    !!x &&
    typeof x.fetchedAt === 'number' &&
    Array.isArray(x.daily) &&
    x.daily.length > 0 &&
    'snow' in x.daily[0] &&
    Array.isArray(x.hourly) &&
    x.hourly.length > 0 &&
    'visibilityM' in x.hourly[0] &&
    !!x.current
  )
}

export function readCache(id: string): Forecast | null {
  try {
    const f = JSON.parse(localStorage.getItem(cacheKey(id)) ?? 'null')
    return isUsable(f) ? f : null
  } catch {
    return null
  }
}
function writeCache(id: string, f: Forecast) {
  try {
    localStorage.setItem(cacheKey(id), JSON.stringify(f))
  } catch {
    /* 저장 공간이 없거나 막혀 있어도 화면은 그대로 동작 */
  }
}

export const isFresh = (f: Forecast, now = Date.now()) => now - f.fetchedAt < CACHE_MS

const inflight = new Map<string, Promise<Forecast | null>>()

// 유효한 캐시가 있으면 호출하지 않고, 같은 스키장의 진행 중 요청은 공유한다.
// 호출이 실패하면 null(캐시는 readCache로 따로 꺼내 "최신 아님"으로 보여 준다).
export function getForecast(id: string, lat: number, lon: number, force = false): Promise<Forecast | null> {
  if (!force) {
    const cached = readCache(id)
    if (cached && isFresh(cached)) return Promise.resolve(cached)
  }
  const running = inflight.get(id)
  if (running) return running
  const job = (async () => {
    if (typeof fetch !== 'function') return null
    try {
      const res = await fetch(forecastUrl(lat, lon))
      if (!res.ok) return null
      const f = parseForecast(await res.json(), Date.now())
      if (f) writeCache(id, f)
      return f
    } catch {
      return null
    } finally {
      inflight.delete(id)
    }
  })()
  inflight.set(id, job)
  return job
}

// ── 화면용 계산 (모두 한국 시간 문자열 기준 — 기기 시간대와 무관) ──

export const nowKstHour = (now = Date.now()) => new Date(now + 9 * 3600_000).toISOString().slice(0, 13) // "YYYY-MM-DDTHH"
export const todayKstDate = (now = Date.now()) => nowKstHour(now).slice(0, 10)

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']
export const weekdayOf = (date: string) => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]

// 오늘 이후의 날짜만, 최대 7일.
export const weekDays = (f: Forecast, now = Date.now()) => f.daily.filter((d) => d.date >= todayKstDate(now)).slice(0, 7)

// 지금 시각 이후 24시간. 날짜가 바뀌는 첫 칸에는 dayLabel을 붙인다(자정 넘김 혼동 방지).
export function nextHours(f: Forecast, now = Date.now()): (HourPoint & { dayLabel: string | null })[] {
  const from = nowKstHour(now)
  const today = from.slice(0, 10)
  const list = f.hourly.filter((p) => p.time.slice(0, 13) >= from).slice(0, 24)
  return list.map((p, i) => {
    const date = p.time.slice(0, 10)
    const startsNewDay = i === 0 ? date !== today : date !== list[i - 1].time.slice(0, 10)
    const dayLabel = startsNewDay ? `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))} ${weekdayOf(date)}` : null
    return { ...p, dayLabel }
  })
}

// 바람 방향(도, 바람이 불어오는 쪽) → 8방위
const COMPASS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서']
export const windDirText = (deg: number | null) => (deg === null ? null : `${COMPASS[Math.round(deg / 45) % 8]}풍`)

// 오늘(또는 지금)에 해당하는 시간대 값(적설 깊이·가시거리)
export const hourAt = (f: Forecast, now = Date.now()) => {
  const from = nowKstHour(now)
  return f.hourly.find((p) => p.time.slice(0, 13) === from) ?? null
}
