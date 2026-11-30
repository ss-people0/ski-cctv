// 사용자가 만든 전용 날씨 아이콘 39종(128×128 투명 WebP).
// 파일은 `public/weather-icons/`에 그대로 두고, 고른 파일 이름만 화면에 넘긴다.
// 매핑은 사용자가 준 `weather-map.json`과 같다 — Open-Meteo weather_code 29개 + 0/1/2 야간 대체 3개.
// 디자인을 새로 그리거나 색을 바꾸지 않는다. 아이콘 이름(한글)도 그 파일의 이름을 그대로 쓴다.

export const ICON_DIR = 'weather-icons/'
export const FALLBACK_ICON = '38-unknown.webp'

// 39종 전체 — 한 파일도 빠지지 않았는지 테스트가 이 목록으로 확인한다.
export const ICON_FILES = [
  '01-clear.webp',
  '02-mostly-clear.webp',
  '03-partly-cloudy.webp',
  '04-overcast.webp',
  '05-fog.webp',
  '06-rime-fog.webp',
  '07-clear-night.webp',
  '08-mostly-clear-night.webp',
  '09-partly-cloudy-night.webp',
  '10-drizzle-light.webp',
  '11-drizzle.webp',
  '12-drizzle-heavy.webp',
  '13-rain-light.webp',
  '14-rain.webp',
  '15-rain-heavy.webp',
  '16-showers-light.webp',
  '17-showers.webp',
  '18-showers-heavy.webp',
  '19-freezing-drizzle-light.webp',
  '20-freezing-drizzle-heavy.webp',
  '21-freezing-rain-light.webp',
  '22-freezing-rain-heavy.webp',
  '23-snow-light.webp',
  '24-snow.webp',
  '25-snow-heavy.webp',
  '26-snow-grains.webp',
  '27-snow-showers-light.webp',
  '28-snow-showers-heavy.webp',
  '29-sleet.webp',
  '30-thunderstorm.webp',
  '31-thunderstorm-heavy.webp',
  '32-thunderstorm-hail.webp',
  '33-strong-wind.webp',
  '34-wind-gust.webp',
  '35-blizzard.webp',
  '36-extreme-cold.webp',
  '37-low-visibility.webp',
  '38-unknown.webp',
  '39-hail.webp',
] as const
export type IconFile = (typeof ICON_FILES)[number]

// 아이콘마다의 한글 이름(weather-map.json `name`). 상세 날씨의 상태 문구·화면 낭독 문구로 쓴다.
export const ICON_LABELS: Record<IconFile, string> = {
  '01-clear.webp': '맑음',
  '02-mostly-clear.webp': '대체로 맑음',
  '03-partly-cloudy.webp': '구름 조금',
  '04-overcast.webp': '흐림',
  '05-fog.webp': '안개',
  '06-rime-fog.webp': '착빙 안개',
  '07-clear-night.webp': '맑은 밤',
  '08-mostly-clear-night.webp': '대체로 맑은 밤',
  '09-partly-cloudy-night.webp': '구름 있는 밤',
  '10-drizzle-light.webp': '약한 이슬비',
  '11-drizzle.webp': '이슬비',
  '12-drizzle-heavy.webp': '강한 이슬비',
  '13-rain-light.webp': '약한 비',
  '14-rain.webp': '비',
  '15-rain-heavy.webp': '강한 비',
  '16-showers-light.webp': '약한 소나기',
  '17-showers.webp': '소나기',
  '18-showers-heavy.webp': '강한 소나기',
  '19-freezing-drizzle-light.webp': '약한 어는 이슬비',
  '20-freezing-drizzle-heavy.webp': '강한 어는 이슬비',
  '21-freezing-rain-light.webp': '약한 어는 비',
  '22-freezing-rain-heavy.webp': '강한 어는 비',
  '23-snow-light.webp': '약한 눈',
  '24-snow.webp': '눈',
  '25-snow-heavy.webp': '강한 눈',
  '26-snow-grains.webp': '눈 알갱이',
  '27-snow-showers-light.webp': '약한 소낙눈',
  '28-snow-showers-heavy.webp': '강한 소낙눈',
  '29-sleet.webp': '진눈깨비',
  '30-thunderstorm.webp': '천둥번개',
  '31-thunderstorm-heavy.webp': '강한 뇌우',
  '32-thunderstorm-hail.webp': '우박 동반 뇌우',
  '33-strong-wind.webp': '강풍',
  '34-wind-gust.webp': '돌풍',
  '35-blizzard.webp': '눈보라',
  '36-extreme-cold.webp': '혹한',
  '37-low-visibility.webp': '시야 불량',
  '38-unknown.webp': '날씨 정보 없음',
  '39-hail.webp': '우박',
}

