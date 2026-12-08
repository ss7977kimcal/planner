import { useState, type ReactNode } from 'react'
import { CalendarPlus, Cloud, CloudCheck, CloudOff, HardDrive, LoaderCircle, LogIn, RefreshCw, TriangleAlert } from 'lucide-react'
import { useSync, type SyncStatus } from '../sync'
import { useCalendar } from '../calendar'
import { tokenExpiresAt, wasConnected } from '../lib/google'
import { toKey } from '../lib/date'

const META: Record<SyncStatus, { label: string; icon: typeof Cloud; tone: string }> = {
  local: { label: '이 기기에 저장', icon: HardDrive, tone: 'text-sub' },
  signedOut: { label: '구글 로그인', icon: LogIn, tone: 'text-ink' },
  reconnect: { label: '권한 필요', icon: RefreshCw, tone: 'text-due-today' },
  saving: { label: '저장 중', icon: LoaderCircle, tone: 'text-sub' },
  saved: { label: '저장됨', icon: CloudCheck, tone: 'text-sub' },
  offline: { label: '오프라인', icon: CloudOff, tone: 'text-overdue' },
  error: { label: '저장 오류', icon: TriangleAlert, tone: 'text-overdue' },
}

const pad = (n: number) => String(n).padStart(2, '0')

/** "오늘 22:41" / "12/7 22:41" / "아직 없음" */
function fmtTime(ms: number | null): string {
  if (!ms) return '아직 없음'
  const d = new Date(ms)
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  return toKey(d) === toKey(new Date()) ? `오늘 ${hm}` : `${d.getMonth() + 1}/${d.getDate()} ${hm}`
}

function Row({ label, value, warn }: { label: string; value: ReactNode; warn?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <span className="shrink-0 text-[12.5px] text-sub">{label}</span>
      <span className={`text-right text-[12.5px] font-medium tnum ${warn ? 'text-overdue' : 'text-ink'}`}>{value}</span>
    </div>
  )
}

