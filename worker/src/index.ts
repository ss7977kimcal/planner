// 플래너 인증 서버 (Cloudflare Worker)
// - 구글 OAuth 인증 코드 방식 + PKCE 로 리프레시 토큰을 받아 서버(KV)에 암호화해서 보관
// - 앱에는 1시간짜리 액세스 토큰만 발급. 앱은 세션 키로 /token 을 불러 조용히 새 토큰을 받음
// - 클라이언트 ID·보안 비밀·허용 이메일·암호화 키는 모두 Worker 비밀 환경 변수(wrangler secret)에만 둠

export interface Env {
  SESSIONS: KVNamespace
  /** 비밀 변수 */
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET: string
  /** 로그인을 허용할 단 하나의 구글 계정 이메일 */
  ALLOWED_EMAIL: string
  /** AES-GCM 256비트 키(base64) */
  ENC_KEY: string
  /** 일반 변수(wrangler.toml): 앱 주소 목록(쉼표 구분). CORS·로그인 후 돌아갈 주소 검사에 사용 */
  APP_ORIGINS: string
}

const SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/calendar.app.created',
  'https://www.googleapis.com/auth/calendar.events.readonly',
]

const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth'
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token'
const GOOGLE_REVOKE = 'https://oauth2.googleapis.com/revoke'

const STATE_COOKIE = 'planner_oauth'
const HANDOFF_TTL = 120 // 로그인 직후 앱에 넘겨주는 일회용 코드 유효 시간(초)

// ---------------------------------------------------------------- 유틸

const enc = new TextEncoder()
const dec = new TextDecoder()

function b64url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function fromB64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4))
  return Uint8Array.from(b, (c) => c.charCodeAt(0))
}
function fromB64(s: string): Uint8Array {
  return Uint8Array.from(atob(s.trim()), (c) => c.charCodeAt(0))
}
const randomToken = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)))

async function sha256(s: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s))))
}

let keyCache: { raw: string; key: CryptoKey } | null = null
async function aesKey(env: Env): Promise<CryptoKey> {
  if (keyCache?.raw === env.ENC_KEY) return keyCache.key
  const key = await crypto.subtle.importKey('raw', fromB64(env.ENC_KEY), 'AES-GCM', false, ['encrypt', 'decrypt'])
  keyCache = { raw: env.ENC_KEY, key }
  return key
}
async function encrypt(env: Env, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(env), enc.encode(text)))
  return `${b64url(iv)}.${b64url(ct)}`
}
async function decrypt(env: Env, blob: string): Promise<string> {
  const [iv, ct] = blob.split('.')
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64url(iv) }, await aesKey(env), fromB64url(ct))
  return dec.decode(pt)
}

const origins = (env: Env) =>
  env.APP_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean)

/** 로그인 후 돌아갈 주소가 허용된 앱 주소인지 */
function safeReturn(env: Env, url: string | null): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    return origins(env).includes(u.origin) ? `${u.origin}${u.pathname}` : null
  } catch {
    return null
  }
}

function cors(env: Env, req: Request): Record<string, string> {
  const o = req.headers.get('Origin') ?? ''
  if (!origins(env).includes(o)) return {}
  return {
    'Access-Control-Allow-Origin': o,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
}

function json(env: Env, req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors(env, req) },
  })
}

function redirect(to: string, headers: Record<string, string> = {}): Response {
  return new Response(null, { status: 302, headers: { Location: to, 'Cache-Control': 'no-store', ...headers } })
}

