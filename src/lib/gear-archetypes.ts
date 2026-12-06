/**
 * Архетип класса для gear score.
 *
 * GS оценивает не «силу персонажа вообще», а насколько надетый комплект
 * подходит этому классу. Поэтому одних статов мало: магу бесполезен A-меч,
 * а танку — мантия, даже если грейд и заточка у них выше.
 *
 * Таблица намеренно короткая и ручная. Это не игровая энциклопедия, а
 * правило для оценки: тип урона, тип брони, щит и штатные классы оружия.
 * Для незнакомой профессии ниже есть эвристика по надетым вещам.
 */

export type DamageType = 'physical' | 'magic'
export type ArmorKind = 'heavy' | 'light' | 'magic'

export interface Archetype {
  /** Какой урон считаем основным. */
  damage: DamageType
  /** Какой тип брони для класса родной. */
  armor: ArmorKind
  /** Может ли класс носить щит. */
  shield: boolean
  /** Штатные классы оружия из каталога. Пусто — подходит любое своего типа. */
  weapons: readonly string[]
  /** Лечит других: бонусы Healing Power считаются полностью. */
  healer?: boolean
}

const MELEE = ['Мечи', 'Двуручные мечи', 'Топоры', 'Двуручные топоры', 'Копья'] as const
const DUAL = ['Парные мечи', 'Парные топоры'] as const
const DAGGER = ['Кинжалы', 'Парные кинжалы'] as const
const BOW = ['Луки'] as const
const STAFF = ['Посохи', 'Двуручные посохи', 'Магические мечи'] as const
const FIST = ['Кастеты'] as const
const BLUNT = ['Топоры', 'Двуручные топоры'] as const

export const ARCHETYPES: Record<string, Archetype> = {
  'Abyss Walker': { damage: 'physical', armor: 'light', shield: false, weapons: DAGGER },
  'Bounty Hunter': { damage: 'physical', armor: 'light', shield: false, weapons: [...DAGGER, ...BLUNT] },
  Bishop: { damage: 'magic', armor: 'magic', shield: false, weapons: STAFF, healer: true },
  Bladedancer: { damage: 'physical', armor: 'light', shield: false, weapons: DUAL },
  'Dark Avenger': { damage: 'physical', armor: 'heavy', shield: true, weapons: MELEE },
  Destroyer: {
    damage: 'physical',
    armor: 'heavy',
    shield: false,
    weapons: ['Двуручные мечи', 'Двуручные топоры', 'Топоры'],
  },
  'Elven Elder': { damage: 'magic', armor: 'magic', shield: false, weapons: STAFF, healer: true },
  'Elemental Summoner': { damage: 'magic', armor: 'magic', shield: false, weapons: STAFF },
  Gladiator: { damage: 'physical', armor: 'heavy', shield: true, weapons: [...MELEE, ...DUAL] },
  Hawkeye: { damage: 'physical', armor: 'light', shield: false, weapons: BOW },
  Necromancer: { damage: 'magic', armor: 'magic', shield: false, weapons: STAFF },
  Overlord: { damage: 'magic', armor: 'magic', shield: false, weapons: STAFF },
  Paladin: { damage: 'physical', armor: 'heavy', shield: true, weapons: MELEE },
  'Phantom Ranger': { damage: 'physical', armor: 'light', shield: false, weapons: BOW },
  'Phantom Summoner': { damage: 'magic', armor: 'magic', shield: false, weapons: STAFF },
  Plainswalker: { damage: 'physical', armor: 'light', shield: false, weapons: DAGGER },
  Prophet: { damage: 'magic', armor: 'magic', shield: false, weapons: STAFF, healer: true },
  'Shillien Elder': { damage: 'magic', armor: 'magic', shield: false, weapons: STAFF, healer: true },
  'Shillien Knight': { damage: 'physical', armor: 'heavy', shield: true, weapons: MELEE },
  'Silver Ranger': { damage: 'physical', armor: 'light', shield: false, weapons: BOW },
  Sorcerer: { damage: 'magic', armor: 'magic', shield: false, weapons: STAFF },
  Spellhowler: { damage: 'magic', armor: 'magic', shield: false, weapons: STAFF },
  Spellsinger: { damage: 'magic', armor: 'magic', shield: false, weapons: STAFF },
  Swordsinger: { damage: 'physical', armor: 'light', shield: false, weapons: DUAL },
  'Temple Knight': { damage: 'physical', armor: 'heavy', shield: true, weapons: MELEE },
  'Treasure Hunter': { damage: 'physical', armor: 'light', shield: false, weapons: DAGGER },
  Tyrant: { damage: 'physical', armor: 'light', shield: false, weapons: FIST },
  Warcryer: { damage: 'magic', armor: 'magic', shield: false, weapons: [...STAFF, ...BLUNT] },
  Warlock: { damage: 'magic', armor: 'magic', shield: false, weapons: STAFF },
  Warlord: {
    damage: 'physical',
    armor: 'heavy',
    shield: false,
    weapons: ['Копья', 'Двуручные мечи', 'Двуручные топоры'],
  },
  Warsmith: { damage: 'physical', armor: 'heavy', shield: true, weapons: [...BLUNT, ...MELEE] },
}

