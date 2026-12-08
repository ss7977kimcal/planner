import type { ReactNode } from 'react'
import { Check, Flag } from 'lucide-react'
import { formatShort, type DateKey } from '../lib/date'

export function Card({
  icon,
  title,
  right,
  children,
  className = '',
}: {
  icon?: ReactNode
  title: ReactNode
  right?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`overflow-hidden rounded-[16px] bg-white ${className}`}>
      <header className="flex min-h-11 items-center justify-between gap-2 bg-card-head px-4 py-2">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold text-ink">
          {icon}
          {title}
        </h2>
        {right}
      </header>
      {children}
    </section>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-4 py-5 text-center text-[13px] leading-relaxed text-faint">{children}</p>
}

export function Checkbox({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className="flex h-11 w-11 shrink-0 items-center justify-center"
    >
      <span
        className={`flex h-[22px] w-[22px] items-center justify-center rounded-[7px] border-[1.5px] transition-colors ${
          checked ? 'border-ink bg-ink text-white' : 'border-[#c9c9c5] bg-white'
        }`}
      >
        {checked && <Check size={15} strokeWidth={3} />}
      </span>
    </button>
  )
}

export function DueBadge({ due, done, today }: { due: DateKey; done: boolean; today: DateKey }) {
  let cls = 'bg-[#efefed] text-sub'
  let text = `${formatShort(due)} 마감`
  if (due === today) {
    cls = done ? 'bg-[#efefed] text-sub' : 'bg-blue-50 text-due-today'
    text = '오늘 마감'
  } else if (due < today && !done) {
    cls = 'bg-orange-50 text-overdue'
    text = `기한 지남 · ${formatShort(due)}`
  }
  return (
    <span className={`inline-flex h-[22px] items-center gap-1 rounded-full px-2 text-[11.5px] font-medium tnum ${cls}`}>
      <Flag size={11} strokeWidth={2.2} />
      {text}
    </span>
  )
}

export function Dot({ kind }: { kind: 'due' | 'plan' | 'gcal' | 'todo' | 'done' }) {
  if (kind === 'due') return <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-overdue" />
  if (kind === 'plan') return <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-due-today" />
  if (kind === 'gcal') return <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-gcal" />
  if (kind === 'done')
    return <span className="h-[9px] w-[9px] shrink-0 rounded-full border-[1.5px] border-faint bg-faint" />
  return <span className="h-[9px] w-[9px] shrink-0 rounded-full border-[1.5px] border-ink" />
}
