/**
 * Постоянные события сервера: эпические боссы и осады.
 *
 * Они повторяются по календарю, а не лежат в базе пати: это расписание игры,
 * одинаковое для всех. В базе хранится только то, что решает пати, — прайм,
 * выходные и отсутствия.
 *
 * Время событий задано по Москве. В календаре оно пересчитывается в пояс
 * пользователя, а если пояс недоступен — остаётся московским.
 *
 * Отсчёт идёт от ближайшего события вперёд. До него расписание не восстановлено,
 * и рисовать догадки о прошлом нельзя: «две недели назад» могло быть и не быть.
 * Поэтому дата-якорь — это первое событие, а не любое старое.
 */
import type { PartyEvent } from '@/types'
import {
  PARTY_TIME_ZONE,
  addDaysKey,
  formatClock,
  inUserZone,
  instantOfWallTime,
  wallTimeAt,
  zoneOrParty,
  type WallTime,
} from './timezone'

export type EventKind = 'epic' | 'siege' | 'party'

export interface GameEvent {
  id: string
  /** Полное название для клетки, подсказки и сводки. */
  name: string
  kind: EventKind
  /** Время начала по Москве, минуты от полуночи. */
  timeMinutes: number
  /** Сколько длится событие: осады — два часа, боссы появляются мгновенно. */
  durationMinutes: number
  /** Ближайшее событие: от него считается период. */
  nearest: string
  /** Через сколько дней повторяется. */
  everyDays: number
  /**
   * Московские даты, когда события не будет (праздничный перенос или
   * отмена на сервере). Дальше расписание продолжается как обычно.
   */
  skipped?: readonly string[]
  /** Для ивента пати: последняя московская дата диапазона включительно. */
  until?: string
  /** Для ивента пати: дни недели повтора (1 — пн … 7 — вс). */
  weekdays?: readonly number[]
}

export const GAME_EVENTS: readonly GameEvent[] = [
  {
    id: 'ant-queen',
    name: 'Ant Queen',
    kind: 'epic',
    timeMinutes: 22 * 60,
    durationMinutes: 0,
    nearest: '2026-10-26',
    everyDays: 7,
    skipped: ['2026-12-28', '2027-01-04'],
  },
  {
    id: 'orfen',
    name: 'Orfen',
    kind: 'epic',
    timeMinutes: 22 * 60,
    durationMinutes: 0,
    nearest: '2026-10-28',
    everyDays: 14,
    skipped: ['2027-01-06'],
  },
  {
    id: 'core',
    name: 'Core',
    kind: 'epic',
    timeMinutes: 22 * 60,
    durationMinutes: 0,
    nearest: '2026-11-04',
    everyDays: 14,
    skipped: ['2026-12-30'],
  },
  {
    id: 'kh-siege',
    name: 'Осады КХ',
    kind: 'siege',
    timeMinutes: 21 * 60,
    durationMinutes: 2 * 60,
    nearest: '2026-11-05',
    everyDays: 14,
    skipped: ['2026-12-31'],
  },
  {
    id: 'castle-siege',
    name: 'Осады замков',
    kind: 'siege',
    timeMinutes: 19 * 60,
    durationMinutes: 2 * 60,
    nearest: '2026-11-08',
    everyDays: 14,
    skipped: ['2027-01-03'],
  },
]

/** Номер дня для арифметики: сутки считаем по UTC, чтобы переход на летнее время не сдвигал дату. */
function номерДня(key: string): number {
  const [год, месяц, день] = key.split('-').map(Number)
  if (!год || !месяц || !день) return Number.NaN
  return Math.floor(Date.UTC(год, месяц - 1, день) / 86_400_000)
}

/** День недели даты: 1 — понедельник … 7 — воскресенье. */
function isoWeekday(key: string): number {
  const номер = номерДня(key)
  if (!Number.isFinite(номер)) return 0
  // 1970-01-01 — четверг (4); в JS 0 — воскресенье.
  const воскресный = (((номер + 4) % 7) + 7) % 7
  return ((воскресный + 6) % 7) + 1
}

/** Было ли событие в этот день по московскому календарю. */
export function eventOn(event: GameEvent, key: string): boolean {
  // Ивент пати — разовый, диапазон дат или повтор по отмеченным дням недели.
  if (event.kind === 'party') {
    if (event.skipped?.includes(key)) return false
    if (event.weekdays?.length) {
      if (key < event.nearest) return false
      if (event.until && key > event.until) return false
      return event.weekdays.includes(isoWeekday(key))
    }
    if (key === event.nearest) return true
    return Boolean(event.until && key > event.nearest && key <= event.until)
  }
  if (event.skipped?.includes(key)) return false
  const разница = номерДня(key) - номерДня(event.nearest)
  if (!Number.isFinite(разница) || разница < 0) return false
  return разница % event.everyDays === 0
}

