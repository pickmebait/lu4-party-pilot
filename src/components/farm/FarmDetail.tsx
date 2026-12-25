/*
 * Карточки «Фарма»: монстр, предмет и локация.
 *
 * В режиме «Споты» карточка монстра получает уровень персонажа и считает
 * эффективные опыт, дроп, спойл и итог по штрафам masterwork.wiki (пост 498).
 * В «Предметах» и «Локациях» остаются базовые значения и EV по рынку пати.
 */
import { useMemo, type CSSProperties, type ReactNode } from 'react'
import {
  effectiveSpot,
  fmt,
  fmtChance,
  fmtCompact,
  fmtDate,
  fmtQty,
  fmtVal,
  gradeClass,
  metricOf,
  monsterLootRows,
  monsterMetricChest,
  pct,
  plural,
  spotMatch,
  type FarmChestMark,
  type FarmItemInfo,
  type FarmItemModel,
  type FarmItemZoneGroup,
  type FarmMonsterModel,
  type FarmModel,
  type FarmZone,
  type MetricKey,
  type MonsterLootRow,
  type SpotDamageMode,
} from '@/lib/farm'
import { Icon, PenaltyBlock, Price } from './parts'

/* --------------------------------------------------------------- монстр */

interface MonsterDetailProps {
  model: FarmModel
  monster: FarmMonsterModel
  metricKey: MetricKey
  /** Задан только в «Спотах»: включает расчёт со штрафами уровней. */
  playerLvl?: number
  /** Тип урона в «Спотах»: физ./маг. коэффициент соответствия. */
  damage?: SpotDamageMode
  backItemId?: number | null
  backZoneId?: string | null
  onBackItem?: () => void
  onBackZone?: () => void
  onOpenItem?: (itemId: number) => void
}

interface LootRowView {
  item: FarmItemModel
  qty: number
  value: number
  drop: { chance: number } | null
  spoil: { chance: number } | null
}

function LootRow({
  row,
  lootMult,
  onOpen,
}: {
  row: LootRowView
  lootMult: number
  onOpen?: (itemId: number) => void
}) {
  const { item } = row
  const priced = item.price != null
  const value = row.value * lootMult
  return (
    <button
      type="button"
      className="loot-item"
      title={`${item.name} · открыть предмет`}
      onClick={() => onOpen?.(item.id)}
    >
      <Icon icon={item.icon} name={item.name} cls="ico" />
      <span className="loot-main">
        <b>{item.name}</b>
        <small>
          {row.drop ? (
            <>
              <span className="badge drop">дроп</span> {fmtChance(row.drop.chance)}
            </>
          ) : null}
          {row.spoil ? (
            <>
              <span className="badge spoil">спойл</span> {fmtChance(row.spoil.chance)}
            </>
          ) : null}
          <span>~{fmtQty(row.qty)} шт</span>
        </small>
      </span>
      <span className="loot-val">
        <b className={priced ? undefined : 'none'}>
          {priced ? <Price chest={item.priceChest}>{fmtVal(value)}</Price> : '—'}
        </b>
        <small>
          {priced ? (
            <>
              <Price chest={item.priceChest}>{fmtCompact(item.price!)}</Price> / шт
            </>
          ) : (
            'нет цены'
          )}
        </small>
      </span>
    </button>
  )
}

function lootRowsOf(model: FarmModel, monster: FarmMonsterModel): LootRowView[] {
  return monsterLootRows(model, monster).map((row: MonsterLootRow) => ({
    item: row.item,
    qty: row.qty,
    value: row.value,
    drop: row.drop ? { chance: row.drop.chance } : null,
    spoil: row.spoil ? { chance: row.spoil.chance } : null,
  }))
}

