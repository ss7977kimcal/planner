// 인증 서버(Cloudflare Worker, worker/ 폴더)를 통한 구글 로그인 + Drive appDataFolder 저장
// - 로그인: 인증 서버로 이동 → 구글 동의 → 돌아오면서 세션 키를 받음(한 번만)
// - 액세스 토큰(1시간)은 만료 전에 인증 서버 /token 에서 조용히 새로 받음(팝업·탭 불필요)
// - 리프레시 토큰과 클라이언트 보안 비밀은 인증 서버에만 있음

export const AUTH_URL = ((import.meta.env.VITE_AUTH_URL as string | undefined) ?? '').trim().replace(/\/+$/, '')
/** 인증 서버 주소가 없으면 이 기기에만 저장 */
export const AUTH_ENABLED = !!AUTH_URL

export const SCOPE_DRIVE = 'https://www.googleapis.com/auth/drive.appdata'
/** 앱이 만든 캘린더("플래너 할 일")만 만들고 쓰기 */
export const SCOPE_CAL_APP = 'https://www.googleapis.com/auth/calendar.app.created'
/** 기본 캘린더 일정 읽기 전용 */
export const SCOPE_CAL_READ = 'https://www.googleapis.com/auth/calendar.events.readonly'

export const SCOPES = [SCOPE_DRIVE, SCOPE_CAL_APP, SCOPE_CAL_READ]

const TOKEN_KEY = 'planner-google-token'
/** 인증 서버 세션 키(이게 있으면 로그인 유지 상태) */
const SESSION_KEY = 'planner-session'
const FILE_ID_KEY = 'planner-drive-file-id'
const GRANTED_KEY = 'planner-google-granted'
/** 예전(GIS 팝업 방식) 로그인 표시. 정리용 */
const OLD_CONNECTED_KEY = 'planner-google-connected'
const FILE_NAME = 'planner-data.json'

export class AuthError extends Error {}
export class NetworkError extends Error {}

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

function saveToken(token: string, expiresIn: number, scope: string) {
  localStorage.setItem(TOKEN_KEY, JSON.stringify({ token, expiresAt: Date.now() + expiresIn * 1000, scope }))
  localStorage.setItem(GRANTED_KEY, scope)
}

export function getValidToken(): string | null {
  const t = readToken()
  if (t && t.expiresAt - 60_000 > Date.now()) return t.token
  return null
}

/** 지금까지 허용된 권한(공백 구분). 토큰이 만료돼 지워져도 기억해 둠 */
export function grantedScopes(): string {
  return readToken()?.scope || localStorage.getItem(GRANTED_KEY) || ''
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

/** 로그인 유지 중인지(인증 서버 세션이 있는지) */
export function wasConnected(): boolean {
  return !!localStorage.getItem(SESSION_KEY)
}

/**
 * 예전(GIS 팝업 방식) 로그인 흔적 정리. 앱 시작 시 한 번 호출.
 * 세션 없이 남은 토큰은 예전 방식 토큰이라 곧 만료되고 갱신도 안 되므로 지우고 새 로그인으로 넘어가게 함.
 * (주소에 #auth= 가 있으면 곧 새 세션이 생기므로 건드리지 않음)
 * @returns 정리한 게 있었는지
 */
export function cleanupLegacyAuth(): boolean {
  if (wasConnected() || location.hash.startsWith('#auth=')) return false
  const had = !!localStorage.getItem(TOKEN_KEY) || !!localStorage.getItem(OLD_CONNECTED_KEY)
  if (!had) return false
  clearToken()
  localStorage.removeItem(OLD_CONNECTED_KEY)
  localStorage.removeItem(GRANTED_KEY)
  return true
}

// ---------- 인증 서버 ----------

/** 구글 로그인(동의 화면)으로 이동. 돌아오면 handleAuthRedirect 가 처리 */
export function startLogin(): void {
  if (!AUTH_ENABLED) throw new Error('VITE_AUTH_URL 이 설정되지 않았어요')
  const ret = location.origin + location.pathname
  location.assign(`${AUTH_URL}/login?return=${encodeURIComponent(ret)}`)
}

async function authFetch(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(`${AUTH_URL}${path}`, init)
  } catch {
    throw new NetworkError('인증 서버에 연결하지 못했어요')
  }
}

