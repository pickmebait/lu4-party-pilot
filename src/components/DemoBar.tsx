import { useEffect, useState } from 'react'
import { exitDemoParty, resetDemoFromSnapshot } from '@/lib/demo'
import { useBackdropDismiss, useEscapeClose } from '@/lib/modal'
import { Portal } from './Portal'

/**
 * Полоса демо-режима под шапкой приложения.
 *
 * Здесь же живут действия, которых нет в обычной пати: сброс песочницы к
 * исходному снимку и выход на лендинг. Кнопка «Создать свою пати» тоже
 * выводит на лендинг, но сразу открывает создание настоящей пати.
 */
export function DemoBar() {
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  useEffect(() => {
    if (!done) return
    const timer = window.setTimeout(() => setDone(false), 3500)
    return () => window.clearTimeout(timer)
  }, [done])

  const закрыть = () => {
    if (busy) return
    setConfirm(false)
    setError(null)
  }

  const сбросить = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    const res = await resetDemoFromSnapshot()
    setBusy(false)
    if (!res.ok) {
      setError(res.error)
      return
    }
    setConfirm(false)
    setDone(true)
  }

  return (
    <>
      <div className="demo-bar" role="note" aria-label="Демо-режим">
        <div className="demo-bar-copy">
          <span className="demo-bar-badge">Демо</span>
          <span className="demo-bar-text">
            <b>Песочница:</b> изменения сохраняются только в этом браузере
            <span className="demo-bar-extra"> и не уходят на сервер</span>.
          </span>
        </div>
        <div className="demo-bar-actions">
          <span className="demo-bar-done" role="status" aria-live="polite">
            {done ? 'Демо-пати сброшена' : ''}
          </span>
          <button
            type="button"
            className="demo-bar-btn"
            onClick={() => {
              setError(null)
              setConfirm(true)
            }}
          >
            Сбросить
          </button>
          <button
            type="button"
            className="demo-bar-btn"
            onClick={() => exitDemoParty('landing')}
          >
            Выйти
          </button>
          <button
            type="button"
            className="demo-bar-btn primary"
            onClick={() => exitDemoParty('create')}
          >
            Создать свою пати
          </button>
        </div>
      </div>

      {confirm && (
        <DemoResetModal
          busy={busy}
          error={error}
          onCancel={закрыть}
          onConfirm={сбросить}
        />
      )}
    </>
  )
}

function DemoResetModal({
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  busy: boolean
  error: string | null
  onCancel: () => void
  onConfirm: () => void
}) {
  useEscapeClose(onCancel)
  const backdrop = useBackdropDismiss(onCancel)

  return (
    <Portal>
      <div className="modal-backdrop" {...backdrop}>
        <div
          className="modal small demo-reset-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="demo-reset-title"
        >
          <h3 id="demo-reset-title">Сбросить демо-пати?</h3>
          <p className="hint">
            Персонажи, рейды, казна, расписание и остальные разделы вернутся к исходным
            данным песочницы. Все ваши изменения в демо пропадут — отменить это нельзя.
          </p>
          {error && (
            <div className="auth-error" role="alert">
              {error}
            </div>
          )}
          <div className="form-actions">
            <button className="btn danger" disabled={busy} onClick={onConfirm} autoFocus>
              {busy ? 'Сбрасываю…' : 'Сбросить демо'}
            </button>
            <button className="btn" disabled={busy} onClick={onCancel}>
              Отмена
            </button>
          </div>
        </div>
      </div>
    </Portal>
  )
}
