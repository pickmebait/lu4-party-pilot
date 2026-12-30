/*
 * Слой карты для раздела «Фарм»: кластеры, подсветка, пины и пилюли над
 * картой. Перенесено из design-mockups/farm-c-explorer.js с учётом того, что
 * в «Спотах» метрики считаются по уровню персонажа и штрафам.
 *
 * Метки на карте группируются по монстрам: у каждого монстра может быть
 * несколько гнёзд спавна, и при выборе любого его пина подсвечиваются все
 * остальные пины этого же монстра.
 */
import {
  buildZoneClusters,
  CANVAS_TONES,
  effectiveSpot,
  esc,
  fmt,
  fmtChance,
  fmtCompact,
  itemClustersFor,
  itemHighlight,
  levelBand,
  levelColor,
  metricFromEff,
  metricOf,
  monsterMetricChest,
  monsterHighlight,
  monsterInZone,
  monsterPointZone,
  monsterReagentCache,
  monsterZoneIds,
  monsterZonePointCount,
  spotClustersFor,
  zoneHighlight,
  type FarmChestMark,
  type FarmCluster,
  type FarmHighlight,
  type FarmItemModel,
  type FarmModel,
  type FarmMonsterModel,
  type FarmZone,
  type MetricKey,
} from '@/lib/farm'
import { fmtSec, ROW_COLORS, type SpotRow } from '@/lib/farmSpot'
import type { FarmMapPin } from '@/lib/farmMap'
import type { Mode, Selection } from './logic'
import { pill, type PillSpec } from './parts'

/** Состояние «Просчитать спот» для фоновой карты: локация и каналы спота. */
export interface CalcMapInput {
  zoneId: string
  rows: SpotRow[]
}

export interface FarmMapActions {
  /** Выбрать монстра так же, как при клике по его точке на карте; zoneId — локация пина. */
  pickMonster: (monsterId: number, zoneId?: string) => void
  /** Выбрать локацию по клику на её маркер. */
  selectZone: (zoneId: string) => void
}

export interface FarmMapView {
  clusters: FarmCluster[] | null
  highlights: FarmHighlight[] | null
  pins: FarmMapPin[]
  pickIds: number[]
  fitPoints: FarmHighlight[] | null
  fitKey: string
  pills: PillSpec[]
}

/** Монстр в одной локации: один пин на локацию, даже если гнёзд спавна несколько. */
export interface MonsterZoneGroup {
  zone: FarmZone | null
  /** Центроид всех точек монстра в этой локации (проценты карты). */
  x: number
  y: number
  /** Сколько точек спавна монстра попало в локацию. */
  n: number
  /** Точки спавна монстра в этой локации — пин не должен их перекрывать. */
  pts: [number, number][]
}

const zoneCache = new WeakMap<FarmMonsterModel, MonsterZoneGroup[]>()

/** Иконка сундучка для HTML-подсказок пинов: те же классы, что у <ChestMark>. */
function chestHtml(mark?: FarmChestMark | null): string {
  if (!mark) return ''
  const on = mark === 'on'
  const title = on
    ? 'В цене учтён сундучок: цена продажи NPC (включён в «Рынке»)'
    : 'Цена по ¼ продажи NPC (авто): цены в базе пати нет'
  return (
    `<span class="farm-chest ${on ? 'is-on' : 'is-off'}" title="${esc(title)}" role="img" aria-label="${on ? 'учтён сундучок' : '¼ NPC (авто)'}">` +
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M2.2 6.2h11.6v6.6H2.2z"/><path d="M1.8 6.2 2.8 3.2h10.4l1 3"/><path d="M6.3 6.2v1.4h3.4V6.2"/>' +
    '<circle cx="8" cy="9.1" r="0.8" fill="currentColor" stroke="none"/></svg></span>'
  )
}

/** Разметка денежной суммы для подсказки пина: те же классы, что у <Price>. */
function priceHtml(text: string, chest?: FarmChestMark | null): string {
  return `<span class="farm-price"><span class="farm-price-ico" aria-hidden="true">A</span><span class="farm-price-num">${esc(text)}</span>${chestHtml(chest)}</span>`
}

