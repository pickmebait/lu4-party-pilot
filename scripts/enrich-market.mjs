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

/** Текст эффекта SA со страницы варианта: убирает заголовки вида <Passive Effect>. */
function cardEffectText(card) {
  return clean(
    String(card?.description ?? '')
      .split(/\r?\n/)
      .map((line) => line.replace(/<[^>]+>/g, ' '))
      .join(' '),
  )
}

/** Физ. и маг. атака со страницы предмета: «175 / 91». */
function weaponAttackFromCard(card) {
  const row = (card?.stats ?? []).find((stat) =>
    /Физ\. Атк\.\s*\/\s*Маг\. Атк\./i.test(String(stat.name ?? '')),
  )
  const match = String(row?.value ?? '').match(/(\d+)\s*\/\s*(\d+)/)
  if (!match) return null
  return { atkPhys: Number(match[1]), atkMag: Number(match[2]) }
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
  // Редкая броня не попала в каталог: её защита совпадает с обычной вещью,
  // на которую указывает targetId. Без этого в карточке оставались пустые
  // «Физ. Защ.» и «Маг. Защ.».
  const base = item.targetId != null ? marketById.get(Number(item.targetId)) : null
  const source = catalogById.get(Number(item.id)) ?? base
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
  const target = item.targetId != null ? marketById.get(Number(item.targetId)) : null
  const source = catalogById.get(Number(item.id)) ?? target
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
  Кристаллы: 'resources',
  Кузница: 'resources',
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
    // Рецепт точно знает, что производит: тип брони берём у результата.
    const target = marketById.get(Number(item.targetId))
    if (target?.setTypes?.length) {
      item.setTypes = target.setTypes.slice()
      updated += 1
      continue
    }
    const name = clean(item.name)
      .replace(/^(Recipe|Sealed):?\s*/i, '')
      .replace(/\s*\(\d+%\)\s*$/, '')
      .replace(/\bhelmet\b/gi, 'helm')
    const base = bases.find(
      (row) =>
        row.set === item.set &&
        name.startsWith(row.name.replace(/\bhelmet\b/gi, 'helm')),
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

// ------------------------------------------------------- запечатанные вещи

/**
 * Запечатанные вещи (Sealed ...) бывают обычными и редкими (masterwork).
 * На вики у них одинаковые названия и иконки, различаются только ID и
 * описанием, поэтому обычную и редкую вещь нельзя определить по имени.
 */
const SEALED_RARE_JEWELRY_IDS = new Set([11581, 11582, 11583, 11590, 11591, 11592])

const SEALED_SET_RULES = [
  [/nightmare/i, 'Nightmare Set'],
  [/dark crystal/i, 'Dark Crystal Set'],
  [/tallum/i, 'Tallum Set'],
  [/majestic/i, 'Majestic Set'],
  [/zubei/i, 'Zubei Set'],
  [/avadon/i, 'Avadon Set'],
  [/blue wolf/i, 'Blue Wolf Set'],
  [/\bdoom\b/i, 'Doom Set'],
  [/phoenix/i, 'Phoenix Set'],
]

function isSealedName(name) {
  return /^Sealed\s+/i.test(clean(name))
}

function sealedSetName(name) {
  const value = clean(name)
  for (const [pattern, setName] of SEALED_SET_RULES) {
    if (pattern.test(value)) return setName
  }
  return null
}

/** Название без «Sealed» и процентов успеха — для поиска обычного аналога. */
function unsealedKey(name) {
  return clean(name)
    .replace(/^Sealed\s+/i, '')
    .replace(/\s*\(\d+%\s*\)\s*$/, '')
    .replace(/\s+/g, ' ')
    .toLowerCase()
}

/** Названия на вики расходятся мелочами: Tallum Helmet → Tallum Helm. */
function sealedNameKey(name) {
  return unsealedKey(name).replace(/\bhelmet\b/g, 'helm')
}

/**
 * Все распечатанные аналоги запечатанной вещи.
 *
 * У шлема аналог один, а у перчаток и ботинок их три: тяжёлые, лёгкие и
 * магические. Запечатанная вещь одна на все три, поэтому её тип брони —
 * объединение типов аналогов, иначе рецепт перчаток пропадал из Light/Magic
 * варианта сета.
 */
function sealedCounterparts(item) {
  const key = sealedNameKey(item.name)
  if (!key) return []
  const setName = sealedSetName(item.name)
  const rows = market.items.filter(
    (row) =>
      row !== item &&
      row.top === 'equipment' &&
      (row.kind === 'base' || row.kind === 'rare') &&
      row.group === item.group &&
      row.set === setName &&
      !isSealedName(row.name),
  )
  const exact = rows.filter((row) => sealedNameKey(row.name) === key)
  if (exact.length) return exact
  return rows.filter((row) => sealedNameKey(row.name).startsWith(`${key} `))
}

/**
 * Добавляет обычные запечатанные вещи брони, которых не было в рынке, и
 * редкие запечатанные украшения. Обычные вещи берутся из результатов
 * рецептов, редкие — из отдельных страниц вики (11581…11592).
 *
 * Заодно исправляет группу и сет у уже добавленных редких вещей: часть из
 * них попала в «Оружие», потому что на вики у них не указан тип доспеха.
 */
function ensureSealedItems() {
  let added = 0
  let updated = 0

  const addFromParsed = (id, kind) => {
    if (marketById.has(Number(id))) return null
    const card = parsedById.get(Number(id))
    if (!card) return null
    const name = clean(card.name)
    const typeText = String(card.typeText ?? '')
    const isJewelry =
      /Аксессуар|Jewelry/i.test(typeText) || /(ring|earring|necklace)/i.test(name)
    const isWeapon = /Оружие|Weapon/i.test(typeText)
    const group = isJewelry ? 'Бижутерия' : isWeapon ? 'Оружие' : 'Броня'
    const item = {
      id: Number(id),
      name,
      grade: card.grade ?? null,
      icon: localIcon(card.icon) || localIcon(card.panelIcon) || '',
      url: card.url ?? null,
      top: 'equipment',
      group,
      sub: card.grade ?? null,
      set: group === 'Оружие' ? null : sealedSetName(name),
      type: isJewelry ? 'Jewelry' : isWeapon ? 'Weapon' : 'Armor',
      kind,
      isRare: kind === 'rare',
      isEpic: false,
      target: null,
      targetId: null,
      weaponClass: null,
      slot: null,
      setTypes: [],
      typeText: card.typeText || group,
      amount: null,
      source: kind === 'rare' ? 'sealed-rare' : 'sealed',
      catalog: false,
      note: null,
    }
    market.items.push(item)
    marketById.set(item.id, item)
    added += 1
    return item
  }

  // Обычные запечатанные доспехи — результаты рецептов «Sealed …».
  for (const card of parsed) {
    if (!/^Recipe:\s*Sealed\s+/i.test(card.name) || !card.recipe?.result) continue
    const result = card.recipe.result
    if (!/^Sealed\s+/i.test(clean(result.name))) continue
    addFromParsed(result.id, 'base')
  }

  // Редкие запечатанные украшения. В рецептах их нет — это отдельные
  // masterwork-страницы, поэтому ID перечислены явно.
  for (const id of SEALED_RARE_JEWELRY_IDS) addFromParsed(id, 'rare')

  // Приводим в порядок все запечатанные вещи: группу, тип и сет.
  for (const item of market.items) {
    if (item.top !== 'equipment' || !isSealedName(item.name)) continue
    const setName = sealedSetName(item.name)
    const typeText = String(parsedById.get(Number(item.id))?.typeText ?? '')
    const isJewelry =
      /Аксессуар|Jewelry/i.test(typeText) || /(ring|earring|necklace)/i.test(item.name)
    const isWeapon = /Оружие|Weapon/i.test(typeText)
    const group = isJewelry ? 'Бижутерия' : isWeapon ? 'Оружие' : 'Броня'
    const type = isJewelry ? 'Jewelry' : isWeapon ? 'Weapon' : 'Armor'
    let changed = false
    if (item.group !== group) {
      item.group = group
      changed = true
    }
    if (item.type !== type) {
      item.type = type
      changed = true
    }
    if (setName && group !== 'Оружие' && item.set !== setName) {
      item.set = setName
      changed = true
    }
    if (item.sub !== item.grade) {
      item.sub = item.grade ?? item.sub
      changed = true
    }
    if (changed) updated += 1

    // Вид брони, слот и защиту берём у обычного аналога: у запечатанной
    // вещи на вики нет типа «тяжёлая/лёгкая/магическая».
    const sources = sealedCounterparts(item)
    if (!sources.length) continue
    const source = sources[0]
    const types = new Set()
    for (const row of sources) {
      for (const type of row.setTypes ?? []) types.add(type)
    }
    if (types.size) item.setTypes = [...types]
    if (source.slot != null) item.slot = source.slot
    if (source.armorType) item.armorType = source.armorType
    if (source.armorItemType) item.armorItemType = source.armorItemType
    if (source.fullbody != null) item.fullbody = source.fullbody
    if (source.physDef != null) item.physDef = source.physDef
    if (source.mDef != null) item.mDef = source.mDef
    if (source.mpIncrease != null) item.mpIncrease = source.mpIncrease
    if (source.jewelryType) item.jewelryType = source.jewelryType
  }

  return { added, updated }
}

/**
 * Добавляет Unidentified-предметы.
 *
 * На вики они лежат в категории «container»: это запечатанный контейнер,
 * который открывается в обычную или редкую вещь. Для рынка важна сама вещь,
 * поэтому группу, тип и характеристики берём у распознанного аналога, но
 * `set` оставляем пустым: контейнер не входит в комплект и должен попасть
 * в «Без сета» под своим грейдом.
 */
function ensureUnidentifiedItems() {
  let added = 0
  for (const card of parsed) {
    const name = clean(card.name)
    if (!/^Unidentified\s+/i.test(name)) continue
    if (marketById.has(Number(card.id))) continue

    const baseName = name.replace(/^Unidentified\s+/i, '')
    const rows = market.items.filter(
      (item) => item.top === 'equipment' && clean(item.name) === baseName,
    )
    const target =
      rows.find((item) => item.kind === 'base') ??
      rows.find((item) => item.kind === 'rare') ??
      rows[0]
    if (!target) continue

    const grade = card.grade || target.grade || null
    const item = {
      id: Number(card.id),
      name,
      grade,
      icon: localIcon(card.icon) || localIcon(card.panelIcon) || '',
      url: card.url ?? null,
      top: 'equipment',
      group: target.group,
      sub: grade,
      set: null,
      type: target.type,
      kind: 'base',
      isRare: false,
      isEpic: false,
      target: null,
      targetId: null,
      weaponClass: target.weaponClass ?? null,
      slot: target.slot ?? null,
      setTypes: [],
      typeText: target.typeText || card.typeText || target.group,
      amount: null,
      source: 'unidentified',
      catalog: false,
      note: null,
    }
    for (const key of [
      'atkPhys',
      'atkMag',
      'physDef',
      'mDef',
      'mpIncrease',
      'armorItemType',
      'armorType',
      'fullbody',
      'weaponType',
      'jewelryType',
      'twoHanded',
      'dual',
    ]) {
      if (target[key] != null) item[key] = target[key]
    }

    market.items.push(item)
    marketById.set(item.id, item)
    added += 1
  }
  return added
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
  // Рецепт материала не должен цепляться к вещи, которая просто начинается
  // с того же слова: «Recipe: Leather» — это кожа, а не Leather Shirt.
  const resultCard = market.items.find(
    (item) => clean(item.name) === clean(resultName),
  )
  if (resultCard && resultCard.top !== 'equipment') return []

  const equipment = market.items.filter(
    (item) =>
      item.top === 'equipment' &&
      (item.kind === 'base' || item.kind === 'rare') &&
      item.group,
  )

  // «Sealed …» — промежуточная вещь: рецепт создаёт её, а игрок распечатывает
  // в обычный предмет. В карточке сета показывается распечатанный предмет,
  // поэтому рецепт нужен и ему, и самой запечатанной вещи. Иначе у Leather
  // Armor of Nightmare висел рецепт «Leather», а настоящие рецепты оставались
  // только на Sealed-версии.
  if (/^Sealed\s+/i.test(clean(resultName))) {
    const sealed = equipment.find(
      (item) =>
        isSealedName(item.name) &&
        item.kind === 'base' &&
        sealedNameKey(item.name) === sealedNameKey(resultName),
    )
    if (sealed) {
      // Рецепт создаёт саму запечатанную вещь, а распечатать её можно в
      // обычную или редкую. Поэтому рецепт показываем и на запечатанной
      // (она лежит в «Без сета»), и на всех распечатанных вариантах сета.
      const counterparts = sealedCounterparts(sealed)
      return [sealed, ...counterparts]
    }
  }

  const key = resultKey(resultName)
  if (!key) return []
  const bases = equipment.filter((item) => item.kind === 'base')
  const pick = (rows) => {
    const exact = rows.filter((item) => resultKey(item.name) === key)
    if (exact.length) return exact
    return rows.filter((item) => resultKey(item.name).startsWith(`${key} `))
  }
  const found = pick(bases)
  if (found.length) {
    // У обычной вещи бывает редкая тёзка (например, Zubei's Helmet):
    // рецепт нужен и ей, потому что крафт с шансом даёт редкий вариант.
    const names = new Set(found.map((item) => clean(item.name)))
    const rareTwins = equipment.filter(
      (item) =>
        item.kind === 'rare' &&
        !isSealedName(item.name) &&
        names.has(clean(item.name)) &&
        found.some((base) => base.set === item.set),
    )
    return [...found, ...rareTwins]
  }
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
  // Рецепты экипировки — вычисляемое поле: каждый запуск собираем его заново.
  // Иначе на карточках остаются привязки прошлых версий скрипта: например,
  // у Leather Shirt висел рецепт кожи, а у редкого шлема — рецепт обычного,
  // но не наоборот. Заодно это делает пересборку идемпотентной.
  for (const item of market.items) {
    if (item.top === 'equipment') {
      delete item.recipe
      delete item.recipeVariants
      continue
    }
    if (item.kind !== 'recipe' && item.kind !== 'recipe-other') continue
    /*
     * Привязки прошлых запусков могли остаться, если рецепт больше не находит
     * цель. Сбрасываем их, иначе «Recipe: Steel» навсегда остаётся связанным
     * со Steel Sword. Грейд возвращаем со страницы рецепта, а ниже уточняем
     * по готовой вещи.
     */
    item.target = null
    item.targetId = null
    item.type = null
    item.set = null
    item.setTypes = []
    const sourceGrade = parsedById.get(Number(item.id))?.grade
    if (sourceGrade) item.grade = sourceGrade
  }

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
     * На вики у рецептов часто стоит No-grade, хотя рецепт создаёт A- или
     * B-вещь. Грейд берём у готового предмета, но только при точном совпадении
     * имени: иначе «Recipe: Steel» приклеился бы к Steel Sword и стал D.
     */
    const resultName = clean(result).toLowerCase()
    const made = targets.find(
      (target) => clean(target.name).toLowerCase() === resultName,
    )
    if (made?.grade) {
      item.grade = made.grade
      item.sub = made.grade
    }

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

/**
 * Куски оружия, которые упоминаются в рецептах, но ещё не попали в рынок.
 *
 * У большинства рецептов кусок уже лежит в базе. Исключение — детали
 * особого A-оружия (Sirra's Blade Edge, Barakiel's Axe Piece и т. п.):
 * их карточки не встречаются в дропе, поэтому без отдельного прохода
 * рецепт ссылался бы на несуществующий предмет.
 */
const WEAPON_PART_NAME = /(Blade|Edge|Piece|Head|Shaft|Stock|Body|String|Hilt|Handle|Tip|Frame|Fragment)$/i

function ensureWeaponParts() {
  const parts = new Map()
  for (const recipe of market.items) {
    if (recipe.kind !== 'recipe' && recipe.kind !== 'recipe-other') continue
    const owner = marketById.get(Number(recipe.targetId))
    if (!owner || owner.group !== 'Оружие') continue
    for (const ingredient of recipe.recipe?.ingredients ?? []) {
      const id = Number(ingredient.id)
      if (!Number.isFinite(id) || id === 57 || id === Number(recipe.id)) continue
      const name = clean(ingredient.name)
      if (!WEAPON_PART_NAME.test(name)) continue
      if (marketById.has(id)) continue
      const card = parsedById.get(id)
      if (!card || card.category !== 'other') continue
      const row = parts.get(id) ?? { card, owner, amount: 0 }
      row.amount = Math.max(row.amount, Number(ingredient.amount) || 0)
      parts.set(id, row)
    }
  }

  let added = 0
  for (const [id, row] of parts) {
    const { card, owner, amount } = row
    const item = {
      id,
      name: clean(card.name),
      grade: owner.grade || card.grade || 'NG',
      icon: localIcon(card.icon) || localIcon(card.panelIcon) || '',
      url: card.url ?? null,
      top: 'craft',
      group: 'Куски',
      sub: owner.grade || null,
      set: null,
      type: 'Weapon',
      kind: 'part',
      isRare: false,
      isEpic: false,
      target: owner.name,
      targetId: owner.id,
      weaponClass: owner.weaponClass ?? null,
      slot: owner.slot ?? null,
      setTypes: [],
      typeText: 'Крафт / Куски',
      amount: amount || null,
      source: 'ingredient',
      catalog: false,
      note: null,
    }
    market.items.push(item)
    marketById.set(item.id, item)
    added += 1
  }
  return added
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
  // Запечатанная вещь не часть сета: она лишь исходник для распечатанной.
  // Так же считает и интерфейс, поэтому счётчики сета не расходятся с карточкой.
  if (item.top === 'equipment' && isSealedName(item.name)) return false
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
      const variantCard = parsedById.get(id)
      const effectName = clean(crystal.additional)
      // Точное имя есть на странице варианта. Если её ещё не скачали,
      // собираем по образцу masterwork: «Родитель Эффект».
      const variantName =
        clean(variantCard?.name) ||
        `${parent.name} ${effectName || 'SA'}`.trim()
      const requirements = (crystal.requirements ?? [])
        .map((row) => ({
          id: row.id != null ? Number(row.id) : null,
          name: clean(row.name),
          amount: row.amount != null ? Number(row.amount) : null,
        }))
        .filter((row) => row.name && row.id !== parent.id)

      crystals.push({
        id,
        name: variantName,
        additional: effectName || null,
        icon: localIcon(variantCard?.icon) ?? localIcon(crystal.icon) ?? parent.icon,
        url: variantCard?.url ?? crystal.url ?? null,
        requirements,
      })
      variantIds.push(id)

      const variantAttack = weaponAttackFromCard(variantCard)
      const effect = {
        name: effectName || 'SA',
        // Название и описание берём со страницы самого варианта: в базе
        // masterwork оно точнее, чем собранное из названия родителя.
        description:
          cardEffectText(variantCard) || saDescriptions.get(effectName) || '',
      }
      const data = {
        name: variantName,
        grade: parent.grade,
        icon: localIcon(variantCard?.icon) ?? localIcon(crystal.icon) ?? parent.icon,
        url: variantCard?.url ?? crystal.url ?? null,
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
        atkPhys: variantAttack?.atkPhys ?? parent.atkPhys ?? null,
        atkMag: variantAttack?.atkMag ?? parent.atkMag ?? null,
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
const sealed = ensureSealedItems()
const unidentified = ensureUnidentifiedItems()

for (const item of market.items) {
  if (item.group === 'Оружие') copyWeaponData(item)
  else if (item.group === 'Броня') copyArmorData(item)
  else if (item.group === 'Бижутерия') copyJewelryData(item)
}

const recipesLinked = linkRecipeItems()
const weaponPartsAdded = ensureWeaponParts()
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

// Master Coin — донатная валюта сервера. В индекс рынка не входит, но
// показывается отдельной категорией «Донат» и отдельной серией «MC».
const MASTER_COIN = {
  id: 4037,
  name: 'Master Coin',
  grade: 'NG',
  icon: 'icons-mw/etc_11th_token.png',
  url: 'https://masterwork.wiki/lu4-gamma/item/4037-master-coin',
  top: 'donate',
  group: 'Донат',
  sub: null,
  set: null,
  type: 'Other',
  kind: 'currency',
  isRare: false,
  isEpic: false,
  target: null,
  targetId: null,
  weaponClass: null,
  slot: null,
  setTypes: [],
  typeText: 'Донат',
  amount: null,
  source: 'donate',
  catalog: false,
  note: 'Официальная валюта сервера: 10 Master Coins = 1 евро.',
}

function addMasterCoin() {
  const existing = marketById.get(MASTER_COIN.id)
  if (existing) {
    Object.assign(existing, MASTER_COIN)
    return existing
  }
  const item = { ...MASTER_COIN }
  market.items.push(item)
  marketById.set(item.id, item)
  return item
}

addMasterCoin()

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
  donate: topCounts.donate || 0,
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
console.log('  Донат:', topCounts.donate || 0)
console.log('SA-вариантов добавлено:', soulStats.added, 'обновлено:', soulStats.updated)
console.log('Тип брони восстановлен у кусков и рецептов:', craftTypes)
console.log('Запечатанных вещей добавлено:', sealed.added, 'обновлено:', sealed.updated)
console.log('Unidentified добавлено:', unidentified)
console.log('Редких бонусов оружия из поста:', rareWeaponEffects.size)
console.log('Рецептов добавлено:', recipesAdded, 'связано с предметами:', recipesLinked)
console.log('Кусков оружия добавлено:', weaponPartsAdded)
console.log(
  'Эпической бижутерии размечено:',
  epicJewelry.updated,
  'сетов убрано:',
  epicJewelry.setsRemoved,
)
console.log('Наборов:', market.sets.length)
