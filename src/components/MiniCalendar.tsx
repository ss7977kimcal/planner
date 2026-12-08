import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { addMonths, formatMonth, fromKey, monthGrid, sameMonth, weekdayIndex, type DateKey } from '../lib/date'

const HEAD = ['월', '화', '수', '목', '금', '토', '일']

/** 바텀 시트 안에 펼쳐지는 작은 달력(월요일 시작) */
export function MiniCalendar({
  value,
  today,
  onSelect,
}: {
  value: DateKey | ''
  today: DateKey
  onSelect: (d: DateKey) => void
}) {
  const [month, setMonth] = useState<DateKey>(value || today)
  const grid = monthGrid(month)

  return (
    <div className="rounded-2xl border border-line bg-white p-2">
      <div className="flex items-center justify-between">
        <button
          type="button"
          aria-label="이전 달"
          onClick={() => setMonth((m) => addMonths(m, -1))}
          className="flex h-11 w-11 items-center justify-center"
        >
          <ChevronLeft size={20} />
        </button>
        <span className="text-[15px] font-semibold tnum">{formatMonth(month)}</span>
        <button
          type="button"
          aria-label="다음 달"
          onClick={() => setMonth((m) => addMonths(m, 1))}
          className="flex h-11 w-11 items-center justify-center"
        >
          <ChevronRight size={20} />
        </button>
      </div>
      <div className="grid grid-cols-7">
        {HEAD.map((h, i) => (
          <div
            key={h}
            className={`py-1 text-center text-[11.5px] font-semibold ${
              i === 5 ? 'text-blue-600' : i === 6 ? 'text-red-500' : 'text-faint'
            }`}
          >
            {h}
          </div>
        ))}
        {grid.map((d) => {
          const wd = weekdayIndex(d)
          const selected = d === value
          const isToday = d === today
          const color = wd === 6 ? 'text-blue-600' : wd === 0 ? 'text-red-500' : 'text-ink'
          return (
            <button
              key={d}
              type="button"
              onClick={() => onSelect(d)}
              aria-pressed={selected}
              className={`flex h-11 items-center justify-center ${sameMonth(d, month) ? '' : 'opacity-30'}`}
            >
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-full text-[14px] font-medium tnum ${
                  selected ? 'bg-ink text-white' : isToday ? `border border-ink ${color}` : color
                }`}
              >
                {fromKey(d).getDate()}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
