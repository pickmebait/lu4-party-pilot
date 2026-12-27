/*
 * Список раздела «Фарм»: строки спотов, предметов и локаций.
 *
 * В режиме «Споты» монстры сгруппированы по локациям (заголовок локации,
 * под ним раскрывающийся список монстров); значения и сортировка считаются
 * по эффективным опыту и выручке с учётом штрафов уровней.
 */
import { useEffect, useMemo, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react'
import {
  fmt,
  fmtCompact,
  gradeClass,
  metricFromEff,
  metricOf,
  monsterMetricChest,
  plural,
  spotMatch,
  type EffectiveSpot,
  type FarmItemModel,
  type FarmModel,
  type FarmMonsterModel,
  type FarmZone,
  type MetricKey,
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
  effMap: Map<number, EffectiveSpot>
  sel: Selection | null
  listRef: RefObject<HTMLDivElement>
  onPickMonster: (monsterId: number) => void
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
  metricKey: MetricKey
  playerLvl: number
  damage: SpotDamageMode
  index: number
  maxVal: number
  active: boolean
  onPick: (id: number) => void
}) {
  const metric = metricOf(metricKey)
  const zone = model.zoneById.get(m.zone)
  const value = metricFromEff(eff, metricKey)
  const metricChest = monsterMetricChest(m, metricKey)
  const bar = maxVal > 0 ? Math.max(2, Math.min(100, (value / maxVal) * 100)) : 0
  const toneCss = TONE_CSS[metric.tone] || 'var(--total)'
  return (
    <button
      type="button"
      className={`ex-row${active ? ' on' : ''}`}
      data-monster-id={m.id}
      role="option"
      aria-selected={active}
      title={penaltyTitle(m, eff, playerLvl)}
      onClick={() => onPick(m.id)}
    >
      <span className={`ex-rank${index < 3 ? ' top' : ''}`}>{index + 1}</span>
      <Icon icon={m.icon} name={m.name} />
      <span className="ex-row-main">
        <span className="ex-row-name">
          <span>{m.name}</span>
          <span className="ex-lvl">L{m.lvl}</span>
        </span>
        <span className="ex-row-meta">
          {zone?.name || '—'} · {m.race}
          {damage !== 'all'
            ? ` · ${damage === 'phys' ? 'физ' : damage === 'magic' ? 'маг' : 'КДЛ'} ×${spotMatch(m, damage).toFixed(2).replace('.', ',')}`
            : ''}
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
            {z.primary} {plural(z.primary, 'монстр', 'монстра', 'монстров')}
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

function SpotGroups({
  model,
  metricKey,
  playerLvl,
  damage,
  spotList,
  effMap,
  activeId,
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
  effMap: Map<number, EffectiveSpot>
  activeId: number | null
  expandedSpots: ReadonlySet<string>
  onPickMonster: (id: number) => void
  onToggleSpotZone: (zoneId: string) => void
  onExpandSpotZone: (zoneId: string) => void
}) {
  const metric = metricOf(metricKey)
  const shown = useMemo(() => spotList.slice(0, LIST_LIMIT), [spotList])
  const zoneStats = useMemo(
    () => spotZoneStats(spotList, metricKey, effMap, damage),
    [spotList, metricKey, effMap, damage],
  )
  const groups = useMemo(() => {
    const out: SpotGroup[] = []
    const byZone = new Map<string, SpotGroup>()
    shown.forEach((m, index) => {
      let g = byZone.get(m.zone)
      if (!g) {
        g = { zoneId: m.zone, rows: [] }
        byZone.set(m.zone, g)
        out.push(g)
      }
      g.rows.push({ m, index })
    })
    const avgOf = (zoneId: string) => zoneStats.get(zoneId)?.avg ?? 0
    const rankOf = (zoneId: string) => {
      const st = zoneStats.get(zoneId)
      if (damage !== 'all') return st?.compat ?? 1
      return st?.avg ?? 0
    }
    const nameOf = (zoneId: string) => model.zoneById.get(zoneId)?.name || ''
    return out.sort(
      (a, b) =>
        rankOf(b.zoneId) - rankOf(a.zoneId) ||
        avgOf(b.zoneId) - avgOf(a.zoneId) ||
        nameOf(a.zoneId).localeCompare(nameOf(b.zoneId), 'ru'),
    )
  }, [shown, zoneStats, model, damage])

  const topEff = spotList.length ? effMap.get(spotList[0].id) : undefined
  const maxVal = topEff ? metricFromEff(topEff, metricKey) : 0
  const activeZoneId = activeId != null ? model.monsterById.get(activeId)?.zone : undefined
  const prevActiveRef = useRef<number | null>(activeId)
  useEffect(() => {
    if (prevActiveRef.current === activeId) return
    prevActiveRef.current = activeId
    if (activeZoneId && !expandedSpots.has(activeZoneId)) onExpandSpotZone(activeZoneId)
  }, [activeId, activeZoneId, expandedSpots, onExpandSpotZone])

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
        const damageLabel = damage === 'phys' ? 'Физ' : damage === 'magic' ? 'Маг' : 'КДЛ'
        const compatHint =
          damage === 'kdl'
            ? `Соответствие КДЛ: ×${compat.toFixed(2).replace('.', ',')} · низкая маг. защита и небольшое HP повышают оценку; учтены уровень, штрафы, точки спавна и респаун`
            : `Соответствие ${damage === 'phys' ? 'физ.' : 'маг.'} урону: ×${compat.toFixed(2).replace('.', ',')} · слабая защита повышает оценку, сильная понижает; учтены уровень, штрафы, точки спавна и респаун`
        const open = expandedSpots.has(g.zoneId)
        const color = model.zoneColor.get(g.zoneId) || 'var(--accent-2)'
        const label = zone?.name || 'Без локации'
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
                <span className="ex-spot-zone-name">{label}</span>
                <span className="ex-spot-zone-meta">
                  {zone
                    ? `L${zone.levelMin}${zone.levelMax !== zone.levelMin ? `–${zone.levelMax}` : ''} · ${zone.hint}`
                    : '—'}
                </span>
              </span>
              <span className="ex-spot-zone-stats">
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
                  return (
                    <SpotRow
                      key={m.id}
                      model={model}
                      m={m}
                      eff={eff}
                      metricKey={metricKey}
                      playerLvl={playerLvl}
                      damage={damage}
                      index={index}
                      maxVal={maxVal}
                      active={activeId === m.id}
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
      const activeId =
        sel?.type === 'monster' && sel.fromItem == null && sel.fromZone == null ? sel.id : null
      content = (
        <SpotGroups
          model={model}
          metricKey={metricKey}
          playerLvl={playerLvl}
          damage={damage}
          spotList={spotList}
          effMap={effMap}
          activeId={activeId}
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