export function MonsterDetail({
  model,
  monster,
  metricKey,
  playerLvl,
  damage = 'all',
  backItemId,
  backZoneId,
  onBackItem,
  onBackZone,
  onOpenItem,
}: MonsterDetailProps) {
  const metric = metricOf(metricKey)
  const zone = model.zoneById.get(monster.zone)
  const backItem = backItemId != null ? model.itemById.get(backItemId) : undefined
  const backZone = backZoneId != null ? model.zoneById.get(backZoneId) : undefined
  const eff = playerLvl != null ? effectiveSpot(monster, playerLvl) : null
  const lootMult = eff ? eff.lootMult : 1
  const match = playerLvl != null ? spotMatch(monster, damage) : 1
  const damageLabel = damage === 'phys' ? 'Физ' : damage === 'magic' ? 'Маг' : 'КДЛ'
  const damageTitle =
    damage === 'phys'
      ? `Физ. защита ${fmt(monster.pDef)} против средней ${fmt(monster.pDefBase)} по уровням ${Math.max(1, monster.lvl - 1)}–${monster.lvl + 1} (сглажено): коэффициент ×${match.toFixed(2).replace('.', ',')}`
      : damage === 'magic'
        ? `Маг. защита ${fmt(monster.mDef)} против средней ${fmt(monster.mDefBase)} по уровням ${Math.max(1, monster.lvl - 1)}–${monster.lvl + 1} (сглажено): коэффициент ×${match.toFixed(2).replace('.', ',')}`
        : `КДЛ: маг. защита ${fmt(monster.mDef)} (средняя ${fmt(monster.mDefBase)}) и HP ${fmt(monster.hp)} (среднее ${fmt(monster.hpBase)}) по уровням ${Math.max(1, monster.lvl - 1)}–${monster.lvl + 1}: коэффициент ×${match.toFixed(2).replace('.', ',')}`

  const lootRows = useMemo(() => lootRowsOf(model, monster), [model, monster])
  const pricedRows = lootRows.filter((r) => r.item.price != null)

  const topRows = useMemo<LootRowView[]>(
    () =>
      monster.top
        .filter((t) => t.id !== 57 && t.value > 0 && model.itemById.get(t.id)?.price != null)
        .slice(0, 5)
        .flatMap((t) => {
          const item = model.itemById.get(t.id)
          if (!item) return []
          return [
            {
              item,
              qty: t.qty,
              value: t.value,
              drop: t.drop ? { chance: t.drop } : null,
              spoil: t.spoil ? { chance: t.spoil } : null,
            },
          ]
        }),
    [model, monster],
  )

  const xp = eff ? eff.xp : monster.xp
  const dropM = eff ? eff.dropM : monster.dropM
  const adena = eff ? eff.adena : monster.adena
  const spoil = eff ? eff.spoil : monster.spoil
  const total = eff ? eff.total : monster.total
  const marketSum = dropM + spoil
  const dropShare = marketSum > 0 ? (dropM / marketSum) * 100 : 0
  const spoilShare = marketSum > 0 ? (spoil / marketSum) * 100 : 0
  const xpPenaltyNote = eff && eff.xpPct ? ` · −${eff.xpPct}%` : ''
  const baseMoneyNote = (base: number, chest?: FarmChestMark | null): ReactNode =>
    eff && eff.lootPct ? (
      <>
        {' '}
        · база <Price chest={chest}>{fmt(base)}</Price>
      </>
    ) : null

  return (
    <>
      {backItem ? (
        <button type="button" className="wb-link back-item" onClick={onBackItem}>
          ← к предмету «{backItem.name}»
        </button>
      ) : backZone ? (
        <button type="button" className="wb-link back-item" onClick={onBackZone}>
          ← к локации «{backZone.name}»
        </button>
      ) : null}

      <div className="detail-hero">
        <Icon icon={monster.icon} name={monster.name} cls="ico big" />
        <div className="detail-hero-txt">
          <h2>{monster.name}</h2>
          <div className="detail-meta">
            <span className="lvl-chip">L{monster.lvl}</span>
            <span>{zone?.name || '—'}</span>
            <span className="dim">·</span>
            <span>{monster.race}</span>
          </div>
        </div>
      </div>

      <div className="detail-badges">
        {monster.resp ? (
          <span className="chip" title="Время респауна">
            ⟳ {monster.resp}
          </span>
        ) : null}
        {eff && damage !== 'all' ? (
          <span className={`chip chip-damage ${damage}`} title={damageTitle}>
            {damageLabel} ×{match.toFixed(2).replace('.', ',')}
          </span>
        ) : null}
        <span className="chip">
          {monster.pts.length} {plural(monster.pts.length, 'точка', 'точки', 'точек')} спавна
        </span>
        <span className="chip">ID {monster.id}</span>
      </div>

      <div className="stat-grid">
        <div className="stat-card">
          <small>
            Опыт за убийство
            {xpPenaltyNote}
          </small>
          <b className="t-xp">{fmt(xp)}</b>
          {eff ? (
            <em className="stat-sub">
              база <span className="t-xp">{fmt(monster.xp)}</span>
            </em>
          ) : null}
        </div>
        <div className="stat-card">
          <small>SP за убийство</small>
          <b>{fmt(monster.sp)}</b>
        </div>
        <div className="stat-card">
          <small>HP</small>
          <b>{fmt(monster.hp)}</b>
        </div>
        <div className="stat-card">
          <small>MP</small>
          <b>{fmt(monster.mp)}</b>
        </div>
      </div>

      {eff && playerLvl != null ? (
        <PenaltyBlock lvl={monster.lvl} playerLvl={playerLvl} eff={eff} />
      ) : null}

      <div className="rev-box">
        <div className="rev-top">
          <span>Выручка за убийство · {metric.label.toLowerCase()}</span>
          <b>
            <Price chest={monster.totalChest}>{fmt(total)}</Price>
          </b>
        </div>
        {marketSum > 0 ? (
          <>
            <div className="bar-stack" title="Доля дропа и спойла в выручке по ценам">
              <i className="b-drop" style={{ width: `${dropShare}%` }} />
              <i className="b-spoil" style={{ width: `${spoilShare}%` }} />
            </div>
            <div className="rev-legend">
              <span>
                <i style={{ '--c': 'var(--drop)' } as CSSProperties} />
                дроп <Price chest={monster.dropChest}>{fmtCompact(dropM)}</Price> · {Math.round(dropShare)}%
              </span>
              <span>
                <i style={{ '--c': 'var(--spoil)' } as CSSProperties} />
                спойл <Price chest={monster.spoilChest}>{fmtCompact(spoil)}</Price> · {Math.round(spoilShare)}%
              </span>
            </div>
          </>
        ) : (
          <div className="rev-none">нет предметов с ценой — выручка только из Adena</div>
        )}
        <div className="rev-rows">
          <div className="rev-row">
            <span className="lbl">
              <i style={{ '--c': 'var(--drop)' } as CSSProperties} />
              Дроп предметов{' '}
              <small>по ценам{baseMoneyNote(monster.dropM, monster.dropChest)}</small>
            </span>
            <span className="amount t-drop">
              <Price chest={monster.dropChest}>{fmt(dropM)}</Price>
            </span>
          </div>
          <div className="rev-row">
            <span className="lbl">
              <i style={{ '--c': 'var(--accent-2)' } as CSSProperties} />
              Adena{' '}
              <small>
                {fmtQty(monster.adena)} шт × 1{baseMoneyNote(monster.adena)}
              </small>
            </span>
            <span className="amount">
              <Price>{fmt(adena)}</Price>
            </span>
          </div>
          <div className="rev-row">
            <span className="lbl">
              <i style={{ '--c': 'var(--spoil)' } as CSSProperties} />
              Спойл <small>по ценам{baseMoneyNote(monster.spoil, monster.spoilChest)}</small>
            </span>
            <span className="amount t-spoil">
              <Price chest={monster.spoilChest}>{fmt(spoil)}</Price>
            </span>
          </div>
          <div className="rev-row total">
            <span className="lbl">Итого за убийство</span>
            <span className="amount">
              <Price chest={monster.totalChest}>{fmt(total)}</Price>
            </span>
          </div>
        </div>
      </div>

      <div className="cov-box">
        <div className="cov-top">
          <span>Покрытие ценами рынка</span>
          <b>{monster.lootN ? pct(monster.cov, 0) : '—'}</b>
        </div>
        <div className="meter drop">
          <i
            style={{
              width: `${Math.max(0, Math.min(100, monster.cov * 100))}%`,
            }}
          />
        </div>
        <small>
          {monster.lootN
            ? `${monster.pricedN} из ${monster.lootN} позиций дропа и спойла с ценой (рынок или ¼ NPC) · непокрытые учтены как 0`
            : 'в данных у монстра нет дропа и спойла'}
        </small>
      </div>

      <div className="sect-head">
        <h4>Главные статьи выручки</h4>
        <span>
          {topRows.length
            ? `${topRows.length} ${plural(topRows.length, 'позиция', 'позиции', 'позиций')} · по вкладу`
            : 'нет'}
        </span>
      </div>
      {topRows.length ? (
        <div className="loot-list">
          {topRows.map((row) => (
            <LootRow key={row.item.id} row={row} lootMult={lootMult} onOpen={onOpenItem} />
          ))}
        </div>
      ) : (
        <div className="empty" style={{ padding: '12px 6px' }}>
          Нет предметов с ценой
        </div>
      )}

      <div className="sect-head">
        <h4>Весь лут</h4>
        <span>
          {lootRows.length} {plural(lootRows.length, 'позиция', 'позиции', 'позиций')} ·{' '}
          {pricedRows.length} с ценой
        </span>
      </div>
      {lootRows.length ? (
        <div className="loot-list">
          {lootRows.map((row) => (
            <LootRow key={row.item.id} row={row} lootMult={lootMult} onOpen={onOpenItem} />
          ))}
        </div>
      ) : (
        <div className="empty" style={{ padding: '12px 6px' }}>
          Дроп и спойл отсутствуют
        </div>
      )}
    </>
  )
}

