// Собирает данные для мокапов раздела «Фарм»:
// монстры + точки спавна + локации (ближайший якорь) + цены рынка из баз пати.
// Запуск: node scripts/build-farm-mock-data.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'))

// Якоря локаций: точки спавна распределяются к ближайшему якорю.
// Координаты — проценты по карте map-labels.webp (3004×3004).
const ZONES = [
  ['mines', 'Рудники и Спайн', 'Western & Eastern Mining Zone · Mithril Mines', 85, 14],
  ['orc', 'Плато Бессмертных', 'Immortal Plateau · Valley of Heroes', 53, 28],
  ['ancient', 'Древнее поле боя', 'Ancient Battleground', 79, 46],
  ['massacre', 'Поля Резни', 'Fields of Massacre', 88, 48],
  ['blazing', 'Бушующее болото', 'Blazing Swamp', 84, 47],
  ['aden', 'Аден и Поля Славы', 'Town of Aden · War-Torn Plains', 86, 54],
  ['glory', 'Поля Славы и Колизей', 'Coliseum · Narsell Lake', 84, 58],
  ['insolence', 'Башня Дерзости', 'Tower of Insolence · Ivory Tower', 76, 53],
  ['bandit', 'Лес Отступников', 'Outlaw Forest · Bandit Stronghold', 72, 48],
  ['spores', 'Море Спор', 'Sea of Spores', 67, 54],
  ['hunters', 'Охотничья деревня', 'Hunters Village', 78, 63],
  ['mirrors', 'Лес Зеркал', 'Forest of Mirrors · Enchanted Valley', 86, 65],
  ['witch', 'Катакомбы Ведьмы', 'Catacomb of the Witch', 81.5, 66],
  ['lizardmen', 'Долина Ящеров', 'Plains of the Lizardmen', 72, 65],
  ['oren', 'Орен', 'Town of Oren', 72, 59],
  ['elven', 'Эльфийский лес', 'Elven Forest · Elven Village', 61, 59],
  ['elven_s', 'Ирис-Лейк', 'Iris Lake · Elven Fortress', 60, 64],
  ['darkelf', 'Школа Тёмных Искусств', 'School of Dark Arts · Black Rock Hill', 48, 61],
  ['swampland', 'Болото Тлена', 'Swampland · Neutral Zone', 52, 58],
  ['gludio', 'Глудио и Руины Агонии', 'Town of Gludio · Ruins of Agony', 46, 72],
  ['gludin', 'Глудин и Оркские Казармы', 'Gludin · Orc Barracks', 39, 72],
  ['dion', 'Дион и Флоран', 'Town of Dion · Floran', 59, 77],
  ['cruma', 'Крума и Болота', 'Cruma Tower · Cruma Marshlands', 59, 71],
  ['execution', 'Поля Казни', 'Execution Grounds · Tanor Canyon', 65, 79],
  ['giran', 'Гиран', 'Town of Giran', 70, 77],
  ['breka', 'Крепость Брека и Долина Драконов', 'Breka’s Stronghold · Dragon Valley', 73, 72],
  ['antharas', 'Логово Антараса', 'Antharas’ Lair · Valley Fortress', 85, 71],
  ['gorgon', 'Сад Горгон', 'Gorgon Flower Garden', 77, 75],
  ['aaru', 'Аару и Поля Шёпота', 'Aaru Fortress · Field of Whispers', 72, 87],
  ['garden_eva', 'Сад Евы', 'Garden of Eva', 71.5, 97],
  ['alligator', 'Остров Аллигаторов', 'Alligator Island', 77.5, 85],
  ['devils', 'Дьявольский остров', 'Devil’s Isle · Giran Harbor', 64.9, 89.7],
  ['talking', 'Говорящий остров', 'Talking Island', 37, 95],
  ['antnest', 'Муравейник и Пустошь', 'Ant Nest · Wasteland', 50, 84],
  ['beehive', 'Пчелиный улей', 'Bee Hive · Hive Fortress', 60, 84.5],
  ['temple', 'Забытый храм', 'Forgotten Temple · Langk Lizardmen', 47, 85],
  ['starter', 'Долина Теней', 'Shilen’s Garden · starter valley', 59, 52],
]

