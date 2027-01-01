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

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const MARKET_PATH = join(ROOT, 'public/market.json')
const ITEMS_PATH = join(ROOT, 'public/items.json')
const PARSED_PATH = join(ROOT, 'data/masterwork/items/parsed.json')
const PARSED_DIR = join(ROOT, 'data/masterwork/items/parsed')
const ARMOR_PATH = join(ROOT, 'data/masterwork/posts/armor.json')
const JEWELRY_PATH = join(ROOT, 'data/masterwork/posts/jewelry.json')
const WEAPONS_PATH = join(ROOT, 'data/masterwork/posts/weapons.json')
const INCRUSTATIONS_PATH = join(ROOT, 'data/masterwork/posts/incrustations.json')
const RARE_WEAPONS_POST = join(ROOT, 'data/masterwork/posts/raw/553.txt')
const ICONS = join(ROOT, 'public/icons-mw')

const market = JSON.parse(readFileSync(MARKET_PATH, 'utf8'))
const items = JSON.parse(readFileSync(ITEMS_PATH, 'utf8')).items
const parsed = JSON.parse(readFileSync(PARSED_PATH, 'utf8'))
const armor = JSON.parse(readFileSync(ARMOR_PATH, 'utf8'))
const jewelry = JSON.parse(readFileSync(JEWELRY_PATH, 'utf8'))
const weapons = JSON.parse(readFileSync(WEAPONS_PATH, 'utf8')).items
const incrustations = existsSync(INCRUSTATIONS_PATH)
  ? JSON.parse(readFileSync(INCRUSTATIONS_PATH, 'utf8'))
  : { sets: [], items: [] }

const catalogById = new Map(items.map((item) => [Number(item.id), item]))
const parsedById = new Map(parsed.map((item) => [Number(item.id), item]))
const weaponById = new Map(weapons.map((item) => [Number(item.id), item]))
const marketById = new Map(market.items.map((item) => [Number(item.id), item]))

const clean = (value) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()

/** «Стоимость продажи NPC» из карточки вики: «52 500 аден» → 52500. */
const parseNpcPrice = (item) => {
  const stat = (item?.stats ?? []).find((row) =>
    /Стоимость продажи NPC/i.test(String(row?.name ?? '')),
  )
  if (!stat) return null
  const match = String(stat.value ?? '').match(/[\d\s\u00a0]+/)
  if (!match) return null
  const value = Number(match[0].replace(/[^\d]/g, ''))
  return Number.isFinite(value) && value > 0 ? value : null
}

/** «Кол-во кристаллов» из карточки вики: «2157» → 2157 (без заточки). */
const parseCrystalCount = (item) => {
  const stat = (item?.stats ?? []).find((row) =>
    /^Кол-во кристаллов$/i.test(String(row?.name ?? '').trim()),
  )
  if (!stat) return null
  const value = Number(String(stat.value ?? '').replace(/[^\d]/g, ''))
  return Number.isFinite(value) && value > 0 ? value : null
}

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

/**
 * Классы оружия из market.json → подписи типов из справочника персонажей.
 * Пишем прямо в market.json, чтобы разделы не восстанавливали тип по классу
 * каждый по-своему.
 */
const WEAPON_TYPE = {
  Посохи: 'Магические посохи',
  Другое: 'Другое',
  'Двуручные посохи': 'Двуручные посохи',
  Мечи: 'Мечи',
  Топоры: 'Топоры',
  Кинжалы: 'Кинжалы',
  Луки: 'Луки',
  'Двуручные мечи': 'Двуручные мечи',
  Кастеты: 'Кастеты',
  Копья: 'Копья',
  'Парные мечи': 'Парные мечи',
  'Магические кинжалы': 'Магические кинжалы',
  'Парные кинжалы': 'Парные кинжалы',
  'Магические мечи': 'Магические мечи',
  'Парные топоры': 'Парные топоры',
  'Двуручные топоры': 'Двуручные топоры',
}

/** Классы, которые занимают обе руки. Парные дополнительно получают dual. */
const TWO_HANDED = new Set([
  'Двуручные посохи',
  'Луки',
  'Двуручные мечи',
  'Кастеты',
  'Копья',
  'Парные мечи',
  'Парные кинжалы',
  'Парные топоры',
  'Двуручные топоры',
])
const DUAL = new Set(['Парные мечи', 'Парные кинжалы', 'Парные топоры'])

function applyWeaponType(item) {
  const weaponClass = item.weaponClass
  if (!weaponClass) return
  const weaponType = WEAPON_TYPE[weaponClass]
  if (weaponType) item.weaponType = weaponType
  if (TWO_HANDED.has(weaponClass)) item.twoHanded = true
  if (DUAL.has(weaponClass)) item.dual = true
  if (/^Парн/.test(String(weaponClass))) {
    item.twoHanded = true
    item.dual = true
  }
}

function isPairedWeapon(item) {
  return /^Парн/.test(String(item?.weaponClass ?? ''))
}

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

  applyWeaponType(item)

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

/**
 * Эффекты олимпиадных аксессуаров.
 *
 * У них нет редкой версии: бонус «Только для Олимпиады» относится к самой
 * вещи. В старом справочнике он лежал в rareEffect/rareEffects, и без
 * переноса карточка на рынке оставалась без описания эффекта.
 */
const OLYMPIAD_ACCESSORY_IDS = [6834, 6835, 6837, 6838, 6839, 6841]

