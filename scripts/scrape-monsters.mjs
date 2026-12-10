// Sequential, polite scraper for Lu4: Gamma monsters (npc_type=0).
//
// Source list: the wiki search page filtered to monsters with drops and spawns.
// Each monster page already contains stats, passive skills, drop and spoil
// groups, so one page plus the separate spawn page is enough for a full record.
//
// The wiki answers bursts with a small "Preparing Answers" challenge. Requests
// therefore go through a real Chrome page (same origin, cookies, TLS
// fingerprint), strictly one at a time. Raw HTML is cached on disk and every
// parsed monster is written separately, so an interrupted run resumes where it
// stopped instead of starting over.

import { chromium } from 'playwright-core'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  clean,
  parseListPage,
  parseNpcHtml,
  parseSpawnHtml,
  resultTotal,
} from './lib/monsters-parse.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const BASE = join(ROOT, 'data/masterwork/monsters')
const RAW = join(BASE, 'raw')
const LIST_DIR = join(RAW, 'list')
const NPC_DIR = join(RAW, 'npc')
const SPAWN_DIR = join(RAW, 'spawn')
const PARSED_DIR = join(BASE, 'parsed')
const LIST_PATH = join(BASE, 'list.json')
const PARSED_PATH = join(BASE, 'parsed.json')

const SEARCH_URL =
  'https://masterwork.wiki/lu4-gamma/search/result' +
  '?Search%5Brecipe_level_max%5D=12' +
  '&Search%5Bquery%5D=' +
  '&Search%5Bsearch_type%5D=1' +
  '&Search%5Bnpc_type%5D=0' +
  '&Search%5Bnpc_level_min%5D=1' +
  '&Search%5Bnpc_level_max%5D=99' +
  '&Search%5Bnpc_has_drop%5D=1' +
  '&Search%5Bnpc_has_spawn%5D=1' +
  '&Search%5Brecipe_level_min%5D=1'

// 4–6 секунд между запросами: вики отвечает спокойно, а темп остаётся
// заметно ниже того, на который срабатывает защита от серии запросов.
const MIN_DELAY = Math.max(0, Number(process.env.MONSTER_MIN_DELAY ?? 4000))
const MAX_DELAY = Math.max(MIN_DELAY, Number(process.env.MONSTER_MAX_DELAY ?? 6000))
const LIST_MIN_DELAY = Math.max(0, Number(process.env.MONSTER_LIST_DELAY ?? 1500))
const LIMIT = Math.max(0, Number(process.env.MONSTER_LIMIT ?? 0))
const LIST_ONLY = process.env.MONSTER_LIST_ONLY === '1'
const PROFILE = process.env.MONSTER_PROFILE || join(tmpdir(), 'lu4-wiki-chrome')
const CHROME =
  process.env.CHROME_PATH ||
  (process.platform === 'win32'
    ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
    : undefined)

for (const dir of [BASE, RAW, LIST_DIR, NPC_DIR, SPAWN_DIR, PARSED_DIR]) {
  mkdirSync(dir, { recursive: true })
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const humanDelay = () => sleep(MIN_DELAY + Math.random() * (MAX_DELAY - MIN_DELAY))

function loadParsed() {
  if (!existsSync(PARSED_DIR)) return new Map()
  const map = new Map()
  for (const file of readdirSync(PARSED_DIR)) {
    if (!file.endsWith('.json')) continue
    try {
      const data = JSON.parse(readFileSync(join(PARSED_DIR, file), 'utf8'))
      if (data?.id) map.set(Number(data.id), data)
    } catch {
      console.log(`  unreadable parsed file, skipped: ${file}`)
    }
  }
  return map
}

function writeCombined(parsed) {
  const ordered = [...parsed.values()].sort((a, b) => a.id - b.id)
  writeFileSync(PARSED_PATH, JSON.stringify(ordered, null, 2))
}

async function launchBrowser() {
  // После падения Chrome в профиле остаётся SingletonLock, из-за которого
  // следующий запуск отказывается открывать профиль. Файлы блокировки
  // удаляем: процесс, который их держал, уже мёртв.
  for (const lock of ['SingletonLock', 'SingletonCookie', 'SingletonSocket']) {
    try {
      rmSync(join(PROFILE, lock), { force: true })
    } catch {
      // На Windows файла может не быть или он занят — попробуем запуститься так.
    }
  }
  return chromium.launchPersistentContext(PROFILE, {
    executablePath: CHROME,
    headless: false,
    viewport: { width: 1280, height: 900 },
    args: [
      '--disable-blink-features=AutomationControlled',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ],
  })
}

let browser = await launchBrowser()

let page = browser.pages()[0] ?? (await browser.newPage())

async function waitForWiki() {
  for (let i = 0; i < 60; i += 1) {
    const state = await page
      .evaluate(() => ({
        title: document.title,
        text: document.body.innerText.slice(0, 300),
      }))
      .catch(() => ({ title: '', text: '' }))
    if (
      !state.title.includes('Preparing Answers') &&
      /Результаты поиска|NPCs|Поиск/.test(state.text)
    ) {
      return
    }
    await sleep(1000)
  }
  throw new Error('wiki challenge did not pass')
}

async function openListPage() {
  await page
    .goto(`${SEARCH_URL}&per_page=100&page=1`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    })
    .catch(() => {})
  await sleep(1000)
  await waitForWiki()
}

