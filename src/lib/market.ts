/*
 * Рынок: данные, цены и история.
 *
 * Справочник рынка — статический public/market.json: он собран из каталога
 * предметов и дроп-базы и не меняется, пока не пересобран. Цены и избранное
 * пока живут в localStorage, как в макете: раздел помечен WIP, и серверное
 * хранилище появится отдельным шагом.
 */

import { useCallback, useEffect, useState } from 'react'

const DAY = 86_400_000
const PRICE_KEY = 'lu4.market.prices.v2'
const FAV_KEY = 'lu4.market.favorites.v1'
const MARKET_URL = `${import.meta.env.BASE_URL}market.json`

export interface MarketRecipeLink {
  id: number | null
  name: string
  grade: string | null
  icon: string | null
  url: string | null
  amount: number | null
}

/** Рецепт крафта: что нужно, что получается и сколько стоит по MP. */
export interface MarketRecipe {
  level: number | null
  mp: number | null
  successRate: number | null
  ingredients: MarketRecipeLink[]
  result: MarketRecipeLink | null
}

export interface MarketItem {
  id: number
  name: string
  grade: string
  icon: string
  url?: string
  top: string
  group: string
  sub: string | null
  set: string | null
  type: string
  kind: string
  isRare: boolean
  isEpic: boolean
  target: string | null
  targetId: number | null
  weaponClass: string | null
  slot: string | null
  setTypes: string[]
  typeText: string
  amount: number | null
  source: string
  catalog: boolean
  note: string | null
  /** Первый (обычно 100%) рецепт предмета, если он крафтится. */
  recipe?: MarketRecipe | null
  /** Второй вариант рецепта: 70% или альтернативный набор. */
  recipeVariants?: MarketRecipe[] | null
  /** Бонус конкретного редкого варианта: H/L/M, щита или бижутерии. */
  rareEffect?: { name?: string; description?: string } | null
}

export interface MarketSet {
  id: string
  name: string
  top: string
  group: string
  grade: string
  types: string[]
  pieces: number[]
  basePieces: number[]
  bonuses: string[]
  totals: string[]
  /** Дополнительные бонусы редких частей: H/L/M и щит. */
  rareBonuses?: { label: string; bonuses: string[] }[] | null
  /** Бонусы щита комплекта, если он входит в сет. */
  shieldPiece?: number | null
  shieldBonuses?: string[] | null
  /** Бонусы заточки комплекта: +3…+10. */
  setEnchant?: { mod: number; bonuses: string[] }[] | null
  isEpic: boolean
  itemCount: number
  baseCount: number
  rareCount: number
  recipeCount: number
  partCount: number
}

export interface MarketExcluded {
  id: number
  name: string
  category: string
  grade: string
  reason: string
}

export interface MarketData {
  generatedAt: string
  source: string
  counts: {
    total: number
    displayed: number
    excluded: number
    fallback: number
    [key: string]: number
  }
  groupCounts: Record<string, number>
  sets: MarketSet[]
  items: MarketItem[]
  excluded: MarketExcluded[]
  fallback: unknown[]
}

export interface PriceEntry {
  id: string
  price: number
  at: number
}

export type PriceMap = Record<string, PriceEntry[]>

export type FreshKey = 'fresh' | 'stale' | 'archive' | 'none'

export interface MarketStale {
  /** 0–4 — возрастная ступень, 'none' — цены нет. */
  level: number | 'none'
  group: FreshKey
  days: number | null
  entry: PriceEntry | null
}

export const FRESH_GROUPS: { key: FreshKey; label: string; short: string; color: string }[] = [
  { key: 'fresh', label: 'Свежие', short: 'моложе 7 дней', color: 'var(--ok)' },
  { key: 'stale', label: 'Устаревшие', short: '7–29 дней', color: 'var(--warn)' },
  { key: 'archive', label: 'Архив', short: '30 дней и больше', color: 'var(--err)' },
  { key: 'none', label: 'Без цены', short: 'цена не задана', color: '#59657c' },
]

export const GRADE_ORDER = ['EPIC', 'A', 'B', 'C', 'D', 'NG'] as const