// Open-Meteo 기본 weather_code → 아이콘. (낮 기준, 29개 코드)
export const DAY_ICONS: Record<number, IconFile> = {
  0: '01-clear.webp',
  1: '02-mostly-clear.webp',
  2: '03-partly-cloudy.webp',
  3: '04-overcast.webp',
  45: '05-fog.webp',
  48: '06-rime-fog.webp',
  51: '10-drizzle-light.webp',
  53: '11-drizzle.webp',
  55: '12-drizzle-heavy.webp',
  61: '13-rain-light.webp',
  63: '14-rain.webp',
  65: '15-rain-heavy.webp',
  80: '16-showers-light.webp',
  81: '17-showers.webp',
  82: '18-showers-heavy.webp',
  56: '19-freezing-drizzle-light.webp',
  57: '20-freezing-drizzle-heavy.webp',
  66: '21-freezing-rain-light.webp',
  67: '22-freezing-rain-heavy.webp',
  71: '23-snow-light.webp',
  73: '24-snow.webp',
  75: '25-snow-heavy.webp',
  77: '26-snow-grains.webp',
  85: '27-snow-showers-light.webp',
  86: '28-snow-showers-heavy.webp',
  95: '30-thunderstorm.webp',
  97: '31-thunderstorm-heavy.webp',
  96: '32-thunderstorm-hail.webp',
  99: '32-thunderstorm-hail.webp',
}

// 밤에만 바뀌는 아이콘(맑음·구름 계열 3개). 나머지 코드는 밤에도 낮 아이콘을 쓴다.
export const NIGHT_ICONS: Record<number, IconFile> = {
  0: '07-clear-night.webp',
  1: '08-mostly-clear-night.webp',
  2: '09-partly-cloudy-night.webp',
}

// weather_code에 임의로 연결하지 않는 아이콘 — 파일은 함께 저장하지만 화면에는 fallback(38)만 쓴다.
// 33~37은 기상 코드가 아닌 보조 지표(바람·혹한·시야)이고, 29 진눈깨비·39 우박은 Open-Meteo 기본 코드에 단독 코드가 없다.
export const SPECIAL_ICON_FILES: IconFile[] = [
  '29-sleet.webp',
  '33-strong-wind.webp',
  '34-wind-gust.webp',
  '35-blizzard.webp',
  '36-extreme-cold.webp',
  '37-low-visibility.webp',
  '38-unknown.webp',
  '39-hail.webp',
]

const isDayValue = (isDay: boolean | number | undefined) => isDay === undefined || isDay === true || isDay === 1

// 코드가 없거나(null/undefined) 모르는 코드면 `38-unknown.webp`. 코드 0은 정상 맑음이다.
export function iconFor(code: number | null | undefined, isDay: boolean | number = true): IconFile {
  if (typeof code !== 'number' || !Number.isFinite(code)) return FALLBACK_ICON
  if (!isDayValue(isDay)) {
    const night = NIGHT_ICONS[code]
    if (night) return night
  }
  return DAY_ICONS[code] ?? FALLBACK_ICON
}

export const iconLabelFor = (code: number | null | undefined, isDay: boolean | number = true) =>
  ICON_LABELS[iconFor(code, isDay)]

// GitHub Pages(/ski-cctv/) 하위 경로에서도 맞게 — Vite base(‘./’)를 붙인다.
export const iconUrl = (file: string) => `${import.meta.env.BASE_URL}${ICON_DIR}${file}`