function copyOlympiadAccessoryEffects() {
  const same = (a, b) =>
    clean(a?.name) === clean(b?.name) &&
    clean(a?.description) === clean(b?.description)
  let updated = 0
  for (const id of OLYMPIAD_ACCESSORY_IDS) {
    const item = marketById.get(id)
    const source = catalogById.get(id)
    if (!item || !source) continue
    let changed = false
    if (source.rareEffect && !same(item.rareEffect, source.rareEffect)) {
      item.rareEffect = { ...source.rareEffect }
      changed = true
    }
    if (Array.isArray(source.rareEffects) && source.rareEffects.length) {
      const list = source.rareEffects.map((effect) => ({ ...effect }))
      const current = item.rareEffects ?? []
      const differs =
        current.length !== list.length ||
        list.some((effect, index) => !same(current[index], effect))
      if (differs) {
        item.rareEffects = list
        changed = true
      }
    }
    if (changed) updated += 1
  }
  return updated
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
      if (/Reagent Cache/i.test(String(item.name))) {
        item.sub = 'Сундуки'
      } else {
        const tier = String(item.name).match(/Tier\s+([A-Z])/i)?.[1]?.toUpperCase()
        item.sub = tier ? `Tier ${tier}` : item.sub ?? null
      }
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
  const out = {
    level: recipe.level ?? null,
    mp: recipe.mp ?? null,
    successRate: recipe.successRate ?? null,
    ingredients: (recipe.ingredients ?? []).map(recipeLink).filter(Boolean),
    result: recipe.result
      ? { ...recipeLink({ ...recipe.result, amount: recipe.result.amount ?? 1 }) }
      : null,
  }
  if (recipe.rareChance != null) out.rareChance = Number(recipe.rareChance)
  if (recipe.rareResult) {
    out.rareResult = recipeLink({ ...recipe.rareResult, amount: recipe.rareResult.amount ?? 1 })
  }
  return out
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
 * Инкрустации брони A-грейда (пост 803 + поиск предметов с item_crystal_type=4).
 *
 * У каждого из 12 комплектов (Tallum / Dark Crystal / Nightmare / Majestic ×
 * magic / light / heavy) инкрустируется одна вещь комплекта. Для неё есть
 * 8–10 опций, у каждой — уровни 1–2 с бонусами и умением из поста 803.
 * В поиске вики лежат ещё уровни 3 и редкий вариант Foundation, поэтому на
 * каждый уровень приходится два предмета: обычный и Foundation.
 *
 * Сами предметы получают `kind: 'inlay'`, ссылку на сет и описание опции в
 * `inlay`. Бонусы опций лежат один раз на комплекте в `set.inlays`, чтобы не
 * дублировать их в каждом из 624 предметов. Характеристики брони, цена NPC и
 * количество кристаллов берутся у базовой вещи комплекта: карточки вики у
 * инкрустаций те же, меняются только защита и (у магических T1) бонус MP.
 */
function ensureInlayItems() {
  let added = 0
  let updated = 0
  let sets = 0

  const setDataById = new Map()
  for (const data of incrustations.sets ?? []) {
    const marketSetId = `set-${data.setId}`
    const target =
      market.sets.find((set) => set.id === marketSetId || set.id === data.setId) ??
      market.sets.find(
        (set) =>
          set.group === 'Броня' &&
          set.name === data.setName &&
          set.types?.includes(data.type),
      )
    if (!target) continue
    target.inlays = {
      base: data.base,
      baseId: Number(data.baseId),
      options: (data.options ?? []).map((option) => ({
        name: option.name,
        group: option.group ?? null,
        option: option.option ?? null,
        classes: option.classes ?? [],
        levels: option.levels ?? [],
      })),
    }
    setDataById.set(data.setId, { ...data, marketSet: target })
    sets += 1
  }

  for (const entry of incrustations.items ?? []) {
    const setData = setDataById.get(entry.setId)
    if (!setData) continue
    const baseItem = marketById.get(Number(entry.baseId))
    const id = Number(entry.id)
    if (!Number.isFinite(id)) continue
    const data = {
      id,
      name: clean(entry.name),
      grade: 'A',
      icon: baseItem?.icon || localIcon(entry.icon) || '',
      url: entry.url ?? null,
      top: 'equipment',
      group: 'Броня',
      sub: 'A',
      set: setData.setName,
      type: 'Armor',
      kind: 'inlay',
      isRare: Boolean(entry.foundation),
      isEpic: false,
      target: null,
      targetId: null,
      weaponClass: null,
      slot: baseItem?.slot ?? 'chest',
      setTypes: [setData.type],
      typeText: baseItem?.typeText || `Броня / ${baseItem?.slot ?? 'chest'}`,
      amount: null,
      source: 'inlay',
      catalog: false,
      note: null,
      inlay: {
        setId: setData.setId,
        base: entry.base,
        baseId: Number(entry.baseId),
        option: entry.option,
        group: entry.group ?? null,
        optionIndex: Number(entry.optionIndex) || 0,
        level: Number(entry.level),
        foundation: Boolean(entry.foundation),
      },
    }
    for (const key of [
      'armorItemType',
      'armorType',
      'fullbody',
      'npcPrice',
      'crystalCount',
    ]) {
      if (baseItem?.[key] != null) data[key] = baseItem[key]
    }
    if (entry.physDef != null) data.physDef = Number(entry.physDef)
    if (entry.mpIncrease != null) data.mpIncrease = Number(entry.mpIncrease)
    else if (baseItem?.mpIncrease != null) data.mpIncrease = baseItem.mpIncrease
    // Бонусы 3-го уровня в посте 803 не описаны, поэтому пока скрываем
    // такие предметы из витрины (в market.json они остаются для будущего).
    if (Number(entry.level) === 3) {
      data.hidden = true
      data.hiddenReason = 'Инкрустации 3-го уровня пока скрыты'
    }

    const existing = marketById.get(id)
    if (existing) {
      for (const key of Object.keys(existing)) {
        if (!(key in data)) delete existing[key]
      }
      Object.assign(existing, data)
      updated += 1
    } else {
      market.items.push(data)
      marketById.set(id, data)
      added += 1
    }
  }

  return { added, updated, sets, hiddenLv3: (incrustations.items ?? []).filter((item) => Number(item.level) === 3).length }
}

/**
 * Добавляет в рынок страницы рецептов, которых там ещё нет.
 *
 * Рецепт — такой же предмет: у него своя страница, цена и история. Раньше
 * карточка рецепта попадала в рынок только если её успел увидеть другой
 * сборщик, и у половины брони рецептов в разделе не было.
 */
/**
 * Подтягивает локальные иконки в уже сохранённый состав рецепта.
 *
 * Ингредиент мог быть сохранён, когда его иконка ещё не лежала в
 * public/icons-mw: тогда в составе осталась ссылка на вики. Со временем
 * файл появился — заменяем ссылку, чтобы карточка не зависела от сети.
 */
function syncRecipeIcons(current, fresh) {
  let changed = false
  const syncList = (links, freshLinks) => {
    if (!Array.isArray(links) || !Array.isArray(freshLinks)) return
    for (const link of links) {
      if (!link) continue
      const match =
        freshLinks.find((f) => f && f.id === link.id && f.name === link.name) ||
        freshLinks.find((f) => f && f.name === link.name)
      if (!match?.icon) continue
      const local = localIcon(match.icon)
      if (local && local !== link.icon) {
        link.icon = local
        changed = true
      }
    }
  }
  syncList(current.ingredients, fresh.ingredients)
  if (current.result && fresh.result) {
    const local = localIcon(fresh.result.icon)
    if (local && local !== current.result.icon) {
      current.result.icon = local
      changed = true
    }
  }
  return changed
}

function ensureRecipeItems() {
  let added = 0
  let updated = 0
  for (const card of parsed) {
    if (!/^Recipe:/i.test(card.name) || !card.recipe) continue
    const recipe = recipeForMarket(card.recipe)
    const existing = marketById.get(Number(card.id))
    if (existing) {
      // Страница рецепта уже могла попасть в рынок без состава (например,
      // рецепты свитков опыта алхимии): дописываем рецепт из карточки вики.
      if (
        (existing.kind === 'recipe' || existing.kind === 'recipe-other') &&
        !existing.recipe
      ) {
        existing.recipe = recipe
        updated += 1
      } else if (
        (existing.kind === 'recipe' || existing.kind === 'recipe-other') &&
        existing.recipe
      ) {
        if (syncRecipeIcons(existing.recipe, recipe)) updated += 1
        const rareBefore = JSON.stringify([
          existing.recipe.rareChance ?? null,
          existing.recipe.rareResult ?? null,
        ])
        if (recipe.rareChance != null) existing.recipe.rareChance = recipe.rareChance
        else delete existing.recipe.rareChance
        if (recipe.rareResult) existing.recipe.rareResult = recipe.rareResult
        else delete existing.recipe.rareResult
        if (
          JSON.stringify([
            existing.recipe.rareChance ?? null,
            existing.recipe.rareResult ?? null,
          ]) !== rareBefore
        ) {
          updated += 1
        }
        const local = localIcon(card.icon) || localIcon(card.panelIcon)
        if (local?.startsWith('icons-mw/') && existing.icon !== local) {
          existing.icon = local
          updated += 1
        }
      }
      continue
    }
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
      recipe,
    }
    market.items.push(item)
    marketById.set(item.id, item)
    added += 1
  }
  return { added, updated }
}

