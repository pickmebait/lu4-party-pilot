// Sequential, polite scraper for Lu4: Gamma item cards.
//
// Every item that occurs in a monster drop or spoil group has already been
// listed in data/masterwork/items/list.json. This script downloads the item
// card once, caches the raw HTML and writes a parsed record next to it. A run
// can be interrupted and resumed: cached pages are not requested again.
//
// The wiki protects bursts with a "Preparing Answers" page, so requests go
// through a real Chrome page, strictly one at a time, with a 4-6 second pause.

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
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseItemHtml } from './lib/items-parse.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const BASE = join(ROOT, 'data/masterwork/items')
const RAW = join(BASE, 'raw')
const PARSED_DIR = join(BASE, 'parsed')
// По умолчанию список строится по дропу монстров. Для разовых выборок
// (например, всех Unidentified предметов) можно передать свой JSON-список.
const LIST_PATH = process.env.ITEM_LIST_PATH
  ? resolve(process.env.ITEM_LIST_PATH)
  : join(BASE, 'list.json')
const PARSED_PATH = join(BASE, 'parsed.json')

const MIN_DELAY = Math.max(0, Number(process.env.ITEM_MIN_DELAY ?? 4000))
const MAX_DELAY = Math.max(MIN_DELAY, Number(process.env.ITEM_MAX_DELAY ?? 6000))
const LIMIT = Math.max(0, Number(process.env.ITEM_LIMIT ?? 0))
// После пачки карточек нужна передышка длиннее обычной: 10 секунд на каждые 25.
const BATCH = Math.max(1, Number(process.env.ITEM_BATCH ?? 25))
const BATCH_PAUSE = Math.max(0, Number(process.env.ITEM_BATCH_PAUSE ?? 10000))
const FORCE = process.env.ITEM_FORCE === '1'
const PROFILE = process.env.ITEM_PROFILE || join(tmpdir(), 'lu4-wiki-chrome')
const CHROME =
  process.env.CHROME_PATH ||
  (process.platform === 'win32'
    ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
    : undefined)

for (const dir of [BASE, RAW, PARSED_DIR]) mkdirSync(dir, { recursive: true })

if (!existsSync(LIST_PATH)) {
  console.error(`Нет списка предметов: ${LIST_PATH}. Сначала запустите npm run items:list.`)
  process.exit(1)
}

