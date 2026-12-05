import { useEffect, useState } from 'react'
import { IconTelegram } from './Icons'

const TELEGRAM_URL = 'https://t.me/constpilot'

/** Три рисунка, между которыми выбирает таймер. */
const MOTIONS = ['shine', 'sway', 'glow'] as const
type Motion = (typeof MOTIONS)[number]

/** Сколько держим рисунок: чуть дольше CSS-анимации, чтобы она успела закончиться. */
const MOTION_MS: Record<Motion, number> = {
  shine: 2100,
  sway: 2800,
  glow: 2400,
}

/** Интервал между показами: редкий, но живой. */
const MIN_INTERVAL_MS = 30_000
const MAX_INTERVAL_MS = 60_000

function randomInterval() {
  return MIN_INTERVAL_MS + Math.random() * (MAX_INTERVAL_MS - MIN_INTERVAL_MS)
}

/**
 * Ссылка на группу в Telegram.
 *
 * Стоит в логотипе, на месте прежней пометки pre-alpha: это не действие с
 * базой, а дверь наружу, поэтому ссылка, а не кнопка. Раз в 30–60 секунд она
 * показывает один из трёх рисунков — блик, качание или дыхание. Рисунок
 * выбирается случайно и не повторяется дважды подряд, чтобы ссылка оставалась
 * заметной, но не превращалась в мигающую кнопку.
 */
export function TelegramLink() {
  const [motion, setMotion] = useState<Motion | null>(null)

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    let stopped = false
    let startTimer: ReturnType<typeof setTimeout> | null = null
    let stopTimer: ReturnType<typeof setTimeout> | null = null
    let previous: Motion | null = null

    /*
     * Следующий показ назначается сразу: 30–60 секунд — это интервал между
     * показами, а не пауза после анимации. Скрытая вкладка не тратит показ
     * впустую — таймер просто переносится.
     */
    const schedule = () => {
      if (stopped) return
      startTimer = setTimeout(() => {
        if (stopped) return
        if (document.visibilityState !== 'visible') {
          schedule()
          return
        }
        const choices = MOTIONS.filter((item) => item !== previous)
        const next = choices[Math.floor(Math.random() * choices.length)]
        previous = next
        setMotion(next)
        stopTimer = setTimeout(() => {
          if (stopped) return
          setMotion(null)
        }, MOTION_MS[next])
        schedule()
      }, randomInterval())
    }

    schedule()

    return () => {
      stopped = true
      if (startTimer) clearTimeout(startTimer)
      if (stopTimer) clearTimeout(stopTimer)
    }
  }, [])

  return (
    <a
      className="tg-link"
      data-motion={motion ?? undefined}
      href={TELEGRAM_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Открыть Telegram-группу Const Pilot"
      title="Мы в Telegram — @constpilot"
    >
      <span className="tg-link-icon" aria-hidden="true">
        <IconTelegram size={13} />
      </span>
      <span className="tg-link-text">Telegram</span>
      <span className="tg-link-glint" aria-hidden="true" />
    </a>
  )
}
