// Builds the static monster dataset used by the app.
// Input:  data/masterwork/monsters/parsed.json (scraper output).
// Output: public/monsters/index.json       — compact list for filters/search
//         public/monsters/{id}.json        — full monster card, loaded on demand
//         public/monsters/map.jpg          — shared spawn map
//
// Icons are localized the same way as the raid reference: the app never asks
// masterwork.wiki for images at runtime.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PARSED = join(ROOT, 'data/masterwork/monsters/parsed.json')
const LIST = join(ROOT, 'data/masterwork/monsters/list.json')
const OUT_DIR = join(ROOT, 'public/monsters')
const OUT_INDEX = join(OUT_DIR, 'index.json')
const OUT_MAP = join(OUT_DIR, 'map.jpg')
const RAID_MAP = join(ROOT, 'public/raids/map.jpg')

if (!existsSync(PARSED)) {
  console.error(`No parsed data at ${PARSED}. Run scripts/scrape-monsters.mjs first.`)
  process.exit(1)
}

mkdirSync(OUT_DIR, { recursive: true })

const parsed = JSON.parse(readFileSync(PARSED, 'utf8'))
const monsters = Array.isArray(parsed) ? parsed : Object.values(parsed)
const list = existsSync(LIST) ? JSON.parse(readFileSync(LIST, 'utf8')) : []
const total = Array.isArray(list) ? list.length : monsters.length

