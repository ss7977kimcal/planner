import { useEffect, useRef, useState } from 'react'
import { Clock, ListChecks, NotebookPen, Plus } from 'lucide-react'
import { formatLong, type DateKey } from '../lib/date'
import { todosOn, usePlanner } from '../store'
import { HOURS, type Todo } from '../types'
import { Card, Checkbox, DueBadge, Empty } from './ui'
import { EnglishCard } from './EnglishCard'

export function DayView({ date, onEditTodo }: { date: DateKey; onEditTodo: (t: Todo) => void }) {
  const { data, today } = usePlanner()
  const todos = todosOn(data, date)
  const done = todos.filter((t) => t.done).length

  return (
    <div className="space-y-3">
      <div className="px-1 pt-1 pb-1">
        <h1 className="text-[24px] font-bold tracking-tight">{formatLong(date)}</h1>
        <p className="mt-0.5 text-[14px] text-sub tnum">
          할 일 <b className="font-semibold text-ink">{done}</b>/{todos.length} 완료
          {date === today && <span className="ml-2 rounded-full bg-ink px-2 py-0.5 text-[11px] font-semibold text-white">오늘</span>}
        </p>
      </div>
      <TodoCard date={date} todos={todos} today={today} onEdit={onEditTodo} />
      <TimelineCard date={date} />
      <MemoCard key={date} date={date} />
      <EnglishCard date={date} />
    </div>
  )
}

function TodoCard({
  date,
  todos,
  today,
  onEdit,
}: {
  date: DateKey
  todos: Todo[]
  today: DateKey
  onEdit: (t: Todo) => void
}) {
  const { addTodo, toggleTodo } = usePlanner()
  const [text, setText] = useState('')
  const sorted = [...todos].sort((a, b) => Number(a.done) - Number(b.done) || a.createdAt - b.createdAt)

  return (
    <Card icon={<ListChecks size={17} />} title="할 일">
      {sorted.length === 0 ? (
        <Empty>
          아직 할 일이 없어요.
          <br />
          아래 칸이나 오른쪽 아래 + 버튼으로 추가해 보세요.
        </Empty>
      ) : (
        <ul className="divide-y divide-line">
          {sorted.map((t) => (
            <li key={t.id} className="flex items-center pr-3 pl-1">
              <Checkbox checked={t.done} onChange={() => toggleTodo(t.id)} label={`${t.title} 완료`} />
              <button
                type="button"
                onClick={() => onEdit(t)}
                className="flex min-h-12 flex-1 flex-col items-start justify-center gap-1 py-2 text-left"
              >
                <span className={`text-[15px] leading-snug ${t.done ? 'text-faint line-through' : ''}`}>{t.title}</span>
                {t.due && <DueBadge due={t.due} done={t.done} today={today} />}
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!text.trim()) return
          addTodo(text, date, null)
          setText('')
        }}
        className="flex items-center gap-1 border-t border-line pr-2 pl-1"
      >
        <span className="flex h-11 w-11 items-center justify-center text-faint">
          <Plus size={18} />
        </span>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="할 일 추가 (Enter)"
          className="h-12 flex-1 bg-transparent outline-none placeholder:text-faint"
        />
        {text.trim() && (
          <button type="submit" className="h-11 rounded-lg px-3 text-[14px] font-semibold">
            추가
          </button>
        )}
      </form>
    </Card>
  )
}

function TimelineCard({ date }: { date: DateKey }) {
  const { data, setSchedule } = usePlanner()
  const plans = data.schedule[date] ?? {}
  const [editing, setEditing] = useState<number | null>(null)
  const filled = Object.keys(plans).length

  return (
    <Card
      icon={<Clock size={17} />}
      title="시간대별 계획"
      right={<span className="text-[12px] text-sub tnum">{filled > 0 ? `${filled}개` : ''}</span>}
    >
      {filled === 0 && editing === null && (
        <p className="border-b border-line px-4 py-2.5 text-[12.5px] text-faint">시간 칸을 탭하면 바로 입력할 수 있어요.</p>
      )}
      <ul>
        {HOURS.map((h) => (
          <li key={h} className="flex min-h-11 items-stretch border-b border-line last:border-b-0">
            <span className="w-[60px] shrink-0 pt-3 pl-4 text-[12px] font-medium text-faint tnum">
              {String(h).padStart(2, '0')}:00
            </span>
            <div className="flex flex-1 items-center py-1 pr-2">
              {editing === h ? (
                <HourInput
                  initial={plans[h] ?? ''}
                  onDone={(v) => {
                    setSchedule(date, h, v)
                    setEditing(null)
                  }}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setEditing(h)}
                  aria-label={`${h}시 계획 ${plans[h] ? '수정' : '입력'}`}
                  className={`flex min-h-9 w-full items-center rounded-lg px-3 py-1.5 text-left text-[14px] ${
                    plans[h] ? 'border-l-[3px] border-due-today bg-plan font-medium' : ''
                  }`}
                >
                  {plans[h] ?? ''}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function HourInput({ initial, onDone }: { initial: string; onDone: (v: string) => void }) {
  const [v, setV] = useState(initial)
  const done = useRef(false)
  const finish = (val: string) => {
    if (done.current) return
    done.current = true
    onDone(val)
  }
  return (
    <input
      autoFocus
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => finish(v)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(v)
        if (e.key === 'Escape') finish(initial)
      }}
      placeholder="계획 입력"
      enterKeyHint="done"
      className="h-9 w-full rounded-lg border border-ink bg-white px-3 outline-none"
    />
  )
}

function MemoCard({ date }: { date: DateKey }) {
  const { data, setMemo } = usePlanner()
  const [text, setText] = useState(data.memos[date] ?? '')
  const [saved, setSaved] = useState(true)
  const ref = useRef<HTMLTextAreaElement>(null)
  const latest = useRef(text)
  latest.current = text

  // 400ms 디바운스로 자동 저장
  useEffect(() => {
    if (text === (data.memos[date] ?? '')) {
      setSaved(true)
      return
    }
    setSaved(false)
    const t = window.setTimeout(() => {
      setMemo(date, text)
      setSaved(true)
    }, 400)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text])

  // 다른 곳(동기화 등)에서 메모가 바뀌면 반영
  useEffect(() => {
    const external = data.memos[date] ?? ''
    if (external !== latest.current && document.activeElement !== ref.current) setText(external)
  }, [data.memos, date])

  // 높이 자동 조절
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.max(el.scrollHeight, 112)}px`
  }, [text])

  return (
    <Card
      icon={<NotebookPen size={17} />}
      title="메모"
      right={<span className="text-[12px] text-faint">{saved ? '자동 저장됨' : '입력 중…'}</span>}
    >
      <textarea
        ref={ref}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (latest.current !== (data.memos[date] ?? '')) setMemo(date, latest.current)
        }}
        placeholder="오늘의 생각, 기록하고 싶은 것을 자유롭게 적어보세요."
        className="block w-full resize-none bg-transparent px-4 py-3 text-[15px] leading-relaxed outline-none placeholder:text-faint"
      />
    </Card>
  )
}