/* --------------------------------------------------------------- предмет */

interface ItemDetailProps {
  model: FarmModel
  item: FarmItemModel
  expandedZones: ReadonlySet<string>
  backMonsterId?: number | null
  onBackMonster?: () => void
  onToggleZone: (zoneId: string) => void
  onGoZone: (zoneId: string) => void
  onOpenMonster: (monsterId: number) => void
}

function ZoneBlock({
  item,
  group,
  expanded,
  onToggleZone,
  onGoZone,
  onOpenMonster,
}: {
  item: FarmItemModel
  group: FarmItemZoneGroup
  expanded: boolean
  onToggleZone: (zoneId: string) => void
  onGoZone: (zoneId: string) => void
  onOpenMonster: (monsterId: number) => void
}) {
  const limit = 4
  const rows = expanded ? group.rows : group.rows.slice(0, limit)
  const rest = group.rows.length - limit
  const priced = item.price != null
  return (
    <div className="zone-block">
      <div className="zone-block-head">
        <div className="zone-block-txt">
          <b>{group.zone.name}</b>
          <small>{group.zone.hint}</small>
        </div>
        <button
          type="button"
          className="zone-go"
          title="Показать споты локации"
          onClick={() => onGoZone(group.zone.id)}
        >
          К локации →
        </button>
      </div>
      <div className="zone-chips">
        {group.dropN ? <span className="badge drop">дроп {group.dropN}</span> : null}
        {group.spoilN ? <span className="badge spoil">спойл {group.spoilN}</span> : null}
        <span className="chip">
          {fmt(group.pts)} {plural(group.pts, 'точка', 'точки', 'точек')}
        </span>
      </div>
      {rows.map((row) => {
        const m = row.monster
        const ch: string[] = []
        if (row.drop) ch.push(`дроп ${fmtChance(row.drop.chance)}`)
        if (row.spoil) ch.push(`спойл ${fmtChance(row.spoil.chance)}`)
        return (
          <button
            key={m.id}
            type="button"
            className="zone-mon"
            title={`${m.name} — открыть карточку`}
            onClick={() => onOpenMonster(m.id)}
          >
            <Icon icon={m.icon} name={m.name} cls="ico" />
            <span className="zm-main">
              {m.name}
              <small>L{m.lvl}</small>
            </span>
            <span className="zm-val">
              {priced ? <Price chest={item.priceChest}>{fmtVal(row.value)}</Price> : '—'}
              <small>{ch.join(' · ')}</small>
            </span>
          </button>
        )
      })}
      {rest > 0 ? (
        <button
          type="button"
          className="wb-link zone-more"
          onClick={() => onToggleZone(group.zone.id)}
        >
          {expanded
            ? 'Свернуть список'
            : `Показать ещё ${rest} ${plural(rest, 'монстр', 'монстра', 'монстров')}`}
        </button>
      ) : null}
    </div>
  )
}

