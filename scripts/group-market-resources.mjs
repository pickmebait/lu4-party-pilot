// Assigns resource tiers for the market tree.
//
// 0 — raw material that is not crafted at all;
// 1 — crafted from tier 0 resources;
// 2 — crafted from tier 1 resources; and so on.
//
// The recipe block is read from market.json (it is attached there from the
// parsed wiki cards). An item with two recipes (100% and 70%) gets the tier of
// the simpler recipe: the player can use that one without first crafting the
// deeper chain. Cycles, which should not exist but must not hang the script,
// stop at zero.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const MARKET_PATH = join(ROOT, 'public/market.json')
const GROUP = 'Ресурсы'
const PREFIX = 'Уровень '

const market = JSON.parse(readFileSync(MARKET_PATH, 'utf8'))
const resources = market.items.filter((item) => item.group === GROUP)
const resourceIds = new Set(resources.map((item) => Number(item.id)))
const byId = new Map(resources.map((item) => [Number(item.id), item]))

const recipesOf = (item) => {
  const list = [item.recipe, ...(item.recipeVariants ?? [])].filter(Boolean)
  const seen = new Set()
  return list.filter((recipe) => {
    const key = JSON.stringify([recipe.level, recipe.mp, recipe.successRate, recipe.ingredients])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

const tierCache = new Map()
const visiting = new Set()

function tierOf(id) {
  if (tierCache.has(id)) return tierCache.get(id)
  if (visiting.has(id)) return 0
  visiting.add(id)
  const item = byId.get(id)
  const recipes = item ? recipesOf(item) : []
  let result = 0
  if (recipes.length) {
    const depths = []
    for (const recipe of recipes) {
      let deepest = -1
      for (const ingredient of recipe.ingredients ?? []) {
        const ingredientId = Number(ingredient.id)
        if (!resourceIds.has(ingredientId)) continue
        deepest = Math.max(deepest, tierOf(ingredientId))
      }
      depths.push(deepest + 1)
    }
    result = Math.min(...depths)
    if (!Number.isFinite(result) || result < 1) result = 1
  }
  visiting.delete(id)
  tierCache.set(id, result)
  return result
}

const distribution = new Map()
for (const item of resources) {
  const tier = tierOf(Number(item.id))
  item.sub = `${PREFIX}${tier}`
  distribution.set(tier, (distribution.get(tier) ?? 0) + 1)
}

writeFileSync(MARKET_PATH, JSON.stringify(market, null, 2) + '\n', 'utf8')

const rows = resources
  .map((item) => ({ id: Number(item.id), name: item.name, tier: item.sub }))
  .sort((a, b) => Number(a.tier.slice(PREFIX.length)) - Number(b.tier.slice(PREFIX.length)) || a.id - b.id)
console.log(`Ресурсов: ${rows.length}`)
for (const [tier, count] of [...distribution].sort((a, b) => a[0] - b[0])) {
  console.log(`  ${PREFIX}${tier}: ${count}`)
}
for (const row of rows) console.log(`  ${row.tier}\t${row.id}\t${row.name}`)
