/*
 * Чистая логика раздела «Фарм»: фильтры, сортировка, выбор и эффективные
 * значения при уровне персонажа (для «Спотов»).
 */
import {
  LEVEL_TONES,
  effectiveSpot,
  isSpotSuitable,
  metricFromEff,
  metricOf,
  mergeChest,
  monsterMetricChest,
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
  /** Тип урона для коэффициента соответствия в «Спотах»: все / физ / маг. */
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

export const LIST_LIMIT = 120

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
 * Сами опыт и выручка при этом не меняются.
 */
export function spotZoneStats(
  spotList: FarmMonsterModel[],
  metricKey: MetricKey,
  effMap: Map<number, EffectiveSpot>,
  damage: SpotDamageMode = 'all',
): Map<string, SpotZoneStat> {
  const metric = metricOf(metricKey)
  const out = new Map<string, SpotZoneStat>()
  const compatParts = new Map<string, { sum: number; weight: number; fallbackSum: number; fallbackWeight: number }>()
  for (const m of spotList) {
    const eff = effMap.get(m.id)
    const value = eff ? metricFromEff(eff, metricKey) : metric.get(m)
    const pts = m.pts?.length ?? 0
    const resp = m.respSec
    const ratePerPoint = resp != null && Number.isFinite(resp) && resp > 0 ? 3600 / resp : 0
    const stat = out.get(m.zone) ?? {
      n: 0,
      pts: 0,
      hourly: 0,
      avg: 0,
      compat: 0,
      chest: null,
    }
    stat.n += 1
    stat.pts += pts
    stat.hourly += pts * value * ratePerPoint
    stat.chest = mergeChest(stat.chest, monsterMetricChest(m, metricKey))
    out.set(m.zone, stat)

    if (damage !== 'all') {
      const k = spotMatch(m, damage)
      const penalty = eff ? (eff.xpMult + eff.lootMult) / 2 : 1
      const weight = pts * ratePerPoint * penalty
      const fallbackWeight = pts > 0 ? pts * penalty : penalty
      const part = compatParts.get(m.zone) ?? {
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
      compatParts.set(m.zone, part)
    }
  }
  for (const [zoneId, stat] of out) {
    stat.avg = stat.pts > 0 ? stat.hourly / stat.pts : 0
    if (damage !== 'all') {
      const part = compatParts.get(zoneId)
      if (part && part.weight > 0) stat.compat = part.sum / part.weight
      else if (part && part.fallbackWeight > 0) stat.compat = part.fallbackSum / part.fallbackWeight
      else stat.compat = 1
    }
  }
  return out
}

export function filterSpots(
  model: FarmModel,
  query: string,
  zone: string,
  metric: MetricKey,
  playerLvl: number,
  effMap?: Map<number, EffectiveSpot>,
): FarmMonsterModel[] {
  const q = query.trim().toLowerCase()
  const eff = effMap ?? effectiveMap(model, playerLvl)
  const out = model.monsters.filter((m) => {
    if (zone && m.zone !== zone) return false
    const e = eff.get(m.id) ?? effectiveSpot(m, playerLvl)
    if (!isSpotSuitable(e)) return false
    if (!q) return true
    const z = model.zoneById.get(m.zone)
    return `${m.name} ${m.id} ${m.race} ${z?.name || ''} ${z?.hint || ''}`
      .toLowerCase()
      .includes(q)
  })
  const values = new Map<number, number>()
  for (const m of out) {
    const e = eff.get(m.id) ?? effectiveSpot(m, playerLvl)
    values.set(m.id, metricFromEff(e, metric))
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
): Selection | null {
  // «Просчитать спот» — отдельный калькулятор без выбора строки на карте.
  if (mode === 'calc') return null
  if (mode === 'spots') {
    if (
      sel?.type === 'monster' &&
      model.monsterById.has(sel.id) &&
      spotList.some((m) => m.id === sel.id)
    ) {
      return sel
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
      return sel
    }
    if (sel?.type === 'item') {
      if (sel.fromMonster != null && model.itemById.has(sel.id)) return sel
      if (itemList.some((it) => it.id === sel.id)) return sel
    }
    return null
  }
  if (
    sel?.type === 'monster' &&
    sel.fromZone != null &&
    model.zoneById.has(sel.fromZone) &&
    model.monsterById.has(sel.id) &&
    zoneList.some((z) => z.id === sel.fromZone)
  ) {
    return sel
  }
  if (sel?.type === 'zone' && zoneList.some((z) => z.id === sel.id)) return sel
  return null
}