/**
 * Проверяет, что браузер и вкладка живы, и поднимает их заново, если окно
 * закрыли или Chrome упал. Без этого один закрытый браузер съедает все
 * попытки до конца списка и роняет весь прогон.
 */
async function ensureBrowser() {
  let connected = false
  try {
    connected = Boolean(browser.browser()?.isConnected())
  } catch {
    connected = false
  }

  if (connected) {
    const open = browser.pages().find((candidate) => !candidate.isClosed())
    if (open) {
      page = open
      return
    }
    try {
      page = await browser.newPage()
      await openListPage()
      return
    } catch {
      connected = false
    }
  }

  if (!connected) {
    try {
      await browser.close()
    } catch {
      // Старый контекст уже мёртв — закрывать нечего.
    }
    browser = await launchBrowser()
    page = browser.pages()[0] ?? (await browser.newPage())
    await openListPage()
    console.log('  browser restarted')
  }
}

async function fetchViaPage(url, kind) {
  const valid = (text) => {
    if (text.includes('Preparing Answers')) return false
    if (kind === 'spawn') return text.includes('spawn-point') || text.includes('map-bg')
    if (kind === 'npc') return text.includes('item_title') || text.includes('npc_skill_list')
    if (kind === 'list') return text.includes('find_items') || text.includes('Результаты поиска')
    return text.length > 0
  }
  let lastError = ''
  for (let attempt = 1; attempt <= 8; attempt += 1) {
    try {
      const result = await page.evaluate(async (target) => {
        const res = await fetch(target, { credentials: 'include' })
        return { status: res.status, text: await res.text() }
      }, url)
      if (result.status === 200 && valid(result.text)) return result.text
      lastError = `HTTP ${result.status}, ${result.text.length} bytes, kind ${kind}`
    } catch (error) {
      lastError = error.message
    }
    console.log(`  retry ${attempt}/8: ${lastError}`)

    // Закрытый браузер не оживёт сам: ждать восемь раз по полминуты
    // бессмысленно, поднимаем его сразу.
    if (attempt >= 2 || /closed|crash/i.test(lastError)) {
      try {
        await ensureBrowser()
      } catch (error) {
        lastError = `browser restart failed: ${error.message}`
        console.log(`  ${lastError}`)
      }
    }

    await sleep(4000 + attempt * 3000)
  }
  throw new Error(`failed to fetch ${url}: ${lastError}`)
}

async function buildList() {
  if (existsSync(LIST_PATH)) {
    const cached = JSON.parse(readFileSync(LIST_PATH, 'utf8'))
    if (Array.isArray(cached) && cached.length) {
      console.log(`list: ${cached.length} monsters (cached)`)
      return cached
    }
  }

  console.log('list: fetching search pages')
  await openListPage()

  const entries = new Map()
  let total = null
  for (let pageNumber = 1; pageNumber <= 30; pageNumber += 1) {
    const url = `${SEARCH_URL}&per_page=100&page=${pageNumber}`
    const file = join(LIST_DIR, `page-${String(pageNumber).padStart(2, '0')}.html`)
    let html
    if (existsSync(file)) {
      html = readFileSync(file, 'utf8')
    } else {
      html = await fetchViaPage(url, 'list')
      writeFileSync(file, html)
      await sleep(LIST_MIN_DELAY)
    }
    if (total === null) total = resultTotal(html)
    const pageEntries = parseListPage(html)
    console.log(
      `  page ${pageNumber}: ${pageEntries.length} entries, total ${total ?? '?'}, collected ${entries.size}`,
    )
    for (const entry of pageEntries) {
      if (!entries.has(entry.npcId)) entries.set(entry.npcId, entry)
    }
    if (pageEntries.length === 0) break
    if (total && entries.size >= total) break
  }

  const list = [...entries.values()].sort((a, b) => a.npcId - b.npcId)
  writeFileSync(LIST_PATH, JSON.stringify(list, null, 2))
  console.log(`list: ${list.length} monsters${total ? ` (expected ${total})` : ''}`)
  if (total && list.length !== total) {
    throw new Error(`list is incomplete: ${list.length} of ${total}`)
  }
  return list
}

