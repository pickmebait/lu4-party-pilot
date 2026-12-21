import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ARMOR_ITEM_TYPE_LABELS,
  ARMOR_ITEM_TYPE_OPTIONS,
  ARMOR_TYPE_LABELS,
  ARMOR_TYPE_OPTIONS,
  GRADE_OPTIONS,
  JEWELRY_TYPE_OPTIONS,
  WEAPON_TYPE_LABELS,
  type ItemEffectChoice,
  type MarketVariant,
  type SlotDef,
} from '@/types'
import type { CatalogApi } from '@/lib/catalog'
import type { MarketItem } from '@/lib/market'
import { useBackdropDismiss, useEscapeClose } from '@/lib/modal'
import { normalize } from '@/lib/util'
import { IconChevron, IconClose, IconFilter, IconSearch } from './Icons'
import { ItemIcon } from './ItemIcon'

/** Сколько предметов показывать на одной странице. */
const PAGE_SIZES = [5, 10, 20] as const

/** Потолок для поиска: вариантов рынка меньше двух тысяч. */
const SEARCH_LIMIT = 5000

/**
 * Сколько строк можно набрать за один раз.
 *
 * Пятнадцать — не округлённое число, а длина списка, который ещё можно
 * разглядеть в форме: дальше он перестаёт помещаться на экране, и половина
 * целей выбрана, но не замечена.
 */
export const МНОЖЕСТВЕННЫЙ_ПОТОЛОК = 15

/** Фильтры пикера. Слот задаёт свои, но целям нужен выбор раздела. */
export interface PickerFilters {
  type?: 'weapon' | 'armor' | 'jewelry'
  grade?: boolean
  itemType?: boolean
  /**
   * Показывать раздел «Оружие / Броня / Бижутерия».
   *
   * В слоте персонажа раздел уже известен, а цель может быть на любую вещь.
   * Без этого фильтра список целей пришлось бы листать целиком.
   */
  category?: boolean
}

/** Выбранная вещь вместе с её эффектами. Так цель помнит не только id. */
export interface PickerChoice extends ItemEffectChoice {
  itemId: number
}

/**
 * Ключ выбранного варианта: одна базовая вещь с разными SA или редким
 * эффектом — это разные требования в цели и разные строки списка.
 */
export function choiceKey(
  choice: Pick<PickerChoice, 'itemId' | 'sa' | 'rare'> & { mod?: number | null },
): string {
  return `${choice.itemId}|${choice.sa ?? ''}|${choice.rare ? '1' : ''}|${choice.mod ?? ''}`
}

const variantIndexes = new WeakMap<MarketVariant[], Map<string, MarketVariant>>()

/**
 * Строка-вариант рынка для уже выбранной вещи.
 *
 * В базе хранится itemId + sa + rare + mod, а иконка и название варианта
 * живут в рынке. Для заглушек без variants() возвращает null — вызывающий
 * тогда показывает базовую вещь.
 */
export function findVariant(
  catalog: CatalogApi,
  itemId: number,
  choice: Pick<ItemEffectChoice, 'sa' | 'rare'> & { mod?: number | null } = {},
): MarketVariant | null {
  const rows = typeof catalog.variants === 'function' ? catalog.variants() : []
  if (!rows.length) return null
  let index = variantIndexes.get(rows)
  if (!index) {
    index = new Map(rows.map((row) => [choiceKey(row), row]))
    variantIndexes.set(rows, index)
  }
  const exact = index.get(
    choiceKey({ itemId, sa: choice.sa, rare: choice.rare, mod: choice.mod }),
  )
  if (exact) return exact
  // Заточка в ячейке и цели хранится в том же поле mod, но у обычной вещи
  // строка рынка одна — без mod. Поэтому при промахе ищем вариант без
  // заточки: иначе SA и редкий эффект терялись бы у любой вещи с заточкой.
  if (choice.mod !== undefined) {
    return (
      index.get(choiceKey({ itemId, sa: choice.sa, rare: choice.rare })) ?? null
    )
  }
  return null
}

const РАЗДЕЛЫ = [
  { value: 'weapon', label: 'Оружие' },
  { value: 'armor', label: 'Броня' },
  { value: 'jewelry', label: 'Бижутерия' },
] as const

