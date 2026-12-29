// Сборка статики раздела «Фарм»: монстры, лут, точки спавна и локации.
// Цены рынка сюда не попадают — приложение берёт их из базы своей пати.
//
// Локации и группировка монстров по ним берутся из data/farm-locations.json
// (синхронизируется с внешним справочником скриптом
// scripts/sync-farm-locations.mjs), а ручные исправления — из
// data/farm-location-overrides.json (перенос монстров между локациями,
// подсказки локаций, привязка отдельных точек спавна к другой локации и
// дополнительные локации с копиями точек; переживают синхронизацию).
// Точки спавна и лут — из нашей базы монстров
// (data/masterwork/monsters/parsed.json).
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
const OVERRIDES_PATH = path.join(ROOT, 'data', 'farm-location-overrides.json')
const overrides = fs.existsSync(OVERRIDES_PATH)
  ? JSON.parse(fs.readFileSync(OVERRIDES_PATH, 'utf8'))
  : {}

// Ручные подсказки локаций (например, режим игры вместо заглушки из синхронизации).
for (const [zoneId, hint] of Object.entries(overrides.zoneHints || {})) {
  const zone = locationById.get(zoneId)
  if (!zone) throw new Error(`Неизвестная локация в farm-location-overrides.zoneHints: ${zoneId}`)
  if (typeof hint !== 'string' || !hint.trim()) {
    throw new Error(`Пустая подсказка в farm-location-overrides.zoneHints: ${zoneId}`)
  }
  zone.hint = hint
}

// Ручные исправления поверх синхронизации: перенос монстров между локациями.
for (const move of overrides.zoneMoves || []) {
  const from = locationById.get(move.from)
  const to = locationById.get(move.to)
  if (!from || !to) {
    throw new Error(`Неизвестная локация в farm-location-overrides: ${move.from} → ${move.to}`)
  }
  to.monsterIds = to.monsterIds || []
  for (const rawId of move.ids || []) {
    const id = Number(rawId)
    // Убираем монстра из всех локаций, кроме целевой: так правка переживает
    // и старую, и уже исправленную группировку источника.
    for (const z of locationDefs) {
      if (z.id === move.to || !z.monsterIds) continue
      const index = z.monsterIds.indexOf(id)
      if (index >= 0) z.monsterIds.splice(index, 1)
    }
    if (!to.monsterIds.includes(id)) to.monsterIds.push(id)
  }
}
const pointZoneOverrides = new Map(
  Object.entries(overrides.pointZones || {}).map(([id, zones]) => [Number(id), zones]),
)
for (const [id, zones] of pointZoneOverrides) {
  if (!Array.isArray(zones)) throw new Error(`pointZones для ${id}: нужен массив локаций по точкам`)
  for (const zoneId of zones) {
    if (!locationById.has(zoneId)) {
      throw new Error(`pointZones для ${id}: неизвестная локация ${zoneId}`)
    }
  }
}
// Дополнительные локации, где монстр появляется с теми же точками спавна:
// копии всех его точек добавляются в каждую из указанных зон.
const extraPointZones = new Map(
  Object.entries(overrides.extraPointZones || {}).map(([id, zones]) => [Number(id), zones]),
)
for (const [id, zones] of extraPointZones) {
  if (!Array.isArray(zones)) {
    throw new Error(`extraPointZones для ${id}: нужен массив локаций`)
  }
  for (const zoneId of zones) {
    if (!locationById.has(zoneId)) {
      throw new Error(`extraPointZones для ${id}: неизвестная локация ${zoneId}`)
    }
  }
}
const zoneByMonster = new Map()
for (const z of locationDefs) {
  for (const id of z.monsterIds || []) {
    const mid = Number(id)
    if (zoneByMonster.has(mid)) throw new Error(`Монстр ${mid} указан в нескольких локациях`)
    zoneByMonster.set(mid, z.id)
  }
}

const raw = readJson('data/masterwork/monsters/parsed.json')
const rawById = new Map(raw.map((m) => [Number(m.id), m]))
for (const [id] of pointZoneOverrides) {
  if (!rawById.has(id)) throw new Error(`pointZones для ${id}: монстра нет в parsed.json`)
}
for (const [id] of extraPointZones) {
  if (!rawById.has(id)) throw new Error(`extraPointZones для ${id}: монстра нет в parsed.json`)
}
const market = readJson('public/market.json')
const marketById = new Map(market.items.map((item) => [item.id, item]))
const iconsDir = path.join(ROOT, 'public/icons-mw')
const hasIcon = (file) => fs.existsSync(path.join(iconsDir, file))
const iconOf = (icon) => {
  const file = path.basename(String(icon || ''))
  return file && hasIcon(file) ? `icons-mw/${file}` : null
}

