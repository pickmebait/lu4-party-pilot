/*
 * Рынок: данные, цены и история.
 *
 * Справочник рынка — статический public/market.json: он собран из каталога
 * предметов и дроп-базы и не меняется, пока не пересобран. Цены, история и
 * избранное живут в базе пати (Db.market) и синхронизируются вместе с ней.
 */

import { useCallback, useEffect, useMemo } from 'react'
import type { MarketPriceSide } from '@/types'
import { ARMOR_TYPE_LABELS } from '@/types'
import {
  mergeMarketState,
  removeMarketPrice,
  setMarketPrice,
  toggleMarketChestPrice,
  toggleMarketFavorite,
  useDb,
} from './store'
import { siteAsset } from './assets'
import { userTimeZone } from './timezone'

const DAY = 86_400_000
const PRICE_KEY = 'lu4.market.prices.v2'
const FAV_KEY = 'lu4.market.favorites.v1'
const MARKET_URL = siteAsset('market.json')

export interface MarketRecipeLink {
  id: number | null
  name: string
  grade: string | null
  icon: string | null
  url: string | null
  amount: number | null
  /** Тип ссылки в рецепте: материал, рецепт или альтернативный рецепт. */
  kind?: string | null
}

/** Рецепт крафта: что нужно, что получается и сколько стоит по MP. */
export interface MarketRecipe {
  level: number | null
  mp: number | null
  successRate: number | null
  /** Шанс, что при успешном крафте выйдет редкая версия предмета (B/A рецепты). */
  rareChance?: number | null
  /** Редкий результат крафта — альтернатива обычному (например, «Keshanberk - Destruction»). */
  rareResult?: MarketRecipeLink | null
  ingredients: MarketRecipeLink[]
  result: MarketRecipeLink | null
  source?: { id?: number | null; name?: string | null; url?: string | null } | null
  /** Устаревший вариант рецепта (например, A Grade 100%): в витрине скрыт. */
  hidden?: boolean
}

export interface MarketSource {
  page?: string
  scrapedAt?: string
}

export interface MarketItem {
  id: number
  name: string
  grade: string
  icon: string
  url?: string
  /** Стоимость продажи NPC из выкачанных карточек вики; null/нет — данных нет. */
  npcPrice?: number | null
  /** «Кол-во кристаллов» из карточки вики: сколько кристаллов даёт предмет. */
  crystalCount?: number | null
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
  source: string | MarketSource
  catalog: boolean
  note: string | null
  /** Скрыт из витрины рынка (данные остаются в базе на будущее). */
  hidden?: boolean
  hiddenReason?: string
  /** Первый (обычно 100%) рецепт предмета, если он крафтится. */
  recipe?: MarketRecipe | null
  /** Второй вариант рецепта: 70% или альтернативный набор. */
  recipeVariants?: MarketRecipe[] | null
  /** Бонус конкретного редкого варианта: H/L/M, щита или бижутерии. */
  rareEffect?: { name?: string; description?: string } | null
  /** Возможные редкие бонусы базового оружия. */
  rareEffects?: { name?: string; description?: string }[] | null
  /** Доступные эффекты Soul Crystal. */
  saEffects?: { name?: string; description?: string }[] | null
  /** Общий бонус SA, не зависящий от цвета кристалла. */
  saCommon?: { name?: string; description?: string } | null
  /** Бонус модификации оружия (+4). */
  enchantBonuses?: { mod: number; description: string }[] | null
  /** Варианты с уже вставленным Soul Crystal. */
  soulCrystals?: MarketSoulCrystal[] | null
  saVariantIds?: number[] | null
  /** Для отдельной страницы SA-варианта: базовый предмет и эффект. */
  saParent?: number | null
  saEffect?: { name?: string; description?: string } | null
  saRequires?: { id: number | null; name: string; amount: number | null }[] | null
  atkPhys?: number | null
  atkMag?: number | null
  physDef?: number | null
  mDef?: number | null
  mpIncrease?: number | null
  armorItemType?: string | null
  armorType?: string | null
  fullbody?: boolean | null
  weaponType?: string | null
  jewelryType?: string | null
  /** Бонусы эпической бижутерии: показываются как бонусы сета. */
  epicBonuses?: string[] | null
  /** Инкрустация: опция, уровень и признак редкого варианта Foundation. */
  inlay?: MarketInlay | null
  /** Стоимость распечатки запечатанного предмета (пост вики 616). */
  unseal?: MarketUnsealCost | null
  twoHanded?: boolean | null
  dual?: boolean | null
}

/** Альтернативная распечатка алхимией: катализатор и адена. */
export interface MarketUnsealAlternative {
  catalyst: number
  adena: number
}

/** Стоимость распечатки запечатанного предмета: кристаллы A/B и адена. */
export interface MarketUnsealCost {
  a: number
  b: number
  adena: number
  /** Альтернативный вариант: Gilded Unsealing Catalyst Tier A + адена. */
  alternative?: MarketUnsealAlternative | null
}

/** Вариант распечатки запечатанного предмета. */
export type UnsealOption = 'crystals' | 'alchemy'

/** Gilded Unsealing Catalyst Tier A — катализатор алхимической распечатки. */
export const UNSEAL_CATALYST_ID = 39649
export const UNSEAL_CATALYST_NAME = 'Gilded Unsealing Catalyst Tier A'