const cleanText = (value) =>
  String(value ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim()

const missingAssets = new Set()

// Известный битый адрес на вики: файла нет, поэтому иконка умения остаётся
// пустой. Это не повод валить сборку всех 998 карточек.
const БИТЫЕ_АССЕТЫ = new Set(['https://masterwork.wiki/i64/s_npc_scout_see_invisbile.png'])

function localAsset(url) {
  if (!url || typeof url !== 'string') return null
  if (БИТЫЕ_АССЕТЫ.has(url)) return null

  let relative = ''
  if (/^https?:\/\//i.test(url)) {
    let parsedUrl
    try {
      parsedUrl = new URL(url)
    } catch {
      missingAssets.add(url)
      return null
    }
    if (parsedUrl.hostname !== 'masterwork.wiki') {
      missingAssets.add(url)
      return null
    }
    const path = decodeURIComponent(parsedUrl.pathname)
    if (path.startsWith('/i64/')) relative = `icons-mw/${path.slice('/i64/'.length)}`
    else if (path === '/assets/a69a4ac5/images/map.jpg') relative = 'monsters/map.jpg'
    else if (path.startsWith('/file/')) relative = `monsters/npc/${path.slice('/file/'.length)}`
  } else {
    if (url.startsWith('//')) {
      missingAssets.add(url)
      return null
    }
    relative = url.replace(/^\.?\/+/, '')
  }

  if (
    !relative ||
    /^[a-z][a-z0-9+.-]*:/i.test(relative) ||
    relative.startsWith('//') ||
    !/^[A-Za-z0-9._/-]+$/.test(relative) ||
    relative.split('/').includes('..') ||
    relative.endsWith('/')
  ) {
    missingAssets.add(url)
    return null
  }

  if (!existsSync(join(ROOT, 'public', relative))) {
    missingAssets.add(url)
    return null
  }
  return relative
}

const GRADE_RANK = { S: 6, A: 5, B: 4, C: 3, D: 2, NG: 1 }

function normalizeItem(rawItem, groupChance) {
  const name = cleanText(rawItem.name)
  if (!name) return null
  const chance = Number.isFinite(rawItem.chance) ? rawItem.chance : null
  const effective =
    groupChance !== null && chance !== null ? (groupChance * chance) / 100 : chance
  return {
    id: rawItem.id ?? null,
    name,
    grade: cleanText(rawItem.grade) || null,
    icon: localAsset(rawItem.icon),
    panelIcon: localAsset(rawItem.panelIcon),
    url: rawItem.url || null,
    count: rawItem.count ?? { text: '', from: null, to: null },
    chance,
    effectiveChance: effective === null ? null : Number(effective.toFixed(4)),
  }
}

function normalizeGroups(rawGroups) {
  const groups = []
  for (const rawGroup of Array.isArray(rawGroups) ? rawGroups : []) {
    const groupChance = Number.isFinite(rawGroup.chance) ? rawGroup.chance : null
    const items = []
    for (const rawItem of Array.isArray(rawGroup.items) ? rawGroup.items : []) {
      const item = normalizeItem(rawItem, groupChance)
      if (item) items.push(item)
    }
    if (items.length) {
      groups.push({
        id: rawGroup.id ?? null,
        chance: groupChance,
        items,
      })
    }
  }
  return groups
}

function uniqueItems(groups) {
  const byName = new Map()
  for (const group of groups) {
    for (const item of group.items) {
      const previous = byName.get(item.name)
      if (!previous || (previous.effectiveChance ?? 0) < (item.effectiveChance ?? 0)) {
        byName.set(item.name, item)
      }
    }
  }
  return [...byName.values()]
}

function normalizeSkill(rawSkill) {
  return {
    name: cleanText(rawSkill.name),
    level: cleanText(rawSkill.level) || null,
    description: cleanText(rawSkill.description).replace(/\n{3,}/g, '\n\n'),
    icon: localAsset(rawSkill.icon),
    url: rawSkill.url || null,
  }
}

function normalizeMonster(raw) {
  const level = Number.isFinite(raw.level) ? raw.level : null
  const drops = normalizeGroups(raw.drops)
  const spoil = normalizeGroups(raw.spoil)
  const spawn = raw.spawn
    ? {
        image: 'monsters/map.jpg',
        width: raw.spawn.width,
        height: raw.spawn.height,
        points: Array.isArray(raw.spawn.points) ? raw.spawn.points : [],
      }
    : null

  return {
    id: raw.id,
    kind: 'monster',
    name: cleanText(raw.name),
    nameEn: cleanText(raw.nameEn),
    race: cleanText(raw.race),
    level,
    location: cleanText(raw.location) || null,
    respawn: raw.respawn ?? { type: 'unknown', text: '', seconds: null, varianceSeconds: null },
    stats: raw.stats ?? {},
    statsRaw: (raw.statsRaw ?? []).map((item) => ({
      name: cleanText(item.name),
      value: cleanText(item.value),
    })),
    skills: (raw.skills ?? []).map(normalizeSkill).filter((skill) => skill.name),
    activeSkills: (raw.activeSkills ?? []).map(normalizeSkill).filter((skill) => skill.name),
    drops,
    spoil,
    dropCount: uniqueItems(drops).length,
    spoilCount: uniqueItems(spoil).length,
    spawn,
    icon: localAsset(raw.icon),
    url: raw.url,
    spawnUrl: raw.spawnUrl,
  }
}

const normalized = monsters
  .map(normalizeMonster)
  .sort((a, b) => {
    if ((a.level ?? 999) !== (b.level ?? 999)) return (a.level ?? 999) - (b.level ?? 999)
    return a.name.localeCompare(b.name, 'en')
  })

if (missingAssets.size) {
  console.error(`Не хватает локальных картинок: ${missingAssets.size}`)
  for (const url of [...missingAssets].slice(0, 20)) console.error('  ' + url)
  if (missingAssets.size > 20) console.error(`  … ещё ${missingAssets.size - 20}`)
  if (process.env.MONSTER_ALLOW_MISSING !== '1') {
    console.error('Запустите scripts/fetch-monster-assets.mjs и повторите сборку.')
    process.exit(1)
  }
  console.error('MONSTER_ALLOW_MISSING=1: собираю с пустыми иконками (только для проверки).')
}

if (!existsSync(OUT_MAP) && existsSync(RAID_MAP)) {
  copyFileSync(RAID_MAP, OUT_MAP)
}
if (!existsSync(OUT_MAP)) {
  console.error(`Нет карты спавна: ${OUT_MAP}. Скачайте её скриптом ассетов.`)
  process.exit(1)
}

// Старые карточки могут остаться после смены состава списка — чистим только
// числовые файлы, чтобы не задеть index.json и map.jpg.
for (const file of readdirSync(OUT_DIR)) {
  if (/^\d+\.json$/.test(file)) rmSync(join(OUT_DIR, file))
}

const generatedAt = new Date().toISOString()
const source = {
  list:
    'https://masterwork.wiki/lu4-gamma/search/result?Search[search_type]=1&Search[npc_type]=0' +
    '&Search[npc_level_min]=1&Search[npc_level_max]=99&Search[npc_has_drop]=1&Search[npc_has_spawn]=1',
  npcPattern: 'https://masterwork.wiki/lu4-gamma/npc/{id}-{slug}',
  spawnPattern: 'https://masterwork.wiki/lu4-gamma/npc/spawn/{id}-{slug}',
  scrapedAt: generatedAt,
}

const races = new Map()
for (const monster of normalized) {
  const race = monster.race || 'Неизвестно'
  races.set(race, (races.get(race) ?? 0) + 1)
}

const levels = normalized
  .map((monster) => monster.level)
  .filter((level) => Number.isFinite(level))

const index = {
  generatedAt,
  version: 1,
  source,
  count: normalized.length,
  total,
  levels: {
    min: levels.length ? Math.min(...levels) : null,
    max: levels.length ? Math.max(...levels) : null,
  },
  races: [...races.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ru')),
  monsters: normalized.map((monster) => ({
    id: monster.id,
    name: monster.name,
    nameEn: monster.nameEn,
    race: monster.race,
    level: monster.level,
    respawnSeconds: monster.respawn.seconds ?? null,
    icon: monster.icon,
    dropCount: monster.dropCount,
    spoilCount: monster.spoilCount,
    spawnPoints: monster.spawn?.points?.length ?? 0,
  })),
}

writeFileSync(OUT_INDEX, JSON.stringify(index))

let detailBytes = 0
for (const monster of normalized) {
  const file = join(OUT_DIR, `${monster.id}.json`)
  const json = JSON.stringify(monster)
  writeFileSync(file, json)
  detailBytes += json.length
}

const indexBytes = JSON.stringify(index).length
console.log(`monsters: ${normalized.length} of ${total}`)
console.log(`index:    ${OUT_INDEX} (${(indexBytes / 1024).toFixed(1)} KB)`)
console.log(`cards:    ${normalized.length} files (${(detailBytes / 1024 / 1024).toFixed(1)} MB)`)
console.log(`races:    ${index.races.length}, levels: ${index.levels.min}–${index.levels.max}`)
if (normalized.length < total) {
  console.warn(`warning: dataset is incomplete (${normalized.length} of ${total})`)
}
