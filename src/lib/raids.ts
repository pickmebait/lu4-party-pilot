/**
 * Справочник рейдовых боссов Lu4: Gamma.
 *
 * Данные лежат статическим файлом `public/raids.json`: их собирает скрипт с
 * masterwork.wiki, а приложение только читает. Отметки убийств и аккаунты —
 * наоборот, живут в общей базе пати, поэтому здесь их нет.
 */
import type { RaidKill, RaidKillDrop } from '@/types'
import { useEffect, useState } from 'react'
import { GAME_EVENTS, eventAt, type GameEvent } from './l2events'
import {
  addDaysKey,
  formatClock,
  instantOfWallTime,
  userTimeZone,
  wallTimeAt,
} from './timezone'
import { normalize } from './util'

const RAIDS_URL = new URL(
  'raids.json',
  typeof document === 'undefined' ? 'http://localhost/' : document.baseURI,
).href

/* ------------------------------------------------------------------ цвета */

/**
 * Цвета меток ников.
 *
 * Набор фиксированный: в общей базе лежит только выбранный цвет, и он
 * должен одинаково читаться в любой палитре приложения. Поэтому это не
 * цвета темы, а личные метки — как метки на карте.
 */
export const RAID_NICK_COLORS = [
  '#f0d264',
  '#7ee0a3',
  '#7cc8ff',
  '#c79cff',
  '#ff9f7a',
  '#ff8fb8',
  '#9fe8df',
  '#d8dee9',
] as const

export const DEFAULT_NICK_COLOR = RAID_NICK_COLORS[0]

/** Цвет ника из базы: принимаем только безопасный hex, иначе золотой. */
export function safeNickColor(value: unknown): string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
    ? value.toLowerCase()
    : DEFAULT_NICK_COLOR
}

/* ------------------------------------------------------------------ данные */

export interface RaidBand {
  key: string
  label: string
  from: number | null
  to: number | null
}

export interface RaidRespawn {
  /** interval — окно после убийства, fixed — известное время, unknown. */
  type: string
  text: string
  hours: number | null
  varianceHours: number | null
}

export interface RaidSkill {
  name: string
  level: string
  description: string
  icon: string | null
  url: string | null
}

export interface RaidDropItem {
  name: string
  grade: string
  icon: string | null
  count: string
  chance: string
  chanceValue: number | null
  effectiveChance: number | null
  url: string | null
}

export interface RaidDropGroup {
  chance: number | null
  id: number | string | null
  items: RaidDropItem[]
}

export interface RaidDrops {
  groups: RaidDropGroup[]
  uniqueCount: number
  top: RaidDropItem[]
}

export interface RaidMapPoint {
  x: number
  y: number
}

export interface RaidMap {
  image: string
  width: number
  height: number
  point: RaidMapPoint | null
}

export interface RaidSources {
  list?: string
  npc?: string
  spawn?: string
}

export interface RaidBoss {
  id: number
  name: string
  nameEn: string
  type: string
  level: number | null
  band?: RaidBand
  section: string
  respawn: RaidRespawn
  stats?: Record<string, number | null>
  skills?: RaidSkill[]
  drops?: RaidDrops
  description: string
  icon: string | null
  image: string | null
  map?: RaidMap | null
  url: string
  spawnUrl: string
  sources?: RaidSources
}

export interface RaidDataSource {
  list: string
  npcPattern?: string
  spawnPattern?: string
  scrapedAt?: string
}

export interface RaidsData {
  generatedAt: string
  version: number
  source: RaidDataSource
  /** Сколько боссов в собранном справочнике. */
  count: number
  /** Сколько всего боссов в списке вики — чтобы видеть, что собрано не всё. */
  total?: number
  bands: RaidBand[]
  bosses: RaidBoss[]
}

interface RaidsState {
  loading: boolean
  data: RaidsData | null
  error: string | null
}

const EMPTY: RaidsState = { loading: true, data: null, error: null }
const IDLE: RaidsState = { loading: false, data: null, error: null }
let cache: RaidsState = EMPTY
let started = false
const subscribers = new Set<() => void>()