const list = JSON.parse(readFileSync(LIST_PATH, 'utf8'))
if (!Array.isArray(list) || !list.length) {
  console.error('Список предметов пуст')
  process.exit(1)
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const humanDelay = () => sleep(MIN_DELAY + Math.random() * (MAX_DELAY - MIN_DELAY))

function loadParsed() {
  const map = new Map()
  if (!existsSync(PARSED_DIR)) return map
  for (const file of readdirSync(PARSED_DIR)) {
    if (!file.endsWith('.json')) continue
    try {
      const data = JSON.parse(readFileSync(join(PARSED_DIR, file), 'utf8'))
      if (data?.id) map.set(Number(data.id), data)
    } catch {
      console.log(`  нечитаемый parsed-файл, пропущен: ${file}`)
    }
  }
  return map
}

function writeCombined(parsed) {
  const ordered = [...parsed.values()].sort((a, b) => a.id - b.id)
  writeFileSync(PARSED_PATH, JSON.stringify(ordered, null, 2) + '\n', 'utf8')
}

async function launchBrowser() {
  // На Windows после падения Chrome остаются SingletonLock и соседние файлы.
  // Без их удаления следующий запуск с тем же профилем не стартует.
  for (const lock of ['SingletonLock', 'SingletonCookie', 'SingletonSocket']) {
    try {
      rmSync(join(PROFILE, lock), { force: true })
    } catch {
      // Файл может быть занят уже закрывающимся процессом — попробуем дальше.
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

let browser = null
let page = null
let firstUrl = list[0].url

async function waitForWiki() {
  for (let i = 0; i < 60; i += 1) {
    const state = await page
      .evaluate(() => ({
        title: document.title,
        text: document.body.innerText.slice(0, 300),
      }))
      .catch(() => ({ title: '', text: '' }))
    if (!state.title.includes('Preparing Answers') && state.text.length > 100) return
    await sleep(1000)
  }
  throw new Error('wiki challenge did not pass')
}

async function openFirstPage() {
  await page
    .goto(firstUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    .catch(() => {})
  await sleep(1000)
  await waitForWiki()
}

async function ensureBrowser() {
  let connected = false
  try {
    connected = Boolean(browser?.browser()?.isConnected())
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
      await openFirstPage()
      return
    } catch {
      connected = false
    }
  }

  if (browser) {
    try {
      await browser.close()
    } catch {
      // Браузер уже мог закрыться сам.
    }
  }
  browser = await launchBrowser()
  page = browser.pages()[0] ?? (await browser.newPage())
  await openFirstPage()
  console.log('  браузер перезапущен')
}

async function navigateViaPage(url) {
  await page
    .goto(url, { waitUntil: 'domcontentloaded', timeout: 90_000 })
    .catch(() => {})
  for (let i = 0; i < 25; i += 1) {
    const state = await page
      .evaluate(() => ({
        title: document.title,
        text: document.body.innerText.slice(0, 400),
      }))
      .catch(() => ({ title: '', text: '' }))
    const challenged =
      state.title.includes('Preparing Answers') ||
      state.text.includes('Preparing Answers') ||
      state.text.includes('Anti-DDoS')
    if (!challenged) {
      const html = await page.content()
      if (html.includes('item_title')) return html
    }
    await sleep(1500)
  }
  return null
}

async function fetchViaPage(url) {
  let lastError = ''
  for (let attempt = 1; attempt <= 8; attempt += 1) {
    try {
      const result = await page.evaluate(async (target) => {
        // Если вики зависла, запрос не должен висеть вечно.
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 30_000)
        try {
          const res = await fetch(target, {
            credentials: 'include',
            signal: controller.signal,
          })
          return { status: res.status, text: await res.text() }
        } finally {
          clearTimeout(timer)
        }
      }, url)
      if (
        result.status === 200 &&
        result.text.includes('item_title') &&
        !result.text.includes('Preparing Answers')
      ) {
        return result.text
      }
      // Антибот-заглушка не пропускает обычный fetch: она ждёт, пока её
      // скрипт отработает в настоящей странице. Открываем адрес заново.
      if (
        result.status === 200 &&
        (result.text.includes('Preparing Answers') ||
          result.text.includes('Anti-DDoS'))
      ) {
        console.log('  антибот-заглушка, открываем страницу заново')
        const html = await navigateViaPage(url)
        if (html) return html
        lastError = 'антибот-заглушка не снялась'
      } else {
        lastError = `HTTP ${result.status}, ${result.text.length} bytes`
      }
    } catch (error) {
      lastError = error.message
    }
    console.log(`  повтор ${attempt}/8: ${lastError}`)
    if (attempt >= 2 || /closed|crash/i.test(lastError)) {
      try {
        await ensureBrowser()
      } catch (error) {
        lastError = `перезапуск браузера не удался: ${error.message}`
        console.log(`  ${lastError}`)
      }
    }
    await sleep(4000 + attempt * 3000)
  }
  throw new Error(`не удалось скачать ${url}: ${lastError}`)
}

const parsed = loadParsed()
const pending = list.filter(
  (entry) =>
    FORCE ||
    !existsSync(join(RAW, `${entry.id}.html`)) ||
    !existsSync(join(PARSED_DIR, `${entry.id}.json`)),
)
if (LIMIT > 0) pending.splice(LIMIT)

console.log(`Предметов в списке: ${list.length}, уже разобрано: ${parsed.size}`)
console.log(`К загрузке/разбору: ${pending.length}`)
console.log(`Пауза между запросами: ${MIN_DELAY}–${MAX_DELAY} мс`)

if (!pending.length) {
  writeCombined(parsed)
  console.log(`Готово: ${parsed.size} предметов -> ${PARSED_PATH}`)
  process.exit(0)
}

const needsNetwork =
  FORCE || pending.some((entry) => !existsSync(join(RAW, `${entry.id}.html`)))
if (needsNetwork) {
  browser = await launchBrowser()
  page = browser.pages()[0] ?? (await browser.newPage())
  firstUrl =
    (FORCE
      ? pending[0]?.url
      : pending.find((entry) => !existsSync(join(RAW, `${entry.id}.html`)))?.url) ?? firstUrl
  await openFirstPage()
}

let consecutiveFailures = 0
let fetched = 0
let reused = 0
let parseFailures = 0
const startedAt = Date.now()

for (let index = 0; index < pending.length; index += 1) {
  const entry = pending[index]
  const rawPath = join(RAW, `${entry.id}.html`)
  const parsedPath = join(PARSED_DIR, `${entry.id}.json`)
  let html

  if (!FORCE && existsSync(rawPath)) {
    html = readFileSync(rawPath, 'utf8')
    reused += 1
  } else {
    try {
      html = await fetchViaPage(entry.url)
      writeFileSync(rawPath, html, 'utf8')
      fetched += 1
      consecutiveFailures = 0
      // Каждые 25 карточек — длинная пауза: вики перестаёт отвечать, если
      // запросы идут ровным потоком без передышки.
      if (fetched % BATCH === 0) {
        console.log(`  пауза ${BATCH_PAUSE} мс после ${fetched} карточек`)
        await sleep(BATCH_PAUSE)
      } else {
        await humanDelay()
      }
    } catch (error) {
      consecutiveFailures += 1
      console.log(`  [${entry.id}] ${entry.name}: ${error.message}`)
      if (consecutiveFailures >= 3) {
        console.log('три ошибки подряд — останавливаемся, чтобы вики успокоилась')
        break
      }
      continue
    }
  }

  console.log(`[${index + 1}/${pending.length}] ${entry.id} ${entry.name}`)
  try {
    const data = parseItemHtml(html, entry)
    const record = {
      id: entry.id,
      ...data,
      grade: data.grade || entry.grade || null,
      icon: data.icon || entry.icon || null,
      panelIcon: data.panelIcon || entry.panelIcon || null,
      url: entry.url,
      sources: {
        page: entry.url,
        scrapedAt: new Date().toISOString(),
      },
    }
    writeFileSync(parsedPath, JSON.stringify(record, null, 2) + '\n', 'utf8')
    parsed.set(entry.id, record)
  } catch (error) {
    parseFailures += 1
    console.log(`  разбор не удался: ${error.message}`)
  }

  if ((fetched + reused) % 10 === 0) {
    writeCombined(parsed)
    const elapsed = (Date.now() - startedAt) / 1000
    const perItem = elapsed / Math.max(1, fetched + reused)
    const left = Math.max(0, pending.length - index - 1)
    console.log(
      `  контроль: ${parsed.size} предметов, скачано ${fetched}, из кеша ${reused}, ` +
        `~${Math.round((perItem * left) / 60)} мин осталось`,
    )
  }
}

writeCombined(parsed)
console.log(
  `Готово: ${parsed.size} предметов, скачано ${fetched}, из кеша ${reused}, ` +
    `ошибок разбора ${parseFailures} -> ${PARSED_PATH}`,
)
if (browser) await browser.close()
process.exit(0)
