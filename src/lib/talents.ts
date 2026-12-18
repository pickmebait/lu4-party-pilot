/**
 * Справочник талантов Masterwork и расчёт очков.
 *
 * Данные выкачаны со страницы вики «Система Талантов»: универсальные
 * (базовые и мастерские) таланты доступны всем профессиям, таланты архетипа —
 * только профессиям своего архетипа. Уровни и описания лежат в talents.json
 * как есть, английским текстом: это подписи эффектов из игры.
 */
import type { TalentPreset } from '@/types'
import talents from './talents.json'

export const TALENT_KINDS = ['basic', 'master', 'arch', 'archmaster'] as const
export type TalentKind = (typeof TALENT_KINDS)[number]

export const ARCHETYPES = [
  'Warrior',
  'Archer',
  'Rogue',
  'Wizard',
  'Enchanter',
  'Healer',
  'Knight',
  'Bard',
  'Summoner',
] as const
export type Archetype = (typeof ARCHETYPES)[number]

export const ARCHETYPE_LABELS: Record<Archetype, string> = {
  Warrior: 'Воин',
  Archer: 'Лучник',
  Rogue: 'Разбойник',
  Wizard: 'Маг',
  Enchanter: 'Чародей',
  Healer: 'Целитель',
  Knight: 'Рыцарь',
  Bard: 'Бард',
  Summoner: 'Призыватель',
}

export const TALENT_KIND_LABELS: Record<TalentKind, string> = {
  basic: 'Базовые таланты',
  master: 'Мастерские таланты',
  arch: 'Таланты архетипа',
  archmaster: 'Мастерские таланты архетипа',
}

/** Короткие подписи для строки очков в окне талантов. */
export const TALENT_KIND_SHORT: Record<TalentKind, string> = {
  basic: 'Базовые',
  master: 'Мастерские',
  arch: 'Архетип',
  archmaster: 'Мастерские архетипа',
}

/**
 * Уровни класса, за которые начисляется очко талантов этого вида.
 *
 * Начисление идёт в каждом из четырёх слотов классов (основа и три саба):
 * 4 базовых уровня × 4 = 16, 1 мастерский × 4 = 4, 2 архетипичных × 4 = 8,
 * 1 мастерский архетипичный × 4 = 4. Всего на персонажа до 32 очков.
 */
export const TALENT_POINT_LEVELS: Record<TalentKind, readonly number[]> = {
  basic: [40, 45, 50, 60],
  master: [70],
  arch: [55, 65],
  archmaster: [75],
}

export interface TalentDef {
  id: number
  name: string
  kind: TalentKind
  /** Только у талантов архетипа: к какому архетипу относится. */
  archetype?: Archetype
  icon: string
  /** Описание каждого уровня; длина массива — максимальный уровень. */
  levels: string[]
}

export const TALENTS = talents as TalentDef[]
export const TALENT_BY_ID = new Map(TALENTS.map((talent) => [talent.id, talent]))

/** Ключ профессии без регистра и разделителей: «Plains Walker» → plainswalker. */
export function classKey(cls: string): string {
  return cls.toLowerCase().replace(/[^a-z0-9]/g, '')
}

const АРХЕТИП_ПО_КЛАССУ: Record<string, Archetype> = {
  gladiator: 'Warrior',
  warlord: 'Warrior',
  destroyer: 'Warrior',
  tyrant: 'Warrior',
  warsmith: 'Warrior',
  hawkeye: 'Archer',
  silverranger: 'Archer',
  phantomranger: 'Archer',
  treasurehunter: 'Rogue',
  plainswalker: 'Rogue',
  abysswalker: 'Rogue',
  bountyhunter: 'Rogue',
  sorcerer: 'Wizard',
  necromancer: 'Wizard',
  spellsinger: 'Wizard',
  spellhowler: 'Wizard',
  terramancer: 'Wizard',
  prophet: 'Enchanter',
  warcryer: 'Enchanter',
  overlord: 'Enchanter',
  bishop: 'Healer',
  elvenelder: 'Healer',
  shillienelder: 'Healer',
  paladin: 'Knight',
  darkavenger: 'Knight',
  templeknight: 'Knight',
  shillienknight: 'Knight',
  bladedancer: 'Bard',
  swordsinger: 'Bard',
  warlock: 'Summoner',
  elementalsummoner: 'Summoner',
  phantomsummoner: 'Summoner',
}

