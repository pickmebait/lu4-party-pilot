/**
 * Архетип класса для gear score.
 *
 * GS оценивает не «силу персонажа вообще», а насколько надетый комплект
 * подходит этому классу. Поэтому одних статов мало: магу бесполезен A-меч,
 * а танку — мантия, даже если грейд и заточка у них выше.
 *
 * Таблица намеренно короткая и ручная. Это не игровая энциклопедия, а
 * правило для оценки: тип урона, допустимые типы брони и штатные классы
 * оружия. Для незнакомой профессии ниже есть эвристика по надетым вещам.
 */

export type DamageType = 'physical' | 'magic' | 'both'
export type ArmorKind = 'heavy' | 'light' | 'magic'

export interface Archetype {
  /** Какой урон считаем основным. `both` — физ. и маг. одинаково. */
  damage: DamageType
  /** Основной тип брони: по нему считается штраф за чужой тип. */
  armor: ArmorKind
  /** Типы брони, которые класс носит как родные: полный вес. */
  armorKinds?: readonly ArmorKind[]
  /** Штатные классы оружия из каталога. Пусто — подходит любое своего типа. */
  weapons: readonly string[]
  /** Любое оружие родное: гибридные классы. */
  anyWeapon?: boolean
  /** Любое физическое оружие родное: барды. */
  anyPhysicalWeapon?: boolean
  /** Любое магическое оружие родное: маги и хилеры. */
  anyMagicWeapon?: boolean
  /** Лечит других: бонусы Healing Power считаются полностью. */
  healer?: boolean
}

const MELEE = ['Мечи', 'Двуручные мечи', 'Топоры', 'Двуручные топоры', 'Копья'] as const
const DUAL = ['Парные мечи', 'Парные топоры'] as const
const DAGGER = ['Кинжалы', 'Парные кинжалы'] as const
const BOW = ['Луки'] as const
const FIST = ['Кастеты'] as const
const BLUNT = ['Топоры', 'Двуручные топоры'] as const

/** Физические классы оружия: для бардов они все штатные. */
const PHYSICAL_WEAPONS = new Set<string>([
  ...MELEE,
  ...DUAL,
  ...DAGGER,
  ...BOW,
  ...FIST,
])

/** Кинжалы: с ними щит необязателен и влияет только в редком варианте. */
const DAGGER_CLASSES = new Set<string>([...DAGGER, 'Магические кинжалы'])

/** Магические классы оружия: для магов и хилеров они все штатные. */
const MAGIC_WEAPONS = new Set<string>([
  'Посохи',
  'Двуручные посохи',
  'Магические мечи',
  'Магические кинжалы',
  'Другое',
])