function infoOf(model: FarmModel, item: FarmItemModel): FarmItemInfo | undefined {
  return model.itemInfo.get(item.id)
}

export function ItemDetail({
  model,
  item,
  expandedZones,
  backMonsterId,
  onBackMonster,
  onToggleZone,
  onGoZone,
  onOpenMonster,
}: ItemDetailProps) {
  const info = infoOf(model, item)
  if (!info) {
    return (
      <div className="empty">
        <b>Нет данных по предмету</b>
      </div>
    )
  }
  const ev = model.ev.get(item.id) ?? { total: 0, drop: 0, spoil: 0 }
  const priced = item.price != null
  const totalPts = info.rows.reduce((acc, r) => acc + r.monster.pts.length, 0)
  const backMonster = backMonsterId != null ? model.monsterById.get(backMonsterId) : undefined
  const kind = item.drop && item.spoil ? 'дроп и спойл' : item.drop ? 'дроп' : item.spoil ? 'спойл' : 'лут'
  const priceMeta = [
    item.priceChest === 'off' ? 'цена' : 'последняя цена',
    item.priceSrc || '—',
    item.priceAt ? fmtDate(item.priceAt) : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <>
      {backMonster ? (
        <button type="button" className="wb-link back-item" onClick={onBackMonster}>
          ← к монстру «{backMonster.name}»
        </button>
      ) : null}

      <div className="detail-hero">
        <Icon icon={item.icon} name={item.name} cls="ico big" />
        <div className="detail-hero-txt">
          <h2>{item.name}</h2>
          <div className="detail-meta">
            <span className={`grade ${gradeClass(item.grade)}`}>{item.grade || 'NG'}</span>
            <span>ID {item.id}</span>
            <span className="dim">·</span>
            <span>{kind}</span>
          </div>
        </div>
      </div>

      <div className={`item-price-big${priced ? '' : ' none'}`}>
        <b>
          {priced ? (
            <Price chest={item.priceChest}>{`${fmt(item.price)} адены`}</Price>
          ) : (
            'Нет цены'
          )}
        </b>
        <span>
          {priced ? priceMeta : 'вклад предмета в выручку не считается'}
        </span>
      </div>

      <div className="item-facts">
        <div className="item-fact drop">
          <b>{info.dropN}</b>
          <small>монстров · дроп</small>
        </div>
        <div className="item-fact spoil">
          <b>{info.spoilN}</b>
          <small>монстров · спойл</small>
        </div>
        <div className="item-fact zone">
          <b>{info.zones.length}</b>
          <small>локаций</small>
        </div>
      </div>

      {priced ? (
        <div className="cov-box" style={{ marginTop: 8 }}>
          <div className="cov-top">
            <span>Вклад в выручку по всем {fmt(model.data.counts.monsters)} монстрам</span>
            <b className="t-drop">
              <Price chest={item.priceChest}>{fmtCompact(ev.total)}</Price>
            </b>
          </div>
          <div className="rev-legend">
            <span>
              <i style={{ '--c': 'var(--drop)' } as CSSProperties} />
              дроп <Price chest={item.priceChest}>{fmtCompact(ev.drop)}</Price>
            </span>
            <span>
              <i style={{ '--c': 'var(--spoil)' } as CSSProperties} />
              спойл <Price chest={item.priceChest}>{fmtCompact(ev.spoil)}</Price>
            </span>
          </div>
          <small>сумма ожиданий «шанс × количество × цена» за одно убийство каждого монстра</small>
        </div>
      ) : null}

      <div className="sect-head">
        <h4>Где добыть</h4>
        <span>
          {info.rows.length} {plural(info.rows.length, 'монстр', 'монстра', 'монстров')} ·{' '}
          {fmt(totalPts)} {plural(totalPts, 'точка', 'точки', 'точек')}
        </span>
      </div>

      {info.zones.length ? (
        info.zones.map((group) => (
          <ZoneBlock
            key={group.zone.id}
            item={item}
            group={group}
            expanded={expandedZones.has(group.zone.id)}
            onToggleZone={onToggleZone}
            onGoZone={onGoZone}
            onOpenMonster={onOpenMonster}
          />
        ))
      ) : (
        <div className="empty">
          <b>В loot-базе нет монстров</b>
          Этот предмет не встречается в дропе и спойле.
        </div>
      )}
    </>
  )
}

