import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import {
  ALL_EQUIPMENT_KIND_TABS,
  FRESH_GROUPS,
  GRADE_ORDER,
  GROUP_ORDER,
  KIND_TABS,
  SLOT_LABEL,
  SUB_ORDERS,
  TOP_ICONS,
  TOP_NAMES,
  UNSEAL_CATALYST_ID,
  UNSEAL_CATALYST_NAME,
  assetUrl,
  cheaperUnsealOption,
  createEffectivePriceDetails,
  displayName,
  formatAge,
  formatDate,
  formatDateTime,
  formatPrice,
  formatPriceField,
  freshGroup,
  freshnessCounts,
  gradeClass,
  gradeLabel,
  iconUrl,
  inlayClassLabel,
  inlayLevelLabel,
  itemGrade,
  loadMarketData,
  marketStats,
  maskPrice,
  meta,
  parsePrice,
  pieceRank,
  prettyName,
  searchRows,
  setGrade,
  setDisplayName,
  setItemMeta,
  setsOfGroup,
  sortRows,
  sourceLabel,
  staleOf,
  tileMeta,
  unsealCostInAdena,
  useMarketStore,
  type FreshKey,
  type MarketData,
  type MarketInlayLevel,
  type MarketInlayOption,
  type MarketInlaySkill,
  type MarketItem,
  type MarketRecipe,
  type MarketRecipeLink,
  type MarketSet,
  type MarketStale,
  type MarketStats,
  type MarketUnsealCost,
  type PriceEntry,
  type PriceSide,
} from '@/lib/market'
import { npcSalePrice } from '@/lib/chestPrice'
import { buildReagentCacheModel, ownRecipeOf } from '@/lib/marketCaches'
import { useTokenTimeZone } from '@/lib/store'
import type { DealFocus, DealType } from '@/lib/market-analytics'
import { skillKindLabel } from '@/lib/market-text'
import { useBackdropDismiss, useEscapeClose } from '@/lib/modal'
import { plural } from '@/lib/util'
import { MarketAnalyticsView } from './MarketAnalytics'
import { MarketCraftView, type CraftFocus } from './MarketCraft'
import { MarketDealsView } from './MarketDeals'
import { IconAnvil } from './MarketWidgets'
import { SegPill } from './SegPill'
import { SyncMessage } from './SyncMessage'

/*
 * Рынок Lu4: Gamma.
 *
 * Раздел перенесён из отдельного макета market-simple.html и живёт внутри
 * приложения. Справочник общий, а цены и избранное лежат в базе пати: их видят
 * все участники, и в другой пати они не попадают.
 */

const PAGE = 60
const DEFAULT_CATEGORY = 'all'
const PRICE_SIDES = [
  { key: 'sale', label: 'Продажа', short: 'Продажа' },
  { key: 'buy', label: 'Скупка', short: 'Скупка' },
] as const
const PRICE_SIDE_LABEL: Record<PriceSide, string> = {
  sale: 'Продажа',
  buy: 'Скупка',
}
const PRICE_SIDE_OF: Record<PriceSide, string> = {
  sale: 'продажи',
  buy: 'скупки',
}
/** Быстрые диапазоны цены продажи. «кк» — миллионы Adena. */
const PRICE_PRESETS: { label: string; min: number | null; max: number | null }[] = [
  { label: 'до 1 кк', min: null, max: 1_000_000 },
  { label: '1–10 кк', min: 1_000_000, max: 10_000_000 },
  { label: 'от 10 кк', min: 10_000_000, max: null },
  { label: 'от 25 кк', min: 25_000_000, max: null },
  { label: 'от 50 кк', min: 50_000_000, max: null },
  { label: 'от 100 кк', min: 100_000_000, max: null },
]

/** Иконка сундучка: отметка «цена продажи = NPC-цена». */
function ChestIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2.2 6.2h11.6v6.6H2.2z" />
      <path d="M1.8 6.2 2.8 3.2h10.4l1 3" />
      <path d="M6.3 6.2v1.4h3.4V6.2" />
      <circle cx="8" cy="9.1" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  )
}

/** Вид раздела «Рынок»: цены, крафт, аналитика и сделки. */
const MARKET_VIEWS = [
  { key: 'prices', label: 'Цены', title: 'Цены и история рынка' },
  { key: 'craft', label: 'Крафт', title: 'Мастерская: рецепты и дерево крафта' },
  { key: 'analytics', label: 'Аналитика', title: 'Тренды, индекс и сигналы рынка' },
  { key: 'deals', label: 'Возможности', title: 'Крафт, переработка и флипы' },
] as const
type MarketViewKey = (typeof MARKET_VIEWS)[number]['key']
const CRAFT_GROUP_TABS = [
  { key: 'all', label: 'Все' },
  { key: 'weapon', label: 'Оружие' },
  { key: 'armor', label: 'Броня' },
  { key: 'jewelry', label: 'Бижутерия' },
  { key: 'alchemy', label: 'Алхимия' },
  { key: 'other', label: 'Другое' },
] as const
// У оружия «Всё» — это все группы: внутри каждой раскрываются SA-,
// рарные и Unidentified-варианты. Отдельная вкладка SA показывает плоский
// список всех SA-карточек, как вкладки «Рецепты» и «Куски».
const WEAPON_KIND_TABS = [
  { key: 'base', label: 'Всё' },
  { key: 'rare', label: 'Рарное' },
  { key: 'sa', label: 'SA' },
  { key: 'recipe', label: 'Рецепты' },
  { key: 'part', label: 'Куски' },
] as const
type CraftGroup = Exclude<(typeof CRAFT_GROUP_TABS)[number]['key'], 'all'>
const EQUIPMENT_GROUPS = ['Оружие', 'Броня', 'Бижутерия'] as const

/**
 * Запечатанная экипировка: в обычных вкладках не показывается, а на вкладке
 * «Запечатанное» раскладывается по своим сетам без бонусов.
 */
function isSealedEquipment(item: MarketItem): boolean {
  return item.top === 'equipment' && /^Sealed\s+/i.test(item.name)
}
/** Меню экипировки делится по грейдам, а не по виду предмета. */
const EQUIPMENT_GRADES = ['EPIC', 'A', 'B', 'C', 'D', 'NG'] as const
const EQUIPMENT_GROUP_BY_TYPE: Record<string, string> = {
  Weapon: 'Оружие',
  Armor: 'Броня',
  Shield: 'Броня',
  Jewelry: 'Бижутерия',
}
const EMPTY_STATS: MarketStats = {
  total: 0,
  priced: 0,
  none: 0,
  stale: 0,
  fresh: 0,
  value: 0,
  levels: [0, 0, 0, 0, 0],
  avgAge: 0,
  stalePct: 0,
}

function matchesKind(item: MarketItem, kind: string): boolean {
  if (kind === 'all') return true
  if (kind === 'base') return item.kind === 'base' && !isSealedEquipment(item)
  if (kind === 'rare') return item.kind === 'rare' && !isSealedEquipment(item)
  if (kind === 'sealed') return isSealedEquipment(item)
  if (kind === 'inlay') return item.kind === 'inlay'
  if (kind === 'sa') return item.kind === 'sa'
  if (kind === 'recipe') return item.kind === 'recipe' || item.kind === 'recipe-other'
  if (kind === 'part') return item.kind === 'part'
  return true
}

type SetMatchMode = 'normal' | 'sealed' | 'inlay'

/** Слой предметов для карточки сета: обычные, запечатанные или инкрустации. */
function setMatchModeOf(item: MarketItem): SetMatchMode {
  if (isSealedEquipment(item)) return 'sealed'
  if (item.kind === 'inlay') return 'inlay'
  return 'normal'
}

/** Корень группы оружия: база, к которой относится вариант. */
function weaponRootId(
  item: MarketItem,
  byId: Map<number, MarketItem>,
  baseByName: Map<string, MarketItem>,
): number {
  if (item.kind === 'rare') {
    return item.targetId != null ? Number(item.targetId) : item.id
  }
  if (item.kind === 'plus4') {
    // +4-вариант живёт в группе своего родителя: базы или редкой версии.
    const target = item.targetId != null ? byId.get(Number(item.targetId)) : null
    return target ? weaponRootId(target, byId, baseByName) : item.id
  }
  if (item.kind === 'sa') {
    const parent = item.saParent != null ? byId.get(Number(item.saParent)) : null
    if (!parent) return item.id
    if (parent.kind === 'rare') {
      return parent.targetId != null ? Number(parent.targetId) : parent.id
    }
    return parent.id
  }
  if (item.source === 'unidentified') {
    const name = item.name.replace(/^Unidentified\s+/i, '').trim().toLowerCase()
    return baseByName.get(name)?.id ?? item.id
  }
  return item.id
}

/** Порядок вариантов: рарное, его +4, SA рарного, +4 базы, обычные SA, Unidentified. */
function weaponVariantRank(item: MarketItem, byId: Map<number, MarketItem>): number {
  if (item.kind === 'rare') return 0
  if (item.kind === 'plus4') {
    const target = item.targetId != null ? byId.get(Number(item.targetId)) : null
    return target?.kind === 'rare' || item.isRare ? 1 : 3
  }
  if (item.kind === 'sa') {
    const parent = item.saParent != null ? byId.get(Number(item.saParent)) : null
    return parent?.kind === 'rare' ? 2 : 4
  }
  if (item.source === 'unidentified') return 5
  return 6
}

/** Собирает оружие в группы: одна плитка на базовый предмет, варианты внутри. */
function buildWeaponGroups(
  items: MarketItem[],
  byId: Map<number, MarketItem>,
): WeaponGroup[] {
  const weapons = items.filter(
    (item) => item.top === 'equipment' && item.group === 'Оружие',
  )
  const baseByName = new Map<string, MarketItem>()
  for (const item of weapons) {
    if (item.kind === 'base' && item.source !== 'unidentified') {
      baseByName.set(item.name.trim().toLowerCase(), item)
    }
  }

  const grouped = new Map<number, MarketItem[]>()
  for (const item of weapons) {
    const root = weaponRootId(item, byId, baseByName)
    const rows = grouped.get(root)
    if (rows) rows.push(item)
    else grouped.set(root, [item])
  }

  const groups: WeaponGroup[] = []
  for (const [root, members] of grouped) {
    const base =
      members.find(
        (item) => item.kind === 'base' && item.source !== 'unidentified',
      ) ?? null
    const primary =
      base ??
      members.find((item) => item.kind === 'rare') ??
      members.find((item) => item.kind === 'base') ??
      members[0]
    const variants = members
      .filter((item) => item.id !== primary.id)
      .sort(
        (a, b) =>
          weaponVariantRank(a, byId) - weaponVariantRank(b, byId) ||
          a.name.localeCompare(b.name, 'ru'),
      )
    groups.push({ key: String(root), primary, variants, members })
  }
  return groups
}

/** Рарное ли это оружие или SA-вариант / +4 рарного. */
function isRareWeapon(item: MarketItem, byId: Map<number, MarketItem>): boolean {
  let current: MarketItem | undefined = item
  const seen = new Set<number>()
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    if (current.kind === 'rare') return true
    if (current.kind === 'plus4') {
      if (current.isRare) return true
      current = current.targetId != null ? byId.get(Number(current.targetId)) : undefined
      continue
    }
    if (current.kind !== 'sa' || current.saParent == null) return false
    current = byId.get(Number(current.saParent))
  }
  return false
}

/** Подпись варианта в плитке: SA, +4 или Unidentified. Рарность уже даёт R. */
function variantMark(item: MarketItem): { text: string; className: string } | null {
  if (item.source === 'unidentified') return { text: 'U', className: 'mk-unid-mark' }
  if (item.kind === 'sa') return { text: 'SA', className: 'mk-sa-mark' }
  if (item.kind === 'plus4') return { text: '+4', className: 'mk-plus4-mark' }
  return null
}

/** К какой части экипировки относится рецепт или кусок из раздела «Крафт». */
function equipmentGroupOf(item: MarketItem, byId: Map<number, MarketItem>): string | null {
  const direct = EQUIPMENT_GROUP_BY_TYPE[String(item.type ?? '')]
  if (direct) return direct
  const target = item.targetId != null ? byId.get(item.targetId) : null
  return target?.top === 'equipment' ? target.group : null
}

/** Вкладка «Куски/Рецепты»: к какому виду экипировки относится крафт. */
function craftGroupOf(item: MarketItem, byId: Map<number, MarketItem>): CraftGroup {
  const group = equipmentGroupOf(item, byId)
  if (group === 'Оружие') return 'weapon'
  if (group === 'Броня') return 'armor'
  if (group === 'Бижутерия') return 'jewelry'
  // Рецепты алхимии не привязаны к targetId (результат — не экипировка),
  // поэтому смотрим на предмет-результат в самом рецепте.
  const resultId = item.recipe?.result?.id
  const target = resultId != null ? byId.get(Number(resultId)) : null
  if (group === 'Алхимия' || target?.top === 'alchemy' || target?.group === 'Алхимия') {
    return 'alchemy'
  }
  return 'other'
}

/**
 * Грейд крафта — это грейд результата, а не самой страницы рецепта.
 *
 * У рецептов брони на карточке стоит NG, хотя крафтятся вещи A/B. Из-за
 * этого в режиме «A-grade · Броня · Рецепты» счётчик показывал 0, хотя
 * рецепты в карточках сетов были.
 */
function craftGradeOf(item: MarketItem, byId: Map<number, MarketItem>): string {
  if (item.kind === 'recipe' || item.kind === 'recipe-other') {
    /*
     * Сначала готовая вещь: на странице рецепта на вики часто стоит NG,
     * хотя рецепт создаёт A- или B-предмет. Грейд рецепта-страницы — запасной
     * вариант для материалов, которых нет в рынке.
     */
    const targetId = item.targetId ?? item.recipe?.result?.id
    const target = targetId != null ? byId.get(Number(targetId)) : null
    if (target) return itemGrade(target)
    if (item.recipe?.result?.grade) return item.recipe.result.grade
  }
  if (item.kind === 'part' && item.targetId != null) {
    const target = byId.get(Number(item.targetId))
    if (target?.top === 'equipment') return itemGrade(target)
  }
  return itemGrade(item)
}

/** Шлем → тело → перчатки → ботинки → щит; рецепты и куски — в конце. */
function sortSetItems(items: MarketItem[]): MarketItem[] {
  return items
    .slice()
    .sort((a, b) => {
      // Инкрустации идут в порядке опций поста, затем уровень и обычный/Foundation.
      if (a.kind === 'inlay' && b.kind === 'inlay') {
        const ai = a.inlay
        const bi = b.inlay
        return (
          (ai?.optionIndex ?? 0) - (bi?.optionIndex ?? 0) ||
          (ai?.level ?? 0) - (bi?.level ?? 0) ||
          Number(Boolean(ai?.foundation)) - Number(Boolean(bi?.foundation)) ||
          a.id - b.id
        )
      }
      return pieceRank(a) - pieceRank(b) || a.name.localeCompare(b.name, 'ru')
    })
}

type FreshFilter = FreshKey | 'all'

interface Filters {
  category: string
  query: string
  fresh: FreshFilter
  grade: string
  sort: string
  kind: string
  craftGroup: CraftGroup | 'all'
  limit: number
  setsOnly: boolean
  favoritesOnly: boolean
  priceMin: string
  priceMax: string
  hasCraft: boolean
  hasSa: boolean
  hasSale: boolean
  hasBuy: boolean
  rareOnly: boolean
}

const INITIAL_FILTERS: Filters = {
  category: DEFAULT_CATEGORY,
  query: '',
  fresh: 'all',
  grade: 'all',
  sort: 'name',
  kind: 'base',
  craftGroup: 'all',
  limit: PAGE,
  setsOnly: false,
  favoritesOnly: false,
  priceMin: '',
  priceMax: '',
  hasCraft: false,
  hasSa: false,
  hasSale: false,
  hasBuy: false,
  rareOnly: false,
}

interface CategoryInfo {
  label: string
  top: string | null
  group: string | null
  sub: string | null
  set: MarketSet | null
  /** Грейд внутри «Экипировки»: Epic, A, B, C, D или NG. */
  grade: string | null
  favorites: boolean
}

interface FilterOptions {
  ignoreKind?: boolean
  ignoreCraftGroup?: boolean
  ignoreFresh?: boolean
  ignoreGrade?: boolean
  ignoreSets?: boolean
  ignoreExtra?: boolean
}

interface SetCardModel {
  set: MarketSet
  items: MarketItem[]
}

/** Оружие с вариантами: база, рарное, Unidentified и вставленные SA. */
interface WeaponGroup {
  /** id базового предмета; у сироты — id самого варианта. */
  key: string
  primary: MarketItem
  variants: MarketItem[]
  members: MarketItem[]
}

/** Общие пропсы плиток и строк: цены, избранное и обработчики. */
interface MarketTileProps {
  favorites: Set<number>
  entryOf: (id: number, side: PriceSide) => PriceEntry | null
  staleFor: (id: number, side: PriceSide) => MarketStale
  /** В колонке продажи показывать цену NPC (только отображение). */
  npcMode: boolean
  onOpen: (item: MarketItem) => void
  onToggle: (item: MarketItem) => void
  onToggleChest: (item: MarketItem) => void
  onSave: (id: number, raw: string, side: PriceSide) => number | null
  notify: (text: string, kind?: 'сделано' | 'ошибка') => void
}

/**
 * Эпическая бижутерия — не сет. Каждый предмет показываем отдельной карточкой,
 * но бонусы кладём в тот же блок, что и бонусы сета: иначе их негде прочитать.
 */
function epicItemCard(item: MarketItem): SetCardModel {
  const bonuses = (item.epicBonuses ?? []).filter(Boolean)
  const totals: string[] = []
  if (item.mDef != null) totals.push(`Маг. Защ. +${item.mDef}`)
  if (item.mpIncrease != null) totals.push(`Бонус MP +${item.mpIncrease}`)
  const set: MarketSet = {
    id: `epic-item-${item.id}`,
    name: item.name,
    top: 'equipment',
    group: 'Бижутерия',
    grade: item.grade,
    types: ['jewelry'],
    pieces: [item.id],
    basePieces: [item.id],
    bonuses,
    totals,
    rareBonuses: [],
    shieldPiece: null,
    shieldBonuses: [],
    setEnchant: [],
    isEpic: true,
    itemCount: 1,
    baseCount: 1,
    rareCount: 0,
    inlayCount: 0,
    recipeCount: 0,
    partCount: 0,
  }
  return { set, items: [item] }
}

function ItemGradeMark({ item }: { item: MarketItem }) {
  const grade = itemGrade(item)
  return <span className={`mk-mini-grade mk-g-${gradeClass(grade)}`}>{grade}</span>
}

function FavoriteButton({
  item,
  active,
  onToggle,
}: {
  item: MarketItem
  active: boolean
  onToggle: (item: MarketItem) => void
}) {
  return (
    <button
      className={`mk-fav-btn${active ? ' mk-active' : ''}`}
      type="button"
      aria-pressed={active}
      aria-label={`${active ? 'Убрать из избранного' : 'Добавить в избранное'}: ${displayName(item)}`}
      title={active ? 'Убрать из избранного' : 'В избранное'}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onToggle(item)
      }}
    >
      ★
    </button>
  )
}

function ageText(entry: PriceEntry | null, stale: ReturnType<typeof staleOf>): string {
  if (!entry || stale.level === 'none') return 'нет цены'
  if (entry.source === 'chest') return 'сундучок'
  const days = stale.days == null ? null : Math.max(0, Math.round(stale.days))
  return days == null ? 'нет цены' : days === 0 ? 'сегодня' : `${days} дн.`
}

function priceTitle(entry: PriceEntry | null, side: PriceSide = 'sale'): string {
  const label = PRICE_SIDE_LABEL[side]
  if (entry?.source === 'chest') {
    return `${label}: ${formatPrice(entry.price)} Adena · сундучок: цена продажи NPC`
  }
  return entry
    ? `${label}: ${formatPrice(entry.price)} Adena · обновлено ${formatDate(entry.at)}`
    : `${label}: цена не задана`
}

/** Позиция каретки после маски: считаем цифры, а не пробелы. */
function caretAfterDigits(text: string, digits: number): number {
  if (!digits) return 0
  let seen = 0
  for (let i = 0; i < text.length; i += 1) {
    if (/\d/.test(text[i])) {
      seen += 1
      if (seen === digits) return i + 1
    }
  }
  return text.length
}

/** Применяет маску к живому полю и возвращает каретку на место. */
function maskInto(input: HTMLInputElement, setValue: (value: string) => void): void {
  const caret = input.selectionStart ?? input.value.length
  const digitsBefore = input.value.slice(0, caret).replace(/\D+/g, '').length
  const suffix = /[a-zа-яё]/i.test(input.value)
  const next = maskPrice(input.value)
  setValue(next)
  window.requestAnimationFrame(() => {
    if (document.activeElement !== input) return
    const pos = suffix ? next.length : caretAfterDigits(next, digitsBefore)
    input.setSelectionRange(pos, pos)
  })
}

function PriceInput({
  item,
  entry,
  stale,
  side,
  onSave,
  notify,
  className,
  npcMode = false,
}: {
  item: MarketItem
  entry: PriceEntry | null
  stale: ReturnType<typeof staleOf>
  side: PriceSide
  onSave: (id: number, raw: string, side: PriceSide) => number | null
  notify: (text: string, kind?: 'сделано' | 'ошибка') => void
  className?: string
  /** Показывать цену продажи NPC вместо сохранённой (только отображение). */
  npcMode?: boolean
}) {
  const [value, setValue] = useState(() => formatPriceField(entry?.price))
  const [focused, setFocused] = useState(false)
  const cancelRef = useRef(false)
  const npcActive = npcMode && side === 'sale'
  const npc = npcActive ? npcSalePrice(item.npcPrice) : null
  const shown = npcActive ? formatPriceField(npc) : value

  useEffect(() => {
    if (focused || npcActive) return
    setValue(formatPriceField(entry?.price))
  }, [entry?.id, entry?.price, focused, side, npcActive])

  const commit = () => {
    if (npcActive) return
    const raw = value.trim()
    if (!raw) {
      setValue(formatPriceField(entry?.price))
      return
    }
    const parsed = parsePrice(raw)
    if (parsed == null) {
      setValue(formatPriceField(entry?.price))
      notify('Введите цену числом: от 1 до 999 999 999 999', 'ошибка')
      return
    }
    // Ту же сумму принимаем как обновление, если цена уже не свежая:
    // так её можно продлить, не меняя значение.
    if (entry && parsed === entry.price && stale.level === 0) {
      setValue(formatPriceField(entry.price))
      return
    }
    const saved = onSave(item.id, String(parsed), side)
    if (saved == null) setValue(formatPriceField(entry?.price))
    else setValue(formatPriceField(saved))
  }

  const title = npcActive
    ? npc != null
      ? `NPC цена продажи: ${formatPrice(npc)} Adena`
      : 'NPC цена продажи не указана'
    : priceTitle(entry, side)

  return (
    <input
      className={`mk-price-input${className ? ` ${className}` : ''}${npcActive ? ' is-npc' : ''}`}
      type="text"
      inputMode="decimal"
      value={shown}
      placeholder="—"
      readOnly={npcActive}
      title={title}
      aria-label={`${npcActive ? 'NPC цена' : 'Цена'} ${PRICE_SIDE_OF[side]} в Adena: ${displayName(item)}`}
      aria-readonly={npcActive || undefined}
      onFocus={(event) => {
        if (npcActive) return
        setFocused(true)
        event.currentTarget.select()
      }}
      onBlur={() => {
        if (npcActive) return
        setFocused(false)
        if (cancelRef.current) {
          cancelRef.current = false
          return
        }
        commit()
      }}
      onChange={(event) => {
        if (npcActive) return
        maskInto(event.currentTarget, setValue)
      }}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        // Enter и Escape обрабатываем сами: не даём событию всплыть
        // до строки/плитки и открыть карточку предмета.
        event.stopPropagation()
        if (npcActive) return
        if (event.key === 'Enter') {
          event.preventDefault()
          event.currentTarget.blur()
        }
        if (event.key === 'Escape') {
          event.preventDefault()
          cancelRef.current = true
          setValue(formatPriceField(entry?.price))
          event.currentTarget.blur()
        }
      }}
    />
  )
}

/** Ячейка цены в B-строке: поле ввода и свежесть под ним. */
function BCell({
  item,
  entry,
  stale,
  side,
  onSave,
  notify,
  npcMode = false,
}: {
  item: MarketItem
  entry: PriceEntry | null
  stale: ReturnType<typeof staleOf>
  side: PriceSide
  onSave: (id: number, raw: string, side: PriceSide) => number | null
  notify: (text: string, kind?: 'сделано' | 'ошибка') => void
  npcMode?: boolean
}) {
  const npcActive = npcMode && side === 'sale'
  const npc = npcActive ? npcSalePrice(item.npcPrice) : null
  const level = npcActive
    ? npc != null
      ? 'fresh'
      : 'none'
    : stale.level === 'none'
      ? 'none'
      : (stale.group as string)
  const ageLabel = npcActive
    ? npc != null
      ? 'NPC'
      : 'нет NPC'
    : ageText(entry, stale)
  const title = npcActive
    ? npc != null
      ? `NPC цена продажи: ${formatPrice(npc)} Adena`
      : 'NPC цена продажи не указана'
    : priceTitle(entry, side)
  return (
    <div
      className={`mk-vb-cell mk-vb-cell-${side}`}
      onClick={(event) => event.stopPropagation()}
    >
      <PriceInput
        item={item}
        entry={entry}
        stale={stale}
        side={side}
        onSave={onSave}
        notify={notify}
        className="mk-vb-price"
        npcMode={npcActive}
      />
      <span className={`mk-vb-age mk-age-${level}`} title={title}>
        {ageLabel}
      </span>
    </div>
  )
}

/** Кнопка сундучка у предмета: ставит цену продажи = цену NPC. */
function ChestButton({
  item,
  active,
  onToggle,
  className,
}: {
  item: MarketItem
  active: boolean
  onToggle: (item: MarketItem) => void
  className?: string
}) {
  const npc = npcSalePrice(item.npcPrice)
  const disabled = npc == null
  const title = disabled
    ? 'Сундучок недоступен: у предмета нет цены продажи NPC'
    : active
      ? `Сундучок включён: цена продажи ${formatPrice(npc)} Adena (NPC). Нажмите, чтобы снять`
      : `Сундучок: поставить цену продажи ${formatPrice(npc)} Adena (NPC)`
  return (
    <button
      className={`mk-chest-item${active ? ' is-on' : ''}${className ? ` ${className}` : ''}`}
      type="button"
      disabled={disabled}
      aria-pressed={active}
      aria-label={`Сундучок: ${displayName(item)}`}
      title={title}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        if (!disabled) onToggle(item)
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <ChestIcon />
    </button>
  )
}

/**
 * Строка B: фиксированная высота 56 px, две колонки цен по 106 px.
 *
 * Метку грейда показываем только у экипировки (в таблице — у всех, как
 * раньше): у ресурсов и рецептов она дублировала бы мету. R, SA и U остаются
 * у всех предметов.
 */
function BItemRow({
  item,
  metaText,
  showGrade,
  entry,
  buyEntry,
  stale,
  buyStale,
  active,
  npcMode,
  onOpen,
  onToggle,
  onToggleChest,
  onSave,
  notify,
}: {
  item: MarketItem
  metaText: string
  showGrade: boolean
  entry: PriceEntry | null
  buyEntry: PriceEntry | null
  stale: ReturnType<typeof staleOf>
  buyStale: ReturnType<typeof staleOf>
  active: boolean
  npcMode: boolean
  onOpen: (item: MarketItem) => void
  onToggle: (item: MarketItem) => void
  onToggleChest: (item: MarketItem) => void
  onSave: (id: number, raw: string, side: PriceSide) => number | null
  notify: (text: string, kind?: 'сделано' | 'ошибка') => void
}) {
  const level = stale.level === 'none' ? 'none' : (stale.group as string)
  const mark = variantMark(item)
  return (
    <div
      className={`mk-vb-row${level === 'fresh' ? '' : ` mk-${level}`}`}
      role="button"
      tabIndex={0}
      title={displayName(item)}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('input,button')) return
        onOpen(item)
      }}
      onKeyDown={(event) => {
        if ((event.target as HTMLElement).closest('input,button')) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen(item)
        }
      }}
    >
      <FavoriteButton item={item} active={active} onToggle={onToggle} />
      <img
        className="mk-vb-ico"
        src={iconUrl(item)}
        alt=""
        loading="lazy"
        width={28}
        height={28}
      />
      <div className="mk-vb-main">
        <div className="mk-vb-name">
          <span className="mk-vb-name-text">{displayName(item)}</span>
          {(item.kind === 'rare' || (item.kind === 'inlay' && item.isRare)) && (
            <span className="mk-rare-mark">R</span>
          )}
          {mark && <span className={`mk-variant-mark ${mark.className}`}>{mark.text}</span>}
          {showGrade && <ItemGradeMark item={item} />}
        </div>
        <div className="mk-vb-meta">{metaText}</div>
      </div>
      <BCell
        item={item}
        entry={entry}
        stale={stale}
        side="sale"
        onSave={onSave}
        notify={notify}
        npcMode={npcMode}
      />
      <BCell
        item={item}
        entry={buyEntry}
        stale={buyStale}
        side="buy"
        onSave={onSave}
        notify={notify}
      />
      <ChestButton
        item={item}
        active={entry?.source === 'chest'}
        onToggle={onToggleChest}
        className="mk-vb-chest"
      />
    </div>
  )
}

/** Мини-шапка B-списка: две колонки цен по 106 px и сундучок. */
function BListHead() {
  return (
    <div className="mk-vb-lhead">
      <span />
      <span />
      <span>Предмет</span>
      <span className="mk-vb-phead">Продажа, Adena</span>
      <span className="mk-vb-phead">Скупка, Adena</span>
      <span />
    </div>
  )
}

/** Разделитель секций внутри B-списка (избранное / остальные / без сета). */
function BListDivider({
  label,
  count,
  muted,
}: {
  label: ReactNode
  count: ReactNode
  muted?: boolean
}) {
  return (
    <div className={`mk-vb-divider${muted ? ' mk-muted' : ''}`}>
      <span>{label}</span>
      <b>{count}</b>
    </div>
  )
}