/**
 * Недостающие ингредиенты алхимии.
 *
 * В рецептах алхимии встречаются предметы, которых нет в рынке (Gilded
 * Bundling Wax, Blank Ascension Codex I–V и т. п.). Без них рецепт нельзя
 * посчитать в «Возможностях», а в карточке они висят «Без цены». Берём
 * название, иконку, ссылку и Tier из ссылки рецепта на вики.
 */
function ensureAlchemyItems() {
  const references = new Map()
  const isAdena = (link) =>
    (link.id != null && Number(link.id) === 57) || /^adena$/i.test(String(link.name ?? ''))
  for (const card of parsed) {
    const variants = [card.recipe, ...(card.recipeVariants ?? [])]
    for (const recipe of variants) {
      if (!recipe?.result || recipe.result.id == null) continue
      const resultItem = marketById.get(Number(recipe.result.id))
      const resultTop =
        resultItem?.top ??
        (card.category === 'alchemy' || card.category === 'scroll' ? 'alchemy' : null)
      if (resultTop !== 'alchemy') continue
      for (const link of recipe.ingredients ?? []) {
        if (!link || link.id == null || isAdena(link)) continue
        const id = Number(link.id)
        const existing = marketById.get(id)
        if (existing) {
          // Ингредиент уже в рынке, но иконка могла остаться ссылкой на вики:
          // если локальная копия появилась позже, подставляем её.
          const local = localIcon(link.icon)
          if (local?.startsWith('icons-mw/') && existing.icon !== local) {
            existing.icon = local
          }
          continue
        }
        if (references.has(id)) continue
        references.set(id, link)
      }
    }
  }
  let added = 0
  for (const [id, link] of references) {
    const tier = clean(link.additional)
    if (!tier) continue
    const isNew = upsertMarketItem({
      id,
      name: clean(link.name),
      grade: link.grade || 'NG',
      icon: localIcon(link.icon) || '',
      url: link.url ?? null,
      top: 'alchemy',
      group: 'Алхимия',
      sub: tier,
      set: null,
      type: null,
      kind: 'alchemy',
      isRare: false,
      isEpic: false,
      target: null,
      targetId: null,
      weaponClass: null,
      slot: null,
      setTypes: [],
      typeText: 'Алхимия',
      amount: null,
      source: { page: link.url ?? null, scrapedAt: '2026-12-26T12:00:00.000Z' },
      catalog: false,
      note: null,
    })
    if (isNew) added += 1
  }
  return added
}

/**
 * Предметы алхимии, которые получаются из рецептов, но которых ещё нет в
 * рынке. Вики отдаёт страницу-рецепт и страницу результата; без самого
 * предмета рецепт не к чему привязать (например, новые Potion of Shadows
 * Tier C/B/A).
 */
function ensureAlchemyProducts() {
  let added = 0
  for (const card of parsed) {
    if (!/^Recipe:/i.test(card.name) || !card.recipe?.result?.id) continue
    if (!/^Alchemy recipe/i.test(card.description || '')) continue
    const resultId = Number(card.recipe.result.id)
    if (marketById.has(resultId)) continue
    const product = parsedById.get(resultId)
    if (!product) continue
    const item = {
      id: resultId,
      name: clean(product.name),
      grade: product.grade || 'NG',
      icon: localIcon(product.icon) || localIcon(product.panelIcon) || '',
      url: product.url ?? card.recipe.result.url ?? null,
      top: 'alchemy',
      group: 'Алхимия',
      sub: null,
      set: null,
      type: null,
      kind: 'alchemy',
      isRare: false,
      isEpic: false,
      target: null,
      targetId: null,
      weaponClass: null,
      slot: null,
      setTypes: [],
      typeText: 'Алхимия',
      amount: null,
      source: {
        page: product.url ?? null,
        scrapedAt: product.sources?.scrapedAt || new Date().toISOString(),
      },
      catalog: false,
      note: null,
    }
    restructure(item)
    market.items.push(item)
    marketById.set(item.id, item)
    added += 1
  }
  return added
}

/**
 * Рецепты алхимии на самих предметах.
 *
 * У алхимии нет сетов, поэтому linkRecipeItems не связывает рецепт с готовым
 * предметом. Переносим рецепт страницы-рецепта на её результат: тогда в
 * карточке предмета появляется блок «Крафт», а «Возможности» видят тот же
 * рецепт с настоящим id для кнопки «В крафт».
 */
