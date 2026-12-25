/*
 * Вид «Возможности» в разделе «Рынок».
 *
 * Макет B «Сделка»: слева список крафтов, переработки и флипов, справа
 * master-detail с экономикой, сравнением «купить или крафтить», количеством
 * партий и графиком цены. Все суммы пересчитываются по текущим ценам пати.
 */

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  type EffectiveCraft,
  type EffectivePriceMode,
  type MarketData,
  type PriceMap,
} from '@/lib/market'
import {
  computeMarketAnalytics,
  dealForItem,
  formatMoney,
  formatNum,
  formatOne,
  formatPct,
  formatPctPlain,
  formatPrice,
  formatSignedMoney,
  type Deal,
  type DealFocus,
  type DealType,
} from '@/lib/market-analytics'
import { useTokenTimeZone } from '@/lib/store'
import { plural } from '@/lib/util'
import {
  ActionChip,
  Chip,
  GradeTag,
  IconAnvil,
  IconBolt,
  IconSearch,
  LineChart,
  Liquidity,
  MarketIcon,
  Risk,
} from './MarketWidgets'

const PLAN_KEY = 'lu4.market.deals.plan.v1'

type DealFilter = 'all' | DealType

type ExpenseKind = 'material' | 'recipe' | 'adena'

interface ExpenseRow {
  key: string
  kind: ExpenseKind
  name: string
  icon: string | null
  amount: number
  price: number
  sum: number
  share: number
  detail: string
  priceMode: EffectivePriceMode | null
  marketPrice: number | null
  craftPrice: number | null
  craft: EffectiveCraft | null
}

/** Количество с дробной частью не округляем до целого: это ожидаемые попытки. */
function formatQty(value: number): string {
  if (!Number.isFinite(value)) return '—'
  return Math.abs(value - Math.round(value)) < 0.005 ? formatNum(value) : formatOne(value)
}

const MODE_LABEL: Record<'buy' | 'craft' | 'adena', string> = {
  buy: 'купить',
  craft: 'скрафтить',
  adena: 'адена',
}

const FILTERS: { key: DealFilter; label: string }[] = [
  { key: 'all', label: 'Все' },
  { key: 'craft', label: 'Крафт' },
  { key: 'process', label: 'Переработка' },
  { key: 'flip', label: 'Флип' },
]

const CHART_PERIODS = [7, 30, 90] as const

const QTY_OPTIONS = [1, 2, 3, 4, 5, 10, 20, 50] as const

const TYPE_LABEL: Record<DealType, string> = {
  craft: 'Крафт',
  process: 'Переработка',
  flip: 'Флип',
}

