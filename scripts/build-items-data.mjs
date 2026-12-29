// Builds the public loot database from three sources:
//   data/masterwork/items/parsed.json    parsed item cards
//   data/masterwork/items/list.json      ids that occur in drop/spoil
//   data/masterwork/monsters/parsed.json  drop/spoil sources and chances
//
// Existing equipment records from public/items.json are merged into the same
// record by id for compatibility with the old loot database format.
// public/items.json itself is never modified; the character section builds its
// catalog from public/market.json at runtime.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const ITEMS = join(ROOT, 'data/masterwork/items')
const PARSED = join(ITEMS, 'parsed.json')
const LIST = join(ITEMS, 'list.json')
const MONSTERS = join(ROOT, 'data/masterwork/monsters/parsed.json')
const CATALOG = join(ROOT, 'public/items.json')
const OUT = join(ROOT, 'public/items-loot.json')
const ALLOW_PARTIAL = process.env.ITEMS_ALLOW_PARTIAL === '1'

for (const [label, file] of [
  ['parsed items', PARSED],
  ['item list', LIST],
  ['parsed monsters', MONSTERS],
  ['catalog', CATALOG],
]) {
  if (!existsSync(file)) {
    console.error(`Нет файла (${label}): ${file}`)
    process.exit(1)
  }
}

const parsed = JSON.parse(readFileSync(PARSED, 'utf8'))
const list = JSON.parse(readFileSync(LIST, 'utf8'))
const monsters = JSON.parse(readFileSync(MONSTERS, 'utf8'))
const catalog = JSON.parse(readFileSync(CATALOG, 'utf8'))

const parsedById = new Map(parsed.map((item) => [Number(item.id), item]))
const listById = new Map(list.map((item) => [Number(item.id), item]))
const catalogById = new Map(catalog.items.map((item) => [Number(item.id), item]))
const monsterById = new Map(monsters.map((monster) => [Number(monster.id), monster]))

const missing = list.filter((entry) => !parsedById.has(Number(entry.id)))
if (missing.length && !ALLOW_PARTIAL) {
  console.error(`Не разобрано предметов: ${missing.length} из ${list.length}`)
  for (const entry of missing.slice(0, 20)) console.error(`  ${entry.id} ${entry.name}`)
  console.error('Запустите npm run items:scrape и npm run items:reparse.')
  process.exit(1)
}

// Те же числовые коды грейдов, что в public/items.json: для новых предметов
// сохраняем совместимость с каталогом персонажей.
const GRADE_VALUE = { NG: 0, D: 7, C: 9, B: 12, A: 14 }
const iconCache = new Map()

function isPng(file) {
  if (!existsSync(file)) return false
  try {
    const buffer = readFileSync(file)
    if (buffer.length <= 64) return false
    return buffer
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  } catch {
    return false
  }
}

function localAsset(url) {
  if (!url || typeof url !== 'string') return null
  if (iconCache.has(url)) return iconCache.get(url)
  let relative = null
  if (url.startsWith('icons-mw/')) {
    relative = url
  } else {
    try {
      const parsedUrl = new URL(url, 'https://masterwork.wiki')
      if (parsedUrl.hostname !== 'masterwork.wiki') {
        iconCache.set(url, null)
        return null
      }
      const path = decodeURIComponent(parsedUrl.pathname)
      if (path.startsWith('/i64/')) relative = `icons-mw/${path.slice('/i64/'.length)}`
      else if (path.startsWith('/icon64/')) relative = `icons-mw/${path.slice('/icon64/'.length)}`
    } catch {
      relative = null
    }
  }
  if (!relative || !/^[A-Za-z0-9._/-]+$/.test(relative) || relative.includes('..')) {
    iconCache.set(url, null)
    return null
  }
  const absolute = join(ROOT, 'public', relative)
  const result = isPng(absolute) ? relative : null
  iconCache.set(url, result)
  return result
}

function localizeLink(link) {
  if (!link) return null
  const imageUrl = link.imageUrl || link.icon || null
  const panelImageUrl = link.panelImageUrl || link.panelIcon || null
  return {
    id: link.id ?? null,
    name: link.name ?? '',
    grade: link.grade ?? null,
    additional: link.additional ?? null,
    icon: localAsset(imageUrl),
    panelIcon: localAsset(panelImageUrl),
    imageUrl,
    panelImageUrl,
    url: link.url ?? null,
  }
}

