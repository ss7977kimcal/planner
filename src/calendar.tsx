import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { usePlanner } from './store'
import { useSync } from './sync'
import { AuthError, NetworkError, SCOPE_CAL_APP, SCOPE_CAL_READ, getValidToken } from './lib/google'
import { CalendarAccessError, ensurePlannerCalendar, fetchPrimaryEvents, reconcileTodos, wantsEvent, type GEventMap } from './lib/calendar'
import { todayKey, type DateKey } from './lib/date'
import type { PlannerData } from './types'

interface CalendarCtx {
  /** 기본 캘린더 일정(날짜별). 불러온 적 없는 날짜는 키가 없음 */
  events: GEventMap
  /** 지금 보고 있는 기간 [start, endExclusive) */
  setRange: (start: DateKey, endExclusive: DateKey) => void
  /** 마지막 캘린더 오류(있으면) */
  error: string | null
  /** "플래너 할 일" 캘린더에 쓰기 권한이 있는지 */
  canWrite: boolean
  /** 기본 캘린더 읽기 권한이 있는지 */
  canRead: boolean
  /** 마지막으로 "플래너 할 일" 캘린더에 반영(쓰기)한 시각 */
  lastWrittenAt: number | null
  /** 마지막으로 기본 캘린더 일정을 불러온 시각 */
  lastReadAt: number | null
  /** 아직 캘린더에 반영되지 않은 할 일 변경이 있는지 */
  pendingWrite: boolean
  /** 저장된 "플래너 할 일" 캘린더에 접근할 수 없어 쓰기가 멈춘 상태 */
  accessBlocked: boolean
  /** 사용자가 직접 누를 때만: 새 "플래너 할 일" 캘린더를 만들고 할 일 일정을 모두 다시 씀 */
  recreateCalendar: () => void
}

const Ctx = createContext<CalendarCtx | null>(null)

const REFRESH_MS = 2 * 60 * 1000
/** 할 일을 바꾸고 이만큼 지나면 캘린더에 반영(드라이브 저장과 별개) */
const WRITE_DEBOUNCE_MS = 1500
const WRITTEN_AT_KEY = 'planner-cal-written-at'
/** 캘린더 반영이 실패(삭제 실패 등)하면 이 간격으로 다시 시도 */
const RETRY_MS = 30 * 1000

/**
 * 캘린더에 반영할 내용의 요약: 이게 바뀌면 다시 쓰기.
 * 오늘 날짜도 포함 → 날짜가 바뀌면(앱 처음 열 때·자정) 지난 미완료 일정을 오늘로 옮기고 "⚠ " 갱신
 */
const sigOf = (d: PlannerData, today: DateKey) =>
  JSON.stringify([today, d.calendarId, d.todos.map((t) => [t.id, t.title, t.done, t.date, t.due])])
/** 바뀐 게 없어도 이 간격으로 한 번씩 캘린더를 점검(다른 기기에서 생긴 중복 정리 등) */
const RECHECK_MS = 10 * 60 * 1000