interface Props {
  catalog: CatalogApi
  /** Слот экипировки: задаёт и то, что подходит, и какие фильтры показывать. */
  slot?: SlotDef
  /** Фильтры для мест без слота: у целей это раздел и грейд. */
  filters?: PickerFilters
  title?: string
  /** Показывать строки-варианты рынка (SA и редкий вариант). */
  variants?: boolean
  /**
   * Выбор предмета. Вторым аргументом приходят только выбранные свойства:
   * один SA-эффект и отметка редкого варианта. Для казны и целей он не нужен.
   */
  onPick: (itemId: number, choice?: ItemEffectChoice) => void
  /**
   * Режим множественного выбора.
   *
   * Список не закрывается после выбора, строка отмечается, а внизу появляется
   * кнопка, которая возвращает всё набранное разом.
   */
  multi?: PickerChoice[]
  onPickMany?: (choices: PickerChoice[]) => void
  /** Подпись кнопки множественного выбора: при правке выбор заменяет список. */
  manyLabel?: string
  onClose: () => void
}

/** Запасные строки для тестовых заглушек справочника без variants(). */
function baseVariantRows(items: MarketItem[]): MarketVariant[] {
  return items.map((item) => ({
    marketId: item.id,
    marketIds: [item.id],
    itemId: item.id,
    name: item.name,
    icon: item.icon,
    url: item.url,
    kind: 'base',
    base: item,
  }))
}

/**
 * Выбор предмета из справочника рынка.
 *
 * Список закрытый, ручного ввода по id нет. Каждая строка — готовый вариант
 * рынка: базовая вещь, SA-вариант или редкий вариант со своей иконкой, именем
 * и описанием эффекта. Клик сразу выбирает строку: раскрывающихся эффектов,
 * radio и checkbox больше нет.
 *
 * Важно: предмет, у которого тип или грейд определить не удалось,
 * показывается при любом выборе. Иначе фильтр молча прятал бы вещи,
 * и игрок решил бы, что их не существует.
 */
