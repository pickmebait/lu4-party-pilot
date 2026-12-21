/**
 * Строки-варианты рынка для персонажей.
 *
 * Рынок (`public/market.json`) — единый источник: базовая экипировка, SA,
 * редкие версии и заточка +4 лежат в нём отдельными записями. Пикеру нужны
 * строки выбора, а хранимой моделью остаётся базовая вещь: itemId + sa + rare
 * + mod. Модуль чистый и ничего не меняет во входных данных.
 */
import type { MarketVariant, MarketVariantEffect } from '@/types'
import type { MarketData, MarketItem, MarketSet } from './market'
import { displayName } from './market-text.ts'

type Effect = { name?: string; description?: string }

const ARMOR_TYPE_ORDER = ['heavy', 'light', 'magic'] as const
type ArmorKind = (typeof ARMOR_TYPE_ORDER)[number]

function isArmorKind(value: unknown): value is ArmorKind {
  return typeof value === 'string' && (ARMOR_TYPE_ORDER as readonly string[]).includes(value)
}

/** Базовая экипировка, которую рынок отдаёт каталогу персонажей. */
export function isBaseEquipment(item: MarketItem): boolean {
  return item.top === 'equipment' && item.kind === 'base' && item.catalog === true
}

/** Броневые комплекты: бижутерия (jewelry-*) в персонажах не участвует. */
export function isArmorSet(set: MarketSet): boolean {
  return (
    typeof set?.id === 'string' &&
    set.id.startsWith('set-') &&
    Array.isArray(set.types) &&
    set.types.length === 1 &&
    isArmorKind(set.types[0])
  )
}

/** Оставляет в эффекте только непустые известные поля. */
function cleanEffect(raw: unknown): Effect | null {
  if (!raw || typeof raw !== 'object') return null
  const e = raw as { name?: unknown; description?: unknown }
  const out: Effect = {}
  if (typeof e.name === 'string' && e.name) out.name = e.name
  if (typeof e.description === 'string' && e.description) out.description = e.description
  return Object.keys(out).length ? out : null
}

/** Список эффектов; пустой список превращается в undefined. */
function cleanEffects(raw: unknown): Effect[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out = raw.map(cleanEffect).filter((e): e is Effect => e !== null)
  return out.length ? out : undefined
}

