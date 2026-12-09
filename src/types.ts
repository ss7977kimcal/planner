import type { DateKey } from './lib/date'

export interface Todo {
  id: string
  title: string
  done: boolean
  /** 할 일을 만든 날짜(바뀌지 않음. 미완료면 오늘 화면에도 함께 보임) */
  date: DateKey
  /** 마감일 */
  due: DateKey | null
  /** 완료한 날(완료 취소하면 null). 예전 데이터엔 없음 → 만든 날에 완료한 것으로 봄 */
  doneOn?: DateKey | null
  createdAt: number
  updatedAt: number
  /** "플래너 할 일" 캘린더에 만들어진 일정 ID */
  calendarEventId?: string | null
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
  /** 예전 이월 기능의 흔적(더 이상 안 씀, 기존 데이터 호환용) */
  lastRollover: DateKey | null
  /** 앱이 만든 "플래너 할 일" 캘린더 ID */
  calendarId: string | null
  /**
   * 구글 캘린더 일정의 앱 내 완료 표시(캘린더는 건드리지 않음): { '2026-12-08|일정ID': true }
   * 병합용 수정 시각은 stamps['gcal:<키>']
   */
  gcalDone: Record<string, true>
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
    calendarId: null,
    gcalDone: {},
    updatedAt: 0,
  }
}
