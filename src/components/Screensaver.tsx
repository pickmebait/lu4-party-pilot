import { useEffect, useState } from 'react'
import { pickScreensaverScene, readNewYearCountdown, type NewYearCountdown, type ScreensaverScene } from '@/lib/newyear'
import { Portal } from './Portal'
import { ScreensaverSceneA } from './ScreensaverSceneA'
import { ScreensaverSceneB } from './ScreensaverSceneB'

/** Порог бездействия: 120 секунд, после которых поднимается заставка. */
const IDLE_MS = 120_000

/** Ввод, который возвращает интерфейс и заново запускает отсчёт простоя. */
const ACTIVITY = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'touchmove', 'scroll'] as const

const SCENE_LABELS: Record<ScreensaverScene, string> = {
  a: 'Заставка «Полярная ночь»: созвездие-компас, снегопад, ели с огоньками и обратный отсчёт до Нового года',
  b: 'Заставка «Снежный шар»: стеклянный шар с компасом, елями и домиком, снег внутри и обратный отсчёт до Нового года',
}

/** Обратный отсчёт обновляется, только пока заставка видна. */
function useCountdown(active: boolean): NewYearCountdown {
  const [countdown, setCountdown] = useState<NewYearCountdown>(() => readNewYearCountdown())
  useEffect(() => {
    if (!active) return
    const tick = () => setCountdown(readNewYearCountdown())
    tick()
    const id = window.setInterval(tick, 250)
    return () => window.clearInterval(id)
  }, [active])
  return countdown
}

/**
 * Скринсейверы «Полярная ночь» (A) и «Снежный шар» (B).
 *
 * После 120 секунд бездействия поверх всего интерфейса — включая открытые
 * окна — поднимается случайная сцена. Любое действие (мышь, клавиши, колесо,
 * касание, скролл) убирает её и заново запускает отсчёт простоя. Таймер не
 * останавливается в неактивной вкладке: браузер может задерживать фоновые
 * setTimeout, поэтому вместе с таймером храним дедлайн и при возврате на
 * вкладку сразу показываем заставку, если простой уже истёк.
 *
 * Первое действие после показа не проходит под заставку: клик и клавиша
 * только будят интерфейс, чтобы случайно не нажать кнопку под оверлеем.
 */
export function Screensaver() {
  const [scene, setScene] = useState<ScreensaverScene | null>(null)
  const [shown, setShown] = useState(false)
  const countdown = useCountdown(shown)

  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('ny-saver-on', shown)
    return () => root.classList.remove('ny-saver-on')
  }, [shown])

  useEffect(() => {
    let idleTimer = 0
    let active = false
    let lastReset = -Infinity
    let swallowUntil = 0
    let deadline = 0

    const clearTimer = () => {
      if (!idleTimer) return
      window.clearTimeout(idleTimer)
      idleTimer = 0
    }

    const activate = () => {
      clearTimer()
      if (active) return
      active = true
      setScene(pickScreensaverScene())
      setShown(true)
    }

    const arm = (delay: number) => {
      clearTimer()
      if (active) return
      idleTimer = window.setTimeout(() => {
        idleTimer = 0
        if (active) return
        // Фоновые вкладки браузер может задерживать, но не спешит с таймером:
        // срабатывание означает, что срок простоя истёк.
        activate()
      }, Math.max(0, delay))
    }

    const schedule = () => {
      deadline = performance.now() + IDLE_MS
      arm(IDLE_MS)
    }

    const wake = () => {
      active = false
      const now = performance.now()
      lastReset = now
      swallowUntil = now + 350
      setShown(false)
      schedule()
    }

    const onActivity = (event: Event) => {
      if (active) {
        // Клавиша, которой будят интерфейс, не должна нажать кнопку в фокусе.
        if (event.type === 'keydown' && event.cancelable) event.preventDefault()
        wake()
        return
      }
      const now = performance.now()
      if (now - lastReset < 120) return
      lastReset = now
      schedule()
    }

    const swallowClick = (event: Event) => {
      if (performance.now() >= swallowUntil) return
      event.stopPropagation()
      event.preventDefault()
    }

    const onVisibility = () => {
      // Уход в фон не останавливает отсчёт: таймер продолжает идти, а при
      // возврате сверяемся с дедлайном — вдруг фоновая вкладка не успела
      // сработать или браузер задержал setTimeout.
      if (document.hidden || active) return
      const left = deadline - performance.now()
      if (left <= 0) activate()
      else arm(left)
    }

    for (const type of ACTIVITY) {
      const options: AddEventListenerOptions =
        type === 'keydown' ? { capture: true } : { capture: true, passive: true }
      window.addEventListener(type, onActivity, options)
    }
    window.addEventListener('click', swallowClick, true)
    document.addEventListener('visibilitychange', onVisibility)

    lastReset = performance.now()
    schedule()

    return () => {
      clearTimer()
      for (const type of ACTIVITY) {
        window.removeEventListener(type, onActivity, { capture: true })
      }
      window.removeEventListener('click', swallowClick, true)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return (
    <Portal>
      <div
        className={`saver-overlay${shown ? ' is-shown' : ''}`}
        data-scene={scene ?? undefined}
        aria-hidden={!shown}
        role="img"
        aria-label={scene ? SCENE_LABELS[scene] : undefined}
      >
        {scene === 'a' && <ScreensaverSceneA active={shown} countdown={countdown} />}
        {scene === 'b' && <ScreensaverSceneB active={shown} countdown={countdown} />}
        <div className="saver-hint">
          <svg viewBox="0 0 12 17" fill="none" aria-hidden="true">
            <rect x="1" y="1" width="10" height="15" rx="5" stroke="currentColor" strokeWidth="1.4" />
            <path d="M6 4.2v3.1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          Шевельните мышью, чтобы вернуться
        </div>
      </div>
    </Portal>
  )
}
