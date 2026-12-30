/*
 * Чистая логика раздела «Фарм»: фильтры, сортировка, выбор и эффективные
 * значения при уровне персонажа (для «Спотов»).
 */
import {
  LEVEL_TONES,
  compareAlchemyZones,
  effectiveSpot,
  isSpotSuitable,
  metricFromEff,
  metricOf,
  mergeChest,
  monsterCacheFlowInZone,
  monsterInZone,
  monsterMetricChest,
  monsterZoneIds,
  monsterZonePointCount,
  spotMatch,
  type EffectiveSpot,
  type FarmChestMark,
  type FarmItemModel,
  type FarmModel,
  type FarmMonsterModel,
  type FarmZone,
  type LevelBandId,
  type MetricKey,
  type SpotDamageMode,
} from '@/lib/farm'

export type Mode = 'spots' | 'items' | 'zones' | 'calc'
export type ItemFilter = 'all' | 'priced' | 'drop' | 'spoil'
export type ItemGrade = 'all' | 'NG' | 'D' | 'C' | 'B' | 'A' | 'S'
export type ZoneBand = 'all' | LevelBandId

export type Selection =
  | { type: 'monster'; id: number; fromItem?: number; fromZone?: string }
  | {
      type: 'item'
      id: number
      fromMonster?: number
      fromMode?: Mode
      fromZone?: string
      fromItem?: number
    }
  | { type: 'zone'; id: string }

export interface ExplorerState {
  mode: Mode
  metric: MetricKey
  /** Режим рейтинга в «Спотах»: все / физ / маг / КДЛ / алхимия. */
  damage: SpotDamageMode
  query: string
  playerLvl: number
  zone: string
  itemQuery: string
  itemFilter: ItemFilter
  itemGrade: ItemGrade
  zoneQuery: string
  zoneBand: ZoneBand
  /** Отключённые группы свечения (id из легенды текущего режима). */
  glowOff: Set<string>
  /** Общий переключатель «Свечение»: гасит все кластеры, но не скрывает пины. */
  glowMasterOff: boolean
  sel: Selection | null
  expandedZones: Set<string>
  /** Раскрытые группы локаций в списке «Спотов» (по умолчанию свёрнуты). */
  expandedSpots: Set<string>
  leftOpen: boolean
  rightOpen: boolean
}

/** Лимит строк списка предметов. */
export const LIST_LIMIT = 120

/** Лимит строк (монстр × локация) в списке «Споты»: локация не режется. */
export const SPOT_LIST_LIMIT = 250

export const TONE_RGB: Record<string, string> = {
  xp: '99,179,255',
  drop: '240,210,100',
  spoil: '183,156,255',
  total: '95,224,164',
  zone: '112,187,255',
}

export const BANDS: Record<ZoneBand, [number, number] | null> = {
  all: null,
  '1-19': [1, 19],
  '20-39': [20, 39],
  '40-51': [40, 51],
  '52-63': [52, 63],
  '64-69': [64, 69],
  '70+': [70, 999],
}

export const ITEM_FILTERS: { id: ItemFilter; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'priced', label: 'С ценой' },
  { id: 'drop', label: 'Дроп' },
  { id: 'spoil', label: 'Спойл' },
]

/** Порядок грейдов в фильтре предметов: от младшего к старшему. */
export const ITEM_GRADE_ORDER: Exclude<ItemGrade, 'all'>[] = ['NG', 'D', 'C', 'B', 'A', 'S']

export const ITEM_GRADES: { id: ItemGrade; label: string }[] = [
  { id: 'all', label: 'Все' },
  ...ITEM_GRADE_ORDER.map((grade) => ({ id: grade as ItemGrade, label: grade })),
]

export const ZONE_BANDS: { id: ZoneBand; label: string }[] = [
  { id: 'all', label: 'Все уровни' },
  ...LEVEL_TONES.map((t) => ({ id: t.id as ZoneBand, label: t.label })),
]

export function clampLevel(value: number, levels: { min: number; max: number }): number {
  if (!Number.isFinite(value)) return levels.max
  return Math.max(levels.min, Math.min(levels.max, Math.round(value)))
}

/** Эффективные значения всех монстров при уровне персонажа (для «Спотов»). */
export function effectiveMap(
  model: FarmModel,
  playerLvl: number,
): Map<number, EffectiveSpot> {
  const out = new Map<number, EffectiveSpot>()
  for (const m of model.monsters) out.set(m.id, effectiveSpot(m, playerLvl))
  return out
}