export const ARCHETYPES: Record<string, Archetype> = {
  'Abyss Walker': { damage: 'physical', armor: 'light', weapons: DAGGER },
  'Bounty Hunter': {
    damage: 'physical',
    armor: 'light',
    armorKinds: ['heavy', 'light'],
    weapons: [...DAGGER, ...BLUNT],
  },
  Bishop: {
    damage: 'magic',
    armor: 'magic',
    armorKinds: ['magic', 'light'],
    weapons: [],
    anyMagicWeapon: true,
    healer: true,
  },
  Bladedancer: {
    damage: 'physical',
    armor: 'light',
    armorKinds: ['heavy', 'light'],
    weapons: [],
    anyPhysicalWeapon: true,
  },
  'Dark Avenger': { damage: 'physical', armor: 'heavy', weapons: MELEE },
  Destroyer: {
    damage: 'physical',
    armor: 'heavy',
    armorKinds: ['heavy', 'light'],
    weapons: ['Двуручные мечи', 'Двуручные топоры', 'Топоры'],
  },
  'Elven Elder': {
    damage: 'magic',
    armor: 'magic',
    armorKinds: ['magic', 'light'],
    weapons: [],
    anyMagicWeapon: true,
    healer: true,
  },
  'Elemental Summoner': {
    damage: 'both',
    armor: 'magic',
    armorKinds: ['heavy', 'light', 'magic'],
    weapons: [],
    anyWeapon: true,
  },
  Gladiator: {
    damage: 'physical',
    armor: 'heavy',
    armorKinds: ['heavy', 'light'],
    weapons: DUAL,
  },
  Hawkeye: { damage: 'physical', armor: 'light', weapons: BOW },
  Necromancer: { damage: 'magic', armor: 'magic', weapons: [], anyMagicWeapon: true },
  Overlord: {
    damage: 'both',
    armor: 'magic',
    armorKinds: ['heavy', 'light', 'magic'],
    weapons: [],
    anyWeapon: true,
  },
  Paladin: { damage: 'physical', armor: 'heavy', weapons: MELEE },
  'Phantom Ranger': { damage: 'physical', armor: 'light', weapons: BOW },
  'Phantom Summoner': {
    damage: 'both',
    armor: 'magic',
    armorKinds: ['heavy', 'light', 'magic'],
    weapons: [],
    anyWeapon: true,
  },
  Plainswalker: { damage: 'physical', armor: 'light', weapons: DAGGER },
  Prophet: {
    damage: 'magic',
    armor: 'magic',
    armorKinds: ['magic', 'light'],
    weapons: [],
    anyMagicWeapon: true,
    healer: true,
  },
  'Shillien Elder': {
    damage: 'magic',
    armor: 'magic',
    armorKinds: ['magic', 'light'],
    weapons: [],
    anyMagicWeapon: true,
    healer: true,
  },
  'Shillien Knight': { damage: 'physical', armor: 'heavy', weapons: MELEE },
  'Silver Ranger': { damage: 'physical', armor: 'light', weapons: BOW },
  Sorcerer: { damage: 'magic', armor: 'magic', weapons: [], anyMagicWeapon: true },
  Spellhowler: { damage: 'magic', armor: 'magic', weapons: [], anyMagicWeapon: true },
  Spellsinger: { damage: 'magic', armor: 'magic', weapons: [], anyMagicWeapon: true },
  Swordsinger: {
    damage: 'physical',
    armor: 'light',
    armorKinds: ['heavy', 'light'],
    weapons: [],
    anyPhysicalWeapon: true,
  },
  'Temple Knight': { damage: 'physical', armor: 'heavy', weapons: MELEE },
  'Treasure Hunter': { damage: 'physical', armor: 'light', weapons: DAGGER },
  Tyrant: {
    damage: 'physical',
    armor: 'light',
    armorKinds: ['heavy', 'light'],
    weapons: FIST,
  },
  Warcryer: {
    damage: 'both',
    armor: 'magic',
    armorKinds: ['heavy', 'light', 'magic'],
    weapons: [],
    anyWeapon: true,
  },
  Warlock: {
    damage: 'both',
    armor: 'magic',
    armorKinds: ['heavy', 'light', 'magic'],
    weapons: [],
    anyWeapon: true,
  },
  Warlord: {
    damage: 'physical',
    armor: 'heavy',
    armorKinds: ['heavy', 'light'],
    weapons: ['Копья'],
  },
  Warsmith: {
    damage: 'physical',
    armor: 'heavy',
    armorKinds: ['heavy', 'light'],
    weapons: [...BLUNT, ...MELEE],
  },
}

/**
 * Архетип для класса.
 *
 * Если профессия не входит в таблицу (в базе бывают старые и нестандартные
 * значения), не угадываем её по названию, а смотрим на надетые вещи:
 * оружие задаёт тип урона, верх — тип брони.
 */
/**
 * Тип брони записи рынка: явный `armorType`, а если его нет — единственный
 * тип комплекта. У старых вещей без разметки тип неизвестен.
 */
export function armorKindOf(armor: {
  armorType?: string | null
  setTypes?: readonly string[] | null
} | null | undefined): ArmorKind | undefined {
  const visible = armor?.armorType
  if (visible === 'heavy' || visible === 'light' || visible === 'magic') return visible
  const types = armor?.setTypes
  if (types?.length === 1) {
    const only = types[0]
    if (only === 'heavy' || only === 'light' || only === 'magic') return only
  }
  return undefined
}

