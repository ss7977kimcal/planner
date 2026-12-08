// Google Identity Services(토큰 방식) 로그인 + Drive appDataFolder 저장
// 서버가 없으므로 접근 토큰(1시간 유효)만 사용합니다.

export const CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || ''

export const SCOPE_DRIVE = 'https://www.googleapis.com/auth/drive.appdata'
/** 앱이 만든 캘린더("플래너 할 일")만 만들고 쓰기 */
export const SCOPE_CAL_APP = 'https://www.googleapis.com/auth/calendar.app.created'
/** 기본 캘린더 일정 읽기 전용 */
export const SCOPE_CAL_READ = 'https://www.googleapis.com/auth/calendar.events.readonly'

export const SCOPES = [SCOPE_DRIVE, SCOPE_CAL_APP, SCOPE_CAL_READ]

const TOKEN_KEY = 'planner-google-token'
const CONNECTED_KEY = 'planner-google-connected'
const FILE_ID_KEY = 'planner-drive-file-id'
const GRANTED_KEY = 'planner-google-granted'
const FILE_NAME = 'planner-data.json'

export class AuthError extends Error {}
export class NetworkError extends Error {}

// ---------- GIS 최소 타입 ----------
interface TokenResponse {
  access_token: string
  expires_in: number
  scope: string
  error?: string
  error_description?: string
}
interface TokenClient {
  requestAccessToken(o?: { prompt?: string; scope?: string }): void
}
declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient(cfg: {
            client_id: string
            scope: string
            callback: (r: TokenResponse) => void
            error_callback?: (e: { type: string; message?: string }) => void
          }): TokenClient
          revoke(token: string, done?: () => void): void
        }
      }
    }
  }
}

let gisPromise: Promise<void> | null = null
export function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve()
  if (!gisPromise)
    gisPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = 'https://accounts.google.com/gsi/client'
      s.async = true
      s.onload = () => resolve()
      s.onerror = () => {
        gisPromise = null
        reject(new NetworkError('구글 로그인 스크립트를 불러오지 못했어요'))
      }
      document.head.appendChild(s)
    })
  return gisPromise
}

// ---------- 토큰 ----------
interface StoredToken {
  token: string
  expiresAt: number
  /** 실제로 허용된 권한(공백 구분) */
  scope?: string
}

function readToken(): StoredToken | null {
  try {
    return JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null') as StoredToken | null
  } catch {
    return null
  }
}

export function getValidToken(): string | null {
  const t = readToken()
  if (t && t.expiresAt - 60_000 > Date.now()) return t.token
  return null
}

/**
 * 지금까지 허용된 권한(공백 구분).
 * 토큰이 만료돼 지워져도 기억해 두었다가, 다시 연결할 때 같은 권한만 조용히 요청합니다.
 * 2단계 때 받은 토큰(권한 기록 없음)은 드라이브 권한만 있는 것으로 봅니다.
 */
export function grantedScopes(): string {
  const fromToken = readToken()?.scope
  if (fromToken) return fromToken
  const saved = localStorage.getItem(GRANTED_KEY)
  if (saved) return saved
  return wasConnected() ? SCOPE_DRIVE : ''
}

/** 지금 저장된 토큰의 만료 시각(ms). 토큰이 없으면 null */
export function tokenExpiresAt(): number | null {
  return readToken()?.expiresAt ?? null
}

export function hasScope(scope: string): boolean {
  return grantedScopes().split(' ').includes(scope)
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY)
}

export function wasConnected(): boolean {
  return localStorage.getItem(CONNECTED_KEY) === '1'
}

let tokenClient: TokenClient | null = null
let pending: { resolve: (t: string) => void; reject: (e: Error) => void } | null = null
/** 진행 중인 토큰 요청(여러 곳에서 동시에 불러도 팝업은 하나만) */
let inflight: Promise<string> | null = null

/**
 * 반드시 사용자 탭(클릭) 안에서 호출하세요. 팝업이 열립니다.
 * - 처음 로그인하거나 all=true(캘린더 권한 허용)면 권한 3개 모두를 동의 화면으로 요청
 * - 그 외(토큰 만료 후 다시 연결)는 이미 허용된 권한만 조용히 요청 → 동의 화면이 반복해서 뜨지 않음
 */
export function requestToken(opts: { all?: boolean } = {}): Promise<string> {
  if (inflight && !opts.all) return inflight
  const p = doRequestToken(opts).finally(() => {
    if (inflight === p) inflight = null
  })
  inflight = p
  return p
}