// Reagent Cache по грейдам: с монстров со свойством Reagent Carrier выпадает
// кеш, грейд которого зависит от уровня монстра. Названия и иконки берём из
// уже выкачанного справочника предметов masterwork.wiki.
const REAGENT_TIERS = ['D', 'C', 'B', 'A', 'M']
const reagentCaches = {}
for (const it of readJson('data/masterwork/items/parsed.json')) {
  const match = /^(.*) Reagent Cache Tier ([DCBAM])$/.exec(it.name || '')
  if (!match) continue
  const icon = iconOf(it.icon)
  if (!icon) throw new Error(`Reagent Cache ${it.name}: нет иконки ${it.icon}`)
  reagentCaches[match[2]] = { id: Number(it.id), name: it.name, icon }
}
for (const tier of REAGENT_TIERS) {
  if (!reagentCaches[tier]) throw new Error(`В справочнике предметов нет Reagent Cache Tier ${tier}`)
}
const hasReagentCarrier = (m) =>
  Array.isArray(m.skills) &&
  m.skills.some((s) => String(s?.name || '').trim() === 'Reagent Carrier')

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

  // Точки спавна обычно принадлежат основной локации монстра; для
  // разнесённых по локациям монстров зона каждой точки задаётся в
  // data/farm-location-overrides.json (pointZones).
  const rawPoints = m.spawn?.points || []
  const overrideZones = pointZoneOverrides.get(id)
  if (overrideZones && overrideZones.length !== rawPoints.length) {
    throw new Error(
      `pointZones для ${id}: указано ${overrideZones.length} локаций, а точек спавна ${rawPoints.length}`,
    )
  }
  const pts = []
  const ptsZones = []
  for (let i = 0; i < rawPoints.length; i += 1) {
    const p = rawPoints[i]
    const pt = [round(p.x, 1), round(p.y, 1)]
    const ptZone = overrideZones ? overrideZones[i] : zoneId
    pts.push(pt)
    ptsZones.push(ptZone)
    zonePts.get(ptZone).push(pt)
    totalPoints += 1
  }
  const extraSourcePts = extraPointZones.has(id) ? pts.slice() : []
  for (const extraZone of extraPointZones.get(id) || []) {
    for (const pt of extraSourcePts) {
      pts.push(pt)
      ptsZones.push(extraZone)
      zonePts.get(extraZone).push(pt)
      totalPoints += 1
    }
  }
  if (ptsZones.length && !ptsZones.includes(zoneId)) {
    throw new Error(`У монстра ${id} нет точек в основной локации ${zoneId} (pointZones)`)
  }

  const monster = {
    id: m.id,
    name: m.name,
    lvl: m.level,
    race: m.race || '',
    icon: iconOf(m.icon),
    ...(hasReagentCarrier(m) ? { reagent: true } : {}),
    zone: zoneId,
    ...(ptsZones.some((z) => z !== zoneId) ? { pointZones: ptsZones } : {}),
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
  for (const zId of new Set(ptsZones.length ? ptsZones : [zoneId])) {
    zoneMonsters.get(zId).push(monster)
  }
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
    const hint = String(def.hint || '').trim()
    if (!hint) {
      throw new Error(`Не задана подсказка для локации ${def.id}: добавьте её в farm-location-overrides.zoneHints`)
    }
    return {
      id: def.id,
      name: def.name,
      hint,
      x: pts.length ? round(sx / pts.length, 2) : 50,
      y: pts.length ? round(sy / pts.length, 2) : 50,
      pts: pts.length,
      monsters: list.length,
      primary: list.filter((m) => m.zone === def.id).length,
      levelMin: levels.length ? Math.min(...levels) : null,
      levelMax: levels.length ? Math.max(...levels) : null,
    }
  })
  .filter(Boolean)

const levelValues = monsters.map((m) => m.lvl).filter((lvl) => Number.isFinite(lvl))
const payload = {
  generatedAt: new Date().toISOString(),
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
  reagentCaches: Object.fromEntries(REAGENT_TIERS.map((tier) => [tier, reagentCaches[tier]])),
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
  `Reagent Carrier: ${monsters.filter((m) => m.reagent).length} монстров, кеши: ${REAGENT_TIERS.map((t) => `${t} — ${reagentCaches[t].name}`).join('; ')}`,
)
console.log(
  `зоны: ${zoneList.length}, без локации: ${unassigned.length}` +
    (unassigned.length ? ` — ${unassigned.map((m) => `${m.id} ${m.name}`).slice(0, 5).join(', ')}${unassigned.length > 5 ? '…' : ''}` : ''),
)
