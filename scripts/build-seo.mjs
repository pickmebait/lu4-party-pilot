/**
 * Статические страницы для поисковиков и разметка главной.
 *
 * Приложение — одностраничник: до этой сборки поисковик видел только пустой
 * <div id="root"> и несколько мета-тегов, а весь справочник Lu4: Gamma лежал
 * в JSON и открывался только после входа. Здесь на этапе сборки:
 *
 *   1. главная страница рендерится в готовый HTML (лендинг, вопросы, ссылки);
 *   2. из public/raids.json, public/monsters и public/market.json собираются
 *      каталоги и отдельные страницы рейд-боссов, монстров и комплектов;
 *   3. пишется полный sitemap.xml со всеми страницами.
 *
 * Страницы справочника не используют JavaScript и тяжёлый справочник рынка:
 * только один общий seo.css, иконки и текст. Так они быстро открываются,
 * полностью обходятся краулерами и дают уникальные заголовки и описания.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build as esbuild } from 'esbuild'
import { countPartyFiles } from './party-count.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DEFAULT_PUBLIC = join(ROOT, 'public')
const DEFAULT_DIST = join(ROOT, 'dist')

export const SITE_ORIGIN = 'https://pickmebait.github.io'
export const SITE_BASE = '/lu4-party-pilot/'
export const SITE_URL = `${SITE_ORIGIN}${SITE_BASE}`

const DEFAULT_OG_IMAGE = 'og-image.png'

/* ------------------------------------------------------------------ утилиты */

const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch])
}

function jsonForHtml(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

/** Ссылка на файл из public относительно текущей страницы. */
function assetHref(prefix, filePath) {
  const encoded = String(filePath)
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/')
  return `${prefix}${encoded}`
}

function absoluteAsset(filePath) {
  return assetHref(SITE_URL, filePath)
}

function prefixForRoute(route) {
  const depth = route.split('/').filter(Boolean).length
  return depth === 0 ? './' : '../'.repeat(depth)
}

function clip(text, max = 160) {
  const clean = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  if (clean.length <= max) return clean
  const cut = clean.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > max * 0.55 ? cut.slice(0, space) : cut).replace(/[.,;:!?—–-]+$/u, '')}…`
}

function fmtNum(value) {
  if (value === null || value === undefined || value === '') return '—'
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return String(value)
  const rounded = Math.round(numeric * 100) / 100
  const [whole, fraction] = Math.abs(rounded).toFixed(Number.isInteger(rounded) ? 0 : 2).split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  const result = fraction ? `${grouped},${fraction.replace(/0+$/, '')}` : grouped
  return rounded < 0 ? `-${result}` : result
}

function fmtCoord(value) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return '—'
  return String(Math.round(numeric * 100) / 100).replace('.', ',')
}

function fmtPercent(value) {
  if (value === null || value === undefined || value === '') return ''
  const numeric = typeof value === 'string' ? Number.parseFloat(value.replace(',', '.')) : Number(value)
  if (!Number.isFinite(numeric)) return ''
  const rounded = Math.round(numeric * 100) / 100
  return `${String(rounded).replace('.', ',')}%`
}

function plural(count, [one, few, many]) {
  const mod10 = count % 10
  const mod100 = count % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few
  return many
}

const TRANSLIT = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
}

function slugify(value, fallback = 'item') {
  let result = ''
  for (const ch of String(value ?? '').toLowerCase()) {
    if (/[a-z0-9]/.test(ch)) result += ch
    else if (ch in TRANSLIT) result += TRANSLIT[ch]
    else result += '-'
  }
  result = result.replace(/-+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90).replace(/-+$/g, '')
  return result || fallback
}

function groupBy(items, keyOf) {
  const map = new Map()
  for (const item of items) {
    const key = keyOf(item)
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(item)
  }
  return map
}

function textParagraphs(text) {
  return String(text ?? '')
    .trim()
    .split(/\n{2,}/)
    .filter(Boolean)
    .map((part) => `<p>${esc(part).replace(/\n/g, '<br />')}</p>`)
    .join('')
}

function ensureUniqueField(entries, field, fallback) {
  const counts = new Map()
  for (const entry of entries) counts.set(entry[field], (counts.get(entry[field]) ?? 0) + 1)
  for (const entry of entries) {
    if (counts.get(entry[field]) > 1) entry[field] = fallback(entry)
  }
  const after = new Map()
  for (const entry of entries) after.set(entry[field], (after.get(entry[field]) ?? 0) + 1)
  for (const entry of entries) {
    if (after.get(entry[field]) > 1) {
      throw new Error(`Не удалось сделать уникальным поле ${field}: ${entry[field]}`)
    }
  }
}

/* ------------------------------------------------------------ каркас страницы */

function renderHeader(prefix, active) {
  const links = [
    ['raids', `${prefix}raids/`, 'Рейд-боссы'],
    ['monsters', `${prefix}monsters/`, 'Монстры'],
    ['sets', `${prefix}sets/`, 'Комплекты'],
  ]
  return `<header class="seo-head"><div class="wrap">
<a class="brand" href="${prefix}"><img src="${prefix}favicon.svg" width="34" height="34" alt="" /><span><b>Const Party Pilot</b><small>справочник Lineage 2 Lu4: Gamma</small></span></a>
<nav class="seo-nav" aria-label="Справочник">${links
    .map(
      ([key, href, label]) =>
        `<a href="${href}"${active === key ? ' aria-current="page"' : ''}>${label}</a>`,
    )
    .join('')}<a class="nav-open" href="${prefix}">Открыть трекер</a></nav>
</div></header>`
}

function renderFooter(prefix, updated) {
  return `<footer class="seo-foot"><div class="wrap">
<p><b>Const Party Pilot</b> — бесплатный трекер пати для Lineage 2 Lu4: Gamma. <a href="${prefix}">Открыть трекер</a></p>
<p>Данные: <a href="https://masterwork.wiki/lu4-gamma" target="_blank" rel="noopener nofollow">Masterwork Wiki</a> · обновлено ${esc(updated)}</p>
</div></footer>`
}

function renderCrumbs(items) {
  return `<nav class="wrap crumbs" aria-label="Хлебные крошки">${items
    .map((item, index) => {
      const separator = index > 0 ? '<span class="sep" aria-hidden="true">/</span>' : ''
      if (item.href) return `${separator}<a href="${esc(item.href)}">${esc(item.name)}</a>`
      return `${separator}<span aria-current="page">${esc(item.name)}</span>`
    })
    .join('')}</nav>`
}

function breadcrumbNode(canonical, items) {
  return {
    '@type': 'BreadcrumbList',
    '@id': `${canonical}#breadcrumbs`,
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  }
}

function pageGraph({ canonical, title, description, pageType = 'WebPage', crumbs, image }) {
  const page = {
    '@type': pageType,
    '@id': `${canonical}#webpage`,
    url: canonical,
    name: title,
    description,
    inLanguage: 'ru',
    isPartOf: {
      '@type': 'WebSite',
      '@id': `${SITE_URL}#website`,
      url: SITE_URL,
      name: 'Const Party Pilot',
    },
    breadcrumb: { '@id': `${canonical}#breadcrumbs` },
  }
  if (image) {
    page.primaryImageOfPage = {
      '@type': 'ImageObject',
      url: image.url,
      ...(image.width ? { width: image.width, height: image.height } : {}),
    }
  }
  return {
    '@context': 'https://schema.org',
    '@graph': [page, breadcrumbNode(canonical, crumbs)],
  }
}

