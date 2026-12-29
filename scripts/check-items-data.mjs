// Verifies the loot database and the character catalog it reuses.
//
// The main invariant is that the item list matches the set of item ids that
// occur in monster drop/spoil, every item is present exactly once with at
// least one source, every main icon is a local PNG, and the character
// catalog built from public/market.json still contains the same 770
// equipment items used by the character section.

import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadMarketCatalog } from './lib/load-catalog.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const ITEMS = join(ROOT, 'data/masterwork/items')
const LIST = join(ITEMS, 'list.json')
const PARSED = join(ITEMS, 'parsed.json')
const RAW = join(ITEMS, 'raw')
const MONSTERS = join(ROOT, 'data/masterwork/monsters/parsed.json')
const LOOT = join(ROOT, 'public/items-loot.json')
const ALLOW_PARTIAL = process.env.ITEMS_ALLOW_PARTIAL === '1'

const errors = []
const fail = (message) => errors.push(message)
const readJson = (file, label) => {
  if (!existsSync(file)) {
    fail(`нет файла (${label}): ${file}`)
    return null
  }
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    fail(`битый JSON (${label}): ${error.message}`)
    return null
  }
}

const list = readJson(LIST, 'список предметов')
const parsed = readJson(PARSED, 'parsed items')
const monsters = readJson(MONSTERS, 'parsed monsters')
const catalog = loadMarketCatalog()
const loot = readJson(LOOT, 'публичная база предметов')
if (!list || !parsed || !monsters || !loot) {
  for (const error of errors) console.error(`  - ${error}`)
  process.exit(1)
}

if (!Array.isArray(list) || !list.length) fail('список предметов пуст')
if (!Array.isArray(parsed)) fail('parsed items — не массив')
if (!Array.isArray(monsters)) fail('parsed monsters — не массив')
if (!Array.isArray(catalog.items)) fail('market.json: каталог без массива items')
if (!Array.isArray(loot.items)) fail('items-loot.json: нет массива items')

const listById = new Map(list.map((item) => [Number(item.id), item]))
const parsedById = new Map(parsed.map((item) => [Number(item.id), item]))
const catalogById = new Map(catalog.items.map((item) => [Number(item.id), item]))
const monsterById = new Map(monsters.map((monster) => [Number(monster.id), monster]))
const lootById = new Map()
for (const item of loot.items ?? []) {
  const id = Number(item.id)
  if (lootById.has(id)) fail(`повтор id в items-loot.json: ${id}`)
  lootById.set(id, item)
}

const expectedIds = new Set(listById.keys())
const actualIds = new Set(lootById.keys())
for (const id of expectedIds) if (!actualIds.has(id)) fail(`в items-loot.json нет предмета ${id}`)
for (const id of actualIds) if (!expectedIds.has(id)) fail(`лишний предмет в items-loot.json: ${id}`)

const monsterItemIds = new Set()
for (const monster of monsters) {
  for (const groups of [monster.drops ?? [], monster.spoil ?? []]) {
    for (const group of groups) {
      for (const item of group.items ?? []) monsterItemIds.add(Number(item.id))
    }
  }
}
if (list.length !== monsterItemIds.size) {
  fail(`в списке предметов ${list.length}, а в дропе/спойле монстров ${monsterItemIds.size} уникальных id`)
}
for (const id of monsterItemIds) {
  if (!listById.has(id)) fail(`в списке нет предмета ${id} из дропа/спойла`)
}
if (loot.items.length !== list.length) {
  fail(`в items-loot.json ${loot.items.length} предметов, в списке ${list.length}`)
}

// raw HTML — локальный кеш, в репозиторий он не попадает. Для проверки
// готовой базы достаточно parsed.json и публичного items-loot.json.
const missingRaw = []
const missingParsed = []
for (const entry of list) {
  if (!existsSync(join(RAW, `${entry.id}.html`))) missingRaw.push(entry.id)
  if (!parsedById.has(Number(entry.id))) missingParsed.push(entry.id)
}
if (missingRaw.length) {
  console.warn(`  предупреждение: нет raw HTML: ${missingRaw.length} (локальный кеш)`)
}
if (missingParsed.length) {
  const message = `нет parsed-записей: ${missingParsed.length} (${missingParsed.slice(0, 10).join(', ')})`
  if (ALLOW_PARTIAL) console.warn(`  предупреждение: ${message}`)
  else fail(message)
}

function isPng(file) {
  if (!existsSync(file)) return false
  if (statSync(file).size <= 64) return false
  const buffer = readFileSync(file)
  return buffer
    .subarray(0, 8)
    .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
}

