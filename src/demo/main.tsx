import { StrictMode, Suspense, lazy, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { enterDemoParty } from '@/lib/demo'
import '../donate-button.css'
import '../styles.css'
import '../landing.css'
import '../mobile.css'
import '../newyear.css'
import '../demo.css'

/**
 * Отдельный вход для демо-пати по адресу /demo/.
 *
 * Снимок песочницы лежит рядом с сайтом (`demo-party.json`), а не в сборке
 * трекера: страница сама загружает его, включает демо-сессию и только потом
 * показывает приложение. Так ссылку на демо можно открыть напрямую, без
 * захода на лендинг, а сам трекер грузится отдельной частью, как и на главной.
 */
const Трекер = lazy(() => import('../App'))

type Состояние =
  | { kind: 'loading' }
  | { kind: 'ready' }
  | { kind: 'error'; error: string }

function DemoPage() {
  const [состояние, setСостояние] = useState<Состояние>({ kind: 'loading' })
  const [попытка, setПопытка] = useState(0)

  useEffect(() => {
    let отменено = false
    setСостояние({ kind: 'loading' })
    enterDemoParty().then((res) => {
      if (отменено) return
      if (res.ok) setСостояние({ kind: 'ready' })
      else setСостояние({ kind: 'error', error: res.error })
    })
    return () => {
      отменено = true
    }
  }, [попытка])

  if (состояние.kind === 'loading') {
    return (
      <div className="app-boot demo-boot" role="status">
        Загружаю демо-пати…
      </div>
    )
  }

  if (состояние.kind === 'error') {
    return (
      <div className="app-boot demo-boot">
        <div className="demo-boot-card" role="alert">
          <h1>Демо-пати не открылась</h1>
          <p>{состояние.error}</p>
          <div className="demo-boot-actions">
            <button
              type="button"
              className="btn primary"
              onClick={() => setПопытка((n) => n + 1)}
            >
              Попробовать снова
            </button>
            <a className="btn" href="../">
              На главную
            </a>
          </div>
        </div>
      </div>
    )
  }

  return (
    <Suspense
      fallback={
        <div className="app-boot" role="status">
          Загрузка пати…
        </div>
      }
    >
      <Трекер />
    </Suspense>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DemoPage />
  </StrictMode>,
)