function renderLayout({
  title,
  description,
  canonical,
  prefix,
  active,
  updated,
  crumbs,
  jsonLd,
  ogImage,
  ogImageWidth,
  ogImageHeight,
  body,
}) {
  const image = ogImage || absoluteAsset(DEFAULT_OG_IMAGE)
  const imageWidth = ogImageWidth ?? (ogImage ? null : 1200)
  const imageHeight = ogImageHeight ?? (ogImage ? null : 630)
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="dark" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />
<link rel="canonical" href="${esc(canonical)}" />
<link rel="sitemap" type="application/xml" href="${esc(absoluteAsset('sitemap.xml'))}" />
<meta name="theme-color" content="#0d1017" />
<meta property="og:type" content="website" />
<meta property="og:locale" content="ru_RU" />
<meta property="og:site_name" content="Const Party Pilot" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:url" content="${esc(canonical)}" />
<meta property="og:image" content="${esc(image)}" />${
    imageWidth && imageHeight
      ? `\n<meta property="og:image:width" content="${imageWidth}" />\n<meta property="og:image:height" content="${imageHeight}" />`
      : ''
  }
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(title)}" />
<meta name="twitter:description" content="${esc(description)}" />
<meta name="twitter:image" content="${esc(image)}" />
<link rel="icon" href="${prefix}favicon.ico" sizes="any" />
<link rel="icon" href="${prefix}favicon.svg" type="image/svg+xml" />
<link rel="icon" href="${prefix}favicon-32.png" sizes="32x32" type="image/png" />
<link rel="apple-touch-icon" href="${prefix}apple-touch-icon.png" />
<link rel="stylesheet" href="${prefix}seo.css" />
<script type="application/ld+json">${jsonForHtml(jsonLd)}</script>
</head>
<body>
${renderHeader(prefix, active)}
${renderCrumbs(crumbs)}
${body}
${renderFooter(prefix, updated)}
</body>
</html>
`
}

function renderCta(prefix, title, text) {
  return `<aside class="cta">
<h2>${esc(title)}</h2>
<p>${esc(text)}</p>
<div class="actions">
<a class="btn primary" href="${prefix}">Открыть трекер пати</a>
<a class="btn" href="${prefix}raids/">Рейд-боссы</a>
<a class="btn" href="${prefix}monsters/">Монстры</a>
<a class="btn" href="${prefix}sets/">Комплекты</a>
</div>
</aside>`
}

/* ------------------------------------------------------- общие блоки контента */

function renderStats(stats) {
  const rows = [
    ['HP', stats?.hp],
    ['MP', stats?.mp],
    ['Физ. атака', stats?.pAtk],
    ['Маг. атака', stats?.mAtk],
    ['Физ. защита', stats?.pDef],
    ['Маг. защита', stats?.mDef],
    ['Точность', stats?.accuracy],
    ['Уклонение', stats?.evasion],
    ['Опыт (EXP)', stats?.exp],
    ['SP', stats?.sp],
  ].filter(([, value]) => value !== undefined && value !== null && value !== '')
  if (!rows.length) return '<p class="empty-note">Характеристики не указаны.</p>'
  return `<dl class="stat-grid">${rows
    .map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(fmtNum(value))}</dd></div>`)
    .join('')}</dl>`
}