const parties = [
  ['data/parties/y3z7bzisne.json', 'Поросята'],
  ['data/parties/demo-local.json', 'Демо'],
]

const raw = readJson('data/masterwork/monsters/parsed.json')
const market = readJson('public/market.json')
const marketById = new Map(market.items.map((item) => [item.id, item]))

// --- Цены: объединяем базы пати, для каждого предмета берём самую свежую цену.
const prices = new Map()
for (const [file, label] of parties) {
  const data = readJson(file)
  for (const [key, list] of Object.entries(data.db?.market?.prices || {})) {
    for (const entry of list || []) {
      const prev = prices.get(Number(key))
      if (!prev || entry.at > prev.at) prices.set(Number(key), { price: Number(entry.price), at: entry.at, src: label })
    }
  }
}

const iconsDir = path.join(ROOT, 'public/icons-mw')
const hasIcon = (file) => fs.existsSync(path.join(iconsDir, file))
const iconOf = (icon) => {
  const file = path.basename(String(icon || ''))
  return file && hasIcon(file) ? `icons-mw/${file}` : null
}

const avgCount = (count) => {
  const from = Number(count?.from ?? count?.to ?? 0)
  const to = Number(count?.to ?? count?.from ?? from)
  return (from + to) / 2
}
const round = (value, digits = 0) => {
  const k = 10 ** digits
  return Math.round(value * k) / k
}
const sourceCode = { drop: 1, spoil: 2 }

// --- Каталог предметов и обратный индекс «предмет → монстры».
const items = new Map()
const dropCounts = new Map()
const spoilCounts = new Map()
// Adena — не рыночная позиция, но участвует в выручке по курсу 1:1.
items.set(57, {
  id: 57,
  name: 'Adena',
  grade: 'NG',
  icon: hasIcon('etc_adena_i00.png') ? 'icons-mw/etc_adena_i00.png' : null,
  price: 1,
  priceSrc: 'Adena',
  priceAt: null,
  drop: 0,
  spoil: 0,
})
const itemLoot = (id, source) => {
  let item = items.get(id)
  if (!item) {
    const fromMarket = marketById.get(id)
    const lootItem = raw.find((m) => [...(m.drops || []), ...(m.spoil || [])].some((g) => (g.items || []).some((it) => it.id === id)))
    const sample = lootItem && [...(lootItem.drops || []), ...(lootItem.spoil || [])].flatMap((g) => g.items || []).find((it) => it.id === id)
    const price = id === 57 ? { price: 1, at: null, src: 'Adena' } : prices.get(id) || null
    item = {
      id,
      name: fromMarket?.name || sample?.name || `#${id}`,
      grade: fromMarket?.grade || sample?.grade || 'NG',
      icon: fromMarket?.icon ? iconOf(fromMarket.icon) : sample?.icon ? iconOf(sample.icon) : null,
      price: price ? price.price : null,
      priceSrc: price ? price.src : null,
      priceAt: price ? price.at : null,
      drop: 0,
      spoil: 0,
    }
    items.set(id, item)
  }
  if (source === 'drop') dropCounts.set(id, (dropCounts.get(id) || 0) + 1)
  else spoilCounts.set(id, (spoilCounts.get(id) || 0) + 1)
  return item
}

const zonePts = new Map(ZONES.map((zone) => [zone[0], { pts: 0, mons: new Map() }]))
const monsters = []
let totalPoints = 0
let pricedEntries = 0
let totalEntries = 0
let pricedUnits = 0
let totalUnits = 0