export interface SpotZoneStat {
  /** Сколько уникальных монстров локации попало в выборку. */
  n: number
  /** Сколько у них всего точек спавна. */
  pts: number
  /** Поток метрики в час со всех точек: Σ(точек × значение × 3600 / респаун). */
  hourly: number
  /** Средний поток метрики в час на одну точку спавна: hourly / pts. */
  avg: number
  /**
   * Рейтинг локации для выбранных метрики и режима урона: avg × compat
   * (в режимах «Физ», «Маг», «КДЛ»). Для «Все» и «Алхимия» совпадает с avg.
   * Именно по нему сортируются локации и он показывается в шапке группы.
   */
  rating: number
  /**
   * Средний коэффициент соответствия локации выбранному режиму урона
   * (0.6–1.4). Считается по хвосту убийств: точки × скорость респауна ×
   * штраф уровня. Для «Все» равен 0 и не используется.
   */
  compat: number
  /** Отметка сундучка у метрики локации (опыт — всегда null). */
  chest: FarmChestMark | null
}

/**
 * Ценность точки спавна по локациям с учётом респауна.
 *
 * Сумма по уникальным монстрам зависит от числа названий в локации, а не
 * от того, сколько там реально точек. Поэтому ценность считается на одну
 * точку спавна: каждая точка даёт value / respSec убийств в секунду, или
 * value × 3600 / respSec метрики в час. Чем дольше респаун, тем меньше
 * вклад монстра; мобы с «Нет» респауна потока не дают (0). Штрафы уровня
 * уже учтены в effMap.
 *
 * В режимах «Физ», «Маг» и «КДЛ» дополнительно считается соответствие
 * локации: среднее коэффициентов монстров, взвешенное по частоте убийств
 * их точек (точек × 3600 / респаун) и с поправкой на штрафы уровня.
 * Рейтинг локации — это avg × compat: метрика на точку спавна в час с
 * поправкой на соответствие урону. Сами опыт и выручка в строках монстров
 * при этом не меняются. В режиме «Алхимия» рейтинг локации считается
 * отдельно (FarmModel.zoneAlchemy), а здесь остаются только счётчики и
 * метрика.
 */
export function spotZoneStats(
  spotList: FarmMonsterModel[],
  metricKey: MetricKey,
  effMap: Map<number, EffectiveSpot>,
  damage: SpotDamageMode = 'all',
): Map<string, SpotZoneStat> {
  const metric = metricOf(metricKey)
  const out = new Map<string, SpotZoneStat>()
  const withCompat = damage === 'phys' || damage === 'magic' || damage === 'kdl'
  const compatParts = new Map<string, { sum: number; weight: number; fallbackSum: number; fallbackWeight: number }>()
  for (const m of spotList) {
    const eff = effMap.get(m.id)
    const value = eff ? metricFromEff(eff, metricKey) : metric.get(m)
    const resp = m.respSec
    const ratePerPoint = resp != null && Number.isFinite(resp) && resp > 0 ? 3600 / resp : 0
    const split = Boolean(m.pointZones?.length)
    const zoneIds = split ? monsterZoneIds(m) : [m.zone]
    for (const zoneId of zoneIds) {
      // У монстра с точками в нескольких локациях вклад каждой локации
      // считается только по её точкам спавна.
      const pts = split ? monsterZonePointCount(m, zoneId) : (m.pts?.length ?? 0)
      if (split && pts <= 0) continue
      const stat = out.get(zoneId) ?? {
        n: 0,
        pts: 0,
        hourly: 0,
        avg: 0,
        rating: 0,
        compat: 0,
        chest: null,
      }
      stat.n += 1
      stat.pts += pts
      stat.hourly += pts * value * ratePerPoint
      stat.chest = mergeChest(stat.chest, monsterMetricChest(m, metricKey))
      out.set(zoneId, stat)

      if (withCompat) {
        const k = spotMatch(m, damage)
        const penalty = eff ? (eff.xpMult + eff.lootMult) / 2 : 1
        const weight = pts * ratePerPoint * penalty
        const fallbackWeight = pts > 0 ? pts * penalty : penalty
        const part = compatParts.get(zoneId) ?? {
          sum: 0,
          weight: 0,
          fallbackSum: 0,
          fallbackWeight: 0,
        }
        if (weight > 0) {
          part.sum += k * weight
          part.weight += weight
        }
        if (fallbackWeight > 0) {
          part.fallbackSum += k * fallbackWeight
          part.fallbackWeight += fallbackWeight
        }
        compatParts.set(zoneId, part)
      }
    }
  }
  for (const [zoneId, stat] of out) {
    stat.avg = stat.pts > 0 ? stat.hourly / stat.pts : 0
    if (withCompat) {
      const part = compatParts.get(zoneId)
      if (part && part.weight > 0) stat.compat = part.sum / part.weight
      else if (part && part.fallbackWeight > 0) stat.compat = part.fallbackSum / part.fallbackWeight
      else stat.compat = 1
    }
    stat.rating = withCompat ? stat.avg * stat.compat : stat.avg
  }
  return out
}

