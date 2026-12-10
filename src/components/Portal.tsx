import { createPortal } from 'react-dom'
import type { ReactNode } from 'react'

/**
 * Выносит окно в body.
 *
 * Карточки и строки персонажей въезжают анимацией с transform. Такой
 * transform создаёт свой слой наложения, и окно, лежащее внутри карточки,
 * оказывается под соседними карточками и шапкой, сколько бы z-index ему ни
 * дали. Портал убирает окно из этого слоя: фон и само окно всегда лежат
 * поверх раздела.
 */
export function Portal({ children }: { children: ReactNode }) {
  if (typeof document === 'undefined') return null
  return createPortal(children, document.body)
}