const list = await buildList()
if (LIST_ONLY) {
  await browser.close()
  process.exit(0)
}

// Даже с готовым списком вкладке нужен доверенный адрес вики: fetch с
// about:blank блокируется CORS, и первый монстр тратит попытки впустую.
await openListPage()

const parsed = loadParsed()
const done = new Set(parsed.keys())
console.log(`monsters: ${list.length}, already parsed: ${done.size}`)

let consecutiveFailures = 0
const startedAt = Date.now()
let processed = 0
const pending = list.filter((entry) => !done.has(entry.npcId))
if (LIMIT > 0) pending.splice(LIMIT)

for (let index = 0; index < pending.length; index += 1) {
  const entry = pending[index]
  const id = entry.npcId

  const npcPath = join(NPC_DIR, `${id}.html`)
  const spawnPath = join(SPAWN_DIR, `${id}.html`)
  const npcUrl = entry.href
  const spawnUrl = entry.spawnUrl

  console.log(`[${index + 1}/${pending.length}] ${id} ${entry.name}`)

  let npcHtml
  if (existsSync(npcPath)) {
    npcHtml = readFileSync(npcPath, 'utf8')
  } else {
    try {
      npcHtml = await fetchViaPage(npcUrl, 'npc')
      writeFileSync(npcPath, npcHtml)
      consecutiveFailures = 0
      await humanDelay()
    } catch (error) {
      consecutiveFailures += 1
      console.log(`  npc skipped: ${error.message}`)
      if (consecutiveFailures >= 3) {
        console.log('three failures in a row, stopping so the wiki can calm down')
        break
      }
      continue
    }
  }

  let spawnHtml = ''
  let spawnFailed = false
  if (existsSync(spawnPath)) {
    spawnHtml = readFileSync(spawnPath, 'utf8')
  } else {
    try {
      spawnHtml = await fetchViaPage(spawnUrl, 'spawn')
      writeFileSync(spawnPath, spawnHtml)
      consecutiveFailures = 0
      await humanDelay()
    } catch (error) {
      spawnFailed = true
      consecutiveFailures += 1
      console.log(`  spawn skipped: ${error.message}`)
    }
  }

  if (spawnFailed) {
    if (consecutiveFailures >= 3) {
      console.log('three failures in a row, stopping so the wiki can calm down')
      break
    }
    continue
  }

  let npcData
  try {
    npcData = parseNpcHtml(npcHtml, entry)
  } catch (error) {
    console.log(`  parse failed: ${error.message}`)
    continue
  }
  const spawn = spawnHtml ? parseSpawnHtml(spawnHtml) : null

  const record = {
    id,
    ...npcData,
    icon: entry.icon || null,
    url: npcUrl,
    spawnUrl,
    spawn,
    kind: 'monster',
    sources: {
      list: SEARCH_URL,
      npc: npcUrl,
      spawn: spawnUrl,
      scrapedAt: new Date().toISOString(),
    },
  }

  writeFileSync(join(PARSED_DIR, `${id}.json`), JSON.stringify(record, null, 2))
  parsed.set(id, record)
  done.add(id)
  processed += 1

  if (processed % 10 === 0) {
    writeCombined(parsed)
    const elapsed = (Date.now() - startedAt) / 1000
    const perItem = elapsed / processed
    const left = Math.max(0, pending.length - index - 1)
    const etaMinutes = Math.round((perItem * left) / 60)
    console.log(
      `  checkpoint: ${parsed.size} monsters, ${processed} this run, ~${etaMinutes} min left`,
    )
  }
}

writeCombined(parsed)
console.log(`done: ${parsed.size} monsters -> ${PARSED_PATH}`)
await browser.close()
process.exit(0)
