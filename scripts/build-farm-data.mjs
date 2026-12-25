// Сборка статики раздела «Фарм»: монстры, лут, точки спавна и локации.
// Цены рынка сюда не попадают — приложение берёт их из базы своей пати.
//
// Локации и группировка монстров по ним берутся из data/farm-locations.json
// (синхронизируется с https://lu4db.ru/en/hunt скриптом
// scripts/sync-farm-locations.mjs). Точки спавна и лут — из нашей базы
// монстров (data/masterwork/monsters/parsed.json).
//
// Запуск: node scripts/build-farm-data.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'))
const LOCATIONS_PATH = path.join(ROOT, 'data', 'farm-locations.json')

if (!fs.existsSync(LOCATIONS_PATH)) {
  console.error('Нет data/farm-locations.json. Запустите node scripts/sync-farm-locations.mjs')
  process.exit(1)
}
const locations = JSON.parse(fs.readFileSync(LOCATIONS_PATH, 'utf8'))
const locationDefs = [...(locations.zones || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
if (!locationDefs.length) {
  console.error('В data/farm-locations.json нет локаций.')
  process.exit(1)
}

const locationById = new Map(locationDefs.map((z) => [z.id, z]))
const zoneByMonster = new Map()
for (const z of locationDefs) {
  for (const id of z.monsterIds || []) zoneByMonster.set(Number(id), z.id)
}

const raw = readJson('data/masterwork/monsters/parsed.json')
const market = readJson('public/market.json')
const marketById = new Map(market.items.map((item) => [item.id, item]))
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

// Каталог предметов лута (без цен): имя, грейд и иконка из справочника рынка
// либо из первого встретившегося дропа/спойла.
const items = new Map()
const dropCounts = new Map()
const spoilCounts = new Map()
const itemLoot = (id, source) => {
  let item = items.get(id)
  if (!item) {
    const fromMarket = marketById.get(id)
    const lootItem = raw.find((m) =>
      [...(m.drops || []), ...(m.spoil || [])].some((g) => (g.items || []).some((it) => it.id === id)),
    )
    const sample = lootItem && [...(lootItem.drops || []), ...(lootItem.spoil || [])]
      .flatMap((g) => g.items || [])
      .find((it) => it.id === id)
    item = {
      id,
      name: fromMarket?.name || sample?.name || `#${id}`,
      grade: fromMarket?.grade || sample?.grade || 'NG',
      icon: fromMarket?.icon ? iconOf(fromMarket.icon) : sample?.icon ? iconOf(sample.icon) : null,
      npcPrice: fromMarket?.npcPrice ?? null,
      drop: 0,
      spoil: 0,
    }
    items.set(id, item)
  }
  if (source === 'drop') dropCounts.set(id, (dropCounts.get(id) || 0) + 1)
  else spoilCounts.set(id, (spoilCounts.get(id) || 0) + 1)
  return item
}

const zonePts = new Map(locationDefs.map((z) => [z.id, []]))
const zoneMonsters = new Map(locationDefs.map((z) => [z.id, []]))
const excludedQuestIds = new Set((locations.excludedQuest || []).map((m) => Number(m.id)))
const monsters = []
const unassigned = []
let totalPoints = 0

for (const m of raw) {
  const id = Number(m.id)
  const zoneId = zoneByMonster.get(id)
  if (!zoneId || !locationById.has(zoneId)) {
    // Квестовые монстры исключены из раздела осознанно, в список
    // «не попали в локации» их не добавляем.
    if (!excludedQuestIds.has(id)) {
      unassigned.push({ id: m.id, name: m.name, level: m.level ?? null })
    }
    continue
  }

  const dropItems = []
  const spoilItems = []
  let adena = 0

  for (const group of m.drops || []) {
    for (const it of group.items || []) {
      const chance = (Number(group.chance) || 0) * (Number(it.chance) || 0) / 100
      const qty = chance / 100 * avgCount(it.count)
      if (it.id === 57) {
        adena += qty
        continue
      }
      itemLoot(it.id, 'drop')
      dropItems.push([it.id, sourceCode.drop, round(chance, 3), round(qty, 4)])
    }
  }
  for (const group of m.spoil || []) {
    for (const it of group.items || []) {
      const chance = Number(it.chance) || 0
      const qty = chance / 100 * avgCount(it.count)
      if (it.id === 57) continue
      itemLoot(it.id, 'spoil')
      spoilItems.push([it.id, sourceCode.spoil, round(chance, 3), round(qty, 4)])
    }
  }

  // Все точки спавна монстра принадлежат его локации из справочника lu4db.
  const pts = []
  for (const p of m.spawn?.points || []) {
    const pt = [round(p.x, 1), round(p.y, 1)]
    pts.push(pt)
    zonePts.get(zoneId).push(pt)
    totalPoints += 1
  }

  const monster = {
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
    pAtk: m.stats?.pAtk || 0,
    mAtk: m.stats?.mAtk || 0,
    pDef: m.stats?.pDef || 0,
    mDef: m.stats?.mDef || 0,
    accuracy: m.stats?.accuracy || 0,
    evasion: m.stats?.evasion || 0,
    resp: m.respawn?.text || '',
    respSec: m.respawn?.seconds || null,
    adena: round(adena, 0),
    loot: [...dropItems, ...spoilItems],
    pts,
  }
  monsters.push(monster)
  zoneMonsters.get(zoneId).push(monster)
}

for (const item of items.values()) {
  item.drop = dropCounts.get(item.id) || 0
  item.spoil = spoilCounts.get(item.id) || 0
}

// Без цен порядок предметов фиксированный: по числу источников и имени.
const itemList = [...items.values()].sort(
  (a, b) => b.drop + b.spoil - (a.drop + a.spoil) || a.name.localeCompare(b.name, 'ru'),
)

const zoneList = locationDefs
  .map((def) => {
    const pts = zonePts.get(def.id) || []
    const list = zoneMonsters.get(def.id) || []
    if (!list.length) return null
    let sx = 0
    let sy = 0
    for (const [x, y] of pts) {
      sx += x
      sy += y
    }
    const levels = list.map((m) => m.lvl).filter((lvl) => Number.isFinite(lvl))
    return {
      id: def.id,
      name: def.name,
      hint: def.hint || 'lu4db hunt',
      x: pts.length ? round(sx / pts.length, 2) : 50,
      y: pts.length ? round(sy / pts.length, 2) : 50,
      pts: pts.length,
      monsters: list.length,
      primary: list.length,
      levelMin: levels.length ? Math.min(...levels) : null,
      levelMax: levels.length ? Math.max(...levels) : null,
    }
  })
  .filter(Boolean)

const levelValues = monsters.map((m) => m.lvl).filter((lvl) => Number.isFinite(lvl))
const payload = {
  generatedAt: new Date().toISOString(),
  source: {
    hunt: locations.source || 'https://lu4db.ru/en/hunt',
    locationsSyncedAt: locations.generatedAt || null,
  },
  counts: {
    monsters: monsters.length,
    points: totalPoints,
    zones: zoneList.length,
    items: itemList.length,
    levels: {
      min: levelValues.length ? Math.min(...levelValues) : 1,
      max: levelValues.length ? Math.max(...levelValues) : 99,
    },
  },
  zones: zoneList,
  items: itemList,
  monsters,
  unassigned,
  excludedQuest: (locations.excludedQuest || []).map((m) => ({
    id: Number(m.id),
    name: m.name,
    level: m.level ?? null,
  })),
}

const out = path.join(ROOT, 'public/farm.json')
fs.writeFileSync(out, JSON.stringify(payload), 'utf8')
const sizeKb = Math.round(fs.statSync(out).size / 1024)
console.log(`public/farm.json: ${sizeKb} KB`)
console.log('counts:', JSON.stringify(payload.counts))
console.log(
  `зоны: ${zoneList.length} (lu4db), без локации: ${unassigned.length}` +
    (unassigned.length ? ` — ${unassigned.map((m) => `${m.id} ${m.name}`).slice(0, 5).join(', ')}${unassigned.length > 5 ? '…' : ''}` : ''),
)
