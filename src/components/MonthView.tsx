import { ArrowRight } from 'lucide-react'
import { formatLong, fromKey, monthGrid, sameMonth, weekdayIndex, type DateKey } from '../lib/date'
import { dueOn, scheduleOn, usePlanner } from '../store'
import { useCalendar } from '../calendar'
import { Card } from './ui'
import { ItemRow, dayItems } from './WeekView'

const HEAD = ['월', '화', '수', '목', '금', '토', '일']

export function MonthView({
  date,
  onSelect,
  onOpenDay,
}: {
  date: DateKey
  onSelect: (d: DateKey) => void
  onOpenDay: (d: DateKey) => void
}) {
  const { data, today } = usePlanner()
  const { events } = useCalendar()
  const grid = monthGrid(date)
  const items = dayItems(data, date, today, events[date])

  return (
    <div className="space-y-3">
      <section className="overflow-hidden rounded-[16px] bg-white pb-2">
        <div className="grid grid-cols-7 bg-card-head">
          {HEAD.map((h, i) => (
            <div
              key={h}
              className={`py-2.5 text-center text-[12px] font-semibold ${
                i === 5 ? 'text-blue-600' : i === 6 ? 'text-red-500' : 'text-sub'
              }`}
            >
              {h}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 px-1 pt-1">
          {grid.map((d) => {
            const inMonth = sameMonth(d, date)
            const wd = weekdayIndex(d)
            const isToday = d === today
            const selected = d === date
            const hasDue = dueOn(data, d).some((t) => !t.done)
            const hasPlan = scheduleOn(data, d).length > 0
            const hasGcal = (events[d]?.length ?? 0) > 0
            const color = wd === 6 ? 'text-blue-600' : wd === 0 ? 'text-red-500' : 'text-ink'
            return (
              <button
                key={d}
                type="button"
                onClick={() => onSelect(d)}
                aria-label={formatLong(d)}
                aria-pressed={selected}
                className={`flex h-[54px] flex-col items-center justify-start gap-1 rounded-xl pt-1.5 ${
                  selected && !isToday ? 'bg-card-head' : ''
                } ${inMonth ? '' : 'opacity-30'}`}
              >
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-full text-[14px] font-medium tnum ${
                    isToday ? 'bg-ink text-white' : color
                  } ${selected && isToday ? 'ring-2 ring-ink ring-offset-2' : ''}`}
                >
                  {fromKey(d).getDate()}
                </span>
                <span className="flex h-[6px] gap-[3px]">
                  {hasDue && <span className="h-[6px] w-[6px] rounded-full bg-overdue" />}
                  {hasPlan && <span className="h-[6px] w-[6px] rounded-full bg-due-today" />}
                  {hasGcal && <span className="h-[6px] w-[6px] rounded-full bg-gcal" />}
                </span>
              </button>
            )
          })}
        </div>
        <div className="flex justify-end gap-4 px-4 pt-1 text-[11.5px] text-sub">
          <span className="flex items-center gap-1.5">
            <span className="h-[6px] w-[6px] rounded-full bg-overdue" />
            마감
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-[6px] w-[6px] rounded-full bg-due-today" />
            일정
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-[6px] w-[6px] rounded-full bg-gcal" />
            구글 캘린더
          </span>
        </div>
      </section>

      <Card title={formatLong(date)} right={date === today ? <span className="text-[12px] text-sub">오늘</span> : undefined}>
        <div className="px-4 py-3">
          {items.length === 0 ? (
            <p className="py-2 text-center text-[13px] text-faint">이 날은 아직 아무것도 없어요.</p>
          ) : (
            <ul className="space-y-1">
              {items.map((it) => (
                <ItemRow key={it.key} item={it} />
              ))}
            </ul>
          )}
        </div>
        <button
          type="button"
          onClick={() => onOpenDay(date)}
          className="flex h-12 w-full items-center justify-center gap-1.5 border-t border-line text-[14px] font-semibold"
        >
          이 날 열기
          <ArrowRight size={16} />
        </button>
      </Card>
    </div>
  )
}
