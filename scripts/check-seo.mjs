/**
 * Проверка поисковой сборки.
 *
 * До неё поисковик видел на главной пустой <div id="root">, а справочник
 * Lu4: Gamma лежал в JSON и открывался только после входа. Теперь сборка
 * вклеивает лендинг в index.html и печатает статические страницы рейд-боссов,
 * монстров и комплектов, а sitemap.xml перечисляет их все.
 *
 * Здесь проверяется не наличие файлов, а то, что поисковик получит рабочий
 * сайт: уникальные заголовки и описания, канонические адреса, разметку
 * BreadcrumbList, живые внутренние ссылки, полный sitemap и то, что главная
 * больше не тянет справочник рынка до входа.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import {
  LANDING_IMAGES,
  SITE_URL,
  generateReferencePages,
  prerenderLanding,
  renderLandingMarkup,
} from './build-seo.mjs'

const читать = (путь) =>
  readFileSync(new URL(`../${путь}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

let пройдено = 0
const ошибки = []

const есть = (подпись, текст, кусок) => {
  пройдено++
  if (!текст.includes(кусок)) ошибки.push(`${подпись}\n      нет: ${кусок}`)
}
const нет = (подпись, текст, кусок) => {
  пройдено++
  if (текст.includes(кусок)) ошибки.push(`${подпись}\n      не должно быть: ${кусок}`)
}
const равно = (подпись, получили, ждём) => {
  пройдено++
  if (JSON.stringify(получили) !== JSON.stringify(ждём)) {
    ошибки.push(`${подпись}\n      получили: ${JSON.stringify(получили)}\n      ждём: ${JSON.stringify(ждём)}`)
  }
}
const правда = (подпись, условие, пояснение = '') => {
  пройдено++
  if (!условие) ошибки.push(`${подпись}${пояснение ? `\n      ${пояснение}` : ''}`)
}

const распаковать = (текст) =>
  текст
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')

const tempRoot = mkdtempSync(join(process.cwd(), 'node_modules', '.pp-seo-'))
const tempDist = join(tempRoot, 'dist')
let упало = false

try {
  /* ------------------------------------------------------------ исходники */

  const packageJson = JSON.parse(читать('package.json'))
  есть('сборка запускает генератор SEO', packageJson.scripts.build, 'node scripts/build-seo.mjs')
  есть('проверка включена в npm test', packageJson.scripts.test, 'node scripts/check-seo.mjs')

  const main = читать('src/main.tsx')
  const root = читать('src/Root.tsx')
  const app = читать('src/App.tsx')
  const landingSource = [
    читать('src/components/Landing.tsx'),
    читать('src/components/LandingSections.tsx'),
    читать('src/components/LandingFeatures.tsx'),
    читать('src/components/LandingPreviews.tsx'),
    читать('src/components/LandingReference.tsx'),
  ].join('\n')

  есть('вход подключает базовые стили', main, "import './styles.css'")
  есть('вход подключает стили лендинга', main, "import './landing.css'")
  есть('вход подключает мобильные стили', main, "import './mobile.css'")
  есть('вход монтирует корень', main, "import Root from './Root'")
  нет('вход не тянет трекер', main, "import './App'")
  нет('вход не тянет стили рынка', main, "import './market.css'")
  нет('вход не тянет стили медиа', main, "import './media.css'")
  нет('вход не запускает загрузку справочника', main, 'startCatalogLoad')

  есть('трекер грузится лениво', root, "const Трекер = lazy(() => import('./App'))")
  есть('демо-сессия не открывает трекер на главной', root, 'const активная = session?.demo ? null : session')
  есть('гостю показывается лендинг без трекера', root, 'if (!активная) return <Landing />')
  нет('в корне не загружается справочник', root, 'useCatalog')
  нет('в корне не запрашиваются данные справочника', root, 'market.json\')')

  есть('трекер подключает стили рынка', app, "import './market.css'")
  есть('трекер подключает стили медиа', app, "import './media.css'")
  есть('трекер подключает стили пульта', app, "import './schedule-pult.css'")
  есть('справочник грузится только в трекере', app, 'startCatalogLoad()')
  for (const piece of ['market.json', 'raids.json', 'monsters/index.json', 'startCatalogLoad', 'useCatalog']) {
    нет('лендинг не обращается к данным трекера: ' + piece, landingSource, piece)
  }

  /* -------------------------------------------------------- метаданные входа */

  const indexHtml = читать('index.html')
  есть('канонический адрес главной', indexHtml, `<link rel="canonical" href="${SITE_URL}" />`)
  есть('главная ссылается на sitemap', indexHtml, `<link rel="sitemap" type="application/xml" href="${SITE_URL}sitemap.xml" />`)
  есть('Писькамер ссылается на sitemap', читать('schlongoscope/index.html'), '<link rel="sitemap" type="application/xml" href="../sitemap.xml" />')
  есть('заголовок упоминает Lu4: Gamma', indexHtml, '<title>Const Party Pilot — трекер пати Lineage 2 Lu4: Gamma</title>')
  есть('описание упоминает Lu4: Gamma', indexHtml, 'Lineage 2 Lu4: Gamma')
  есть('индексирование разрешено', indexHtml, 'name="robots" content="index, follow')
  есть('картинка для соцсетей абсолютная', indexHtml, `content="${SITE_URL}og-image.png"`)
  есть('адрес страницы в Open Graph', indexHtml, `property="og:url" content="${SITE_URL}"`)
  есть('подтверждение Яндекса на месте', indexHtml, 'name="yandex-verification" content="16985c19a860f95d"')
  есть('палитра ставится до отрисовки', indexHtml, "localStorage.getItem('pp:palette')")
  есть('точка монтирования одна', indexHtml, '<div id="root"></div>')
  есть('вход подключает модуль приложения', indexHtml, '<script type="module" src="/src/main.tsx"></script>')

  /* ---------------------------------------------------------- FAQ из исходника */

  const faqСборка = await build({
    entryPoints: [fileURLToPath(new URL('../src/components/LandingReference.tsx', import.meta.url))],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    write: false,
    jsx: 'automatic',
    packages: 'external',
    loader: { '.png': 'dataurl', '.jpg': 'dataurl' },
    logLevel: 'silent',
  })
  const faqФайл = join(tempRoot, 'faq-source.mjs')
  writeFileSync(faqФайл, faqСборка.outputFiles[0].text, 'utf8')
  const { ВОПРОСЫ_И_ОТВЕТЫ: вопросыИзИсходника } = await import(pathToFileURL(faqФайл).href)

  const ldБлоки = [...indexHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
  равно('на главной один блок JSON-LD', ldБлоки.length, 1)
  let ldГлавной = null
  try {
    ldГлавной = JSON.parse(ldБлоки[0]?.[1] ?? 'null')
  } catch (error) {
    ошибки.push('JSON-LD главной не разбирается: ' + error.message)
  }
  const граф = ldГлавной?.['@graph'] ?? []
  const типыГрафа = граф.map((узел) => узел['@type'])
  for (const тип of ['WebSite', 'WebApplication', 'FAQPage']) {
    правда('в JSON-LD главной есть ' + тип, типыГрафа.includes(тип), 'типы: ' + типыГрафа.join(', '))
  }
  const faqУзел = граф.find((узел) => узел['@type'] === 'FAQPage')
  const faqВопросы = faqУзел?.mainEntity ?? []
  равно('вопросов в FAQPage столько же, сколько на лендинге', faqВопросы.length, вопросыИзИсходника.length)
  for (const [индекс, [вопрос, ответ]] of вопросыИзИсходника.entries()) {
    равно(`вопрос ${индекс + 1} в FAQPage`, faqВопросы[индекс]?.name, вопрос)
    равно(`ответ ${индекс + 1} в FAQPage`, faqВопросы[индекс]?.acceptedAnswer?.text, ответ)
  }

  /* ------------------------------------------------------- публичные файлы */

  for (const файл of ['og-image.png', 'favicon.ico', 'favicon.svg', 'favicon-32.png', 'apple-touch-icon.png']) {
    const путь = fileURLToPath(new URL(`../public/${файл}`, import.meta.url))
    правда('публичный файл на месте: ' + файл, existsSync(путь) && statSync(путь).size > 0)
  }
  for (const файл of ['public/googleeeaa16d13509bfa4.html', 'public/yandex_16985c19a860f95d.html']) {
    правда('файл подтверждения на месте: ' + файл, existsSync(fileURLToPath(new URL(`../${файл}`, import.meta.url))))
  }
  const robots = читать('public/robots.txt')
  есть('robots разрешает обход', robots, 'Allow: /')
  есть('robots ведёт на sitemap', robots, `Sitemap: ${SITE_URL}sitemap.xml`)
  const indexNowKey = readdirSync(fileURLToPath(new URL('../public', import.meta.url))).find((file) =>
    /^[a-f0-9]{16,128}\.txt$/.test(file),
  )
  правда(
    'ключ IndexNow лежит в public и совпадает с именем файла',
    Boolean(indexNowKey) &&
      readFileSync(
        fileURLToPath(new URL(`../public/${indexNowKey}`, import.meta.url)),
        'utf8',
      ).trim() === indexNowKey.slice(0, -4),
  )
  есть(
    'уведомление IndexNow входит в деплой',
    читать('.github/workflows/deploy.yml'),
    'node scripts/indexnow.mjs',
  )
  const seoStyles = читать('public/seo.css')
  for (const кусок of ['.entity-head', '.card-grid', '.piece-list', '@media (max-width: 680px)']) {
    есть('стили справочника содержат ' + кусок, seoStyles, кусок)
  }
  нет('стили справочника не тянут внешние шрифты', seoStyles, '@import')
  нет('стили справочника не тянут внешние шрифты', seoStyles, 'fonts.googleapis')

  /* ------------------------------------------------------------- генерация */

  const now = new Date('2026-12-27T10:00:00.000Z')
  const result = generateReferencePages({ outDir: tempDist, now })
  const raidsData = JSON.parse(читать('public/raids.json'))
  const monstersIndex = JSON.parse(читать('public/monsters/index.json'))
  const market = JSON.parse(читать('public/market.json'))

  равно('все рейд-боссы попали в справочник', result.counts.raids, raidsData.bosses.length)
  равно('все монстры попали в справочник', result.counts.monsters, monstersIndex.monsters.length)
  равно('все комплекты попали в справочник', result.counts.sets, market.sets.length)
  равно('в справочнике три хаба', result.counts.hubs, 3)
  const ожидаемоАдресов =
    1 + 1 + 3 + raidsData.bosses.length + monstersIndex.monsters.length + market.sets.length
  равно('в sitemap все страницы, главная и Писькамер', result.urls.length, ожидаемоАдресов)
  равно('sitemap начинается с главной', result.urls[0], SITE_URL)
  правда('в sitemap есть публичный Писькамер', result.urls.includes(`${SITE_URL}schlongoscope/`))
  правда('все адреса с https и подпапкой сайта', result.urls.every((url) => url.startsWith(SITE_URL)))
  равно('адреса в sitemap не повторяются', new Set(result.urls).size, result.urls.length)

  const sitemapIndex = readFileSync(join(tempDist, 'sitemap.xml'), 'utf8')
  const файлыИзИндекса = [...sitemapIndex.matchAll(/<sitemap>[\s\S]*?<loc>([^<]+)<\/loc>[\s\S]*?<\/sitemap>/g)].map(
    (m) => распаковать(m[1]),
  )
  равно(
    'sitemap.xml — индекс частей',
    файлыИзИндекса,
    result.sitemaps.map((part) => `${SITE_URL}${part.file}`),
  )
  правда(
    'индекс sitemap лёгкий (меньше 4 КБ)',
    Buffer.byteLength(sitemapIndex) < 4096,
    String(Buffer.byteLength(sitemapIndex)),
  )
  const адресаИзКарты = []
  const датыИзКарты = []
  const частиКарты = []
  for (const part of result.sitemaps) {
    const xml = readFileSync(join(tempDist, part.file), 'utf8')
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => распаковать(m[1]))
    const dates = [...xml.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((m) => m[1])
    частиКарты.push({
      file: part.file,
      urls: locs.length,
      bytes: Buffer.byteLength(xml),
      header: xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'),
      schema: xml.includes('xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'),
    })
    адресаИзКарты.push(...locs)
    датыИзКарты.push(...dates)
  }
  равно('части sitemap перечисляют те же адреса', адресаИзКарты, result.urls)
  равно(
    'части sitemap совпадают с разбивкой',
    частиКарты.map((part) => part.urls),
    result.sitemaps.map((part) => part.urls.length),
  )
  правда(
    'каждая часть sitemap не больше 200 адресов',
    частиКарты.every((part) => part.urls <= 200),
    JSON.stringify(частиКарты),
  )
  правда(
    'каждая часть sitemap небольшая по размеру (меньше 50 КБ)',
    частиКарты.every((part) => part.bytes < 50 * 1024),
    JSON.stringify(частиКарты.map((part) => part.bytes)),
  )
  правда('у всех частей sitemap правильный заголовок и схема', частиКарты.every((part) => part.header && part.schema))
  равно('у каждой страницы в sitemap свежая дата', new Set(датыИзКарты), new Set(['2026-12-27']))
  равно('дат в sitemap столько же, сколько адресов', датыИзКарты.length, result.urls.length)
  правда('sitemap.xml начинается с xml-заголовка', sitemapIndex.startsWith('<?xml version="1.0" encoding="UTF-8"?>'))
  есть('sitemap.xml объявляет схему sitemap', sitemapIndex, 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"')
  есть(
    'sitemap.xml указывает XSD-схему',
    sitemapIndex,
    'xsi:schemaLocation="http://www.sitemaps.org/schemas/sitemap/0.9 http://www.sitemaps.org/schemas/sitemap/0.9/siteindex.xsd"',
  )

  const publicIndex = читать('public/sitemap.xml')
  const публичныеЧасти = [...publicIndex.matchAll(/<sitemap>[\s\S]*?<loc>([^<]+)<\/loc>[\s\S]*?<\/sitemap>/g)].map(
    (m) => распаковать(m[1]),
  )
  равно(
    'public/sitemap.xml не отстал от данных (обновится при npm run build)',
    публичныеЧасти,
    result.sitemaps.map((part) => `${SITE_URL}${part.file}`),
  )
  const публичныеАдреса = []
  for (const part of result.sitemaps) {
    const xml = читать(`public/${part.file}`)
    публичныеАдреса.push(
      ...[...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => распаковать(m[1])),
    )
  }
  равно('части public/sitemap не отстали от данных', публичныеАдреса, result.urls)

  /* --------------------------------------------------------- страницы справочника */

  const файлыСтраниц = []
  const обойти = (директория, base = '') => {
    for (const запись of readdirSync(директория, { withFileTypes: true })) {
      const путь = base ? `${base}/${запись.name}` : запись.name
      if (запись.isDirectory()) обойти(join(директория, запись.name), путь)
      else if (запись.name === 'index.html') файлыСтраниц.push(путь)
    }
  }
  обойти(tempDist)
  равно('на диске все страницы справочника', файлыСтраниц.length, result.counts.pages)

  const заголовки = new Map()
  const описания = new Map()
  const канонические = new Set()
  let провереноСсылок = 0
  const битыеСсылки = []
  const ошибкиСтраниц = []

  const добавитьУникальное = (карта, значение, адрес, подпись) => {
    if (карта.has(значение)) {
      ошибкиСтраниц.push(`${подпись} повторяется: ${адрес} и ${карта.get(значение)} (${значение.slice(0, 80)})`)
    } else {
      карта.set(значение, адрес)
    }
  }

  for (const url of result.urls) {
    if (url === SITE_URL) continue
    // Писькамер (/schlongoscope/) — отдельный вход Vite со своим скриптом,
    // а не статическая страница справочника: его проверяет check-piskamer.
    if (url === `${SITE_URL}schlongoscope/`) continue
    const route = url.slice(SITE_URL.length)
    const файл = join(tempDist, route, 'index.html')
    if (!existsSync(файл)) {
      ошибкиСтраниц.push(`нет файла страницы: ${route}`)
      continue
    }
    const html = readFileSync(файл, 'utf8')

    if (!html.startsWith('<!doctype html>')) ошибкиСтраниц.push(`${route}: нет doctype`)
    if (!html.includes('<html lang="ru">')) ошибкиСтраниц.push(`${route}: нет lang="ru"`)
    if (!html.includes('<meta name="viewport"')) ошибкиСтраниц.push(`${route}: нет viewport`)

    const title = распаковать(html.match(/<title>([^<]*)<\/title>/)?.[1] ?? '').trim()
    const description = распаковать(
      html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? '',
    ).trim()
    const canonical = распаковать(html.match(/<link rel="canonical" href="([^"]*)"/)?.[1] ?? '')
    const ogUrl = распаковать(html.match(/<meta property="og:url" content="([^"]*)"/)?.[1] ?? '')
    const ogTitle = распаковать(html.match(/<meta property="og:title" content="([^"]*)"/)?.[1] ?? '')
    const ogImage = распаковать(html.match(/<meta property="og:image" content="([^"]*)"/)?.[1] ?? '')

    if (title.length < 20 || title.length > 120) ошибкиСтраниц.push(`${route}: странная длина title: ${title.length}`)
    if (description.length < 80 || description.length > 170) {
      ошибкиСтраниц.push(`${route}: странная длина description: ${description.length}`)
    }
    if (canonical !== url) ошибкиСтраниц.push(`${route}: canonical ${canonical} вместо ${url}`)
    if (ogUrl !== url) ошибкиСтраниц.push(`${route}: og:url ${ogUrl} вместо ${url}`)
    if (ogTitle !== title) ошибкиСтраниц.push(`${route}: og:title не совпадает с title`)
    if (!ogImage.startsWith(SITE_URL)) ошибкиСтраниц.push(`${route}: og:image не абсолютный: ${ogImage}`)
    if (!html.includes('name="robots" content="index, follow')) {
      ошибкиСтраниц.push(`${route}: страница закрыта от индексации`)
    }
    if (!html.includes('<link rel="stylesheet" href="')) {
      ошибкиСтраниц.push(`${route}: не подключён seo.css`)
    }
    if (/<script[^>]+src=/.test(html)) ошибкиСтраниц.push(`${route}: статическая страница тянет скрипт`)
    if (/data:image/.test(html)) ошибкиСтраниц.push(`${route}: картинка встроена как data URL`)
    if (/<img\b(?![^>]*\balt=)/.test(html)) ошибкиСтраниц.push(`${route}: у картинки нет alt`)

    const h1 = html.match(/<h1\b[^>]*>[\s\S]*?<\/h1>/g) ?? []
    if (h1.length !== 1) ошибкиСтраниц.push(`${route}: ожидался один h1, найдено ${h1.length}`)
    if (!/<main\b/.test(html)) ошибкиСтраниц.push(`${route}: нет <main>`)
    if (!/<footer\b/.test(html)) ошибкиСтраниц.push(`${route}: нет подвала`)

    const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    if (ld.length !== 1) ошибкиСтраниц.push(`${route}: ожидался один блок JSON-LD, найдено ${ld.length}`)
    else {
      try {
        const data = JSON.parse(ld[0][1])
        const узлы = data['@graph'] ?? []
        const типы = узлы.map((узел) => узел['@type'])
        if (!типы.includes('CollectionPage') && !типы.includes('WebPage')) {
          ошибкиСтраниц.push(`${route}: в JSON-LD нет типа страницы`)
        }
        const крошки = узлы.find((узел) => узел['@type'] === 'BreadcrumbList')
        if (!крошки) ошибкиСтраниц.push(`${route}: в JSON-LD нет BreadcrumbList`)
        else {
          const элементы = крошки.itemListElement ?? []
          if (элементы.length < 2) ошибкиСтраниц.push(`${route}: в крошках меньше двух шагов`)
          if (элементы[0]?.item !== SITE_URL) ошибкиСтраниц.push(`${route}: крошки не с главной`)
          if (элементы.at(-1)?.item !== url) ошибкиСтраниц.push(`${route}: последняя крошка не совпадает с canonical`)
          const имяH1 = распаковать(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? '')
          if (!элементы.at(-1)?.name) ошибкиСтраниц.push(`${route}: у последней крошки нет названия`)
          if (route.split('/').filter(Boolean).length > 1 && элементы.at(-1)?.name !== имяH1) {
            ошибкиСтраниц.push(`${route}: имя последней крошки не совпадает с h1`)
          }
        }
      } catch (error) {
        ошибкиСтраниц.push(`${route}: JSON-LD не разбирается: ${error.message}`)
      }
    }

    for (const match of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
      const ref = распаковать(match[1])
      if (!ref || ref.startsWith('#') || /^(?:https?:|mailto:|data:)/.test(ref)) continue
      if (ref.startsWith('//')) continue
      провереноСсылок++
      const resolved = new URL(ref, 'https://site.test/' + route)
      const pathname = decodeURIComponent(resolved.pathname)
      const relativePath = pathname.slice(1)
      let ok
      if (pathname === '/') ok = true
      else if (pathname.endsWith('/')) {
        ok = existsSync(join(tempDist, relativePath, 'index.html'))
      } else {
        ok =
          existsSync(join(tempDist, relativePath)) ||
          existsSync(fileURLToPath(new URL(`../public/${relativePath}`, import.meta.url)))
      }
      if (!ok) битыеСсылки.push(`${route} → ${ref}`)
    }

    добавитьУникальное(заголовки, title, route, 'title')
    добавитьУникальное(описания, description, route, 'description')
    if (канонические.has(canonical)) ошибкиСтраниц.push(`${route}: повтор canonical ${canonical}`)
    канонические.add(canonical)
  }

  for (const сообщение of ошибкиСтраниц.slice(0, 20)) ошибки.push(сообщение)
  правда('на страницах справочника нет ошибок разметки', ошибкиСтраниц.length === 0, `всего: ${ошибкиСтраниц.length}`)
  правда(
    'все внутренние ссылки и картинки справочника живые',
    битыеСсылки.length === 0,
    `битых: ${битыеСсылки.length}, пример: ${битыеСсылки.slice(0, 3).join('; ')}`,
  )
  правда('внутренние ссылки действительно проверены', провереноСсылок > 50000, `проверено: ${провереноСсылок}`)

  /* --------------------------------------------------- лендинг без браузера */

  const assetUrls = Object.fromEntries(
    LANDING_IMAGES.map((file) => [
      file,
      `./assets/${file.replace(/\.(png|jpg)$/, '-тест.$1')}`,
    ]),
  )
  const landing = await renderLandingMarkup({ assetUrls })
  есть('лендинг рендерится в разметку', landing, '<div class="landing">')
  равно('на лендинге один h1', (landing.match(/<h1\b/g) ?? []).length, 1)
  for (const href of ['./raids/', './monsters/', './sets/']) {
    есть('лендинг ведёт в справочник: ' + href, landing, `href="${href}"`)
  }
  for (const id of ['top', 'login', 'features', 'guides', 'start', 'faq']) {
    есть('на лендинге есть якорь #' + id, landing, `id="${id}"`)
  }
  равно('на лендинге три карточки справочника', (landing.match(/class="guide-card"/g) ?? []).length, 3)
  равно('на лендинге все вопросы', (landing.match(/class="faq-item"/g) ?? []).length, вопросыИзИсходника.length)
  for (const [вопрос, ответ] of вопросыИзИсходника) {
    есть('вопрос на лендинге: ' + вопрос, landing, вопрос)
    есть('ответ на лендинге: ' + вопрос, landing, ответ)
  }
  for (const [file, url] of Object.entries(assetUrls)) {
    есть('картинка лендинга ссылается на файл сборки: ' + file, landing, `src="${url}"`)
  }
  равно(
    'в лендинге все картинки из списка',
    LANDING_IMAGES.length,
    (landing.match(/src="\.\/assets\/[^"]+/g) ?? []).length,
  )
  нет('в лендинге нет встроенных base64-картинок', landing, 'data:image')
  нет('в лендинге нет внешних картинок', landing, '<img src="http')
  нет('в лендинге нет каталога рынка', landing, 'market.json')
  const идентификаторыЛендинга = [...landing.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
  равно('id на лендинге не повторяются', new Set(идентификаторыЛендинга).size, идентификаторыЛендинга.length)
  for (const якорь of new Set([...landing.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]))) {
    правда('якорь #' + якорь + ' ведёт к существующему id', идентификаторыЛендинга.includes(якорь))
  }

  /* --------------------------------------------------- вклейка лендинга в dist */

  const fakeDist = join(tempRoot, 'fake-dist')
  mkdirSync(join(fakeDist, 'assets'), { recursive: true })
  writeFileSync(
    join(fakeDist, 'index.html'),
    '<!doctype html><html><head><title>т</title></head><body><div id="root"></div><script type="module" src="./assets/index-тест.js"></script></body></html>',
    'utf8',
  )
  const собранныеКартинки = LANDING_IMAGES.map((file) => {
    const ext = file.slice(file.lastIndexOf('.'))
    const stem = file.slice(0, -ext.length)
    const built = `${stem}-AAA${ext}`
    writeFileSync(join(fakeDist, 'assets', built), 'asset', 'utf8')
    return `./assets/${built}`
  })
  await prerenderLanding({ outDir: fakeDist })
  const собранный = readFileSync(join(fakeDist, 'index.html'), 'utf8')
  есть('лендинг вклеен в index.html', собранный, '<div id="root"><div class="landing">')
  нет('пустая точка монтирования заменена', собранный, '<div id="root"></div>')
  for (const [i, url] of собранныеКартинки.entries()) {
    есть(`картинка ${i + 1} ссылается на собранный файл`, собранный, `src="${url}"`)
  }
  нет('в собранной главной нет встроенных base64-картинок', собранный, 'data:image')
  есть('скрипт приложения сохранён', собранный, '<script type="module" src="./assets/index-тест.js"></script>')
  равно('в собранной главной одна точка монтирования', (собранный.match(/<div id="root">/g) ?? []).length, 1)
  let повторноУпало = false
  try {
    await prerenderLanding({ outDir: fakeDist })
  } catch {
    повторноУпало = true
  }
  правда('повторная вклейка в уже готовую главную не портит её', повторноУпало)
} catch (error) {
  упало = true
  ошибки.push('исключение проверки: ' + (error?.stack || error))
} finally {
  rmSync(tempRoot, { recursive: true, force: true })
}

if (упало || ошибки.length) {
  console.error(`ПРОВАЛЕНО ${ошибки.length} из ${пройдено}:`)
  for (const ошибка of ошибки.slice(0, 40)) console.error('  ✗ ' + ошибка)
  if (ошибки.length > 40) console.error(`  … и ещё ${ошибки.length - 40}`)
  process.exit(1)
}
console.log(`ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (${пройдено})`)
