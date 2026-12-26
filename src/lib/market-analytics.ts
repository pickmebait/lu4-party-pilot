/*
 * Аналитика рынка.
 *
 * Считается из живых данных раздела: справочника public/market.json и истории
 * цен Db.market.prices. Ничего не пишет в базу и не придумывает цены: если по
 * предмету нет истории, он просто не попадает в тренды и индекс.
 *
 * Индекс и категории строятся по предметам, у которых есть цены минимум за
 * два разных дня. Пока история пати короче 30 дней, изменение считается за
 * фактически накопленный период, а подписи показывают его длину.
 */

import {
  createEffectivePriceDetails,
  priceSideOf,
  type EffectiveCraft,
  type EffectivePriceDetails,
  type EffectivePriceMode,
  type MarketData,
  type MarketItem,
  type MarketRecipe,
  type MarketRecipeLink,
  type PriceEntry,
  type PriceMap,
} from './market'
import { plural } from './util'
import {
  addDaysKey,
  dayShiftBetween,
  instantOfWallTime,
  userTimeZone,
  wallTimeAt,
} from './timezone'

const DAY = 86_400_000
export const HISTORY_DAYS = 90

export type DealType = 'craft' | 'process' | 'flip'
export interface DealFocus {
  itemId: number
  type?: DealType
}
export type MarketCategory = 'resources' | 'equipment' | 'recipes' | 'consumables' | 'other'
export type CategoryKey = Exclude<MarketCategory, 'other'>
export type ChartKey =
  | 'mc'
  | 'resources'
  | 'enchant'
  | 'recipes'
  | 'pieces'
  | 'consumables'
  | 'weapons'
  | 'armor'
  | 'jewelry'

export const CATEGORY_LABELS: Record<MarketCategory, string> = {
  resources: 'Ресурсы',
  equipment: 'Экипировка',
  recipes: 'Рецепты',
  consumables: 'Расходники',
  other: 'Прочее',
}

export const CATEGORY_COLORS: Record<CategoryKey, string> = {
  resources: 'var(--ok)',
  equipment: 'var(--an-blue)',
  recipes: 'var(--an-purple)',
  consumables: 'var(--an-orange)',
}

const CATEGORY_WEIGHTS: Record<CategoryKey, number> = {
  resources: 0.34,
  equipment: 0.4,
  recipes: 0.16,
  consumables: 0.1,
}

export type History = (number | null)[]

export interface ItemStats {
  item: MarketItem
  price: number | null
  buy: number | null
  history: History
  entries: PriceEntry[]
  buyEntries: PriceEntry[]
  change7: number | null
  change30: number | null
  change90: number | null
  volatility: number | null
  updates7: number
  updates30: number
  liquidity: number
  updatedAt: number | null
}

export interface DealMaterial {
  id: number | null
  name: string
  icon: string | null
  grade: string
  amount: number
  /** Цена за 1 шт.: рыночная или стоимость крафта — что дешевле. */
  price: number
  sum: number
  share: number
  kind: string
  /** Что выгоднее для ингредиента: купить на рынке или скрафтить. */
  priceMode: EffectivePriceMode
  marketPrice: number | null
  craftPrice: number | null
  /** Разбивка крафта ингредиента, когда дешевле скрафтить. */
  craft: EffectiveCraft | null
}

export interface DealRecipe {
  id: number | null
  name: string
  icon: string | null
  price: number
  level: number | null
  mp: number | null
  /** Рецепт встроен в сам предмет (нет отдельного предмета-рецепта). */
  embedded?: boolean
}

export interface DealVariant {
  key: string
  recipe: DealRecipe
  chance: number
  amount: number
  cost: number
  value: number
  profit: number
  margin: number
  adena: number
  materials: DealMaterial[]
  ingredientCount: number
  riskScore: number
  riskLabel: string
  riskNotes: string[]
  action: string
  saving: number
}

interface DealBase {
  key: string
  type: DealType
  outputId: number
  name: string
  icon: string | null
  grade: string
  kind: string
  group: string
  category: MarketCategory
  categoryLabel: string
  chance: number
  amount: number
  cost: number
  value: number
  profit: number
  margin: number
  adena: number
  materials: DealMaterial[]
  recipe: DealRecipe
  ingredientCount: number
  riskScore: number
  riskLabel: string
  riskNotes: string[]
  action: string
  price: number
  buy: number | null
  volume: number
  liquidity: number
  trend7: number | null
  trend30: number | null
  spark: number[]
  history: History
}

export interface CraftDeal extends DealBase {
  type: 'craft'
  saving: number
  depth: number
  /** Все подходящие рецепты предмета: 100%, 60% и альтернативные наборы. */
  variants: DealVariant[]
}

export interface ProcessDeal extends DealBase {
  type: 'process'
  resourceGroup: string
  variants: DealVariant[]
}

export interface FlipDeal extends DealBase {
  type: 'flip'
  spread: number
}

export type Deal = CraftDeal | ProcessDeal | FlipDeal

export interface TrendRow {
  id: number
  name: string
  icon: string | null
  grade: string
  category: MarketCategory
  categoryLabel: string
  price: number
  change7: number
  change30: number
  volume: number
  liquidity: number
  spark: number[]
  action: string
  dealType: DealType | null
  forecast?: never
}

export interface CategorySeries {
  key: CategoryKey
  label: string
  color: string
  series: History
  change7: number | null
  change30: number | null
}

export interface ChartCategorySeries {
  key: ChartKey
  label: string
  color: string
  series: History
  change7: number | null
  change30: number | null
}

export interface HeatCell {
  change: number | null
  label: string
}

export interface HeatRow {
  key: CategoryKey
  label: string
  color: string
  cells: HeatCell[]
}

export interface DemandRow {
  day: string
  value: number
}

export interface Signal {
  tone: 'good' | 'bad' | 'warn' | 'info'
  kind: 'craft' | 'process' | 'trend' | 'flip'
  title: string
  text: string
  metric: string
  action: string
  itemId: number
  dealType?: DealType
}

