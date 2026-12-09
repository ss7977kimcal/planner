// Google Calendar API
// - "플래너 할 일" 캘린더(앱이 만든 것)에만 쓰기
// - 기본(primary) 캘린더는 읽기만
import { addDays, toKey, fromKey, type DateKey } from './date'
import { AuthError, NetworkError, gfetch } from './google'
import type { Todo } from '../types'

const CAL = 'https://www.googleapis.com/calendar/v3'
export const PLANNER_CALENDAR_NAME = '플래너 할 일'
/** 이벤트 extendedProperties.private 에 넣는 할 일 ID 키 */
const TODO_KEY = 'plannerTodoId'

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

async function check(res: Response): Promise<Response> {
  if (!res.ok) throw new ApiError(res.status, `Calendar API ${res.status}: ${await res.text().catch(() => '')}`)
  return res
}

const enc = encodeURIComponent
const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json; charset=UTF-8' },
  body: JSON.stringify(body),
})

// ---------------------------------------------------------------- 쓰기용 캘린더

/** 저장된 "플래너 할 일" 캘린더에 접근할 수 없음(다른 프로젝트가 만들었거나 지워짐). 자동으로 새로 만들지 않음 */
export class CalendarAccessError extends Error {}

/**
 * 저장된 캘린더 ID가 접근 가능하면 그대로 씁니다.
 * - 저장된 ID가 없을 때(처음 쓰는 경우)만 새로 만듭니다.
 * - 저장된 ID가 있는데 접근이 안 되면(calendar.app.created 는 같은 OAuth 클라이언트가 만든 캘린더만 접근 가능)
 *   중복 생성을 막기 위해 새로 만들지 않고 CalendarAccessError 를 던집니다.
 */