for (const m of raw) {
  const dropItems = []
  const spoilItems = []
  let adena = 0
  let dropM = 0
  let spoilM = 0
  let allNonAdena = 0
  let pricedNonAdena = 0

  for (const group of m.drops || []) {
    for (const it of group.items || []) {
      const chance = (Number(group.chance) || 0) * (Number(it.chance) || 0) / 100
      const qty = chance / 100 * avgCount(it.count)
      if (it.id === 57) {
        adena += qty
        continue
      }
      const item = itemLoot(it.id, 'drop')
      const value = qty * (item.price ?? 0)
      dropM += value
      allNonAdena += 1
      totalEntries += 1
      if (item.price != null) { pricedNonAdena += 1; pricedEntries += 1; pricedUnits += qty }
      totalUnits += qty
      dropItems.push({ id: it.id, src: 'drop', chance: round(chance, 3), qty: round(qty, 4), value: round(value, 1) })
    }
  }
  for (const group of m.spoil || []) {
    for (const it of group.items || []) {
      const chance = Number(it.chance) || 0
      const qty = chance / 100 * avgCount(it.count)
      if (it.id === 57) continue
      const item = itemLoot(it.id, 'spoil')
      const value = qty * (item.price ?? 0)
      spoilM += value
      allNonAdena += 1
      totalEntries += 1
      if (item.price != null) { pricedNonAdena += 1; pricedEntries += 1; pricedUnits += qty }
      totalUnits += qty
      spoilItems.push({ id: it.id, src: 'spoil', chance: round(chance, 3), qty: round(qty, 4), value: round(value, 1) })
    }
  }

  // --- Локация: точка → ближайший якорь; монстр → локация большинства его точек.
  const pts = []
  const perZone = new Map()
  for (const p of m.spawn?.points || []) {
    let best = null
    let bestD = Infinity
    for (const zone of ZONES) {
      const d = (p.x - zone[3]) ** 2 + (p.y - zone[4]) ** 2
      if (d < bestD) { bestD = d; best = zone }
    }
    const z = zonePts.get(best[0])
    z.pts += 1
    z.mons.set(m.id, (z.mons.get(m.id) || 0) + 1)
    perZone.set(best[0], (perZone.get(best[0]) || 0) + 1)
    pts.push([round(p.x, 1), round(p.y, 1)])
    totalPoints += 1
  }
  let zoneId = 'spores'
  let zoneCount = -1
  for (const [id, count] of perZone) {
    if (count > zoneCount) { zoneCount = count; zoneId = id }
  }

  // --- Топ предметов по вкладу в выручку (дроп + спойл, включая Adena).
  const merged = new Map()
  for (const entry of [...dropItems, ...spoilItems]) {
    let row = merged.get(entry.id)
    if (!row) { row = { id: entry.id, chance: [0, 0], qty: 0, value: 0 }; merged.set(entry.id, row) }
    row.chance[entry.src === 'drop' ? 0 : 1] += entry.chance
    row.qty += entry.qty
    row.value += entry.value
  }
  if (adena > 0) merged.set(57, { id: 57, chance: [70, 0], qty: adena, value: adena })
  const top = [...merged.values()]
    .sort((a, b) => b.value - a.value || b.qty - a.qty)
    .slice(0, 8)
    .map((row) => ({
      id: row.id,
      qty: round(row.qty, 2),
      value: round(row.value, 0),
      drop: round(row.chance[0], 3),
      spoil: round(row.chance[1], 3),
    }))

  monsters.push({
    id: m.id,
    name: m.name,
    lvl: m.level,
    race: m.race || '',
    icon: iconOf(m.icon),
    zone: zoneId,
    xp: m.stats?.exp || 0,
    sp: m.stats?.sp || 0,
    hp: m.stats?.hp || 0,
    mp: m.stats?.mp || 0,
    resp: m.respawn?.text || '',
    respSec: m.respawn?.seconds || null,
    adena: round(adena, 0),
    drop: round(dropM + adena, 0),
    dropM: round(dropM, 0),
    spoil: round(spoilM, 0),
    total: round(dropM + adena + spoilM, 0),
    cov: allNonAdena ? round(pricedNonAdena / allNonAdena, 3) : 0,
    lootN: allNonAdena,
    pricedN: pricedNonAdena,
    top,
    loot: [...dropItems, ...spoilItems].map((it) => [it.id, sourceCode[it.src], it.chance, it.qty]),
    pts,
  })
}