function localizeRecipe(recipe) {
  if (!recipe) return null
  const result = recipe.result
    ? {
        ...localizeLink(recipe.result),
        amount: recipe.result.amount ?? null,
      }
    : null
  return {
    level: recipe.level ?? null,
    mp: recipe.mp ?? null,
    successRate: recipe.successRate ?? null,
    ingredients: (recipe.ingredients ?? []).map((item) => ({
      ...localizeLink(item),
      amount: item.amount ?? null,
    })),
    result,
    ...(recipe.rareChance != null ? { rareChance: Number(recipe.rareChance) } : {}),
    ...(recipe.rareResult
      ? {
          rareResult: {
            ...localizeLink(recipe.rareResult),
            amount: recipe.rareResult.amount ?? null,
          },
        }
      : {}),
  }
}

function localizeSoulCrystals(crystals) {
  if (!crystals) return null
  return crystals.map((crystal) => ({
    ...localizeLink(crystal),
    requirements: (crystal.requirements ?? []).map((item) => ({
      ...localizeLink(item),
      amount: item.amount ?? null,
    })),
  }))
}

function localizeSkills(skills) {
  if (!skills) return null
  return skills.map((skill) => ({
    id: skill.id ?? null,
    name: skill.name ?? '',
    level: skill.level ?? null,
    icon: localAsset(skill.icon),
    imageUrl: skill.icon ?? null,
    url: skill.url ?? null,
  }))
}

function localizeContainer(rows) {
  return (rows ?? [])
    .map((row) => ({
      item: localizeLink(row.item),
      count: row.count ?? null,
      type: row.type ?? null,
    }))
    .filter((row) => row.item || row.count || row.type)
}

function localizeAdditional(parts) {
  return (parts ?? []).map((part) => ({
    heading: part.heading ?? '',
    items: (part.items ?? []).map(localizeLink).filter(Boolean),
  }))
}

const sourceById = new Map()
const addSource = (kind, monster, group, item) => {
  const id = Number(item.id)
  if (!id) return
  if (!sourceById.has(id)) sourceById.set(id, { drops: [], spoil: [] })
  const groupChance = Number.isFinite(group.chance) ? group.chance : null
  const itemChance = Number.isFinite(item.chance) ? item.chance : null
  const effectiveChance =
    groupChance !== null && itemChance !== null
      ? Number(((groupChance * itemChance) / 100).toFixed(4))
      : itemChance
  sourceById.get(id)[kind === 'drop' ? 'drops' : 'spoil'].push({
    monsterId: monster.id,
    monsterName: monster.name,
    monsterLevel: monster.level ?? null,
    groupId: group.id ?? null,
    groupChance,
    chance: itemChance,
    effectiveChance,
    count: item.count ?? null,
  })
}

for (const monster of monsters) {
  for (const [kind, groups] of [
    ['drop', monster.drops ?? []],
    ['spoil', monster.spoil ?? []],
  ]) {
    for (const group of groups) {
      for (const item of group.items ?? []) addSource(kind, monster, group, item)
    }
  }
}

for (const sources of sourceById.values()) {
  const byLevel = (a, b) =>
    (a.monsterLevel ?? 0) - (b.monsterLevel ?? 0) || a.monsterId - b.monsterId
  sources.drops.sort(byLevel)
  sources.spoil.sort(byLevel)
}

const missingMainIcons = []
const missingPanelIcons = []
const items = []