/**
 * Событие в локальном дне пользователя.
 *
 * Московское событие в 22:00 у восточных поясов попадает на следующие
 * местные сутки, а у западных раннее событие могло бы попасть на
 * предыдущие. Поэтому и в клетке календаря, и в сводке оно должно стоять на
 * той дате, которую человек видит на своих часах. Смотрим три московских
 * дня вокруг локального: сдвиг больше суток у современных поясов не бывает.
 */
export function eventAt(
  event: GameEvent,
  localKey: string,
  timeZone = PARTY_TIME_ZONE,
): WallTime | null {
  const zone = zoneOrParty(timeZone)
  for (const key of [addDaysKey(localKey, -1), localKey, addDaysKey(localKey, 1)]) {
    if (!eventOn(event, key)) continue
    const wall = inUserZone(key, event.timeMinutes, zone)
    if (wall.key === localKey) return wall
  }
  return null
}

/**
 * Московская дата ивента пати, которая показывается в этом локальном дне.
 * Нужна, чтобы убрать ивент только с выбранного дня, не трогая остальные.
 */
export function partyOccurrenceDate(
  event: GameEvent,
  localKey: string,
  timeZone = PARTY_TIME_ZONE,
): string | null {
  if (event.kind !== 'party') return null
  const zone = zoneOrParty(timeZone)
  for (const key of [addDaysKey(localKey, -1), localKey, addDaysKey(localKey, 1)]) {
    if (!eventOn(event, key)) continue
    const wall = inUserZone(key, event.timeMinutes, zone)
    if (wall.key === localKey) return key
  }
  return null
}

/** Что происходит в этот локальный день, в порядке объявления. */
export function eventsOn(key: string, timeZone = PARTY_TIME_ZONE): GameEvent[] {
  const zone = zoneOrParty(timeZone)
  return GAME_EVENTS.filter((e) => eventAt(e, key, zone) !== null)
}

/**
 * Ивент пати в виде обычного события расписания.
 *
 * Так его можно считать теми же функциями окна, времени и подписи, что и
 * серверные события: eventOn для вида party проверяет одну дату без повтора.
 */
export function partyEventToGame(event: PartyEvent): GameEvent {
  const durationMinutes =
    event.endTime !== undefined
      ? event.endTime === event.time
        ? 0
        : (event.endTime - event.time + 24 * 60) % (24 * 60)
      : event.duration
  return {
    id: `party:${event.id}`,
    name: event.name,
    kind: 'party',
    timeMinutes: event.time,
    durationMinutes,
    nearest: event.date,
    everyDays: 0,
    until: event.endDate && event.endDate > event.date ? event.endDate : undefined,
    weekdays: event.weekdays?.length ? event.weekdays : undefined,
    skipped: event.excludedDates?.length ? event.excludedDates : undefined,
  }
}

/** Что происходит в каждом из дней: для календаря и подсказок. */
export function eventsByDay(
  keys: readonly string[],
  timeZone = PARTY_TIME_ZONE,
): Map<string, GameEvent[]> {
  const zone = zoneOrParty(timeZone)
  const out = new Map<string, GameEvent[]>()
  for (const key of keys) {
    const список = eventsOn(key, zone)
    if (список.length) out.set(key, список)
  }
  return out
}

/** Время события на часах пользователя: минуты от полуночи. */
export function eventClock(
  event: GameEvent,
  localKey?: string,
  timeZone = PARTY_TIME_ZONE,
): number {
  if (localKey) {
    const wall = eventAt(event, localKey, timeZone)
    if (wall) return wall.minutes
  }
  return inUserZone(event.nearest, event.timeMinutes, timeZone).minutes
}

/** Начало и конец события на часах пользователя. */
export interface EventWindow {
  from: WallTime
  to: WallTime
}

/** Конец события: у боссов совпадает с началом, у осад прибавляет длительность. */
function eventEnd(event: GameEvent, partyKey: string, timeZone: string): WallTime {
  if (event.durationMinutes <= 0) {
    return inUserZone(partyKey, event.timeMinutes, timeZone)
  }
  const start = instantOfWallTime({ key: partyKey, minutes: event.timeMinutes }, PARTY_TIME_ZONE)
  return wallTimeAt(start + event.durationMinutes * 60_000, timeZone)
}

