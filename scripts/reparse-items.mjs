// Rebuilds parsed item records from cached HTML without any network calls.
// Useful after a parser fix: raw pages stay untouched, only parsed/*.json and
// parsed.json are rewritten.

import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseItemHtml } from './lib/items-parse.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const BASE = join(ROOT, 'data/masterwork/items')
const RAW = join(BASE, 'raw')
const PARSED_DIR = join(BASE, 'parsed')
const LIST_PATH = join(BASE, 'list.json')
const PARSED_PATH = join(BASE, 'parsed.json')
const ALLOW_PARTIAL = process.env.ITEMS_ALLOW_PARTIAL === '1'

if (!existsSync(LIST_PATH)) {
  console.error(`Нет списка предметов: ${LIST_PATH}. Сначала запустите npm run items:list.`)
  process.exit(1)
}

const list = JSON.parse(readFileSync(LIST_PATH, 'utf8'))
const previous = new Map()
if (existsSync(PARSED_DIR)) {
  for (const file of readdirSync(PARSED_DIR)) {
    if (!file.endsWith('.json')) continue
    try {
      const data = JSON.parse(readFileSync(join(PARSED_DIR, file), 'utf8'))
      if (data?.id) previous.set(Number(data.id), data)
    } catch {
      // Битый parsed-файл будет перезаписан из raw HTML.
    }
  }
}

/*
 * В базе есть карточки, которых нет в списке дропа: предметы рынка, рецепты
 * из строки «Рецепты» и новые расходники. Их raw-файлы уже лежат рядом, и
 * повторный разбор не должен их терять. Метаданные берём из рынка, из прежней
 * записи или из ссылки на рецепт — этого хватает, чтобы разобрать страницу
 * даже без строки дропа.
 */
const meta = new Map()
const addMeta = (entry) => {
  const id = Number(entry?.id)
  if (!id || !entry.url) return
  if (!meta.has(id)) {
    meta.set(id, {
      id,
      name: entry.name || '',
      grade: entry.grade || null,
      icon: entry.icon || null,
      panelIcon: entry.panelIcon || null,
      url: entry.url,
    })
  }
}
const listById = new Map(list.map((entry) => [Number(entry.id), entry]))
for (const entry of list) addMeta(entry)
const MARKET_PATH = join(ROOT, 'public/market.json')
if (existsSync(MARKET_PATH)) {
  try {
    const market = JSON.parse(readFileSync(MARKET_PATH, 'utf8'))
    for (const item of market.items ?? []) addMeta(item)
  } catch {
    // Рынок может быть ещё не собран — список дропа всё равно разберётся.
  }
}
for (const item of previous.values()) {
  addMeta(item)
  for (const link of item.recipes ?? []) addMeta(link)
}

const rawIds = existsSync(RAW)
  ? readdirSync(RAW)
      .filter((file) => file.endsWith('.html'))
      .map((file) => Number(file.slice(0, -5)))
      .filter((id) => Number.isFinite(id) && id > 0)
  : []
const ids = [...new Set([...listById.keys(), ...rawIds])].sort((a, b) => a - b)

const parsed = new Map()
const missing = []
const failed = []
for (const id of ids) {
  const entry = listById.get(id) ?? meta.get(id) ?? previous.get(id) ?? { id, name: '', url: null }
  const rawPath = join(RAW, `${id}.html`)
  if (!existsSync(rawPath)) {
    if (listById.has(id)) missing.push(id)
    continue
  }
  try {
    const html = readFileSync(rawPath, 'utf8')
    const data = parseItemHtml(html, entry)
    const old = previous.get(id)
    const record = {
      id,
      ...data,
      grade: data.grade || entry.grade || null,
      icon: data.icon || entry.icon || null,
      panelIcon: data.panelIcon || entry.panelIcon || null,
      url: entry.url || data.url,
      sources: {
        page: entry.url || data.url,
        scrapedAt: old?.sources?.scrapedAt || statSync(rawPath).mtime.toISOString(),
      },
    }
    writeFileSync(join(PARSED_DIR, `${id}.json`), JSON.stringify(record, null, 2) + '\n', 'utf8')
    parsed.set(id, record)
  } catch (error) {
    failed.push({ id, name: entry.name, error: error.message })
  }
}

const ordered = [...parsed.values()].sort((a, b) => a.id - b.id)
writeFileSync(PARSED_PATH, JSON.stringify(ordered, null, 2) + '\n', 'utf8')

console.log(`Разобрано: ${parsed.size} из ${ids.length}`)
if (missing.length) console.warn(`  нет raw HTML: ${missing.length} (${missing.slice(0, 10).join(', ')})`)
if (failed.length) {
  console.warn(`  ошибок разбора: ${failed.length}`)
  for (const item of failed.slice(0, 10)) console.warn(`    ${item.id} ${item.name}: ${item.error}`)
}
if ((missing.length || failed.length) && !ALLOW_PARTIAL) process.exit(1)
console.log(`Файл: ${PARSED_PATH}`)
