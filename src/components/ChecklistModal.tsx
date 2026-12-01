import { useEffect, useState } from 'react'
import { формаОткрыта, saveChecklist, useDb } from '@/lib/store'
import { uid } from '@/lib/util'
import { IconClose } from './Icons'

type Пункт = { id: string; text: string }

/**
 * Окно правки общего чеклиста.
 *
 * Правки живут в черновике до «Сохранить»: случайно стёртый пункт можно
 * вернуть «Отменой», а не восстанавливать по памяти. Пока окно открыто,
 * синхронизация не подменяет базу — иначе введённый текст пропал бы под
 * чужим обновлением.
 */
export function ChecklistModal({ onClose }: { onClose: () => void }) {
  const db = useDb()
  const [пункты, setПункты] = useState<Пункт[]>(() =>
    db.schedule.checklist.map((i) => ({ id: i.id, text: i.text })),
  )
  const [новый, setНовый] = useState('')

  useEffect(() => {
    формаОткрыта(true)
    return () => формаОткрыта(false)
  }, [])

  useEffect(() => {
    const нажать = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', нажать)
    return () => window.removeEventListener('keydown', нажать)
  }, [onClose])

  const изменить = (id: string, text: string) => {
    setПункты((было) => было.map((п) => (п.id === id ? { ...п, text } : п)))
  }

  const убрать = (id: string) => {
    setПункты((было) => было.filter((п) => п.id !== id))
  }

  const добавить = () => {
    const text = новый.trim()
    if (!text) return
    setПункты((было) => [...было, { id: uid('ck'), text }])
    setНовый('')
  }

  const сохранить = () => {
    saveChecklist(пункты)
    onClose()
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal checklist-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Подготовить к прайму</h3>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="Закрыть">
            <IconClose />
          </button>
        </div>

        <p className="hint">
          Что проверить перед праймом. Список общий для пати, отметки — личные.
        </p>

        {пункты.length === 0 ? (
          <p className="hint">Пока пусто. Добавьте первый пункт.</p>
        ) : (
          <ul className="checklist-items">
            {пункты.map((п, i) => (
              <li key={п.id}>
                <input
                  className="input"
                  value={п.text}
                  autoFocus={i === 0}
                  placeholder="что проверить"
                  onChange={(e) => изменить(п.id, e.target.value)}
                />
                <button
                  className="icon-btn tiny"
                  type="button"
                  title="Убрать пункт"
                  aria-label="Убрать пункт"
                  onClick={() => убрать(п.id)}
                >
                  <IconClose />
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="checklist-add">
          <input
            className="input"
            value={новый}
            placeholder="Добавить пункт"
            onChange={(e) => setНовый(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') добавить()
              e.stopPropagation()
            }}
          />
          <button className="btn tiny" type="button" onClick={добавить} disabled={!новый.trim()}>
            +
          </button>
        </div>

        <div className="form-actions">
          <button className="btn" type="button" onClick={onClose}>
            Отмена
          </button>
          <button className="btn primary" type="button" onClick={сохранить}>
            Сохранить
          </button>
        </div>
      </div>
    </div>
  )
}
