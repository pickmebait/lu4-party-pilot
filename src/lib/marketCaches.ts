/*
 * Сундуки реагентов алхимии.
 *
 * В описании сундука («Aetheric Reagent Cache Tier M») перечислено, какие
 * реагенты и с каким шансом из него выпадают; открытие даёт ровно один предмет.
 * Для крафтящихся предметов алхимии считаем примерное число сундуков нужного
 * грейда: спускаемся по дереву рецептов до реагентов из сундуков и складываем
 * ожидания amount / chance по каждому ингредиенту. Вложенные рецепты
 * учитываются вместе с шансом успеха и количеством предметов на выходе.
 */
import type { MarketItem, MarketRecipe } from './market'

export interface ReagentCacheDrop {
  itemId: number | null
  name: string
  chance: number
}

export interface ReagentCache {
  id: number
  name: string
  tier: string
  drops: ReagentCacheDrop[]
}

export interface ReagentCacheNeed {
  cacheId: number
  cacheName: string
  tier: string
  /** Ожидаемое число открытий сундука (может быть дробным). */
  boxes: number
  /** Целое «примерно» — с округлением вверх. */
  approx: number
}

export interface ReagentCacheModel {
  caches: ReagentCache[]
  /** id крафтящегося предмета алхимии → сколько нужно сундуков. */
  needs: Map<number, ReagentCacheNeed[]>
}

const CACHE_NAME = /Reagent Cache/i
const TIER = /Tier\s+([A-Z])\b/i

/** «Cinder Dust (24%)» из описания сундука → название и шанс. */
function parseCacheNote(note: string): { name: string; chance: number }[] {
  const out: { name: string; chance: number }[] = []
  const re = /([A-Za-z][A-Za-z' -]*?)\s*\((\d+(?:[.,]\d+)?)\s*%\)/g
  let match: RegExpExecArray | null
  while ((match = re.exec(note))) {
    const name = match[1].replace(/\s+/g, ' ').trim()
    const percent = Number(match[2].replace(',', '.'))
    if (!name || !Number.isFinite(percent) || percent <= 0 || percent > 100) continue
    out.push({ name, chance: percent / 100 })
  }
  return out
}

/** Рецепт самого предмета (не страницы-рецепта чужого результата). */
export function ownRecipeOf(item: MarketItem): MarketRecipe | null {
  const recipes = [item.recipe, ...(item.recipeVariants ?? [])].filter(
    (recipe): recipe is MarketRecipe => Boolean(recipe),
  )
  return (
    recipes.find(
      (recipe) =>
        recipe.result?.id != null &&
        Number(recipe.result.id) === item.id &&
        (recipe.ingredients?.length ?? 0) > 0,
    ) ?? null
  )
}

export function buildReagentCacheModel(items: readonly MarketItem[]): ReagentCacheModel {
  const byId = new Map<number, MarketItem>()
  const byName = new Map<string, MarketItem>()
  for (const item of items) {
    byId.set(item.id, item)
    if (!byName.has(item.name)) byName.set(item.name, item)
  }

  const caches: ReagentCache[] = []
  const dropByItem = new Map<number, { cache: ReagentCache; chance: number }>()

  for (const item of items) {
    if (item.top !== 'alchemy' || item.kind !== 'container' || !CACHE_NAME.test(item.name)) continue
    const tier = (item.name.match(TIER)?.[1] ?? '').toUpperCase()
    if (!tier) continue
    const drops: ReagentCacheDrop[] = []
    for (const drop of parseCacheNote(String(item.note ?? ''))) {
      const target =
        byName.get(`${drop.name} Tier ${tier}`) ??
        items.find(
          (row) =>
            row.top === 'alchemy' &&
            row.name.startsWith(`${drop.name} Tier`) &&
            row.name.endsWith(`Tier ${tier}`),
        ) ??
        null
      drops.push({ itemId: target?.id ?? null, name: drop.name, chance: drop.chance })
    }
    const cache: ReagentCache = { id: item.id, name: item.name, tier, drops }
    caches.push(cache)
    for (const drop of drops) {
      if (drop.itemId != null) dropByItem.set(drop.itemId, { cache, chance: drop.chance })
    }
  }

  const memo = new Map<number, Map<number, number>>()

  /** Ожидаемое число сундуков по грейдам на одну единицу предмета. */
  const unitNeeds = (item: MarketItem, stack: Set<number>): Map<number, number> => {
    const cached = memo.get(item.id)
    if (cached) return cached
    const direct = dropByItem.get(item.id)
    if (direct) {
      return new Map([[direct.cache.id, 1 / direct.chance]])
    }
    const recipe = ownRecipeOf(item)
    if (!recipe || stack.has(item.id)) return new Map()
    const next = new Set(stack)
    next.add(item.id)
    const chance = Math.min(1, Math.max(0.01, (recipe.successRate ?? 100) / 100))
    const output = Math.max(1, Number(recipe.result?.amount) || 1)
    const result = new Map<number, number>()
    for (const link of recipe.ingredients) {
      if (!link?.name) continue
      const target =
        (link.id != null ? byId.get(Number(link.id)) : undefined) ??
        byName.get(link.name) ??
        null
      if (!target || target.id === item.id) continue
      const amount = Math.max(1, Number(link.amount) || 1)
      if (dropByItem.has(target.id)) {
        const drop = dropByItem.get(target.id)!
        const boxes = (amount / output / chance) / drop.chance
        result.set(drop.cache.id, (result.get(drop.cache.id) ?? 0) + boxes)
        continue
      }
      const sub = unitNeeds(target, next)
      for (const [cacheId, boxes] of sub) {
        result.set(cacheId, (result.get(cacheId) ?? 0) + (boxes * amount) / output / chance)
      }
    }
    memo.set(item.id, result)
    return result
  }

  const needs = new Map<number, ReagentCacheNeed[]>()
  for (const item of items) {
    if (item.top !== 'alchemy') continue
    // Сундук и реагенты — источник, а не результат крафта: им поле не нужно.
    if (!ownRecipeOf(item)) continue
    const map = unitNeeds(item, new Set())
    if (!map.size) continue
    const list: ReagentCacheNeed[] = []
    for (const [cacheId, boxes] of map) {
      const cache = caches.find((row) => row.id === cacheId)
      if (!cache) continue
      list.push({
        cacheId,
        cacheName: cache.name,
        tier: cache.tier,
        boxes,
        approx: Math.max(1, Math.ceil(boxes - 1e-9)),
      })
    }
    if (list.length) needs.set(item.id, list.sort((a, b) => a.tier.localeCompare(b.tier)))
  }

  return { caches, needs }
}