export function archetypeFor(
  cls: string,
  equipped: {
    weapon?: {
      atkPhys?: number | null
      atkMag?: number | null
      twoHanded?: boolean | null
      dual?: boolean | null
    } | null
    armor?: { armorType?: string | null; setTypes?: readonly string[] | null } | null
  } = {},
): Archetype {
  const known = ARCHETYPES[cls?.trim()]
  if (known) return known

  const weapon = equipped.weapon
  const magic = Boolean(weapon && (weapon.atkMag ?? 0) > (weapon.atkPhys ?? 0) * 1.1)
  const armor = armorKindOf(equipped.armor) ?? (magic ? 'magic' : 'light')

  return {
    damage: magic ? 'magic' : 'physical',
    armor,
    armorKinds: [armor],
    weapons: [],
  }
}

/** Подходит ли класс оружия архетипу: 1 — штатное, 0.3 — своё, но не штатное. */
export function weaponFit(
  archetype: Archetype,
  weapon: {
    weaponClass?: string | null
    atkPhys?: number | null
    atkMag?: number | null
  },
): number {
  const weaponClass = weapon.weaponClass
  if (archetype.anyWeapon) return 1
  if (weaponClass && archetype.weapons.includes(weaponClass)) return 1
  if (archetype.anyPhysicalWeapon && weaponClass && PHYSICAL_WEAPONS.has(weaponClass)) return 1
  if (archetype.anyMagicWeapon && weaponClass && MAGIC_WEAPONS.has(weaponClass)) return 1

  const magic = (weapon.atkMag ?? 0) > (weapon.atkPhys ?? 0) * 1.1
  const physical = (weapon.atkPhys ?? 0) > (weapon.atkMag ?? 0) * 1.1
  const own = archetype.damage === 'magic' ? magic : archetype.damage === 'physical' ? physical : magic || physical

  if (!weaponClass) {
    if (archetype.anyPhysicalWeapon) return physical ? 1 : 0.1
    return own ? 1 : 0.1
  }
  return own ? 0.3 : 0.1
}

/** Может ли архетип пользоваться луком: от этого зависит вес P. Atk. Bow. */
export function canUseBow(archetype: Archetype): boolean {
  return Boolean(archetype.anyWeapon || archetype.anyPhysicalWeapon) || archetype.weapons.includes('Луки')
}

/**
 * Насколько броня подходит архетипу.
 *
 * Родные типы из `armorKinds` дают полный вес. Для остальных работает
 * старая матрица от основного типа: тяжёлая броня всё равно даёт защиту,
 * но магу она не заменяет мантию.
 */
const ARMOR_FIT: Record<ArmorKind, Record<ArmorKind, number>> = {
  heavy: { heavy: 1, light: 0.8, magic: 0.5 },
  light: { heavy: 0.8, light: 1, magic: 0.7 },
  magic: { heavy: 0.5, light: 0.7, magic: 1 },
}

export function armorFit(
  archetype: Archetype,
  armor: { armorType?: string | null; setTypes?: readonly string[] | null },
): number {
  const kind = armorKindOf(armor)
  // Шлемы и часть старых вещей не размечены по типу брони: их носят все
  // варианты комплекта, поэтому считаем нейтральными, а не «чужими».
  if (!kind) return 1
  const native = archetype.armorKinds?.length ? archetype.armorKinds : [archetype.armor]
  if (native.includes(kind)) return 1
  return ARMOR_FIT[archetype.armor][kind]
}

/**
 * Нужен ли щит и считается ли он.
 *
 * Одноручное оружие, кроме кинжала, требует щит: без него слот остаётся
 * нулевым и GS падает. С кинжалом щит необязателен, а в расчёт попадает
 * только редкий вариант. Двуручное и парное оружие занимают обе руки.
 */
export type ShieldPolicy = 'required' | 'optional-rare' | 'none'

export function shieldPolicyFor(
  weapon:
    | { weaponClass?: string | null; dual?: boolean | null; twoHanded?: boolean | null }
    | null
    | undefined,
): ShieldPolicy {
  if (!weapon || weapon.dual || weapon.twoHanded) return 'none'
  return weapon.weaponClass && DAGGER_CLASSES.has(weapon.weaponClass)
    ? 'optional-rare'
    : 'required'
}
