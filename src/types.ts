import type { DateKey } from './lib/date'

export interface Todo {
  id: string
  title: string
  done: boolean
  /** 할 일이 놓인 날짜(미완료면 다음 날로 이월됨) */
  date: DateKey
  /** 마감일 */
  due: DateKey | null
  createdAt: number
  updatedAt: number
}

export interface PlannerData {
  version: 1
  todos: Todo[]
  /** 날짜별 시간대 계획: { '2026-12-07': { '9': '회의' } } */
  schedule: Record<DateKey, Record<string, string>>
  /** 날짜별 메모 */
  memos: Record<DateKey, string>
  /** 삭제된 할 일 기록(기기 간 병합용): { todoId: 삭제시각 } */
  deleted: Record<string, number>
  /** 날짜별 메모/계획의 마지막 수정 시각(병합용): { 'memo:2026-12-07': ts, 'plan:2026-12-07': ts } */
  stamps: Record<string, number>
  /** 마지막으로 이월 처리를 한 날짜 */
  lastRollover: DateKey | null
  updatedAt: number
}

export const HOURS = Array.from({ length: 18 }, (_, i) => i + 6) // 6 … 23

export function emptyData(): PlannerData {
  return {
    version: 1,
    todos: [],
    schedule: {},
    memos: {},
    deleted: {},
    stamps: {},
    lastRollover: null,
    updatedAt: 0,
  }
}