/** Карточка сета в стиле B: теги бонусов, мини-шапка и ровные строки. */
function BSetCard({
  card,
  rareMode,
  inlayMode = false,
  hideBonuses = false,
  unsealPrices,
  onOpenSet,
  favorites,
  entryOf,
  staleFor,
  npcMode,
  onOpen,
  onToggle,
  onToggleChest,
  onSave,
  notify,
}: {
  card: SetCardModel
  rareMode: boolean
  /** Вкладка «Инкрустации»: строки — варианты инкрустации, а не части сета. */
  inlayMode?: boolean
  /** Запечатанные вещи показываем без бонусов сета и редких частей. */
  hideBonuses?: boolean
  /** Цены Crystal (A-Grade) и Crystal (B-Grade) для итога распечатки сета. */
  unsealPrices?: { a: number | null; b: number | null }
  onOpenSet: (set: MarketSet) => void
} & MarketTileProps) {
  const { set, items } = card
  const grade = setGrade(set)
  const isEpicItemCard = set.id.startsWith('epic-item-')
  const shown = sortSetItems(items)
  const sealedMode = hideBonuses
  const rareShown = sealedMode ? shown.filter((item) => item.kind === 'rare') : []
  const plainShown = sealedMode ? shown.filter((item) => item.kind !== 'rare') : []
  const sealedBlocks: {
    key: 'rare' | 'base'
    label: string
    items: MarketItem[]
    cost: MarketUnsealCost | null
  }[] = []
  if (sealedMode) {
    if (rareShown.length > 0) {
      sealedBlocks.push({
        key: 'rare',
        label: 'Рарные',
        items: rareShown,
        cost: set.unseal?.rare ?? null,
      })
    }
    if (plainShown.length > 0) {
      sealedBlocks.push({
        key: 'base',
        label: 'Обычные',
        items: plainShown,
        cost: set.unseal?.base ?? null,
      })
    }
  }
  const renderUnsealCost = (cost: MarketUnsealCost) => {
    const total = unsealCostInAdena(cost, unsealPrices?.a, unsealPrices?.b)
    return (
      <div className="mk-vb-sgroup-cost">
        <span className="mk-vb-unseal-title">Распечатка сета</span>
        <span className="mk-vb-unseal-part" title="Crystal (A-Grade)">
          A-крист. ×{formatPrice(cost.a)}
        </span>
        <span className="mk-vb-unseal-part" title="Crystal (B-Grade)">
          B-крист. ×{formatPrice(cost.b)}
        </span>
        <span className="mk-vb-unseal-part" title="Adena">
          адена {formatPrice(cost.adena)}
        </span>
        {total != null ? (
          <b
            className="mk-vb-unseal-total"
            title="Общая стоимость распечатки сета в адене по ценам кристаллов"
          >
            ≈ {formatPrice(total)} ₳
          </b>
        ) : (
          <span
            className="mk-vb-unseal-hint"
            title="Укажите цены Crystal (A-Grade) и Crystal (B-Grade)"
          >
            цены кристаллов не заданы
          </span>
        )}
      </div>
    )
  }
  const inlayBase = inlayMode ? set.inlays?.base ?? shown[0]?.inlay?.base ?? '' : ''
  const totals = (set.totals || []).filter(Boolean)
  const bonuses = (set.bonuses || []).filter(Boolean)
  const shield = (set.shieldBonuses || []).filter(Boolean)
  // Щит — такая же часть бонусов сета, как и редкие бонусы: отдельного блока нет.
  const bonusLines: string[] = []
  const plainTotals: string[] = []
  if (!hideBonuses) {
    bonusLines.push(...bonuses.concat(shield.map((line) => `Щит: ${line}`)))
    // У комплектов бижутерии нет общих бонусов, поэтому показываем сумму защиты
    // и MP в том же зелёном блоке, что и бонусы брони. У эпического предмета
    // бонусы свои, а защита и MP всё равно должны быть видны рядом с ними.
    if (!bonusLines.length && set.group === 'Бижутерия') {
      bonusLines.push(...totals)
      plainTotals.push(...totals)
    } else if (isEpicItemCard) {
      bonusLines.push(...totals)
      plainTotals.push(...totals)
    }
  }
  const plainSet = new Set(plainTotals)
  const bonusLabel = isEpicItemCard
    ? 'Бонусы предмета'
    : bonuses.length > 0 || shield.length > 0
      ? 'Бонусы сета'
      : 'Характеристики сета'
  const rareGroups =
    rareMode && !hideBonuses
      ? (set.rareBonuses || [])
          .map((group) => ({ ...group, bonuses: (group.bonuses || []).filter(Boolean) }))
          .filter((group) => group.bonuses.length > 0)
      : []
  const footTotals = !hideBonuses && set.group === 'Броня' ? totals : []
  const partWord = inlayMode
    ? plural(shown.length, 'инкрустация', 'инкрустации', 'инкрустаций')
    : isEpicItemCard
      ? plural(shown.length, 'предмет', 'предмета', 'предметов')
      : plural(shown.length, 'часть', 'части', 'частей')
  const rowMeta = (item: MarketItem) =>
    setItemMeta(item) + (item.kind === 'part' && item.amount ? ` · ${item.amount} шт.` : '')
  const renderRow = (item: MarketItem) => (
    <BItemRow
      key={item.id}
      item={item}
      metaText={rowMeta(item)}
      showGrade={item.top === 'equipment'}
      entry={entryOf(item.id, 'sale')}
      buyEntry={entryOf(item.id, 'buy')}
      stale={staleFor(item.id, 'sale')}
      buyStale={staleFor(item.id, 'buy')}
      active={favorites.has(item.id)}
      npcMode={npcMode}
      onOpen={onOpen}
      onToggle={onToggle}
      onToggleChest={onToggleChest}
      onSave={onSave}
      notify={notify}
    />
  )

  return (
    <article className={`mk-vb-card mk-vb-set-card${set.isEpic ? ' mk-epic' : ''}`}>
      <header className="mk-vb-chead">
        <div className="mk-vb-trow">
          <h3>
            <button
              className="mk-set-link"
              type="button"
              title={
                isEpicItemCard
                  ? `Открыть страницу предмета ${set.name}`
                  : `Открыть страницу сета ${setDisplayName(set)}`
              }
              onClick={() => (isEpicItemCard ? onOpen(items[0]) : onOpenSet(set))}
            >
              {setDisplayName(set)}
            </button>
          </h3>
          <span className={`mk-grade-badge mk-g-${gradeClass(grade)}`}>{grade}</span>
        </div>
        <div className="mk-vb-csub">
          {set.group} · {inlayBase ? `${inlayBase} · ` : ''}
          {formatPrice(shown.length)} {partWord}
        </div>
      </header>
      {bonusLines.length > 0 && (
        <div className="mk-vb-bonus">
          <div className="mk-vb-blabel">{bonusLabel}</div>
          <div className="mk-vb-tags">
            {bonusLines.map((line, index) => (
              <span
                className={`mk-vb-btag${plainSet.has(line) ? ' mk-vb-plain' : ''}`}
                key={`${line}:${index}`}
              >
                {line}
              </span>
            ))}
          </div>
        </div>
      )}
      {rareGroups.length > 0 && (
        <div className="mk-vb-rare">
          <div className="mk-vb-blabel mk-vb-gold">Бонусы редких частей</div>
          <div className="mk-vb-tags">
            {rareGroups.map((group, groupIndex) =>
              group.bonuses.map((line, lineIndex) => (
                <span
                  className="mk-vb-btag mk-vb-gold"
                  key={`${group.label}:${groupIndex}:${lineIndex}`}
                >
                  {group.label && <i>{group.label}</i>}
                  {group.label && line ? ' · ' : ''}
                  {line}
                </span>
              )),
            )}
          </div>
        </div>
      )}
      <BListHead />
      <div className="mk-vb-rows">
        {sealedMode
          ? sealedBlocks.map((block) => (
              <Fragment key={block.key}>
                <div className={`mk-vb-sgroup${block.key === 'rare' ? ' mk-rare' : ''}`}>
                  <div className="mk-vb-sgroup-head">
                    <span className="mk-vb-sgroup-title">{block.label}</span>
                    <span className="mk-vb-sgroup-count">
                      {formatPrice(block.items.length)}{' '}
                      {plural(block.items.length, 'часть', 'части', 'частей')}
                    </span>
                  </div>
                  {block.cost ? (
                    renderUnsealCost(block.cost)
                  ) : grade === 'B' ? (
                    <div className="mk-vb-sgroup-cost">
                      <span className="mk-vb-unseal-free">Распечатка бесплатно</span>
                    </div>
                  ) : null}
                </div>
                {block.items.map(renderRow)}
              </Fragment>
            ))
          : shown.map(renderRow)}
      </div>
      <footer className="mk-vb-cfoot">
        {footTotals.length > 0 ? (
          <span className="mk-vb-stats">{footTotals.join(' · ')}</span>
        ) : (
          <span />
        )}
        <span className="mk-vb-count">
          {formatPrice(shown.length)} {partWord}
        </span>
      </footer>
    </article>
  )
}

type WeaponEffect = { name: string; description: string }

function pushWeaponEffect(
  out: WeaponEffect[],
  seen: Set<string>,
  effect: { name?: string; description?: string } | null | undefined,
): void {
  if (!effect) return
  const name = (effect.name || '').trim()
  const description = (effect.description || '').trim()
  if (!name && !description) return
  const key = `${name}\u0000${description}`
  if (seen.has(key)) return
  seen.add(key)
  out.push({ name, description })
}

/** Возможные SA семейства: эффекты базы и общий бонус, иначе — из SA-вариантов. */
function weaponSaEffects(group: WeaponGroup): WeaponEffect[] {
  const out: WeaponEffect[] = []
  const seen = new Set<string>()
  for (const effect of group.primary.saEffects ?? []) pushWeaponEffect(out, seen, effect)
  pushWeaponEffect(out, seen, group.primary.saCommon)
  if (!out.length) {
    for (const member of group.members) {
      if (member.kind === 'sa') pushWeaponEffect(out, seen, member.saEffect)
    }
  }
  return out
}

/** Редкие эффекты семейства: у базы список всех редких версий, иначе — у редких вариантов. */
function weaponRareEffects(group: WeaponGroup): WeaponEffect[] {
  const out: WeaponEffect[] = []
  const seen = new Set<string>()
  for (const effect of group.primary.rareEffects ?? []) pushWeaponEffect(out, seen, effect)
  pushWeaponEffect(out, seen, group.primary.rareEffect)
  if (!out.length) {
    for (const member of group.members) {
      if (member.kind !== 'rare') continue
      const list = member.rareEffects?.length
        ? member.rareEffects
        : member.rareEffect
          ? [member.rareEffect]
          : []
      for (const effect of list) pushWeaponEffect(out, seen, effect)
    }
  }
  return out
}

/**
 * Карточка семейства оружия в стиле B: шапка с иконкой, возможные SA,
 * редкая версия, строки базы и раскрываемых вариантов.
 */
function BWeaponCard({
  group,
  variants,
  expanded,
  favorites,
  entryOf,
  staleFor,
  npcMode,
  onOpen,
  onToggle,
  onToggleChest,
  onSave,
  notify,
  onToggleExpand,
}: {
  group: WeaponGroup
  variants: MarketItem[]
  expanded: boolean
  onToggleExpand: () => void
} & MarketTileProps) {
  const open = expanded && variants.length > 0
  const rows = open ? [group.primary, ...variants] : [group.primary]
  // Счётчики считаем по видимым вариантам: на вкладках «Рарное» и «SA»
  // часть из них скрыта фильтром, и цифры должны совпадать с раскрытием.
  const rareCount = variants.filter((item) => item.kind === 'rare').length
  const saCount = variants.filter((item) => item.kind === 'sa').length
  const unidCount = variants.filter((item) => item.source === 'unidentified').length
  const plus4Count = variants.filter((item) => item.kind === 'plus4').length
  const grade = itemGrade(group.primary)
  const saEffects = weaponSaEffects(group)
  const rareEffects = weaponRareEffects(group)
  const phys = group.primary.atkPhys
  const mag = group.primary.atkMag
  const totalRows = 1 + variants.length
  const countLabel =
    variants.length > 0
      ? `${formatPrice(variants.length)} ${plural(
          variants.length,
          'вариант',
          'варианта',
          'вариантов',
        )} · ${formatPrice(totalRows)} ${plural(totalRows, 'строка', 'строки', 'строк')}`
      : `${formatPrice(totalRows)} ${plural(totalRows, 'строка', 'строки', 'строк')}`

  return (
    <article className={`mk-vb-card mk-vb-wcard${open ? ' mk-open' : ''}`}>
      <header className="mk-vb-whead">
        <span className="mk-vb-crest">
          <img
            src={iconUrl(group.primary)}
            alt=""
            loading="lazy"
            width={32}
            height={32}
          />
        </span>
        <div className="mk-vb-wmain">
          <div className="mk-vb-trow">
            <h3>
              <button
                className="mk-set-link"
                type="button"
                title={`Открыть страницу предмета ${displayName(group.primary)}`}
                onClick={() => onOpen(group.primary)}
              >
                {displayName(group.primary)}
              </button>
            </h3>
            <span className={`mk-grade-badge mk-g-${gradeClass(grade)}`}>{grade}</span>
          </div>
          <div className="mk-vb-csub">{tileMeta(group.primary)}</div>
        </div>
        {(rareCount > 0 || saCount > 0 || plus4Count > 0) && (
          <div className="mk-vb-wbadges">
            {rareCount > 0 && (
              <span className="mk-vb-tb mk-vb-tb-r">R {formatPrice(rareCount)}</span>
            )}
            {saCount > 0 && (
              <span className="mk-vb-tb mk-vb-tb-sa">SA {formatPrice(saCount)}</span>
            )}
            {plus4Count > 0 && (
              <span className="mk-vb-tb mk-vb-tb-plus4">+4 {formatPrice(plus4Count)}</span>
            )}
          </div>
        )}
      </header>
      {saEffects.length > 0 && (
        <div className="mk-vb-bonus">
          <div className="mk-vb-blabel">Возможные SA</div>
          <div className="mk-vb-tags">
            {saEffects.map((effect, index) => (
              <span className="mk-vb-btag mk-vb-sa" key={`${effect.name}:${index}`}>
                {effect.name && <b>{effect.name}</b>}
                {effect.name && effect.description ? ' · ' : ''}
                {effect.description}
              </span>
            ))}
          </div>
        </div>
      )}
      {rareEffects.length > 0 && (
        <div className="mk-vb-rare">
          <div className="mk-vb-blabel mk-vb-gold">Редкая версия</div>
          <div className="mk-vb-tags">
            {rareEffects.map((effect, index) => (
              <span className="mk-vb-btag mk-vb-gold" key={`${effect.name}:${index}`}>
                {effect.name && <i>{effect.name}</i>}
                {effect.name && effect.description ? ' · ' : ''}
                {effect.description}
              </span>
            ))}
          </div>
        </div>
      )}
      <BListHead />
      <div className="mk-vb-rows">
        {rows.map((item) => (
          <BItemRow
            key={item.id}
            item={item}
            metaText={tileMeta(item)}
            showGrade={item.top === 'equipment'}
            entry={entryOf(item.id, 'sale')}
            buyEntry={entryOf(item.id, 'buy')}
            stale={staleFor(item.id, 'sale')}
            buyStale={staleFor(item.id, 'buy')}
            active={favorites.has(item.id)}
            npcMode={npcMode}
            onOpen={onOpen}
            onToggle={onToggle}
            onToggleChest={onToggleChest}
            onSave={onSave}
            notify={notify}
          />
        ))}
      </div>
      {variants.length > 0 && (
        <button
          className="mk-weapon-toggle"
          type="button"
          aria-expanded={open}
          onClick={onToggleExpand}
        >
          <span className="mk-weapon-toggle-label">
            {open ? 'Скрыть варианты' : 'Показать варианты'}
          </span>
          <b>{formatPrice(variants.length)}</b>
          <span className="mk-weapon-badges">
            {rareCount > 0 && (
              <span className="mk-weapon-badge mk-badge-rare">R {formatPrice(rareCount)}</span>
            )}
            {saCount > 0 && (
              <span className="mk-weapon-badge mk-badge-sa">SA {formatPrice(saCount)}</span>
            )}
            {plus4Count > 0 && (
              <span className="mk-weapon-badge mk-badge-plus4">
                +4 {formatPrice(plus4Count)}
              </span>
            )}
            {unidCount > 0 && (
              <span className="mk-weapon-badge mk-badge-unid">
                U {formatPrice(unidCount)}
              </span>
            )}
          </span>
          <span className="mk-weapon-chevron" aria-hidden="true">
            ▾
          </span>
        </button>
      )}
      <footer className="mk-vb-cfoot">
        <span className="mk-vb-stats">
          {phys != null && (
            <>
              Физ. Атк. <b>{formatPrice(phys)}</b>
            </>
          )}
          {phys != null && mag != null && ' · '}
          {mag != null && (
            <>
              Маг. Атк. <b>{formatPrice(mag)}</b>
            </>
          )}
        </span>
        <span className="mk-vb-count">{countLabel}</span>
      </footer>
    </article>
  )
}

/** Делит список на count колонок максимально близких размеров. */
function splitIntoCols<T>(items: T[], count: number): T[][] {
  const n = Math.min(Math.max(1, count), items.length)
  if (n <= 0) return []
  const base = Math.floor(items.length / n)
  const extra = items.length % n
  const cols: T[][] = []
  let start = 0
  for (let i = 0; i < n; i += 1) {
    const size = base + (i < extra ? 1 : 0)
    cols.push(items.slice(start, start + size))
    start += size
  }
  return cols
}

/**
 * Колонок в карточке подгруппы: 3 на широкой ленте, 2 на средней, 1 на узкой.
 * Считаем по ширине самой ленты, а не окна: боковая панель съедает ~300 px,
 * и при пороге по окну в трёх колонках не помещались даже названия предметов.
 */
function resColsForWidth(width: number): number {
  if (width >= 1276) return 3
  if (width >= 862) return 2
  return 1
}

type TileSection = {
  key: string
  label: string
  subtitle?: string
  items: MarketItem[]
}

/** Группы «Расходников», которые показываем секциями, как «Ресурсы». */
const SECTIONED_CONSUMABLE_GROUPS = new Set([
  'Банки',
  'Свитки',
  'Краски',
  'Ключи',
  'Life Stone',
  'Soul Crystal',
  'Другое',
])

/** Порядок грейдов в секциях «Крафта»; всё незнакомое уходит в хвост. */
const CRAFT_GRADE_ORDER = ['A', 'B', 'C', 'D', 'NG']

/**
 * Разделы, которые раскладываются в секционные карточки, как «Ресурсы»:
 * все строки без пагинации, карточка на уровень/подкатегорию/группу.
 * Соски, стрелы, заточки и экипировка остаются в прежнем режиме.
 */
function isSectionedCategory(info: CategoryInfo): boolean {
  if (info.favorites || !info.top) return false
  if (info.top === 'resources' || info.top === 'alchemy' || info.top === 'skills' || info.top === 'craft' || info.top === 'donate') {
    return true
  }
  return (
    info.top === 'consumable' &&
    info.group != null &&
    SECTIONED_CONSUMABLE_GROUPS.has(info.group)
  )
}

/**
 * Раскладывает строки по значениям ключа в заданном порядке. Незнакомые
 * значения (в том числе пустые) не теряются — уходят в хвост отдельной секцией.
 */
function groupRowsByOrder(
  rows: MarketItem[],
  order: string[],
  valueOf: (item: MarketItem) => string | null,
  unknownKey: string,
  labelOf: (key: string) => string,
): { key: string; label: string; items: MarketItem[] }[] {
  const buckets = new Map<string, MarketItem[]>()
  for (const item of rows) {
    const key = valueOf(item) ?? unknownKey
    const bucket = buckets.get(key)
    if (bucket) bucket.push(item)
    else buckets.set(key, [item])
  }
  const result: { key: string; label: string; items: MarketItem[] }[] = []
  const emitted = new Set<string>()
  for (const key of order) {
    const items = buckets.get(key)
    if (!items?.length) continue
    result.push({ key, label: labelOf(key), items })
    emitted.add(key)
  }
  for (const [key, items] of buckets) {
    if (emitted.has(key) || !items.length) continue
    result.push({ key, label: labelOf(key), items })
  }
  return result
}

/**
 * Группирует строки плиточных разделов в секции: уровни ресурсов и крафта,
 * подкатегории (Tier), группы расходников и умений, выбранную подкатегорию
 * или грейды экипировки.
 */
function collectTileSections(
  rows: MarketItem[],
  info: CategoryInfo,
  byId: Map<number, MarketItem>,
): TileSection[] {
  const sections: TileSection[] = []
  if (!rows.length) return sections

  if (info.top === 'resources') {
    if (info.sub) {
      sections.push({
        key: 'all',
        label: info.label,
        subtitle: info.group ?? undefined,
        items: rows,
      })
    } else if (info.group && info.group !== 'Ресурсы') {
      sections.push({ key: info.group, label: info.group, items: rows })
    } else {
      const levelOrder = SUB_ORDERS['resources/Ресурсы'] ?? []
      const levelRows = info.group === 'Ресурсы' ? rows : rows.filter((item) => item.group === 'Ресурсы')
      const otherRows = info.group === 'Ресурсы' ? [] : rows.filter((item) => item.group !== 'Ресурсы')
      for (const sub of levelOrder) {
        const items = levelRows.filter((item) => item.sub === sub)
        if (items.length) sections.push({ key: sub, label: sub, items })
      }
      const otherGroups = Array.from(new Set(otherRows.map((item) => item.group)))
      for (const groupName of otherGroups) {
        sections.push({
          key: groupName,
          label: groupName,
          items: otherRows.filter((item) => item.group === groupName),
        })
      }
      // Ни одна строка ресурсов не должна пропасть из-за незнакомой подкатегории.
      const placed = new Set(sections.flatMap((section) => section.items.map((item) => item.id)))
      const leftover = rows.filter((item) => !placed.has(item.id))
      if (leftover.length) {
        sections.push({ key: 'other', label: info.group ?? 'Ресурсы', items: leftover })
      }
    }
    return sections
  }

  if (info.top === 'consumable') {
    if (info.group) {
      sections.push({
        key: 'all',
        label: info.label,
        subtitle: info.sub ? info.group : undefined,
        items: rows,
      })
      return sections
    }
    // Верх «Расходников»: одна карточка на группу, в порядке меню.
    for (const part of groupRowsByOrder(
      rows,
      GROUP_ORDER.consumable ?? [],
      (item) => item.group ?? null,
      'other',
      (key) => (key === 'other' ? 'Прочие' : key),
    )) {
      sections.push({ key: part.key, label: part.label, items: part.items })
    }
    return sections
  }

  if (info.top === 'donate') {
    if (info.sub) {
      sections.push({
        key: 'all',
        label: info.label,
        subtitle: info.group && info.group !== info.label ? info.group : undefined,
        items: rows,
      })
      return sections
    }
    for (const part of groupRowsByOrder(
      rows,
      SUB_ORDERS['donate/Донат'] ?? [],
      (item) => item.sub ?? null,
      'other',
      (key) => (key === 'other' ? 'Прочие' : key),
    )) {
      sections.push({ key: part.key, label: part.label, items: part.items })
    }
    return sections
  }

  if (info.top === 'alchemy') {
    if (info.sub) {
      sections.push({
        key: 'all',
        label: info.label,
        subtitle: info.group ?? undefined,
        items: rows,
      })
      return sections
    }
    for (const part of groupRowsByOrder(
      rows,
      SUB_ORDERS['alchemy/Алхимия'] ?? [],
      (item) => item.sub ?? null,
      'other',
      (key) => (key === 'other' ? 'Прочие' : key),
    )) {
      sections.push({ key: part.key, label: part.label, items: part.items })
    }
    return sections
  }

  if (info.top === 'skills') {
    if (info.group) {
      sections.push({
        key: 'all',
        label: info.label,
        subtitle: info.sub ? info.group : undefined,
        items: rows,
      })
      return sections
    }
    for (const part of groupRowsByOrder(
      rows,
      GROUP_ORDER.skills ?? [],
      (item) => item.group ?? null,
      'other',
      (key) => (key === 'other' ? 'Прочие' : key),
    )) {
      sections.push({ key: part.key, label: part.label, items: part.items })
    }
    return sections
  }

  if (info.top === 'craft') {
    // Грейд крафта — грейд результата (рецепта или куска), как в фильтре.
    const gradeOf = (item: MarketItem) => craftGradeOf(item, byId)
    const labelOfGrade = (key: string) =>
      key === 'other' ? 'Прочие' : gradeLabel(key)
    if (info.sub) {
      sections.push({
        key: 'all',
        label: info.label,
        subtitle: info.group ?? undefined,
        items: rows,
      })
      return sections
    }
    if (info.group) {
      for (const part of groupRowsByOrder(
        rows,
        CRAFT_GRADE_ORDER,
        gradeOf,
        'other',
        labelOfGrade,
      )) {
        sections.push({
          key: part.key,
          label: part.label,
          subtitle: info.group,
          items: part.items,
        })
      }
      return sections
    }
    // Весь «Крафт»: сначала группы (Рецепты, Куски), внутри — грейды.
    const placedGroups = new Set<string>()
    for (const group of GROUP_ORDER.craft ?? []) {
      const groupRows = rows.filter((item) => item.group === group)
      if (!groupRows.length) continue
      placedGroups.add(group)
      for (const part of groupRowsByOrder(
        groupRows,
        CRAFT_GRADE_ORDER,
        gradeOf,
        'other',
        labelOfGrade,
      )) {
        sections.push({
          key: `${group}:${part.key}`,
          label: part.label,
          subtitle: group,
          items: part.items,
        })
      }
    }
    const leftover = rows.filter((item) => !placedGroups.has(item.group ?? ''))
    if (leftover.length) {
      for (const part of groupRowsByOrder(
        leftover,
        [],
        (item) => item.group ?? null,
        'other',
        (key) => (key === 'other' ? 'Прочие' : key),
      )) {
        for (const grade of groupRowsByOrder(
          part.items,
          CRAFT_GRADE_ORDER,
          gradeOf,
          'other',
          labelOfGrade,
        )) {
          sections.push({
            key: `other:${part.key}:${grade.key}`,
            label: grade.label,
            subtitle: part.label,
            items: grade.items,
          })
        }
      }
    }
    return sections
  }

  // Заточки и прочие разделы делим по подкатегориям (Grade / Tier) или грейду.
  const subKey = info.top
    ? info.group
      ? `${info.top}/${info.group}`
      : (Object.keys(SUB_ORDERS).find((key) => key.startsWith(`${info.top}/`)) ?? '')
    : ''
  const subOrder = !info.sub && subKey ? SUB_ORDERS[subKey] ?? [] : []
  if (subOrder.length) {
    for (const sub of subOrder) {
      const items = rows.filter((item) => item.sub === sub)
      if (items.length) sections.push({ key: sub, label: sub, items })
    }
  } else if (info.sub) {
    sections.push({
      key: 'all',
      label: info.label,
      subtitle: info.group ?? undefined,
      items: rows,
    })
  } else {
    for (const grade of GRADE_ORDER) {
      const items = rows.filter((item) => itemGrade(item) === grade)
      if (items.length) sections.push({ key: grade, label: gradeLabel(grade), items })
    }
  }
  return sections
}

/**
 * Карточка подгруппы в стиле B: уровень, грейд или Tier на всю ширину,
 * строки внутри разложены в 3/2/1 колонок.
 */