/** Группы точек монстра по локациям: обычно одна, у разнесённого по этажам — по группе на локацию. */
export function monsterZoneGroups(
  model: FarmModel,
  m: FarmMonsterModel,
): MonsterZoneGroup[] {
  const cached = zoneCache.get(m)
  if (cached) return cached
  const groups = new Map<string, { pts: [number, number][]; sx: number; sy: number }>()
  for (const zoneId of monsterZoneIds(m)) groups.set(zoneId, { pts: [], sx: 0, sy: 0 })
  for (let i = 0; i < m.pts.length; i += 1) {
    const zoneId = monsterPointZone(m, i)
    let group = groups.get(zoneId)
    if (!group) {
      group = { pts: [], sx: 0, sy: 0 }
      groups.set(zoneId, group)
    }
    const [x, y] = m.pts[i]
    group.pts.push([x, y])
    group.sx += x
    group.sy += y
  }
  const result: MonsterZoneGroup[] = []
  for (const [zoneId, group] of groups) {
    if (!group.pts.length) continue
    result.push({
      zone: model.zoneById.get(zoneId) ?? null,
      x: group.sx / group.pts.length,
      y: group.sy / group.pts.length,
      n: group.pts.length,
      pts: group.pts,
    })
  }
  if (!result.length) {
    result.push({
      zone: model.zoneById.get(m.zone) ?? null,
      x: 50,
      y: 50,
      n: 0,
      pts: [],
    })
  }
  zoneCache.set(m, result)
  return result
}

function addMonsterPins(
  pins: FarmMapPin[],
  model: FarmModel,
  m: FarmMonsterModel,
  color: string,
  tone: string,
  active: boolean | ((g: MonsterZoneGroup) => boolean),
  sub: (g: MonsterZoneGroup, multi: boolean) => string,
  onClick: (g: MonsterZoneGroup) => void,
  subHtml?: (g: MonsterZoneGroup, multi: boolean) => string,
  onlyZoneId?: string,
) {
  const allGroups = monsterZoneGroups(model, m)
  const groups = onlyZoneId ? allGroups.filter((g) => g.zone?.id === onlyZoneId) : allGroups
  const multi = groups.length > 1
  const reagent = monsterReagentCache(model, m)
  groups.forEach((g) => {
    pins.push({
      x: g.x,
      y: g.y,
      tone,
      color,
      label: m.name,
      sub: sub(g, multi),
      ...(subHtml ? { subHtml: subHtml(g, multi) } : {}),
      ...(reagent ? { badge: { icon: reagent.icon, title: reagent.title } } : {}),
      active: typeof active === 'function' ? active(g) : active,
      monsterId: m.id,
      zoneId: g.zone?.id,
      avoid: g.pts,
      onClick: () => onClick(g),
    })
  })
}

function strHash(text: string): number {
  let hash = 0
  for (let i = 0; i < text.length; i += 1) hash = (Math.imul(hash, 31) + text.charCodeAt(i)) >>> 0
  return hash
}

