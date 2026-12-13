import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import {
  FRESH_GROUPS,
  GRADE_ORDER,
  GROUP_ORDER,
  KIND_TABS,
  SLOT_LABEL,
  SUB_ORDERS,
  TOP_ICONS,
  TOP_NAMES,
  assetUrl,
  detailMeta,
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
  itemGrade,
  loadMarketData,
  marketStats,
  maskPrice,
  meta,
  parsePrice,
  pieceRank,
  searchRows,
  setGrade,
  setDisplayName,
  setItemMeta,
  setsOfGroup,
  sortRows,
  sourceLabel,
  staleOf,
  tileMeta,
  useMarketStore,
  type FreshKey,
  type MarketData,
  type MarketItem,
  type MarketRecipe,
  type MarketSet,
  type MarketStale,
  type MarketStats,
  type PriceEntry,
  type PriceSide,
} from '@/lib/market'
import { plural } from '@/lib/util'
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
const CRAFT_GROUP_TABS = [
  { key: 'all', label: 'Все' },
  { key: 'weapon', label: 'Оружие' },
  { key: 'armor', label: 'Броня' },
  { key: 'jewelry', label: 'Бижутерия' },
  { key: 'other', label: 'Другое' },
] as const
// У оружия «Готовое» — это все группы: внутри каждой раскрываются SA-,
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
const ARMOR_TYPE_LABEL: Record<string, string> = {
  heavy: 'Тяжёлый',
  light: 'Лёгкий',
  magic: 'Магический',
}
const EQUIPMENT_GROUPS = ['Оружие', 'Броня', 'Бижутерия'] as const

/** Запечатанная экипировка: в сетах не показывается, живёт в «Без сета». */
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
  if (kind === 'base') return item.kind === 'base'
  if (kind === 'rare') return item.kind === 'rare'
  if (kind === 'sa') return item.kind === 'sa'
  if (kind === 'recipe') return item.kind === 'recipe' || item.kind === 'recipe-other'
  if (kind === 'part') return item.kind === 'part'
  return true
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

/** Порядок вариантов: рарное, SA рарного, обычные SA, Unidentified. */
function weaponVariantRank(item: MarketItem, byId: Map<number, MarketItem>): number {
  if (item.kind === 'rare') return 0
  if (item.kind === 'sa') {
    const parent = item.saParent != null ? byId.get(Number(item.saParent)) : null
    return parent?.kind === 'rare' ? 1 : 2
  }
  if (item.source === 'unidentified') return 3
  return 4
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

/** Рарное ли это оружие или SA-вариант рарного. */
function isRareWeapon(item: MarketItem, byId: Map<number, MarketItem>): boolean {
  let current: MarketItem | undefined = item
  const seen = new Set<number>()
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    if (current.kind === 'rare') return true
    if (current.kind !== 'sa' || current.saParent == null) return false
    current = byId.get(Number(current.saParent))
  }
  return false
}

/** Подпись варианта в плитке: SA или Unidentified. Рарность уже даёт R. */
function variantMark(item: MarketItem): { text: string; className: string } | null {
  if (item.source === 'unidentified') return { text: 'U', className: 'mk-unid-mark' }
  if (item.kind === 'sa') return { text: 'SA', className: 'mk-sa-mark' }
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
    .sort(
      (a, b) => pieceRank(a) - pieceRank(b) || a.name.localeCompare(b.name, 'ru'),
    )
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
  onOpen: (item: MarketItem) => void
  onToggle: (item: MarketItem) => void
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
  const days = stale.days == null ? null : Math.max(0, Math.round(stale.days))
  return days == null ? 'нет цены' : days === 0 ? 'сегодня' : `${days} дн.`
}

function priceTitle(entry: PriceEntry | null, side: PriceSide = 'sale'): string {
  const label = PRICE_SIDE_LABEL[side]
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
  side,
  onSave,
  notify,
  className,
}: {
  item: MarketItem
  entry: PriceEntry | null
  side: PriceSide
  onSave: (id: number, raw: string, side: PriceSide) => number | null
  notify: (text: string, kind?: 'сделано' | 'ошибка') => void
  className?: string
}) {
  const [value, setValue] = useState(() => formatPriceField(entry?.price))
  const [focused, setFocused] = useState(false)
  const cancelRef = useRef(false)

  useEffect(() => {
    if (focused) return
    setValue(formatPriceField(entry?.price))
  }, [entry?.id, entry?.price, focused, side])

  const commit = () => {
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
    if (entry && parsed === entry.price) {
      setValue(formatPriceField(entry.price))
      return
    }
    const saved = onSave(item.id, String(parsed), side)
    if (saved == null) setValue(formatPriceField(entry?.price))
    else setValue(formatPriceField(saved))
  }

  return (
    <input
      className={`mk-price-input${className ? ` ${className}` : ''}`}
      type="text"
      inputMode="decimal"
      value={value}
      placeholder="—"
      title={priceTitle(entry, side)}
      aria-label={`Цена ${PRICE_SIDE_OF[side]} в Adena: ${displayName(item)}`}
      onFocus={(event) => {
        setFocused(true)
        event.currentTarget.select()
      }}
      onBlur={() => {
        setFocused(false)
        if (cancelRef.current) {
          cancelRef.current = false
          return
        }
        commit()
      }}
      onChange={(event) => maskInto(event.currentTarget, setValue)}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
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

/** Одно поле цены: подпись, ввод и свежесть. */
function PriceField({
  item,
  entry,
  stale,
  side,
  onSave,
  notify,
  showLabel = true,
  className,
}: {
  item: MarketItem
  entry: PriceEntry | null
  stale: ReturnType<typeof staleOf>
  side: PriceSide
  onSave: (id: number, raw: string, side: PriceSide) => number | null
  notify: (text: string, kind?: 'сделано' | 'ошибка') => void
  showLabel?: boolean
  className?: string
}) {
  const level = stale.level === 'none' ? 'none' : (stale.group as string)
  const meta = PRICE_SIDES.find((row) => row.key === side) ?? PRICE_SIDES[0]
  return (
    <div className={`mk-price-field${className ? ` ${className}` : ''}`}>
      {showLabel && <span className="mk-price-side">{meta.short}</span>}
      <PriceInput
        item={item}
        entry={entry}
        side={side}
        onSave={onSave}
        notify={notify}
      />
      <span className={`mk-price-age mk-age-${level}`} title={priceTitle(entry, side)}>
        {ageText(entry, stale)}
      </span>
    </div>
  )
}

/** Пара цен: продажа и скупка. */
function PricePair({
  item,
  entry,
  buyEntry,
  stale,
  buyStale,
  onSave,
  notify,
  showLabels = true,
  className,
}: {
  item: MarketItem
  entry: PriceEntry | null
  buyEntry: PriceEntry | null
  stale: ReturnType<typeof staleOf>
  buyStale: ReturnType<typeof staleOf>
  onSave: (id: number, raw: string, side: PriceSide) => number | null
  notify: (text: string, kind?: 'сделано' | 'ошибка') => void
  showLabels?: boolean
  className?: string
}) {
  return (
    <div
      className={`mk-price-pair${className ? ` ${className}` : ''}`}
      onClick={(event) => event.stopPropagation()}
    >
      <PriceField
        item={item}
        entry={entry}
        stale={stale}
        side="sale"
        onSave={onSave}
        notify={notify}
        showLabel={showLabels}
      />
      <PriceField
        item={item}
        entry={buyEntry}
        stale={buyStale}
        side="buy"
        onSave={onSave}
        notify={notify}
        showLabel={showLabels}
      />
    </div>
  )
}

function ItemRow({
  item,
  entry,
  buyEntry,
  stale,
  buyStale,
  active,
  onOpen,
  onToggle,
  onSave,
  notify,
}: {
  item: MarketItem
  entry: PriceEntry | null
  buyEntry: PriceEntry | null
  stale: ReturnType<typeof staleOf>
  buyStale: ReturnType<typeof staleOf>
  active: boolean
  onOpen: (item: MarketItem) => void
  onToggle: (item: MarketItem) => void
  onSave: (id: number, raw: string, side: PriceSide) => number | null
  notify: (text: string, kind?: 'сделано' | 'ошибка') => void
}) {
  const level = stale.level === 'none' ? 'none' : (stale.group as string)
  return (
    <div
      className={`mk-item-row${level === 'fresh' ? '' : ` mk-${level}`}`}
      role="button"
      tabIndex={0}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('input,button')) return
        onOpen(item)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen(item)
        }
      }}
    >
      <FavoriteButton item={item} active={active} onToggle={onToggle} />
      <div className="mk-item-main">
        <img
          className="mk-icon"
          src={iconUrl(item)}
          alt=""
          loading="lazy"
          width={30}
          height={30}
        />
        <div className="mk-item-copy">
          <div className="mk-item-name">
            {displayName(item)}
            {item.kind === 'rare' && <span className="mk-rare-mark">R</span>}
            <ItemGradeMark item={item} />
          </div>
          <div className="mk-item-meta">{meta(item)}</div>
        </div>
      </div>
      <PricePair
        item={item}
        entry={entry}
        buyEntry={buyEntry}
        stale={stale}
        buyStale={buyStale}
        onSave={onSave}
        notify={notify}
      />
    </div>
  )
}