const BSectionCard = memo(function BSectionCard({
  title,
  subtitle,
  items,
  allItems,
  columns,
  favorites,
  entryOf,
  staleFor,
  npcMode,
  onOpen,
  onToggle,
  onToggleChest,
  onSave,
  notify,
}: {
  title: string
  subtitle?: string
  items: MarketItem[]
  /** Полный состав секции: при пагинации больше, чем видимых строк items. */
  allItems?: MarketItem[]
  columns: number
} & MarketTileProps) {
  // Подписка на пояс токена: карточка мемоизирована, а даты в подсказках
  // цен зависят от выбранного в настройках пояса.
  useTokenTimeZone()
  const parts = splitIntoCols(items, columns)
  const totalItems = allItems ?? items
  const totalCount = totalItems.length
  const complete = items.length >= totalCount
  const sales = totalItems
    .map((item) => entryOf(item.id, 'sale')?.price)
    .filter((price): price is number => price != null)
  const minSale = sales.length ? Math.min(...sales) : null
  const countLabel = `${formatPrice(totalCount)} ${plural(
    totalCount,
    'предмет',
    'предмета',
    'предметов',
  )}`

  return (
    <article className="mk-vb-card mk-vb-section-card">
      <header className="mk-vb-chead">
        <div className="mk-vb-trow">
          <h3>{title}</h3>
          <span className="mk-vb-count">{countLabel}</span>
        </div>
        {subtitle && subtitle !== title && <div className="mk-vb-csub">{subtitle}</div>}
      </header>
      <div
        className="mk-vb-rescols"
        style={{ gridTemplateColumns: `repeat(${parts.length}, minmax(0, 1fr))` }}
      >
        {parts.map((part, index) => (
          <div className="mk-vb-rescol" key={`${title}:${index}`}>
            <BListHead />
            <div className="mk-vb-rows">
              {part.map((item) => (
                <BItemRow
                  key={item.id}
                  item={item}
                  metaText={tileMeta(item)}
                  showGrade={item.top === 'equipment'}
                  entry={entryOf(item.id, 'sale')}
                  buyEntry={entryOf(item.id, 'buy')}
                  stale={staleFor(item.id, 'sale')}
                  buyStale={staleFor(item.id, 'buy')}
                  active={favorites.has(item.id)}
                  npcMode={npcMode}
                  onOpen={onOpen}
                  onToggle={onToggle}
                  onToggleChest={onToggleChest}
                  onSave={onSave}
                  notify={notify}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      <footer className="mk-vb-cfoot">
        <span>{complete ? `Все ${countLabel}` : `Показано ${formatPrice(items.length)} из ${formatPrice(totalCount)}`}</span>
        {minSale != null && (
          <span>
            Продажа от <b>{formatPrice(minSale)}</b>
          </span>
        )}
      </footer>
    </article>
  )
})

/** Выравнивает блоки B-карточек в одной строке сетки по высоте. */
function syncBCardRows(root: HTMLElement): void {
  const grids = root.querySelectorAll<HTMLElement>('.mk-vb-cards')
  if (!grids.length) return
  const parts = [
    '.mk-vb-chead',
    '.mk-vb-whead',
    '.mk-vb-bonus',
    '.mk-vb-rare',
    '.mk-vb-lhead',
    '.mk-vb-rows',
  ]
  for (const grid of grids) {
    const cards = Array.from(grid.children).filter(
      (node): node is HTMLElement =>
        node instanceof HTMLElement && node.classList.contains('mk-vb-card'),
    )
    const rowGroups = new Map<number, HTMLElement[]>()
    for (const card of cards) {
      const top = Math.round(card.getBoundingClientRect().top)
      const row = rowGroups.get(top)
      if (row) row.push(card)
      else rowGroups.set(top, [card])
    }
    for (const rowCards of rowGroups.values()) {
      for (const selector of parts) {
        const blocks = rowCards
          .map((card) => card.querySelector<HTMLElement>(`:scope > ${selector}`))
          .filter((block): block is HTMLElement => block !== null)
        for (const block of blocks) block.style.minHeight = ''
        if (blocks.length < 2) continue
        const height = Math.max(...blocks.map((block) => block.getBoundingClientRect().height))
        const target = `${Math.ceil(height)}px`
        for (const block of blocks) block.style.minHeight = target
      }
    }
  }
}

function FreshDash({
  stats,
  active,
  onPick,
}: {
  stats: MarketStats
  active: FreshFilter
  onPick: (key: FreshFilter) => void
}) {
  const total = stats.total || 1
  const counts: Record<FreshKey, number> = {
    fresh: stats.levels[0],
    stale: stats.levels[1] + stats.levels[2] + stats.levels[3],
    archive: stats.levels[4],
    none: stats.none,
  }
  return (
    <section className="mk-fresh-dash" aria-label="Актуальность цен">
      <span className="mk-fresh-kicker">Актуальность цен</span>
      <div className="mk-fresh-line" aria-label="Распределение цен по свежести">
        {FRESH_GROUPS.map((group) => {
          const count = counts[group.key] || 0
          if (!count) return null
          const pct = (count / total) * 100
          return (
            <button
              key={group.key}
              type="button"
              className={active === group.key ? 'mk-active' : ''}
              style={{ width: `${pct}%`, '--bucket': group.color } as CSSProperties}
              data-fresh-line={group.key}
              aria-label={`${group.label}: ${formatPrice(count)} (${pct.toFixed(1)}%)`}
              title={`${group.label}: ${formatPrice(count)} · ${pct.toFixed(1)}%`}
              onClick={() => onPick(group.key)}
            />
          )
        })}
      </div>
      <div className="mk-fresh-legend">
        {FRESH_GROUPS.map((group) => {
          const count = counts[group.key] || 0
          return (
            <button
              key={group.key}
              type="button"
              className={active === group.key ? 'mk-active' : ''}
              style={{ '--c': group.color } as CSSProperties}
              aria-pressed={active === group.key}
              title={`${group.short}: ${formatPrice(count)}`}
              onClick={() => onPick(group.key)}
            >
              <i />
              {group.label}
              <b>{formatPrice(count)}</b>
            </button>
          )
        })}
      </div>
    </section>
  )
}

function EmptyState({
  favoritesOnly,
  hasFavorites,
  onReset,
}: {
  favoritesOnly: boolean
  hasFavorites: boolean
  onReset: () => void
}) {
  if (favoritesOnly && !hasFavorites) {
    return (
      <div className="mk-empty">
        <b>В избранном пока пусто</b>
        Отмечайте предметы звёздочкой — они появятся здесь и поднимутся над списком.
        <br />
        <button className="mk-more" type="button" style={{ marginTop: 12 }} onClick={onReset}>
          Показать все предметы
        </button>
      </div>
    )
  }
  return (
    <div className="mk-empty">
      <b>Ничего не найдено</b>
      Измените запрос или фильтры.
      <br />
      <button className="mk-more" type="button" style={{ marginTop: 12 }} onClick={onReset}>
        Сбросить фильтры
      </button>
    </div>
  )
}

/** Свежесть цены словами — так же, как в макете «Досье». */
function freshNote(group: FreshKey): string {
  if (group === 'fresh') return 'свежая'
  if (group === 'stale') return 'устаревает'
  if (group === 'archive') return 'архив'
  return 'без цены'
}

function latestEntry(entries: PriceEntry[]): PriceEntry | null {
  return entries.length ? entries[entries.length - 1] : null
}

/** Изменение цены от самой старой записи к самой новой. */
function historyDelta(entries: PriceEntry[]): number | null {
  if (entries.length < 2) return null
  const first = entries[0]
  const last = entries[entries.length - 1]
  if (!first.price) return null
  return ((last.price - first.price) / first.price) * 100
}

function pctText(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return '—'
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  return `${sign}${Math.abs(value).toFixed(1).replace('.', ',')}%`
}

/** Короткая подпись оси графика: 1 250 000 → 1,3 кк. */
function compactPrice(value: number): string {
  const n = Number(value) || 0
  if (n >= 1_000_000_000) {
    return `${(n / 1_000_000_000).toFixed(1).replace('.', ',')} млрд`
  }
  if (n >= 1_000_000) {
    return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 1 : 2).replace('.', ',')} кк`
  }
  if (n >= 1_000) return `${Math.round(n / 1_000)} тыс.`
  return String(Math.round(n))
}

const DOSSIER_SLOT_LABEL: Record<string, string> = {
  head: 'Шлем',
  chest: 'Торс',
  legs: 'Ноги',
  gloves: 'Перчатки',
  feet: 'Сапоги',
  l_hand: 'Левая рука',
  r_hand: 'Правая рука',
  l_ear: 'Левое ухо',
  neck: 'Шея',
  l_ring: 'Левое кольцо',
}

const DOSSIER_KIND_LABEL: Record<string, string> = {
  base: 'Базовый предмет',
  plus4: 'Заточка +4',
  rare: 'Редкий предмет',
  inlay: 'Инкрустация',
  recipe: 'Рецепт',
  'recipe-other': 'Рецепт',
  part: 'Кусок',
  material: 'Материал',
  sa: 'Soul Crystal',
  potion: 'Банка',
  scroll: 'Свиток',
  spellbook: 'Книга умения',
  enchant: 'Свиток',
  ammo: 'Стрелы',
  shot: 'Соски',
  dye: 'Краситель',
  key: 'Ключ',
  blueprint: 'Чертёж',
  'life-stone': 'Life Stone',
  'soul-crystal': 'Soul Crystal',
  alchemy: 'Алхимия',
  container: 'Сундук',
  box: 'Коробка',
  amulet: 'Амулет',
  currency: 'Валюта',
}

const DOSSIER_KIND_BADGE: Record<string, string> = {
  rare: 'Rare',
  inlay: 'Inlay',
  recipe: 'Recipe',
  'recipe-other': 'Recipe',
  part: 'Part',
  material: 'Material',
  sa: 'SA',
  potion: 'Potion',
  scroll: 'Scroll',
  spellbook: 'Spellbook',
  enchant: 'Enchant',
  ammo: 'Ammo',
  shot: 'Shot',
  dye: 'Dye',
  key: 'Key',
  blueprint: 'Blueprint',
  'life-stone': 'Life Stone',
  'soul-crystal': 'Soul Crystal',
  alchemy: 'Alchemy',
  container: 'Cache',
  box: 'Box',
  amulet: 'Amulet',
  currency: 'MC',
}

/** Тип экипировки по данным каталога: «Одноручный меч», «Роба», «Серьга». */
function equipmentTypeLabel(item: MarketItem): string {
  if (item.group === 'Оружие' || item.type === 'Weapon') {
    const cls = String(item.weaponClass || '')
    if (/двуруч/i.test(cls)) return 'Двуручный меч'
    if (/парн|dual/i.test(cls)) {
      if (/топор|axe/i.test(cls)) return 'Парные топоры'
      if (/кинжал|dagger/i.test(cls)) return 'Парные кинжалы'
      return 'Парные мечи'
    }
    if (/лук|bow/i.test(cls)) return 'Лук'
    if (/кинжал|dagger/i.test(cls)) return 'Кинжал'
    if (/копь|spear/i.test(cls)) return 'Копьё'
    if (/кастет|fist/i.test(cls)) return 'Кастет'
    if (/дробящ|молот|булав|blunt|mace/i.test(cls)) return 'Дробящее оружие'
    if (/меч|sword/i.test(cls)) return 'Одноручный меч'
    return cls || 'Оружие'
  }
  if (item.group === 'Броня' || item.type === 'Armor') {
    const name = String(item.name || '').toLowerCase()
    if (/shield/.test(name)) return 'Щит'
    const types = (item.setTypes?.length
      ? item.setTypes
      : item.armorType
        ? [item.armorType]
        : []
    ).filter(Boolean)
    if (types.length > 1) return 'Универсальная броня'
    const type = String(types[0] || '')
    if (type === 'magic') return 'Роба'
    if (type === 'light') return 'Лёгкая броня'
    if (type === 'heavy') return 'Тяжёлая броня'
    return 'Броня'
  }
  if (item.group === 'Бижутерия' || item.type === 'Jewelry') {
    if (item.jewelryType === 'earring' || item.slot === 'l_ear') return 'Серьга'
    if (item.jewelryType === 'necklace' || item.slot === 'neck') return 'Ожерелье'
    if (item.jewelryType === 'ring' || item.slot === 'l_ring') return 'Кольцо'
    return 'Бижутерия'
  }
  return String(item.typeText || item.group || '')
}

/** Слот в терминах досье: у оружия — рука, у рецепта/куска — тип оружия. */
function dossierSlot(item: MarketItem, target: MarketItem | null = null): string {
  const slot = String(item.slot || target?.slot || '')
  if (!slot) return ''
  if (slot === 'r_hand') {
    if (item.kind === 'recipe' || item.kind === 'recipe-other' || item.kind === 'part') {
      return equipmentTypeLabel(target ?? item) || 'Правая рука'
    }
    return 'Правая рука'
  }
  return DOSSIER_SLOT_LABEL[slot] ?? SLOT_LABEL[slot] ?? ''
}

function dossierKindType(item: MarketItem): string {
  if (item.top === 'equipment') return equipmentTypeLabel(item)
  return DOSSIER_KIND_LABEL[item.kind] || item.group || 'Предмет'
}

/** Применение свитка заточки: «Оружие A» и «Оружие A-грейда». */
function enchantTarget(item: MarketItem): { short: string; long: string } {
  const sub = String(item.sub || '')
  const grade = sub.replace(/-grade/i, '').trim()
  const name = String(item.name || '').toLowerCase()
  const target = /weapon/.test(name)
    ? 'Оружие'
    : /armor/.test(name)
      ? 'Броня'
      : /(accessory|jewel)/.test(name)
        ? 'Бижутерия'
        : ''
  const short = [target, grade].filter(Boolean).join(' ') || sub
  const long = target
    ? `${target}${grade ? ` ${grade}-грейда` : ''}`
    : sub
  return { short, long }
}

function dossierSetVariant(set: MarketSet): string {
  if (set.group === 'Броня') {
    const type = set.types?.[0]
    if (type === 'magic') return 'Magic · роба'
    if (type === 'light') return 'Light · лёгкая'
    if (type === 'heavy') return 'Heavy · тяжёлая'
  }
  return set.group || set.name
}

/** Подпись под именем в рельсе — как в макете «Досье». */
function dossierMetaLine(
  item: MarketItem,
  target: MarketItem | null,
  recipe: MarketRecipe | null,
  success: number | null,
): string {
  if (item.top === 'equipment') {
    return [
      equipmentTypeLabel(item),
      itemGrade(item),
      dossierSlot(item),
      item.set,
    ]
      .filter(Boolean)
      .join(' · ')
  }
  if (item.kind === 'recipe' || item.kind === 'recipe-other') {
    return [
      'Рецепт',
      itemGrade(item),
      dossierSlot(item, target),
      success != null ? `${success}%` : recipe?.successRate != null ? `${recipe.successRate}%` : '',
      recipe?.rareChance != null ? `редкий ${recipe.rareChance}%` : '',
    ]
      .filter(Boolean)
      .join(' · ')
  }
  if (item.kind === 'part') {
    return [
      'Кусок',
      itemGrade(item),
      dossierSlot(item, target),
      target ? displayName(target) : item.target,
    ]
      .filter(Boolean)
      .join(' · ')
  }
  if (item.top === 'consumable') {
    return [dossierKindType(item), itemGrade(item), 'Расходник'].filter(Boolean).join(' · ')
  }
  if (item.top === 'skills') {
    return [skillKindLabel(item), itemGrade(item)].filter(Boolean).join(' · ')
  }
  if (item.top === 'enchant') {
    return ['Свиток', itemGrade(item), enchantTarget(item).long].filter(Boolean).join(' · ')
  }
  return [item.group, item.sub, itemGrade(item), dossierKindType(item)]
    .filter(Boolean)
    .join(' · ')
}


/** Цена в левой колонке досье: подпись, поле и свежесть. */
function DossierPrice({
  item,
  side,
  entry,
  entries,
  stale,
  onSavePrice,
  notify,
  autoFocus = false,
}: {
  item: MarketItem
  side: PriceSide
  entry: PriceEntry | null
  entries: PriceEntry[]
  stale: ReturnType<typeof staleOf>
  onSavePrice: (id: number, raw: string, side: PriceSide) => number | null
  notify: (text: string, kind?: 'сделано' | 'ошибка') => void
  autoFocus?: boolean
}) {
  const [draft, setDraft] = useState(() => formatPriceField(entry?.price))
  const inputRef = useRef<HTMLInputElement>(null)
  const delta = historyDelta(entries)
  const label = side === 'sale' ? 'Цена продажи' : 'Цена скупки'
  const chestEntry = entry?.source === 'chest'
  const hint = stale.level === 'none'
    ? 'Цена не указана'
    : chestEntry
      ? 'Сундучок: цена продажи = NPC-цена'
      : entry
        ? formatDateTime(entry.at)
        : 'Цена не указана'

  useEffect(() => {
    setDraft(formatPriceField(entry?.price))
  }, [item.id, side, entry?.id, entry?.price])

  useEffect(() => {
    if (!autoFocus) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [autoFocus, item.id])

  const save = () => {
    const parsed = parsePrice(draft)
    if (parsed == null) {
      notify('Введите цену числом: от 1 до 999 999 999 999', 'ошибка')
      return
    }
    // Ту же сумму принимаем как обновление, если цена уже не свежая:
    // так её можно продлить, не меняя значение.
    if (entry && entry.price === parsed && stale.level === 0) {
      notify(`${PRICE_SIDE_LABEL[side]}: цена уже актуальна`)
      return
    }
    const saved = onSavePrice(item.id, String(parsed), side)
    if (saved != null) setDraft(formatPriceField(saved))
  }

  return (
    <div className={`mk-b-price mk-fg-${stale.group} side-${side}`}>
      <div className="mk-b-price-head">
        <span className="mk-b-price-label">{label}</span>
        <span className="mk-b-price-meta">
          {delta != null && (
            <span
              className={`mk-b-price-delta${delta < 0 ? ' mk-down' : ''}`}
              title="Изменение за период истории"
            >
              {pctText(delta)}
            </span>
          )}
          <span className={`mk-b-age mk-age-${stale.group}`}>
            {entry ? (chestEntry ? 'сундучок' : formatAge(stale.days)) : 'нет цены'}
          </span>
        </span>
      </div>
      <div className="mk-b-price-row">
        <span className="mk-b-coin" aria-hidden="true">
          ₳
        </span>
        <input
          ref={inputRef}
          className="mk-b-price-input"
          type="text"
          inputMode="decimal"
          placeholder="Укажите цену"
          aria-label={`${label} в Adena`}
          title={priceTitle(entry, side)}
          value={draft}
          onChange={(event) => maskInto(event.currentTarget, setDraft)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              save()
            }
          }}
        />
        <button
          className="mk-b-price-save"
          type="button"
          aria-label={`Сохранить цену ${PRICE_SIDE_OF[side]}`}
          title={`Сохранить цену ${PRICE_SIDE_OF[side]}`}
          onClick={save}
        >
          ✓
        </button>
      </div>
      <div className="mk-b-price-foot">
        <span title={hint}>{hint}</span>
        <span className={`mk-b-price-note mk-age-${stale.group}`}>
          {freshNote(stale.group)}
        </span>
      </div>
    </div>
  )
}

/** Компактный график в разделе «Цена и график». */
function DossierChart({
  entries,
  side,
  entry,
  stale,
  onSideChange,
}: {
  entries: PriceEntry[]
  side: PriceSide
  entry: PriceEntry | null
  stale: ReturnType<typeof staleOf>
  onSideChange: (side: PriceSide) => void
}) {
  const view = entries.slice(-12)
  const delta = historyDelta(entries)
  const label = side === 'sale' ? 'продажа' : 'скупка'
  const W = 640
  const H = 176
  const L = 58
  const R = 10
  const T = 12
  const B = 28
  const prices = view.map((row) => row.price)
  let min = prices.length ? Math.min(...prices) : 0
  let max = prices.length ? Math.max(...prices) : 0
  if (min === max) {
    min = Math.max(0, min * 0.97)
    max = max * 1.03 || 1
  }
  const pad = (max - min) * 0.18
  const lo = Math.max(0, min - pad)
  const hi = max + pad
  const x = (index: number) =>
    L + (index / Math.max(1, view.length - 1)) * (W - L - R)
  const y = (value: number) =>
    T + (1 - (value - lo) / (hi - lo || 1)) * (H - T - B)
  const points = view.map((row, index) => [x(index), y(row.price)] as const)
  const line = points
    .map(([px, py], index) => `${index ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`)
    .join(' ')
  const area = points.length
    ? `${line} L${points[points.length - 1][0].toFixed(1)} ${H - B} L${points[0][0].toFixed(1)} ${H - B} Z`
    : ''
  const ticks = [hi, (hi + lo) / 2, lo]

  return (
    <div className="mk-b-chart">
      <div className="mk-b-chart-head">
        <div className="mk-b-chart-title">
          <b>Динамика цены</b>
          <span>
            {label} · {entries.length}{' '}
            {plural(entries.length, 'срез', 'среза', 'срезов')}
          </span>
        </div>
        <div className="mk-b-chart-side">
          <span className="mk-b-chart-value">
            {entry ? formatPrice(entry.price) : '—'}
            <small> ₳</small>
          </span>
          <span className={`mk-b-chart-delta${delta != null && delta < 0 ? ' mk-down' : ''}`}>
            {pctText(delta)}
          </span>
          <div className="mk-b-side-switch" role="group" aria-label="Сторона цены">
            {PRICE_SIDES.map((row) => (
              <button
                key={row.key}
                type="button"
                className={side === row.key ? 'mk-active' : ''}
                aria-pressed={side === row.key}
                onClick={() => onSideChange(row.key)}
              >
                {row.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      {view.length < 2 ? (
        <div className="mk-b-chart-empty">
          <b>Недостаточно данных для графика</b>
          <span>Сохраните ещё одну цену — и здесь появится динамика.</span>
        </div>
      ) : (
        <svg
          className="mk-b-chart-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`Динамика цены: ${label}`}
        >
          <defs>
            <linearGradient id="market-b-chart-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity=".24" />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {ticks.map((value) => {
            const py = y(value)
            return (
              <Fragment key={value}>
                <line
                  className="mk-b-chart-grid"
                  x1={L}
                  y1={py.toFixed(1)}
                  x2={W - R}
                  y2={py.toFixed(1)}
                />
                <text
                  className="mk-b-chart-axis"
                  x={L - 7}
                  y={(py + 3).toFixed(1)}
                  textAnchor="end"
                >
                  {compactPrice(value)}
                </text>
              </Fragment>
            )
          })}
          <path className="mk-b-chart-area" d={area} fill="url(#market-b-chart-grad)" />
          <path className="mk-b-chart-line" d={line} />
          {points.map(([px, py], index) => (
            <circle
              key={view[index].id}
              className={`mk-b-chart-dot${index === points.length - 1 ? ' mk-last' : ''}`}
              cx={px.toFixed(1)}
              cy={py.toFixed(1)}
              r={index === points.length - 1 ? 3.4 : 2.2}
            >
              <title>{`${formatDateTime(view[index].at)}: ${formatPrice(view[index].price)} Adena`}</title>
            </circle>
          ))}
          <text className="mk-b-chart-axis" x={L} y={H - 7}>
            {formatDate(view[0].at)}
          </text>
          <text
            className="mk-b-chart-axis"
            x={W - R}
            y={H - 7}
            textAnchor="end"
          >
            {formatDate(view[view.length - 1].at)}
          </text>
        </svg>
      )}
      <div className="mk-b-chart-legend">
        <span>
          <i />
          мин {prices.length ? formatPrice(Math.min(...prices)) : '—'}
        </span>
        <span>макс {prices.length ? formatPrice(Math.max(...prices)) : '—'}</span>
        <span>
          {entry?.source === 'chest'
            ? 'сундучок: NPC-цена'
            : `обновлено ${entry ? formatAge(stale.days) : 'нет цены'}`}
        </span>
      </div>
    </div>
  )
}

type DossierHistoryRow = {
  entry: PriceEntry
  side: PriceSide
  delta: number | null
  current: boolean
}

type DossierSection = {
  key: string
  title: string
  nav: string
  aside?: string
  content: ReactNode
}

const MODAL_CRAFT_MODE_LABEL: Record<'buy' | 'craft' | 'adena', string> = {
  buy: 'купить',
  craft: 'скрафтить',
  adena: 'адена',
}

interface ModalCraftNode {
  key: string
  target: MarketItem | null
  name: string
  icon: string | null
  grade: string | null
  amount: number
  unitPrice: number | null
  totalPrice: number | null
  mode: 'buy' | 'craft' | 'adena' | null
  marketPrice: number | null
  recipe: MarketRecipe | null
  stale: MarketStale | null
  children: ModalCraftNode[]
}

/** «0,2» для дробных количеств, «12» для целых. */
function craftAmountText(value: number): string {
  const rounded = Math.round(value * 100) / 100
  return Number.isInteger(rounded)
    ? formatPrice(rounded)
    : rounded.toLocaleString('ru-RU', { maximumFractionDigits: 2 })
}

/**
 * Дерево ингредиентов для карточки предмета в «Ценах» — то же, что в
 * «Крафте», но компактнее и с ценами. Количества вложенных строк считаются
 * на одну попытку выбранного рецепта: делим на выход и шанс успеха, чтобы
 * суммы по дереву сходились с общей ценой.
 */
function buildModalCraftNodes(
  roots: readonly { link: MarketRecipeLink; amount: number }[],
  ctx: {
    linkTarget: (link: { id: number | null; name: string } | null | undefined) => MarketItem | null
    effectivePriceOf: (
      item: MarketItem,
    ) => { price: number; mode: 'buy' | 'craft'; marketPrice: number | null } | null
    staleOf: (item: MarketItem) => MarketStale
    isAdenaLink: (link: { id: number | null; name: string }) => boolean
  },
  rootResultId: number | null,
): ModalCraftNode[] {
  const make = (
    link: MarketRecipeLink,
    amount: number,
    key: string,
    depth: number,
    stack: Set<number>,
  ): ModalCraftNode => {
    const adena = ctx.isAdenaLink(link)
    const target = adena ? null : ctx.linkTarget(link)
    const effective = target ? ctx.effectivePriceOf(target) : null
    const unitPrice = adena ? 1 : (effective?.price ?? null)
    const recipe = !adena && target ? ownRecipeOf(target) : null
    const node: ModalCraftNode = {
      key,
      target,
      name: link.name,
      icon: link.icon ?? target?.icon ?? null,
      grade: link.grade ?? target?.grade ?? null,
      amount,
      unitPrice,
      totalPrice: unitPrice != null ? unitPrice * amount : null,
      mode: adena ? 'adena' : (effective?.mode ?? null),
      marketPrice: effective?.marketPrice ?? null,
      recipe,
      stale: target && !adena ? ctx.staleOf(target) : null,
      children: [],
    }
    const targetId = target?.id ?? null
    if (recipe && depth < 8 && targetId != null && !stack.has(targetId)) {
      const next = new Set(stack)
      next.add(targetId)
      const chance = Math.min(1, Math.max(0.01, (recipe.successRate ?? 100) / 100))
      const output = Math.max(1, Number(recipe.result?.amount) || 1)
      const factor = amount / output / chance
      node.children = recipe.ingredients
        .filter((child) => !(child.id != null && Number(child.id) === targetId))
        .map((child, index) =>
          make(
            child,
            (Number(child.amount) || 1) * factor,
            `${key}.${index}`,
            depth + 1,
            next,
          ),
        )
    }
    return node
  }
  return roots.map((row, index) =>
    make(
      row.link,
      row.amount,
      `r${index}`,
      0,
      new Set(rootResultId != null ? [rootResultId] : []),
    ),
  )
}

/** Первая ветка с вложенностью раскрыта — как в дереве «Крафта». */
function defaultOpenCraftKeys(nodes: readonly ModalCraftNode[]): Record<string, boolean> {
  const open: Record<string, boolean> = {}
  let branch = nodes.find((node) => node.children.length > 0)
  let guard = 0
  while (branch && guard < 3) {
    open[branch.key] = true
    branch = branch.children.find((node) => node.children.length > 0)
    guard += 1
  }
  return open
}

function collectCraftKeys(
  nodes: readonly ModalCraftNode[],
  out = new Set<string>(),
): Set<string> {
  for (const node of nodes) {
    if (node.children.length) {
      out.add(node.key)
      collectCraftKeys(node.children, out)
    }
  }
  return out
}

function ModalCraftTreeNode({
  node,
  open,
  onToggle,
  onOpenItem,
}: {
  node: ModalCraftNode
  open: Record<string, boolean>
  onToggle: (key: string) => void
  onOpenItem: (item: MarketItem) => void
}) {
  const hasKids = node.children.length > 0
  const isOpen = hasKids && !!open[node.key]
  const recipe = node.recipe
  const sub = recipe
    ? `${recipe.successRate ?? 100}% · ур. ${recipe.level ?? '—'} · выход ×${formatPrice(
        recipe.result?.amount ?? 1,
      )} · ${recipe.ingredients.length} ингр.`
    : node.mode === 'adena'
      ? 'адена'
      : node.target && /^recipe/.test(String(node.target.kind))
        ? 'рецепт · покупается на рынке'
        : 'базовый ресурс · закупка'
  const name = prettyName(node.name)
  const priceCls =
    node.mode === 'craft'
      ? ' is-craft'
      : node.stale
        ? ` mk-age-${node.stale.group}`
        : ' mk-age-none'
  const priceTitle =
    node.unitPrice == null
      ? 'Цена не указана'
      : `${
          node.mode === 'craft'
            ? 'Стоимость крафта'
            : node.mode === 'adena'
              ? 'Адена'
              : 'Цена продажи'
        }: ${formatPrice(node.unitPrice)} ₳ за шт.${
          node.mode === 'craft' && node.marketPrice != null
            ? ` · на рынке ${formatPrice(node.marketPrice)} ₳`
            : ''
        }`
  return (
    <div className="mk-b-node">
      <div className={`mk-b-node-row${isOpen ? ' is-open' : ''}`}>
        {hasKids ? (
          <button
            type="button"
            className="mk-b-node-toggle"
            aria-label={isOpen ? 'Свернуть ветку' : 'Развернуть ветку'}
            aria-expanded={isOpen}
            title={isOpen ? 'Свернуть ветку' : 'Развернуть ветку'}
            onClick={() => onToggle(node.key)}
          >
            <svg
              viewBox="0 0 12 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m4 2.5 3.5 3.5L4 9.5" />
            </svg>
          </button>
        ) : (
          <span className="mk-b-node-toggle is-blank" aria-hidden="true" />
        )}
        {node.icon ? (
          <img className="mk-b-node-ico" src={assetUrl(node.icon)} alt="" loading="lazy" />
        ) : (
          <span className="mk-b-node-ico is-empty" aria-hidden="true" />
        )}
        <span className="mk-b-node-main">
          <span className="mk-b-node-name">
            {node.target ? (
              <button
                type="button"
                className="mk-b-node-name-btn"
                title={`Открыть карточку: ${name}`}
                onClick={() => onOpenItem(node.target as MarketItem)}
              >
                {name}
              </button>
            ) : (
              <span className="mk-b-node-name-text">{name}</span>
            )}
            {node.grade && (
              <span className={`mk-b-node-grade mk-g-${gradeClass(node.grade)}`}>
                {node.grade}
              </span>
            )}
          </span>
          <span className="mk-b-node-sub">{sub}</span>
        </span>
        <span className="mk-b-node-right">
          {node.mode && (
            <span className={`mk-b-ing-mode is-${node.mode}`}>
              {MODAL_CRAFT_MODE_LABEL[node.mode]}
            </span>
          )}
          <span
            className="mk-b-node-qty"
            title="Количество на одну попытку с учётом выхода и шанса"
          >
            × {craftAmountText(node.amount)}
          </span>
          <span className={`mk-b-node-price${priceCls}`} title={priceTitle}>
            {node.totalPrice != null ? `${formatPrice(node.totalPrice)} ₳` : 'Без цены'}
          </span>
        </span>
      </div>
      {hasKids && isOpen && (
        <div className="mk-b-node-children">
          {node.children.map((child) => (
            <ModalCraftTreeNode
              key={child.key}
              node={child}
              open={open}
              onToggle={onToggle}
              onOpenItem={onOpenItem}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function MarketDetailModal({
  item,
  related,
  sets,
  itemsById,
  favorites,
  historyOf,
  buyHistoryOf,
  priceOf,
  now,
  onClose,
  onOpenItem,
  onToggleFavorite,
  onToggleChest,
  onSavePrice,
  onDeleteEntry,
  onOpenCraft,
  notify,
}: {
  item: MarketItem
  related: MarketItem[]
  sets: MarketSet[]
  itemsById: Map<number, MarketItem>
  favorites: Set<number>
  historyOf: (id: number) => PriceEntry[]
  buyHistoryOf: (id: number) => PriceEntry[]
  priceOf: (id: number) => PriceEntry | null
  now: number
  onClose: () => void
  onOpenItem: (item: MarketItem) => void
  onToggleFavorite: (item: MarketItem) => void
  onToggleChest: (item: MarketItem) => void
  onSavePrice: (id: number, raw: string, side: PriceSide) => number | null
  onDeleteEntry: (id: number, entryId: string) => void
  onOpenCraft: (recipeId: number) => void
  notify: (text: string, kind?: 'сделано' | 'ошибка') => void
}) {
  const entries = historyOf(item.id)
  const buyEntries = buyHistoryOf(item.id)
  const chestActive = latestEntry(entries)?.source === 'chest'
  const stale = staleOf(item.id, historyOf, now)
  const buyStale = staleOf(item.id, buyHistoryOf, now)
  // У запечатанной вещи показываем только её сет без бонусов: до распечатки
  // бонусы сета к ней не применяются.
  const hideSetBonuses = isSealedEquipment(item)
  const [chartSide, setChartSide] = useState<PriceSide>('sale')
  const [craftPick, setCraftPick] = useState<Record<number, number>>({})
  const [craftOpen, setCraftOpen] = useState<Record<number, Record<string, boolean>>>({})
  const dialogRef = useRef<HTMLDivElement>(null)
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({})

  const recipes = [item.recipe, ...(item.recipeVariants ?? [])].filter(
    (recipe): recipe is MarketRecipe => Boolean(recipe),
  )
  let defaultRecipeIndex = 0
  recipes.forEach((recipe, index) => {
    const best = recipes[defaultRecipeIndex]
    if (recipe.successRate == null) return
    if (best?.successRate == null || recipe.successRate < best.successRate) {
      defaultRecipeIndex = index
    }
  })
  const pickedIndex = craftPick[item.id]
  const selectedIndex =
    pickedIndex != null && pickedIndex >= 0 && pickedIndex < recipes.length
      ? pickedIndex
      : defaultRecipeIndex
  const selectedRecipe = recipes[selectedIndex] ?? null
  const successRate = selectedRecipe?.successRate ?? null
  const craftPage = item.kind === 'recipe' || item.kind === 'recipe-other'

  const itemByName = useMemo(() => {
    const map = new Map<string, MarketItem>()
    for (const row of itemsById.values()) {
      map.set(row.name, row)
      const shown = displayName(row)
      if (!map.has(shown)) map.set(shown, row)
    }
    return map
  }, [itemsById])

  const linkTarget = (link: { id: number | null; name: string } | null | undefined) => {
    if (!link) return null
    if (link.id != null) {
      const byId = itemsById.get(Number(link.id))
      if (byId) return byId
    }
    return itemByName.get(link.name) ?? null
  }

  /*
   * Сундуки реагентов и кристаллы: модель сундуков строим по тем же items,
   * что открыты в карточке; цены кристаллов берём из записей рынка.
   */
  const reagentCacheModel = useMemo(
    () => buildReagentCacheModel([...itemsById.values()]),
    [itemsById],
  )
  const crystalByGrade = useMemo(() => {
    const map = new Map<string, MarketItem>()
    for (const row of itemsById.values()) {
      const match = /^Crystal \(([A-Z])-Grade\)$/.exec(row.name)
      if (match && row.group === 'Кристаллы') map.set(match[1], row)
    }
    return map
  }, [itemsById])

  const effectivePriceOf = useMemo(
    () =>
      createEffectivePriceDetails(
        itemsById,
        (id) => priceOf(id)?.price ?? null,
        itemByName,
      ),
    [itemByName, itemsById, priceOf],
  )

  const isAdenaLink = (link: { id: number | null; name: string }): boolean =>
    link.name === 'Adena' || link.id === 57

  const unitPriceOf = (link: { id: number | null; name: string }): number | null => {
    if (isAdenaLink(link)) return 1
    const target = linkTarget(link)
    if (!target) return null
    return effectivePriceOf(target)?.price ?? null
  }

  const rareCandidates = useMemo(
    () =>
      [...itemsById.values()]
        .filter(
          (row) =>
            row.kind === 'rare' && row.id !== item.id && row.targetId === item.id,
        )
        .sort((a, b) => a.name.localeCompare(b.name, 'ru')),
    [item.id, itemsById],
  )

  const pairedWeapon = /^Парн/.test(String(item.weaponClass ?? ''))
  const pairedEnchantBonuses = pairedWeapon
    ? (item.enchantBonuses ?? []).filter((bonus) => bonus.mod === 4 && bonus.description)
    : []

  /*
   * Семья парного оружия: база, её редкие версии и +4-варианты. Открытая
   * карточка может быть самой базой, редкой версией или +4-вариантом —
   * корнем в любом случае остаётся одна и та же база.
   */
  const pairedRoot = useMemo(() => {
    if (!pairedWeapon || item.top !== 'equipment') return null
    if (item.kind === 'base') return item
    if (item.kind === 'rare') {
      return item.targetId != null ? itemsById.get(Number(item.targetId)) ?? null : null
    }
    if (item.kind === 'plus4' && item.targetId != null) {
      const parent = itemsById.get(Number(item.targetId))
      if (!parent) return null
      if (parent.kind === 'base') return parent
      if (parent.kind === 'rare' && parent.targetId != null) {
        return itemsById.get(Number(parent.targetId)) ?? null
      }
    }
    return null
  }, [item, itemsById, pairedWeapon])

  const pairedRares = useMemo(() => {
    if (!pairedRoot) return []
    return [...itemsById.values()]
      .filter((row) => row.kind === 'rare' && row.targetId === pairedRoot.id)
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
  }, [itemsById, pairedRoot])

  const rareEffects = (() => {
    const list = item.rareEffect ? [item.rareEffect] : [...(item.rareEffects ?? [])]
    // +4-вариант обычной базы не хранит редкий эффект сам — берём его у базы.
    if (!list.length && pairedRoot && pairedRoot.id !== item.id) {
      if (pairedRoot.rareEffect) list.push(pairedRoot.rareEffect)
      else if (pairedRoot.rareEffects?.length) list.push(...pairedRoot.rareEffects)
    }
    if (!list.length) {
      for (const row of rareCandidates) {
        if (row.rareEffect) list.push(row.rareEffect)
        else if (row.rareEffects?.length) list.push(...row.rareEffects)
      }
    }
    const seen = new Set<string>()
    return list.filter((effect) => {
      const key = `${effect.name ?? ''}|${effect.description ?? ''}`
      if (!effect.description || seen.has(key)) return false
      seen.add(key)
      return true
    })
  })()

  const rareVariants = useMemo(() => {
    if (item.top !== 'equipment' || item.kind !== 'base') return []
    return rareCandidates
  }, [item.kind, item.top, rareCandidates])

  // Ссылки на +4-варианты: у базы, её редких версий и в карточке самого +4.
  const plus4Variants = useMemo(() => {
    if (item.top !== 'equipment' || item.group !== 'Оружие') return []
    const targets = new Set<number>()
    if (pairedRoot) {
      targets.add(pairedRoot.id)
      for (const row of pairedRares) targets.add(row.id)
    } else {
      targets.add(item.id)
      for (const row of rareVariants) targets.add(row.id)
    }
    return [...itemsById.values()]
      .filter(
        (row) =>
          row.kind === 'plus4' &&
          row.id !== item.id &&
          row.targetId != null &&
          targets.has(Number(row.targetId)),
      )
      .sort((a, b) => a.id - b.id)
  }, [item.group, item.id, item.top, itemsById, pairedRares, pairedRoot, rareVariants])

  const usedIn = useMemo(() => {
    const rows: { item: MarketItem; success: number | null }[] = []
    const seen = new Set<number>()
    const covered = new Set<string>()

    const usesItem = (recipe: MarketRecipe) =>
      recipe.ingredients.some(
        (link) =>
          (link.id != null && Number(link.id) === item.id) ||
          link.name === item.name ||
          link.name === displayName(item),
      )

    const pushRow = (row: MarketItem, success: number | null) => {
      if (seen.has(row.id) || rows.length >= 8) return
      seen.add(row.id)
      rows.push({ item: row, success })
    }

    // Сначала страницы рецептов: в макете «Где используется» показывает
    // именно их, а не базовую вещь, у которой просто есть тот же рецепт.
    for (const row of itemsById.values()) {
      if (row.id === item.id) continue
      if (row.kind !== 'recipe' && row.kind !== 'recipe-other') continue
      const variants = [row.recipe, ...(row.recipeVariants ?? [])].filter(
        (recipe): recipe is MarketRecipe => Boolean(recipe),
      )
      for (const recipe of variants) {
        if (!usesItem(recipe)) continue
        covered.add(`${recipe.result?.id ?? row.targetId}:${recipe.successRate}`)
        pushRow(row, recipe.successRate)
        break
      }
    }

    // Если для какого-то рецепта отдельной страницы нет, показываем базовую
    // вещь — но только когда её рецепт ещё не представлен страницей рецепта.
    for (const row of itemsById.values()) {
      if (row.id === item.id || seen.has(row.id)) continue
      if (row.kind === 'recipe' || row.kind === 'recipe-other') continue
      const variants = [row.recipe, ...(row.recipeVariants ?? [])].filter(
        (recipe): recipe is MarketRecipe => Boolean(recipe),
      )
      for (const recipe of variants) {
        if (!usesItem(recipe)) continue
        const key = `${recipe.result?.id ?? row.targetId}:${recipe.successRate}`
        if (!covered.has(key)) {
          covered.add(key)
          pushRow(row, recipe.successRate)
        }
        break
      }
      if (rows.length >= 8) break
    }

    return rows
  }, [item.id, item.name, itemsById])

  const targetId =
    selectedRecipe?.result?.id ?? item.recipe?.result?.id ?? item.targetId ?? null
  const targetItem = targetId != null ? itemsById.get(Number(targetId)) ?? null : null
  const targetEntry = targetItem ? priceOf(targetItem.id) : null
  const targetStale = targetItem ? staleOf(targetItem.id, historyOf, now) : null
  const targetIsSelf = !item.target && targetItem != null && targetItem.id === item.id

  const historyRows = useMemo(() => {
    const rows: DossierHistoryRow[] = []
    for (const side of ['sale', 'buy'] as const) {
      const list = side === 'sale' ? entries : buyEntries
      list.forEach((entry, index) => {
        const older = index > 0 ? list[index - 1] : null
        rows.push({
          entry,
          side,
          delta:
            older && older.price
              ? ((entry.price - older.price) / older.price) * 100
              : null,
          current: index === list.length - 1,
        })
      })
    }
    rows.sort((a, b) => b.entry.at - a.entry.at || (a.side === 'sale' ? -1 : 1))
    return rows
  }, [buyEntries, entries])

  const rangeSummary = (() => {
    if (entries.length < 2) return null
    const values = entries.map((entry) => entry.price)
    const min = Math.min(...values)
    const max = Math.max(...values)
    const avg = values.reduce((sum, value) => sum + value, 0) / values.length
    const spread = min ? (max / min - 1) * 100 : 0
    return { min, max, avg, spread }
  })()

  const inlay = item.inlay ?? null
  const inlayOption: MarketInlayOption | null = inlay
    ? (sets
        .map((set) => set.inlays?.options?.find((option) => option.name === inlay.option))
        .find(Boolean) ?? null)
    : null
  const inlayBase =
    inlay?.baseId != null ? itemsById.get(Number(inlay.baseId)) ?? null : null
  const inlayCurrentLevel: MarketInlayLevel | null =
    inlay && inlayOption
      ? inlayOption.levels.find((level) => level.level === inlay.level) ?? null
      : null
  const inlayLevelText = inlay
    ? inlayLevelLabel(inlay.level, inlayCurrentLevel?.label)
    : ''
  const renderInlaySkill = (
    skill: MarketInlaySkill | null | undefined,
    compact = false,
  ) => {
    if (!skill) return null
    const title = `${skill.name}${skill.level ? ` · ${skill.level}` : ''}`
    return (
      <div
        className={`mk-b-inlay-skill${compact ? ' mk-compact' : ''}`}
        title={compact ? skill.description || undefined : undefined}
      >
        {skill.icon && <img src={assetUrl(skill.icon)} alt="" loading="lazy" />}
        <div>
          <b>{title}</b>
          {!compact && skill.description && <span>{skill.description}</span>}
        </div>
      </div>
    )
  }
  const renderInlayLevel = (
    level: MarketInlayLevel,
    current = false,
  ) => (
    <div
      className={`mk-b-inlay-level${current ? ' mk-current' : ''}`}
      key={`${level.level}:${current ? 'current' : 'other'}`}
    >
      <b className="mk-b-inlay-level-title">
        {inlayLevelLabel(level.level, level.label)}
        {current ? ' · текущий уровень' : ''}
      </b>
      {level.bonuses?.length > 0 && (
        <ul className="mk-b-bonus-list">
          {level.bonuses.map((line, index) => (
            <li key={`${line}:${index}`}>{line}</li>
          ))}
        </ul>
      )}
      {renderInlaySkill(level.skill, !current)}
    </div>
  )

  const slotValue = dossierSlot(item, targetItem)
  const kindType = item.top === 'skills' ? skillKindLabel(item) : dossierKindType(item)
  const railStats: {
    label: string
    value: string
    accent?: boolean
    sub?: string
    title?: string
  }[] = []
  const facts: [string, string, 'gold'?][] = []
  const category =
    item.top === 'consumable'
      ? 'Расходники'
      : item.top === 'skills'
        ? 'Умения'
        : item.top === 'enchant'
          ? 'Заточки'
          : item.kind === 'sa'
            ? 'Soul Crystal'
            : item.group || '—'

  if (item.kind === 'sa') {
    railStats.push({ label: 'Грейд', value: itemGrade(item) })
    if (item.saEffect?.name) {
      railStats.push({ label: 'Эффект', value: item.saEffect.name, accent: true })
    }
    if (item.soulCrystals?.length) {
      railStats.push({ label: 'Кристаллы', value: String(item.soulCrystals.length) })
    }
    railStats.push({ label: 'ID', value: `#${item.id}` })
    facts.push(['Категория', 'Soul Crystal'])
    if (item.saEffect?.name) facts.push(['Эффект', item.saEffect.name])
    if (item.soulCrystals?.length) {
      facts.push(['Варианты', String(item.soulCrystals.length)])
    }
    facts.push(['Источник', sourceLabel(item)], ['ID', `#${item.id}`])
  } else if (craftPage) {
    // Рецепт: в рельсе — параметры крафта, как в макете «Досье».
    if (selectedRecipe?.level != null) {
      railStats.push({ label: 'Уровень крафта', value: String(selectedRecipe.level), accent: true })
    }
    if (selectedRecipe?.mp != null) {
      railStats.push({ label: 'MP', value: String(selectedRecipe.mp) })
    }
    if (successRate != null) railStats.push({ label: 'Шанс', value: `${successRate}%` })
    if (targetItem) railStats.push({ label: 'Результат', value: displayName(targetItem) })
    railStats.push({ label: 'Грейд', value: itemGrade(item) })
    railStats.push({ label: 'ID', value: `#${item.id}` })
    facts.push(['Категория', item.group || 'Рецепты'])
    if (targetItem) {
      facts.push(['Назначение', targetItem.group || kindType])
      facts.push(['Результат', displayName(targetItem)])
    } else if (item.target) {
      facts.push(['Назначение', kindType], ['Результат', item.target])
    }
    if (successRate != null) facts.push(['Шанс', `${successRate}%`])
    facts.push(['Источник', sourceLabel(item)], ['ID', `#${item.id}`])
  } else if (item.kind === 'part') {
    const amountText = item.amount ? `${item.amount} шт.` : '—'
    railStats.push({ label: 'В рецепте', value: amountText, accent: true })
    railStats.push({
      label: 'Для предмета',
      value: targetItem ? displayName(targetItem) : item.target || '—',
    })
    railStats.push({ label: 'Тип', value: targetItem?.group || kindType })
    railStats.push({ label: 'Слот', value: slotValue || '—' })
    railStats.push({ label: 'Грейд', value: itemGrade(item) })
    railStats.push({ label: 'ID', value: `#${item.id}` })
    facts.push(['Категория', item.group || 'Куски'])
    facts.push(['Назначение', targetItem ? displayName(targetItem) : item.target || '—'])
    facts.push(['Количество', amountText])
    facts.push(['Тип', targetItem?.group || kindType])
    facts.push(['Источник', sourceLabel(item)], ['ID', `#${item.id}`])
  } else if (item.top === 'equipment') {
    if (item.group === 'Оружие') {
      if (item.atkPhys != null) {
        railStats.push({ label: 'Физ. атака', value: String(item.atkPhys), accent: true })
      }
      if (item.atkMag != null) {
        railStats.push({ label: 'Маг. атака', value: String(item.atkMag) })
      }
      if (item.weaponClass) railStats.push({ label: 'Класс', value: item.weaponClass })
    } else if (item.group === 'Броня') {
      if (item.physDef != null) {
        railStats.push({ label: 'Физ. защита', value: String(item.physDef), accent: true })
      }
    } else {
      if (item.mDef != null) {
        railStats.push({ label: 'Маг. защита', value: String(item.mDef), accent: true })
      }
    }
    if (item.mpIncrease != null) {
      railStats.push({ label: 'Бонус MP', value: `+${item.mpIncrease}` })
    }
    if (item.group !== 'Оружие') railStats.push({ label: 'Тип', value: kindType })
    railStats.push({ label: 'Слот', value: slotValue || '—' })
    railStats.push({ label: 'Грейд', value: itemGrade(item) })
    const crystalCount = item.crystalCount != null && item.crystalCount > 0 ? item.crystalCount : null
    const crystalLabel = crystalCount != null ? `Crystal (${itemGrade(item)}-Grade)` : null
    const crystalItem = crystalCount != null ? crystalByGrade.get(itemGrade(item)) ?? null : null
    const crystalPrice = crystalItem ? priceOf(crystalItem.id)?.price ?? null : null
    const crystalTotal =
      crystalCount != null && crystalPrice != null && crystalPrice > 0
        ? crystalCount * crystalPrice
        : null
    if (crystalLabel) {
      railStats.push({
        label: crystalLabel,
        value: formatPrice(crystalCount as number),
        sub: crystalTotal != null ? `${formatPrice(crystalTotal)} ₳` : undefined,
        title:
          crystalTotal != null && crystalItem && crystalPrice != null
            ? `${formatPrice(crystalCount as number)} × ${formatPrice(crystalPrice)} ₳ (${crystalItem.name})`
            : undefined,
      })
    }
    railStats.push({ label: 'ID', value: `#${item.id}` })

    facts.push(['Категория', item.group || '—'], ['Тип', kindType])
    facts.push(['Слот', slotValue || '—'], ['Грейд', itemGrade(item)])
    if (inlay) {
      facts.push(['Инкрустация', `${inlay.option} · ${inlayLevelText}`])
      facts.push(['Вариант', inlay.foundation ? 'Foundation (редкий)' : 'Обычный'])
    }
    if (item.set) facts.push(['Сет', item.set])
    else if (item.group === 'Оружие') facts.push(['Источник', sourceLabel(item)])
    if (crystalLabel) {
      facts.push(['Кристаллизация', `${crystalLabel} × ${formatPrice(crystalCount as number)}`])
      if (crystalTotal != null) {
        facts.push(['Цена кристаллизации', `${formatPrice(crystalTotal)} ₳`, 'gold'])
      }
    }
    facts.push(['ID', `#${item.id}`])
  } else if (item.top === 'consumable') {
    railStats.push({ label: 'Группа', value: item.group || '—', accent: true })
    railStats.push({
      label: 'Тип',
      value: item.kind === 'potion' ? 'Расходник' : kindType,
    })
    if (selectedRecipe?.level != null) {
      railStats.push({ label: 'Крафт', value: `${selectedRecipe.level} ур.` })
    }
    if (selectedRecipe?.mp != null) {
      railStats.push({ label: 'MP', value: String(selectedRecipe.mp) })
    }
    if (successRate != null) railStats.push({ label: 'Шанс', value: `${successRate}%` })
    railStats.push({ label: 'ID', value: `#${item.id}` })

    facts.push(['Категория', 'Расходники'], ['Группа', item.group || '—'])
    facts.push(['Тип', kindType], ['Грейд', itemGrade(item)])
    facts.push(['Источник', sourceLabel(item)], ['ID', `#${item.id}`])
  } else if (item.top === 'skills') {
    railStats.push({ label: 'Группа', value: item.group || '—', accent: true })
    railStats.push({ label: 'Тип', value: kindType })
    railStats.push({ label: 'Грейд', value: itemGrade(item) })
    railStats.push({ label: 'ID', value: `#${item.id}` })

    facts.push(['Категория', 'Умения'], ['Группа', item.group || '—'])
    facts.push(['Тип', kindType], ['Источник', sourceLabel(item)], ['ID', `#${item.id}`])
  } else if (item.top === 'enchant') {
    const enchant = enchantTarget(item)
    railStats.push({ label: 'Применение', value: enchant.short, accent: true })
    railStats.push({ label: 'Тип', value: kindType })
    railStats.push({ label: 'Группа', value: item.group || 'Заточки' })
    railStats.push({ label: 'Грейд', value: itemGrade(item) })
    railStats.push({ label: 'ID', value: `#${item.id}` })

    facts.push(['Категория', item.group || 'Заточки'])
    if (item.sub) facts.push(['Подкатегория', item.sub])
    facts.push(['Применение', enchant.long], ['Расход', '1 свиток'])
    facts.push(['Источник', sourceLabel(item)], ['ID', `#${item.id}`])
  } else {
    railStats.push({ label: 'Группа', value: item.group || '—', accent: true })
    railStats.push({ label: 'Тип', value: kindType })
    railStats.push({ label: 'Грейд', value: itemGrade(item) })
    const cacheNeeds =
      item.top === 'alchemy' ? (reagentCacheModel.needs.get(item.id) ?? []) : []
    railStats.push({ label: 'ID', value: `#${item.id}` })
    if (cacheNeeds.length) {
      const approxTotal = cacheNeeds.reduce((sum, need) => sum + need.approx, 0)
      const cachePrices = cacheNeeds.map((need) => {
        const cacheItem = itemsById.get(need.cacheId) ?? null
        return {
          need,
          cacheItem,
          price: cacheItem ? (priceOf(cacheItem.id)?.price ?? null) : null,
        }
      })
      const cacheTotal =
        cachePrices.length > 0 &&
        cachePrices.every((row) => row.price != null && row.price > 0)
          ? cachePrices.reduce(
              (sum, row) => sum + row.need.approx * (row.price as number),
              0,
            )
          : null
      railStats.push({
        label:
          cacheNeeds.length === 1
            ? `Сундуки · Tier ${cacheNeeds[0].tier}`
            : 'Сундуки реагентов',
        value: `≈ ${formatPrice(approxTotal)} шт.`,
        sub: cacheTotal != null ? `${formatPrice(cacheTotal)} ₳` : undefined,
        title: cachePrices
          .map(
            (row) =>
              `${row.need.cacheName}: ≈ ${formatPrice(row.need.approx)} шт. (в среднем ${row.need.boxes.toFixed(1)} открытий)${
                row.price != null && row.price > 0
                  ? ` · ${formatPrice(row.need.approx)} × ${formatPrice(row.price)} ₳`
                  : ''
              }`,
          )
          .join('; '),
      })
      facts.push(['Категория', category], ['Тип', kindType])
      facts.push(['Грейд', itemGrade(item)], ['Источник', sourceLabel(item)])
      facts.push([
        'Сундуки реагентов',
        cacheNeeds
          .map((need) => `${need.cacheName} × ≈ ${formatPrice(need.approx)} шт.`)
          .join(' · '),
      ])
      if (cacheTotal != null) {
        facts.push(['Цена в сундуках', `${formatPrice(cacheTotal)} ₳`, 'gold'])
      }
    } else {
      facts.push(['Категория', category], ['Тип', kindType])
      facts.push(['Грейд', itemGrade(item)], ['Источник', sourceLabel(item)])
    }
    facts.push(['ID', `#${item.id}`])
  }

  const badges: string[] = [itemGrade(item)]
  const kindBadge =
    item.kind === 'base' || item.kind === 'plus4'
      ? String(item.type || '')
      : item.kind === 'rare'
        ? 'Rare'
        : DOSSIER_KIND_BADGE[item.kind] || ''
  if (kindBadge) badges.push(kindBadge)
  if (item.kind === 'recipe' || item.kind === 'recipe-other') {
    if (successRate != null) badges.push(`${successRate}%`)
  } else if (item.kind === 'part') {
    if (item.amount) badges.push(`${item.amount} шт.`)
  } else if (item.kind === 'rare') {
    badges.push(item.set || 'Редкий')
  } else if (item.kind === 'inlay') {
    if (item.inlay?.foundation) badges.push('Foundation')
    badges.push(item.set || 'Инкрустация')
  } else if (item.kind === 'sa') {
    if (item.saEffect?.name) badges.push(item.saEffect.name)
  } else if (item.kind === 'plus4') {
    badges.push('+4')
  } else if (item.top === 'equipment') {
    badges.push(item.set || 'Base')
  } else if (item.top === 'consumable') {
    badges.push(selectedRecipe ? 'Крафт' : sourceLabel(item))
  } else if (item.top === 'enchant') {
    if (item.sub) badges.push(item.sub)
  } else if (item.top === 'skills') {
    badges.push(sourceLabel(item))
  }

  /* Ингредиенты выбранного рецепта и их стоимость. На странице самого рецепта
     база иногда указывает его же первым ингредиентом — это не ингредиент. */
  const ingredientRows = (selectedRecipe?.ingredients ?? [])
    .filter(
      (link) =>
        !(
          craftPage &&
          ((link.id != null && Number(link.id) === item.id) ||
            link.name === item.name ||
            link.name === displayName(item))
        ),
    )
    .map((link) => {
      const target = linkTarget(link)
      const amount = link.amount ?? 1
      const adena = isAdenaLink(link)
      const effective = !adena && target ? effectivePriceOf(target) : null
      const unitPrice = adena ? 1 : effective?.price ?? null
      return {
        link,
        amount,
        unitPrice,
        totalPrice: unitPrice != null ? unitPrice * amount : null,
        target,
        stale: target ? staleOf(target.id, historyOf, now) : null,
        priceMode: adena ? null : effective?.mode ?? null,
        marketPrice: effective?.marketPrice ?? null,
        craftPrice: effective?.craftPrice ?? null,
        craft: !adena && effective?.mode === 'craft' ? effective.craft : null,
      }
    })
  const hasRecipeIngredient = ingredientRows.some((row) =>
    /^Recipe:/i.test(row.link.name),
  )
  if (
    selectedRecipe &&
    item.top === 'equipment' &&
    (itemGrade(item) === 'A' || itemGrade(item) === 'B') &&
    item.kind !== 'recipe' &&
    item.kind !== 'recipe-other' &&
    !hasRecipeIngredient
  ) {
    const recipeItem =
      [...itemsById.values()].find(
        (row) =>
          (row.kind === 'recipe' || row.kind === 'recipe-other') &&
          row.targetId === item.id &&
          row.recipe?.successRate === selectedRecipe.successRate,
      ) ??
      [...itemsById.values()].find(
        (row) =>
          (row.kind === 'recipe' || row.kind === 'recipe-other') &&
          row.targetId === item.id,
      ) ??
      null
    if (recipeItem) {
      const recipePrice = unitPriceOf({ id: recipeItem.id, name: recipeItem.name })
      ingredientRows.unshift({
        link: {
          id: recipeItem.id,
          name: recipeItem.name,
          grade: recipeItem.grade,
          icon: recipeItem.icon,
          url: recipeItem.url ?? null,
          amount: 1,
        },
        amount: 1,
        unitPrice: recipePrice,
        totalPrice: recipePrice,
        target: recipeItem,
        stale: staleOf(recipeItem.id, historyOf, now),
        priceMode: null,
        marketPrice: null,
        craftPrice: null,
        craft: null,
      })
    }
  }
  const craftNodes = selectedRecipe
    ? buildModalCraftNodes(
        ingredientRows.map((row) => ({ link: row.link, amount: row.amount })),
        {
          linkTarget,
          effectivePriceOf,
          staleOf: (target) => staleOf(target.id, historyOf, now),
          isAdenaLink,
        },
        selectedRecipe.result?.id != null ? Number(selectedRecipe.result.id) : null,
      )
    : []
  const craftDefaultOpen = defaultOpenCraftKeys(craftNodes)
  const craftAllKeys = collectCraftKeys(craftNodes)
  const craftOpened = craftOpen[item.id] ?? craftDefaultOpen
  const toggleCraftNode = (key: string) => {
    setCraftOpen((previous) => {
      const current = previous[item.id] ?? craftDefaultOpen
      return { ...previous, [item.id]: { ...current, [key]: !current[key] } }
    })
  }
  const setCraftOpenAll = (value: boolean) => {
    setCraftOpen((previous) => ({
      ...previous,
      [item.id]: Object.fromEntries([...craftAllKeys].map((key) => [key, value])),
    }))
  }
  const ingredientsComplete =
    ingredientRows.length > 0 && ingredientRows.every((row) => row.unitPrice != null)
  const craftCost = ingredientsComplete
    ? ingredientRows.reduce(
        (sum, row) => sum + (row.unitPrice ?? 0) * row.amount,
        0,
      )
    : null
  const expectedCost =
    craftCost != null && successRate
      ? Math.round(craftCost / (successRate / 100))
      : null
  const craftResult = selectedRecipe?.result ?? null
  const craftResultTarget = linkTarget(craftResult)
  const craftResultEntry = craftResultTarget ? priceOf(craftResultTarget.id) : null
  const craftResultPrice = craftResultEntry?.price ?? null
  const craftResultAmount = craftResult?.amount ?? 1
  const craftResultValue =
    craftResultPrice != null ? craftResultPrice * craftResultAmount : null
  const craftCostOver =
    craftCost != null && craftResultValue != null && craftCost > craftResultValue
  const expectedCostOver =
    expectedCost != null && craftResultValue != null && expectedCost > craftResultValue

  /* Распечатка запечатанного A-предмета: те же строки ингредиентов и цен, что
     в дереве крафта, но без вложенных веток — кристаллы A/B или катализатор
     алхимии плюс адена. */
  const unsealCost =
    isSealedEquipment(item) && itemGrade(item) === 'A' ? item.unseal ?? null : null
  const unsealAlternative = unsealCost?.alternative ?? null
  const adenaIcon =
    item.recipe?.ingredients.find((link) => isAdenaLink(link))?.icon ??
    'icons-mw/etc_adena_i00.png'
  const buildUnseal = (links: MarketRecipeLink[], keyPrefix: string) => {
    const rows = links.map((link, index) => {
      const target = linkTarget(link)
      const adena = isAdenaLink(link)
      const amount = link.amount ?? 1
      const effective = !adena && target ? effectivePriceOf(target) : null
      const unitPrice = adena ? 1 : effective?.price ?? null
      return {
        key: `${keyPrefix}-${index}`,
        target,
        link,
        amount,
        unitPrice,
        totalPrice: unitPrice != null ? unitPrice * amount : null,
        stale: target && !adena ? staleOf(target.id, historyOf, now) : null,
        mode: adena ? ('adena' as const) : effective?.mode ?? null,
        marketPrice: effective?.marketPrice ?? null,
      }
    })
    const nodes: ModalCraftNode[] = rows.map((row) => ({
      key: row.key,
      target: row.target,
      name: row.link.name,
      icon: row.link.icon ?? row.target?.icon ?? null,
      grade: row.link.grade ?? row.target?.grade ?? null,
      amount: row.amount,
      unitPrice: row.unitPrice,
      totalPrice: row.totalPrice,
      mode: row.mode,
      marketPrice: row.marketPrice,
      recipe: null,
      stale: row.stale,
      children: [],
    }))
    const total =
      rows.length > 0 && rows.every((row) => row.unitPrice != null)
        ? rows.reduce((sum, row) => sum + (row.unitPrice ?? 0) * row.amount, 0)
        : null
    return { nodes, total }
  }
  const unsealCrystalLinks: MarketRecipeLink[] = (() => {
    if (!unsealCost) return []
    const crystalA = crystalByGrade.get('A') ?? null
    const crystalB = crystalByGrade.get('B') ?? null
    return [
      {
        id: crystalA?.id ?? 1461,
        name: crystalA?.name ?? 'Crystal (A-Grade)',
        grade: crystalA?.grade ?? 'A',
        icon: crystalA?.icon ?? null,
        url: crystalA?.url ?? null,
        amount: unsealCost.a,
        kind: 'material',
      },
      {
        id: crystalB?.id ?? 1460,
        name: crystalB?.name ?? 'Crystal (B-Grade)',
        grade: crystalB?.grade ?? 'B',
        icon: crystalB?.icon ?? null,
        url: crystalB?.url ?? null,
        amount: unsealCost.b,
        kind: 'material',
      },
      {
        id: 57,
        name: 'Adena',
        grade: 'NG',
        icon: adenaIcon,
        url: null,
        amount: unsealCost.adena,
        kind: 'material',
      },
    ]
  })()
  const unsealCrystal = buildUnseal(unsealCrystalLinks, 'unseal')
  const unsealNodes = unsealCrystal.nodes
  const unsealTotal = unsealCrystal.total
  const catalystItem =
    itemsById.get(UNSEAL_CATALYST_ID) ??
    itemByName.get(UNSEAL_CATALYST_NAME) ??
    null
  const unsealAlternativeLinks: MarketRecipeLink[] =
    unsealCost && unsealAlternative
      ? [
          {
            id: catalystItem?.id ?? UNSEAL_CATALYST_ID,
            name: catalystItem?.name ?? UNSEAL_CATALYST_NAME,
            grade: catalystItem?.grade ?? 'NG',
            icon: catalystItem?.icon ?? null,
            url: catalystItem?.url ?? null,
            amount: unsealAlternative.catalyst,
            kind: 'material',
          },
          {
            id: 57,
            name: 'Adena',
            grade: 'NG',
            icon: adenaIcon,
            url: null,
            amount: unsealAlternative.adena,
            kind: 'material',
          },
        ]
      : []
  const unsealAlternativeResult = buildUnseal(unsealAlternativeLinks, 'unseal-alt')
  const unsealAlternativeNodes = unsealAlternativeResult.nodes
  const unsealAlternativeTotal = unsealAlternativeResult.total
  const unsealBest = cheaperUnsealOption(unsealTotal, unsealAlternativeTotal)
  const unsealDiff =
    unsealBest != null && unsealTotal != null && unsealAlternativeTotal != null
      ? Math.abs(unsealTotal - unsealAlternativeTotal)
      : null

  // Рецепт, который откроет мастерская по кнопке «В крафт»: для страницы
  // рецепта — сам рецепт, для предмета — рецепт-предмет, делающий результат
  // выбранного рецепта, либо встроенный рецепт с синтетическим id -item.id.
  const craftRecipeId = useMemo(() => {
    if (item.kind === 'recipe' || item.kind === 'recipe-other') {
      return selectedRecipe?.result?.id != null ? item.id : null
    }
    const resultId = selectedRecipe?.result?.id ?? item.recipe?.result?.id ?? null
    if (resultId == null) return null
    let best: { id: number; rate: number } | null = null
    for (const row of itemsById.values()) {
      if (row.kind !== 'recipe' && row.kind !== 'recipe-other') continue
      const recipe = row.recipe
      if (!recipe?.result || recipe.result.id !== resultId) continue
      const rate = recipe.successRate ?? 100
      if (!best || rate > best.rate || (rate === best.rate && row.id < best.id)) {
        best = { id: row.id, rate }
      }
    }
    if (best) return best.id
    if (item.recipe?.result?.id === resultId && item.kind !== 'recipe' && item.kind !== 'recipe-other') {
      return -item.id
    }
    return null
  }, [item.id, item.kind, item.recipe, itemsById, selectedRecipe])

  const saRows = (item.saEffects ?? []).map((effect, index) => {
    const soul =
      (item.soulCrystals ?? []).find((candidate) => {
        const additional = String(candidate.additional ?? '').toLowerCase()
        const name = String(candidate.name ?? '').toLowerCase()
        const effectName = String(effect.name ?? '').toLowerCase()
        return additional === effectName || name.includes(effectName)
      }) ?? (item.soulCrystals ?? [])[index]
    return {
      effect,
      soul: soul ?? null,
      target: soul ? linkTarget({ id: soul.id, name: soul.name }) : null,
    }
  })
  const saParent =
    item.saParent != null ? itemsById.get(Number(item.saParent)) ?? null : null

  const saRequirementCost = (
    requirements: { id: number | null; name: string; amount: number | null }[],
  ) => {
    if (!requirements.length) return null
    let total = 0
    for (const requirement of requirements) {
      const price = unitPriceOf(requirement)
      if (price == null) return null
      total += price * (requirement.amount ?? 1)
    }
    return total
  }

  const renderSaRequirements = (
    requirements: { id: number | null; name: string; amount: number | null }[],
  ) => (
    <span className="mk-b-sa-req">
      {requirements.map((requirement, index) => {
        const target = linkTarget(requirement)
        const label = `${requirement.name}${
          requirement.amount != null ? ` ×${formatPrice(requirement.amount)}` : ''
        }`
        return (
          <Fragment key={`${requirement.id ?? requirement.name}-${index}`}>
            {index > 0 && <span className="mk-b-sa-sep">·</span>}
            {target ? (
              <button
                className="mk-b-sa-req-link"
                type="button"
                title={`Открыть карточку: ${requirement.name}`}
                onClick={() => onOpenItem(target)}
              >
                {label}
              </button>
            ) : (
              <span>{label}</span>
            )}
          </Fragment>
        )
      })}
    </span>
  )

  const renderSaCost = (
    requirements: { id: number | null; name: string; amount: number | null }[],
  ) => {
    if (!requirements.length) return null
    const total = saRequirementCost(requirements)
    return (
      <span
        className={`mk-b-sa-cost${total == null ? ' mk-b-sa-cost-missing' : ''}`}
        title={
          total == null
            ? 'Введите цены Gemstone и Soul Crystal в списке рынка'
            : 'Стоимость Gemstone и Soul Crystal'
        }
      >
        {total == null ? 'Укажите стоимость' : `${formatPrice(total)} ₳`}
      </span>
    )
  }

  const scrollTo = (key: string) => {
    sectionRefs.current[key]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  useEscapeClose(onClose)
  const backdrop = useBackdropDismiss(onClose)

  useEffect(() => {
    dialogRef.current?.scrollTo({ top: 0 })
  }, [item.id])

  const sections: DossierSection[] = []
  sections.push({
    key: 'price',
    title: 'Цена и график',
    nav: 'Цена',
    content: (
      <DossierChart
        entries={chartSide === 'buy' ? buyEntries : entries}
        side={chartSide}
        entry={chartSide === 'buy' ? latestEntry(buyEntries) : latestEntry(entries)}
        stale={chartSide === 'buy' ? buyStale : stale}
        onSideChange={setChartSide}
      />
    ),
  })

  if (item.kind === 'sa' && item.saEffect) {
    const requirements = [...(item.saRequires ?? [])]
    sections.push({
      key: 'sa',
      title: 'Боевые свойства',
      nav: 'Свойства',
      aside: saParent ? displayName(saParent) : 'SA',
      content: (
        <div className="mk-b-panel">
          {saParent && (
            <button
              className="mk-b-back"
              type="button"
              onClick={() => onOpenItem(saParent)}
            >
              ← {displayName(saParent)}
            </button>
          )}
          <div className="mk-b-sa-list merged">
            <div className="mk-b-sa-row merged">
              <b>{item.saEffect.name || 'SA'}</b>
              {item.saEffect.description && (
                <span className="mk-b-sa-effect">{item.saEffect.description}</span>
              )}
              {requirements.length > 0 && (
                <span className="mk-b-sa-foot">
                  {renderSaRequirements(requirements)}
                  {renderSaCost(requirements)}
                </span>
              )}
            </div>
          </div>
        </div>
      ),
    })
  } else if (saRows.length > 0) {
    sections.push({
      key: 'sa',
      title: 'Боевые свойства',
      nav: 'Свойства',
      aside: `${saRows.length} ${plural(saRows.length, 'вариант', 'варианта', 'вариантов')}`,
      content: (
        <div className="mk-b-panel">
          {item.saCommon?.description && (
            <div className="mk-b-sa-common">
              <b>{item.saCommon.name || 'Общее'}</b>
              <span>{item.saCommon.description}</span>
            </div>
          )}
          <div className="mk-b-sa-list merged">
            {saRows.map((row, index) => {
              const requirements = [...(row.soul?.requirements ?? [])]
              return (
                <div
                  className="mk-b-sa-row merged"
                  key={`${row.effect.name ?? 'sa'}-${index}`}
                >
                  {row.target ? (
                    <button
                      className="mk-b-sa-link"
                      type="button"
                      onClick={() => onOpenItem(row.target as MarketItem)}
                      title={`Открыть карточку: ${row.soul?.name ?? row.effect.name}`}
                    >
                      {row.soul?.name ?? row.effect.name}
                    </button>
                  ) : (
                    <b>{row.soul?.name ?? row.effect.name}</b>
                  )}
                  <span className="mk-b-sa-effect">{row.effect.description}</span>
                  {requirements.length > 0 && (
                    <span className="mk-b-sa-foot">
                      {renderSaRequirements(requirements)}
                      {renderSaCost(requirements)}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      ),
    })
  }

  // Парное оружие без редких версий: блок посвящён только заточке +4,
  // иначе «Редкие версии» обещали бы то, чего у оружия нет.
  const pairedNoRare =
    pairedWeapon &&
    rareEffects.length === 0 &&
    pairedRares.length === 0 &&
    rareVariants.length === 0

  const pairEnhancedShow = (): boolean => pairedEnchantBonuses.length > 0

  // «Готовые варианты» парного оружия показывают всю семью, кроме самой карточки.
  const readyVariants: { row: MarketItem; label: string }[] = []
  {
    const seen = new Set<number>()
    const push = (row: MarketItem) => {
      if (row.id === item.id || seen.has(row.id)) return
      seen.add(row.id)
      readyVariants.push({
        row,
        label:
          row.kind === 'plus4' && displayName(row) === displayName(item)
            ? `${displayName(row)} — заточка +4`
            : displayName(row),
      })
    }
    if (item.kind === 'base' || !pairedRoot) {
      for (const row of rareVariants) push(row)
      for (const row of plus4Variants) push(row)
    } else {
      push(pairedRoot)
      for (const row of pairedRares) push(row)
      for (const row of plus4Variants) push(row)
    }
  }

  const hasRareBlock =
    rareEffects.length > 0 ||
    readyVariants.length > 0 ||
    plus4Variants.length > 0 ||
    pairEnhancedShow()
  if (hasRareBlock) {
    const variantCount = readyVariants.length
    sections.push({
      key: 'rare',
      title: pairedNoRare ? 'Заточка +4' : 'Редкие версии',
      nav: pairedNoRare ? 'Заточка +4' : 'Редкие',
      aside:
        item.kind === 'rare'
          ? 'Rare'
          : pairedNoRare
            ? pairedEnchantBonuses.length > 0
              ? 'Предметное'
              : `${variantCount} ${plural(
                  variantCount,
                  'версия',
                  'версии',
                  'версий',
                )}`
            : rareEffects.length > 0
              ? `${rareEffects.length} ${plural(
                  rareEffects.length,
                  'эффект',
                  'эффекта',
                  'эффектов',
                )}`
              : `${variantCount} ${plural(
                  variantCount,
                  'версия',
                  'версии',
                  'версий',
                )}`,
      content: (
        <div className="mk-b-panel">
          {(rareEffects.length > 0 || pairEnhancedShow()) && (
            <div className="mk-b-rare-list">
              {rareEffects.map((effect, index) => (
                <div className="mk-b-rare-row" key={`${effect.name ?? 'rare'}-${index}`}>
                  {effect.name && <b>{effect.name}</b>}
                  <span>{effect.description}</span>
                </div>
              ))}
              {pairEnhancedShow() && (
                <div className="mk-b-rare-row mk-b-plus4-row">
                  <b>Заточка +4</b>
                  <span>{pairedEnchantBonuses.map((bonus) => bonus.description).join(' · ')}</span>
                </div>
              )}
            </div>
          )}
          {readyVariants.length > 0 && (
            <div className="mk-b-links">
              <span>Готовые варианты:</span>
              {readyVariants.map(({ row, label }) => (
                <button
                  className="mk-b-link"
                  type="button"
                  key={row.id}
                  onClick={() => onOpenItem(row)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      ),
    })
  }

  if (inlay) {
    const otherLevels =
      inlayOption?.levels.filter((level) => level.level !== inlay.level) ?? []
    const classes = (inlayOption?.classes ?? []).map(inlayClassLabel).filter(Boolean)
    const baseEntry = inlayBase ? priceOf(inlayBase.id) : null
    const baseStale = inlayBase ? staleOf(inlayBase.id, historyOf, now) : null
    sections.push({
      key: 'inlay',
      title: 'Инкрустация',
      nav: 'Инкрустация',
      aside: `${inlay.option} · ${inlayLevelText}`,
      content: (
        <div className="mk-b-panel mk-b-inlay">
          {inlayBase && (
            <button
              className="mk-b-target mk-b-inlay-base"
              type="button"
              onClick={() => onOpenItem(inlayBase)}
            >
              <img src={iconUrl(inlayBase)} alt="" loading="lazy" />
              <span className="mk-b-target-info">
                <b>{displayName(inlayBase)}</b>
                <span>
                  Базовый предмет ·{' '}
                  {inlay.foundation ? 'Foundation (редкий вариант)' : 'обычный вариант'}
                </span>
              </span>
              <span className="mk-b-target-price">
                <b>{baseEntry ? `${formatPrice(baseEntry.price)} ₳` : '—'}</b>
                <small className={baseStale ? `mk-age-${baseStale.group}` : ''}>
                  {ageText(baseEntry, baseStale ?? staleOf(inlayBase.id, historyOf, now))}
                </small>
              </span>
            </button>
          )}
          <div className="mk-b-inlay-head">
            <b>{inlay.option}</b>
            {classes.length > 0 && <span>{classes.join(' · ')}</span>}
          </div>
          {inlayOption ? (
            <>
              {inlayCurrentLevel ? (
                renderInlayLevel(inlayCurrentLevel, true)
              ) : (
                <div className="mk-b-inlay-note">
                  Для уровня {inlayLevelText} бонусы и умение инкрустации в источнике
                  не описаны — доступны только характеристики предмета.
                </div>
              )}
              {otherLevels.length > 0 && (
                <div className="mk-b-inlay-others">
                  <div className="mk-b-inlay-subtitle">Другие уровни опции</div>
                  {otherLevels.map((level) => renderInlayLevel(level))}
                </div>
              )}
            </>
          ) : (
            <div className="mk-b-inlay-note">Описание опции не найдено.</div>
          )}
        </div>
      ),
    })
  }

  if (sets.length > 0) {
    sections.push({
      key: 'set',
      title: 'Сет и комплект',
      nav: 'Сет',
      aside:
        sets.length === 1 && sets[0].isEpic
          ? '1 предмет'
          : `${sets.length} ${plural(sets.length, 'вариант', 'варианта', 'вариантов')}`,
      content: (
        <div className="mk-b-panel mk-b-set">
          {sets.map((set) => {
            const rareGroups = hideSetBonuses
              ? []
              : (set.rareBonuses || [])
                  .map((group) => ({
                    ...group,
                    bonuses: (group.bonuses || []).filter(Boolean),
                  }))
                  .filter((group) => group.bonuses.length > 0)
            const totals = hideSetBonuses ? [] : (set.totals || []).filter(Boolean)
            const shield = hideSetBonuses ? [] : (set.shieldBonuses || []).filter(Boolean)
            const bonusLines = hideSetBonuses
              ? []
              : (set.bonuses || [])
                  .filter(Boolean)
                  .concat(shield.map((line) => `Щит: ${line}`))
            const pieceRows = sortSetItems(
              set.pieces
                .map((pieceId) => itemsById.get(pieceId))
                .filter((piece): piece is MarketItem => Boolean(piece)),
            )
            return (
              <div className={`mk-b-set-variant${set.isEpic ? ' mk-b-set-epic' : ''}`} key={set.id} title={setDisplayName(set)}>
                <div className="mk-b-set-meta">
                  <span>{dossierSetVariant(set)}</span>
                  <span>{set.isEpic ? 'Epic' : `${setGrade(set)}-грейд`}</span>
                  <span>
                    {set.pieces.length} {plural(set.pieces.length, 'часть', 'части', 'частей')}
                  </span>
                </div>
                {bonusLines.length > 0 && (
                  <ul className="mk-b-bonus-list">
                    {bonusLines.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                )}
                {totals.length > 0 && (
                  <div className="mk-b-totals">
                    {totals.map((total) => (
                      <span className="mk-b-total" key={total}>
                        {total}
                      </span>
                    ))}
                  </div>
                )}
                <div className="mk-b-set-pieces">
                  {pieceRows.map((piece) => {
                    const pieceEntry = priceOf(piece.id)
                    const pieceStale = staleOf(piece.id, historyOf, now)
                    return (
                      <button
                        className={`mk-b-set-piece${piece.id === item.id ? ' current' : ''}`}
                        type="button"
                        key={piece.id}
                        onClick={() => onOpenItem(piece)}
                      >
                        <img src={iconUrl(piece)} alt="" loading="lazy" />
                        <span className="mk-b-set-piece-name">
                          <b>{displayName(piece)}</b>
                          <small>{dossierSlot(piece) || piece.group}</small>
                        </span>
                        <span className="mk-b-set-piece-price">
                          <b>{pieceEntry ? formatPrice(pieceEntry.price) : '—'}</b>
                          <small className={`mk-age-${pieceStale.group}`}>
                            {ageText(pieceEntry, pieceStale)}
                          </small>
                        </span>
                      </button>
                    )
                  })}
                </div>
                {rareGroups.length > 0 && (
                  <div className="mk-b-set-rare">
                    <b className="mk-b-set-rare-title">Бонусы редких частей</b>
                    {rareGroups.map((group) => (
                      <div className="mk-b-set-rare-group" key={group.label}>
                        <b>{group.label}</b>
                        <ul>
                          {group.bonuses.map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ),
    })
  }

  if (selectedRecipe) {
    sections.push({
      key: 'craft',
      title: 'Крафт',
      nav: 'Крафт',
      aside: `${selectedRecipe.level ?? '—'} ур. · ${selectedRecipe.mp ?? '—'} MP`,
      content: (
        <div className="mk-b-panel mk-b-craft">
          <div className="mk-b-chips">
            {selectedRecipe.level != null && (
              <span className="mk-b-chip">
                <b>{selectedRecipe.level}</b> ур.
              </span>
            )}
            {selectedRecipe.mp != null && (
              <span className="mk-b-chip">
                <b>{selectedRecipe.mp}</b> MP
              </span>
            )}
            {successRate != null && (
              <span className="mk-b-chip mk-b-chip-active">
                <b>{successRate}%</b> успех
              </span>
            )}
            {selectedRecipe.rareChance != null && (
              <span
                className="mk-b-chip mk-b-chip-rare"
                title="Шанс получить редкую версию предмета при успешном крафте"
              >
                <b>{selectedRecipe.rareChance}%</b> редкий
              </span>
            )}
            {craftCost != null ? (
              <span
                className={`mk-b-chip mk-b-chip-cost${
                  craftCostOver ? ' mk-b-cost-over' : ''
                }`}
                title={
                  craftCostOver
                    ? 'Стоимость попытки выше цены продажи результата'
                    : undefined
                }
              >
                <b>{formatPrice(craftCost)} ₳</b> за попытку
              </span>
            ) : (
              <span
                className="mk-b-chip mk-b-chip-muted"
                title="Введите рыночную цену каждого ингредиента"
              >
                Укажите цены для пересчёта
              </span>
            )}
            {craftRecipeId != null && (
              <button
                type="button"
                className="mk-b-chip mk-b-chip-active mk-b-chip-craft"
                title="Добавить в план крафта мастерской"
                onClick={() => {
                  const craftName = prettyName(
                    selectedRecipe?.result?.name ?? item.name,
                  )
                  notify(`«${craftName}» добавлен в план крафта`)
                  onOpenCraft(craftRecipeId)
                }}
              >
                <IconAnvil />
                В крафт
              </button>
            )}
          </div>
          {selectedRecipe.rareChance != null && (
            <p className="mk-b-craft-rare">
              Шанс скрафтить редкую вещь: <b>{selectedRecipe.rareChance}%</b>
              {selectedRecipe.rareResult?.name ? (
                <>
                  {' '}
                  · редкий вариант:{' '}
                  {(() => {
                    const rareId = selectedRecipe.rareResult?.id
                    const rareTarget =
                      rareId != null ? itemsById.get(Number(rareId)) ?? null : null
                    const rareName = prettyName(selectedRecipe.rareResult?.name)
                    return rareTarget ? (
                      <button
                        type="button"
                        className="mk-b-craft-rare-link"
                        onClick={() => onOpenItem(rareTarget)}
                      >
                        {rareName}
                      </button>
                    ) : (
                      <span>{rareName}</span>
                    )
                  })()}
                </>
              ) : null}
            </p>
          )}
          <div className="mk-b-tree">
            <div className="mk-b-tree-head">
              <span>
                Ингредиенты{' '}
                <b>
                  {ingredientRows.length}{' '}
                  {plural(
                    ingredientRows.length,
                    'позиция',
                    'позиции',
                    'позиций',
                  )}
                </b>
              </span>
              <span className="mk-b-tree-spacer" />
              {craftAllKeys.size > 0 && (
                <>
                  <button
                    type="button"
                    className="mk-b-tree-tool"
                    title="Раскрыть все ветки"
                    onClick={() => setCraftOpenAll(true)}
                  >
                    Развернуть
                  </button>
                  <button
                    type="button"
                    className="mk-b-tree-tool"
                    title="Свернуть ветки"
                    onClick={() => setCraftOpenAll(false)}
                  >
                    Свернуть
                  </button>
                </>
              )}
            </div>
            <div className="mk-b-tree-body">
              {craftNodes.map((node) => (
                <ModalCraftTreeNode
                  key={node.key}
                  node={node}
                  open={craftOpened}
                  onToggle={toggleCraftNode}
                  onOpenItem={onOpenItem}
                />
              ))}
            </div>
          </div>
          {craftResult && (
            <div className="mk-b-result">
              {craftResult.icon && (
                <img src={assetUrl(craftResult.icon)} alt="" loading="lazy" />
              )}
              <div className="mk-b-result-info">
                <small>Результат</small>
                {craftResultTarget ? (
                  <button
                    className="mk-b-result-name"
                    type="button"
                    onClick={() => onOpenItem(craftResultTarget)}
                  >
                    {prettyName(craftResult.name)}
                  </button>
                ) : (
                  <b>{prettyName(craftResult.name)}</b>
                )}
              </div>
              <div
                className={`mk-b-result-cost${expectedCostOver ? ' mk-b-cost-over' : ''}`}
                title={
                  expectedCostOver
                    ? 'Ожидаемая стоимость крафта выше цены продажи результата'
                    : undefined
                }
              >
                <small>Ожидаемая стоимость</small>
                <b
                  className={expectedCost == null ? 'mk-b-muted' : ''}
                  title={
                    expectedCost == null
                      ? 'Заполните цены ингредиентов'
                      : 'Стоимость попытки / шанс успеха'
                  }
                >
                  {expectedCost == null ? '—' : `${formatPrice(expectedCost)} ₳`}
                </b>
              </div>
              <span className="mk-b-result-qty">×{formatPrice(craftResult.amount ?? 1)}</span>
            </div>
          )}
        </div>
      ),
    })
  }

  if (unsealCost && unsealNodes.length > 0) {
    const kindChip = (
      <span className={`mk-b-chip${item.kind === 'rare' ? ' mk-b-chip-rare' : ''}`}>
        {item.kind === 'rare' ? 'Редкий предмет' : 'Обычный предмет'}
      </span>
    )
    const renderUnsealTree = (nodes: ModalCraftNode[]) => (
      <div className="mk-b-tree">
        <div className="mk-b-tree-head">
          <span>
            Ингредиенты{' '}
            <b>
              {nodes.length}{' '}
              {plural(nodes.length, 'позиция', 'позиции', 'позиций')}
            </b>
          </span>
        </div>
        <div className="mk-b-tree-body">
          {nodes.map((node) => (
            <ModalCraftTreeNode
              key={node.key}
              node={node}
              open={{}}
              onToggle={() => undefined}
              onOpenItem={onOpenItem}
            />
          ))}
        </div>
      </div>
    )
    sections.push({
      key: 'unseal',
      title: 'Стоимость распечатки',
      nav: 'Распечатка',
      aside: item.kind === 'rare' ? 'редкий' : 'обычный',
      content: (
        <div className="mk-b-panel mk-b-craft mk-b-unseal">
          {unsealAlternative ? (
            <>
              <div className="mk-b-chips">
                {kindChip}
                {unsealTotal != null ? (
                  <span
                    className={`mk-b-chip${
                      unsealBest === 'crystals'
                        ? ' mk-b-chip-cost mk-unseal-chip-best'
                        : ''
                    }`}
                    title={
                      unsealBest === 'crystals' && unsealDiff != null
                        ? `Кристаллами дешевле на ${formatPrice(unsealDiff)} ₳`
                        : 'Стоимость распечатки в адене по ценам кристаллов'
                    }
                  >
                    Кристаллами <b>{formatPrice(unsealTotal)} ₳</b>
                  </span>
                ) : (
                  <span
                    className="mk-b-chip mk-b-chip-muted"
                    title="Укажите цены Crystal (A-Grade) и Crystal (B-Grade)"
                  >
                    Кристаллами — укажите цены
                  </span>
                )}
                {unsealAlternativeTotal != null ? (
                  <span
                    className={`mk-b-chip${
                      unsealBest === 'alchemy'
                        ? ' mk-b-chip-cost mk-unseal-chip-best'
                        : ''
                    }`}
                    title={
                      unsealBest === 'alchemy' && unsealDiff != null
                        ? `Алхимией дешевле на ${formatPrice(unsealDiff)} ₳`
                        : 'Стоимость распечатки алхимией по цене катализатора'
                    }
                  >
                    Алхимией <b>{formatPrice(unsealAlternativeTotal)} ₳</b>
                  </span>
                ) : (
                  <span
                    className="mk-b-chip mk-b-chip-muted"
                    title={`Укажите цену ${UNSEAL_CATALYST_NAME}`}
                  >
                    Алхимией — укажите цену катализатора
                  </span>
                )}
                {unsealBest == null &&
                  unsealTotal != null &&
                  unsealAlternativeTotal != null && (
                    <span
                      className="mk-b-chip"
                      title="Оба варианта распечатки стоят одинаково"
                    >
                      Одинаковая стоимость
                    </span>
                  )}
              </div>
              <div className="mk-unseal-compare">
                <section
                  className={`mk-unseal-variant${
                    unsealBest === 'crystals' ? ' is-best' : ''
                  }`}
                  aria-label="Распечатка кристаллами"
                >
                  <header className="mk-unseal-vhead">
                    <span className="mk-unseal-vtitle">Кристаллами</span>
                    {unsealBest === 'crystals' && (
                      <span className="mk-unseal-vbadge">выгоднее</span>
                    )}
                    <b
                      className={`mk-unseal-vtotal${
                        unsealTotal == null ? ' is-empty' : ''
                      }`}
                    >
                      {unsealTotal != null
                        ? `${formatPrice(unsealTotal)} ₳`
                        : 'нет цены'}
                    </b>
                  </header>
                  {renderUnsealTree(unsealNodes)}
                </section>
                <section
                  className={`mk-unseal-variant${
                    unsealBest === 'alchemy' ? ' is-best' : ''
                  }`}
                  aria-label="Распечатка алхимией"
                >
                  <header className="mk-unseal-vhead">
                    <span className="mk-unseal-vtitle">Алхимией</span>
                    {unsealBest === 'alchemy' && (
                      <span className="mk-unseal-vbadge">выгоднее</span>
                    )}
                    <b
                      className={`mk-unseal-vtotal${
                        unsealAlternativeTotal == null ? ' is-empty' : ''
                      }`}
                    >
                      {unsealAlternativeTotal != null
                        ? `${formatPrice(unsealAlternativeTotal)} ₳`
                        : 'нет цены'}
                    </b>
                  </header>
                  {renderUnsealTree(unsealAlternativeNodes)}
                </section>
              </div>
            </>
          ) : (
            <>
              <div className="mk-b-chips">
                {kindChip}
                {unsealTotal != null ? (
                  <span
                    className="mk-b-chip mk-b-chip-cost"
                    title="Стоимость распечатки в адене по ценам кристаллов"
                  >
                    <b>{formatPrice(unsealTotal)} ₳</b> за распечатку
                  </span>
                ) : (
                  <span
                    className="mk-b-chip mk-b-chip-muted"
                    title="Укажите цены Crystal (A-Grade) и Crystal (B-Grade)"
                  >
                    Укажите цены кристаллов
                  </span>
                )}
              </div>
              {renderUnsealTree(unsealNodes)}
            </>
          )}
        </div>
      ),
    })
  }

  const targetPage =
    item.kind === 'recipe' || item.kind === 'recipe-other' || item.kind === 'part'

  if (targetPage && (item.target || targetItem) && !targetIsSelf) {
    sections.push({
      key: 'target',
      title:
        item.kind === 'recipe' || item.kind === 'recipe-other'
          ? 'Что получается'
          : 'Для чего',
      nav: 'Итог',
      aside: targetItem ? itemGrade(targetItem) : '',
      content: (
        <div className="mk-b-panel">
          {targetItem ? (
            <button
              className="mk-b-target"
              type="button"
              onClick={() => onOpenItem(targetItem)}
            >
              <img src={iconUrl(targetItem)} alt="" loading="lazy" />
              <span className="mk-b-target-info">
                <b>{displayName(targetItem)}</b>
                <span>{setItemMeta(targetItem) || itemGrade(targetItem)}</span>
              </span>
              <span className="mk-b-target-price">
                <b>{targetEntry ? formatPrice(targetEntry.price) : '—'} ₳</b>
                <small className={targetStale ? `mk-age-${targetStale.group}` : ''}>
                  {ageText(targetEntry, targetStale ?? staleOf(targetItem.id, historyOf, now))}
                </small>
              </span>
            </button>
          ) : (
            <div className="mk-b-target-text">{item.target}</div>
          )}
        </div>
      ),
    })
  }

  if (usedIn.length > 0 && !craftPage) {
    sections.push({
      key: 'usedin',
      title: 'Где используется',
      nav: 'Рецепты',
      aside: `${usedIn.length} ${plural(usedIn.length, 'рецепт', 'рецепта', 'рецептов')}`,
      content: (
        <div className="mk-b-panel">
          <div className="mk-b-usedin-list">
            {usedIn.map((row) => (
              <button
                className="mk-b-usedin-row"
                type="button"
                key={row.item.id}
                onClick={() => onOpenItem(row.item)}
              >
                <img src={iconUrl(row.item)} alt="" loading="lazy" />
                <span>
                  <b>{displayName(row.item)}</b>
                  <small>
                    {row.success != null ? `${row.success}% · ` : ''}
                    {setItemMeta(row.item) || itemGrade(row.item)}
                  </small>
                </span>
                <em>→</em>
              </button>
            ))}
          </div>
        </div>
      ),
    })
  }

  if (related.length > 0) {
    sections.push({
      key: 'related',
      title: 'Связи',
      nav: 'Связи',
      aside: `${related.length} ${plural(related.length, 'позиция', 'позиции', 'позиций')}`,
      content: (
        <div className="mk-b-panel">
          <div className="mk-b-related-list">
            {related.map((row) => {
              const entry = priceOf(row.id)
              const rowStale = staleOf(row.id, historyOf, now)
              return (
                <button
                  className="mk-b-related-row"
                  type="button"
                  key={row.id}
                  onClick={() => onOpenItem(row)}
                >
                  <img src={iconUrl(row)} alt="" loading="lazy" />
                  <span className="mk-b-related-name">
                    <b>{displayName(row)}</b>
                    <small>{meta(row)}</small>
                  </span>
                  <span className="mk-b-related-price">
                    <b>{entry ? formatPrice(entry.price) : '—'}</b>
                    <small className={`mk-age-${rowStale.group}`}>
                      {ageText(entry, rowStale)}
                    </small>
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      ),
    })
  }

  sections.push({
    key: 'history',
    title: 'История цен',
    nav: 'История',
    aside: `${historyRows.length} ${plural(historyRows.length, 'запись', 'записи', 'записей')}`,
    content: (
      <div className="mk-b-panel mk-b-history">
        {historyRows.length === 0 ? (
          <div className="mk-b-history-empty">
            История пуста — добавьте цену в левой колонке.
          </div>
        ) : (
          historyRows.map((row) => (
            <div
              className={`mk-b-hist-row${row.current ? ' current' : ''}`}
              key={row.entry.id}
            >
              <span className="mk-b-hist-date">
                <em>{PRICE_SIDE_LABEL[row.side]}</em>
                {formatDateTime(row.entry.at)}
                {row.entry.source === 'chest' && (
                  <i className="mk-b-hist-chest">сундучок</i>
                )}
                {row.current && <i>текущая</i>}
              </span>
              <span className="mk-b-hist-price">
                {formatPrice(row.entry.price)}
                <small> ₳</small>
              </span>
              <span
                className={`mk-b-hist-delta${
                  row.delta != null && row.delta > 0
                    ? ' mk-up'
                    : row.delta != null && row.delta < 0
                      ? ' mk-down'
                      : ''
                }`}
              >
                {pctText(row.delta)}
              </span>
              <button
                className="mk-b-hist-del"
                type="button"
                title="Удалить запись"
                aria-label="Удалить запись"
                onClick={() => onDeleteEntry(item.id, row.entry.id)}
              >
                ×
              </button>
            </div>
          ))
        )}
      </div>
    ),
  })

  // Броня и бижутерия: «Редкие версии» идём сразу после сета и комплекта.
  const setIndex = sections.findIndex((section) => section.key === 'set')
  const rareIndex = sections.findIndex((section) => section.key === 'rare')
  if (setIndex > -1 && rareIndex > -1) {
    const [rareSection] = sections.splice(rareIndex, 1)
    const targetSet = sections.findIndex((section) => section.key === 'set')
    sections.splice(targetSet + 1, 0, rareSection)
  }

  // Эпическая бижутерия: бонусы одиночного «сета» показываем сразу
  // под ценой и графиком, до остальных блоков.
  if (item.isEpic) {
    const epicIndex = sections.findIndex((section) => section.key === 'set')
    if (epicIndex > 1) {
      const [setSection] = sections.splice(epicIndex, 1)
      sections.splice(1, 0, setSection)
    }
  }

  return (
    <div className="mk-modal" {...backdrop}>
      <div
        ref={dialogRef}
        className="mk-detail-dialog mk-b-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="market-detail-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mk-b-top">
          <div className="mk-b-crumb">
            <span>Рынок</span>
            <i>/</i>
            <span>{item.group}</span>
            <i>/</i>
            <span>#{item.id}</span>
          </div>
          <div className="mk-b-top-actions">
            <button
              className={`mk-fav-btn mk-modal-fav${favorites.has(item.id) ? ' mk-active' : ''}`}
              type="button"
              aria-pressed={favorites.has(item.id)}
              aria-label={favorites.has(item.id) ? 'Убрать из избранного' : 'В избранное'}
              title={favorites.has(item.id) ? 'Убрать из избранного' : 'В избранное'}
              onClick={() => onToggleFavorite(item)}
            >
              ★
            </button>
            <button className="mk-close" type="button" aria-label="Закрыть" onClick={onClose}>
              ×
            </button>
          </div>
        </div>

        <div className="mk-b-layout">
          <aside className="mk-b-rail">
            <div className="mk-b-id">
              <div className={`mk-b-icon-frame mk-g-${gradeClass(itemGrade(item))}`}>
                <img src={iconUrl(item)} alt="" />
              </div>
              <div className="mk-b-id-text">
                <div className="mk-b-title-row">
                  <h2 id="market-detail-title">{displayName(item)}</h2>
                  <ChestButton
                    item={item}
                    active={chestActive}
                    onToggle={onToggleChest}
                    className="mk-b-chest"
                  />
                </div>
                <p>{dossierMetaLine(item, targetItem, selectedRecipe, successRate)}</p>
                <div className="mk-b-badges">
                  {badges.map((badge) => (
                    <span
                      key={badge}
                      className={`mk-detail-badge${
                        badge === itemGrade(item)
                          ? ` mk-grade mk-g-${gradeClass(itemGrade(item))}`
                          : ''
                      }${badge === 'Rare' ? ' mk-rare' : ''}${
                        badge === item.set ? ' mk-set' : ''
                      }${badge === 'Epic' ? ' mk-epic' : ''}`}
                    >
                      {badge}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="mk-b-prices">
              <DossierPrice
                item={item}
                side="sale"
                entry={latestEntry(entries)}
                entries={entries}
                stale={stale}
                onSavePrice={onSavePrice}
                notify={notify}
                autoFocus
              />
              <DossierPrice
                item={item}
                side="buy"
                entry={latestEntry(buyEntries)}
                entries={buyEntries}
                stale={buyStale}
                onSavePrice={onSavePrice}
                notify={notify}
              />
            </div>

            {rangeSummary && (
              <div className="mk-b-summary">
                <div className="mk-b-summary-head">
                  <span>Range</span>
                  <b>Диапазон продаж</b>
                  <em>
                    {entries.length} {plural(entries.length, 'цена', 'цены', 'цен')}
                  </em>
                </div>
                <div className="mk-b-summary-grid">
                  <div className="mk-b-summary-row">
                    <span>Средняя</span>
                    <b>{formatPrice(Math.round(rangeSummary.avg))} ₳</b>
                  </div>
                  <div className="mk-b-summary-row">
                    <span>Минимум</span>
                    <b>{formatPrice(rangeSummary.min)} ₳</b>
                  </div>
                  <div className="mk-b-summary-row">
                    <span>Максимум</span>
                    <b>{formatPrice(rangeSummary.max)} ₳</b>
                  </div>
                  <div className="mk-b-summary-row">
                    <span>Разброс</span>
                    <b className={rangeSummary.spread >= 0 ? 'mk-up' : 'mk-down'}>
                      {pctText(rangeSummary.spread)}
                    </b>
                  </div>
                </div>
              </div>
            )}

            {railStats.length > 0 && (
              <div className="mk-b-stats">
                {railStats.map((stat) => (
                  <div
                    className={`mk-b-stat${stat.accent ? ' accent' : ''}`}
                    key={stat.label}
                    title={stat.title}
                  >
                    <span>{stat.label}</span>
                    <b>
                      {stat.value}
                      {stat.sub && <small>{stat.sub}</small>}
                    </b>
                  </div>
                ))}
              </div>
            )}

            <dl className="mk-b-facts">
              {facts.map(([label, value, tone]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className={tone === 'gold' ? 'is-gold' : undefined} title={value}>
                    {value}
                  </dd>
                </div>
              ))}
            </dl>

            <div className="mk-b-rail-mark" aria-hidden="true">
              <img src={iconUrl(item)} alt="" />
            </div>
            <div className="mk-b-rail-foot">
              <span>Const Party Pilot</span>
              <em>архив рынка · #{item.id}</em>
            </div>
          </aside>

          <div className="mk-b-main">
            <nav className="mk-b-nav" aria-label="Разделы карточки">
              {sections.map((section, index) => (
                <button
                  key={section.key}
                  type="button"
                  onClick={() => scrollTo(section.key)}
                >
                  {String(index + 1).padStart(2, '0')} {section.nav}
                </button>
              ))}
            </nav>

            <div className="mk-b-sections">
              {sections.map((section, index) => (
                <section
                  className="mk-b-section"
                  key={section.key}
                  id={`mk-b-${item.id}-${section.key}`}
                  ref={(node) => {
                    sectionRefs.current[section.key] = node
                  }}
                >
                  <div className="mk-b-section-head">
                    <span>{String(index + 1).padStart(2, '0')}</span>
                    <b>{section.title}</b>
                    {section.key !== 'craft' && section.aside && (
                      <i className="mk-b-section-aside">{section.aside}</i>
                    )}
                    {section.key === 'craft' && recipes.length > 1 && (
                      <div className="mk-b-recipe-switch" role="group" aria-label="Рецепт">
                        <span>Рецепт</span>
                        {recipes.map((recipe, recipeIndex) => {
                          const label =
                            recipe.successRate != null ? `${recipe.successRate}%` : 'Рецепт'
                          return (
                            <button
                              key={`${recipe.successRate ?? 'x'}-${recipeIndex}`}
                              type="button"
                              className={recipeIndex === selectedIndex ? 'mk-active' : ''}
                              aria-pressed={recipeIndex === selectedIndex}
                              title={`Рецепт ${label}`}
                              onClick={() =>
                                setCraftPick((prev) => ({ ...prev, [item.id]: recipeIndex }))
                              }
                            >
                              {label}
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                  {section.content}
                </section>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export function MarketView() {
  const [data, setData] = useState<MarketData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    setError(null)
    setData(null)
    loadMarketData()
      .then((next) => {
        if (alive) setData(next)
      })
      .catch((cause: unknown) => {
        if (!alive) return
        setError(
          cause instanceof Error
            ? `Справочник рынка не загрузился (${cause.message}).`
            : 'Справочник рынка не загрузился.',
        )
      })
    return () => {
      alive = false
    }
  }, [attempt])

  if (!data && !error) {
    return (
      <section className="view market-view" aria-label="Рынок">
        <div className="mk-empty">
          <b>Загружаю рынок…</b>
          Справочник предметов и цен подтягивается из данных приложения.
        </div>
      </section>
    )
  }

  if (error || !data) {
    return (
      <section className="view market-view" aria-label="Рынок">
        <div className="mk-empty">
          <b>Рынок не открылся</b>
          {error}
          <br />
          <button
            className="mk-more"
            type="button"
            style={{ marginTop: 12 }}
            onClick={() => setAttempt((n) => n + 1)}
          >
            Повторить
          </button>
        </div>
      </section>
    )
  }

  return <MarketBody data={data} />
}

function MarketBody({ data }: { data: MarketData }) {
  const store = useMarketStore(data.items)
  const [npcMode, setNpcMode] = useState(false)
  const [filters, setFilters] = useState<Filters>(INITIAL_FILTERS)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [marketView, setMarketView] = useState<MarketViewKey>('prices')
  const [dealFocus, setDealFocus] = useState<DealFocus | null>(null)
  const [craftFocus, setCraftFocus] = useState<CraftFocus | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [toast, setToast] = useState<{ text: string; kind: 'сделано' | 'ошибка' } | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [openTop, setOpenTop] = useState<string | null>(null)
  const [openGroup, setOpenGroup] = useState<string | null>(null)
  const [weaponExpanded, setWeaponExpanded] = useState<Record<string, boolean>>({})
  const toastTimer = useRef<number | undefined>(undefined)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [resCols, setResCols] = useState(() => resColsForWidth(window.innerWidth))

  const notify = useCallback((text: string, kind: 'сделано' | 'ошибка' = 'сделано') => {
    setToast({ text, kind })
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 2200)
  }, [])

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current)
    },
    [],
  )

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  useLayoutEffect(() => {
    const root = scrollRef.current
    const measure = () =>
      setResCols(resColsForWidth(root ? root.clientWidth : window.innerWidth))
    measure()
    window.addEventListener('resize', measure)
    const observer =
      typeof ResizeObserver !== 'undefined' && root ? new ResizeObserver(measure) : null
    if (observer && root) observer.observe(root)
    return () => {
      window.removeEventListener('resize', measure)
      observer?.disconnect()
    }
  }, [])

  const byId = useMemo(() => new Map(data.items.map((item) => [item.id, item])), [data.items])
  // Цены кристаллов A и B для итога распечатки сета в карточках запечатанных вещей.
  const unsealCrystalIds = useMemo(() => {
    let a: number | null = null
    let b: number | null = null
    for (const item of data.items) {
      if (item.name === 'Crystal (A-Grade)') a = item.id
      else if (item.name === 'Crystal (B-Grade)') b = item.id
    }
    return { a, b }
  }, [data.items])
  const unsealPrices = {
    a:
      unsealCrystalIds.a != null ? store.priceOf(unsealCrystalIds.a)?.price ?? null : null,
    b:
      unsealCrystalIds.b != null ? store.priceOf(unsealCrystalIds.b)?.price ?? null : null,
  }
  // Варианты с уже вставленным SA не засоряют общий список и таблицу «Все
  // предметы»: в разделе «Оружие» они раскрываются внутри группы базовой вещи.
  const listItems = useMemo(
    () => data.items.filter((item) => item.kind !== 'sa' && item.kind !== 'plus4'),
    [data.items],
  )
  const weaponGroupsAll = useMemo(
    () => buildWeaponGroups(data.items, byId),
    [byId, data.items],
  )
  const setsById = useMemo(() => new Map(data.sets.map((set) => [set.id, set])), [data.sets])

  const setsByName = useMemo(() => {
    const map = new Map<string, MarketSet[]>()
    for (const set of data.sets) {
      const key = `${set.group}/${set.name}`
      const rows = map.get(key)
      if (rows) rows.push(set)
      else map.set(key, [set])
    }
    return map
  }, [data.sets])

  /*
   * Броня делится на магические, лёгкие и тяжёлые варианты одного сета.
   * Общие предметы (шлем) входят сразу во все три, остальные — только в свой.
   * Рецепты и куски теперь лежат в «Крафте», но по имени сета остаются в карточке.
   *
   * Запечатанные вещи — отдельный слой: в обычных вкладках они не попадают
   * в сеты, а на вкладке «Запечатанное» собираются по тем же сетам.
   */
  const matchesSet = useCallback(
    (item: MarketItem, set: MarketSet, mode: SetMatchMode = 'normal'): boolean => {
      if (setMatchModeOf(item) !== mode) return false
      // «Undefined» — не сет, а пустое значение из источника.
      if (/^undefined$/i.test(String(item.set ?? ''))) return false
      if (/^undefined$/i.test(String(set.name ?? ''))) return false
      if (item.set !== set.name) return false
      if (item.group !== set.group) {
        if (item.top !== 'craft') return false
        // Броня и бижутерия могут называться одинаково (Majestic Set),
        // поэтому рецепт или кусок сверяем ещё и по типу предмета.
        const craftGroup = EQUIPMENT_GROUP_BY_TYPE[String(item.type ?? '')] ?? null
        if (craftGroup !== set.group) return false
      }
      if (set.group !== 'Броня' || set.types.length === 0) return true
      if (!item.setTypes.length) return true
      return item.setTypes.some((type) => set.types.includes(type))
    },
    [],
  )

  const itemsOfSet = useCallback(
    (set: MarketSet, mode: SetMatchMode = 'normal'): MarketItem[] =>
      data.items.filter((item) => matchesSet(item, set, mode)),
    [data.items, matchesSet],
  )

  /** Рецепты и куски, относящиеся к оружию, броне или бижутерии. */
  const equipmentCraftRows = useCallback(
    (group: string | null, grade: string | null = null): MarketItem[] =>
      listItems.filter((item) => {
        if (item.top !== 'craft') return false
        if (grade && craftGradeOf(item, byId) !== grade) return false
        const itemGroup = equipmentGroupOf(item, byId)
        return group ? itemGroup === group : Boolean(itemGroup)
      }),
    [byId, listItems],
  )

  const isLoose = useCallback(
    (item: MarketItem): boolean => {
      if (!item.set || /^undefined$/i.test(item.set)) return true
      const variants = setsByName.get(`${item.group}/${item.set}`)
      if (!variants || !variants.length) return true
      const mode = setMatchModeOf(item)
      return !variants.some((set) => matchesSet(item, set, mode))
    },
    [matchesSet, setsByName],
  )

  // В меню оружие считаем группами: та же цифра, что и число плиток.
  // Броня, бижутерия и остальное остаются поштучно, SA-варианты не двоят счёт.
  const menuRows = useMemo(() => {
    const rows = listItems.filter(
      (item) => !(item.top === 'equipment' && item.group === 'Оружие'),
    )
    return rows.concat(weaponGroupsAll.map((group) => group.primary))
  }, [listItems, weaponGroupsAll])

  const groupData = useMemo(() => {
    const byGroup = new Map<string, MarketItem[]>()
    const subCounts = new Map<string, number>()
    for (const item of menuRows) {
      const key = `${item.top}/${item.group}`
      const rows = byGroup.get(key)
      if (rows) rows.push(item)
      else byGroup.set(key, [item])
      if (item.sub) {
        const subKey = `${key}/${item.sub}`
        subCounts.set(subKey, (subCounts.get(subKey) || 0) + 1)
      }
    }
    return { byGroup, subCounts }
  }, [menuRows])

  // Счётчики для меню грейдов и вкладок вида внутри выбранного грейда.
  const equipmentGradeCounts = useMemo(() => {
    const counts = new Map<string, number>()
    const groupCounts = new Map<string, number>()
    for (const item of menuRows) {
      if (item.top !== 'equipment') continue
      const grade = itemGrade(item)
      counts.set(grade, (counts.get(grade) || 0) + 1)
      const groupKey = `${grade}/${item.group}`
      groupCounts.set(groupKey, (groupCounts.get(groupKey) || 0) + 1)
    }
    return { counts, groupCounts }
  }, [menuRows])

  const categoryInfo = useMemo<CategoryInfo>(() => {
    if (filters.favoritesOnly) {
      return {
        label: 'Избранное',
        top: null,
        group: null,
        sub: null,
        set: null,
        grade: null,
        favorites: true,
      }
    }
    const category = filters.category
    if (category === 'all') {
      return {
        label: 'Все предметы',
        top: null,
        group: null,
        sub: null,
        set: null,
        grade: null,
        favorites: false,
      }
    }
    if (category.startsWith('top:')) {
      const top = category.slice(4)
      return {
        label: TOP_NAMES[top] || 'Все предметы',
        top,
        group: null,
        sub: null,
        set: null,
        grade: null,
        favorites: false,
      }
    }
    // Грейд экипировки: grade:A или grade:A/Броня, когда выбран ещё и вид.
    if (category.startsWith('grade:')) {
      const [grade, group] = category.slice(6).split('/')
      return {
        label: group ? `${gradeLabel(grade)} · ${group}` : gradeLabel(grade),
        top: 'equipment',
        group: group ?? null,
        sub: null,
        set: null,
        grade,
        favorites: false,
      }
    }
    if (category.startsWith('group:')) {
      const key = category.slice(6)
      const [top, group] = key.split('/')
      return {
        label: group,
        top,
        group,
        sub: null,
        set: null,
        grade: null,
        favorites: false,
      }
    }
    if (category.startsWith('sub:')) {
      const key = category.slice(4)
      const [top, group, sub] = key.split('/')
      return {
        label: sub,
        top,
        group,
        sub,
        set: null,
        grade: null,
        favorites: false,
      }
    }
    if (category.startsWith('set:')) {
      const set = setsById.get(category.slice(4)) ?? null
      return {
        label: set ? setDisplayName(set) : 'Сет',
        top: set ? set.top : null,
        group: set ? set.group : null,
        sub: null,
        set,
        grade: null,
        favorites: false,
      }
    }
    return {
      label: 'Все предметы',
      top: null,
      group: null,
      sub: null,
      set: null,
      grade: null,
      favorites: false,
    }
  }, [filters.category, filters.favoritesOnly, setsById])

  const categoryRows = useMemo(() => {
    const info = categoryInfo
    if (info.favorites) return data.items.filter((item) => store.favorites.has(item.id))
    if (info.set) return itemsOfSet(info.set)
    // «Все» в общей экипировке показывает и SA-варианты оружия: в остальных
    // вкладках они живут внутри групп оружия, а здесь нужен общий список.
    // +4-варианты остаются в групповом просмотре оружия и в счёт не входят.
    const source =
      info.top === 'equipment' && filters.kind === 'all'
        ? data.items.filter((item) => item.kind !== 'plus4')
        : listItems
    if (info.grade) {
      return source.filter(
        (item) =>
          item.top === 'equipment' &&
          itemGrade(item) === info.grade &&
          (!info.group || item.group === info.group),
      )
    }
    if (info.top && !info.group && !info.sub) {
      return source.filter((item) => item.top === info.top)
    }
    if (info.sub) {
      return source.filter(
        (item) => item.top === info.top && item.group === info.group && item.sub === info.sub,
      )
    }
    if (info.group) {
      return source.filter((item) => item.top === info.top && item.group === info.group)
    }
    return source
  }, [categoryInfo, data.items, filters.kind, itemsOfSet, listItems, store.favorites])

  /*
   * Вкладка SA — плоский список, как «Рецепты» и «Куски». Варианты не
   * прячем внутрь базовой вещи: игроку нужен список всех SA-карточек,
   * которые можно открыть и оценить по отдельности. В общей экипировке
   * показываем все SA-варианты, в группе оружия — только оружие.
   */
  const saRows = useMemo(() => {
    if (
      categoryInfo.top !== 'equipment' ||
      categoryInfo.favorites ||
      categoryInfo.set ||
      !(categoryInfo.group === 'Оружие' || !categoryInfo.group) ||
      filters.kind !== 'sa'
    ) {
      return null
    }
    return data.items.filter(
      (item) =>
        item.top === 'equipment' &&
        item.kind === 'sa' &&
        (!categoryInfo.group || item.group === categoryInfo.group) &&
        (!categoryInfo.grade || itemGrade(item) === categoryInfo.grade),
    )
  }, [
    categoryInfo.favorites,
    categoryInfo.grade,
    categoryInfo.group,
    categoryInfo.set,
    categoryInfo.top,
    data.items,
    filters.kind,
  ])

  const priceMinValue = parsePrice(filters.priceMin)
  const priceMaxValue = parsePrice(filters.priceMax)

  /**
   * Дополнительные условия из раскрывающейся панели. Держим их отдельно,
   * чтобы одинаково применять к таблице, плиткам, сетам и группам оружия.
   */
  const matchesExtra = useCallback(
    (item: MarketItem): boolean => {
      if (
        filters.hasCraft &&
        !(
          item.recipe ||
          item.recipeVariants?.length ||
          item.kind === 'recipe' ||
          item.kind === 'recipe-other'
        )
      ) {
        return false
      }
      if (filters.hasSa && !(item.kind === 'sa' || item.saVariantIds?.length)) {
        return false
      }
      if (filters.hasSale && !store.priceOf(item.id)) return false
      if (filters.hasBuy && !store.buyPriceOf(item.id)) return false
      if (
        filters.rareOnly &&
        !(item.isRare || item.kind === 'rare' || isRareWeapon(item, byId))
      ) {
        return false
      }
      if (priceMinValue != null || priceMaxValue != null) {
        const price = store.priceOf(item.id)?.price ?? null
        if (price == null) return false
        if (priceMinValue != null && price < priceMinValue) return false
        if (priceMaxValue != null && price > priceMaxValue) return false
      }
      return true
    },
    [
      byId,
      filters.hasBuy,
      filters.hasCraft,
      filters.hasSa,
      filters.hasSale,
      filters.rareOnly,
      priceMaxValue,
      priceMinValue,
      store,
    ],
  )

  const filterRows = useCallback(
    (rows: MarketItem[], options: FilterOptions = {}) => {
      let out = searchRows(rows, filters.query)
      if (!options.ignoreGrade && filters.grade !== 'all') {
        out = out.filter(
          (item) =>
            (item.top === 'craft' ? craftGradeOf(item, byId) : itemGrade(item)) ===
            filters.grade,
        )
      }
      if (!options.ignoreSets && filters.setsOnly) {
        out = out.filter((item) => !isLoose(item))
      }
      if (!options.ignoreFresh && filters.fresh !== 'all') {
        out = out.filter(
          (item) => freshGroup(staleOf(item.id, store.historyOf, now).level) === filters.fresh,
        )
      }
      if (!options.ignoreKind && categoryInfo.top === 'equipment' && !categoryInfo.favorites) {
        out = out.filter((item) => matchesKind(item, filters.kind))
      }
      if (
        !options.ignoreCraftGroup &&
        categoryInfo.top === 'craft' &&
        filters.craftGroup !== 'all'
      ) {
        out = out.filter((item) => craftGroupOf(item, byId) === filters.craftGroup)
      }
      if (!options.ignoreExtra) out = out.filter(matchesExtra)
      return out
    },
    [
      byId,
      categoryInfo.favorites,
      categoryInfo.top,
      filters,
      isLoose,
      matchesExtra,
      now,
      store.historyOf,
    ],
  )

  const pinFavorites = useCallback(
    (rows: MarketItem[]) => {
      if (filters.favoritesOnly) return rows
      const favorites: MarketItem[] = []
      const rest: MarketItem[] = []
      for (const item of rows) {
        if (store.favorites.has(item.id)) favorites.push(item)
        else rest.push(item)
      }
      return favorites.concat(rest)
    },
    [filters.favoritesOnly, store.favorites],
  )

  /**
   * Оружие показываем группами. Вкладки «Всё / Рарное» решают, какие
   * варианты раскрывать, а поиск и свежесть применяются к каждому участнику
   * группы: найденный вариант сам раскроет свою базовую вещь. Вкладка SA
   * обрабатывается отдельно — плоским списком.
   */
  const weaponDisplay = useMemo(() => {
    if (
      categoryInfo.top !== 'equipment' ||
      categoryInfo.group !== 'Оружие' ||
      categoryInfo.set ||
      filters.kind === 'recipe' ||
      filters.kind === 'part'
    ) {
      return null
    }

    const query = filters.query.trim()
    const freshOk = (item: MarketItem) =>
      filters.fresh === 'all' ||
      freshGroup(staleOf(item.id, store.historyOf, now).level) === filters.fresh
    const matchesQuery = (item: MarketItem) =>
      !query || searchRows([item], query).length > 0

    const variantsOf = (group: WeaponGroup): MarketItem[] => {
      let list = group.variants.filter(freshOk).filter(matchesExtra)
      if (filters.kind === 'rare') {
        list = list.filter((item) => isRareWeapon(item, byId))
      } else if (filters.kind === 'sa') {
        list = list.filter((item) => item.kind === 'sa')
      }
      if (filters.rareOnly) {
        list = list.filter((item) => item.isRare || isRareWeapon(item, byId))
      }
      if (query && !matchesQuery(group.primary)) {
        list = list.filter(matchesQuery)
      }
      return list
    }

    const groups = weaponGroupsAll.filter((group) => {
      if (categoryInfo.grade && itemGrade(group.primary) !== categoryInfo.grade) {
        return false
      }
      if (filters.grade !== 'all' && itemGrade(group.primary) !== filters.grade) {
        return false
      }
      if (filters.setsOnly) return false
      if (!group.members.some(matchesExtra)) return false
      const primaryMatches =
        matchesQuery(group.primary) && freshOk(group.primary) && matchesExtra(group.primary)
      const variants = variantsOf(group)
      if (query) return primaryMatches || variants.length > 0
      // На вкладках «Рарное» и «SA» базовой вещи без нужного варианта не место.
      if (filters.kind === 'rare' || filters.kind === 'sa') {
        return variants.length > 0
      }
      return primaryMatches || variants.length > 0
    })

    // На вкладке «Рарное» сверху показываем сам рарный предмет, а его SA
    // остаются в раскрытии. Иначе пользователь видел бы обычную базу.
    const shownGroups =
      filters.kind === 'rare' || filters.rareOnly
        ? groups.map((group) => {
            const rare = group.members.find((item) => item.kind === 'rare')
            if (!rare || rare.id === group.primary.id) return group
            const variants = group.members
              .filter((item) => item.id !== rare.id && isRareWeapon(item, byId))
              .sort(
                (a, b) =>
                  weaponVariantRank(a, byId) - weaponVariantRank(b, byId) ||
                  a.name.localeCompare(b.name, 'ru'),
              )
            return { ...group, primary: rare, variants }
          })
        : groups

    const sortedPrimaries = sortRows(
      shownGroups.map((group) => group.primary),
      filters.sort,
      store.historyOf,
      now,
    )
    const order = new Map(sortedPrimaries.map((item, index) => [item.id, index]))
    const ordered = shownGroups
      .slice()
      .sort(
        (a, b) =>
          (order.get(a.primary.id) ?? 0) - (order.get(b.primary.id) ?? 0),
      )
    const favorite = ordered.filter((group) =>
      group.members.some((item) => store.favorites.has(item.id)),
    )
    const rest = ordered.filter(
      (group) => !group.members.some((item) => store.favorites.has(item.id)),
    )
    const pinned = favorite.concat(rest)
    const totalItems = pinned.reduce(
      (sum, group) => sum + 1 + variantsOf(group).length,
      0,
    )
    return {
      groups: pinned,
      visible: pinned.slice(0, filters.limit),
      variantsOf,
      totalItems,
      label: categoryInfo.grade
        ? `${gradeLabel(categoryInfo.grade)} · Оружие`
        : categoryInfo.label,
    }
  }, [
    byId,
    categoryInfo.grade,
    categoryInfo.group,
    categoryInfo.label,
    categoryInfo.set,
    categoryInfo.top,
    filters,
    matchesExtra,
    now,
    store.favorites,
    store.historyOf,
    weaponGroupsAll,
  ])

  const display = useMemo(() => {
    if (categoryInfo.favorites || filters.category === 'all') {
      const rows = pinFavorites(
        sortRows(filterRows(categoryRows), filters.sort, store.historyOf, now),
      )
      return {
        mode: 'table' as const,
        rows,
        visible: rows.slice(0, filters.limit),
        label: categoryInfo.favorites ? 'Избранное' : 'Все предметы',
      }
    }

    if (
      categoryInfo.top === 'equipment' &&
      (filters.kind === 'recipe' || filters.kind === 'part') &&
      categoryInfo.group !== 'Броня' &&
      categoryInfo.group !== 'Бижутерия'
    ) {
      const rows = pinFavorites(
        sortRows(
          filterRows(equipmentCraftRows(categoryInfo.group, categoryInfo.grade)),
          filters.sort,
          store.historyOf,
          now,
        ),
      )
      return {
        mode: 'tiles' as const,
        rows,
        visible: rows.slice(0, filters.limit),
        label: `${categoryInfo.label} · ${filters.kind === 'recipe' ? 'Рецепты' : 'Куски'}`,
      }
    }

    if (saRows) {
      const rows = pinFavorites(
        sortRows(filterRows(saRows), filters.sort, store.historyOf, now),
      )
      return {
        mode: 'tiles' as const,
        rows,
        visible: rows.slice(0, filters.limit),
        label: `${categoryInfo.grade ? `${gradeLabel(categoryInfo.grade)} · ` : ''}${
          categoryInfo.group ? 'Оружие · ' : ''
        }SA`,
      }
    }

    if (weaponDisplay) {
      return {
        mode: 'weapons' as const,
        groups: weaponDisplay.groups,
        visible: weaponDisplay.visible,
        variantsOf: weaponDisplay.variantsOf,
        totalItems: weaponDisplay.totalItems,
        label: weaponDisplay.label,
      }
    }

    const sealedSetsMode =
      filters.kind === 'sealed' &&
      categoryInfo.top === 'equipment' &&
      !categoryInfo.favorites &&
      categoryInfo.group !== 'Оружие'
    const inlaySetsMode =
      filters.kind === 'inlay' &&
      categoryInfo.top === 'equipment' &&
      !categoryInfo.favorites &&
      categoryInfo.group !== 'Оружие'
    if (
      categoryInfo.top === 'equipment' &&
      (categoryInfo.set ||
        categoryInfo.group === 'Броня' ||
        categoryInfo.group === 'Бижутерия' ||
        sealedSetsMode ||
        inlaySetsMode)
    ) {
      const setMode: SetMatchMode =
        filters.kind === 'sealed' ? 'sealed' : filters.kind === 'inlay' ? 'inlay' : 'normal'
      const allSets = (
        categoryInfo.set
          ? [categoryInfo.set]
          : categoryInfo.group
            ? setsOfGroup(data.sets, categoryInfo.group)
            : data.sets
                .filter((set) => set.top === 'equipment' && set.group !== 'Оружие')
                .sort(
                  (a, b) =>
                    GRADE_ORDER.indexOf(setGrade(a)) - GRADE_ORDER.indexOf(setGrade(b)) ||
                    GROUP_ORDER.equipment.indexOf(a.group) -
                      GROUP_ORDER.equipment.indexOf(b.group) ||
                    setDisplayName(a).localeCompare(setDisplayName(b), 'ru'),
                )
      ).filter((set) => !categoryInfo.grade || setGrade(set) === categoryInfo.grade)
      const craftMode = filters.kind === 'recipe' || filters.kind === 'part'
      const craftRows = craftMode
        ? equipmentCraftRows(categoryInfo.group || '', categoryInfo.grade)
        : []
      const epicItems =
        categoryInfo.group === 'Бижутерия' && !categoryInfo.set && filters.kind === 'base'
          ? categoryRows.filter(
              (item) => item.isEpic && !item.set && item.group === 'Бижутерия',
            )
          : []
      const epicIds = new Set(epicItems.map((item) => item.id))
      const cards: SetCardModel[] = []
      for (const set of allSets) {
        const items = pinFavorites(
          sortRows(
            filterRows(itemsOfSet(set, setMode)),
            filters.sort,
            store.historyOf,
            now,
          ),
        )
        if (items.length) cards.push({ set, items })
      }
      for (const item of epicItems) cards.push(epicItemCard(item))
      // Рецепты и куски без привязки к сету не попадают в карточки — их
      // показываем отдельной секцией «Без сета».
      const looseCraft = categoryInfo.set
        ? []
        : pinFavorites(
            sortRows(
              filterRows(
                craftRows.filter(
                  (item) =>
                    matchesKind(item, filters.kind) &&
                    !allSets.some((set) => matchesSet(item, set, 'normal')),
                ),
                { ignoreKind: true },
              ),
              filters.sort,
              store.historyOf,
              now,
            ),
          )
      const looseRows = categoryInfo.set
        ? []
        : pinFavorites(
            sortRows(
              filterRows(categoryRows.filter((item) => isLoose(item) && !epicIds.has(item.id))),
              filters.sort,
              store.historyOf,
              now,
            ),
          ).concat(looseCraft)
      const loose = categoryInfo.set ? [] : looseRows
      const favoriteRows = categoryInfo.set
        ? []
        : pinFavorites(
            sortRows(
              filterRows(categoryRows.concat(craftRows)),
              filters.sort,
              store.historyOf,
              now,
            ),
          ).filter((item) => store.favorites.has(item.id))
      const totalItems = cards.reduce((sum, card) => sum + card.items.length, 0) + loose.length
      return {
        mode: 'sets' as const,
        cards,
        loose,
        favoriteRows,
        totalItems,
        label: categoryInfo.set
          ? `${setDisplayName(categoryInfo.set)} · ${gradeLabel(setGrade(categoryInfo.set))}`
          : categoryInfo.sub
            ? `${categoryInfo.group} · ${categoryInfo.label}`
            : categoryInfo.label,
      }
    }

    const rows = pinFavorites(
      sortRows(filterRows(categoryRows), filters.sort, store.historyOf, now),
    )
    return {
      mode: 'tiles' as const,
      rows,
      visible: rows.slice(0, filters.limit),
      label: categoryInfo.sub ? `${categoryInfo.group} · ${categoryInfo.label}` : categoryInfo.label,
    }
  }, [
    byId,
    categoryInfo,
    categoryRows,
    data.sets,
    equipmentCraftRows,
    filterRows,
    filters,
    isLoose,
    itemsOfSet,
    now,
    pinFavorites,
    saRows,
    store.favorites,
    store.historyOf,
    weaponDisplay,
  ])

  // Высота B-карточек в одной строке сетки выравнивается по блокам:
  // заголовок, бонусы, редкие части, мини-шапка и строки предметов.
  useEffect(() => {
    const root = scrollRef.current
    if (!root) return
    let raf = 0
    const schedule = () => {
      if (raf) window.cancelAnimationFrame(raf)
      raf = window.requestAnimationFrame(() => {
        raf = 0
        if (scrollRef.current) syncBCardRows(scrollRef.current)
      })
    }
    schedule()
    window.addEventListener('resize', schedule)
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
    observer?.observe(root)
    return () => {
      window.removeEventListener('resize', schedule)
      observer?.disconnect()
      if (raf) window.cancelAnimationFrame(raf)
    }
  }, [
    display,
    resCols,
    weaponExpanded,
    filters,
    store.favorites,
    store.historyOf,
  ])

  const sectionedMode = display.mode === 'tiles' && isSectionedCategory(categoryInfo)

  const filteredCount =
    display.mode === 'sets' || display.mode === 'weapons'
      ? display.totalItems
      : display.rows.length

  // На странице оружия «свежесть» считаем по группам: «Все» совпадает
  // с числом плиток, а устаревший SA-вариант не теряется за свежей базой.
  const freshRows = useMemo(
    () =>
      saRows
        ? filterRows(saRows, { ignoreFresh: true })
        : weaponDisplay
          ? weaponDisplay.groups.map((group) => group.primary)
          : categoryInfo.top === 'equipment' &&
              (filters.kind === 'recipe' || filters.kind === 'part')
            ? filterRows(equipmentCraftRows(categoryInfo.group, categoryInfo.grade), {
                ignoreFresh: true,
              })
            : filterRows(categoryRows, { ignoreFresh: true }),
    [
      categoryInfo.grade,
      categoryInfo.group,
      categoryInfo.top,
      categoryRows,
      equipmentCraftRows,
      filterRows,
      filters.kind,
      saRows,
      weaponDisplay,
    ],
  )
  const freshCounts = useMemo(() => {
    if (saRows) return freshnessCounts(freshRows, store.historyOf, now)
    if (!weaponDisplay) return freshnessCounts(freshRows, store.historyOf, now)
    const counts: Record<string, number> = {
      fresh: 0,
      stale: 0,
      archive: 0,
      none: 0,
    }
    for (const group of weaponDisplay.groups) {
      const levels = new Set(
        group.members.map(
          (item) => freshGroup(staleOf(item.id, store.historyOf, now).level),
        ),
      )
      for (const level of levels) counts[level] += 1
    }
    return counts as Record<'fresh' | 'stale' | 'archive' | 'none', number>
  }, [freshRows, now, saRows, store.historyOf, weaponDisplay])
  const stats: MarketStats = useMemo(
    () => (listItems.length ? marketStats(listItems, store.historyOf, now) : EMPTY_STATS),
    [listItems, now, store.historyOf],
  )

  const favoriteCount = store.favorites.size

  const kindCounts: Record<string, number> = {
    all: 0,
    base: 0,
    rare: 0,
    sealed: 0,
    inlay: 0,
    sa: 0,
    recipe: 0,
    part: 0,
  }
  if (categoryInfo.top === 'equipment' && !categoryInfo.favorites) {
    if (categoryInfo.group === 'Оружие' && !categoryInfo.set) {
      // В оружейных вкладках считаем не отдельные SA-строки, а группы,
      // которые они раскрывают.
      const query = filters.query.trim()
      const matches = (item: MarketItem) =>
        (!query || searchRows([item], query).length > 0) &&
        (filters.fresh === 'all' ||
          freshGroup(staleOf(item.id, store.historyOf, now).level) === filters.fresh)
      const groups = weaponGroupsAll.filter(
        (group) =>
          (!categoryInfo.grade || itemGrade(group.primary) === categoryInfo.grade) &&
          (filters.grade === 'all' || itemGrade(group.primary) === filters.grade) &&
          !filters.setsOnly &&
          group.members.some(matches),
      )
      kindCounts.base = groups.filter((group) =>
        group.members.some((item) => item.kind === 'base'),
      ).length
      kindCounts.rare = groups.filter((group) =>
        group.members.some((item) => isRareWeapon(item, byId)),
      ).length
      // На вкладке SA важнее число самих вариантов, а не групп.
      kindCounts.sa = groups.reduce(
        (sum, group) =>
          sum +
          group.members.filter((item) => item.kind === 'sa' && matches(item))
            .length,
        0,
      )
      for (const item of filterRows(
        equipmentCraftRows('Оружие', categoryInfo.grade),
        { ignoreKind: true },
      )) {
        if (item.kind === 'recipe' || item.kind === 'recipe-other') {
          kindCounts.recipe += 1
        } else if (item.kind === 'part') {
          kindCounts.part += 1
        }
      }
    } else {
      const kindRows = categoryInfo.set
        ? itemsOfSet(categoryInfo.set, 'normal')
            .concat(itemsOfSet(categoryInfo.set, 'sealed'))
            .concat(itemsOfSet(categoryInfo.set, 'inlay'))
        : categoryInfo.top === 'equipment' && !categoryInfo.group
          ? data.items
              .filter(
                (item) =>
                  item.top === 'equipment' &&
                  item.kind !== 'plus4' &&
                  (!categoryInfo.grade || itemGrade(item) === categoryInfo.grade),
              )
              .concat(equipmentCraftRows(null, categoryInfo.grade))
          : categoryRows.concat(
              equipmentCraftRows(categoryInfo.group ?? null, categoryInfo.grade),
            )
      for (const item of filterRows(kindRows, { ignoreKind: true })) {
        if (item.top === 'equipment') kindCounts.all += 1
        if (isSealedEquipment(item)) kindCounts.sealed += 1
        else if (item.kind === 'recipe' || item.kind === 'recipe-other') kindCounts.recipe += 1
        else if (item.kind === 'sa') kindCounts.sa += 1
        else if (item.kind === 'inlay') kindCounts.inlay += 1
        else if (item.kind === 'base' || item.kind === 'rare') kindCounts[item.kind] += 1
        else if (item.kind === 'part') kindCounts.part += 1
      }
    }
  }

  const craftGroupCounts: Record<string, number> = useMemo(() => {
    const counts: Record<string, number> = {
      all: 0,
      weapon: 0,
      armor: 0,
      jewelry: 0,
      alchemy: 0,
      other: 0,
    }
    if (categoryInfo.top === 'craft' && !categoryInfo.favorites) {
      for (const item of filterRows(categoryRows, { ignoreCraftGroup: true })) {
        counts[craftGroupOf(item, byId)] += 1
        counts.all += 1
      }
    }
    return counts
  }, [byId, categoryInfo.favorites, categoryInfo.top, categoryRows, filterRows])

  // Без вкладок строка не рендерится: иначе над списком остаётся пустая
  // полоса высотой с переключатели.
  const showKindRow =
    !categoryInfo.favorites &&
    (categoryInfo.top === 'equipment' || categoryInfo.top === 'craft')

  // «Инкрустации» есть только у брони: в бижутерии эта вкладка всегда пустая.
  const kindTabs: readonly { key: string; label: string }[] =
    categoryInfo.group === 'Оружие'
      ? WEAPON_KIND_TABS
      : categoryInfo.top === 'equipment' && !categoryInfo.group && !categoryInfo.set
        ? ALL_EQUIPMENT_KIND_TABS
        : categoryInfo.group === 'Бижутерия'
          ? KIND_TABS.filter((tab) => tab.key !== 'inlay')
          : KIND_TABS

  // При выборе грейда в меню фильтр-чипы показывают именно его.
  const activeGrade = categoryInfo.grade ?? filters.grade
  // Счётчики видов экипировки должны учитывать и грейд из меню, и грейд-чип.
  const entityGrade = categoryInfo.grade ?? (filters.grade !== 'all' ? filters.grade : null)

  // В мобильном списке категорий экипировка делится по грейдам.
  const categorySelectValue = filters.category.startsWith('group:equipment/')
    ? 'top:equipment'
    : filters.category.startsWith('grade:')
      ? filters.category.split('/')[0]
      : filters.category

  const setFilter = (patch: Partial<Filters>) =>
    setFilters((prev) => ({ ...prev, ...patch, limit: PAGE }))

  // Вид выбранных предметов (Все / Распечатанное / Рарное / Запечатанное /
  // SA / Рецепты / Куски) не сбрасываем: при переходе между грейдами и видами
  // экипировки пользователь ожидает остаться в той же вкладке.
  const chooseCategory = (value: string) =>
    setFilters((prev) => {
      const pickedSet = value.startsWith('set:') ? setsById.get(value.slice(4)) : null
      const weapons = value.includes('/Оружие') || pickedSet?.group === 'Оружие'
      const armor = value.includes('/Броня') || pickedSet?.group === 'Броня'
      const equipmentAll =
        value === 'top:equipment' || /^grade:[^/]+$/.test(value)
      // Плоский список SA есть у оружия и в общем разделе экипировки, а
      // вкладка «Все» — только в общем разделе. «Запечатанное» относится
      // к броне и бижутерии, «Инкрустации» — к броне и общему разделу
      // экипировки. Неподходящий вид при переходе сбрасываем, иначе фильтр
      // покажет пустую страницу или останется без активной вкладки.
      const saAvailable = weapons || equipmentAll
      const inlayAvailable = armor || equipmentAll
      const kind =
        (prev.kind === 'sa' && !saAvailable) ||
        (prev.kind === 'sealed' && weapons) ||
        (prev.kind === 'inlay' && !inlayAvailable) ||
        (prev.kind === 'all' && !equipmentAll)
          ? 'base'
          : prev.kind
      return {
        ...prev,
        category: value,
        kind,
        grade: 'all',
        limit: PAGE,
        favoritesOnly: false,
      }
    })

  const revealCategory = (value: string) => {
    if (value.startsWith('top:')) {
      setOpenTop(value.slice(4))
      setOpenGroup(null)
      return
    }
    if (value.startsWith('grade:')) {
      setOpenTop('equipment')
      setOpenGroup(null)
      return
    }
    if (value.startsWith('group:')) {
      const key = value.slice(6)
      const [top] = key.split('/')
      setOpenTop(top)
      setOpenGroup(key)
      return
    }
    if (value.startsWith('sub:')) {
      const key = value.slice(4)
      const [top, group] = key.split('/')
      setOpenTop(top)
      setOpenGroup(`${top}/${group}`)
      return
    }
    if (value.startsWith('set:')) {
      const set = setsById.get(value.slice(4))
      if (!set) return
      setOpenTop(set.top)
      setOpenGroup(`${set.top}/${set.group}`)
    }
  }

  // При смене грейда сохраняем выбранный вид экипировки (Оружие / Броня /
  // Бижутерия), чтобы «A-grade · Броня» переходило в «B-grade · Броня»,
  // а не сбрасывалось на общий список.
  const setCategory = (value: string, keepGroup = false) => {
    const next =
      keepGroup &&
      value.startsWith('grade:') &&
      !value.includes('/') &&
      categoryInfo.group
        ? `${value}/${categoryInfo.group}`
        : value
    chooseCategory(next)
    if (next === 'all') {
      // «Все предметы» — корень дерева: раскрытые разделы и группы закрываем,
      // иначе после перехода остаётся ощущение выбранной категории.
      setOpenTop(null)
      setOpenGroup(null)
      return
    }
    revealCategory(next)
  }

  // Аккордеон: открыт только один раздел и одна группа.
  const toggleTop = (top: string) => {
    chooseCategory(`top:${top}`)
    setOpenTop((prev) => (prev === top ? null : top))
    setOpenGroup(null)
  }

  const toggleGroup = (key: string) => {
    chooseCategory(`group:${key}`)
    const [top] = key.split('/')
    setOpenTop(top)
    setOpenGroup((prev) => (prev === key ? null : key))
  }

  const pickSet = (set: MarketSet) => {
    chooseCategory(`set:${set.id}`)
    setOpenTop(set.top)
    setOpenGroup(`${set.top}/${set.group}`)
  }

  const resetFilters = () => {
    // Сбрасываем только фильтры, выбранный раздел оставляем на месте.
    setFilters((prev) => ({ ...INITIAL_FILTERS, category: prev.category }))
  }

  const toggleFresh = (key: FreshFilter) =>
    setFilters((prev) => ({
      ...prev,
      fresh: prev.fresh === key ? 'all' : key,
      limit: PAGE,
    }))

  const setPricePreset = (min: number | null, max: number | null) => {
    const active = priceMinValue === min && priceMaxValue === max
    setFilters((prev) => ({
      ...prev,
      priceMin: active || min == null ? '' : formatPriceField(min),
      priceMax: active || max == null ? '' : formatPriceField(max),
      limit: PAGE,
    }))
  }

  const shortPrice = (value: number): string =>
    value >= 1_000_000
      ? `${(Math.round(value / 100_000) / 10).toLocaleString('ru-RU')} кк`
      : formatPrice(value)

  const priceRangeLabel = (min: number, max: number): string =>
    min >= 1_000_000 && max >= 1_000_000
      ? `${shortPrice(min).replace(' кк', '')}–${shortPrice(max)}`
      : `${shortPrice(min)}–${shortPrice(max)}`

  const activeChips: { key: string; label: string; clear: () => void }[] = []

  if (activeGrade !== 'all') {
    activeChips.push({
      key: 'grade',
      label: `Грейд ${activeGrade === 'EPIC' ? 'Epic' : activeGrade}`,
      clear: () => {
        if (categoryInfo.grade) {
          setCategory(
            categoryInfo.group ? `group:equipment/${categoryInfo.group}` : 'top:equipment',
          )
        } else {
          setFilter({ grade: 'all' })
        }
      },
    })
  }

  if (filters.fresh !== 'all') {
    const fresh = FRESH_GROUPS.find((group) => group.key === filters.fresh)
    activeChips.push({
      key: 'fresh',
      label: fresh?.label ?? 'Свежесть',
      clear: () => setFilter({ fresh: 'all' }),
    })
  }

  if (priceMinValue != null || priceMaxValue != null) {
    const label =
      priceMinValue != null && priceMaxValue != null
        ? priceRangeLabel(priceMinValue, priceMaxValue)
        : priceMinValue != null
          ? `от ${shortPrice(priceMinValue)}`
          : `до ${shortPrice(priceMaxValue as number)}`
    activeChips.push({
      key: 'price',
      label,
      clear: () => setFilter({ priceMin: '', priceMax: '' }),
    })
  }

  if (filters.setsOnly) {
    activeChips.push({
      key: 'sets',
      label: 'Только сеты',
      clear: () => setFilter({ setsOnly: false }),
    })
  }

  if (filters.favoritesOnly) {
    activeChips.push({
      key: 'favorites',
      label: 'Избранное',
      clear: () => setFilter({ favoritesOnly: false }),
    })
  }

  if (filters.hasCraft) {
    activeChips.push({
      key: 'craft',
      label: 'Есть крафт',
      clear: () => setFilter({ hasCraft: false }),
    })
  }

  if (filters.hasSa) {
    activeChips.push({
      key: 'sa',
      label: 'Есть SA',
      clear: () => setFilter({ hasSa: false }),
    })
  }

  if (filters.hasSale) {
    activeChips.push({
      key: 'sale',
      label: 'Есть продажа',
      clear: () => setFilter({ hasSale: false }),
    })
  }

  if (filters.hasBuy) {
    activeChips.push({
      key: 'buy',
      label: 'Есть скупка',
      clear: () => setFilter({ hasBuy: false }),
    })
  }

  if (filters.rareOnly) {
    activeChips.push({
      key: 'rare',
      label: 'Редкие версии',
      clear: () => setFilter({ rareOnly: false }),
    })
  }

  const activeFilterCount = activeChips.length

  const savePrice = useCallback(
    (id: number, raw: string, side: PriceSide = 'sale'): number | null => {
      const price = store.setPrice(id, raw, side)
      if (price == null) {
        notify('Введите цену числом: от 1 до 999 999 999 999', 'ошибка')
        return null
      }
      setNow(Date.now())
      notify(`${PRICE_SIDE_LABEL[side]}: ${formatPrice(price)} Adena`)
      return price
    },
    [notify, store],
  )

  const toggleChest = useCallback(
    (item: MarketItem): void => {
      const npc = npcSalePrice(item.npcPrice)
      if (npc == null) {
        notify('У предмета нет цены продажи NPC', 'ошибка')
        return
      }
      const active = store.toggleChest(item.id, npc)
      if (active == null) {
        notify('У предмета нет цены продажи NPC', 'ошибка')
        return
      }
      setNow(Date.now())
      notify(
        active
          ? `Сундучок: цена продажи ${formatPrice(npc)} Adena (NPC)`
          : 'Сундучок снят: возвращена прежняя цена продажи',
      )
    },
    [notify, store],
  )

  const toggleFavorite = useCallback(
    (item: MarketItem) => {
      const active = store.toggleFavorite(item.id)
      notify(
        active
          ? `★ ${displayName(item)} — в избранном`
          : `${displayName(item)} — убрано из избранного`,
      )
    },
    [notify, store],
  )

  const toggleWeapon = useCallback(
    (key: string, expanded: boolean) => {
      setWeaponExpanded((prev) => ({ ...prev, [key]: !expanded }))
    },
    [],
  )

  const openItem = useCallback((item: MarketItem) => setSelectedId(item.id), [])
  const selected = selectedId == null ? null : byId.get(selectedId) || null
  // Сет брони и сет бижутерии — разные вещи, даже если совпадает название.
  // Для рецептов и кусков вид экипировки определяется по результату крафта.
  const selectedSetGroup = useMemo(() => {
    if (!selected) return null
    if (selected.top === 'craft') return equipmentGroupOf(selected, byId)
    if (selected.top === 'equipment') return selected.group
    return null
  }, [byId, selected])
  const selectedSets = useMemo(() => {
    // Эпическая бижутерия — одиночный «сет» из одного предмета. Показываем
    // его в карточке так же, как обычный комплект: с бонусами и ценой части.
    if (selected?.isEpic && !selected.set && selected.group === 'Бижутерия') {
      return [epicItemCard(selected).set]
    }
    if (!selected?.set || !selectedSetGroup) return []
    return data.sets.filter((set) => {
      if (set.name !== selected.set) return false
      if (set.group !== selectedSetGroup) return false
      if (set.group !== 'Броня' || !selected.setTypes.length) return true
      return set.types.some((type) => selected.setTypes.includes(type))
    })
  }, [data.sets, selected, selectedSetGroup])
  const related = useMemo(() => {
    if (!selected) return []
    const seen = new Set<number>([selected.id])
    const rows: MarketItem[] = []
    const push = (row: MarketItem | null | undefined) => {
      if (!row || seen.has(row.id) || rows.length >= 12) return
      seen.add(row.id)
      rows.push(row)
    }

    // Экипировка из сета: соседние части — главные связи.
    if (selected.set) {
      const variants = selectedSets.length
        ? selectedSets
        : data.sets.filter(
            (set) => set.name === selected.set && set.group === selectedSetGroup,
          )
      const ids = new Set<number>()
      for (const set of variants) {
        for (const row of itemsOfSet(set)) ids.add(row.id)
      }
      const pieces = listItems
        .filter((row) => ids.has(row.id) && row.id !== selected.id)
        .sort((a, b) => pieceRank(a) - pieceRank(b) || a.name.localeCompare(b.name, 'ru'))
      for (const row of pieces) push(row)
      return rows
    }

    // Вне сета связываем предмет с его рецептами, редкими версиями,
    // результатом крафта и похожими предметами той же категории.
    const all = [...byId.values()]
    for (const row of all) {
      if (row.kind === 'rare' && row.targetId === selected.id) push(row)
    }
    for (const row of all) {
      if (row.kind !== 'recipe' && row.kind !== 'recipe-other') continue
      const results = [
        row.targetId,
        row.recipe?.result?.id ?? null,
        ...(row.recipeVariants ?? []).map((recipe) => recipe.result?.id ?? null),
      ]
      if (results.includes(selected.id)) push(row)
    }
    if (selected.targetId != null) push(byId.get(selected.targetId))

    if (selected.kind === 'recipe' || selected.kind === 'recipe-other') {
      for (const row of all) {
        if (row.id === selected.id) continue
        if (row.kind !== 'recipe' && row.kind !== 'recipe-other') continue
        if (row.targetId != null && row.targetId === selected.targetId) push(row)
      }
      for (const link of selected.recipe?.ingredients ?? []) {
        if (link.id != null) push(byId.get(link.id))
      }
    }

    if (selected.kind === 'part') {
      for (const row of all) {
        if (row.kind !== 'recipe' && row.kind !== 'recipe-other') continue
        const variants = [row.recipe, ...(row.recipeVariants ?? [])].filter(
          (recipe): recipe is MarketRecipe => Boolean(recipe),
        )
        const uses = variants.some((recipe) =>
          recipe.ingredients.some(
            (link) =>
              (link.id != null && Number(link.id) === selected.id) ||
              link.name === selected.name ||
              link.name === displayName(selected),
          ),
        )
        if (uses) push(row)
      }
    }

    if (selected.top === 'consumable') {
      let similar = 0
      for (const row of all) {
        if (row.id === selected.id || row.top !== 'consumable') continue
        if (row.group !== selected.group) continue
        if (similar >= 6) break
        similar += 1
        push(row)
      }
      for (const link of selected.recipe?.ingredients ?? []) {
        if (link.id != null) push(byId.get(link.id))
      }
    }

    if (selected.top === 'enchant' || selected.top === 'skills') {
      let similar = 0
      for (const row of all) {
        if (row.id === selected.id || row.top !== selected.top) continue
        if (row.group !== selected.group) continue
        if (similar >= 8) break
        similar += 1
        push(row)
      }
    }

    return rows
  }, [
    byId,
    data.sets,
    itemsOfSet,
    listItems,
    selected,
    selectedSetGroup,
    selectedSets,
  ])

  const removeEntry = (id: number, entryId: string) => {
    store.removeEntry(id, entryId)
    setNow(Date.now())
    notify('Запись истории удалена')
  }

  const viewSwitch = (
    <SegPill
      варианты={MARKET_VIEWS}
      значение={marketView}
      onВыбрать={setMarketView}
      ariaLabel="Вид раздела рынка"
    />
  )

  // Переход из аналитики в «Возможности»: запоминаем предмет и тип сделки,
  // чтобы справа открылся именно его расчёт, а не первая строка списка.
  const openDeal = (itemId: number, type?: DealType) => {
    setDealFocus({ itemId, type })
    setMarketView('deals')
  }

  // Переход «В крафт» из «Возможностей»: открываем мастерскую и добавляем
  // выбранный рецепт в её план (план крафта хранится в localStorage).
  const openCraft = (recipeId: number) => {
    setCraftFocus({ recipeId })
    setMarketView('craft')
  }

  // Стабильные пропсы строк: мемоизированные секции не перерисовываются при
  // открытии карточки или смене выделения.
  const tileProps = useMemo<MarketTileProps>(
    () => ({
      favorites: store.favorites,
      entryOf: (id, side) =>
        side === 'buy' ? store.buyPriceOf(id) : store.priceOf(id),
      staleFor: (id, side) =>
        staleOf(id, side === 'buy' ? store.buyHistoryOf : store.historyOf, now),
      npcMode,
      onOpen: openItem,
      onToggle: toggleFavorite,
      onToggleChest: toggleChest,
      onSave: savePrice,
      notify,
    }),
    [notify, now, npcMode, openItem, savePrice, store, toggleChest, toggleFavorite],
  )

  // Секции плиточного вида считаем один раз на набор строк: иначе каждый
  // ререндер (открытие карточки, тост) заново раскладывал бы сотни позиций.
  const tileData = useMemo(() => {
    if (display.mode !== 'tiles') return null
    const sectioned = isSectionedCategory(categoryInfo)
    const sourceRows = sectioned ? display.rows : display.visible
    const favoriteVisible = sourceRows.filter((item) => store.favorites.has(item.id))
    const rest = sourceRows.filter((item) => !store.favorites.has(item.id))
    const sections = collectTileSections(rest, categoryInfo, byId)
    const fullSections =
      !sectioned && display.rows.length > display.visible.length
        ? collectTileSections(
            display.rows.filter((item) => !store.favorites.has(item.id)),
            categoryInfo,
            byId,
          )
        : null
    return {
      sectioned,
      favoriteVisible,
      sections,
      fullByKey: fullSections
        ? new Map(fullSections.map((section) => [section.key, section]))
        : null,
    }
  }, [byId, categoryInfo, display, store.favorites])

  const toastView = (
    <div className="mk-toast" role="status" aria-live="polite">
      {toast && (
        <SyncMessage
          вид={toast.kind}
          сообщение={{ текст: toast.text, убратьЧерезМс: 2200 }}
        />
      )}
    </div>
  )

  // Карточка предмета общая для «Цен», «Крафта» и остальных видов рынка.
  const detailModal = selected ? (
    <MarketDetailModal
      item={selected}
      related={related}
      sets={selectedSets}
      itemsById={byId}
      favorites={store.favorites}
      historyOf={store.historyOf}
      buyHistoryOf={store.buyHistoryOf}
      priceOf={store.priceOf}
      now={now}
      onClose={() => setSelectedId(null)}
      onOpenItem={openItem}
      onToggleFavorite={toggleFavorite}
      onToggleChest={toggleChest}
      onSavePrice={savePrice}
      onDeleteEntry={removeEntry}
      onOpenCraft={openCraft}
      notify={notify}
    />
  ) : null

  // Крафт — отдельный экран со своей шапкой и общим переключателем вида.
  if (marketView === 'craft') {
    return (
      <section className="view market-view" aria-label="Рынок">
        <MarketCraftView
          data={data}
          priceOf={store.priceOf}
          notify={notify}
          viewSwitch={viewSwitch}
          focus={craftFocus}
          onFocusHandled={() => setCraftFocus(null)}
          onOpenItem={openItem}
        />
        {detailModal}
        {toastView}
      </section>
    )
  }

  if (marketView === 'analytics') {
    return (
      <section className="view market-view" aria-label="Рынок">
        <MarketAnalyticsView
          data={data}
          prices={store.prices}
          viewSwitch={viewSwitch}
          onOpenDeal={openDeal}
        />
        {toastView}
      </section>
    )
  }

  if (marketView === 'deals') {
    return (
      <section className="view market-view" aria-label="Рынок">
        <MarketDealsView
          data={data}
          prices={store.prices}
          viewSwitch={viewSwitch}
          focus={dealFocus}
          notify={notify}
          onOpenCraft={openCraft}
        />
        {toastView}
      </section>
    )
  }

  return (
    <section className="view market-view" aria-label="Рынок">
      <div className="view-head mk-view-head">
        <div className="view-actions affil">
          {viewSwitch}
        </div>
      </div>

      <FreshDash stats={stats} active={filters.fresh} onPick={toggleFresh} />

      <section className="mk-filters" aria-label="Фильтры рынка">
        <div className="mk-toolbar">
          <div className="mk-search">
            <input
              className="mk-input"
              type="search"
              placeholder="Название, ID, сет или категория…"
              aria-label="Поиск по рынку"
              autoComplete="off"
              value={filters.query}
              onChange={(event) => setFilter({ query: event.target.value })}
            />
          </div>
          <button
            className={`mk-btn mk-filter-toggle${filtersOpen ? ' is-open' : ''}`}
            type="button"
            aria-expanded={filtersOpen}
            aria-controls="market-filter-panel"
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <svg
              className="mk-sliders"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M2 4.5h6M11.5 4.5h2.5M2 8h2M7.5 8h6.5M2 11.5h8M13.5 11.5h.5" />
              <circle cx="9.5" cy="4.5" r="1.5" />
              <circle cx="5.5" cy="8" r="1.5" />
              <circle cx="11.5" cy="11.5" r="1.5" />
            </svg>
            Фильтры
            {activeFilterCount > 0 && (
              <span className="mk-toggle-badge">{activeFilterCount}</span>
            )}
            <svg
              className={`mk-chevron${filtersOpen ? ' is-open' : ''}`}
              viewBox="0 0 12 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M2.5 4.5 6 8l3.5-3.5" />
            </svg>
          </button>
          <button
            className={`mk-btn mk-chest-btn${npcMode ? ' is-on' : ''}`}
            type="button"
            data-npc-toggle
            aria-pressed={npcMode}
            aria-label={`NPC цена: ${npcMode ? 'включена' : 'выключена'}`}
            title={
              npcMode
                ? 'NPC цена включена: в колонке продажи показана цена продажи NPC из данных; сохранённые цены не меняются'
                : 'NPC цена выключена: показаны сохранённые цены. Включите, чтобы увидеть цену продажи NPC из данных'
            }
            onClick={() => setNpcMode((on) => !on)}
          >
            <ChestIcon />
            <span>NPC цена</span>
          </button>
          <select
            className="mk-select mk-filter-sort"
            value={filters.sort}
            aria-label="Сортировка"
            onChange={(event) => setFilter({ sort: event.target.value })}
          >
            <option value="name">По названию</option>
            <option value="age-desc">Сначала устаревшие</option>
            <option value="age-asc">Сначала свежие</option>
            <option value="price-desc">Цена: сначала дорогие</option>
            <option value="price-asc">Цена: сначала дешёвые</option>
            <option value="grade">По грейду</option>
            <option value="id">По ID</option>
          </select>
          <span className="mk-found">
            <b>{formatPrice(filteredCount)}</b>{' '}
            {plural(filteredCount, 'позиция', 'позиции', 'позиций')}
          </span>
        </div>

        {activeChips.length > 0 && (
          <div className="mk-active-row" aria-label="Активные фильтры">
            <span className="mk-active-label">Активно</span>
            {activeChips.map((chip) => (
              <span className="mk-active-tag" key={chip.key}>
                {chip.label}
                <button
                  type="button"
                  aria-label={`Убрать фильтр «${chip.label}»`}
                  onClick={chip.clear}
                >
                  ×
                </button>
              </span>
            ))}
            <button className="mk-link-reset" type="button" onClick={resetFilters}>
              Сбросить
            </button>
          </div>
        )}

        <div className="mk-filter-row mk-filter-category-row">
          <label className="mk-filter-label" htmlFor="market-category">
            Категория
          </label>
          <select
            id="market-category"
            className="mk-select"
            value={categorySelectValue}
            aria-label="Категория"
            onChange={(event) => setCategory(event.target.value, true)}
          >
            <option value="all">Все предметы</option>
            <optgroup label="Разделы">
              {Object.entries(TOP_NAMES).map(([top, label]) => {
                const count = (GROUP_ORDER[top] || []).reduce(
                  (sum, group) => sum + (groupData.byGroup.get(`${top}/${group}`)?.length || 0),
                  0,
                )
                return (
                  <option key={top} value={`top:${top}`}>
                    {label} · {formatPrice(count)}
                  </option>
                )
              })}
            </optgroup>
            {Object.entries(TOP_NAMES).map(([top, label]) => (
              <optgroup label={label} key={top}>
                {top === 'equipment' ? (
                  <>
                    <option value="top:equipment">
                      Все грейды ·{' '}
                      {formatPrice(
                        EQUIPMENT_GRADES.reduce(
                          (sum, grade) =>
                            sum + (equipmentGradeCounts.counts.get(grade) || 0),
                          0,
                        ),
                      )}
                    </option>
                    {EQUIPMENT_GRADES.map((grade) => (
                      <option key={grade} value={`grade:${grade}`}>
                        {gradeLabel(grade)} ·{' '}
                        {formatPrice(equipmentGradeCounts.counts.get(grade) || 0)}
                      </option>
                    ))}
                  </>
                ) : (
                  (GROUP_ORDER[top] || []).map((group) => {
                    const key = `${top}/${group}`
                    return (
                      <Fragment key={key}>
                        <option value={`group:${key}`}>
                          {group} · {formatPrice(groupData.byGroup.get(key)?.length || 0)}
                        </option>
                        {(SUB_ORDERS[key] || []).map((sub) => {
                          const subKey = `${key}/${sub}`
                          const count = groupData.subCounts.get(subKey) || 0
                          if (!count) return null
                          return (
                            <option key={subKey} value={`sub:${subKey}`}>
                              — {sub} · {formatPrice(count)}
                            </option>
                          )
                        })}
                      </Fragment>
                    )
                  })
                )}
              </optgroup>
            ))}
            {(['Броня', 'Бижутерия'] as const).map((group) => {
              const sets = setsOfGroup(data.sets, group)
              return (
                <optgroup label={`Сеты ${group === 'Броня' ? 'брони' : 'бижутерии'} · ${sets.length}`} key={group}>
                  {sets.map((set) => (
                    <option key={set.id} value={`set:${set.id}`}>
                      {setDisplayName(set)} · {set.isEpic ? 'Epic' : set.grade} ·{' '}
                      {set.itemCount}
                    </option>
                  ))}
                </optgroup>
              )
            })}
          </select>
        </div>

        <div
          className="mk-filter-panel"
          id="market-filter-panel"
          hidden={!filtersOpen}
        >
          <div className="mk-filter-main">
            <div className="mk-filter-group mk-grade-group">
              <span className="mk-filter-label">Грейд</span>
              <div className="mk-grade-chips" aria-label="Фильтр по грейду">
                <button
                  className={`mk-grade-chip${activeGrade === 'all' ? ' mk-active' : ''}`}
                  type="button"
                  aria-pressed={activeGrade === 'all'}
                  onClick={() =>
                    categoryInfo.grade
                      ? chooseCategory(
                          categoryInfo.group
                            ? `group:equipment/${categoryInfo.group}`
                            : 'top:equipment',
                        )
                      : setFilter({ grade: 'all' })
                  }
                >
                  Все
                </button>
                {GRADE_ORDER.map((grade) => (
                  <button
                    key={grade}
                    className={`mk-grade-chip mk-g-${gradeClass(grade)}${
                      activeGrade === grade ? ' mk-active' : ''
                    }`}
                    type="button"
                    aria-pressed={activeGrade === grade}
                    onClick={() =>
                      categoryInfo.top === 'equipment'
                        ? setCategory(`grade:${grade}`, true)
                        : setFilter({ grade })
                    }
                  >
                    {grade === 'EPIC' ? 'Epic' : grade}
                  </button>
                ))}
              </div>
            </div>

            <div className="mk-filter-group mk-fresh-group">
              <span className="mk-filter-label">Свежесть</span>
              <div className="mk-chips" aria-label="Фильтр по свежести">
                <button
                  className={`mk-chip${filters.fresh === 'all' ? ' mk-active' : ''}`}
                  type="button"
                  aria-pressed={filters.fresh === 'all'}
                  onClick={() => setFilter({ fresh: 'all' })}
                >
                  Все<span className="mk-chip-count">{formatPrice(freshRows.length)}</span>
                </button>
                {FRESH_GROUPS.map((group) => (
                  <button
                    key={group.key}
                    className={`mk-chip mk-fg-${group.key}${
                      filters.fresh === group.key ? ' mk-active' : ''
                    }`}
                    type="button"
                    title={group.short}
                    aria-pressed={filters.fresh === group.key}
                    onClick={() => toggleFresh(group.key)}
                  >
                    {group.label}
                    <span className="mk-chip-count">
                      {formatPrice(freshCounts[group.key] || 0)}
                    </span>
                  </button>
                ))}
                <button
                  className={`mk-chip mk-fav-filter${
                    filters.favoritesOnly ? ' mk-active' : ''
                  }`}
                  type="button"
                  aria-pressed={filters.favoritesOnly}
                  onClick={() => setFilter({ favoritesOnly: !filters.favoritesOnly })}
                >
                  <span className="mk-fav-filter-star" aria-hidden="true">
                    ★
                  </span>
                  Избранное
                  <span className="mk-count">{formatPrice(favoriteCount)}</span>
                </button>
              </div>
            </div>

            <div className="mk-filter-group mk-price-group">
              <span className="mk-filter-label">Цена продажи</span>
              <div className="mk-price-row">
                <input
                  className="mk-range-input"
                  type="text"
                  inputMode="numeric"
                  placeholder="от"
                  aria-label="Цена продажи от"
                  value={filters.priceMin}
                  onChange={(event) => setFilter({ priceMin: event.target.value })}
                  onBlur={() => setFilter({ priceMin: maskPrice(filters.priceMin) })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur()
                  }}
                />
                <span className="mk-price-dash" aria-hidden="true">
                  —
                </span>
                <input
                  className="mk-range-input"
                  type="text"
                  inputMode="numeric"
                  placeholder="до"
                  aria-label="Цена продажи до"
                  value={filters.priceMax}
                  onChange={(event) => setFilter({ priceMax: event.target.value })}
                  onBlur={() => setFilter({ priceMax: maskPrice(filters.priceMax) })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur()
                  }}
                />
              </div>
              <div className="mk-price-presets" aria-label="Быстрый диапазон цен">
                {PRICE_PRESETS.map((preset) => {
                  const active =
                    priceMinValue === preset.min && priceMaxValue === preset.max
                  return (
                    <button
                      key={preset.label}
                      className={`mk-price-preset${active ? ' mk-active' : ''}`}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setPricePreset(preset.min, preset.max)}
                    >
                      {preset.label}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          <div className="mk-filter-extra">
            <span className="mk-filter-label">Наличие и наборы</span>
            <div className="mk-avail-row">
              <label className={`mk-check-tile${filters.hasCraft ? ' is-on' : ''}`}>
                <input
                  type="checkbox"
                  checked={filters.hasCraft}
                  onChange={(event) => setFilter({ hasCraft: event.target.checked })}
                />
                <span>Есть крафт</span>
              </label>
              <label
                className={`mk-check-tile${filters.hasSa ? ' is-on' : ''}`}
                title="Есть варианты с Soul Crystal"
              >
                <input
                  type="checkbox"
                  checked={filters.hasSa}
                  onChange={(event) => setFilter({ hasSa: event.target.checked })}
                />
                <span>Есть SA</span>
              </label>
              <label className={`mk-check-tile${filters.hasSale ? ' is-on' : ''}`}>
                <input
                  type="checkbox"
                  checked={filters.hasSale}
                  onChange={(event) => setFilter({ hasSale: event.target.checked })}
                />
                <span>Есть продажа</span>
              </label>
              <label className={`mk-check-tile${filters.hasBuy ? ' is-on' : ''}`}>
                <input
                  type="checkbox"
                  checked={filters.hasBuy}
                  onChange={(event) => setFilter({ hasBuy: event.target.checked })}
                />
                <span>Есть скупка</span>
              </label>
              <label className={`mk-check-tile${filters.rareOnly ? ' is-on' : ''}`}>
                <input
                  type="checkbox"
                  checked={filters.rareOnly}
                  onChange={(event) => setFilter({ rareOnly: event.target.checked })}
                />
                <span>Редкие версии</span>
              </label>
              <label className={`mk-check-tile${filters.setsOnly ? ' is-on' : ''}`}>
                <input
                  type="checkbox"
                  checked={filters.setsOnly}
                  onChange={(event) => setFilter({ setsOnly: event.target.checked })}
                />
                <span>Только сеты</span>
              </label>
            </div>
            <div className="mk-filter-actions">
              <button
                className="mk-btn mk-tiny mk-ghost"
                type="button"
                onClick={resetFilters}
              >
                Сбросить всё
              </button>
              <button
                className="mk-btn mk-tiny"
                type="button"
                onClick={() => setFiltersOpen(false)}
              >
                Свернуть
              </button>
            </div>
          </div>
        </div>
      </section>

      <div className="mk-layout">
        <aside className="mk-sidebar" aria-label="Категории">
          <div className="mk-panel-body">
            <div className="mk-side-tree">
              <button
                className={`mk-side-item mk-side-all${
                  !filters.favoritesOnly && filters.category === 'all' ? ' mk-active' : ''
                }`}
                type="button"
                onClick={() => setCategory('all')}
              >
                <span>Все предметы</span>
                <b>{formatPrice(listItems.length)}</b>
              </button>

              {Object.entries(TOP_NAMES).map(([top, label]) => {
                const topOpen = openTop === top
                const topCount = (GROUP_ORDER[top] || []).reduce(
                  (sum, group) => sum + (groupData.byGroup.get(`${top}/${group}`)?.length || 0),
                  0,
                )
                return (
                  <section className={`mk-side-top${topOpen ? ' mk-open' : ''}`} key={top}>
                    <button
                      className={`mk-side-top-head${
                        !filters.favoritesOnly &&
                        (filters.category === `top:${top}` ||
                          (top === 'equipment' && filters.category.startsWith('grade:')))
                          ? ' mk-active'
                          : ''
                      }`}
                      type="button"
                      aria-expanded={topOpen}
                      onClick={() => toggleTop(top)}
                    >
                      <i
                        className={`mk-side-caret${topOpen ? ' mk-open' : ''}`}
                        aria-hidden="true"
                      >
                        ▸
                      </i>
                      <span className="mk-side-ico" aria-hidden="true">
                        {TOP_ICONS[top]}
                      </span>
                      <span className="mk-side-top-name">{label}</span>
                      <b>{formatPrice(topCount)}</b>
                    </button>

                    {topOpen && (
                      <div className="mk-side-groups">
                        {top === 'equipment'
                          ? EQUIPMENT_GRADES.map((grade) => {
                              const active =
                                !filters.favoritesOnly &&
                                (filters.category === `grade:${grade}` ||
                                  filters.category.startsWith(`grade:${grade}/`))
                              const count = equipmentGradeCounts.counts.get(grade) || 0
                              return (
                                <button
                                  key={grade}
                                  className={`mk-side-item mk-side-row mk-side-grade${
                                    active ? ' mk-active' : ''
                                  }${count ? '' : ' mk-zero'}`}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => setCategory(`grade:${grade}`, true)}
                                >
                                  <i
                                    className={`mk-set-grade mk-g-${gradeClass(grade)}`}
                                    aria-hidden="true"
                                  >
                                    {grade === 'EPIC' ? 'E' : grade}
                                  </i>
                                  <span className="mk-side-row-name">
                                    {gradeLabel(grade)}
                                  </span>
                                  <b className="mk-side-row-count">
                                    {formatPrice(count)}
                                  </b>
                                </button>
                              )
                            })
                          : (GROUP_ORDER[top] || []).map((group) => {
                              const key = `${top}/${group}`
                              const rows = groupData.byGroup.get(key) || []
                              const groupOpen = openGroup === key
                              const subRows = (SUB_ORDERS[key] || [])
                                .map((sub) => ({
                                  sub,
                                  key: `${key}/${sub}`,
                                  count: groupData.subCounts.get(`${key}/${sub}`) || 0,
                                }))
                                .filter((row) => row.count > 0)
                              const expandable = subRows.length > 0
                              // У «Алхимии», «Ресурсов» и «Заточек» группа называется
                              // так же, как весь раздел. Дублировать её строкой в дереве
                              // незачем: подкатегории показываем прямо под разделом.
                              const mergedWithTop =
                                (GROUP_ORDER[top] || []).length === 1 && group === label
                              if (mergedWithTop) {
                                return (
                                  <Fragment key={key}>
                                    {subRows.length > 0 && (
                                      <div className="mk-side-children">
                                        {subRows.map((row) => (
                                          <button
                                            key={row.key}
                                            className={`mk-side-item mk-side-sub${
                                              !filters.favoritesOnly &&
                                              filters.category === `sub:${row.key}`
                                                ? ' mk-active'
                                                : ''
                                            }`}
                                            type="button"
                                            onClick={() => setCategory(`sub:${row.key}`)}
                                          >
                                            <span>{row.sub}</span>
                                            <b>{formatPrice(row.count)}</b>
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </Fragment>
                                )
                              }
                              return (
                                <Fragment key={key}>
                                  <button
                                    className={`mk-side-item mk-side-row${
                                      !rows.length ? ' mk-zero' : ''
                                    }${
                                      !filters.favoritesOnly &&
                                      filters.category === `group:${key}`
                                        ? ' mk-active'
                                        : ''
                                    }`}
                                    type="button"
                                    aria-expanded={expandable ? groupOpen : undefined}
                                    onClick={() =>
                                      expandable
                                        ? toggleGroup(key)
                                        : setCategory(`group:${key}`)
                                    }
                                  >
                                    <i
                                      className={`mk-side-caret${
                                        groupOpen ? ' mk-open' : ''
                                      }${expandable ? '' : ' mk-hidden'}`}
                                      aria-hidden="true"
                                    >
                                      ▸
                                    </i>
                                    <span className="mk-side-row-name">{group}</span>
                                    <b className="mk-side-row-count">
                                      {formatPrice(rows.length)}
                                    </b>
                                  </button>

                                  {groupOpen && subRows.length > 0 && (
                                    <div className="mk-side-children">
                                      {subRows.map((row) => (
                                        <button
                                          key={row.key}
                                          className={`mk-side-item mk-side-sub${
                                            !filters.favoritesOnly &&
                                            filters.category === `sub:${row.key}`
                                              ? ' mk-active'
                                              : ''
                                          }`}
                                          type="button"
                                          onClick={() => setCategory(`sub:${row.key}`)}
                                        >
                                          <span>{row.sub}</span>
                                          <b>{formatPrice(row.count)}</b>
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </Fragment>
                              )
                            })}
                      </div>
                    )}
                  </section>
                )
              })}
            </div>
          </div>
        </aside>

        <div className="mk-main">
          {showKindRow && (
            <div className="mk-kind-row">
              {categoryInfo.top === 'equipment' && !categoryInfo.favorites && (
                <div
                  className="mk-kind-tabs mk-entity-tabs"
                  role="group"
                  aria-label="Раздел экипировки"
                >
                  <button
                    className={`mk-kind-tab${
                      !categoryInfo.group ? ' mk-active' : ''
                    }`}
                    type="button"
                    aria-pressed={!categoryInfo.group}
                    onClick={() =>
                      setCategory(
                        categoryInfo.grade
                          ? `grade:${categoryInfo.grade}`
                          : 'top:equipment',
                      )
                    }
                  >
                    Все
                    <b>
                      {formatPrice(
                        entityGrade
                          ? equipmentGradeCounts.counts.get(entityGrade) || 0
                          : (groupData.byGroup.get('equipment/Оружие')?.length || 0) +
                              (groupData.byGroup.get('equipment/Броня')?.length || 0) +
                              (groupData.byGroup.get('equipment/Бижутерия')?.length || 0),
                      )}
                    </b>
                  </button>
                  {EQUIPMENT_GROUPS.map((group) => {
                    const count = entityGrade
                      ? equipmentGradeCounts.groupCounts.get(`${entityGrade}/${group}`) || 0
                      : groupData.byGroup.get(`equipment/${group}`)?.length || 0
                    return (
                      <button
                        key={group}
                        className={`mk-kind-tab${
                          categoryInfo.group === group ? ' mk-active' : ''
                        }`}
                        type="button"
                        aria-pressed={categoryInfo.group === group}
                        onClick={() =>
                          setCategory(
                            categoryInfo.grade
                              ? `grade:${categoryInfo.grade}/${group}`
                              : `group:equipment/${group}`,
                          )
                        }
                      >
                        {group}
                        <b>{formatPrice(count)}</b>
                      </button>
                    )
                  })}
                </div>
              )}
              {categoryInfo.top === 'equipment' && !categoryInfo.favorites && (
                <div className="mk-kind-tabs" role="group" aria-label="Тип предметов">
                  {kindTabs.map((tab) => (
                    <button
                      key={tab.key}
                      className={`mk-kind-tab${
                        filters.kind === tab.key ? ' mk-active' : ''
                      }`}
                      type="button"
                      aria-pressed={filters.kind === tab.key}
                      onClick={() => setFilter({ kind: tab.key })}
                    >
                      {tab.label}
                      <b>{formatPrice(kindCounts[tab.key] || 0)}</b>
                    </button>
                  ))}
                </div>
              )}
              {categoryInfo.top === 'craft' && !categoryInfo.favorites && (
                <div className="mk-kind-tabs" role="group" aria-label="Вид крафта">
                  {CRAFT_GROUP_TABS.map((tab) => (
                    <button
                      key={tab.key}
                      className={`mk-kind-tab${
                        filters.craftGroup === tab.key ? ' mk-active' : ''
                      }`}
                      type="button"
                      aria-pressed={filters.craftGroup === tab.key}
                      onClick={() => setFilter({ craftGroup: tab.key })}
                    >
                      {tab.label}
                      <b>{formatPrice(craftGroupCounts[tab.key] || 0)}</b>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="mk-scroll" ref={scrollRef}>
            {display.mode === 'sets' ? (
              display.cards.length === 0 && display.loose.length === 0 ? (
                <EmptyState
                  favoritesOnly={filters.favoritesOnly}
                  hasFavorites={favoriteCount > 0}
                  onReset={resetFilters}
                />
              ) : display.cards.length === 1 && categoryInfo.set ? (
                <div className="mk-vb-cards mk-vb-single">
                  <BSetCard
                    card={display.cards[0]}
                    favorites={store.favorites}
                    rareMode={filters.kind === 'rare'}
                    inlayMode={filters.kind === 'inlay'}
                    hideBonuses={filters.kind === 'sealed'}
                    unsealPrices={unsealPrices}
                    entryOf={(id, side) =>
                      side === 'buy' ? store.buyPriceOf(id) : store.priceOf(id)
                    }
                    staleFor={(id, side) =>
                      staleOf(
                        id,
                        side === 'buy' ? store.buyHistoryOf : store.historyOf,
                        now,
                      )
                    }
                    npcMode={npcMode}
                    onOpenSet={pickSet}
                    onOpen={openItem}
                    onToggle={toggleFavorite}
                    onToggleChest={toggleChest}
                    onSave={savePrice}
                    notify={notify}
                  />
                </div>
              ) : (
                <>
                  {display.favoriteRows.length > 0 && (
                    <div
                      className="mk-vb-list mk-vb-fav-list"
                      aria-label="Избранные предметы"
                    >
                      <BListHead />
                      <BListDivider
                        label={
                          <>
                            <span aria-hidden="true">★</span> Избранное
                          </>
                        }
                        count={
                          <>
                            {formatPrice(display.favoriteRows.length)}{' '}
                            {plural(
                              display.favoriteRows.length,
                              'предмет',
                              'предмета',
                              'предметов',
                            )}
                          </>
                        }
                      />
                      {display.favoriteRows.map((item) => (
                        <BItemRow
                          key={item.id}
                          item={item}
                          metaText={meta(item)}
                          showGrade={item.top === 'equipment'}
                          entry={store.priceOf(item.id)}
                          buyEntry={store.buyPriceOf(item.id)}
                          stale={staleOf(item.id, store.historyOf, now)}
                          buyStale={staleOf(item.id, store.buyHistoryOf, now)}
                          active
                          npcMode={npcMode}
                          onOpen={openItem}
                          onToggle={toggleFavorite}
                          onToggleChest={toggleChest}
                          onSave={savePrice}
                          notify={notify}
                        />
                      ))}
                    </div>
                  )}

                  {GRADE_ORDER.map((grade) => {
                    const group = display.cards.filter((card) => setGrade(card.set) === grade)
                    if (!group.length) return null
                    const gradeItems = group.reduce((sum, card) => sum + card.items.length, 0)
                    const epicCards = group.every((card) =>
                      card.set.id.startsWith('epic-item-'),
                    )
                    return (
                      <section className="mk-grade-section" key={grade}>
                        <div className="mk-grade-head">
                          <h2>{gradeLabel(grade)}</h2>
                          <span>
                            {epicCards ? (
                              <>
                                {formatPrice(group.length)}{' '}
                                {plural(group.length, 'предмет', 'предмета', 'предметов')}
                              </>
                            ) : (
                              <>
                                {formatPrice(group.length)}{' '}
                                {plural(group.length, 'сет', 'сета', 'сетов')} ·{' '}
                                {formatPrice(gradeItems)}{' '}
                                {plural(gradeItems, 'предмет', 'предмета', 'предметов')}
                              </>
                            )}
                          </span>
                        </div>
                        <div className="mk-vb-cards">
                          {group.map((card) => (
                            <BSetCard
                              key={card.set.id}
                              card={card}
                              favorites={store.favorites}
                              rareMode={filters.kind === 'rare'}
                              inlayMode={filters.kind === 'inlay'}
                              hideBonuses={filters.kind === 'sealed'}
                              unsealPrices={unsealPrices}
                              entryOf={(id, side) =>
                                side === 'buy' ? store.buyPriceOf(id) : store.priceOf(id)
                              }
                              staleFor={(id, side) =>
                                staleOf(
                                  id,
                                  side === 'buy' ? store.buyHistoryOf : store.historyOf,
                                  now,
                                )
                              }
                              npcMode={npcMode}
                              onOpenSet={pickSet}
                              onOpen={openItem}
                              onToggle={toggleFavorite}
                              onToggleChest={toggleChest}
                              onSave={savePrice}
                              notify={notify}
                            />
                          ))}
                        </div>
                      </section>
                    )
                  })}

                  {display.loose.length > 0 && (
                    <section className="mk-grade-section">
                      <div className="mk-grade-head">
                        <h2>Без сета</h2>
                        <span>
                          {formatPrice(display.loose.length)}{' '}
                          {plural(display.loose.length, 'предмет', 'предмета', 'предметов')}
                        </span>
                      </div>
                      <div className="mk-vb-list">
                        <BListHead />
                        {display.loose.map((item) => (
                          <BItemRow
                            key={item.id}
                            item={item}
                            metaText={meta(item)}
                            showGrade={item.top === 'equipment'}
                            entry={store.priceOf(item.id)}
                            buyEntry={store.buyPriceOf(item.id)}
                            stale={staleOf(item.id, store.historyOf, now)}
                            buyStale={staleOf(item.id, store.buyHistoryOf, now)}
                            active={store.favorites.has(item.id)}
                            npcMode={npcMode}
                            onOpen={openItem}
                            onToggle={toggleFavorite}
                            onToggleChest={toggleChest}
                            onSave={savePrice}
                            notify={notify}
                          />
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )
            ) : display.mode === 'weapons' ? (
              display.groups.length === 0 ? (
                <EmptyState
                  favoritesOnly={filters.favoritesOnly}
                  hasFavorites={favoriteCount > 0}
                  onReset={resetFilters}
                />
              ) : (
                (() => {
                  const tileProps: MarketTileProps = {
                    favorites: store.favorites,
                    entryOf: (id, side) =>
                      side === 'buy' ? store.buyPriceOf(id) : store.priceOf(id),
                    staleFor: (id, side) =>
                      staleOf(
                        id,
                        side === 'buy' ? store.buyHistoryOf : store.historyOf,
                        now,
                      ),
                    npcMode,
                    onOpen: openItem,
                    onToggle: toggleFavorite,
                    onToggleChest: toggleChest,
                    onSave: savePrice,
                    notify,
                  }
                  const favoriteGroups = display.visible.filter((group) =>
                    group.members.some((item) => store.favorites.has(item.id)),
                  )
                  const restGroups = display.visible.filter(
                    (group) =>
                      !group.members.some((item) => store.favorites.has(item.id)),
                  )
                  const renderGroups = (groups: WeaponGroup[]) => (
                    <div className="mk-vb-cards">
                      {groups.map((group) => {
                        const variants = display.variantsOf(group)
                        // Поиск раскрывает группу, если совпал только вариант.
                        const autoOpen =
                          variants.length > 0 &&
                          filters.query.trim().length > 0 &&
                          searchRows([group.primary], filters.query).length === 0
                        const expanded = weaponExpanded[group.key] ?? autoOpen
                        return (
                          <BWeaponCard
                            key={group.key}
                            group={group}
                            variants={variants}
                            expanded={expanded}
                            {...tileProps}
                            onToggleExpand={() => toggleWeapon(group.key, expanded)}
                          />
                        )
                      })}
                    </div>
                  )
                  return (
                    <>
                      {favoriteGroups.length > 0 && (
                        <section className="mk-grade-section mk-favorite-section">
                          <div className="mk-grade-head">
                            <h2>★ Избранное</h2>
                            <span>
                              {formatPrice(favoriteGroups.length)}{' '}
                              {plural(
                                favoriteGroups.length,
                                'группа',
                                'группы',
                                'групп',
                              )}
                            </span>
                          </div>
                          {renderGroups(favoriteGroups)}
                        </section>
                      )}
                      {GRADE_ORDER.map((grade) => {
                        const groups = restGroups.filter(
                          (group) => itemGrade(group.primary) === grade,
                        )
                        if (!groups.length) return null
                        const variantCount = groups.reduce(
                          (sum, group) => sum + display.variantsOf(group).length,
                          0,
                        )
                        return (
                          <section className="mk-grade-section" key={grade}>
                            <div className="mk-grade-head">
                              <h2>{gradeLabel(grade)}</h2>
                              <span>
                                {formatPrice(groups.length)}{' '}
                                {plural(groups.length, 'группа', 'группы', 'групп')}
                                {variantCount > 0 && (
                                  <>
                                    {' · '}
                                    {formatPrice(variantCount)}{' '}
                                    {plural(
                                      variantCount,
                                      'вариант',
                                      'варианта',
                                      'вариантов',
                                    )}
                                  </>
                                )}
                              </span>
                            </div>
                            {renderGroups(groups)}
                          </section>
                        )
                      })}
                    </>
                  )
                })()
              )
            ) : (sectionedMode ? display.rows.length === 0 : display.visible.length === 0) ? (
              <EmptyState
                favoritesOnly={filters.favoritesOnly}
                hasFavorites={favoriteCount > 0}
                onReset={resetFilters}
              />
            ) : display.mode === 'table' ? (
              (() => {
                const favoriteVisible = filters.favoritesOnly
                  ? display.visible
                  : display.visible.filter((item) => store.favorites.has(item.id))
                const restVisible = filters.favoritesOnly
                  ? []
                  : display.visible.filter((item) => !store.favorites.has(item.id))
                const restTotal = display.rows.filter(
                  (item) => !store.favorites.has(item.id),
                ).length
                return (
                  <div className="mk-vb-list-stack">
                    {favoriteVisible.length > 0 && (
                      <div className="mk-vb-list">
                        <BListHead />
                        <BListDivider
                          label={
                            <>
                              <span aria-hidden="true">★</span> Избранное
                            </>
                          }
                          count={formatPrice(favoriteVisible.length)}
                        />
                        {favoriteVisible.map((item) => (
                          <BItemRow
                            key={item.id}
                            item={item}
                            metaText={meta(item)}
                            showGrade
                            entry={store.priceOf(item.id)}
                            buyEntry={store.buyPriceOf(item.id)}
                            stale={staleOf(item.id, store.historyOf, now)}
                            buyStale={staleOf(item.id, store.buyHistoryOf, now)}
                            active
                            npcMode={npcMode}
                            onOpen={openItem}
                            onToggle={toggleFavorite}
                            onToggleChest={toggleChest}
                            onSave={savePrice}
                            notify={notify}
                          />
                        ))}
                      </div>
                    )}
                    {restVisible.length > 0 && (
                      <div className="mk-vb-list">
                        <BListHead />
                        <BListDivider
                          label="Остальные"
                          count={`${formatPrice(restVisible.length)} из ${formatPrice(restTotal)}`}
                          muted
                        />
                        {restVisible.map((item) => (
                          <BItemRow
                            key={item.id}
                            item={item}
                            metaText={meta(item)}
                            showGrade
                            entry={store.priceOf(item.id)}
                            buyEntry={store.buyPriceOf(item.id)}
                            stale={staleOf(item.id, store.historyOf, now)}
                            buyStale={staleOf(item.id, store.buyHistoryOf, now)}
                            active={false}
                            npcMode={npcMode}
                            onOpen={openItem}
                            onToggle={toggleFavorite}
                            onToggleChest={toggleChest}
                            onSave={savePrice}
                            notify={notify}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )
              })()
            ) : (
              (() => {
                const tiles = tileData
                if (!tiles) return null
                const { sectioned, favoriteVisible, sections, fullByKey } = tiles
                return (
                  <>
                    {favoriteVisible.length > 0 && (
                      <div
                        className="mk-vb-list mk-vb-fav-list"
                        aria-label="Избранные предметы"
                      >
                        <BListHead />
                        <BListDivider
                          label={
                            <>
                              <span aria-hidden="true">★</span> Избранное
                            </>
                          }
                          count={
                            <>
                              {formatPrice(favoriteVisible.length)}{' '}
                              {plural(
                                favoriteVisible.length,
                                'предмет',
                                'предмета',
                                'предметов',
                              )}
                            </>
                          }
                        />
                        {favoriteVisible.map((item) => (
                          <BItemRow
                            key={item.id}
                            item={item}
                            metaText={tileMeta(item)}
                            showGrade={item.top === 'equipment'}
                            entry={store.priceOf(item.id)}
                            buyEntry={store.buyPriceOf(item.id)}
                            stale={staleOf(item.id, store.historyOf, now)}
                            buyStale={staleOf(item.id, store.buyHistoryOf, now)}
                            active
                            npcMode={npcMode}
                            onOpen={openItem}
                            onToggle={toggleFavorite}
                            onToggleChest={toggleChest}
                            onSave={savePrice}
                            notify={notify}
                          />
                        ))}
                      </div>
                    )}
                    {sectioned
                      ? sections.length > 0 && (
                          <div className="mk-vb-res-stack">
                            {sections.map((section) => (
                              <BSectionCard
                                key={section.key}
                                title={section.label}
                                subtitle={section.subtitle}
                                items={section.items}
                                columns={resCols}
                                {...tileProps}
                              />
                            ))}
                          </div>
                        )
                      : sections.length > 0 && (
                          <div className="mk-vb-cards">
                            {sections.map((section) => (
                              <BSectionCard
                                key={section.key}
                                title={section.label}
                                subtitle={section.subtitle}
                                items={section.items}
                                allItems={fullByKey?.get(section.key)?.items}
                                columns={1}
                                {...tileProps}
                              />
                            ))}
                          </div>
                        )}
                  </>
                )
              })()
            )}

          <div className="mk-foot">
            <span>
              {display.mode === 'sets'
                ? `${formatPrice(display.cards.length)} ${plural(
                    display.cards.length,
                    'сет',
                    'сета',
                    'сетов',
                  )} · ${formatPrice(display.totalItems)} ${plural(
                    display.totalItems,
                    'предмет',
                    'предмета',
                    'предметов',
                  )}`
                : display.mode === 'weapons'
                  ? display.groups.length
                    ? `Показано ${formatPrice(display.visible.length)} из ${formatPrice(
                        display.groups.length,
                      )} групп · ${formatPrice(display.totalItems)} ${plural(
                        display.totalItems,
                        'позиция',
                        'позиции',
                        'позиций',
                      )}`
                    : 'Ничего не найдено'
                  : display.rows.length
                    ? `Показано ${formatPrice(
                        sectionedMode
                          ? display.rows.length
                          : display.visible.length,
                      )} из ${formatPrice(display.rows.length)}`
                    : 'Ничего не найдено'}
            </span>
            {!sectionedMode &&
              (display.mode === 'weapons'
                ? display.groups.length > display.visible.length
                : display.mode !== 'sets' &&
                  display.rows.length > display.visible.length) && (
                <button
                  className="mk-more"
                  type="button"
                  onClick={() =>
                    setFilters((prev) => ({ ...prev, limit: prev.limit + PAGE }))
                  }
                >
                  Показать ещё
                </button>
              )}
          </div>

          </div>
        </div>
      </div>

      {detailModal}

      {toastView}
    </section>
  )
}
