// Copies the craft card from "Recipe: ..." pages onto the item that the recipe
// produces, so a normal item (Crafted Leather, Wooden Arrow, …) carries its
// recipe instead of only a link to the recipe scroll.
//
// The same block is written into public/market.json: the market card shows the
// ingredients, output, craft level, MP and success chance. Recipe pages
// themselves keep their own `recipe`; nothing is invented when a link has no
// parsed recipe card.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const BASE = join(ROOT, 'data/masterwork/items')
const PARSED_PATH = join(BASE, 'parsed.json')
const PARSED_DIR = join(BASE, 'parsed')
const MARKET_PATH = join(ROOT, 'public/market.json')
const ICONS = join(ROOT, 'public/icons-mw')

const parsed = JSON.parse(readFileSync(PARSED_PATH, 'utf8'))
const byId = new Map(parsed.map((item) => [Number(item.id), item]))

const localIcon = (url) => {
  if (!url || typeof url !== 'string') return null
  if (url.startsWith('icons-mw/')) return url
  const match = url.match(/masterwork\.wiki\/(?:i64|icon64)\/([^/?#]+)$/)
  if (!match) return url
  const name = decodeURIComponent(match[1])
  return existsSync(join(ICONS, name)) ? `icons-mw/${name}` : url
}

function linkForMarket(link) {
  if (!link) return null
  return {
    id: link.id ?? null,
    name: link.name ?? '',
    grade: link.grade ?? null,
    icon: localIcon(link.icon),
    url: link.url ?? null,
    amount: link.amount ?? null,
  }
}

function resultForMarket(result) {
  if (!result) return null
  // Вики показывает количество только когда его больше одного. Одиночный
  // предмет в блоке результата пишется без числа — это и есть одна штука.
  return linkForMarket({ ...result, amount: result.amount ?? 1 })
}

function recipeForMarket(recipe) {
  if (!recipe) return null
  const out = {
    level: recipe.level ?? null,
    mp: recipe.mp ?? null,
    successRate: recipe.successRate ?? null,
    ingredients: (recipe.ingredients ?? []).map(linkForMarket),
    result: resultForMarket(recipe.result),
  }
  if (recipe.rareChance != null) out.rareChance = Number(recipe.rareChance)
  if (recipe.rareResult) out.rareResult = resultForMarket(recipe.rareResult)
  return out
}

function withResultAmount(recipe) {
  if (!recipe?.result) return recipe
  return { ...recipe, result: { ...recipe.result, amount: recipe.result.amount ?? 1 } }
}

function variantsOf(item) {
  const links = item.recipes ?? []
  if (!links.length) return []
  const seen = new Set()
  const found = []
  for (const link of links) {
    const recipeItem = byId.get(Number(link.id))
    if (!recipeItem?.recipe || !recipeItem.recipe.result) continue
    if (seen.has(Number(link.id))) continue
    seen.add(Number(link.id))
    found.push(
      withResultAmount({
        ...recipeItem.recipe,
        source: {
          id: recipeItem.id,
          name: recipeItem.name,
          url: recipeItem.url,
        },
      }),
    )
  }
  return found.sort(
    (a, b) => (b.successRate ?? 0) - (a.successRate ?? 0) || (a.source?.id ?? 0) - (b.source?.id ?? 0),
  )
}

let attached = 0
let ambiguous = 0
for (const item of parsed) {
  if (item.recipe) item.recipe = withResultAmount(item.recipe)
  if (item.recipeVariants?.length) item.recipeVariants = item.recipeVariants.map(withResultAmount)
  if (/^Recipe:/i.test(item.name)) continue
  const variants = variantsOf(item)
  if (!variants.length) {
    delete item.recipe
    delete item.recipeVariants
    continue
  }
  item.recipe = variants[0]
  if (variants.length > 1) {
    item.recipeVariants = variants.slice(1)
    ambiguous += 1
  } else {
    delete item.recipeVariants
  }
  attached += 1
  writeFileSync(join(PARSED_DIR, `${item.id}.json`), JSON.stringify(item, null, 2) + '\n', 'utf8')
}

parsed.sort((a, b) => a.id - b.id)
writeFileSync(PARSED_PATH, JSON.stringify(parsed, null, 2) + '\n', 'utf8')
console.log(`Рецепт сохранён у предметов: ${attached}, с вариантами: ${ambiguous}`)

// ------------------------------------------------------------------ рынок
const market = JSON.parse(readFileSync(MARKET_PATH, 'utf8'))
let marketItems = 0
for (const item of market.items) {
  const card = byId.get(Number(item.id))
  const recipe = recipeForMarket(card?.recipe)
  /*
   * Если карточка предмета не перечисляет рецепт, уже записанный рынком
   * рецепт не стираем: обогатитель кладёт его туда по рецепту-результату,
   * даже когда страница готовой вещи молчит.
   */
  if (!recipe) continue
  item.recipe = recipe
  if (card.recipeVariants?.length) {
    item.recipeVariants = card.recipeVariants.map(recipeForMarket)
  } else {
    delete item.recipeVariants
  }
  marketItems += 1
}
writeFileSync(MARKET_PATH, JSON.stringify(market, null, 2) + '\n', 'utf8')
console.log(`Рецепт записан в market.json у предметов: ${marketItems}`)