/**
 * Архетип для класса.
 *
 * Если профессия не входит в таблицу (в базе бывают старые и нестандартные
 * значения), не угадываем её по названию, а смотрим на надетые вещи:
 * оружие задаёт тип урона, верх — тип брони, щит — наличие левой руки.
 */
export function archetypeFor(
  cls: string,
  equipped: {
    weapon?: { atkPhys?: number; atkMag?: number; twoHanded?: boolean; dual?: boolean } | null
    armor?: { armorType?: ArmorKind; setType?: ArmorKind } | null
    shield?: boolean
  } = {},
): Archetype {
  const known = ARCHETYPES[cls?.trim()]
  if (known) return known

  const weapon = equipped.weapon
  const magic = Boolean(weapon && (weapon.atkMag ?? 0) > (weapon.atkPhys ?? 0) * 1.1)
  const armor = equipped.armor?.armorType ?? equipped.armor?.setType ?? (magic ? 'magic' : 'light')

  return {
    damage: magic ? 'magic' : 'physical',
    armor,
    shield: equipped.shield ?? false,
    weapons: [],
  }
}

/** Подходит ли класс оружия архетипу: 1 — штатное, 0.3 — своё, но не штатное. */
export function weaponFit(
  archetype: Archetype,
  weapon: { weaponClass?: string; atkPhys?: number; atkMag?: number },
): number {
  const weaponClass = weapon.weaponClass
  if (weaponClass && archetype.weapons.includes(weaponClass)) return 1

  const magic = (weapon.atkMag ?? 0) > (weapon.atkPhys ?? 0) * 1.1
  const physical = (weapon.atkPhys ?? 0) > (weapon.atkMag ?? 0) * 1.1
  const own = archetype.damage === 'magic' ? magic : physical
  if (!weaponClass) return own ? 1 : 0.1
  return own ? 0.3 : 0.1
}

/**
 * Насколько броня подходит архетипу.
 *
 * Чужой тип не обнуляется: тяжёлая броня всё равно даёт защиту, но магу она
 * не заменяет мантию. Нейтральные сочетания (лёгкая у воина) считаются
 * почти полными.
 */
const ARMOR_FIT: Record<ArmorKind, Record<ArmorKind, number>> = {
  heavy: { heavy: 1, light: 0.8, magic: 0.5 },
  light: { heavy: 0.8, light: 1, magic: 0.7 },
  magic: { heavy: 0.5, light: 0.7, magic: 1 },
}

export function armorFit(archetype: Archetype, armor: { armorType?: ArmorKind; setType?: ArmorKind }): number {
  const kind = armor.armorType ?? armor.setType
  // Шлемы и часть старых вещей не размечены по типу брони: их носят все
  // варианты комплекта, поэтому считаем нейтральными, а не «чужими».
  if (!kind) return 1
  return ARMOR_FIT[archetype.armor][kind]
}
