// Sequential, polite scraper for Lu4: Gamma raid bosses.
// Fetches through the already-open Chrome tab (same origin, real browser
// cookies and TLS fingerprint), so the wiki anti-bot check stays satisfied.
// Raw HTML is cached on disk; reruns skip completed bosses.

import { chromium } from 'playwright-core'
import * as cheerio from 'cheerio'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const RAW = join(ROOT, 'data/masterwork/raids/raw')
const NPC_DIR = join(RAW, 'npc')
const SPAWN_DIR = join(RAW, 'spawn')
const PARSED_PATH = join(ROOT, 'data/masterwork/raids/parsed.json')
const LIST_PATH = join(RAW, 'list.json')
const LIST_URL = 'https://masterwork.wiki/lu4-gamma/posts/post/385-raid-bosses'

const MIN_DELAY = Number(process.env.RAID_MIN_DELAY || 6000)
const MAX_DELAY = Number(process.env.RAID_MAX_DELAY || 10000)
const LIMIT = Number(process.env.RAID_LIMIT || 0)

for (const dir of [RAW, NPC_DIR, SPAWN_DIR]) mkdirSync(dir, { recursive: true })

const list = JSON.parse(readFileSync(LIST_PATH, 'utf8'))
let parsed = existsSync(PARSED_PATH) ? JSON.parse(readFileSync(PARSED_PATH, 'utf8')) : {}
const done = new Set(Object.keys(parsed).map(Number))

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const humanDelay = () => sleep(MIN_DELAY + Math.random() * (MAX_DELAY - MIN_DELAY))

