# 데일리 플래너 (개인용 웹앱)

## 개요
- React 19 + Vite + TypeScript + Tailwind v4, PWA(vite-plugin-pwa)
- 플래너 전용 구글 계정 1개 사용. 로그인은 **인증 서버(Cloudflare Worker, `worker/`)** 경유 — 아래 "인증 서버" 참고
- 데이터: Google Drive **appDataFolder**의 `planner-data.json` (로컬에도 저장, 2분마다 pull, 변경 시 2초 디바운스 push, `lib/merge.ts`로 병합)
- 화면: 일/주/월 보기, 할 일(체크·기한, 미완료는 오늘 화면에 모아 보기), 06~23시 시간대별 계획, 메모, 오늘의 영어 회화(중학교 수준 6줄, `src/data/dialogues.json` 30개)
- UI 문구·코드 주석은 한국어

## 규칙
- **모든 출력은 한국어로만 쓸 것.** 최종 답변뿐 아니라 작업 중간의 진행 상황 설명, 도구 실행 사이의 짧은 메시지,
  질문, 계획(할 일 목록) 문구까지 전부 한국어로 쓴다. 영어 문장으로 진행 상황을 알리지 않는다
  (코드, 명령어, 파일 이름, 오류 원문 인용은 예외)
- 사용자가 직접 해야 하는 단계(가입, 콘솔 설정, 비밀값 입력 등)가 나오면 한 단계씩 멈추고 화면 순서대로 안내한 뒤 완료를 기다린다
- 비밀값(클라이언트 보안 비밀 등)은 Claude가 보거나 입력하지 않는다. 사용자가 터미널 프롬프트에 직접 입력하게 한다
- 클라이언트 ID·보안 비밀·허용 이메일은 **Worker 비밀 변수에만** 있음 — 저장소·앱에 절대 넣지 말 것
- 앱 로컬 설정은 `.env.local`의 `VITE_AUTH_URL`(인증 서버 주소, `.gitignore`의 `*.local`로 제외됨)
- 개발 서버: `npm run dev -- --port 5173` / 빌드 확인: `npm run build` (`tsc -b && vite build`)
- 커밋은 사용자가 화면에서 확인한 뒤에만

## 구조
- `src/main.tsx` — Provider 트리: PlannerProvider → SyncProvider → (CalendarProvider) → App
- `src/store.tsx` — 플래너 데이터 상태(할 일, 계획, 메모)
- `src/sync.tsx` — 드라이브 동기화 상태 머신(`SyncStatus`: local/signedOut/reconnect/saving/saved/offline …)
- `src/lib/google.ts` — 인증 서버 로그인·토큰 갱신(`startLogin`/`handleAuthRedirect`/`refreshToken`), 드라이브 API(`gfetch`)
- `worker/` — 인증 서버(Cloudflare Worker). `npx wrangler deploy`로 수동 배포
- `src/lib/date.ts` — `DateKey`(YYYY-MM-DD) 유틸, 월요일 시작 `monthGrid`/`weekDays`
- `src/components/` — DayView, WeekView, MonthView, TodoSheet(할 일 추가/수정 바텀 시트), SyncBadge, EnglishCard, ui

## 진행 상황
- 1단계(화면), 2단계(구글 드라이브 저장) 완료 — 커밋 `d1fef2d`
- 이월(날짜 옮기기) 기능은 **없앰**(2026-12-09). 할 일의 `date`는 만든 날짜 그대로
- 날짜별 할 일 표시 규칙은 `store.tsx`의 `visibleOn` 하나로 통일(일간·주간·월간 목록, "할 일 n/m 완료", 주간 개수 모두):
  - 미완료: **만든 날 ≤ D ≤ 기한**이면 매일 보임(기한 없으면 만든 날만). 오늘 화면에는 날짜·기한이 지난 미완료도 보임
  - 완료: 만든 날 ~ 완료한 날(기한 이내) + 완료한 날에 완료로 보이고, **그다음 날부터 안 보임**
  - 완료한 날은 `Todo.doneOn`(체크할 때 오늘, 취소하면 null). 예전 데이터엔 없음 → 만든 날에 완료한 것으로 봄
  - 원래 날짜가 아닌 날에는 "12/9 할 일"처럼 작게 표시. 주간·월간의 "마감 · 제목"은 기한 날에만