/** Стоимость распечатки сета для обычных и редких частей. */
export interface MarketUnsealSetCost {
  base: MarketUnsealCost
  rare: MarketUnsealCost
}

/** Умение опции инкрустации (из поста 803). */
export interface MarketInlaySkill {
  name: string
  level?: string | null
  icon?: string | null
  url?: string | null
  description?: string | null
}

/** Бонусы одного уровня опции инкрустации. */
export interface MarketInlayLevel {
  level: number
  label?: string | null
  bonuses: string[]
  skill?: MarketInlaySkill | null
}

/** Опция инкрустации: «Wizard: Overload» и её уровни 1–2. */
export interface MarketInlayOption {
  name: string
  group?: string | null
  option?: string | null
  classes?: string[] | null
  levels: MarketInlayLevel[]
}

/** Описание инкрустации комплекта: инкрустируемая вещь и список опций. */
export interface MarketInlaySet {
  base: string
  baseId: number | null
  options: MarketInlayOption[]
}

/** Ссылка предмета-инкрустации на опцию своего комплекта. */
export interface MarketInlay {
  setId: string
  base: string
  baseId: number | null
  option: string
  group?: string | null
  optionIndex?: number | null
  level: number
  /** Foundation — редкий вариант инкрустации. */
  foundation: boolean
}

export interface MarketSoulCrystal {
  id: number
  name: string
  additional: string | null
  icon: string | null
  url: string | null
  requirements: { id: number | null; name: string; amount: number | null }[]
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
  /** Инкрустации комплекта: базовый предмет и опции с бонусами по уровням. */
  inlays?: MarketInlaySet | null
  /** Стоимость распечатки сета: обычные и редкие части (пост вики 616). */
  unseal?: MarketUnsealSetCost | null
  isEpic: boolean
  itemCount: number
  baseCount: number
  rareCount: number
  inlayCount?: number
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

/** Продажа или скупка. */
export type PriceSide = MarketPriceSide

export interface PriceEntry {
  id: string
  price: number
  at: number
  /** У старых записей поля нет — это цена продажи. */
  side?: PriceSide
  /** Запись-сундучок: цена продажи равна полной цене продажи NPC. */
  source?: 'chest'
}

/** Сторона записи с учётом старых данных без поля `side`. */
export const priceSideOf = (entry: PriceEntry): PriceSide =>
  entry.side === 'buy' ? 'buy' : 'sale'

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
  resources: 'Ресурсы',
  enchant: 'Заточки',
  consumable: 'Расходники',
  alchemy: 'Алхимия',
  skills: 'Умения',
  craft: 'Крафт',
  donate: 'Донат',
}

export const TOP_ICONS: Record<string, string> = {
  equipment: '⚔',
  resources: '⛏',
  enchant: '✦',
  consumable: '⚗',
  alchemy: '⚗',
  skills: '✧',
  craft: '⚒',
  donate: '◆',
}

export const GROUP_ORDER: Record<string, string[]> = {
  equipment: ['Оружие', 'Броня', 'Бижутерия'],
  resources: ['Ресурсы', 'Кристаллы', 'Кузница'],
  enchant: ['Заточки'],
  consumable: [
    'Соски',
    'Банки',
    'Свитки',
    'Краски',
    'Ключи',
    'Life Stone',
    'Soul Crystal',
    'Стрелы',
    'Другое',
  ],
  alchemy: ['Алхимия'],
  skills: ['Эпические', 'Баф слот', 'Книги', 'Амулеты', 'Чертежи'],
  craft: ['Рецепты', 'Куски'],
  donate: ['Донат'],
}

/**
 * Подкатегории, которые показываем в дереве и списке категорий.
 *
 * У ресурсов это уровни крафта: 0 — сырьё, которое не крафтится, 1 — делается
 * из ресурсов 0 уровня, 2 — из ресурсов 1 уровня и так далее. Уровни считает
 * scripts/group-market-resources.mjs по рецептам, а не человек по памяти.
 */
export const SUB_ORDERS: Record<string, string[]> = {
  'resources/Ресурсы': ['Уровень 0', 'Уровень 1', 'Уровень 2', 'Уровень 3', 'Уровень 4'],
  'enchant/Заточки': ['D-Grade', 'C-Grade', 'B-Grade', 'A-Grade'],
  'alchemy/Алхимия': ['Сундуки', 'Tier D', 'Tier C', 'Tier B', 'Tier A', 'Tier M'],
  'donate/Донат': ['Руны', 'Валюта'],
}

export const KIND_TABS = [
  { key: 'base', label: 'Распечатанное' },
  { key: 'rare', label: 'Рарное' },
  { key: 'sealed', label: 'Запечатанное' },
  { key: 'inlay', label: 'Инкрустации' },
  { key: 'recipe', label: 'Рецепты' },
  { key: 'part', label: 'Куски' },
] as const

/**
 * Вид предметов в общем списке «Экипировка → Все».
 *
 * В отличие от брони и бижутерии здесь есть «Все» — все вещи экипировки
 * сразу, — и плоский список SA-оружия: он относится к той же экипировке, но
 * в остальных группах SA-фильтр не нужен.
 */