async function doRequestToken(opts: { all?: boolean }): Promise<string> {
  if (!CLIENT_ID) throw new Error('VITE_GOOGLE_CLIENT_ID 가 설정되지 않았어요')
  await loadGis()
  if (!tokenClient)
    tokenClient = window.google!.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPES.join(' '),
      callback: (r) => {
        const p = pending
        pending = null
        if (r.error || !r.access_token) return p?.reject(new AuthError(r.error_description || r.error || '로그인 실패'))
        localStorage.setItem(
          TOKEN_KEY,
          JSON.stringify({ token: r.access_token, expiresAt: Date.now() + r.expires_in * 1000, scope: r.scope }),
        )
        localStorage.setItem(GRANTED_KEY, r.scope)
        localStorage.setItem(CONNECTED_KEY, '1')
        p?.resolve(r.access_token)
      },
      error_callback: (e) => {
        const p = pending
        pending = null
        const msg =
          e.type === 'popup_failed_to_open'
            ? '로그인 창이 차단됐어요. 화면을 한 번 더 탭하거나 브라우저에서 팝업을 허용해 주세요.'
            : e.type === 'popup_closed'
              ? '로그인 창이 닫혔어요. 다시 연결을 눌러 주세요.'
              : e.message || e.type
        p?.reject(new AuthError(msg))
      },
    })
  return new Promise((resolve, reject) => {
    pending?.reject(new AuthError('새 요청으로 대체됨'))
    const me = { resolve, reject }
    pending = me
    // 팝업이 응답 없이 남아 있어도 요청이 영원히 걸려 있지 않도록
    window.setTimeout(() => {
      if (pending === me) {
        pending = null
        reject(new AuthError('로그인 응답 시간 초과'))
      }
    }, 2 * 60 * 1000)
    if (opts.all || !wasConnected()) {
      tokenClient!.requestAccessToken({ prompt: 'consent', scope: SCOPES.join(' ') })
    } else {
      const granted = SCOPES.filter(hasScope)
      if (!granted.includes(SCOPE_DRIVE)) granted.unshift(SCOPE_DRIVE)
      tokenClient!.requestAccessToken({ prompt: '', scope: granted.join(' ') })
    }
  })
}

export function signOut() {
  const t = getValidToken()
  if (t && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(t)
  clearToken()
  localStorage.removeItem(CONNECTED_KEY)
  localStorage.removeItem(GRANTED_KEY)
  localStorage.removeItem(FILE_ID_KEY)
}

// ---------- 공통 fetch ----------
export async function gfetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = getValidToken()
  if (!token) throw new AuthError('토큰 없음')
  let res: Response
  try {
    res = await fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` } })
  } catch {
    throw new NetworkError('네트워크 오류')
  }
  if (res.status === 401) {
    clearToken()
    throw new AuthError('토큰 만료')
  }
  return res
}

async function ok(res: Response): Promise<Response> {
  if (!res.ok) throw new Error(`Google API 오류 ${res.status}: ${await res.text().catch(() => '')}`)
  return res
}

// ---------- Drive appDataFolder ----------
const DRIVE = 'https://www.googleapis.com/drive/v3/files'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files'

async function findFileId(): Promise<string | null> {
  const cached = localStorage.getItem(FILE_ID_KEY)
  if (cached) return cached
  const q = encodeURIComponent(`name='${FILE_NAME}'`)
  const res = await ok(await gfetch(`${DRIVE}?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)&orderBy=modifiedTime desc`))
  const { files } = (await res.json()) as { files: { id: string }[] }
  const id = files[0]?.id ?? null
  if (id) localStorage.setItem(FILE_ID_KEY, id)
  return id
}

/** 파일이 없으면 null */
export async function downloadData<T>(): Promise<{ id: string; data: T } | null> {
  const id = await findFileId()
  if (!id) return null
  const res = await gfetch(`${DRIVE}/${id}?alt=media`)
  if (res.status === 404) {
    localStorage.removeItem(FILE_ID_KEY)
    return downloadData<T>()
  }
  await ok(res)
  return { id, data: (await res.json()) as T }
}

export async function createData(data: unknown): Promise<string> {
  const boundary = 'planner' + Math.random().toString(36).slice(2)
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
    JSON.stringify({ name: FILE_NAME, parents: ['appDataFolder'], mimeType: 'application/json' }) +
    `\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
    JSON.stringify(data) +
    `\r\n--${boundary}--`
  const res = await ok(
    await gfetch(`${UPLOAD}?uploadType=multipart&fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    }),
  )
  const { id } = (await res.json()) as { id: string }
  localStorage.setItem(FILE_ID_KEY, id)
  return id
}

export async function updateData(id: string, data: unknown): Promise<void> {
  await ok(
    await gfetch(`${UPLOAD}/${id}?uploadType=media`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(data),
    }),
  )
}
