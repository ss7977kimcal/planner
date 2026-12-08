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
  syncNow: () => void
  signOut: () => void
}

const SyncCtx = createContext<Sync | null>(null)

/** 드라이브 저장에 필요한 것: 유효한 토큰 + 드라이브 권한 (캘린더 권한은 상관없음) */
export const tokenReady = () => !!getValidToken() && hasScope(SCOPE_DRIVE)

const SYNCED_KEY = 'planner-last-synced'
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
  const lastSynced = useRef<string>(localStorage.getItem(SYNCED_KEY) ?? '')
  const running = useRef(false)
  const again = useRef(false)

  const markSynced = (json: string) => {
    lastSynced.current = json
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

  const login = useCallback(
    async (all: boolean) => {
      try {
        await requestToken({ all })
        setScopes(grantedScopes())
        if (!hasScope(SCOPE_DRIVE)) {
          setStatus('reconnect')
          setError('드라이브 저장 권한은 꼭 필요해요. 다시 연결을 누르고 체크해 주세요.')
          return
        }
        await run()
      } catch (e) {
        if (e instanceof NetworkError) setStatus('offline')
        else if (all && tokenReady()) {
          // 캘린더 권한 창을 닫은 경우: 드라이브 저장은 그대로 유지
          setError(null)
        } else {
          setStatus(wasConnected() ? 'reconnect' : 'signedOut')
          setError(e instanceof Error ? e.message : String(e))
        }
      }
    },
    [run],
  )
  const connect = useCallback(() => login(false), [login])
  const grantAll = useCallback(() => login(true), [login])

  const signOut = useCallback(() => {
    gSignOut()
    markSynced('')
    setScopes('')
    setStatus('signedOut')
  }, [])

  return (
    <SyncCtx.Provider value={{ status, error, connect, grantAll, scopes, syncNow: run, signOut }}>
      {children}
    </SyncCtx.Provider>
  )
}

export function useSync(): Sync {
  const s = useContext(SyncCtx)
  if (!s) throw new Error('SyncProvider 가 필요합니다')
  return s
}