export function CalendarProvider({ children }: { children: ReactNode }) {
  const { data, replace, today } = usePlanner()
  const { status, scopes, tokenVersion, lastSavedAt } = useSync()
  // 캘린더 권한은 각각 따로 판단: 없으면 그 기능만 꺼지고 드라이브 저장은 그대로
  const canWrite = scopes.split(' ').includes(SCOPE_CAL_APP)
  const canRead = scopes.split(' ').includes(SCOPE_CAL_READ)
  const dataRef = useRef(data)
  dataRef.current = data
  const [error, setError] = useState<string | null>(null)

  // 드라이브 동기화가 이번 세션에 한 번이라도 끝나야 캘린더 쓰기 시작
  // (다른 기기의 최신 할 일을 받기 전에 이벤트를 지우는 일을 막기 위해)
  const [driveReady, setDriveReady] = useState(false)
  useEffect(() => {
    if (status === 'saved') setDriveReady(true)
  }, [status])

  // ---------------------------------------------------------------- 쓰기: 할 일 → "플래너 할 일"
  const writing = useRef(false)
  const writeAgain = useRef(false)
  const lastWritten = useRef<{ sig: string; at: number }>({ sig: '', at: 0 })
  const [writtenSig, setWrittenSig] = useState('')
  const [accessBlocked, setAccessBlocked] = useState(false)
  const [lastWrittenAt, setLastWrittenAt] = useState<number | null>(
    () => Number(localStorage.getItem(WRITTEN_AT_KEY)) || null,
  )

  const signature = useMemo(() => sigOf(data, today), [data, today])
  // 드라이브 동기화가 끝날 때마다(다른 기기 변경 포함) 캘린더를 한 번씩 점검
  const lastSavedRef = useRef(lastSavedAt)
  lastSavedRef.current = lastSavedAt
  const checkedSavedAt = useRef<number | null>(null)
  const [retryTick, setRetryTick] = useState(0)
  const scheduleRetry = () => {
    // 반영 기록을 비워 둬야 내용이 그대로여도 다음 점검에서 다시 시도함
    lastWritten.current = { ...lastWritten.current, sig: '' }
    window.setTimeout(() => setRetryTick((n) => n + 1), RETRY_MS)
  }

  const write = useCallback(async () => {
    if (!canWrite || !getValidToken() || !navigator.onLine) return
    if (writing.current) {
      writeAgain.current = true
      return
    }
    writing.current = true
    checkedSavedAt.current = lastSavedRef.current
    try {
      const snap = dataRef.current
      // 기기 시계 기준 오늘(자정 직후 store 의 today 갱신 전이어도 정확히)
      const day = todayKey()
      const calendarId = await ensurePlannerCalendar(snap.calendarId)
      if (calendarId !== snap.calendarId)
        // 캘린더 ID를 바꾼 시각을 남겨, 기기 간 병합 때 최신 값이 이기게 함
        replace((d) => ({ ...d, calendarId, stamps: { ...d.stamps, calendarId: Date.now() } }))
      const { ids, failed } = await reconcileTodos(calendarId, snap.todos, day)
      // 이벤트 ID 기록(내용은 그대로라 updatedAt 은 올리지 않음)
      replace((d) => {
        let changed = false
        const todos = d.todos.map((t) => {
          const id = ids[t.id] ?? null
          const cur = t.calendarEventId ?? null
          if (wantsEvent(t) && id && id !== cur) {
            changed = true
            return { ...t, calendarEventId: id }
          }
          // 완료했거나 기한이 없어 일정이 지워진 할 일은 이벤트 ID도 비움
          if (!wantsEvent(t) && cur) {
            changed = true
            return { ...t, calendarEventId: null }
          }
          return t
        })
        return changed ? { ...d, todos } : d
      })
      if (failed > 0) {
        // 반영 완료로 기록하지 않음 → 30초 뒤 다시 점검하면서 지우기 재시도
        setAccessBlocked(false)
        setError(`캘린더 일정 ${failed}개를 반영하지 못했어요. 30초 뒤 다시 시도해요.`)
        scheduleRetry()
        return
      }
      // 실제로 반영한 스냅샷 기준으로 기록 → 그사이 바뀐 내용은 다음 쓰기에서 처리
      const sig = sigOf({ ...snap, calendarId }, day)
      const now = Date.now()
      lastWritten.current = { sig, at: now }
      setWrittenSig(sig)
      setLastWrittenAt(now)
      localStorage.setItem(WRITTEN_AT_KEY, String(now))
      setAccessBlocked(false)
      setError(null)
    } catch (e) {
      if (e instanceof CalendarAccessError) {
        setAccessBlocked(true)
        setError(e.message)
      } else if (!(e instanceof AuthError || e instanceof NetworkError)) {
        console.error(e)
        setError(e instanceof Error ? e.message : String(e))
        scheduleRetry()
      }
    } finally {
      writing.current = false
      if (writeAgain.current) {
        writeAgain.current = false
        window.setTimeout(write, 300)
      }
    }
  }, [replace, canWrite])

  // 할 일이 바뀌면 드라이브 저장을 기다리지 않고 1.5초 뒤 바로 반영.
  // 드라이브 동기화가 끝날 때마다(lastSavedAt) 캘린더 전체를 앱 목록과 비교해 맞춤.
  // 토큰이 없어 못 쓴 경우 tokenVersion(새 토큰)이 바뀌면 다시 시도, 실패하면 30초 뒤(retryTick) 다시 시도
  useEffect(() => {
    if (!canWrite || !driveReady) return
    const stale = Date.now() - lastWritten.current.at > RECHECK_MS
    const newSync = lastSavedAt !== checkedSavedAt.current
    if (signature === lastWritten.current.sig && !stale && !newSync) return
    const t = window.setTimeout(write, WRITE_DEBOUNCE_MS)
    return () => window.clearTimeout(t)
  }, [canWrite, driveReady, status, signature, write, tokenVersion, lastSavedAt, retryTick])

  // ---------------------------------------------------------------- 읽기: 기본 캘린더
  const [events, setEvents] = useState<GEventMap>({})
  const [lastReadAt, setLastReadAt] = useState<number | null>(null)
  const [range, setRangeState] = useState<[DateKey, DateKey] | null>(null)
  const rangeRef = useRef(range)
  rangeRef.current = range

  const setRange = useCallback((start: DateKey, end: DateKey) => {
    setRangeState((r) => (r && r[0] === start && r[1] === end ? r : [start, end]))
  }, [])

  const read = useCallback(async () => {
    const r = rangeRef.current
    if (!r || !canRead || !getValidToken() || !navigator.onLine) return
    try {
      const map = await fetchPrimaryEvents(r[0], r[1])
      setEvents((prev) => ({ ...prev, ...map }))
      setLastReadAt(Date.now())
    } catch (e) {
      if (!(e instanceof AuthError || e instanceof NetworkError)) {
        console.error(e)
        setError(e instanceof Error ? e.message : String(e))
      }
    }
  }, [canRead])

  // 보고 있는 기간이 바뀌거나, 로그인 상태가 정상이 되거나, 새 토큰을 받으면 불러오기
  const connected = status === 'saved' || status === 'saving'
  useEffect(() => {
    if (connected) read()
  }, [range, connected, read, tokenVersion])

  // 2분마다, 앱으로 돌아올 때 다시 불러오기
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') read()
    }
    const id = window.setInterval(tick, REFRESH_MS)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [read])

  // 연결이 끊기거나(로그아웃) 읽기 권한이 없으면 표시하던 일정 지우기
  useEffect(() => {
    if (status === 'signedOut' || status === 'local' || !canRead) setEvents({})
  }, [status, canRead])

  // 권한이 빠지면 이전 오류도 지우기
  useEffect(() => {
    if (!canRead && !canWrite) setError(null)
  }, [canRead, canWrite])

  const recreateCalendar = useCallback(() => {
    // 캘린더 ID를 비우면(최신 시각 기록) 다음 쓰기에서 새 캘린더를 만들고 기한 있는 할 일을 모두 다시 씀
    setAccessBlocked(false)
    setError(null)
    replace((d) => ({ ...d, calendarId: null, stamps: { ...d.stamps, calendarId: Date.now() } }))
  }, [replace])

  const pendingWrite = canWrite && signature !== writtenSig
  const value = useMemo(
    () => ({
      events,
      setRange,
      error,
      canWrite,
      canRead,
      lastWrittenAt,
      lastReadAt,
      pendingWrite,
      accessBlocked,
      recreateCalendar,
    }),
    [events, setRange, error, canWrite, canRead, lastWrittenAt, lastReadAt, pendingWrite, accessBlocked, recreateCalendar],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useCalendar(): CalendarCtx {
  const c = useContext(Ctx)
  if (!c) throw new Error('CalendarProvider 가 필요합니다')
  return c
}
