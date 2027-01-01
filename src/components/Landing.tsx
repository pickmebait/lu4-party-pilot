import { useEffect, useState } from 'react'
import { takeLandingAuthIntent } from '@/lib/demo'
import type { AuthMode } from '@/lib/partyAuth'
import { LandingFeatures } from './LandingFeatures'
import { LandingFaq, LandingGuides } from './LandingReference'
import {
  LandingCta,
  LandingFooter,
  LandingHeader,
  LandingHero,
  LandingStart,
} from './LandingSections'

/**
 * Лендинг для тех, кто ещё не вошёл в пати.
 *
 * Показывает все девять разделов приложения с настоящими скриншотами пати
 * «Поросята» и держит вход прямо в первом экране: отдельная страница «о
 * приложении» заставляла бы искать кнопку входа по меню. В шапке и в блоке
 * призыва — оба пути: войти по токену или создать свою пати. Демо-пати живёт
 * отдельной страницей /demo/, поэтому кнопки демо — обычные ссылки туда.
 */
export function Landing() {
  const [mode, setMode] = useState<AuthMode>('enter')
  const [scrollToLogin, setScrollToLogin] = useState(false)

  /*
   * Выход из демо с кнопки «Создать свою пати» открывает карточку создания.
   * Намерение забираем после монтирования: в StrictMode инициализатор
   * состояния вызывается дважды, и одноразовый ключ успел бы потеряться.
   * Прокрутку заказываем отдельным состоянием, чтобы её эффект не зависел
   * от одноразового чтения ключа и пережил повторный запуск эффектов.
   */
  useEffect(() => {
    if (takeLandingAuthIntent() !== 'create') return
    setMode('create')
    setScrollToLogin(true)
  }, [])

  useEffect(() => {
    if (!scrollToLogin) return
    const timer = window.setTimeout(() => {
      document.getElementById('login')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 60)
    return () => window.clearTimeout(timer)
  }, [scrollToLogin])

  return (
    <div className="landing">
      <LandingHeader onEnter={setMode} />
      <main id="top">
        <LandingHero mode={mode} onModeChange={setMode} />
        <LandingFeatures />
        <LandingGuides />
        <LandingStart />
        <LandingFaq />
        <LandingCta onEnter={setMode} />
      </main>
      <LandingFooter />
    </div>
  )
}
