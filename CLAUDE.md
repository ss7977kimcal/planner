# 데일리 플래너 (개인용 웹앱)

## 개요
- React 19 + Vite + TypeScript + Tailwind v4, PWA(vite-plugin-pwa), **서버 없음**
- 플래너 전용 구글 계정 1개 사용. Google Identity Services(GIS) 토큰 로그인
- 데이터: Google Drive **appDataFolder**의 `planner-data.json` (로컬에도 저장, 2분마다 pull, 변경 시 2초 디바운스 push, `lib/merge.ts`로 병합)
- 화면: 일/주/월 보기, 할 일(체크·기한·이월), 06~23시 시간대별 계획, 메모, 오늘의 영어 회화(중학교 수준 6줄, `src/data/dialogues.json` 30개)
- UI 문구·코드 주석은 한국어

## 규칙
- **모든 답변과 설명은 한국어로 할 것**
- 클라이언트 ID는 `.env.local`의 `VITE_GOOGLE_CLIENT_ID` — **절대 커밋하지 말 것** (`.gitignore`의 `*.local`로 제외됨)
- 개발 서버: `npm run dev -- --port 5173` / 빌드 확인: `npm run build` (`tsc -b && vite build`)
- 커밋은 사용자가 화면에서 확인한 뒤에만

## 구조
- `src/main.tsx` — Provider 트리: PlannerProvider → SyncProvider → (CalendarProvider) → App
- `src/store.tsx` — 플래너 데이터 상태(할 일, 계획, 메모, 이월)
- `src/sync.tsx` — 드라이브 동기화 상태 머신(`SyncStatus`: local/signedOut/reconnect/saving/saved/offline …)
- `src/lib/google.ts` — GIS 로그인, 토큰 저장, 드라이브 API(`gfetch`)
- `src/lib/date.ts` — `DateKey`(YYYY-MM-DD) 유틸, 월요일 시작 `monthGrid`/`weekDays`
- `src/components/` — DayView, WeekView, MonthView, TodoSheet(할 일 추가/수정 바텀 시트), SyncBadge, EnglishCard, ui

## 진행 상황
- 1단계(화면), 2단계(구글 드라이브 저장) 완료 — 커밋 `d1fef2d`
- 날짜 선택 달력: TodoSheet의 "날짜 선택" 칩 → `src/components/MiniCalendar.tsx`가 펼쳐짐(월요일 시작)
- **3단계 초안 코드는 `wip/stage3-calendar` 브랜치에 보관(커밋 `27d9bfe`, 미검증)** — Antigravity가 미리 작성한 것.
  `src/calendar.tsx`(CalendarProvider), `src/lib/calendar.ts`(API), 각 View·sync·google.ts 수정 포함.
  3단계 시작 시 이 브랜치를 master에 합치거나 참고해서 진행. 주의: 이 코드는 캘린더 권한이 없으면 드라이브 동기화도 멈추게 함(`tokenReady`)

## 3단계 계획: 구글 캘린더
- 권한 범위: `drive.appdata`, `calendar.app.created`, `calendar.events.readonly`
- **쓰기**: 기한 있는 할 일 → 같은 계정의 "플래너 할 일" 캘린더에 종일 일정
  - 이벤트 ID 저장 + `extendedProperties.private`로 중복 방지
  - 완료 시 제목 앞에 "✓ ", 할 일 삭제·기한 삭제 시 이벤트 삭제, 이월 시 날짜 이동
- **읽기**: 기본(primary) 캘린더 일정을 읽기 전용으로 표시
  - `singleEvents=true`, "플래너 할 일" 캘린더는 제외
  - 일간: 시간 칸에, 종일 일정은 맨 위 / 주·월: 점 표시
  - 다른 색으로 구분, 수정 불가, 보고 있는 기간만 불러오고 2분마다 갱신
