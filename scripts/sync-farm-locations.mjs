#!/usr/bin/env node
/*
 * Синхронизация локаций раздела «Фарм» с внешним справочником (уровни 1–80).
 *
 * Страница-источник группирует мобов по спотам (локациям) так, как нужно нам.
 * Скрипт снимает эту группировку (английские названия, порядок и состав)
 * и сопоставляет строки с id наших монстров. Результат —
 * data/farm-locations.json, который затем читает scripts/build-farm-data.mjs.
 *
 * Ничего не коммитит и не деплоит.
 */
import { createRequire } from 'node:module'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const argv = process.argv.slice(2)
const option = (name, fallback) => {
  const i = argv.indexOf(name)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback
}
const ROOT = resolve(option('--repo', process.env.PARTY_PILOT_REPO || 'D:/lu4partypilot'))
const SOURCE_URL = option('--url', process.env.FARM_LOCATIONS_URL || '').trim()
if (!SOURCE_URL) {
  console.error('Укажите URL источника: --url <url> или FARM_LOCATIONS_URL=<url>')
  process.exit(1)
}
let ORIGIN
try {
  const parsed = new URL(SOURCE_URL)
  if (!/^https?:$/.test(parsed.protocol)) throw new Error('нужен http(s)-адрес')
  ORIGIN = parsed.origin
} catch (e) {
  console.error(`Некорректный URL источника: ${e.message}`)
  process.exit(1)
}
const OUT = join(ROOT, 'data', 'farm-locations.json')
const MON_LIST = join(ROOT, 'data', 'masterwork', 'monsters', 'list.json')
const MON_PARSED = join(ROOT, 'data', 'masterwork', 'monsters', 'parsed.json')
const CHROME =
  process.env.CHROME_PATH ||
  (process.platform === 'win32'
    ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
    : undefined)

const require = createRequire(join(ROOT, 'package.json'))
const { chromium } = require('playwright-core')

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[^a-zа-яё0-9]+/gi, ' ')
    .trim()
const slugify = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'spot'

/* --------------------------------------------------- translation map from JS */
async function loadEnglishTranslation() {
  const html = await (await fetch(SOURCE_URL, { headers: { 'User-Agent': 'Mozilla/5.0' } })).text()
  const src = html.match(/<script[^>]+src="([^"]+)"/)?.[1]
  if (!src) return {}
  const jsUrl = new URL(src, ORIGIN).href
  const bundle = await (await fetch(jsUrl)).text()
  const anchor = bundle.indexOf('"Silent Valley"')
  if (anchor < 0) return {}
  const start = bundle.lastIndexOf('={', anchor)
  if (start < 0) return {}
  let p = start + 1
  let depth = 0
  let inStr = false
  let esc = false
  let end = -1
  for (; p < bundle.length; p += 1) {
    const ch = bundle[p]
    if (inStr) {
      if (esc) {
        esc = false
        continue
      }
      if (ch === '\\') {
        esc = true
        continue
      }
      if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') {
      inStr = true
      continue
    }
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) {
        end = p
        break
      }
    }
  }
  if (end < 0) return {}
  const literal = bundle.slice(start + 1, end + 1)
  try {
    // Это литерал объекта переводов с самой вики (только строки и ключи).
    return new Function(`"use strict"; return (${literal});`)()
  } catch {
    return {}
  }
}

function translate(map, value) {
  if (!value || value === '—') return value
  if (map[value]) return map[value]
  for (const sep of [' - ', ' · ', ': ']) {
    const idx = value.lastIndexOf(sep)
    if (idx < 0) continue
    const left = translate(map, value.slice(0, idx))
    const right = translate(map, value.slice(idx + sep.length))
    return `${left}${sep}${right}`
  }
  return value
}