const clean = (value) => (value || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim()
const cleanMultiline = (value) =>
  (value || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
const toNumber = (value) => {
  const digits = String(value || '').replace(/[^0-9]/g, '')
  return digits ? Number(digits) : null
}
const splitPair = (value) => {
  const [left, right] = String(value || '').split('/')
  return { left: toNumber(left), right: toNumber(right) }
}
const absolute = (url, base = 'https://masterwork.wiki') =>
  url ? new URL(url, base).href : null

function parseRespawn(raw) {
  const text = clean(raw)
  if (!text) return { type: 'unknown', text: '', hours: null, varianceHours: null }
  if (/фиксир/i.test(text)) return { type: 'fixed', text, hours: null, varianceHours: null }
  const hourMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(час|ч\.|мин|дн|сут)/i)
  if (!hourMatch) return { type: 'unknown', text, hours: null, varianceHours: null }
  const amount = Number(hourMatch[1].replace(',', '.'))
  const unit = hourMatch[2].toLowerCase()
  const hours = /мин/.test(unit) ? amount / 60 : /дн|сут/.test(unit) ? amount * 24 : amount
  const varianceMatch = text.match(/±\s*(\d+(?:[.,]\d+)?)\s*(час|ч\.|мин|дн|сут)?/i)
  let varianceHours = null
  if (varianceMatch) {
    const v = Number(varianceMatch[1].replace(',', '.'))
    const vu = (varianceMatch[2] || unit).toLowerCase()
    varianceHours = /мин/.test(vu) ? v / 60 : /дн|сут/.test(vu) ? v * 24 : v
  }
  return {
    type: 'interval',
    text,
    hours: Number(hours.toFixed(3)),
    varianceHours: varianceHours === null ? null : Number(varianceHours.toFixed(3)),
  }
}

function parseNpcHtml(html, entry) {
  const $ = cheerio.load(html)
  /*
   * В заголовке кроме имени лежат эпитет и выпадающий список кристаллов души.
   * Если не убрать .dropdown, его шаги и проценты попадут в имя босса.
   */
  const titleContent = $('.item_title .item-name__content').first().clone()
  titleContent.find('.item-name__additional, .dropdown').remove()
  const name = clean(titleContent.text()) || entry.name

  const typeText = clean($('.item-name__type').first().text())
  const levelMatch = typeText.match(/Lv\.\s*(\d+)/i)
  const level = levelMatch ? Number(levelMatch[1]) : entry.levelFrom ?? null
  const type = typeText ? clean(typeText.replace(/,?\s*Lv\.\s*\d+/i, '')) : ''

  const statLines = []
  $('.stat_line').each((_, el) => {
    const name = clean($(el).find('.stat_name').first().text())
    if (!name) return
    const valueNode = $(el).children('span').first()
    const value = clean(valueNode.length ? valueNode.text() : $(el).find('.stat_describe').first().text())
    statLines.push({ name, value })
  })
  const line = (label) => statLines.find((item) => item.name === label)?.value || ''
  const englishName = line('In English') || ''
  const respawn = parseRespawn(line('Время возрождения'))
  const hpMp = splitPair(line('HP / MP'))
  const atk = splitPair(line('Физ. Атк. / Маг. Атк.'))
  const def = splitPair(line('Физ. Защ. / Маг. Защ.'))
  const accuracy = splitPair(line('Точность / Уклонение'))
  const exp = splitPair(line('Exp / SP'))

  const skills = []
  $('.npc_skill_list > a.item-name').each((_, el) => {
    const $a = $(el)
    const $content = $a.find('.dropdown-menu .item-name__content').first()
    const $nameContent = ($content.length ? $content : $a.find('.item-name__content').first()).clone()
    const levelText = clean($nameContent.find('.item-name__additional').first().text())
    $nameContent.find('.item-name__additional').remove()
    const $desc = $a.find('.skill_description').first().clone()
    $desc.find('br').replaceWith('\n')
    const description = cleanMultiline($desc.text())
    const skillName = clean($nameContent.text())
    if (!skillName) return
    skills.push({
      name: skillName,
      level: levelText,
      description,
      icon: absolute($a.find('img').first().attr('src')),
      url: absolute($a.attr('href')),
    })
  })

  const npcImage = absolute(
    $('.item_image img, .npc_image img, figure img').first().attr('src'),
  )

  return {
    name,
    nameEn: englishName,
    type,
    level,
    respawn,
    stats: {
      hp: hpMp.left,
      mp: hpMp.right,
      pAtk: atk.left,
      mAtk: atk.right,
      pDef: def.left,
      mDef: def.right,
      accuracy: accuracy.left,
      evasion: accuracy.right,
      exp: exp.left,
      sp: exp.right,
    },
    skills,
    image: entry.image || npcImage || null,
  }
}

function parseSpawnHtml(html) {
  const $ = cheerio.load(html)
  const img = $('.map-bg').first()
  const style = img.attr('style') || ''
  const width = Number((style.match(/width:\s*([\d.]+)px/) || [])[1]) || 3004
  const height = Number((style.match(/height:\s*([\d.]+)px/) || [])[1]) || width
  const points = []
  $('.spawn-point').each((_, el) => {
    const style = $(el).attr('style') || ''
    const top = Number((style.match(/top:\s*([\d.]+)px/) || [])[1])
    const left = Number((style.match(/left:\s*([\d.]+)px/) || [])[1])
    if (!Number.isFinite(top) || !Number.isFinite(left)) return
    points.push({
      top: Number(top.toFixed(2)),
      left: Number(left.toFixed(2)),
      x: Number(((left / width) * 100).toFixed(3)),
      y: Number(((top / height) * 100).toFixed(3)),
    })
  })
  return {
    image: absolute(img.attr('src')),
    width,
    height,
    points,
  }
}

const browser = await chromium.connectOverCDP('http://127.0.0.1:9222')
const context = browser.contexts()[0]
if (!context) throw new Error('no browser context on CDP :9222')

/*
 * Use the tab that has already passed the check: the wiki's little guard
 * keeps its trust per tab, and a fresh tab gets the tiny stub back for a while.
 * The page can die or get navigated away by the guard, so reacquire it on demand.
 */
let page = null

async function getPage() {
  if (page && !page.isClosed()) return page
  const alive = context.pages().filter((candidate) => !candidate.isClosed())
  page =
    alive.find((candidate) => candidate.url().includes('masterwork.wiki')) ||
    alive[0] ||
    (await context.newPage())
  return page
}

async function resetPage() {
  const target = await getPage()
  await target.waitForLoadState('domcontentloaded', { timeout: 15_000 }).catch(() => {})
  if (!target.url().includes('masterwork.wiki')) {
    await target.goto(LIST_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => {})
    await sleep(6_000)
  }
  return target
}

async function fetchViaPage(url, kind) {
  const valid = (text) => {
    if (text.includes('Preparing Answers')) return false
    if (kind === 'spawn') return text.includes('spawn-point') || text.includes('map-bg')
    if (kind === 'npc') return text.includes('item_title') || text.includes('npc_skill_list')
    if (kind === 'list') return text.includes('article-content')
    return text.length > 0
  }
  let lastError = ''
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    try {
      const target = await getPage()
      const result = await target.evaluate(async (url) => {
        const res = await fetch(url, { credentials: 'include' })
        const text = await res.text()
        return { status: res.status, text }
      }, url)
      if (result.status === 200 && valid(result.text)) {
        return result.text
      }
      lastError = `HTTP ${result.status}, ${result.text.length} bytes, kind ${kind}`
    } catch (error) {
      lastError = error.message
    }
    console.log(`  retry ${attempt}/6: ${lastError}`)
    /*
     * The wiki answers a burst with a tiny "wait" page and sometimes reloads
     * the tab mid-fetch. Let the navigation settle, then poke the tab back to
     * the list page so its own guard can re-issue trust before we try again.
     */
    await sleep(4_000 + attempt * 3_000)
    try {
      await resetPage()
    } catch {
      page = null
    }
    if (attempt >= 3) {
      await sleep(12_000)
      try {
        const target = await resetPage()
        await target.goto(LIST_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 })
        await sleep(7_000)
      } catch {
        page = null
      }
    }
  }
  throw new Error(`failed to fetch ${url}: ${lastError}`)
}