function monsterSkills(monster) {
  const result = []
  const seen = new Set()
  for (const skill of [...(monster.skills ?? []), ...(monster.activeSkills ?? [])]) {
    if (!skill?.name) continue
    const key = `${skill.name}|${skill.level ?? ''}|${skill.url ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push(skill)
  }
  return result
}

function renderSkills(skills) {
  if (!skills?.length) return '<p class="empty-note">Умения не указаны.</p>'
  return `<div class="skill-list">${skills
    .map((skill) => {
      const description = textParagraphs(skill.description)
      return `<article class="skill"><div class="skill-head"><h3>${esc(skill.name)}</h3>${
        skill.level ? `<span class="skill-level">${esc(skill.level)}</span>` : ''
      }</div>${description ? `<div class="skill-desc">${description}</div>` : ''}</article>`
    })
    .join('')}</div>`
}

function renderItemRow(item, prefix) {
  const count =
    item.count && typeof item.count === 'object' ? item.count.text : item.count
  const chance = fmtPercent(item.chance)
  const effective =
    item.effectiveChance !== undefined && item.effectiveChance !== null
      ? fmtPercent(item.effectiveChance)
      : ''
  const metaParts = []
  if (count !== undefined && count !== null && count !== '') metaParts.push(`${count} шт.`)
  if (chance) metaParts.push(`шанс ${chance}`)
  const titleAttr =
    effective && chance && effective !== chance
      ? ` title="С учётом разницы уровней: ${esc(effective)}"`
      : ''
  const icon = item.icon
    ? `<img src="${assetHref(prefix, item.icon)}" width="26" height="26" loading="lazy" decoding="async" alt="" />`
    : '<span aria-hidden="true"></span>'
  const grade = item.grade ? `<span class="chip grade">${esc(item.grade)}</span>` : ''
  return `<li class="item">${icon}<div class="item-main"><span class="item-name">${esc(
    item.name || 'Предмет',
  )}</span>${grade}</div><span class="item-meta"${titleAttr}>${esc(metaParts.join(' · '))}</span></li>`
}

function renderItemGroups(groups, prefix) {
  const clean = (groups ?? [])
    .map((group) => ({ chance: group?.chance, items: (group?.items ?? []).filter(Boolean) }))
    .filter((group) => group.items.length)
  if (!clean.length) return '<p class="empty-note">Список пуст.</p>'
  return clean
    .map((group, index) => {
      const title =
        clean.length > 1
          ? `<h3>Группа ${index + 1}${
              group.chance !== null && group.chance !== undefined
                ? ` · шанс ${esc(fmtPercent(group.chance))}`
                : ''
            }</h3>`
          : ''
      return `<div class="drop-group">${title}<ul class="item-list">${group.items
        .map((item) => renderItemRow(item, prefix))
        .join('')}</ul></div>`
    })
    .join('')
}

function countItems(groups) {
  return (groups ?? []).reduce((sum, group) => sum + (group?.items?.length ?? 0), 0)
}

/* ------------------------------------------------------------ данные и списки */

const SET_TYPE_LABELS = {
  jewelry: 'бижутерия',
  heavy: 'тяжёлая броня',
  light: 'лёгкая броня',
  magic: 'мантия',
}

const SET_GROUP_TITLES = {
  'Броня': 'Комплекты брони',
  'Бижутерия': 'Комплекты бижутерии',
}

const GRADE_ORDER = ['NG', 'D', 'C', 'B', 'A', 'S']

function setTypeLabel(set) {
  const types = Array.isArray(set.types) && set.types.length ? set.types : []
  if (!types.length) return set.group === 'Бижутерия' ? 'бижутерия' : 'броня'
  return types.map((type) => SET_TYPE_LABELS[type] || type).join(' / ')
}

function monsterBucket(level) {
  const from = Math.max(1, Math.floor((Number(level) - 1) / 10) * 10 + 1)
  const to = from + 9
  return { key: `${from}-${to}`, from, to, label: `${from}–${to}` }
}

function buildRaidEntries(raidsData, now) {
  const usedSlugs = new Set()
  const entries = raidsData.bosses.map((boss) => {
    const slug = `${boss.id}-${slugify(boss.nameEn || boss.name, 'boss')}`
    if (usedSlugs.has(slug)) throw new Error(`Повтор адреса рейд-босса: ${slug}`)
    usedSlugs.add(slug)
    const route = `raids/${slug}/`
    const canonical = `${SITE_URL}${route}`
    const level = Number(boss.level)
    const respawn = boss.respawn?.text || 'не указано'
    return {
      data: boss,
      slug,
      route,
      canonical,
      title: `${boss.name} — рейд-босс ${level} ур. | Lu4: Gamma`,
      description: clip(
        `${boss.name} — рейд-босс ${level} уровня (${boss.type}) в Lineage 2 Lu4: Gamma. HP ${fmtNum(
          boss.stats?.hp,
        )}, возрождение: ${respawn}. Умения, дроп и точка на карте.`,
      ),
      updated: (raidsData.generatedAt || now.toISOString()).slice(0, 10),
    }
  })
  ensureUniqueField(entries, 'title', (entry) => {
    const boss = entry.data
    return `${boss.name} (ID ${boss.id}) — рейд-босс ${boss.level} ур. | Lu4: Gamma`
  })
  ensureUniqueField(entries, 'description', (entry) =>
    clip(`ID ${entry.data.id}. ${entry.description}`),
  )
  return entries
}

function buildMonsterEntries(monstersIndex, publicDir, now) {
  const usedSlugs = new Set()
  const nameCounts = new Map()
  for (const monster of monstersIndex.monsters) {
    nameCounts.set(monster.name, (nameCounts.get(monster.name) ?? 0) + 1)
  }
  const entries = monstersIndex.monsters.map((indexRow) => {
    const data = JSON.parse(
      readFileSync(join(publicDir, 'monsters', `${indexRow.id}.json`), 'utf8'),
    )
    const slug = `${data.id}-${slugify(data.nameEn || data.name, 'monster')}`
    if (usedSlugs.has(slug)) throw new Error(`Повтор адреса монстра: ${slug}`)
    usedSlugs.add(slug)
    const route = `monsters/${slug}/`
    const canonical = `${SITE_URL}${route}`
    const level = Number(data.level ?? indexRow.level)
    const race = data.race || indexRow.race || 'монстр'
    const duplicateName = (nameCounts.get(data.name) ?? 0) > 1
    const dropCount = data.dropCount ?? indexRow.dropCount ?? countItems(data.drops)
    const spoilCount = data.spoilCount ?? indexRow.spoilCount ?? countItems(data.spoil)
    const spawnCount = data.spawn?.points?.length ?? indexRow.spawnPoints ?? 0
    return {
      data,
      indexRow,
      slug,
      route,
      canonical,
      duplicateName,
      title: `${data.name} — монстр ${level} ур., ${race} | Lu4: Gamma`,
      description: clip(
        `${data.name}${duplicateName ? ` (ID ${data.id})` : ''} — монстр ${level} ур., ${race} в Lineage 2 Lu4: Gamma. HP ${fmtNum(
          data.stats?.hp,
        )}, дроп ${dropCount}, спойл ${spoilCount}, ${spawnCount} ${plural(spawnCount, [
          'точка',
          'точки',
          'точек',
        ])} спавна.`,
      ),
      updated: (monstersIndex.generatedAt || data.generatedAt || now.toISOString()).slice(0, 10),
    }
  })
  ensureUniqueField(entries, 'title', (entry) => {
    const data = entry.data
    return `${data.name} (ID ${data.id}) — монстр ${data.level} ур., ${data.race} | Lu4: Gamma`
  })
  ensureUniqueField(entries, 'description', (entry) =>
    clip(`ID ${entry.data.id}. ${entry.description}`),
  )
  return entries
}

function buildSetEntries(market, now) {
  const itemsById = new Map(market.items.map((item) => [item.id, item]))
  const usedSlugs = new Set()
  const entries = market.sets.map((set) => {
    const slug = slugify(set.id, 'set')
    if (usedSlugs.has(slug)) throw new Error(`Повтор адреса комплекта: ${slug}`)
    usedSlugs.add(slug)
    const route = `sets/${slug}/`
    const canonical = `${SITE_URL}${route}`
    const pieces = (set.basePieces || set.pieces || [])
      .map((id) => itemsById.get(id))
      .filter(Boolean)
    const typeLabel = setTypeLabel(set)
    const totals = set.totals?.[0] || 'бонусы комплекта'
    return {
      data: set,
      pieces,
      typeLabel,
      slug,
      route,
      canonical,
      title: `${set.name} — комплект ${typeLabel}, грейд ${set.grade} | Lu4: Gamma`,
      description: clip(
        `Комплект ${set.name} (${typeLabel}, грейд ${set.grade}) в Lineage 2 Lu4: Gamma: ${
          pieces.length
        } ${plural(pieces.length, ['предмет', 'предмета', 'предметов'])} в составе, ${totals}. Редкие бонусы и заточка.`,
      ),
      updated: (market.generatedAt || now.toISOString()).slice(0, 10),
    }
  })
  ensureUniqueField(entries, 'title', (entry) => {
    const set = entry.data
    return `${set.name} (${entry.typeLabel}, грейд ${set.grade}, ${set.id}) — комплект | Lu4: Gamma`
  })
  ensureUniqueField(entries, 'description', (entry) =>
    clip(`ID ${entry.data.id}. ${entry.description}`),
  )
  return entries
}

/* --------------------------------------------------------------- каталоги */

function renderRaidsHub(entries, now) {
  const route = 'raids/'
  const prefix = prefixForRoute(route)
  const canonical = `${SITE_URL}${route}`
  const title = 'Рейд-боссы Lineage 2 Lu4: Gamma — уровни, дроп и респаун | Const Party Pilot'
  const description = clip(
    `Все ${entries.length} ${plural(entries.length, [
      'рейд-босс',
      'рейд-босса',
      'рейд-боссов',
    ])} Lineage 2 Lu4: Gamma: уровень, время возрождения, дроп, умения и точка на карте. Список по уровням и разделам.`,
  )
  const updated = (now.toISOString?.() || new Date().toISOString()).slice(0, 10)
  const crumbs = [
    { name: 'Главная', url: SITE_URL, href: prefix },
    { name: 'Рейд-боссы', url: canonical },
  ]
  const groups = groupBy(entries, (entry) => entry.data.section || 'Прочие боссы')
  const sections = [...groups.entries()].map(([section, bosses], index) => ({
    id: `section-${index + 1}`,
    section,
    bosses,
  }))
  const body = `<main class="wrap">
<header class="page-head">
<p class="kicker">Справочник Lu4: Gamma</p>
<h1>Рейд-боссы Lineage 2 Lu4: Gamma</h1>
<p class="lead">Все ${entries.length} ${plural(entries.length, [
    'рейд-босс',
    'рейд-босса',
    'рейд-боссов',
  ])} Lu4: Gamma с 20 по 74 уровень: время возрождения, характеристики, умения, добыча и точка на карте. Выберите босса в списке ниже — на его странице собраны дроп, описание и ссылка на точку спавна.</p>
<ul class="chips"><li>${entries.length} ${plural(entries.length, ['босс', 'босса', 'боссов'])}</li><li>${sections.length} ${plural(sections.length, ['раздел', 'раздела', 'разделов'])}</li><li>Умения, добыча и карта спавна</li></ul>
</header>
<nav class="toc" aria-label="Разделы рейд-боссов">${sections
    .map(
      (group) =>
        `<a href="#${group.id}">${esc(group.section)} <span class="muted">(${group.bosses.length})</span></a>`,
    )
    .join('')}</nav>
${sections
    .map(
      (group) => `<section class="catalog-section" id="${group.id}">
<div class="section-title"><h2>${esc(group.section)}</h2><span class="count">${group.bosses.length} ${plural(
        group.bosses.length,
        ['босс', 'босса', 'боссов'],
      )}</span></div>
<ul class="card-grid">${group.bosses
        .map(
          (entry) => `<li class="card"><a href="./${entry.slug}/"><img src="${assetHref(
            prefix,
            entry.data.icon,
          )}" width="40" height="40" loading="lazy" decoding="async" alt="" /><span class="card-copy"><b>${esc(
            entry.data.name,
          )}</b><small>${esc(entry.data.level)} ур. · ${esc(entry.data.type)} · ${esc(
            entry.data.respawn?.text || 'возрождение не указано',
          )}</small></span></a></li>`,
        )
        .join('')}</ul>
</section>`,
    )
    .join('\n')}
