// Rebuilds parsed monster records from cached HTML without any network calls.
// Useful after a parser fix: raw pages stay untouched, only parsed/*.json and
// parsed.json are rewritten.

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseNpcHtml, parseSpawnHtml } from './lib/monsters-parse.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const BASE = join(ROOT, 'data/masterwork/monsters')
const RAW = join(BASE, 'raw')
const PARSED_DIR = join(BASE, 'parsed')
const LIST_PATH = join(BASE, 'list.json')
const PARSED_PATH = join(BASE, 'parsed.json')

if (!existsSync(LIST_PATH)) {
  console.error(`Нет списка монстров: ${LIST_PATH}. Сначала запустите скрапер.`)
  process.exit(1)
}

const list = JSON.parse(readFileSync(LIST_PATH, 'utf8'))
const previous = new Map()
for (const file of readdirSync(PARSED_DIR)) {
  if (!file.endsWith('.json')) continue
  try {
    const data = JSON.parse(readFileSync(join(PARSED_DIR, file), 'utf8'))
    if (data?.id) previous.set(Number(data.id), data)
  } catch {
    // Битый файл всё равно будет перезаписан, если есть raw HTML.
  }
}

const parsed = new Map()
const missing = []
let rebuilt = 0

for (const entry of list) {
  const id = entry.npcId
  const npcPath = join(RAW, 'npc', `${id}.html`)
  const spawnPath = join(RAW, 'spawn', `${id}.html`)
  if (!existsSync(npcPath) || !existsSync(spawnPath)) {
    missing.push(id)
    continue
  }

  const npcHtml = readFileSync(npcPath, 'utf8')
  const spawnHtml = readFileSync(spawnPath, 'utf8')
  const data = parseNpcHtml(npcHtml, entry)
  const spawn = parseSpawnHtml(spawnHtml)
  const before = previous.get(id)
  const record = {
    id,
    ...data,
    icon: entry.icon || before?.icon || null,
    url: entry.href,
    spawnUrl: entry.spawnUrl,
    spawn,
    kind: 'monster',
    sources: before?.sources ?? {
      list: 'https://masterwork.wiki/lu4-gamma/search/result',
      npc: entry.href,
      spawn: entry.spawnUrl,
      scrapedAt: new Date().toISOString(),
    },
  }
  writeFileSync(join(PARSED_DIR, `${id}.json`), JSON.stringify(record, null, 2))
  parsed.set(id, record)
  rebuilt += 1
}

const ordered = [...parsed.values()].sort((a, b) => a.id - b.id)
writeFileSync(PARSED_PATH, JSON.stringify(ordered, null, 2))

console.log(`Пересобрано: ${rebuilt} из ${list.length}`)
if (missing.length) {
  console.warn(`Нет raw HTML у ${missing.length} монстров: ${missing.slice(0, 20).join(', ')}`)
  process.exit(1)
}
console.log(`Готово: ${PARSED_PATH}`)
