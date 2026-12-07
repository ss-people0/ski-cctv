# 전국 스키장 CCTV — 테마 컬러 적용 가이드

대상 사이트: https://ss-people0.github.io/ski-cctv/  
대상: 스키장 13곳의 카드·탭 UI (기존 일러스트 시안과 연계)

## 1. Claude에게 전달할 작업 요청

기존 프로젝트 구조와 스키장 데이터, 탭 컴포넌트 및 CSS를 먼저 확인한 후 아래의 스키장별 테마 색상을 적용해 줘. 실제 코드의 ID와 아래 제안 ID가 다르면 기존 ID에 매핑하고, 기존 이름이나 URL을 임의로 변경하지 마.

- 각 스키장 탭 배경에 `background`, 글자와 아이콘에는 `foreground`를 사용한다.
- 선택 상태는 테두리 또는 기존 활성 표시를 유지하여 색상만으로 구분하지 않도록 한다. 기존 레이아웃, 모바일 대응, CCTV URL, 재생 및 기타 기능은 유지한다.
- 테마는 공통 데이터 또는 CSS 변수로 관리하며, 반복되는 하드코딩을 피한다.
- 실제 UI에서 일반 글자 대비 4.5:1 이상을 목표로 검증한다. 부족하면 글자색을 더 어둡게 조정하고 파스텔 배경은 유지한다. 다크 모드가 있다면 별도 검증한다.
- 아직 CCTV가 추가되지 않은 스키장의 테마는 등록용 데이터로만 활용하고, 운영 상태나 CCTV 주소를 임의로 추가하지 않는다.
- 변경한 파일과 주요 변경 사항을 알려 준다.

## 2. 스키장별 콘셉트 및 컬러

| 스키장 | 제안 ID | 콘셉트 | 컬러명 | 배경 HEX | 글자 HEX (후보) |
|---|---|---|---|---|---|
| 모나용평 | `yongpyong` | 시계탑과 레드 리프트 | 스카이블루 | `#A4CFF2` | `#345E80` |
| 하이원 | `high1` | 제우스·주피터 승강장 | 라벤더 | `#C9BDE5` | `#60517D` |
| 휘닉스 평창 | `phoenix` | 몽블랑 | 피치 핑크 | `#F2C4C5` | `#8E4D57` |
| 지산 | `jisan` | 가로로 긴 베이스 | 애프리콧 | `#F4C39B` | `#8A532C` |
| 웰리힐리 | `wellihilli` | 추억의 하프파이프 | 민트 | `#A8DDCB` | `#326C5B` |
| 알펜시아 | `alpensia` | 스키점프대 | 버터 옐로우 | `#F8E3A5` | `#79601F` |
| 엘리시안 강촌 | `elysian` | 백양리역과 경춘선 | 세이지 그린 | `#B8CDA6` | `#4D653C` |
| 무주 덕유산 | `muju` | 설천봉 상제루 | 더스티 로즈 | `#E8B5BA` | `#894C59` |
| 비발디파크 | `vivaldi` | 대형 리조트와 베이스 | 아쿠아 블루 | `#9DD5E0` | `#316E7C` |
| 곤지암 | `konjiam` | 정상 휴게소와 리프트 하차장 | 파스텔 인디고 | `#A6B9E5` | `#405786` |
| 오크밸리 | `oakvalley` | 콘도 시계탑과 야간 설경 | 더스크 블루 | `#9FA9C6` | `#414F75` |
| 오투 | `o2` | 노란 곤돌라와 강풍·강설 | 프로스트 블루 | `#B5C9D9` | `#435E72` |
| 에덴밸리 | `edenvalley` | 풍력발전기와 올해도 만나요!! | 샌드 베이지 | `#DEC3AC` | `#78563D` |

## 3. JSON 테마 데이터

아래 ID는 예시이며 기존 프로젝트의 식별자를 우선한다.