/**
 * Окно события в локальном дне пользователя.
 *
 * localKey — клетка календаря. Событие могло начаться по Москве вчера или
 * сегодня, поэтому ищем тот круг повтора, чьё начало на часах пользователя
 * попадает именно в эту клетку. Без localKey берётся ближайшее событие.
 */
export function eventWindow(
  event: GameEvent,
  localKey?: string,
  timeZone = PARTY_TIME_ZONE,
): EventWindow | null {
  const zone = zoneOrParty(timeZone)
  if (!localKey) {
    return {
      from: inUserZone(event.nearest, event.timeMinutes, zone),
      to: eventEnd(event, event.nearest, zone),
    }
  }
  for (const key of [addDaysKey(localKey, -1), localKey, addDaysKey(localKey, 1)]) {
    if (!eventOn(event, key)) continue
    const from = inUserZone(key, event.timeMinutes, zone)
    if (from.key !== localKey) continue
    return { from, to: eventEnd(event, key, zone) }
  }
  return null
}

/**
 * Время события для клетки и подсказки: «22:00» у босса и «19:00–21:00»
 * у осад. Если конец перешёл на следующие местные сутки, добавляем «+1»:
 * без него «23:00–01:00» читается как ошибка, а не как ночная осада.
 */
export function eventTimeLabel(
  event: GameEvent,
  localKey?: string,
  timeZone = PARTY_TIME_ZONE,
): string {
  const окно = eventWindow(event, localKey, timeZone)
  if (!окно) return formatClock(eventClock(event, localKey, timeZone))
  const начало = formatClock(окно.from.minutes)
  if (event.durationMinutes <= 0) return начало
  const конец = formatClock(окно.to.minutes)
  return `${начало}–${конец}${окно.to.key > окно.from.key ? ' +1' : ''}`
}

/** Короткая дата для диапазона ивента пати: «30 дек». */
function shortEventDate(key: string): string {
  const дата = new Date(`${key}T00:00:00Z`)
  const месяцы = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
  return `${дата.getUTCDate()} ${месяцы[дата.getUTCMonth()]}`
}

/** Диапазон дат ивента пати в поясе пользователя: «30 дек – 2 янв». */
export function eventDateRange(
  event: GameEvent,
  timeZone = PARTY_TIME_ZONE,
): string {
  if (event.kind !== 'party' || !event.until || event.until <= event.nearest) return ''
  const zone = zoneOrParty(timeZone)
  const from = inUserZone(event.nearest, event.timeMinutes, zone)
  const to = inUserZone(event.until, event.timeMinutes, zone)
  if (from.key === to.key) return ''
  return `${shortEventDate(from.key)} – ${shortEventDate(to.key)}`
}

const ДНИ_НЕДЕЛИ_КОРОТКО = ['', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс']

/** Дни недели повтора ивента пати: «пн, ср, пт»; пусто — повтора нет. */
export function eventRepeatLabel(event: GameEvent): string {
  if (event.kind !== 'party' || !event.weekdays?.length) return ''
  return [...event.weekdays]
    .sort((a, b) => a - b)
    .map((d) => ДНИ_НЕДЕЛИ_КОРОТКО[d] ?? '')
    .filter(Boolean)
    .join(', ')
}

/** Подпись для подсказки: имя, вид, повтор, диапазон дат и время у ивента пати. */
export function eventTitle(
  event: GameEvent,
  timeZone = PARTY_TIME_ZONE,
  localKey?: string,
): string {
  const вид = event.kind === 'epic' ? 'эпический босс' : event.kind === 'siege' ? 'осада' : 'ивент пати'
  const zone = zoneOrParty(timeZone)
  const время = eventTimeLabel(event, localKey, zone)
  const диапазон = eventDateRange(event, zone)
  const повтор = eventRepeatLabel(event)
  const база = `${event.name} · ${вид}${повтор ? ` · по ${повтор}` : ''}${
    диапазон ? ` · ${диапазон}` : ''
  } · ${время}`
  return zone === PARTY_TIME_ZONE
    ? база
    : `${база} (по Москве ${formatClock(event.timeMinutes)})`
}

/** Строка для легенды: «Ant Queen · пн 22:00» в поясе пользователя. */
export function eventSchedule(event: GameEvent, timeZone = PARTY_TIME_ZONE): string {
  const wall = inUserZone(event.nearest, event.timeMinutes, timeZone)
  const дата = new Date(`${wall.key}T00:00:00Z`)
  const дни = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']
  return `${event.name} · ${дни[дата.getUTCDay()]} ${eventTimeLabel(event, wall.key, timeZone)}`
}
