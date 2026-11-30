/**
 * Скрытые напоминания «Ждёт меня».
 *
 * Личные напоминания можно отложить, а не выполнить: чеклист к прайму
 * отмечается на сегодня, «актуализируйте данные» — на пять дней. Это не
 * сведение о пати, поэтому в базе не хранится: у каждого свой срок, и
 * синхронизировать его между людьми незачем.
 *
 * Ключ включает персонажа: один и тот же браузер может открываться под
 * разными токенами, и скрытие одного не должно прятать напоминание другому.
 * Дата — последний день, когда сообщение ещё скрыто; на следующий день оно
 * возвращается само, без отдельной уборки.
 */
import { useSyncExternalStore } from 'react'

const KEY = 'lu4-attention-hides'

type Сроки = Record<string, string>

let сроки: Сроки = загрузить()
let версия = 0
const слушатели = new Set<() => void>()

function загрузить(): Сроки {
  if (typeof localStorage === 'undefined') return {}
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Сроки = {}
    for (const [ключ, значение] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof значение === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(значение)) {
        out[ключ] = значение
      }
    }
    return out
  } catch {
    return {}
  }
}

function сохранить(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(сроки))
  } catch {
    /* приватный режим — скрытие живёт до перезагрузки */
  }
}

function сообщить(): void {
  версия++
  for (const слушатель of слушатели) слушатель()
}

function ключ(charId: string, id: string): string {
  return `${charId}:${id}`
}

/** Скрыто ли напоминание сегодня. */
export function isAttentionHidden(charId: string, id: string, сегодня: string): boolean {
  const до = сроки[ключ(charId, id)]
  return !!до && сегодня <= до
}

/** Скрыть до указанного дня включительно. */
export function hideAttention(charId: string, id: string, до: string): void {
  сроки = { ...сроки, [ключ(charId, id)]: до }
  сохранить()
  сообщить()
}

/** Подписка: после скрытия список перерисовывается без перезагрузки. */
export function useAttentionHides(): number {
  return useSyncExternalStore(
    (cb) => {
      слушатели.add(cb)
      return () => слушатели.delete(cb)
    },
    () => версия,
    () => версия,
  )
}