for (const item of items.values()) {
  item.drop = dropCounts.get(item.id) || 0
  item.spoil = spoilCounts.get(item.id) || 0
}

const itemList = [...items.values()].sort((a, b) => (b.price ?? -1) - (a.price ?? -1) || b.drop + b.spoil - (a.drop + a.spoil) || a.name.localeCompare(b.name))
const priceList = [...prices.values()]
const maxAt = Math.max(...priceList.map((p) => p.at || 0))

// --- Сводка по локациям (клиент считает сам, здесь только базовые числа).
const zoneList = ZONES.map(([id, name, hint, x, y]) => {
  const z = zonePts.get(id)
  const zoneMonsters = monsters.filter((m) => m.zone === id)
  const levels = zoneMonsters.map((m) => m.lvl)
  return {
    id, name, hint, x, y,
    pts: z.pts,
    monsters: z.mons.size,
    primary: zoneMonsters.length,
    levelMin: levels.length ? Math.min(...levels) : null,
    levelMax: levels.length ? Math.max(...levels) : null,
  }
}).filter((z) => z.monsters > 0)

const monstersById = new Map(monsters.map((m) => [m.id, m]))
for (const z of zoneList) {
  const zMonsters = monsters.filter((m) => m.zone === z.id)
  z.xpTop = zMonsters.reduce((best, m) => (m.xp > (best?.xp || 0) ? m : best), null)?.xp || 0
  z.revTop = zMonsters.reduce((best, m) => (m.total > (best?.total || 0) ? m : best), null)?.total || 0
}

const fixedAt = new Date().toISOString()
const payload = {
  generatedAt: fixedAt,
  counts: {
    monsters: monsters.length,
    points: totalPoints,
    zones: zoneList.length,
    items: itemList.length,
    pricedItems: priceList.length,
    pricedLootItems: itemList.filter((it) => it.price != null && it.id !== 57).length,
    pricesUpdatedAt: maxAt ? new Date(maxAt).toISOString() : null,
    parties: parties.map(([, label]) => label),
    lootEntries: totalEntries,
    pricedEntries,
    pricedEntryShare: totalEntries ? round(pricedEntries / totalEntries, 3) : 0,
    pricedUnitShare: totalUnits ? round(pricedUnits / totalUnits, 3) : 0,
    levels: { min: Math.min(...monsters.map((m) => m.lvl)), max: Math.max(...monsters.map((m) => m.lvl)) },
  },
  zones: zoneList,
  items: itemList,
  monsters,
}

const out = path.join(ROOT, 'design-mockups/farm-data.js')
fs.writeFileSync(out, `window.FARM_DATA = ${JSON.stringify(payload)};\n`, 'utf8')

const sizeKb = Math.round(fs.statSync(out).size / 1024)
const bestRev = [...monsters].sort((a, b) => b.total - a.total).slice(0, 5)
const bestXp = [...monsters].sort((a, b) => b.xp - a.xp).slice(0, 5)
console.log(`farm-data.js: ${sizeKb} KB`)
console.log('counts:', JSON.stringify(payload.counts))
console.log('zones:', zoneList.length, zoneList.map((z) => `${z.name} ${z.monsters}m/${z.pts}pt`).join(', '))
console.log('best rev/kill:', bestRev.map((m) => `${m.name} L${m.lvl} ${m.total}`).join('; '))
console.log('best xp/kill:', bestXp.map((m) => `${m.name} L${m.lvl} ${m.xp}`).join('; '))
console.log('unzoned?', monsters.filter((m) => !m.zone).length, 'no pts?', monsters.filter((m) => !m.pts.length).length)
