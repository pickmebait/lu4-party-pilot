/*
 * Карточки «Фарма»: монстр, предмет и локация.
 *
 * В режиме «Споты» карточка монстра получает уровень персонажа и считает
 * эффективные опыт, дроп, спойл и итог по штрафам masterwork.wiki (пост 498).
 * В «Предметах» и «Локациях» остаются базовые значения и EV по рынку пати.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { chestPrice, npcSalePrice } from '@/lib/chestPrice'
import { formatPrice, formatPriceField, maskPrice, parsePrice, priceSideOf } from '@/lib/market'
import { setMarketPrice, toggleMarketChestPrice, useDb } from '@/lib/store'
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
  monsterCacheFlowInZone,
  monsterLootRows,
  monsterMetricChest,
  monsterReagentCache,
  monsterRespawnEstimated,
  monsterZoneIds,
  monsterZonePointCount,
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
  /** Локация выбранной карточки/пина: у мультизонного монстра карточка показывает только её. */
  zoneId?: string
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
            <span className="chance drop">
              <span className="badge drop">дроп</span> {fmtChance(row.drop.chance)}
            </span>
          ) : null}
          {row.spoil ? (
            <span className="chance spoil">
              <span className="badge spoil">спойл</span> {fmtChance(row.spoil.chance)}
            </span>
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
  zoneId,
  playerLvl,
  damage = 'all',
  backItemId,
  backZoneId,
  onBackItem,
  onBackZone,
  onOpenItem,
}: MonsterDetailProps) {
  const metric = metricOf(metricKey)
  const monsterZones = monsterZoneIds(monster)
    .map((id) => model.zoneById.get(id))
    .filter((z): z is FarmZone => Boolean(z))
  const focusZone =
    zoneId && monsterZonePointCount(monster, zoneId) > 0
      ? model.zoneById.get(zoneId)
      : undefined
  const zoneLabel = focusZone
    ? focusZone.name
    : monsterZones.length > 1
      ? monsterZones
          .map((z) => `${z.name} — ${monsterZonePointCount(monster, z.id)} т.`)
          .join(' · ')
      : monsterZones[0]?.name || '—'
  const zonePoints = focusZone ? monsterZonePointCount(monster, focusZone.id) : monster.pts.length
  const pointsTitle =
    !focusZone && monsterZones.length > 1
      ? monsterZones
          .map((z) => `${z.name}: ${monsterZonePointCount(monster, z.id)}`)
          .join(' · ')
      : undefined
  const backItem = backItemId != null ? model.itemById.get(backItemId) : undefined
  const backZone = backZoneId != null ? model.zoneById.get(backZoneId) : undefined
  const reagentCache = monsterReagentCache(model, monster)
  const eff = playerLvl != null ? effectiveSpot(monster, playerLvl) : null
  const lootMult = eff ? eff.lootMult : 1
  const match = playerLvl != null ? spotMatch(monster, damage) : 1
  const matchText = match.toFixed(2).replace('.', ',')
  const lvlRange = `${Math.max(1, monster.lvl - 1)}–${monster.lvl + 1}`
  const damageLabel =
    damage === 'phys' ? 'Физ' : damage === 'magic' ? 'Маг' : damage === 'kdl' ? 'КДЛ' : 'Прост.'
  const damageTitle =
    damage === 'phys'
      ? `Физ. защита ${fmt(monster.pDef)} против средней ${fmt(monster.pDefBase)} по уровням ${lvlRange} (сглажено): коэффициент ×${matchText}`
      : damage === 'magic'
        ? `Маг. защита ${fmt(monster.mDef)} против средней ${fmt(monster.mDefBase)} по уровням ${lvlRange} (сглажено): коэффициент ×${matchText}`
        : damage === 'kdl'
          ? `КДЛ: маг. защита ${fmt(monster.mDef)} (средняя ${fmt(monster.mDefBase)}) и HP ${fmt(monster.hp)} (среднее ${fmt(monster.hpBase)}) по уровням ${lvlRange}: коэффициент ×${matchText}`
          : `Простота: HP ${fmt(monster.hp)} (среднее ${fmt(monster.hpBase)}), физ. защита ${fmt(monster.pDef)} (средняя ${fmt(monster.pDefBase)}) и маг. защита ${fmt(monster.mDef)} (средняя ${fmt(monster.mDefBase)}) по уровням ${lvlRange} (сглажено): коэффициент ×${matchText} · ${monster.reagent ? 'Reagent Carrier' : 'без Reagent Cache'}`
  const alchemyZoneId = focusZone?.id ?? monster.zone
  const alchemyZonePoints = monsterZonePointCount(monster, alchemyZoneId)
  const alchemyZoneName = model.zoneById.get(alchemyZoneId)?.name || alchemyZoneId
  const alchemyFlow =
    damage === 'alchemy' && monster.reagent
      ? monsterCacheFlowInZone(monster, alchemyZonePoints)
      : 0
  const alchemyFlowApprox =
    damage === 'alchemy' && monster.reagent && monsterRespawnEstimated(monster)
  const alchemyFlowTitle = monster.reagent
    ? `Поток Reagent Cache в локации ${alchemyZoneName} по спавну: ${alchemyZonePoints} ${plural(alchemyZonePoints, 'точка', 'точки', 'точек')} × 3600 / респаун${alchemyFlowApprox ? ' · респаун не указан, оценка 30 с (≈)' : ''}`
    : 'У монстра нет свойства Reagent Carrier'

  const lootRows = useMemo(() => lootRowsOf(model, monster), [model, monster])
  const coveredRows = lootRows.filter((r) => r.item.priceCovered)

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
          <h2>
            {monster.name}
            {reagentCache ? (
              <span
                className="reagent-mark"
                title={reagentCache.title}
                aria-label={reagentCache.title}
                role="img"
              >
                <Icon icon={reagentCache.icon} name={reagentCache.name} cls="reagent-ico" />
              </span>
            ) : null}
          </h2>
          <div className="detail-meta">
            <span className="lvl-chip">L{monster.lvl}</span>
            <span>{zoneLabel}</span>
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
        {eff && damage === 'alchemy' && monster.reagent ? (
          <span className="chip chip-damage alchemy" title={alchemyFlowTitle}>
            {alchemyFlowApprox ? '≈' : ''}
            {fmt(alchemyFlow)} кешей/ч
          </span>
        ) : null}
        {eff && damage !== 'all' ? (
          <span className={`chip chip-damage ${damage}`} title={damageTitle}>
            {damageLabel} ×{matchText}
          </span>
        ) : null}
        <span className="chip" title={pointsTitle}>
          {zonePoints} {plural(zonePoints, 'точка', 'точки', 'точек')} спавна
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
                <span className="t-drop">дроп</span>{' '}
                <Price chest={monster.dropChest}>{fmtCompact(dropM)}</Price> · {Math.round(dropShare)}%
              </span>
              <span>
                <i style={{ '--c': 'var(--spoil)' } as CSSProperties} />
                <span className="t-spoil">спойл</span>{' '}
                <Price chest={monster.spoilChest}>{fmtCompact(spoil)}</Price> · {Math.round(spoilShare)}%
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
              <span className="t-drop">Дроп</span> предметов{' '}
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
              <span className="t-spoil">Спойл</span>{' '}
              <small>по ценам{baseMoneyNote(monster.spoil, monster.spoilChest)}</small>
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
            ? `${monster.pricedN} из ${monster.lootN} позиций дропа и спойла покрыты ценой продажи (не архив) или выбранным сундучком · авто ¼ NPC не учитывается · непокрытые учтены как 0`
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
          {coveredRows.length} покрыто ценой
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
  onOpenMonster: (monsterId: number, zoneId?: string) => void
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
  onOpenMonster: (monsterId: number, zoneId?: string) => void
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
        return (
          <button
            key={m.id}
            type="button"
            className="zone-mon"
            title={`${m.name} — открыть карточку`}
            onClick={() => onOpenMonster(m.id, group.zone.id)}
          >
            <Icon icon={m.icon} name={m.name} cls="ico" />
            <span className="zm-main">
              {m.name}
              <small>L{m.lvl}</small>
            </span>
            <span className="zm-val">
              {priced ? <Price chest={item.priceChest}>{fmtVal(row.value)}</Price> : '—'}
              <small>
                {row.drop ? (
                  <span className="chance drop">дроп {fmtChance(row.drop.chance)}</span>
                ) : null}
                {row.spoil ? (
                  <span className="chance spoil">спойл {fmtChance(row.spoil.chance)}</span>
                ) : null}
              </small>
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

/**
 * Цена продажи и сундучок в карточке предмета — те же правила, что в «Рынке».
 *
 * Введённая цена пишется в историю продаж базы пати и сразу пересчитывает
 * выручку фарма; сундучок ставит цену продажи NPC (в фарме она берётся как
 * четверть NPC) и снимается повторным нажатием.
 */
function ItemPriceEditor({ item }: { item: FarmItemModel }) {
  const db = useDb()
  const entries = db.market.prices[String(item.id)] ?? []
  const latestSale = useMemo(() => {
    let best: (typeof entries)[number] | null = null
    for (const entry of entries) {
      if (priceSideOf(entry) !== 'sale') continue
      const price = Number(entry.price)
      if (!Number.isFinite(price) || price <= 0) continue
      const at = Number(entry.at) || 0
      if (!best || at >= (Number(best.at) || 0)) best = entry
    }
    return best
  }, [entries])
  const chestOn = latestSale?.source === 'chest'
  const npc = npcSalePrice(item.npcPrice)
  const [value, setValue] = useState(() => formatPriceField(latestSale?.price))
  const [error, setError] = useState<string | null>(null)
  const cancelRef = useRef(false)
  const focusedRef = useRef(false)

  useEffect(() => {
    if (focusedRef.current) return
    setValue(formatPriceField(latestSale?.price))
  }, [item.id, latestSale?.id, latestSale?.price])

  const commit = () => {
    const raw = value.trim()
    if (!raw) {
      setValue(formatPriceField(latestSale?.price))
      return
    }
    const parsed = parsePrice(raw)
    if (parsed == null) {
      setValue(formatPriceField(latestSale?.price))
      setError('Введите цену числом: от 1 до 999 999 999 999')
      return
    }
    setError(null)
    if (latestSale && parsed === latestSale.price && !chestOn) {
      setValue(formatPriceField(latestSale.price))
      return
    }
    setMarketPrice(item.id, parsed, 'sale')
    setValue(formatPriceField(parsed))
  }

  const toggleChest = () => {
    if (npc == null) return
    setError(null)
    toggleMarketChestPrice(item.id, npc)
  }

  const chestTitle =
    npc == null
      ? 'Сундучок недоступен: у предмета нет цены продажи NPC'
      : chestOn
        ? `Сундучок включён: цена продажи ${formatPrice(npc)} адены (NPC). Нажмите, чтобы снять`
        : `Сундучок: поставить цену продажи ${formatPrice(npc)} адены (NPC)`

  const hint =
    npc == null
      ? 'у предмета нет цены продажи NPC — сундучок недоступен'
      : chestOn
        ? `сундучок: ${formatPrice(npc)} NPC → в фарме ${formatPrice(item.price)} (¼ NPC)`
        : `сундучок: ${formatPrice(npc)} NPC → в фарме ¼ = ${formatPrice(chestPrice(npc))}`

  const applyMask = (input: HTMLInputElement) => {
    const caret = input.selectionStart ?? input.value.length
    const digitsBefore = input.value.slice(0, caret).replace(/\D+/g, '').length
    const suffix = /[a-zа-яё]/i.test(input.value)
    const next = maskPrice(input.value)
    setValue(next)
    window.requestAnimationFrame(() => {
      if (document.activeElement !== input) return
      let pos = next.length
      if (!suffix) {
        if (!digitsBefore) pos = 0
        else {
          let seen = 0
          pos = next.length
          for (let i = 0; i < next.length; i += 1) {
            if (/\d/.test(next[i])) {
              seen += 1
              if (seen === digitsBefore) {
                pos = i + 1
                break
              }
            }
          }
        }
      }
      input.setSelectionRange(pos, pos)
    })
  }

  return (
    <div className="price-edit">
      <label className="price-edit-label" htmlFor={`farm-price-${item.id}`}>
        Цена продажи
      </label>
      <div className="price-edit-row">
        <span className="price-edit-field">
          <span className="price-edit-ico" aria-hidden="true">
            A
          </span>
          <input
            id={`farm-price-${item.id}`}
            className="price-edit-input"
            type="text"
            inputMode="decimal"
            value={value}
            placeholder="—"
            autoComplete="off"
            spellCheck={false}
            aria-label={`Цена продажи в Adena: ${item.name}`}
            onFocus={(event) => {
              focusedRef.current = true
              setError(null)
              event.currentTarget.select()
            }}
            onBlur={() => {
              focusedRef.current = false
              if (cancelRef.current) {
                cancelRef.current = false
                return
              }
              commit()
            }}
            onChange={(event) => applyMask(event.currentTarget)}
            onKeyDown={(event) => {
              event.stopPropagation()
              if (event.key === 'Enter') {
                event.preventDefault()
                event.currentTarget.blur()
              }
              if (event.key === 'Escape') {
                event.preventDefault()
                cancelRef.current = true
                setValue(formatPriceField(latestSale?.price))
                event.currentTarget.blur()
              }
            }}
          />
        </span>
        <button
          type="button"
          className={`price-edit-chest${chestOn ? ' is-on' : ''}`}
          disabled={npc == null}
          aria-pressed={chestOn}
          aria-label={`Сундучок: ${item.name}`}
          title={chestTitle}
          onClick={toggleChest}
        >
          <svg
            viewBox="0 0 16 16"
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
          <span>Сундучок</span>
        </button>
      </div>
      {error ? (
        <span className="price-edit-error" role="alert">
          {error}
        </span>
      ) : (
        <span className="price-edit-hint">{hint}</span>
      )}
    </div>
  )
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
            <span className="item-kind">
              {item.drop ? <span className="badge drop">дроп</span> : null}
              {item.spoil ? <span className="badge spoil">спойл</span> : null}
              {!item.drop && !item.spoil ? 'лут' : null}
            </span>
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

      <ItemPriceEditor item={item} />

      <div className="item-facts">
        <div className="item-fact drop">
          <b>{info.dropN}</b>
          <small>
            монстров · <span className="t-drop">дроп</span>
          </small>
        </div>
        <div className="item-fact spoil">
          <b>{info.spoilN}</b>
          <small>
            монстров · <span className="t-spoil">спойл</span>
          </small>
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
  onOpenMonster: (monsterId: number, zoneId?: string) => void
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
            +{extra} {plural(extra, 'монстр', 'монстра', 'монстров')}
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
          {top.map((m) => {
            const multiZone = monsterZoneIds(m).length > 1
            return (
              <button
                key={m.id}
                type="button"
                className="zone-mon"
                title={`${m.name} — открыть карточку`}
                onClick={() => onOpenMonster(m.id, zone.id)}
              >
                <Icon icon={m.icon} name={m.name} cls="ico" />
                <span className="zm-main">
                  {m.name}
                  <small>
                    L{m.lvl} · {m.race}
                    {multiZone ? ` · ${monsterZonePointCount(m, zone.id)} т. здесь` : ''}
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
            )
          })}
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