export interface MarketAnalytics {
  generatedAt: number
  labels: string[]
  updatedAt: number | null
  /** Сколько дней покрывает история цен пати (1…90, 0 — цен нет). */
  observedDays: number
  heatBlockDays: number
  heatSpanDays: number
  categories: CategorySeries[]
  dynamics: ChartCategorySeries[]
  index: History
  indexChange7: number | null
  indexChange30: number | null
  items: Map<number, ItemStats>
  trends: {
    rows: TrendRow[]
    gainers: TrendRow[]
    losers: TrendRow[]
  }
  heatmap: HeatRow[]
  demand: DemandRow[]
  demandNote: string
  crafts: CraftDeal[]
  craftByOutput: Map<number, CraftDeal>
  processing: ProcessDeal[]
  processByOutput: Map<number, ProcessDeal>
  flips: FlipDeal[]
  flipByOutput: Map<number, FlipDeal>
  deals: Deal[]
  signals: Signal[]
  counts: {
    craftTotal: number
    craftPositive: number
    processTotal: number
    processPositive: number
    flipCount: number
    trendCount: number
  }
}

// ------------------------------------------------------------------ формат

const numberFormat = new Intl.NumberFormat('ru-RU')

const trimZeros = (text: string): string =>
  text.replace(/([.,]\d*?)0+$/, '$1').replace(/[.,]$/, '')

/** Компактная запись адены: 1,2 млн, 350 тыс., 12 500. */
export function formatMoney(value: number | null | undefined, compact = true): string {
  if (value == null || !Number.isFinite(Number(value))) return '—'
  const n = Number(value)
  const abs = Math.abs(n)
  const sign = n < 0 ? '−' : ''
  if (compact && abs >= 1e9) {
    return `${sign}${trimZeros((abs / 1e9).toFixed(2).replace('.', ','))} млрд`
  }
  if (compact && abs >= 1e6) {
    return `${sign}${trimZeros((abs / 1e6).toFixed(abs >= 1e8 ? 1 : 2).replace('.', ','))} млн`
  }
  if (compact && abs >= 1e3) {
    return `${sign}${trimZeros((abs / 1e3).toFixed(abs >= 1e6 ? 0 : 1).replace('.', ','))} тыс.`
  }
  return numberFormat.format(Math.round(n))
}

export function formatExact(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(Number(value))) return '—'
  return numberFormat.format(Math.round(Number(value)))
}

export function formatSignedMoney(value: number | null | undefined, compact = true): string {
  if (value == null || !Number.isFinite(Number(value))) return '—'
  return `${value > 0 ? '+' : ''}${formatMoney(value, compact)}`
}

/** Цена в списках: миллионы компактно, мелкие суммы точно. */
export function formatPrice(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(Number(value))) return '—'
  return Math.abs(Number(value)) >= 1e6 ? formatMoney(value) : formatExact(value)
}