export function buildMapView(
  model: FarmModel,
  mode: Mode,
  metricKey: MetricKey,
  playerLvl: number,
  sel: Selection | null,
  spotList: FarmMonsterModel[],
  itemList: FarmItemModel[],
  zoneList: FarmZone[],
  actions: FarmMapActions,
  glowOff?: ReadonlySet<string>,
  glowMasterOff = false,
  calc?: CalcMapInput,
  spotZone?: string,
): FarmMapView {
  let clusters: FarmCluster[] | null = null
  let highlights: FarmHighlight[] = []
  let fitPoints: FarmHighlight[] | null = null
  let pickIds: number[] = []
  let fitKey = `${mode}:none`
  const pins: FarmMapPin[] = []
  const pills: PillSpec[] = []

  // «Просчитать спот»: карта — фон, на ней подсвечена выбранная локация и
  // отмечены каналы спота цветом строки.
  if (mode === 'calc') {
    const zone = model.zoneById.get(calc?.zoneId ?? '')
    if (zone) {
      highlights = zoneHighlight(model, zone.id)
      fitPoints = highlights.length ? highlights : [{ x: zone.x, y: zone.y, tone: 'zone' }]
      fitKey = `calc:${zone.id}`
      const rows = calc?.rows ?? []
      const seen = new Set<number>()
      rows.forEach((row, i) => {
        if (seen.has(row.id)) return
        seen.add(row.id)
        const m = model.monsterById.get(row.id)
        if (!m) return
        const color = ROW_COLORS[i % ROW_COLORS.length]
        addMonsterPins(
          pins,
          model,
          m,
          color,
          'calc',
          false,
          (g) => `×${row.count} · респ. ${fmtSec(row.resp)}${g.zone && g.zone.id !== zone.id ? ` · ${g.zone.name}` : ''}`,
          () => {},
          undefined,
          monsterInZone(m, zone.id) ? zone.id : undefined,
        )
      })
      pills.push(pill(zone.name, `${fmt(zone.pts)} т.`, 'zone'))
      const mobs = rows.reduce((sum, r) => sum + r.count, 0)
      pills.push(pill('Каналов', rows.length))
      pills.push(pill('Мобов', mobs))
    } else {
      fitKey = 'calc:none'
    }
    return { clusters, highlights: highlights.length ? highlights : null, pins, pickIds, fitPoints, fitKey, pills }
  }

  if (mode === 'spots') {
    clusters = spotClustersFor(model, metricKey, playerLvl)
    pickIds = spotList.map((m) => m.id)
    const metric = metricOf(metricKey)
    const m = sel?.type === 'monster' ? model.monsterById.get(sel.id) : undefined
    const selMonsterZone =
      m && sel?.type === 'monster'
        ? sel.fromZone && monsterInZone(m, sel.fromZone)
          ? sel.fromZone
          : m.zone
        : undefined

    // Метки: все монстры текущего списка «Спотов» цветом полосы уровней,
    // по одному пину на локацию, где у монстра есть точки спавна. Выбран
    // только пин той локации, чья карточка открыта.
    for (const mm of spotList) {
      const selected = m != null && mm.id === m.id
      const band = levelBand(mm.lvl)
      addMonsterPins(
        pins,
        model,
        mm,
        band.color,
        band.id,
        (g) => selected && (selMonsterZone == null || g.zone?.id === selMonsterZone),
        (g) => `L${mm.lvl} · ${g.n} т.${g.zone ? ` · ${g.zone.name}` : ''}`,
        (g) => actions.pickMonster(mm.id, g.zone?.id),
        undefined,
        spotZone || undefined,
      )
    }

    if (m) {
      const eff = effectiveSpot(m, playerLvl)
      const focusZone = selMonsterZone ? model.zoneById.get(selMonsterZone) : undefined
      highlights = monsterHighlight(m, 'selected', levelColor(m.lvl), focusZone?.id).map((h) => ({
        ...h,
        group: m && levelBand(m.lvl).id,
      }))
      fitPoints = highlights
      pills.push(
        pill(
          `${metric.short} за убийство`,
          metric.fmt(metricFromEff(eff, metricKey)),
          metric.tone,
          metric.key !== 'xp',
          metric.key !== 'xp' ? monsterMetricChest(m, metricKey) : null,
        ),
      )
      pills.push(pill('Опыт', fmtCompact(eff.xp), 'xp'))
      if (focusZone) {
        pills.push(
          pill(
            'Точек спавна',
            `${monsterZonePointCount(m, focusZone.id)} · ${focusZone.name}`,
          ),
        )
      } else {
        const mZones = monsterZoneIds(m)
          .map((zoneId) => model.zoneById.get(zoneId))
          .filter((z): z is FarmZone => Boolean(z))
        const zoneParts = mZones.map((z) =>
          mZones.length > 1 ? `${z.name} — ${monsterZonePointCount(m, z.id)}` : z.name,
        )
        pills.push(
          pill('Точек спавна', `${m.pts.length}${zoneParts.length ? ` · ${zoneParts.join(' · ')}` : ''}`),
        )
      }
      fitKey = `sp:${m.id}:${focusZone?.id ?? ''}`
    } else if (spotList.length) {
      // Без выбора центрируем карту на подходящих по уровню монстрах,
      // чтобы их пины и свечение были видны между панелями сразу.
      fitPoints = spotList.flatMap((mm) =>
        mm.pts.map(([x, y]) => ({ x, y, tone: 'gold' })),
      )
      const sig = spotList.reduce((acc, mm) => (Math.imul(acc, 31) + mm.id) >>> 0, 0)
      fitKey = `sp:fit:${Math.round(playerLvl)}:${spotList.length}:${sig}`
    } else {
      fitKey = 'sp:none'
      pills.push(pill('Ничего не найдено', 'сбросьте фильтры'))
    }
  } else if (mode === 'items') {
    let item: FarmItemModel | undefined
    let monster: FarmMonsterModel | undefined
    if (sel?.type === 'item') item = model.itemById.get(sel.id)
    else if (sel?.type === 'monster') {
      monster = model.monsterById.get(sel.id)
      if (sel.fromItem != null) item = model.itemById.get(sel.fromItem)
    }
    const info = item ? model.itemInfo.get(item.id) : undefined
    if (item && info) {
      clusters = itemClustersFor(model, item.id)
      pickIds = info.rows.map((r) => r.monster.id)
      const metric = metricOf(metricKey)
      const activeMonster = monster
      const selZoneId =
        sel?.type === 'monster' && monster && sel.fromZone && monsterInZone(monster, sel.fromZone)
          ? sel.fromZone
          : undefined
      // Группа выбранного монстра в легенде предметов: дроп / спойл / оба.
      const activeRow = monster ? info.rows.find((r) => r.monster.id === monster.id) : undefined
      const activeTone = activeRow ? (activeRow.both ? 'both' : activeRow.drop ? 'drop' : 'spoil') : null
      if (monster) {
        highlights = monsterHighlight(monster, 'selected', levelColor(monster.lvl), selZoneId).map((h) => ({
          ...h,
          group: activeTone ?? undefined,
        }))
        fitPoints = highlights
      } else {
        highlights = itemHighlight(info)
        fitPoints = highlights
      }
      // Метки: только монстры выбранного предмета (все строки его добычи),
      // цвет — как в легенде предметов, по одному пину на локацию.
      for (const row of info.rows) {
        const mm = row.monster
        const tone = row.both ? 'both' : row.drop ? 'drop' : 'spoil'
        const chancePlain: string[] = []
        const chanceHtml: string[] = []
        if (row.drop) {
          const text = `дроп ${fmtChance(row.drop.chance)}`
          chancePlain.push(text)
          chanceHtml.push(`<span class="t-drop">${esc(text)}</span>`)
        }
        if (row.spoil) {
          const text = `спойл ${fmtChance(row.spoil.chance)}`
          chancePlain.push(text)
          chanceHtml.push(`<span class="t-spoil">${esc(text)}</span>`)
        }
        const selected = activeMonster != null && mm.id === activeMonster.id
        addMonsterPins(
          pins,
          model,
          mm,
          CANVAS_TONES[tone],
          tone,
          (g) => selected && (selZoneId == null || g.zone?.id === selZoneId),
          (g) =>
            `L${mm.lvl} · ${chancePlain.join(' · ')}${g.zone ? ` · ${g.zone.name}` : ''}`,
          (g) => actions.pickMonster(mm.id, g.zone?.id),
          (g) =>
            `L${mm.lvl} · ${chanceHtml.join(' · ')}${g.zone ? ` · ${esc(g.zone.name)}` : ''}`,
        )
      }
      const totalPts = info.rows.reduce((acc, r) => acc + r.monster.pts.length, 0)
      if (monster) {
        pills.push(
          pill(
            item.name,
            item.price != null ? fmtCompact(item.price) : '',
            'drop',
            item.price != null,
            item.priceChest,
          ),
        )
        pills.push(
          pill(
            `${metric.short} за убийство`,
            metric.fmt(metric.get(monster)),
            metric.tone,
            metric.key !== 'xp',
            metric.key !== 'xp' ? monsterMetricChest(monster, metricKey) : null,
          ),
        )
        pills.push(pill('Опыт', fmtCompact(monster.xp), 'xp'))
        const focusZone = selZoneId ? model.zoneById.get(selZoneId) : undefined
        if (focusZone) {
          pills.push(
            pill(
              'Точек',
              `${monsterZonePointCount(monster, focusZone.id)} · ${focusZone.name}`,
            ),
          )
        } else {
          pills.push(pill('Точек', monster.pts.length))
        }
        fitKey = `itm:${monster.id}:${item.id}:${selZoneId ?? ''}`
      } else {
        pills.push(
          pill(
            'Цена рынка',
            item.price != null ? fmtCompact(item.price) : 'нет цены',
            'drop',
            item.price != null,
            item.priceChest,
          ),
        )
        pills.push(pill('Дроп', info.dropN, 'drop'))
        pills.push(pill('Спойл', info.spoilN, 'spoil'))
        pills.push(pill('Локаций', info.zones.length, 'zone'))
        pills.push(pill('Точек', totalPts, 'total'))
        fitKey = `it:${item.id}:${sel?.type === 'item' ? (sel.fromMonster ?? '') : ''}`
      }
    } else if (!itemList.length) {
      fitKey = 'it:none'
      pills.push(pill('Предметы не найдены', 'измените запрос'))
    } else {
      fitKey = 'it:none'
    }
  } else if (mode === 'zones') {
    clusters = buildZoneClusters(model)
    const z = sel?.type === 'zone' ? model.zoneById.get(sel.id) : undefined
    const m = sel?.type === 'monster' ? model.monsterById.get(sel.id) : undefined
    const metric = metricOf(metricKey)
    const selZoneId =
      sel?.type === 'monster' && m && sel.fromZone && monsterInZone(m, sel.fromZone)
        ? sel.fromZone
        : undefined
    const activeZoneId = z ? z.id : m ? (selZoneId ?? m.zone) : null
    const zone = activeZoneId != null ? model.zoneById.get(activeZoneId) : undefined
    if (activeZoneId) pickIds = [...(model.zonePointIds.get(activeZoneId) ?? [])]

    const anchorOf = (zoneId: string, fallback?: FarmZone) => {
      const raw = model.zonePts.get(zoneId) ?? []
      if (raw.length > 0) {
        return {
          x: raw.reduce((sum, p) => sum + p.x, 0) / raw.length,
          y: raw.reduce((sum, p) => sum + p.y, 0) / raw.length,
        }
      }
      const zz = fallback ?? model.zoneById.get(zoneId)
      return { x: zz?.x ?? 50, y: zz?.y ?? 50 }
    }

    // Пины локаций: на карте всегда видны все локации из отфильтрованного
    // списка, пока их не скрыли легендой (полоса уровней) или фильтрами.
    for (const zz of zoneList) {
      const anchor = anchorOf(zz.id, zz)
      const avgLvl = Math.round((zz.levelMin + zz.levelMax) / 2)
      const tone = model.zoneBand.get(zz.id) || levelBand(avgLvl).id
      const color = model.zoneColor.get(zz.id) || levelBand(avgLvl).color
      const active = activeZoneId === zz.id
      pins.push({
        x: anchor.x,
        y: anchor.y,
        tone,
        color,
        shape: 'hex',
        big: active,
        label: zz.name,
        sub: `${fmt(zz.pts)} т. · L${zz.levelMin}${zz.levelMax !== zz.levelMin ? `–${zz.levelMax}` : ''}`,
        active,
        zoneId: zz.id,
        avoid: (model.zonePts.get(zz.id) ?? []).map((p) => [p.x, p.y] as [number, number]),
        onClick: () => actions.selectZone(zz.id),
      })
    }

    if (zone) {
      const activeMonster = m && activeZoneId === zone.id ? m : undefined
      const zonePointsRaw = model.zonePts.get(zone.id) ?? []
      // Точки респауна выбранной зоны красим по полосе уровней монстра:
      // скрытая в легенде полоса убирает и свои точки.
      const zoneHighlights = zoneHighlight(model, zone.id).map((h, i) => ({
        ...h,
        group: levelBand(zonePointsRaw[i]?.lvl ?? zone.levelMax).id,
      }))
      const zoneMons = (model.zoneMonsters.get(zone.id) ?? [])
        .slice()
        .sort((a, b) => metric.get(b) - metric.get(a) || b.xp - a.xp)
      // Метки монстров — только у выбранной локации; цвет — полоса уровней.
      const money = metric.key !== 'xp'
      for (const mm of zoneMons) {
        const active = activeMonster != null && mm.id === activeMonster.id
        const band = levelBand(mm.lvl)
        const val = metric.fmt(metric.get(mm))
        const tail = (g: MonsterZoneGroup) => (g.zone && g.n > 1 ? ` · ${g.n} т.` : '')
        addMonsterPins(
          pins,
          model,
          mm,
          band.color,
          band.id,
          (g) => active && g.zone?.id === zone.id,
          (g) => `L${mm.lvl} · ${val}${tail(g)}`,
          (g) => actions.pickMonster(mm.id, g.zone?.id ?? zone.id),
          (g) =>
            money
              ? `L${mm.lvl} · ${priceHtml(val, monsterMetricChest(mm, metricKey))}${tail(g)}`
              : `L${mm.lvl} · <span class="t-xp">${esc(val)}</span>${tail(g)}`,
          zone.id,
        )
      }

      if (z) {
        highlights = zoneHighlights
        fitPoints = highlights
        const zoneTop = model.zoneTop.get(z.id) ?? { xpTop: 0, revTop: 0, revTopChest: null }
        pills.push(pill('Точек в зоне', fmt(z.pts), 'zone'))
        pills.push(pill('Основных монстров', z.primary))
        pills.push(pill('Топ опыта', fmtCompact(zoneTop.xpTop), 'xp'))
        pills.push(pill('Топ выручки', fmtCompact(zoneTop.revTop), 'total', true, zoneTop.revTopChest))
        fitKey = `zn:${z.id}`
      } else if (m) {
        clusters = (clusters ?? []).map((c) => ({ ...c, intensity: c.intensity * 0.3 }))
        const zonePoints = monsterZonePointCount(m, zone.id)
        highlights = monsterHighlight(m, 'selected', levelColor(m.lvl), zone.id).map((h) => ({
          ...h,
          group: levelBand(m.lvl).id,
        }))
        fitPoints = highlights
        pills.push(pill(zone.name, `L${zone.levelMin}${zone.levelMax !== zone.levelMin ? `–${zone.levelMax}` : ''}`, 'zone'))
        pills.push(
          pill(
            `${metric.short} за убийство`,
            metric.fmt(metric.get(m)),
            metric.tone,
            metric.key !== 'xp',
            metric.key !== 'xp' ? monsterMetricChest(m, metricKey) : null,
          ),
        )
        pills.push(pill('Опыт', fmtCompact(m.xp), 'xp'))
        pills.push(pill('Точек', zonePoints))
        fitKey = `znm:${m.id}:${zone.id}`
      }
    } else if (!zoneList.length) {
      fitKey = 'zn:none'
      pills.push(pill('Локации не найдены', 'сбросьте фильтры'))
    } else {
      // Без выбора показываем на карте все локации выборки и кадрируем по ним.
      fitPoints = zoneList.map((zz) => ({ ...anchorOf(zz.id, zz), tone: 'zone' }))
      fitKey = `zn:fit:${zoneList.length}:${strHash(zoneList.map((zz) => zz.id).join(','))}`
    }
  }

  // Группы легенды гасят свои кластеры, скрывают пины монстров и локаций
  // этого цвета, а также их точки респауна. Общий переключатель «Свечение»
  // управляет только кластерами.
  const hiddenGroup = (group: string | undefined) =>
    Boolean(group && glowOff && glowOff.has(group))
  if (glowOff && glowOff.size) {
    for (let i = pins.length - 1; i >= 0; i--) {
      const p = pins[i]
      if (p.tone && glowOff.has(p.tone)) pins.splice(i, 1)
    }
    highlights = highlights.filter((h) => !hiddenGroup(h.group))
  }
  if (clusters && (glowMasterOff || (glowOff && glowOff.size))) {
    const visible = clusters.filter((c) => !(glowMasterOff || hiddenGroup(c.group)))
    clusters = visible.length ? visible : null
  }

  return {
    clusters,
    highlights: highlights.length ? highlights : null,
    pins,
    pickIds,
    fitPoints,
    fitKey,
    pills,
  }
}