/** 화면 왼쪽 아래 작은 저장 상태 표시. 누르면 드라이브·캘린더가 마지막으로 반영된 시각을 보여줌 */
export function SyncBadge() {
  const { status, error, connect, grantAll, syncNow, signOut, lastSavedAt, pendingSave } = useSync()
  const { error: calError, canRead, canWrite, lastWrittenAt, lastReadAt, pendingWrite, accessBlocked, recreateCalendar } =
    useCalendar()
  const [menu, setMenu] = useState(false)
  // 캘린더 권한 중 하나라도 없으면: 드라이브 저장은 정상, 캘린더 기능만 꺼진 상태
  const calOff = !canRead || !canWrite
  let m = META[status]
  if (status === 'saved' && calError) m = { label: '캘린더 오류', icon: TriangleAlert, tone: 'text-overdue' }
  else if (status === 'saved' && calOff) m = { ...m, label: '저장됨 · 캘린더 꺼짐' }
  const Icon = m.icon

  const onTap = () => {
    if (status === 'local') return
    if (status === 'signedOut') {
      connect()
      return
    }
    setMenu((v) => !v)
  }

  const exp = tokenExpiresAt()
  const expired = !exp || exp - 60_000 <= Date.now()

  return (
    <div className="pointer-events-auto absolute bottom-[max(26px,calc(env(safe-area-inset-bottom)+18px))] left-3">
      {menu && (
        <>
          <div className="fixed inset-0" onClick={() => setMenu(false)} />
          <div className="absolute bottom-12 left-0 w-[264px] overflow-hidden rounded-xl bg-white text-[14px] shadow-[0_6px_24px_rgba(0,0,0,0.14)]">
            <div className="border-b border-line px-3 py-2">
              <Row
                label="드라이브 저장"
                value={
                  <>
                    {fmtTime(lastSavedAt)}
                    {pendingSave && <span className="text-overdue"> · 대기 중</span>}
                  </>
                }
                warn={status === 'error'}
              />
              <Row
                label="캘린더 반영"
                value={
                  canWrite ? (
                    <>
                      {fmtTime(lastWrittenAt)}
                      {pendingWrite && <span className="text-overdue"> · 대기 중</span>}
                    </>
                  ) : (
                    '꺼짐 (권한 없음)'
                  )
                }
                warn={!!calError}
              />
              <Row label="캘린더 불러오기" value={canRead ? fmtTime(lastReadAt) : '꺼짐 (권한 없음)'} />
              <Row
                label="로그인"
                value={
                  !wasConnected()
                    ? '로그인 필요'
                    : expired
                      ? '새 토큰 받는 중…'
                      : `유지 중 · ${fmtTime(exp)}에 자동 갱신`
                }
                warn={!wasConnected()}
              />
              {(error || calError) && (
                <p className="mt-1 line-clamp-3 text-[11.5px] leading-snug break-all text-overdue">{error ?? calError}</p>
              )}
            </div>
            {!wasConnected() && (
              <button
                className="flex h-11 w-full items-center gap-2 border-b border-line px-3 font-medium text-due-today"
                onClick={() => {
                  setMenu(false)
                  connect()
                }}
              >
                <LogIn size={16} /> 구글 로그인
              </button>
            )}
            {status === 'reconnect' && wasConnected() && (
              <button
                className="flex h-11 w-full items-center gap-2 border-b border-line px-3 font-medium text-due-today"
                onClick={() => {
                  setMenu(false)
                  grantAll()
                }}
              >
                <RefreshCw size={16} /> 다시 로그인해서 권한 허용
              </button>
            )}
            {accessBlocked && (
              <button
                className="flex min-h-11 w-full items-center gap-2 border-b border-line px-3 py-2 text-left font-medium text-due-today"
                onClick={() => {
                  setMenu(false)
                  if (
                    confirm(
                      '새 "플래너 할 일" 캘린더를 만들고, 기한 있는 할 일을 모두 그곳에 다시 넣을까요?\n\n' +
                        '먼저 구글 캘린더에서 예전 "플래너 할 일" 캘린더를 모두 삭제해야 중복이 생기지 않아요.',
                    )
                  )
                    recreateCalendar()
                }}
              >
                <CalendarPlus size={16} className="shrink-0" /> 새 "플래너 할 일" 캘린더 만들기
              </button>
            )}
            {calOff && (
              <button
                className="flex h-11 w-full items-center gap-2 border-b border-line px-3 font-medium text-due-today"
                onClick={() => {
                  setMenu(false)
                  grantAll()
                }}
              >
                <CalendarPlus size={16} /> 캘린더 권한 허용
              </button>
            )}
            <button
              className="flex h-11 w-full items-center gap-2 px-3"
              onClick={() => {
                setMenu(false)
                syncNow()
              }}
            >
              <RefreshCw size={16} /> 지금 동기화
            </button>
            <button
              className="flex h-11 w-full items-center gap-2 border-t border-line px-3 text-sub"
              onClick={() => {
                setMenu(false)
                if (confirm('구글 연결을 끊을까요? (이 기기의 데이터는 남아 있어요)')) signOut()
              }}
            >
              <LogIn size={16} className="rotate-180" /> 연결 끊기
            </button>
          </div>
        </>
      )}
      <button
        type="button"
        onClick={onTap}
        title={error ?? calError ?? undefined}
        aria-label={`저장 상태: ${m.label}`}
        className="flex h-11 items-center"
      >
        <span
          className={`flex h-7 items-center gap-1.5 rounded-full bg-white/90 px-2.5 text-[11.5px] font-medium shadow-[0_1px_4px_rgba(0,0,0,0.08)] backdrop-blur ${m.tone}`}
        >
          <Icon size={13} className={status === 'saving' ? 'animate-spin' : ''} />
          {m.label}
        </span>
      </button>
    </div>
  )
}