export function formatPct(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(Number(value))) return '—'
  const n = Number(value) * 100
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${trimZeros(Math.abs(n).toFixed(digits).replace('.', ','))}%`
}

export function formatPctPlain(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(Number(value))) return '—'
  return `${trimZeros((Number(value) * 100).toFixed(digits).replace('.', ','))}%`
}

export function formatNum(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(Number(value))) return '—'
  return numberFormat.format(Math.round(Number(value)))
}

export function formatOne(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(Number(value))) return '—'
  return trimZeros(Number(value).toFixed(1).replace('.', ','))
}

const MONTHS = [
  'янв',
  'фев',
  'мар',
  'апр',
  'мая',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
]

function dayLabelOfKey(key: string): string {
  const [, month, day] = key.split('-').map(Number)
  return `${day ?? 1} ${MONTHS[(month ?? 1) - 1] ?? ''}`
}

function buildLabels(
  now: number,
  days = HISTORY_DAYS,
  zone = userTimeZone(),
): string[] {
  const today = wallTimeAt(now, zone).key
  return Array.from({ length: days }, (_, index) =>
    dayLabelOfKey(addDaysKey(today, index - (days - 1))),
  )
}

// --------------------------------------------------------------- история

function saleEntriesOf(entries: PriceEntry[]): PriceEntry[] {
  return entries
    .filter((entry) => priceSideOf(entry) === 'sale')
    .sort((a, b) => a.at - b.at)
}

function buyEntriesOf(entries: PriceEntry[]): PriceEntry[] {
  return entries
    .filter((entry) => priceSideOf(entry) === 'buy')
    .sort((a, b) => a.at - b.at)
}

/**
 * Дневная история за 90 дней. Цена держится до следующей записи, поэтому
 * редкие обновления дают ступенчатый, но честный график без выдуманных точек.
 */
function dailyHistory(
  entries: PriceEntry[],
  now: number,
  days = HISTORY_DAYS,
  zone = userTimeZone(),
): History {
  const today = wallTimeAt(now, zone).key
  const values: History = Array.from({ length: days }, () => null)
  let cursor = 0
  let last: number | null = null
  for (let index = 0; index < days; index += 1) {
    const dayKey = addDaysKey(today, index - (days - 1))
    // Конец дня — последняя миллисекунда перед полуночью следующего дня
    // в том же поясе: так сутки перехода на летнее время не съезжают.
    const dayEnd =
      instantOfWallTime({ key: addDaysKey(dayKey, 1), minutes: 0 }, zone) - 1
    while (cursor < entries.length && entries[cursor].at <= dayEnd) {
      last = entries[cursor].price
      cursor += 1
    }
    values[index] = last
  }
  return values
}

function changeOf(history: History, days: number): number | null {
  const lastIndex = history.length - 1
  const last = history[lastIndex]
  if (last == null) return null
  // Сравниваем с самой ранней доступной ценой в окне: пока истории меньше
  // месяца, изменение честно считается за фактически накопленный период.
  const from = Math.max(0, lastIndex - days)
  let baseIndex = -1
  for (let index = from; index <= lastIndex; index += 1) {
    if (history[index] != null) {
      baseIndex = index
      break
    }
  }
  if (baseIndex < 0 || baseIndex >= lastIndex) return null
  const before = history[baseIndex]
  if (before == null || before <= 0) return null
  return last / before - 1
}

/** Есть ли у предмета цена минимум за два разных дня. */
function hasPriceTrend(row: ItemStats, zone = userTimeZone()): boolean {
  if (row.entries.length < 2) return false
  return (
    wallTimeAt(row.entries[0].at, zone).key !==
    wallTimeAt(row.entries[row.entries.length - 1].at, zone).key
  )
}

function volatilityOf(history: History, days = 14): number | null {
  const slice = history.slice(-days - 1)
  const returns: number[] = []
  for (let index = 1; index < slice.length; index += 1) {
    const prev = slice[index - 1]
    const next = slice[index]
    if (prev == null || next == null || prev <= 0) continue
    returns.push(next / prev - 1)
  }
  if (returns.length < 5) return null
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length
  const variance =
    returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / returns.length
  return Math.sqrt(variance) * Math.sqrt(7)
}

function countSince(entries: PriceEntry[], from: number): number {
  let count = 0
  for (const entry of entries) if (entry.at >= from) count += 1
  return count
}

function liquidityOf(updates30: number): number {
  if (updates30 <= 0) return 1
  if (updates30 <= 2) return 2
  if (updates30 <= 10) return 3
  if (updates30 <= 20) return 4
  return 5
}

function itemStats(
  item: MarketItem,
  entries: PriceEntry[],
  now: number,
  zone = userTimeZone(),
): ItemStats {
  const sales = saleEntriesOf(entries)
  const buys = buyEntriesOf(entries)
  const history = dailyHistory(sales, now, HISTORY_DAYS, zone)
  const price = sales.length ? sales[sales.length - 1].price : null
  const buy = buys.length ? buys[buys.length - 1].price : null
  const updates7 = countSince(sales, now - 7 * DAY)
  const updates30 = countSince(sales, now - 30 * DAY)
  const updatedAt = sales.length
    ? sales[sales.length - 1].at
    : buys.length
      ? buys[buys.length - 1].at
      : null
  return {
    item,
    price,
    buy,
    history,
    entries: sales,
    buyEntries: buys,
    change7: changeOf(history, 7),
    change30: changeOf(history, 30),
    change90: changeOf(history, 90),
    volatility: volatilityOf(history),
    updates7,
    updates30,
    liquidity: liquidityOf(updates30),
    updatedAt,
  }
}

// --------------------------------------------------------------- категории

export function categoryOf(item: MarketItem | null | undefined): MarketCategory {
  if (!item) return 'other'
  // Донат (Master Coin) — отдельная валюта, в индекс и четыре категории не входит.
  if (item.top === 'donate' || item.kind === 'currency') return 'other'
  if (item.kind === 'recipe' || item.kind === 'recipe-other') return 'recipes'
  if (item.top === 'consumable' || item.top === 'alchemy') return 'consumables'
  if (item.top === 'resources' || item.kind === 'material') return 'resources'
  if (item.top === 'equipment' || item.kind === 'part' || item.kind === 'rare') {
    return 'equipment'
  }
  return 'other'
}

export function categoryLabelOf(item: MarketItem): string {
  if (item.kind === 'part') return 'Компонент'
  const category = categoryOf(item)
  if (category === 'consumables') return 'Расходники'
  if (item.group) return item.group
  return CATEGORY_LABELS[category]
}

function resourceGroup(name: string, kind?: string): string {
  if (kind === 'shot') return 'shot'
  const text = String(name || '')
  if (/Crystal|Gemstone|Stone of Purity|Soul Ore|Spirit Ore|Enria|Asofe|Thons/i.test(text)) {
    return 'crystal'
  }
  if (/Animal|Skin|Bone|Suede|Leather|Thread|Cord|Hemp|Fiber|Braid|Stem|Varnish|Fish|Oil/i.test(text)) {
    return 'organic'
  }
  if (/Ore|Coal|Charcoal|Steel|Cokes|Mithril|Alloy|Metal|Silver|Gold|Iron|Oriharukon|Adamantite|Mold|Frame|Anvil|Holder/i.test(text)) {
    return 'metal'
  }
  return 'other'
}

function resourceLabel(name: string, kind?: string): string {
  const group = resourceGroup(name, kind)
  if (group === 'shot') return 'Соски'
  if (group === 'organic') return 'Органика'
  if (group === 'crystal') return 'Кристаллы'
  if (group === 'metal') return 'Металл'
  return 'Ресурсы'
}

/**
 * Категорийный индекс: среднее изменение цены предметов к их же цене месяц
 * назад. Базовая точка у каждого предмета своя, поэтому в индекс не попадает
 * разница в абсолютных ценах между металлом и эпической бижутерией.
 */
function seriesFor(
  stats: ItemStats[],
  accept: (item: MarketItem) => boolean,
  zone = userTimeZone(),
): History {
  const rows: { history: History; baseIndex: number; base: number }[] = []
  for (const row of stats) {
    if (!accept(row.item) || !hasPriceTrend(row, zone)) continue
    const baseIndex = row.history.findIndex((value) => value != null)
    if (baseIndex < 0) continue
    const base = row.history[baseIndex]
    if (base == null || base <= 0) continue
    rows.push({ history: row.history, baseIndex, base })
  }
  if (!rows.length) return Array.from({ length: HISTORY_DAYS }, () => null)
  return Array.from({ length: HISTORY_DAYS }, (_, day) => {
    let sum = 0
    let count = 0
    for (const row of rows) {
      if (day < row.baseIndex) continue
      const value = row.history[day]
      if (value == null) continue
      sum += value / row.base - 1
      count += 1
    }
    if (!count) return null
    return 100 * (1 + sum / count)
  })
}

function categorySeries(
  stats: ItemStats[],
  key: CategoryKey,
  zone = userTimeZone(),
): History {
  return seriesFor(stats, (item) => categoryOf(item) === key, zone)
}

/*
 * Цвета серий подобраны по кругу оттенков и не соседствуют друг с другом:
 * раньше MC почти совпадал с индексом, «Куски» — с индексом, а «Расходники» —
 * с «Кусками». При включении нескольких линий они читаются раздельно.
 */
const DYNAMIC_SERIES: {
  key: ChartKey
  label: string
  color: string
  accept: (item: MarketItem) => boolean
}[] = [
  {
    key: 'mc',
    label: 'MC',
    color: '#ff6bd6',
    accept: (item) => item.id === 4037 || item.top === 'donate',
  },
  {
    key: 'resources',
    label: 'Ресурсы',
    color: '#3fcf7a',
    accept: (item) => categoryOf(item) === 'resources',
  },
  {
    key: 'enchant',
    label: 'Заточки',
    color: '#35cfe8',
    accept: (item) => item.top === 'enchant' || item.kind === 'enchant',
  },
  {
    key: 'recipes',
    label: 'Рецепты',
    color: '#b07cff',
    accept: (item) => item.kind === 'recipe' || item.kind === 'recipe-other',
  },
  {
    key: 'pieces',
    label: 'Куски',
    color: '#8fe04a',
    accept: (item) => item.kind === 'part',
  },
  {
    key: 'consumables',
    label: 'Расходники',
    color: '#ff9944',
    accept: (item) => categoryOf(item) === 'consumables',
  },
  {
    key: 'weapons',
    label: 'Оружие',
    color: '#6e8bff',
    accept: (item) => item.top === 'equipment' && item.group === 'Оружие',
  },
  {
    key: 'armor',
    label: 'Броня',
    color: '#cfd5e6',
    accept: (item) => item.top === 'equipment' && item.group === 'Броня',
  },
  {
    key: 'jewelry',
    label: 'Бижутерия',
    color: '#ff5c5c',
    accept: (item) => item.top === 'equipment' && item.group === 'Бижутерия',
  },
]

function seriesChange(series: History, days: number): number | null {
  return changeOf(series, days)
}

function buildIndex(series: CategorySeries[]): History {
  return Array.from({ length: HISTORY_DAYS }, (_, day) => {
    let sum = 0
    let weight = 0
    for (const row of series) {
      const value = row.series[day]
      if (value == null) continue
      const part = CATEGORY_WEIGHTS[row.key]
      sum += value * part
      weight += part
    }
    return weight > 0 ? sum / weight : null
  })
}

// ---------------------------------------------------------------- крафт

function recipeList(item: MarketItem): MarketRecipe[] {
  const list: MarketRecipe[] = []
  if (item.recipe?.result) list.push(item.recipe)
  for (const variant of item.recipeVariants ?? []) {
    if (variant?.result) list.push(variant)
  }
  return list
}

function findItem(
  link: Pick<MarketRecipeLink, 'id' | 'name'>,
  byId: Map<number, MarketItem>,
  byName: Map<string, MarketItem>,
): MarketItem | undefined {
  const id = link.id == null ? null : Number(link.id)
  if (id != null && byId.has(id)) return byId.get(id)
  return byName.get(link.name)
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function riskOf(
  stats: ItemStats,
  chance: number,
): { score: number; label: string; notes: string[] } {
  const base = stats.liquidity <= 1 ? 4 : stats.liquidity === 2 ? 3 : 2
  const score = clamp(
    base + (chance < 1 ? 1 : 0) + ((stats.volatility ?? 0) > 0.14 ? 1 : 0),
    1,
    5,
  )
  const notes: string[] = []
  if (chance < 1) {
    notes.push(
      `Шанс ${Math.round(chance * 100)}%: при неудаче материалы и адена теряются.`,
    )
  }
  if (stats.liquidity <= 2) {
    notes.push(
      `Низкая ликвидность ${stats.liquidity}/5: продажа готового может затянуться.`,
    )
  }
  if ((stats.volatility ?? 0) > 0.14) {
    notes.push(
      `Цена нестабильна: колебания около ${formatPctPlain(stats.volatility, 0)} за неделю.`,
    )
  }
  if (!notes.length) {
    notes.push(
      chance >= 1
        ? `Рецепт 100%, ликвидность ${stats.liquidity}/5.`
        : `Ликвидность ${stats.liquidity}/5.`,
    )
  }
  return {
    score,
    label: score >= 4 ? 'высокий' : score === 3 ? 'средний' : 'низкий',
    notes,
  }
}

function buildDealBase(
  stats: ItemStats,
  chance: number,
  cost: number,
  value: number,
  adena: number,
  materials: DealMaterial[],
  recipe: DealRecipe,
): Omit<DealBase, 'type' | 'key' | 'action' | 'categoryLabel'> & {
  categoryLabel: string
} {
  const item = stats.item
  const profit = value * chance - cost
  const margin = cost > 0 ? profit / cost : 0
  const risk = riskOf(stats, chance)
  return {
    outputId: item.id,
    name: item.name,
    icon: item.icon,
    grade: item.isEpic ? 'EPIC' : item.grade || 'NG',
    kind: item.kind,
    group: item.group,
    category: categoryOf(item),
    categoryLabel: categoryLabelOf(item),
    chance,
    amount: 1,
    cost,
    value,
    profit,
    margin,
    adena,
    materials,
    recipe,
    ingredientCount: materials.length,
    riskScore: risk.score,
    riskLabel: risk.label,
    riskNotes: risk.notes,
    price: stats.price ?? 0,
    buy: stats.buy,
    volume: stats.updates7,
    liquidity: stats.liquidity,
    trend7: stats.change7,
    trend30: stats.change30,
    spark: stats.history.slice(-14).map((value) => value ?? 0),
    history: stats.history,
  }
}

interface CraftCandidate {
  out: MarketItem
  cost: number
  value: number
  adena: number
  materials: DealMaterial[]
  recipe: DealRecipe
  chance: number
  amount: number
}

/** Ссылка на адену в рецепте: по имени или по id 57. */
const isAdenaLink = (ingredient: Pick<MarketRecipeLink, 'id' | 'name'>): boolean =>
  (ingredient.id != null && Number(ingredient.id) === 57) || /^adena$/i.test(ingredient.name)

function craftCandidate(
  item: MarketItem,
  recipe: MarketRecipe,
  statsById: Map<number, ItemStats>,
  byId: Map<number, MarketItem>,
  byName: Map<string, MarketItem>,
  effectiveOf: (item: MarketItem) => EffectivePriceDetails | null,
): CraftCandidate | null {
  const result = recipe.result
  if (!result) return null
  const out = findItem(result, byId, byName)
  if (!out || out.kind === 'recipe' || out.kind === 'recipe-other') return null
  const outStats = statsById.get(out.id)
  if (!outStats?.price) return null
  const recipeItem =
    item.kind === 'recipe' || item.kind === 'recipe-other' ? item : null

  let cost = 0
  let adena = 0
  const materials: DealMaterial[] = []
  let recipeRow: DealMaterial | null = null

  for (const ingredient of recipe.ingredients ?? []) {
    const amount = Math.max(1, Math.round(Number(ingredient.amount) || 1))
    if (isAdenaLink(ingredient)) {
      cost += amount
      adena += amount
      continue
    }
    const ingItem = findItem(ingredient, byId, byName)
    const ingInfo = ingItem ? effectiveOf(ingItem) : null
    const unit = ingInfo?.price
    if (unit == null || unit <= 0) return null
    const sum = unit * amount
    cost += sum
    const row: DealMaterial = {
      id: ingredient.id ?? ingItem?.id ?? null,
      name: ingredient.name,
      icon: ingredient.icon ?? ingItem?.icon ?? null,
      grade: ingredient.grade ?? ingItem?.grade ?? 'NG',
      amount,
      price: unit,
      sum,
      share: 0,
      kind: ingredient.kind ?? ingItem?.kind ?? 'material',
      priceMode: ingInfo?.mode ?? 'buy',
      marketPrice: ingInfo?.marketPrice ?? null,
      craftPrice: ingInfo?.craftPrice ?? null,
      craft: ingInfo?.mode === 'craft' ? ingInfo.craft : null,
    }
    if (/^Recipe:/i.test(row.name) || row.kind === 'recipe' || row.kind === 'recipe-other') {
      recipeRow = row
    } else {
      materials.push(row)
    }
  }

  if (cost <= 0) return null
  const amount = Math.max(1, Math.round(Number(result.amount) || 1))
  const value = outStats.price * amount
  const chance = clamp((recipe.successRate ?? 100) / 100, 0.01, 1)
  const recipePrice = recipeRow?.price ?? 0
  for (const row of materials) row.share = row.sum / cost

  return {
    out,
    cost,
    value,
    adena,
    materials,
    chance,
    amount,
    recipe: {
      id: recipeItem?.id ?? null,
      name: recipeItem?.name ?? recipeRow?.name ?? item.name,
      icon: recipeItem?.icon ?? recipeRow?.icon ?? item.icon,
      price: recipePrice,
      level: recipe.level,
      mp: recipe.mp,
      embedded: !recipeItem,
    },
  }
}

function craftAction(profit: number, margin: number): string {
  if (profit <= 0) return 'Купить готовое'
  if (margin >= 0.2) return 'Крафтить'
  if (margin >= 0.08) return 'Можно крафтить'
  return 'Тонкая маржа'
}

// ------------------------------------------------------------ переработка

/** Ресурсы и соски — только переработка, в списке крафта их не дублируем. */
function isProcessOutput(item: MarketItem): boolean {
  return item.kind === 'material' || item.kind === 'shot'
}

function processingAction(profit: number): string {
  return profit > 0 ? 'Переработать' : 'Купить на рынке'
}

// ------------------------------------------------------------------ спрос

function buildDemand(
  prices: PriceMap,
  now: number,
  zone = userTimeZone(),
): { rows: DemandRow[]; note: string } {
  const days = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
  const counts = Array.from({ length: 7 }, () => 0)
  const from = now - 90 * DAY
  for (const entries of Object.values(prices)) {
    for (const entry of entries) {
      if (priceSideOf(entry) !== 'sale' || entry.at < from) continue
      const [year, month, day] = wallTimeAt(entry.at, zone).key.split('-').map(Number)
      const index =
        (new Date(Date.UTC(year, (month ?? 1) - 1, day ?? 1)).getUTCDay() + 6) % 7
      counts[index] += 1
    }
  }
  const total = counts.reduce((sum, value) => sum + value, 0)
  if (!total) {
    return {
      rows: days.map((day) => ({ day, value: 0 })),
      note: 'Истории цен пока нет — добавьте несколько цен в разделе «Цены».',
    }
  }
  const avg = total / 7
  const rows = days.map((day, index) => ({
    day,
    value: Math.round((counts[index] / avg) * 100),
  }))
  const weekend = counts[5] + counts[6]
  const weekdays = counts.slice(0, 5).reduce((sum, value) => sum + value, 0)
  const weekendAvg = weekend / 2
  const weekdayAvg = weekdays / 5
  const quiet = days.reduce(
    (best, day, index) =>
      index < 4 && counts[index] < counts[best.index] ? { day, index } : best,
    { day: days[0], index: 0 },
  )
  const diff = weekdayAvg > 0 ? weekendAvg / weekdayAvg - 1 : 0
  return {
    rows,
    note: `Сб–Вс ${formatPct(diff, 0)} к будням · спокойнее всего ${quiet.day.toLowerCase()}`,
  }
}

// ------------------------------------------------------------------ итог

export function computeMarketAnalytics(
  data: MarketData,
  prices: PriceMap,
  now = Date.now(),
  timeZone = userTimeZone(),
): MarketAnalytics {
  const zone = timeZone
  const labels = buildLabels(now, HISTORY_DAYS, zone)
  const byId = new Map(data.items.map((item) => [item.id, item]))
  const byName = new Map<string, MarketItem>()
  for (const item of data.items) {
    if (!byName.has(item.name)) byName.set(item.name, item)
  }

  const statsById = new Map<number, ItemStats>()
  let updatedAt: number | null = null
  for (const item of data.items) {
    const entries = prices[String(item.id)]
    if (!entries?.length) continue
    const stats = itemStats(item, entries, now, zone)
    statsById.set(item.id, stats)
    if (stats.updatedAt != null && (updatedAt == null || stats.updatedAt > updatedAt)) {
      updatedAt = stats.updatedAt
    }
  }
  const statsList = [...statsById.values()]

  // Период наблюдения: от самой ранней цены пати до сегодняшнего дня.
  let earliestAt: number | null = null
  for (const row of statsList) {
    const first = row.entries[0]?.at
    if (first != null && (earliestAt == null || first < earliestAt)) earliestAt = first
  }
  const observedDays =
    earliestAt == null
      ? 0
      : Math.min(
          HISTORY_DAYS,
          Math.max(
            1,
            dayShiftBetween(wallTimeAt(earliestAt, zone).key, wallTimeAt(now, zone).key) + 1,
          ),
        )
  const weekDays = observedDays > 0 ? Math.min(7, observedDays) : 7
  const monthDays = observedDays > 0 ? Math.min(30, observedDays) : 30
  const daysWord = (value: number) => plural(value, 'день', 'дня', 'дней')
  const weekPhrase = weekDays >= 7 ? 'за неделю' : `за ${weekDays} ${daysWord(weekDays)}`
  const monthPhrase = monthDays >= 30 ? 'за месяц' : `за ${monthDays} ${daysWord(monthDays)}`
  const monthPhraseCap = `За${monthPhrase.slice(2)}`

  const categories: CategorySeries[] = (
    ['resources', 'equipment', 'recipes', 'consumables'] as CategoryKey[]
  ).map((key) => {
    const series = categorySeries(statsList, key, zone)
    return {
      key,
      label: CATEGORY_LABELS[key],
      color: CATEGORY_COLORS[key],
      series,
      change7: seriesChange(series, 7),
      change30: seriesChange(series, 30),
    }
  })
  const dynamics: ChartCategorySeries[] = DYNAMIC_SERIES.map((row) => {
    const series = seriesFor(statsList, row.accept, zone)
    return {
      key: row.key,
      label: row.label,
      color: row.color,
      series,
      change7: seriesChange(series, 7),
      change30: seriesChange(series, 30),
    }
  })
  const index = buildIndex(categories)

  // Предметы для трендов: цена должна быть минимум за два разных дня.
  // Пока истории мало, изменение считается за фактически доступный период.
  const trendStats = statsList.filter(
    (row) => row.price != null && hasPriceTrend(row, zone),
  )

  const variantOf = (
    stats: ItemStats,
    candidate: CraftCandidate,
    type: 'craft' | 'process',
    index: number,
  ): DealVariant => {
    const profit = candidate.value * candidate.chance - candidate.cost
    const margin = candidate.cost > 0 ? profit / candidate.cost : 0
    const risk = riskOf(stats, candidate.chance)
    return {
      key: `${type}:${candidate.recipe.id ?? candidate.recipe.name}:${candidate.chance}:${index}`,
      recipe: candidate.recipe,
      chance: candidate.chance,
      amount: candidate.amount,
      cost: candidate.cost,
      value: candidate.value,
      profit,
      margin,
      adena: candidate.adena,
      materials: candidate.materials,
      ingredientCount: candidate.materials.length,
      riskScore: risk.score,
      riskLabel: risk.label,
      riskNotes: risk.notes,
      action:
        type === 'craft'
          ? craftAction(profit, margin)
          : processingAction(profit),
      saving: candidate.value - candidate.cost,
    }
  }

  // Один и тот же рецепт встречается и встроенным в предмет, и отдельным
  // предметом-рецептом. Состав у них совпадает, поэтому склеиваем по составу,
  // оставляя вариант с настоящим id рецепта-предмета (он нужен для «В крафт»).
  const candidateSignature = (candidate: CraftCandidate): string =>
    [
      candidate.chance,
      candidate.amount,
      Math.round(candidate.cost),
      candidate.adena,
      candidate.materials
        .map((row) => `${row.name}:${row.amount}:${Math.round(row.sum)}`)
        .sort()
        .join(','),
    ].join('|')

  // Эффективная цена ингредиента: рыночная или рекурсивная стоимость крафта.
  // Считаем по тем же ценам, что и статистика, один раз на весь расчёт.
  const effectiveOf = createEffectivePriceDetails(
    byId,
    (id) => statsById.get(id)?.price ?? null,
    byName,
  )

  // Собираем все допустимые рецепты предмета, а не только лучший: в карточке
  // можно переключить 100% и 60% (или альтернативный набор) и сравнить риски.
  const collectCandidates = (
    accept: (candidate: CraftCandidate, item: MarketItem) => boolean,
  ): Map<number, CraftCandidate[]> => {
    const grouped = new Map<number, CraftCandidate[]>()
    for (const item of data.items) {
      for (const recipe of recipeList(item)) {
        const candidate = craftCandidate(
          item,
          recipe,
          statsById,
          byId,
          byName,
          effectiveOf,
        )
        if (!candidate || !accept(candidate, item)) continue
        const list = grouped.get(candidate.out.id) ?? []
        const signature = candidateSignature(candidate)
        const index = list.findIndex(
          (row) => candidateSignature(row) === signature,
        )
        if (index < 0) {
          list.push(candidate)
        } else if (list[index].recipe.id == null && candidate.recipe.id != null) {
          list[index] = candidate
        }
        grouped.set(candidate.out.id, list)
      }
    }
    for (const list of grouped.values()) {
      list.sort(
        (a, b) =>
          b.value * b.chance - b.cost - (a.value * a.chance - a.cost) ||
          b.chance - a.chance,
      )
    }
    return grouped
  }

  const craftList: CraftDeal[] = []
  for (const [outputId, candidates] of collectCandidates(
    (candidate) => !isProcessOutput(candidate.out),
  )) {
    const stats = statsById.get(outputId)
    const best = candidates[0]
    if (!stats || !best) continue
    const variants = candidates.map((candidate, index) =>
      variantOf(stats, candidate, 'craft', index),
    )
    const main = variants[0]
    const base = buildDealBase(
      stats,
      best.chance,
      best.cost,
      best.value,
      best.adena,
      best.materials,
      best.recipe,
    )
    craftList.push({
      ...base,
      key: `craft:${best.out.id}`,
      type: 'craft',
      amount: best.amount,
      profit: main.profit,
      margin: main.margin,
      action: main.action,
      saving: best.value - best.cost,
      depth: 1,
      variants,
    })
  }
  craftList.sort((a, b) => b.profit - a.profit)
  const craftByOutput = new Map(craftList.map((row) => [row.outputId, row]))

  const processing: ProcessDeal[] = []
  const processByOutput = new Map<number, ProcessDeal>()
  for (const [outputId, candidates] of collectCandidates(
    (candidate) => isProcessOutput(candidate.out),
  )) {
    if (processByOutput.has(outputId)) continue
    const stats = statsById.get(outputId)
    const best = candidates[0]
    if (!stats || !best) continue
    const variants = candidates.map((candidate, index) =>
      variantOf(stats, candidate, 'process', index),
    )
    const main = variants[0]
    const base = buildDealBase(
      stats,
      best.chance,
      best.cost,
      best.value,
      best.adena,
      best.materials,
      best.recipe,
    )
    const row: ProcessDeal = {
      ...base,
      key: `process:${best.out.id}`,
      type: 'process',
      amount: best.amount,
      profit: main.profit,
      margin: main.margin,
      action: main.action,
      resourceGroup: resourceGroup(best.out.name, best.out.kind),
      category: best.out.kind === 'shot' ? 'consumables' : 'resources',
      categoryLabel: resourceLabel(best.out.name, best.out.kind),
      variants,
    }
    processing.push(row)
    processByOutput.set(outputId, row)
  }
  processing.sort((a, b) => b.margin - a.margin)

  const flips: FlipDeal[] = []
  const flipByOutput = new Map<number, FlipDeal>()
  for (const stats of statsList) {
    if (stats.price == null || stats.buy == null) continue
    const profit = stats.price - stats.buy
    if (profit <= 0) continue
    const risk = riskOf(stats, 1)
    const row: FlipDeal = {
      key: `flip:${stats.item.id}`,
      type: 'flip',
      outputId: stats.item.id,
      name: stats.item.name,
      icon: stats.item.icon,
      grade: stats.item.isEpic ? 'EPIC' : stats.item.grade || 'NG',
      kind: stats.item.kind,
      group: stats.item.group,
      category: categoryOf(stats.item),
      categoryLabel: categoryLabelOf(stats.item),
      chance: 1,
      amount: 1,
      cost: stats.buy,
      value: stats.price,
      profit,
      margin: stats.buy > 0 ? profit / stats.buy : 0,
      adena: 0,
      materials: [],
      recipe: {
        id: null,
        name: 'перепродажа',
        icon: null,
        price: 0,
        level: null,
        mp: null,
      },
      ingredientCount: 0,
      riskScore: risk.score,
      riskLabel: risk.label,
      riskNotes: risk.notes,
      action: 'Купить и продать',
      price: stats.price,
      buy: stats.buy,
      volume: stats.updates7,
      liquidity: stats.liquidity,
      trend7: stats.change7,
      trend30: stats.change30,
      spark: stats.history.slice(-14).map((value) => value ?? 0),
      history: stats.history,
      spread: stats.price / stats.buy - 1,
    }
    flips.push(row)
  }
  flips.sort((a, b) => b.profit - a.profit)
  for (const row of flips) flipByOutput.set(row.outputId, row)

  const trendActionOf = (stats: ItemStats): { action: string; dealType: DealType | null } => {
    const craft = craftByOutput.get(stats.item.id)
    if (craft) {
      if (craft.profit <= 0) return { action: 'Купить готовое', dealType: 'craft' }
      if (craft.margin >= 0.15) return { action: 'Крафтить', dealType: 'craft' }
      return { action: craft.action, dealType: 'craft' }
    }
    const process = processByOutput.get(stats.item.id)
    if (process) {
      return {
        action: process.profit > 0 ? 'Переработать' : 'Купить на рынке',
        dealType: 'process',
      }
    }
    const flip = flipByOutput.get(stats.item.id)
    if (flip) return { action: 'Купить и продать', dealType: 'flip' }
    const change7 = stats.change7 ?? 0
    if (change7 > 0.04) return { action: 'Держать', dealType: null }
    if (change7 < -0.02) return { action: 'Продать', dealType: null }
    return { action: 'Наблюдать', dealType: null }
  }

  // Полный список предметов с историей: лидеры и аутсайдеры считаются по
  // всему рынку, а не по верхушке таблицы — иначе «Падение» показывает рост.
  const allTrendRows: TrendRow[] = trendStats
    .map((stats) => {
      const action = trendActionOf(stats)
      return {
        id: stats.item.id,
        name: stats.item.name,
        icon: stats.item.icon,
        grade: stats.item.isEpic ? 'EPIC' : stats.item.grade || 'NG',
        category: categoryOf(stats.item),
        categoryLabel: categoryLabelOf(stats.item),
        price: stats.price ?? 0,
        change7: stats.change7 ?? 0,
        change30: stats.change30 ?? 0,
        volume: stats.updates7,
        liquidity: stats.liquidity,
        spark: stats.history.slice(-14).map((value) => value ?? 0),
        action: action.action,
        dealType: action.dealType,
      }
    })
    .filter((row) => row.price > 0)
    .sort((a, b) => b.change7 - a.change7 || a.name.localeCompare(b.name, 'ru'))

  const gainers = allTrendRows.slice(0, 5)
  const losers = allTrendRows.slice(-5).reverse()

  // Тепловая карта подстраивает шаг под накопленную историю: при 30+ днях
  // это прежние 6 блоков по 5 дней, при короткой истории — более частые срезы.
  const heatBlockDays =
    observedDays >= 30
      ? 5
      : observedDays > 0
        ? Math.max(1, Math.floor((observedDays - 1) / 6))
        : 5
  const heatSpanDays = heatBlockDays * 6
  const heatmap: HeatRow[] = categories.map((category) => {
    const cells: HeatCell[] = []
    for (let block = 0; block < 6; block += 1) {
      const from = heatSpanDays - block * heatBlockDays
      const to = from - heatBlockDays
      const a = category.series[HISTORY_DAYS - 1 - from]
      const b = category.series[HISTORY_DAYS - 1 - to]
      cells.push({
        change: a != null && b != null && a > 0 ? b / a - 1 : null,
        label: `−${from}…−${to} дн`,
      })
    }
    return {
      key: category.key,
      label: category.label,
      color: category.color,
      cells,
    }
  })

  const demand = buildDemand(prices, now, zone)

  // ------------------------------------------------------------- сигналы
  const positiveCrafts = craftList.filter((row) => row.profit > 0)
  const bestCraft = positiveCrafts[0] ?? null
  const bestProcess = processing[0] ?? null
  const bestFlip = flips[0] ?? null
  const worstCraft =
    craftList
      .filter((row) => row.profit < 0 && row.value >= 1_000_000)
      .slice()
      .sort((a, b) => a.margin - b.margin)[0] ?? null
  const badProcess = processing[processing.length - 1]?.margin < 0
    ? processing[processing.length - 1]
    : null
  const topGain = gainers[0] ?? null
  const consumableGain =
    trendStats
      .filter(
        (row) =>
          categoryOf(row.item) === 'consumables' && (row.change7 ?? 0) > 0,
      )
      .sort((a, b) => (b.change7 ?? 0) - (a.change7 ?? 0))[0] ?? null
  const recipeGain =
    trendStats
      .filter(
        (row) =>
          categoryOf(row.item) === 'recipes' && (row.change30 ?? 0) > 0,
      )
      .sort((a, b) => (b.change30 ?? 0) - (a.change30 ?? 0))[0] ?? null

  const signals: Signal[] = []
  const push = (signal: Signal | null) => {
    if (!signal) return
    if (signals.some((row) => row.kind === signal.kind && row.itemId === signal.itemId)) return
    signals.push(signal)
  }

  if (bestCraft) {
    push({
      tone: 'good',
      kind: 'craft',
      title: `${bestCraft.name}: крафт в плюсе`,
      text: `Вложить ${formatMoney(bestCraft.cost)}, продать за ${formatMoney(bestCraft.value)}. Маржа ${formatPctPlain(bestCraft.margin)}.`,
      metric: `+${formatMoney(bestCraft.profit)}`,
      action: 'Крафтить',
      itemId: bestCraft.outputId,
      dealType: 'craft',
    })
  }
  if (topGain) {
    push({
      tone: 'good',
      kind: 'trend',
      title: `${topGain.name}: ${formatPct(topGain.change7)} ${weekPhrase}`,
      text: `${monthPhraseCap} ${formatPct(topGain.change30)}. ${topGain.categoryLabel}, цена ${formatPrice(topGain.price)}.`,
      metric: formatPct(topGain.change7),
      action: topGain.action,
      itemId: topGain.id,
    })
  }
  if (worstCraft) {
    push({
      tone: 'bad',
      kind: 'craft',
      title: `${worstCraft.name}: дешевле купить готовое`,
      text: `Крафт обходится в ${formatMoney(worstCraft.cost)} при рынке ${formatMoney(worstCraft.value)}. Переплата ${formatPctPlain(Math.abs(worstCraft.margin), 0)}.`,
      metric: formatPct(worstCraft.margin, 0),
      action: 'Купить готовое',
      itemId: worstCraft.outputId,
      dealType: 'craft',
    })
  }
  if (bestProcess) {
    push({
      tone: 'good',
      kind: 'process',
      title: `${bestProcess.name}: переработка выгодна`,
      text: `${bestProcess.materials
        .slice(0, 2)
        .map((row) => row.name)
        .join(' + ')} → ${bestProcess.name}. Маржа ${formatPctPlain(bestProcess.margin)} с партии.`,
      metric: `+${formatPctPlain(bestProcess.margin)}`,
      action: 'Переработать',
      itemId: bestProcess.outputId,
      dealType: 'process',
    })
  }
  if (bestFlip) {
    push({
      tone: 'good',
      kind: 'flip',
      title: `${bestFlip.name}: спред ${formatPctPlain(bestFlip.spread, 0)}`,
      text: `Купить за ${formatMoney(bestFlip.cost)}, выставить за ${formatMoney(bestFlip.value)}. Прибыль ${formatSignedMoney(bestFlip.profit)}.`,
      metric: `+${formatMoney(bestFlip.profit)}`,
      action: 'Купить и продать',
      itemId: bestFlip.outputId,
      dealType: 'flip',
    })
  }
  if (consumableGain) {
    push({
      tone: 'info',
      kind: 'trend',
      title: `${consumableGain.item.name}: спрос на расходники`,
      text: `Цена ${formatPct(consumableGain.change7)} ${weekPhrase} и ${formatPct(consumableGain.change30)} ${monthPhrase}. Обновлений ${formatNum(consumableGain.updates7)}/нед.`,
      metric: formatPct(consumableGain.change7),
      action: 'Закупить',
      itemId: consumableGain.item.id,
    })
  }
  if (badProcess) {
    push({
      tone: 'warn',
      kind: 'process',
      title: `${badProcess.name}: переработка в минус`,
      text: `Себестоимость ${formatMoney(badProcess.cost)} выше рынка на ${formatMoney(Math.abs(badProcess.profit))}. Берите готовое.`,
      metric: formatPct(badProcess.margin, 0),
      action: 'Купить на рынке',
      itemId: badProcess.outputId,
      dealType: 'process',
    })
  }
  if (recipeGain) {
    push({
      tone: 'info',
      kind: 'trend',
      title: `${recipeGain.item.name}: рецепт дорожает`,
      text: `${formatPct(recipeGain.change30)} ${monthPhrase}. Крафт предмета становится дороже — следите за спредом с готовым.`,
      metric: formatPct(recipeGain.change30),
      action: 'Наблюдать',
      itemId: recipeGain.item.id,
    })
  }

  // Таблица движений: лидеры и аутсайдеры рынка, крайние точки категорий и
  // предметы из сигналов. Так в таблице есть и рост, и падение, а клик по
  // сигналу-тренду всегда находит свою строку.
  const tableIds = new Set<number>()
  allTrendRows.slice(0, 80).forEach((row) => tableIds.add(row.id))
  allTrendRows.slice(-40).forEach((row) => tableIds.add(row.id))
  for (const category of categories) {
    const rows = allTrendRows.filter((row) => row.category === category.key)
    rows.slice(0, 3).forEach((row) => tableIds.add(row.id))
    rows.slice(-3).forEach((row) => tableIds.add(row.id))
  }
  for (const signal of signals) {
    if (signal.kind === 'trend') tableIds.add(signal.itemId)
  }
  const trendRows = allTrendRows
    .filter((row) => tableIds.has(row.id))
    .sort((a, b) => b.change7 - a.change7 || a.name.localeCompare(b.name, 'ru'))

  // В список возможностей кладём только прибыльные крафты, переработку и
  // флипы. Убыточные расчёты остаются в craftByOutput/processByOutput: на них
  // ведут сигналы и строки «Аналитики» («дешевле купить готовое» и т. п.).
  const selectedCraftIds = new Set<number>()
  craftList
    .filter((row) => row.profit > 0)
    .slice(0, 90)
    .forEach((row) => selectedCraftIds.add(row.outputId))
  craftList
    .filter((row) => row.profit > 1_000_000)
    .slice()
    .sort((a, b) => b.margin - a.margin)
    .slice(0, 25)
    .forEach((row) => selectedCraftIds.add(row.outputId))
  // Алхимия и расходники — отдельной колонкой: иначе дешёвые крафты
  // вытесняются из верхушки дорогой экипировкой и не попадают в «Возможности».
  craftList
    .filter(
      (row) =>
        row.profit > 0 && categoryOf(byId.get(row.outputId)) === 'consumables',
    )
    .slice(0, 30)
    .forEach((row) => selectedCraftIds.add(row.outputId))
  for (const row of trendRows) {
    const craft = craftByOutput.get(row.id)
    if (craft && craft.profit > 0) selectedCraftIds.add(craft.outputId)
  }
  const deals: Deal[] = [
    ...craftList.filter((row) => row.profit > 0 && selectedCraftIds.has(row.outputId)),
    ...processing.filter((row) => row.profit > 0),
    ...flips,
  ]

  return {
    generatedAt: now,
    labels,
    updatedAt,
    observedDays,
    heatBlockDays,
    heatSpanDays,
    categories,
    dynamics,
    index,
    indexChange7: seriesChange(index, 7),
    indexChange30: seriesChange(index, 30),
    items: statsById,
    trends: { rows: trendRows, gainers, losers },
    heatmap,
    demand: demand.rows,
    demandNote: demand.note,
    crafts: craftList,
    craftByOutput,
    processing,
    processByOutput,
    flips,
    flipByOutput,
    deals,
    signals,
    counts: {
      craftTotal: craftList.length,
      craftPositive: positiveCrafts.length,
      processTotal: processing.length,
      processPositive: processing.filter((row) => row.profit > 0).length,
      flipCount: flips.length,
      trendCount: trendRows.length,
    },
  }
}

/** Сделка по предмету: сначала крафт, затем переработка, затем флип. */
export function dealForItem(
  analytics: MarketAnalytics,
  itemId: number,
  type?: DealType,
): Deal | null {
  if (type === 'craft') return analytics.craftByOutput.get(itemId) ?? null
  if (type === 'process') return analytics.processByOutput.get(itemId) ?? null
  if (type === 'flip') return analytics.flipByOutput.get(itemId) ?? null
  return (
    analytics.craftByOutput.get(itemId) ??
    analytics.processByOutput.get(itemId) ??
    analytics.flipByOutput.get(itemId) ??
    null
  )
}