/* --------------------------------------------------------------- локация */

interface ZoneDetailProps {
  model: FarmModel
  zone: FarmZone
  metricKey: MetricKey
  onOpenMonster: (monsterId: number) => void
  onEnterZoneSpots: (zoneId: string) => void
}

export function ZoneDetail({
  model,
  zone,
  metricKey,
  onOpenMonster,
  onEnterZoneSpots,
}: ZoneDetailProps) {
  const metric = metricOf(metricKey)
  const top = (model.zoneMonsters.get(zone.id) ?? [])
    .slice()
    .sort((a, b) => metric.get(b) - metric.get(a) || b.xp - a.xp)
    .slice(0, 6)
  const zoneTop = model.zoneTop.get(zone.id) ?? { xpTop: 0, revTop: 0, revTopChest: null }
  const extra = zone.monsters - zone.primary
  const color = model.zoneColor.get(zone.id) || 'var(--accent-2)'
  return (
    <>
      <div className="ex-zone-hero">
        <span className="ex-zone-mark" style={{ '--c': color } as CSSProperties}>
          ✦
        </span>
        <div className="detail-hero-txt">
          <h2>{zone.name}</h2>
          <div className="detail-meta">
            <span className="lvl-chip">
              L{zone.levelMin}
              {zone.levelMax !== zone.levelMin ? `–${zone.levelMax}` : ''}
            </span>
            <span>{zone.hint}</span>
          </div>
        </div>
      </div>
      <div className="detail-badges">
        <span className="chip">
          {fmt(zone.pts)} {plural(zone.pts, 'точка', 'точки', 'точек')} в зоне
        </span>
        {extra > 0 ? (
          <span
            className="chip"
            title="Монстры, у которых часть точек спавна попала в эту зону"
          >
            +{extra} {plural(extra, 'монстр', 'монстра', 'монстров')} заходят
          </span>
        ) : null}
      </div>
      <div className="stat-grid">
        <div className="stat-card">
          <small>Топ опыта</small>
          <b className="t-xp">{fmtCompact(zoneTop.xpTop)}</b>
        </div>
        <div className="stat-card">
          <small>Топ выручки</small>
          <b className="t-total">
            <Price chest={zoneTop.revTopChest}>{fmtCompact(zoneTop.revTop)}</Price>
          </b>
        </div>
        <div className="stat-card">
          <small>Основных монстров</small>
          <b>{zone.primary}</b>
        </div>
        <div className="stat-card">
          <small>Точек спавна</small>
          <b>{fmt(zone.pts)}</b>
        </div>
      </div>
      <div className="sect-head">
        <h4>Топ спотов локации</h4>
        <span>по метрике «{metric.label.toLowerCase()}»</span>
      </div>
      {top.length ? (
        <div className="loot-list">
          {top.map((m) => (
            <button
              key={m.id}
              type="button"
              className="zone-mon"
              title={`${m.name} — открыть карточку`}
              onClick={() => onOpenMonster(m.id)}
            >
              <Icon icon={m.icon} name={m.name} cls="ico" />
              <span className="zm-main">
                {m.name}
                <small>
                  L{m.lvl} · {m.race}
                </small>
              </span>
              <span className="zm-val">
                {metric.key === 'xp' ? (
                  <span className="t-xp">{metric.fmt(metric.get(m))}</span>
                ) : (
                  <Price chest={monsterMetricChest(m, metricKey)}>
                    {metric.fmt(metric.get(m))}
                  </Price>
                )}
                <small>
                  {metric.key === 'xp' ? (
                    <>
                      выручка <Price chest={m.totalChest}>{fmtCompact(m.total)}</Price>
                    </>
                  ) : (
                    <span className="t-xp">XP {fmtCompact(m.xp)}</span>
                  )}
                </small>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="empty" style={{ padding: '12px 6px' }}>
          Нет монстров с основной локацией здесь
        </div>
      )}
      <button
        type="button"
        className="btn accent ex-zone-open"
        onClick={() => onEnterZoneSpots(zone.id)}
      >
        Споты локации на карте →
      </button>
      <div className="ex-zone-note">
        На карте подсвечены точки, ближайшие к якорю локации. Свечение — плотность спавна по
        зонам; клик по точке откроет карточку монстра.
      </div>
    </>
  )
}
