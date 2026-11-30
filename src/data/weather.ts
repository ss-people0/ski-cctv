// Open-Meteo로 각 스키장 위치의 현재 날씨를 받아온다. 키 불필요, 비상업 무료.
// 데이터 라이선스 CC BY 4.0 → 화면에 "날씨: Open-Meteo" 표기.

import { iconFor, iconLabelFor, type IconFile } from './weatherIcons'

export interface Weather {
  temp: number // 섭씨 (반올림)
  code: number | null // Open-Meteo weather_code (없으면 null)
  isDay: boolean // 낮이면 true — 밤에는 맑음·구름 계열만 아이콘이 바뀐다
  icon: IconFile // 39종 전용 아이콘 파일 이름
  label: string // 한국어 상태 이름
}

// WMO weather code → 전용 아이콘 39종 중 하나 + 한글 이름(weather-map.json 그대로).
// 눈은 이제 약한 눈·눈·강한 눈·소낙눈이 서로 다른 그림이라 크기로도 구별된다.
function describe(code: number | null | undefined, isDay: boolean): { icon: IconFile; label: string } {
  return { icon: iconFor(code, isDay), label: iconLabelFor(code, isDay) }
}

// 주간 예보·시간대별 예보가 같은 매핑을 쓰도록 노출한다(주간 예보는 isDay=true).
export const describeWeather = describe

export function weatherFrom(code: number, temp: number, isDay: boolean): Weather {
  const d = describe(code, isDay)
  return { temp: Math.round(temp), code, isDay, icon: d.icon, label: d.label }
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
