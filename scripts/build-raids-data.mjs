// Builds the static raid-boss dataset used by the app.
// Input: data/masterwork/raids/parsed.json (scraper output).
// Output: public/raids.json.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PARSED = join(ROOT, 'data/masterwork/raids/parsed.json')
const LIST = join(ROOT, 'data/masterwork/raids/raw/list.json')
const OUT_APP = join(ROOT, 'public/raids.json')
const MAP_FILE = join(ROOT, 'public/raids/map.jpg')
const LIST_URL = 'https://masterwork.wiki/lu4-gamma/posts/post/385-raid-bosses'

if (!existsSync(PARSED)) {
  console.error(`No parsed data at ${PARSED}. Run scripts/scrape-raids.mjs first.`)
  process.exit(1)
}

if (!existsSync(MAP_FILE)) {
  console.error(`No local map at ${MAP_FILE}. Run scripts/fetch-raid-assets.mjs first.`)
  process.exit(1)
}

const parsed = JSON.parse(readFileSync(PARSED, 'utf8'))
const bosses = Object.values(parsed)

/*
 * Картинки в справочнике должны быть локальными: раздел не ходит на вики за
 * иконками. Исходные адреса остаются в parsed.json и в ссылках на источники,
 * а здесь они переводятся в пути внутри public/.
 */
const missingAssets = new Set()

