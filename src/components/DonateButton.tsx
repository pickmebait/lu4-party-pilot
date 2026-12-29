import { useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'

const DONATTY_URL = 'https://donatty.com/constpilot'

/**
 * Ритм кнопки-пончика.
 *
 * Раз в семь секунд в покое показывается один рисунок: сначала блик по
 * глазури, потом монетка в дырку, и так по очереди. Наведение не обрывает
 * уже начатый показ: оно встаёт в очередь и проигрывается сразу после него.
 * Пока курсор на кнопке, холостые показы не запускаются.
 */
const IDLE_INTERVAL_MS = 7000
const IDLE_MOTIONS = ['shine', 'coin'] as const
type IdleMotion = (typeof IDLE_MOTIONS)[number]
type Motion = IdleMotion | 'hover'

/** Сколько держим рисунок: чуть дольше CSS-анимации, чтобы она успела закончиться. */
const MOTION_MS: Record<Motion, number> = {
  shine: 1200,
  coin: 1450,
  hover: 650,
}

/**
 * Кнопка сбора донатов в шапке.
 *
 * Стоит справа перед настройками пати. Внешний вид — пончик с подписью
 * «Угостить проект!»: в золотой палитре он остаётся розовым, в остальных
 * глазурь, рамка и ореол следуют акценту темы. Анимация написана на CSS, а
 * здесь только расписание: какой рисунок когда показать.
 */
export function DonateButton() {
  const [motion, setMotion] = useState<Motion | null>(null)
  const motionRef = useRef<Motion | null>(null)
  const busyRef = useRef(false)
  const hoveredRef = useRef(false)
  const reducedRef = useRef(false)
  const nextIdleRef = useRef(0)
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const finishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  function paint(next: Motion | null) {
    motionRef.current = next
    setMotion(next)
  }

  function clearIdleTimer() {
    if (idleTimerRef.current !== null) {
      clearTimeout(idleTimerRef.current)
      idleTimerRef.current = null
    }
  }

  function clearFinishTimer() {
    if (finishTimerRef.current !== null) {
      clearTimeout(finishTimerRef.current)
      finishTimerRef.current = null
    }
  }

  /**
   * Запустить рисунок и по его окончании решить, что делать дальше.
   *
   * У холостого показа после завершения снова заводится семисекундный ритм:
   * отсчёт идёт от начала показа, а не от его конца. Если курсор уже на
   * кнопке, следующим запускается отложенное наведение. Само наведение
   * остаётся на кнопке до ухода курсора: пока курсор здесь, других
   * рисунков нет.
   */
  function startMotion(next: Motion) {
    clearIdleTimer()
    clearFinishTimer()
    busyRef.current = true
    paint(next)
    const duration = MOTION_MS[next]
    finishTimerRef.current = setTimeout(() => {
      finishTimerRef.current = null
      busyRef.current = false

      if (next === 'hover') {
        if (!hoveredRef.current) {
          paint(null)
          scheduleIdle()
        }
        return
      }

      if (hoveredRef.current) {
        startMotion('hover')
        return
      }

      paint(null)
      scheduleIdle(Math.max(0, IDLE_INTERVAL_MS - duration))
    }, duration)
  }

  function scheduleIdle(delay = IDLE_INTERVAL_MS) {
    clearIdleTimer()
    if (reducedRef.current || hoveredRef.current || busyRef.current) return
    idleTimerRef.current = setTimeout(() => {
      idleTimerRef.current = null
      if (reducedRef.current || hoveredRef.current || busyRef.current) return
      /*
       * Скрытая вкладка не тратит показ впустую: когда человек вернётся,
       * рисунок не окажется уже отыгранным.
       */
      if (document.visibilityState !== 'visible') {
        scheduleIdle()
        return
      }
      const next = IDLE_MOTIONS[nextIdleRef.current]
      nextIdleRef.current = (nextIdleRef.current + 1) % IDLE_MOTIONS.length
      startMotion(next)
    }, delay)
  }

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    reducedRef.current = media.matches
    if (!media.matches) scheduleIdle()

    const onChange = (event: MediaQueryListEvent) => {
      reducedRef.current = event.matches
      if (event.matches) {
        clearIdleTimer()
        clearFinishTimer()
        busyRef.current = false
        paint(null)
        return
      }
      if (hoveredRef.current) startMotion('hover')
      else scheduleIdle()
    }

    media.addEventListener?.('change', onChange)
    return () => {
      media.removeEventListener?.('change', onChange)
      clearIdleTimer()
      clearFinishTimer()
      busyRef.current = false
      motionRef.current = null
    }
    // Расписание живёт на refs: перезапускать его при каждом рендере не нужно.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function onPointerEnter(event: ReactPointerEvent<HTMLAnchorElement>) {
    // На сенсорном экране «наведения» нет: палец сразу нажимает ссылку.
    if (event.pointerType === 'touch') return
    hoveredRef.current = true
    // Пока курсор на кнопке, новые холостые показы не нужны. Если рисунок
    // уже идёт, он дойдёт до конца и передаст очередь наведению.
    clearIdleTimer()
    if (reducedRef.current || busyRef.current) return
    if (motionRef.current === 'hover') return
    startMotion('hover')
  }

  function onPointerLeave(event: ReactPointerEvent<HTMLAnchorElement>) {
    if (event.pointerType === 'touch') return
    hoveredRef.current = false
    if (reducedRef.current) return
    // Если сейчас идёт рисунок, он сам решит, что запускать после себя.
    if (busyRef.current) return
    if (motionRef.current === 'hover') {
      paint(null)
      scheduleIdle()
    }
  }

  return (
    <a
      className="donate-btn"
      data-motion={motion ?? undefined}
      href={DONATTY_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Угостить проект на Donatty — откроется в новой вкладке"
      title="Угостить проект на Donatty"
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <span className="donate-icon" aria-hidden="true">
        <svg className="donut-svg" viewBox="0 0 48 48" focusable="false">
          <defs>
            <linearGradient id="donut-dough" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#f8d08c" />
              <stop offset="0.55" stopColor="#e2a259" />
              <stop offset="1" stopColor="#b96f32" />
            </linearGradient>
            <radialGradient id="donut-glaze-pink" gradientUnits="userSpaceOnUse" cx="17" cy="12" r="34">
              <stop offset="0" stopColor="#ffe0ee" />
              <stop offset="0.34" stopColor="#ff9cc4" />
              <stop offset="0.72" stopColor="#f26ca5" />
              <stop offset="1" stopColor="#cf4484" />
            </radialGradient>
            <radialGradient
              id="donut-glaze-palette"
              gradientUnits="userSpaceOnUse"
              cx="17"
              cy="12"
              r="34"
            >
              <stop
                offset="0"
                style={{ stopColor: 'color-mix(in srgb, var(--accent-2) 55%, #fff)' }}
              />
              <stop offset="0.38" style={{ stopColor: 'var(--accent-2)' }} />
              <stop offset="0.76" style={{ stopColor: 'var(--accent)' }} />
              <stop
                offset="1"
                style={{ stopColor: 'color-mix(in srgb, var(--accent) 62%, #000)' }}
              />
            </radialGradient>
            <mask
              id="donut-hole"
              maskUnits="userSpaceOnUse"
              x="0"
              y="0"
              width="48"
              height="48"
            >
              <rect x="0" y="0" width="48" height="48" fill="#fff" />
              <circle cx="24" cy="24" r="6.2" fill="#000" />
            </mask>
          </defs>

          <ellipse cx="24" cy="45" rx="12" ry="1.7" fill="#000" opacity="0.22" />
          <g mask="url(#donut-hole)">
            <circle cx="24" cy="24.5" r="20" fill="url(#donut-dough)" />
            <circle
              cx="24"
              cy="22.2"
              r="17.25"
              className="donut-glaze"
              fill="url(#donut-glaze-pink)"
            />
            <circle
              cx="12.8"
              cy="35.9"
              r="3.1"
              className="donut-glaze donut-drip"
              fill="url(#donut-glaze-pink)"
            />
            <circle
              cx="20"
              cy="38.2"
              r="3.5"
              className="donut-glaze donut-drip"
              fill="url(#donut-glaze-pink)"
            />
            <circle
              cx="28.8"
              cy="38"
              r="3.2"
              className="donut-glaze donut-drip"
              fill="url(#donut-glaze-pink)"
            />
            <circle
              cx="35.6"
              cy="34.3"
              r="3.3"
              className="donut-glaze donut-drip"
              fill="url(#donut-glaze-pink)"
            />
            <path
              d="M12.1 14.6 C15.4 10 21.2 7.8 27.2 8.7"
              fill="none"
              stroke="#fff"
              strokeOpacity="0.58"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
            <circle cx="11.8" cy="18.4" r="1.05" fill="#fff" opacity="0.5" />
            <g fill="none" strokeWidth="2.1" strokeLinecap="round">
              <line x1="16.1" y1="14.4" x2="18.9" y2="16.6" stroke="#fff3b0" />
              <line x1="23.0" y1="12.0" x2="26.6" y2="12.4" stroke="#8fe8ff" />
              <line x1="30.9" y1="14.1" x2="33.5" y2="16.7" stroke="#ffffff" />
              <line x1="35.5" y1="21.8" x2="35.7" y2="25.4" stroke="#ffe15a" />
              <line x1="12.7" y1="24.0" x2="12.9" y2="27.6" stroke="#c7a6ff" />
              <line x1="13.7" y1="35.3" x2="16.5" y2="33.1" stroke="#ffe15a" />
              <line x1="26.0" y1="35.3" x2="29.4" y2="34.1" stroke="#8fe8ff" />
              <line x1="33.7" y1="29.8" x2="31.3" y2="32.6" stroke="#ffffff" />
            </g>
            <circle
              cx="24"
              cy="24.5"
              r="19.6"
              fill="none"
              stroke="#5e351b"
              strokeOpacity="0.35"
              strokeWidth="0.8"
            />
          </g>
        </svg>
        <span className="donate-sheen" />
        <span className="donate-ring" />
        <span className="donate-coin">₽</span>
      </span>
      <span className="donate-label">Угостить проект!</span>
    </a>
  )
}