- 날짜 선택 달력: TodoSheet의 "날짜 선택" 칩 → `src/components/MiniCalendar.tsx`가 펼쳐짐(월요일 시작)
- 3단계(구글 캘린더) 완료(2026-12-08), 폰·구글 캘린더 양쪽에서 사용자 확인됨. `wip/stage3-calendar` 초안을 합쳐서 완성(이 브랜치는 이제 불필요)
  - `src/calendar.tsx`(CalendarProvider: 쓰기·읽기), `src/lib/calendar.ts`(Calendar API)
  - **권한 분리 원칙**: 드라이브 저장은 `drive.appdata`만 있으면 동작(`sync.tsx`의 `tokenReady`).
    `calendar.app.created` 없으면 쓰기만, `calendar.events.readonly` 없으면 읽기만 꺼짐(`canWrite`/`canRead`)
  - 허용된 권한은 `localStorage`의 `planner-google-granted`에 기억. 토큰 만료 후 재연결은 허용된 권한만 조용히 요청(`prompt: ''`),
    저장 배지 메뉴의 "캘린더 권한 허용"만 권한 3개를 동의 화면으로 요청(`requestToken({ all: true })`)
  - 일간 할 일 목록 맨 위에 그날의 기본 캘린더 일정 표시(회색, 종일→시간순). 체크하면 `data.gcalDone['날짜|일정ID']`에만 저장
    (구글 캘린더는 안 건드림, 병합은 `stamps['gcal:<키>']`). 수정·삭제·기한 불가. 일간 "할 일 n/m 완료"와 주간 "이번 주 할 일 n/m 완료" 개수에 **포함**(`gcalCounts`)
  - 이벤트 날짜·제목 규칙은 아래 "플래너 할 일 캘린더 = 앱 목록의 거울" 참고

## 인증 서버 (2026-12-09, 로그인 유지)
- 주소: https://planner-auth.planner-auth.workers.dev (Cloudflare 계정은 플래너 계정 Gmail로 가입)
- 구글 클라우드: **개인 모드(Personal mode)** 프로젝트 `personal-mode-app`, OAuth 클라이언트 `planner-personal`(웹 애플리케이션).
  플래너 계정만 사용 가능, 7일 토큰 만료·미확인 앱 화면·심사 없음. 리디렉션 URI: `.../callback`. Drive API·Calendar API 사용 설정
- 흐름: 앱 → `/login`(PKCE·state 쿠키) → 구글 동의 → `/callback`(코드 교환, 이메일이 `ALLOWED_EMAIL`인지 확인,
  리프레시 토큰을 AES-GCM 암호화해 KV `SESSIONS`에 저장) → 앱으로 `#auth=일회용코드` → `/session`에서 세션 키+첫 토큰 교환
