import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { usePlanner } from './store'
import { merge, normalize } from './lib/merge'
import {
  AuthError,
  CLIENT_ID,
  NetworkError,
  createData,
  downloadData,
  getValidToken,
  SCOPE_DRIVE,
  grantedScopes,
  hasScope,
  loadGis,
  requestToken,
  signOut as gSignOut,
  tokenExpiresAt,
  updateData,
  wasConnected,
} from './lib/google'
import type { PlannerData } from './types'

export type SyncStatus =
  | 'local' // 클라이언트 ID 없음: 이 기기에만 저장
  | 'signedOut' // 로그인 전
  | 'reconnect' // 토큰 만료: 탭해서 다시 연결
  | 'saving'
  | 'saved'
  | 'offline'
  | 'error'

interface Sync {
  status: SyncStatus
  error: string | null
  connect: () => Promise<void>
  /** 캘린더 권한까지 모두 요청(동의 화면) */
  grantAll: () => Promise<void>
  /** 지금 허용된 권한(공백 구분). 바뀌면 캘린더 기능이 다시 판단 */
  scopes: string
  /** 새 토큰을 받을 때마다 1씩 증가 → 캘린더가 밀린 작업을 바로 처리 */
  tokenVersion: number
  /** 마지막으로 드라이브와 동기화(저장)에 성공한 시각(ms) */
  lastSavedAt: number | null
  /** 아직 드라이브에 올라가지 않은 변경이 있는지 */
  pendingSave: boolean
  syncNow: () => void
  signOut: () => void
}

const SyncCtx = createContext<Sync | null>(null)

/** 드라이브 저장에 필요한 것: 유효한 토큰 + 드라이브 권한 (캘린더 권한은 상관없음) */
export const tokenReady = () => !!getValidToken() && hasScope(SCOPE_DRIVE)

const SYNCED_KEY = 'planner-last-synced'
const SAVED_AT_KEY = 'planner-last-saved-at'
/** 만료 이 시간 전부터 미리 갱신 시도 */
const REFRESH_BEFORE_MS = 5 * 60 * 1000
/** 탭으로 갱신하다 실패(창 닫음 등)하면 이 시간 동안은 다시 띄우지 않음 */
const GESTURE_COOLDOWN_MS = 30 * 1000
/** getValidToken 이 토큰을 만료로 보는 여유 시간과 같게 */
const EXPIRY_MARGIN_MS = 60 * 1000
const DEBOUNCE_MS = 2000
const PULL_INTERVAL_MS = 2 * 60 * 1000

