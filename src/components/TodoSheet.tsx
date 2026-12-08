import { useEffect, useRef, useState } from 'react'
import { Trash2, X } from 'lucide-react'
import { addDays, formatLong, type DateKey } from '../lib/date'
import { usePlanner } from '../store'
import type { Todo } from '../types'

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
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setTitle(todo?.title ?? '')
    setDue(todo?.due ?? '')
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
      onClick={() => setDue(value)}
      className={`h-11 rounded-full border px-4 text-[13px] font-medium ${
        due === value ? 'border-ink bg-ink text-white' : 'border-line bg-white text-sub'
      }`}
    >
      {label}
    </button>
  )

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
              <input
                type="date"
                value={due}
                onChange={(e) => setDue(e.target.value)}
                aria-label="마감일 직접 선택"
                className="h-11 rounded-full border border-line bg-white px-3 text-[14px] tnum outline-none focus:border-ink"
              />
            </div>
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