${renderCta(
    prefix,
    'Соберите пати для фарма рейд-боссов',
    'Const Party Pilot — бесплатный трекер пати для Lineage 2 Lu4: Gamma: состав, экипировка, расписание прайма, казна, цели, рынок и медиа.',
  )}
</main>`
  return renderLayout({
    title,
    description,
    canonical,
    prefix,
    active: 'raids',
    updated,
    crumbs,
    jsonLd: pageGraph({
      canonical,
      title,
      description,
      pageType: 'CollectionPage',
      crumbs,
    }),
    body,
  })
}

function renderMonstersHub(entries, now) {
  const route = 'monsters/'
  const prefix = prefixForRoute(route)
  const canonical = `${SITE_URL}${route}`
  const title = 'Монстры Lineage 2 Lu4: Gamma — бестиарий, дроп и спойл | Const Party Pilot'
  const description = clip(
    `Бестиарий Lineage 2 Lu4: Gamma: ${entries.length} монстров с 1 по 75 уровень. Характеристики, дроп, спойл, умения, время возрождения и карта спавнов.`,
  )
  const updated = (now.toISOString?.() || new Date().toISOString()).slice(0, 10)
  const crumbs = [
    { name: 'Главная', url: SITE_URL, href: prefix },
    { name: 'Монстры', url: canonical },
  ]
  const sorted = [...entries].sort(
    (a, b) => a.data.level - b.data.level || a.data.id - b.data.id,
  )
  const groups = groupBy(sorted, (entry) => monsterBucket(entry.data.level).key)
  const buckets = [...groups.entries()]
    .map(([key, monsters]) => {
      const meta = monsterBucket(monsters[0].data.level)
      return { ...meta, id: `level-${key}`, monsters }
    })
    .sort((a, b) => a.from - b.from)
  const minLevel = Math.min(...entries.map((entry) => entry.data.level))
  const maxLevel = Math.max(...entries.map((entry) => entry.data.level))
  const body = `<main class="wrap">
<header class="page-head">
<p class="kicker">Бестиарий Lu4: Gamma</p>
<h1>Монстры Lineage 2 Lu4: Gamma</h1>
<p class="lead">Бестиарий Lineage 2 Lu4: Gamma: ${entries.length} монстров с ${minLevel} по ${maxLevel} уровень. На странице каждого монстра — характеристики, умения, дроп, спойл, время возрождения и точки спавна на карте.</p>
<ul class="chips"><li>${entries.length} ${plural(entries.length, ['монстр', 'монстра', 'монстров'])}</li><li>Уровни ${minLevel}–${maxLevel}</li><li>${buckets.length} ${plural(buckets.length, ['диапазон', 'диапазона', 'диапазонов'])} уровней</li></ul>
</header>
<nav class="toc" aria-label="Диапазоны уровней">${buckets
    .map(
      (bucket) =>
        `<a href="#${bucket.id}">${bucket.from}–${bucket.to} ур. <span class="muted">(${bucket.monsters.length})</span></a>`,
    )
    .join('')}</nav>
${buckets
    .map(
      (bucket) => `<section class="catalog-section" id="${bucket.id}">
<div class="section-title"><h2>Монстры ${bucket.from}–${bucket.to} уровня</h2><span class="count">${bucket.monsters.length} ${plural(
        bucket.monsters.length,
        ['монстр', 'монстра', 'монстров'],
      )}</span></div>
<ul class="card-grid">${bucket.monsters
        .map(
          (entry) => `<li class="card"><a href="./${entry.slug}/"><img src="${assetHref(
            prefix,
            entry.data.icon || entry.indexRow.icon,
          )}" width="40" height="40" loading="lazy" decoding="async" alt="" /><span class="card-copy"><b>${esc(
            entry.data.name,
          )}</b><small>${esc(entry.data.level)} ур. · ${esc(entry.data.race)} · ${esc(
            entry.data.spawn?.points?.length ?? entry.indexRow.spawnPoints ?? 0,
          )} ${plural(entry.data.spawn?.points?.length ?? entry.indexRow.spawnPoints ?? 0, [
            'точка',
            'точки',
            'точек',
          ])} спавна</small></span></a></li>`,
        )
        .join('')}</ul>
</section>`,
    )
    .join('\n')}
${renderCta(
    prefix,
    'Ведите пати и фарм в одном месте',
    'Const Party Pilot — бесплатный трекер пати для Lineage 2 Lu4: Gamma: состав, экипировка, расписание прайма, общая казна, цели, рынок и медиа.',
  )}
</main>`
  return renderLayout({
    title,
    description,
    canonical,
    prefix,
    active: 'monsters',
    updated,
    crumbs,
    jsonLd: pageGraph({
      canonical,
      title,
      description,
      pageType: 'CollectionPage',
      crumbs,
    }),
    body,
  })
}

function renderSetsHub(entries, now) {
  const route = 'sets/'
  const prefix = prefixForRoute(route)
  const canonical = `${SITE_URL}${route}`
  const title =
    'Комплекты экипировки Lineage 2 Lu4: Gamma — броня и бижутерия | Const Party Pilot'
  const description = clip(
    `Комплекты брони и бижутерии Lineage 2 Lu4: Gamma: ${entries.length} ${plural(entries.length, [
      'комплект',
      'комплекта',
      'комплектов',
    ])}. Состав, бонусы, редкие варианты, заточка и характеристики предметов.`,
  )
  const updated = (now.toISOString?.() || new Date().toISOString()).slice(0, 10)
  const crumbs = [
    { name: 'Главная', url: SITE_URL, href: prefix },
    { name: 'Комплекты', url: canonical },
  ]
  const groupOrder = ['Броня', 'Бижутерия']
  const groups = groupBy(entries, (entry) => entry.data.group || 'Прочее')
  const orderedGroups = [
    ...groupOrder.filter((group) => groups.has(group)).map((group) => [group, groups.get(group)]),
    ...[...groups.entries()].filter(([group]) => !groupOrder.includes(group)),
  ].map(([group, sets]) => ({
    group,
    title: SET_GROUP_TITLES[group] || `Комплекты: ${group}`,
    id: `group-${slugify(group, 'sets')}`,
    sets,
  }))
  const body = `<main class="wrap">
<header class="page-head">
<p class="kicker">Экипировка Lu4: Gamma</p>
<h1>Комплекты экипировки Lineage 2 Lu4: Gamma</h1>
<p class="lead">Комплекты брони и бижутерии Lineage 2 Lu4: Gamma: ${entries.length} ${plural(
    entries.length,
    ['комплект', 'комплекта', 'комплектов'],
  )} с грейдами от NG до A. На странице каждого комплекта — состав, итоговые бонусы, редкие варианты, бонусы щита и заточка по уровням.</p>
<ul class="chips"><li>${entries.length} ${plural(entries.length, ['комплект', 'комплекта', 'комплектов'])}</li>${orderedGroups
    .map((group) => `<li>${esc(group.title)}: ${group.sets.length}</li>`)
    .join('')}</ul>
</header>
<nav class="toc" aria-label="Группы комплектов">${orderedGroups
    .map(
      (group) =>
        `<a href="#${group.id}">${esc(group.title)} <span class="muted">(${group.sets.length})</span></a>`,
    )
    .join('')}</nav>