/** Локации с Reagent Carrier в порядке рейтинга алхимии: id → место (0 — топ). */
function alchemyZoneRanks(model: FarmModel, zoneFilter: string): Map<string, number> {
  const ids = model.data.zones
    .map((z) => z.id)
    .filter(
      (id) =>
        (!zoneFilter || id === zoneFilter) &&
        (model.zoneAlchemy.get(id)?.carriers ?? 0) > 0,
    )
  ids.sort((a, b) => {
    const diff = compareAlchemyZones(model.zoneAlchemy.get(a), model.zoneAlchemy.get(b))
    if (diff) return diff
    return (model.zoneById.get(a)?.name || a).localeCompare(
      model.zoneById.get(b)?.name || b,
      'ru',
    )
  })
  const rank = new Map<string, number>()
  ids.forEach((id, i) => rank.set(id, i))
  return rank
}

/** Локации монстра, участвующие в режиме «Алхимия» (только споты с носителями). */
function alchemyZonesOf(
  m: FarmMonsterModel,
  zoneFilter: string,
  ranks: Map<string, number>,
): string[] {
  if (zoneFilter) {
    return monsterInZone(m, zoneFilter) && ranks.has(zoneFilter) ? [zoneFilter] : []
  }
  return monsterZoneIds(m).filter((id) => ranks.has(id))
}

