import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { addDays, addMonths, formatMonth, formatWeekRange, monthGrid, weekDays, type DateKey } from './lib/date'
import { usePlanner } from './store'
import { useCalendar } from './calendar'
import type { Todo } from './types'
import { DayView } from './components/DayView'
import { WeekView } from './components/WeekView'
import { MonthView } from './components/MonthView'
import { TodoSheet } from './components/TodoSheet'
import { SyncBadge } from './components/SyncBadge'

type View = 'day' | 'week' | 'month'
const VIEWS: { id: View; label: string }[] = [
  { id: 'day', label: '일' },
  { id: 'week', label: '주' },
  { id: 'month', label: '월' },
]

export default function App() {
  const { today } = usePlanner()
  const [view, setView] = useState<View>('day')
  const [cursor, setCursor] = useState<DateKey>(today)
  const [sheet, setSheet] = useState<{ open: boolean; todo: Todo | null }>({ open: false, todo: null })
  const { setRange } = useCalendar()

  // 보고 있는 기간의 구글 캘린더 일정만 불러오기
  useEffect(() => {
    if (view === 'day') setRange(cursor, addDays(cursor, 1))
    else if (view === 'week') {
      const w = weekDays(cursor)
      setRange(w[0], addDays(w[6], 1))
    } else {
      const g = monthGrid(cursor)
      setRange(g[0], addDays(g[g.length - 1], 1))
    }
  }, [view, cursor, setRange])

  const move = (dir: -1 | 1) => {
    if (view === 'day') setCursor((c) => addDays(c, dir))
    else if (view === 'week') setCursor((c) => addDays(c, dir * 7))
    else setCursor((c) => addMonths(c, dir))
  }
  const openDay = (d: DateKey) => {
    setCursor(d)
    setView('day')
    window.scrollTo({ top: 0 })
  }
  const label = view === 'week' ? formatWeekRange(cursor) : formatMonth(cursor)

  return (
    <div className="mx-auto min-h-dvh w-full max-w-[430px]">
      <header className="sticky top-0 z-30 bg-bg/95 px-4 pt-[max(12px,env(safe-area-inset-top))] pb-2 backdrop-blur">
        <div role="tablist" aria-label="보기 전환" className="grid grid-cols-3 rounded-xl bg-[#e9e9e6] p-1">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              role="tab"
              aria-selected={view === v.id}
              onClick={() => {
                setView(v.id)
                window.scrollTo({ top: 0 })
              }}
              className={`h-9 rounded-[9px] text-[14px] font-semibold transition-colors ${
                view === v.id ? 'bg-white text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]' : 'text-sub'
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>
        <div className="mt-1 flex items-center">
          <button aria-label="이전" onClick={() => move(-1)} className="-ml-2 flex h-11 w-11 items-center justify-center">
            <ChevronLeft size={22} />
          </button>
          <span className="min-w-0 flex-1 text-center text-[15px] font-semibold tnum">{label}</span>
          <button aria-label="다음" onClick={() => move(1)} className="flex h-11 w-11 items-center justify-center">
            <ChevronRight size={22} />
          </button>
          <button
            onClick={() => setCursor(today)}
            className="-mr-1 ml-1 h-11 rounded-full px-3 text-[13px] font-semibold"
          >
            <span className="rounded-full border border-ink/80 px-3 py-1.5">오늘</span>
          </button>
        </div>
      </header>

      <main className="px-4 pt-1 pb-28">
        {view === 'day' && <DayView date={cursor} onEditTodo={(t) => setSheet({ open: true, todo: t })} />}
        {view === 'week' && <WeekView date={cursor} onOpenDay={openDay} />}
        {view === 'month' && <MonthView date={cursor} onSelect={setCursor} onOpenDay={openDay} />}
      </main>

      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-[430px]">
        <SyncBadge />
        <button
          aria-label="할 일 빠르게 추가"
          onClick={() => setSheet({ open: true, todo: null })}
          className="pointer-events-auto absolute right-4 bottom-[max(20px,calc(env(safe-area-inset-bottom)+12px))] flex h-14 w-14 items-center justify-center rounded-full bg-ink text-white shadow-[0_6px_20px_rgba(0,0,0,0.22)] active:scale-95"
        >
          <Plus size={26} strokeWidth={2.2} />
        </button>
      </div>

      <TodoSheet
        open={sheet.open}
        todo={sheet.todo}
        defaultDate={view === 'day' ? cursor : today}
        onClose={() => setSheet({ open: false, todo: null })}
      />
    </div>
  )
}
