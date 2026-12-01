/**
 * Справочник рейдовых боссов Lu4: Gamma.
 *
 * Данные лежат статическим файлом `public/raids.json`: их собирает скрипт с
 * masterwork.wiki, а приложение только читает. Отметки убийств и аккаунты —
 * наоборот, живут в общей базе пати, поэтому здесь их нет.
 */
import { useEffect, useState } from 'react'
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

/** «15:42» в поясе браузера. */
export function raidClock(ts: number): string {
  const d = new Date(ts)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** «1 дек». */
export function raidDay(ts: number): string {
  const d = new Date(ts)
  return `${d.getDate()} ${МЕСЯЦЫ[d.getMonth()] ?? ''}`
}

/** «1 дек, 15:42». */
export function raidDateTime(ts: number): string {
  return `${raidDay(ts)}, ${raidClock(ts)}`
}

/** Значение для input[type=datetime-local] в местном поясе. */
export function raidInputValue(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function sameRaidDay(window: RaidWindow): boolean {
  const start = new Date(window.start)
  const end = new Date(window.end)
  return (
    start.getFullYear() === end.getFullYear() &&
    start.getMonth() === end.getMonth() &&
    start.getDate() === end.getDate()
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

export interface RaidFilters {
  from: number | null
  to: number | null
  band: string | null
  query: string
  onlyTracked: boolean
}

/** Предметы из дропа всех боссов — для поиска и подсказки. */
export interface RaidItemRef {
  name: string
  count: number
}

export function flatRaidDrops(boss: RaidBoss): RaidDropItem[] {
  const out: RaidDropItem[] = []
  for (const group of boss.drops?.groups ?? []) {
    for (const item of group.items ?? []) out.push(item)
  }
  return out
}

export function raidItemIndex(bosses: readonly RaidBoss[]): RaidItemRef[] {
  const counts = new Map<string, number>()
  for (const boss of bosses) {
    const seen = new Set<string>()
    for (const item of flatRaidDrops(boss)) {
      if (seen.has(item.name)) continue
      seen.add(item.name)
      counts.set(item.name, (counts.get(item.name) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'en'))
}

export function raidMatches(
  boss: RaidBoss,
  filters: RaidFilters,
  hasKill: boolean,
): boolean {
  if (filters.from !== null && (boss.level ?? 0) < filters.from) return false
  if (filters.to !== null && (boss.level ?? 999) > filters.to) return false
  if (filters.band && boss.band?.key !== filters.band) return false
  if (filters.onlyTracked && !(hasKill && boss.respawn?.type === 'interval')) return false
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
