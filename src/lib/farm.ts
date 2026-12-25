/*
 * «Фарм»: статика монстров/локаций/предметов и расчёт выручки по ценам
 * текущей пати.
 *
 * public/farm.json не содержит цен: он собирается из masterwork.wiki и
 * справочника рынка скриптом scripts/build-farm-data.mjs. Цены, EV, топы и
 * покрытие считаются здесь в рантайме из db.market.prices конкретной пати —
 * поэтому чужие цены в раздел не попадают.
 */

import type { MarketPriceEntry } from '@/types'
import { chestPrice } from './chestPrice'
import { priceSideOf, type PriceEntry } from './market'
import { userTimeZone, wallTimeAt } from './timezone'

// ------------------------------------------------------------------- данные

export interface FarmData {
  generatedAt?: string
  source?: { hunt?: string; locationsSyncedAt?: string | null }
  counts: {
    monsters: number
    points: number
    zones: number
    items: number
    levels: { min: number; max: number }
  }
  zones: FarmZone[]
  items: FarmItem[]
  monsters: FarmMonster[]
  /** Монстры из нашей базы, которых нет ни в одной локации lu4db. */
  unassigned?: { id: number; name: string; level: number | null }[]
  /** Квестовые монстры — осознанно не учитываются в разделе «Фарм». */
  excludedQuest?: { id: number; name: string; level: number | null }[]
}

export interface FarmZone {
  id: string
  name: string
  hint: string
  x: number
  y: number
  /** Всего точек спавна монстров локации. */
  pts: number
  /** Сколько монстров в локации. */
  monsters: number
  /** Сколько монстров считают локацию основной. */
  primary: number
  levelMin: number
  levelMax: number
}

export interface FarmItem {
  id: number
  name: string
  grade: string
  icon: string | null
  /** Стоимость продажи NPC из данных вики; null — цены нет. */
  npcPrice?: number | null
  /** Сколько монстров дают предмет в дропе / спойле. */
  drop: number
  spoil: number
}

/** Запись лута монстра: [id предмета, 1 — дроп / 2 — спойл, шанс %, количество]. */
export type FarmLootRow = [itemId: number, src: 1 | 2, chance: number, qty: number]

export interface FarmMonster {
  id: number
  name: string
  lvl: number
  race: string
  icon: string | null
  zone: string
  xp: number
  sp: number
  hp: number
  mp: number
  /** Боевые параметры монстра из справочника (для физ./маг. соответствия). */
  pAtk: number
  mAtk: number
  pDef: number
  mDef: number
  accuracy: number
  evasion: number
  resp: string
  respSec: number | null
  /** Ожидаемое количество Adena за убийство (Adena всегда по 1 адене). */
  adena: number
  loot: FarmLootRow[]
  pts: [number, number][]
}

/** Вид отметки сундучка у цены фарма: включён пользователем или авто из NPC. */
export type FarmChestMark = 'on' | 'off'

export interface FarmPrice {
  price: number
  at: number | null
  src: string
  /** 'on' — сундучок пользователя; 'off' — ¼ NPC вместо отсутствующей цены. */
  chest?: FarmChestMark | null
}

export interface FarmItemModel extends FarmItem {
  price: number | null
  priceSrc: string | null
  priceAt: number | null
  /** Отметка сундучка у цены: 'on' — включён пользователем, 'off' — авто ¼ NPC. */
  priceChest: FarmChestMark | null
}

export interface FarmTopItem {
  id: number
  qty: number
  value: number
  drop: number
  spoil: number
}

export interface FarmMonsterModel extends FarmMonster {
  /** Ценность дропа предметов по рынку (без Adena). */
  dropM: number
  /** Дроп вместе с Adena. */
  drop: number
  spoil: number
  total: number
  cov: number
  lootN: number
  pricedN: number
  top: FarmTopItem[]
  /** Сглаженная по соседним уровням средняя pDef — база для физ. коэффициента. */
  pDefBase: number
  /** Сглаженная по соседним уровням средняя mDef — база для маг. коэффициента. */
  mDefBase: number
  /** Сглаженная по соседним уровням средняя HP — база для КДЛ. */
  hpBase: number
  /** Коэффициент соответствия физ. урону: 1 — норма, <1 — сильная защита. */
  physK: number
  /** Коэффициент соответствия маг. урону: 1 — норма, <1 — сильная защита. */
  magK: number
  /** Коэффициент КДЛ: хороши низкая маг. защита и небольшое HP. */
  kdlK: number
  /** Отметка сундучка у выручки дропа (только предметы, без Adena). */
  dropChest: FarmChestMark | null
  /** Отметка сундучка у выручки спойла. */
  spoilChest: FarmChestMark | null
  /** Отметка сундучка у итоговой выручки (дроп + спойл). */
  totalChest: FarmChestMark | null
}

export interface FarmZoneTop {
  xpTop: number
  revTop: number
  /** Отметка сундучка у монстра с топовой выручкой. */
  revTopChest: FarmChestMark | null
}

export interface FarmEv {
  drop: number
  spoil: number
  total: number
}

export interface FarmLootChance {
  chance: number
  qty: number
}

export interface FarmItemRow {
  monster: FarmMonsterModel
  drop: FarmLootChance | null
  spoil: FarmLootChance | null
  both: boolean
  value: number
}

export interface FarmItemZoneGroup {
  zone: FarmZone
  rows: FarmItemRow[]
  dropN: number
  spoilN: number
  pts: number
}

