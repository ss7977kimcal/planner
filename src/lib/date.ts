// 날짜는 모두 로컬 기준 'YYYY-MM-DD' 문자열(DateKey)로 다룹니다.
export type DateKey = string

const pad = (n: number) => String(n).padStart(2, '0')

export function toKey(d: Date): DateKey {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function fromKey(key: DateKey): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function todayKey(): DateKey {
  return toKey(new Date())
}

export function addDays(key: DateKey, n: number): DateKey {
  const d = fromKey(key)
  d.setDate(d.getDate() + n)
  return toKey(d)
}

export function addMonths(key: DateKey, n: number): DateKey {
  const d = fromKey(key)
  const day = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + n)
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  d.setDate(Math.min(day, last))
  return toKey(d)
}

/** 월요일 시작 주의 첫날 */
export function startOfWeek(key: DateKey): DateKey {
  const d = fromKey(key)
  const dow = (d.getDay() + 6) % 7 // 월=0 … 일=6
  return addDays(key, -dow)
}

export function weekDays(key: DateKey): DateKey[] {
  const start = startOfWeek(key)
  return Array.from({ length: 7 }, (_, i) => addDays(start, i))
}

/** 월요일 시작 달력 그리드(6주 고정 아님, 필요한 주만큼) */
export function monthGrid(key: DateKey): DateKey[] {
  const d = fromKey(key)
  const first = toKey(new Date(d.getFullYear(), d.getMonth(), 1))
  const last = toKey(new Date(d.getFullYear(), d.getMonth() + 1, 0))
  const start = startOfWeek(first)
  const end = addDays(startOfWeek(last), 6)
  const days: DateKey[] = []
  for (let k = start; k <= end; k = addDays(k, 1)) days.push(k)
  return days
}

export const WEEKDAYS_KO = ['일', '월', '화', '수', '목', '금', '토']

export function weekdayIndex(key: DateKey): number {
  return fromKey(key).getDay()
}

/** "12월 7일 월요일" */
export function formatLong(key: DateKey): string {
  const d = fromKey(key)
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEKDAYS_KO[d.getDay()]}요일`
}

/** "12/7" */
export function formatShort(key: DateKey): string {
  const d = fromKey(key)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

export function formatMonth(key: DateKey): string {
  const d = fromKey(key)
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월`
}

export function formatWeekRange(key: DateKey): string {
  const days = weekDays(key)
  const a = fromKey(days[0])
  const b = fromKey(days[6])
  if (a.getMonth() === b.getMonth()) return `${a.getMonth() + 1}월 ${a.getDate()}일 – ${b.getDate()}일`
  return `${a.getMonth() + 1}월 ${a.getDate()}일 – ${b.getMonth() + 1}월 ${b.getDate()}일`
}

export function sameMonth(a: DateKey, b: DateKey): boolean {
  return a.slice(0, 7) === b.slice(0, 7)
}

/** 기준일(1970-01-01)로부터 지난 일수 — 영어 회화 순환용 */
export function dayNumber(key: DateKey): number {
  const d = fromKey(key)
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000)
}