page = await getPage()
await page.bringToFront().catch(() => {})
console.log(`page ready: ${await page.title()}`)

console.log(`bosses: ${list.length}, already parsed: ${done.size}`)

let consecutiveFailures = 0

for (let index = 0; index < list.length; index += 1) {
  const entry = list[index]
  const id = entry.npcId
  if (done.has(id)) continue
  if (LIMIT > 0 && Object.keys(parsed).length >= LIMIT) break

  const npcPath = join(NPC_DIR, `${id}.html`)
  const spawnPath = join(SPAWN_DIR, `${id}.html`)
  const npcUrl = entry.href || `https://masterwork.wiki/lu4-gamma/npc/${id}`
  const spawnUrl = entry.spawnUrl || `https://masterwork.wiki/lu4-gamma/npc/spawn/${id}`

  console.log(`[${index + 1}/${list.length}] ${id} ${entry.name}`)

  let npcHtml
  if (existsSync(npcPath)) {
    npcHtml = readFileSync(npcPath, 'utf8')
  } else {
    try {
      npcHtml = await fetchViaPage(npcUrl, 'npc')
      writeFileSync(npcPath, npcHtml)
      consecutiveFailures = 0
    } catch (error) {
      consecutiveFailures += 1
      console.log(`  npc skipped: ${error.message}`)
      if (consecutiveFailures >= 3) {
        console.log('three failures in a row, stopping so the wiki can calm down')
        break
      }
      continue
    }
    await humanDelay()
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
    } catch (error) {
      spawnFailed = true
      consecutiveFailures += 1
      console.log(`  spawn skipped: ${error.message}`)
    }
    await humanDelay()
  }

  /*
   * Без страницы спавна у босса не будет точки на карте. Лучше не записывать
   * его вовсе: тогда следующий запуск попробует страницу ещё раз, а не
   * оставит в справочнике дыру, которую уже не заметит.
   */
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
  const map = spawnHtml ? parseSpawnHtml(spawnHtml) : null

  parsed[id] = {
    id,
    ...npcData,
    section: entry.section,
    levelFrom: entry.levelFrom,
    levelTo: entry.levelTo,
    url: npcUrl,
    spawnUrl,
    icon: entry.icon || null,
    description: entry.description || '',
    drops: entry.drops || [],
    map,
    sources: {
      list: LIST_URL,
      npc: npcUrl,
      spawn: spawnUrl,
      scrapedAt: new Date().toISOString(),
    },
  }
  done.add(id)

  writeFileSync(PARSED_PATH, JSON.stringify(parsed, null, 2))
  if ((index + 1) % 5 === 0 || index === list.length - 1) {
    console.log(`  checkpoint: ${Object.keys(parsed).length} bosses`)
  }
}

writeFileSync(PARSED_PATH, JSON.stringify(parsed, null, 2))
console.log(`done: ${Object.keys(parsed).length} bosses -> ${PARSED_PATH}`)
process.exit(0)
