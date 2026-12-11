// Enriches public/market.json with the data the market UI needs.
//
// The base file was assembled earlier from the catalog, the loot database and
// the wiki posts. This script is the reproducible follow-up step:
//
//  * resources, enchant scrolls and alchemy become separate top-level sections;
//  * recipes and parts move to the "Крафт" section (the set cards still link
//    them through the set name);
//  * armor sets receive shield/rare/enchant data from armor.json;
//  * jewelry sets receive totals and rare bonuses from their rare pieces;
//  * weapons receive SA effects, +4 enchant bonuses, rare effects, Soul Crystal
//    variants and the two Greater potions.
//
// Run it after updating data/masterwork/posts or the parsed item cards. The
// script is idempotent: existing market items are updated in place, missing
// Soul Crystal variants are added once.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const MARKET_PATH = join(ROOT, 'public/market.json')
const ITEMS_PATH = join(ROOT, 'public/items.json')
const PARSED_PATH = join(ROOT, 'data/masterwork/items/parsed.json')
const ARMOR_PATH = join(ROOT, 'data/masterwork/posts/armor.json')
const JEWELRY_PATH = join(ROOT, 'data/masterwork/posts/jewelry.json')
const WEAPONS_PATH = join(ROOT, 'data/masterwork/posts/weapons.json')
const RARE_WEAPONS_POST = join(ROOT, 'data/masterwork/posts/raw/553.txt')
const ICONS = join(ROOT, 'public/icons-mw')

const market = JSON.parse(readFileSync(MARKET_PATH, 'utf8'))
const items = JSON.parse(readFileSync(ITEMS_PATH, 'utf8')).items
const parsed = JSON.parse(readFileSync(PARSED_PATH, 'utf8'))
const armor = JSON.parse(readFileSync(ARMOR_PATH, 'utf8'))
const jewelry = JSON.parse(readFileSync(JEWELRY_PATH, 'utf8'))
const weapons = JSON.parse(readFileSync(WEAPONS_PATH, 'utf8')).items

const catalogById = new Map(items.map((item) => [Number(item.id), item]))
const parsedById = new Map(parsed.map((item) => [Number(item.id), item]))
const weaponById = new Map(weapons.map((item) => [Number(item.id), item]))
const marketById = new Map(market.items.map((item) => [Number(item.id), item]))

const clean = (value) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()

