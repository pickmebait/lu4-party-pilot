/*
 * Список раздела «Фарм»: строки спотов, предметов и локаций.
 *
 * В режиме «Споты» монстры сгруппированы по локациям (заголовок локации,
 * под ним раскрывающийся список монстров); значения и сортировка считаются
 * по эффективным опыту и выручке с учётом штрафов уровней.
 */
import { useEffect, useMemo, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react'
import {
  compareAlchemyZones,
  fmt,
  fmtCompact,
  gradeClass,
  metricFromEff,
  metricOf,
  monsterCacheFlowInZone,
  monsterInZone,
  monsterMetricChest,
  monsterReagentCache,
  monsterRespawnEstimated,
  monsterZoneIds,
  monsterZonePointCount,
  pct,
  plural,
  spotMatch,
  zoneReagentCaches,
  type EffectiveSpot,
  type FarmItemModel,
  type FarmModel,
  type FarmMonsterModel,
  type FarmZone,
  type MetricKey,
  type ReagentCacheInfo,
  type SpotDamageMode,
} from '@/lib/farm'
import { LIST_LIMIT, spotZoneStats, type Mode, type Selection } from './logic'
import { Icon, Price } from './parts'

interface FarmListProps {
  model: FarmModel
  mode: Mode
  metricKey: MetricKey
  playerLvl: number
  damage: SpotDamageMode
  spotList: FarmMonsterModel[]
  itemList: FarmItemModel[]
  zoneList: FarmZone[]
  /** Активный фильтр локации в «Спотах»: мультизонный монстр группируется только в нём. */
  zoneFilter?: string
  effMap: Map<number, EffectiveSpot>
  sel: Selection | null
  listRef: RefObject<HTMLDivElement>
  onPickMonster: (monsterId: number, zoneId?: string) => void
  onPickItem: (itemId: number) => void
  onPickZone: (zoneId: string) => void
  onResetSpots: () => void
  onResetItems: () => void
  onResetZones: () => void
  expandedSpots: ReadonlySet<string>
  onToggleSpotZone: (zoneId: string) => void
  onExpandSpotZone: (zoneId: string) => void
}

const TONE_CSS: Record<string, string> = {
  xp: 'var(--xp-2)',
  drop: 'var(--drop)',
  spoil: 'var(--spoil)',
  total: 'var(--total)',
}

/** Иконка Reagent Cache — та же метка, что в карточке монстра. */
function ReagentMark({
  info,
  title,
  cls = '',
}: {
  info: ReagentCacheInfo
  title?: string
  cls?: string
}) {
  const label = title ?? info.title
  return (
    <span
      className={`reagent-mark${cls ? ` ${cls}` : ''}`}
      title={label}
      aria-label={label}
      role="img"
    >
      <Icon icon={info.icon} name={info.name} cls="reagent-ico" />
    </span>
  )
}

function penaltyTitle(m: FarmMonsterModel, eff: EffectiveSpot, playerLvl: number): string {
  const sign = eff.diff > 0 ? `+${eff.diff}` : String(eff.diff)
  return [
    `L${m.lvl} − L${playerLvl} = ${sign}`,
    eff.xpPct ? `опыт −${eff.xpPct}%` : 'опыт без штрафа',
    eff.lootPct ? `дроп и спойл −${eff.lootPct}%` : 'дроп и спойл без штрафа',
  ].join(' · ')
}

function SpotRow({
  model,
  m,
  eff,
  zoneId,
  metricKey,
  playerLvl,
  damage,
  index,
  maxVal,
  active,
  onPick,
}: {
  model: FarmModel
  m: FarmMonsterModel
  eff: EffectiveSpot
  /** Локация группы списка: у монстра с точками в нескольких зонах строка есть в каждой. */
  zoneId?: string
  metricKey: MetricKey
  playerLvl: number
  damage: SpotDamageMode
  index: number
  maxVal: number
  active: boolean
  onPick: (id: number, zoneId?: string) => void
}) {
  const metric = metricOf(metricKey)
  const zone = model.zoneById.get(zoneId ?? m.zone)
  const value = metricFromEff(eff, metricKey)
  const metricChest = monsterMetricChest(m, metricKey)
  const bar = maxVal > 0 ? Math.max(2, Math.min(100, (value / maxVal) * 100)) : 0
  const toneCss = TONE_CSS[metric.tone] || 'var(--total)'
  const simple = m.simpleK ?? 1
  const simpleText = simple.toFixed(2).replace('.', ',')
  const cacheFlow =
    damage === 'alchemy' && m.reagent
      ? monsterCacheFlowInZone(m, monsterZonePointCount(m, zone?.id ?? m.zone))
      : 0
  const cacheApprox = damage === 'alchemy' && m.reagent && monsterRespawnEstimated(m)
  const reagentCache = monsterReagentCache(model, m)
  const title =
    damage === 'alchemy'
      ? `${penaltyTitle(m, eff, playerLvl)} · ${
          m.reagent
            ? `Reagent Carrier: ${cacheApprox ? '≈' : ''}${fmt(cacheFlow)} кешей/ч в этой локации${cacheApprox ? ' (респаун не указан — оценка 30 с)' : ''}`
            : 'без Reagent Cache'
        } · простота ×${simpleText}`
      : penaltyTitle(m, eff, playerLvl)
  const damageMeta =
    damage === 'all'
      ? ''
      : damage === 'alchemy'
        ? ` · ${m.reagent ? 'кешеносец' : 'без кешей'} · прост. ×${simpleText}`
        : ` · ${damage === 'phys' ? 'физ' : damage === 'magic' ? 'маг' : 'КДЛ'} ×${spotMatch(m, damage).toFixed(2).replace('.', ',')}`
  return (
    <button
      type="button"
      className={`ex-row${active ? ' on' : ''}`}
      data-monster-id={m.id}
      data-zone-id={zone?.id}
      role="option"
      aria-selected={active}
      title={title}
      onClick={() => onPick(m.id, zone?.id)}
    >
      <span className={`ex-rank${index < 3 ? ' top' : ''}`}>{index + 1}</span>
      <Icon icon={m.icon} name={m.name} />
      <span className="ex-row-main">
        <span className="ex-row-name">
          <span>{m.name}</span>
          {reagentCache ? <ReagentMark info={reagentCache} /> : null}
          <span className="ex-lvl">L{m.lvl}</span>
        </span>
        <span className="ex-row-meta">
          {zone?.name || '—'} · {m.race}
          {damageMeta}
        </span>
        <span className="ex-row-sub">
          <span className="t-xp">XP {fmtCompact(eff.xp)}</span>
          <span>
            <span className="t-drop">дроп</span> <Price chest={m.dropChest}>{fmtCompact(eff.drop)}</Price>
          </span>
          <span>
            <span className="t-spoil">спойл</span> <Price chest={m.spoilChest}>{fmtCompact(eff.spoil)}</Price>
          </span>
        </span>
      </span>
      <span className="ex-row-val">
        <b className={`t-${metric.tone}`}>
          {metric.key === 'xp' ? (
            metric.fmt(value)
          ) : (
            <Price chest={metricChest}>{metric.fmt(value)}</Price>
          )}
        </b>
        <small>{metric.key === 'xp' ? 'опыт' : metric.short.toLowerCase()}</small>
      </span>
      <span
        className="ex-row-bar"
        style={
          {
            width: `${bar}%`,
            '--bar': toneCss,
            background:
              'linear-gradient(90deg, color-mix(in srgb, var(--bar) 60%, transparent), transparent)',
          } as CSSProperties
        }
      />
    </button>
  )
}

function ItemRow({
  model,
  it,
  index,
  maxEv,
  active,
  onPick,
}: {
  model: FarmModel
  it: FarmItemModel
  index: number
  maxEv: number
  active: boolean
  onPick: (id: number) => void
}) {
  const ev = model.ev.get(it.id) || { total: 0, drop: 0, spoil: 0 }
  const priced = it.price != null
  const bar = maxEv > 0 && ev.total > 0 ? Math.max(2, Math.min(100, (ev.total / maxEv) * 100)) : 0
  return (
    <button
      type="button"
      className={`ex-row${active ? ' on' : ''}`}
      data-item-id={it.id}
      role="option"
      aria-selected={active}
      onClick={() => onPick(it.id)}
    >
      <span className="ex-rank">{index + 1}</span>
      <Icon icon={it.icon} name={it.name} />
      <span className="ex-row-main">
        <span className="ex-row-name">
          <span>{it.name}</span>
          {it.grade && it.grade !== 'NG' ? (
            <span className={`grade ${gradeClass(it.grade)}`}>{it.grade}</span>
          ) : null}
        </span>
        <span className="ex-row-meta">
          ID {it.id} · <span className="t-drop">дроп {it.drop}</span> ·{' '}
          <span className="t-spoil">спойл {it.spoil}</span>
        </span>
        <span className="ex-row-sub">
          <span>
            <span className="t-drop">дроп</span>{' '}
            <Price chest={it.priceChest}>{fmtCompact(ev.drop)}</Price>
          </span>
          <span>
            <span className="t-spoil">спойл</span>{' '}
            <Price chest={it.priceChest}>{fmtCompact(ev.spoil)}</Price>
          </span>
        </span>
      </span>
      <span className="ex-row-val">
        <b className={priced ? undefined : 'none'}>
          {priced ? <Price chest={it.priceChest}>{fmt(it.price)}</Price> : '—'}
        </b>
        <small>
          {priced ? (
            <>
              EV <Price chest={it.priceChest}>{fmtCompact(ev.total)}</Price>
            </>
          ) : (
            'нет цены'
          )}
        </small>
      </span>
      <span
        className="ex-row-bar"
        style={{
          width: `${bar}%`,
          background:
            'linear-gradient(90deg, color-mix(in srgb, var(--drop) 60%, transparent), transparent)',
        }}
      />
    </button>
  )
}

function ZoneRow({
  model,
  z,
  active,
  onPick,
}: {
  model: FarmModel
  z: FarmZone
  active: boolean
  onPick: (id: string) => void
}) {
  const color = model.zoneColor.get(z.id) || 'var(--accent-2)'
  const top = model.zoneTop.get(z.id) || { xpTop: 0, revTop: 0, revTopChest: null }
  return (
    <button
      type="button"
      className={`ex-row ex-zrow${active ? ' on' : ''}`}
      data-zone-id={z.id}
      role="option"
      aria-selected={active}
      onClick={() => onPick(z.id)}
    >
      <span className="ex-zone-dot" style={{ '--c': color } as CSSProperties}>
        ✦
      </span>
      <span className="ex-row-main">
        <span className="ex-row-name">
          <span>{z.name}</span>
          <span className="ex-lvl">
            L{z.levelMin}
            {z.levelMax !== z.levelMin ? `–${z.levelMax}` : ''}
          </span>
        </span>
        <span className="ex-row-meta">{z.hint}</span>
        <span className="ex-row-sub">
          <span>
            {z.monsters} {plural(z.monsters, 'монстр', 'монстра', 'монстров')}
          </span>
          <span>
            {fmt(z.pts)} {plural(z.pts, 'точка', 'точки', 'точек')}
          </span>
        </span>
      </span>
      <span className="ex-row-val">
        <b className="t-drop">
          <Price chest={top.revTopChest}>{fmtCompact(top.revTop)}</Price>
        </b>
        <small>топ выручки</small>
      </span>
      <span className="ex-row-bar" />
    </button>
  )
}

interface SpotGroup {
  zoneId: string
  rows: { m: FarmMonsterModel; index: number }[]
}

/** Локации, в которых строка монстра попадает в группы «Спотов». */
function spotZonesOf(
  m: FarmMonsterModel,
  zoneFilter?: string,
  zoneOk?: (zoneId: string) => boolean,
): string[] {
  const zones = zoneFilter
    ? monsterInZone(m, zoneFilter)
      ? [zoneFilter]
      : []
    : monsterZoneIds(m)
  return zoneOk ? zones.filter(zoneOk) : zones
}

function SpotGroups({
  model,
  metricKey,
  playerLvl,
  damage,
  spotList,
  zoneFilter,
  effMap,
  activeId,
  activeZoneId,
  expandedSpots,
  onPickMonster,
  onToggleSpotZone,
  onExpandSpotZone,
}: {
  model: FarmModel
  metricKey: MetricKey
  playerLvl: number
  damage: SpotDamageMode
  spotList: FarmMonsterModel[]
  zoneFilter?: string
  effMap: Map<number, EffectiveSpot>
  activeId: number | null
  /** Локация выбранной карточки: у мультизонного монстра активна только она. */
  activeZoneId?: string
  expandedSpots: ReadonlySet<string>
  onPickMonster: (id: number, zoneId?: string) => void
  onToggleSpotZone: (zoneId: string) => void
  onExpandSpotZone: (zoneId: string) => void
}) {
  const metric = metricOf(metricKey)
  const isAlchemy = damage === 'alchemy'
  const shown = useMemo(() => spotList.slice(0, LIST_LIMIT), [spotList])
  const zoneStats = useMemo(
    () => spotZoneStats(spotList, metricKey, effMap, damage),
    [spotList, metricKey, effMap, damage],
  )
  const alchemyOk = useMemo(
    () =>
      isAlchemy
        ? (zoneId: string) => (model.zoneAlchemy.get(zoneId)?.carriers ?? 0) > 0
        : undefined,
    [isAlchemy, model],
  )
  const groups = useMemo(() => {
    const out: SpotGroup[] = []
    const byZone = new Map<string, SpotGroup>()
    shown.forEach((m, index) => {
      for (const zoneId of spotZonesOf(m, zoneFilter, alchemyOk)) {
        let g = byZone.get(zoneId)
        if (!g) {
          g = { zoneId, rows: [] }
          byZone.set(zoneId, g)
          out.push(g)
        }
        g.rows.push({ m, index })
      }
    })
    const avgOf = (zoneId: string) => zoneStats.get(zoneId)?.avg ?? 0
    const rankOf = (zoneId: string) => {
      const st = zoneStats.get(zoneId)
      if (damage !== 'all') return st?.compat ?? 1
      return st?.avg ?? 0
    }
    const nameOf = (zoneId: string) => model.zoneById.get(zoneId)?.name || ''
    if (isAlchemy) {
      return out.sort(
        (a, b) =>
          compareAlchemyZones(
            model.zoneAlchemy.get(a.zoneId),
            model.zoneAlchemy.get(b.zoneId),
          ) || nameOf(a.zoneId).localeCompare(nameOf(b.zoneId), 'ru'),
      )
    }
    return out.sort(
      (a, b) =>
        rankOf(b.zoneId) - rankOf(a.zoneId) ||
        avgOf(b.zoneId) - avgOf(a.zoneId) ||
        nameOf(a.zoneId).localeCompare(nameOf(b.zoneId), 'ru'),
    )
  }, [shown, zoneStats, model, damage, zoneFilter, isAlchemy, alchemyOk])

  const maxVal = useMemo(() => {
    let max = 0
    for (const m of spotList) {
      const eff = effMap.get(m.id)
      const value = eff ? metricFromEff(eff, metricKey) : 0
      if (value > max) max = value
    }
    return max
  }, [spotList, effMap, metricKey])
  const activeMonster = activeId != null ? model.monsterById.get(activeId) : undefined
  const activeKey =
    activeId == null ? '' : `${activeId}:${activeZoneId && activeMonster && monsterInZone(activeMonster, activeZoneId) ? activeZoneId : ''}`
  const prevActiveRef = useRef(activeKey)
  useEffect(() => {
    if (prevActiveRef.current === activeKey) return
    prevActiveRef.current = activeKey
    if (!activeMonster) return
    // Раскрываем только выбранную карточку (её локацию), а не все зоны монстра.
    const zones =
      activeZoneId && activeMonster && monsterInZone(activeMonster, activeZoneId)
        ? [activeZoneId]
        : spotZonesOf(activeMonster, zoneFilter, alchemyOk)
    for (const zoneId of zones) {
      if (!expandedSpots.has(zoneId)) onExpandSpotZone(zoneId)
    }
  }, [
    activeKey,
    activeZoneId,
    activeMonster,
    zoneFilter,
    alchemyOk,
    expandedSpots,
    onExpandSpotZone,
  ])

  return (
    <>
      {groups.map((g) => {
        const zone = model.zoneById.get(g.zoneId)
        const stats = zoneStats.get(g.zoneId)
        const totalN = stats?.n ?? g.rows.length
        const totalPts = stats?.pts ?? 0
        const avg = stats?.avg ?? 0
        const compat = stats?.compat ?? 1
        const metricChest = stats?.chest ?? null
        const money = metric.key !== 'xp'
        const alchemy = isAlchemy ? model.zoneAlchemy.get(g.zoneId) : undefined
        const alchemySimple = alchemy?.simple ?? 1
        const alchemySimpleText = alchemySimple.toFixed(2).replace('.', ',')
        const alchemyApprox = alchemy?.estimated ? '≈' : ''
        const alchemyFlowApprox = alchemy?.estimatedFlow ? '≈' : ''
        const alchemySimpleApprox = alchemy?.estimatedSimple ? '≈' : ''
        const alchemyHint = alchemy
          ? `Алхимия: поток кешей ${alchemyFlowApprox}${fmt(alchemy.flow)}/ч × доля кешеносцев ${pct(alchemy.share, 0)} (${alchemy.carriers} из ${alchemy.monsters} монстров спота) = ${alchemyFlowApprox}${fmt(alchemy.effFlow)} кешей/ч · простота ${alchemySimpleApprox}×${alchemySimpleText} · балл ${alchemyApprox}${fmt(alchemy.score)} · точек спавна кешеносцев ${fmt(alchemy.carrierPts)} (при равенстве балла выше)${alchemy.estimated ? ` · ≈ респаун не указан, принято 30 с` : ''}`
          : ''
        const damageLabel =
          damage === 'phys' ? 'Физ' : damage === 'magic' ? 'Маг' : damage === 'kdl' ? 'КДЛ' : 'Прост.'
        const compatHint =
          damage === 'kdl'
            ? `Соответствие КДЛ: ×${compat.toFixed(2).replace('.', ',')} · низкая маг. защита и небольшое HP повышают оценку; учтены уровень, штрафы, точки спавна и респаун`
            : `Соответствие ${damage === 'phys' ? 'физ.' : 'маг.'} урону: ×${compat.toFixed(2).replace('.', ',')} · слабая защита повышает оценку, сильная понижает; учтены уровень, штрафы, точки спавна и респаун`
        const open = expandedSpots.has(g.zoneId)
        const color = model.zoneColor.get(g.zoneId) || 'var(--accent-2)'
        const label = zone?.name || 'Без локации'
        const reagentGrades = zoneReagentCaches(model, g.zoneId)
        return (
          <section
            key={g.zoneId}
            className={`ex-spot-group${open ? ' open' : ''}`}
            data-zone-id={g.zoneId}
          >
            <button
              type="button"
              className="ex-spot-zone"
              data-zone-toggle={g.zoneId}
              aria-expanded={open}
              title={`${label} — ${open ? 'свернуть' : 'развернуть'} список монстров`}
              onClick={() => onToggleSpotZone(g.zoneId)}
            >
              <span className="ex-spot-zone-chev" aria-hidden="true">
                ▾
              </span>
              <span
                className="ex-spot-zone-dot"
                style={{ '--c': color } as CSSProperties}
                aria-hidden="true"
              />
              <span className="ex-spot-zone-main">
                <span className="ex-spot-zone-name">
                  <span>{label}</span>
                  {reagentGrades.length ? (
                    <span className="reagent-marks">
                      {reagentGrades.map((g) => (
                        <ReagentMark key={g.tier} info={g.info} title={g.title} />
                      ))}
                    </span>
                  ) : null}
                </span>
                <span className="ex-spot-zone-meta">
                  {zone
                    ? `L${zone.levelMin}${zone.levelMax !== zone.levelMin ? `–${zone.levelMax}` : ''} · ${zone.hint}`
                    : '—'}
                  {alchemy
                    ? ` · кешеносцы ${alchemy.carriers} из ${alchemy.monsters} (${pct(alchemy.share, 0)}) · балл ${alchemyApprox}${fmt(alchemy.score)}`
                    : ''}
                </span>
              </span>
              <span className="ex-spot-zone-stats">
                {alchemy ? (
                  <>
                    <span className="ex-spot-zone-sum" title={alchemyHint}>
                      <b className="t-total">
                        {alchemyFlowApprox}
                        {fmt(alchemy.effFlow)}
                      </b>
                      <small>кешей / час</small>
                    </span>
                    <span className="ex-spot-zone-compat alchemy" title={alchemyHint}>
                      <b>
                        {alchemySimpleApprox}прост. ×{alchemySimpleText}
                      </b>
                    </span>
                  </>
                ) : (
                  <>
                    <span
                      className="ex-spot-zone-sum"
                      title={`${metric.label} на точку спавна в час: ${metric.fmtFull(avg)} · респаун учтён · ${fmt(totalN)} ${plural(totalN, 'монстр', 'монстра', 'монстров')} · ${fmt(totalPts)} ${plural(totalPts, 'точка', 'точки', 'точек')} спавна`}
                    >
                      <b className={`t-${metric.tone}`}>
                        {money ? (
                          <Price chest={metricChest}>{metric.fmt(avg)}</Price>
                        ) : (
                          metric.fmt(avg)
                        )}
                      </b>
                      <small>
                        {metric.key === 'xp'
                          ? 'опыт / точка в час'
                          : metric.key === 'total'
                            ? 'выручка / точка в час'
                            : `${metric.short.toLowerCase()} / точка в час`}
                      </small>
                    </span>
                    <span
                      className={`ex-spot-zone-compat${damage === 'all' ? ' is-empty' : ` ${damage}`}`}
                      title={damage === 'all' ? undefined : compatHint}
                      aria-hidden={damage === 'all'}
                    >
                      <b>
                        {damageLabel} ×{compat.toFixed(2).replace('.', ',')}
                      </b>
                    </span>
                  </>
                )}
                <span
                  className="ex-spot-zone-cnt"
                  aria-label={`${fmt(totalN)} ${plural(totalN, 'монстр', 'монстра', 'монстров')}`}
                >
                  <b>{g.rows.length < totalN ? `${g.rows.length}/${fmt(totalN)}` : fmt(totalN)}</b>
                  <small>{plural(totalN, 'монстр', 'монстра', 'монстров')}</small>
                </span>
              </span>
            </button>
            {open ? (
              <div className="ex-spot-rows">
                {g.rows.map(({ m, index }) => {
                  const eff = effMap.get(m.id)
                  if (!eff) return null
                  const active =
                    activeId === m.id && (activeZoneId == null || activeZoneId === g.zoneId)
                  return (
                    <SpotRow
                      key={`${m.id}:${g.zoneId}`}
                      model={model}
                      m={m}
                      eff={eff}
                      zoneId={g.zoneId}
                      metricKey={metricKey}
                      playerLvl={playerLvl}
                      damage={damage}
                      index={index}
                      maxVal={maxVal}
                      active={active}
                      onPick={onPickMonster}
                    />
                  )
                })}
              </div>
            ) : null}
          </section>
        )
      })}
      {spotList.length > LIST_LIMIT ? (
        <div className="list-more">
          Показаны первые {LIST_LIMIT} из {fmt(spotList.length)} — уточните запрос или фильтры
        </div>
      ) : null}
    </>
  )
}

export function FarmList({
  model,
  mode,
  metricKey,
  playerLvl,
  damage,
  spotList,
  itemList,
  zoneList,
  zoneFilter,
  effMap,
  sel,
  listRef,
  onPickMonster,
  onPickItem,
  onPickZone,
  onResetSpots,
  onResetItems,
  onResetZones,
  expandedSpots,
  onToggleSpotZone,
  onExpandSpotZone,
}: FarmListProps) {
  let content: ReactNode = null

  if (mode === 'spots') {
    if (!spotList.length) {
      content = (
        <div className="empty">
          <b>Ничего не найдено</b>
          Измените локацию или поисковый запрос.
          <br />
          <button
            type="button"
            className="btn small"
            data-reset-spots
            style={{ marginTop: 8 }}
            onClick={onResetSpots}
          >
            Сбросить фильтры
          </button>
        </div>
      )
    } else {
      const activeMonster =
        sel?.type === 'monster' && sel.fromItem == null ? sel : null
      const activeId = activeMonster?.id ?? null
      const activeZoneId = activeMonster?.fromZone
      content = (
        <SpotGroups
          model={model}
          metricKey={metricKey}
          playerLvl={playerLvl}
          damage={damage}
          spotList={spotList}
          zoneFilter={zoneFilter}
          effMap={effMap}
          activeId={activeId}
          activeZoneId={activeZoneId}
          expandedSpots={expandedSpots}
          onPickMonster={onPickMonster}
          onToggleSpotZone={onToggleSpotZone}
          onExpandSpotZone={onExpandSpotZone}
        />
      )
    }
  } else if (mode === 'items') {
    if (!itemList.length) {
      content = (
        <div className="empty">
          <b>Предметы не найдены</b>
          Попробуйте изменить запрос или снять фильтр источника.
          <br />
          <button
            type="button"
            className="btn small"
            data-reset-items
            style={{ marginTop: 8 }}
            onClick={onResetItems}
          >
            Сбросить поиск
          </button>
        </div>
      )
    } else {
      let maxEv = 0
      for (const it of itemList) {
        const tot = model.ev.get(it.id)?.total || 0
        if (tot > maxEv) maxEv = tot
      }
      const activeId =
        sel?.type === 'item' ? sel.id : sel?.type === 'monster' && sel.fromItem != null ? sel.fromItem : null
      const shown = itemList.slice(0, LIST_LIMIT)
      content = shown.map((it, i) => (
        <ItemRow
          key={it.id}
          model={model}
          it={it}
          index={i}
          maxEv={maxEv}
          active={activeId === it.id}
          onPick={onPickItem}
        />
      ))
      if (itemList.length > LIST_LIMIT) {
        content = (
          <>
            {content}
            <div className="list-more">
              Показаны первые {LIST_LIMIT} из {fmt(itemList.length)} — уточните запрос или фильтр
            </div>
          </>
        )
      }
    }
  } else {
    if (!zoneList.length) {
      content = (
        <div className="empty">
          <b>Локации не найдены</b>
          Попробуйте изменить запрос или полосу уровней.
          <br />
          <button
            type="button"
            className="btn small"
            data-reset-zones
            style={{ marginTop: 8 }}
            onClick={onResetZones}
          >
            Сбросить фильтры
          </button>
        </div>
      )
    } else {
      const activeId =
        sel?.type === 'zone' ? sel.id : sel?.type === 'monster' && sel.fromZone != null ? sel.fromZone : null
      content = zoneList.map((z) => (
        <ZoneRow key={z.id} model={model} z={z} active={activeId === z.id} onPick={onPickZone} />
      ))
    }
  }

  return (
    <div className="ex-list" id="list" ref={listRef} role="listbox" aria-label="Список">
      {content}
    </div>
  )
}
