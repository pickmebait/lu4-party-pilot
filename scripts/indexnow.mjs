/**
 * Уведомление поисковиков об изменениях через IndexNow.
 *
 * IndexNow поддерживают Яндекс, Bing и ещё несколько поисковиков: одного
 * POST-запроса достаточно, чтобы они узнали об обновлённых адресах, не
 * дожидаясь планового обхода. Google в IndexNow не участвует — для него
 * sitemap.xml и Search Console.
 *
 * Ключ — файл public/<key>.txt с тем же текстом внутри. Сайт живёт в
 * подпапке /lu4-party-pilot/, поэтому в запросе передаётся keyLocation:
 * без него поисковик искал бы ключ в корне домена pickmebait.github.io.
 *
 * Запуск:
 *   node scripts/indexnow.mjs            — отправить все адреса из sitemap.xml
 *   node scripts/indexnow.mjs --dry      — показать, что будет отправлено
 *   node scripts/indexnow.mjs --strict   — завершиться с ошибкой при отказе
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PUBLIC_DIR = join(ROOT, 'public')
const SITE_URL = 'https://pickmebait.github.io/lu4-party-pilot/'
const HOST = 'pickmebait.github.io'
const ENDPOINT = process.env.INDEXNOW_ENDPOINT || 'https://api.indexnow.org/indexnow'
const DRY = process.argv.includes('--dry')
const STRICT = process.argv.includes('--strict')

/** Ключ — имя файла вида <key>.txt в public, внутри файла тот же ключ. */
function findKey() {
  const files = readdirSync(PUBLIC_DIR).filter((file) => /^[a-f0-9]{8,128}\.txt$/i.test(file))
  for (const file of files) {
    const key = file.slice(0, -4)
    if (readFileSync(join(PUBLIC_DIR, file), 'utf8').trim() === key) return key
  }
  throw new Error('В public/ нет файла ключа IndexNow вида <key>.txt')
}

/** Адреса берём из живого sitemap.xml: после деплоя там уже актуальный список. */
async function fetchSitemap(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'lu4-party-pilot-indexnow' },
  })
  if (!response.ok) throw new Error(`${url} вернул ${response.status}`)
  const xml = await response.text()
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) =>
    match[1].replace(/&amp;/g, '&'),
  )
  if (/<sitemapindex\b/.test(xml)) {
    const parts = await Promise.all(locs.map((child) => fetchSitemap(child)))
    return parts.flat()
  }
  return locs
}

async function loadUrls() {
  return fetchSitemap(`${SITE_URL}sitemap.xml`)
}

async function checkKeyFile(keyLocation, key) {
  const response = await fetch(keyLocation, {
    headers: { 'User-Agent': 'lu4-party-pilot-indexnow' },
  })
  if (!response.ok) {
    throw new Error(
      `Файл ключа ${keyLocation} недоступен (${response.status}) — сначала задеплойте сайт`,
    )
  }
  const text = (await response.text()).trim()
  if (text !== key) throw new Error(`Файл ${keyLocation} не содержит ключ IndexNow`)
}

async function main() {
  const key = findKey()
  const keyLocation = `${SITE_URL}${key}.txt`
  const urls = await loadUrls()

  if (urls.length === 0) throw new Error('В sitemap.xml нет адресов')
  const чужие = urls.filter((url) => !url.startsWith(SITE_URL))
  if (чужие.length > 0) throw new Error(`В sitemap.xml есть чужие адреса: ${чужие[0]}`)

  console.log(`IndexNow: ${urls.length} адресов, ключ ${keyLocation}`)
  if (DRY) {
    console.log('Пробный запуск, отправка пропущена. Первые адреса:')
    for (const url of urls.slice(0, 5)) console.log('  ' + url)
    return
  }

  await checkKeyFile(keyLocation, key)

  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: HOST, key, keyLocation, urlList: urls }),
  })

  const body = (await response.text()).slice(0, 300)
  if (response.ok) {
    console.log(`IndexNow: поисковики уведомлены (HTTP ${response.status})`)
    return
  }

  const message = `IndexNow ответил HTTP ${response.status}: ${body || 'без тела ответа'}`
  if (STRICT) throw new Error(message)
  console.warn(`Предупреждение: ${message}. Деплой это не отменяет — повторите позже.`)
}

main().catch((error) => {
  console.error('IndexNow не отработал: ' + error.message)
  process.exit(1)
})