export const ALL_EQUIPMENT_KIND_TABS = [
  { key: 'all', label: 'Все' },
  { key: 'base', label: 'Распечатанное' },
  { key: 'rare', label: 'Рарное' },
  { key: 'sealed', label: 'Запечатанное' },
  { key: 'inlay', label: 'Инкрустации' },
  { key: 'sa', label: 'SA' },
  { key: 'recipe', label: 'Рецепты' },
  { key: 'part', label: 'Куски' },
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

type PieceSlot =
  | 'helmet'
  | 'full'
  | 'top'
  | 'bottom'
  | 'gloves'
  | 'boots'
  | 'shield'
  | 'earring'
  | 'necklace'
  | 'ring'

const PIECE_SLOT_LABEL: Record<PieceSlot, string> = {
  helmet: 'Шлем',
  full: 'Тело (двойное)',
  top: 'Верх тело',
  bottom: 'Низ тело',
  gloves: 'Перчатки',
  boots: 'Ботинки',
  shield: 'Щит',
  earring: 'Серьга',
  necklace: 'Ожерелье',
  ring: 'Кольцо',
}

const PIECE_SLOT_RANK: Record<PieceSlot, number> = {
  helmet: 10,
  full: 20,
  top: 30,
  bottom: 40,
  gloves: 50,
  boots: 60,
  shield: 65,
  necklace: 10,
  earring: 20,
  ring: 30,
}

/**
 * Слот предмета. У рецептов и кусков нет `slot`, поэтому слот приходится
 * восстанавливать по названию: «Plate Armor Pattern» — тело, «Circlet Design» —
 * шлем, «Gauntlets Design» — перчатки. Иначе куски с нераспознанным слотом
 * получают общий ранг и встают после ботинок.
 */
function pieceSlot(item: MarketItem): PieceSlot | null {
  if (item.armorItemType === 'helmet' || item.slot === 'head') return 'helmet'
  if (item.armorItemType === 'gloves' || item.slot === 'gloves') return 'gloves'
  if (item.armorItemType === 'boots' || item.slot === 'feet') return 'boots'
  if (item.armorItemType === 'full' || item.fullbody) return 'full'
  if (item.armorItemType === 'top') return 'top'
  if (item.armorItemType === 'bottom' || item.slot === 'legs') return 'bottom'
  if (item.slot === 'l_hand') return 'shield'
  if (item.slot === 'l_ear') return 'earring'
  if (item.slot === 'neck') return 'necklace'
  if (item.slot === 'l_ring') return 'ring'

  const name = (item.name || '').toLowerCase()
  const has = (re: RegExp) => re.test(name)
  if (has(/\b(helmet|helm|circlet|hood|cap)\b/)) return 'helmet'
  if (has(/\b(gloves|gauntlets)\b/)) return 'gloves'
  if (has(/\b(boots|boot)\b/)) return 'boots'
  if (has(/\bshield\b/)) return 'shield'
  if (has(/\b(breastplate|shirt|tunic|jacket)\b/)) return 'top'
  if (has(/\b(gaiters|gaiter|leggings|pants|stockings|stocking)\b/)) return 'bottom'
  if (
    has(
      /\b(robe|leather armor|plate armor|half plate|mail|composite armor|armor of nightmare)\b/,
    )
  ) {
    return 'full'
  }
  if (has(/\bearrings?\b/)) return 'earring'
  if (has(/\bnecklace\b/)) return 'necklace'
  if (has(/\bring\b/)) return 'ring'
  return null
}

/** Подпись части сета в том порядке, в котором её ждёт игрок. */
export function pieceLabel(item: MarketItem): string {
  const slot = pieceSlot(item)
  return slot ? PIECE_SLOT_LABEL[slot] : ''
}

/** Порядок предметов в карточке сета: шлем → тело → перчатки → ботинки → щит. */
export function pieceRank(item: MarketItem): number {
  const slot = pieceSlot(item)
  let rank = slot ? PIECE_SLOT_RANK[slot] : 0
  if (!rank) {
    if (item.kind === 'recipe' || item.kind === 'recipe-other') rank = 80
    else if (item.kind === 'part') rank = 85
    else rank = 90
  }
  // Внутри одного слота сначала рецепт, затем кусок.
  if (item.kind === 'recipe' || item.kind === 'recipe-other') rank += 0.1
  if (item.kind === 'part') rank += 0.2
  return rank
}

const SET_TYPE_NAME: Record<string, string> = {
  heavy: 'Heavy',
  light: 'Light',
  magic: 'Magic',
}

/**
 * Название сета для человека: у брони принадлежность стоит в самом названии,
 * иначе три варианта одного сета не отличить в списке и выпадающем меню.
 */
export function setDisplayName(set: MarketSet): string {
  if (set.group !== 'Броня' || !set.types?.length) return set.name
  const type = SET_TYPE_NAME[set.types[0]]
  if (!type) return set.name
  if (/\bSet$/.test(set.name)) {
    // «Magic Set» уже несёт тип в названии — второй раз не добавляем.
    if (new RegExp(`\\b${type} Set$`).test(set.name)) return set.name
    return set.name.replace(/\s+Set$/, ` ${type} Set`)
  }
  return `${set.name} · ${type} Set`
}

/**
 * Подпись комплекта для ячейки снаряжения.
 *
 * У тяжёлой, лёгкой и магической версии одного комплекта совпадает имя,
 * поэтому вариант показываем рядом. У шлема, который входит сразу в три
 * варианта, вместо типа стоит число вариантов. Бижутерия к комплектам
 * персонажей не относится — для неё подписи нет.
 */
export function setLabel(item: MarketItem): string {
  if (!item.set || item.type === 'Jewelry' || !item.setTypes?.length) return ''
  if (item.setTypes.length > 1) return `${item.set} · ${item.setTypes.length} варианта`
  const type = ARMOR_TYPE_LABELS[item.setTypes[0]]
  return type ? `${item.set} · ${type}` : item.set
}

const KIND_LABEL: Record<string, string> = {
  rare: 'рар',
  plus4: 'заточка +4',
  inlay: 'инкрустация',
  recipe: 'рецепт',
  'recipe-other': 'рецепт',
  part: 'кусок',
  material: 'материал',
  currency: 'валюта',
  sa: 'SA',
}

const ARMOR_TYPE_LABEL: Record<string, string> = {
  heavy: 'тяжёлый',
  light: 'лёгкий',
  magic: 'магический',
}

const SOURCE_LABEL: Record<string, string> = {
  catalog: 'Каталог',
  plus4: 'Заточка +4',
  loot: 'Дроп-база',
  rare: 'Rare-дроп',
  recipe: 'Рецепт',
  ingredient: 'Ингредиент',
  sealed: 'Sealed-деталь',
  inlay: 'Инкрустация',
  embedded: 'Ссылка из рецепта',
  material: 'Материал',
  sa: 'Soul Crystal',
  unidentified: 'Unidentified',
  donate: 'Донат',
}

const priceFormat = new Intl.NumberFormat('ru-RU')

/** Верхняя граница цены: 12 разрядов, дальше поле только ломало бы вёрстку. */
export const MAX_PRICE = 999_999_999_999

let marketCache: MarketData | null = null
let marketPromise: Promise<MarketData> | null = null
let marketFetchedAt = 0
/** Небольшой кэш на время переключения вкладок; при открытии раздела данные обновляются. */
const MARKET_TTL = 30_000

/** Загружает справочник рынка и обновляет его, если кэш устарел. */
export function loadMarketData(force = false): Promise<MarketData> {
  if (!force && marketCache && Date.now() - marketFetchedAt < MARKET_TTL) {
    return Promise.resolve(marketCache)
  }
  if (!marketPromise) {
    marketPromise = fetch(MARKET_URL, { cache: 'no-cache' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json() as Promise<MarketData>
      })
      .then((data) => {
        const sourceItems = Array.isArray(data.items) ? data.items : []
        const items: MarketItem[] = []
        for (const item of sourceItems) {
          if (item.hidden) continue
          const recipes = [
            item.recipe,
            ...(item.recipeVariants ?? []),
          ].filter((recipe): recipe is MarketRecipe => Boolean(recipe))
          const visibleRecipes = recipes.filter((recipe) => !recipe.hidden)
          if (visibleRecipes.length === recipes.length) {
            items.push(item)
            continue
          }
          const next: MarketItem = { ...item }
          if (visibleRecipes.length) {
            next.recipe = visibleRecipes[0]
            if (visibleRecipes.length > 1) next.recipeVariants = visibleRecipes.slice(1)
            else delete next.recipeVariants
          } else {
            delete next.recipe
            delete next.recipeVariants
          }
          items.push(next)
        }
        const visible =
          items.length === sourceItems.length
            ? data
            : {
                ...data,
                items,
                counts: {
                  ...data.counts,
                  displayed: items.length,
                  hidden: sourceItems.length - items.length,
                },
              }
        marketCache = visible
        marketFetchedAt = Date.now()
        return visible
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

/**
 * Дата цены в поясе пользователя.
 *
 * `at` — момент (epoch-ms), а не московские стенные часы: цена записывается
 * в тот миг, когда её увидели, и от пояса машины не зависит. Показываем её
 * теми же часами, что и расписание с рейдами, — пояс можно передать явно,
 * чтобы проверка не зависела от часов машины.
 */
// Кэш форматтеров: toLocaleDateString каждый раз собирает новый Intl-форматтер,
// а в списках рынка дата считается для каждой строки при каждом рендере.
const shortDateFormatters = new Map<string, Intl.DateTimeFormat>()
const shortDateTimeFormatters = new Map<string, Intl.DateTimeFormat>()

function shortDateFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = shortDateFormatters.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('ru-RU', {
      day: '2-digit',
      month: 'short',
      year: '2-digit',
      timeZone,
    })
    shortDateFormatters.set(timeZone, formatter)
  }
  return formatter
}

function shortDateTimeFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = shortDateTimeFormatters.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      timeZone,
    })
    shortDateTimeFormatters.set(timeZone, formatter)
  }
  return formatter
}

