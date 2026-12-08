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
- 3단계(구글 캘린더) 완료(2026-12-08), 폰·구글 캘린더 양쪽에서 사용자 확인됨. `wip/stage3-calendar` 초안을 합쳐서 완성(이 브랜치는 이제 불필요)
  - `src/calendar.tsx`(CalendarProvider: 쓰기·읽기), `src/lib/calendar.ts`(Calendar API)
  - **권한 분리 원칙**: 드라이브 저장은 `drive.appdata`만 있으면 동작(`sync.tsx`의 `tokenReady`).
    `calendar.app.created` 없으면 쓰기만, `calendar.events.readonly` 없으면 읽기만 꺼짐(`canWrite`/`canRead`)
  - 허용된 권한은 `localStorage`의 `planner-google-granted`에 기억. 토큰 만료 후 재연결은 허용된 권한만 조용히 요청(`prompt: ''`),
    저장 배지 메뉴의 "캘린더 권한 허용"만 권한 3개를 동의 화면으로 요청(`requestToken({ all: true })`)
  - 일간 할 일 목록 맨 위에 그날의 기본 캘린더 일정 표시(회색, 종일→시간순). 체크하면 `data.gcalDone['날짜|일정ID']`에만 저장
    (구글 캘린더는 안 건드림, 병합은 `stamps['gcal:<키>']`). 수정·삭제·기한 불가. 일간 "할 일 n/m 완료"와 주간 "이번 주 할 일 n/m 완료" 개수에 **포함**(`gcalCounts`)
  - 이벤트 날짜는 할 일의 **기한(due)** 기준. 이월(rollover)은 `date`만 바꾸므로 일정은 기한 날짜에 그대로 있음

## 토큰 만료·동기화 동작 (2026-12-08 개선)
- GIS 토큰은 1시간. 서버가 없어서 갱신에 구글 팝업이 필요하고, 브라우저는 탭 없이 뜨는 팝업을 막음 → 완전 무음 갱신은 불가
- `sync.tsx`: 만료 5분 전 조용히 갱신 시도 → 막히면 만료 시각에 바로 '다시 연결' 표시 →
  만료 5분 전부터 앱 아무 곳이나 탭(pointerup/keydown)하면 그 탭으로 자동 갱신(실패 시 30초 쉼)
- 새 토큰을 받으면 `tokenVersion` 증가 → 드라이브 `run()` + 캘린더 쓰기·읽기가 밀린 작업을 바로 처리
- 캘린더 쓰기는 드라이브 저장 상태와 별개: 할 일 변경 1.5초 뒤 반영(세션 첫 드라이브 동기화 이후부터)
- `requestToken`은 동시 호출 시 팝업 하나로 합침(`inflight`), 응답 없으면 2분 후 실패 처리
- 저장 배지 메뉴: 드라이브 저장·캘린더 반영·캘린더 불러오기 마지막 시각, 대기 중 여부, 로그인 유효 시각

## 4단계: GitHub Pages 배포
- 저장소: GitHub `ss7977kimcal/planner`(공개), 주소 https://ss7977kimcal.github.io/planner/
- `.github/workflows/deploy.yml`: master push → `npm ci` → 빌드 → Pages 배포
- 클라이언트 ID는 저장소에 넣지 않고 Actions **저장소 변수** `VITE_GOOGLE_CLIENT_ID`(Settings → Secrets and variables → Actions → Variables)
- `vite.config.ts`: 빌드·preview는 base `/planner/`, 개발 서버는 `/`
- 구글 클라우드 "승인된 자바스크립트 원본": `https://ss7977kimcal.github.io` (경로 없이)
- 배포 환경 허용 브랜치: Settings → Environments → `github-pages` → Deployment branches 를 **`master`**로 바꿔 둠(2026-12-08).
  빈 저장소에서 Pages를 켜면 `main`만 허용으로 만들어져서 "Branch "master" is not allowed to deploy to github-pages" 오류가 났었음.
  브랜치 이름을 바꾸거나 저장소를 새로 만들면 이 설정도 다시 확인할 것
- 4단계 배포 완료(2026-12-08): Actions 빌드·배포 성공, 배포 주소에서 앱·매니페스트·아이콘·서비스 워커 정상 확인
- 커밋 작성자는 이 저장소에서 `ss7977kimcal <ss7977kimcal@users.noreply.github.com>`(개인 메일 비공개)

## 3단계 계획: 구글 캘린더
- 권한 범위: `drive.appdata`, `calendar.app.created`, `calendar.events.readonly`
- **쓰기**: 기한 있는 할 일 → 같은 계정의 "플래너 할 일" 캘린더에 종일 일정
  - 이벤트 ID 저장 + `extendedProperties.private`로 중복 방지
  - 완료 시 제목 앞에 "✓ ", 할 일 삭제·기한 삭제 시 이벤트 삭제, 이월 시 날짜 이동
- **읽기**: 기본(primary) 캘린더 일정을 읽기 전용으로 표시
  - `singleEvents=true`, "플래너 할 일" 캘린더는 제외
  - 일간: 시간 칸에, 종일 일정은 맨 위 / 주·월: 점 표시
  - 다른 색으로 구분, 수정 불가, 보고 있는 기간만 불러오고 2분마다 갱신
