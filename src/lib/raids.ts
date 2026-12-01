/**
 * Справочник рейдовых боссов Lu4: Gamma.
 *
 * Данные лежат статическим файлом `public/raids.json`: их собирает скрипт с
 * masterwork.wiki, а приложение только читает. Отметки убийств и аккаунты —
 * наоборот, живут в общей базе пати, поэтому здесь их нет.
 */
import { useEffect, useState } from 'react'
import { instantOfWallTime, userTimeZone, wallTimeAt } from './timezone'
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

/** Справочник рейдов. Загрузка стартует при первом открытии раздела. */
export function useRaids(): RaidsState {
  const [state, setState] = useState(cache)

  useEffect(() => {
    setState(cache)
    return subscribe(() => setState(cache))
  }, [])

  return state
}

/* ------------------------------------------------------------------ статусы */

export type RaidStatusKind =
  | 'fixed'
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
}

/** Последняя отметка убийства: в базе список может быть не отсортирован. */
export function lastRaidKill(kills: readonly string[] | undefined): number | null {
  if (!kills?.length) return null
  let max = 0
  for (const iso of kills) {
    const t = Date.parse(iso)
    if (Number.isFinite(t) && t > max) max = t
  }
  return max || null
}

export interface RaidKillRecord {
  boss: RaidBoss
  /** Время последнего убийства, мс. */
  ts: number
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
  kills: Readonly<Record<string, readonly string[] | undefined>>,
): RaidKillRecord[] {
  const rows: RaidKillRecord[] = []
  for (const boss of bosses) {
    const ts = lastRaidKill(kills[String(boss.id)])
    if (ts !== null) rows.push({ boss, ts })
  }
  return rows.sort((a, b) => b.ts - a.ts)
}

/**
 * Окно следующего респауна.
 *
 * У интервального босса оно начинается за `varianceHours` до среднего и
 * заканчивается через столько же после. Без разброса начало и конец
 * совпадают — это не ошибка, а точное время.
 */
export function raidWindow(boss: RaidBoss, killTs: number | null): RaidWindow | null {
  if (!killTs || boss.respawn?.type !== 'interval') return null
  const hours = Number(boss.respawn.hours)
  if (!Number.isFinite(hours) || hours <= 0) return null
  const span = hours * 3_600_000
  const variance = Math.max(0, Number(boss.respawn.varianceHours) || 0) * 3_600_000
  return { start: killTs + span - variance, end: killTs + span + variance }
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
 * У fixed окна нет: время задаёт сервер, а не отметка. Но саму отметку
 * сохраняем и показываем в истории, чтобы фиксированного босса тоже можно
 * было отметить. У unknown нечего считать.
 */
export function raidStatus(boss: RaidBoss, killTs: number | null, now = Date.now()): RaidStatus {
  if (boss.respawn?.type === 'fixed') {
    return { kind: 'fixed', label: 'фиксированный респаун', short: 'фикс', window: null, kill: killTs }
  }
  if (boss.respawn?.type !== 'interval' || !boss.respawn.hours) {
    return {
      kind: 'unknown',
      label: boss.respawn?.text || 'респаун неизвестен',
      short: '?',
      window: null,
      kill: null,
    }
  }
  if (!killTs) {
    return { kind: 'untracked', label: 'без отметки', short: '—', window: null, kill: null }
  }
  const window = raidWindow(boss, killTs)
  if (!window) {
    return { kind: 'untracked', label: 'без отметки', short: '—', window: null, kill: killTs }
  }
  if (now < window.start) {
    return {
      kind: 'waiting',
      label: `через ${raidDuration(window.start - now)}`,
      short: raidDuration(window.start - now),
      window,
      kill: killTs,
    }
  }
  if (now <= window.end) {
    return {
      kind: 'open',
      label: `окно открыто ${raidDuration(now - window.start)}`,
      short: 'окно',
      window,
      kill: killTs,
    }
  }
  return {
    kind: 'overdue',
    label: `просрочено ${raidDuration(now - window.end)}`,
    short: 'просрочено',
    window,
    kill: killTs,
  }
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