function attachAlchemyRecipes() {
  const withSource = (source, recipe) => ({
    ...recipe,
    source: { id: source.id, name: source.name, url: source.url ?? null },
  })
  const signature = (recipe) =>
    [
      recipe.result?.id ?? '',
      recipe.result?.name ?? '',
      recipe.successRate ?? 100,
      (recipe.ingredients ?? [])
        .map((link) => `${link.id ?? link.name}:${link.amount ?? 1}`)
        .sort()
        .join(','),
    ].join('|')

  const byOutput = new Map()
  for (const item of market.items) {
    if (item.hidden) continue
    if (item.kind !== 'recipe' && item.kind !== 'recipe-other') continue
    if (item.recipe?.result?.id == null) continue
    const output = marketById.get(Number(item.recipe.result.id))
    if (!output || output.top !== 'alchemy') continue
    const list = byOutput.get(output.id) ?? []
    list.push(withSource(item, item.recipe))
    byOutput.set(output.id, list)
  }

  let attached = 0
  for (const [outputId, incoming] of byOutput) {
    const target = marketById.get(outputId)
    if (!target || target.top !== 'alchemy') continue
    const before = JSON.stringify([target.recipe ?? null, target.recipeVariants ?? null])
    const merged = new Map()
    for (const recipe of [target.recipe, ...(target.recipeVariants ?? [])].filter(Boolean)) {
      merged.set(signature(recipe), recipe)
    }
    for (const recipe of incoming) {
      // Страница рецепта — источник истины: она несёт source и локальные
      // иконки состава, поэтому заменяем ею прежнюю копию с тем же составом.
      merged.set(signature(recipe), recipe)
    }
    const list = [...merged.values()].sort(
      (a, b) =>
        (b.successRate ?? 0) - (a.successRate ?? 0) ||
        (a.source?.id ?? 0) - (b.source?.id ?? 0),
    )
    target.recipe = list[0]
    if (list.length > 1) target.recipeVariants = list.slice(1)
    else delete target.recipeVariants
    if (JSON.stringify([target.recipe ?? null, target.recipeVariants ?? null]) !== before) {
      attached += 1
    }
  }
  return attached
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
    const bonuses = []
    if (block) {
      const rows = block[1]
        .replace(/<[^>]+>/g, '\n')
        .split(/\n\s*\n/)
        .map((line) => clean(line))
        .filter(Boolean)
      for (const line of rows) {
        // На карточке Zaken's Earring после эффектов идёт примечание без
        // закрывающего тега </Effects> — это не бонус, в карточку не берём.
        if (/^Only one effect\b/i.test(line)) break
        bonuses.push(line)
      }
    }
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
  if (item.kind === 'inlay') return 'inlay'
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

    const rows = market.items.filter(
      (item) => !item.hidden && setMatchesItem(set, item),
    )
    const basePieces = rows.filter((item) => kindBucket(item) === 'base').map((item) => item.id)
    const rareCount = rows.filter((item) => kindBucket(item) === 'rare').length
    const inlayCount = rows.filter((item) => kindBucket(item) === 'inlay').length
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
    set.inlayCount = inlayCount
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
      applyWeaponType(data)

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

// ------------------------------------------------- парное оружие и +4

const PLUS4_ID_OFFSET = 1_000_000

const individualCardCache = new Map()
function individualCard(id) {
  const key = Number(id)
  if (individualCardCache.has(key)) return individualCardCache.get(key)
  const path = join(PARSED_DIR, `${key}.json`)
  let card = null
  if (existsSync(path)) {
    try {
      card = JSON.parse(readFileSync(path, 'utf8'))
    } catch {
      card = null
    }
  }
  individualCardCache.set(key, card)
  return card
}

function statNumber(value) {
  const match = String(value ?? '').match(/-?\d+(?:[.,]\d+)?/)
  return match ? Number(match[0].replace(',', '.')) : null
}

/** Физ. и маг. атака на +4 из таблицы заточки карточки предмета. */
function weaponPlus4Stats(card) {
  const headers = card?.enchant?.headers ?? []
  const rows = card?.enchant?.rows ?? []
  const row = rows.find((cells) => String(cells?.[0] ?? '').trim() === '+4')
  if (!row) return null
  const physIdx = headers.findIndex((header) => /Физ\.\s*Атк/i.test(String(header)))
  const magIdx = headers.findIndex((header) => /Маг\.\s*Атк/i.test(String(header)))
  const atkPhys = physIdx >= 0 ? statNumber(row[physIdx]) : null
  const atkMag = magIdx >= 0 ? statNumber(row[magIdx]) : null
  return atkPhys != null || atkMag != null ? { atkPhys, atkMag } : null
}

/** «Предметное» — предметное умение с карточки, а не редкий эффект. */
function withoutItemSkill(effects) {
  return (effects ?? []).filter((effect) => clean(effect?.name) !== 'Предметное')
}

/**
 * Чистит rareEffects оружия от «Предметное» и дописывает Earth базе
 * Yaksa Mace*Yaksa Mace (в weapons.json у неё только «Предметное», а
 * редкий вариант — Yaksa Mace*Yaksa Mace - Earth).
 */
function cleanWeaponRareEffects() {
  let changed = 0
  for (const item of market.items) {
    if (item.top !== 'equipment' || item.group !== 'Оружие') continue
    if (Array.isArray(item.rareEffects)) {
      const filtered = withoutItemSkill(item.rareEffects)
      if (filtered.length !== item.rareEffects.length) {
        item.rareEffects = filtered
        changed += 1
      }
    }
    if (clean(item.rareEffect?.name) === 'Предметное') {
      item.rareEffect = item.rareEffects?.[0] ?? null
      changed += 1
    }
  }

  const yaksa = marketById.get(34903)
  if (yaksa && isPairedWeapon(yaksa)) {
    const list = Array.isArray(yaksa.rareEffects) ? yaksa.rareEffects.slice() : []
    if (!list.some((effect) => clean(effect?.name) === 'Earth')) {
      list.push({ name: 'Earth', description: 'Max HP +10%.' })
      yaksa.rareEffects = list
      changed += 1
    }
  }
  return changed
}

/**
 * Редкие варианты парного оружия: 16 карточек из individual parsed.
 * В агрегате parsed.json их нет, а в рынке у них дочерних записей не было.
 * Добавляем только те, у которых база уже есть в рынке.
 */
function ensurePairedRareVariants() {
  const pairedBases = market.items.filter(
    (item) =>
      item.top === 'equipment' &&
      item.group === 'Оружие' &&
      item.kind === 'base' &&
      isPairedWeapon(item),
  )
  const baseByName = new Map(pairedBases.map((base) => [base.name, base]))
  const candidates = []

  for (const file of readdirSync(PARSED_DIR)) {
    if (!/^\d+\.json$/.test(file)) continue
    const id = Number(file.slice(0, -5))
    if (parsedById.has(id)) continue
    const card = individualCard(id)
    if (!card) continue
    const match = clean(card.name).match(/^(.*\S)\s+-\s+([A-Za-z][A-Za-z ']+)$/)
    if (!match) continue
    const base = baseByName.get(clean(match[1]))
    if (!base) continue
    const effectName = clean(match[2])
    const baseEffect = withoutItemSkill(base.rareEffects).find(
      (effect) => clean(effect.name) === effectName,
    )
    const post = rareWeaponEffects.get(clean(card.name))
    if (!baseEffect && !post) continue
    candidates.push({ id, card, base, effectName, baseEffect, post })
  }

  candidates.sort((a, b) => a.id - b.id)
  let added = 0
  let updated = 0
  for (const { id, card, base, effectName, baseEffect, post } of candidates) {
    const description = clean(baseEffect?.description || post?.effect || '')
    const effect = { name: effectName, description }
    const attack = weaponAttackFromCard(card)
    const data = {
      id,
      name: clean(card.name),
      grade: card.grade || base.grade || null,
      icon: localIcon(card.icon) || localIcon(card.panelIcon) || base.icon,
      url: card.url ?? null,
      top: 'equipment',
      group: 'Оружие',
      sub: card.grade || base.sub || null,
      set: null,
      type: 'Weapon',
      kind: 'rare',
      isRare: true,
      isEpic: false,
      target: base.name,
      targetId: base.id,
      weaponClass: base.weaponClass ?? null,
      slot: base.slot ?? 'r_hand',
      setTypes: [],
      typeText: `Оружие / ${base.weaponClass ?? 'Оружие'} / ${base.slot ?? 'r_hand'}`,
      amount: null,
      source: 'rare',
      catalog: false,
      note: null,
      atkPhys: attack?.atkPhys ?? base.atkPhys ?? null,
      atkMag: attack?.atkMag ?? base.atkMag ?? null,
      saEffects: [],
      rareEffect: effect,
      rareEffects: [effect],
      enchantBonuses: base.enchantBonuses?.length
        ? base.enchantBonuses.map((bonus) => ({ ...bonus }))
        : [],
    }
    applyWeaponType(data)

    const existing = marketById.get(id)
    if (existing) {
      Object.assign(existing, data)
      updated += 1
    } else {
      market.items.push(data)
      marketById.set(id, data)
      added += 1
    }
  }
  return { added, updated, found: candidates.length }
}

/**
 * Синтетические +4-варианты парного оружия для отслеживания цен:
 * по одному на каждую обычную базу и на каждого редкого ребёнка.
 * ID лежат вне диапазона реальных предметов (1_000_000 + id родителя).
 */
function ensurePairedPlus4Variants() {
  const parents = market.items.filter(
    (item) =>
      item.top === 'equipment' &&
      item.group === 'Оружие' &&
      isPairedWeapon(item) &&
      (item.kind === 'base' ||
        (item.kind === 'rare' &&
          item.targetId != null &&
          Boolean(marketById.get(Number(item.targetId))) &&
          isPairedWeapon(marketById.get(Number(item.targetId))))),
  )
  let added = 0
  let updated = 0

  for (const parent of parents) {
    const id = PLUS4_ID_OFFSET + Number(parent.id)
    const stats = weaponPlus4Stats(individualCard(parent.id))
    const isRare = parent.kind === 'rare'
    const data = {
      id,
      name: `${parent.name} +4`,
      grade: parent.grade ?? null,
      icon: parent.icon ?? '',
      url: parent.url ?? null,
      top: 'equipment',
      group: 'Оружие',
      sub: parent.sub ?? null,
      set: null,
      type: 'Weapon',
      kind: 'plus4',
      isRare,
      isEpic: false,
      target: parent.name,
      targetId: parent.id,
      weaponClass: parent.weaponClass ?? null,
      slot: parent.slot ?? 'r_hand',
      setTypes: [],
      typeText: parent.typeText ?? 'Оружие',
      amount: null,
      source: 'plus4',
      catalog: false,
      note: 'Заточка +4',
      atkPhys: stats?.atkPhys ?? parent.atkPhys ?? null,
      atkMag: stats?.atkMag ?? parent.atkMag ?? null,
      saEffects: [],
      enchantBonuses: parent.enchantBonuses?.length
        ? parent.enchantBonuses.map((bonus) => ({ ...bonus }))
        : [],
    }
    if (isRare) {
      data.rareEffect = parent.rareEffect ?? null
      data.rareEffects = parent.rareEffects?.length
        ? parent.rareEffects.map((effect) => ({ ...effect }))
        : parent.rareEffect
          ? [{ ...parent.rareEffect }]
          : []
    }
    applyWeaponType(data)

    const existing = marketById.get(id)
    if (existing) {
      Object.assign(existing, data)
      updated += 1
    } else {
      market.items.push(data)
      marketById.set(id, data)
      added += 1
    }
  }
  return { added, updated, total: parents.length }
}

// ------------------------------------------------------------------- main

// Relic of the Saints (310) на вики — оружие NG, а не чертёж.
function fixRelicOfTheSaints() {
  const item = marketById.get(310)
  if (!item) return false
  Object.assign(item, {
    top: 'equipment',
    group: 'Оружие',
    sub: 'NG',
    set: null,
    type: 'Weapon',
    kind: 'base',
    isRare: false,
    isEpic: false,
    target: null,
    targetId: null,
    weaponClass: 'Другое',
    slot: 'r_hand',
    setTypes: [],
    typeText: 'Оружие / Другое / r_hand',
    atkPhys: 19,
    atkMag: 22,
    catalog: true,
    note: null,
  })
  applyWeaponType(item)
  return true
}

/**
 * Эпическая бижутерия из каталога попадает в рынок отдельной карточкой.
 * Раньше четыре предмета уже лежали в market.json, а новые карточки вики
 * (например Zaken's Earring) добавляются сюда, чтобы не править рынок руками.
 */
function ensureEpicJewelryItems() {
  let added = 0
  for (const source of items) {
    if (!source.epic || source.type !== 'Jewelry') continue
    const id = Number(source.id)
    if (!id || marketById.has(id)) continue
    const grade = source.gradeName || 'C'
    const item = {
      id,
      name: clean(source.name),
      grade,
      icon: source.icon || '',
      url: source.url ?? null,
      top: 'equipment',
      group: 'Бижутерия',
      sub: grade,
      set: null,
      type: 'Jewelry',
      kind: 'base',
      isRare: false,
      isEpic: true,
      target: null,
      targetId: null,
      weaponClass: null,
      slot: source.slot ?? null,
      setTypes: [],
      typeText: `Бижутерия / ${source.slot ?? ''}`,
      amount: null,
      source: 'catalog',
      catalog: true,
      note: null,
      mDef: source.mDef ?? null,
      ...(source.mpIncrease != null ? { mpIncrease: source.mpIncrease } : {}),
      jewelryType: source.jewelryType ?? null,
      epicBonuses: [],
    }
    market.items.push(item)
    marketById.set(id, item)
    added += 1
  }
  return added
}

for (const item of market.items) {
  restructure(item)
}

const relicFixed = fixRelicOfTheSaints()
const epicJewelryAdded = ensureEpicJewelryItems()
const recipesAdded = ensureRecipeItems()
const sealed = ensureSealedItems()
const unidentified = ensureUnidentifiedItems()

for (const item of market.items) {
  if (item.group === 'Оружие') copyWeaponData(item)
  else if (item.group === 'Броня') copyArmorData(item)
  else if (item.group === 'Бижутерия') copyJewelryData(item)
}

const cleanedEffects = cleanWeaponRareEffects()
const olympiadEffects = copyOlympiadAccessoryEffects()
const pairedRare = ensurePairedRareVariants()
const pairedPlus4 = ensurePairedPlus4Variants()

const recipesLinked = linkRecipeItems()
const alchemyItemsAdded = ensureAlchemyItems()
const alchemyProductsAdded = ensureAlchemyProducts()
const alchemyRecipesAttached = attachAlchemyRecipes()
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
  sub: 'Валюта',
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

/**
 * Ручные предметы рынка, которых нет в каталоге и дроп-базе.
 *
 * Данные сверены с карточками вики Masterwork (Lu4: Gamma) 21.12.2026:
 *  - рунные коробки — донат, подкатегория «Руны»;
 *  - сундуки реагентов — алхимия, подкатегория «Сундуки»;
 *  - Proof of Loyalty — расходники, группа «Другое».
 */
const WIKI_SCRAPED_AT = '2026-12-21T12:00:00.000Z'

const DONATE_RUNE_BOXES = [
  {
    id: 39904,
    name: 'Box with Rune of EXP & SP +15% for 60 minutes',
    icon: 'icons-mw/box_with_rune_exp_15.png',
    url: 'https://masterwork.wiki/lu4-gamma/item/39904-box-with-rune-of-exp-sp-15-for-60-minutes',
    note: 'При открытии даёт личную руну на 60 минут: EXP +15%, SP +15%. Срок руны идёт и вне игры.',
  },
  {
    id: 39905,
    name: 'Box with Rune of EXP & SP +15% for 5 hours',
    icon: 'icons-mw/box_with_rune_exp_15.png',
    url: 'https://masterwork.wiki/lu4-gamma/item/39905-box-with-rune-of-exp-sp-15-for-5-hours',
    note: 'При открытии даёт личную руну на 5 часов: EXP +15%, SP +15%. Срок руны идёт и вне игры.',
  },
  {
    id: 39906,
    name: 'Box with Rune of EXP & SP +25% for 60 minutes',
    icon: 'icons-mw/box_with_rune_exp_25.png',
    url: 'https://masterwork.wiki/lu4-gamma/item/39906-box-with-rune-of-exp-sp-25-for-60-minutes',
    note: 'При открытии даёт личную руну на 60 минут: EXP +25%, SP +25%. Срок руны идёт и вне игры.',
  },
  {
    id: 39907,
    name: 'Box with Rune of EXP & SP +25% for 5 hours',
    icon: 'icons-mw/box_with_rune_exp_25.png',
    url: 'https://masterwork.wiki/lu4-gamma/item/39907-box-with-rune-of-exp-sp-25-for-5-hours',
    note: 'При открытии даёт личную руну на 5 часов: EXP +25%, SP +25%. Срок руны идёт и вне игры.',
  },
]

const ALCHEMY_CACHES = [
  {
    id: 39455,
    name: 'Ashen Reagent Cache Tier D',
    icon: 'icons-mw/unrefined_reagent_box_d.png',
    url: 'https://masterwork.wiki/lu4-gamma/item/39455-ashen-reagent-cache',
    note: 'Запечатанный сундук с реагентами Tier D: Cinder Dust (24%), Mire Resin (24%), Pale Ichor (24%), Bitter Salt (14%), Red Caustic (14%).',
  },
  {
    id: 39456,
    name: 'Argent Reagent Cache Tier C',
    icon: 'icons-mw/unrefined_reagent_box_c.png',
    url: 'https://masterwork.wiki/lu4-gamma/item/39456-argent-reagent-cache',
    note: 'Запечатанный сундук с реагентами Tier C: Argent Dust (24%), Verdigris Resin (24%), Glass Ichor (24%), Mercurial Salt (14%), Pale Vitriol (14%).',
  },
  {
    id: 39457,
    name: 'Lunar Reagent Cache Tier B',
    icon: 'icons-mw/unrefined_reagent_box_b.png',
    url: 'https://masterwork.wiki/lu4-gamma/item/39457-lunar-reagent-cache',
    note: 'Запечатанный сундук с реагентами Tier B: Moonstone Sliver (24%), Night Resin (24%), Umbral Bile (24%), Quicksilver Bead (14%), Sulfur Bloom (14%).',
  },
  {
    id: 39458,
    name: 'Gilded Reagent Cache Tier A',
    icon: 'icons-mw/unrefined_reagent_box_a.png',
    url: 'https://masterwork.wiki/lu4-gamma/item/39458-gilded-reagent-cache',
    note: 'Запечатанный сундук с реагентами Tier A: Gilt Flake (24%), Auric Cinder (24%), Dusk Resin (24%), Gilding Salt (14%), Black Mercury (14%).',
  },
  {
    id: 39459,
    name: 'Aetheric Reagent Cache Tier M',
    icon: 'icons-mw/unrefined_reagent_box_m.png',
    url: 'https://masterwork.wiki/lu4-gamma/item/39459-aetheric-reagent-cache',
    note: 'Запечатанный сундук с реагентами Tier M: Aether Ash (24%), Ghostlight Filament (24%), Veil Resin (24%), Void Salt (14%), Aether Mercury (14%).',
  },
]

const PROOF_OF_LOYALTY = {
  id: 9910,
  name: 'Proof of Loyalty',
  grade: 'NG',
  icon: 'icons-mw/etc_broken_crystal_red_i00.png',
  url: 'https://masterwork.wiki/lu4-gamma/item/9910-proof-of-loyalty',
  top: 'consumable',
  group: 'Другое',
  sub: null,
  set: null,
  type: null,
  kind: 'material',
  isRare: false,
  isEpic: false,
  target: null,
  targetId: null,
  weaponClass: null,
  slot: null,
  setTypes: [],
  typeText: 'Другое',
  amount: null,
  source: { page: 'https://masterwork.wiki/lu4-gamma/item/9910-proof-of-loyalty', scrapedAt: WIKI_SCRAPED_AT },
  catalog: false,
  note: 'Нужен для повышения уровня клана и изучения клановых умений.',
}

function upsertMarketItem(data) {
  const id = Number(data.id)
  const existing = marketById.get(id)
  if (existing) {
    Object.assign(existing, data)
    return false
  }
  const item = { ...data }
  market.items.push(item)
  marketById.set(id, item)
  return true
}

function ensureManualMarketItems() {
  let added = 0
  for (const box of DONATE_RUNE_BOXES) {
    const isNew = upsertMarketItem({
      id: box.id,
      name: box.name,
      grade: 'NG',
      icon: box.icon,
      url: box.url,
      top: 'donate',
      group: 'Донат',
      sub: 'Руны',
      set: null,
      type: 'Other',
      kind: 'box',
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
      note: box.note,
    })
    if (isNew) added += 1
  }
  for (const cache of ALCHEMY_CACHES) {
    const isNew = upsertMarketItem({
      id: cache.id,
      name: cache.name,
      grade: 'NG',
      icon: cache.icon,
      url: cache.url,
      top: 'alchemy',
      group: 'Алхимия',
      sub: 'Сундуки',
      set: null,
      type: null,
      kind: 'container',
      isRare: false,
      isEpic: false,
      target: null,
      targetId: null,
      weaponClass: null,
      slot: null,
      setTypes: [],
      typeText: 'Алхимия',
      amount: null,
      source: { page: cache.url, scrapedAt: WIKI_SCRAPED_AT },
      catalog: false,
      note: cache.note,
    })
    if (isNew) added += 1
  }
  if (upsertMarketItem(PROOF_OF_LOYALTY)) added += 1
  return added
}

const manualMarketAdded = ensureManualMarketItems()

/**
 * Эпические скиллбуки — книги умений, которые падают с эпических боссов.
 * В каталоге их не было, поэтому добавляем вручную и держим отдельной
 * группой «Эпические» первой в разделе «Умения».
 */
const EPIC_SKILLBOOKS = [
  {
    id: 10552,
    name: "Spellbook: Fighter's Will",
    icon: 'icons-mw/br_spell_books_sword_i00.png',
    url: 'https://masterwork.wiki/lu4-gamma/item/10552-spellbook-fighters-will',
  },
  {
    id: 10553,
    name: "Spellbook: Archer's Will",
    icon: 'icons-mw/archer_will_book.png',
    url: 'https://masterwork.wiki/lu4-gamma/item/10553-spellbook-archers-will',
  },
  {
    id: 14219,
    name: "Spellbook: Magician's Will",
    icon: 'icons-mw/br_spell_books_magic_i00.png',
    url: 'https://masterwork.wiki/lu4-gamma/item/14219-spellbook-magicians-will',
  },
]

function ensureEpicSkillbooks() {
  let added = 0
  for (const book of EPIC_SKILLBOOKS) {
    const data = {
      id: book.id,
      name: book.name,
      grade: 'NG',
      icon: book.icon,
      url: book.url,
      top: 'skills',
      group: 'Эпические',
      sub: null,
      set: null,
      type: null,
      kind: 'spellbook',
      isRare: false,
      isEpic: false,
      target: null,
      targetId: null,
      weaponClass: null,
      slot: null,
      setTypes: [],
      typeText: 'Эпические',
      amount: null,
      source: {
        page: book.url,
        scrapedAt: '2026-12-21T12:00:00.000Z',
      },
      catalog: false,
      note: null,
    }
    const existing = marketById.get(book.id)
    if (existing) {
      Object.assign(existing, data)
    } else {
      market.items.push(data)
      marketById.set(book.id, data)
      added += 1
    }
  }
  return added
}

const epicSkillbooksAdded = ensureEpicSkillbooks()

const soulStats = ensureSoulCrystalVariants()
const craftTypes = inferCraftSetTypes()

/**
 * Скрывает из витрины то, чего сейчас нет в игре или что не продаётся:
 *  - рецепты A Grade 100% (данные остаются в market.json на будущее);
 *  - Unidentified-предметы (в игре они не продаются, а карточки-контейнеры
 *    остаются в базе, чтобы не собирать их заново).
 */
function markHiddenRecipes() {
  let marked = 0
  let unidentified = 0
  const hiddenIds = new Set()
  for (const item of market.items) {
    // Инкрустации скрываются/показываются в ensureInlayItems.
    if (item.kind === 'inlay') continue
    const hideRecipe =
      item.top === 'craft' &&
      item.group === 'Рецепты' &&
      String(item.grade ?? '').toUpperCase() === 'A' &&
      /\(100%\)\s*$/i.test(String(item.name ?? ''))
    const hideUnidentified =
      item.source === 'unidentified' || /^Unidentified\s+/i.test(String(item.name ?? ''))
    if (hideRecipe) {
      item.hidden = true
      item.hiddenReason = 'Рецепт A Grade 100% отсутствует в игре'
      hiddenIds.add(Number(item.id))
      marked += 1
    } else if (hideUnidentified) {
      item.hidden = true
      item.hiddenReason = 'Unidentified-предметы не продаются на рынке'
      unidentified += 1
    } else if ('hidden' in item || 'hiddenReason' in item) {
      delete item.hidden
      delete item.hiddenReason
    }
  }
  // Встроенные рецепты вещей, которые ссылаются на скрытый рецепт-предмет,
  // тоже помечаем: в игре такого рецепта нет, а данные остаются в market.json.
  for (const item of market.items) {
    if (item.hidden) continue
    for (const recipe of [item.recipe, ...(item.recipeVariants ?? [])]) {
      if (!recipe) continue
      const sourceId =
        recipe.source?.id != null ? Number(recipe.source.id) : null
      if (sourceId != null && hiddenIds.has(sourceId)) recipe.hidden = true
      else if ('hidden' in recipe) delete recipe.hidden
    }
  }
  return { marked, unidentified }
}

const hiddenState = markHiddenRecipes()
const hiddenRecipes = hiddenState.marked
const hiddenUnidentified = hiddenState.unidentified

// Цена NPC из уже выкачанных карточек вики — база для режима «Сундучок»
// (четверть цены продажи NPC). Заполненные цены пати это поле не заменяет.
// Там же — «Кол-во кристаллов» для карточки предмета (кристаллизация без
// заточки; грейд кристалла совпадает с грейдом предмета).
let npcPriceCount = 0
let crystalCountFilled = 0
for (const item of market.items) {
  const parsedCard = parsedById.get(Number(item.id))
  const npcPrice = parseNpcPrice(parsedCard)
  if (npcPrice != null) {
    item.npcPrice = npcPrice
    npcPriceCount += 1
  } else {
    delete item.npcPrice
  }
  const crystalCount = parseCrystalCount(parsedCard)
  if (crystalCount != null) {
    item.crystalCount = crystalCount
    crystalCountFilled += 1
  } else {
    delete item.crystalCount
  }
}

// Unidentified-предметы — те же вещи до опознания, но своей цены NPC в
// карточке вики у них нет. Берём стоимость такого же предмета без приставки
// «Unidentified»: иначе сундучок и авто-цена ¼ NPC для них не работают.
const npcPriceByName = new Map(
  market.items
    .filter((item) => item.npcPrice != null && !/^Unidentified\s+/i.test(item.name || ''))
    .map((item) => [item.name, item.npcPrice]),
)
let unidentifiedNpcFilled = 0
for (const item of market.items) {
  if (item.npcPrice != null || !/^Unidentified\s+/i.test(item.name || '')) continue
  const analog = npcPriceByName.get(item.name.replace(/^Unidentified\s+/i, ''))
  if (analog != null) {
    item.npcPrice = analog
    unidentifiedNpcFilled += 1
  }
}

const inlaysAdded = ensureInlayItems()
recalcSets()

// ------------------------------------------------------------------ счётчики

const visibleItems = market.items.filter((item) => !item.hidden)
const groupCounts = {}
const topCounts = {}
for (const item of visibleItems) {
  const groupKey = `${item.top}/${item.group}`
  groupCounts[groupKey] = (groupCounts[groupKey] || 0) + 1
  topCounts[item.top] = (topCounts[item.top] || 0) + 1
}

const sourceStats = {}
for (const item of visibleItems) {
  // У части записей source — объект {page, scrapedAt} со страницы вики.
  const key =
    typeof item.source === 'string'
      ? item.source
      : item.source && typeof item.source === 'object' && item.source.page
        ? 'wiki'
        : item.source && typeof item.source === 'object'
          ? 'other'
          : 'unknown'
  sourceStats[key] = (sourceStats[key] || 0) + 1
}

market.groupCounts = groupCounts
market.counts = {
  total: market.items.length + (market.excluded?.length ?? 0),
  displayed: visibleItems.length,
  hidden: market.items.length - visibleItems.length,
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
  rare: visibleItems.filter((item) => item.kind === 'rare').length,
  inlays: visibleItems.filter((item) => item.kind === 'inlay').length,
  recipes: visibleItems.filter(
    (item) => item.kind === 'recipe' || item.kind === 'recipe-other',
  ).length,
  parts: visibleItems.filter((item) => item.kind === 'part').length,
  materials: visibleItems.filter((item) => item.kind === 'material').length,
  sets: market.sets.length,
  sourceStats,
}
market.generatedAt = new Date().toISOString()

market.items.sort((a, b) => Number(a.id) - Number(b.id))
market.sets.sort((a, b) => String(a.id).localeCompare(String(b.id)))

// Стоимость распечатки запечатанных A-предметов и сетов (пост вики 616).
const UNSEAL_PATH = join(ROOT, 'data/masterwork/posts/unseal.json')
if (existsSync(UNSEAL_PATH)) {
  const unseal = JSON.parse(readFileSync(UNSEAL_PATH, 'utf8'))
  const byId = new Map(market.items.map((item) => [Number(item.id), item]))
  let itemsUpdated = 0
  for (const row of unseal.items ?? []) {
    const item = byId.get(Number(row.id))
    if (!item) continue
    item.unseal = { a: row.a, b: row.b, adena: row.adena }
    itemsUpdated += 1
  }
  let setsUpdated = 0
  for (const row of unseal.sets ?? []) {
    for (const set of market.sets) {
      if (set.name !== row.name || set.group !== row.group) continue
      set.unseal = {
        base: { a: row.base.a, b: row.base.b, adena: row.base.adena },
        rare: { a: row.rare.a, b: row.rare.b, adena: row.rare.adena },
      }
      setsUpdated += 1
    }
  }
  console.log('Распечатка: предметов', itemsUpdated, '· сетов', setsUpdated)
}

writeFileSync(MARKET_PATH, `${JSON.stringify(market, null, 2)}\n`, 'utf8')

console.log('Скрыто рецептов A Grade 100%:', hiddenRecipes)
console.log('Скрыто Unidentified-предметов:', hiddenUnidentified)
console.log('Ручных предметов рынка добавлено:', manualMarketAdded)
console.log('Предметов в рынке:', market.items.length, '· видимых:', visibleItems.length)
console.log('  Ресурсы:', topCounts.resources || 0)
console.log('  Заточки:', topCounts.enchant || 0)
console.log('  Алхимия:', topCounts.alchemy || 0)
console.log('  Крафт:', topCounts.craft || 0)
console.log('  Экипировка:', topCounts.equipment || 0)
console.log('  Расходники:', topCounts.consumable || 0)
console.log('  Умения:', topCounts.skills || 0)
console.log('  Донат:', topCounts.donate || 0)
console.log('Эпических скиллбуков добавлено:', epicSkillbooksAdded)
console.log('SA-вариантов добавлено:', soulStats.added, 'обновлено:', soulStats.updated)
console.log('Тип брони восстановлен у кусков и рецептов:', craftTypes)
console.log('Запечатанных вещей добавлено:', sealed.added, 'обновлено:', sealed.updated)
console.log(
  'Инкрустаций добавлено:',
  inlaysAdded.added,
  'обновлено:',
  inlaysAdded.updated,
  'сетов:',
  inlaysAdded.sets,
  'скрыто Lv. 3:',
  inlaysAdded.hiddenLv3,
)
console.log('Unidentified добавлено:', unidentified)
console.log('Unidentified с ценой NPC по аналогу:', unidentifiedNpcFilled)
console.log('Редких бонусов оружия из поста:', rareWeaponEffects.size)
console.log('Relic of the Saints исправлен:', relicFixed)
console.log('«Предметное» убрано из rareEffects (изменений):', cleanedEffects)
console.log('Эффектов олимпиадных аксессуаров перенесено (предметов):', olympiadEffects)
console.log(
  'Редких вариантов парного оружия найдено:',
  pairedRare.found,
  'добавлено:',
  pairedRare.added,
  'обновлено:',
  pairedRare.updated,
)
console.log(
  '+4-вариантов парного оружия:',
  pairedPlus4.total,
  'добавлено:',
  pairedPlus4.added,
  'обновлено:',
  pairedPlus4.updated,
)
console.log(
  'Рецептов добавлено:',
  typeof recipesAdded === 'number' ? recipesAdded : recipesAdded.added,
  'дополнено составом:',
  typeof recipesAdded === 'number' ? 0 : recipesAdded.updated,
  'связано с предметами:',
  recipesLinked,
)
console.log('Ингредиентов алхимии добавлено:', alchemyItemsAdded)
console.log('Предметов алхимии добавлено:', alchemyProductsAdded)
console.log('Рецептов алхимии перенесено на предметы:', alchemyRecipesAttached)
console.log('Кол-во кристаллов заполнено:', crystalCountFilled)
console.log('Кусков оружия добавлено:', weaponPartsAdded)
console.log(
  'Эпической бижутерии добавлено:',
  epicJewelryAdded,
  'размечено:',
  epicJewelry.updated,
  'сетов убрано:',
  epicJewelry.setsRemoved,
)
console.log('Наборов:', market.sets.length)