function localAsset(url) {
  if (!url || typeof url !== 'string') return null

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
    else if (path.startsWith('/file/')) relative = `raids/npc/${path.slice('/file/'.length)}`
  } else {
    // Относительный путь — уже локальный. Всё остальное (data:, //host)
    // считается внешней ссылкой и валит сборку.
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

const cleanText = (value) =>
  String(value ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim()

function chanceNumber(value) {
  const match = String(value ?? '').match(/(\d+(?:[.,]\d+)?)/)
  return match ? Number(match[1].replace(',', '.')) : null
}

function bandOf(level) {
  if (!Number.isFinite(level)) return { key: 'unknown', label: 'Без уровня', from: null, to: null }
  if (level >= 70) return { key: '70+', label: '70+', from: 70, to: null }
  if (level >= 64) return { key: '64-69', label: '64–69', from: 64, to: 69 }
  if (level >= 52) return { key: '52-63', label: '52–63', from: 52, to: 63 }
  if (level >= 40) return { key: '40-51', label: '40–51', from: 40, to: 51 }
  return { key: '20-39', label: '20–39', from: 20, to: 39 }
}

function normalizeDrops(rawGroups) {
  const groups = []
  const byName = new Map()
  for (const rawGroup of Array.isArray(rawGroups) ? rawGroups : []) {
    const groupChance = Number.isFinite(rawGroup.chance) ? rawGroup.chance : null
    const items = []
    for (const item of Array.isArray(rawGroup.items) ? rawGroup.items : []) {
      const name = cleanText(item.name)
      if (!name) continue
      const chance = chanceNumber(item.chance)
      const effective =
        groupChance !== null && chance !== null ? (groupChance * chance) / 100 : chance
      const normalized = {
        name,
        grade: cleanText(item.grade),
        icon: localAsset(item.icon),
        count: cleanText(item.count),
        chance: cleanText(item.chance),
        chanceValue: chance,
        effectiveChance: effective === null ? null : Number(effective.toFixed(3)),
        url: item.url || null,
      }
      items.push(normalized)
      if (!byName.has(name) || (byName.get(name).effectiveChance ?? 0) < (effective ?? 0)) {
        byName.set(name, normalized)
      }
    }
    if (items.length) {
      groups.push({ chance: groupChance, id: rawGroup.id ?? null, items })
    }
  }
  const unique = [...byName.values()]
  const valuable = [...unique].sort((a, b) => {
    const grade = (GRADE_RANK[b.grade] ?? 0) - (GRADE_RANK[a.grade] ?? 0)
    if (grade !== 0) return grade
    return (b.effectiveChance ?? 0) - (a.effectiveChance ?? 0)
  })
  return {
    groups,
    uniqueCount: unique.length,
    top: valuable.slice(0, 4),
  }
}

const normalized = bosses
  .map((boss) => {
    const level = Number(boss.level) || boss.levelFrom || null
    const band = bandOf(level)
    const drops = normalizeDrops(boss.drops)
    const point = boss.map?.points?.[0] ?? null
    return {
      id: boss.id,
      name: cleanText(boss.name),
      nameEn: cleanText(boss.nameEn),
      type: cleanText(boss.type),
      level,
      band,
      section: cleanText(boss.section),
      respawn: boss.respawn ?? { type: 'unknown', text: '', hours: null, varianceHours: null },
      stats: boss.stats ?? {},
      skills: (boss.skills ?? []).map((skill) => ({
        name: cleanText(skill.name),
        level: cleanText(skill.level),
        description: cleanText(skill.description).replace(/\n{3,}/g, '\n\n'),
        icon: localAsset(skill.icon),
        url: skill.url || null,
      })),
      drops,
      description: cleanText(boss.description),
      icon: localAsset(boss.icon),
      image: localAsset(boss.image),
      map: boss.map
        ? {
            image: 'raids/map.jpg',
            width: boss.map.width,
            height: boss.map.height,
            point: point ? { x: point.x, y: point.y } : null,
          }
        : null,
      url: boss.url,
      spawnUrl: boss.spawnUrl,
      sources: boss.sources ?? { list: LIST_URL, npc: boss.url, spawn: boss.spawnUrl },
    }
  })
  .sort((a, b) => {
    if ((a.level ?? 999) !== (b.level ?? 999)) return (a.level ?? 999) - (b.level ?? 999)
    return a.name.localeCompare(b.name, 'en')
  })

const generatedAt = new Date().toISOString()
const source = {
  list: LIST_URL,
  npcPattern: 'https://masterwork.wiki/lu4-gamma/npc/{id}-{slug}',
  spawnPattern: 'https://masterwork.wiki/lu4-gamma/npc/spawn/{id}-{slug}',
  scrapedAt: generatedAt,
}

// Сколько всего боссов в списке вики: пока собраны не все, интерфейс должен
// показывать «36 из 158», а не делать вид, что справочник полный.
let total = normalized.length
if (existsSync(LIST)) {
  const list = JSON.parse(readFileSync(LIST, 'utf8'))
  if (Array.isArray(list) && list.length) total = list.length
}

const appData = {
  generatedAt,
  version: 2,
  source,
  count: normalized.length,
  total,
  bands: [
    { key: '20-39', label: '20–39', from: 20, to: 39 },
    { key: '40-51', label: '40–51', from: 40, to: 51 },
    { key: '52-63', label: '52–63', from: 52, to: 63 },
    { key: '64-69', label: '64–69', from: 64, to: 69 },
    { key: '70+', label: '70+', from: 70, to: null },
  ],
  bosses: normalized,
}

if (missingAssets.size) {
  console.error(`Не хватает локальных картинок: ${missingAssets.size}`)
  for (const url of [...missingAssets].slice(0, 20)) console.error('  ' + url)
  if (missingAssets.size > 20) console.error(`  … ещё ${missingAssets.size - 20}`)
  console.error('Запустите npm run raids:assets и повторите сборку.')
  process.exit(1)
}

writeFileSync(OUT_APP, JSON.stringify(appData))

console.log(`bosses: ${normalized.length} of ${total}`)
console.log(`app:  ${OUT_APP} (${(JSON.stringify(appData).length / 1024).toFixed(1)} KB)`)
if (normalized.length < total) {
  console.warn(`warning: dataset is incomplete (${normalized.length} of ${total})`)
}
console.log(
  'bands:',
  appData.bands
    .map((band) => {
      const count = normalized.filter((boss) => boss.band.key === band.key).length
      return `${band.label}: ${count}`
    })
    .join(' · '),
)
console.log(
  'respawn:',
  Object.entries(
    normalized.reduce((acc, boss) => {
      acc[boss.respawn.type] = (acc[boss.respawn.type] ?? 0) + 1
      return acc
    }, {}),
  )
    .map(([type, count]) => `${type}: ${count}`)
    .join(' · '),
)
