import { useEffect, useRef, type MouseEvent as ReactMouseEvent } from 'react'

/**
 * Общие правила закрытия всплывающих окон.
 *
 * Окно закрывается только явным действием: кнопкой, клавишей Escape или
 * щелчком именно по затемнённому фону. Щелчок по фону засчитывается, только
 * если там же нажали и там же отпустили кнопку мыши. Без этого окно
 * закрывалось само: стоило выделить текст в поле, потянуть полосу прокрутки
 * или просто отпустить мышь за пределами окна, как браузер отправлял click
 * общему предку (фону) — и окно исчезало вместе с набранным.
 *
 * Escape тоже общий на всё приложение: закрывается только верхнее окно.
 * Иначе из справочника поверх формы цели Escape закрывал бы и справочник,
 * и саму форму, а из окна поверх хроники — ещё и хронику.
 */

const закрыватели = new Map<symbol, () => void>()
const стек: symbol[] = []
let слушает = false

function наКлавишу(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
  const верхний = стек[стек.length - 1]
  if (!верхний) return
  const закрыть = закрыватели.get(верхний)
  if (!закрыть) return
  event.preventDefault()
  закрыть()
}

function следить(включить: boolean) {
  if (включить === слушает) return
  слушает = включить
  if (включить) window.addEventListener('keydown', наКлавишу)
  else window.removeEventListener('keydown', наКлавишу)
}

/**
 * Закрывает окно по Escape, пока оно открыто.
 *
 * Окна складываются в стек в порядке появления: закрывается только последнее.
 * Свежий обработчик хранится в ref, чтобы смена замыкания при перерисовке не
 * переставляла окно в стеке и не снимала слушатель.
 */
export function useEscapeClose(onClose: () => void, enabled = true): void {
  const свежий = useRef(onClose)
  useEffect(() => {
    свежий.current = onClose
  })
  useEffect(() => {
    if (!enabled) return
    const token = Symbol('modal')
    закрыватели.set(token, () => свежий.current())
    стек.push(token)
    следить(true)
    return () => {
      закрыватели.delete(token)
      const индекс = стек.indexOf(token)
      if (индекс >= 0) стек.splice(индекс, 1)
      if (стек.length === 0) следить(false)
    }
  }, [enabled])
}

export interface BackdropHandlers {
  onMouseDown: (event: ReactMouseEvent<HTMLElement>) => void
  onMouseUp: (event: ReactMouseEvent<HTMLElement>) => void
  onClick: (event: ReactMouseEvent<HTMLElement>) => void
}

/**
 * Закрытие окна щелчком по фону.
 *
 * Обработчики вешаются на саму затемнённую подложку. Нажатие и отпускание
 * должны оба случиться на ней же: тогда выделение текста, перетаскивание
 * ползунка прокрутки и отпускание кнопки мыши за окном не считаются уходом
 * из окна. Вложенное окно (справочник поверх формы) гасится своим фоном и
 * не закрывает нижнее: цель события у нижней подложки будет другой.
 */
export function useBackdropDismiss(onClose: () => void): BackdropHandlers {
  const свежий = useRef(onClose)
  useEffect(() => {
    свежий.current = onClose
  })
  const нажали = useRef(false)
  const отпустили = useRef(false)
  return {
    onMouseDown: (event) => {
      нажали.current = event.button === 0 && event.target === event.currentTarget
      отпустили.current = false
    },
    onMouseUp: (event) => {
      отпустили.current =
        нажали.current && event.button === 0 && event.target === event.currentTarget
    },
    onClick: (event) => {
      const наФоне =
        нажали.current && отпустили.current && event.target === event.currentTarget
      нажали.current = false
      отпустили.current = false
      if (наФоне) свежий.current()
    },
  }
}