function readCookie(req: Request, name: string): string | null {
  const m = (req.headers.get('Cookie') ?? '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`))
  return m ? m[1] : null
}

interface Session {
  /** 암호화된 리프레시 토큰 */
  rt: string
  email: string
  createdAt: number
}
const sessionKey = async (sid: string) => `s:${await sha256(sid)}`

async function bearerSession(env: Env, req: Request): Promise<{ key: string; session: Session } | null> {
  const m = (req.headers.get('Authorization') ?? '').match(/^Bearer\s+(.+)$/)
  if (!m) return null
  const key = await sessionKey(m[1].trim())
  const session = await env.SESSIONS.get<Session>(key, 'json')
  return session ? { key, session } : null
}

interface GoogleToken {
  access_token?: string
  expires_in?: number
  refresh_token?: string
  scope?: string
  id_token?: string
  error?: string
  error_description?: string
}

async function googleToken(params: Record<string, string>): Promise<GoogleToken> {
  const res = await fetch(GOOGLE_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  })
  return (await res.json()) as GoogleToken
}

// ---------------------------------------------------------------- 엔드포인트

/** GET /login?return=<앱 주소> → 구글 동의 화면으로 이동 */
async function login(env: Env, req: Request, url: URL): Promise<Response> {
  const ret = safeReturn(env, url.searchParams.get('return'))
  if (!ret) return new Response('허용되지 않은 앱 주소입니다.', { status: 400 })
  const state = randomToken(16)
  const verifier = randomToken(48)
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(verifier))))
  // state·PKCE 값은 KV 대신 암호화한 짧은 쿠키에 보관(로그인 시도만으로 KV 쓰기 한도를 쓰지 않도록)
  const cookie = await encrypt(env, JSON.stringify({ state, verifier, ret, exp: Date.now() + 10 * 60_000 }))
  const q = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: `${url.origin}/callback`,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent', // 매번 리프레시 토큰을 확실히 받기 위해
    include_granted_scopes: 'true',
    login_hint: env.ALLOWED_EMAIL,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  })
  return redirect(`${GOOGLE_AUTH}?${q}`, {
    'Set-Cookie': `${STATE_COOKIE}=${cookie}; Path=/callback; Max-Age=600; HttpOnly; Secure; SameSite=Lax`,
  })
}

/** GET /callback → 코드 교환, 계정 확인, 세션 생성 후 앱으로 돌아감(#auth=일회용코드) */
async function callback(env: Env, req: Request, url: URL): Promise<Response> {
  const clear = `${STATE_COOKIE}=; Path=/callback; Max-Age=0; HttpOnly; Secure; SameSite=Lax`
  const raw = readCookie(req, STATE_COOKIE)
  let st: { state: string; verifier: string; ret: string; exp: number } | null = null
  try {
    st = raw ? JSON.parse(await decrypt(env, raw)) : null
  } catch {
    st = null
  }
  if (!st || st.exp < Date.now() || st.state !== url.searchParams.get('state'))
    return new Response('로그인 요청이 만료됐거나 올바르지 않아요. 앱에서 다시 로그인해 주세요.', {
      status: 400,
      headers: { 'Set-Cookie': clear, 'Content-Type': 'text/plain; charset=utf-8' },
    })
  const back = (hash: string) => redirect(`${st!.ret}#${hash}`, { 'Set-Cookie': clear })

  const err = url.searchParams.get('error')
  if (err) return back(`auth_error=${encodeURIComponent(err)}`)
  const code = url.searchParams.get('code')
  if (!code) return back('auth_error=no_code')

  const t = await googleToken({
    code,
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    redirect_uri: `${url.origin}/callback`,
    grant_type: 'authorization_code',
    code_verifier: st.verifier,
  })
  if (!t.access_token || !t.id_token) return back(`auth_error=${encodeURIComponent(t.error ?? 'token_exchange')}`)

  // id_token 은 구글 토큰 엔드포인트에서 TLS 로 직접 받은 것이라 서명 검증 없이 내용을 읽어도 됨
  const claims = JSON.parse(dec.decode(fromB64url(t.id_token.split('.')[1]))) as { email?: string; email_verified?: boolean }
  const email = (claims.email ?? '').toLowerCase()
  if (!claims.email_verified || email !== env.ALLOWED_EMAIL.trim().toLowerCase()) {
    // 허용되지 않은 계정: 받은 권한을 바로 취소
    await fetch(`${GOOGLE_REVOKE}?token=${encodeURIComponent(t.refresh_token ?? t.access_token)}`, { method: 'POST' })
    return back('auth_error=not_allowed')
  }
  if (!t.refresh_token) return back('auth_error=no_refresh_token')

  const sid = randomToken(32)
  const session: Session = { rt: await encrypt(env, t.refresh_token), email, createdAt: Date.now() }
  await env.SESSIONS.put(await sessionKey(sid), JSON.stringify(session))

  // 세션 키를 주소에 직접 싣지 않고, 2분짜리 일회용 코드만 넘김
  const handoff = randomToken(24)
  await env.SESSIONS.put(
    `h:${await sha256(handoff)}`,
    JSON.stringify({ sid, access_token: t.access_token, expires_in: t.expires_in, scope: t.scope }),
    { expirationTtl: Math.max(60, HANDOFF_TTL) },
  )
  return back(`auth=${handoff}`)
}

