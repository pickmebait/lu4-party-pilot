/**
 * Gear score (GS) — оценка надетой экипировки для конкретного класса.
 *
 * Считается отдельно для основной профессии и каждого саба: у них свои
 * слоты, класс и дополнительные наборы. Из наборов оружия и брони берётся
 * не текущий, а тот, что даёт больше GS: персонаж может держать отдельные
 * комплекты под разные задачи, и его лучший комплект — это максимум.
 *
 * Главная идея — нормализация. Сырые p.atk/p.def нельзя складывать: танк
 * всегда обгонит мага, а маг с чужим мечом получит очки за бесполезную вещь.
 * Поэтому каждый слот сначала приводится к шкале 0…1 относительно своего
 * грейда и типа, а потом взвешивается. Полный средний A-комплект любого
 * архетипа даёт около 1000.
 *
 * Заточка усиливает предмет, а не добавляет плоские очки. До безопасной
 * точки прибавка линейная; после неё — квадратичная, поэтому каждый
 * следующий уровень даёт больше предыдущего. Для цельной брони безопасная
 * точка +4, для остального +3.
 */

import {
  ARMOR_SLOTS,
  MAX_MOD,
  SLOTS,
  SLOT_KEYS,
  gradeLabel,
  type ArmorSet,
  type CatalogItem,
  type CatalogSet,
  type Char,
  type SlotEntry,
  type SlotKey,
  type Sub,
  type WeaponSet,
} from '@/types'
import { armorSetsOf, weaponSetsOf } from './slots'
import {
  archetypeFor,
  armorFit,
  weaponFit,
  type Archetype,
  type ArmorKind,
} from './gear-archetypes'

/** Во сколько раз слот участвует в общей оценке. Сумма — 1.00. */
const SLOT_WEIGHT: Record<SlotKey, number> = {
  rhand: 0.3,
  lhand: 0.05,
  head: 0.07,
  chest: 0.15,
  legs: 0.11,
  gloves: 0.06,
  feet: 0.06,
  neck: 0.06,
  ear: 0.035,
  ring: 0.035,
}

const GRADE_FACTOR: Record<string, number> = {
  NG: 0.1,
  D: 0.3,
  C: 0.5,
  B: 0.75,
  A: 1,
  S: 1.2,
}

const ARMOR_LABEL: Record<'head' | 'chest' | 'legs' | 'gloves' | 'feet', string> = {
  head: 'Шлем',
  chest: 'Верх',
  legs: 'Низ',
  gloves: 'Перчатки',
  feet: 'Ботинки',
}

type ItemKind = 'weapon' | 'armor' | 'fullbody' | 'jewelry' | 'shield'

interface MedianIndex {
  weapon: Map<string, number[]>
  armor: Map<string, number[]>
  jewelry: Map<string, number[]>
  shield: Map<string, number[]>
}

interface CatalogContext {
  itemsById: Map<number, CatalogItem>
  sets: readonly CatalogSet[]
  medians: MedianIndex
  medianCache: Map<string, number>
}

export interface GearScoreOptions {
  items: readonly CatalogItem[]
  sets?: readonly CatalogSet[]
}

export interface GearScoreSlot {
  key: string
  label: string
  /** Сколько очков слот дал в итоговой базе. */
  points: number
  /** Названия предметов, попавших в слот. */
  items: string[]
}

export interface GearScoreEffect {
  label: string
  points: number
}

export interface GearScoreResult {
  /** Итоговый GS: база + сет + эффекты. */
  total: number
  /** Нормализованная часть: средний A-комплект — около 1000. */
  base: number
  /** Полный комплект, если собрался: эффект сета + полнота + заточка. */
  setBonus: number
  setName: string | null
  /** Из чего сложился бонус сета. */
  setEffectBonus: number
  setCompletionBonus: number
  setEnchantBonus: number
  /** Минимальная заточка комплекта, по которой начислен бонус: 3…6. */
  setEnchantLevel: number | null
  /** SA, редкие эффекты, эпический бонус и бонусы заточки. */
  effectBonus: number
  effects: GearScoreEffect[]
  /** Заполнено ячеек в лучшем наборе. */
  filled: number
  totalSlots: number
  /** Индексы лучших наборов: 0 — первый, 1 — второй и т.д. */
  weaponSet: number
  armorSet: number
  /** Для подсказки: «оружие 2, броня 1». */
  best: string
  /** Разбивка по слотам для подсказки. */
  slots: GearScoreSlot[]
  archetype: Archetype
}

export interface GearScores {
  main: GearScoreResult
  subs: Record<string, GearScoreResult>
}

interface BranchInput {
  cls: string
  slots: Partial<Record<SlotKey, (SlotEntry | null)[]>>
  extraWeaponSets?: readonly WeaponSet[]
  extraArmorSets?: readonly ArmorSet[]
}