export function formatDate(at: number | null | undefined, timeZone = userTimeZone()): string {
  if (!at) return '—'
  return shortDateFormatter(timeZone)
    .format(new Date(at))
    .replace(/\s*г\.$/, '')
}

export function formatDateTime(at: number | null | undefined, timeZone = userTimeZone()): string {
  if (!at) return '—'
  return shortDateTimeFormatter(timeZone).format(new Date(at))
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

export { displayName, prettyName } from './market-text'

export function assetUrl(icon: string | null | undefined): string {
  return siteAsset(icon)
}

export function iconUrl(item: MarketItem): string {
  return assetUrl(item.icon)
}

/** Итог распечатки в адене: кристаллы A/B по ценам рынка плюс адена. */
export function unsealCostInAdena(
  cost: MarketUnsealCost | null | undefined,
  priceA: number | null | undefined,
  priceB: number | null | undefined,
): number | null {
  if (!cost || priceA == null || priceB == null) return null
  return cost.a * priceA + cost.b * priceB + cost.adena
}

/** Итог альтернативной распечатки алхимией: катализатор по цене рынка плюс адена. */
export function unsealAlternativeInAdena(
  alternative: MarketUnsealAlternative | null | undefined,
  catalystPrice: number | null | undefined,
): number | null {
  if (!alternative || catalystPrice == null) return null
  return alternative.catalyst * catalystPrice + alternative.adena
}

/**
 * Какой вариант распечатки выгоднее. null — если хотя бы одной цены нет
 * или оба варианта стоят одинаково.
 */
export function cheaperUnsealOption(
  crystalTotal: number | null | undefined,
  alchemyTotal: number | null | undefined,
): UnsealOption | null {
  if (crystalTotal == null || alchemyTotal == null) return null
  if (crystalTotal === alchemyTotal) return null
  return alchemyTotal < crystalTotal ? 'alchemy' : 'crystals'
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

/** Подпись класса инкрустации: «sorcerer» → «Sorcerer». */
const INLAY_CLASS_LABEL: Record<string, string> = {
  abysswalker: 'Abyss Walker',
  bishop: 'Bishop',
  bladedancer: 'Bladedancer',
  bountyhunter: 'Bounty Hunter',
  darkavenger: 'Dark Avenger',
  destroyer: 'Destroyer',
  elementalsummoner: 'Elemental Summoner',
  elvenelder: 'Elven Elder',
  gladiator: 'Gladiator',
  hawkeye: 'Hawkeye',
  necromancer: 'Necromancer',
  overlord: 'Overlord',
  paladin: 'Paladin',
  phantomranger: 'Phantom Ranger',
  phantomsummoner: 'Phantom Summoner',
  plainswalker: 'Plainswalker',
  prophet: 'Prophet',
  shillienelder: 'Shillien Elder',
  shillienknight: 'Shillien Knight',
  silverranger: 'Silver Ranger',
  sorcerer: 'Sorcerer',
  spellhowler: 'Spellhowler',
  spellsinger: 'Spellsinger',
  swordsinger: 'Swordsinger',
  templeknight: 'Temple Knight',
  terramancer: 'Terramancer',
  treasurehunter: 'Treasure Hunter',
  tyrant: 'Tyrant',
  warcryer: 'Warcryer',
  warlock: 'Warlock',
  warlord: 'Warlord',
  warsmith: 'Warsmith',
}

export function inlayClassLabel(slug: string): string {
  const key = String(slug || '').toLowerCase()
  return INLAY_CLASS_LABEL[key] || slug
}

/** Подпись уровня инкрустации: «Ур. 1» из данных опции или по номеру. */
export function inlayLevelLabel(level: number, label?: string | null): string {
  return label || `Ур. ${level}`
}

export function setItemMeta(item: MarketItem): string {
  const bits: string[] = []
  if (item.top === 'craft') {
    const part = pieceLabel(item)
    if (part) bits.push(part.toLowerCase())
  } else if (item.slot && SLOT_LABEL[item.slot]) {
    bits.push(SLOT_LABEL[item.slot])
  }
  if (KIND_LABEL[item.kind]) bits.push(KIND_LABEL[item.kind])
  return bits.filter(Boolean).join(' · ') || item.typeText || ''
}

function typeHint(item: MarketItem): string {
  // У крафта подпись «Крафт / Куски» дублирует саму группу «Куски».
  if (item.top === 'craft') return ''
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
    else if (item.kind === 'inlay') bits.push(item.isRare ? 'Foundation' : 'инкрустация')
    else if (item.kind === 'plus4') bits.push('+4')
    else if (item.kind === 'recipe' || item.kind === 'recipe-other') bits.push('рецепт')
    else if (item.kind === 'part') bits.push('кусок')
    else if (item.kind === 'sa') bits.push('SA')
    bits.push(itemGrade(item))
    return bits.filter(Boolean).join(' · ')
  }
  const bits = [item.group]
  if (item.sub && item.sub !== item.group && item.sub !== item.grade) bits.push(item.sub)
  const type = typeHint(item)
  if (type) bits.push(type)
  return bits.filter(Boolean).join(' · ') || `#${item.id}`
}

export const sourceLabel = (item: MarketItem): string => {
  if (typeof item.source === 'string' && SOURCE_LABEL[item.source]) {
    return SOURCE_LABEL[item.source]
  }
  if (item.kind === 'recipe' || item.kind === 'recipe-other') return 'Рецепт'
  if (item.kind === 'part') return 'Ингредиент'
  if (item.recipe) return 'Крафт'
  if (item.source && typeof item.source === 'object') return 'Справочник'
  return 'База рынка'
}

/** Адрес источника: поле `url` или страница из объекта `source`. */
export function sourceUrl(item: MarketItem): string {
  if (item.url) return item.url
  if (item.source && typeof item.source === 'object' && item.source.page) {
    return item.source.page
  }
  return ''
}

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
    const inlay = item.inlay
    const hay = `${item.name} ${item.id} ${item.group} ${item.sub ?? ''} ${item.set ?? ''} ${
      item.target ?? ''
    } ${item.typeText ?? ''} ${item.rareEffect?.description ?? ''} ${
      item.saEffect?.name ?? ''
    } ${item.saEffect?.description ?? ''} ${inlay?.base ?? ''} ${
      inlay?.option ?? ''
    } ${inlay?.group ?? ''} ${inlay?.foundation ? 'foundation' : ''}`.toLowerCase()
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
  switch (mode) {
    case 'price-asc':
    case 'price-desc': {
      // Цена считается один раз на предмет, а не в каждом сравнении.
      const price = new Map<number, number>()
      for (const item of list) {
        const entries = historyOf(item.id)
        price.set(item.id, entries.length ? entries[entries.length - 1].price : -1)
      }
      const sign = mode === 'price-asc' ? 1 : -1
      list.sort((a, b) => sign * ((price.get(a.id) ?? -1) - (price.get(b.id) ?? -1)))
      break
    }
    case 'age-desc':
    case 'age-asc': {
      const days = new Map<number, number>()
      for (const item of list) {
        const s = staleOf(item.id, historyOf, now)
        days.set(item.id, s.level === 'none' ? -1 : (s.days ?? 0))
      }
      const sign = mode === 'age-asc' ? 1 : -1
      list.sort((a, b) => sign * ((days.get(a.id) ?? -1) - (days.get(b.id) ?? -1)))
      break
    }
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

/**
 * Один раз переносит цены и избранное из старых общих ключей localStorage в
 * базу текущей пати. Ключи после переноса удаляются: иначе те же данные
 * попали бы в следующую открытую пати, а рынок должен быть изолирован.
 */
function migrateLegacyMarket(items: MarketItem[]): void {
  if (typeof localStorage === 'undefined') return
  const prices = readPrices().prices
  const favorites = [...readFavorites(items)]
  /*
   * Ключи убираем всегда, даже если данных нет: пустые записи от прежней
   * версии не должны переезжать в следующую открытую пати.
   */
  try {
    localStorage.removeItem(PRICE_KEY)
    localStorage.removeItem(FAV_KEY)
  } catch {
    // Хранилище может быть недоступно — тогда и переносить нечего.
  }
  if (!Object.keys(prices).length && !favorites.length) return
  mergeMarketState({ prices, favorites })
}

/** Как получаем ресурс по выбранной цене: покупаем на рынке или крафтим. */
export type EffectivePriceMode = 'buy' | 'craft'

export interface EffectivePrice {
  /** Цена за 1 шт.: минимальная из рыночной и стоимости крафта. */
  price: number
  /** Что именно выбрано для этой цены. */
  mode: EffectivePriceMode
  /** Последняя цена продажи на рынке, если она есть. */
  marketPrice: number | null
  /** Ожидаемая стоимость крафта из ингредиентов, если она считается. */
  craftPrice: number | null
}

export interface EffectiveCraftIngredient {
  id: number | null
  name: string
  icon: string | null
  grade: string | null
  kind: string | null
  amount: number
  unitPrice: number
  sum: number
  mode: EffectivePriceMode | 'adena'
  marketPrice: number | null
  craftPrice: number | null
  /** Вложенный путь, если ингредиент дешевле скрафтить. */
  craft: EffectiveCraft | null
}

/** Разбивка стоимости крафта на ингредиенты одной попытки. */
export interface EffectiveCraft {
  chance: number
  /** Сколько единиц выходит за одну попытку. */
  amount: number
  /** Стоимость ингредиентов одной попытки до учёта шанса. */
  attemptCost: number
  /** Себестоимость одной единицы: попытка / шанс / выход. */
  unitCost: number
  ingredients: EffectiveCraftIngredient[]
}

export interface EffectivePriceDetails extends EffectivePrice {
  /** Выбранный рецепт и его вложенный состав (если предмет крафтится). */
  craft: EffectiveCraft | null
}

const isAdenaLink = (link: Pick<MarketRecipeLink, 'id' | 'name'>): boolean =>
  (link.id != null && Number(link.id) === 57) || /^adena$/i.test(link.name)

/**
 * То же, что createEffectivePriceResolver, но с полной разбивкой крафта:
 * для каждого ингредиента видно, что дешевле — купить или скрафтить, и из
 * чего складывается крафт на каждом уровне вложенности.
 */
export function createEffectivePriceDetails(
  itemsById: Map<number, MarketItem>,
  marketPriceOf: (id: number) => number | null,
  itemsByName?: Map<string, MarketItem>,
): (item: MarketItem) => EffectivePriceDetails | null {
  const byName = itemsByName ?? new Map<string, MarketItem>()
  if (!itemsByName) {
    for (const item of itemsById.values()) {
      if (!byName.has(item.name)) byName.set(item.name, item)
    }
  }
  const cache = new Map<number, EffectivePriceDetails | null>()

  function targetOf(link: Pick<MarketRecipeLink, 'id' | 'name'>): MarketItem | null {
    if (link.id != null) {
      const byId = itemsById.get(Number(link.id))
      if (byId) return byId
    }
    return byName.get(link.name) ?? null
  }

  function craftOf(item: MarketItem, stack: Set<number>): EffectiveCraft | null {
    if (stack.has(item.id)) return null
    const recipes: MarketRecipe[] = []
    for (const recipe of [item.recipe, ...(item.recipeVariants ?? [])]) {
      const result = recipe?.result
      if (!recipe || !result || !recipe.ingredients?.length) continue
      if (result.id != null) {
        // Рецепт-предмет хранит чужой результат — крафтом самого рецепта он не является.
        if (Number(result.id) !== item.id) continue
      } else if (result.name !== item.name) {
        continue
      }
      recipes.push(recipe)
    }
    if (!recipes.length) return null

    const next = new Set(stack)
    next.add(item.id)
    let best: EffectiveCraft | null = null

    for (const recipe of recipes) {
      let total = 0
      let complete = true
      const ingredients: EffectiveCraftIngredient[] = []
      for (const link of recipe.ingredients) {
        const amount = Math.max(1, Number(link.amount) || 1)
        if (isAdenaLink(link)) {
          total += amount
          ingredients.push({
            id: link.id ?? 57,
            name: link.name,
            icon: link.icon ?? null,
            grade: link.grade ?? null,
            kind: link.kind ?? null,
            amount,
            unitPrice: 1,
            sum: amount,
            mode: 'adena',
            marketPrice: null,
            craftPrice: null,
            craft: null,
          })
          continue
        }
        const target = targetOf(link)
        const info = target ? resolveItem(target, next) : null
        if (!info || info.price <= 0) {
          complete = false
          break
        }
        const sum = info.price * amount
        total += sum
        ingredients.push({
          id: link.id ?? target?.id ?? null,
          name: link.name,
          icon: link.icon ?? target?.icon ?? null,
          grade: link.grade ?? target?.grade ?? null,
          kind: link.kind ?? target?.kind ?? null,
          amount,
          unitPrice: info.price,
          sum,
          mode: info.mode,
          marketPrice: info.marketPrice,
          craftPrice: info.craftPrice,
          // Вложенный путь нужен только когда крафт действительно дешевле.
          craft: info.mode === 'craft' ? info.craft : null,
        })
      }
      if (!complete || total <= 0) continue
      const chance = Math.min(1, Math.max(0.01, (recipe.successRate ?? 100) / 100))
      const output = Math.max(1, Number(recipe.result?.amount) || 1)
      const unitCost = total / chance / output
      if (unitCost > 0 && (!best || unitCost < best.unitCost)) {
        best = {
          chance,
          amount: output,
          attemptCost: total,
          unitCost,
          ingredients,
        }
      }
    }
    return best
  }

  function resolveItem(item: MarketItem, stack: Set<number>): EffectivePriceDetails | null {
    const topLevel = stack.size === 0
    if (topLevel && cache.has(item.id)) return cache.get(item.id) ?? null
    const rawMarket = marketPriceOf(item.id)
    const marketPrice = rawMarket != null && rawMarket > 0 ? rawMarket : null
    const craft = craftOf(item, stack)
    const craftPrice = craft?.unitCost ?? null
    let result: EffectivePriceDetails | null = null
    if (marketPrice != null && craftPrice != null) {
      // При равенстве (в пределах адены) проще купить готовое.
      result =
        craftPrice < marketPrice - 0.01
          ? { price: craftPrice, mode: 'craft', marketPrice, craftPrice, craft }
          : { price: marketPrice, mode: 'buy', marketPrice, craftPrice, craft }
    } else if (marketPrice != null) {
      result = { price: marketPrice, mode: 'buy', marketPrice, craftPrice: null, craft }
    } else if (craftPrice != null) {
      result = { price: craftPrice, mode: 'craft', marketPrice: null, craftPrice, craft }
    }
    if (topLevel) cache.set(item.id, result)
    return result
  }

  return (item) => resolveItem(item, new Set())
}

export interface RecipeMarketCost {
  /** Сумма цен ингредиентов одной попытки по эффективным ценам. */
  attemptCost: number
  /** Ожидаемая стоимость с учётом шанса успеха (за попытку / шанс). */
  expectedCost: number
}

/**
 * Общая цена рецепта по рынку.
 *
 * Цена каждого ингредиента — эффективная: если предмет дешевле скрафтить,
 * берётся стоимость его крафта (её уже посчитал createEffectivePriceDetails).
 * Если хотя бы у одного ингредиента цены нет, общей цены тоже нет. В extras
 * передают дополнительные покупки вроде страницы рецепта для экипировки A/B.
 */
export function recipeMarketCost(
  recipe: Pick<MarketRecipe, 'ingredients' | 'successRate'>,
  unitPriceOfLink: (link: MarketRecipeLink) => number | null,
  extras: readonly (number | null)[] = [],
): RecipeMarketCost | null {
  let total = 0
  let rows = 0
  for (const price of extras) {
    rows += 1
    if (price == null || !Number.isFinite(price) || price < 0) return null
    total += price
  }
  for (const link of recipe.ingredients) {
    rows += 1
    const price = unitPriceOfLink(link)
    if (price == null || !Number.isFinite(price) || price < 0) return null
    total += price * Math.max(1, Number(link.amount) || 1)
  }
  if (!rows || total <= 0) return null
  const chance = Math.min(100, Math.max(1, recipe.successRate ?? 100))
  return { attemptCost: total, expectedCost: Math.round(total / (chance / 100)) }
}

/**
 * Цена ресурса для расчётов в карточке: своя рыночная цена или стоимость
 * крафта из ингредиентов — что доступно и дешевле. Крафт считается рекурсивно
 * с учётом шанса успеха и количества предметов на выходе рецепта.
 */
export function createEffectivePriceResolver(
  itemsById: Map<number, MarketItem>,
  marketPriceOf: (id: number) => number | null,
  itemsByName?: Map<string, MarketItem>,
): (item: MarketItem) => EffectivePrice | null {
  const detailsOf = createEffectivePriceDetails(itemsById, marketPriceOf, itemsByName)
  const cache = new Map<number, EffectivePrice | null>()
  return (item) => {
    if (cache.has(item.id)) return cache.get(item.id) ?? null
    const info = detailsOf(item)
    const plain: EffectivePrice | null = info
      ? {
          price: info.price,
          mode: info.mode,
          marketPrice: info.marketPrice,
          craftPrice: info.craftPrice,
        }
      : null
    cache.set(item.id, plain)
    return plain
  }
}

export interface MarketStore {
  prices: PriceMap
  favorites: Set<number>
  /** История цены продажи. */
  historyOf: (id: number) => PriceEntry[]
  /** История цены скупки. */
  buyHistoryOf: (id: number) => PriceEntry[]
  priceOf: (id: number) => PriceEntry | null
  buyPriceOf: (id: number) => PriceEntry | null
  setPrice: (id: number, raw: string | number, side?: PriceSide) => number | null
  /** Сундучок: true — поставлен, false — снят, null — нет цены NPC. */
  toggleChest: (id: number, npcPrice: number | null | undefined) => boolean | null
  removeEntry: (id: number, entryId: string) => void
  toggleFavorite: (id: number) => boolean
}

/** Общий пустой список истории: его никто не мутирует на чтении. */
const EMPTY_HISTORY: PriceEntry[] = []

/**
 * Цены, история и избранное рынка.
 *
 * Состояние лежит в Db.market: оно общее для всех участников пати и
 * синхронизируется вместе с базой. localStorage остался только как источник
 * одноразового переноса старых цен.
 */
export function useMarketStore(items: MarketItem[]): MarketStore {
  const db = useDb()
  const market = db.market
  const prices = market.prices
  const favoriteIds = market.favorites

  useEffect(() => {
    migrateLegacyMarket(items)
  }, [items])

  const favorites = useMemo(() => new Set(favoriteIds), [favoriteIds])

  // Историю по каждой стороне раскладываем один раз на весь набор цен:
  // строки списка и сортировка читают её сотнями вызовов за рендер.
  const histories = useMemo(() => {
    const sale = new Map<number, PriceEntry[]>()
    const buy = new Map<number, PriceEntry[]>()
    for (const [key, entries] of Object.entries(prices)) {
      const id = Number(key)
      let saleRows: PriceEntry[] | null = null
      let buyRows: PriceEntry[] | null = null
      for (const entry of entries ?? []) {
        if (priceSideOf(entry) === 'buy') {
          if (!buyRows) buyRows = []
          buyRows.push(entry)
        } else {
          if (!saleRows) saleRows = []
          saleRows.push(entry)
        }
      }
      if (saleRows) {
        saleRows.sort((a, b) => a.at - b.at)
        sale.set(id, saleRows)
      }
      if (buyRows) {
        buyRows.sort((a, b) => a.at - b.at)
        buy.set(id, buyRows)
      }
    }
    return { sale, buy }
  }, [prices])

  const historyOf = useCallback(
    (id: number): PriceEntry[] => histories.sale.get(id) ?? EMPTY_HISTORY,
    [histories],
  )

  const buyHistoryOf = useCallback(
    (id: number): PriceEntry[] => histories.buy.get(id) ?? EMPTY_HISTORY,
    [histories],
  )

  const priceOf = useCallback(
    (id: number): PriceEntry | null => {
      const rows = histories.sale.get(id)
      return rows && rows.length ? rows[rows.length - 1] : null
    },
    [histories],
  )

  const buyPriceOf = useCallback(
    (id: number): PriceEntry | null => {
      const rows = histories.buy.get(id)
      return rows && rows.length ? rows[rows.length - 1] : null
    },
    [histories],
  )

  const setPrice = useCallback(
    (id: number, raw: string | number, side: PriceSide = 'sale'): number | null => {
      const price = parsePrice(raw)
      if (price == null) return null
      setMarketPrice(id, price, side)
      return price
    },
    [],
  )

  const toggleChest = useCallback(
    (id: number, npcPrice: number | null | undefined): boolean | null =>
      toggleMarketChestPrice(id, npcPrice),
    [],
  )

  const removeEntry = useCallback((id: number, entryToRemove: string): void => {
    removeMarketPrice(id, entryToRemove)
  }, [])

  const toggleFavorite = useCallback((id: number): boolean => toggleMarketFavorite(id), [])

  return useMemo(
    () => ({
      prices,
      favorites,
      historyOf,
      buyHistoryOf,
      priceOf,
      buyPriceOf,
      setPrice,
      toggleChest,
      removeEntry,
      toggleFavorite,
    }),
    [
      buyHistoryOf,
      buyPriceOf,
      favorites,
      historyOf,
      priceOf,
      prices,
      removeEntry,
      setPrice,
      toggleChest,
      toggleFavorite,
    ],
  )
}
