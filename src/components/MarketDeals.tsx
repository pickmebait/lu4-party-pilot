/*
 * Вид «Возможности» в разделе «Рынок».
 *
 * Макет B «Сделка»: слева список крафтов, переработки и флипов, справа
 * master-detail с экономикой, сравнением «купить или крафтить», количеством
 * партий и графиком цены. Все суммы пересчитываются по текущим ценам пати.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  formatDateTime,
  type MarketData,
  type PriceMap,
} from '@/lib/market'
import {
  computeMarketAnalytics,
  dealForItem,
  formatMoney,
  formatNum,
  formatPct,
  formatPctPlain,
  formatPrice,
  formatSignedMoney,
  type Deal,
  type DealFocus,
  type DealType,
} from '@/lib/market-analytics'
import {
  ActionChip,
  Chip,
  GradeTag,
  IconAnvil,
  IconBolt,
  IconInfo,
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
}

const FILTERS: { key: DealFilter; label: string }[] = [
  { key: 'all', label: 'Все' },
  { key: 'craft', label: 'Крафт' },
  { key: 'process', label: 'Переработка' },
  { key: 'flip', label: 'Флип' },
]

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

function whyList(item: Deal): string[] {
  if (item.type === 'flip') {
    return [
      `Спред <b>${formatPctPlain(item.spread)}</b>: купить за ${formatMoney(item.cost)}, продать за ${formatMoney(item.value)}.`,
      `Комиссия рынка <b>${formatMoney(item.fee)}</b> уже учтена в прибыли ${formatSignedMoney(item.profit)}.`,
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
    `Себестоимость <b>${formatMoney(item.cost)}</b> ниже рынка на <b>${formatMoney(item.value - item.cost)}</b> — маржа ${formatPctPlain(item.margin)}.`,
    main
      ? `Главный расход — <b>${main.name}</b>: ${formatPctPlain(main.share)} себестоимости.`
      : '',
    `Ликвидность <b>${item.liquidity}/5</b>, обновлений ${formatNum(item.volume)}/нед; цена за 7 дней ${formatPct(item.trend7)}.`,
    item.chance < 1
      ? `Шанс успеха <b>${Math.round(item.chance * 100)}%</b>; ожидаемая выручка ${formatMoney(item.value * item.chance)}.`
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
  viewSwitch: React.ReactNode
  focus: DealFocus | null
  notify: (text: string, kind?: 'сделано' | 'ошибка') => void
  onOpenCraft: (recipeId: number) => void
}) {
  const analytics = useMemo(() => computeMarketAnalytics(data, prices), [data, prices])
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
  const [chartPeriod, setChartPeriod] = useState<30 | 90>(30)
  const [planned, setPlanned] = useState<Set<string>>(readPlan)
  const [variantKey, setVariantKey] = useState<string | null>(null)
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
  }, [current?.key])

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

  const expenseRows = (() => {
    if (!d || isFlip) return [] as ExpenseRow[]
    const rows: ExpenseRow[] = []
    const cost = d.cost
    if (d.recipe.price > 0) {
      rows.push({
        key: 'recipe',
        kind: 'recipe',
        name: d.recipe.name,
        icon: d.recipe.icon,
        amount: 1,
        price: d.recipe.price,
        sum: d.recipe.price,
        share: cost > 0 ? d.recipe.price / cost : 0,
        detail: `1 × ${formatPrice(d.recipe.price)}`,
      })
    }
    for (const row of d.materials) {
      rows.push({
        key: `material:${row.name}:${row.price}`,
        kind: 'material',
        name: row.name,
        icon: row.icon,
        amount: row.amount,
        price: row.price,
        sum: row.sum,
        share: cost > 0 ? row.sum / cost : 0,
        detail: `${formatNum(row.amount)} × ${formatPrice(row.price)}`,
      })
    }
    if (d.adena > 0) {
      rows.push({
        key: 'adena',
        kind: 'adena',
        name: 'Адена за крафт',
        icon: null,
        amount: 1,
        price: d.adena,
        sum: d.adena,
        share: cost > 0 ? d.adena / cost : 0,
        detail: 'плата NPC за крафт',
      })
    }
    return rows.sort((a, b) => b.sum - a.sum)
  })()
  const topExpense = expenseRows[0] ?? null

  const optionFirst = d?.cost ?? 0
  const optionSecond = d
    ? d.type === 'flip'
      ? d.value - d.fee
      : d.value
    : 0
  const maxOption = Math.max(optionFirst, optionSecond, 1)
  const firstIsBest = Boolean(
    isFlip || (d && d.cost <= d.value * d.chance),
  )

  const vsLabels = isFlip
    ? {
        first: 'Купить сейчас',
        second: 'Продать после флипа',
        firstSub: 'спред рынка',
        secondSub: 'после комиссии 2%',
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
        <span className="an-head-note">
          <b>Возможности</b> · крафт, переработка и флипы по текущим ценам
        </span>
        <span className="an-head-spacer" />
        <span className="an-updated">
          {analytics.counts.craftPositive} крафтов · {analytics.counts.processPositive} переработок ·{' '}
          {analytics.counts.flipCount} флипов
        </span>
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
                  <div className="an-detail-hero">
                    <span>{isFlip ? 'Прибыль со сделки' : 'Прибыль с партии'}</span>
                    <b className={positive ? 'up' : 'down'}>
                      {formatSignedMoney(d.profit)}
                    </b>
                    <span className="an-hero-margin">
                      маржа {formatPctPlain(d.margin)}
                    </span>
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
                            onClick={() => setVariantKey(variant.key)}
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
                              <span>себестоимость {formatMoney(variant.cost)}</span>
                              <span className={variant.profit >= 0 ? 'up' : 'down'}>
                                {formatSignedMoney(variant.profit)} · {formatPctPlain(variant.margin)}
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
                    value={formatMoney(d.cost)}
                    sub={isFlip ? 'цена закупки' : 'себестоимость партии'}
                  />
                  <Stat
                    label={isFlip ? 'Продать' : 'Рынок'}
                    value={formatMoney(d.value)}
                    sub={isFlip ? 'цена выставления' : 'если продать сейчас'}
                  />
                  {isFlip ? (
                    <Stat
                      label="Комиссия 2%"
                      value={formatMoney(current.fee)}
                      sub="удерживает рынок"
                    />
                  ) : (
                    <Stat
                      label="Прибыль"
                      value={formatSignedMoney(d.profit)}
                      sub={
                        d.chance < 1
                          ? `шанс ${Math.round(d.chance * 100)}% · ожидаемая`
                          : 'за вычетом всех затрат'
                      }
                      tone={positive ? 'up' : 'down'}
                    />
                  )}
                  {isFlip ? (
                    <Stat
                      label="Прибыль"
                      value={formatSignedMoney(d.profit)}
                      sub="после комиссии"
                      tone={positive ? 'up' : 'down'}
                    />
                  ) : (
                    <Stat
                      label="Маржа"
                      value={formatPct(d.margin)}
                      sub="к вложению"
                      tone={positive ? 'up' : 'down'}
                    />
                  )}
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
                            <b>{formatMoney(d.cost)}</b>
                            <small>−{formatPctPlain(1 - d.cost / d.value, 1)}</small>
                          </div>
                          <div className="an-econ-row">
                            <i style={{ background: 'var(--accent)' }} />
                            <span>Выставить</span>
                            <b>{formatMoney(d.value)}</b>
                            <small>100%</small>
                          </div>
                          <div className="an-econ-row">
                            <i style={{ background: 'var(--err)' }} />
                            <span>Комиссия рынка</span>
                            <b>{formatMoney(current.fee)}</b>
                            <small>2%</small>
                          </div>
                          <div className="an-econ-row">
                            <i style={{ background: 'var(--ok)' }} />
                            <span>Чистая прибыль</span>
                            <b className="up">{formatSignedMoney(d.profit)}</b>
                            <small>{formatPctPlain(d.margin)}</small>
                          </div>
                        </div>
                        <div className="an-econ-sum">
                          <span>Безубыток</span>
                          <b>{formatMoney(d.cost / 0.98)}</b>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="an-stack an-stack-rows" aria-hidden="true">
                          {expenseRows.map((row) => (
                            <i
                              key={row.key}
                              className={`seg seg-${row.kind}`}
                              style={{ width: `${Math.max(0, row.share * 100)}%` }}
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
                            <b>{formatMoney(d.cost)}</b>
                          </div>
                          <div>
                            <span>Выручка при успехе</span>
                            <b>{formatMoney(d.value)}</b>
                          </div>
                          <div>
                            <span>
                              Ожидаемая выручка
                              {d.chance < 1 && ` · ${Math.round(d.chance * 100)}%`}
                            </span>
                            <b>{formatMoney(d.value * d.chance)}</b>
                          </div>
                          <div>
                            <span>Безубыточная цена</span>
                            <b>
                              {formatMoney(
                                d.cost / Math.max(0.0001, d.chance * d.amount),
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
                        <div className="an-econ-sum">
                          <span>Прибыль с партии</span>
                          <b className={positive ? 'up' : 'down'}>
                            {formatSignedMoney(d.profit)} · {formatPctPlain(d.margin)}
                          </b>
                        </div>
                      </>
                    )}
                  </section>

                  <section className="an-subpanel">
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
                    <div className={`an-vs-option${!firstIsBest ? ' best' : ''}`}>
                      <div className="an-vs-top">
                        <span>{vsLabels.second}</span>
                        <span className="an-vs-price">{formatMoney(optionSecond)}</span>
                      </div>
                      <div className="an-vs-sub">{vsLabels.secondSub}</div>
                      <div className="an-vs-track">
                        <i style={{ width: `${(optionSecond / maxOption) * 100}%` }} />
                      </div>
                    </div>
                    <div className="an-vs-delta">
                      <span>
                        {positive
                          ? isFlip
                            ? 'чистыми'
                            : 'экономия'
                          : 'переплата'}
                      </span>
                      <b className={positive ? 'up' : 'down'}>
                        {formatSignedMoney(d.profit)} · {formatPctPlain(d.margin)}
                      </b>
                    </div>
                    <div className="an-qty">
                      <span className="an-qty-label">{isFlip ? 'Лотов' : 'Партий'}</span>
                      <div className="an-qty-btns">
                        {[1, 2, 3, 5].map((value) => (
                          <button
                            key={value}
                            type="button"
                            className={value === qty ? 'on' : ''}
                            onClick={() => setQty(value)}
                          >
                            {value}
                          </button>
                        ))}
                      </div>
                      <span className="an-qty-total">
                        {formatSignedMoney(d.profit * qty)}{' '}
                        <span className="an-mut">· {formatMoney(d.cost * qty)}</span>
                      </span>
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
                  </section>
                </div>

                <div className="an-detail-cols">
                  <section className="an-subpanel an-chart-panel">
                    <div className="an-chart-tools">
                      <h3 style={{ margin: 0 }}>Цена за 90 дней</h3>
                      <span className="spacer" />
                      <div className="seg seg-sm">
                        <button
                          type="button"
                          className={chartPeriod === 30 ? 'on' : ''}
                          onClick={() => setChartPeriod(30)}
                        >
                          30д
                        </button>
                        <button
                          type="button"
                          className={chartPeriod === 90 ? 'on' : ''}
                          onClick={() => setChartPeriod(90)}
                        >
                          90д
                        </button>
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
                        height={190}
                        width={620}
                        ariaLabel={`Цена ${current.name} за 90 дней`}
                      />
                    </div>
                  </section>

                  {isFlip ? (
                    <section className="an-subpanel an-why">
                      <h3>Почему это работает</h3>
                      <ul>
                        {whyList(current).map((row) => (
                          <li key={row} dangerouslySetInnerHTML={{ __html: row }} />
                        ))}
                      </ul>
                    </section>
                  ) : (
                    <section className="an-subpanel an-ings">
                      <h3>
                        Состав <span className="count">{expenseRows.length}</span>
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
                        {expenseRows.map((row) => (
                          <div className="an-ing-row" key={row.key}>
                            <span className="an-ing-name">
                              <MarketIcon item={null} icon={row.icon} name={row.name} />
                              <span>{row.name}</span>
                            </span>
                            <span className="qty">×{formatNum(row.amount)}</span>
                            <span className="sum">{formatPrice(row.price)}</span>
                            <span className="sum">{formatMoney(row.sum)}</span>
                            <span className="share">
                              <span className="track">
                                <i style={{ width: `${Math.max(2, row.share * 100)}%` }} />
                              </span>
                              <b>{formatPctPlain(row.share, 0)}</b>
                            </span>
                          </div>
                        ))}
                        {!expenseRows.length && (
                          <div className="an-empty">Состав не рассчитан</div>
                        )}
                      </div>
                    </section>
                  )}
                </div>

                {!isFlip && (
                  <div className="an-detail-note">
                    <IconInfo />
                    <span>
                      Стоимость партии и прибыль пересчитываются по текущим ценам.
                      Если крафт уходит в минус, выгоднее купить готовый предмет —
                      это видно по кнопке действия и сигналу маржи.
                    </span>
                  </div>
                )}

                <div className="an-detail-foot">
                  <span className="an-mut">
                    Расчёт на {formatDateTime(Date.now())}. Цены берутся из базы пати.
                  </span>
                </div>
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