const AUTH_ERRORS: Record<string, string> = {
  not_allowed: '플래너 계정으로만 로그인할 수 있어요.',
  access_denied: '로그인을 취소했어요.',
  no_refresh_token: '로그인 유지 정보를 받지 못했어요. 다시 로그인해 주세요.',
  expired: '로그인 시간이 지났어요. 다시 로그인해 주세요.',
}

/**
 * 로그인 후 돌아온 주소(#auth=… 또는 #auth_error=…)를 처리. 앱 시작 시 한 번 호출.
 * @returns 'ok'(로그인 완료) | 오류 문구 | null(해당 없음)
 */
export async function handleAuthRedirect(): Promise<string | null> {
  const m = location.hash.match(/^#(auth|auth_error)=([^&]+)/)
  if (!m) return null
  history.replaceState(null, '', location.pathname + location.search) // 주소에서 코드 지우기
  const value = decodeURIComponent(m[2])
  if (m[1] === 'auth_error') return AUTH_ERRORS[value] ?? `로그인 실패 (${value})`
  const res = await authFetch('/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: value }),
  })
  const body = (await res.json().catch(() => ({}))) as {
    session?: string
    access_token?: string
    expires_in?: number
    scope?: string
    error?: string
  }
  if (!res.ok || !body.session || !body.access_token)
    return AUTH_ERRORS[body.error ?? ''] ?? `로그인 실패 (${body.error ?? res.status})`
  localStorage.setItem(SESSION_KEY, body.session)
  localStorage.removeItem(OLD_CONNECTED_KEY)
  saveToken(body.access_token, body.expires_in ?? 3600, body.scope ?? '')
  return 'ok'
}

/** 진행 중인 갱신(여러 곳에서 동시에 불러도 요청은 하나만) */
let inflight: Promise<string> | null = null

/** 인증 서버에서 새 액세스 토큰을 조용히 받음. 세션이 무효면 AuthError(세션 삭제) */
export function refreshToken(): Promise<string> {
  if (inflight) return inflight
  const p = (async () => {
    const sid = localStorage.getItem(SESSION_KEY)
    if (!sid) throw new AuthError('로그인이 필요해요')
    const res = await authFetch('/token', { method: 'POST', headers: { Authorization: `Bearer ${sid}` } })
    if (res.status === 401) {
      // 리프레시 토큰이 취소·만료됨 → 다시 로그인 필요
      localStorage.removeItem(SESSION_KEY)
      clearToken()
      throw new AuthError('로그인이 만료됐어요. 다시 로그인해 주세요.')
    }
    const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; scope?: string }
    if (!res.ok || !body.access_token) throw new Error(`인증 서버 오류 ${res.status}`)
    saveToken(body.access_token, body.expires_in ?? 3600, body.scope ?? grantedScopes())
    return body.access_token
  })().finally(() => {
    if (inflight === p) inflight = null
  })
  inflight = p
  return p
}

export async function signOut() {
  const sid = localStorage.getItem(SESSION_KEY)
  clearToken()
  localStorage.removeItem(SESSION_KEY)
  localStorage.removeItem(GRANTED_KEY)
  localStorage.removeItem(FILE_ID_KEY)
  localStorage.removeItem(OLD_CONNECTED_KEY)
  if (sid && AUTH_ENABLED)
    await authFetch('/logout', { method: 'POST', headers: { Authorization: `Bearer ${sid}` }, keepalive: true }).catch(
      () => {},
    )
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