export const TOP_NAMES: Record<string, string> = {
  equipment: 'Экипировка',
  consumable: 'Расходники',
  skills: 'Умения',
}

export const TOP_ICONS: Record<string, string> = {
  equipment: '⚔',
  consumable: '⚗',
  skills: '✦',
}

export const GROUP_ORDER: Record<string, string[]> = {
  equipment: ['Оружие', 'Броня', 'Бижутерия'],
  consumable: [
    'Ресурсы',
    'Соски',
    'Банки',
    'Заточки',
    'Свитки',
    'Краски',
    'Ключи',
    'Life Stone',
    'Кристаллы',
    'Soul Crystal',
    'Алхимия',
    'Стрелы',
    'Рецепты',
  ],
  skills: ['Баф слот', 'Книги', 'Амулеты', 'Чертежи'],
}

/**
 * Подкатегории, которые показываем в дереве и списке категорий.
 *
 * У ресурсов это уровни крафта: 0 — сырьё, которое не крафтится, 1 — делается
 * из ресурсов 0 уровня, 2 — из ресурсов 1 уровня и так далее. Уровни считает
 * scripts/group-market-resources.mjs по рецептам, а не человек по памяти.
 */
export const SUB_ORDERS: Record<string, string[]> = {
  'consumable/Ресурсы': ['Уровень 0', 'Уровень 1', 'Уровень 2', 'Уровень 3', 'Уровень 4'],
}

export const KIND_TABS = [
  { key: 'base', label: 'Готовое' },
  { key: 'rare', label: 'Рарное' },
  { key: 'recipe', label: 'Рецепты' },
  { key: 'part', label: 'Детали' },
] as const

export const SLOT_LABEL: Record<string, string> = {
  head: 'шлем',
  chest: 'корпус',
  legs: 'ноги',
  gloves: 'перчатки',
  feet: 'сапоги',
  l_hand: 'щит',
  r_hand: 'оружие',
  l_ear: 'серьга',
  neck: 'шея',
  l_ring: 'кольцо',
}

const KIND_LABEL: Record<string, string> = {
  rare: 'рар',
  recipe: 'рецепт',
  'recipe-other': 'рецепт',
  part: 'деталь',
  material: 'материал',
}

const ARMOR_TYPE_LABEL: Record<string, string> = {
  heavy: 'тяжёлый',
  light: 'лёгкий',
  magic: 'магический',
}

const SOURCE_LABEL: Record<string, string> = {
  catalog: 'Каталог',
  loot: 'Дроп-база',
  rare: 'Rare-дроп',
  ingredient: 'Деталь рецепта',
  sealed: 'Sealed-деталь',
  embedded: 'Ссылка из рецепта',
  material: 'Материал',
}

const priceFormat = new Intl.NumberFormat('ru-RU')

/** Верхняя граница цены: 12 разрядов, дальше поле только ломало бы вёрстку. */
export const MAX_PRICE = 999_999_999_999

let marketCache: MarketData | null = null
let marketPromise: Promise<MarketData> | null = null

/** Загружает справочник рынка один раз на всё приложение. */
export function loadMarketData(): Promise<MarketData> {
  if (marketCache) return Promise.resolve(marketCache)
  if (!marketPromise) {
    marketPromise = fetch(MARKET_URL, { cache: 'no-cache' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json() as Promise<MarketData>
      })
      .then((data) => {
        marketCache = data
        return data
      })
      .catch((error) => {
        marketPromise = null
        throw error
      })
  }
  return marketPromise
}

// ------------------------------------------------------------------ формат

export const formatPrice = (value: number | null | undefined): string =>
  value == null || !Number.isFinite(Number(value)) ? '—' : priceFormat.format(Math.round(Number(value)))

/** Точная запись для поля ввода: те же разряды, что и в истории цен. */
export const formatPriceField = (value: number | null | undefined): string =>
  value == null || !Number.isFinite(Number(value)) ? '' : priceFormat.format(Math.round(Number(value)))

/**
 * Маска поля цены: оставляет цифры и расставляет разряды пробелами.
 * Сокращения вида «1.25kk» по-прежнему понимаются и сразу раскрываются
 * в точную запись — так проще вставлять цену из старых заметок.
 */