/** POST /session {code} → 일회용 코드를 세션 키 + 첫 액세스 토큰으로 교환 */
async function exchangeHandoff(env: Env, req: Request): Promise<Response> {
  const { code } = (await req.json().catch(() => ({}))) as { code?: string }
  if (!code) return json(env, req, { error: 'bad_request' }, 400)
  const key = `h:${await sha256(code)}`
  const data = await env.SESSIONS.get(key)
  if (!data) return json(env, req, { error: 'expired' }, 400)
  await env.SESSIONS.delete(key)
  const h = JSON.parse(data) as { sid: string; access_token: string; expires_in: number; scope: string }
  return json(env, req, { session: h.sid, access_token: h.access_token, expires_in: h.expires_in, scope: h.scope })
}

/** POST /token (Authorization: Bearer 세션키) → 새 액세스 토큰 */
async function token(env: Env, req: Request): Promise<Response> {
  const found = await bearerSession(env, req)
  if (!found) return json(env, req, { error: 'reauth' }, 401)
  const t = await googleToken({
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    refresh_token: await decrypt(env, found.session.rt),
    grant_type: 'refresh_token',
  })
  if (t.error === 'invalid_grant') {
    // 리프레시 토큰이 취소·만료됨 → 세션 정리, 앱은 다시 로그인
    await env.SESSIONS.delete(found.key)
    return json(env, req, { error: 'reauth' }, 401)
  }
  if (!t.access_token) return json(env, req, { error: t.error ?? 'google_error' }, 502)
  return json(env, req, { access_token: t.access_token, expires_in: t.expires_in, scope: t.scope })
}

/** POST /logout → 구글 권한 취소 + 세션 삭제 */
async function logout(env: Env, req: Request): Promise<Response> {
  const found = await bearerSession(env, req)
  if (found) {
    try {
      const rt = await decrypt(env, found.session.rt)
      await fetch(`${GOOGLE_REVOKE}?token=${encodeURIComponent(rt)}`, { method: 'POST' })
    } catch {
      /* 취소 실패해도 세션은 지움 */
    }
    await env.SESSIONS.delete(found.key)
  }
  return json(env, req, { ok: true })
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    try {
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env, req) })
      if (req.method === 'GET' && url.pathname === '/login') return await login(env, req, url)
      if (req.method === 'GET' && url.pathname === '/callback') return await callback(env, req, url)
      if (req.method === 'POST') {
        // 허용된 앱 주소에서 온 요청만 처리
        if (!origins(env).includes(req.headers.get('Origin') ?? '')) return new Response('forbidden', { status: 403 })
        if (url.pathname === '/session') return await exchangeHandoff(env, req)
        if (url.pathname === '/token') return await token(env, req)
        if (url.pathname === '/logout') return await logout(env, req)
      }
      if (url.pathname === '/') return new Response('planner auth ok', { headers: { 'Content-Type': 'text/plain' } })
      return new Response('not found', { status: 404 })
    } catch (e) {
      console.error(e)
      return json(env, req, { error: 'server_error' }, 500)
    }
  },
}