let localIcons = 0
let localPanels = 0
let remoteOnlyLinks = 0
const checkedLinks = new Set()
const checkLink = (link, where) => {
  if (!link) return
  if (!link.id || !link.name) fail(`${where}: у ссылки нет id или name`)
  if (link.icon) {
    const file = join(ROOT, 'public', link.icon)
    if (!isPng(file)) fail(`${where}: битая локальная иконка ${link.icon}`)
  } else if (link.imageUrl) {
    remoteOnlyLinks += 1
  }
  if (link.panelImageUrl) {
    if (link.panelIcon) {
      if (!isPng(join(ROOT, 'public', link.panelIcon))) {
        fail(`${where}: битая panel-иконка ${link.panelIcon}`)
      }
    } else {
      remoteOnlyLinks += 1
    }
  }
  if (link.id && !checkedLinks.has(`${where}:${link.id}`)) checkedLinks.add(`${where}:${link.id}`)
}

for (const item of loot.items) {
  const id = Number(item.id)
  const entry = listById.get(id)
  const expected = parsedById.get(id)
  if (!entry) continue
  if (!item.name) fail(`${id}: пустое имя`)
  if (!item.url || !item.url.includes(`/item/${id}-`)) fail(`${id}: ссылка не на свою карточку: ${item.url}`)
  if (!item.category) fail(`${id}: пустая категория`)
  if (!Array.isArray(item.stats)) fail(`${id}: stats не массив`)
  if (!Array.isArray(item.restrictions)) fail(`${id}: restrictions не массив`)
  if (!item.source?.page) fail(`${id}: нет source.page`)
  if (item.source?.page !== item.url) fail(`${id}: source.page не совпадает с url`)

  if (!item.icon || !item.icon.startsWith('icons-mw/')) {
    fail(`${id}: основная иконка не локальная: ${item.icon}`)
  } else {
    localIcons += 1
    if (!isPng(join(ROOT, 'public', item.icon))) fail(`${id}: битая основная иконка ${item.icon}`)
  }
  if (item.panelImageUrl) {
    if (!item.panelIcon || !item.panelIcon.startsWith('icons-mw/')) {
      fail(`${id}: panel-иконка не локальная: ${item.panelIcon}`)
    } else {
      localPanels += 1
      if (!isPng(join(ROOT, 'public', item.panelIcon))) {
        fail(`${id}: битая panel-иконка ${item.panelIcon}`)
      }
    }
  }

  if (expected) {
    if (item.name !== expected.name) fail(`${id}: имя не совпадает с parsed (${item.name} / ${expected.name})`)
    if (item.url !== expected.url) fail(`${id}: url не совпадает с parsed`)
    if (item.grade !== expected.grade) fail(`${id}: grade не совпадает с parsed`)
  }

  const inCatalog = catalogById.has(id)
  if (Boolean(item.inCatalog) !== inCatalog) fail(`${id}: неверный inCatalog`)
  if (inCatalog && !item.catalog) fail(`${id}: нет catalog-объекта`)
  if (!inCatalog && item.catalog) fail(`${id}: catalog-объект у нового предмета`)

  if (!Array.isArray(item.drops) || !Array.isArray(item.spoil)) {
    fail(`${id}: drops/spoil не массивы`)
  } else {
    if (!item.drops.length && !item.spoil.length) fail(`${id}: нет источников дропа/спойла`)
    for (const source of [...item.drops, ...item.spoil]) {
      const monster = monsterById.get(Number(source.monsterId))
      if (!monster) fail(`${id}: источник ссылается на неизвестного монстра ${source.monsterId}`)
      else if (monster.name !== source.monsterName) {
        fail(`${id}: имя монстра ${source.monsterId} не совпадает`)
      }
      if (source.effectiveChance !== null && !Number.isFinite(source.effectiveChance)) {
        fail(`${id}: effectiveChance не число`)
      }
    }
  }

  for (const link of item.recipes ?? []) checkLink(link, `${id} recipe`)
  for (const crystal of item.soulCrystals ?? []) {
    checkLink(crystal, `${id} soul crystal`)
    for (const requirement of crystal.requirements ?? []) checkLink(requirement, `${id} soul requirement`)
  }
  for (const skill of item.skills ?? []) {
    if (!skill.name) fail(`${id}: умение без имени`)
    if (skill.icon) {
      if (!isPng(join(ROOT, 'public', skill.icon))) fail(`${id}: битая иконка умения ${skill.icon}`)
    } else if (skill.imageUrl) remoteOnlyLinks += 1
  }
  if (item.recipe) {
    for (const ingredient of item.recipe.ingredients ?? []) {
      checkLink(ingredient, `${id} ingredient`)
      if (ingredient.amount !== null && !Number.isFinite(ingredient.amount)) {
        fail(`${id}: количество ингредиента не число`)
      }
    }
    checkLink(item.recipe.result, `${id} recipe result`)
  }
  for (const row of item.containedIn ?? []) checkLink(row.item, `${id} containedIn`)
  for (const row of item.contains ?? []) checkLink(row.item, `${id} contains`)
  for (const part of item.additional ?? []) {
    for (const link of part.items ?? []) checkLink(link, `${id} additional`)
  }
}