export function ItemPicker({
  catalog,
  slot,
  filters: filtersProp,
  title,
  variants: withVariants = true,
  onPick,
  multi,
  onPickMany,
  manyLabel = 'Добавить выбранное',
  onClose,
}: Props) {
  const [q, setQ] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  const [type, setType] = useState<string | null>(null)
  const [itemType, setItemType] = useState<string | null>(null)
  const [grade, setGrade] = useState<string | null>(null)
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState<number>(20)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  // Множественный выбор живёт здесь, а не у вызывающего: пикер открыт поверх
  // формы цели, и держать набор в её состоянии значило бы терять его при
  // каждом перерисовывании формы. Ключ — itemId + SA + редкий флаг + mod.
  const [отмечено, setОтмечено] = useState<PickerChoice[]>(multi ?? [])
  const множественный = !!onPickMany
  const полный = множественный && отмечено.length >= МНОЖЕСТВЕННЫЙ_ПОТОЛОК

  const переключить = (row: MarketVariant) => {
    const key = choiceKey(row)
    setОтмечено((прежние) => {
      if (прежние.some((в) => choiceKey(в) === key)) {
        return прежние.filter((в) => choiceKey(в) !== key)
      }
      if (прежние.length >= МНОЖЕСТВЕННЫЙ_ПОТОЛОК) return прежние
      const choice: PickerChoice = { itemId: row.itemId }
      if (row.sa) choice.sa = row.sa
      if (row.rare) choice.rare = true
      if (row.mod !== undefined) choice.mod = row.mod
      return [...прежние, choice]
    })
  }

  const выбратьСтроку = (row: MarketVariant) => {
    if (множественный) {
      переключить(row)
      return
    }
    const choice: ItemEffectChoice = {}
    if (row.sa) choice.sa = row.sa
    if (row.rare) choice.rare = true
    if (row.mod !== undefined) choice.mod = row.mod
    onPick(row.itemId, Object.keys(choice).length ? choice : undefined)
    onClose()
  }

  const acceptsFn = useMemo(
    () =>
      slot
        ? (item: MarketItem) => item.slot === slot.slot
        : () => true,
    [slot],
  )
  const filters: PickerFilters = slot?.filters ?? filtersProp ?? {}

  const всеСтроки = useMemo(() => {
    const source = typeof catalog.variants === 'function' ? catalog.variants() : []
    const rows = source.length ? source : baseVariantRows(catalog.all())
    return withVariants ? rows : rows.filter((row) => row.kind === 'base')
  }, [catalog, withVariants])

  const выбратьРаздел = (значение: string | null) => {
    setCategory(значение)
    setType(null)
    setItemType(null)
    setPage(0)
    listRef.current?.scrollTo({ top: 0 })
  }

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEscapeClose(onClose)
  const backdrop = useBackdropDismiss(onClose)

  /** Строки, подходящие под слот: эпические — первыми, дальше по алфавиту. */
  const pool = useMemo(
    () =>
      всеСтроки
        .filter((row) => acceptsFn(row.base))
        .sort(
          (a, b) =>
            Number(!!b.base.isEpic) - Number(!!a.base.isEpic) ||
            a.name.localeCompare(b.name, 'ru') ||
            a.marketId - b.marketId,
        ),
    [всеСтроки, acceptsFn],
  )

  /*
   * В слоте раздел уже известен. У цели его выбирает человек: без этого
   * «Тип оружия» показывался бы и для брони, а список оставался бы общим.
   */
  const показыватьКатегорию = filters.category === true
  const типРаздела: 'weapon' | 'armor' | 'jewelry' | null = показыватьКатегорию
    ? category === 'weapon' || category === 'armor' || category === 'jewelry'
      ? category
      : null
    : (filters.type ?? null)
  const typeField =
    типРаздела === 'weapon'
      ? 'weaponType'
      : типРаздела === 'armor'
        ? 'armorType'
        : типРаздела === 'jewelry'
          ? 'jewelryType'
          : null
  const typeFilterLabel =
    типРаздела === 'weapon'
      ? 'Тип оружия'
      : типРаздела === 'armor'
        ? 'Тип брони'
        : типРаздела === 'jewelry'
          ? 'Тип бижутерии'
          : 'Тип'

  const typeOptions = useMemo(() => {
    if (типРаздела === 'weapon') return WEAPON_TYPE_LABELS.map((v) => ({ value: v, label: v }))
    if (типРаздела === 'armor') return ARMOR_TYPE_OPTIONS.map((v) => ({ value: v.value, label: v.label }))
    if (типРаздела === 'jewelry') return JEWELRY_TYPE_OPTIONS.map((v) => ({ value: v.value, label: v.label }))
    return []
  }, [типРаздела])

  /**
   * Тип предмета брони: верх, низ, полные, шлем, перчатки, ботинки, щит,
   * аксессуар. Показываем только если в выбранном разделе действительно есть
   * больше одного типа.
   */
  const показыватьТипПредметаПолей = filters.itemType || типРаздела === 'armor'
  const itemTypeOptions = useMemo(() => {
    if (!показыватьТипПредметаПолей) return []
    const есть = new Set(
      pool
        .filter((row) => passesCategory(row.base, category))
        .map((row) => row.base.armorItemType)
        .filter(Boolean),
    )
    return ARMOR_ITEM_TYPE_OPTIONS.filter((o) => есть.has(o.value))
  }, [показыватьТипПредметаПолей, category, pool])

  const показыватьТипПредмета = itemTypeOptions.length > 1

  const естьТипВДанных = useMemo(
    () => typeOptions.some((o) => pool.some((row) => passesType(row.base, typeField, o.value))),
    [typeOptions, pool, typeField],
  )
  const показыватьТип = typeOptions.length > 0 && естьТипВДанных

  const matches = (row: MarketVariant) =>
    acceptsFn(row.base) &&
    passesCategory(row.base, category) &&
    passesType(row.base, typeField, type) &&
    passesItemType(row.base, itemType) &&
    passesGrade(row.base, grade)

  const categoryCount = (value: string) =>
    pool.filter((row) => passesCategory(row.base, value) && passesGrade(row.base, grade)).length

  /** Сколько строк в слоте с указанным типом и выбранным грейдом. */
  const typeCount = (value: string) =>
    pool.filter(
      (row) =>
        passesCategory(row.base, category) &&
        passesType(row.base, typeField, value) &&
        passesItemType(row.base, itemType) &&
        passesGrade(row.base, grade),
    ).length

  const itemTypeCount = (value: string) =>
    pool.filter(
      (row) =>
        passesCategory(row.base, category) &&
        passesType(row.base, typeField, type) &&
        passesItemType(row.base, value) &&
        passesGrade(row.base, grade),
    ).length

  const gradeCount = (value: string) =>
    pool.filter(
      (row) =>
        passesCategory(row.base, category) &&
        passesType(row.base, typeField, type) &&
        passesItemType(row.base, itemType) &&
        passesGrade(row.base, value),
    ).length

  const typeTotal = pool.filter(
    (row) =>
      passesCategory(row.base, category) &&
      passesItemType(row.base, itemType) &&
      passesGrade(row.base, grade),
  ).length
  const itemTypeTotal = pool.filter(
    (row) =>
      passesCategory(row.base, category) &&
      passesType(row.base, typeField, type) &&
      passesGrade(row.base, grade),
  ).length
  const gradeTotal = pool.filter(
    (row) =>
      passesCategory(row.base, category) &&
      passesType(row.base, typeField, type) &&
      passesItemType(row.base, itemType),
  ).length

  // С пустым поиском берём весь список слота по алфавиту. С поиском —
  // ранжированную выдачу по названию варианта, эффекту и номерам рынка.
  const query = q.trim()
  const results = useMemo(
    () => {
      if (!query) return pool.filter(matches)
      const scored: { row: MarketVariant; score: number }[] = []
      for (const row of pool) {
        if (!matches(row)) continue
        const score = variantSearchScore(row, query)
        if (score !== null) scored.push({ row, score })
      }
      scored.sort(
        (a, b) =>
          a.score - b.score ||
          Number(!!b.row.base.isEpic) - Number(!!a.row.base.isEpic) ||
          a.row.name.localeCompare(b.row.name, 'ru') ||
          a.row.marketId - b.row.marketId,
      )
      return scored.slice(0, SEARCH_LIMIT).map((item) => item.row)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query, q, catalog, pool, acceptsFn, category, type, itemType, grade, typeField],
  )

  const total = pool.length
  const filtered =
    query.length > 0 ||
    category !== null ||
    type !== null ||
    itemType !== null ||
    grade !== null

  const pages = Math.max(1, Math.ceil(results.length / pageSize))
  const pageNo = Math.min(page, pages - 1)
  const shown = results.slice(pageNo * pageSize, pageNo * pageSize + pageSize)
  const from = results.length === 0 ? 0 : pageNo * pageSize + 1
  const to = Math.min((pageNo + 1) * pageSize, results.length)

  /** Любое изменение условий возвращает на первую страницу. */
  const reset = <T,>(set: (v: T) => void) => (v: T) => {
    set(v)
    setPage(0)
    listRef.current?.scrollTo({ top: 0 })
  }
  const onQuery = reset(setQ)
  const onType = reset(setType)
  const onItemType = reset(setItemType)
  const onGrade = reset(setGrade)

  const активные: { key: string; label: string; clear: () => void }[] = []
  if (category) {
    const метка = РАЗДЕЛЫ.find((р) => р.value === category)?.label ?? category
    активные.push({ key: 'category', label: `Раздел: ${метка}`, clear: () => выбратьРаздел(null) })
  }
  if (type) {
    const метка = typeOptions.find((o) => o.value === type)?.label ?? type
    активные.push({ key: 'type', label: `${typeFilterLabel}: ${метка}`, clear: () => onType(null) })
  }
  if (itemType) {
    const метка = itemTypeOptions.find((o) => o.value === itemType)?.label ?? itemType
    активные.push({ key: 'itemType', label: `Тип предмета: ${метка}`, clear: () => onItemType(null) })
  }
  if (grade) активные.push({ key: 'grade', label: `Грейд: ${grade}`, clear: () => onGrade(null) })

  const сброситьВсё = () => {
    setCategory(null)
    setType(null)
    setItemType(null)
    setGrade(null)
    setQ('')
    setPage(0)
    listRef.current?.scrollTo({ top: 0 })
  }
  const естьУсловия = q.length > 0 || активные.length > 0
  const естьФильтры =
    показыватьКатегорию || показыватьТип || показыватьТипПредмета || !!filters.grade

  const итог = filtered ? `Найдено ${results.length} из ${total}` : `Всего ${total}`
  const диапазон = results.length > 0 ? ` · ${from}–${to}` : ''

  const goTo = (n: number) => {
    setPage(n)
    listRef.current?.scrollTo({ top: 0 })
  }

  const onPageSize = (n: number) => {
    setPageSize(n)
    setPage(0)
    listRef.current?.scrollTo({ top: 0 })
  }

  const выбранныеКлючи = useMemo(() => new Set(отмечено.map((в) => choiceKey(в))), [отмечено])

  return (
    <div className="modal-backdrop picker-backdrop" {...backdrop}>
      <div
        className="modal picker-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title ?? slot?.label ?? 'выбор предмета'}
      >
        <header className="picker-head">
          <div className="picker-head-text">
            <h3>{title ?? slot?.label ?? 'Выбери предмет'}</h3>
            <p
              className="picker-sub"
              title={catalog.source ? `Источник: ${catalog.source}` : undefined}
            >
              Справочник: {catalog.count} предметов
              {withVariants ? ` · ${всеСтроки.length} вариантов` : ''} · список закрытый
            </p>
          </div>
          <button className="icon-btn picker-close" onClick={onClose} aria-label="Закрыть">
            <IconClose size={12} />
          </button>
        </header>

        <div className="picker-search">
          <IconSearch size={15} />
          <input
            ref={inputRef}
            className="picker-search-input"
            placeholder="Поиск: название, техническое имя или номер…"
            aria-label="Поиск предмета"
            value={q}
            onChange={(e) => onQuery(e.target.value)}
          />
          {q.length > 0 && (
            <button
              className="picker-search-clear"
              onClick={() => {
                onQuery('')
                inputRef.current?.focus()
              }}
              aria-label="Очистить поиск"
              title="Очистить поиск"
            >
              <IconClose size={9} />
            </button>
          )}
        </div>

        {естьФильтры && (
          <div className="picker-toolbar">
            <button
              className={`picker-filter-btn ${filtersOpen ? 'on' : ''}`}
              onClick={() => setFiltersOpen((v) => !v)}
              aria-expanded={filtersOpen}
            >
              <IconFilter size={13} />
              Фильтры
              {активные.length > 0 && <span className="picker-filter-count">{активные.length}</span>}
              <span className={`picker-caret${filtersOpen ? ' up' : ''}`} aria-hidden="true">
                <IconChevron size={9} />
              </span>
            </button>

            {активные.length > 0 && (
              <div className="picker-active-chips">
                {активные.map((ф) => (
                  <span className="picker-active-chip" key={ф.key}>
                    {ф.label}
                    <button onClick={ф.clear} aria-label={`Снять фильтр «${ф.label}»`} title="Снять фильтр">
                      <IconClose size={8} />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {естьУсловия && (
              <button className="link-btn picker-reset" onClick={сброситьВсё}>
                Сбросить всё
              </button>
            )}
          </div>
        )}

        {естьФильтры && (
          <div className={`filters${filtersOpen ? ' open' : ''}`}>
            {показыватьКатегорию && (
              <FilterRow
                label="Раздел"
                options={РАЗДЕЛЫ.map((р) => ({ value: р.value, label: р.label }))}
                value={category}
                total={total}
                countFor={categoryCount}
                onChange={выбратьРаздел}
              />
            )}
            {показыватьТип && (
              <FilterRow
                label={typeFilterLabel}
                options={typeOptions}
                value={type}
                total={typeTotal}
                countFor={typeCount}
                onChange={onType}
              />
            )}
            {показыватьТипПредмета && (
              <FilterRow
                label="Тип предмета"
                options={itemTypeOptions}
                value={itemType}
                total={itemTypeTotal}
                countFor={itemTypeCount}
                onChange={onItemType}
              />
            )}
            {filters.grade && (
              <FilterRow
                label="Грейд"
                options={GRADE_OPTIONS.map((g) => ({ value: g, label: g }))}
                value={grade}
                total={gradeTotal}
                countFor={gradeCount}
                onChange={onGrade}
              />
            )}
          </div>
        )}

        <div className="picker-list" ref={listRef}>
          {results.length === 0 && (
            <div className="picker-empty">
              <p className="hint">
                {filtered
                  ? 'Под эти условия не подошёл ни один предмет.'
                  : 'Справочник ещё загружается или пуст.'}{' '}
                {filtered && 'Попробуй снять часть фильтров или упростить запрос.'}
              </p>
            </div>
          )}
          {shown.map((row) => {
            const key = choiceKey(row)
            const chosen = выбранныеКлючи.has(key)
            return (
              <Row
                key={key}
                row={row}
                inApp={catalog.knownIds.has(row.itemId)}
                multi={множественный}
                chosen={chosen}
                blocked={полный && !chosen}
                onChoose={выбратьСтроку}
              />
            )
          })}
        </div>

        <footer className="picker-footer">
          <div className="picker-foot-main">
            <span className="picker-foot-info">
              {итог}
              {диапазон}
            </span>
            <div className="picker-pager">
              <button
                className="pg"
                onClick={() => goTo(pageNo - 1)}
                disabled={pageNo === 0}
                aria-label="Предыдущая страница"
                title="Предыдущая страница"
              >
                ‹
              </button>
              <span className="pg-num" aria-live="polite">
                {pageNo + 1} / {pages}
              </span>
              <button
                className="pg"
                onClick={() => goTo(pageNo + 1)}
                disabled={pageNo >= pages - 1}
                aria-label="Следующая страница"
                title="Следующая страница"
              >
                ›
              </button>
              <div className="pg-size" role="group" aria-label="Предметов на странице">
                {PAGE_SIZES.map((n) => (
                  <button
                    key={n}
                    className={`pg-size-btn ${pageSize === n ? 'on' : ''}`}
                    onClick={() => onPageSize(n)}
                    title={`${n} предметов на странице`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="picker-foot-extra">
            <span
              className="picker-foot-note"
              title={catalog.source ? `Источник: ${catalog.source}` : undefined}
            >
              Справочник: {catalog.count} предметов
              {withVariants ? ` · ${всеСтроки.length} вариантов` : ''}
              {catalog.source ? ` · ${catalog.source}` : ''}
            </span>
            {множественный && (
              <div className="picker-multi">
                <span>
                  Выбрано {отмечено.length} из {МНОЖЕСТВЕННЫЙ_ПОТОЛОК}
                  {полный && ' — больше не поместится'}
                </span>
                <button
                  className="btn primary"
                  disabled={отмечено.length === 0}
                  onClick={() => onPickMany?.(отмечено)}
                >
                  {manyLabel}
                </button>
              </div>
            )}
          </div>
        </footer>
      </div>
    </div>
  )
}

/** Техническое имя из ссылки на карточку рынка: /item/123-slug → slug. */
function slugFromUrl(url: unknown): string {
  if (typeof url !== 'string' || !url) return ''
  const tail = url.split('/').pop()
  if (!tail) return ''
  return tail.replace(/[?#].*$/, '').replace(/^\d+-/, '')
}

/**
 * Ранжирование строк-вариантов по запросу: точный номер рынка или базы —
 * первым, затем начало/вхождение названия и эффектов, потом описание.
 */
function variantSearchScore(row: MarketVariant, rawQuery: string): number | null {
  const q = normalize(rawQuery)
  if (!q) return 0
  if (/^\d+$/.test(rawQuery)) {
    const ids = [row.marketId, row.itemId, ...(row.marketIds ?? [])].map(String)
    if (ids.includes(rawQuery)) return 0
  }
  const name = normalize(row.name)
  const baseName = normalize(row.base.name)
  if (name === q) return 1
  if (name.startsWith(q)) return 2
  if (baseName.startsWith(q)) return 3
  if (name.includes(q) || baseName.includes(q)) return 4
  const slug = slugFromUrl(row.base.url)
  if (slug && normalize(slug).includes(q)) return 5
  const effects: string[] = []
  if (row.sa) effects.push(row.sa)
  if (row.saEffect?.name) effects.push(row.saEffect.name)
  if (row.saEffect?.description) effects.push(row.saEffect.description)
  for (const effect of row.rareEffects ?? []) {
    if (effect.name) effects.push(effect.name)
    if (effect.description) effects.push(effect.description)
  }
  for (const effect of row.infoEffects ?? []) {
    if (effect.name) effects.push(effect.name)
    if (effect.description) effects.push(effect.description)
  }
  if (effects.some((text) => normalize(text).includes(q))) return 6
  return null
}

/**
 * Тип бижутерии — это слот, а не редкость. Эпическая вещь остаётся кольцом,
 * серьгой или ожерельем: иначе фильтр «Кольца» прятал бы эпические кольца,
 * и они выглядели бы пропавшими из справочника.
 */
function jewelryTypeOf(it: MarketItem): string | null {
  if (it.slot === 'l_ring') return 'l_ring'
  if (it.slot === 'l_ear') return 'l_ear'
  if (it.slot === 'neck') return 'neck'
  return null
}

function passesCategory(it: MarketItem, value: string | null): boolean {
  if (!value) return true
  if (value === 'weapon') return it.group === 'Оружие' || it.slot === 'r_hand'
  if (value === 'armor') {
    return (
      it.group === 'Броня' ||
      it.slot === 'l_hand' ||
      it.slot === 'head' ||
      it.slot === 'chest' ||
      it.slot === 'legs' ||
      it.slot === 'gloves' ||
      it.slot === 'feet'
    )
  }
  if (value === 'jewelry') {
    return (
      it.group === 'Бижутерия' ||
      it.slot === 'neck' ||
      it.slot === 'l_ear' ||
      it.slot === 'l_ring'
    )
  }
  // Неизвестный раздел не прячет вещь: лучше показать лишнее, чем потерять.
  return true
}

function passesType(
  it: MarketItem,
  field: 'weaponType' | 'armorType' | 'jewelryType' | null,
  value: string | null,
): boolean {
  if (!value || !field) return true
  if (field === 'jewelryType') return value === 'epic' ? !!it.isEpic : jewelryTypeOf(it) === value
  return it[field] === value
}

function passesItemType(it: MarketItem, value: string | null): boolean {
  if (!value) return true
  // Предмет без определённого типа не прячем: иначе фильтр молча
  // выбрасывал бы старые или неполные записи.
  return !it.armorItemType || it.armorItemType === value
}

function passesGrade(it: MarketItem, value: string | null): boolean {
  if (!value) return true
  return it.grade === value
}

function FilterRow({
  label,
  options,
  value,
  total,
  countFor,
  onChange,
}: {
  label: string
  options: { value: string; label: string }[]
  value: string | null
  total: number
  countFor: (v: string) => number
  onChange: (v: string | null) => void
}) {
  return (
    <div className="filter-row">
      <div className="filter-label">{label}</div>
      <div className="chips">
        <button className={`chip pick ${value === null ? 'on' : ''}`} onClick={() => onChange(null)}>
          все
          <span className="chip-count">{total}</span>
        </button>
        {options.map((o) => {
          const n = countFor(o.value)
          return (
            <button
              key={o.value}
              className={`chip pick ${value === o.value ? 'on' : ''} ${n === 0 ? 'zero' : ''}`}
              onClick={() => onChange(value === o.value ? null : o.value)}
            >
              {o.label}
              <span className="chip-count">{n}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/**
 * Строка-вариант рынка. Клик по ней сразу выбирает вещь: строка с SA или
 * редким эффектом уже несёт в себе этот выбор, поэтому раскрывать её нечего.
 */
function Row({
  row,
  inApp,
  multi,
  chosen,
  blocked,
  onChoose,
}: {
  row: MarketVariant
  /** Уже надето в пати или лежит в казне — помечаем, чтобы было видно. */
  inApp: boolean
  /** Режим множественного выбора: строка не закрывает список. */
  multi?: boolean
  chosen?: boolean
  /** Потолок выбора достигнут — строка гасится, но не исчезает. */
  blocked?: boolean
  onChoose: (row: MarketVariant) => void
}) {
  const it = row.base
  const stats: string[] = []
  if (typeof it.atkPhys === 'number') stats.push(`физ. АТК ${it.atkPhys}`)
  if (typeof it.atkMag === 'number') stats.push(`маг. АТК ${it.atkMag}`)
  if (typeof it.physDef === 'number') stats.push(`физ. ЗАЩ ${it.physDef}`)
  if (typeof it.mDef === 'number') stats.push(`маг. ЗАЩ ${it.mDef}`)
  if (typeof it.mpIncrease === 'number') stats.push(`MP +${it.mpIncrease}`)
  // Парное оружие всегда занимает обе руки, поэтому не дублируем две метки:
  // в строке важнее сказать «дуальное», а не «двуручное».
  if (it.dual) stats.push('дуальное')
  else if (it.twoHanded) stats.push('двуручное')
  if (it.fullbody) stats.push('цельное')

  const titleBits = [row.name, it.weaponClass, ...stats]
  if (row.mod !== undefined) titleBits.push(`заточка +${row.mod}`)
  if (row.saEffect?.name) titleBits.push(`SA: ${row.saEffect.name}`)
  for (const effect of row.rareEffects ?? []) {
    if (effect.name) titleBits.push(`редкий: ${effect.name}`)
  }
  if (blocked) titleBits.push('Потолок выбора — снимите что-нибудь')
  const title = titleBits.filter(Boolean).join(' · ')

  const hasInfo =
    !!row.saEffect || (row.rareEffects?.length ?? 0) > 0 || (row.infoEffects?.length ?? 0) > 0

  return (
    <div
      className={`picker-row ${inApp ? 'in-app' : ''} ${multi ? 'multi' : ''} ${chosen ? 'chosen' : ''} ${blocked ? 'blocked' : ''}`}
    >
      <button
        type="button"
        className="picker-row-main"
        onClick={() => onChoose(row)}
        aria-pressed={multi ? chosen : undefined}
        title={title}
      >
        {multi && (
          <span className="picker-check" aria-hidden="true">
            {chosen ? '✓' : ''}
          </span>
        )}
        <ItemIcon item={it} icon={row.icon} name={row.name} size={30} />
        <span className="picker-main">
          <span className="picker-line">
            {/* Грейд стоит перед названием: по нему предмет ищут в списке,
                а не после того, как прочитали всю строку. */}
            {it.grade && <span className={`tag grade g-${it.grade}`}>{it.grade}</span>}
            <span className="picker-name">{row.name}</span>
            <span className="picker-badges">
              {row.kind === 'sa' && (
                <span className="mk-variant-mark mk-sa-mark" title="Вариант с SA-эффектом">
                  SA
                </span>
              )}
              {row.rare && (
                <span className="mk-rare-mark" title="Редкий вариант">
                  R
                </span>
              )}
              {row.kind === 'plus4' && (
                <span
                  className="mk-variant-mark mk-plus4-mark"
                  title={row.rare ? 'Редкая версия, заточка +4' : 'Заточка +4'}
                >
                  +4
                </span>
              )}
              {/* Эпическая бижутерия — не отдельный тип слота, поэтому метка
                  видна и в общем списке, и внутри фильтра «Кольца» или «Серьги». */}
              {it.isEpic && (
                <span className="tag epic" title="Эпическая бижутерия">
                  эпическая
                </span>
              )}
              {inApp && (
                <span className="tag in-app-mark" title="Уже есть в пати">
                  в пати
                </span>
              )}
            </span>
          </span>
          <span className="picker-subline">
            {/* Тип видно в строке: сразу понятно, почему предмет остался
                в списке при выбранном фильтре. */}
            {it.weaponType && <span className="tag">{it.weaponType}</span>}
            {it.armorType && (
              <span className="tag">{ARMOR_TYPE_LABELS[it.armorType] ?? it.armorType}</span>
            )}
            {it.armorItemType &&
              (it.armorItemType === 'accessory' || it.armorItemType === 'shield') && (
                <span className="tag">
                  {ARMOR_ITEM_TYPE_LABELS[it.armorItemType] ?? it.armorItemType}
                </span>
              )}
            {stats.length > 0 && (
              <span className="picker-stats">{stats.slice(0, 3).join(' · ')}</span>
            )}
            <span className="picker-id">#{row.marketId}</span>
          </span>
          {hasInfo && (
            <span className="picker-variant-effects">
              {row.saEffect && (
                <span className="picker-variant-effect sa">
                  <span className="picker-variant-effect-name">
                    SA{row.saEffect.name ? ` ${row.saEffect.name}` : ''}
                  </span>
                  {row.saEffect.description && (
                    <span className="picker-variant-effect-desc">{row.saEffect.description}</span>
                  )}
                </span>
              )}
              {row.rareEffects?.map((effect, i) => (
                <span className="picker-variant-effect rare" key={`rare-${i}`}>
                  {effect.armorType && (
                    <span className="picker-armor-mark">
                      {ARMOR_TYPE_LABELS[effect.armorType] ?? effect.armorType}
                    </span>
                  )}
                  {effect.name && (
                    <span className="picker-variant-effect-name">{effect.name}</span>
                  )}
                  {effect.description && (
                    <span className="picker-variant-effect-desc">{effect.description}</span>
                  )}
                </span>
              ))}
              {row.infoEffects?.map((effect, i) => (
                <span className="picker-variant-effect info" key={`info-${i}`}>
                  <span className="picker-info-mark">справка</span>
                  {effect.name && (
                    <span className="picker-variant-effect-name">{effect.name}</span>
                  )}
                  {effect.description && (
                    <span className="picker-variant-effect-desc">{effect.description}</span>
                  )}
                </span>
              ))}
            </span>
          )}
        </span>
      </button>
    </div>
  )
}

/** Фильтр по названию для уже готовых списков. */
export function matches(text: string, q: string): boolean {
  return !q.trim() || normalize(text).includes(normalize(q))
}