${orderedGroups
    .map((group) => {
      const byGrade = groupBy(group.sets, (entry) => entry.data.grade || 'Без грейда')
      const grades = [...byGrade.keys()].sort((a, b) => {
        const ai = GRADE_ORDER.indexOf(a)
        const bi = GRADE_ORDER.indexOf(b)
        return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi) || String(a).localeCompare(String(b))
      })
      return `<section class="catalog-section" id="${group.id}">
<div class="section-title"><h2>${esc(group.title)}</h2><span class="count">${group.sets.length} ${plural(
        group.sets.length,
        ['комплект', 'комплекта', 'комплектов'],
      )}</span></div>
${grades
        .map(
          (grade) => `<h3 class="subsection-title">Грейд ${esc(grade)} <span class="muted">(${byGrade.get(grade).length})</span></h3>
<ul class="card-grid">${byGrade
            .get(grade)
            .map((entry) => {
              const icon = entry.pieces[0]?.icon
              const total = entry.data.totals?.[0] || ''
              return `<li class="card"><a href="./${entry.slug}/">${
                icon
                  ? `<img src="${assetHref(prefix, icon)}" width="40" height="40" loading="lazy" decoding="async" alt="" />`
                  : ''
              }<span class="card-copy"><b>${esc(entry.data.name)}</b><small>${esc(
                entry.typeLabel,
              )} · ${entry.pieces.length} ${plural(entry.pieces.length, [
                'предмет',
                'предмета',
                'предметов',
              ])}${total ? ` · ${esc(total)}` : ''}</small></span></a></li>`
            })
            .join('')}</ul>`,
        )
        .join('\n')}
</section>`
    })
    .join('\n')}
${renderCta(
    prefix,
    'Подберите экипировку пати',
    'Const Party Pilot помогает вести экипировку персонажей, саб-классы, расписание прайма и общую казну пати в Lineage 2 Lu4: Gamma.',
  )}
</main>`
  return renderLayout({
    title,
    description,
    canonical,
    prefix,
    active: 'sets',
    updated,
    crumbs,
    jsonLd: pageGraph({
      canonical,
      title,
      description,
      pageType: 'CollectionPage',
      crumbs,
    }),
    body,
  })
}

/* ------------------------------------------------------------ страница босса */

function renderRaidPage(entry, context) {
  const boss = entry.data
  const prefix = prefixForRoute(entry.route)
  const canonical = entry.canonical
  const imageAbs = boss.image ? absoluteAsset(boss.image) : null
  const crumbs = [
    { name: 'Главная', url: SITE_URL, href: prefix },
    { name: 'Рейд-боссы', url: `${SITE_URL}raids/`, href: `${prefix}raids/` },
    { name: boss.name, url: canonical },
  ]
  const related = (context.raidsBySection.get(boss.section || 'Прочие боссы') || []).filter(
    (other) => other.slug !== entry.slug,
  )
  const descriptionHtml = textParagraphs(boss.description)
  const dropItems = boss.drops?.uniqueCount ?? countItems(boss.drops?.groups)
  const dropLabel = `${dropItems} ${plural(dropItems, ['предмет', 'предмета', 'предметов'])}`
  const body = `<main class="wrap">
<article>
<header class="entity-head${boss.icon ? '' : ' no-icon'}">
${
    boss.icon
      ? `<img class="entity-icon" src="${assetHref(prefix, boss.icon)}" width="76" height="76" alt="" />`
      : ''
  }
<div class="entity-copy">
<p class="kicker">Рейд-босс · ${esc(boss.section || 'Lu4: Gamma')}</p>
<h1>${esc(boss.name)}</h1>
<div class="lead">${
    descriptionHtml ||
    `<p>${esc(boss.name)} — рейд-босс ${esc(boss.level)} уровня (${esc(boss.type)}) в Lineage 2 Lu4: Gamma.</p>`
  }</div>
<ul class="chips">
<li>Уровень ${esc(boss.level)}</li>
<li>Тип: ${esc(boss.type)}</li>
<li>Возрождение: ${esc(boss.respawn?.text || 'не указано')}</li>
<li>Диапазон ${esc(boss.band?.label || boss.level)}</li>
</ul>
</div>
</header>
${
    boss.image
      ? `<figure class="hero-shot"><img src="${assetHref(
          prefix,
          boss.image,
        )}" width="1200" height="800" loading="lazy" decoding="async" alt="${esc(
          boss.name,
        )} — рейд-босс Lineage 2 Lu4: Gamma" /><figcaption>${esc(boss.name)} · Lu4: Gamma</figcaption></figure>`
      : ''
  }
<section class="section">
<h2>Характеристики</h2>
${renderStats(boss.stats)}
</section>
<section class="section">
<h2>Где найти и когда убивать</h2>
<p>Босс относится к разделу «${esc(boss.section || 'Рейд-боссы')}», диапазон уровней ${esc(
    boss.band?.label || boss.level,
  )}. Время возрождения — ${esc(boss.respawn?.text || 'не указано')}.${
    boss.map?.point
      ? ` Точка на карте: X ${esc(fmtCoord(boss.map.point.x))}%, Y ${esc(fmtCoord(boss.map.point.y))}%.`
      : ''
  }</p>
<p><a class="btn" href="${esc(boss.spawnUrl || boss.url || '#')}" target="_blank" rel="noopener nofollow">Точка спавна на Masterwork Wiki</a></p>
</section>
<section class="section">
<h2>Умения</h2>
${renderSkills(boss.skills)}
</section>
<section class="section">
<h2>Добыча <span class="count">${esc(dropLabel)}</span></h2>
${renderItemGroups(boss.drops?.groups, prefix)}
</section>
<section class="section">
<h2>Другие рейд-боссы раздела «${esc(boss.section || 'Рейд-боссы')}»</h2>
${
    related.length
      ? `<ul class="related-list">${related
          .map(
            (other) =>
              `<li><a href="../${other.slug}/">${esc(other.data.name)}<small>${esc(
                other.data.level,
              )} ур. · ${esc(other.data.type)}</small></a></li>`,
          )
          .join('')}</ul>`
      : '<p class="empty-note">Других боссов в этом разделе нет.</p>'
  }
<p class="source-line"><a href="../">Все рейд-боссы Lu4: Gamma</a> · <a href="${esc(
    boss.url || boss.spawnUrl || '#',
  )}" target="_blank" rel="noopener nofollow">${esc(boss.name)} на Masterwork Wiki</a></p>
</section>
${renderCta(
    prefix,
    'Соберите пати для фарма босса',
    'Const Party Pilot помогает вести состав, экипировку, расписание прайма и общую казну пати в Lineage 2 Lu4: Gamma.',
  )}
</article>
</main>`
  return renderLayout({
    title: entry.title,
    description: entry.description,
    canonical,
    prefix,
    active: null,
    updated: entry.updated,
    crumbs,
    jsonLd: pageGraph({
      canonical,
      title: entry.title,
      description: entry.description,
      crumbs,
      image: imageAbs ? { url: imageAbs, width: 1200, height: 800 } : null,
    }),
    ogImage: imageAbs || undefined,
    ogImageWidth: imageAbs ? 1200 : undefined,
    ogImageHeight: imageAbs ? 800 : undefined,
    body,
  })
}

/* ---------------------------------------------------------- страница монстра */

function renderMonsterPage(entry, context) {
  const monster = entry.data
  const prefix = prefixForRoute(entry.route)
  const canonical = entry.canonical
  const crumbs = [
    { name: 'Главная', url: SITE_URL, href: prefix },
    { name: 'Монстры', url: `${SITE_URL}monsters/`, href: `${prefix}monsters/` },
    { name: monster.name, url: canonical },
  ]
  const bucket = monsterBucket(monster.level)
  const spawnCount = monster.spawn?.points?.length ?? 0
  const firstPoint = monster.spawn?.points?.[0]
  const dropCount = monster.dropCount ?? countItems(monster.drops)
  const spoilCount = monster.spoilCount ?? countItems(monster.spoil)
  const related = (context.monstersByBucket.get(bucket.key) || [])
    .filter((other) => other.slug !== entry.slug)
    .sort(
      (a, b) =>
        Math.abs(a.data.level - monster.level) - Math.abs(b.data.level - monster.level) ||
        a.data.id - b.data.id,
    )
    .slice(0, 8)
  const body = `<main class="wrap">