/** Нормализация текста для сопоставления SA-ребёнка с saEffects базы. */
function normalizeEffectText(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[.,;:!?()[\]{}'"«»]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Доля общих слов в двух описаниях — запасной путь для опечаток рынка. */
function descriptionSimilarity(a: unknown, b: unknown): number {
  const first = new Set(
    normalizeEffectText(a)
      .split(' ')
      .filter((w) => w.length >= 2),
  )
  const second = new Set(
    normalizeEffectText(b)
      .split(' ')
      .filter((w) => w.length >= 2),
  )
  if (!first.size || !second.size) return 0
  let common = 0
  for (const word of first) if (second.has(word)) common++
  return common / (first.size + second.size - common)
}

function sameEffect(a: Effect, b: Effect): boolean {
  return (a.name ?? '') === (b.name ?? '') && (a.description ?? '') === (b.description ?? '')
}

/** Редкие эффекты записи рынка: редкий вариант может лежать и в rareEffect, и в rareEffects. */
function rawRareEffects(item: MarketItem): Effect[] {
  const list = cleanEffects(item.rareEffects) ?? []
  const one = cleanEffect(item.rareEffect)
  if (!one) return list
  return list.some((effect) => sameEffect(effect, one)) ? list : [one, ...list]
}

/** Редкие эффекты рынка → строки с типом брони, если он известен. */
function variantEffects(effects: Effect[], item?: MarketItem | null): MarketVariantEffect[] {
  const armorType =
    item && item.kind === 'rare' && item.setTypes?.length === 1 && isArmorKind(item.setTypes[0])
      ? item.setTypes[0]
      : undefined
  return effects.map((effect) => ({
    ...effect,
    ...(armorType ? { armorType } : {}),
  }))
}

interface SaSource {
  raw: MarketItem
  base: MarketItem
  rareItem: MarketItem | null
}

/**
 * Корень SA-варианта: базовая запись каталога и редкий родитель, если SA
 * надет поверх редкого варианта. Вне каталога и с пустым targetId — null.
 */
function rootOfSa(
  item: MarketItem,
  rawById: Map<number, MarketItem>,
  baseById: Map<number, MarketItem>,
): { base: MarketItem; rareItem: MarketItem | null } | null {
  let current: MarketItem | undefined = item
  let rareItem: MarketItem | null = null
  const seen = new Set<number>()
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    if (current.kind === 'base') {
      const base = baseById.get(current.id)
      return base ? { base, rareItem } : null
    }
    if (current.kind === 'rare') {
      if (!rareItem) rareItem = current
      if (current.targetId == null) return null
      current = rawById.get(current.targetId)
      continue
    }
    if (current.kind === 'sa' && current.saParent != null) {
      current = rawById.get(current.saParent)
      continue
    }
    return null
  }
  return null
}

/**
 * Сопоставляет SA-детей одной базовой вещи с её saEffects.
 *
 * В рынке имена иногда написаны иначе, чем в saEffects базы (Paradia Staff:
 * Magic Regeneration против Magic Regen, Ecliptic Axe: Empower против
 * M. Atk.). Слоты и gear-score сверяют sa по имени из saEffects, поэтому
 * строку-вариант нужно привязать к этому имени: сначала по описанию, затем по
 * имени, затем по сходству описаний и остатку.
 */
function mapSaEffects(recs: SaSource[]): (Effect | null)[] {
  const effects = cleanEffects(recs[0]?.base.saEffects) ?? []
  const assigned: (Effect | null)[] = recs.map(() => null)
  const used = new Set<number>()
  const take = (recIndex: number, predicate: (effect: Effect) => boolean): boolean => {
    for (let i = 0; i < effects.length; i++) {
      if (used.has(i) || !predicate(effects[i])) continue
      used.add(i)
      assigned[recIndex] = effects[i]
      return true
    }
    return false
  }

  for (let i = 0; i < recs.length; i++) {
    const effect = cleanEffect(recs[i].raw.saEffect)
    if (!effect) continue
    if (effect.description && take(i, (e) => e.description === effect.description)) continue
    if (effect.name && take(i, (e) => e.name === effect.name)) continue
    if (
      effect.description &&
      take(i, (e) => normalizeEffectText(e.description) === normalizeEffectText(effect.description))
    ) {
      continue
    }
    if (effect.name && take(i, (e) => normalizeEffectText(e.name) === normalizeEffectText(effect.name))) {
      continue
    }
  }

  // Похожие описания: «Magic skills» против «M. Skills» у Ecliptic Axe.
  for (let i = 0; i < recs.length; i++) {
    if (assigned[i]) continue
    const effect = cleanEffect(recs[i].raw.saEffect)
    if (!effect?.description) continue
    let best = -1
    let bestScore = 0.55
    for (let j = 0; j < effects.length; j++) {
      if (used.has(j)) continue
      const score = descriptionSimilarity(effect.description, effects[j].description)
      if (score > bestScore) {
        bestScore = score
        best = j
      }
    }
    if (best >= 0) {
      used.add(best)
      assigned[i] = effects[best]
    }
  }

  // Если число оставшихся детей и эффектов совпало — pairing по порядку.
  const unmatchedRecs = recs.map((_, i) => i).filter((i) => !assigned[i])
  const unmatchedEffects = effects.map((_, i) => i).filter((i) => !used.has(i))
  if (unmatchedRecs.length > 0 && unmatchedRecs.length === unmatchedEffects.length) {
    unmatchedRecs.forEach((recIndex, k) => {
      const effectIndex = unmatchedEffects[k]
      used.add(effectIndex)
      assigned[recIndex] = effects[effectIndex]
    })
  }

  // Единственный эффект базы — единственный возможный вариант.
  for (let i = 0; i < recs.length; i++) {
    if (!assigned[i] && effects.length === 1) assigned[i] = effects[0]
  }
  return assigned
}

/**
 * Редкие эффекты базовых вещей рынка для gear score.
 *
 * У оружия и бижутерии эффект лежит на самой записи (`rareEffects` или
 * `rareEffect`). У брони и щитов его несут rare-дети с тем же `targetId`;
 * у трёх вариантов шлема в одной вещи несколько эффектов с разным типом
 * брони. Возвращает id базовой вещи → список эффектов.
 */
export function rareEffectsByBase(
  items: readonly MarketItem[],
): Map<number, MarketVariantEffect[]> {
  const baseById = new Map<number, MarketItem>()
  const childrenByTarget = new Map<number, MarketItem[]>()
  for (const item of items) {
    if (!item || typeof item.id !== 'number') continue
    if (isBaseEquipment(item)) baseById.set(item.id, item)
    if (item.kind === 'rare' && typeof item.targetId === 'number') {
      const list = childrenByTarget.get(item.targetId) ?? []
      list.push(item)
      childrenByTarget.set(item.targetId, list)
    }
  }
  for (const list of childrenByTarget.values()) list.sort((a, b) => a.id - b.id)

  const result = new Map<number, MarketVariantEffect[]>()
  for (const base of baseById.values()) {
    const own = rawRareEffects(base)
    let effects: MarketVariantEffect[] = own.length ? variantEffects(own) : []
    if (!effects.length) {
      const children = childrenByTarget.get(base.id) ?? []
      const collected: MarketVariantEffect[] = []
      for (const child of children) {
        for (const effect of variantEffects(rawRareEffects(child), child)) collected.push(effect)
      }
      effects = collected
    }
    if (effects.length) result.set(base.id, effects)
  }
  return result
}

/**
 * Собирает строки-варианты рынка: база, SA, редкая версия и заточка +4.
 *
 * Редкие дети вне каталога и с targetId: null в строки не попадают, а у
 * восьми шлемов с тремя H./L./M. детьми одна строка rare объединяет эффекты.
 * Парное оружие получает ещё строку +4 — обычную и редкую; в ячейке она
 * хранится как базовая вещь с mod: 4 (и rare: true для редкой).
 */
export function buildMarketVariants(market: MarketData): MarketVariant[] {
  const rawItems: MarketItem[] = Array.isArray(market?.items) ? market.items : []
  const rawById = new Map<number, MarketItem>()
  const baseById = new Map<number, MarketItem>()
  for (const item of rawItems) {
    if (!item || typeof item.id !== 'number') continue
    rawById.set(item.id, item)
    if (isBaseEquipment(item)) baseById.set(item.id, item)
  }

  const rareTargets = new Set<number>()
  for (const item of rawItems) {
    if (
      item &&
      item.kind === 'rare' &&
      typeof item.targetId === 'number' &&
      baseById.has(item.targetId)
    ) {
      rareTargets.add(item.targetId)
    }
  }

  const rows = new Map<string, MarketVariant>()
  const keyOf = (itemId: number, sa?: string, rare?: boolean, mod?: number) =>
    `${itemId}|${sa ?? ''}|${rare ? '1' : ''}|${mod ?? ''}`

  const addRow = (row: MarketVariant): void => {
    const key = keyOf(row.itemId, row.sa, row.rare, row.mod)
    const existing = rows.get(key)
    if (!existing) {
      rows.set(key, { ...row, marketIds: row.marketIds ?? [row.marketId] })
      return
    }
    const ids = new Set<number>([
      ...(existing.marketIds ?? [existing.marketId]),
      ...(row.marketIds ?? [row.marketId]),
    ])
    existing.marketIds = [...ids]
    if (row.rareEffects?.length) {
      existing.rareEffects = [...(existing.rareEffects ?? [])]
      for (const effect of row.rareEffects) {
        if (!existing.rareEffects.some((e) => sameEffect(e, effect))) existing.rareEffects.push(effect)
      }
    }
    if (row.saEffect && !existing.saEffect) existing.saEffect = row.saEffect
  }

  // 1. Базовая вещь: одна строка без SA, редкого флага и заточки.
  for (const base of baseById.values()) {
    const info = !rareTargets.has(base.id) ? rawRareEffects(base) : []
    const row: MarketVariant = {
      marketId: base.id,
      itemId: base.id,
      name: displayName(base),
      icon: base.icon,
      url: base.url,
      kind: 'base',
      base,
    }
    if (info.length) row.infoEffects = variantEffects(info)
    addRow(row)
  }

  // 2. SA-варианты: дети базовых и редких записей рынка.
  const saByBase = new Map<number, SaSource[]>()
  for (const raw of rawItems) {
    if (!raw || raw.kind !== 'sa') continue
    const root = rootOfSa(raw, rawById, baseById)
    if (!root) continue
    const list = saByBase.get(root.base.id) ?? []
    list.push({ raw, base: root.base, rareItem: root.rareItem })
    saByBase.set(root.base.id, list)
  }
  for (const recs of saByBase.values()) {
    const mapped = mapSaEffects(recs)
    recs.forEach((rec, index) => {
      const marketEffect = cleanEffect(rec.raw.saEffect) ?? undefined
      const saName = mapped[index]?.name ?? marketEffect?.name ?? undefined
      if (!saName) return
      const rareEffects = rec.rareItem ? rawRareEffects(rec.rareItem) : []
      const row: MarketVariant = {
        marketId: rec.raw.id,
        itemId: rec.base.id,
        name: displayName(rec.raw),
        icon: rec.raw.icon || rec.base.icon,
        url: rec.raw.url ?? rec.base.url,
        kind: 'sa',
        sa: saName,
        ...(rec.rareItem ? { rare: true } : {}),
        ...(marketEffect ? { saEffect: { ...marketEffect } } : {}),
        ...(rareEffects.length
          ? { rareEffects: variantEffects(rareEffects, rec.rareItem) }
          : {}),
        base: rec.base,
      }
      addRow(row)
    })
  }

  // 3. Редкие варианты: только те, чей targetId есть в каталоге персонажей.
  for (const raw of rawItems) {
    if (!raw || raw.kind !== 'rare' || typeof raw.targetId !== 'number') continue
    const base = baseById.get(raw.targetId)
    if (!base) continue
    const effects = rawRareEffects(raw)
    const row: MarketVariant = {
      marketId: raw.id,
      itemId: base.id,
      name: displayName(raw),
      icon: raw.icon || base.icon,
      url: raw.url ?? base.url,
      kind: 'rare',
      rare: true,
      ...(effects.length ? { rareEffects: variantEffects(effects, raw) } : {}),
      base,
    }
    addRow(row)
  }

  // 4. Заточка +4: обычная версия и редкая. В ячейке — базовая вещь + mod: 4.
  for (const raw of rawItems) {
    if (!raw || raw.kind !== 'plus4' || typeof raw.targetId !== 'number') continue
    const parent = rawById.get(raw.targetId)
    if (!parent) continue
    let base: MarketItem | undefined
    if (parent.kind === 'base') base = baseById.get(parent.id)
    else if (parent.kind === 'rare' && typeof parent.targetId === 'number') {
      base = baseById.get(parent.targetId)
    }
    if (!base) continue
    const rare = raw.isRare === true || parent.kind === 'rare'
    const effects = rawRareEffects(raw)
    const row: MarketVariant = {
      marketId: raw.id,
      itemId: base.id,
      name: displayName(raw),
      icon: raw.icon || base.icon,
      url: raw.url ?? base.url,
      kind: 'plus4',
      mod: 4,
      ...(rare ? { rare: true } : {}),
      ...(effects.length ? { rareEffects: variantEffects(effects) } : {}),
      base,
    }
    addRow(row)
  }

  return [...rows.values()]
}