const dropRecords = loot.items.reduce((sum, item) => sum + (item.drops?.length ?? 0), 0)
const spoilRecords = loot.items.reduce((sum, item) => sum + (item.spoil?.length ?? 0), 0)
const monsterDropRecords = monsters.reduce(
  (sum, monster) => sum + (monster.drops ?? []).reduce((inner, group) => inner + (group.items?.length ?? 0), 0),
  0,
)
const monsterSpoilRecords = monsters.reduce(
  (sum, monster) => sum + (monster.spoil ?? []).reduce((inner, group) => inner + (group.items?.length ?? 0), 0),
  0,
)
if (dropRecords !== monsterDropRecords) {
  fail(`дроп-записей ${dropRecords}, у монстров ${monsterDropRecords}`)
}
if (spoilRecords !== monsterSpoilRecords) {
  fail(`спойл-записей ${spoilRecords}, у монстров ${monsterSpoilRecords}`)
}
if (loot.loot?.count !== loot.items.length) fail('loot.count не совпадает с числом предметов')
if (loot.loot?.dropRecords !== dropRecords) fail('loot.dropRecords не совпадает')
if (loot.loot?.spoilRecords !== spoilRecords) fail('loot.spoilRecords не совпадает')

const inCatalog = loot.items.filter((item) => item.inCatalog).length
const expectedInCatalog = loot.items.filter((item) => catalogById.has(Number(item.id))).length
if (inCatalog !== expectedInCatalog) fail(`inCatalog ${inCatalog}, ожидалось ${expectedInCatalog}`)
if (loot.loot?.inCatalog !== inCatalog) fail('loot.inCatalog не совпадает')
if (loot.loot?.newItems !== loot.items.length - inCatalog) fail('loot.newItems не совпадает')

// Каталог персонажей из рынка не должен терять прежние данные: 770
// предметов, 65 комплектов, все иконки локальные. Это и есть гарантия, что
// раздел «Персонажи» остался на прежней логике и прежних данных.
if (catalog.items.length !== 770) fail(`каталог персонажей: ${catalog.items.length} предметов вместо 770`)
if (!Array.isArray(catalog.sets) || catalog.sets.length !== 65) {
  fail(`каталог персонажей: ${catalog.sets?.length ?? 'нет'} комплектов вместо 65`)
}
const catalogIds = new Set()
for (const item of catalog.items) {
  const id = Number(item.id)
  if (catalogIds.has(id)) fail(`каталог персонажей: повтор id ${id}`)
  catalogIds.add(id)
  if (!item.icon || !item.icon.startsWith('icons-mw/')) {
    fail(`каталог персонажей: ${id} без локальной иконки`)
  } else if (!isPng(join(ROOT, 'public', item.icon))) {
    fail(`каталог персонажей: ${id} битая иконка ${item.icon}`)
  }
}

// Zaken's Earring из вики должен быть в эпической бижутерии: отдельная
// карточка, а не часть сета, с эффектами из <Effects> без примечания.
const zaken = catalogById.get(6659)
if (!zaken) {
  fail('каталог персонажей: нет Zaken\'s Earring (6659)')
} else {
  if (!zaken.isEpic || zaken.group !== 'Бижутерия') {
    fail('Zaken\'s Earring должен быть эпической бижутерией')
  }
  if (zaken.grade !== 'A' || zaken.slot !== 'l_ear' || zaken.mDef !== 63) {
    fail('Zaken\'s Earring: неверные грейд, слот или маг. защита')
  }
  if (zaken.npcPrice !== 1295000 || zaken.crystalCount !== 124) {
    fail('Zaken\'s Earring: неверные цена NPC или число кристаллов')
  }
  const bonuses = zaken.epicBonuses ?? []
  if (
    bonuses.length !== 6 ||
    bonuses.some((line) => /Only one effect/i.test(line)) ||
    !bonuses.includes('Vampiric rage effect +4.00%')
  ) {
    fail('Zaken\'s Earring: неверный список эпических бонусов')
  }
}

const nameDifferences = loot.items.filter((item) => item.dropName).length
const categories = loot.items.reduce((result, item) => {
  result[item.category] = (result[item.category] ?? 0) + 1
  return result
}, {})

console.log(`Предметов: ${loot.items.length}`)
console.log(`  в каталоге персонажей: ${inCatalog}, новых: ${loot.items.length - inCatalog}`)
console.log(`  записей: дроп ${dropRecords}, спойл ${spoilRecords}`)
console.log(`  основные иконки: ${localIcons}, panel-иконки: ${localPanels}`)
console.log(`  категории: ${Object.entries(categories).map(([key, value]) => `${key} ${value}`).join(', ')}`)
console.log(`  имён, отличающихся от строки дропа: ${nameDifferences}`)
console.log(`  ссылок без локальной иконки (не основные предметы): ${remoteOnlyLinks}`)

if (errors.length) {
  console.error(`\nОшибок: ${errors.length}`)
  for (const error of errors.slice(0, 40)) console.error(`  - ${error}`)
  if (errors.length > 40) console.error(`  и ещё ${errors.length - 40}`)
  process.exit(1)
}
console.log('\nOK: база предметов и каталог персонажей согласованы.')
