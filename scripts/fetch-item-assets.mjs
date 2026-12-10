// Downloads all item icons referenced by the loot database into public/ so
// the app never depends on hotlinked images. Existing files are reused, so the
// script can be rerun after an interruption and does not redownload the 687
// icons that are already shared with the raid and monster references.

import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const BASE = join(ROOT, 'data/masterwork/items')
const LIST = join(BASE, 'list.json')
const PARSED = join(BASE, 'parsed.json')
const ICONS = join(ROOT, 'public/icons-mw')

const MIN_DELAY = Math.max(0, Number(process.env.ITEM_ASSET_MIN_DELAY ?? 250))
const MAX_DELAY = Math.max(MIN_DELAY, Number(process.env.ITEM_ASSET_MAX_DELAY ?? 600))
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const delay = () => sleep(MIN_DELAY + Math.floor(Math.random() * (MAX_DELAY - MIN_DELAY + 1)))

function localPath(url) {
  if (!url || typeof url !== 'string') return null
  if (url.startsWith('icons-mw/')) {
    const name = url.slice('icons-mw/'.length)
    if (!/^[A-Za-z0-9._-]+$/.test(name)) return null
    return { file: join(ICONS, name), url }
  }
  let parsed
  try {
    parsed = new URL(url, 'https://masterwork.wiki')
  } catch {
    return null
  }
  if (parsed.hostname !== 'masterwork.wiki') return null
  const path = decodeURIComponent(parsed.pathname)
  if (!path.startsWith('/i64/') && !path.startsWith('/icon64/')) return null
  const name = path.slice(path.indexOf('/', 1) + 1)
  if (!/^[A-Za-z0-9._-]+$/.test(name)) return null
  return { file: join(ICONS, name), url }
}

function collectFromItems(items, urls) {
  for (const item of items) {
    for (const value of [item.icon, item.panelIcon]) {
      if (typeof value === 'string') urls.add(value)
    }
  }
}

function collectFromLinks(links, urls) {
  for (const link of links ?? []) {
    if (!link) continue
    for (const value of [link.icon, link.panelIcon]) {
      if (typeof value === 'string') urls.add(value)
    }
    collectFromLinks(link.requirements, urls)
  }
}

function collectAssets() {
  const urls = new Set()
  const list = JSON.parse(readFileSync(LIST, 'utf8'))
  collectFromItems(list, urls)

  if (existsSync(PARSED)) {
    const parsed = JSON.parse(readFileSync(PARSED, 'utf8'))
    collectFromItems(parsed, urls)
    for (const item of parsed) {
      collectFromLinks(item.recipes, urls)
      collectFromLinks(item.soulCrystals, urls)
      collectFromLinks(item.skills, urls)
      collectFromLinks(item.recipe?.ingredients, urls)
      collectFromLinks(item.recipe?.result ? [item.recipe.result] : [], urls)
      collectFromLinks((item.containedIn ?? []).map((row) => row.item), urls)
      collectFromLinks((item.contains ?? []).map((row) => row.item), urls)
      for (const part of item.additional ?? []) collectFromLinks(part.items, urls)
    }
  }
  return [...urls]
}

function looksLikeImage(buffer, type) {
  if (buffer.length < 64) return false
  if (type.includes('png')) {
    return buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  }
  if (type.includes('jpeg') || type.includes('jpg')) return buffer[0] === 0xff && buffer[1] === 0xd8
  if (type.includes('webp')) return buffer.subarray(0, 4).toString('ascii') === 'RIFF'
  if (type.includes('gif')) return buffer.subarray(0, 3).toString('ascii') === 'GIF'
  return (
    (buffer[0] === 0x89 && buffer[1] === 0x50) ||
    (buffer[0] === 0xff && buffer[1] === 0xd8) ||
    buffer.subarray(0, 3).toString('ascii') === 'GIF'
  )
}

async function download(url, file) {
  let lastError = ''
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8',
          Referer: 'https://masterwork.wiki/lu4-gamma/search/result',
        },
      })
      if (res.status === 429 || res.status >= 500) {
        const retry = Number(res.headers.get('retry-after'))
        lastError = `HTTP ${res.status}`
        await sleep(Number.isFinite(retry) && retry > 0 ? retry * 1000 : attempt * 2000)
        continue
      }
      if (!res.ok) {
        const error = new Error(`HTTP ${res.status}`)
        // 404/410 — постоянный ответ вики: повторять запрос бессмысленно.
        error.permanent = res.status === 404 || res.status === 410
        throw error
      }
      const type = (res.headers.get('content-type') || '').toLowerCase()
      const buffer = Buffer.from(await res.arrayBuffer())
      if (!type.startsWith('image/') || !looksLikeImage(buffer, type)) {
        throw new Error(`не картинка (${type || 'без типа'}, ${buffer.length} байт)`)
      }
      mkdirSync(dirname(file), { recursive: true })
      const temp = `${file}.part`
      writeFileSync(temp, buffer)
      renameSync(temp, file)
      return buffer.length
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
      if (error?.permanent) break
      if (attempt < 4) await sleep(attempt * 2000)
    }
  }
  throw new Error(lastError || 'не удалось скачать иконку')
}

if (!existsSync(LIST)) {
  console.error(`Нет списка предметов: ${LIST}. Сначала запустите npm run items:list.`)
  process.exit(1)
}

const assets = collectAssets()
console.log(`Уникальных иконок в базе предметов: ${assets.length}`)
console.log(`Пауза между загрузками: ${MIN_DELAY}–${MAX_DELAY} мс`)

let downloaded = 0
let skipped = 0
const failed = []
const missingOnWiki = []
const unsupported = []
for (const url of assets) {
  const target = localPath(url)
  if (!target) {
    unsupported.push(url)
    continue
  }
  if (existsSync(target.file)) {
    const size = statSync(target.file).size
    if (size > 64) {
      const head = readFileSync(target.file).subarray(0, 8)
      if (head.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
        skipped += 1
        continue
      }
    }
  }
  try {
    const size = await download(url, target.file)
    downloaded += 1
    if (downloaded % 25 === 0 || downloaded === 1) {
      console.log(`  ${downloaded}: ${url.split('/').pop()} (${Math.round(size / 1024)} КБ)`)
    }
    await delay()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    // У вики часть картинок удалена: ссылка остаётся в данных, но файла
    // нет. Это не сетевая ошибка, поэтому не останавливаем весь прогон.
    if (/^HTTP (?:404|410)$/.test(message)) {
      missingOnWiki.push(`${url} — ${message}`)
      continue
    }
    failed.push(`${url} — ${message}`)
    if (failed.length >= 15) {
      console.error('Слишком много ошибок подряд, останавливаемся.')
      break
    }
  }
}

console.log(
  `Итог: скачано ${downloaded}, уже было ${skipped}, ` +
    `нет на вики ${missingOnWiki.length}, ошибок ${failed.length}`,
)
if (unsupported.length) {
  console.warn(`  ссылок не на /i64/ или /icon64/: ${unsupported.length}`)
  for (const url of unsupported.slice(0, 10)) console.warn(`    ${url}`)
}
if (missingOnWiki.length) {
  console.warn(`  файлов нет на вики (ссылки сохранены без локальной иконки): ${missingOnWiki.length}`)
  for (const item of missingOnWiki.slice(0, 10)) console.warn(`    ${item}`)
}
if (failed.length) {
  for (const item of failed.slice(0, 25)) console.error(`  - ${item}`)
  if (failed.length > 25) console.error(`  и ещё ${failed.length - 25}`)
  process.exit(1)
}
