/**
 * «Требуют внимания» и поиск по персонажам.
 *
 * Чистые правила для шапки раздела «Персонажи»: что считать пробелом у героя
 * и как искать его по имени, профессии, принадлежности, роли, тегу, сабам и
 * контактам. Вынесено из компонента, чтобы карточки и проверки пользовались
 * одним и тем же определением.
 */
import { affiliationLabel, type Char, type CharTag } from '@/types'
import { слотыВетки } from './derived'
import { paLeft } from './pa'
import { autolootLeft, isAutolootForever } from './autoloot'
import { presetSpentPoints, spentTotal } from './talents'
import { roleOfClass } from './roles'
import { isoToday } from './schedule'

export type CharAttentionIssue = 'slots' | 'contacts' | 'pa' | 'autoloot' | 'talents'

export const CHAR_ATTENTION_LABELS: Record<CharAttentionIssue, string> = {
  slots: 'неполные слоты',
  contacts: 'не заполнены контакты',
  pa: 'ПА не заполнена или истекла',
  autoloot: 'автолут не заполнен или истёк',
  talents: 'не заполнены таланты',
}

/** Есть ли у персонажа хоть один заполненный контакт. */
export function hasCharContacts(char: Pick<Char, 'contacts'>): boolean {
  const c = char.contacts
  if (!c) return false
  return Boolean(
    c.realName?.trim() || c.phone?.trim() || c.telegram?.trim() || c.discord?.trim(),
  )
}

function hasCharTalents(char: Pick<Char, 'cls' | 'talents'>): boolean {
  return (char.talents ?? []).some(
    (preset) =>
      Boolean(preset?.name?.trim()) || spentTotal(presetSpentPoints(preset, char.cls)) > 0,
  )
}

/**
 * Что у персонажа требует внимания. ПА и автолут считаются заполненными,
 * только если срок ещё не вышел; вечный автолут (`days: 0`) — заполнен.
 */
export function charAttentionIssues(
  char: Char,
  today: string = isoToday(),
): CharAttentionIssue[] {
  const issues: CharAttentionIssue[] = []

  const slots = слотыВетки(char.slots)
  if (slots.всего === 0 || slots.занято < slots.всего) issues.push('slots')

  if (!hasCharContacts(char)) issues.push('contacts')

  const pa = paLeft(char.pa, today)
  if (pa === null || pa <= 0) issues.push('pa')

  const al = autolootLeft(char.autoloot, today)
  if (!isAutolootForever(char.autoloot) && (al === null || al <= 0)) issues.push('autoloot')

  if (!hasCharTalents(char)) issues.push('talents')

  return issues
}

export function needsAttention(char: Char, today: string = isoToday()): boolean {
  return charAttentionIssues(char, today).length > 0
}

/** Подсказка для кнопки/плашки: что именно не заполнено у героя. */
export function charAttentionTitle(char: Char, today: string = isoToday()): string {
  const issues = charAttentionIssues(char, today)
  if (!issues.length) return 'Всё заполнено'
  return `Требует внимания: ${issues.map((issue) => CHAR_ATTENTION_LABELS[issue]).join(', ')}`
}

/**
 * Поиск героя: имя, профессия и сабы, принадлежность, роль, тег мастера
 * и заполненные контакты. Запрос разбивается на слова — все должны найтись.
 */
export function charMatchesQuery(char: Char, query: string, tag?: CharTag | null): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const c = char.contacts
  const haystack = [
    char.name,
    char.cls,
    ...char.subs.map((s) => s.cls),
    affiliationLabel(char.affil),
    roleOfClass(char.cls),
    tag?.text ?? '',
    c?.realName ?? '',
    c?.phone ?? '',
    c?.telegram ?? '',
    c?.discord ?? '',
  ]
    .join(' ')
    .toLowerCase()
  return q.split(/\s+/).every((part) => haystack.includes(part))
}
