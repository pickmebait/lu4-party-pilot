// Downloads monster icons into public/ so the future monster reference does
// not depend on masterwork.wiki at runtime.
//
// Requests go one at a time. Existing files are skipped, so the script can be
// rerun after an interruption. Item icons often overlap with the raid
// reference and are reused from public/icons-mw.

import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PARSED = join(ROOT, 'data/masterwork/monsters/parsed.json')
const ICONS = join(ROOT, 'public/icons-mw')
const NPC = join(ROOT, 'public/monsters/npc')
const MAP = join(ROOT, 'public/monsters/map.jpg')
const RAID_MAP = join(ROOT, 'public/raids/map.jpg')
const MAP_URL = 'https://masterwork.wiki/assets/a69a4ac5/images/map.jpg'

// На самой вики этой картинки нет (404, опечатка в имени файла). Умение
// «I See You» остаётся с пустой иконкой, но сборка не падает из-за одного
// битого адреса источника.
const БИТЫЕ_АССЕТЫ = new Set(['https://masterwork.wiki/i64/s_npc_scout_see_invisbile.png'])

const MIN_DELAY = Math.max(0, Number(process.env.MONSTER_ASSET_MIN_DELAY ?? 250))
const MAX_DELAY = Math.max(MIN_DELAY, Number(process.env.MONSTER_ASSET_MAX_DELAY ?? 600))
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const delay = () => sleep(MIN_DELAY + Math.floor(Math.random() * (MAX_DELAY - MIN_DELAY + 1)))

function localPath(url) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.hostname !== 'masterwork.wiki') return null
  const path = decodeURIComponent(parsed.pathname)
  if (path.startsWith('/i64/')) {
    const name = path.slice('/i64/'.length)
    if (!/^[A-Za-z0-9._-]+$/.test(name)) return null
    return { file: join(ICONS, name), url }
  }
  if (path.startsWith('/file/')) {
    const name = path.slice('/file/'.length)
    if (!/^[A-Za-z0-9._-]+$/.test(name)) return null
    return { file: join(NPC, name), url }
  }
  return null
}

function collectAssets() {
  const parsed = JSON.parse(readFileSync(PARSED, 'utf8'))
  const monsters = Array.isArray(parsed) ? parsed : Object.values(parsed)
  const urls = new Set()
  for (const monster of monsters) {
    for (const value of [monster.icon]) if (typeof value === 'string') urls.add(value)
    for (const skill of [...(monster.skills ?? []), ...(monster.activeSkills ?? [])]) {
      if (typeof skill.icon === 'string') urls.add(skill.icon)
    }
    for (const group of [...(monster.drops ?? []), ...(monster.spoil ?? [])]) {
      for (const item of group.items ?? []) {
        for (const value of [item.icon, item.panelIcon]) {
          if (typeof value === 'string') urls.add(value)
        }
      }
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
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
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
      if (attempt < 4) await sleep(attempt * 2000)
    }
  }
  throw new Error(lastError || 'не удалось скачать')
}

if (!existsSync(PARSED)) {
  console.error(`Нет разобранных данных: ${PARSED}`)
  process.exit(1)
}

const assets = collectAssets()
console.log(`Картинок в справочнике монстров: ${assets.length}`)
console.log(`Пауза между запросами: ${MIN_DELAY}–${MAX_DELAY} мс`)

let done = 0
let skipped = 0
const failed = []
for (const url of assets) {
  if (БИТЫЕ_АССЕТЫ.has(url)) {
    console.log(`  пропуск: ${url.split('/').pop()} — 404 на вики`)
    continue
  }
  const target = localPath(url)
  if (!target) {
    failed.push(`${url} — неизвестный адрес`)
    continue
  }
  if (existsSync(target.file) && statSync(target.file).size > 0) {
    skipped += 1
    continue
  }
  try {
    const size = await download(url, target.file)
    done += 1
    if (done % 25 === 0 || done === 1) {
      console.log(`  ${done}: ${url.split('/').pop()} (${Math.round(size / 1024)} КБ)`)
    }
    await delay()
  } catch (error) {
    failed.push(`${url} — ${error instanceof Error ? error.message : error}`)
    if (failed.length >= 15) {
      console.error('Слишком много ошибок подряд, останавливаюсь.')
      break
    }
  }
}

if (!existsSync(MAP) || statSync(MAP).size === 0) {
  if (existsSync(RAID_MAP) && statSync(RAID_MAP).size > 0) {
    mkdirSync(dirname(MAP), { recursive: true })
    copyFileSync(RAID_MAP, MAP)
    console.log(`карта: скопирована из ${RAID_MAP}`)
  } else {
    try {
      const size = await download(MAP_URL, MAP)
      console.log(`карта: ${Math.round(size / 1024)} КБ`)
    } catch (error) {
      failed.push(`${MAP_URL} — ${error instanceof Error ? error.message : error}`)
    }
  }
}

console.log(`Скачано: ${done}, уже было: ${skipped}, ошибок: ${failed.length}`)
if (failed.length) {
  for (const item of failed.slice(0, 25)) console.error('  ✗ ' + item)
  if (failed.length > 25) console.error(`  … ещё ${failed.length - 25}`)
  process.exit(1)
}