```json
{
  "yongpyong": {
    "name": "모나용평",
    "concept": "시계탑과 레드 리프트",
    "colorName": "스카이블루",
    "background": "#A4CFF2",
    "foreground": "#345E80"
  },
  "high1": {
    "name": "하이원",
    "concept": "제우스·주피터 승강장",
    "colorName": "라벤더",
    "background": "#C9BDE5",
    "foreground": "#60517D"
  },
  "phoenix": {
    "name": "휘닉스 평창",
    "concept": "몽블랑",
    "colorName": "피치 핑크",
    "background": "#F2C4C5",
    "foreground": "#8E4D57"
  },
  "jisan": {
    "name": "지산",
    "concept": "가로로 긴 베이스",
    "colorName": "애프리콧",
    "background": "#F4C39B",
    "foreground": "#8A532C"
  },
  "wellihilli": {
    "name": "웰리힐리",
    "concept": "추억의 하프파이프",
    "colorName": "민트",
    "background": "#A8DDCB",
    "foreground": "#326C5B"
  },
  "alpensia": {
    "name": "알펜시아",
    "concept": "스키점프대",
    "colorName": "버터 옐로우",
    "background": "#F8E3A5",
    "foreground": "#79601F"
  },
  "elysian": {
    "name": "엘리시안 강촌",
    "concept": "백양리역과 경춘선",
    "colorName": "세이지 그린",
    "background": "#B8CDA6",
    "foreground": "#4D653C"
  },
  "muju": {
    "name": "무주 덕유산",
    "concept": "설천봉 상제루",
    "colorName": "더스티 로즈",
    "background": "#E8B5BA",
    "foreground": "#894C59"
  },
  "vivaldi": {
    "name": "비발디파크",
    "concept": "대형 리조트와 베이스",
    "colorName": "아쿠아 블루",
    "background": "#9DD5E0",
    "foreground": "#316E7C"
  },
  "konjiam": {
    "name": "곤지암",
    "concept": "정상 휴게소와 리프트 하차장",
    "colorName": "파스텔 인디고",
    "background": "#A6B9E5",
    "foreground": "#405786"
  },
  "oakvalley": {
    "name": "오크밸리",
    "concept": "콘도 시계탑과 야간 설경",
    "colorName": "더스크 블루",
    "background": "#9FA9C6",
    "foreground": "#414F75"
  },
  "o2": {
    "name": "오투",
    "concept": "노란 곤돌라와 강풍·강설",
    "colorName": "프로스트 블루",
    "background": "#B5C9D9",
    "foreground": "#435E72"
  },
  "edenvalley": {
    "name": "에덴밸리",
    "concept": "풍력발전기와 올해도 만나요!!",
    "colorName": "샌드 베이지",
    "background": "#DEC3AC",
    "foreground": "#78563D"
  }
}
```

## 4. CSS 변수 예시

```css
:root {
  --ski-yongpyong: #A4CFF2;
  --ski-yongpyong-text: #345E80;
  --ski-high1: #C9BDE5;
  --ski-high1-text: #60517D;
  --ski-phoenix: #F2C4C5;
  --ski-phoenix-text: #8E4D57;
  --ski-jisan: #F4C39B;
  --ski-jisan-text: #8A532C;
  --ski-wellihilli: #A8DDCB;
  --ski-wellihilli-text: #326C5B;
  --ski-alpensia: #F8E3A5;
  --ski-alpensia-text: #79601F;
  --ski-elysian: #B8CDA6;
  --ski-elysian-text: #4D653C;
  --ski-muju: #E8B5BA;
  --ski-muju-text: #894C59;
  --ski-vivaldi: #9DD5E0;
  --ski-vivaldi-text: #316E7C;
  --ski-konjiam: #A6B9E5;
  --ski-konjiam-text: #405786;
  --ski-oakvalley: #9FA9C6;
  --ski-oakvalley-text: #414F75;
  --ski-o2: #B5C9D9;
  --ski-o2-text: #435E72;
  --ski-edenvalley: #DEC3AC;
  --ski-edenvalley-text: #78563D;
}
```

## 5. 디자인 유지 원칙

- 기존 시리즈의 파스텔톤, 플랫 벡터 스타일, 스키장별 고유 소재를 유지한다. 이미지 자체는 이 파일에 포함하지 않는다.
- 일러스트의 가로형 16:9는 공통 목표이며, 기존 시안 중 비율이 다른 이미지는 사이트에서 실제 카드 비율에 맞게 확인한다.
- 배경색은 앞서 정한 UI 추천값이며 이미지 픽셀에서 직접 추출한 값이 아니다. 글자색도 앞서 제안한 후보값으로, 실제 UI에서 대비를 확인해야 한다.
- 웰리힐리의 하프파이프는 과거의 상징이며, 에덴밸리의 현수막 문구는 일러스트용 창작 요소다. 운영 안내로 사용하지 않는다.
- 강촌은 백양리역·경춘선 시안을 기본 콘셉트로 정리했으며 닭갈비는 만우절용 별도 아이디어다.
- 이 가이드는 디자인 적용용이며 현재 시설 배치, 운영 상태 또는 개장일을 검증하는 자료가 아니다.
