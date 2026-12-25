/**
 * Роли персонажей для сводки.
 *
 * В базе роль не хранится отдельным полем: есть только класс, и пати
 * раскладывается по ролям уже при показе. Это осознанно производное
 * правило, а не данные: класс можно сменить, и роль поедет за ним сама,
 * без второй правки в карточке.
 *
 * Маппинг не претендует на игровую энциклопедию. Он отвечает на вопрос
 * «кем этот персонаж закрывает место в пати», а не на вопрос «какие ветки
 * у класса есть». Поэтому один класс попадает ровно в одну роль, а редкие
 * и нестандартные профессии честно остаются без роли, вместо того чтобы
 * угадывать их по названию.
 */
import { CLASSES } from './classes'
import type { PartyRole, PartySlot } from '@/types'
import { normalize } from './util'

export const РОЛИ = ['танк', 'хил', 'бард', 'баф', 'ДД', 'без роли'] as const

export type Роль = (typeof РОЛИ)[number]

/** Подписи для интерфейса: ключи короткие, чтобы не путаться в коде. */
export const РОЛЬ_ПОДПИСЬ: Record<Роль, string> = {
  танк: 'Танк',
  хил: 'Хил',
  бард: 'Бард',
  баф: 'Баф',
  ДД: 'ДД',
  'без роли': 'Без роли',
}

/**
 * Класс → роль.
 *
 * Составлен по списку CLASSES из classes.ts. Если класс не попал сюда,
 * это не ошибка данных: на сервере бывают свои профессии, и показывать
 * их как ДД или танка значило бы придумывать за человека.
 */
const РОЛИ_ПО_КЛАССУ: Record<string, Роль> = {
  // Танки.
  paladin: 'танк',
  'dark avenger': 'танк',
  'shillien knight': 'танк',
  'temple knight': 'танк',

  // Хилы.
  bishop: 'хил',
  'elven elder': 'хил',
  'shillien elder': 'хил',

  // Барды.
  swordsinger: 'бард',
  bladedancer: 'бард',

  // Баф: бафферы и полевые усилители.
  prophet: 'баф',
  warcryer: 'баф',
  overlord: 'баф',

  // ДД.
  'bounty hunter': 'ДД',
  destroyer: 'ДД',
  warsmith: 'ДД',
  gladiator: 'ДД',
  warlord: 'ДД',
  tyrant: 'ДД',
  hawkeye: 'ДД',
  'silver ranger': 'ДД',
  'phantom ranger': 'ДД',
  'treasure hunter': 'ДД',
  plainswalker: 'ДД',
  'plains walker': 'ДД',
  'abyss walker': 'ДД',
  sorcerer: 'ДД',
  spellsinger: 'ДД',
  spellhowler: 'ДД',
  terramancer: 'ДД',
  necromancer: 'ДД',
  warlock: 'ДД',
  'elemental summoner': 'ДД',
  'phantom summoner': 'ДД',
}

/** Роль по названию класса; пустой или незнакомый класс — «без роли». */
export function roleOfClass(cls: string | undefined): Роль {
  const ключ = normalize(cls ?? '')
  return РОЛИ_ПО_КЛАССУ[ключ] ?? 'без роли'
}

/**
 * Норматив состава пати по ролям: сколько основ каждой роли должно быть в
 * составе. Используется в «Требует внимания» и в подписи ближайшего прайма:
 * замена и подсказка появляются, если роль в составе с учётом отсутствий
 * просела ниже нормы.
 *
 * «Найти» — форма для фразы «найдите ...»: «найдите ДД», «найдите хила».
 */
export const СОСТАВ_ПО_РОЛЯМ = [
  { role: 'танк', need: 1, найти: 'танка' },
  { role: 'хил', need: 2, найти: 'хила' },
  { role: 'баф', need: 1, найти: 'бафа' },
  { role: 'бард', need: 1, найти: 'барда' },
  { role: 'ДД', need: 4, найти: 'ДД' },
] as const satisfies readonly {
  role: Exclude<Роль, 'без роли'>
  need: number
  найти: string
}[]

export interface НормаРоли {
  role: Exclude<Роль, 'без роли'>
  need: number
  найти: string
}

/* ------------------------------------------------------------ состав пати */

/**
 * Роли состава пати в том виде, в каком их выбирают в настройках.
 *
 * Порядок как в мок-апе: танк, хил, бард, баф, ДД. Ключи короткие — они
 * лежат в базе пати, а подписи и формы для фраз живут рядом.
 */
export interface РольСостава {
  id: PartyRole
  role: Exclude<Роль, 'без роли'>
  label: string
  /** Форма для фразы «найдите ...». */
  найти: string
}

export const РОЛИ_СОСТАВА: readonly РольСостава[] = [
  { id: 'tank', role: 'танк', label: 'Танк', найти: 'танка' },
  { id: 'heal', role: 'хил', label: 'Хил', найти: 'хила' },
  { id: 'bard', role: 'бард', label: 'Бард', найти: 'барда' },
  { id: 'buff', role: 'баф', label: 'Баф', найти: 'бафа' },
  { id: 'dd', role: 'ДД', label: 'ДД', найти: 'ДД' },
]

