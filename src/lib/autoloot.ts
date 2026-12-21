/**
 * Автолут: сколько дней осталось.
 *
 * Устроен так же, как ПА: срок считается от даты покупки и количества дней.
 * Продление в игре добавляет дни к текущему сроку, поэтому хранить дату
 * окончания вручную не нужно.
 *
 * Вечный агатион автолута хранится с `days: 0` и не истекает: остаток у него
 * бесконечный. Это не «ноль дней», а именно отсутствие срока, иначе вечный
 * браслет в шапке выглядел бы просроченным.
 */
import type { Autoloot } from '@/types'
import { paDateRu } from './pa'
import { addDays, isDateKey, isoKey, isoToday, parseKey } from './schedule'

/** «12.11.2026» — тот же формат, что у ПА. */
export const autolootDateRu = paDateRu

/**
 * Сколько дней автолута осталось.
 *
 * null — не заполнен. Число — остаток; ноль и меньше значат, что срок
 * кончился. Бесконечность — вечный агатион.
 */
export function autolootLeft(
  autoloot?: Autoloot,
  сегодня: string = isoToday(),
): number | null {
  if (!autoloot || !isDateKey(autoloot.from)) return null
  if (autoloot.days === 0) return Number.POSITIVE_INFINITY
  if (!(autoloot.days > 0)) return null
  const конец = addDays(parseKey(autoloot.from), autoloot.days)
  // Разница между двумя полуночами: округление съедает час, который
  // появляется на переходе часового пояса.
  return Math.round((конец.getTime() - parseKey(сегодня).getTime()) / 86_400_000)
}

/** Вечный ли это автолут. */
export function isAutolootForever(autoloot?: Autoloot): boolean {
  return Boolean(autoloot && isDateKey(autoloot.from) && autoloot.days === 0)
}

/** Дата, когда автолут перестанет действовать; у вечного — пустая строка. */
export function autolootUntil(autoloot: Autoloot, сегодня: string = isoToday()): string {
  if (isAutolootForever(autoloot)) return ''
  const осталось = autolootLeft(autoloot, сегодня) ?? 0
  return isoKey(addDays(parseKey(сегодня), осталось))
}

/** Состояние остатка: много или мало. Порог тот же, что у ПА — три дня. */
export type AutolootUrgency = 'ok' | 'low'

/** Сколько дней осталось и насколько это срочно. */
export function autolootUrgency(left: number): AutolootUrgency {
  return left <= 3 ? 'low' : 'ok'
}