export interface FarmItemInfo {
  item: FarmItemModel
  rows: FarmItemRow[]
  zones: FarmItemZoneGroup[]
  dropN: number
  spoilN: number
  dropZones: number
  spoilZones: number
}

export interface FarmPoint {
  x: number
  y: number
  /** id монстра, которому принадлежит точка. */
  id: number
  lvl: number
}

export interface FarmHighlight {
  x: number
  y: number
  tone: string
  /** Точный цвет по легенде (полосы уровней / источник добычи). */
  color?: string
  /** Группа свечения (полоса уровней / источник добычи), если её можно скрыть. */
  group?: string
}

export interface FarmCluster {
  x: number
  y: number
  r: number
  tone?: string
  intensity: number
  color?: string
  /** Группа свечения: id полосы уровней или 'drop' | 'spoil' | 'both'. */
  group?: string
}

export interface FarmModel {
  data: FarmData
  items: FarmItemModel[]
  itemById: Map<number, FarmItemModel>
  monsters: FarmMonsterModel[]
  monsterById: Map<number, FarmMonsterModel>
  zoneById: Map<string, FarmZone>
  ev: Map<number, FarmEv>
  itemInfo: Map<number, FarmItemInfo>
  allPoints: FarmPoint[]
  pointsByMon: Map<number, FarmPoint[]>
  zonePts: Map<string, FarmPoint[]>
  zonePointIds: Map<string, Set<number>>
  zoneColor: Map<string, string>
  /** Полоса уровней локации (по среднему уровню её точек). */
  zoneBand: Map<string, string>
  zoneMonsters: Map<string, FarmMonsterModel[]>
  zoneTop: Map<string, FarmZoneTop>
  /** Сколько предметов имеют цену (рынка, сундучка или авто ¼ NPC). */
  priceCount: number
  /** Самая свежая цена пати (мс) или null, если цен нет. */
  pricesUpdatedAt: number | null
}

// ------------------------------------------------------------------ загрузка

const FARM_URL = `${import.meta.env.BASE_URL}farm.json`

let farmPromise: Promise<FarmData> | null = null

/** Статика фарма: один запрос на всё приложение, с повтором после ошибки. */
export function loadFarmData(force = false): Promise<FarmData> {
  if (force) farmPromise = null
  if (!farmPromise) {
    farmPromise = fetch(FARM_URL, { cache: 'no-cache' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return (await res.json()) as FarmData
      })
      .catch((error: unknown) => {
        farmPromise = null
        throw error
      })
  }
  return farmPromise
}

// ------------------------------------------------------------------ формат

const nf = new Intl.NumberFormat('ru-RU')

export const fmt = (n: number | null | undefined): string =>
  n == null || !Number.isFinite(Number(n))
    ? '—'
    : nf.format(Math.round(Number(n))).replace(/\u00a0/g, ' ')

const trim = (x: number, d: number): string =>
  x
    .toFixed(d)
    .replace(/\.0+$|(\.\d*[1-9])0+$/, '$1')
    .replace('.', ',')

export const fmtCompact = (n: number | null | undefined): string => {
  if (n == null || !Number.isFinite(Number(n))) return '—'
  const v = Number(n)
  const a = Math.abs(v)
  if (a >= 1e6) return `${trim(v / 1e6, a >= 1e7 ? 1 : 2)} млн`
  if (a >= 1e4) return `${trim(v / 1e3, a >= 1e5 ? 0 : 1)} тыс`
  return fmt(v)
}

export const fmtChance = (v: number | null | undefined): string => {
  if (!v) return '0%'
  const n = Number(v)
  const digits = n >= 10 ? 1 : n >= 1 ? 2 : n >= 0.1 ? 3 : 4
  return `${n.toFixed(digits).replace('.', ',')}%`
}

export const fmtMult = (v: number): string => `${Number(v).toFixed(2).replace('.', ',')}×`

export const pct = (v: number, digits = 0): string =>
  `${(Number(v) * 100).toFixed(digits).replace('.', ',')}%`