export async function ensurePlannerCalendar(knownId: string | null): Promise<string> {
  if (knownId) {
    const res = await gfetch(`${CAL}/calendars/${enc(knownId)}?fields=id`)
    if (res.ok) return knownId
    if ([403, 404, 410].includes(res.status))
      throw new CalendarAccessError(
        '"플래너 할 일" 캘린더에 접근할 수 없어서 캘린더 쓰기를 멈췄어요. (로그인한 앱이 만든 캘린더가 아님)',
      )
    await check(res)
  }
  const res = await check(
    await gfetch(
      `${CAL}/calendars?fields=id`,
      jsonInit('POST', {
        summary: PLANNER_CALENDAR_NAME,
        description: '데일리 플래너 앱이 자동으로 관리하는 캘린더입니다. 기한이 있는 할 일이 종일 일정으로 표시돼요.',
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
    ),
  )
  return ((await res.json()) as { id: string }).id
}

interface CalEvent {
  id: string
  summary?: string
  status?: string
  updated?: string
  start?: { date?: string; dateTime?: string }
  end?: { date?: string; dateTime?: string }
  extendedProperties?: { private?: Record<string, string> }
}

async function listAll(calendarId: string, params: string): Promise<CalEvent[]> {
  const items: CalEvent[] = []
  let pageToken = ''
  do {
    const res = await check(
      await gfetch(
        `${CAL}/calendars/${enc(calendarId)}/events?${params}&maxResults=2500` +
          `&fields=nextPageToken,items(id,summary,status,updated,start,end,extendedProperties)` +
          (pageToken ? `&pageToken=${enc(pageToken)}` : ''),
      ),
    )
    const body = (await res.json()) as { items?: CalEvent[]; nextPageToken?: string }
    items.push(...(body.items ?? []))
    pageToken = body.nextPageToken ?? ''
  } while (pageToken)
  return items
}

/**
 * 할 일 ID로 항상 같은 이벤트 ID를 만듭니다(base32hex: 0-9, a-v).
 * 두 기기가 동시에 만들어도 같은 ID라서 중복이 생기지 않습니다.
 */
export function eventIdFor(todoId: string): string {
  const hex = Array.from(new TextEncoder().encode(todoId), (b) => b.toString(16).padStart(2, '0')).join('')
  return `pt${hex}`
}

/** 기한이 지난 할 일의 캘린더 제목 앞에 붙는 표시 */
const OVERDUE_PREFIX = '⚠ '

type Desired = { summary: string; start: { date: DateKey }; end: { date: DateKey } }

/**
 * 할 일 → 캘린더 종일 일정의 기간 [시작, 끝] (끝 포함). 앱의 date·due는 바꾸지 않음
 * - 기한 없음: 그 할 일 날짜 하루. 지났으면 오늘 하루
 * - 기한 있음(아직 안 지남): 오늘(만든 날이 미래면 만든 날)부터 기한 날까지 이어지는 일정 하나
 *   → 날짜가 바뀌면 시작일이 오늘로 당겨져 지난 날짜에는 남지 않음
 * - 기한 지남: 오늘 하루, 제목 앞에 "⚠ "
 */
export function eventSpanFor(t: Todo, today: DateKey): { start: DateKey; end: DateKey; overdue: boolean } {
  if (!t.due) {
    const d = t.date < today ? today : t.date
    return { start: d, end: d, overdue: false }
  }
  if (t.due < today) return { start: today, end: today, overdue: true }
  let start = t.date > today ? t.date : today
  if (start > t.due) start = t.due // 기한이 만든 날보다 앞인 특이한 경우: 기한 하루
  return { start, end: t.due, overdue: false }
}

function desiredEvent(t: Todo, today: DateKey): Desired {
  const { start, end, overdue } = eventSpanFor(t, today)
  return {
    summary: (overdue ? OVERDUE_PREFIX : '') + t.title,
    start: { date: start },
    end: { date: addDays(end, 1) }, // 종일 일정의 end 는 다음 날(포함 안 됨)
  }
}

async function insertEvent(calendarId: string, t: Todo, want: Desired): Promise<string> {
  const id = eventIdFor(t.id)
  const body = {
    id,
    ...want,
    transparency: 'transparent',
    reminders: { useDefault: false, overrides: [] },
    extendedProperties: { private: { [TODO_KEY]: t.id } },
  }
  const res = await gfetch(`${CAL}/calendars/${enc(calendarId)}/events?fields=id`, jsonInit('POST', body))
  if (res.status === 409) {
    // 같은 ID가 이미 있거나(다른 기기에서 생성) 예전에 지워진 경우 → 덮어써서 복구
    await check(
      await gfetch(
        `${CAL}/calendars/${enc(calendarId)}/events/${id}?fields=id`,
        jsonInit('PUT', { ...body, status: 'confirmed' }),
      ),
    )
    return id
  }
  await check(res)
  return id
}

async function patchEvent(calendarId: string, eventId: string, t: Todo, want: Desired) {
  await check(
    await gfetch(
      `${CAL}/calendars/${enc(calendarId)}/events/${enc(eventId)}?fields=id`,
      jsonInit('PATCH', { ...want, extendedProperties: { private: { [TODO_KEY]: t.id } } }),
    ),
  )
}

async function deleteEvent(calendarId: string, eventId: string) {
  const res = await gfetch(`${CAL}/calendars/${enc(calendarId)}/events/${enc(eventId)}`, { method: 'DELETE' })
  if (res.ok || res.status === 404 || res.status === 410) return
  await check(res)
}

export interface ReconcileResult {
  /** 할 일 ID → 이벤트 ID (캘린더에 있어야 하는 할 일만) */
  ids: Record<string, string>
  /** 만들기·고치기·지우기에 실패한 일정 개수(다음 점검 때 다시 시도) */
  failed: number
}

/** 캘린더에 일정이 있어야 하는 할 일: 기한 유무와 상관없이 아직 완료하지 않은 것 전부 */
export const wantsEvent = (t: Todo) => !t.done

/**
 * "플래너 할 일" 캘린더를 앱의 할 일 목록과 **완전히 똑같이** 맞춥니다(앱 전용 캘린더).
 * - 미완료 할 일 전부 → 종일 일정 생성/수정(날짜·제목 규칙은 desiredEvent)
 * - 그 밖의 일정은 모두 삭제: 완료한 할 일, 삭제·기한 삭제된 할 일, 앱에 없는 할 일,
 *   할 일 ID가 없는 일정(직접 넣은 것 포함), 같은 할 일의 중복
 * - 하나가 실패해도 나머지는 계속 처리하고 실패 개수를 돌려줌
 */
export async function reconcileTodos(calendarId: string, todos: Todo[], today: DateKey): Promise<ReconcileResult> {
  const events = await listAll(calendarId, 'showDeleted=false')
  const byTodo = new Map<string, CalEvent[]>()
  const extra: CalEvent[] = []
  for (const e of events) {
    const tid = e.extendedProperties?.private?.[TODO_KEY]
    if (tid) byTodo.set(tid, [...(byTodo.get(tid) ?? []), e])
    else extra.push(e)
  }

  const ids: Record<string, string> = {}
  const wanted = todos.filter(wantsEvent)
  const wantedIds = new Set(wanted.map((t) => t.id))
  let failed = 0
  /** 실패해도 멈추지 않고 개수만 셈(로그인·네트워크 문제는 전체 중단) */
  const attempt = async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn()
    } catch (err) {
      if (err instanceof AuthError || err instanceof NetworkError) throw err
      console.error(err)
      failed++
      return null
    }
  }
  const remove = (e: CalEvent) => attempt(() => deleteEvent(calendarId, e.id))

  for (const t of wanted) {
    const list = byTodo.get(t.id) ?? []
    const keep =
      list.find((e) => e.id === eventIdFor(t.id)) ?? list.find((e) => e.id === t.calendarEventId) ?? list[0]
    for (const e of list) if (e !== keep) await remove(e)

    const want = desiredEvent(t, today)
    if (!keep) {
      const id = await attempt(() => insertEvent(calendarId, t, want))
      if (id) ids[t.id] = id
    } else {
      if (keep.summary !== want.summary || keep.start?.date !== want.start.date || keep.end?.date !== want.end.date)
        await attempt(() => patchEvent(calendarId, keep.id, t, want))
      ids[t.id] = keep.id
    }
  }

  // 앱 목록에 없는 일정은 모두 삭제(유예 없음)
  for (const [tid, list] of byTodo) if (!wantedIds.has(tid)) for (const e of list) await remove(e)
  for (const e of extra) await remove(e)
  return { ids, failed }
}