export function archetypeOfClass(cls: string): Archetype | null {
  return АРХЕТИП_ПО_КЛАССУ[classKey(cls)] ?? null
}

const КЭШ_КЛАССА = new Map<string, TalentDef[]>()

/** Доступные профессии таланты: универсальные плюс таланты её архетипа. */
export function talentsForClass(cls: string): TalentDef[] {
  const key = cls.trim().toLowerCase()
  const cached = КЭШ_КЛАССА.get(key)
  if (cached) return cached
  const archetype = archetypeOfClass(cls)
  const list = TALENTS.filter(
    (talent) => talent.kind === 'basic' || talent.kind === 'master' || talent.archetype === archetype,
  )
  КЭШ_КЛАССА.set(key, list)
  return list
}

/** Доступные таланты по разделам — в порядке разделов окна. */
export function talentsByKind(cls: string): Record<TalentKind, TalentDef[]> {
  const out: Record<TalentKind, TalentDef[]> = {
    basic: [],
    master: [],
    arch: [],
    archmaster: [],
  }
  for (const talent of talentsForClass(cls)) out[talent.kind].push(talent)
  return out
}

export type TalentPoints = Record<TalentKind, number>

export function emptyTalentPoints(): TalentPoints {
  return { basic: 0, master: 0, arch: 0, archmaster: 0 }
}

/** Сколько очков каждого вида приносит одна ветка (класс) данного уровня. */
export function branchTalentPoints(level: number): TalentPoints {
  const out = emptyTalentPoints()
  const lvl = Math.max(0, Math.trunc(Number(level) || 0))
  for (const kind of TALENT_KINDS) {
    out[kind] = TALENT_POINT_LEVELS[kind].filter((threshold) => lvl >= threshold).length
  }
  return out
}

/**
 * Общий запас очков талантов персонажа.
 *
 * Складывается из основы и всех сабов: очки копятся на персонаже, поэтому
 * потраченные в пресете одной ветки не уменьшают запас для другой ветки или
 * другого пресета.
 */
export function characterTalentPoints(char: {
  level: number
  subs: readonly { level: number }[]
}): TalentPoints {
  const out = branchTalentPoints(char.level)
  for (const sub of char.subs) {
    const subPoints = branchTalentPoints(sub.level)
    for (const kind of TALENT_KINDS) out[kind] += subPoints[kind]
  }
  return out
}

/** Уровень таланта в пресете, приведённый к его максимуму. */
export function talentLevelIn(preset: TalentPreset | null | undefined, talentId: number): number {
  const talent = TALENT_BY_ID.get(talentId)
  if (!talent || !preset) return 0
  const raw = Number(preset.talents?.[String(talentId)] ?? 0)
  if (!Number.isFinite(raw)) return 0
  return Math.min(talent.levels.length, Math.max(0, Math.trunc(raw)))
}

/**
 * Сколько очков каждого вида уже занято в пресете.
 *
 * Считаются только таланты, доступные текущей профессии ветки: если
 * профессию поменяли, чужие таланты из старого пресета не съедают запас.
 */
export function presetSpentPoints(preset: TalentPreset | null | undefined, cls: string): TalentPoints {
  const out = emptyTalentPoints()
  if (!preset?.talents) return out
  const available = new Map(talentsForClass(cls).map((talent) => [talent.id, talent]))
  for (const [key, value] of Object.entries(preset.talents)) {
    const talent = available.get(Number(key))
    if (!talent) continue
    const raw = Number(value)
    if (!Number.isFinite(raw)) continue
    const level = Math.min(talent.levels.length, Math.max(0, Math.trunc(raw)))
    if (level > 0) out[talent.kind] += level
  }
  return out
}

export function spentTotal(points: TalentPoints): number {
  return TALENT_KINDS.reduce((sum, kind) => sum + points[kind], 0)
}

/** Остаток очков вида: бюджет минус потраченное, не меньше нуля. */
export function freePoints(budget: TalentPoints, spent: TalentPoints): TalentPoints {
  const out = emptyTalentPoints()
  for (const kind of TALENT_KINDS) out[kind] = Math.max(0, budget[kind] - spent[kind])
  return out
}