function localIcon(url) {
  if (!url || typeof url !== 'string') return null
  if (url.startsWith('icons-mw/')) return url
  const match = url.match(/masterwork\.wiki\/(?:i64|icon64)\/([^/?#]+)$/)
  if (!match) return url
  const name = decodeURIComponent(match[1])
  return existsSync(join(ICONS, name)) ? `icons-mw/${name}` : url
}

const SLOT_LABEL = {
  l_ear: 'Серьга',
  neck: 'Ожерелье',
  l_ring: 'Кольцо',
  head: 'Шлем',
  chest: 'Тело',
  legs: 'Ноги',
  gloves: 'Перчатки',
  feet: 'Ботинки',
  l_hand: 'Щит',
}

// ------------------------------------------------------------------ оружие

/** Rare weapon effects from the wiki post: "Keshanberk - Destruction ... P. Atk. +5%." */
function readRareWeaponEffects() {
  const map = new Map()
  if (!existsSync(RARE_WEAPONS_POST)) return map
  const lines = readFileSync(RARE_WEAPONS_POST, 'utf8').split(/\r?\n/)
  let last = null
  for (const line of lines) {
    const match = line.match(/^\s*(.+?)\s+([DCBAS])\s+Редкий\s+(.+)$/)
    if (match) {
      last = {
        name: clean(match[1]),
        grade: match[2],
        effect: clean(match[3]),
      }
      map.set(last.name, last)
      continue
    }
    // Продолжение эффекта (Soul Bow, Shyeed's Bow) идёт с отступом.
    if (last && /^\s{4,}\S/.test(line) && !/Редкий/.test(line)) {
      last.effect = clean(`${last.effect} ${line}`)
    }
  }
  return map
}

const rareWeaponEffects = readRareWeaponEffects()
const saDescriptions = new Map()
for (const weapon of weapons) {
  for (const effect of weapon.saEffects ?? []) {
    const name = clean(effect.name)
    if (name && !saDescriptions.has(name)) saDescriptions.set(name, clean(effect.description))
  }
}

function copyWeaponData(item) {
  const source = weaponById.get(Number(item.id)) ?? catalogById.get(Number(item.id))
  if (source) {
    if (source.atkPhys != null) item.atkPhys = source.atkPhys
    if (source.atkMag != null) item.atkMag = source.atkMag
    if (source.weaponClass) item.weaponClass = source.weaponClass
    if (source.weaponType) item.weaponType = source.weaponType
    if (Array.isArray(source.saEffects)) item.saEffects = source.saEffects
    if (source.saCommon) item.saCommon = source.saCommon
    if (Array.isArray(source.rareEffects)) item.rareEffects = source.rareEffects
    if (Array.isArray(source.enchantBonuses)) item.enchantBonuses = source.enchantBonuses
    if (source.twoHanded != null) item.twoHanded = source.twoHanded
    if (source.dual != null) item.dual = source.dual
  }

  // Редкий вариант часто отсутствует в weapons.json, но его статы совпадают
  // с базовым предметом (targetId).
  const base =
    item.targetId != null ? marketById.get(Number(item.targetId)) : null
  if (item.atkPhys == null && base?.atkPhys != null) item.atkPhys = base.atkPhys
  if (item.atkMag == null && base?.atkMag != null) item.atkMag = base.atkMag
  if (!item.weaponClass && base?.weaponClass) item.weaponClass = base.weaponClass
  if (!item.weaponType && base?.weaponType) item.weaponType = base.weaponType
  if (!item.saEffects?.length && base?.saEffects?.length) item.saEffects = base.saEffects
  if (!item.saCommon && base?.saCommon) item.saCommon = base.saCommon
  if (item.twoHanded == null && base?.twoHanded != null) item.twoHanded = base.twoHanded
  if (item.dual == null && base?.dual != null) item.dual = base.dual
  if (!item.enchantBonuses?.length && base?.enchantBonuses?.length) {
    item.enchantBonuses = base.enchantBonuses
  }

  if (item.kind === 'rare') {
    const post = rareWeaponEffects.get(clean(item.name))
    const fallback = (source?.rareEffects ?? base?.rareEffects ?? [])[0]
    if (post || fallback) {
      const effect = {
        name: clean(item.name.split(' - ').pop() || fallback?.name || 'Rare'),
        description: post?.effect || clean(fallback?.description),
      }
      item.rareEffect = effect
      item.rareEffects = [effect]
    }
  }
}

// ------------------------------------------------------------------ броня

function copyArmorData(item) {
  const source = catalogById.get(Number(item.id))
  if (source) {
    if (source.armorItemType) item.armorItemType = source.armorItemType
    if (source.armorType) item.armorType = source.armorType
    if (source.fullbody != null) item.fullbody = Boolean(source.fullbody)
    if (source.physDef != null) item.physDef = source.physDef
    if (source.mpIncrease != null) item.mpIncrease = source.mpIncrease
  }
  if (item.group === 'Броня') {
    // Подписи вида "Тело (двойное)" в карточках сетов.
    if (item.armorItemType === 'full' || item.fullbody) item.fullbody = true
  }
}

// ------------------------------------------------------------- бижутерия

function copyJewelryData(item) {
  const source = catalogById.get(Number(item.id))
  if (source) {
    if (source.mDef != null) item.mDef = source.mDef
    if (source.mpIncrease != null) item.mpIncrease = source.mpIncrease
    if (source.jewelryType) item.jewelryType = source.jewelryType
    if (source.rareEffect) item.rareEffect = source.rareEffect
    if (Array.isArray(source.rareEffects)) item.rareEffects = source.rareEffects
    return
  }
  // Редкая бижутерия (11575…) не попала в каталог: у неё то же имя, что у
  // базовой вещи, поэтому защиту и MP берём у базовой.
  const base = items.find(
    (row) =>
      row.type === 'Jewelry' &&
      clean(row.name) === clean(item.name) &&
      (!item.slot || row.slot === item.slot) &&
      (!item.grade || row.gradeName === item.grade),
  )
  if (!base) return
  if (base.mDef != null) item.mDef = base.mDef
  if (base.mpIncrease != null) item.mpIncrease = base.mpIncrease
  if (base.jewelryType) item.jewelryType = base.jewelryType
  if (!item.rareEffect && base.rareEffect) item.rareEffect = base.rareEffect
}

// --------------------------------------------------- топы и подкатегории

const TOP_BY_GROUP = {
  Ресурсы: 'resources',
  Заточки: 'enchant',
  Алхимия: 'alchemy',
}

function restructure(item) {
  const group = item.group

  if (TOP_BY_GROUP[group]) {
    item.top = TOP_BY_GROUP[group]
    if (group === 'Ресурсы') {
      item.sub = item.sub && /^Уровень\s+\d+$/.test(item.sub) ? item.sub : 'Уровень 0'
    } else if (group === 'Заточки') {
      const grade = String(item.name).match(/([DCBAS])-Grade/i)?.[1]?.toUpperCase()
      item.sub = grade ? `${grade}-Grade` : item.sub ?? null
    } else if (group === 'Алхимия') {
      const tier = String(item.name).match(/Tier\s+([A-Z])/i)?.[1]?.toUpperCase()
      item.sub = tier ? `Tier ${tier}` : item.sub ?? null
    }
  }

  if (item.kind === 'recipe' || item.kind === 'recipe-other') {
    item.top = 'craft'
    item.group = 'Рецепты'
    item.typeText = 'Крафт / Рецепты'
  } else if (item.kind === 'part') {
    item.top = 'craft'
    item.group = 'Куски'
    item.typeText = 'Крафт / Куски'
  }

  // У старых consumable-групп, которые не выделены в отдельный топ,
  // остаётся прежний top — с ним работает дерево.
  return item
}

// ---------------------------------------------------------------- наборы

/**
 * У рецептов и кусков часто нет типа брони, поэтому карточка тяжёлого сета
 * показывала куски робы. Восстанавливаем тип по базовому предмету сета:
 * «Sealed Dark Crystal Robe Fabric» → «Dark Crystal Robe» → magic.
 */
function inferCraftSetTypes() {
  const bases = market.items
    .filter(
      (item) =>
        item.group === 'Броня' &&
        item.top === 'equipment' &&
        item.set &&
        item.setTypes?.length,
    )
    .sort((a, b) => b.name.length - a.name.length)

  let updated = 0
  for (const item of market.items) {
    if (item.top !== 'craft' || !item.set || item.setTypes?.length) continue
    const name = clean(item.name)
      .replace(/^(Recipe|Sealed):?\s*/i, '')
      .replace(/\s*\(\d+%\)\s*$/, '')
    const base = bases.find(
      (row) => row.set === item.set && name.startsWith(row.name),
    )
    if (!base) continue
    item.setTypes = base.setTypes.slice()
    updated += 1
  }
  return updated
}

// ------------------------------------------------------- рецепты предметов

const TYPE_BY_CRAFT_GROUP = {
  Оружие: 'Weapon',
  Броня: 'Armor',
  Бижутерия: 'Jewelry',
}

/** Название результата без «Sealed» и процентов успеха. */
function resultKey(name) {
  return clean(name)
    .replace(/^Sealed\s+/i, '')
    .replace(/\s*\(\d+%\s*\)\s*$/, '')
    .replace(/\s+/g, ' ')
    .toLowerCase()
}

function recipeLink(link) {
  if (!link) return null
  return {
    id: link.id != null ? Number(link.id) : null,
    name: clean(link.name),
    grade: link.grade ?? null,
    icon: localIcon(link.icon),
    url: link.url ?? null,
    amount: link.amount != null ? Number(link.amount) : null,
  }
}

function recipeForMarket(recipe) {
  if (!recipe) return null
  return {
    level: recipe.level ?? null,
    mp: recipe.mp ?? null,
    successRate: recipe.successRate ?? null,
    ingredients: (recipe.ingredients ?? []).map(recipeLink).filter(Boolean),
    result: recipe.result
      ? { ...recipeLink({ ...recipe.result, amount: recipe.result.amount ?? 1 }) }
      : null,
  }
}

/**
 * Добавляет в рынок страницы рецептов, которых там ещё нет.
 *
 * Рецепт — такой же предмет: у него своя страница, цена и история. Раньше
 * карточка рецепта попадала в рынок только если её успел увидеть другой
 * сборщик, и у половины брони рецептов в разделе не было.
 */
function ensureRecipeItems() {
  let added = 0
  for (const card of parsed) {
    if (!/^Recipe:/i.test(card.name) || !card.recipe) continue
    if (marketById.has(Number(card.id))) continue
    const item = {
      id: Number(card.id),
      name: card.name,
      grade: card.grade || 'NG',
      icon: localIcon(card.icon) || localIcon(card.panelIcon) || '',
      url: card.url ?? null,
      top: 'craft',
      group: 'Рецепты',
      sub: null,
      set: null,
      type: null,
      kind: 'recipe-other',
      isRare: false,
      isEpic: false,
      target: null,
      targetId: null,
      weaponClass: null,
      slot: null,
      setTypes: [],
      typeText: 'Крафт / Рецепты',
      amount: null,
      source: 'recipe-other',
      catalog: false,
      note: null,
      recipe: recipeForMarket(card.recipe),
    }
    market.items.push(item)
    marketById.set(item.id, item)
    added += 1
  }
  return added
}

/**
 * Предметы, которые получаются из рецепта.
 *
 * Результат рецепта часто запечатан: «Sealed Dark Crystal Boots» открывается
 * в тяжёлые, лёгкие или магические ботинки. Поэтому сначала ищем готовую вещь
 * по точному имени, затем по началу имени: так один рецепт связывается со
 * всеми вариантами сета, а не с одним случайным.
 */
function recipeTargets(resultName) {
  const key = resultKey(resultName)
  if (!key) return []
  const equipment = market.items.filter(
    (item) =>
      item.top === 'equipment' &&
      (item.kind === 'base' || item.kind === 'rare') &&
      item.group,
  )
  const bases = equipment.filter((item) => item.kind === 'base')
  const pick = (rows) => {
    const exact = rows.filter((item) => resultKey(item.name) === key)
    if (exact.length) return exact
    return rows.filter((item) => resultKey(item.name).startsWith(`${key} `))
  }
  const found = pick(bases)
  if (found.length) return found
  const rare = pick(equipment)
  if (rare.length) return rare
  return equipment.filter((item) => resultKey(item.name) === key)
}

/**
 * Связывает каждый рецепт с тем, что он производит.
 *
 * `targetId` нужен разделу «Рецепты», чтобы понять вид крафта (оружие, броня,
 * бижутерия), а `set` и `setTypes` — чтобы рецепт появился в карточке сета.
 */
function linkRecipeItems() {
  let linked = 0
  for (const item of market.items) {
    if (item.kind !== 'recipe' && item.kind !== 'recipe-other') continue
    const result =
      item.recipe?.result?.name ||
      clean(item.name)
        .replace(/^Recipe:\s*/i, '')
        .replace(/\s*\(\d+%\s*\)\s*$/, '')
    const targets = recipeTargets(result)
    if (!targets.length) continue

    const groups = new Set(targets.map((target) => target.group).filter(Boolean))
    const group = targets[0].group
    const set = targets[0].set ?? null
    const setTypes = new Set()
    for (const target of targets) {
      if (target.set !== set) continue
      for (const type of target.setTypes ?? []) setTypes.add(type)
    }

    item.target = result
    item.targetId = targets[0].id
    item.type = groups.size === 1 ? TYPE_BY_CRAFT_GROUP[group] ?? null : null
    item.set = set
    item.setTypes = [...setTypes]

    /*
     * Рецепт — страница «Recipe: …», а не свойство готовой вещи. У части
     * брони (перчатки, ботинки) страница готового предмета рецептов не
     * перечисляет, хотя рецепт на неё есть. Поэтому рецепт кладём и в саму
     * вещь: в карточке предмета будет тот же список, что и в сете.
     */
    if (item.recipe) {
      const recipe = {
        ...item.recipe,
        source: { id: item.id, name: item.name, url: item.url ?? null },
      }
      for (const target of targets) {
        target.__recipes = (target.__recipes ?? []).concat(recipe)
      }
    }

    linked += 1
  }

  for (const item of market.items) {
    const list = item.__recipes
    if (!list?.length) continue
    delete item.__recipes
    list.sort(
      (a, b) =>
        (b.successRate ?? 0) - (a.successRate ?? 0) ||
        (a.source?.id ?? 0) - (b.source?.id ?? 0),
    )
    item.recipe = list[0]
    if (list.length > 1) item.recipeVariants = list.slice(1)
    else delete item.recipeVariants
  }

  return linked
}

// ------------------------------------------------------ эпическая бижутерия

/**
 * Эпическая бижутерия — не сет.
 *
 * Каждый предмет показывается отдельной карточкой в грейде EPIC, а его
 * собственные эффекты лежат в `epicBonuses`. Иначе четыре разных кольца
 * выглядели как один комплект с общими бонусами, которых у них нет.
 */
function normalizeEpicJewelry() {
  let updated = 0
  for (const item of market.items) {
    if (!item.isEpic || item.group !== 'Бижутерия') continue
    const card = parsedById.get(Number(item.id))
    const text = String(card?.description ?? '')
    const block = text.match(/<Effects>([\s\S]*?)(?:<\/Effects>|$)/i)
    const bonuses = block
      ? block[1]
          .replace(/<[^>]+>/g, '\n')
          .split(/\n\s*\n/)
          .map((line) => clean(line))
          .filter(Boolean)
      : []
    item.set = null
    item.setTypes = []
    item.epicBonuses = bonuses
    updated += 1
  }
  const before = market.sets.length
  market.sets = market.sets.filter(
    (set) => set.id !== 'jewelry-epic' && set.name !== 'Эпик-бижутерия',
  )
  return { updated, setsRemoved: before - market.sets.length }
}

function setMatchesItem(set, item) {
  if (item.set !== set.name) return false
  if (item.top !== 'craft' && item.group !== set.group) return false
  // Броня и бижутерия иногда называются одинаково (Majestic Set), поэтому
  // рецепт или кусок привязываем к сету ещё и по типу предмета.
  if (item.top === 'craft') {
    const craftGroup =
      { Armor: 'Броня', Shield: 'Броня', Jewelry: 'Бижутерия', Weapon: 'Оружие' }[
        item.type
      ] ?? null
    if (craftGroup && craftGroup !== set.group) return false
  }
  if (set.group === 'Броня' && set.types?.length) {
    if (item.setTypes?.length && !item.setTypes.some((type) => set.types.includes(type))) {
      return false
    }
  }
  return true
}

function kindBucket(item) {
  if (item.kind === 'rare') return 'rare'
  if (item.kind === 'recipe' || item.kind === 'recipe-other') return 'recipe'
  if (item.kind === 'part') return 'part'
  return 'base'
}

function recalcSets() {
  for (const set of market.sets) {
    const source =
      set.group === 'Броня'
        ? armor.sets.find((row) => `set-${row.id}` === set.id) ??
          armor.sets.find(
            (row) => row.name === set.name && (!set.types?.length || row.type === set.types[0]),
          )
        : null

    if (source) {
      set.types = source.type ? [source.type] : set.types
      if (source.bonuses?.length) set.bonuses = source.bonuses
      if (source.totals?.length) set.totals = source.totals
      if (source.shieldPiece != null) set.shieldPiece = source.shieldPiece
      if (source.shieldBonuses?.length) set.shieldBonuses = source.shieldBonuses
      if (source.rareBonuses?.length) set.rareBonuses = source.rareBonuses
      if (source.setEnchant?.length) set.setEnchant = source.setEnchant
    }

    const rows = market.items.filter((item) => setMatchesItem(set, item))
    const basePieces = rows.filter((item) => kindBucket(item) === 'base').map((item) => item.id)
    const rareCount = rows.filter((item) => kindBucket(item) === 'rare').length
    const recipeCount = rows.filter((item) => kindBucket(item) === 'recipe').length
    const partCount = rows.filter((item) => kindBucket(item) === 'part').length

    // Если разметка типов не дала ни одной базовой вещи, оставляем исходный
    // набор: лучше показать старые данные, чем пустую карточку.
    if (basePieces.length) {
      set.pieces = basePieces
      set.basePieces = basePieces
    }
    set.baseCount = set.basePieces?.length ?? basePieces.length
    set.rareCount = rareCount
    set.recipeCount = recipeCount
    set.partCount = partCount
    set.itemCount = set.baseCount + rareCount + recipeCount + partCount

    if (set.group === 'Бижутерия') enrichJewelrySet(set, rows)
  }
}

function enrichJewelrySet(set, rows) {
  const pieces = (set.pieces ?? [])
    .map((id) => marketById.get(Number(id)))
    .filter(Boolean)
  const totalMDef = pieces.reduce((sum, item) => sum + (Number(item.mDef) || 0), 0)
  const totalMp = pieces.reduce((sum, item) => sum + (Number(item.mpIncrease) || 0), 0)
  const totals = []
  if (totalMDef) totals.push(`Общая Маг. Защ. +${totalMDef}`)
  if (totalMp) totals.push(`Общий бонус MP +${totalMp}`)
  if (totals.length) set.totals = totals

  const groups = new Map()
  for (const item of rows) {
    if (kindBucket(item) !== 'rare') continue
    const description = clean(item.rareEffect?.description)
    if (!description) continue
    const label = SLOT_LABEL[item.slot] ?? 'Редкая часть'
    if (!groups.has(label)) groups.set(label, [])
    const list = groups.get(label)
    if (!list.includes(description)) list.push(description)
  }
  set.rareBonuses = [...groups].map(([label, bonuses]) => ({ label, bonuses }))
}

// -------------------------------------------------------- дроп-позиции

function addPotion(id, data) {
  const existing = marketById.get(id)
  if (existing) {
    Object.assign(existing, data)
    return existing
  }
  const item = {
    id,
    name: data.name,
    grade: 'NG',
    icon: data.icon,
    url: data.url,
    top: 'consumable',
    group: 'Банки',
    sub: null,
    set: null,
    type: 'Potion',
    kind: 'potion',
    isRare: false,
    isEpic: false,
    target: null,
    targetId: null,
    weaponClass: null,
    slot: null,
    setTypes: [],
    typeText: 'Банки',
    amount: null,
    source: 'catalog',
    catalog: false,
    note: data.note,
  }
  market.items.push(item)
  marketById.set(id, item)
  return item
}

// ------------------------------------------------------- Soul Crystal SA

function ensureSoulCrystalVariants() {
  let added = 0
  let updated = 0

  for (const parent of market.items) {
    if (parent.group !== 'Оружие') continue
    if (parent.kind !== 'base' && parent.kind !== 'rare') continue
    const card = parsedById.get(Number(parent.id))
    if (!card?.soulCrystals?.length) continue

    const crystals = []
    const variantIds = []
    for (const crystal of card.soulCrystals) {
      const id = Number(crystal.id)
      if (!Number.isFinite(id)) continue
      const effectName = clean(crystal.additional)
      const requirements = (crystal.requirements ?? [])
        .map((row) => ({
          id: row.id != null ? Number(row.id) : null,
          name: clean(row.name),
          amount: row.amount != null ? Number(row.amount) : null,
        }))
        .filter((row) => row.name && row.id !== parent.id)

      crystals.push({
        id,
        name: clean(crystal.name),
        additional: effectName || null,
        icon: localIcon(crystal.icon) ?? parent.icon,
        url: crystal.url ?? null,
        requirements,
      })
      variantIds.push(id)

      const effect = {
        name: effectName || 'SA',
        description: saDescriptions.get(effectName) ?? '',
      }
      const data = {
        name: `${parent.name} (${effectName || 'SA'})`,
        grade: parent.grade,
        icon: localIcon(crystal.icon) ?? parent.icon,
        url: crystal.url ?? null,
        top: 'equipment',
        group: 'Оружие',
        sub: parent.sub ?? null,
        set: null,
        type: parent.type ?? 'Weapon',
        kind: 'sa',
        isRare: Boolean(parent.isRare),
        isEpic: false,
        target: null,
        targetId: null,
        weaponClass: parent.weaponClass ?? null,
        slot: parent.slot ?? 'r_hand',
        setTypes: [],
        typeText: 'Оружие / SA',
        amount: null,
        source: 'sa',
        catalog: false,
        note: null,
        saParent: parent.id,
        saEffect: effect,
        saRequires: requirements,
        atkPhys: parent.atkPhys ?? null,
        atkMag: parent.atkMag ?? null,
        enchantBonuses: parent.enchantBonuses ?? null,
        rareEffect: parent.rareEffect ?? null,
      }

      const existing = marketById.get(id)
      if (existing) {
        Object.assign(existing, data)
        updated += 1
      } else {
        const item = { id, ...data }
        market.items.push(item)
        marketById.set(id, item)
        added += 1
      }
    }

    parent.soulCrystals = crystals
    parent.saVariantIds = variantIds
  }

  return { added, updated }
}

// ------------------------------------------------------------------- main

for (const item of market.items) {
  restructure(item)
}

const recipesAdded = ensureRecipeItems()

for (const item of market.items) {
  if (item.group === 'Оружие') copyWeaponData(item)
  else if (item.group === 'Броня') copyArmorData(item)
  else if (item.group === 'Бижутерия') copyJewelryData(item)
}

const recipesLinked = linkRecipeItems()
const epicJewelry = normalizeEpicJewelry()

addPotion(1374, {
  name: 'Greater Haste Potion',
  icon: 'icons-mw/etc_lesser_potion_green_i00.png',
  url: 'https://masterwork.wiki/lu4-gamma/item/1374-greater-haste-potion',
  note: 'Скорость +33 на 20 минут (Wind Walk Lv. 3).',
})
addPotion(1375, {
  name: 'Greater Swift Attack Potion',
  icon: 'icons-mw/etc_lesser_potion_purple_i00.png',
  url: 'https://masterwork.wiki/lu4-gamma/item/1375-greater-swift-attack-potion',
  note: 'Скорость атаки +33% на 20 минут (Haste Lv. 8).',
})

const soulStats = ensureSoulCrystalVariants()
const craftTypes = inferCraftSetTypes()

recalcSets()

// ------------------------------------------------------------------ счётчики

const groupCounts = {}
const topCounts = {}
for (const item of market.items) {
  const groupKey = `${item.top}/${item.group}`
  groupCounts[groupKey] = (groupCounts[groupKey] || 0) + 1
  topCounts[item.top] = (topCounts[item.top] || 0) + 1
}

const sourceStats = {}
for (const item of market.items) {
  sourceStats[item.source] = (sourceStats[item.source] || 0) + 1
}

market.groupCounts = groupCounts
market.counts = {
  total: market.items.length + (market.excluded?.length ?? 0),
  displayed: market.items.length,
  excluded: market.excluded?.length ?? 0,
  fallback: market.fallback?.length ?? 0,
  equipment: topCounts.equipment || 0,
  resources: topCounts.resources || 0,
  enchant: topCounts.enchant || 0,
  consumable: topCounts.consumable || 0,
  alchemy: topCounts.alchemy || 0,
  skills: topCounts.skills || 0,
  craft: topCounts.craft || 0,
  rare: market.items.filter((item) => item.kind === 'rare').length,
  recipes: market.items.filter(
    (item) => item.kind === 'recipe' || item.kind === 'recipe-other',
  ).length,
  parts: market.items.filter((item) => item.kind === 'part').length,
  materials: market.items.filter((item) => item.kind === 'material').length,
  sets: market.sets.length,
  sourceStats,
}
market.generatedAt = new Date().toISOString()

market.items.sort((a, b) => Number(a.id) - Number(b.id))
market.sets.sort((a, b) => String(a.id).localeCompare(String(b.id)))

writeFileSync(MARKET_PATH, `${JSON.stringify(market, null, 2)}\n`, 'utf8')

console.log('Предметов в рынке:', market.items.length)
console.log('  Ресурсы:', topCounts.resources || 0)
console.log('  Заточки:', topCounts.enchant || 0)
console.log('  Алхимия:', topCounts.alchemy || 0)
console.log('  Крафт:', topCounts.craft || 0)
console.log('  Экипировка:', topCounts.equipment || 0)
console.log('  Расходники:', topCounts.consumable || 0)
console.log('  Умения:', topCounts.skills || 0)
console.log('SA-вариантов добавлено:', soulStats.added, 'обновлено:', soulStats.updated)
console.log('Тип брони восстановлен у кусков и рецептов:', craftTypes)
console.log('Редких бонусов оружия из поста:', rareWeaponEffects.size)
console.log('Рецептов добавлено:', recipesAdded, 'связано с предметами:', recipesLinked)
console.log(
  'Эпической бижутерии размечено:',
  epicJewelry.updated,
  'сетов убрано:',
  epicJewelry.setsRemoved,
)
console.log('Наборов:', market.sets.length)
