/*
 * Вид «Аналитика» в разделе «Рынок».
 *
 * Макет C «Тренды»: индекс, график/таблица движений, тепловая карта, спрос и
 * движения недели. Вместо блока «Прогноз» из мокапа стоит блок «Сигналы» из
 * варианта A: он подсказывает, что делать сейчас, и ведёт в «Возможности».
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { MarketData, PriceMap } from '@/lib/market'
import { useTokenTimeZone } from '@/lib/store'
import {
  computeMarketAnalytics,
  formatOne,
  formatPct,
  formatPrice,
  formatNum,
  type DealType,
  type Signal,
  type TrendRow,
} from '@/lib/market-analytics'
import {
  ActionChip,
  IconAnvil,
  IconArrow,
  IconBolt,
  IconChart,
  IconCoins,
  IconFlask,
  LineChart,
  MarketIcon,
  Sparkline,
} from './MarketWidgets'
import { plural } from '@/lib/util'

const PERIODS = [
  { key: 7, label: '7д' },
  { key: 30, label: '30д' },
  { key: 90, label: '90д' },
] as const

const TREND_FILTERS = [
  { key: 'all', label: 'Все' },
  { key: 'resources', label: 'Ресурсы' },
  { key: 'equipment', label: 'Экипировка' },
  { key: 'recipes', label: 'Рецепты' },
  { key: 'consumables', label: 'Расходники' },
] as const

type TrendFilter = (typeof TREND_FILTERS)[number]['key']

const KIND_LABEL: Record<Signal['kind'], string> = {
  craft: 'Крафт',
  process: 'Переработка',
  trend: 'Тренд',
  flip: 'Флип',
}

function changeOf(values: (number | null)[], days: number): number | null {
  const lastIndex = values.length - 1
  const last = values[lastIndex]
  if (last == null) return null
  const from = Math.max(0, lastIndex - days)
  let baseIndex = -1
  for (let index = from; index <= lastIndex; index += 1) {
    if (values[index] != null) {
      baseIndex = index
      break
    }
  }
  if (baseIndex < 0 || baseIndex >= lastIndex) return null
  const before = values[baseIndex]
  if (before == null || before <= 0) return null
  return last / before - 1
}

function toneClass(value: number | null): string {
  if (value == null) return 'flat'
  return value > 0.0005 ? 'up' : value < -0.0005 ? 'down' : 'flat'
}

function heatClass(change: number | null): string {
  if (change == null) return 'zero'
  const tone = change >= 0 ? 'up' : 'down'
  const level = Math.min(3, Math.max(1, Math.ceil(Math.abs(change) / 0.012)))
  return `${tone}-${level}`
}

function Kpi({
  label,
  value,
  sub,
  cls = '',
  icon,
  spark,
  tone = '',
}: {
  label: string
  value: ReactNode
  sub: ReactNode
  cls?: string
  icon: ReactNode
  spark?: ReactNode
  tone?: string
}) {
  return (
    <div className={`an-kpi ${cls}`}>
      <div className="an-kpi-top">
        <span>{label}</span>
        <i className="an-kpi-ico">{icon}</i>
      </div>
      <div className={`an-kpi-value ${tone}`}>{value}</div>
      <div className="an-kpi-sub">{sub}</div>
      {spark && <span className="an-kpi-spark">{spark}</span>}
    </div>
  )
}

export function MarketAnalyticsView({
  data,
  prices,
  viewSwitch,
  onOpenDeal,
}: {
  data: MarketData
  prices: PriceMap
  viewSwitch: ReactNode
  onOpenDeal: (itemId: number, type?: DealType) => void
}) {
  const tokenTz = useTokenTimeZone()
  const analytics = useMemo(
    () => computeMarketAnalytics(data, prices, Date.now(), tokenTz),
    [data, prices, tokenTz],
  )
  const [period, setPeriod] = useState<(typeof PERIODS)[number]['key']>(30)
  const [mode, setMode] = useState<'chart' | 'table'>('chart')
  const [visible, setVisible] = useState<Set<string>>(
    () => new Set(['index', 'mc', 'resources', 'enchant']),
  )
  const [trendFilter, setTrendFilter] = useState<TrendFilter>('all')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [pendingScroll, setPendingScroll] = useState<number | null>(null)

  useEffect(() => {
    if (pendingScroll == null || mode !== 'table') return
    const row = document.getElementById(`an-trend-${pendingScroll}`)
    row?.scrollIntoView({ block: 'nearest' })
    setPendingScroll(null)
  }, [mode, pendingScroll])

  const observed = analytics.observedDays
  const daysWord = (value: number) => plural(value, 'день', 'дня', 'дней')
  const weekDays = observed > 0 ? Math.min(7, observed) : 7
  const monthDays = observed > 0 ? Math.min(30, observed) : 30
  const activePeriod = observed > 0 ? Math.min(period, observed) : period

  const indexNow = analytics.index[analytics.index.length - 1]
  const masterCoin = data.items.find((item) => item.id === 4037) ?? null
  const mcStats = analytics.items.get(4037) ?? null
  const resources = analytics.categories.find((row) => row.key === 'resources')
  const consumables = analytics.categories.find((row) => row.key === 'consumables')
  const gainer = analytics.trends.gainers[0] ?? null
  const loser = analytics.trends.losers[0] ?? null
  const topResource =
    analytics.trends.rows
      .filter((row) => row.category === 'resources')
      .slice()
      .sort((a, b) => b.change7 - a.change7)[0] ?? null

  const chartSeries = [
    {
      key: 'index',
      label: 'Индекс',
      color: '#f4c84a',
      values: analytics.index,
      opacity: 1,
    },
    ...analytics.dynamics.map((category) => ({
      key: category.key,
      label: category.label,
      color: category.color,
      values: category.series,
      opacity: 0.8,
    })),
  ]
  const visibleChart = chartSeries.filter((row) => visible.has(row.key))
  const chartChange = changeOf(analytics.index, activePeriod)
  const selectedRow = analytics.trends.rows.find((row) => row.id === selectedId) ?? null

  const tableRows = analytics.trends.rows.filter(
    (row) => trendFilter === 'all' || row.category === trendFilter,
  )

  const toggleSeries = (key: string) => {
    setVisible((current) => {
      const next = new Set(current)
      if (next.has(key)) {
        if (next.size === 1) return current
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }

  const selectTrend = (row: TrendRow) => {
    setSelectedId(row.id)
    if (row.dealType) {
      onOpenDeal(row.id, row.dealType)
      return
    }
    setMode('table')
    setPendingScroll(row.id)
  }

  const openSignal = (signal: Signal) => {
    setSelectedId(signal.itemId)
    if (signal.dealType) {
      onOpenDeal(signal.itemId, signal.dealType)
      return
    }
    setMode('table')
    setTrendFilter('all')
    setPendingScroll(signal.itemId)
  }

  return (
    <div className="an-view an-view-c">
      <div className="view-head mk-view-head an-head">
        <div className="view-actions affil">{viewSwitch}</div>
      </div>

      <div className="an-page an-page-c">
        <div className="an-kpis an-kpis-6">
          <Kpi
            label="Индекс рынка"
            value={indexNow == null ? '—' : formatOne(indexNow)}
            sub={
              <>
                <b className={toneClass(analytics.indexChange30)}>
                  {formatPct(analytics.indexChange30)}
                </b>
                <span>
                  за {observed > 0 ? `${monthDays} ${daysWord(monthDays)}` : '30 дней'}
                </span>
              </>
            }
            cls="gold"
            icon={<IconChart />}
            spark={
              <Sparkline
                values={analytics.index
                  .slice(-30)
                  .filter((value): value is number => value != null)}
                color="var(--accent)"
                width={72}
                height={28}
              />
            }
          />
          <Kpi
            label="MC"
            value={formatPrice(mcStats?.price)}
            sub={
              mcStats ? (
                <>
                  <b className={toneClass(mcStats.change30)}>
                    {formatPct(mcStats.change30)}
                  </b>
                  <span>
                    за {observed > 0 ? `${monthDays} ${daysWord(monthDays)}` : '30 дней'}
                  </span>
                </>
              ) : (
                <span className="an-kpi-name">Master Coin · нет истории</span>
              )
            }
            cls="gold"
            icon={<MarketIcon item={masterCoin} name="MC" size="xs" />}
            spark={
              mcStats ? (
                <Sparkline
                  values={mcStats.history
                    .slice(-30)
                    .filter((value): value is number => value != null)}
                  color="var(--gold-2)"
                  width={72}
                  height={28}
                />
              ) : null
            }
          />
          <Kpi
            label="Ресурсы"
            value={formatPct(resources?.change30)}
            sub={
              <>
                <span className="an-kpi-name">
                  {topResource?.name ?? 'нет истории'}
                </span>
                <b className={toneClass(topResource?.change7 ?? null)}>
                  {formatPct(topResource?.change7)}
                </b>
              </>
            }
            icon={<IconFlask />}
            tone={resources?.change30 != null ? (resources.change30 >= 0 ? 'up' : 'down') : ''}
          />
          <Kpi
            label="Расходники"
            value={formatPct(consumables?.change30)}
            sub={
              <>
                <span className="an-kpi-name">
                  {weekDays} {daysWord(weekDays)}
                </span>
                <b className={toneClass(consumables?.change7 ?? null)}>
                  {formatPct(consumables?.change7)}
                </b>
              </>
            }
            icon={<IconBolt />}
            tone={
              consumables?.change30 != null
                ? consumables.change30 >= 0
                  ? 'up'
                  : 'down'
                : ''
            }
          />
          <Kpi
            label="Лидер роста"
            value={formatPct(gainer?.change7)}
            sub={
              <>
                <span className="an-kpi-name">{gainer?.name ?? 'нет данных'}</span>
                <b>{formatPrice(gainer?.price)}</b>
              </>
            }
            icon={<IconAnvil />}
            tone="up"
            spark={
              gainer ? (
                <Sparkline
                  values={gainer.spark}
                  color="var(--ok)"
                  width={72}
                  height={28}
                />
              ) : null
            }
          />
          <Kpi
            label="Падение"
            value={formatPct(loser?.change7)}
            sub={
              <>
                <span className="an-kpi-name">{loser?.name ?? 'нет данных'}</span>
                <b>{formatPrice(loser?.price)}</b>
              </>
            }
            cls="red"
            icon={<IconCoins />}
            tone="down"
            spark={
              loser ? (
                <Sparkline
                  values={loser.spark}
                  color="var(--err)"
                  width={72}
                  height={28}
                />
              ) : null
            }
          />
        </div>

        <div className="an-c-body">
          <div className="an-c-main">
            <section className="panel an-panel an-trend-panel">
              <div className="panel-head">
                <h2>Динамика рынка</h2>
                <span className="count">
                  {observed > 0 ? `история ${observed} ${daysWord(observed)}` : '90 дней'}
                </span>
                <span className="spacer" />
                <div className="seg seg-sm">
                  <button
                    type="button"
                    className={mode === 'chart' ? 'on' : ''}
                    onClick={() => setMode('chart')}
                  >
                    График
                  </button>
                  <button
                    type="button"
                    className={mode === 'table' ? 'on' : ''}
                    onClick={() => setMode('table')}
                  >
                    Таблица
                  </button>
                </div>
                <div className="seg seg-sm">
                  {PERIODS.map((row) => (
                    <button
                      key={row.key}
                      type="button"
                      className={period === row.key ? 'on' : ''}
                      onClick={() => setPeriod(row.key)}
                    >
                      {row.label}
                    </button>
                  ))}
                </div>
              </div>

              {mode === 'chart' ? (
                <div className="an-trend-chart">
                  <div className="an-trend-top">
                    <div className="an-trend-value">
                      <b>{indexNow == null ? '—' : formatOne(indexNow)}</b>
                      <span className={`an-index-chg ${toneClass(chartChange)}`}>
                        {formatPct(chartChange)}
                      </span>
                      <span className="an-mut">
                        {activePeriod} {daysWord(activePeriod)}
                      </span>
                    </div>
                    <div className="an-legend">
                      {chartSeries.map((row) => (
                        <button
                          key={row.key}
                          type="button"
                          className={visible.has(row.key) ? 'on' : 'off'}
                          onClick={() => toggleSeries(row.key)}
                        >
                          <i style={{ background: row.color }} />
                          {row.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="an-chart-scroll">
                    <LineChart
                      series={visibleChart}
                      labels={analytics.labels}
                      period={activePeriod}
                      height={280}
                      width={980}
                      fillMain={visible.has('index')}
                      ariaLabel={`Динамика рынка за ${activePeriod} ${daysWord(activePeriod)}`}
                    />
                    {!visibleChart.length && (
                      <div className="an-empty">Нет данных за выбранный период</div>
                    )}
                  </div>
                  <div className="an-chart-foot">
                    {analytics.dynamics.map((category) => {
                      const value = changeOf(category.series, activePeriod)
                      return (
                        <span key={category.key}>
                          <i style={{ background: category.color }} />
                          {category.label}{' '}
                          <b className={toneClass(value)}>{formatPct(value)}</b>
                        </span>
                      )
                    })}
                    <span className="an-mut">по ценам пати</span>
                  </div>
                </div>
              ) : (
                <div className="an-trend-table">
                  <div className="an-trend-tools">
                    <div className="seg seg-sm">
                      {TREND_FILTERS.map((row) => (
                        <button
                          key={row.key}
                          type="button"
                          className={trendFilter === row.key ? 'on' : ''}
                          onClick={() => setTrendFilter(row.key)}
                        >
                          {row.label}
                        </button>
                      ))}
                    </div>
                    <span className="spacer" style={{ flex: 1 }} />
                    <span className="an-mut" style={{ fontSize: 8.5 }}>
                      клик — в возможности
                    </span>
                  </div>
                  <div className="an-trend-rows">
                    <div className="an-tr-head">
                      <span>Предмет</span>
                      <span>Цена</span>
                      <span className="an-cell-r">{weekDays}д</span>
                      <span className="an-cell-r">{monthDays}д</span>
                      <span className="an-cell-r">Объём</span>
                      <span>Действие</span>
                    </div>
                    {tableRows.map((row) => (
                      <button
                        key={row.id}
                        id={`an-trend-${row.id}`}
                        type="button"
                        className={`an-tr-row${row.id === selectedRow?.id ? ' on' : ''}`}
                        onClick={() => selectTrend(row)}
                      >
                        <span className="an-tr-name">
                          <MarketIcon item={null} icon={row.icon} name={row.name} />
                          <span>{row.name}</span>
                        </span>
                        <span className="an-cell-r">{formatPrice(row.price)}</span>
                        <span className={`an-cell-r ${toneClass(row.change7)}`}>
                          {formatPct(row.change7)}
                        </span>
                        <span className={`an-cell-r ${toneClass(row.change30)}`}>
                          {formatPct(row.change30)}
                        </span>
                        <span className="an-cell-r an-mut">{formatNum(row.volume)}</span>
                        <span>
                          <ActionChip action={row.action} />
                        </span>
                      </button>
                    ))}
                    {!tableRows.length && (
                      <div className="an-empty">
                        Нет цен с историей. Добавьте цены минимум за два разных дня в
                        разделе «Цены».
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>

            <div className="an-c-bottom">
              <section className="panel an-panel an-heat">
                <div className="panel-head">
                  <h2>Тепловая карта</h2>
                  <span className="count">
                    {analytics.heatSpanDays} {daysWord(analytics.heatSpanDays)}
                  </span>
                </div>
                <div className="an-heat-body">
                  {analytics.heatmap.map((row) => (
                    <div className="an-heat-row" key={row.key}>
                      <span className="an-heat-label">{row.label}</span>
                      {row.cells.map((cell, index) => (
                        <span
                          key={`${row.key}-${index}`}
                          className={`an-heat-cell ${heatClass(cell.change)}`}
                          title={`${row.label} · ${cell.label}`}
                        >
                          {cell.change == null ? '—' : formatPct(cell.change, 1)}
                        </span>
                      ))}
                    </div>
                  ))}
                  <div className="an-heat-legend">
                    <span>−{analytics.heatSpanDays} дн</span>
                    <i style={{ background: 'color-mix(in srgb, var(--err) 30%, transparent)' }} />
                    <i style={{ background: 'color-mix(in srgb, var(--err) 12%, transparent)' }} />
                    <i style={{ background: 'color-mix(in srgb, var(--ok) 12%, transparent)' }} />
                    <i style={{ background: 'color-mix(in srgb, var(--ok) 30%, transparent)' }} />
                    <span>сегодня</span>
                    <span className="spacer" />
                    <span>
                      изменение за {analytics.heatBlockDays}{' '}
                      {daysWord(analytics.heatBlockDays)}
                    </span>
                  </div>
                </div>
              </section>

              <section className="panel an-panel an-demand">
                <div className="panel-head">
                  <h2>Календарь спроса</h2>
                  <span className="count">обновления</span>
                </div>
                <div className="an-demand-body">
                  <div className="an-demand-bars">
                    {analytics.demand.map((row) => {
                      const max = Math.max(...analytics.demand.map((item) => item.value), 1)
                      return (
                        <div
                          key={row.day}
                          className={`an-demand-col${
                            row.day === 'Сб' || row.day === 'Вс' ? ' weekend' : ''
                          }`}
                          title={`${row.day}: ${row.value}`}
                        >
                          <b>{row.value}</b>
                          <i style={{ height: `${Math.max(8, (row.value / max) * 74)}%` }} />
                          <span>{row.day}</span>
                        </div>
                      )
                    })}
                  </div>
                  <div className="an-demand-note">{analytics.demandNote}</div>
                </div>
              </section>
            </div>
          </div>

          <div className="an-c-side">
            <section className="panel an-panel an-movers">
              <div className="panel-head">
                <h2>Движения недели</h2>
                <span className="count">
                  {weekDays} {daysWord(weekDays)}
                </span>
              </div>
              <div className="an-movers-body">
                <div className="an-movers-label">
                  <i style={{ background: 'var(--ok)' }} />
                  Растут
                </div>
                {analytics.trends.gainers.map((row) => (
                  <button
                    key={`up-${row.id}`}
                    type="button"
                    className="an-mover"
                    onClick={() => selectTrend(row)}
                  >
                    <MarketIcon item={null} icon={row.icon} name={row.name} />
                    <span className="an-mover-main">
                      <span className="an-mover-name">{row.name}</span>
                      <span className="an-mover-sub">
                        {formatPrice(row.price)} · {row.categoryLabel}
                      </span>
                    </span>
                    <span className={`an-mover-val ${toneClass(row.change7)}`}>
                      {formatPct(row.change7)}
                      <small>
                        {monthDays}д {formatPct(row.change30)}
                      </small>
                    </span>
                  </button>
                ))}
                {!analytics.trends.gainers.length && (
                  <div className="an-empty">Нет истории цен</div>
                )}
                <div className="an-movers-label">
                  <i style={{ background: 'var(--err)' }} />
                  Падают
                </div>
                {analytics.trends.losers.map((row) => (
                  <button
                    key={`down-${row.id}`}
                    type="button"
                    className="an-mover"
                    onClick={() => selectTrend(row)}
                  >
                    <MarketIcon item={null} icon={row.icon} name={row.name} />
                    <span className="an-mover-main">
                      <span className="an-mover-name">{row.name}</span>
                      <span className="an-mover-sub">
                        {formatPrice(row.price)} · {row.categoryLabel}
                      </span>
                    </span>
                    <span className={`an-mover-val ${toneClass(row.change7)}`}>
                      {formatPct(row.change7)}
                      <small>
                        {monthDays}д {formatPct(row.change30)}
                      </small>
                    </span>
                  </button>
                ))}
                {!analytics.trends.losers.length && (
                  <div className="an-empty">Нет истории цен</div>
                )}
              </div>
            </section>

            <section className="panel an-panel an-signals">
              <div className="panel-head">
                <h2>Сигналы</h2>
                <span className="count">{analytics.signals.length}</span>
                <span className="spacer" />
                <span className="an-mut an-signals-note">что делать сейчас</span>
              </div>
              <div className="an-signal-list">
                {analytics.signals.slice(0, 8).map((signal) => {
                  const metricClass =
                    signal.tone === 'good'
                      ? 'up'
                      : signal.tone === 'bad'
                        ? 'down'
                        : signal.tone === 'warn'
                          ? 'warn'
                          : 'info'
                  return (
                    <button
                      key={`${signal.kind}-${signal.itemId}-${signal.title}`}
                      type="button"
                      className={`an-signal ${signal.tone}`}
                      onClick={() => openSignal(signal)}
                    >
                      <div className="an-signal-top">
                        <span className="an-signal-kind">{KIND_LABEL[signal.kind]}</span>
                        <span className={`an-signal-metric ${metricClass}`}>
                          {signal.metric}
                        </span>
                      </div>
                      <h3>{signal.title}</h3>
                      <p>{signal.text}</p>
                      <div className="an-signal-foot">
                        <ActionChip action={signal.action} />
                        <span className="an-go">
                          Разобрать <IconArrow />
                        </span>
                      </div>
                    </button>
                  )
                })}
                {!analytics.signals.length && (
                  <div className="an-empty">
                    Сигналов пока нет: нужны цены и рецепты.
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  )
}