interface Contribution {
  key: string
  label: string
  weight: number
  quality: number
  fit: number
  enchant: number
  items: string[]
}

interface SetScore {
  points: number
  effect: number
  completion: number
  enchant: number
  enchantLevel: number | null
  name: string | null
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

const armorValue = (item: CatalogItem) =>
  (item.physDef ?? 0) + (item.mpIncrease ?? 0) * 0.15

const jewelryValue = (item: CatalogItem) =>
  (item.mDef ?? 0) + (item.mpIncrease ?? 0) * 0.2

function gradeKey(item: CatalogItem): string {
  return item.gradeName || gradeLabel(item.grade) || 'NG'
}

function firstEntry(cells: (SlotEntry | null)[] | undefined): SlotEntry | null {
  return cells?.[0] ?? null
}

function itemOf(entry: SlotEntry | null, ctx: CatalogContext): CatalogItem | null {
  return entry ? (ctx.itemsById.get(entry.itemId) ?? null) : null
}

function pushValue(map: Map<string, number[]>, key: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) return
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

/** Индекс медиан по грейду, слоту и типу. Строится один раз на каталог. */
function createContext(options: GearScoreOptions): CatalogContext {
  const itemsById = new Map<number, CatalogItem>()
  const medians: MedianIndex = {
    weapon: new Map(),
    armor: new Map(),
    jewelry: new Map(),
    shield: new Map(),
  }

  for (const item of options.items) {
    itemsById.set(item.id, item)
    const grade = gradeKey(item)

    if (item.slot === 'r_hand') {
      const weaponClass = item.weaponClass ?? '*'
      for (const stat of ['atkPhys', 'atkMag'] as const) {
        const value = item[stat] ?? 0
        pushValue(medians.weapon, `weapon:${grade}:${weaponClass}:${stat}`, value)
        pushValue(medians.weapon, `weapon:${grade}:*:${stat}`, value)
        pushValue(medians.weapon, `weapon:*:${weaponClass}:${stat}`, value)
        pushValue(medians.weapon, `weapon:*:*:${stat}`, value)
      }
      continue
    }

    if (item.slot === 'l_hand') {
      pushValue(medians.shield, `shield:${grade}`, item.physDef ?? 0)
      pushValue(medians.shield, 'shield:*', item.physDef ?? 0)
      continue
    }

    if (item.slot === 'neck' || item.slot === 'l_ear' || item.slot === 'l_ring') {
      const slot = item.slot === 'l_ear' ? 'ear' : item.slot === 'l_ring' ? 'ring' : 'neck'
      const value = jewelryValue(item)
      pushValue(medians.jewelry, `jewelry:${grade}:${slot}`, value)
      pushValue(medians.jewelry, `jewelry:${grade}:*`, value)
      pushValue(medians.jewelry, `jewelry:*:${slot}`, value)
      pushValue(medians.jewelry, 'jewelry:*:*', value)
      continue
    }

    if (
      item.slot === 'head' ||
      item.slot === 'chest' ||
      item.slot === 'legs' ||
      item.slot === 'gloves' ||
      item.slot === 'feet'
    ) {
      const armorKind = item.armorType ?? item.setType ?? '*'
      const slot = item.fullbody ? 'fullbody' : item.slot
      const value = armorValue(item)
      pushValue(medians.armor, `armor:${grade}:${slot}:${armorKind}`, value)
      pushValue(medians.armor, `armor:${grade}:${slot}:*`, value)
      pushValue(medians.armor, `armor:${grade}:*:${armorKind}`, value)
      pushValue(medians.armor, `armor:${grade}:*:*`, value)
      pushValue(medians.armor, `armor:*:${slot}:*`, value)
    }
  }

  return { itemsById, sets: options.sets ?? [], medians, medianCache: new Map() }
}

/*
 * Индекс медиан строится по каталогу, а каталог у всех карточек один и тот
 * же объект. Кэш на последний каталог убирает повторный проход по 769 вещам
 * при каждой перерисовке списка персонажей.
 */
let contextCache: {
  items: readonly CatalogItem[]
  sets: readonly CatalogSet[]
  ctx: CatalogContext
} | null = null

function contextFor(options: GearScoreOptions): CatalogContext {
  const sets = options.sets ?? []
  if (contextCache && contextCache.items === options.items && contextCache.sets === sets) {
    return contextCache.ctx
  }
  const ctx = createContext(options)
  contextCache = { items: options.items, sets, ctx }
  return ctx
}

function medianFor(ctx: CatalogContext, map: Map<string, number[]>, keys: string[]): number {
  for (const key of keys) {
    const cached = ctx.medianCache.get(key)
    if (cached !== undefined) return cached

    const values = map.get(key)
    if (!values?.length) continue

    const sorted = [...values].sort((a, b) => a - b)
    const middle = Math.floor(sorted.length / 2)
    const value =
      sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
    if (value > 0) {
      ctx.medianCache.set(key, value)
      return value
    }
  }
  return 0
}

function medianForItem(
  item: CatalogItem,
  kind: ItemKind,
  archetype: Archetype,
  ctx: CatalogContext,
): number {
  const grade = gradeKey(item)

  if (kind === 'weapon') {
    const stat = archetype.damage === 'magic' ? 'atkMag' : 'atkPhys'
    const weaponClass = item.weaponClass ?? '*'
    return medianFor(ctx, ctx.medians.weapon, [
      `weapon:${grade}:${weaponClass}:${stat}`,
      `weapon:${grade}:*:${stat}`,
      `weapon:*:${weaponClass}:${stat}`,
      `weapon:*:*:${stat}`,
    ])
  }

  if (kind === 'shield') {
    return medianFor(ctx, ctx.medians.shield, [`shield:${grade}`, 'shield:*'])
  }

  if (kind === 'jewelry') {
    const slot = item.slot === 'l_ear' ? 'ear' : item.slot === 'l_ring' ? 'ring' : 'neck'
    return medianFor(ctx, ctx.medians.jewelry, [
      `jewelry:${grade}:${slot}`,
      `jewelry:${grade}:*`,
      `jewelry:*:${slot}`,
      'jewelry:*:*',
    ])
  }

  const armorKind = item.armorType ?? item.setType ?? '*'
  const slot = item.fullbody ? 'fullbody' : item.slot
  return medianFor(ctx, ctx.medians.armor, [
    `armor:${grade}:${slot}:${armorKind}`,
    `armor:${grade}:${slot}:*`,
    `armor:${grade}:*:${armorKind}`,
    `armor:${grade}:*:*`,
    `armor:*:${slot}:*`,
  ])
}

function statValue(item: CatalogItem, kind: ItemKind, archetype: Archetype): number {
  if (kind === 'weapon') {
    return archetype.damage === 'magic' ? (item.atkMag ?? 0) : (item.atkPhys ?? 0)
  }
  if (kind === 'shield') return item.physDef ?? 0
  if (kind === 'jewelry') return jewelryValue(item)
  return armorValue(item)
}

function qualityOf(
  item: CatalogItem,
  kind: ItemKind,
  archetype: Archetype,
  ctx: CatalogContext,
): number {
  const factor = GRADE_FACTOR[gradeKey(item)] ?? 0.1
  const value = statValue(item, kind, archetype)
  if (value <= 0) return 0

  const median = medianForItem(item, kind, archetype, ctx)
  return median <= 0
    ? factor * 0.5
    : clamp(value / median, 0.5, 1.5) * factor
}

/**
 * Очки заточки за предмет.
 *
 * Заточка не входит в качество предмета, а прибавляется отдельными целыми
 * очками. Так каждый уровень виден в итоговом GS: у шлема, перчаток и
 * ботинок вес маленький, и раньше дробная прибавка тонула в округлении.
 *
 * До безопасной точки шаг ровный по весу слота. После неё шаг растёт, и
 * каждый следующий уровень прибавляет больше предыдущего. У цельной брони
 * безопасная точка +4: она занимает два слота.
 */
function enchantPoints(mod: number, kind: ItemKind, weight: number, quality: number): number {
  const level = clamp(Math.round(mod), 0, MAX_MOD)
  if (level <= 0 || weight <= 0) return 0

  const safe = kind === 'fullbody' ? 4 : 3
  const growth = kind === 'weapon' ? 2 : 1
  // 3% веса слота за уровень. Округление до целого гарантирует хотя бы
  // одно очко даже у дешёвой вещи — иначе заточка снова станет невидимой.
  const perLevel = Math.max(1, Math.round(1000 * weight * 0.03 * clamp(quality, 0.25, 1.5)))

  let total = 0
  for (let step = 1; step <= level; step += 1) {
    total += perLevel + Math.max(0, step - safe) * growth
  }
  return total
}

/* ------------------------------------------------------------------ эффекты */

type EffectStat =
  | 'pAtkPct'
  | 'mAtkPct'
  | 'pDefPct'
  | 'mDefPct'
  | 'atkSpdPct'
  | 'castSpdPct'
  | 'maxHpPct'
  | 'maxHpFlat'
  | 'maxMpPct'
  | 'maxMpFlat'
  | 'mpRegenPct'
  | 'mpRegenFlat'
  | 'healing'
  | 'pCrit'
  | 'critDmgPct'
  | 'mCritDmgPct'
  | 'accuracy'
  | 'evasion'
  | 'speed'
  | 'resistPct'
  | 'resistFlat'
  | 'reusePct'
  | 'mpCostPct'
  | 'vampiricPct'
  | 'pvpDmgPct'
  | 'pvpDefPct'
  | 'weight'
  | 'stat'

interface EffectPattern {
  re: RegExp
  stat: EffectStat
  /** Номер группы с числом; по умолчанию первая. */
  valueGroup?: number
}

const EFFECT_PATTERNS: EffectPattern[] = [
  { re: /P\.\s*Atk\.\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'pAtkPct' },
  { re: /M\.\s*Atk\.\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'mAtkPct' },
  { re: /P\.\s*Def\.\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'pDefPct' },
  { re: /M\.\s*Def\.\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'mDefPct' },
  { re: /Atk\.\s*Spd\.\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'atkSpdPct' },
  { re: /Cast(?:ing)?\.?\s*Spd\.\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'castSpdPct' },
  { re: /Max\s*HP\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'maxHpPct' },
  { re: /Max\s*HP\s*\+(\d+(?:\.\d+)?)\b(?!\s*%)/gi, stat: 'maxHpFlat' },
  { re: /Max\s*MP\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'maxMpPct' },
  { re: /Max\s*MP\s*\+(\d+(?:\.\d+)?)\b(?!\s*%)/gi, stat: 'maxMpFlat' },
  { re: /MP\s*Regeneration\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'mpRegenPct' },
  { re: /MP\s*Regeneration\s*\+(\d+(?:\.\d+)?)\b(?!\s*%)/gi, stat: 'mpRegenFlat' },
  { re: /Healing\s*Power\s*\+(\d+(?:\.\d+)?)/gi, stat: 'healing' },
  { re: /P\.\s*Crit\.\s*Rate\s*\+(\d+(?:\.\d+)?)/gi, stat: 'pCrit' },
  { re: /M\.\s*Crit\.\s*Damage\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'mCritDmgPct' },
  { re: /(?<!M\.\s)Crit\.\s*Damage\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'critDmgPct' },
  { re: /Accuracy\s*\+(\d+(?:\.\d+)?)/gi, stat: 'accuracy' },
  { re: /Evasion\s*\+(\d+(?:\.\d+)?)/gi, stat: 'evasion' },
  { re: /Speed\s*\+(\d+(?:\.\d+)?)/gi, stat: 'speed' },
  {
    re: /Resistance\s+(?:to\s+)?[A-Za-z ]+?\s*\+(\d+(?:\.\d+)?)\s*%/gi,
    stat: 'resistPct',
  },
  {
    re: /(?:Sleep|Hold|Stun|Poison|Shock|Bleed|Paralyze|Mental|Mana Burn)(?:\s*\/\s*[A-Za-z ]+)*\s*Resistance\s*\+(\d+(?:\.\d+)?)\s*%/gi,
    stat: 'resistPct',
  },
  {
    re: /Increases\s+[A-Za-z ]+?\s+resistances?\s+by\s+(\d+(?:\.\d+)?)\s*%/gi,
    stat: 'resistPct',
  },
  { re: /resistance\s+to\s+all\s+6\s+elements\s+by\s+(\d+(?:\.\d+)?)/gi, stat: 'resistFlat' },
  { re: /Damage\s+in\s+PvP\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'pvpDmgPct' },
  { re: /PvP\s+Damage\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'pvpDmgPct' },
  { re: /PvP\s+Def(?:ense)?\.?\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'pvpDefPct' },
  { re: /Damage\s+from\s+PvP\s*-(\d+(?:\.\d+)?)\s*%/gi, stat: 'pvpDefPct' },
  { re: /P\.\s*Skills\s*Reuse\s*Time\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'reusePct' },
  {
    re: /Consumption\s*MP\s*for\s*M\.\s*Skills\s*\+(\d+(?:\.\d+)?)\s*%/gi,
    stat: 'mpCostPct',
  },
  { re: /Vampiric\s*Rage\s*effect\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'vampiricPct' },
  { re: /Weight\s*Gauge\s*\+(\d+(?:\.\d+)?)/gi, stat: 'weight' },
  { re: /(STR|DEX|CON|INT|WIT|MEN)\s*([+-]\d+)/gi, stat: 'stat', valueGroup: 2 },
]

function pointsFor(stat: EffectStat, value: number, archetype: Archetype): number {
  const physical = archetype.damage === 'physical'
  const magic = archetype.damage === 'magic'

  switch (stat) {
    case 'pAtkPct':
      return value * (physical ? 8 : 1)
    case 'mAtkPct':
      return value * (magic ? 8 : 1)
    case 'pDefPct':
      return value * 6
    case 'mDefPct':
      return value * 6
    case 'atkSpdPct':
      return value * (physical ? 12 : 2)
    case 'castSpdPct':
      return value * (magic ? 12 : 2)
    case 'maxHpPct':
      return value * 7.5
    case 'maxHpFlat':
      return value * 0.15
    case 'maxMpPct':
      return value * 2
    case 'maxMpFlat':
      return value * 0.05
    case 'mpRegenPct':
    case 'mpRegenFlat':
      return value * 2
    case 'healing':
      return archetype.healer ? value : 0
    case 'pCrit':
      return value * (physical ? 4 : 1)
    case 'critDmgPct':
      return value * (physical ? 4 : 2)
    case 'mCritDmgPct':
      return value * (magic ? 4 : 1)
    case 'accuracy':
    case 'evasion':
      return value
    case 'speed':
      return value * 2
    case 'resistPct':
      return value
    case 'resistFlat':
      return value * 6
    case 'reusePct':
      return -value * 2
    case 'mpCostPct':
      return magic ? -value * 2 : 0
    case 'vampiricPct':
      return physical ? value * 4 : 0
    case 'pvpDmgPct':
    case 'pvpDefPct':
      // PvP-бонусы универсальны: 5% урона или защиты стоят столько же,
      // сколько заметный обычный процентный бонус.
      return value * 4
    case 'weight':
      return 0
    case 'stat':
      return 0
  }
}

function statPoints(stat: string, value: number, archetype: Archetype): number {
  const weight =
    stat === 'STR'
      ? archetype.damage === 'physical'
        ? 6
        : 1
      : stat === 'DEX'
        ? archetype.damage === 'physical'
          ? 6
          : 2
        : stat === 'CON'
          ? 4
          : stat === 'INT'
            ? archetype.damage === 'magic'
              ? 6
              : 1
            : stat === 'WIT'
              ? archetype.damage === 'magic'
                ? 6
                : 1
              : stat === 'MEN'
                ? archetype.damage === 'magic'
                  ? 5
                  : 3
                : 0
  return value * weight
}

/**
 * Перевод текста эффекта в очки. Считается один раз на пару «текст + тип
 * урона»: один и тот же SA перебирается во всех наборах и у всех персонажей,
 * а регэкспов здесь два десятка.
 */
const effectCache = new Map<string, number>()

/** Переводит текстовый бонус в очки GS. Неизвестные эффекты дают 0. */
export function effectPoints(text: string, archetype: Archetype): number {
  if (!text) return 0

  const key = `${archetype.damage}|${archetype.healer ? 1 : 0}|${text}`
  const cached = effectCache.get(key)
  if (cached !== undefined) return cached

  // Олимпиадные эффекты не учитываем: в обычном бою они не работают.
  // PvP-бонусы, наоборот, входят в GS.
  if (/Олимпиад|Olympiad/i.test(text)) {
    effectCache.set(key, 0)
    return 0
  }

  let total = 0
  for (const pattern of EFFECT_PATTERNS) {
    for (const match of text.matchAll(pattern.re)) {
      if (pattern.stat === 'stat') {
        const stat = match[1]?.toUpperCase()
        const value = Number(match[2])
        if (stat && Number.isFinite(value)) total += statPoints(stat, value, archetype)
        continue
      }

      const value = Number(match[pattern.valueGroup ?? 1])
      if (Number.isFinite(value)) total += pointsFor(pattern.stat, value, archetype)
    }
  }
  const points = Math.round(total)
  effectCache.set(key, points)
  return points
}

/**
 * Редкий эффект подходящего варианта брони.
 *
 * У шлемов и перчаток в справочнике лежат три эффекта — H./L./M. Флаг
 * `rare` один, а вариант определяет надетый доспех: маг в редком шлеме
 * получает магический эффект, а не первый из списка.
 */
function rareEffectFor(item: CatalogItem, armorKind: ArmorKind | undefined) {
  if (item.rareEffect) return item.rareEffect
  const effects = item.rareEffects ?? []
  if (effects.length <= 1) return effects[0] ?? null

  const suffix =
    armorKind === 'heavy' ? 'H.' : armorKind === 'light' ? 'L.' : armorKind === 'magic' ? 'M.' : null
  const match = suffix ? effects.find((effect) => effect.name?.endsWith(suffix)) : null
  return match ?? effects[0]
}

function effectParts(
  entry: SlotEntry,
  item: CatalogItem,
  archetype: Archetype,
  armorKind: ArmorKind | undefined,
): GearScoreEffect[] {
  const parts: GearScoreEffect[] = []
  const add = (label: string, text: string | undefined, points = effectPoints(text ?? '', archetype)) => {
    if (points !== 0) parts.push({ label, points })
  }

  // Общий бонус SA действует вместе с выбранным вариантом, а без выбора
  // никакого SA у вещи нет.
  if (entry.sa && item.saCommon) {
    add(`SA ${item.saCommon.name ?? ''}`.trim(), item.saCommon.description)
  }
  if (entry.sa) {
    const sa =
      item.saEffects?.find((effect) => effect.name === entry.sa) ??
      (item.saEffects?.length === 1 ? item.saEffects[0] : null)
    if (sa) add(`SA ${sa.name ?? ''}`.trim(), sa.description)
  }
  if (entry.rare) {
    // В базе хранится только флаг. Вариант брони берём с надетого доспеха.
    const rare = rareEffectFor(item, armorKind)
    if (rare) add(`редкий ${rare.name ?? ''}`.trim(), rare.description)
  }
  if (item.epicBonus) add('эпический', item.epicBonus.description)

  /*
   * Бонус заточки парного оружия открывается на +4 и считается как SA:
   * с этого уровня он входит в GS целиком. Это осознанный скачок — вещь
   * получила новое свойство, а не просто прибавку к статам.
   */
  const mod = clamp(entry.mod ?? 0, 0, MAX_MOD)
  for (const bonus of item.enchantBonuses ?? []) {
    if (mod < bonus.mod) continue
    add(`заточка +${bonus.mod}`, bonus.description)
  }

  return parts
}

/* --------------------------------------------------------------------- сет */

function setFit(type: ArmorKind | undefined, archetype: Archetype): number {
  if (!type) return 1
  return armorFit(archetype, { armorType: type })
}

/*
 * Полный комплект ценится выше разрозненных вещей: за сбор всех частей
 * даётся процент от базы, а за одновременную заточку — ещё один процент.
 *
 * Бонус заточки считается по самой слабой части: одна часть на +4, а
 * остальные на +6 — это бонус уровня +4. Выше +6 бонус не растёт.
 */
const SET_COMPLETION_RATE = 0.08
const SET_ENCHANT_RATE: Record<number, number> = {
  3: 0.03,
  4: 0.05,
  5: 0.075,
  6: 0.1,
}

function setEnchantTier(level: number): number {
  if (level >= 6) return 6
  if (level >= 5) return 5
  if (level >= 4) return 4
  if (level >= 3) return 3
  return 0
}

function completeSetBonus(
  slots: Partial<Record<SlotKey, (SlotEntry | null)[]>>,
  archetype: Archetype,
  ctx: CatalogContext,
  base: number,
): SetScore {
  const empty: SetScore = {
    points: 0,
    effect: 0,
    completion: 0,
    enchant: 0,
    enchantLevel: null,
    name: null,
  }
  if (!ctx.sets.length || base <= 0) return empty

  // Заточка каждой вещи: у многослотовой копии берём максимум, чтобы
  // цельная броня не посчиталась дважды с разными уровнями.
  const mods = new Map<number, number>()
  for (const key of SLOT_KEYS) {
    for (const entry of slots[key] ?? []) {
      if (!entry) continue
      const mod = clamp(entry.mod ?? 0, 0, MAX_MOD)
      mods.set(entry.itemId, Math.max(mods.get(entry.itemId) ?? 0, mod))
    }
  }

  let best = empty
  for (const set of ctx.sets) {
    if (!set.pieces.length || !set.pieces.every((id) => mods.has(id))) continue

    const fit = setFit(set.type, archetype)
    const effect = effectPoints((set.bonuses ?? []).join(' '), archetype) * fit
    const completion = base * SET_COMPLETION_RATE * fit
    const minMod = Math.min(...set.pieces.map((id) => mods.get(id) ?? 0))
    const tier = setEnchantTier(minMod)
    const enchant = tier > 0 ? base * SET_ENCHANT_RATE[tier] * fit : 0
    const points = effect + completion + enchant

    if (points > best.points) {
      best = {
        points,
        effect,
        completion,
        enchant,
        enchantLevel: tier > 0 ? tier : null,
        name: set.name,
      }
    }
  }
  return best
}

/* --------------------------------------------------------------- расчёт GS */

function scoreCombination(
  input: BranchInput,
  weaponSet: WeaponSet,
  armorSet: ArmorSet,
  weaponIndex: number,
  armorIndex: number,
  ctx: CatalogContext,
): GearScoreResult {
  const slots: Partial<Record<SlotKey, (SlotEntry | null)[]>> = {
    ...input.slots,
    rhand: weaponSet.rhand,
    lhand: weaponSet.lhand,
    head: armorSet.head,
    chest: armorSet.chest,
    legs: armorSet.legs,
    gloves: armorSet.gloves,
    feet: armorSet.feet,
  }

  const weaponEntry = firstEntry(slots.rhand)
  const weapon = itemOf(weaponEntry, ctx)
  const chestEntry = firstEntry(slots.chest)
  const chest = itemOf(chestEntry, ctx)
  const armorKind = chest?.armorType ?? chest?.setType
  const twoHanded = Boolean(weapon?.twoHanded || weapon?.dual)
  const shieldEntry = twoHanded ? null : firstEntry(slots.lhand)
  const shield = itemOf(shieldEntry, ctx)

  const archetype = archetypeFor(input.cls, {
    weapon,
    armor: chest,
    shield: Boolean(shield && shield.slot === 'l_hand' && !shieldEntry?.spans),
  })

  const contributions: Contribution[] = []
  let numerator = 0
  let denominator = 0

  const add = (
    key: string,
    label: string,
    weight: number,
    item: CatalogItem | null,
    kind: ItemKind,
    entry: SlotEntry | null,
    fit: number,
    items: string[],
  ) => {
    const quality = item ? qualityOf(item, kind, archetype, ctx) : 0
    // Заточка — отдельными целыми очками: так она видна даже в лёгком слоте,
    // где дробная прибавка к качеству раньше терялась при округлении.
    const enchant = item ? enchantPoints(entry?.mod ?? 0, kind, weight, quality * fit) : 0
    denominator += weight
    numerator += weight * quality * fit
    contributions.push({ key, label, weight, quality, fit, enchant, items })
  }

  // Оружие. Пустая рука — нулевое качество, но вес остаётся: без оружия
  // комплект неполный, и это должно быть видно в числе.
  add(
    'weapon',
    'Оружие',
    SLOT_WEIGHT.rhand,
    weapon,
    'weapon',
    weaponEntry,
    weapon ? weaponFit(archetype, weapon) : 1,
    weapon ? [weapon.name] : [],
  )

  // Щит. У двуручного оружия левая рука занята им же, поэтому вес щита
  // не добавляется. У класса без щита его тоже нет.
  if (archetype.shield && !twoHanded) {
    const isShield = Boolean(shield && shield.slot === 'l_hand')
    add(
      'shield',
      'Щит',
      SLOT_WEIGHT.lhand,
      isShield ? shield : null,
      'shield',
      isShield ? shieldEntry : null,
      1,
      isShield && shield ? [shield.name] : [],
    )
  }

  // Броня. Цельная вещь заменяет только верх и низ: шлем, перчатки и
  // ботинки надеваются отдельно и должны считаться всегда. Раньше при
  // цельной броне эти три слота выпадали из расчёта целиком, поэтому их
  // заточка не меняла GS.
  for (const key of ARMOR_SLOTS) {
    if (chest?.fullbody && key === 'chest') {
      add(
        'chest+legs',
        'Броня',
        SLOT_WEIGHT.chest + SLOT_WEIGHT.legs,
        chest,
        'fullbody',
        chestEntry,
        armorFit(archetype, chest),
        [chest.name],
      )
      continue
    }
    if (chest?.fullbody && key === 'legs') continue

    const entry = firstEntry(slots[key])
    const item = itemOf(entry, ctx)
    add(
      key,
      ARMOR_LABEL[key],
      SLOT_WEIGHT[key],
      item,
      'armor',
      entry,
      item ? armorFit(archetype, item) : 1,
      item ? [item.name] : [],
    )
  }

  // Бижутерия. Серьги и кольца считаются по каждой ячейке отдельно.
  for (const key of ['neck', 'ear', 'ring'] as const) {
    const cells = slots[key] ?? []
    const count = Math.max(cells.length, SLOTS[key].max)
    for (let index = 0; index < count; index += 1) {
      const entry = cells[index] ?? null
      const item = itemOf(entry, ctx)
      const label =
        key === 'neck' ? 'Ожерелье' : key === 'ear' ? `Серьга ${index + 1}` : `Кольцо ${index + 1}`
      add(`${key}${index}`, label, SLOT_WEIGHT[key], item, 'jewelry', entry, 1, item ? [item.name] : [])
    }
  }

  const normalized = denominator > 0 ? (1000 * numerator) / denominator : 0
  const enchantTotal = contributions.reduce((sum, item) => sum + item.enchant, 0)
  const base = normalized + enchantTotal
  const set = completeSetBonus(slots, archetype, ctx, base)

  const effects: GearScoreEffect[] = []
  for (const key of SLOT_KEYS) {
    for (const entry of slots[key] ?? []) {
      // Копия многослотового предмета помечена spans и не даёт эффектов
      // второй раз. Две одинаковые серьги — наоборот, две настоящие вещи:
      // их эффект складывается дважды.
      if (!entry || entry.spans) continue
      const item = ctx.itemsById.get(entry.itemId)
      if (!item) continue
      for (const part of effectParts(entry, item, archetype, armorKind)) {
        effects.push({ label: `${item.name}: ${part.label}`, points: part.points })
      }
    }
  }

  const baseRounded = Math.round(base)
  const setEffect = Math.round(set.effect)
  const setCompletion = Math.round(set.completion)
  const setEnchant = Math.round(set.enchant)
  const setBonus = setEffect + setCompletion + setEnchant
  const effectBonus = Math.round(effects.reduce((sum, effect) => sum + effect.points, 0))

  let filled = 0
  let totalSlots = 0
  for (const key of SLOT_KEYS) {
    const cells = slots[key] ?? []
    totalSlots += Math.max(cells.length, SLOTS[key].max)
    for (const entry of cells) if (entry) filled += 1
  }

  return {
    total: baseRounded + setBonus + effectBonus,
    base: baseRounded,
    setBonus,
    setName: set.name,
    setEffectBonus: setEffect,
    setCompletionBonus: setCompletion,
    setEnchantBonus: setEnchant,
    setEnchantLevel: set.enchantLevel,
    effectBonus,
    effects,
    filled,
    totalSlots,
    weaponSet: weaponIndex,
    armorSet: armorIndex,
    best: `оружие ${weaponIndex + 1}, броня ${armorIndex + 1}`,
    slots: contributions.map((item) => ({
      key: item.key,
      label: item.label,
      points:
        (denominator > 0
          ? Math.round((1000 * item.weight * item.quality * item.fit) / denominator)
          : 0) + item.enchant,
      items: item.items,
    })),
    archetype,
  }
}

function scoreBranch(input: BranchInput, ctx: CatalogContext): GearScoreResult {
  const weaponSets = weaponSetsOf(input.slots, input.extraWeaponSets)
  const armorSets = armorSetsOf(input.slots, input.extraArmorSets)

  let best: GearScoreResult | null = null
  for (let weaponIndex = 0; weaponIndex < weaponSets.length; weaponIndex += 1) {
    for (let armorIndex = 0; armorIndex < armorSets.length; armorIndex += 1) {
      const candidate = scoreCombination(
        input,
        weaponSets[weaponIndex],
        armorSets[armorIndex],
        weaponIndex,
        armorIndex,
        ctx,
      )
      if (!best || candidate.total > best.total) best = candidate
    }
  }

  return best ?? {
    total: 0,
    base: 0,
    setBonus: 0,
    setName: null,
    setEffectBonus: 0,
    setCompletionBonus: 0,
    setEnchantBonus: 0,
    setEnchantLevel: null,
    effectBonus: 0,
    effects: [],
    filled: 0,
    totalSlots: 12,
    weaponSet: 0,
    armorSet: 0,
    best: 'оружие 1, броня 1',
    slots: [],
    archetype: archetypeFor(input.cls),
  }
}

/** GS одной ветки: основы или саба. */
export function gearScore(input: BranchInput, options: GearScoreOptions): GearScoreResult {
  return scoreBranch(input, contextFor(options))
}

/** GS основы и всех сабов за один проход: медианы считаются один раз. */
export function gearScoresForChar(char: Char, options: GearScoreOptions): GearScores {
  const ctx = contextFor(options)
  const main = scoreBranch(
    {
      cls: char.cls,
      slots: char.slots,
      extraWeaponSets: char.extraWeaponSets,
      extraArmorSets: char.extraArmorSets,
    },
    ctx,
  )

  const subs: Record<string, GearScoreResult> = {}
  for (const sub of char.subs as Sub[]) {
    subs[sub.id] = scoreBranch(
      {
        cls: sub.cls,
        slots: sub.slots,
        extraWeaponSets: sub.extraWeaponSets,
        extraArmorSets: sub.extraArmorSets,
      },
      ctx,
    )
  }

  return { main, subs }
}

/** Короткая строка для подсказки: база, сет, эффекты и лучший набор. */
export function gearScoreTitle(score: GearScoreResult): string {
  const parts = [`GS ${score.total}`, `база ${score.base}`]
  if (score.setBonus) {
    const details: string[] = []
    if (score.setEffectBonus) details.push(`эффект +${score.setEffectBonus}`)
    if (score.setCompletionBonus) details.push(`полный +${score.setCompletionBonus}`)
    if (score.setEnchantLevel && score.setEnchantBonus) {
      details.push(`заточка +${score.setEnchantLevel}: +${score.setEnchantBonus}`)
    }
    const suffix = details.length ? `: ${details.join(', ')}` : ''
    parts.push(
      `сет +${score.setBonus}${score.setName ? ` (${score.setName}${suffix})` : suffix}`,
    )
  }
  if (score.effectBonus) {
    parts.push(`эффекты ${score.effectBonus > 0 ? '+' : ''}${score.effectBonus}`)
  }
  parts.push(`лучший набор: ${score.best}`)
  parts.push(`заполнено ${score.filled}/${score.totalSlots}`)
  return parts.join(' · ')
}