// ---------------------------------------------------------------- 기본 캘린더 읽기

export interface GEvent {
  /** 화면용 고유 키(여러 날 일정은 날짜가 붙음) */
  id: string
  /** 구글 캘린더 원래 일정 ID(반복 일정은 회차별 ID) */
  sourceId: string
  title: string
  allDay: boolean
  /** 시간 일정의 시작 시(0-23). 종일이면 null */
  hour: number | null
  /** "09:30" (종일이면 null) */
  time: string | null
  /** 여러 날에 걸친 시간 일정의 둘째 날 이후 */
  continued?: boolean
}

/** 일정 완료 표시 키: 날짜 + 일정 ID */
export const gcalDoneKey = (date: DateKey, e: GEvent) => `${date}|${e.sourceId}`

/** 하루치 일정의 전체/완료 개수 (상단 "할 일 n/m 완료"에 더하는 용도) */
export function gcalCounts(date: DateKey, gevents: GEvent[] | undefined, gcalDone: Record<string, true>) {
  const list = gevents ?? []
  return { total: list.length, done: list.filter((e) => gcalDone[gcalDoneKey(date, e)]).length }
}

export type GEventMap = Record<DateKey, GEvent[]>

const pad = (n: number) => String(n).padStart(2, '0')

/** 기본 캘린더에서 [start, endExclusive) 기간의 일정을 날짜별로 펼쳐서 가져옵니다. */
export async function fetchPrimaryEvents(start: DateKey, endExclusive: DateKey): Promise<GEventMap> {
  const timeMin = fromKey(start).toISOString()
  const timeMax = fromKey(endExclusive).toISOString()
  const raw = await listAll(
    'primary',
    `singleEvents=true&orderBy=startTime&timeMin=${enc(timeMin)}&timeMax=${enc(timeMax)}`,
  )

  const map: GEventMap = {}
  for (let d = start; d < endExclusive; d = addDays(d, 1)) map[d] = []
  const push = (d: DateKey, e: GEvent) => {
    if (d >= start && d < endExclusive) map[d].push(e)
  }

  for (const e of raw) {
    if (e.status === 'cancelled') continue
    if (e.extendedProperties?.private?.[TODO_KEY]) continue // 혹시 플래너 이벤트가 섞여 있으면 제외
    const title = e.summary?.trim() || '(제목 없음)'
    if (e.start?.date) {
      const endD = e.end?.date ?? addDays(e.start.date, 1)
      for (let d = e.start.date; d < endD; d = addDays(d, 1))
        push(d, { id: `${e.id}@${d}`, sourceId: e.id, title, allDay: true, hour: null, time: null })
    } else if (e.start?.dateTime) {
      const s = new Date(e.start.dateTime)
      const en = new Date(e.end?.dateTime ?? e.start.dateTime)
      const sKey = toKey(s)
      push(sKey, {
        id: e.id,
        sourceId: e.id,
        title,
        allDay: false,
        hour: s.getHours(),
        time: `${pad(s.getHours())}:${pad(s.getMinutes())}`,
      })
      // 자정을 넘기는 일정은 다음 날들 맨 위에 "(계속)"으로
      const lastMoment = new Date(en.getTime() - 1)
      for (let d = addDays(sKey, 1); d <= toKey(lastMoment); d = addDays(d, 1))
        push(d, { id: `${e.id}@${d}`, sourceId: e.id, title, allDay: true, hour: null, time: null, continued: true })
    }
  }
  for (const d of Object.keys(map))
    map[d].sort((a, b) => Number(b.allDay) - Number(a.allDay) || (a.time ?? '').localeCompare(b.time ?? ''))
  return map
}

export { AuthError, NetworkError }
