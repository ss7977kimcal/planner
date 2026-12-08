import { emptyData, type PlannerData, type Todo } from '../types'

/** 삭제 기록은 60일 지나면 정리 */
const TOMBSTONE_TTL = 60 * 24 * 60 * 60 * 1000

const sortObj = <T>(o: Record<string, T>): Record<string, T> =>
  Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))

/** 필드 기본값 채우기 + 키 순서 고정(같은 내용이면 같은 JSON이 되도록) */
export function normalize(input: Partial<PlannerData>): PlannerData {
  const d = { ...emptyData(), ...input }
  return {
    ...d,
    todos: [...d.todos].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)),
    schedule: sortObj(Object.fromEntries(Object.entries(d.schedule).map(([k, v]) => [k, sortObj(v)]))),
    memos: sortObj(d.memos),
    gcalDone: sortObj(d.gcalDone),
    deleted: sortObj(d.deleted),
    stamps: sortObj(d.stamps),
  }
}

/**
 * 두 기기의 데이터를 항목 단위로 합칩니다.
 * - 할 일: id 기준, updatedAt 이 더 최근인 쪽. 삭제 기록이 더 최근이면 삭제.
 * - 메모/시간 계획: 날짜별로 더 최근에 수정된 쪽.
 */
export function merge(a: PlannerData, b: PlannerData): PlannerData {
  const now = Date.now()

  const deleted: Record<string, number> = {}
  for (const src of [a.deleted, b.deleted])
    for (const [id, ts] of Object.entries(src)) {
      if (now - ts > TOMBSTONE_TTL) continue
      deleted[id] = Math.max(deleted[id] ?? 0, ts)
    }

  const todoMap = new Map<string, Todo>()
  for (const t of [...a.todos, ...b.todos]) {
    const prev = todoMap.get(t.id)
    if (!prev || t.updatedAt > prev.updatedAt) todoMap.set(t.id, t)
  }
  const todos = [...todoMap.values()].filter((t) => !(deleted[t.id] && deleted[t.id] >= t.updatedAt))

  const stamps: Record<string, number> = {}
  for (const src of [a.stamps, b.stamps])
    for (const [k, ts] of Object.entries(src)) stamps[k] = Math.max(stamps[k] ?? 0, ts)

  const pick = <T>(kind: 'memo' | 'plan' | 'gcal', getA: Record<string, T>, getB: Record<string, T>) => {
    const out: Record<string, T> = {}
    const dates = new Set([...Object.keys(getA), ...Object.keys(getB)])
    for (const k of [...Object.keys(a.stamps), ...Object.keys(b.stamps)])
      if (k.startsWith(kind + ':')) dates.add(k.slice(kind.length + 1))
    for (const date of dates) {
      const key = `${kind}:${date}`
      const sa = a.stamps[key] ?? 0
      const sb = b.stamps[key] ?? 0
      const v = sb > sa ? getB[date] : sa > sb ? getA[date] : (getA[date] ?? getB[date])
      if (v !== undefined) out[date] = v
    }
    return out
  }

  return normalize({
    ...b,
    ...a,
    todos,
    deleted,
    stamps,
    memos: pick('memo', a.memos, b.memos),
    schedule: pick('plan', a.schedule, b.schedule),
    gcalDone: pick('gcal', a.gcalDone, b.gcalDone),
    lastRollover: [a.lastRollover, b.lastRollover].filter(Boolean).sort().pop() ?? null,
    // 캘린더 ID는 마지막으로 바꾼 쪽(stamps.calendarId)이 이김. 시각이 같으면 정렬해서 하나로 수렴
    calendarId:
      (a.stamps.calendarId ?? 0) > (b.stamps.calendarId ?? 0)
        ? a.calendarId
        : (b.stamps.calendarId ?? 0) > (a.stamps.calendarId ?? 0)
          ? b.calendarId
          : ([a.calendarId, b.calendarId].filter(Boolean).sort()[0] ?? null),
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
  })
}