function readPlan(): Set<string> {
  try {
    const raw = localStorage.getItem(PLAN_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as unknown
    return new Set(Array.isArray(parsed) ? parsed.filter((row): row is string => typeof row === 'string') : [])
  } catch {
    return new Set()
  }
}

function Stat({
  label,
  value,
  sub,
  tone = '',
}: {
  label: string
  value: string
  sub: string
  tone?: string
}) {
  return (
    <div className="an-kpi">
      <div className="an-kpi-top">
        <span>{label}</span>
      </div>
      <div className={`an-kpi-value ${tone}`}>{value}</div>
      <div className="an-kpi-sub">{sub}</div>
    </div>
  )
}

function IconChevron() {
  return (
    <svg
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m4 2.5 3.5 3.5L4 9.5" />
    </svg>
  )
}

/** Все ключи раскрываемых веток внутри вложенного пути крафта. */
function craftPathKeys(craft: EffectiveCraft, pathKey: string): string[] {
  const keys: string[] = []
  craft.ingredients.forEach((ingredient, index) => {
    if (ingredient.mode !== 'craft' || !ingredient.craft) return
    const childKey = `${pathKey}/${index}`
    keys.push(childKey)
    keys.push(...craftPathKeys(ingredient.craft, childKey))
  })
  return keys
}

/** Вложенный путь крафта ингредиента: что купить, а что скрафтить. */
function CraftPath({
  craft,
  factor,
  depth,
  pathKey,
  collapsed,
  onToggle,
}: {
  craft: EffectiveCraft
  /** Множитель состава: сколько единиц ингредиента нужно и сколько попыток. */
  factor: number
  depth: number
  pathKey: string
  collapsed: Set<string>
  onToggle: (key: string) => void
}) {
  return (
    <>
      {craft.ingredients.map((ingredient, index) => {
        const amount = ingredient.amount * factor
        const sum = ingredient.sum * factor
        const nextFactor = ingredient.craft
          ? (factor * ingredient.amount) / ingredient.craft.amount / ingredient.craft.chance
          : 0
        const mode = ingredient.mode
        const childKey = `${pathKey}/${index}`
        const hasKids = mode === 'craft' && Boolean(ingredient.craft)
        const isOpen = hasKids && !collapsed.has(childKey)
        return (
          <Fragment key={`${ingredient.id ?? ingredient.name}:${depth}:${index}`}>
            <div
              className={`an-craft-row${hasKids ? ' has-kids' : ''}${isOpen ? ' is-open' : ''}`}
              style={{ paddingLeft: `${4 + depth * 14}px` }}
              title={`${ingredient.name}: ${formatPrice(ingredient.unitPrice)} за шт.${
                mode === 'craft' && ingredient.marketPrice != null
                  ? ` · на рынке ${formatPrice(ingredient.marketPrice)}`
                  : ''
              }`}
            >
              {hasKids ? (
                <button
                  type="button"
                  className="an-craft-toggle"
                  aria-label={isOpen ? 'Свернуть ветку крафта' : 'Развернуть ветку крафта'}
                  aria-expanded={isOpen}
                  onClick={() => onToggle(childKey)}
                >
                  <IconChevron />
                </button>
              ) : (
                <span className="an-craft-toggle is-blank" aria-hidden="true" />
              )}
              <MarketIcon item={null} icon={ingredient.icon} name={ingredient.name} />
              <span className="an-craft-name">{ingredient.name}</span>
              <span className={`an-ing-mode is-${mode}`}>{MODE_LABEL[mode]}</span>
              <span className="an-craft-amount">×{formatQty(amount)}</span>
              <span className="an-craft-sum">{formatMoney(sum)}</span>
            </div>
            {hasKids && isOpen && ingredient.craft && (
              <CraftPath
                craft={ingredient.craft}
                factor={nextFactor}
                depth={depth + 1}
                pathKey={childKey}
                collapsed={collapsed}
                onToggle={onToggle}
              />
            )}
          </Fragment>
        )
      })}
    </>
  )
}

function whyList(item: Deal, multiplier = 1): string[] {
  const cost = item.cost * multiplier
  const value = item.value * multiplier
  const profit = item.profit * multiplier
  if (item.type === 'flip') {
    return [
      `Спред <b>${formatPctPlain(item.spread)}</b>: купить за ${formatMoney(cost)}, продать за ${formatMoney(value)}.`,
      `Прибыль <b class="${profit >= 0 ? 'up' : 'down'}">${formatSignedMoney(profit)}</b>: ${formatMoney(value)} − ${formatMoney(cost)}.`,
      `Ликвидность <b>${item.liquidity}/5</b>, обновлений ${formatNum(item.volume)}/нед. Выход из позиции — до недели.`,
      `За 7 дней цена <b class="${(item.trend7 ?? 0) >= 0 ? 'up' : 'down'}">${formatPct(item.trend7)}</b>.`,
    ]
  }
  let top: { name: string; share: number } | null = null
  const consider = (name: string, sum: number) => {
    const share = item.cost > 0 ? sum / item.cost : 0
    if (!top || share > top.share) top = { name, share }
  }
  if (item.recipe.price > 0) consider(item.recipe.name, item.recipe.price)
  for (const row of item.materials) consider(row.name, row.sum)
  if (item.adena > 0) consider('Адена за крафт', item.adena)
  const main = top as { name: string; share: number } | null
  const rows = [
    `Себестоимость <b>${formatMoney(cost)}</b> ниже рынка на <b>${formatMoney(value - cost)}</b> — маржа ${formatPctPlain(item.margin)}.`,
    main
      ? `Главный расход — <b>${main.name}</b>: ${formatPctPlain(main.share)} себестоимости.`
      : '',
    `Ликвидность <b>${item.liquidity}/5</b>, обновлений ${formatNum(item.volume)}/нед; цена за 7 дней ${formatPct(item.trend7)}.`,
    item.chance < 1
      ? `Шанс успеха <b>${Math.round(item.chance * 100)}%</b>; ожидаемая выручка ${formatMoney(value * item.chance)}.`
      : 'Рецепт 100%: риск только в цене продажи и скорости выхода.',
  ]
  return rows.filter(Boolean)
}

export function MarketDealsView({
  data,
  prices,
  viewSwitch,
  focus,
  notify,
  onOpenCraft,
}: {
  data: MarketData
  prices: PriceMap
  viewSwitch: ReactNode
  focus: DealFocus | null
  notify: (text: string, kind?: 'сделано' | 'ошибка') => void
  onOpenCraft: (recipeId: number) => void
}) {
  const tokenTz = useTokenTimeZone()
  const analytics = useMemo(
    () => computeMarketAnalytics(data, prices, Date.now(), tokenTz),
    [data, prices, tokenTz],
  )
  const [filter, setFilter] = useState<DealFilter>('all')
  const [search, setSearch] = useState('')
  const [selectedKey, setSelectedKey] = useState<string | null>(() => {
    if (!focus) return null
    const match =
      dealForItem(analytics, focus.itemId, focus.type) ??
      dealForItem(analytics, focus.itemId)
    return match?.key ?? null
  })
  const [qty, setQty] = useState(1)
  const [chartPeriod, setChartPeriod] = useState<(typeof CHART_PERIODS)[number]>(30)
  const [planned, setPlanned] = useState<Set<string>>(readPlan)
  const [variantKey, setVariantKey] = useState<string | null>(null)
  const [collapsedPaths, setCollapsedPaths] = useState<Set<string>>(new Set())
  const focusRef = useRef<DealFocus | null>(focus)

  // Рецепты-предметы, которые умеет открывать мастерская («Крафт»).
  // По ним кнопка «В крафт» находит нужный рецепт даже для переработки,
  // у которой рецепт встроен в сам материал.
  const craftRecipesByOutput = useMemo(() => {
    const map = new Map<number, { id: number; rate: number }[]>()
    const covered = new Set<number>()
    for (const item of data.items) {
      if (item.kind !== 'recipe' && item.kind !== 'recipe-other') continue
      const recipe = item.recipe
      const resultId = recipe?.result?.id
      if (!recipe || resultId == null) continue
      const list = map.get(resultId) ?? []
      list.push({ id: item.id, rate: recipe.successRate ?? 100 })
      map.set(resultId, list)
      covered.add(resultId)
    }
    // Встроенные рецепты без отдельного предмета-рецепта: мастерская
    // открывает их по синтетическому id -id предмета.
    for (const item of data.items) {
      if (item.kind === 'recipe' || item.kind === 'recipe-other') continue
      const recipe = item.recipe
      const resultId = recipe?.result?.id
      if (!recipe || resultId == null || covered.has(resultId)) continue
      const list = map.get(resultId) ?? []
      list.push({ id: -item.id, rate: recipe.successRate ?? 100 })
      map.set(resultId, list)
    }
    for (const list of map.values()) {
      list.sort((a, b) => {
        // Настоящий предмет-рецепт важнее встроенного рецепта при равном шансе.
        const aSynthetic = a.id < 0 ? 1 : 0
        const bSynthetic = b.id < 0 ? 1 : 0
        return b.rate - a.rate || aSynthetic - bSynthetic || a.id - b.id
      })
    }
    return map
  }, [data.items])

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    return analytics.deals
      .filter((row) => filter === 'all' || row.type === filter)
      .filter((row) => !query || row.name.toLowerCase().includes(query))
      .sort((a, b) => {
        // Отмеченные «В план» всегда выше остальных, внутри групп — по прибыли.
        const planA = planned.has(a.key) ? 1 : 0
        const planB = planned.has(b.key) ? 1 : 0
        if (planA !== planB) return planB - planA
        if (filter === 'process') return b.margin - a.margin
        return b.profit - a.profit
      })
  }, [analytics.deals, filter, planned, search])

  // Убыточные сделки в список «Возможностей» не попадают, но из «Аналитики»
  // на них ведут сигналы и строки таблицы. Такой фокус открываем в карточке,
  // даже если его нет в списке.
  const focusDeal = useMemo(() => {
    if (!focus) return null
    return (
      dealForItem(analytics, focus.itemId, focus.type) ??
      dealForItem(analytics, focus.itemId)
    )
  }, [analytics, focus])

  const offListDeal =
    focusDeal &&
    focusDeal.key === selectedKey &&
    filter === 'all' &&
    search.trim() === '' &&
    !analytics.deals.some((row) => row.key === focusDeal.key)
      ? focusDeal
      : null

  const current =
    analytics.deals.find((row) => row.key === selectedKey) ??
    offListDeal ??
    filtered[0] ??
    null

  useEffect(() => {
    if (!focus || focusRef.current === focus) return
    focusRef.current = focus
    if (focusDeal) {
      setSelectedKey(focusDeal.key)
      setFilter('all')
      setSearch('')
      setQty(1)
    }
  }, [focus, focusDeal])

  useEffect(() => {
    if (!filtered.length) return
    if (
      selectedKey &&
      (filtered.some((row) => row.key === selectedKey) ||
        offListDeal?.key === selectedKey)
    ) {
      return
    }
    setSelectedKey(filtered[0].key)
  }, [filtered, selectedKey, offListDeal?.key])

  useEffect(() => {
    setQty(1)
    setChartPeriod(30)
    setVariantKey(null)
    setCollapsedPaths(new Set())
  }, [current?.key])

  const togglePath = (key: string) => {
    setCollapsedPaths((previous) => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const togglePlan = () => {
    if (!current) return
    const next = new Set(planned)
    const has = next.has(current.key)
    if (has) next.delete(current.key)
    else next.add(current.key)
    setPlanned(next)
    try {
      localStorage.setItem(PLAN_KEY, JSON.stringify([...next]))
    } catch {
      // Хранилище может быть недоступно — план всё равно живёт до перезагрузки.
    }
    notify(has ? 'Сделка убрана из плана' : 'Сделка добавлена в план')
  }

  const isFlip = current?.type === 'flip'
  const variants =
    current && !isFlip && 'variants' in current ? current.variants : []
  const activeVariant =
    variants.find((variant) => variant.key === variantKey) ?? variants[0] ?? null
  const shown: Deal | null = current
    ? isFlip || !activeVariant
      ? current
      : {
          ...current,
          recipe: activeVariant.recipe,
          chance: activeVariant.chance,
          amount: activeVariant.amount,
          cost: activeVariant.cost,
          value: activeVariant.value,
          profit: activeVariant.profit,
          margin: activeVariant.margin,
          adena: activeVariant.adena,
          materials: activeVariant.materials,
          ingredientCount: activeVariant.ingredientCount,
          riskScore: activeVariant.riskScore,
          riskLabel: activeVariant.riskLabel,
          riskNotes: activeVariant.riskNotes,
          action: activeVariant.action,
        }
    : null
  const d = shown ?? current

  const positive = (d?.profit ?? 0) >= 0
  const costTotal = (d?.cost ?? 0) * qty
  const valueTotal = (d?.value ?? 0) * qty
  const profitTotal = (d?.profit ?? 0) * qty
  const outputUnits = qty * (d?.amount ?? 1)
  const qtyWord = (value: number) => plural(value, 'партия', 'партии', 'партий')

  const expenseRows = (() => {
    if (!d || isFlip) return [] as ExpenseRow[]
    const rows: ExpenseRow[] = []
    const cost = d.cost * qty
    if (d.recipe.price > 0) {
      const sum = d.recipe.price * qty
      rows.push({
        key: 'recipe',
        kind: 'recipe',
        name: d.recipe.name,
        icon: d.recipe.icon,
        amount: qty,
        price: d.recipe.price,
        sum,
        share: cost > 0 ? sum / cost : 0,
        detail: `${formatNum(qty)} × ${formatPrice(d.recipe.price)}`,
        priceMode: null,
        marketPrice: null,
        craftPrice: null,
        craft: null,
      })
    }
    for (const row of d.materials) {
      const amount = row.amount * qty
      const sum = row.sum * qty
      rows.push({
        key: `material:${row.name}:${row.price}`,
        kind: 'material',
        name: row.name,
        icon: row.icon,
        amount,
        price: row.price,
        sum,
        share: cost > 0 ? sum / cost : 0,
        detail: `${formatNum(amount)} × ${formatPrice(row.price)}`,
        priceMode: row.priceMode,
        marketPrice: row.marketPrice,
        craftPrice: row.craftPrice,
        craft: row.craft,
      })
    }
    if (d.adena > 0) {
      const sum = d.adena * qty
      rows.push({
        key: 'adena',
        kind: 'adena',
        name: 'Адена за крафт',
        icon: null,
        amount: qty,
        price: d.adena,
        sum,
        share: cost > 0 ? sum / cost : 0,
        detail: 'плата NPC за крафт',
        priceMode: null,
        marketPrice: null,
        craftPrice: null,
        craft: null,
      })
    }
    return rows.sort((a, b) => b.sum - a.sum)
  })()
  const topExpense = expenseRows[0] ?? null
  const craftRows = expenseRows.flatMap((row) =>
    row.priceMode === 'craft' && row.craft ? [{ key: row.key, craft: row.craft }] : [],
  )
  const hasCraftPaths = craftRows.length > 0
  const collapseAllPaths = () => {
    const next = new Set<string>()
    for (const row of craftRows) {
      next.add(row.key)
      for (const key of craftPathKeys(row.craft, row.key)) next.add(key)
    }
    setCollapsedPaths(next)
  }
  const expandAllPaths = () => setCollapsedPaths(new Set())

  const optionFirst = costTotal
  const optionSecond = valueTotal
  const maxOption = Math.max(optionFirst, optionSecond, 1)
  const firstIsBest = Boolean(
    isFlip || (d && d.cost <= d.value * d.chance),
  )

  const vsLabels = isFlip
    ? {
        first: 'Купить сейчас',
        second: 'Продать после флипа',
        firstSub: 'спред рынка',
        secondSub: 'цена продажи',
      }
    : d?.type === 'process'
      ? {
          first: 'Переработать',
          second: 'Купить готовое',
          firstSub: 'сырьё на руках',
          secondSub: 'без переработки',
        }
      : {
          first: 'Скрафтить',
          second: 'Купить готовое',
          firstSub: 'нужны ингредиенты',
          secondSub: 'сразу без риска',
        }

  const handleCraft = () => {
    if (!d || isFlip) return
    const list = craftRecipesByOutput.get(d.outputId) ?? []
    const preferred = activeVariant?.recipe.id ?? d.recipe.id
    const recipeId =
      preferred != null && list.some((row) => row.id === preferred)
        ? preferred
        : list[0]?.id ?? null
    if (recipeId == null) {
      notify('Для этого предмета нет рецепта в крафте', 'ошибка')
      return
    }
    notify(`«${d.name}» добавлен в крафт`)
    onOpenCraft(recipeId)
  }

  return (
    <div className="an-view an-view-b">
      <div className="view-head mk-view-head an-head">
        <div className="view-actions affil">{viewSwitch}</div>
      </div>

      <div className="an-page an-page-b">
        <div className="an-b-body">
          <aside className="panel an-panel an-b-list">
            <div className="panel-head">
              <h2>Возможности</h2>
              <span className="count">{filtered.length}</span>
            </div>
            <div className="an-b-tools">
              <div className="search">
                <IconSearch />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Поиск предмета"
                  autoComplete="off"
                  aria-label="Поиск возможности"
                />
              </div>
              <div className="seg seg-sm">
                {FILTERS.map((row) => (
                  <button
                    key={row.key}
                    type="button"
                    className={filter === row.key ? 'on' : ''}
                    onClick={() => setFilter(row.key)}
                  >
                    {row.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="an-b-items">
              {filtered.map((row) => {
                const inPlan = planned.has(row.key)
                return (
                  <button
                    key={row.key}
                    type="button"
                    className={`an-b-item${row.key === current?.key ? ' on' : ''}${inPlan ? ' is-planned' : ''}`}
                    onClick={() => {
                      setSelectedKey(row.key)
                      setQty(1)
                    }}
                  >
                    <MarketIcon item={null} icon={row.icon} name={row.name} />
                    <span className="an-bi-main">
                      <span className="an-bi-name">{row.name}</span>
                      <span className="an-bi-sub">
                        {TYPE_LABEL[row.type]}
                        <span>·</span>
                        {row.categoryLabel}
                      </span>
                    </span>
                    <span className="an-bi-right">
                      {inPlan && (
                        <span className="an-bi-plan" title="Добавлено в план">
                          в плане
                        </span>
                      )}
                      <span className={`an-bi-profit ${row.profit >= 0 ? 'up' : 'down'}`}>
                        {formatSignedMoney(row.profit)}
                      </span>
                      <span className="an-bi-margin">{formatPct(row.margin)}</span>
                    </span>
                  </button>
                )
              })}
              {!filtered.length && <div className="an-empty">Ничего не найдено</div>}
            </div>
          </aside>

          <section className="panel an-panel an-b-detail">
            {current && d ? (
              <div className="an-detail">
                <div className="an-detail-head">
                  <MarketIcon item={null} icon={current.icon} name={current.name} size="xl" />
                  <div className="an-detail-title">
                    <div className="an-detail-crumbs">
                      {TYPE_LABEL[current.type]}
                      <i />
                      {current.categoryLabel}
                      <i />
                      {isFlip ? 'перепродажа' : d.recipe.name}
                    </div>
                    <h1>{current.name}</h1>
                    <div className="an-detail-meta">
                      <GradeTag grade={current.grade} />
                      {isFlip ? (
                        <Chip tone="gold">флип</Chip>
                      ) : d.chance < 1 ? (
                        <Chip tone="gold">шанс {Math.round(d.chance * 100)}%</Chip>
                      ) : (
                        <Chip tone="craft">шанс 100%</Chip>
                      )}
                      {!isFlip && (
                        <Chip>
                          {d.ingredientCount}{' '}
                          {d.ingredientCount === 1
                            ? 'ингредиент'
                            : d.ingredientCount >= 2 && d.ingredientCount <= 4
                              ? 'ингредиента'
                              : 'ингредиентов'}
                        </Chip>
                      )}
                      <Liquidity value={current.liquidity} />
                      <Chip>обновлений {formatNum(current.volume)}/нед</Chip>
                      <Risk score={d.riskScore} label={d.riskLabel} />
                      <ActionChip action={d.action} />
                      {offListDeal && <Chip tone="dim">вне списка</Chip>}
                    </div>
                  </div>
                  <div className="an-detail-actions">
                    <button
                      type="button"
                      className={`gold-btn${planned.has(current.key) ? ' is-planned' : ''}`}
                      onClick={togglePlan}
                    >
                      <IconBolt />
                      {planned.has(current.key) ? 'В плане' : 'В план'}
                    </button>
                    {!isFlip && (
                      <button
                        type="button"
                        className="gold-btn craft-btn"
                        onClick={handleCraft}
                        title="Добавить предмет в план крафта"
                      >
                        <IconAnvil />
                        В крафт
                      </button>
                    )}
                  </div>
                  <div className="an-qty an-detail-qty">
                    <span className="an-qty-label">{isFlip ? 'Лоты' : 'Партии'}</span>
                    <div
                      className="an-qty-btns"
                      role="group"
                      aria-label={isFlip ? 'Количество лотов' : 'Количество партий'}
                    >
                      {QTY_OPTIONS.map((value) => (
                        <button
                          key={value}
                          type="button"
                          className={value === qty ? 'on' : ''}
                          aria-pressed={value === qty}
                          onClick={() => setQty(value)}
                        >
                          {value}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="an-detail-hero">
                    <span>{isFlip ? 'Прибыль со сделки' : 'Прибыль с партии'}</span>
                    <b className={positive ? 'up' : 'down'}>
                      {formatSignedMoney(profitTotal)}
                    </b>
                    <span className="an-hero-margin">
                      маржа {formatPctPlain(d.margin)}
                      {!isFlip &&
                        ` · ${formatNum(outputUnits)} ${plural(
                          outputUnits,
                          'единица',
                          'единицы',
                          'единиц',
                        )}`}
                    </span>
                  </div>
                </div>

                {!isFlip && variants.length > 1 && (
                  <section className="an-subpanel an-recipes-panel">
                    <h3>
                      Рецепты <span className="count">{variants.length}</span>
                      <span className="spacer" />
                      <span className="an-recipes-hint">
                        переключение меняет себестоимость, шанс и риск
                      </span>
                    </h3>
                    <div className="an-recipes" role="tablist" aria-label="Рецепты предмета">
                      {variants.map((variant) => {
                        const on = variant.key === activeVariant?.key
                        return (
                          <button
                            key={variant.key}
                            type="button"
                            role="tab"
                            aria-selected={on}
                            className={`an-recipe-opt${on ? ' on' : ''}`}
                            onClick={() => {
                              setVariantKey(variant.key)
                              setCollapsedPaths(new Set())
                            }}
                          >
                            <span className="an-recipe-opt-top">
                              <b>{variant.recipe.name}</b>
                              <span
                                className={`an-recipe-chance${variant.chance < 1 ? ' is-risk' : ''}`}
                              >
                                {Math.round(variant.chance * 100)}%
                              </span>
                            </span>
                            <span className="an-recipe-opt-meta">
                              <span>себестоимость {formatMoney(variant.cost * qty)}</span>
                              <span className={variant.profit >= 0 ? 'up' : 'down'}>
                                {formatSignedMoney(variant.profit * qty)} · {formatPctPlain(variant.margin)}
                              </span>
                              <span className={`an-recipe-risk risk-${variant.riskScore}`}>
                                риск: {variant.riskLabel}
                              </span>
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </section>
                )}

                <div className="an-kpis an-kpis-4 an-detail-kpis">
                  <Stat
                    label={isFlip ? 'Купить' : 'Вложить'}
                    value={formatMoney(costTotal)}
                    sub={
                      isFlip
                        ? 'цена закупки'
                        : qty > 1
                          ? `себестоимость · ${qty} ${qtyWord(qty)}`
                          : 'себестоимость партии'
                    }
                  />
                  <Stat
                    label={isFlip ? 'Продать' : 'Рынок'}
                    value={formatMoney(valueTotal)}
                    sub={isFlip ? 'цена выставления' : 'если продать сейчас'}
                  />
                  <Stat
                    label="Прибыль"
                    value={formatSignedMoney(profitTotal)}
                    sub={
                      isFlip
                        ? 'цена продажи минус закупка'
                        : d.chance < 1
                          ? `шанс ${Math.round(d.chance * 100)}% · ожидаемая`
                          : 'за вычетом всех затрат'
                    }
                    tone={positive ? 'up' : 'down'}
                  />
                  <Stat
                    label="Маржа"
                    value={formatPct(d.margin)}
                    sub="к вложению"
                    tone={positive ? 'up' : 'down'}
                  />
                </div>

                <div className="an-detail-grid">
                  <section className="an-subpanel">
                    <h3>{isFlip ? 'Экономика флипа' : 'Экономика партии'}</h3>
                    {isFlip ? (
                      <>
                        <div className="an-econ-rows">
                          <div className="an-econ-row">
                            <i style={{ background: 'var(--an-blue)' }} />
                            <span>Купить сейчас</span>
                            <b>{formatMoney(costTotal)}</b>
                            <small>−{formatPctPlain(1 - d.cost / d.value, 1)}</small>
                          </div>
                          <div className="an-econ-row">
                            <i style={{ background: 'var(--accent)' }} />
                            <span>Выставить</span>
                            <b>{formatMoney(valueTotal)}</b>
                            <small>100%</small>
                          </div>
                          <div className="an-econ-row">
                            <i style={{ background: 'var(--ok)' }} />
                            <span>Прибыль</span>
                            <b className="up">{formatSignedMoney(profitTotal)}</b>
                            <small>{formatPctPlain(d.margin)}</small>
                          </div>
                        </div>
                        <div className="an-econ-sum">
                          <span>Безубыток</span>
                          <b>{formatMoney(costTotal)}</b>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="an-stack an-stack-rows">
                          {expenseRows.map((row) => (
                            <i
                              key={row.key}
                              className={`seg seg-${row.kind}`}
                              style={{ width: `${Math.max(0, row.share * 100)}%` }}
                              title={`${row.name}: ${formatMoney(row.sum)} · ${formatPctPlain(row.share, 1)} себестоимости`}
                            />
                          ))}
                        </div>
                        <div className="an-econ-rows an-econ-detail-rows">
                          {expenseRows.map((row, index) => (
                            <div
                              className={`an-econ-row${index === 0 ? ' is-top' : ''}`}
                              key={row.key}
                              title={`${row.name}: ${formatMoney(row.sum)} · ${formatPctPlain(row.share, 1)} себестоимости`}
                            >
                              <i className={`dot dot-${row.kind}`} />
                              <span className="an-econ-name">
                                <span>{row.name}</span>
                                <small>{row.detail}</small>
                              </span>
                              <b>{formatMoney(row.sum)}</b>
                              <small className="an-econ-share">
                                {formatPctPlain(row.share, 0)}
                              </small>
                            </div>
                          ))}
                          {!expenseRows.length && (
                            <div className="an-empty">Состав не рассчитан</div>
                          )}
                        </div>
                        <div className="an-econ-totals">
                          <div>
                            <span>Себестоимость партии</span>
                            <b>{formatMoney(costTotal)}</b>
                          </div>
                          <div>
                            <span>Выручка при успехе</span>
                            <b>{formatMoney(valueTotal)}</b>
                          </div>
                          <div>
                            <span>
                              Ожидаемая выручка
                              {d.chance < 1 && ` · ${Math.round(d.chance * 100)}%`}
                            </span>
                            <b>{formatMoney(valueTotal * d.chance)}</b>
                          </div>
                          <div>
                            <span>Безубыточная цена</span>
                            <b>
                              {formatMoney(
                                costTotal / Math.max(0.0001, d.chance * d.amount),
                              )}
                            </b>
                          </div>
                        </div>
                        <div className="an-econ-sum an-econ-main">
                          <span>Главный расход</span>
                          <b
                            title={
                              topExpense
                                ? `${topExpense.name} — ${formatMoney(topExpense.sum)} (${formatPctPlain(topExpense.share, 1)})`
                                : ''
                            }
                          >
                            {topExpense
                              ? `${topExpense.name} · ${formatMoney(topExpense.sum)} · ${formatPctPlain(topExpense.share, 0)}`
                              : '—'}
                          </b>
                        </div>
                        <div className="an-econ-sum an-econ-profit">
                          <span>Прибыль с партии</span>
                          <b className={positive ? 'up' : 'down'}>
                            {formatSignedMoney(profitTotal)} · {formatPctPlain(d.margin)}
                            <small className="an-econ-units">
                              {' '}· {formatNum(outputUnits)} шт.
                            </small>
                          </b>
                        </div>
                      </>
                    )}
                  </section>

                  <section className="an-subpanel an-decision">
                    <h3>Что выгоднее</h3>
                    <div className={`an-vs-option${firstIsBest ? ' best' : ''}`}>
                      <div className="an-vs-top">
                        <span>{vsLabels.first}</span>
                        <span className="an-vs-price">{formatMoney(optionFirst)}</span>
                      </div>
                      <div className="an-vs-sub">
                        {vsLabels.firstSub}
                        {!isFlip &&
                          ` · ${
                            d.chance < 1
                              ? `шанс ${Math.round(d.chance * 100)}%`
                              : '100% результат'
                          }`}
                      </div>
                      <div className="an-vs-track">
                        <i style={{ width: `${(optionFirst / maxOption) * 100}%` }} />
                      </div>
                    </div>
                    <div className="an-vs-option">
                      <div className="an-vs-top">
                        <span>{vsLabels.second}</span>
                        <span className="an-vs-price">{formatMoney(optionSecond)}</span>
                      </div>
                      <div className="an-vs-sub">{vsLabels.secondSub}</div>
                      <div className="an-vs-track">
                        <i style={{ width: `${(optionSecond / maxOption) * 100}%` }} />
                      </div>
                    </div>
                    <div className={`an-risk-box risk-${d.riskScore}`}>
                      <div className="an-risk-head">
                        <Risk score={d.riskScore} label={d.riskLabel} />
                        <span>{isFlip ? 'риск флипа' : 'риск выбранного рецепта'}</span>
                      </div>
                      <ul>
                        {d.riskNotes.map((note) => (
                          <li key={note}>{note}</li>
                        ))}
                      </ul>
                    </div>

                    {isFlip ? (
                      <div className="an-decision-block an-why">
                        <h3>Почему это работает</h3>
                        <ul>
                          {whyList(d, qty).map((row) => (
                            <li key={row} dangerouslySetInnerHTML={{ __html: row }} />
                          ))}
                        </ul>
                      </div>
                    ) : (
                      <div className="an-decision-block an-ings">
                        <h3>
                          Состав <span className="count">{expenseRows.length}</span>
                          {hasCraftPaths && (
                            <span className="an-ings-tools">
                              <button type="button" onClick={collapseAllPaths}>
                                Свернуть
                              </button>
                              <button type="button" onClick={expandAllPaths}>
                                Развернуть
                              </button>
                            </span>
                          )}
                          <span className="spacer" />
                          <span
                            className="an-mut"
                            style={{
                              textTransform: 'none',
                              letterSpacing: 0,
                              fontSize: 8,
                            }}
                          >
                            доля в себестоимости
                          </span>
                        </h3>
                        <div className="an-ings-scroll">
                          <div className="an-ing-head">
                            <span>Ингредиент</span>
                            <span>Кол-во</span>
                            <span>Цена</span>
                            <span>Сумма</span>
                            <span>Доля</span>
                          </div>
                          {expenseRows.map((row) => {
                            const mode =
                              row.kind === 'material' && row.priceMode
                                ? row.priceMode
                                : null
                            const nested =
                              row.priceMode === 'craft' && row.craft ? row.craft : null
                            const attempts = nested
                              ? row.amount / (nested.amount * nested.chance)
                              : 0
                            const pathOpen = !collapsedPaths.has(row.key)
                            return (
                              <Fragment key={row.key}>
                                <div className="an-ing-row">
                                  <span className="an-ing-name">
                                    <MarketIcon item={null} icon={row.icon} name={row.name} />
                                    <span className="an-ing-label">{row.name}</span>
                                    {mode && (
                                      <span
                                        className={`an-ing-mode is-${mode}`}
                                        title={
                                          row.priceMode === 'craft'
                                            ? `Дешевле скрафтить${
                                                row.marketPrice != null
                                                  ? `: на рынке ${formatPrice(row.marketPrice)}`
                                                  : ''
                                              }${
                                                row.craftPrice != null
                                                  ? ` · крафт ${formatPrice(row.craftPrice)}`
                                                  : ''
                                              }`
                                            : `Дешевле купить${
                                                row.craftPrice != null
                                                  ? ` · крафт ${formatPrice(row.craftPrice)}`
                                                  : ''
                                              }`
                                        }
                                      >
                                        {MODE_LABEL[mode]}
                                      </span>
                                    )}
                                  </span>
                                  <span className="qty">×{formatQty(row.amount)}</span>
                                  <span className="sum">{formatPrice(row.price)}</span>
                                  <span className="sum">{formatMoney(row.sum)}</span>
                                  <span className="share">
                                    <span className="track">
                                      <i style={{ width: `${Math.max(2, row.share * 100)}%` }} />
                                    </span>
                                    <b>{formatPctPlain(row.share, 0)}</b>
                                  </span>
                                </div>
                                {nested && (
                                  <div
                                    className={`an-craft-path${pathOpen ? ' is-open' : ''}`}
                                  >
                                    <button
                                      type="button"
                                      className="an-craft-caption"
                                      aria-expanded={pathOpen}
                                      aria-label={
                                        pathOpen
                                          ? `Свернуть путь крафта «${row.name}»`
                                          : `Развернуть путь крафта «${row.name}»`
                                      }
                                      onClick={() => togglePath(row.key)}
                                    >
                                      <span className="an-craft-chevron">
                                        <IconChevron />
                                      </span>
                                      <span>Крафт «{row.name}»</span>
                                      <span className="an-mut">
                                        {formatQty(row.amount)} шт. ·{' '}
                                        {formatQty(attempts)} попыток
                                      </span>
                                    </button>
                                    {pathOpen && (
                                      <CraftPath
                                        craft={nested}
                                        factor={attempts}
                                        depth={0}
                                        pathKey={row.key}
                                        collapsed={collapsedPaths}
                                        onToggle={togglePath}
                                      />
                                    )}
                                  </div>
                                )}
                              </Fragment>
                            )
                          })}
                          {!expenseRows.length && (
                            <div className="an-empty">Состав не рассчитан</div>
                          )}
                        </div>
                      </div>
                    )}
                  </section>
                </div>

                <section className="an-subpanel an-chart-panel an-chart-panel-wide">
                  <div className="an-chart-tools">
                    <h3 style={{ margin: 0 }}>
                      Цена за {chartPeriod} {plural(chartPeriod, 'день', 'дня', 'дней')}
                    </h3>
                    <span className="spacer" />
                    <div className="seg seg-sm">
                      {CHART_PERIODS.map((value) => (
                        <button
                          key={value}
                          type="button"
                          className={chartPeriod === value ? 'on' : ''}
                          onClick={() => setChartPeriod(value)}
                        >
                          {value}д
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="an-chart-legend">
                    <span>
                      <i style={{ background: 'var(--accent)' }} />
                      продажа
                    </span>
                    {current.buy != null && (
                      <span>
                        <i style={{ background: 'var(--an-blue)' }} />
                        закупка {formatMoney(current.buy)}
                      </span>
                    )}
                  </div>
                  <div className="an-chart-scroll">
                    <LineChart
                      series={[
                        {
                          key: 'sale',
                          color: 'var(--accent)',
                          values: current.history,
                        },
                        ...(current.buy != null
                          ? [
                              {
                                key: 'buy',
                                color: 'var(--an-blue)',
                                values: current.history.map(() => current.buy),
                                opacity: 0.7,
                              },
                            ]
                          : []),
                      ]}
                      labels={analytics.labels}
                      period={chartPeriod}
                      height={210}
                      width={760}
                      ariaLabel={`Цена ${current.name} за ${chartPeriod} ${plural(
                        chartPeriod,
                        'день',
                        'дня',
                        'дней',
                      )}`}
                    />
                  </div>
                </section>
              </div>
            ) : (
              <div className="an-empty an-empty-detail">
                Нет рассчитанных сделок. Добавьте цены на ингредиенты и готовые
                предметы в разделе «Цены».
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
