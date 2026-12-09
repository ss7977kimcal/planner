import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { type PlannerData, type Todo } from './types'
import { todayKey, type DateKey } from './lib/date'
import { normalize } from './lib/merge'

const STORAGE_KEY = 'planner-data-v1'

function load(): PlannerData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return normalize(raw ? JSON.parse(raw) : {})
  } catch {
    return normalize({})
  }
}

function save(data: PlannerData) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {
    /* 저장 공간 부족 등은 무시 */
  }
}

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`)

interface Store {
  data: PlannerData
  today: DateKey
  addTodo: (title: string, date: DateKey, due: DateKey | null) => void
  updateTodo: (id: string, patch: Partial<Pick<Todo, 'title' | 'due' | 'done' | 'date'>>) => void
  toggleTodo: (id: string) => void
  deleteTodo: (id: string) => void
  setSchedule: (date: DateKey, hour: number, text: string) => void
  setMemo: (date: DateKey, text: string) => void
  /** 구글 캘린더 일정 완료 표시 토글(앱 데이터에만 저장) */
  toggleGcalDone: (key: string) => void
  /** 동기화 등 외부에서 데이터 전체를 바꿀 때 */
  replace: (fn: (d: PlannerData) => PlannerData) => void
}

const Ctx = createContext<Store | null>(null)

export function PlannerProvider({ children }: { children: ReactNode }) {
  const [today, setToday] = useState(todayKey)
  const [data, setData] = useState<PlannerData>(load)

  // 날짜가 바뀌었는지 주기적으로 확인(자정 넘김, 앱 복귀)
  useEffect(() => {
    const check = () => setToday(todayKey())
    const id = window.setInterval(check, 30_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])

  useEffect(() => {
    save(data)
  }, [data])

  const mutate = useCallback((fn: (d: PlannerData) => PlannerData) => {
    setData((d) => normalize({ ...fn(d), updatedAt: Date.now() }))
  }, [])

  const replace = useCallback((fn: (d: PlannerData) => PlannerData) => {
    setData((d) => {
      const next = fn(d)
      return JSON.stringify(next) === JSON.stringify(d) ? d : next
    })
  }, [])

  const store = useMemo<Store>(
    () => ({
      data,
      today,
      replace,
      addTodo: (title, date, due) =>
        mutate((d) => {
          const now = Date.now()
          const todo: Todo = { id: uid(), title: title.trim(), done: false, date, due, createdAt: now, updatedAt: now }
          return { ...d, todos: [...d.todos, todo] }
        }),
      updateTodo: (id, patch) =>
        mutate((d) => ({
          ...d,
          todos: d.todos.map((t) => (t.id === id ? { ...t, ...patch, updatedAt: Date.now() } : t)),
        })),
      toggleTodo: (id) =>
        mutate((d) => ({
          ...d,
          todos: d.todos.map((t) => (t.id === id ? { ...t, done: !t.done, updatedAt: Date.now() } : t)),
        })),
      deleteTodo: (id) =>
        mutate((d) => ({
          ...d,
          todos: d.todos.filter((t) => t.id !== id),
          deleted: { ...d.deleted, [id]: Date.now() },
        })),
      setSchedule: (date, hour, text) =>
        mutate((d) => {
          const day = { ...(d.schedule[date] ?? {}) }
          if (text.trim()) day[hour] = text.trim()
          else delete day[hour]
          const schedule = { ...d.schedule }
          if (Object.keys(day).length) schedule[date] = day
          else delete schedule[date]
          return { ...d, schedule, stamps: { ...d.stamps, [`plan:${date}`]: Date.now() } }
        }),
      setMemo: (date, text) =>
        mutate((d) => {
          const memos = { ...d.memos }
          if (text) memos[date] = text
          else delete memos[date]
          return { ...d, memos, stamps: { ...d.stamps, [`memo:${date}`]: Date.now() } }
        }),
      toggleGcalDone: (key) =>
        mutate((d) => {
          const gcalDone = { ...d.gcalDone }
          if (gcalDone[key]) delete gcalDone[key]
          else gcalDone[key] = true
          return { ...d, gcalDone, stamps: { ...d.stamps, [`gcal:${key}`]: Date.now() } }
        }),
    }),
    [data, today, mutate, replace],
  )

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}

export function usePlanner(): Store {
  const s = useContext(Ctx)
  if (!s) throw new Error('PlannerProvider 가 필요합니다')
  return s
}

// ---- 조회 헬퍼 ----
export const todosOn = (data: PlannerData, date: DateKey) => data.todos.filter((t) => t.date === date)

/**
 * 일간 화면에 보일 할 일. 할 일의 날짜(date)는 절대 바꾸지 않고(이월로 옮기지 않음), 보여주기만 함.
 * 오늘 화면에는 그날 할 일에 더해, 미완료 할 일 중
 * - 날짜가 오늘 이전인 것(예전 이월 기능 대신)
 * - 기한이 오늘이거나 지난 것(날짜가 미래여도)
 * 을 함께 보여줌. 구글 캘린더 일정은 지금처럼 기한 날짜 기준
 */
export const todosForDay = (data: PlannerData, date: DateKey, today: DateKey) =>
  data.todos.filter(
    (t) =>
      t.date === date ||
      (date === today && !t.done && (t.date < today || (!!t.due && t.due <= today))),
  )

export const dueOn = (data: PlannerData, date: DateKey) => data.todos.filter((t) => t.due === date)
export const scheduleOn = (data: PlannerData, date: DateKey) =>
  Object.entries(data.schedule[date] ?? {})
    .map(([h, text]) => ({ hour: Number(h), text }))
    .sort((a, b) => a.hour - b.hour)