export const plural = (n: number, one: string, few: string, many: string): string => {
  const mod10 = Math.abs(n) % 10
  const mod100 = Math.abs(n) % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']

export const fmtDate = (
  at: number | string | null | undefined,
  timeZone = userTimeZone(),
): string => {
  if (at == null || at === '') return '—'
  const t = typeof at === 'number' ? at : Date.parse(at)
  if (!Number.isFinite(t)) return '—'
  const wall = wallTimeAt(t, timeZone)
  const [year, month, day] = wall.key.split('-').map(Number)
  return `${day} ${MONTHS[(month ?? 1) - 1] ?? ''} ${year}`
}

export const esc = (v: unknown): string =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

export const gradeClass = (grade: string | null | undefined): string => `g-${String(grade || 'NG')}`

export const fmtQty = (v: number | null | undefined): string => {
  if (v == null || !Number.isFinite(Number(v))) return '—'
  const n = Number(v)
  if (n >= 1000) return fmt(n)
  if (n >= 10) return n.toFixed(1).replace('.', ',').replace(/,0$/, '')
  if (n >= 1) return n.toFixed(2).replace('.', ',').replace(/0+$/, '').replace(/,$/, '')
  if (n >= 0.01) return n.toFixed(3).replace('.', ',').replace(/0+$/, '').replace(/,$/, '')
  if (n > 0 && n < 0.0001) return '<0,0001'
  return n.toFixed(4).replace('.', ',').replace(/0+$/, '').replace(/,$/, '')
}

export const fmtVal = (v: number | null | undefined): string => {
  if (v == null || !Number.isFinite(Number(v))) return '—'
  const n = Number(v)
  if (n >= 100) return fmt(Math.round(n))
  if (n >= 1) return n.toFixed(1).replace('.', ',').replace(/,0$/, '')
  if (n > 0) return n.toFixed(2).replace('.', ',').replace(/0+$/, '').replace(/,$/, '')
  return '0'
}

const round = (value: number, digits = 0): number => {
  const k = 10 ** digits
  return Math.round(value * k) / k
}

// ------------------------------------------------------------------- метрики

export type MetricKey = 'xp' | 'drop' | 'spoil' | 'total'

export interface FarmMetric {
  key: MetricKey
  label: string
  short: string
  tone: 'xp' | 'drop' | 'spoil' | 'total'
  get: (m: FarmMonsterModel) => number
  fmt: (v: number) => string
  fmtFull: (v: number) => string
}

export const METRICS: Record<MetricKey, FarmMetric> = {
  xp: {
    key: 'xp', label: 'Опыт', short: 'Опыт', tone: 'xp',
    get: (m) => m.xp, fmt: fmtCompact, fmtFull: (v) => `${fmt(v)} XP`,
  },
  drop: {
    key: 'drop', label: 'Дроп', short: 'Дроп', tone: 'drop',
    get: (m) => m.drop, fmt: fmtCompact, fmtFull: (v) => `${fmt(v)} адены`,
  },
  spoil: {
    key: 'spoil', label: 'Спойл', short: 'Спойл', tone: 'spoil',
    get: (m) => m.spoil, fmt: fmtCompact, fmtFull: (v) => `${fmt(v)} адены`,
  },
  total: {
    key: 'total', label: 'Дроп + спойл', short: 'Итого', tone: 'total',
    get: (m) => m.total, fmt: fmtCompact, fmtFull: (v) => `${fmt(v)} адены`,
  },
}

export const METRIC_KEYS: MetricKey[] = ['xp', 'drop', 'spoil', 'total']

export const metricOf = (key: MetricKey): FarmMetric => METRICS[key] ?? METRICS.total

// ------------------------------------------------------------ штрафы уровней

/*
 * Штрафы с masterwork.wiki (пост 498, «Gaining experience and penalties»):
 * разница = уровень монстра − уровень игрока.
 *
 * Штраф — доля, которую ЗАБИРАЮТ: итог = база × (1 − штраф / 100).
 * За пределами ±15 действует крайняя строка (95%).
 */
export interface PenaltyRule {
  min: number
  max: number
  pct: number
  label: string
}

export const XP_PENALTY_RULES: PenaltyRule[] = [
  { min: 11, max: 15, pct: 95, label: '+11…+15' },
  { min: 10, max: 10, pct: 90, label: '+10' },
  { min: 9, max: 9, pct: 80, label: '+9' },
  { min: 8, max: 8, pct: 65, label: '+8' },
  { min: 7, max: 7, pct: 50, label: '+7' },
  { min: 6, max: 6, pct: 30, label: '+6' },
  { min: 5, max: 5, pct: 15, label: '+5' },
  { min: -5, max: 4, pct: 0, label: '+4…−5' },
  { min: -6, max: -6, pct: 15, label: '−6' },
  { min: -7, max: -7, pct: 30, label: '−7' },
  { min: -8, max: -8, pct: 50, label: '−8' },
  { min: -9, max: -9, pct: 65, label: '−9' },
  { min: -10, max: -10, pct: 80, label: '−10' },
  { min: -11, max: -11, pct: 90, label: '−11' },
  { min: -15, max: -12, pct: 95, label: '−12…−15' },
]

export const LOOT_PENALTY_RULES: PenaltyRule[] = [
  { min: 10, max: 15, pct: 95, label: '+10…+15' },
  { min: 9, max: 9, pct: 90, label: '+9' },
  { min: 8, max: 8, pct: 80, label: '+8' },
  { min: 7, max: 7, pct: 65, label: '+7' },
  { min: 6, max: 6, pct: 50, label: '+6' },
  { min: 5, max: 5, pct: 30, label: '+5' },
  { min: 4, max: 4, pct: 15, label: '+4' },
  { min: -4, max: 3, pct: 0, label: '+3…−4' },
  { min: -5, max: -5, pct: 15, label: '−5' },
  { min: -6, max: -6, pct: 30, label: '−6' },
  { min: -7, max: -7, pct: 50, label: '−7' },
  { min: -8, max: -8, pct: 65, label: '−8' },
  { min: -9, max: -9, pct: 80, label: '−9' },
  { min: -10, max: -10, pct: 90, label: '−10' },
  { min: -15, max: -11, pct: 95, label: '−11…−15' },
]

/** Штраф в процентах по таблице; за пределами ±15 — как на границе (95%). */
export function penaltyPct(rules: PenaltyRule[], diff: number): number {
  const d = Math.max(-15, Math.min(15, Math.round(diff)))
  for (const rule of rules) {
    if (d >= rule.min && d <= rule.max) return rule.pct
  }
  return 95
}

export const xpPenaltyPct = (monsterLvl: number, playerLvl: number): number =>
  penaltyPct(XP_PENALTY_RULES, monsterLvl - Math.round(playerLvl))

export const lootPenaltyPct = (monsterLvl: number, playerLvl: number): number =>
  penaltyPct(LOOT_PENALTY_RULES, monsterLvl - Math.round(playerLvl))

export interface EffectiveSpot {
  /** Разница «ур. монстра − ур. игрока» (целая). */
  diff: number
  xpPct: number
  lootPct: number
  xpMult: number
  lootMult: number
  xp: number
  /** Дроп предметов по рынку с учётом штрафа (без Adena). */
  dropM: number
  /** Adena с учётом штрафа. */
  adena: number
  /** Дроп вместе с Adena с учётом штрафа. */
  drop: number
  spoil: number
  total: number
}

export type SpotDamageMode = 'all' | 'phys' | 'magic' | 'kdl'

export const SPOT_DAMAGE_MODES: {
  key: SpotDamageMode
  label: string
  hint: string
}[] = [
  {
    key: 'all',
    label: 'Все',
    hint: 'Без рейтинга соответствия: локации сортируются по выбранной метрике',
  },
  {
    key: 'phys',
    label: 'Физ',
    hint: 'Рейтинг локаций по физ. защите: слабая pDef повышает соответствие, сильная — понижает',
  },
  {
    key: 'magic',
    label: 'Маг',
    hint: 'Рейтинг локаций по маг. защите: слабая mDef повышает соответствие, сильная — понижает',
  },
  {
    key: 'kdl',
    label: 'КДЛ',
    hint: 'Рейтинг локаций для КДЛ: хороши низкая маг. защита и небольшое HP монстра',
  },
]

export const SPOT_DAMAGE_COEFF_MIN = 0.6
export const SPOT_DAMAGE_COEFF_MAX = 1.4

/** Медиана набора чисел; пустой набор — 0. */
export function median(values: readonly number[]): number {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b)
  if (!sorted.length) return 0
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/**
 * Сглаженная база защиты по уровням: медиана pDef/mDef уровня и соседей.
 *
 * Сначала берётся медиана своего уровня, затем сглаживается по соседним
 * уровням весами 1 : 2 : 1 (соседи добавляются, если на них есть монстры).
 * Это убирает случайные выбросы на уровнях с малым числом монстров и
 * отделяет нормальный рост защиты с уровнем от реально сильной/слабой.
 */
export function smoothDefenseBase(
  monsters: readonly { lvl: number; pDef: number; mDef: number; hp?: number }[],
): Map<number, { pDef: number; mDef: number; hp: number }> {
  const pByLevel = new Map<number, number[]>()
  const mByLevel = new Map<number, number[]>()
  const hpByLevel = new Map<number, number[]>()
  for (const m of monsters) {
    if (Number.isFinite(m.lvl)) {
      if (m.pDef > 0) {
        const list = pByLevel.get(m.lvl) ?? []
        list.push(m.pDef)
        pByLevel.set(m.lvl, list)
      }
      if (m.mDef > 0) {
        const list = mByLevel.get(m.lvl) ?? []
        list.push(m.mDef)
        mByLevel.set(m.lvl, list)
      }
      if (m.hp != null && m.hp > 0) {
        const list = hpByLevel.get(m.lvl) ?? []
        list.push(m.hp)
        hpByLevel.set(m.lvl, list)
      }
    }
  }
  const pMed = new Map<number, number>()
  const mMed = new Map<number, number>()
  const hpMed = new Map<number, number>()
  for (const [lvl, list] of pByLevel) pMed.set(lvl, median(list))
  for (const [lvl, list] of mByLevel) mMed.set(lvl, median(list))
  for (const [lvl, list] of hpByLevel) hpMed.set(lvl, median(list))
  const smooth = (med: Map<number, number>, lvl: number): number => {
    const cur = med.get(lvl)
    if (cur == null) return 0
    let sum = cur * 2
    let weight = 2
    const prev = med.get(lvl - 1)
    if (prev != null) {
      sum += prev
      weight += 1
    }
    const next = med.get(lvl + 1)
    if (next != null) {
      sum += next
      weight += 1
    }
    return sum / weight
  }
  const levels = new Set([...pMed.keys(), ...mMed.keys(), ...hpMed.keys()])
  const out = new Map<number, { pDef: number; mDef: number; hp: number }>()
  for (const lvl of levels) {
    out.set(lvl, {
      pDef: smooth(pMed, lvl),
      mDef: smooth(mMed, lvl),
      hp: smooth(hpMed, lvl),
    })
  }
  return out
}

/** Коэффициент соответствия: слабая защита повышает, сильная понижает (0.6–1.4). */
export function spotDamageCoeff(def: number, base: number): number {
  if (!(def > 0) || !(base > 0)) return 1
  return Math.min(SPOT_DAMAGE_COEFF_MAX, Math.max(SPOT_DAMAGE_COEFF_MIN, base / def))
}

/** Коэффициент КДЛ: хороши низкая маг. защита и небольшое HP монстра. */
export function spotKdlCoeff(
  mDef: number,
  mDefBase: number,
  hp: number,
  hpBase: number,
): number {
  const ratios: number[] = []
  if (mDef > 0 && mDefBase > 0) ratios.push(mDefBase / mDef)
  if (hp > 0 && hpBase > 0) ratios.push(hpBase / hp)
  if (!ratios.length) return 1
  const ratio = ratios.reduce((sum, v) => sum + v, 0) / ratios.length
  return Math.min(SPOT_DAMAGE_COEFF_MAX, Math.max(SPOT_DAMAGE_COEFF_MIN, ratio))
}

/** Коэффициент соответствия монстра выбранному режиму (не меняет опыт и выручку). */
export function spotMatch(
  m: Pick<FarmMonsterModel, 'physK' | 'magK' | 'kdlK'>,
  mode: SpotDamageMode,
): number {
  if (mode === 'phys') return m.physK ?? 1
  if (mode === 'magic') return m.magK ?? 1
  if (mode === 'kdl') return m.kdlK ?? 1
  return 1
}

/** Эффективные опыт и выручка за убийство для уровня персонажа. */
export function effectiveSpot(m: FarmMonsterModel, playerLvl: number): EffectiveSpot {
  const diff = m.lvl - Math.round(playerLvl)
  const xpPct = penaltyPct(XP_PENALTY_RULES, diff)
  const lootPct = penaltyPct(LOOT_PENALTY_RULES, diff)
  const xpMult = (100 - xpPct) / 100
  const lootMult = (100 - lootPct) / 100
  const adena = m.adena * lootMult
  const dropM = m.dropM * lootMult
  const spoil = m.spoil * lootMult
  return {
    diff,
    xpPct,
    lootPct,
    xpMult,
    lootMult,
    xp: m.xp * xpMult,
    dropM,
    adena,
    drop: dropM + adena,
    spoil,
    total: dropM + adena + spoil,
  }
}

/** С какого штрафа (опыт или дроп/спойл) монстр перестаёт подходить для фарма. */
export const SPOT_PENALTY_LIMIT = 50

/** Подходящий спот: и опыт, и дроп/спойл штрафуются меньше чем на 50%. */
export function isSpotSuitable(eff: Pick<EffectiveSpot, 'xpPct' | 'lootPct'>): boolean {
  return eff.xpPct < SPOT_PENALTY_LIMIT && eff.lootPct < SPOT_PENALTY_LIMIT
}

/** Эффективное значение метрики по уже посчитанному effectiveSpot. */
export function metricFromEff(eff: EffectiveSpot, metric: MetricKey): number {
  switch (metric) {
    case 'xp': return eff.xp
    case 'drop': return eff.drop
    case 'spoil': return eff.spoil
    default: return eff.total
  }
}

// -------------------------------------------------------------- модель пати

/**
 * Последние цены продажи из базы пати: id → цена.
 * Скупка не используется, старые записи без `side` считаются продажей.
 * Adena (57) всегда по 1 адене.
 */
export function latestSalePrices(
  record: Record<string, MarketPriceEntry[]> | null | undefined,
): Map<number, FarmPrice> {
  const out = new Map<number, FarmPrice>()
  for (const [key, entries] of Object.entries(record ?? {})) {
    const id = Number(key)
    if (!Number.isFinite(id) || id <= 0) continue
    let best: PriceEntry | null = null
    for (const raw of entries ?? []) {
      const entry = raw as unknown as PriceEntry
      if (!entry || priceSideOf(entry) !== 'sale') continue
      const price = Number(entry.price)
      if (!Number.isFinite(price) || price <= 0) continue
      const at = Number(entry.at) || 0
      if (!best || at >= (Number(best.at) || 0)) best = entry
    }
    if (best) {
      const rawPrice = Number(best.price)
      const chest = best.source === 'chest'
      out.set(id, {
        price: chest ? (chestPrice(rawPrice) ?? rawPrice) : rawPrice,
        at: Number(best.at) || null,
        src: chest ? 'сундучок' : 'база пати',
        chest: chest ? 'on' : null,
      })
    }
  }
  out.set(57, { price: 1, at: null, src: 'Adena', chest: null })
  return out
}

/**
 * Объединение отметок сундучка: включённый пользователем сундучок важнее
 * авто-¼ NPC, поэтому 'on' перекрывает 'off'; без отметок — null.
 */
export function mergeChest(
  ...marks: (FarmChestMark | null | undefined)[]
): FarmChestMark | null {
  let hasOff = false
  for (const mark of marks) {
    if (mark === 'on') return 'on'
    if (mark === 'off') hasOff = true
  }
  return hasOff ? 'off' : null
}

/** Отметка сундучка для метрики монстра: опыт не зависит от цен — null. */
export function monsterMetricChest(
  m: Pick<FarmMonsterModel, 'dropChest' | 'spoilChest' | 'totalChest'>,
  key: MetricKey,
): FarmChestMark | null {
  if (key === 'xp') return null
  if (key === 'drop') return m.dropChest ?? null
  if (key === 'spoil') return m.spoilChest ?? null
  return m.totalChest ?? null
}

/** Пересчёт выручки, EV и топов из статики и цен текущей пати. */
export function buildFarmModel(
  data: FarmData,
  priceRecord: Record<string, MarketPriceEntry[]> | null | undefined,
): FarmModel {
  const priceMap = latestSalePrices(priceRecord)

  const items: FarmItemModel[] = data.items.map((it) => {
    const p = priceMap.get(it.id)
    if (p) {
      return {
        ...it,
        price: p.price,
        priceSrc: p.src,
        priceAt: p.at,
        priceChest: p.chest ?? null,
      }
    }
    // Цены в базе пати нет — автоматически берём четверть цены продажи NPC.
    const auto = chestPrice(it.npcPrice)
    return {
      ...it,
      price: auto,
      priceSrc: auto != null ? '¼ NPC (авто)' : null,
      priceAt: null,
      priceChest: auto != null ? 'off' : null,
    }
  })
  const itemById = new Map(items.map((it) => [it.id, it]))
  let priceCount = 0
  let pricesUpdatedAt: number | null = null
  for (const it of items) {
    if (it.price == null) continue
    priceCount += 1
    if (it.priceAt != null && (pricesUpdatedAt == null || it.priceAt > pricesUpdatedAt)) {
      pricesUpdatedAt = it.priceAt
    }
  }

  const ev = new Map<number, FarmEv>()
  const byItem = new Map<number, { monsterId: number; src: 1 | 2; chance: number; qty: number }[]>()
  const defenseBase = smoothDefenseBase(data.monsters)

  const monsters: FarmMonsterModel[] = data.monsters.map((raw) => {
    let dropM = 0
    let spoilM = 0
    let pricedN = 0
    let dropChest: FarmChestMark | null = null
    let spoilChest: FarmChestMark | null = null
    const merged = new Map<number, { id: number; qty: number; value: number; drop: number; spoil: number }>()

    for (const [itemId, src, chance, qty] of raw.loot) {
      const item = itemById.get(itemId)
      const value = qty * (item?.price ?? 0)
      const evRow = ev.get(itemId) ?? { drop: 0, spoil: 0, total: 0 }
      if (src === 1) {
        dropM += value
        evRow.drop += value
        dropChest = mergeChest(dropChest, item?.priceChest)
      } else {
        spoilM += value
        evRow.spoil += value
        spoilChest = mergeChest(spoilChest, item?.priceChest)
      }
      evRow.total += value
      ev.set(itemId, evRow)
      if (item && item.price != null) pricedN += 1

      const row = merged.get(itemId) ?? { id: itemId, qty: 0, value: 0, drop: 0, spoil: 0 }
      row.qty += qty
      row.value += value
      if (src === 1) row.drop += chance
      else row.spoil += chance
      merged.set(itemId, row)

      let list = byItem.get(itemId)
      if (!list) {
        list = []
        byItem.set(itemId, list)
      }
      list.push({ monsterId: raw.id, src, chance, qty })
    }

    if (raw.adena > 0) {
      merged.set(57, { id: 57, qty: raw.adena, value: raw.adena, drop: 70, spoil: 0 })
    }
    const top: FarmTopItem[] = [...merged.values()]
      .sort((a, b) => b.value - a.value || b.qty - a.qty)
      .slice(0, 8)
      .map((row) => ({
        id: row.id,
        qty: round(row.qty, 2),
        value: round(row.value, 0),
        drop: round(row.drop, 3),
        spoil: round(row.spoil, 3),
      }))

    const lootN = raw.loot.length
    const base = defenseBase.get(raw.lvl)
    const pDefBase = base?.pDef ?? 0
    const mDefBase = base?.mDef ?? 0
    const hpBase = base?.hp ?? 0
    return {
      ...raw,
      dropM,
      drop: dropM + raw.adena,
      spoil: spoilM,
      total: dropM + raw.adena + spoilM,
      cov: lootN ? round(pricedN / lootN, 3) : 0,
      lootN,
      pricedN,
      top,
      pDefBase: round(pDefBase, 1),
      mDefBase: round(mDefBase, 1),
      hpBase: round(hpBase, 1),
      physK: round(spotDamageCoeff(raw.pDef, pDefBase), 4),
      magK: round(spotDamageCoeff(raw.mDef, mDefBase), 4),
      kdlK: round(spotKdlCoeff(raw.mDef, mDefBase, raw.hp, hpBase), 4),
      dropChest,
      spoilChest,
      totalChest: mergeChest(dropChest, spoilChest),
    }
  })

  const monsterById = new Map(monsters.map((m) => [m.id, m]))
  const zoneById = new Map(data.zones.map((z) => [z.id, z]))

  // Предмет → строки по монстрам и группировка по локациям.
  const itemInfo = new Map<number, FarmItemInfo>()
  for (const item of items) {
    const rowsMap = new Map<number, FarmItemRow>()
    for (const rec of byItem.get(item.id) ?? []) {
      const monster = monsterById.get(rec.monsterId)
      if (!monster) continue
      let row = rowsMap.get(rec.monsterId)
      if (!row) {
        row = { monster, drop: null, spoil: null, both: false, value: 0 }
        rowsMap.set(rec.monsterId, row)
      }
      if (rec.src === 1) row.drop = { chance: rec.chance, qty: rec.qty }
      else row.spoil = { chance: rec.chance, qty: rec.qty }
      row.value += rec.qty * (item.price ?? 0)
    }
    const rows = [...rowsMap.values()]
    for (const row of rows) row.both = Boolean(row.drop && row.spoil)
    rows.sort(
      (a, b) =>
        b.value - a.value ||
        (b.drop?.chance ?? 0) + (b.spoil?.chance ?? 0) - ((a.drop?.chance ?? 0) + (a.spoil?.chance ?? 0)),
    )

    const zoneMap = new Map<string, FarmItemZoneGroup>()
    for (const row of rows) {
      const zone = zoneById.get(row.monster.zone)
      if (!zone) continue
      let group = zoneMap.get(zone.id)
      if (!group) {
        group = { zone, rows: [], dropN: 0, spoilN: 0, pts: 0 }
        zoneMap.set(zone.id, group)
      }
      group.rows.push(row)
      if (row.drop) group.dropN += 1
      if (row.spoil) group.spoilN += 1
      group.pts += row.monster.pts.length
    }
    const zones = [...zoneMap.values()].sort(
      (a, b) => b.rows.length - a.rows.length || b.pts - a.pts,
    )
    itemInfo.set(item.id, {
      item,
      rows,
      zones,
      dropN: rows.filter((r) => r.drop).length,
      spoilN: rows.filter((r) => r.spoil).length,
      dropZones: zones.filter((z) => z.dropN > 0).length,
      spoilZones: zones.filter((z) => z.spoilN > 0).length,
    })
  }

  // Точки спавна и привязка к локации: монстр целиком относится к своей
  // локации из справочника lu4db (data/farm-locations.json).
  const allPoints: FarmPoint[] = []
  const pointsByMon = new Map<number, FarmPoint[]>()
  for (const m of monsters) {
    const list: FarmPoint[] = []
    for (const [x, y] of m.pts) {
      const point = { x, y, id: m.id, lvl: m.lvl }
      allPoints.push(point)
      list.push(point)
    }
    pointsByMon.set(m.id, list)
  }

  const zonePts = new Map<string, FarmPoint[]>(data.zones.map((z) => [z.id, []]))
  const zonePointIds = new Map<string, Set<number>>(data.zones.map((z) => [z.id, new Set()]))
  for (const m of monsters) {
    const pts = pointsByMon.get(m.id) || []
    const list = zonePts.get(m.zone)
    const ids = zonePointIds.get(m.zone)
    if (!list || !ids) continue
    for (const p of pts) list.push(p)
    ids.add(m.id)
  }

  const zoneColor = new Map<string, string>()
  const zoneBand = new Map<string, string>()
  for (const z of data.zones) {
    const pts = zonePts.get(z.id) ?? []
    let sum = 0
    for (const p of pts) sum += p.lvl
    const avg = pts.length ? sum / pts.length : ((z.levelMin || 1) + (z.levelMax || 1)) / 2
    const band = levelBand(Math.round(avg))
    zoneColor.set(z.id, band.color)
    zoneBand.set(z.id, band.id)
  }

  const zoneMonsters = new Map<string, FarmMonsterModel[]>(data.zones.map((z) => [z.id, []]))
  for (const m of monsters) zoneMonsters.get(m.zone)?.push(m)
  const zoneTop = new Map<string, FarmZoneTop>()
  for (const [id, list] of zoneMonsters) {
    let xpTop = 0
    let revTop = 0
    let revTopChest: FarmChestMark | null = null
    for (const m of list) {
      if (m.xp > xpTop) xpTop = m.xp
      if (m.total > revTop) {
        revTop = m.total
        revTopChest = m.totalChest
      }
    }
    zoneTop.set(id, { xpTop, revTop, revTopChest })
  }

  return {
    data,
    items,
    itemById,
    monsters,
    monsterById,
    zoneById,
    ev,
    itemInfo,
    allPoints,
    pointsByMon,
    zonePts,
    zonePointIds,
    zoneColor,
    zoneBand,
    zoneMonsters,
    zoneTop,
    priceCount,
    pricesUpdatedAt,
  }
}

export interface MonsterLootRow {
  id: number
  item: FarmItemModel
  drop: FarmLootChance | null
  spoil: FarmLootChance | null
  qty: number
  value: number
}

/** Строки лута монстра (дроп и спойл одного предмета сведены в одну). */
export function monsterLootRows(model: FarmModel, m: FarmMonsterModel): MonsterLootRow[] {
  const rows = new Map<number, MonsterLootRow>()
  for (const [itemId, src, chance, qty] of m.loot) {
    const item = model.itemById.get(itemId)
    if (!item) continue
    let row = rows.get(itemId)
    if (!row) {
      row = { id: itemId, item, drop: null, spoil: null, qty: 0, value: 0 }
      rows.set(itemId, row)
    }
    if (src === 1) row.drop = { chance, qty }
    else row.spoil = { chance, qty }
    row.qty += qty
    row.value += qty * (item.price ?? 0)
  }
  return [...rows.values()].sort(
    (a, b) =>
      b.value - a.value ||
      (b.drop?.chance ?? 0) + (b.spoil?.chance ?? 0) - ((a.drop?.chance ?? 0) + (a.spoil?.chance ?? 0)) ||
      a.item.name.localeCompare(b.item.name, 'ru'),
  )
}

// ---------------------------------------------------------------- карта/тона

export type LevelBandId = '1-19' | '20-39' | '40-51' | '52-63' | '64-69' | '70+'

export interface LevelTone {
  id: LevelBandId
  min: number
  max: number
  color: string
  label: string
}

/** Полосы уровней: единые группы для легенды, свечения, списков и фильтра локаций. */
export const LEVEL_TONES: LevelTone[] = [
  { id: '1-19', min: 1, max: 19, color: '#52c792', label: '1–19' },
  { id: '20-39', min: 20, max: 39, color: '#62aaff', label: '20–39' },
  { id: '40-51', min: 40, max: 51, color: '#b096ff', label: '40–51' },
  { id: '52-63', min: 52, max: 63, color: '#f0d264', label: '52–63' },
  { id: '64-69', min: 64, max: 69, color: '#ff9d5c', label: '64–69' },
  { id: '70+', min: 70, max: 999, color: '#ff8282', label: '70+' },
]

export const levelBand = (lvl: number): LevelTone =>
  LEVEL_TONES.find((t) => lvl <= t.max) || LEVEL_TONES[LEVEL_TONES.length - 1]

export const levelBandId = (lvl: number): LevelBandId => levelBand(lvl).id

export const levelColor = (lvl: number): string => levelBand(lvl).color

export const CANVAS_TONES: Record<string, string> = {
  gold: '#f0d264',
  drop: '#f0d264',
  spoil: '#c4a8ff',
  total: '#6fe6ad',
  xp: '#70bbff',
  zone: '#70bbff',
  both: '#6fe6ad',
  red: '#ff8585',
  selected: '#fff3c4',
}

export const centroid = (pts: [number, number][]): { x: number; y: number } => {
  if (!pts || !pts.length) return { x: 50, y: 50 }
  let sx = 0
  let sy = 0
  for (const [x, y] of pts) {
    sx += x
    sy += y
  }
  return { x: sx / pts.length, y: sy / pts.length }
}

export const CELL = 4

const normLog = (ratio: number, k = 2000): number =>
  Math.min(1, Math.log10(1 + k * Math.max(0, ratio)) / Math.log10(1 + k))

/** Тепловые кластеры по сетке 25×25 из точек с весами. */
export function gridClusters(
  entries: {
    pts: [number, number][]
    weight: number
    tone?: string
    color?: string
    group?: string
  }[],
): FarmCluster[] {
  interface Pick {
    w: number
    tone?: string
    color?: string
    group?: string
  }
  interface Cell {
    sx: number
    sy: number
    n: number
    w: number
    picks: Map<string, Pick>
  }
  const cells = new Map<number, Cell>()
  let maxW = 0
  let maxN = 1
  for (const e of entries) {
    const w = Number(e.weight) || 0
    if (!(w > 0) || !e.pts || !e.pts.length) continue
    const tone = e.tone || 'gold'
    const pickKey = `${tone}|${e.color || ''}|${e.group || ''}`
    for (const [x, y] of e.pts) {
      const gx = Math.max(0, Math.min(24, Math.floor(x / CELL)))
      const gy = Math.max(0, Math.min(24, Math.floor(y / CELL)))
      const key = gx * 32 + gy
      let c = cells.get(key)
      if (!c) {
        c = { sx: 0, sy: 0, n: 0, w: 0, picks: new Map() }
        cells.set(key, c)
      }
      c.sx += x
      c.sy += y
      c.n += 1
      c.w += w
      const pick = c.picks.get(pickKey)
      if (pick) pick.w += w
      else c.picks.set(pickKey, { w, tone, color: e.color, group: e.group })
    }
  }
  for (const c of cells.values()) {
    if (c.w > maxW) maxW = c.w
    if (c.n > maxN) maxN = c.n
  }
  const out: FarmCluster[] = []
  for (const c of cells.values()) {
    let best: Pick | null = null
    for (const p of c.picks.values()) {
      if (!best || p.w > best.w) best = p
    }
    out.push({
      x: c.sx / c.n,
      y: c.sy / c.n,
      r: 0.032 + 0.036 * Math.sqrt(c.n / maxN),
      tone: best?.tone,
      color: best?.color,
      group: best?.group,
      intensity: normLog(c.w / maxW),
    })
  }
  return out
}

/** Кластеры спотов: вес — эффективная метрика при уровне персонажа, цвет — полоса уровней. */
export function spotClustersFor(
  model: FarmModel,
  metric: MetricKey,
  playerLvl: number,
): FarmCluster[] {
  const entries: { pts: [number, number][]; weight: number; color: string; group: string }[] = []
  for (const m of model.monsters) {
    const eff = effectiveSpot(m, playerLvl)
    if (!isSpotSuitable(eff)) continue
    const band = levelBand(m.lvl)
    entries.push({
      pts: m.pts,
      weight: metricFromEff(eff, metric),
      color: band.color,
      group: band.id,
    })
  }
  return gridClusters(entries)
}

/** Кластеры предмета: где выгоднее добывать (вес — вклад в EV), цвет — источник добычи. */
export function itemClustersFor(model: FarmModel, itemId: number): FarmCluster[] {
  const info = model.itemInfo.get(itemId)
  if (!info) return []
  return gridClusters(
    info.rows.map((row) => {
      const tone = row.both ? 'both' : row.drop ? 'drop' : 'spoil'
      return {
        pts: row.monster.pts,
        weight: row.value > 0 ? row.value : 1,
        tone,
        color: CANVAS_TONES[tone],
        group: tone,
      }
    }),
  )
}

/** Кластеры локаций: центроид точек, радиус от доли точек, цвет и группа по полосе уровней. */
export function buildZoneClusters(model: FarmModel): FarmCluster[] {
  let maxN = 1
  for (const z of model.data.zones) {
    maxN = Math.max(maxN, (model.zonePts.get(z.id) ?? []).length)
  }
  const out: FarmCluster[] = []
  for (const z of model.data.zones) {
    const pts = model.zonePts.get(z.id) ?? []
    if (!pts.length) continue
    let sx = 0
    let sy = 0
    for (const p of pts) {
      sx += p.x
      sy += p.y
    }
    const n = pts.length
    const share = n / maxN
    out.push({
      x: sx / n,
      y: sy / n,
      r: 0.032 + 0.046 * Math.sqrt(share),
      intensity: 0.35 + 0.65 * Math.sqrt(share),
      color: model.zoneColor.get(z.id),
      group: model.zoneBand.get(z.id),
    })
  }
  return out
}

export function monsterHighlight(
  m: FarmMonsterModel,
  tone = 'selected',
  color?: string,
): FarmHighlight[] {
  return m.pts.map(([x, y]) => ({
    x,
    y,
    tone,
    ...(color ? { color } : {}),
    group: 'selected',
  }))
}

export function itemHighlight(info: FarmItemInfo): FarmHighlight[] {
  const out: FarmHighlight[] = []
  for (const row of info.rows) {
    const tone = row.both ? 'both' : row.drop ? 'drop' : 'spoil'
    const color = CANVAS_TONES[tone]
    for (const [x, y] of row.monster.pts) out.push({ x, y, tone, color, group: tone })
  }
  return out
}

export function zoneHighlight(model: FarmModel, zoneId: string): FarmHighlight[] {
  const pts = model.zonePts.get(zoneId) ?? []
  return pts.map((p) => ({
    x: p.x,
    y: p.y,
    tone: 'selected',
    color: levelColor(p.lvl),
    group: 'selected',
  }))
}