function SetItemRow({
  item,
  entry,
  buyEntry,
  stale,
  buyStale,
  active,
  onOpen,
  onToggle,
  onSave,
  notify,
}: {
  item: MarketItem
  entry: PriceEntry | null
  buyEntry: PriceEntry | null
  stale: ReturnType<typeof staleOf>
  buyStale: ReturnType<typeof staleOf>
  active: boolean
  onOpen: (item: MarketItem) => void
  onToggle: (item: MarketItem) => void
  onSave: (id: number, raw: string, side: PriceSide) => number | null
  notify: (text: string, kind?: 'сделано' | 'ошибка') => void
}) {
  const unit = item.kind === 'part' && item.amount ? ` · ${item.amount} шт.` : ''
  return (
    <div
      className="mk-set-item"
      role="button"
      tabIndex={0}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('input,button')) return
        onOpen(item)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen(item)
        }
      }}
    >
      <FavoriteButton item={item} active={active} onToggle={onToggle} />
      <div className="mk-si-main">
        <img
          className="mk-icon"
          src={iconUrl(item)}
          alt=""
          loading="lazy"
          width={26}
          height={26}
        />
        <div className="mk-item-copy">
          <div className="mk-si-name" title={displayName(item)}>
            {displayName(item)}
            {item.kind === 'rare' && <span className="mk-rare-mark">R</span>}
          </div>
          <div className="mk-si-meta">{setItemMeta(item) + unit}</div>
        </div>
      </div>
      <div className="mk-si-price">
        <PricePair
          item={item}
          entry={entry}
          buyEntry={buyEntry}
          stale={stale}
          buyStale={buyStale}
          onSave={onSave}
          notify={notify}
        />
      </div>
    </div>
  )
}

function Tile({
  item,
  entry,
  buyEntry,
  stale,
  buyStale,
  active,
  onOpen,
  onToggle,
  onSave,
  notify,
}: {
  item: MarketItem
  entry: PriceEntry | null
  buyEntry: PriceEntry | null
  stale: ReturnType<typeof staleOf>
  buyStale: ReturnType<typeof staleOf>
  active: boolean
  onOpen: (item: MarketItem) => void
  onToggle: (item: MarketItem) => void
  onSave: (id: number, raw: string, side: PriceSide) => number | null
  notify: (text: string, kind?: 'сделано' | 'ошибка') => void
}) {
  return (
    <div
      className="mk-tile"
      role="button"
      tabIndex={0}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('input,button')) return
        onOpen(item)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen(item)
        }
      }}
    >
      <FavoriteButton item={item} active={active} onToggle={onToggle} />
      <img
        className="mk-icon"
        src={iconUrl(item)}
        alt=""
        loading="lazy"
        width={26}
        height={26}
      />
      <div className="mk-tile-main">
        <div className="mk-tile-name" title={displayName(item)}>
          {displayName(item)}
          {item.kind === 'rare' && <span className="mk-rare-mark">R</span>}
          {(() => {
            const mark = variantMark(item)
            return mark ? (
              <span className={`mk-variant-mark ${mark.className}`}>{mark.text}</span>
            ) : null
          })()}
        </div>
        <div className="mk-tile-meta">{tileMeta(item)}</div>
      </div>
      <div className="mk-tile-price">
        <PricePair
          item={item}
          entry={entry}
          buyEntry={buyEntry}
          stale={stale}
          buyStale={buyStale}
          onSave={onSave}
          notify={notify}
        />
      </div>
    </div>
  )
}

/** Плитка с общими пропсами: одна и та же для базы и её вариантов. */
function MarketTile({ item, tileProps }: { item: MarketItem; tileProps: MarketTileProps }) {
  return (
    <Tile
      item={item}
      entry={tileProps.entryOf(item.id, 'sale')}
      buyEntry={tileProps.entryOf(item.id, 'buy')}
      stale={tileProps.staleFor(item.id, 'sale')}
      buyStale={tileProps.staleFor(item.id, 'buy')}
      active={tileProps.favorites.has(item.id)}
      onOpen={tileProps.onOpen}
      onToggle={tileProps.onToggle}
      onSave={tileProps.onSave}
      notify={tileProps.notify}
    />
  )
}

/**
 * Плитка оружия с раскрывающимися вариантами.
 *
 * Сверху — базовая вещь и её цены. Кнопка «Варианты» показывает остальные
 * mk-tile: рарные, Unidentified и SA. Всё это живёт в разделе «Оружие»,
 * а не отдельными строками.
 */
