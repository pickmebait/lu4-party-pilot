import { useState } from 'react'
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
 * приложении» заставляла бы искать кнопку входа по меню. В шапке и в
 * блоке призыва — оба пути: войти по токену или создать свою пати.
 */
export function Landing() {
  const [mode, setMode] = useState<AuthMode>('enter')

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