for (const entry of list) {
  const id = Number(entry.id)
  const card = parsedById.get(id) ?? {}
  const catalogItem = catalogById.get(id) ?? null
  const sources = sourceById.get(id) ?? { drops: [], spoil: [] }
  const name = card.name || entry.name || catalogItem?.name || `Item #${id}`
  const grade = card.grade || entry.grade || catalogItem?.gradeName || null
  const imageUrl =
    card.icon || entry.icon || catalogItem?.imageUrl || catalogItem?.icon || null
  const panelImageUrl = card.panelIcon || entry.panelIcon || null
  const icon = localAsset(imageUrl)
  const panelIcon = localAsset(panelImageUrl)

  if (!icon) missingMainIcons.push({ id, name, imageUrl })
  if (panelImageUrl && !panelIcon) missingPanelIcons.push({ id, name, panelImageUrl })

  items.push({
    id,
    name,
    dropName: entry.name && entry.name !== name ? entry.name : null,
    nameEn: card.nameEn || null,
    grade,
    gradeValue: catalogItem?.grade ?? GRADE_VALUE[grade] ?? null,
    typeText: card.typeText || catalogItem?.type || '',
    typePath: card.typePath ?? [],
    // Для предметов из каталога персонажей сохраняем его категорию: там
    // Jewelry, Accessory и Shield разделены так, как ждёт раздел «Персонажи».
    category: catalogItem?.type?.toLowerCase() || card.category || 'other',
    icon,
    imageUrl,
    panelIcon,
    panelImageUrl,
    url: card.url || entry.url || catalogItem?.url || null,
    description: card.description || '',
    stats: card.stats ?? [],
    crystals: card.crystals ?? null,
    restrictions: card.restrictions ?? [],
    enchant: card.enchant ?? null,
    recipes: card.recipes ? card.recipes.map(localizeLink).filter(Boolean) : null,
    soulCrystals: localizeSoulCrystals(card.soulCrystals),
    skills: localizeSkills(card.skills),
    recipe: localizeRecipe(card.recipe),
    containedIn: localizeContainer(card.containedIn),
    contains: localizeContainer(card.contains),
    additional: localizeAdditional(card.additional),
    drops: sources.drops,
    spoil: sources.spoil,
    inCatalog: Boolean(catalogItem),
    catalog: catalogItem ? { ...catalogItem } : null,
    source: {
      page: card.url || entry.url || null,
      scrapedAt: card.sources?.scrapedAt || null,
    },
  })
}

if (missingMainIcons.length) {
  console.error(`Нет локальных основных иконок: ${missingMainIcons.length}`)
  for (const item of missingMainIcons.slice(0, 20)) console.error(`  ${item.id} ${item.name} -> ${item.imageUrl}`)
  console.error('Запустите npm run items:assets, затем повторите сборку.')
  process.exit(1)
}
if (missingPanelIcons.length) {
  console.error(`Нет локальных panel-иконок: ${missingPanelIcons.length}`)
  for (const item of missingPanelIcons.slice(0, 20)) {
    console.error(`  ${item.id} ${item.name} -> ${item.panelImageUrl}`)
  }
  console.error('Запустите npm run items:assets, затем повторите сборку.')
  process.exit(1)
}

const dropRecords = items.reduce((sum, item) => sum + item.drops.length, 0)
const spoilRecords = items.reduce((sum, item) => sum + item.spoil.length, 0)
const inCatalog = items.filter((item) => item.inCatalog).length
const uniqueIcons = new Set(items.map((item) => item.icon).filter(Boolean)).size
const categories = items.reduce((result, item) => {
  result[item.category] = (result[item.category] ?? 0) + 1
  return result
}, {})

const output = {
  generatedAt: new Date().toISOString(),
  source: 'https://masterwork.wiki/lu4-gamma/item/',
  catalog: {
    file: 'items.json',
    count: catalog.items.length,
    usedByLoot: inCatalog,
  },
  loot: {
    count: items.length,
    inCatalog,
    newItems: items.length - inCatalog,
    dropRecords,
    spoilRecords,
    uniqueIcons,
    categories,
  },
  items,
}

writeFileSync(OUT, JSON.stringify(output, null, 2) + '\n', 'utf8')

console.log(`Собрано предметов: ${items.length}`)
console.log(
  `  в каталоге персонажей: ${inCatalog}, новых: ${items.length - inCatalog}, ` +
    `иконок: ${uniqueIcons}`,
)
console.log(`  записей: дроп ${dropRecords}, спойл ${spoilRecords}`)
console.log(`  категории: ${Object.entries(categories).map(([key, value]) => `${key} ${value}`).join(', ')}`)
console.log(`  файл: ${OUT}`)
