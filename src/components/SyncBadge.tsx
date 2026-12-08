import { useState } from 'react'
import { CalendarPlus, Cloud, CloudCheck, CloudOff, HardDrive, LoaderCircle, LogIn, RefreshCw, TriangleAlert } from 'lucide-react'
import { useSync, type SyncStatus } from '../sync'
import { useCalendar } from '../calendar'

const META: Record<SyncStatus, { label: string; icon: typeof Cloud; tone: string }> = {
  local: { label: '이 기기에 저장', icon: HardDrive, tone: 'text-sub' },
  signedOut: { label: '구글 로그인', icon: LogIn, tone: 'text-ink' },
  reconnect: { label: '다시 연결', icon: RefreshCw, tone: 'text-due-today' },
  saving: { label: '저장 중', icon: LoaderCircle, tone: 'text-sub' },
  saved: { label: '저장됨', icon: CloudCheck, tone: 'text-sub' },
  offline: { label: '오프라인', icon: CloudOff, tone: 'text-overdue' },
  error: { label: '저장 오류', icon: TriangleAlert, tone: 'text-overdue' },
}

/** 화면 왼쪽 아래 작은 저장 상태 표시 */
export function SyncBadge() {
  const { status, error, connect, grantAll, syncNow, signOut } = useSync()
  const { error: calError, canRead, canWrite } = useCalendar()
  const [menu, setMenu] = useState(false)
  // 캘린더 권한 중 하나라도 없으면: 드라이브 저장은 정상, 캘린더 기능만 꺼진 상태
  const calOff = !canRead || !canWrite
  let m = META[status]
  if (status === 'saved' && calError) m = { label: '캘린더 오류', icon: TriangleAlert, tone: 'text-overdue' }
  else if (status === 'saved' && calOff) m = { ...m, label: '저장됨 · 캘린더 꺼짐' }
  const Icon = m.icon

  const onTap = () => {
    if (status === 'signedOut' || status === 'reconnect') connect()
    else if (status === 'saved') setMenu((v) => !v)
    else if (status === 'error' || status === 'offline') syncNow()
  }

  return (
    <div className="pointer-events-auto absolute bottom-[max(26px,calc(env(safe-area-inset-bottom)+18px))] left-3">
      {menu && (
        <>
          <div className="fixed inset-0" onClick={() => setMenu(false)} />
          <div className="absolute bottom-12 left-0 w-48 overflow-hidden rounded-xl bg-white text-[14px] shadow-[0_6px_24px_rgba(0,0,0,0.14)]">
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