- 앱은 세션 키(localStorage `planner-session`)로 `/token`을 불러 만료 5분 전·앱 시작·온라인 복귀 때 조용히 갱신(팝업 없음, 실패 시 30초마다 재시도)
- `/token`이 401(reauth)이면 세션 삭제 → '구글 로그인' 표시. `/logout`은 구글 권한 취소 + 세션 삭제
- Worker 비밀 변수: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ALLOWED_EMAIL`, `ENC_KEY`(사용자가 직접 입력, Claude는 값을 보지 않음).
  일반 변수 `APP_ORIGINS`(wrangler.toml): CORS·돌아갈 주소 허용 목록
- 예전 GIS 방식 토큰은 앱 시작 시 `cleanupLegacyAuth()`가 자동 정리
- 예전 구글 클라우드 프로젝트 `sskim-planner`는 모든 기기가 새 로그인으로 바뀐 뒤 삭제 예정

## "플래너 할 일" 캘린더 이전 (2026-12-09)
- `calendar.app.created`는 **같은 OAuth 클라이언트가 만든 캘린더만** 접근 가능 → 프로젝트를 바꾸자 예전 캘린더가 404
- 예전 코드는 404면 새 캘린더를 만들었고, calendarId 병합(정렬 후 첫 값)이 예전 ID로 되돌려 **중복 8개 생성**됨
- 수정: 저장된 캘린더에 접근 못 하면 자동 생성하지 않고 `CalendarAccessError`로 쓰기 중지(`accessBlocked`).
  사용자가 배지 메뉴 "새 '플래너 할 일' 캘린더 만들기"를 눌러야만 새로 만듦(`recreateCalendar`, calendarId 비우고 다시 씀)
- calendarId 병합은 `stamps.calendarId`(마지막으로 바꾼 쪽)가 이김

## "플래너 할 일" 캘린더 = 앱 목록의 거울 (2026-12-09)
- 목적: 삼성 캘린더를 거쳐 AOD에 보이도록 **할 일은 기한 유무와 상관없이 모두** 캘린더에 넣음(2026-12-09)
- 앱 전용 캘린더: `reconcileTodos`가 **미완료 할 일 전부**(`wantsEvent`)와 완전히 똑같이 맞춤.
  그 밖의 일정(완료·삭제된 할 일, 앱에 없는 할 일 ID, 할 일 ID 없는 일정, 중복)은 유예 없이 모두 삭제. 할 일 ID 기준 고정 이벤트 ID로 중복 방지
- 일정 기간(`eventSpanFor`, 앱의 `date`·`due`는 안 바꿈, 모두 종일):
  - 기한 없음: 할 일 날짜 하루, 지났으면 오늘 하루
  - 기한 있음(안 지남): **오늘(만든 날이 미래면 만든 날)부터 기한 날까지 이어지는 일정 하나**(날마다 따로 안 만듦).
    날짜가 바뀌면 시작일이 오늘로 당겨져 지난 날짜에는 안 남음
  - 기한 지남: 오늘 하루짜리 "⚠ 제목"
- 제목: 할 일 제목 그대로, **기한이 지났으면 앞에 "⚠ "**. 완료하면 삭제, 완료 취소하면 같은 ID로 다시 생성("✓ " 안 씀)
- 날짜가 바뀔 때: `sigOf`에 오늘 날짜 포함 → 앱을 처음 연 뒤 첫 드라이브 동기화 직후, 열려 있는 동안 자정 후 30초 안에
  (store의 `today` 점검 주기) 지난 미완료 일정을 오늘로 옮기거나 시작일을 당기고 "⚠ " 갱신
- 점검 시점: 할 일 변경 1.5초 뒤 + **드라이브 동기화가 끝날 때마다**(`lastSavedAt`) + 10분마다 + 날짜 변경 시
- 만들기·고치기·지우기 실패는 나머지를 계속 처리한 뒤 배지에 "캘린더 일정 n개를 반영하지 못했어요" 표시, 30초 뒤 재시도(반영 완료로 기록 안 함)
- 폰에서 이 캘린더에 직접 넣은 일정도 지워지므로, 직접 일정은 기본 캘린더에 넣을 것

## 토큰 만료·동기화 동작
- 새 토큰을 받으면 `tokenVersion` 증가 → 드라이브 `run()` + 캘린더 쓰기·읽기가 밀린 작업을 바로 처리
- 캘린더 쓰기는 드라이브 저장 상태와 별개: 할 일 변경 1.5초 뒤 반영(세션 첫 드라이브 동기화 이후부터)
- `refreshToken`은 동시 호출 시 요청 하나로 합침(`inflight`)
- 저장 배지 메뉴: 드라이브 저장·캘린더 반영·캘린더 불러오기 마지막 시각, 대기 중 여부, 로그인 유효 시각

## 4단계: GitHub Pages 배포
- 저장소: GitHub `ss7977kimcal/planner`(공개), 주소 https://ss7977kimcal.github.io/planner/
- `.github/workflows/deploy.yml`: master push → `npm ci` → 빌드 → Pages 배포
- 빌드에 쓰는 Actions **저장소 변수**: `VITE_AUTH_URL`(인증 서버 주소). 예전 `VITE_GOOGLE_CLIENT_ID`는 더 이상 안 씀
- `vite.config.ts`: 빌드·preview는 base `/planner/`, 개발 서버는 `/`
- 배포 환경 허용 브랜치: Settings → Environments → `github-pages` → Deployment branches 를 **`master`**로 바꿔 둠(2026-12-08).
  빈 저장소에서 Pages를 켜면 `main`만 허용으로 만들어져서 "Branch "master" is not allowed to deploy to github-pages" 오류가 났었음.
  브랜치 이름을 바꾸거나 저장소를 새로 만들면 이 설정도 다시 확인할 것
- 4단계 배포 완료(2026-12-08): Actions 빌드·배포 성공, 배포 주소에서 앱·매니페스트·아이콘·서비스 워커 정상 확인
- 커밋 작성자는 이 저장소에서 `ss7977kimcal <ss7977kimcal@users.noreply.github.com>`(개인 메일 비공개)

## 3단계 계획: 구글 캘린더
- 권한 범위: `drive.appdata`, `calendar.app.created`, `calendar.events.readonly`
- **쓰기**: (2026-12-09부터) 미완료 할 일 전부 → 같은 계정의 "플래너 할 일" 캘린더에 종일 일정
  - 이벤트 ID 저장 + `extendedProperties.private`로 중복 방지
  - (2026-12-09 변경) 완료하면 이벤트 **삭제**, 완료 취소하면 같은 ID로 다시 생성. 할 일 삭제·기한 삭제 시 이벤트 삭제
- **읽기**: 기본(primary) 캘린더 일정을 읽기 전용으로 표시
  - `singleEvents=true`, "플래너 할 일" 캘린더는 제외
  - 일간: 시간 칸에, 종일 일정은 맨 위 / 주·월: 점 표시
  - 다른 색으로 구분, 수정 불가, 보고 있는 기간만 불러오고 2분마다 갱신