/** Локации, в которых строка монстра попадает в группы «Спотов». */
export function spotZonesOf(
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

export interface SpotGroupRow {
  m: FarmMonsterModel
  /** Место монстра в общем отсортированном spotList (не позиция строки в группе). */
  index: number
}

export interface SpotGroup {
  zoneId: string
  rows: SpotGroupRow[]
}

export interface SpotGroupsView {
  /** Локации, попавшие в лимит, каждая целиком. */
  groups: SpotGroup[]
  /** Статистика по всем подходящим локациям, а не только по показанным. */
  zoneStats: Map<string, SpotZoneStat>
  totalGroups: number
  shownRows: number
  totalRows: number
  truncated: boolean
}

/**
 * Группы списка «Споты». Локации сортируются по рейтингу всех своих
 * монстров (метрика × соответствие урону), внутри локации порядок монстров —
 * как в отсортированном spotList. Лимит строк применяется только к целым
 * локациям: следующая локация либо входит полностью, либо не входит вовсе.
 */
export function buildSpotGroups(
  model: FarmModel,
  spotList: FarmMonsterModel[],
  metricKey: MetricKey,
  effMap: Map<number, EffectiveSpot>,
  damage: SpotDamageMode = 'all',
  zoneFilter = '',
): SpotGroupsView {
  const zoneStats = spotZoneStats(spotList, metricKey, effMap, damage)
  const isAlchemy = damage === 'alchemy'
  const alchemyOk = isAlchemy
    ? (zoneId: string) => (model.zoneAlchemy.get(zoneId)?.carriers ?? 0) > 0
    : undefined
  const allGroups: SpotGroup[] = []
  const byZone = new Map<string, SpotGroup>()
  spotList.forEach((m, index) => {
    for (const zoneId of spotZonesOf(m, zoneFilter || undefined, alchemyOk)) {
      let g = byZone.get(zoneId)
      if (!g) {
        g = { zoneId, rows: [] }
        byZone.set(zoneId, g)
        allGroups.push(g)
      }
      g.rows.push({ m, index })
    }
  })
  const avgOf = (zoneId: string) => zoneStats.get(zoneId)?.avg ?? 0
  const ratingOf = (zoneId: string) => zoneStats.get(zoneId)?.rating ?? 0
  const compatOf = (zoneId: string) => zoneStats.get(zoneId)?.compat ?? 0
  const nameOf = (zoneId: string) => model.zoneById.get(zoneId)?.name || ''
  if (isAlchemy) {
    allGroups.sort(
      (a, b) =>
        compareAlchemyZones(
          model.zoneAlchemy.get(a.zoneId),
          model.zoneAlchemy.get(b.zoneId),
        ) || nameOf(a.zoneId).localeCompare(nameOf(b.zoneId), 'ru'),
    )
  } else {
    allGroups.sort(
      (a, b) =>
        ratingOf(b.zoneId) - ratingOf(a.zoneId) ||
        avgOf(b.zoneId) - avgOf(a.zoneId) ||
        compatOf(b.zoneId) - compatOf(a.zoneId) ||
        nameOf(a.zoneId).localeCompare(nameOf(b.zoneId), 'ru'),
    )
  }
  const totalRows = allGroups.reduce((sum, g) => sum + g.rows.length, 0)
  const groups: SpotGroup[] = []
  let shownRows = 0
  for (const g of allGroups) {
    // Первая локация входит целиком даже если одна превышает лимит:
    // дробить локацию нельзя.
    if (groups.length > 0 && shownRows + g.rows.length > SPOT_LIST_LIMIT) break
    groups.push(g)
    shownRows += g.rows.length
  }
  return {
    groups,
    zoneStats,
    totalGroups: allGroups.length,
    shownRows,
    totalRows,
    truncated: groups.length < allGroups.length,
  }
}

export function filterSpots(
  model: FarmModel,
  query: string,
  zone: string,
  metric: MetricKey,
  playerLvl: number,
  effMap?: Map<number, EffectiveSpot>,
  damage: SpotDamageMode = 'all',
): FarmMonsterModel[] {
  const q = query.trim().toLowerCase()
  const eff = effMap ?? effectiveMap(model, playerLvl)
  const alchemy = damage === 'alchemy'
  const ranks = alchemy ? alchemyZoneRanks(model, zone) : null
  const out = model.monsters.filter((m) => {
    if (zone && !monsterInZone(m, zone)) return false
    const e = eff.get(m.id) ?? effectiveSpot(m, playerLvl)
    if (!isSpotSuitable(e)) return false
    if (ranks && alchemyZonesOf(m, zone, ranks).length === 0) return false
    if (!q) return true
    const zText = monsterZoneIds(m)
      .flatMap((id) => {
        const z = model.zoneById.get(id)
        return z ? [`${z.name} ${z.hint}`] : []
      })
      .join(' ')
    return `${m.name} ${m.id} ${m.race} ${zText}`.toLowerCase().includes(q)
  })
  const values = new Map<number, number>()
  for (const m of out) {
    const e = eff.get(m.id) ?? effectiveSpot(m, playerLvl)
    values.set(m.id, metricFromEff(e, metric))
  }
  if (ranks) {
    // «Алхимия»: споты идут по баллу, внутри спота сначала носители кешей
    // (по вкладу в поток кешей × простоя), затем остальные монстры спота —
    // их тоже приходится убивать. Лимит списка в buildSpotGroups режет
    // только по границам локаций, не выкидывая монстров из верхних спотов.
    const key = new Map<number, { rank: number; flow: number; score: number }>()
    for (const m of out) {
      const zones = alchemyZonesOf(m, zone, ranks)
      let best = zones[0]
      for (const id of zones) {
        if ((ranks.get(id) ?? Infinity) < (ranks.get(best) ?? Infinity)) best = id
      }
      const flow = m.reagent
        ? monsterCacheFlowInZone(m, monsterZonePointCount(m, best))
        : 0
      key.set(m.id, { rank: ranks.get(best) ?? Infinity, flow, score: flow * (m.simpleK ?? 1) })
    }
    out.sort((a, b) => {
      const ka = key.get(a.id)!
      const kb = key.get(b.id)!
      return (
        ka.rank - kb.rank ||
        Number(Boolean(b.reagent)) - Number(Boolean(a.reagent)) ||
        kb.score - ka.score ||
        kb.flow - ka.flow ||
        (b.simpleK ?? 1) - (a.simpleK ?? 1) ||
        (values.get(b.id) ?? 0) - (values.get(a.id) ?? 0) ||
        b.xp - a.xp ||
        a.lvl - b.lvl
      )
    })
    return out
  }
  out.sort(
    (a, b) =>
      (values.get(b.id) ?? 0) - (values.get(a.id) ?? 0) ||
      b.xp - a.xp ||
      a.lvl - b.lvl,
  )
  return out
}

export function filterItems(
  model: FarmModel,
  itemQuery: string,
  itemFilter: ItemFilter,
  itemGrade: ItemGrade = 'all',
): FarmItemModel[] {
  const iq = itemQuery.trim().toLowerCase()
  const key = itemFilter === 'drop' ? 'drop' : itemFilter === 'spoil' ? 'spoil' : 'total'
  const out = model.items.filter((it) => {
    if (itemGrade !== 'all' && (it.grade || 'NG') !== itemGrade) return false
    if (itemFilter === 'priced' && it.price == null) return false
    if (itemFilter === 'drop' && !it.drop) return false
    if (itemFilter === 'spoil' && !it.spoil) return false
    if (!iq) return true
    return it.name.toLowerCase().includes(iq) || String(it.id) === iq
  })
  out.sort((a, b) => {
    const ea = model.ev.get(a.id)?.[key] || 0
    const eb = model.ev.get(b.id)?.[key] || 0
    if (eb !== ea) return eb - ea
    const pa = a.price ?? -1
    const pb = b.price ?? -1
    if (pb !== pa) return pb - pa
    return a.name.localeCompare(b.name, 'ru')
  })
  return out
}

export function filterZones(
  model: FarmModel,
  zoneQuery: string,
  zoneBand: ZoneBand,
): FarmZone[] {
  const zq = zoneQuery.trim().toLowerCase()
  const band = BANDS[zoneBand] || null
  return model.data.zones.filter((z) => {
    if (band && (z.levelMin > band[1] || z.levelMax < band[0])) return false
    if (!zq) return true
    return `${z.name} ${z.hint} ${z.id}`.toLowerCase().includes(zq)
  })
}

/** Локации для выпадающего фильтра: по алфавиту, «Все локации» остаётся первой опцией. */
export function sortedZones(model: FarmModel): FarmZone[] {
  return model.data.zones
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, 'ru', { sensitivity: 'base' }))
}

