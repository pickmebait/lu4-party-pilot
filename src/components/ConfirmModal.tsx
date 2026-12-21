import { useEffect, useState } from 'react'
import { useBackdropDismiss, useEscapeClose } from '@/lib/modal'
import { Portal } from './Portal'

/** Сколько секунд надо подождать, прежде чем кнопка удаления оживёт. */
const ПАУЗА_СЕКУНД = 5

/**
 * Пауза для самого необратимого действия — удаления пати целиком.
 *
 * Удаление персонажа стоит пяти секунд: теряется карточка одного человека.
 * Удаление пати уносит всю базу — персонажей, казну, расписание, — и
 * восстановить её можно только вручную. Тридцать секунд — это уже не
 * «подумать», а «отойти от мыши»: успел передумать или нет.
 */
export const ПАУЗА_ПАТИ_СЕКУНД = 30

/**
 * Окно подтверждения необратимого действия.
 *
 * Пауза перед кнопкой — не украшение, а страховка от промаха: удаление
 * персонажа уносит его снаряжение, отсутствия и отметки о саб-классах, и
 * вернуть всё руками нельзя. Пять секунд — это ровно столько, чтобы рука,
 * нажавшая «удалить», поняла, что видит не то, и успела нажать «Отмена»,
 * не читая.
 *
 * Пауза идёт только пока окно открыто: если его закрыли и открыли снова,
 * отсчёт начинается заново, а не продолжается с прошлого раза.
 *
 * Escape отменяет — так же, как щелчок по фону.
 */
export function ConfirmModal({
  заголовок,
  текст,
  кнопка,
  пауза = ПАУЗА_СЕКУНД,
  onConfirm,
  onCancel,
}: {
  заголовок: string
  текст: string
  /** Подпись кнопки удаления: что именно удаляем. */
  кнопка: string
  /** Пауза в секундах перед тем, как кнопка оживёт. */
  пауза?: number
  onConfirm: () => void
  onCancel: () => void
}) {
  const [осталось, setОсталось] = useState(пауза)
  useEscapeClose(onCancel)
  const backdrop = useBackdropDismiss(onCancel)

  useEffect(() => {
    const таймер = setInterval(() => {
      setОсталось((было) => {
        if (было <= 1) {
          clearInterval(таймер)
          return 0
        }
        return было - 1
      })
    }, 1000)
    return () => clearInterval(таймер)
  }, [])

  return (
    <Portal>
      <div className="modal-backdrop" {...backdrop}>
        <div className="modal small">
          <h3>{заголовок}</h3>
          <p className="hint">{текст}</p>

          <div className="form-actions">
            <button
              className="btn danger"
              disabled={осталось > 0}
              onClick={onConfirm}
              title={осталось > 0 ? `Подождите ${осталось} с.` : undefined}
            >
              {осталось > 0 ? `${кнопка} (${осталось})` : кнопка}
            </button>
            <button className="btn" onClick={onCancel} autoFocus>
              Отмена
            </button>
          </div>
        </div>
      </div>
    </Portal>
  )
}