import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { usePlanner } from './store'
import { merge, normalize } from './lib/merge'
import {
  AUTH_ENABLED,
  AuthError,
  NetworkError,
  cleanupLegacyAuth,
  createData,
  downloadData,
  getValidToken,
  SCOPE_DRIVE,
  grantedScopes,
  handleAuthRedirect,
  hasScope,
  refreshToken,
  signOut as gSignOut,
  startLogin,
  tokenExpiresAt,
  updateData,
  wasConnected,
} from './lib/google'
import type { PlannerData } from './types'

export type SyncStatus =
  | 'local' // 인증 서버 주소 없음: 이 기기에만 저장
  | 'signedOut' // 로그인 전(또는 로그인 유지가 끊김)
  | 'reconnect' // 드라이브 권한이 없음: 다시 로그인해서 허용 필요
  | 'saving'
  | 'saved'
  | 'offline'
  | 'error'

interface Sync {
  status: SyncStatus
  error: string | null
  /** 로그인(세션이 있으면 조용히 갱신, 없으면 구글 로그인 화면으로 이동) */
  connect: () => Promise<void>
  /** 권한 3개를 다시 요청(구글 동의 화면으로 이동) */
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
/** 만료 이 시간 전에 미리 새 토큰을 받음 */
const REFRESH_BEFORE_MS = 5 * 60 * 1000
/** 갱신이 실패(네트워크 등)하면 이 간격으로 다시 시도 */
const RETRY_MS = 30 * 1000
const DEBOUNCE_MS = 2000
const PULL_INTERVAL_MS = 2 * 60 * 1000

// 예전 방식(GIS 팝업) 토큰은 모듈을 불러올 때 바로 정리 → 첫 화면부터 새 로그인 상태로 판단
const legacyCleaned = AUTH_ENABLED && cleanupLegacyAuth()

export function SyncProvider({ children }: { children: ReactNode }) {
  const { data, replace } = usePlanner()
  const dataRef = useRef(data)
  dataRef.current = data

  // 세션이 있으면 토큰이 만료돼 있어도 곧 자동으로 갱신되므로 '저장 중'으로 시작
  const initial: SyncStatus = !AUTH_ENABLED ? 'local' : wasConnected() ? 'saving' : 'signedOut'
  const [status, setStatus] = useState<SyncStatus>(initial)
  const [error, setError] = useState<string | null>(
    legacyCleaned ? '로그인 방식이 바뀌었어요. 구글 로그인을 한 번만 다시 해 주세요.' : null,
  )
  const [scopes, setScopes] = useState(grantedScopes)
  const [tokenVersion, setTokenVersion] = useState(0)
  const [retryTick, setRetryTick] = useState(0)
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

  /** 인증 서버에서 조용히 새 토큰 받기. @returns 성공 여부 */
  const refresh = useCallback(async (): Promise<boolean> => {
    try {
      await refreshToken()
      setScopes(grantedScopes())
      setTokenVersion((v) => v + 1)
      return true
    } catch (e) {
      if (e instanceof AuthError) {
        // 세션이 무효(권한 취소·6개월 미사용 등) → 다시 로그인해야 함
        setScopes('')
        setStatus('signedOut')
        setError(e.message)
      } else {
        setStatus(e instanceof NetworkError || !navigator.onLine ? 'offline' : 'error')
        if (!(e instanceof NetworkError)) setError(e instanceof Error ? e.message : String(e))
        window.setTimeout(() => setRetryTick((n) => n + 1), RETRY_MS)
      }
      return false
    }
  }, [])

  /** 받기 → 합치기 → (달라졌으면) 올리기 */
  const run = useCallback(async () => {
    if (!AUTH_ENABLED) return
    if (running.current) {
      again.current = true
      return
    }
    if (!navigator.onLine) {
      setStatus('offline')
      return
    }
    running.current = true
    try {
      // 토큰이 없거나 만료됐으면 먼저 조용히 갱신
      if (!getValidToken()) {
        if (!wasConnected()) {
          setStatus('signedOut')
          return
        }
        setStatus('saving')
        if (!(await refresh())) return
      }
      if (!hasScope(SCOPE_DRIVE)) {
        setStatus('reconnect')
        setError('드라이브 저장 권한이 없어요. 다시 로그인해서 모두 허용해 주세요.')
        return
      }
      setStatus('saving')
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
      if (e instanceof AuthError) {
        // 토큰이 서버에서 거절됨(401) → 한 번 갱신하고 다시 시도
        if (wasConnected() && (await refresh())) again.current = true
      } else if (e instanceof NetworkError || !navigator.onLine) setStatus('offline')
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
  }, [replace, refresh])

  // 변경 시 2초 디바운스 저장(토큰이 만료돼 있으면 run 이 먼저 갱신)
  useEffect(() => {
    if (!AUTH_ENABLED) return
    const json = JSON.stringify(data)
    if (json === lastSynced.current) return
    if (!wasConnected()) {
      setStatus('signedOut')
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

  // 시작 시: 로그인 후 돌아온 경우 처리 → 불러오기. 2분마다, 온라인 복귀/앱 복귀 시 동기화
  useEffect(() => {
    if (!AUTH_ENABLED) return
    let alive = true
    handleAuthRedirect()
      .then((r) => {
        if (!alive) return
        if (r === 'ok') {
          setScopes(grantedScopes())
          setTokenVersion((v) => v + 1)
          setError(null)
        } else if (r) {
          setError(r)
        }
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => alive && run())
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
      alive = false
      window.clearInterval(id)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [run])

  // ---------------------------------------------------------------- 토큰 자동 갱신
  // 만료 5분 전에 인증 서버에서 조용히 새 토큰을 받음(팝업·탭 불필요). 실패하면 30초마다 다시 시도
  useEffect(() => {
    if (!AUTH_ENABLED || !wasConnected()) return
    const exp = tokenExpiresAt() ?? 0
    const t = window.setTimeout(
      () => {
        refresh().then((ok) => {
          if (ok) run()
        })
      },
      Math.max(0, exp - REFRESH_BEFORE_MS - Date.now()),
    )
    return () => window.clearTimeout(t)
  }, [tokenVersion, retryTick, refresh, run])

  const connect = useCallback(async () => {
    if (wasConnected()) {
      if (await refresh()) await run()
    } else {
      startLogin()
    }
  }, [refresh, run])

  const grantAll = useCallback(async () => {
    startLogin()
  }, [])

  const signOut = useCallback(() => {
    gSignOut()
    markSynced('')
    setLastSavedAt(null)
    localStorage.removeItem(SAVED_AT_KEY)
    setScopes('')
    setError(null)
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
        pendingSave: AUTH_ENABLED && JSON.stringify(data) !== lastSynced.current,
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