export const maskPrice = (raw: string | number | null | undefined): string => {
  if (raw == null) return ''
  const text = String(raw).trim()
  if (!text) return ''
  if (/[a-zа-яё]/i.test(text)) {
    const parsed = parsePrice(text)
    return parsed == null ? '' : priceFormat.format(parsed)
  }
  const digits = text.replace(/\D+/g, '')
  if (!digits) return ''
  return priceFormat.format(Math.min(Number(digits), MAX_PRICE))
}

/** «1 250 000», «1.25kk», «1,2 млн» → число Adena от 1 до MAX_PRICE. */
export function parsePrice(raw: string | number | null | undefined): number | null {
  if (raw == null) return null
  if (typeof raw === 'number') {
    const value = Math.round(raw)
    return Number.isFinite(raw) && value >= 1 ? Math.min(MAX_PRICE, value) : null
  }
  let text = String(raw).trim().toLowerCase().replace(/\s+/g, '').replace(',', '.')
  if (!text) return null
  const suffix = text.match(/(kk|k|m|b|млн|млрд|тыс)\.?$/)
  let mult = 1
  if (suffix) {
    text = text.slice(0, -suffix[0].length)
    const s = suffix[1]
    if (s === 'kk' || s === 'm' || s === 'млн') mult = 1e6
    else if (s === 'b' || s === 'млрд') mult = 1e9
    else mult = 1e3
  }
  const value = Number(text)
  if (!Number.isFinite(value) || value <= 0) return null
  const result = Math.round(value * mult)
  if (!Number.isFinite(result) || result < 1) return null
  return Math.min(MAX_PRICE, result)
}

export function formatAge(days: number | null | undefined): string {
  if (days == null) return 'нет цены'
  const d = Math.max(0, Math.floor(days))
  if (d === 0) return 'сегодня'
  if (d === 1) return '1 день'
  if (d < 5) return `${d} дня`
  if (d < 21) return `${d} дней`
  if (d % 10 === 1) return `${d} день`
  if (d % 10 >= 2 && d % 10 <= 4) return `${d} дня`
  return `${d} дней`
}

export function formatDate(at: number | null | undefined): string {
  if (!at) return '—'
  return new Date(at)
    .toLocaleDateString('ru-RU', { day: '2-digit', month: 'short', year: '2-digit' })
    .replace(/\s*г\.$/, '')
}

