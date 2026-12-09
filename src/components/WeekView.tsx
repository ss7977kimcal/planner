import { ChevronRight } from 'lucide-react'
import { WEEKDAYS_KO, formatShort, weekDays, weekdayIndex, type DateKey } from '../lib/date'
import { scheduleOn, todosForDay, usePlanner, visibleOn } from '../store'
import { useCalendar } from '../calendar'
import { gcalCounts, type GEvent } from '../lib/calendar'
import type { PlannerData } from '../types'
import { Dot } from './ui'

export interface DayItem {
  kind: 'due' | 'plan' | 'gcal' | 'todo' | 'done'
  text: string
  key: string
}

/**
 * 하루치 표시 항목: 마감 → 일정(앱 계획 + 구글 캘린더, 시간순) → 할 일 순.
 * 할 일은 일간 화면과 같은 규칙(todosForDay: 만든 날~기한 매일, 완료하면 다음 날부터 숨김)
 */
export function dayItems(data: PlannerData, date: DateKey, today: DateKey, gevents: GEvent[] = []): DayItem[] {
  const visible = todosForDay(data, date, today)
  const dues = visible.filter((t) => t.due === date)
  const dueIds = new Set(dues.map((t) => t.id))
  const timed: (DayItem & { sort: string })[] = [
    ...scheduleOn(data, date).map((p) => ({
      kind: 'plan' as const,
      text: `${String(p.hour).padStart(2, '0')}:00 ${p.text}`,
      key: `p${p.hour}`,
      sort: `${String(p.hour).padStart(2, '0')}:00`,
    })),
    ...gevents.map((g) => ({
      kind: 'gcal' as const,
      text: g.allDay ? `종일 · ${g.title}` : `${g.time} ${g.title}`,
      key: `g${g.id}`,
      sort: g.allDay ? '' : (g.time ?? ''),
    })),
  ].sort((a, b) => a.sort.localeCompare(b.sort))
  return [
    ...dues.map((t) => ({ kind: t.done ? ('done' as const) : ('due' as const), text: `마감 · ${t.title}`, key: `d${t.id}` })),
    ...timed.map(({ kind, text, key }) => ({ kind, text, key })),
    ...visible
      .filter((t) => !dueIds.has(t.id))
      .sort((a, b) => Number(a.done) - Number(b.done))
      .map((t) => ({ kind: t.done ? ('done' as const) : ('todo' as const), text: t.title, key: `t${t.id}` })),
  ]
}

export function ItemRow({ item }: { item: DayItem }) {
  return (
    <li className="flex min-w-0 items-center gap-2.5 text-[13.5px] leading-6">
      <span className="flex w-[9px] justify-center">
        <Dot kind={item.kind} />
      </span>
      <span
        className={`truncate ${item.kind === 'done' ? 'text-faint line-through' : item.kind === 'gcal' ? 'text-sub' : ''}`}
      >
        {item.text}
      </span>
    </li>
  )
}

export function WeekView({ date, onOpenDay }: { date: DateKey; onOpenDay: (d: DateKey) => void }) {
  const { data, today } = usePlanner()
  const { events } = useCalendar()
  const days = weekDays(date)
  // 이번 주 어느 날이든 목록에 보이는 할 일(일간 화면과 같은 규칙, 여러 날 보여도 한 번만 셈)
  const weekTodos = data.todos.filter((t) => days.some((d) => visibleOn(t, d, today)))
  // 완료 개수: 이번 주 할 일 + 이번 주 구글 캘린더 일정
  const weekGcal = days.map((d) => gcalCounts(d, events[d], data.gcalDone))
  const totalCount = weekTodos.length + weekGcal.reduce((n, c) => n + c.total, 0)
  const doneCount = weekTodos.filter((t) => t.done).length + weekGcal.reduce((n, c) => n + c.done, 0)
  const dueCount = data.todos.filter((t) => t.due && t.due >= days[0] && t.due <= days[6]).length
  const isThisWeek = today >= days[0] && today <= days[6]

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between rounded-[16px] bg-white px-4 py-3 text-[14px] tnum">
        <span>
          {isThisWeek ? '이번 주' : '이 주'} 할 일 <b className="font-semibold">{doneCount}</b>/{totalCount} 완료
        </span>
        <span className="flex items-center gap-1.5 text-sub">
          <Dot kind="due" />
          마감 <b className="font-semibold text-ink">{dueCount}</b>건
        </span>
      </div>

      {days.map((d) => {
        const items = dayItems(data, d, today, events[d])
        const wd = weekdayIndex(d)
        const isToday = d === today
        return (
          <button
            key={d}
            type="button"
            onClick={() => onOpenDay(d)}
            className={`block w-full overflow-hidden rounded-[16px] bg-white text-left ${
              isToday ? 'outline-2 -outline-offset-2 outline-ink' : ''
            }`}
          >
            <div className="flex min-h-11 items-center justify-between bg-card-head px-4 py-2">
              <span className="flex items-center gap-2 text-[14px] font-semibold tnum">
                <span className={wd === 6 ? 'text-blue-600' : wd === 0 ? 'text-red-500' : ''}>{WEEKDAYS_KO[wd]}</span>
                <span>{formatShort(d)}</span>
                {isToday && <span className="rounded-full bg-ink px-2 py-0.5 text-[11px] text-white">오늘</span>}
              </span>
              <ChevronRight size={17} className="text-faint" />
            </div>
            <div className="px-4 py-2.5">
              {items.length === 0 ? (
                <p className="text-[13px] leading-6 text-faint">일정 없음</p>
              ) : (
                <ul className="space-y-0.5">
                  {items.slice(0, 3).map((it) => (
                    <ItemRow key={it.key} item={it} />
                  ))}
                  {items.length > 3 && <li className="pl-[19px] text-[12px] leading-5 text-sub">+{items.length - 3}개 더</li>}
                </ul>
              )}
            </div>
          </button>
        )
      })}
    </div>
  )
}
