import { useEffect, useRef, useState } from 'react'
import { CalendarDays, Trash2, X } from 'lucide-react'
import { WEEKDAYS_KO, addDays, formatLong, formatShort, weekdayIndex, type DateKey } from '../lib/date'
import { usePlanner } from '../store'
import type { Todo } from '../types'
import { MiniCalendar } from './MiniCalendar'

/** 할 일 추가/수정 바텀 시트 */
export function TodoSheet({
  open,
  onClose,
  todo,
  defaultDate,
}: {
  open: boolean
  onClose: () => void
  /** 있으면 수정 모드 */
  todo?: Todo | null
  defaultDate: DateKey
}) {
  const { addTodo, updateTodo, deleteTodo, today } = usePlanner()
  const [title, setTitle] = useState('')
  const [due, setDue] = useState<DateKey | ''>('')
  const [picking, setPicking] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setTitle(todo?.title ?? '')
    setDue(todo?.due ?? '')
    setPicking(false)
    const t = window.setTimeout(() => inputRef.current?.focus(), 50)
    return () => window.clearTimeout(t)
  }, [open, todo])

  if (!open) return null

  const submit = () => {
    if (!title.trim()) return
    if (todo) updateTodo(todo.id, { title: title.trim(), due: due || null })
    else addTodo(title, defaultDate, due || null)
    onClose()
  }

  const chip = (label: string, value: DateKey | '') => (
    <button
      type="button"
      onClick={() => {
        setDue(value)
        setPicking(false)
      }}
      className={`h-11 rounded-full border px-4 text-[13px] font-medium ${
        due === value ? 'border-ink bg-ink text-white' : 'border-line bg-white text-sub'
      }`}
    >
      {label}
    </button>
  )

  // 오늘/내일/없음 외의 날짜가 골라져 있으면 '날짜 선택' 칩에 그 날짜를 보여줌
  const custom = due !== '' && due !== today && due !== addDays(today, 1)

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
        className="pb-safe relative w-full max-w-[430px] rounded-t-[20px] bg-white"
      >
        <div className="flex items-center justify-between px-4 pt-3">
          <h2 className="text-[16px] font-semibold">{todo ? '할 일 수정' : '할 일 추가'}</h2>
          <button type="button" aria-label="닫기" onClick={onClose} className="flex h-11 w-11 items-center justify-center -mr-2">
            <X size={20} />
          </button>
        </div>
        <div className="space-y-4 px-4 pb-4">
          {!todo && <p className="-mt-2 text-[12.5px] text-sub">{formatLong(defaultDate)}에 추가</p>}
          <input
            ref={inputRef}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="할 일을 입력하세요"
            className="h-12 w-full rounded-xl border border-line bg-bg px-3 outline-none focus:border-ink"
          />
          <div>
            <p className="mb-2 text-[13px] font-medium text-sub">기한</p>
            <div className="flex flex-wrap items-center gap-2">
              {chip('없음', '')}
              {chip('오늘', today)}
              {chip('내일', addDays(today, 1))}
              <button
                type="button"
                onClick={() => setPicking((p) => !p)}
                aria-expanded={picking}
                className={`flex h-11 items-center gap-1.5 rounded-full border px-4 text-[13px] font-medium tnum ${
                  custom ? 'border-ink bg-ink text-white' : picking ? 'border-ink bg-white text-ink' : 'border-line bg-white text-sub'
                }`}
              >
                <CalendarDays size={15} />
                {custom ? `${formatShort(due)} (${WEEKDAYS_KO[weekdayIndex(due)]})` : '날짜 선택'}
              </button>
            </div>
            {picking && (
              <div className="mt-3">
                <MiniCalendar
                  value={due}
                  today={today}
                  onSelect={(d) => {
                    setDue(d)
                    setPicking(false)
                  }}
                />
              </div>
            )}
          </div>
          <div className="flex gap-2 pt-1">
            {todo && (
              <button
                type="button"
                onClick={() => {
                  if (confirm('이 할 일을 삭제할까요?')) {
                    deleteTodo(todo.id)
                    onClose()
                  }
                }}
                className="flex h-12 items-center justify-center gap-1.5 rounded-xl border border-line px-4 text-[14px] font-medium text-sub"
              >
                <Trash2 size={17} />
                삭제
              </button>
            )}
            <button
              type="submit"
              disabled={!title.trim()}
              className="h-12 flex-1 rounded-xl bg-ink text-[15px] font-semibold text-white disabled:opacity-30"
            >
              {todo ? '저장' : '추가'}
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