/**
 * Локация выбранной карточки/пина монстра: если переданная зона существует
 * и у монстра есть в ней точки — она, иначе основная локация монстра.
 */
export function monsterSelectionZone(
  model: FarmModel,
  m: FarmMonsterModel,
  zoneId?: string | null,
): string {
  if (zoneId && model.zoneById.has(zoneId) && monsterInZone(m, zoneId)) return zoneId
  return m.zone
}

export function selectionKey(sel: Selection | null | undefined): string {
  if (!sel) return ''
  if (sel.type === 'monster') {
    return `m:${sel.id}:${sel.fromItem ?? ''}:${sel.fromZone ?? ''}`
  }
  if (sel.type === 'item') {
    return `i:${sel.id}:${sel.fromMonster ?? ''}:${sel.fromMode ?? ''}:${sel.fromZone ?? ''}:${sel.fromItem ?? ''}`
  }
  return `z:${sel.id}`
}

/** Подходящий выбор для текущего режима и списков (как ensureSelection мокапа). */
export function resolveSelection(
  sel: Selection | null,
  mode: Mode,
  spotList: FarmMonsterModel[],
  itemList: FarmItemModel[],
  zoneList: FarmZone[],
  model: FarmModel,
  spotZone = '',
): Selection | null {
  // «Просчитать спот» — отдельный калькулятор без выбора строки на карте.
  if (mode === 'calc') return null
  if (mode === 'spots') {
    if (
      sel?.type === 'monster' &&
      model.monsterById.has(sel.id) &&
      spotList.some((m) => m.id === sel.id)
    ) {
      const m = model.monsterById.get(sel.id)
      if (!m) return null
      // У мультизонного монстра карточка всегда привязана к одной локации:
      // старая запись без зоны открывается в основной локации монстра.
      const zoneId = monsterSelectionZone(model, m, sel.fromZone)
      // В «Спотах» с фильтром локации карточка другой зоны не видна.
      if (spotZone && zoneId !== spotZone) return null
      return sel.fromZone === zoneId ? sel : { ...sel, fromZone: zoneId }
    }
    return null
  }
  if (mode === 'items') {
    if (
      sel?.type === 'monster' &&
      sel.fromItem != null &&
      model.itemById.has(sel.fromItem) &&
      model.monsterById.has(sel.id)
    ) {
      if (sel.fromZone == null) return sel
      const m = model.monsterById.get(sel.id)
      // Локация выбранного пина могла устареть после переноса точек.
      if (m && model.zoneById.has(sel.fromZone) && monsterInZone(m, sel.fromZone)) return sel
      const { fromZone: _drop, ...rest } = sel
      return rest
    }
    if (sel?.type === 'item') {
      if (sel.fromMonster != null && model.itemById.has(sel.id)) return sel
      if (itemList.some((it) => it.id === sel.id)) return sel
    }
    return null
  }
  if (sel?.type === 'monster' && sel.fromZone != null && model.monsterById.has(sel.id)) {
    const m = model.monsterById.get(sel.id)
    if (!m) return null
    const zoneId = monsterSelectionZone(model, m, sel.fromZone)
    if (!model.zoneById.has(zoneId) || !zoneList.some((z) => z.id === zoneId)) return null
    return sel.fromZone === zoneId ? sel : { ...sel, fromZone: zoneId }
  }
  if (sel?.type === 'zone' && zoneList.some((z) => z.id === sel.id)) return sel
  return null
}