<article>
<header class="entity-head">
<img class="entity-icon" src="${assetHref(
    prefix,
    monster.icon || entry.indexRow.icon,
  )}" width="76" height="76" alt="" />
<div class="entity-copy">
<p class="kicker">Монстр · ${esc(monster.race)}</p>
<h1>${esc(monster.name)}</h1>
<div class="lead"><p>${esc(monster.name)} — монстр ${esc(
    monster.level,
  )} уровня расы «${esc(monster.race)}» в Lineage 2 Lu4: Gamma. Время возрождения: ${esc(
    monster.respawn?.text || 'не указано',
  )}. Точек спавна на карте: ${esc(spawnCount)}.</p></div>
<ul class="chips">
<li>Уровень ${esc(monster.level)}</li>
<li>Раса: ${esc(monster.race)}</li>
<li>Возрождение: ${esc(monster.respawn?.text || 'не указано')}</li>
<li>ID: ${esc(monster.id)}</li>
</ul>
</div>
</header>
<section class="section">
<h2>Характеристики</h2>
${renderStats(monster.stats)}
</section>
<section class="section">
<h2>Где найти</h2>
<p>Монстр встречается на карте Lu4: Gamma: ${esc(spawnCount)} ${plural(spawnCount, [
    'точка',
    'точки',
    'точек',
  ])} спавна. Время возрождения — ${esc(monster.respawn?.text || 'не указано')}.${
    firstPoint
      ? ` Первая точка на карте: X ${esc(fmtCoord(firstPoint.x))}%, Y ${esc(
          fmtCoord(firstPoint.y),
        )}%.`
      : ''
  }${monster.location ? ` Локация: ${esc(monster.location)}.` : ''}</p>
<p><a class="btn" href="${esc(
    monster.spawnUrl || monster.url || '#',
  )}" target="_blank" rel="noopener nofollow">Все точки спавна на Masterwork Wiki</a></p>
</section>
<section class="section">
<h2>Умения</h2>
${renderSkills(monsterSkills(monster))}
</section>
<section class="section">
<h2>Дроп <span class="count">${esc(dropCount)} ${plural(dropCount, [
    'предмет',
    'предмета',
    'предметов',
  ])}</span></h2>
${renderItemGroups(monster.drops, prefix)}
</section>
<section class="section">
<h2>Спойл <span class="count">${esc(spoilCount)} ${plural(spoilCount, [
    'предмет',
    'предмета',
    'предметов',
  ])}</span></h2>
${renderItemGroups(monster.spoil, prefix)}
</section>
<section class="section">
<h2>Другие монстры ${bucket.label} уровня</h2>
${
    related.length
      ? `<ul class="related-list">${related
          .map(
            (other) =>
              `<li><a href="../${other.slug}/">${esc(other.data.name)}<small>${esc(
                other.data.level,
              )} ур. · ${esc(other.data.race)}</small></a></li>`,
          )
          .join('')}</ul>`
      : '<p class="empty-note">Других монстров в этом диапазоне нет.</p>'
  }
<p class="source-line"><a href="../#level-${bucket.key}">Все монстры ${bucket.label} уровня</a> · <a href="../">Бестиарий Lu4: Gamma</a> · <a href="${esc(
    monster.url || monster.spawnUrl || '#',
  )}" target="_blank" rel="noopener nofollow">${esc(monster.name)} на Masterwork Wiki</a></p>
</section>
${renderCta(
    prefix,
    'Ведите пати и фарм в одном месте',
    'Const Party Pilot помогает собирать состав пати, экипировку, расписание прайма и общую казну в Lineage 2 Lu4: Gamma.',
  )}
</article>
</main>`
  return renderLayout({
    title: entry.title,
    description: entry.description,
    canonical,
    prefix,
    active: null,
    updated: entry.updated,
    crumbs,
    jsonLd: pageGraph({ canonical, title: entry.title, description: entry.description, crumbs }),
    body,
  })
}

/* --------------------------------------------------------- страница комплекта */

function renderSetPage(entry, context) {
  const set = entry.data
  const prefix = prefixForRoute(entry.route)
  const canonical = entry.canonical
  const crumbs = [
    { name: 'Главная', url: SITE_URL, href: prefix },
    { name: 'Комплекты', url: `${SITE_URL}sets/`, href: `${prefix}sets/` },
    { name: set.name, url: canonical },
  ]
  const icon = entry.pieces[0]?.icon
  const firstType = Array.isArray(set.types) && set.types.length ? set.types[0] : ''
  const related = (context.setsByGroupType.get(`${set.group}|${firstType}`) || []).filter(
    (other) => other.slug !== entry.slug,
  )

  const rareBlocks = (set.rareBonuses ?? []).map((block) => ({
    label: block.label || 'Редкий вариант',
    bonuses: block.bonuses ?? [],
  }))
  const covered = new Set(rareBlocks.flatMap((block) => block.bonuses))
  const extraShield = (set.shieldBonuses ?? []).filter((bonus) => !covered.has(bonus))
  if (extraShield.length) rareBlocks.push({ label: 'Щит', bonuses: extraShield })

  const piecesHtml = entry.pieces.length
    ? `<ul class="piece-list">${entry.pieces
        .map((item) => {
          const stats = []
          if (item.physDef !== undefined && item.physDef !== null) {
            stats.push(`Физ. защита: ${fmtNum(item.physDef)}`)
          }
          if (item.mDef !== undefined && item.mDef !== null) {
            stats.push(`Маг. защита: ${fmtNum(item.mDef)}`)
          }
          if (item.mpIncrease !== undefined && item.mpIncrease !== null) {
            stats.push(`Макс. MP: +${fmtNum(item.mpIncrease)}`)
          }
          const effects =
            item.rareEffects?.length > 0
              ? item.rareEffects
              : item.rareEffect
                ? [item.rareEffect]
                : []
          const effectsHtml = effects
            .map(
              (effect) =>
                `<p class="piece-stats"><b>Редкий эффект:</b> ${esc(effect.name || '')}${
                  effect.description ? ` — ${esc(effect.description)}` : ''
                }</p>`,
            )
            .join('')
          return `<li class="piece"><img src="${assetHref(prefix, item.icon)}" width="48" height="48" loading="lazy" decoding="async" alt="" /><div><h3>${esc(
            item.name,
          )}</h3><p>${esc(item.type || 'Предмет')} · грейд ${esc(item.grade || '—')}</p>${
            stats.length ? `<p class="piece-stats">${esc(stats.join(' · '))}</p>` : ''
          }${effectsHtml}<p class="piece-src"><a href="${esc(
            item.url || '#',
          )}" target="_blank" rel="noopener nofollow">${esc(item.name)} на Masterwork Wiki</a></p></div></li>`
        })
        .join('')}</ul>`
    : '<p class="empty-note">Состав комплекта не указан.</p>'

  const body = `<main class="wrap">
<article>
<header class="entity-head${icon ? '' : ' no-icon'}">
${icon ? `<img class="entity-icon" src="${assetHref(prefix, icon)}" width="76" height="76" alt="" />` : ''}
<div class="entity-copy">
<p class="kicker">Комплект · ${esc(set.group)} · ${esc(entry.typeLabel)}</p>
<h1>${esc(set.name)}</h1>
<div class="lead"><p>Комплект «${esc(set.name)}» относится к группе «${esc(
    set.group,
  )}» (${esc(entry.typeLabel)}), грейд ${esc(set.grade)}. В базовый состав входит ${esc(
    entry.pieces.length,
  )} ${plural(entry.pieces.length, ['предмет', 'предмета', 'предметов'])}; всего с редкими вариантами — ${esc(
    set.itemCount ?? entry.pieces.length,
  )}.</p></div>