/* ------------------------------------------------------------- local monsters */
function localMonsters() {
  const byId = new Map()
  if (existsSync(MON_PARSED)) {
    try {
      const arr = JSON.parse(readFileSync(MON_PARSED, 'utf8'))
      for (const m of Array.isArray(arr) ? arr : []) byId.set(Number(m.id), m)
    } catch {
      /* файл может обновляться скрейпером — ниже есть list.json */
    }
  }
  if (existsSync(MON_LIST)) {
    try {
      const list = JSON.parse(readFileSync(MON_LIST, 'utf8'))
      for (const e of Array.isArray(list) ? list : []) {
        const id = Number(e.npcId)
        const cur = byId.get(id)
        if (!cur) byId.set(id, { id, name: e.name, level: e.level ?? null })
        else {
          if (e.name) cur.name = e.name
          if (cur.level == null && e.level != null) cur.level = e.level
        }
      }
    } catch {
      /* ignore */
    }
  }
  return [...byId.values()].sort((a, b) => Number(a.id) - Number(b.id))
}

/* --------------------------------------------------------- rendered source page */
async function scrapeRenderedGroups() {
  if (!CHROME || !existsSync(CHROME)) throw new Error(`Не найден Chrome: ${CHROME}`)
  const browser = await chromium.launch({ executablePath: CHROME, headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US' })
    await page.goto(SOURCE_URL, { waitUntil: 'networkidle', timeout: 90_000 })
    await page.waitForTimeout(1500)
    return await page.evaluate(() => {
      const rows = [...document.querySelectorAll('tr')]
      const groups = []
      let cur = null
      for (const tr of rows) {
        const head = tr.querySelector('td[colspan="6"]')
        if (head) {
          const nameEl = head.querySelector('span.truncate')
          const countEl = [...head.querySelectorAll('span')].find((s) => /mobs?/i.test(s.textContent))
          const rawHeader = head.innerText.replace(/\s+/g, ' ').trim()
          const name = (nameEl?.textContent || rawHeader).replace(/\s+(PARTY|SOLO|MINI|GROUP)\b.*$/i, '').trim()
          cur = { name, meta: countEl ? countEl.textContent.trim() : '', rawHeader, mobs: [] }
          groups.push(cur)
          continue
        }
        if (!cur || /Top drop/i.test(tr.innerText)) continue
        const tds = [...tr.querySelectorAll('td')]
        if (tds.length < 3) continue
        const cellTexts = tds.map((td) => td.innerText.replace(/\s+/g, ' ').trim())
        const name = cellTexts[1]
        const lvl = Number(cellTexts[0])
        if (!name || !Number.isFinite(lvl)) continue
        cur.mobs.push({ name, lvl })
      }
      return groups
    })
  } finally {
    await browser.close()
  }
}

/* -------------------------------------------------------------------- main */
const [translation, apiRes, locRes, groupsRaw, local] = await Promise.all([
  loadEnglishTranslation(),
  fetch(`${ORIGIN}/api/monsters`, { headers: { Accept: 'application/json' } }).then((r) => r.json()),
  fetch(`${ORIGIN}/api/locations`, { headers: { Accept: 'application/json' } }).then((r) => r.json()),
  scrapeRenderedGroups(),
  Promise.resolve(localMonsters()),
])
const apiById = new Map(
  (Array.isArray(apiRes?.monsters) ? apiRes.monsters : []).map((m) => [Number(m.id), m]),
)
const locations = locRes?.locations ?? {}

// Кандидаты нашего монстра по нормализованному имени и уровню.
const candidates = new Map()
for (const m of local) {
  const key = `${norm(m.name)}|${m.level}`
  if (!candidates.has(key)) candidates.set(key, [])
  candidates.get(key).push(Number(m.id))
}

const used = new Set()
const zones = []
const seenIds = new Map()
const ambiguous = []
const questMonsterIds = new Set()
const localById = new Map(local.map((m) => [Number(m.id), m]))

function pushZone(id, name, hint, monsterIds) {
  let finalId = id
  if (seenIds.has(finalId)) {
    const n = seenIds.get(finalId) + 1
    seenIds.set(finalId, n)
    finalId = `${finalId}-${n}`
  } else seenIds.set(finalId, 0)
  zones.push({ id: finalId, name, hint, order: zones.length, monsterIds })
}

for (const g of groupsRaw) {
  const parentPrefix = g.name.includes(':') ? g.name.split(':')[0].trim() : ''
  const partyText = (g.rawHeader.match(/\b(PARTY|SOLO|MINI|GROUP)\b/gi) || [])
    .map((x) => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase())
  const hintParts = []
  if (parentPrefix && parentPrefix !== g.name) hintParts.push(parentPrefix)
  if (partyText.length) hintParts.push([...new Set(partyText)].join(' · '))
  const hint = hintParts.join(' · ')

  const monsterIds = []
  for (const row of g.mobs) {
    const key = `${norm(row.name)}|${row.lvl}`
    const pool = (candidates.get(key) || []).filter((mid) => !used.has(mid))
    let chosen = null
    if (pool.length === 1) chosen = pool[0]
    else if (pool.length > 1) {
      const exact = pool.filter((mid) => {
        const api = apiById.get(mid)
        return (api?.locations || []).some(
          (l) => translate(translation, l) === g.name || l === g.name,
        )
      })
      if (exact.length === 1) chosen = exact[0]
      else {
        // Одинаковые имя+уровень в одной и той же локации — берём любой
        // ещё не занятый id: для справочника они взаимозаменяемы.
        chosen = pool[0]
        ambiguous.push({ zone: g.name, name: row.name, lvl: row.lvl, ids: pool.length })
      }
    }
    if (chosen == null) {
      console.warn(`  не сопоставлен моб: ${g.name} / ${row.name} (ур. ${row.lvl})`)
      continue
    }
    used.add(chosen)
    monsterIds.push(chosen)
  }

  // Квестовых монстров в разделе «Фарм» не учитываем.
  if (g.name === 'Quest Monsters') {
    for (const id of monsterIds) questMonsterIds.add(id)
    continue
  }

  // Безымянную группу «—» раскладываем по двум лагерям:
  // Blackbanner + именные командиры и Vanor Silenos.
  if (g.name === '—') {
    const blackbanner = []
    const vanor = []
    for (const id of monsterIds) {
      const name = localById.get(id)?.name || ''
      if (/^Vanor Silenos\b/i.test(name)) vanor.push(id)
      else blackbanner.push(id)
    }
    if (blackbanner.length) {
      pushZone(
        'ancient-battleground-blackbanner-camp',
        'Ancient Battleground: Blackbanner Camp',
        'Ancient Battleground',
        blackbanner,
      )
    }
    if (vanor.length) {
      pushZone('vanor-silenos-camp', 'Vanor Silenos Camp', 'Plains of Glory', vanor)
    }
    continue
  }

  pushZone(slugify(g.name), g.name, hint, monsterIds)
}

const assignedZoneByMonster = new Map()
for (const z of zones) for (const mid of z.monsterIds) assignedZoneByMonster.set(mid, z.id)
const unassigned = local
  .filter((m) => {
    const id = Number(m.id)
    return !assignedZoneByMonster.has(id) && !questMonsterIds.has(id)
  })
  .map((m) => ({ id: Number(m.id), name: m.name, level: m.level ?? null }))
const excludedQuest = [...questMonsterIds]
  .map((id) => localById.get(id))
  .filter(Boolean)
  .map((m) => ({ id: Number(m.id), name: m.name, level: m.level ?? null }))
  .sort((a, b) => a.id - b.id)

const payload = {
  generatedAt: new Date().toISOString(),
  zones: zones.map((z) => ({
    id: z.id,
    name: z.name,
    hint: z.hint,
    order: z.order,
    monsterIds: z.monsterIds,
  })),
  unassigned,
  excludedQuest,
}
writeFileSync(OUT, JSON.stringify(payload, null, 2))

const totalMonsters = zones.reduce((sum, z) => sum + z.monsterIds.length, 0)
console.log(`синхронизация: ${zones.length} локаций, ${totalMonsters} монстров в локациях`)
console.log(`квестовых исключено: ${excludedQuest.length}`)
console.log(`не попали ни в одну локацию: ${unassigned.length}`)
for (const m of unassigned) console.log(`  ${m.id}\t${m.name}\tL${m.level ?? '?'}`)
if (ambiguous.length) {
  console.log(`неоднозначных одинаковых имён в одной локации: ${ambiguous.length} (распределены по id)`)
}
console.log(`сохранено: ${OUT}`)