export function formatDateTime(at: number | null | undefined): string {
  if (!at) return '—'
  return new Date(at).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

// ------------------------------------------------------------------ грейды

export type MarketGrade = 'EPIC' | 'A' | 'B' | 'C' | 'D' | 'NG'

export const itemGrade = (item: MarketItem): MarketGrade =>
  item.isEpic ? 'EPIC' : ((item.grade || 'NG') as MarketGrade)

export const setGrade = (set: MarketSet): MarketGrade =>
  set.isEpic ? 'EPIC' : ((set.grade || 'NG') as MarketGrade)

export const gradeLabel = (grade: string): string =>
  grade === 'NG' ? 'No-grade' : grade === 'EPIC' ? 'Epic' : `${grade}-grade`

export const gradeClass = (grade: string): string => String(grade || 'NG').toLowerCase()

// ------------------------------------------------------------- подписи

export function displayName(item: MarketItem): string {
  const parts = String(item.name || '').split('*')
  if (parts.length < 2) return item.name
  return parts[0] === parts[1] ? `${parts[0]} (парное)` : parts.join(' + ')
}

export function assetUrl(icon: string | null | undefined): string {
  const value = String(icon || '')
  if (!value) return ''
  if (/^(https?:)?\/\//.test(value) || value.startsWith('/')) return value
  return `${import.meta.env.BASE_URL}${value}`
}

export function iconUrl(item: MarketItem): string {
  return assetUrl(item.icon)
}

export function meta(item: MarketItem): string {
  const bits = [item.group]
  if (item.sub && item.sub !== item.group && item.sub !== item.grade) bits.push(item.sub)
  if (item.top === 'equipment') bits.push(itemGrade(item))
  if (item.top === 'equipment' && KIND_LABEL[item.kind]) bits.push(KIND_LABEL[item.kind])
  // У шлемов H/L/M-варианты называются одинаково — тип брони их различает.
  if (item.slot === 'head' && item.kind === 'rare' && item.setTypes?.length === 1) {
    const type = ARMOR_TYPE_LABEL[item.setTypes[0]]
    if (type) bits.push(type)
  }
  if (item.set) bits.push(item.set)
  return bits.filter(Boolean).join(' · ')
}

export function setItemMeta(item: MarketItem): string {
  const bits: string[] = []
  if (item.slot && SLOT_LABEL[item.slot]) bits.push(SLOT_LABEL[item.slot])
  if (KIND_LABEL[item.kind]) bits.push(KIND_LABEL[item.kind])
  return bits.filter(Boolean).join(' · ') || item.typeText || ''
}

function typeHint(item: MarketItem): string {
  const type = item.typeText
  if (!type || type === item.group || type === item.sub) return ''
  if (item.group && item.group.startsWith(type)) return ''
  if (item.sub && item.sub.startsWith(type)) return ''
  return type
}

export function detailMeta(item: MarketItem): string {
  const bits: string[] = []
  if (item.group) bits.push(item.group)
  if (item.top === 'equipment') {
    const slot = SLOT_LABEL[item.slot ?? '']
    if (slot && slot !== item.group) bits.push(slot)
  } else {
    if (item.sub && item.sub !== item.group && item.sub !== item.grade) bits.push(item.sub)
    const type = typeHint(item)
    if (type) bits.push(type)
  }
  if (item.amount) bits.push(`${item.amount} шт.`)
  return bits.filter(Boolean).join(' · ')
}

export function tileMeta(item: MarketItem): string {
  if (item.top === 'equipment') {
    const bits: string[] = []
    if (item.slot && SLOT_LABEL[item.slot]) bits.push(SLOT_LABEL[item.slot])
    else if (item.typeText) bits.push(item.typeText)
    if (item.kind === 'rare') bits.push('рар')
    else if (item.kind === 'recipe' || item.kind === 'recipe-other') bits.push('рецепт')
    else if (item.kind === 'part') bits.push('деталь')
    bits.push(itemGrade(item))
    return bits.filter(Boolean).join(' · ')
  }
  const bits = [item.group]
  if (item.sub && item.sub !== item.group && item.sub !== item.grade) bits.push(item.sub)
  const type = typeHint(item)
  if (type) bits.push(type)
  return bits.filter(Boolean).join(' · ') || `#${item.id}`
}

export const sourceLabel = (item: MarketItem): string => SOURCE_LABEL[item.source] ?? 'База рынка'

// ------------------------------------------------------------- свежесть

export const freshGroup = (level: number | 'none'): FreshKey =>
  level === 'none' ? 'none' : level === 0 ? 'fresh' : level >= 4 ? 'archive' : 'stale'

export function freshnessCounts(
  items: MarketItem[],
  historyOf: (id: number) => PriceEntry[],
  now = Date.now(),
): Record<FreshKey, number> {
  const counts: Record<FreshKey, number> = { fresh: 0, stale: 0, archive: 0, none: 0 }
  for (const item of items) {
    counts[freshGroup(staleOf(item.id, historyOf, now).level)] += 1
  }
  return counts
}

export function staleOf(
  id: number,
  historyOf: (id: number) => PriceEntry[],
  now = Date.now(),
): MarketStale {
  const entries = historyOf(id)
  if (!entries.length) return { level: 'none', group: 'none', days: null, entry: null }
  const entry = entries[entries.length - 1]
  const days = Math.max(0, (now - entry.at) / DAY)
  let level = 0
  if (days >= 7) level = 1
  if (days >= 14) level = 2
  if (days >= 21) level = 3
  if (days >= 30) level = 4
  return { level, group: freshGroup(level), days, entry }
}

export interface MarketStats {
  total: number
  priced: number
  none: number
  stale: number
  fresh: number
  value: number
  levels: [number, number, number, number, number]
  avgAge: number
  stalePct: number
}

export function marketStats(
  items: MarketItem[],
  historyOf: (id: number) => PriceEntry[],
  now = Date.now(),
): MarketStats {
  const counts: MarketStats = {
    total: items.length,
    priced: 0,
    none: 0,
    stale: 0,
    fresh: 0,
    value: 0,
    levels: [0, 0, 0, 0, 0],
    avgAge: 0,
    stalePct: 0,
  }
  let sumAge = 0
  for (const item of items) {
    const s = staleOf(item.id, historyOf, now)
    if (s.level === 'none' || !s.entry) {
      counts.none += 1
      continue
    }
    counts.priced += 1
    counts.value += s.entry.price
    sumAge += s.days ?? 0
    if (s.level === 0) counts.fresh += 1
    else if (s.level < 4) counts.stale += 1
    counts.levels[s.level] += 1
  }
  counts.avgAge = counts.priced ? sumAge / counts.priced : 0
  counts.stalePct = counts.priced ? (counts.stale / counts.priced) * 100 : 0
  return counts
}

// ------------------------------------------------------------- выборки

export function searchRows(rows: MarketItem[], query: string): MarketItem[] {
  const q = String(query || '').trim().toLowerCase()
  if (!q) return rows
  const tokens = q.split(/\s+/)
  return rows.filter((item) => {
    const hay = `${item.name} ${item.id} ${item.group} ${item.sub ?? ''} ${item.set ?? ''} ${
      item.target ?? ''
    } ${item.typeText ?? ''} ${item.rareEffect?.description ?? ''}`.toLowerCase()
    return tokens.every((token) => hay.includes(token))
  })
}

const gradeRank: Record<string, number> = { NG: 0, D: 1, C: 2, B: 3, A: 4 }

export function sortRows(
  rows: MarketItem[],
  mode: string,
  historyOf: (id: number) => PriceEntry[],
  now = Date.now(),
): MarketItem[] {
  const list = rows.slice()
  const byAge = (item: MarketItem) => {
    const s = staleOf(item.id, historyOf, now)
    return s.level === 'none' ? -1 : s.days ?? 0
  }
  const byPrice = (item: MarketItem) => {
    const entries = historyOf(item.id)
    return entries.length ? entries[entries.length - 1].price : -1
  }
  switch (mode) {
    case 'price-asc':
      list.sort((a, b) => byPrice(a) - byPrice(b))
      break
    case 'price-desc':
      list.sort((a, b) => byPrice(b) - byPrice(a))
      break
    case 'age-desc':
      list.sort((a, b) => byAge(b) - byAge(a))
      break
    case 'age-asc':
      list.sort((a, b) => byAge(a) - byAge(b))
      break
    case 'grade':
      list.sort(
        (a, b) =>
          (gradeRank[a.grade] ?? 9) - (gradeRank[b.grade] ?? 9) ||
          a.name.localeCompare(b.name, 'ru'),
      )
      break
    case 'id':
      list.sort((a, b) => a.id - b.id)
      break
    default:
      list.sort((a, b) => a.name.localeCompare(b.name, 'ru'))
  }
  return list
}

export function setsOfGroup(sets: MarketSet[], group: string): MarketSet[] {
  return sets
    .filter((set) => set.group === group)
    .sort(
      (a, b) =>
        GRADE_ORDER.indexOf(setGrade(a)) - GRADE_ORDER.indexOf(setGrade(b)) ||
        a.name.localeCompare(b.name, 'ru'),
    )
}

// ------------------------------------------------------------- хранилище

const entryId = (): string =>
  `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

interface StoredPrices {
  version: 3
  prices: PriceMap
}

interface LegacyPrices {
  version?: number
  seededAt?: number
  prices?: PriceMap
}

const emptyPrices = (): StoredPrices => ({ version: 3, prices: {} })

/**
 * Читает цены и сразу выбрасывает демо-историю старого формата.
 *
 * Версия 2 при первом открытии раздела сама заполняла историю случайными
 * ценами и запоминала момент заполнения в seededAt. Всё, что новее этого
 * момента, ввёл пользователь — эти записи сохраняем, демо отбрасываем.
 */
function readPrices(): StoredPrices {
  try {
    const raw = localStorage.getItem(PRICE_KEY)
    if (!raw) return emptyPrices()
    const parsed = JSON.parse(raw) as LegacyPrices | null
    if (!parsed || !parsed.prices || typeof parsed.prices !== 'object') return emptyPrices()
    if (parsed.version === 3) return { version: 3, prices: parsed.prices }
    const cutoff = typeof parsed.seededAt === 'number' ? parsed.seededAt : 0
    const prices: PriceMap = {}
    for (const [id, entries] of Object.entries(parsed.prices)) {
      if (!Array.isArray(entries)) continue
      const kept = entries.filter((entry) => entry && entry.at > cutoff)
      if (kept.length) prices[id] = kept
    }
    return { version: 3, prices }
  } catch {
    return emptyPrices()
  }
}

function writePrices(state: StoredPrices): void {
  try {
    localStorage.setItem(PRICE_KEY, JSON.stringify(state))
  } catch (error) {
    console.warn('Market: не удалось сохранить цены', error)
  }
}

function readFavorites(items: MarketItem[]): Set<number> {
  try {
    const raw = localStorage.getItem(FAV_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return new Set()
    const known = new Set(items.map((item) => item.id))
    return new Set(parsed.map(Number).filter((id) => known.has(id)))
  } catch {
    return new Set()
  }
}

function writeFavorites(favorites: Set<number>): void {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify([...favorites]))
  } catch (error) {
    console.warn('Market: не удалось сохранить избранное', error)
  }
}

export interface MarketStore {
  prices: PriceMap
  favorites: Set<number>
  historyOf: (id: number) => PriceEntry[]
  priceOf: (id: number) => PriceEntry | null
  setPrice: (id: number, raw: string | number) => number | null
  removeEntry: (id: number, entryId: string) => void
  toggleFavorite: (id: number) => boolean
}

/**
 * Цены, история и избранное рынка.
 *
 * Ключи localStorage те же, что у макета: цены, набитые в отдельном
 * прототипе на этом же origin, подхватываются без переноса.
 */
export function useMarketStore(items: MarketItem[]): MarketStore {
  const [stored, setStored] = useState<StoredPrices>(readPrices)
  const [favorites, setFavorites] = useState<Set<number>>(() => readFavorites(items))

  // Запись в localStorage — только после того, как React принял новое
  // состояние: в строгом режиме updater вызывается дважды, и побочный
  // эффект внутри него добавил бы две одинаковые записи истории.
  useEffect(() => {
    writePrices(stored)
  }, [stored])

  useEffect(() => {
    writeFavorites(favorites)
  }, [favorites])

  const historyOf = useCallback(
    (id: number): PriceEntry[] => {
      const entries = stored.prices[id] ?? []
      return entries.slice().sort((a, b) => a.at - b.at)
    },
    [stored.prices],
  )

  const priceOf = useCallback(
    (id: number): PriceEntry | null => {
      const entries = stored.prices[id] ?? []
      return entries.length ? entries[entries.length - 1] : null
    },
    [stored.prices],
  )

  const setPrice = useCallback(
    (id: number, raw: string | number): number | null => {
      const price = parsePrice(raw)
      if (price == null) return null
      const entry: PriceEntry = { id: entryId(), price, at: Date.now() }
      setStored((prev) => {
        const entries = (prev.prices[id] ?? []).concat(entry).sort((a, b) => a.at - b.at)
        return { ...prev, prices: { ...prev.prices, [id]: entries } }
      })
      return price
    },
    [],
  )

  const removeEntry = useCallback((id: number, entryToRemove: string): void => {
    setStored((prev) => {
      const entries = (prev.prices[id] ?? []).filter((entry) => entry.id !== entryToRemove)
      const prices = { ...prev.prices }
      if (entries.length) prices[id] = entries
      else delete prices[id]
      return { ...prev, prices }
    })
  }, [])

  const toggleFavorite = useCallback(
    (id: number): boolean => {
      const next = new Set(favorites)
      const active = !next.has(id)
      if (active) next.add(id)
      else next.delete(id)
      setFavorites(next)
      return active
    },
    [favorites],
  )

  return {
    prices: stored.prices,
    favorites,
    historyOf,
    priceOf,
    setPrice,
    removeEntry,
    toggleFavorite,
  }
}