<ul class="chips">
<li>Грейд ${esc(set.grade)}</li>
<li>${esc(entry.typeLabel)}</li>
<li>${esc(entry.pieces.length)} ${plural(entry.pieces.length, ['предмет', 'предмета', 'предметов'])} в базовом составе</li>
${set.isEpic ? '<li>Эпический комплект</li>' : ''}
</ul>
</div>
</header>
<section class="section">
<h2>Бонусы комплекта</h2>
<div class="bonus-columns">
${
    set.totals?.length
      ? `<div class="subcard"><h3>Итоговые бонусы</h3><ul class="bonus-list">${set.totals
          .map((bonus) => `<li>${esc(bonus)}</li>`)
          .join('')}</ul></div>`
      : ''
  }
${
    set.bonuses?.length
      ? `<div class="subcard"><h3>Бонусы за комплект</h3><ul class="bonus-list">${set.bonuses
          .map((bonus) => `<li>${esc(bonus)}</li>`)
          .join('')}</ul></div>`
      : ''
  }
</div>
${
    rareBlocks.length
      ? `<h3 class="subsection-title">Редкие варианты</h3><div class="bonus-columns">${rareBlocks
          .map(
            (block) =>
              `<div class="subcard"><h3>${esc(block.label)}</h3>${
                block.bonuses.length
                  ? `<ul class="bonus-list">${block.bonuses
                      .map((bonus) => `<li>${esc(bonus)}</li>`)
                      .join('')}</ul>`
                  : '<p class="empty-note">Бонусы не указаны.</p>'
              }</div>`,
          )
          .join('')}</div>`
      : ''
  }
</section>
<section class="section">
<h2>Состав комплекта <span class="count">${esc(entry.pieces.length)} ${plural(
    entry.pieces.length,
    ['предмет', 'предмета', 'предметов'],
  )}</span></h2>
${piecesHtml}
</section>
${
    set.setEnchant?.length
      ? `<section class="section"><h2>Бонусы заточки</h2><div class="enchant-list">${set.setEnchant
          .map(
            (row) =>
              `<div class="enchant-row"><b>Заточка +${esc(row.mod)}</b><ul>${(row.bonuses ?? [])
                .map((bonus) => `<li>${esc(bonus)}</li>`)
                .join('')}</ul></div>`,
          )
          .join('')}</div></section>`
      : ''
  }
<section class="section">
<h2>Другие комплекты: ${esc(set.group)}, ${esc(entry.typeLabel)}</h2>
${
    related.length
      ? `<ul class="related-list">${related
          .map(
            (other) =>
              `<li><a href="../${other.slug}/">${esc(other.data.name)}<small>${esc(
                other.data.grade,
              )} грейд · ${esc(other.typeLabel)}</small></a></li>`,
          )
          .join('')}</ul>`
      : '<p class="empty-note">Других комплектов этой группы нет.</p>'
  }
<p class="source-line"><a href="../">Все комплекты Lu4: Gamma</a> · <a href="${esc(
    `https://masterwork.wiki/lu4-gamma`,
  )}" target="_blank" rel="noopener nofollow">Masterwork Wiki</a></p>
</section>
${renderCta(
    prefix,
    'Подберите экипировку пати',
    'Const Party Pilot помогает вести экипировку персонажей, саб-классы, расписание прайма и общую казну пати в Lineage 2 Lu4: Gamma.',
  )}