async function load() {
  try {
    const res = await fetch(RAIDS_URL, { cache: 'no-cache' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const json = (await res.json()) as Partial<RaidsData>
    const bosses = Array.isArray(json.bosses) ? json.bosses : []
    cache = {
      loading: false,
      data: {
        generatedAt: typeof json.generatedAt === 'string' ? json.generatedAt : '',
        version: Number(json.version) || 1,
        source: json.source ?? { list: 'https://masterwork.wiki/lu4-gamma/posts/post/385-raid-bosses' },
        count: bosses.length,
        total: Number(json.total) || bosses.length,
        bands: Array.isArray(json.bands) ? json.bands : [],
        bosses,
      },
      error: null,
    }
  } catch (error) {
    cache = {
      loading: false,
      data: null,
      error:
        error instanceof Error
          ? `Справочник рейдов не загрузился (${error.message}).`
          : 'Справочник рейдов не загрузился.',
    }
  }
  for (const notify of subscribers) notify()
}

function subscribe(notify: () => void): () => void {
  subscribers.add(notify)
  if (!started) {
    started = true
    void load()
  }
  return () => subscribers.delete(notify)
}

/**
 * Справочник рейдов. Загрузка стартует при первом обращении, когда он нужен.
 *
 * `enabled = false` нужен сводке: лента респавнов без отметок убийств всё
 * равно покажет подсказку, а тянуть ради неё справочник в пару мегабайт
 * незачем. Ленивое включение не сбрасывает общий кэш: если раздел уже был
 * открыт, данные останутся на месте.
 */
export function useRaids(enabled = true): RaidsState {
  const [state, setState] = useState(cache)

  useEffect(() => {
    if (!enabled) return
    setState(cache)
    return subscribe(() => setState(cache))
  }, [enabled])

  return enabled ? state : IDLE
}

/* ------------------------------------------------------------------ статусы */

export type RaidStatusKind =
  | 'epic'
  | 'unknown'
  | 'untracked'
  | 'waiting'
  | 'open'
  | 'overdue'

export interface RaidWindow {
  start: number
  end: number
}

export interface RaidStatus {
  kind: RaidStatusKind
  label: string
  short: string
  window: RaidWindow | null
  kill: number | null
  /** Номер цикла респауна: 1 — первое окно после убийства. */
  cycles: number
}

/**
 * Сколько раз одно окно можно отодвинуть пересчётом.
 *
 * Основное правило — ширина диапазона меньше суток; у боссов без разброса
 * она не растёт вовсе, поэтому пересчитывать можно долго. Большой потолок
 * нужен только для испорченных данных и защиты от случайного зажатия.
 */
export const RAID_RECALC_MAX = 240

/** После суток неопределённости двигать окно уже бессмысленно. */
const RAID_RECALC_RANGE = 24 * 3_600_000

/** Последняя отметка убийства: в базе список может быть не отсортирован. */
export function lastRaidKill(kills: readonly RaidKill[] | undefined): RaidKill | null {
  if (!kills?.length) return null
  let best: RaidKill | null = null
  let max = 0
  for (const kill of kills) {
    const t = Date.parse(kill.ts)
    if (Number.isFinite(t) && t > max) {
      max = t
      best = kill
    }
  }
  return best
}

export interface RaidKillRecord {
  boss: RaidBoss
  /** Время последнего убийства, мс. */
  ts: number
  /** Сама отметка: в ней лежат «наши», дроп и пересчёты. */
  kill: RaidKill
  ours: boolean
  drops: RaidKillDrop[]
}

/** Дроп отметки: новый массив плюс старое одиночное поле. */
export function raidKillDrops(kill: RaidKill | null | undefined): RaidKillDrop[] {
  if (!kill) return []
  if (Array.isArray(kill.drops) && kill.drops.length) return kill.drops
  return kill.drop ? [kill.drop] : []
}

/**
 * Хроника убийств: по одной строке на босса, у которого есть отметка.
 *
 * В карточке уже есть история последних убийств, а здесь нужен общий список:
 * кто убит и когда в последний раз. Поэтому повторные убийства не размножают
 * строку, а двигают босса наверх с более свежей датой.
 */
export function raidKillChronicle(
  bosses: readonly RaidBoss[],
  kills: Readonly<Record<string, readonly RaidKill[] | undefined>>,
): RaidKillRecord[] {
  const rows: RaidKillRecord[] = []
  for (const boss of bosses) {
    const kill = lastRaidKill(kills[String(boss.id)])
    if (!kill) continue
    const ts = Date.parse(kill.ts)
    if (!Number.isFinite(ts)) continue
    rows.push({
      boss,
      ts,
      kill,
      ours: kill.ours === true,
      drops: kill.ours ? raidKillDrops(kill) : [],
    })
  }
  return rows.sort((a, b) => b.ts - a.ts)
}

/**
 * Полная история убийств: каждая отметка отдельной строкой.
 *
 * В обычной хронике босс показывается один раз — по последнему убийству.
 * Для окна «Вся хроника» нужны все записи без схлопывания: счётчики должны
 * показывать реальное число убийств, а не число боссов.
 */
export function raidKillHistory(
  bosses: readonly RaidBoss[],
  kills: Readonly<Record<string, readonly RaidKill[] | undefined>>,
): RaidKillRecord[] {
  const rows: RaidKillRecord[] = []
  for (const boss of bosses) {
    for (const kill of kills[String(boss.id)] ?? []) {
      const ts = Date.parse(kill.ts)
      if (!Number.isFinite(ts)) continue
      rows.push({
        boss,
        ts,
        kill,
        ours: kill.ours === true,
        drops: kill.ours ? raidKillDrops(kill) : [],
      })
    }
  }
  return rows.sort((a, b) => b.ts - a.ts || a.boss.name.localeCompare(b.boss.name, 'ru'))
}

/**
 * Условия отбора истории убийств для окна «Вся хроника».
 *
 * Даты приходят уже миллисекундами: границы дня считает браузер, чтобы
 * «от» и «до» совпадали с тем, что человек видит в календаре, а не с UTC.
 */
export interface RaidHistoryFilters {
  query: string
  from: number | null
  to: number | null
  band: string | null
  onlyEpic: boolean
  dateFrom: number | null
  dateTo: number | null
}

/**
 * Подходит ли запись хроники под фильтры.
 *
 * Поиск по дропу смотрит только на предметы, реально отмеченные в убийстве,
 * а не на справочник босса: иначе запрос находил бы все чужие отметки, где
 * этот предмет лишь может выпасть.
 */
export function raidHistoryMatches(
  record: RaidKillRecord,
  filters: RaidHistoryFilters,
): boolean {
  const { boss, ts, drops } = record
  if (filters.from !== null && (boss.level ?? 0) < filters.from) return false
  if (filters.to !== null && (boss.level ?? 999) > filters.to) return false
  if (filters.band && boss.band?.key !== filters.band) return false
  if (filters.onlyEpic && !isRaidEpic(boss)) return false
  if (filters.dateFrom !== null && ts < filters.dateFrom) return false
  if (filters.dateTo !== null && ts > filters.dateTo) return false

  const query = normalize(filters.query)
  if (!query) return true
  return (
    normalize(boss.name).includes(query) ||
    normalize(boss.nameEn).includes(query) ||
    normalize(boss.type).includes(query) ||
    drops.some((drop) => normalize(drop.name).includes(query))
  )
}

/** Итог по предмету: сколько всего выпало и в скольких убийствах. */
export interface RaidDropTotal {
  name: string
  count: number
  icon: string | null
  grade: string
  kills: number
}

/**
 * Свод дропа по записям хроники.
 *
 * Одинаковые предметы складываются по названию и грейду: в одной отметке
 * он один, но за несколько убийств количество суммируется. Сортировка — от
 * частого к редкому, чтобы верх списка отвечал на вопрос «что падает чаще».
 */
export function raidDropTotals(records: readonly RaidKillRecord[]): RaidDropTotal[] {
  const map = new Map<string, RaidDropTotal>()
  for (const record of records) {
    for (const drop of record.drops) {
      const key = `${drop.name}\u0000${drop.grade}`
      const count = Number.isFinite(drop.count) ? Math.max(0, drop.count) : 0
      const row = map.get(key)
      if (row) {
        row.count += count
        row.kills += 1
        if (!row.icon && drop.icon) row.icon = drop.icon
      } else {
        map.set(key, {
          name: drop.name,
          count,
          icon: drop.icon,
          grade: drop.grade,
          kills: 1,
        })
      }
    }
  }
  return [...map.values()].sort(
    (a, b) =>
      b.count - a.count ||
      b.kills - a.kills ||
      a.name.localeCompare(b.name, 'ru'),
  )
}

/**
 * Окно следующего респауна.
 *
 * Первый цикл — `часы ± разброс`. Каждый пересчёт добавляет ещё один цикл:
 * у босса 4 ± 2 ч второе окно будет 8 ± 4 ч, то есть +4…+12 часов от
 * убийства. Это не сдвиг старого окна, а сумма неопределённостей: босс мог
 * не появиться в первом диапазоне и ждать следующего.
 */
export function raidWindow(
  boss: RaidBoss,
  killTs: number | null,
  cycles = 1,
): RaidWindow | null {
  if (!killTs || boss.respawn?.type !== 'interval') return null
  const hours = Number(boss.respawn.hours)
  if (!Number.isFinite(hours) || hours <= 0) return null
  const cycle = Math.max(1, Math.trunc(cycles) || 1)
  const span = hours * cycle * 3_600_000
  const variance = Math.max(0, Number(boss.respawn.varianceHours) || 0) * cycle * 3_600_000
  return { start: killTs + span - variance, end: killTs + span + variance }
}

/**
 * Задевает ли окно респауна окно прайма.
 *
 * Границы включены: если босс появляется ровно к концу прайма, он ещё
 * успевает в него, а окно, начавшееся в последнюю минуту, считается
 * попавшим. Сравниваются абсолютные моменты, поэтому пояс пользователя на
 * результат не влияет.
 */
export function raidWindowHitsPrime(
  window: RaidWindow | null,
  prime: RaidWindow | null,
): boolean {
  if (!window || !prime) return false
  return window.start <= prime.end && window.end >= prime.start
}

/** Коротко: «4 ч 20 мин», «2 д 3 ч». */
export function raidDuration(ms: number): string {
  const abs = Math.abs(ms)
  const minutes = Math.round(abs / 60_000)
  if (minutes < 1) return 'меньше минуты'
  if (minutes < 60) return `${minutes} мин`
  const hours = Math.floor(minutes / 60)
  const restMinutes = minutes % 60
  if (hours < 24) return `${hours} ч${restMinutes ? ` ${restMinutes} мин` : ''}`
  const days = Math.floor(hours / 24)
  const restHours = hours % 24
  return `${days} д${restHours ? ` ${restHours} ч` : ''}`
}

/**
 * Можно ли отметить убийство.
 *
 * У интервального босса отметка задаёт окно, у фиксированного — только
 * историю: календарное время сервер знает сам, а вики его не публикует.
 * У неизвестного респауна считать нечего.
 */
export function raidCanMark(boss: RaidBoss): boolean {
  return boss.respawn?.type === 'interval' || boss.respawn?.type === 'fixed'
}

/**
 * Состояние босса на момент now.
 *
 * Жёлтое ожидание — данные есть, но диапазон ещё не начался. Зелёное окно —
 * диапазон уже открыт и не закончился. Красная просрочка — окно прошло.
 * Серый — данных нет. У эпиков окна нет: время задаёт расписание сервера.
 */
export function raidStatus(
  boss: RaidBoss,
  killTs: number | null,
  now = Date.now(),
  cycles = 1,
): RaidStatus {
  const cycle = Math.max(1, Math.trunc(cycles) || 1)
  if (boss.respawn?.type === 'fixed') {
    return {
      kind: 'epic',
      label: 'эпический босс',
      short: 'эпик',
      window: null,
      kill: killTs,
      cycles: 1,
    }
  }
  if (boss.respawn?.type !== 'interval' || !boss.respawn.hours) {
    return {
      kind: 'unknown',
      label: 'нет данных',
      short: '?',
      window: null,
      kill: null,
      cycles: 1,
    }
  }
  if (!killTs) {
    return {
      kind: 'untracked',
      label: 'нет данных',
      short: '—',
      window: null,
      kill: null,
      cycles: 1,
    }
  }
  const window = raidWindow(boss, killTs, cycle)
  if (!window) {
    return {
      kind: 'untracked',
      label: 'нет данных',
      short: '—',
      window: null,
      kill: killTs,
      cycles: cycle,
    }
  }
  if (now < window.start) {
    return {
      kind: 'waiting',
      label: 'ожидание',
      short: `через ${raidDuration(window.start - now)}`,
      window,
      kill: killTs,
      cycles: cycle,
    }
  }
  if (now <= window.end) {
    return {
      kind: 'open',
      label: 'окно возрождения',
      short: 'окно',
      window,
      kill: killTs,
      cycles: cycle,
    }
  }
  return {
    kind: 'overdue',
    label: 'просрочено',
    short: `просрочено ${raidDuration(now - window.end)}`,
    window,
    kill: killTs,
    cycles: cycle,
  }
}

/**
 * Можно ли пересчитать просроченное окно.
 *
 * Пока ширина диапазона меньше суток, следующий цикл добавляет ещё немного
 * определённости и помогает не потерять босса. Когда диапазон дорос до суток,
 * двигать его дальше уже нельзя — это будет угадывание.
 */
export function raidCanRecalc(status: RaidStatus): boolean {
  return (
    status.kind === 'overdue' &&
    status.window !== null &&
    status.cycles < RAID_RECALC_MAX &&
    status.window.end - status.window.start < RAID_RECALC_RANGE
  )
}

/** Окно двигали пересчётом: это потенциальный респ, а не точный диапазон. */
export function raidIsPotential(status: RaidStatus): boolean {
  return status.cycles > 1
}

/* ------------------------------------------------------------- таймлайн */

/** Масштаб очереди: ближайшие 4/12/24 часа или весь список. */
export type RaidQueueRange = '4h' | '12h' | '24h' | 'all'

export const RAID_QUEUE_RANGES: readonly {
  key: RaidQueueRange
  label: string
  short: string
  hours: number | null
}[] = [
  { key: '4h', label: '4 часа', short: '4 ч', hours: 4 },
  { key: '12h', label: '12 часов', short: '12 ч', hours: 12 },
  { key: '24h', label: 'Ближайший день', short: '24 ч', hours: 24 },
  { key: 'all', label: 'Всё время', short: 'Все', hours: null },
]

/**
 * Строки очереди в выбранном масштабе.
 *
 * Просроченные остаются в любом масштабе: это не «прошлое», а босс, которого
 * ещё нужно проверить или пересчитать. Окно, начавшееся до конца горизонта,
 * показываем целиком, даже если оно в него не помещается.
 */
export function raidQueueRange<T extends { status: RaidStatus }>(
  rows: readonly T[],
  range: RaidQueueRange,
  now = Date.now(),
): T[] {
  const meta = RAID_QUEUE_RANGES.find((item) => item.key === range)
  if (!meta?.hours) return [...rows]
  const end = now + meta.hours * 3_600_000
  return rows.filter(({ status }) => {
    if (status.kind === 'overdue') return true
    return status.window !== null && status.window.start <= end
  })
}

/**
 * Порядок очереди: сверху то, что уже случилось, снизу — будущее.
 *
 * Просроченные и открытые окна не должны теряться среди будущих: это либо
 * проверка босса, либо текущая возможность. Внутри каждой группы сортируем
 * по началу окна, поэтому «чем позже респ, тем ниже».
 */
export function raidQueueOrder<T extends { status: RaidStatus }>(rows: readonly T[]): T[] {
  const group = (status: RaidStatus) =>
    status.kind === 'overdue' ? 0 : status.kind === 'open' ? 1 : 2
  return [...rows].sort((a, b) => {
    const groupA = group(a.status)
    const groupB = group(b.status)
    if (groupA !== groupB) return groupA - groupB
    const windowA = a.status.window
    const windowB = b.status.window
    if (!windowA && !windowB) return 0
    if (!windowA) return 1
    if (!windowB) return -1
    return windowA.start - windowB.start || windowA.end - windowB.end
  })
}

/** Длина шкалы: фиксированная для масштаба, для «всё» — по дальнему окну. */
export function raidTimelineSpan(
  range: RaidQueueRange,
  rows: readonly { status: RaidStatus }[],
  now = Date.now(),
): number {
  const meta = RAID_QUEUE_RANGES.find((item) => item.key === range)
  if (meta?.hours) return meta.hours * 3_600_000
  let end = now + 24 * 3_600_000
  for (const row of rows) {
    if (row.status.window && row.status.window.end > end) end = row.status.window.end
  }
  return Math.max(3_600_000, end - now)
}

const TIMELINE_STEPS = [
  15 * 60_000,
  30 * 60_000,
  3_600_000,
  2 * 3_600_000,
  3 * 3_600_000,
  4 * 3_600_000,
  6 * 3_600_000,
  12 * 3_600_000,
  24 * 3_600_000,
  2 * 24 * 3_600_000,
  3 * 24 * 3_600_000,
  7 * 24 * 3_600_000,
  14 * 24 * 3_600_000,
  30 * 24 * 3_600_000,
]

/** Шаг делений: 4–5 отметок на шкалу, от часов до дней. */
export function raidTimelineStep(span: number): number {
  const ideal = Math.max(1, span) / 4
  return TIMELINE_STEPS.find((step) => step >= ideal) ?? TIMELINE_STEPS[TIMELINE_STEPS.length - 1]
}

export interface RaidTimelineTick {
  at: number
  /** Дата отметки: «3 дек». В подписи она стоит над временем. */
  day: string
  /** Время отметки по поясу пользователя или «сейчас» у левого края. */
  time: string
  /** Левый край шкалы: подпись «сейчас». */
  now: boolean
}

/**
 * Деления шкалы по круглым часам.
 *
 * Первая отметка — «сейчас», дальше ближайший ровный час или день. Иначе при
 * открытии в 18:37 шкала была бы из 18:37, 19:37 и 20:37, и по ней нельзя
 * было бы быстро понять время.
 */
export function raidTimelineTicks(start: number, span: number): RaidTimelineTick[] {
  const safeSpan = Math.max(60_000, span)
  const step = raidTimelineStep(safeSpan)
  const zone = userTimeZone()
  const startWall = wallTimeAt(start, zone)
  const stepMinutes = Math.max(1, Math.round(step / 60_000))
  let minutes = Math.ceil((startWall.minutes + 1) / stepMinutes) * stepMinutes
  let key = startWall.key
  while (minutes >= 1440) {
    minutes -= 1440
    key = addDaysKey(key, 1)
  }

  const ticks: RaidTimelineTick[] = [
    { at: start, day: raidDay(start), time: 'сейчас', now: true },
  ]
  const end = start + safeSpan
  const minGap = safeSpan * 0.1
  let at = instantOfWallTime({ key, minutes }, zone)
  let guard = 0
  while (at <= start && guard++ < 200) at += step

  for (; at <= end + 1 && ticks.length < 9; at += step) {
    /*
     * Подпись «сейчас» занимает левый край. Деление, которое попадает
     * почти вплотную к нему (например, ближайшая полночь), сдвигаем на
     * следующий шаг: иначе две подписи наезжают друг на друга.
     */
    if (at - start < minGap) continue
    const wall = wallTimeAt(at, zone)
    ticks.push({
      at,
      day: raidDay(at),
      time: formatClock(wall.minutes),
      now: false,
    })
  }
  return ticks
}

/* --------------------------------------------------------------- эпики */

/** Сопоставление боссов справочника с событиями расписания. */
const EPIC_EVENT_IDS: Readonly<Record<number, GameEvent['id']>> = {
  29001: 'ant-queen',
  29006: 'core',
  29014: 'orfen',
}

/** Фиксированный респаун в справочнике — это эпический босс. */
export function isRaidEpic(boss: RaidBoss): boolean {
  return boss.respawn?.type === 'fixed'
}

/** Событие расписания, если у босса оно есть. */
export function raidEpicEvent(boss: RaidBoss): GameEvent | null {
  const id = EPIC_EVENT_IDS[boss.id]
  if (!id) return null
  return GAME_EVENTS.find((event) => event.id === id) ?? null
}

export interface RaidEpicRespawn {
  /** Респаун выпадает на текущий день пользователя. */
  today: boolean
  /** Момент респауна: по нему считается пульсация и подпись в ростре. */
  at: number
  /** «сегодня, 22:00», «через 6 дн, 22:00». */
  label: string
}

/** Пульс эпика начинается за час до респа и гаснет через час после. */
export const RAID_EPIC_PULSE = 60 * 60_000

/**
 * Ближайший респаун эпика по расписанию.
 *
 * События заданы по Москве, но день и время показываем в поясе пользователя:
 * у восточных поясов вечерний респаун может попасть на следующие сутки.
 */
export function raidEpicNext(boss: RaidBoss, now = Date.now()): RaidEpicRespawn | null {
  const event = raidEpicEvent(boss)
  if (!event) return null
  const zone = userTimeZone()
  const today = wallTimeAt(now, zone).key
  for (let offset = 0; offset <= event.everyDays; offset++) {
    const key = addDaysKey(today, offset)
    const wall = eventAt(event, key, zone)
    if (!wall) continue
    // Час после респа ещё считается окном: в это время маркер пульсирует,
    // и подпись должна показывать сегодняшнее событие, а не следующий круг.
    const at = instantOfWallTime(wall, zone)
    if (at + RAID_EPIC_PULSE < now) continue
    const prefix = offset === 0 ? 'сегодня' : offset === 1 ? 'завтра' : `через ${offset} дн`
    return { today: offset === 0, at, label: `${prefix}, ${formatClock(wall.minutes)}` }
  }
  return null
}

/**
 * Фаза эпика на карте.
 *
 * `today` — сегодня по расписанию есть респ, но до пульса ещё далеко.
 * `pulse` — час до и час после респа: корона зовёт на бой.
 * `off` — сегодня респа нет или он уже прошёл больше часа назад: маркер
 * серый и без ореола, чтобы не обещать событие, которого не будет.
 */
export type RaidEpicPhase = 'off' | 'today' | 'pulse'

export function raidEpicPhase(boss: RaidBoss, now = Date.now()): RaidEpicPhase {
  const event = raidEpicEvent(boss)
  if (!event) return 'off'
  const zone = userTimeZone()
  const wall = eventAt(event, wallTimeAt(now, zone).key, zone)
  if (!wall) return 'off'
  const at = instantOfWallTime(wall, zone)
  if (now > at + RAID_EPIC_PULSE) return 'off'
  if (now >= at - RAID_EPIC_PULSE) return 'pulse'
  return 'today'
}

/* -------------------------------------------------------------- форматирование */

const МЕСЯЦЫ = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
const pad = (value: number): string => String(value).padStart(2, '0')

/** «15:42» в поясе пользователя — так же, как время в расписании. */
export function raidClock(ts: number): string {
  const { minutes } = wallTimeAt(ts, userTimeZone())
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`
}

/** «1 дек». */
export function raidDay(ts: number): string {
  const { key } = wallTimeAt(ts, userTimeZone())
  const [, month, day] = key.split('-').map(Number)
  return `${day} ${МЕСЯЦЫ[(month ?? 1) - 1] ?? ''}`
}

/** «1 дек, 15:42». */
export function raidDateTime(ts: number): string {
  return `${raidDay(ts)}, ${raidClock(ts)}`
}

/** Значение для input[type=datetime-local] в поясе пользователя. */
export function raidInputValue(ts: number): string {
  const { key, minutes } = wallTimeAt(ts, userTimeZone())
  return `${key}T${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`
}

/**
 * Момент из значения datetime-local.
 *
 * Поле не знает про пояс, поэтому разбираем его как стенные часы
 * пользователя, а не как локальное время браузера. Проверка обратным
 * переводом отсекает несуществующее время перехода на летнее время и даты
 * вроде 30 февраля, которые Date молча переносит.
 */
export function raidInputInstant(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value)
  if (!match) return null
  const [, year, month, day, hour, minute] = match.map(Number)
  if (
    !Number.isFinite(year) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59
  ) {
    return null
  }
  const key = `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`
  const minutes = hour * 60 + minute
  const zone = userTimeZone()
  const instant = instantOfWallTime({ key, minutes }, zone)
  const back = wallTimeAt(instant, zone)
  return back.key === key && back.minutes === minutes ? instant : null
}

/**
 * Начало календарного дня в поясе пользователя.
 *
 * `input[type=date]` отдаёт дату без времени, и полночь нужно считать тем же
 * поясом, каким показываются отметки. Системные часы браузера могут не
 * совпасть с `userTimeZone()`, если пояс недоступен: тогда приложение
 * показывает Москву, а `new Date(year, month, day)` взял бы чужую полночь.
 * У несуществующей даты возвращается null — фильтр не должен молча сдвигать
 * границу на соседний день.
 */
export function raidDayStart(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const zone = userTimeZone()
  const instant = instantOfWallTime({ key: value, minutes: 0 }, zone)
  return wallTimeAt(instant, zone).key === value ? instant : null
}

/** Последняя миллисекунда календарного дня: обе крайние даты входят. */
export function raidDayEnd(value: string): number | null {
  if (raidDayStart(value) === null) return null
  const zone = userTimeZone()
  const next = addDaysKey(value, 1)
  const instant = instantOfWallTime({ key: next, minutes: 0 }, zone)
  return Number.isFinite(instant) ? instant - 1 : null
}

function sameRaidDay(window: RaidWindow): boolean {
  return (
    wallTimeAt(window.start, userTimeZone()).key === wallTimeAt(window.end, userTimeZone()).key
  )
}

/**
 * День окна, если оно помещается в сутки.
 *
 * У окна через полночь даты уже стоят в самом интервале, и подписывать его
 * ещё раз начальным днём значило бы показать «1 дек … — 2 дек … 1 дек».
 */
export function raidWindowDay(window: RaidWindow | null): string {
  return window && sameRaidDay(window) ? raidDay(window.start) : ''
}

export function raidWindowLabel(window: RaidWindow | null): string {
  if (!window) return '—'
  if (sameRaidDay(window)) return `${raidClock(window.start)}–${raidClock(window.end)}`
  return `${raidDateTime(window.start)} — ${raidDateTime(window.end)}`
}

/* ------------------------------------------------------------------- фильтры */

/** Какие боссы показывать по наличию палилки. */
export type RaidPalkaFilter = 'all' | 'with' | 'without'

export interface RaidFilters {
  from: number | null
  to: number | null
  band: string | null
  query: string
  onlyTracked: boolean
  palka: RaidPalkaFilter
}

/** Предметы из дропа всех боссов — для поиска. */
export function flatRaidDrops(boss: RaidBoss): RaidDropItem[] {
  const out: RaidDropItem[] = []
  for (const group of boss.drops?.groups ?? []) {
    for (const item of group.items ?? []) out.push(item)
  }
  return out
}

export function raidMatches(
  boss: RaidBoss,
  filters: RaidFilters,
  hasKill: boolean,
  hasPalka = false,
): boolean {
  if (filters.from !== null && (boss.level ?? 0) < filters.from) return false
  if (filters.to !== null && (boss.level ?? 999) > filters.to) return false
  if (filters.band && boss.band?.key !== filters.band) return false
  if (filters.onlyTracked && !(hasKill && boss.respawn?.type === 'interval')) return false
  if (filters.palka === 'with' && !hasPalka) return false
  if (filters.palka === 'without' && hasPalka) return false
  const query = normalize(filters.query)
  if (query) {
    const hit =
      normalize(boss.name).includes(query) ||
      normalize(boss.nameEn).includes(query) ||
      normalize(boss.type).includes(query) ||
      flatRaidDrops(boss).some((item) => normalize(item.name).includes(query))
    if (!hit) return false
  }
  return true
}

/* --------------------------------------------------------------------- карта */

export interface RaidMarker {
  boss: RaidBoss
  x: number
  y: number
  offset: boolean
}

/**
 * Точки на карте с разведением совпадений.
 *
 * У нескольких боссов одна и та же точка (общий лагерь или пещера). Если
 * рисовать их стопкой, до нижних не добраться; поэтому совпавшие точки
 * расходятся маленьким кругом вокруг исходной.
 */
export function raidMarkerLayout(bosses: readonly RaidBoss[]): RaidMarker[] {
  const groups = new Map<string, RaidBoss[]>()
  for (const boss of bosses) {
    const point = boss.map?.point
    if (!point) continue
    const key = `${Math.round(point.x / 0.9)}:${Math.round(point.y / 0.9)}`
    const list = groups.get(key) ?? []
    list.push(boss)
    groups.set(key, list)
  }

  const out: RaidMarker[] = []
  for (const list of groups.values()) {
    if (list.length === 1) {
      const boss = list[0]
      const point = boss.map!.point!
      out.push({ boss, x: point.x, y: point.y, offset: false })
      continue
    }
    list.forEach((boss, index) => {
      const point = boss.map!.point!
      const angle = (Math.PI * 2 * index) / list.length - Math.PI / 2
      const radius = 0.55 + Math.min(1.1, list.length * 0.08)
      out.push({
        boss,
        x: Math.max(0.4, Math.min(99.6, point.x + Math.cos(angle) * radius)),
        y: Math.max(0.4, Math.min(99.6, point.y + Math.sin(angle) * radius)),
        offset: true,
      })
    })
  }
  return out
}
