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
 *
 * SA и бонус +4 парного оружия — не сумма статов, а фиксированная надбавка
 * по грейду. Внутри одного грейда SA — альтернативы для билда, а не повод
 * ранжировать оружие: Focus, Critical Damage и Haste должны стоить одинаково.
 * Иначе B-парное оружие с сильным SA обгоняет A-оружие только из-за веса
 * текста эффекта, хотя грейд ниже.
 *
 * Поверх базы считаются эффекты рынка: SA, редкие варианты (в том числе
 * встроенные эффекты boss-оружия без отдельной редкой записи), эпические
 * бонусы, заточка парного оружия, обычные и редкие бонусы полного сета,
 * его заточка по самой слабой части. Олимпиадные эффекты не входят в GS,
 * PvP-бонусы входят.
 */

import {
  ARMOR_SLOTS,
  MAX_MOD,
  SLOTS,
  SLOT_KEYS,
  type ArmorSet,
  type Char,
  type MarketVariantEffect,
  type SlotEntry,
  type SlotKey,
  type Sub,
  type WeaponSet,
} from '@/types'
import type { MarketItem, MarketSet } from './market'
import { isArmorSet, isBaseEquipment, rareEffectsByBase } from './catalog-variants'
import { armorSetsOf, weaponSetsOf } from './slots'
import {
  archetypeFor,
  armorFit,
  armorKindOf,
  canUseBow,
  shieldPolicyFor,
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
  itemsById: Map<number, MarketItem>
  sets: readonly MarketSet[]
  rareEffects: Map<number, MarketVariantEffect[]>
  /**
   * Встроенные редкие эффекты базовых вещей (boss-оружие, олимпиадные
   * короны). Они принадлежат самой вещи, а не выбираемому редкому варианту,
   * поэтому учитываются всегда.
   */
  intrinsicRare: Map<number, MarketVariantEffect[]>
  medians: MedianIndex
  medianCache: Map<string, number>
}

export interface GearScoreOptions {
  /** Записи рынка: в расчёт идут только базовые вещи, rare-дети дают эффекты. */
  items: readonly MarketItem[]
  sets?: readonly MarketSet[]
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
  /** Дополнительный бонус полного редкого комплекта. */
  setRareBonus: number
  setCompletionBonus: number
  setEnchantBonus: number
  /** Минимальная заточка комплекта, по которой начислен бонус: 3…10. */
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
  rare: number
  completion: number
  enchant: number
  enchantLevel: number | null
  name: string | null
  /** Части сета, чьи редкие эффекты уже вошли в общий `rare`-бонус сета. */
  rarePieceIds: ReadonlySet<number> | null
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

const armorValue = (item: MarketItem) =>
  (item.physDef ?? 0) + (item.mpIncrease ?? 0) * 0.15

const jewelryValue = (item: MarketItem) =>
  (item.mDef ?? 0) + (item.mpIncrease ?? 0) * 0.2

function gradeKey(item: MarketItem): string {
  return item.grade || 'NG'
}

function firstEntry(cells: (SlotEntry | null)[] | undefined): SlotEntry | null {
  return cells?.[0] ?? null
}

function itemOf(entry: SlotEntry | null, ctx: CatalogContext): MarketItem | null {
  return entry ? (ctx.itemsById.get(entry.itemId) ?? null) : null
}

function pushValue(map: Map<string, number[]>, key: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) return
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

/** Собственные редкие эффекты записи рынка (без rare-детей). */
function ownRareEffects(item: MarketItem): MarketVariantEffect[] {
  const raw = [...(item.rareEffects ?? []), ...(item.rareEffect ? [item.rareEffect] : [])]
  const result: MarketVariantEffect[] = []
  for (const effect of raw) {
    if (!effect) continue
    const name = effect.name || undefined
    const description = effect.description || undefined
    if (!name && !description) continue
    if (result.some((known) => known.name === name && known.description === description)) continue
    result.push({
      ...(name ? { name } : {}),
      ...(description ? { description } : {}),
    })
  }
  return result
}

/** Индекс медиан по грейду, слоту и типу. Строится один раз на каталог. */
function createContext(options: GearScoreOptions): CatalogContext {
  const itemsById = new Map<number, MarketItem>()
  const intrinsicRare = new Map<number, MarketVariantEffect[]>()
  const medians: MedianIndex = {
    weapon: new Map(),
    armor: new Map(),
    jewelry: new Map(),
    shield: new Map(),
  }

  // Сначала собираем базы и id, на которые ссылаются rare-дети: если редкий
  // вариант вынесен отдельной записью, эффект на базе — копия для рынка,
  // а не встроенное свойство. Встроенными считаем только эффекты без
  // отдельного редкого варианта (boss-оружие, олимпиадные короны).
  const rareTargets = new Set<number>()
  for (const raw of options.items) {
    if (raw && raw.kind === 'rare' && typeof raw.targetId === 'number') {
      rareTargets.add(raw.targetId)
    }
  }

  for (const raw of options.items) {
    if (!raw || !isBaseEquipment(raw)) continue
    const item = raw
    itemsById.set(item.id, item)
    if (!rareTargets.has(item.id)) {
      const intrinsic = ownRareEffects(item)
      if (intrinsic.length) intrinsicRare.set(item.id, intrinsic)
    }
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
      const armorKind = armorKindOf(item) ?? '*'
      const slot = item.fullbody ? 'fullbody' : item.slot
      const value = armorValue(item)
      pushValue(medians.armor, `armor:${grade}:${slot}:${armorKind}`, value)
      pushValue(medians.armor, `armor:${grade}:${slot}:*`, value)
      pushValue(medians.armor, `armor:${grade}:*:${armorKind}`, value)
      pushValue(medians.armor, `armor:${grade}:*:*`, value)
      pushValue(medians.armor, `armor:*:${slot}:*`, value)
    }
  }