const РОЛЬ_СОСТАВА_ПО_ID = new Map<PartyRole, РольСостава>(
  РОЛИ_СОСТАВА.map((р) => [р.id, р]),
)
const ID_СОСТАВА_ПО_РОЛИ = new Map<Роль, PartyRole>(
  РОЛИ_СОСТАВА.map((р) => [р.role, р.id]),
)

/** Подпись роли состава: «Танк», «Хил», «Бард», «Баф», «ДД». */
export function подписьРолиСостава(id: PartyRole): string {
  return РОЛЬ_СОСТАВА_ПО_ID.get(id)?.label ?? ''
}

/** Роль приложения → ключ состава; для «без роли» — null. */
export function рольСоставаПоРоли(role: Роль): PartyRole | null {
  return ID_СОСТАВА_ПО_РОЛИ.get(role) ?? null
}

const КЛАССЫ_ПО_КЛЮЧУ = new Map<string, string>(
  CLASSES.map((c) => [
    c.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim(),
    c,
  ]),
)

/** Каноническое название профессии из справочника или null. */
export function классПоНазванию(name: string): string | null {
  const ключ = name.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim()
  return КЛАССЫ_ПО_КЛЮЧУ.get(ключ) ?? null
}

/** Роль слота: профессия сама даёт роль, слот без профессии — свою роль. */
export function рольСлота(slot: PartySlot): Роль {
  if (slot.cls) {
    const роль = roleOfClass(slot.cls)
    if (роль !== 'без роли') return роль
  }
  return РОЛЬ_СОСТАВА_ПО_ID.get(slot.role)?.role ?? 'без роли'
}

/** Норматив по умолчанию: 4 ДД, 2 хила, 1 бард, 1 баф, 1 танк. */
export function составПоУмолчанию(): PartySlot[] {
  return [
    { role: 'dd' },
    { role: 'dd' },
    { role: 'dd' },
    { role: 'dd' },
    { role: 'heal' },
    { role: 'heal' },
    { role: 'bard' },
    { role: 'buff' },
    { role: 'tank' },
  ]
}

/**
 * Приводит состав из базы к безопасному виду.
 *
 * Слот с известной профессией хранит её каноническое имя и роль профессии;
 * слот без профессии — только роль. Незнакомые записи отбрасываются, а
 * пустой или отсутствующий список становится нормативом: в составе всегда
 * от 1 до 9 слотов.
 */
export function нормализоватьСостав(raw: unknown): PartySlot[] {
  if (!Array.isArray(raw)) return составПоУмолчанию()
  const итог: PartySlot[] = []
  for (const элемент of raw) {
    if (итог.length >= 9) break
    if (!элемент || typeof элемент !== 'object') continue
    const с = элемент as { role?: unknown; cls?: unknown }
    const имя = typeof с.cls === 'string' ? классПоНазванию(с.cls) : null
    if (имя) {
      const role = рольСоставаПоРоли(roleOfClass(имя))
      if (role) итог.push({ role, cls: имя })
      continue
    }
    if (typeof с.role === 'string' && РОЛЬ_СОСТАВА_ПО_ID.has(с.role as PartyRole)) {
      итог.push({ role: с.role as PartyRole })
    }
  }
  return итог.length > 0 ? итог : составПоУмолчанию()
}

/**
 * Норматив по ролям из выбранного состава пати.
 *
 * Возвращает только роли с ненулевой потребностью в порядке норматива:
 * танк, хил, баф, бард, ДД. Состав без профессий и с профессиями считается
 * одинаково — по роли слота. Если состава в базе нет (старые базы и
 * проверки), берётся норматив по умолчанию.
 */
export function составПоРолям(composition: readonly PartySlot[] | undefined): НормаРоли[] {
  const слоты =
    Array.isArray(composition) && composition.length > 0
      ? composition
      : составПоУмолчанию()
  const счёт = new Map<Роль, number>()
  for (const слот of слоты) {
    if (!слот || typeof слот !== 'object') continue
    const role = рольСлота(слот)
    if (role === 'без роли') continue
    счёт.set(role, (счёт.get(role) ?? 0) + 1)
  }
  const итог: НормаРоли[] = []
  for (const норма of СОСТАВ_ПО_РОЛЯМ) {
    const need = счёт.get(норма.role) ?? 0
    if (need > 0) итог.push({ role: норма.role, need, найти: норма.найти })
  }
  return итог
}

/** Форма «найдите ...» для роли. */
export function найтиРоль(role: Роль): string {
  return СОСТАВ_ПО_РОЛЯМ.find((н) => н.role === role)?.найти ?? 'игрока'
}

/**
 * Все роли, которые персонаж закрывает своими сабами.
 *
 * Одна вкладка «Сабы» показывает сразу весь набор: у человека бывает до трёх
 * профессий, и если две из них — разные роли, он должен стоять в обеих
 * ячейках. Повторы внутри набора убираются, а незаполненный саб не считается
 * «Без роли»: это пустая строка, а не класс.
 */
export function rolesOfSubs(char: { subs: { cls: string }[] }): Роль[] {
  const роли = new Set<Роль>()
  for (const sub of char.subs) {
    if (!sub.cls.trim()) continue
    роли.add(roleOfClass(sub.cls))
  }
  return [...роли]
}