</article>
</main>`
  return renderLayout({
    title: entry.title,
    description: entry.description,
    canonical,
    prefix,
    active: null,
    updated: entry.updated,
    crumbs,
    jsonLd: pageGraph({ canonical, title: entry.title, description: entry.description, crumbs }),
    body,
  })
}

/* --------------------------------------------------------- генерация и sitemap */

/** Сколько адресов кладём в один файл sitemap: мелкие файлы надёжнее для поисковиков. */
export const SITEMAP_CHUNK_SIZE = 200

function chunk(list, size) {
  const out = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

function buildSitemap(urls, lastmod) {
  const rows = urls
    .map(
      (url) => `  <url>\n    <loc>${esc(url)}</loc>\n    <lastmod>${esc(lastmod)}</lastmod>\n  </url>`,
    )
    .join('\n')
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"' +
    ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"' +
    ' xsi:schemaLocation="http://www.sitemaps.org/schemas/sitemap/0.9' +
    ' http://www.sitemaps.org/schemas/sitemap/0.9/sitemap.xsd">\n' +
    `${rows}\n</urlset>\n`
  )
}

function buildSitemapIndex(files, lastmod) {
  const rows = files
    .map(
      (file) =>
        `  <sitemap>\n    <loc>${esc(`${SITE_URL}${file}`)}</loc>\n    <lastmod>${esc(lastmod)}</lastmod>\n  </sitemap>`,
    )
    .join('\n')
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"' +
    ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"' +
    ' xsi:schemaLocation="http://www.sitemaps.org/schemas/sitemap/0.9' +
    ' http://www.sitemaps.org/schemas/sitemap/0.9/siteindex.xsd">\n' +
    `${rows}\n</sitemapindex>\n`
  )
}

function cleanOldSitemaps(outDir) {
  for (const entry of readdirSync(outDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    if (entry.name === 'sitemap.xml' || /^sitemap-[a-z0-9-]+\.xml$/.test(entry.name)) {
      rmSync(join(outDir, entry.name), { force: true })
    }
  }
}

function cleanOldGeneratedPages(outDir) {
  for (const section of ['raids', 'monsters', 'sets']) {
    const sectionDir = join(outDir, section)
    if (!existsSync(sectionDir)) continue
    for (const entry of readdirSync(sectionDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'npc') continue
      if (existsSync(join(sectionDir, entry.name, 'index.html'))) {
        rmSync(join(sectionDir, entry.name), { recursive: true, force: true })
      }
    }
  }
}

function writePage(outDir, route, html) {
  const dir = join(outDir, ...route.split('/').filter(Boolean))
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'index.html'), html, 'utf8')
}

/**
 * Собирает справочник и sitemap.xml в outDir.
 * Возвращает количество страниц и список адресов для проверок.
 */
export function generateReferencePages({
  publicDir = DEFAULT_PUBLIC,
  outDir = DEFAULT_DIST,
  now = new Date(),
} = {}) {
  const raidsData = JSON.parse(readFileSync(join(publicDir, 'raids.json'), 'utf8'))
  const monstersIndex = JSON.parse(
    readFileSync(join(publicDir, 'monsters', 'index.json'), 'utf8'),
  )
  const market = JSON.parse(readFileSync(join(publicDir, 'market.json'), 'utf8'))

  const raidEntries = buildRaidEntries(raidsData, now)
  const monsterEntries = buildMonsterEntries(monstersIndex, publicDir, now)
  const setEntries = buildSetEntries(market, now)

  const raidsBySection = groupBy(raidEntries, (entry) => entry.data.section || 'Прочие боссы')
  const monstersByBucket = groupBy(monsterEntries, (entry) => monsterBucket(entry.data.level).key)
  const setsByGroupType = groupBy(
    setEntries,
    (entry) => `${entry.data.group}|${(entry.data.types || [])[0] || ''}`,
  )
  const context = { raidsBySection, monstersByBucket, setsByGroupType }

  mkdirSync(outDir, { recursive: true })
  cleanOldGeneratedPages(outDir)

  writePage(outDir, 'raids/', renderRaidsHub(raidEntries, now))
  for (const entry of raidEntries) writePage(outDir, entry.route, renderRaidPage(entry, context))

  writePage(outDir, 'monsters/', renderMonstersHub(monsterEntries, now))
  for (const entry of monsterEntries) {
    writePage(outDir, entry.route, renderMonsterPage(entry, context))
  }

  writePage(outDir, 'sets/', renderSetsHub(setEntries, now))
  for (const entry of setEntries) writePage(outDir, entry.route, renderSetPage(entry, context))

  const hubUrls = [
    SITE_URL,
    // Публичный Писькамер живёт по адресу /schlongoscope/ — отдельный вход Vite.
    `${SITE_URL}schlongoscope/`,
    `${SITE_URL}raids/`,
    `${SITE_URL}monsters/`,
    `${SITE_URL}sets/`,
  ]
  const raidUrls = raidEntries.map((entry) => entry.canonical)
  const monsterUrls = monsterEntries.map((entry) => entry.canonical)
  const setUrls = setEntries.map((entry) => entry.canonical)
  const urls = [...hubUrls, ...raidUrls, ...monsterUrls, ...setUrls]
  const lastmod = now.toISOString().slice(0, 10)
  const sitemaps = [
    { file: 'sitemap-main.xml', urls: hubUrls },
    { file: 'sitemap-raids.xml', urls: raidUrls },
    ...chunk(monsterUrls, SITEMAP_CHUNK_SIZE).map((part, index) => ({
      file: `sitemap-monsters-${index + 1}.xml`,
      urls: part,
    })),
    { file: 'sitemap-sets.xml', urls: setUrls },
  ].filter((part) => part.urls.length > 0)

  cleanOldSitemaps(outDir)
  for (const part of sitemaps) {
    writeFileSync(join(outDir, part.file), buildSitemap(part.urls, lastmod), 'utf8')
  }
  writeFileSync(
    join(outDir, 'sitemap.xml'),
    buildSitemapIndex(
      sitemaps.map((part) => part.file),
      lastmod,
    ),
    'utf8',
  )

  return {
    outDir,
    lastmod,
    urls,
    sitemaps,
    counts: {
      raids: raidEntries.length,
      monsters: monsterEntries.length,
      sets: setEntries.length,
      hubs: 3,
      pages: raidEntries.length + monsterEntries.length + setEntries.length + 3,
    },
  }
}

/* ------------------------------------------------------- рендер главной и HTML */

/**
 * Картинки лендинга из src/assets/landing.
 *
 * Список один для сборки и проверок: renderLandingMarkup подменяет импорты на
 * переданные адреса, prerenderLanding ищет собранные файлы в dist/assets, а
 * check-seo сверяет, что каждая картинка попала в готовую разметку.
 */
export const LANDING_IMAGES = [
  'party-pigs-summary.png',
  'party-pigs-chars-mobile.png',
  'party-pigs-schedule.png',
  'party-pigs-market-prices.png',
  'party-pigs-market-craft.png',
  'party-pigs-market-analytics.png',
  'party-pigs-market-deals.png',
  'party-pigs-farm.png',
  'party-pigs-raids.png',
  'party-pigs-media-mobile.png',
  'landing-boss-queen-ant.jpg',
  'landing-boss-core.jpg',
  'landing-boss-orfen.jpg',
]

/**
 * Рендерит лендинг в строку. В сборке картинки заменяются на реальные файлы
 * из dist/assets; в проверке можно передать свои адреса.
 */
export async function renderLandingMarkup({ assetUrls = {} } = {}) {
  const images = Object.fromEntries(
    LANDING_IMAGES.map((file) => [
      file,
      assetUrls[file] || 'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
    ]),
  )
  const result = await esbuild({
    stdin: {
      contents: `
        import { renderToStaticMarkup } from 'react-dom/server'
        import { Landing } from './src/components/Landing.tsx'
        export const html = renderToStaticMarkup(<Landing />)
      `,
      resolveDir: ROOT,
      sourcefile: 'seo-landing-entry.tsx',
      loader: 'tsx',
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    jsx: 'automatic',
    packages: 'external',
    logLevel: 'silent',
    alias: { '@': join(ROOT, 'src') },
    plugins: [
      {
        name: 'landing-built-images',
        setup(build) {
          build.onLoad(
            { filter: /[\\/]assets[\\/]landing[\\/][^\\/]+\.(png|jpg)$/ },
            (args) => ({
              contents: `export default ${JSON.stringify(images[basename(args.path)] || '')}`,
              loader: 'js',
            }),
          )
        },
      },
    ],
    define: {
      'import.meta.env.VITE_API_URL': JSON.stringify('https://api.example.test'),
      'import.meta.env.BASE_URL': JSON.stringify('/'),
      __PARTY_COUNT__: JSON.stringify(countPartyFiles(ROOT)),
    },
  })
  const tempDir = join(ROOT, 'node_modules')
  mkdirSync(tempDir, { recursive: true })
  const tempFile = join(tempDir, `.pp-seo-landing-${process.pid}-${Date.now()}.mjs`)
  writeFileSync(tempFile, result.outputFiles[0].text, 'utf8')
  try {
    const module = await import(pathToFileURL(tempFile).href)
    return module.html
  } finally {
    rmSync(tempFile, { force: true })
  }
}

function findBuiltAsset(outDir, file) {
  const assetsDir = join(outDir, 'assets')
  if (!existsSync(assetsDir)) {
    throw new Error(`Нет папки ${assetsDir}: сначала выполните vite build`)
  }
  const ext = extname(file)
  const stem = basename(file, ext)
  const files = readdirSync(assetsDir)
  const found =
    files.find((entry) => entry.startsWith(`${stem}-`) && entry.endsWith(ext)) ||
    files.find((entry) => entry === file)
  if (!found) throw new Error(`В ${assetsDir} не найден файл ${stem}-*${ext}`)
  return `./assets/${found}`
}

/**
 * Вставляет готовый лендинг в dist/index.html вместо пустого #root.
 */
export async function prerenderLanding({ outDir = DEFAULT_DIST } = {}) {
  const indexPath = join(outDir, 'index.html')
  if (!existsSync(indexPath)) {
    throw new Error(`Нет ${indexPath}: сначала выполните vite build`)
  }
  let html = readFileSync(indexPath, 'utf8')
  if (!/<div id="root">\s*<\/div>/.test(html)) {
    throw new Error('В dist/index.html не найден пустой <div id="root"></div>')
  }
  const assetUrls = Object.fromEntries(
    LANDING_IMAGES.map((file) => [file, findBuiltAsset(outDir, file)]),
  )
  const markup = await renderLandingMarkup({ assetUrls })
  html = html.replace(/<div id="root">\s*<\/div>/, () => `<div id="root">${markup}</div>`)
  writeFileSync(indexPath, html, 'utf8')
  return markup.length
}

/* ---------------------------------------------------------------------- CLI */

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  const outDir = DEFAULT_DIST
  if (!existsSync(join(outDir, 'index.html'))) {
    console.error('Нет dist/index.html: сначала выполните vite build.')
    process.exit(1)
  }
  const result = generateReferencePages({ outDir })
  const landingBytes = await prerenderLanding({ outDir })
  // Копия sitemap в public нужна, чтобы файлы в репозитории не отставали от данных.
  const keep = new Set(['sitemap.xml', ...result.sitemaps.map((part) => part.file)])
  for (const entry of readdirSync(DEFAULT_PUBLIC, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    if (entry.name === 'sitemap.xml' || /^sitemap-[a-z0-9-]+\.xml$/.test(entry.name)) {
      if (!keep.has(entry.name)) rmSync(join(DEFAULT_PUBLIC, entry.name), { force: true })
    }
  }
  for (const part of result.sitemaps) {
    writeFileSync(join(DEFAULT_PUBLIC, part.file), readFileSync(join(outDir, part.file)))
  }
  writeFileSync(
    join(DEFAULT_PUBLIC, 'sitemap.xml'),
    readFileSync(join(outDir, 'sitemap.xml')),
  )
  console.log(
    `SEO: ${result.counts.raids} боссов, ${result.counts.monsters} монстров, ${result.counts.sets} комплектов, ` +
      `${result.urls.length} адресов в ${result.sitemaps.length} файлах sitemap (индекс sitemap.xml), лендинг в index.html (${Math.round(
        landingBytes / 1024,
      )} КБ).`,
  )
}
