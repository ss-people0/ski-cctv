// Open-Meteo로 각 스키장 위치의 현재 날씨를 받아온다. 키 불필요, 비상업 무료.
// 데이터 라이선스 CC BY 4.0 → 화면에 "날씨: Open-Meteo" 표기.

export interface Weather {
  temp: number // 섭씨 (반올림)
  icon: string // 이모지
  label: string // 한국어 설명
}

// 눈은 모두 ❄️ — 🌨️는 작게 보면 비(🌧️)와 구별이 안 된다(사용자 지적 2026-11-29).
// WMO weather code → 아이콘/설명. (낮/밤 구분은 맑음·구름 계열만)
function describe(code: number, isDay: boolean): { icon: string; label: string } {
  if (code === 0) return { icon: isDay ? '☀️' : '🌙', label: '맑음' }
  if (code === 1) return { icon: isDay ? '🌤️' : '🌙', label: '대체로 맑음' }
  if (code === 2) return { icon: isDay ? '⛅' : '☁️', label: '부분적으로 흐림' }
  if (code === 3) return { icon: '☁️', label: '흐림' }
  if (code === 45 || code === 48) return { icon: '🌫️', label: '안개' }
  if (code >= 51 && code <= 55) return { icon: '🌦️', label: '이슬비' }
  if (code === 56 || code === 57) return { icon: '🌧️', label: '어는 이슬비' }
  if (code >= 61 && code <= 65) return { icon: '🌧️', label: '비' }
  if (code === 66 || code === 67) return { icon: '🌧️', label: '어는 비' }
  if (code >= 71 && code <= 75) return { icon: '❄️', label: '눈' }
  if (code === 77) return { icon: '❄️', label: '눈 알갱이' }
  if (code >= 80 && code <= 82) return { icon: '🌧️', label: '소나기' }
  if (code === 85 || code === 86) return { icon: '❄️', label: '소낙눈' }
  if (code >= 95) return { icon: '⛈️', label: '뇌우' }
  return { icon: '🌡️', label: '날씨' }
}

// 주간 예보·시간대별 예보가 같은 매핑을 쓰도록 노출한다(주간 예보는 isDay=true).
export const describeWeather = describe

export function weatherFrom(code: number, temp: number, isDay: boolean): Weather {
  const d = describe(code, isDay)
  return { temp: Math.round(temp), icon: d.icon, label: d.label }
}

// 실패하거나 fetch가 없으면 null → 날씨 칩만 안 보이고 페이지는 그대로.
export async function fetchWeather(lat: number, lon: number): Promise<Weather | null> {
  if (typeof fetch !== 'function') return null
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      `&current=temperature_2m,weather_code,is_day&timezone=Asia%2FSeoul`
    const res = await fetch(url)
    if (!res.ok) return null
    const data = (await res.json()) as {
      current?: { temperature_2m?: number; weather_code?: number; is_day?: number }
    }
    const c = data.current
    if (!c || typeof c.temperature_2m !== 'number' || typeof c.weather_code !== 'number') return null
    return weatherFrom(c.weather_code, c.temperature_2m, c.is_day === 1)
  } catch {
    return null
  }
}