function WeaponGroupTile({
  group,
  variants,
  expanded,
  tileProps,
  onToggleExpand,
}: {
  group: WeaponGroup
  variants: MarketItem[]
  expanded: boolean
  tileProps: MarketTileProps
  onToggleExpand: () => void
}) {
  // Счётчики считаем по видимым вариантам: на вкладках «Рарное» и «SA»
  // часть из них скрыта фильтром, и цифры должны совпадать с раскрытием.
  const saCount = variants.filter((item) => item.kind === 'sa').length
  const unidCount = variants.filter(
    (item) => item.source === 'unidentified',
  ).length
  const rareItems = variants.filter((item) => item.kind === 'rare').length
  const open = expanded && variants.length > 0

  return (
    <div className={`mk-weapon-group${open ? ' mk-open' : ''}`}>
      <MarketTile item={group.primary} tileProps={tileProps} />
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
            {rareItems > 0 && (
              <span className="mk-weapon-badge mk-badge-rare">R {rareItems}</span>
            )}
            {saCount > 0 && (
              <span className="mk-weapon-badge mk-badge-sa">SA {saCount}</span>
            )}
            {unidCount > 0 && (
              <span className="mk-weapon-badge mk-badge-unid">U {unidCount}</span>
            )}
          </span>
          <span className="mk-weapon-chevron" aria-hidden="true">
            ▾
          </span>
        </button>
      )}
      {open && (
        <div className="mk-weapon-variants">
          <div
            className={`mk-tile-grid${
              variants.length === 1 ? ' mk-one' : variants.length === 2 ? ' mk-two' : ''
            }`}
          >
            {variants.map((item) => (
              <MarketTile key={item.id} item={item} tileProps={tileProps} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function SetCard({
  card,
  single,
  favorites,
  rareMode,
  entryOf,
  staleFor,
  onOpenSet,
  ...rowProps
}: {
  card: SetCardModel
  single: boolean
  favorites: Set<number>
  rareMode: boolean
  entryOf: (id: number, side: PriceSide) => PriceEntry | null
  staleFor: (id: number, side: PriceSide) => MarketStale
  onOpenSet: (set: MarketSet) => void
} & Omit<
  Parameters<typeof SetItemRow>[0],
  'item' | 'entry' | 'buyEntry' | 'stale' | 'buyStale' | 'active'
>) {
  const { set, items } = card
  const grade = setGrade(set)
  const isEpicItemCard = set.id.startsWith('epic-item-')
  const shown = sortSetItems(items)
  const totals = (set.totals || []).filter(Boolean)
  const bonuses = (set.bonuses || []).filter(Boolean)
  const shield = (set.shieldBonuses || []).filter(Boolean)
  // Щит — такая же часть бонусов сета, как и редкие бонусы: отдельного блока нет.
  const bonusLines = bonuses.concat(shield.map((line) => `Щит: ${line}`))
  // У комплектов бижутерии нет общих бонусов, поэтому показываем сумму защиты
  // и MP в том же зелёном блоке, что и бонусы брони. У эпического предмета
  // бонусы свои, а защита и MP всё равно должны быть видны рядом с ними.
  if (!bonusLines.length && set.group === 'Бижутерия') bonusLines.push(...totals)
  else if (isEpicItemCard) bonusLines.push(...totals)
  const rareGroups = rareMode
    ? (set.rareBonuses || [])
        .map((group) => ({ ...group, bonuses: (group.bonuses || []).filter(Boolean) }))
        .filter((group) => group.bonuses.length > 0)
    : []
  const footTotals = set.group === 'Броня' ? totals : []

  return (
    <article className={`mk-set-card${single ? ' mk-single' : ''}${set.isEpic ? ' mk-epic' : ''}`}>
      <header className="mk-set-head">
        <div className="mk-set-title-row">
          <h3>
            <button
              className="mk-set-link"
              type="button"
              title={
                isEpicItemCard
                  ? `Открыть страницу предмета ${set.name}`
                  : `Открыть страницу сета ${setDisplayName(set)}`
              }
              onClick={() => (isEpicItemCard ? rowProps.onOpen(items[0]) : onOpenSet(set))}
            >
              {setDisplayName(set)}
            </button>
          </h3>
          <span className={`mk-grade-badge mk-g-${gradeClass(grade)}`}>{grade}</span>
        </div>
        <div className="mk-set-sub">{set.group}</div>
      </header>
      {bonusLines.length > 0 && (
        <ul className="mk-set-bonuses">
          {bonusLines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {rareGroups.length > 0 && (
        <div className="mk-set-rare">
          <div className="mk-set-rare-title">Бонусы редких частей</div>
          {rareGroups.map((group) => (
            <div className="mk-set-rare-group" key={group.label}>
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
      <div className="mk-set-items">
        {shown.map((item) => (
          <SetItemRow
            key={item.id}
            item={item}
            entry={entryOf(item.id, 'sale')}
            buyEntry={entryOf(item.id, 'buy')}
            stale={staleFor(item.id, 'sale')}
            buyStale={staleFor(item.id, 'buy')}
            active={favorites.has(item.id)}
            {...rowProps}
          />
        ))}
      </div>
      <footer className="mk-set-foot">
        {footTotals.length > 0 && (
          <ul className="mk-set-totals">
            {footTotals.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
      </footer>
    </article>
  )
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

function PriceChart({ entries }: { entries: PriceEntry[] }) {
  const view = entries.slice(-10)
  if (view.length < 2) {
    return (
      <div className="mk-chart-empty">
        <b>Недостаточно данных для графика</b>
        <span>Сохраните новую цену — и здесь появится динамика.</span>
      </div>
    )
  }

  const W = 720
  const H = 184
  const L = 92
  const R = 18
  const T = 14
  const B = 30
  const prices = view.map((entry) => entry.price)
  let min = Math.min(...prices)
  let max = Math.max(...prices)
  if (min === max) {
    min = Math.max(0, min * 0.9)
    max = max * 1.1 || 1
  }
  const pad = (max - min) * 0.12
  min = Math.max(0, min - pad)
  max += pad
  const x = (index: number) => L + (index / (view.length - 1)) * (W - L - R)
  const y = (price: number) => T + (1 - (price - min) / (max - min)) * (H - T - B)
  const points = view.map((entry, index) => [x(index), y(entry.price)] as const)
  const line = points
    .map(([px, py], index) => `${index ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`)
    .join(' ')
  const area = `${line} L${x(view.length - 1).toFixed(1)} ${H - B} L${L} ${H - B} Z`

  const grid = Array.from({ length: 5 }, (_, i) => {
    const py = T + (i / 4) * (H - T - B)
    const value = max - (i / 4) * (max - min)
    return (
      <Fragment key={i}>
        <line className="mk-chart-grid" x1={L} y1={py.toFixed(1)} x2={W - R} y2={py.toFixed(1)} />
        <text
          className="mk-chart-axis"
          x={L - 7}
          y={(py + 3).toFixed(1)}
          textAnchor="end"
        >
          {formatPrice(value)}
        </text>
      </Fragment>
    )
  })

  const labelIndexes = [...new Set([0, Math.floor((view.length - 1) / 2), view.length - 1])]
  const labels = labelIndexes.map((index) => {
    const anchor = index === 0 ? 'start' : index === view.length - 1 ? 'end' : 'middle'
    return (
      <text
        key={index}
        className="mk-chart-axis"
        x={x(index).toFixed(1)}
        y={H - 9}
        textAnchor={anchor}
      >
        {formatDate(view[index].at)}
      </text>
    )
  })

  const dots = view.map((entry, index) => (
    <circle
      key={entry.id}
      className={`mk-chart-dot${index === view.length - 1 ? ' mk-last' : ''}`}
      cx={x(index).toFixed(1)}
      cy={y(entry.price).toFixed(1)}
      r={index === view.length - 1 ? 4 : 2.7}
    >
      <title>{`${formatDateTime(entry.at)}: ${formatPrice(entry.price)} Adena`}</title>
    </circle>
  ))

  const first = view[0]
  const last = view[view.length - 1]
  const change = first.price ? ((last.price - first.price) / first.price) * 100 : 0
  const changeCls = change > 0.5 ? 'mk-up' : change < -0.5 ? 'mk-down' : ''

  return (
    <>
      <svg
        className="mk-price-chart"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="Динамика цены"
      >
        <defs>
          <linearGradient id="market-chart-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity=".22" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {grid}
        <path className="mk-chart-area" d={area} fill="url(#market-chart-grad)" />
        <path className="mk-chart-line" d={line} />
        {dots}
        {labels}
      </svg>
      <div className="mk-chart-legend">
        <span>
          Период: <b>{formatDate(first.at)} — {formatDate(last.at)}</b>
        </span>
        <span>
          Изменение:{' '}
          <b className={changeCls}>
            {change > 0 ? '+' : ''}
            {change.toFixed(1).replace('.', ',')}%
          </b>
        </span>
        <span>
          Точек: <b>{view.length}</b>
        </span>
      </div>
    </>
  )
}

/**
 * Рецепт предмета: ингредиенты, результат и параметры крафта.
 *
 * У части вещей есть два рецепта — 100% и 70%, — поэтому блок рисует каждый
 * вариант отдельно и подписывает шанс. Количество результата вики показывает
 * в скобках; если его нет, считаем, что крафтится одна штука.
 */
function RecipeBlock({ recipes }: { recipes: MarketRecipe[] }) {
  return (
    <section className="mk-recipe-box">
      <header className="mk-panel-head">
        <b>Рецепт</b>
        <span>
          {recipes.length > 1
            ? `${recipes.length} ${plural(recipes.length, 'вариант', 'варианта', 'вариантов')}`
            : 'крафт'}
        </span>
      </header>
      {recipes.map((recipe, index) => (
        <div className="mk-recipe" key={index}>
          <div className="mk-recipe-meta">
            <span className="mk-recipe-chance">
              {recipe.successRate != null ? `${formatPrice(recipe.successRate)}%` : 'Рецепт'}
            </span>
            <span>Уровень {recipe.level ?? '—'}</span>
            <span>MP {recipe.mp ?? '—'}</span>
          </div>
          <div className="mk-recipe-flow">
            <div className="mk-recipe-ingredients">
              {recipe.ingredients.map((link, i) => (
                <span
                  className="mk-recipe-item"
                  key={`${link.id ?? link.name}-${i}`}
                  title={`${link.name}${link.id ? ` · #${link.id}` : ''}`}
                >
                  {link.icon && (
                    <img src={assetUrl(link.icon)} alt="" width={22} height={22} loading="lazy" />
                  )}
                  <span className="mk-recipe-name">{link.name}</span>
                  {link.amount != null && <b>×{formatPrice(link.amount)}</b>}
                </span>
              ))}
            </div>
            <span className="mk-recipe-arrow" aria-hidden="true">
              →
            </span>
            {recipe.result && (
              <span
                className="mk-recipe-item result"
                title={`${recipe.result.name}${recipe.result.id ? ` · #${recipe.result.id}` : ''}`}
              >
                {recipe.result.icon && (
                  <img
                    src={assetUrl(recipe.result.icon)}
                    alt=""
                    width={22}
                    height={22}
                    loading="lazy"
                  />
                )}
                <span className="mk-recipe-name">{recipe.result.name}</span>
                <b>×{formatPrice(recipe.result.amount ?? 1)}</b>
              </span>
            )}
          </div>
        </div>
      ))}
    </section>
  )
}

/**
 * Оружейные бонусы: SA, варианты с уже вставленным кристаллом, заточка +4
 * и ссылка на базовый предмет. Рарные эффекты рисуются отдельным блоком выше.
 */
function WeaponBonuses({
  item,
  itemsById,
  onOpenItem,
}: {
  item: MarketItem
  itemsById: Map<number, MarketItem>
  onOpenItem: (item: MarketItem) => void
}) {
  if (item.group !== 'Оружие') return null

  const parent =
    item.saParent != null ? itemsById.get(Number(item.saParent)) ?? null : null
  const base =
    item.kind === 'rare' && item.targetId != null
      ? itemsById.get(Number(item.targetId)) ?? null
      : null
  const crystals = new Map<string, MarketItem>()
  for (const crystal of item.soulCrystals ?? []) {
    const variant = itemsById.get(Number(crystal.id))
    if (!variant) continue
    const key = String(crystal.additional || crystal.name || variant.name).trim().toLowerCase()
    if (key) crystals.set(key, variant)
  }

  const rows: {
    key: string
    name: string
    description: string
    variant: MarketItem | null
  }[] = []
  const seen = new Set<string>()
  for (const effect of item.saEffects ?? []) {
    const name = String(effect.name || '').trim()
    if (!name || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    rows.push({
      key: `sa-${name}`,
      name,
      description: String(effect.description || ''),
      variant: crystals.get(name.toLowerCase()) ?? null,
    })
  }
  for (const [key, variant] of crystals) {
    if (seen.has(key)) continue
    seen.add(key)
    rows.push({
      key: `crystal-${variant.id}`,
      name: variant.name,
      description: '',
      variant,
    })
  }

  const enchant = item.enchantBonuses ?? []
  const stats: [string, string][] = []
  if (item.atkPhys != null) stats.push(['Физ. Атк.', String(item.atkPhys)])
  if (item.atkMag != null) stats.push(['Маг. Атк.', String(item.atkMag)])
  if (item.weaponClass) stats.push(['Класс', item.weaponClass])
  if (item.weaponType) stats.push(['Тип', item.weaponType])
  if (item.twoHanded) stats.push(['Хват', 'двуручное'])
  else if (item.dual) stats.push(['Хват', 'парное'])

  const hasContent =
    item.kind === 'sa' ||
    rows.length > 0 ||
    enchant.length > 0 ||
    Boolean(item.saCommon?.description) ||
    stats.length > 0
  if (!hasContent) return null

  return (
    <section className="mk-weapon-box">
      <header className="mk-panel-head">
        <b>Оружие и SA</b>
        <span>{item.weaponClass || item.typeText || 'Weapon'}</span>
      </header>
      {stats.length > 0 && (
        <div className="mk-weapon-stats">
          {stats.map(([label, value]) => (
            <span key={label}>
              <small>{label}</small>
              <b>{value}</b>
            </span>
          ))}
        </div>
      )}
      {item.kind === 'sa' && item.saEffect && (
        <div className="mk-sa-current">
          <div className="mk-sa-current-head">
            <b>{item.saEffect.name || 'SA'}</b>
            {(parent || base) && (
              <button
                className="mk-link-btn"
                type="button"
                onClick={() => onOpenItem((parent ?? base) as MarketItem)}
              >
                ← {displayName((parent ?? base) as MarketItem)}
              </button>
            )}
          </div>
          {item.saEffect.description && (
            <p className="mk-sa-current-desc">{item.saEffect.description}</p>
          )}
          {(item.saRequires ?? []).length > 0 && (
            <div className="mk-sa-requirements">
              <span>Вставка:</span>
              {(item.saRequires ?? []).map((row, index) => (
                <b key={`${row.id ?? row.name}-${index}`}>
                  {row.name}
                  {row.amount != null ? ` ×${formatPrice(row.amount)}` : ''}
                </b>
              ))}
            </div>
          )}
        </div>
      )}
      {rows.length > 0 && (
        <div className="mk-sa-block">
          <div className="mk-sa-title">Эффекты Soul Crystal</div>
          {rows.map((row) => (
            <div className="mk-sa-row" key={row.key}>
              <b>{row.name}</b>
              {row.description && <span>{row.description}</span>}
              {row.variant && (
                <button
                  className="mk-link-btn"
                  type="button"
                  onClick={() => onOpenItem(row.variant as MarketItem)}
                >
                  Вариант →
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {item.saCommon?.description && (
        <div className="mk-sa-row mk-sa-common">
          <b>{item.saCommon.name || 'Общий SA'}</b>
          <span>{item.saCommon.description}</span>
        </div>
      )}
      {enchant.length > 0 && (
        <div className="mk-enchant-block">
          <div className="mk-sa-title">Заточка оружия</div>
          {enchant.map((row) => (
            <div className="mk-enchant-row" key={`${row.mod}-${row.description}`}>
              <span className="mk-enchant-mod">+{row.mod}</span>
              <span>{row.description}</span>
            </div>
          ))}
        </div>
      )}
      {item.kind === 'rare' && base && (
        <div className="mk-weapon-parent">
          <span>Базовый предмет:</span>
          <button className="mk-link-btn" type="button" onClick={() => onOpenItem(base)}>
            {displayName(base)}
          </button>
        </div>
      )}
    </section>
  )
}

/** Большое поле цены в карточке предмета. */
function DetailPriceEditor({
  item,
  side,
  entry,
  stale,
  onSavePrice,
  notify,
  autoFocus = false,
}: {
  item: MarketItem
  side: PriceSide
  entry: PriceEntry | null
  stale: ReturnType<typeof staleOf>
  onSavePrice: (id: number, raw: string, side: PriceSide) => number | null
  notify: (text: string, kind?: 'сделано' | 'ошибка') => void
  autoFocus?: boolean
}) {
  const meta = PRICE_SIDES.find((row) => row.key === side) ?? PRICE_SIDES[0]
  const groupInfo = FRESH_GROUPS.find((row) => row.key === stale.group)
  const [draft, setDraft] = useState(() => formatPriceField(entry?.price))
  const inputRef = useRef<HTMLInputElement>(null)
  const age =
    stale.level === 'none'
      ? 'Цена не указана'
      : stale.days != null && stale.days < 1
        ? 'Обновлено сегодня'
        : `${formatAge(stale.days)} без обновления`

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
    if (entry && entry.price === parsed) {
      notify(`${meta.label}: цена уже актуальна`)
      return
    }
    const saved = onSavePrice(item.id, String(parsed), side)
    if (saved != null) setDraft(formatPriceField(saved))
  }

  return (
    <div
      className={`mk-detail-price-box mk-fg-${stale.group}${
        side === 'buy' ? ' mk-detail-price-buy' : ''
      }`}
    >
      <div className="mk-detail-label">
        <span>{meta.label} · Adena</span>
        <span>{groupInfo?.label ?? 'Нет цены'}</span>
      </div>
      <div className="mk-detail-price-row">
        <span className="mk-coin" aria-hidden="true">
          A
        </span>
        <input
          ref={inputRef}
          className="mk-price-input"
          type="text"
          inputMode="decimal"
          placeholder="Укажите цену"
          aria-label={`Цена ${PRICE_SIDE_OF[side]} в Adena`}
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
          className="mk-btn mk-price-save"
          type="button"
          aria-label={`Сохранить цену ${PRICE_SIDE_OF[side]}`}
          title={`Сохранить цену ${PRICE_SIDE_OF[side]}`}
          onClick={save}
        >
          ✓
        </button>
      </div>
      <div className="mk-detail-stale">
        <span>{age}</span>
        <small>
          {entry
            ? `Последнее: ${formatDateTime(entry.at)}`
            : 'Добавьте цену, чтобы отслеживать устаревание'}
        </small>
      </div>
      <div className="mk-fresh-scale" aria-label={`Шкала свежести: ${PRICE_SIDE_OF[side]}`}>
        {FRESH_GROUPS.map((row) => (
          <span
            key={row.key}
            className={`mk-fresh-seg mk-fg-${row.key}${
              stale.group === row.key ? ' mk-active' : ''
            }`}
            title={row.short}
          >
            <span>{row.label}</span>
          </span>
        ))}
      </div>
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
  onSavePrice,
  onDeleteEntry,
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
  onSavePrice: (id: number, raw: string, side: PriceSide) => number | null
  onDeleteEntry: (id: number, entryId: string) => void
  notify: (text: string, kind?: 'сделано' | 'ошибка') => void
}) {
  const entries = historyOf(item.id)
  const buyEntries = buyHistoryOf(item.id)
  const stale = staleOf(item.id, historyOf, now)
  const buyStale = staleOf(item.id, buyHistoryOf, now)
  const [historySide, setHistorySide] = useState<PriceSide>('sale')
  const historyEntries = historySide === 'buy' ? buyEntries : entries
  const recipes = [item.recipe, ...(item.recipeVariants ?? [])].filter(
    (recipe): recipe is MarketRecipe => Boolean(recipe),
  )
  const rareEffects = (() => {
    const list = item.rareEffect ? [item.rareEffect] : [...(item.rareEffects ?? [])]
    const seen = new Set<string>()
    return list.filter((effect) => {
      const key = `${effect.name ?? ''}|${effect.description ?? ''}`
      if (!effect.description || seen.has(key)) return false
      seen.add(key)
      return true
    })
  })()
  const rareVariants = useMemo(() => {
    if (item.group !== 'Оружие' || item.kind !== 'base') return []
    return [...itemsById.values()]
      .filter((row) => row.kind === 'rare' && row.targetId === item.id)
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
  }, [item.group, item.id, item.kind, itemsById])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const badges: string[] = [itemGrade(item)]
  if (item.kind === 'rare') badges.push('Rare')
  if (item.kind === 'sa') badges.push('SA')
  if (item.kind === 'recipe' || item.kind === 'recipe-other') badges.push('Рецепт')
  if (item.kind === 'part') badges.push('Кусок')
  if (item.isEpic) badges.push('Epic')
  const typeValue = item.set || item.typeText || item.type || '—'
  const facts: [string, string][] = [
    ['Категория', item.group || '—'],
    ['Грейд', itemGrade(item)],
    [item.set ? 'Сет' : 'Тип', typeValue],
    ['ID', `#${item.id}`],
    ['Источник', sourceLabel(item)],
    ['Слот', SLOT_LABEL[item.slot ?? ''] || '—'],
  ]
  if (item.atkPhys != null || item.atkMag != null) {
    facts.push(['Атака', `${item.atkPhys ?? '—'} / ${item.atkMag ?? '—'}`])
  }
  if (item.physDef != null) facts.push(['Физ. Защ.', String(item.physDef)])
  if (item.mDef != null) facts.push(['Маг. Защ.', String(item.mDef)])
  if (item.mpIncrease != null) facts.push(['Бонус MP', `+${item.mpIncrease}`])
  if (item.armorType && ARMOR_TYPE_LABEL[item.armorType]) {
    facts.push(['Тип брони', ARMOR_TYPE_LABEL[item.armorType]])
  }
  if (item.kind === 'sa' && item.saEffect?.name) {
    facts.push(['SA', item.saEffect.name])
  }

  return (
    <div
      className="mk-modal"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className="mk-detail-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="market-detail-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mk-detail-head">
          <img
            className="mk-detail-icon"
            src={iconUrl(item)}
            alt=""
            width={62}
            height={62}
          />
          <div className="mk-detail-title">
            <div className="mk-detail-crumb">
              <span>Рынок</span>
              <i>/</i>
              <span>{item.group}</span>
              <i>/</i>
              <span>#{item.id}</span>
            </div>
            <h2 id="market-detail-title">{displayName(item)}</h2>
            <p className="mk-detail-meta-line">{detailMeta(item)}</p>
            <div className="mk-detail-badges">
              {badges.map((badge) => (
                <span
                  key={badge}
                  className={`mk-detail-badge${
                    badge === itemGrade(item) ? ` mk-grade mk-g-${gradeClass(itemGrade(item))}` : ''
                  }${badge === 'Rare' ? ' mk-rare' : ''}${
                    badge === item.set ? ' mk-set' : ''
                  }${badge === 'Epic' ? ' mk-epic' : ''}`}
                >
                  {badge}
                </span>
              ))}
            </div>
          </div>
          <div className="mk-detail-actions">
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

        <div className="mk-detail-body">
          <div className="mk-detail-prices">
            <DetailPriceEditor
              item={item}
              side="sale"
              entry={entries.length ? entries[entries.length - 1] : null}
              stale={stale}
              onSavePrice={onSavePrice}
              notify={notify}
              autoFocus
            />
            <DetailPriceEditor
              item={item}
              side="buy"
              entry={buyEntries.length ? buyEntries[buyEntries.length - 1] : null}
              stale={buyStale}
              onSavePrice={onSavePrice}
              notify={notify}
            />
          </div>

          {rareEffects.length > 0 && (
            <section className="mk-rare-box">
              <header className="mk-panel-head">
                <b>{item.kind === 'rare' ? 'Редкий бонус' : 'Редкие варианты'}</b>
                <span>
                  {rareEffects.length}{' '}
                  {plural(rareEffects.length, 'эффект', 'эффекта', 'эффектов')}
                </span>
              </header>
              <div className="mk-rare-list">
                {rareEffects.map((effect, index) => (
                  <div className="mk-rare-row" key={`${effect.name ?? 'rare'}-${index}`}>
                    {effect.name && <b>{effect.name}</b>}
                    <span>{effect.description}</span>
                  </div>
                ))}
              </div>
              {rareVariants.length > 0 && (
                <div className="mk-variant-links">
                  <span>Готовые варианты:</span>
                  {rareVariants.map((row) => (
                    <button
                      className="mk-link-btn"
                      type="button"
                      key={row.id}
                      onClick={() => onOpenItem(row)}
                    >
                      {displayName(row)}
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          <WeaponBonuses item={item} itemsById={itemsById} onOpenItem={onOpenItem} />

          {(item.epicBonuses?.length ?? 0) > 0 && (
            <section className="mk-set-bonus-box">
              <header className="mk-panel-head">
                <b>Бонусы предмета</b>
                <span>Epic</span>
              </header>
              <ul className="mk-set-bonus-list">
                {item.epicBonuses?.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </section>
          )}

          {sets.length > 0 && (
            <section className="mk-set-bonus-box">
              <header className="mk-panel-head">
                <b>Бонусы сета</b>
                <span>{item.set}</span>
              </header>
              {sets.map((set) => {
                const rareGroups =
                  item.kind === 'rare'
                    ? (set.rareBonuses || [])
                        .map((group) => ({
                          ...group,
                          bonuses: (group.bonuses || []).filter(Boolean),
                        }))
                        .filter((group) => group.bonuses.length > 0)
                    : []
                const totals = (set.totals || []).filter(Boolean)
                const shield = (set.shieldBonuses || []).filter(Boolean)
                const bonusLines = (set.bonuses || [])
                  .filter(Boolean)
                  .concat(shield.map((line) => `Щит: ${line}`))
                // У бижутерии нет общих бонусов, поэтому её суммарная защита
                // показывается в том же списке, что и бонусы комплекта брони.
                const inlineTotals = !bonusLines.length && set.group === 'Бижутерия'
                const lines = inlineTotals ? totals : bonusLines
                return (
                  <div className="mk-set-bonus-variant" key={set.id}>
                    <div className="mk-set-bonus-name">{setDisplayName(set)}</div>
                    {lines.length > 0 && (
                      <ul className="mk-set-bonus-list">
                        {lines.map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                    )}
                    {!inlineTotals && totals.length > 0 && (
                      <div className="mk-set-bonus-totals">
                        <b>Итого</b>
                        <span>{totals.join(' · ')}</span>
                      </div>
                    )}
                    {rareGroups.length > 0 && (
                      <div className="mk-set-bonus-rare">
                        <div className="mk-set-rare-title">Бонусы редких частей</div>
                        {rareGroups.map((group) => (
                          <div className="mk-set-rare-group" key={group.label}>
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
            </section>
          )}

          {recipes.length > 0 && <RecipeBlock recipes={recipes} />}

          <section className="mk-chart-box">
            <header className="mk-panel-head">
              <b>Динамика цены</b>
              <div className="mk-price-side-switch" role="group" aria-label="Сторона цены">
                {PRICE_SIDES.map((row) => (
                  <button
                    key={row.key}
                    type="button"
                    className={historySide === row.key ? 'mk-active' : ''}
                    aria-pressed={historySide === row.key}
                    onClick={() => setHistorySide(row.key)}
                  >
                    {row.label}
                  </button>
                ))}
              </div>
              <span>
                {historyEntries.length}{' '}
                {plural(historyEntries.length, 'запись', 'записи', 'записей')}
              </span>
            </header>
            <div id="market-modal-chart">
              <PriceChart entries={historyEntries} />
            </div>
          </section>

          <section className="mk-history-box">
            <header className="mk-panel-head">
              <b>История обновлений</b>
              <span>
                {historyEntries.length}{' '}
                {plural(historyEntries.length, 'запись', 'записи', 'записей')}
              </span>
            </header>
            <div id="market-history-list">
              {historyEntries.length === 0 ? (
                <div className="mk-h-empty">Записей пока нет. Введите цену выше.</div>
              ) : (
                historyEntries
                  .slice()
                  .reverse()
                  .map((entry, index, reversed) => {
                    const older = reversed[index + 1]
                    let delta = <span className="mk-h-delta">—</span>
                    if (older && older.price) {
                      const pct = ((entry.price - older.price) / older.price) * 100
                      const cls = pct > 0.5 ? 'mk-up' : pct < -0.5 ? 'mk-down' : ''
                      delta = (
                        <span className={`mk-h-delta ${cls}`}>
                          {pct > 0 ? '+' : ''}
                          {pct.toFixed(1).replace('.', ',')}%
                        </span>
                      )
                    }
                    return (
                      <div className="mk-h-row" key={entry.id}>
                        <span className="mk-h-date">
                          {formatDateTime(entry.at)}
                          {index === 0 && <em>текущая</em>}
                        </span>
                        <span className="mk-h-price">
                          {formatPrice(entry.price)} <small>A</small>
                        </span>
                        {delta}
                        <button
                          className="mk-h-del"
                          type="button"
                          title="Удалить запись"
                          aria-label="Удалить запись"
                          onClick={() => onDeleteEntry(item.id, entry.id)}
                        >
                          ×
                        </button>
                      </div>
                    )
                  })
              )}
            </div>
          </section>

          {related.length > 0 && (
            <section className="mk-set-mini">
              <div className="mk-panel-head">
                <b>В сете «{item.set}»</b>
                <span>{formatPrice(related.length)}</span>
              </div>
              <div className="mk-set-mini-list">
                {related.map((row) => {
                  const entry = priceOf(row.id)
                  const rowStale = staleOf(row.id, historyOf, now)
                  return (
                    <button
                      className="mk-set-mini-row"
                      type="button"
                      key={row.id}
                      onClick={() => onOpenItem(row)}
                    >
                      <img src={iconUrl(row)} alt="" loading="lazy" width={26} height={26} />
                      <span className="mk-set-mini-name">
                        <b>{displayName(row)}</b>
                        <small>{setItemMeta(row) || itemGrade(row)}</small>
                      </span>
                      <span className="mk-set-mini-price">
                        <b>{entry ? formatPrice(entry.price) : '—'}</b>
                        <small className={`mk-age-${rowStale.group}`}>
                          {ageText(entry, rowStale)}
                        </small>
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>
          )}

          <div className="mk-detail-facts">
            {facts.map(([label, value]) => (
              <div key={label}>
                <small>{label}</small>
                <b title={value}>{value}</b>
              </div>
            ))}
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
  const [filters, setFilters] = useState<Filters>(INITIAL_FILTERS)
  const [now, setNow] = useState(() => Date.now())
  const [toast, setToast] = useState<{ text: string; kind: 'сделано' | 'ошибка' } | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [openTop, setOpenTop] = useState<string | null>(null)
  const [openGroup, setOpenGroup] = useState<string | null>(null)
  const [weaponExpanded, setWeaponExpanded] = useState<Record<string, boolean>>({})
  const toastTimer = useRef<number | undefined>(undefined)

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

  const byId = useMemo(() => new Map(data.items.map((item) => [item.id, item])), [data.items])
  // Варианты с уже вставленным SA не засоряют общий список и таблицу «Все
  // предметы»: в разделе «Оружие» они раскрываются внутри группы базовой вещи.
  const listItems = useMemo(
    () => data.items.filter((item) => item.kind !== 'sa'),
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

  // Броня делится на магические, лёгкие и тяжёлые варианты одного сета.
  // Общие предметы (шлем) входят сразу во все три, остальные — только в свой.
  // Рецепты и куски теперь лежат в «Крафте», но по имени сета остаются в карточке.
  const matchesSet = useCallback((item: MarketItem, set: MarketSet): boolean => {
    // «Undefined» — не сет, а пустое значение из источника.
    if (/^undefined$/i.test(String(item.set ?? ''))) return false
    if (/^undefined$/i.test(String(set.name ?? ''))) return false
    // Запечатанная вещь — исходник для распечатанной, а не отдельная часть
    // сета. В карточке она дублировала бы готовый предмет, поэтому такие
    // вещи показываем внизу, в «Без сета».
    if (item.top === 'equipment' && /^Sealed\s+/i.test(item.name)) return false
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
  }, [])

  const itemsOfSet = useCallback(
    (set: MarketSet): MarketItem[] => data.items.filter((item) => matchesSet(item, set)),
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
      return !variants.some((set) => matchesSet(item, set))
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
    if (info.grade) {
      return listItems.filter(
        (item) =>
          item.top === 'equipment' &&
          itemGrade(item) === info.grade &&
          (!info.group || item.group === info.group),
      )
    }
    if (info.top && !info.group && !info.sub) {
      return listItems.filter((item) => item.top === info.top)
    }
    if (info.sub) {
      return listItems.filter(
        (item) => item.top === info.top && item.group === info.group && item.sub === info.sub,
      )
    }
    if (info.group) {
      return listItems.filter((item) => item.top === info.top && item.group === info.group)
    }
    return listItems
  }, [categoryInfo, data.items, itemsOfSet, listItems, store.favorites])

  /*
   * Вкладка SA — плоский список, как «Рецепты» и «Куски». Варианты не
   * прячем внутрь базовой вещи: игроку нужен список всех SA-карточек,
   * которые можно открыть и оценить по отдельности.
   */
  const saWeaponRows = useMemo(() => {
    if (
      categoryInfo.top !== 'equipment' ||
      categoryInfo.group !== 'Оружие' ||
      categoryInfo.set ||
      filters.kind !== 'sa'
    ) {
      return null
    }
    return data.items.filter(
      (item) =>
        item.top === 'equipment' &&
        item.group === 'Оружие' &&
        item.kind === 'sa' &&
        (!categoryInfo.grade || itemGrade(item) === categoryInfo.grade),
    )
  }, [
    categoryInfo.grade,
    categoryInfo.group,
    categoryInfo.set,
    categoryInfo.top,
    data.items,
    filters.kind,
  ])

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
      return out
    },
    [byId, categoryInfo.favorites, categoryInfo.top, filters, isLoose, now, store.historyOf],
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
      let list = group.variants.filter(freshOk)
      if (filters.kind === 'rare') {
        list = list.filter((item) => isRareWeapon(item, byId))
      } else if (filters.kind === 'sa') {
        list = list.filter((item) => item.kind === 'sa')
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
      const primaryMatches = matchesQuery(group.primary) && freshOk(group.primary)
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
      filters.kind === 'rare'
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
    now,
    store.favorites,
    store.historyOf,
    weaponGroupsAll,
  ])

  const display = (() => {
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

    if (saWeaponRows) {
      const rows = pinFavorites(
        sortRows(filterRows(saWeaponRows), filters.sort, store.historyOf, now),
      )
      return {
        mode: 'tiles' as const,
        rows,
        visible: rows.slice(0, filters.limit),
        label: `${
          categoryInfo.grade ? `${gradeLabel(categoryInfo.grade)} · ` : ''
        }Оружие · SA`,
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

    if (
      categoryInfo.top === 'equipment' &&
      (categoryInfo.set ||
        categoryInfo.group === 'Броня' ||
        categoryInfo.group === 'Бижутерия')
    ) {
      const allSets = categoryInfo.set
        ? [categoryInfo.set]
        : setsOfGroup(data.sets, categoryInfo.group || '').filter(
            (set) => !categoryInfo.grade || setGrade(set) === categoryInfo.grade,
          )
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
          sortRows(filterRows(itemsOfSet(set)), filters.sort, store.historyOf, now),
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
                    !allSets.some((set) => matchesSet(item, set)),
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
      // Запечатанные вещи — в самом низу «Без сета», после обычных предметов.
      const loose = categoryInfo.set
        ? []
        : looseRows
            .filter((item) => !isSealedEquipment(item))
            .concat(looseRows.filter((item) => isSealedEquipment(item)))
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
  })()

  const filteredCount =
    display.mode === 'sets' || display.mode === 'weapons'
      ? display.totalItems
      : display.rows.length

  // На странице оружия «свежесть» считаем по группам: «Все» совпадает
  // с числом плиток, а устаревший SA-вариант не теряется за свежей базой.
  const freshRows = useMemo(
    () =>
      saWeaponRows
        ? filterRows(saWeaponRows, { ignoreFresh: true })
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
      saWeaponRows,
      weaponDisplay,
    ],
  )
  const freshCounts = useMemo(() => {
    if (saWeaponRows) return freshnessCounts(freshRows, store.historyOf, now)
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
  }, [freshRows, now, saWeaponRows, store.historyOf, weaponDisplay])
  const stats: MarketStats = listItems.length
    ? marketStats(listItems, store.historyOf, now)
    : EMPTY_STATS

  const favoriteCount = store.favorites.size

  const kindCounts: Record<string, number> = {
    base: 0,
    rare: 0,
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
        ? itemsOfSet(categoryInfo.set)
        : categoryRows.concat(
            equipmentCraftRows(categoryInfo.group ?? null, categoryInfo.grade),
          )
      for (const item of filterRows(kindRows, { ignoreKind: true })) {
        if (item.kind === 'recipe' || item.kind === 'recipe-other') kindCounts.recipe += 1
        else if (kindCounts[item.kind] != null) kindCounts[item.kind] += 1
      }
    }
  }

  const craftGroupCounts: Record<string, number> = {
    all: 0,
    weapon: 0,
    armor: 0,
    jewelry: 0,
    other: 0,
  }
  if (categoryInfo.top === 'craft' && !categoryInfo.favorites) {
    for (const item of filterRows(categoryRows, { ignoreCraftGroup: true })) {
      craftGroupCounts[craftGroupOf(item, byId)] += 1
      craftGroupCounts.all += 1
    }
  }

  // Без вкладок строка не рендерится: иначе над списком остаётся пустая
  // полоса высотой с переключатели.
  const showKindRow =
    !categoryInfo.favorites &&
    (categoryInfo.top === 'equipment' || categoryInfo.top === 'craft')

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

  // Вид выбранных предметов (Готовое / Рарное / Рецепты / Куски) не сбрасываем:
  // при переходе между грейдами и видами экипировки пользователь ожидает
  // остаться в той же вкладке.
  const chooseCategory = (value: string) =>
    setFilters((prev) => ({
      ...prev,
      category: value,
      // Вкладка SA есть только у оружия. При уходе в броню или в общий
      // список её нельзя оставлять: иначе фильтр покажет пустую страницу.
      kind:
        prev.kind === 'sa' && !value.includes('/Оружие') ? 'base' : prev.kind,
      grade: 'all',
      limit: PAGE,
      favoritesOnly: false,
    }))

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

  const openItem = (item: MarketItem) => setSelectedId(item.id)
  const selected = selectedId == null ? null : byId.get(selectedId) || null
  const selectedSets = useMemo(() => {
    if (!selected?.set) return []
    return data.sets.filter((set) => {
      if (set.name !== selected.set) return false
      if (set.group !== 'Броня' || !selected.setTypes.length) return true
      return set.types.some((type) => selected.setTypes.includes(type))
    })
  }, [data.sets, selected])
  const related = useMemo(() => {
    if (!selected?.set) return []
    const variants = selectedSets.length
      ? selectedSets
      : data.sets.filter((set) => set.name === selected.set)
    const ids = new Set<number>()
    for (const set of variants) {
      for (const row of itemsOfSet(set)) ids.add(row.id)
    }
    return listItems
      .filter((row) => ids.has(row.id) && row.id !== selected.id)
      .sort((a, b) => pieceRank(a) - pieceRank(b) || a.name.localeCompare(b.name, 'ru'))
      .slice(0, 12)
  }, [data.sets, itemsOfSet, listItems, selected, selectedSets])

  const removeEntry = (id: number, entryId: string) => {
    store.removeEntry(id, entryId)
    setNow(Date.now())
    notify('Запись истории удалена')
  }

  return (
    <section className="view market-view" aria-label="Рынок">
      <FreshDash stats={stats} active={filters.fresh} onPick={toggleFresh} />

      <section className="mk-filters" aria-label="Фильтры рынка">
        <div className="mk-filter-row">
          <div className="mk-search">
            <input
              className="mk-input"
              type="search"
              placeholder="Название, ID, сет или категория…"
              autoComplete="off"
              value={filters.query}
              onChange={(event) => setFilter({ query: event.target.value })}
            />
          </div>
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
          <label className="mk-switch">
            <input
              type="checkbox"
              checked={filters.setsOnly}
              onChange={(event) => setFilter({ setsOnly: event.target.checked })}
            />
            только сеты
          </label>
          <button
            className="mk-btn mk-tiny mk-ghost"
            type="button"
            onClick={resetFilters}
          >
            ↺ Сбросить
          </button>
          <div className="mk-filter-hint">
            Цены продажи и скупки редактируются прямо в списке · Enter сохраняет
          </div>
        </div>

        <div className="mk-filter-row">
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
          <span className="mk-divider" aria-hidden="true" />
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
                <span className="mk-chip-count">{formatPrice(freshCounts[group.key] || 0)}</span>
              </button>
            ))}
          </div>
          <span className="mk-divider" aria-hidden="true" />
          <button
            className={`mk-chip mk-fav-filter${filters.favoritesOnly ? ' mk-active' : ''}`}
            type="button"
            aria-pressed={filters.favoritesOnly}
            onClick={() =>
              setFilters((prev) => ({
                ...prev,
                favoritesOnly: !prev.favoritesOnly,
                limit: PAGE,
              }))
            }
          >
            <span className="mk-fav-filter-star" aria-hidden="true">
              ★
            </span>
            Избранное
            <span className="mk-count">{formatPrice(favoriteCount)}</span>
          </button>
          <div className="mk-filter-hint">
            <b>{formatPrice(filteredCount)}</b>{' '}
            {plural(filteredCount, 'позиция', 'позиции', 'позиций')}
          </div>
        </div>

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
                  {(categoryInfo.group === 'Оружие'
                    ? WEAPON_KIND_TABS
                    : KIND_TABS
                  ).map((tab) => (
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

          <div className="mk-scroll">
          {display.mode === 'sets' ? (
            display.cards.length === 0 && display.loose.length === 0 ? (
              <EmptyState
                favoritesOnly={filters.favoritesOnly}
                hasFavorites={favoriteCount > 0}
                onReset={resetFilters}
              />
            ) : display.cards.length === 1 && categoryInfo.set ? (
              <div className="mk-set-grid mk-single">
                <SetCard
                  card={display.cards[0]}
                  single
                  favorites={store.favorites}
                  rareMode={filters.kind === 'rare'}
                  entryOf={(id, side) =>
                    side === 'buy' ? store.buyPriceOf(id) : store.priceOf(id)
                  }
                  staleFor={(id, side) =>
                    staleOf(id, side === 'buy' ? store.buyHistoryOf : store.historyOf, now)
                  }
                  onOpenSet={pickSet}
                  onOpen={openItem}
                  onToggle={toggleFavorite}
                  onSave={savePrice}
                  notify={notify}
                />
              </div>
            ) : (
              <>
                {display.favoriteRows.length > 0 && (
                  <section className="mk-favorite-strip" aria-label="Избранные предметы">
                    <div className="mk-strip-head">
                      <h2>
                        <span aria-hidden="true">★</span> Избранное
                      </h2>
                      <span>
                        {formatPrice(display.favoriteRows.length)}{' '}
                        {plural(display.favoriteRows.length, 'предмет', 'предмета', 'предметов')}
                      </span>
                    </div>
                    <div
                      className={`mk-tile-grid${
                        display.favoriteRows.length === 1
                          ? ' mk-one'
                          : display.favoriteRows.length === 2
                            ? ' mk-two'
                            : ''
                      }`}
                    >
                      {display.favoriteRows.slice(0, 12).map((item) => (
                        <Tile
                          key={item.id}
                          item={item}
                          entry={store.priceOf(item.id)}
                          buyEntry={store.buyPriceOf(item.id)}
                          stale={staleOf(item.id, store.historyOf, now)}
                          buyStale={staleOf(item.id, store.buyHistoryOf, now)}
                          active
                          onOpen={openItem}
                          onToggle={toggleFavorite}
                          onSave={savePrice}
                          notify={notify}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {GRADE_ORDER.map((grade) => {
                  const group = display.cards.filter((card) => setGrade(card.set) === grade)
                  if (!group.length) return null
                  const gradeItems = group.reduce((sum, card) => sum + card.items.length, 0)
                  const epicCards = group.every((card) => card.set.id.startsWith('epic-item-'))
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
                      <div className="mk-set-grid">
                        {group.map((card) => (
                          <SetCard
                            key={card.set.id}
                            card={card}
                            single={false}
                            favorites={store.favorites}
                            rareMode={filters.kind === 'rare'}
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
                            onOpenSet={pickSet}
                            onOpen={openItem}
                            onToggle={toggleFavorite}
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
                    <div
                      className={`mk-tile-grid${
                        display.loose.length === 1
                          ? ' mk-one'
                          : display.loose.length === 2
                            ? ' mk-two'
                            : ''
                      }`}
                    >
                      {display.loose.map((item) => (
                        <Tile
                          key={item.id}
                          item={item}
                          entry={store.priceOf(item.id)}
                          buyEntry={store.buyPriceOf(item.id)}
                          stale={staleOf(item.id, store.historyOf, now)}
                          buyStale={staleOf(item.id, store.buyHistoryOf, now)}
                          active={store.favorites.has(item.id)}
                          onOpen={openItem}
                          onToggle={toggleFavorite}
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
                  onOpen: openItem,
                  onToggle: toggleFavorite,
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
                  <div className="mk-weapon-grid">
                    {groups.map((group) => {
                      const variants = display.variantsOf(group)
                      // Поиск раскрывает группу, если совпал только вариант.
                      const autoOpen =
                        variants.length > 0 &&
                        filters.query.trim().length > 0 &&
                        searchRows([group.primary], filters.query).length === 0
                      const expanded = weaponExpanded[group.key] ?? autoOpen
                      return (
                        <WeaponGroupTile
                          key={group.key}
                          group={group}
                          variants={variants}
                          expanded={expanded}
                          tileProps={tileProps}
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
          ) : display.visible.length === 0 ? (
            <EmptyState
              favoritesOnly={filters.favoritesOnly}
              hasFavorites={favoriteCount > 0}
              onReset={resetFilters}
            />
          ) : display.mode === 'table' ? (
            <div className="mk-list">
              <div className="mk-list-head">
                <span />
                <span>Предмет</span>
                <div className="mk-list-prices">
                  <span>Продажа, Adena</span>
                  <span>Скупка, Adena</span>
                </div>
              </div>
              {(() => {
                const favoriteVisible = filters.favoritesOnly
                  ? display.visible
                  : display.visible.filter((item) => store.favorites.has(item.id))
                const restVisible = filters.favoritesOnly
                  ? []
                  : display.visible.filter((item) => !store.favorites.has(item.id))
                return (
                  <>
                    {favoriteVisible.length > 0 && (
                      <div className="mk-list-divider">
                        <span>★ Избранное</span>
                        <b>{formatPrice(favoriteVisible.length)}</b>
                      </div>
                    )}
                    {favoriteVisible.map((item) => (
                      <ItemRow
                        key={item.id}
                        item={item}
                        entry={store.priceOf(item.id)}
                        buyEntry={store.buyPriceOf(item.id)}
                        stale={staleOf(item.id, store.historyOf, now)}
                        buyStale={staleOf(item.id, store.buyHistoryOf, now)}
                        active
                        onOpen={openItem}
                        onToggle={toggleFavorite}
                        onSave={savePrice}
                        notify={notify}
                      />
                    ))}
                    {favoriteVisible.length > 0 && restVisible.length > 0 && (
                      <div className="mk-list-divider mk-muted">
                        <span>Остальные</span>
                        <b>{formatPrice(restVisible.length)}</b>
                      </div>
                    )}
                    {restVisible.map((item) => (
                      <ItemRow
                        key={item.id}
                        item={item}
                        entry={store.priceOf(item.id)}
                        buyEntry={store.buyPriceOf(item.id)}
                        stale={staleOf(item.id, store.historyOf, now)}
                        buyStale={staleOf(item.id, store.buyHistoryOf, now)}
                        active={false}
                        onOpen={openItem}
                        onToggle={toggleFavorite}
                        onSave={savePrice}
                        notify={notify}
                      />
                    ))}
                  </>
                )
              })()}
            </div>
          ) : (
            (() => {
              const favoriteVisible = filters.favoritesOnly
                ? []
                : display.visible.filter((item) => store.favorites.has(item.id))
              const rest = filters.favoritesOnly
                ? display.visible
                : display.visible.filter((item) => !store.favorites.has(item.id))
              return (
                <>
                  {favoriteVisible.length > 0 && (
                    <section className="mk-grade-section mk-favorite-section">
                      <div className="mk-grade-head">
                        <h2>★ Избранное</h2>
                        <span>
                          {formatPrice(favoriteVisible.length)}{' '}
                          {plural(favoriteVisible.length, 'предмет', 'предмета', 'предметов')}
                        </span>
                      </div>
                      <div
                        className={`mk-tile-grid${
                          favoriteVisible.length === 1
                            ? ' mk-one'
                            : favoriteVisible.length === 2
                              ? ' mk-two'
                              : ''
                        }`}
                      >
                        {favoriteVisible.map((item) => (
                          <Tile
                            key={item.id}
                            item={item}
                            entry={store.priceOf(item.id)}
                            buyEntry={store.buyPriceOf(item.id)}
                            stale={staleOf(item.id, store.historyOf, now)}
                            buyStale={staleOf(item.id, store.buyHistoryOf, now)}
                            active
                            onOpen={openItem}
                            onToggle={toggleFavorite}
                            onSave={savePrice}
                            notify={notify}
                          />
                        ))}
                      </div>
                    </section>
                  )}
                  {(() => {
                    // Ресурсы, заточки и алхимию делим по подкатегориям
                    // (уровень / Grade / Tier), остальное — по грейду.
                    const subKey = categoryInfo.top
                      ? categoryInfo.group
                        ? `${categoryInfo.top}/${categoryInfo.group}`
                        : (Object.keys(SUB_ORDERS).find((key) =>
                            key.startsWith(`${categoryInfo.top}/`),
                          ) ?? '')
                      : ''
                    const subOrder =
                      !categoryInfo.sub && subKey ? SUB_ORDERS[subKey] ?? [] : []
                    const sections = subOrder.length
                      ? subOrder
                          .map((sub) => ({
                            key: sub,
                            label: sub,
                            items: rest.filter((item) => item.sub === sub),
                          }))
                          .filter((section) => section.items.length)
                      : categoryInfo.sub
                        ? [{ key: 'all', label: '', items: rest }]
                        : GRADE_ORDER.map((grade) => ({
                            key: grade,
                            label: gradeLabel(grade),
                            items: rest.filter((item) => itemGrade(item) === grade),
                          })).filter((section) => section.items.length)
                    return sections.map((section) => (
                      <section className="mk-grade-section" key={section.key}>
                        {section.label && (
                          <div className="mk-grade-head">
                            <h2>{section.label}</h2>
                            <span>
                              {formatPrice(section.items.length)}{' '}
                              {plural(
                                section.items.length,
                                'предмет',
                                'предмета',
                                'предметов',
                              )}
                            </span>
                          </div>
                        )}
                        <div
                          className={`mk-tile-grid${
                            section.items.length === 1
                              ? ' mk-one'
                              : section.items.length === 2
                                ? ' mk-two'
                                : ''
                          }`}
                        >
                          {section.items.map((item) => (
                            <Tile
                              key={item.id}
                              item={item}
                              entry={store.priceOf(item.id)}
                              buyEntry={store.buyPriceOf(item.id)}
                              stale={staleOf(item.id, store.historyOf, now)}
                              buyStale={staleOf(item.id, store.buyHistoryOf, now)}
                              active={store.favorites.has(item.id)}
                              onOpen={openItem}
                              onToggle={toggleFavorite}
                              onSave={savePrice}
                              notify={notify}
                            />
                          ))}
                        </div>
                      </section>
                    ))
                  })()}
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
                    ? `Показано ${formatPrice(display.visible.length)} из ${formatPrice(
                        display.rows.length,
                      )}`
                    : 'Ничего не найдено'}
            </span>
            {(display.mode === 'weapons'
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

          <p className="mk-note">
            Продажа и скупка в Adena · цвет цены: свежая / устаревшая 7+ / архив 30+ дней ·{' '}
            <span title="Предметы, которые не показываются на рынке">
              {formatPrice(data.excluded.length)} исключённых предметов
            </span>
          </p>
          </div>
        </div>
      </div>

      {selected && (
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
          onSavePrice={savePrice}
          onDeleteEntry={removeEntry}
          notify={notify}
        />
      )}

      <div className="mk-toast" role="status" aria-live="polite">
        {toast && (
          <SyncMessage
            вид={toast.kind}
            сообщение={{ текст: toast.text, убратьЧерезМс: 2200 }}
          />
        )}
      </div>
    </section>
  )
}