export function SyncProvider({ children }: { children: ReactNode }) {
  const { data, replace } = usePlanner()
  const dataRef = useRef(data)
  dataRef.current = data

  const initial: SyncStatus = !CLIENT_ID ? 'local' : tokenReady() ? 'saving' : wasConnected() ? 'reconnect' : 'signedOut'
  const [status, setStatus] = useState<SyncStatus>(initial)
  const [error, setError] = useState<string | null>(null)
  const [scopes, setScopes] = useState(grantedScopes)
  const [tokenVersion, setTokenVersion] = useState(0)
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(() => Number(localStorage.getItem(SAVED_AT_KEY)) || null)
  const lastSynced = useRef<string>(localStorage.getItem(SYNCED_KEY) ?? '')
  const running = useRef(false)
  const again = useRef(false)

  const markSynced = (json: string) => {
    lastSynced.current = json
    if (json) {
      const now = Date.now()
      setLastSavedAt(now)
      localStorage.setItem(SAVED_AT_KEY, String(now))
    }
    try {
      localStorage.setItem(SYNCED_KEY, json)
    } catch {
      /* noop */
    }
  }

  /** 받기 → 합치기 → (달라졌으면) 올리기 */
  const run = useCallback(async () => {
    if (!CLIENT_ID) return
    if (running.current) {
      again.current = true
      return
    }
    if (!tokenReady()) {
      setStatus(wasConnected() ? 'reconnect' : 'signedOut')
      return
    }
    if (!navigator.onLine) {
      setStatus('offline')
      return
    }
    running.current = true
    setStatus('saving')
    try {
      const remote = await downloadData<PlannerData>()
      const local = dataRef.current
      const remoteData = remote ? normalize(remote.data) : null
      const merged = remoteData ? merge(local, remoteData) : normalize(local)
      const json = JSON.stringify(merged)
      if (!remote) await createData(merged)
      else if (json !== JSON.stringify(remoteData)) await updateData(remote.id, merged)
      markSynced(json)
      // 네트워크 대기 중에 바뀐 내용이 있어도 잃지 않도록 현재 값과 다시 합침
      replace((cur) => merge(cur, merged))
      setError(null)
      setStatus('saved')
    } catch (e) {
      if (e instanceof AuthError) setStatus('reconnect')
      else if (e instanceof NetworkError || !navigator.onLine) setStatus('offline')
      else {
        setStatus('error')
        setError(e instanceof Error ? e.message : String(e))
        console.error(e)
      }
    } finally {
      running.current = false
      if (again.current) {
        again.current = false
        window.setTimeout(run, 300)
      }
    }
  }, [replace])

  // 변경 시 2초 디바운스 저장
  useEffect(() => {
    if (!CLIENT_ID) return
    const json = JSON.stringify(data)
    if (json === lastSynced.current) return
    if (!tokenReady()) {
      setStatus(wasConnected() ? 'reconnect' : 'signedOut')
      return
    }
    if (!navigator.onLine) {
      setStatus('offline')
      return
    }
    setStatus('saving')
    const t = window.setTimeout(run, DEBOUNCE_MS)
    return () => window.clearTimeout(t)
  }, [data, run])

  // 시작 시 불러오기, 2분마다 다시 불러오기, 온라인 복귀/앱 복귀 시 동기화
  useEffect(() => {
    if (!CLIENT_ID) return
    loadGis().catch(() => {}) // 로그인 버튼 탭 시 팝업이 막히지 않도록 미리 로드
    run()
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') run()
    }, PULL_INTERVAL_MS)
    const onOnline = () => run()
    const onOffline = () => setStatus('offline')
    const onVisible = () => document.visibilityState === 'visible' && run()
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(id)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [run])

  /**
   * all: 권한 3개 모두 요청(동의 화면) / quiet: 자동 갱신(실패해도 오류 문구 없이 '다시 연결'만 표시)
   * @returns 새 토큰을 받았는지
   */
  const login = useCallback(
    async (all: boolean, quiet = false): Promise<boolean> => {
      try {
        await requestToken({ all })
        setScopes(grantedScopes())
        setTokenVersion((v) => v + 1)
        if (!hasScope(SCOPE_DRIVE)) {
          setStatus('reconnect')
          setError('드라이브 저장 권한은 꼭 필요해요. 다시 연결을 누르고 체크해 주세요.')
          return true
        }
        await run()
        return true
      } catch (e) {
        if (quiet) {
          // 자동 갱신 실패(브라우저가 팝업을 막음 등): 토큰이 아직 살아 있으면 그대로, 만료됐으면 '다시 연결'
          if (!tokenReady()) setStatus(wasConnected() ? 'reconnect' : 'signedOut')
        } else if (e instanceof NetworkError) setStatus('offline')
        else if (all && tokenReady()) {
          // 캘린더 권한 창을 닫은 경우: 드라이브 저장은 그대로 유지
          setError(null)
        } else {
          setStatus(wasConnected() ? 'reconnect' : 'signedOut')
          setError(e instanceof Error ? e.message : String(e))
        }
        return false
      }
    },
    [run],
  )
  const connect = useCallback(async () => {
    await login(false)
  }, [login])
  const grantAll = useCallback(async () => {
    await login(true)
  }, [login])

  // ---------------------------------------------------------------- 토큰 자동 갱신
  // 서버가 없어서 토큰 갱신에는 구글 팝업이 잠깐 필요하고, 브라우저는 탭 없이 뜨는 팝업을 막습니다.
  // 1) 만료 5분 전: 조용히 갱신 시도(막히면 그냥 넘어감)
  // 2) 만료 시각: 바로 '다시 연결' 표시
  // 3) 만료 직전·만료 후 앱 아무 곳이나 탭하면: 그 탭으로 자동 갱신 → 밀린 저장·캘린더 쓰기 바로 처리
  const triedFor = useRef<number | null>(null)
  const gestureFailedAt = useRef(0)

  useEffect(() => {
    if (!CLIENT_ID || !wasConnected()) return
    const exp = tokenExpiresAt()
    if (!exp) return
    const timers: number[] = []
    const now = Date.now()
    if (triedFor.current !== exp) {
      timers.push(
        window.setTimeout(() => {
          triedFor.current = exp
          login(false, true)
        }, Math.max(0, exp - REFRESH_BEFORE_MS - now)),
      )
    }
    timers.push(
      window.setTimeout(() => {
        if (!tokenReady()) setStatus(wasConnected() ? 'reconnect' : 'signedOut')
      }, Math.max(0, exp - EXPIRY_MARGIN_MS - now + 500)),
    )
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [tokenVersion, status, login])

  useEffect(() => {
    if (!CLIENT_ID) return
    const onGesture = () => {
      if (!wasConnected()) return
      const exp = tokenExpiresAt() ?? 0
      if (exp - Date.now() > REFRESH_BEFORE_MS) return // 아직 넉넉함
      if (Date.now() - gestureFailedAt.current < GESTURE_COOLDOWN_MS) return
      login(false, true).then((ok) => {
        if (!ok) gestureFailedAt.current = Date.now()
      })
    }
    document.addEventListener('pointerup', onGesture, true)
    document.addEventListener('keydown', onGesture, true)
    return () => {
      document.removeEventListener('pointerup', onGesture, true)
      document.removeEventListener('keydown', onGesture, true)
    }
  }, [login])

  const signOut = useCallback(() => {
    gSignOut()
    markSynced('')
    setLastSavedAt(null)
    localStorage.removeItem(SAVED_AT_KEY)
    setScopes('')
    setStatus('signedOut')
  }, [])

  return (
    <SyncCtx.Provider
      value={{
        status,
        error,
        connect,
        grantAll,
        scopes,
        tokenVersion,
        lastSavedAt,
        pendingSave: !!CLIENT_ID && JSON.stringify(data) !== lastSynced.current,
        syncNow: run,
        signOut,
      }}
    >
      {children}
    </SyncCtx.Provider>
  )
}

export function useSync(): Sync {
  const s = useContext(SyncCtx)
  if (!s) throw new Error('SyncProvider 가 필요합니다')
  return s
}
