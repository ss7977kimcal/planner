import { useEffect, useRef, useState } from 'react'
import { MessagesSquare, Square, Volume2 } from 'lucide-react'
import dialogues from '../data/dialogues.json'
import { dayNumber, type DateKey } from '../lib/date'

interface Dialogue {
  title: string
  lines: { speaker: 'A' | 'B'; en: string; ko: string }[]
  expression: { en: string; ko: string; example?: string }
}

const list = dialogues as Dialogue[]

export function dialogueFor(date: DateKey): Dialogue {
  return list[((dayNumber(date) % list.length) + list.length) % list.length]
}

function pickVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices()
  return voices.find((v) => v.lang === 'en-US' && /google|samantha/i.test(v.name)) ?? voices.find((v) => v.lang === 'en-US')
}

export function EnglishCard({ date }: { date: DateKey }) {
  const d = dialogueFor(date)
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window
  const [playing, setPlaying] = useState<number | 'all' | null>(null)
  const tokenRef = useRef(0)

  useEffect(() => {
    if (!supported) return
    window.speechSynthesis.getVoices() // 일부 브라우저는 미리 호출해야 목록이 채워짐
    return () => {
      tokenRef.current++
      window.speechSynthesis.cancel()
      setPlaying(null)
    }
  }, [supported, date])

  const speak = (texts: string[], id: number | 'all') => {
    if (!supported) return
    const synth = window.speechSynthesis
    synth.cancel()
    if (playing === id) {
      setPlaying(null)
      return
    }
    const voice = pickVoice()
    const token = ++tokenRef.current
    texts.forEach((text, i) => {
      const u = new SpeechSynthesisUtterance(text)
      u.lang = 'en-US'
      u.rate = 0.9
      if (voice) u.voice = voice
      if (i === texts.length - 1)
        u.onend = u.onerror = () => {
          if (tokenRef.current === token) setPlaying(null)
        }
      synth.speak(u)
    })
    setPlaying(id)
  }

  const SpeakBtn = ({ id, texts, label }: { id: number | 'all'; texts: string[]; label: string }) => (
    <button
      type="button"
      aria-label={label}
      onClick={() => speak(texts, id)}
      disabled={!supported}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full disabled:opacity-30 ${
        playing === id ? 'text-white' : 'text-white/55'
      }`}
    >
      {playing === id ? <Square size={15} fill="currentColor" /> : <Volume2 size={19} />}
    </button>
  )

  return (
    <section className="overflow-hidden rounded-[16px] bg-[#161616] text-white">
      <header className="flex min-h-11 items-center justify-between gap-2 bg-[#222] py-1 pr-1 pl-4">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold">
          <MessagesSquare size={17} />
          오늘의 영어 회화
        </h2>
        <SpeakBtn id="all" texts={d.lines.map((l) => l.en)} label="대화 전체 듣기" />
      </header>
      <div className="px-4 pt-3 text-[12px] font-medium tracking-wide text-white/45">{d.title}</div>
      <ul className="space-y-1 px-2 pt-1 pb-2">
        {d.lines.map((l, i) => (
          <li key={i} className="flex items-start gap-1 rounded-xl py-1.5 pl-2">
            <span
              className={`mt-[3px] flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                l.speaker === 'A' ? 'bg-white text-black' : 'border border-white/50 text-white'
              }`}
            >
              {l.speaker}
            </span>
            <div className="min-w-0 flex-1 pl-2">
              <p className="text-[15px] leading-snug font-medium">{l.en}</p>
              <p className="mt-0.5 text-[13px] leading-snug text-white/50">{l.ko}</p>
            </div>
            <SpeakBtn id={i} texts={[l.en]} label={`${i + 1}번째 줄 듣기`} />
          </li>
        ))}
      </ul>
      <div className="mx-3 mb-3 rounded-xl bg-white/[0.07] py-2 pr-1 pl-3">
        <div className="flex items-start gap-1">
          <div className="min-w-0 flex-1 py-1">
            <p className="text-[11px] font-semibold tracking-wider text-white/45">오늘의 표현</p>
            <p className="mt-1 text-[16px] font-semibold">{d.expression.en}</p>
            <p className="mt-0.5 text-[13px] text-white/60">{d.expression.ko}</p>
            {d.expression.example && <p className="mt-1.5 text-[13px] text-white/45 italic">{d.expression.example}</p>}
          </div>
          <SpeakBtn id={99} texts={[d.expression.en]} label="오늘의 표현 듣기" />
        </div>
      </div>
      {!supported && <p className="px-4 pb-3 text-[12px] text-white/40">이 브라우저는 음성 읽기를 지원하지 않아요.</p>}
    </section>
  )
}