  const sets = (options.sets ?? []).filter(isArmorSet)
  return {
    itemsById,
    sets,
    rareEffects: rareEffectsByBase(options.items),
    intrinsicRare,
    medians,
    medianCache: new Map(),
  }
}

/*
 * Индекс медиан строится по каталогу, а каталог у всех карточек один и тот
 * же объект. Кэш на последний каталог убирает повторный проход по 769 вещам
 * при каждой перерисовке списка персонажей.
 */
let contextCache: {
  items: readonly MarketItem[]
  sets: readonly MarketSet[]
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
  item: MarketItem,
  kind: ItemKind,
  archetype: Archetype,
  ctx: CatalogContext,
): number {
  const grade = gradeKey(item)

  if (kind === 'weapon') {
    const weaponClass = item.weaponClass ?? '*'
    const medianForStat = (stat: 'atkPhys' | 'atkMag') =>
      medianFor(ctx, ctx.medians.weapon, [
        `weapon:${grade}:${weaponClass}:${stat}`,
        `weapon:${grade}:*:${stat}`,
        `weapon:*:${weaponClass}:${stat}`,
        `weapon:*:*:${stat}`,
      ])
    // Гибриду важен максимум из двух атак: и физ., и маг. оружие для него
    // родное, поэтому знаменатель тоже должен быть максимальным.
    if (archetype.damage === 'both') {
      return Math.max(medianForStat('atkPhys'), medianForStat('atkMag'))
    }
    return medianForStat(archetype.damage === 'magic' ? 'atkMag' : 'atkPhys')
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

  const armorKind = armorKindOf(item) ?? '*'
  const slot = item.fullbody ? 'fullbody' : item.slot
  return medianFor(ctx, ctx.medians.armor, [
    `armor:${grade}:${slot}:${armorKind}`,
    `armor:${grade}:${slot}:*`,
    `armor:${grade}:*:${armorKind}`,
    `armor:${grade}:*:*`,
    `armor:*:${slot}:*`,
  ])
}

function statValue(item: MarketItem, kind: ItemKind, archetype: Archetype): number {
  if (kind === 'weapon') {
    if (archetype.damage === 'magic') return item.atkMag ?? 0
    if (archetype.damage === 'physical') return item.atkPhys ?? 0
    return Math.max(item.atkPhys ?? 0, item.atkMag ?? 0)
  }
  if (kind === 'shield') return item.physDef ?? 0
  if (kind === 'jewelry') return jewelryValue(item)
  return armorValue(item)
}

function qualityOf(
  item: MarketItem,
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
  | 'pDefFlat'
  | 'mDefFlat'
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
  | 'critDmgFlat'
  | 'mCritPct'
  | 'mCritDmgPct'
  | 'accuracy'
  | 'evasion'
  | 'evasionPct'
  | 'speed'
  | 'resistPct'
  | 'resistFlat'
  | 'reusePct'
  | 'castTimePct'
  | 'mpCostPct'
  | 'mpCostPhysPct'
  | 'mpCostAllPct'
  | 'hpRegenPct'
  | 'incomingHealing'
  | 'shieldBlockPct'
  | 'reflectPct'
  | 'magicBlockFlat'
  | 'reflectMagicFlat'
  | 'interruptResist'
  | 'pAtkBowPct'
  | 'vampiricPct'
  | 'pvpDmgPct'
  | 'pvpDefPct'
  | 'weight'
  | 'statusChance'
  | 'rangeFlat'
  | 'skillRangePct'
  | 'stat'

interface EffectPattern {
  re: RegExp
  stat: EffectStat
  /** Номер группы с числом; по умолчанию первая. */
  valueGroup?: number
  /** Имя стата, если оно зашито в регулярку, а не идёт отдельной группой. */
  statName?: string
}

const EFFECT_PATTERNS: EffectPattern[] = [
  // Русские бонусы комплектов и заточки (362/558 и 556).
  { re: /Физ\.\s*Атк\.\s*при\s+использовании\s+лука\s*\+(\d+(?:[.,]\d+)?)\s*%/gi, stat: 'pAtkBowPct' },
  { re: /Физ\.\s*Атк\.\s*\+(\d+(?:[.,]\d+)?)\s*%/gi, stat: 'pAtkPct' },
  { re: /Маг\.\s*Атк\.\s*\+(\d+(?:[.,]\d+)?)\s*%/gi, stat: 'mAtkPct' },
  { re: /Физ\.\s*Защ\.\s*\+(\d+(?:[.,]\d+)?)\s*%/gi, stat: 'pDefPct' },
  { re: /Физ\.\s*Защ\.\s*\+(\d+(?:[.,]\d+)?)\b(?!\s*%)/gi, stat: 'pDefFlat' },
  { re: /Маг\.\s*Защ\.\s*\+(\d+(?:[.,]\d+)?)\s*%/gi, stat: 'mDefPct' },
  { re: /Маг\.\s*Защ\.\s*\+(\d+(?:[.,]\d+)?)\b(?!\s*%)/gi, stat: 'mDefFlat' },
  { re: /Скор\.\s*Атк\.\s*\+(\d+(?:[.,]\d+)?)\s*%/gi, stat: 'atkSpdPct' },
  { re: /Скор\.\s*Маг\.\s*\+(\d+(?:[.,]\d+)?)\s*%/gi, stat: 'castSpdPct' },
  { re: /Макс\.\s*HP\s*\+(\d+(?:[.,]\d+)?)\s*%/gi, stat: 'maxHpPct' },
  { re: /Макс\.\s*HP\s*([+-]\d+(?:[.,]\d+)?)\b(?!\s*%)/gi, stat: 'maxHpFlat' },
  { re: /Макс\.\s*MP\s*\+(\d+(?:[.,]\d+)?)\s*%/gi, stat: 'maxMpPct' },
  { re: /Макс\.\s*MP\s*([+-]\d+(?:[.,]\d+)?)\b(?!\s*%)/gi, stat: 'maxMpFlat' },
  { re: /Бонус\s+восстановления\s+HP\s*\+(\d+(?:[.,]\d+)?)\s*%/gi, stat: 'hpRegenPct' },
  {
    re: /Восстановление\s+HP\s*\+(\d+(?:[.,]\d+)?)\s*%(?!\s*от\s+нанес)/gi,
    stat: 'hpRegenPct',
  },
  {
    re: /Восстановление\s+HP\s*\+(\d+(?:[.,]\d+)?)\s*%\s*от\s+нанес[её]нного\s+(?:ближнего\s+)?урона/gi,
    stat: 'vampiricPct',
  },
  { re: /Бонус\s+восстановления\s+MP\s*\+(\d+(?:[.,]\d+)?)\s*%/gi, stat: 'mpRegenPct' },
  { re: /Бонус\s+восстановления\s+MP\s*\+(\d+(?:[.,]\d+)?)\b(?!\s*%)/gi, stat: 'mpRegenFlat' },
  { re: /Регенерация\s+MP\s*\+(\d+(?:[.,]\d+)?)/gi, stat: 'mpRegenFlat' },
  { re: /Скор\.\s+Восстановления\s+MP\s*\+(\d+(?:[.,]\d+)?)/gi, stat: 'mpRegenFlat' },
  { re: /Сила\s+(?:исходящего\s+)?лечения\s*\+(\d+(?:[.,]\d+)?)/gi, stat: 'healing' },
  { re: /Мощность\s+входящего\s+лечения\s*\+(\d+(?:[.,]\d+)?)\s*%/gi, stat: 'incomingHealing' },
  { re: /Шанс\s+Физ\.\s*Крит\.\s*Атк\.\s*\+(\d+(?:[.,]\d+)?)/gi, stat: 'pCrit' },
  { re: /Сила\s+Физ\.\s*Крит\.\s*Атк\.\s*\+(\d+(?:[.,]\d+)?)\b(?!\s*%)/gi, stat: 'critDmgFlat' },
  { re: /Сила\s+Физ\.\s*Крит\.\s*Атк\.\s*\+(\d+(?:[.,]\d+)?)\s*%/gi, stat: 'critDmgPct' },
  { re: /Шанс\s+Маг\.\s*Крит\.\s*\+(\d+(?:[.,]\d+)?)\s*%/gi, stat: 'mCritPct' },
  { re: /Сила\s+Маг\.\s*Крит\.\s*Атк\.\s*\+(\d+(?:[.,]\d+)?)\s*%/gi, stat: 'mCritDmgPct' },
  { re: /Точность\s*\+(\d+(?:[.,]\d+)?)/gi, stat: 'accuracy' },
  { re: /Уклонение\s+от\s+физ\.\s+умений\s*\+(\d+(?:[.,]\d+)?)\s*%/gi, stat: 'evasionPct' },
  { re: /Шанс\s+Уворота\s+от\s+[^+]+?\+\s*(\d+(?:[.,]\d+)?)\s*%/gi, stat: 'evasionPct' },
  { re: /Уклонение\s*\+(\d+(?:[.,]\d+)?)/gi, stat: 'evasion' },
  { re: /Скорость\s*\+(\d+(?:[.,]\d+)?)/gi, stat: 'speed' },
  {
    re: /Сопротивление\s+[^+]+?\+\s*(\d+(?:[.,]\d+)?)\s*%/gi,
    stat: 'resistPct',
  },
  { re: /(\d+(?:[.,]\d+)?)%\s+защиты\s+от\s+кровотечения/gi, stat: 'resistPct' },
  { re: /Расход\s+MP\s+Маг\.\s+умений\s*([+-]\d+(?:[.,]\d+)?)\s*%/gi, stat: 'mpCostPct' },
  {
    re: /Потребление\s+MP\s+Магических\s+умений\s*([+-]\d+(?:[.,]\d+)?)\s*%/gi,
    stat: 'mpCostPct',
  },
  { re: /Расход\s+MP\s+Физ\.\s+умений\s*([+-]\d+(?:[.,]\d+)?)\s*%/gi, stat: 'mpCostPhysPct' },
  { re: /Расход\s+MP\s+всех\s+умений\s*([+-]\d+(?:[.,]\d+)?)\s*%/gi, stat: 'mpCostAllPct' },
  { re: /Время\s+применения\s+умений\s*([+-]\d+(?:[.,]\d+)?)\s*%/gi, stat: 'reusePct' },
  {
    re: /Шанс\s+прерывания\s+чтения\s+заклинания\s*-\s*(\d+(?:[.,]\d+)?)/gi,
    stat: 'interruptResist',
  },
  { re: /Блок\s+Магии\s*\+(\d+(?:[.,]\d+)?)/gi, stat: 'magicBlockFlat' },
  { re: /Отражение\s+Магии\s*\+(\d+(?:[.,]\d+)?)/gi, stat: 'reflectMagicFlat' },
  {
    re: /Сопротивление\s+магическому\s+урону\s*\+(\d+(?:[.,]\d+)?)/gi,
    stat: 'magicBlockFlat',
  },
  { re: /Шанс\s+блокировки\s+магии\s*\+(\d+(?:[.,]\d+)?)/gi, stat: 'magicBlockFlat' },
  {
    re: /Отражение\s+(?:любого\s+(?:полученного\s+)?)?урона\s*\+(\d+(?:[.,]\d+)?)\s*%/gi,
    stat: 'reflectPct',
  },
  { re: /Шанс\s+Блока\s+Щитом\s*\+(\d+(?:[.,]\d+)?)\s*%/gi, stat: 'shieldBlockPct' },
  { re: /Эффект\s+Ярости\s+Вампира\s*\+(\d+(?:[.,]\d+)?)\s*%/gi, stat: 'vampiricPct' },
  { re: /Лимит\s+веса\s*\+(\d+(?:[.,]\d+)?)\s*%?/gi, stat: 'weight' },
  { re: /Объем\s+легких\s*\+(\d+(?:[.,]\d+)?)/gi, stat: 'weight' },
  { re: /СИЛ(?:\s*\(STR\))?\s*([+-]\d+)/gi, stat: 'stat', valueGroup: 1, statName: 'STR' },
  { re: /ВЫН(?:\s*\(CON\))?\s*([+-]\d+)/gi, stat: 'stat', valueGroup: 1, statName: 'CON' },
  { re: /ЛВК(?:\s*\(DEX\))?\s*([+-]\d+)/gi, stat: 'stat', valueGroup: 1, statName: 'DEX' },
  { re: /ИНТ(?:\s*\(INT\))?\s*([+-]\d+)/gi, stat: 'stat', valueGroup: 1, statName: 'INT' },
  { re: /МДР(?:\s*\(WIT\))?\s*([+-]\d+)/gi, stat: 'stat', valueGroup: 1, statName: 'WIT' },
  { re: /ДУХ(?:\s*\(MEN\))?\s*([+-]\d+)/gi, stat: 'stat', valueGroup: 1, statName: 'MEN' },

  // Английские бонусы SA, редких вещей и оружия.
  { re: /P\.\s*Atk\.\s*with\s+Bow\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'pAtkBowPct' },
  { re: /P\.\s*Atk\.\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'pAtkPct' },
  { re: /M\.\s*Atk\.\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'mAtkPct' },
  { re: /P\.\s*Def\.\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'pDefPct' },
  { re: /P\.\s*Def\.\s*\+(\d+(?:\.\d+)?)\b(?!\s*%)/gi, stat: 'pDefFlat' },
  { re: /M\.\s*Def\.\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'mDefPct' },
  { re: /M\.\s*Def\.\s*\+(\d+(?:\.\d+)?)\b(?!\s*%)/gi, stat: 'mDefFlat' },
  { re: /Atk\.\s*Spd\.\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'atkSpdPct' },
  { re: /Cast(?:ing)?\.?\s*Spd\.\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'castSpdPct' },
  { re: /Max\s*HP\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'maxHpPct' },
  { re: /Max\s*HP\s*\+(\d+(?:\.\d+)?)\b(?!\s*%)/gi, stat: 'maxHpFlat' },
  { re: /Max\s*MP\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'maxMpPct' },
  { re: /Max\s*MP\s*\+(\d+(?:\.\d+)?)\b(?!\s*%)/gi, stat: 'maxMpFlat' },
  { re: /MP\s*Regeneration\s+(?:Bonus\s*)?\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'mpRegenPct' },
  { re: /MP\s*Regeneration\s*\+(\d+(?:\.\d+)?)\b(?!\s*%)/gi, stat: 'mpRegenFlat' },
  { re: /MP\s*Recovery\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'mpRegenPct' },
  { re: /MP\s*Recovery\s*\+(\d+(?:\.\d+)?)\b(?!\s*%)/gi, stat: 'mpRegenFlat' },
  { re: /HP\s*Regeneration\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'hpRegenPct' },
  {
    re: /Recovers?\s+as\s+HP\s+(\d+(?:\.\d+)?)\s*%\s*of\s+melee\s+damage\s+dealt/gi,
    stat: 'vampiricPct',
  },
  { re: /Healing\s*Power\s*\+(\d+(?:\.\d+)?)/gi, stat: 'healing' },
  {
    re: /Incoming\s+Heal(?:\s+and\s+HP\s+Restoration\s+Power)?(?:\s+Power)?\s*\+(\d+(?:\.\d+)?)\s*%/gi,
    stat: 'incomingHealing',
  },
  { re: /P\.\s*Crit\.\s*Rate\s*\+(\d+(?:\.\d+)?)/gi, stat: 'pCrit' },
  { re: /P\.\s*Crit\.\s*Damage\s*\+(\d+(?:\.\d+)?)\b(?!\s*%)/gi, stat: 'critDmgFlat' },
  { re: /P\.\s*Critical\s+Damage\s*(?:\+|by)\s*(\d+(?:\.\d+)?)\s*%/gi, stat: 'critDmgPct' },
  { re: /P\.\s*Critical\s+Damage\s*\+(\d+(?:\.\d+)?)\b(?!\s*%)/gi, stat: 'critDmgFlat' },
  { re: /M\.\s*Crit\.\s*Damage\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'mCritDmgPct' },
  { re: /(?<!M\.\s)Crit\.\s*Damage\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'critDmgPct' },
  { re: /Accuracy\s*\+(\d+(?:\.\d+)?)/gi, stat: 'accuracy' },
  { re: /Evasion\s*\+(\d+(?:\.\d+)?)/gi, stat: 'evasion' },
  { re: /Speed\s*\+(\d+(?:\.\d+)?)/gi, stat: 'speed' },
  {
    re: /Resistance\s+to\s+Turn\s+to\s+Stone(?:\s*\(Medusa\))?\s*\+(\d+(?:\.\d+)?)\s*%/gi,
    stat: 'resistPct',
  },
  {
    re: /Resistance\s+(?:to\s+)?[A-Za-z ]+?\s*\+(\d+(?:\.\d+)?)\s*%/gi,
    stat: 'resistPct',
  },
  {
    re: /(?:Sleep|Hold|Stun|Poison|Shock|Bleed|Paralyze|Mental|Mana Burn)(?:\s*\/\s*[A-Za-z ]+)*\s*Resistance\s*\+(\d+(?:\.\d+)?)\s*%/gi,
    stat: 'resistPct',
  },
  {
    re: /Increases\s+[A-Za-z/ ]+?\s+resistances?\s+by\s+(\d+(?:\.\d+)?)\s*%/gi,
    stat: 'resistPct',
  },
  {
    re: /resist(?:ance)?\s+to\s+all\s+6\s+elements\s+by\s+(\d+(?:\.\d+)?)/gi,
    stat: 'resistFlat',
  },
  {
    re: /Resistance\s+to\s+magic\s+damage\s*\+(\d+(?:\.\d+)?)/gi,
    stat: 'magicBlockFlat',
  },
  {
    re: /Magic\s+Block\s+Chance\s*\+(\d+(?:\.\d+)?)/gi,
    stat: 'magicBlockFlat',
  },
  {
    re: /Shield\s+Block\s+(?:Rate|Chance)\s*\+(\d+(?:\.\d+)?)\s*%/gi,
    stat: 'shieldBlockPct',
  },
  {
    re: /Reflect\s+(\d+(?:\.\d+)?)\s*%\s+(?:of\s+)?(?:melee\s+)?damage/gi,
    stat: 'reflectPct',
  },
  {
    re: /HP\s+Recovery\s+Rate\s*\+(\d+(?:\.\d+)?)\s*%/gi,
    stat: 'hpRegenPct',
  },
  {
    re: /Healing\s+Efficiency\s*\+(\d+(?:\.\d+)?)\s*%/gi,
    stat: 'incomingHealing',
  },
  {
    re: /Chance\s+to\s+interrupt\s+magic\s+casting\s*-\s*(\d+(?:\.\d+)?)/gi,
    stat: 'interruptResist',
  },
  {
    re: /(?:Poison|Hold|Bleed|Stun|Silence|Fear)(?:\s*\/\s*(?:Poison|Hold|Bleed|Stun|Silence|Fear))*\s+Chance\s*\+(\d+(?:\.\d+)?)\s*%/gi,
    stat: 'statusChance',
  },
  {
    re: /All\s+Skills\s+MP\s+Consumption\s*([+-]\d+(?:\.\d+)?)\s*%/gi,
    stat: 'mpCostAllPct',
  },
  {
    re: /Skill\s+MP\s+Consumption\s*([+-]\d+(?:\.\d+)?)\s*%/gi,
    stat: 'mpCostAllPct',
  },
  {
    re: /Consumption\s*MP\s*for\s*P\.\s*Skills\s*([+-]\d+(?:\.\d+)?)\s*%/gi,
    stat: 'mpCostPhysPct',
  },
  { re: /Bow\s+Reuse\s+Delay\s*([+-]\d+(?:\.\d+)?)\s*%/gi, stat: 'reusePct' },
  { re: /Attack\s+Range\s*\+(\d+(?:\.\d+)?)\b(?!\s*%)/gi, stat: 'rangeFlat' },
  { re: /Skills?\s+Range\s*\+(\d+(?:\.\d+)?)\s*%/gi, stat: 'skillRangePct' },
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
  { re: /Weight\s*Limit\s*\+(\d+(?:\.\d+)?)/gi, stat: 'weight' },
  { re: /(STR|DEX|CON|INT|WIT|MEN)\s*([+-]\d+)/gi, stat: 'stat', valueGroup: 2 },
]

function pointsFor(
  stat: EffectStat,
  value: number,
  archetype: Archetype,
  shieldActive: boolean,
): number {
  const physical = archetype.damage !== 'magic'
  const magic = archetype.damage !== 'physical'

  switch (stat) {
    case 'pAtkPct':
      return value * (physical ? 8 : 1)
    case 'mAtkPct':
      return value * (magic ? 8 : 1)
    case 'pDefPct':
      return value * 6
    case 'mDefPct':
      return value * 6
    case 'pDefFlat':
      return value * 0.4
    case 'mDefFlat':
      return value * 0.4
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
    case 'hpRegenPct':
      return value * 2
    case 'healing':
      return archetype.healer ? value : 0
    case 'incomingHealing':
      return value * 2
    case 'pCrit':
      return value * (physical ? 4 : 1)
    case 'critDmgPct':
      return value * (physical ? 4 : 2)
    case 'critDmgFlat':
      return value * (physical ? 1 : 0.5)
    case 'mCritPct':
      return value * (magic ? 4 : 1)
    case 'mCritDmgPct':
      return value * (magic ? 4 : 1)
    case 'accuracy':
    case 'evasion':
      return value
    case 'evasionPct':
      return value * 3
    case 'speed':
      return value * 2
    case 'resistPct':
      return value
    case 'resistFlat':
      return value * 6
    case 'reusePct':
      return -value * 2
    case 'castTimePct':
      return -value * (magic ? 4 : 1)
    case 'mpCostPct':
      return magic ? -value * 2 : 0
    case 'mpCostPhysPct':
      return -value * (physical ? 2 : 0.5)
    case 'mpCostAllPct':
      return -value * 2
    case 'shieldBlockPct':
      return shieldActive ? value * 2 : 0
    case 'reflectPct':
      return value * 3
    case 'magicBlockFlat':
    case 'reflectMagicFlat':
      return value * 2
    case 'interruptResist':
      return value * 2
    case 'pAtkBowPct':
      return value * (canUseBow(archetype) ? 8 : 1)
    case 'vampiricPct':
      return physical ? value * 4 : 0
    case 'pvpDmgPct':
    case 'pvpDefPct':
      // PvP-бонусы универсальны: 5% урона или защиты стоят столько же,
      // сколько заметный обычный процентный бонус.
      return value * 4
    case 'statusChance':
      // Шанс наложить контроль/яд/кровотечение с атаки — полезен всем.
      return value * 1.5
    case 'rangeFlat':
      // Дальность атаки нужна только тем, кто реально стреляет из лука.
      return canUseBow(archetype) ? value * 0.25 : 0
    case 'skillRangePct':
      return value * (canUseBow(archetype) || magic ? 2 : 1)
    case 'weight':
      return 0
    case 'stat':
      return 0
  }
}

function statPoints(stat: string, value: number, archetype: Archetype): number {
  const physical = archetype.damage !== 'magic'
  const magic = archetype.damage !== 'physical'
  const weight =
    stat === 'STR'
      ? physical
        ? 6
        : 1
      : stat === 'DEX'
        ? physical
          ? 6
          : 2
        : stat === 'CON'
          ? 4
          : stat === 'INT'
            ? magic
              ? 6
              : 1
            : stat === 'WIT'
              ? magic
                ? 6
                : 1
              : stat === 'MEN'
                ? magic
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

const toNumber = (value: string | undefined): number => Number(String(value ?? '').replace(',', '.'))

/** Переводит текстовый бонус в очки GS. Неизвестные эффекты дают 0. */
export function effectPoints(
  text: string,
  archetype: Archetype,
  shieldActive = false,
): number {
  if (!text) return 0

  const key = [
    archetype.damage,
    archetype.healer ? 1 : 0,
    shieldActive ? 1 : 0,
    archetype.weapons.join(','),
    archetype.anyWeapon ? 1 : 0,
    archetype.anyPhysicalWeapon ? 1 : 0,
    archetype.anyMagicWeapon ? 1 : 0,
    text,
  ].join('|')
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
        const stat = (pattern.statName ?? match[1])?.toUpperCase()
        const value = toNumber(pattern.statName ? match[pattern.valueGroup ?? 1] : match[2])
        if (stat && Number.isFinite(value)) total += statPoints(stat, value, archetype)
        continue
      }

      const value = toNumber(match[pattern.valueGroup ?? 1])
      if (Number.isFinite(value)) total += pointsFor(pattern.stat, value, archetype, shieldActive)
    }
  }
  // Шанс оглушить обычной атакой — не число, а отдельное свойство оружия.
  if (/Has a chance to stun an enemy during a regular attack/i.test(text)) total += 25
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
function rareEffectFor(
  item: MarketItem,
  armorKind: ArmorKind | undefined,
  archetype: Archetype,
  ctx: CatalogContext,
): MarketVariantEffect | null {
  const effects = ctx.rareEffects.get(item.id) ?? []
  if (!effects.length) return null
  if (effects.length === 1) return effects[0]

  // Если верх не надет или без типа, вариант шлема определяем по самому
  // предмету, а затем по родному типу брони класса.
  const kind = armorKind ?? armorKindOf(item) ?? archetype.armor
  const typed = effects.find((effect) => effect.armorType === kind)
  if (typed) return typed

  const suffix = kind === 'heavy' ? 'H.' : kind === 'light' ? 'L.' : 'M.'
  const match = effects.find((effect) => effect.name?.endsWith(suffix))
  return match ?? effects[0]
}

/**
 * Цена одного SA по грейду оружия.
 *
 * 240 — это цена SA на A-оружии: примерно столько же, сколько давал сильный
 * A-SA в прежней таблице (Focus +65, Critical Damage +240). Дальше бонус
 * масштабируется тем же GRADE_FACTOR, что и база: B — 180, C — 120, D — 72.
 * Для чужого класса бонус режет weaponFit, иначе маг получал бы полную цену
 * за меч, которым не пользуется.
 */
const SA_BONUS = 240

function saBonus(item: MarketItem, archetype: Archetype): number {
  const factor = GRADE_FACTOR[gradeKey(item)] ?? 0.1
  const fit = item.slot === 'r_hand' ? weaponFit(archetype, item) : 1
  return Math.round(SA_BONUS * factor * fit)
}

/** Дополнительный PvP-бонус в описании заточки парного оружия. */
function pvpBonusPoints(text: string, archetype: Archetype): number {
  let total = 0
  for (const match of text.matchAll(
    /(?:Damage\s+in\s+PvP|PvP\s+Damage)\s*\+(\d+(?:[.,]\d+)?)\s*%/gi,
  )) {
    total += pointsFor('pvpDmgPct', toNumber(match[1]), archetype, false)
  }
  return total
}

function effectParts(
  entry: SlotEntry,
  item: MarketItem,
  archetype: Archetype,
  armorKind: ArmorKind | undefined,
  shieldActive: boolean,
  ctx: CatalogContext,
  rareOverride: ReadonlySet<number> | null,
): GearScoreEffect[] {
  const parts: GearScoreEffect[] = []
  const add = (
    label: string,
    text: string | undefined,
    points = effectPoints(text ?? '', archetype, shieldActive),
  ) => {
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
      item.saEffects?.[0] ??
      null
    // Все SA одного грейда стоят одинаково: это альтернативы для билда,
    // а не разные по силе свойства оружия.
    if (sa) add(`SA ${sa.name ?? ''}`.trim(), undefined, saBonus(item, archetype))
  }

  // Редкий эффект. У boss-оружия и олимпиадных корон он встроен в саму
  // вещь и действует всегда; у обычной экипировки — только с флагом rare,
  // причём у шлемов выбирается вариант под тип надетого доспеха.
  const intrinsic = ctx.intrinsicRare.get(item.id)
  if (intrinsic?.length) {
    for (const rare of intrinsic) add(`редкий ${rare.name ?? ''}`.trim(), rare.description)
  } else if (entry.rare && !rareOverride?.has(item.id)) {
    const rare = rareEffectFor(item, armorKind, archetype, ctx)
    if (rare) add(`редкий ${rare.name ?? ''}`.trim(), rare.description)
  }
  if (item.epicBonuses?.length) add('эпический', item.epicBonuses.join(' '))

  /*
   * Бонус заточки парного оружия открывается на +4 и по цене равен одному
   * SA того же грейда. Это осознанный скачок — вещь получила новое
   * свойство, а не просто прибавку к статам. Грейд масштабирует и его:
   * B+4 не должен обгонять A-оружие с SA. Если в описании есть отдельный
   * PvP-бонус, он добавляется сверху — как общий SA у обычного оружия.
   */
  const mod = clamp(entry.mod ?? 0, 0, MAX_MOD)
  for (const bonus of item.enchantBonuses ?? []) {
    if (mod < bonus.mod) continue
    const points = saBonus(item, archetype) + pvpBonusPoints(bonus.description, archetype)
    add(`заточка +${bonus.mod}`, undefined, points)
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
 * даётся процент от базы, а за одновременную заточку — бонусы из таблиц 556.
 *
 * Обязательные части и щит разделены: щит не нужен для полного комплекта,
 * иначе двуручные классы никогда бы его не собрали. Его бонусы работают
 * только когда щит комплекта действительно надет.
 *
 * Бонус заточки берётся по самой слабой части: одна часть на +4, а
 * остальные на +6 — это бонус уровня +4. На +6 статы фиксируются, но HP
 * продолжает расти до +10, поэтому таблица хранит все восемь строк.
 */
const SET_COMPLETION_RATE = 0.08

function completeSetBonus(
  slots: Partial<Record<SlotKey, (SlotEntry | null)[]>>,
  archetype: Archetype,
  ctx: CatalogContext,
  base: number,
  shieldActive: boolean,
): SetScore {
  const empty: SetScore = {
    points: 0,
    effect: 0,
    rare: 0,
    completion: 0,
    enchant: 0,
    enchantLevel: null,
    name: null,
    rarePieceIds: null,
  }
  if (!ctx.sets.length || base <= 0) return empty

  // Заточка и редкость каждой вещи: у многослотовой копии берём максимум,
  // чтобы цельная броня не посчиталась дважды с разными уровнями.
  const mods = new Map<number, number>()
  const rareFlags = new Map<number, boolean>()
  for (const key of SLOT_KEYS) {
    for (const entry of slots[key] ?? []) {
      if (!entry) continue
      const mod = clamp(entry.mod ?? 0, 0, MAX_MOD)
      mods.set(entry.itemId, Math.max(mods.get(entry.itemId) ?? 0, mod))
      if (entry.rare) rareFlags.set(entry.itemId, true)
    }
  }

  let best = empty
  for (const set of ctx.sets) {
    // Щит входит в рынок как часть сета, но для полноты комплекта он
    // необязателен: без него сет всё равно считается полным.
    const requiredPieces = (set.basePieces?.length ? set.basePieces : (set.pieces ?? [])).filter(
      (id) => id !== set.shieldPiece,
    )
    if (!requiredPieces.length || !requiredPieces.every((id) => mods.has(id))) continue

    const setType = armorKindOf({ setTypes: set.types })
    const fit = setFit(setType, archetype)
    let effect = effectPoints((set.bonuses ?? []).join(' '), archetype, shieldActive) * fit
    // Бонусы щита комплекта работают, только когда щит реально считается:
    // при кинжале — лишь редкий, без щита — никогда.
    if (shieldActive && set.shieldPiece && set.shieldBonuses?.length && mods.has(set.shieldPiece)) {
      effect += effectPoints(set.shieldBonuses.join(' '), archetype, shieldActive) * fit
    }

    /*
     * Редкий комплект. `set.rareBonuses` — это суммарный бонус всех редких
     * частей («Суммарный бонус всех редких частей» из справочника), а не
     * добавка сверх них. Поэтому при полностью редком сете берём готовую
     * сумму из таблицы, а редкие эффекты его частей по отдельности не
     * считаем — иначе они бы удвоились. Если редкие только часть вещей,
     * каждая такая вещь даёт свой эффект сама.
     */
    let rare = 0
    let rarePieceIds: Set<number> | null = null
    if (set.rareBonuses?.length && requiredPieces.every((id) => rareFlags.get(id))) {
      const typeSuffix = setType === 'heavy' ? 'H.' : setType === 'light' ? 'L.' : setType ? 'M.' : null
      const armorGroup = typeSuffix
        ? set.rareBonuses.find((group) => group.label?.trim().endsWith(typeSuffix))
        : undefined
      if (armorGroup?.bonuses?.length) {
        const bonuses = [...armorGroup.bonuses]
        const ids = new Set<number>(requiredPieces)
        const shieldGroup = set.rareBonuses.find(
          (group) => group.label?.trim().toLowerCase() === 'щит',
        )
        const rareShield =
          shieldActive &&
          set.shieldPiece != null &&
          mods.has(set.shieldPiece) &&
          rareFlags.get(set.shieldPiece) === true
        if (rareShield && shieldGroup?.bonuses?.length) {
          bonuses.push(...shieldGroup.bonuses)
          ids.add(set.shieldPiece as number)
        }
        rare = effectPoints(bonuses.join(' '), archetype, shieldActive) * fit
        rarePieceIds = ids
      }
    }

    const completion = base * SET_COMPLETION_RATE * fit
    const minMod = Math.min(...requiredPieces.map((id) => mods.get(id) ?? 0))
    const level = clamp(Math.floor(minMod), 0, MAX_MOD)
    const row = level >= 3 ? set.setEnchant?.find((entry) => entry.mod === level) : undefined
    const enchant = row ? effectPoints(row.bonuses.join(' '), archetype, shieldActive) * fit : 0
    const points = effect + rare + completion + enchant

    if (points > best.points) {
      best = {
        points,
        effect,
        rare,
        completion,
        enchant,
        enchantLevel: row ? level : null,
        name: set.name,
        rarePieceIds,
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
  const armorKind = armorKindOf(chest)
  const twoHanded = Boolean(weapon?.twoHanded || weapon?.dual)
  const shieldEntry = twoHanded ? null : firstEntry(slots.lhand)
  const shield = itemOf(shieldEntry, ctx)

  /*
   * Щит зависит от оружия, а не от класса:
   *   - двуручное и парное занимают обе руки — щита нет;
   *   - обычное одноручное требует щит, иначе слот остаётся нулевым;
   *   - с кинжалом щит необязателен, но считается только редкий.
   */
  const shieldPolicy = shieldPolicyFor(weapon)
  const isShield = Boolean(shield && shield.slot === 'l_hand')
  const shieldSlotCounts =
    shieldPolicy === 'required' || (shieldPolicy === 'optional-rare' && Boolean(shieldEntry?.rare))
  const shieldActive = shieldSlotCounts && isShield

  const archetype = archetypeFor(input.cls, {
    weapon,
    armor: chest,
  })

  const contributions: Contribution[] = []
  let numerator = 0
  let denominator = 0

  const add = (
    key: string,
    label: string,
    weight: number,
    item: MarketItem | null,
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

  // Щит. При обязательном щите вес остаётся даже без вещи: так видно,
  // что комплект неполный. Необязательный щит с кинжалом весит только
  // в редком варианте, иначе не влияет на GS вообще.
  if (shieldSlotCounts) {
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
  const set = completeSetBonus(slots, archetype, ctx, base, shieldActive)

  const effects: GearScoreEffect[] = []
  for (const key of SLOT_KEYS) {
    // Нераркий щит с кинжалом и щит при двуручном оружии не дают эффектов:
    // иначе GS менялся бы от вещи, которая в расчёт не входит.
    if (key === 'lhand' && !shieldActive) continue
    for (const entry of slots[key] ?? []) {
      // Копия многослотового предмета помечена spans и не даёт эффектов
      // второй раз. Две одинаковые серьги — наоборот, две настоящие вещи:
      // их эффект складывается дважды.
      if (!entry || entry.spans) continue
      const item = ctx.itemsById.get(entry.itemId)
      if (!item) continue
      for (const part of effectParts(
        entry,
        item,
        archetype,
        armorKind,
        shieldActive,
        ctx,
        set.rarePieceIds,
      )) {
        effects.push({ label: `${item.name}: ${part.label}`, points: part.points })
      }
    }
  }

  const baseRounded = Math.round(base)
  const setEffect = Math.round(set.effect)
  const setRare = Math.round(set.rare)
  const setCompletion = Math.round(set.completion)
  const setEnchant = Math.round(set.enchant)
  const setBonus = setEffect + setRare + setCompletion + setEnchant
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
    setRareBonus: setRare,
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
    setRareBonus: 0,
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
    if (score.setRareBonus) details.push(`редкие +${score.setRareBonus}`)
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
