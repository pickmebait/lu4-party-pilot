// Pure parsers for the monster reference. Kept separate from the scraper so
// the same code can rebuild records from cached HTML without touching the
// network (see scripts/reparse-monsters.mjs).

import * as cheerio from 'cheerio'

export const clean = (value) =>
  (value || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim()

export const cleanMultiline = (value) =>
  (value || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

export const toNumber = (value) => {
  const digits = String(value || '').replace(/[^0-9]/g, '')
  return digits ? Number(digits) : null
}

export const toFloat = (value) => {
  const normalized = String(value || '').replace(/\u00a0/g, '').replace(/\s/g, '').replace(',', '.')
  const match = normalized.match(/-?\d+(?:\.\d+)?/)
  return match ? Number(match[0]) : null
}

export const splitPair = (value) => {
  const [left, right] = String(value || '').split('/')
  return { left: toNumber(left), right: toNumber(right) }
}

export const absolute = (url, base = 'https://masterwork.wiki') =>
  url ? new URL(url, base).href : null

export function parseCount(value) {
  const text = clean(value)
  const numbers = text.match(/\d[\d\s]*/g) || []
  const from = numbers[0] ? toNumber(numbers[0]) : null
  const to = numbers[1] ? toNumber(numbers[1]) : from
  return { text, from, to }
}

export function parsePercent(value) {
  const number = toFloat(String(value || '').replace('%', ''))
  return number === null ? null : Number(number.toFixed(4))
}

const RESPAWN_UNIT_TOKEN =
  '(сек[а-яё]*\\.?|с\\.|мин[а-яё]*\\.?|час[а-яё]*|ч\\.|сут[а-яё]*|дн[а-яё]*|день)'

function respawnUnitMultiplier(unit) {
  const value = String(unit || '').toLowerCase()
  if (/^сек/.test(value) || /^с\.?$/.test(value)) return { kind: 'sec', seconds: 1 }
  if (/^мин/.test(value)) return { kind: 'min', seconds: 60 }
  if (/^час/.test(value) || /^ч\.?$/.test(value)) return { kind: 'hour', seconds: 3600 }
  if (/^сут/.test(value) || /^дн/.test(value) || /^день$/.test(value)) return { kind: 'day', seconds: 86400 }
  return null
}

/**
 * Сумма всех пар «число + единица» в куске текста: «1 час, 50 минут» = 6600 с.
 * Если единицы нет («± 10»), берётся единица основной части.
 */
function parseRespawnSpan(span, fallbackUnit = null) {
  const text = clean(span)
  if (!text) return null
  const token = new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*${RESPAWN_UNIT_TOKEN}`, 'gi')
  let total = 0
  let count = 0
  let firstUnit = null
  let lastUnit = null
  let match
  while ((match = token.exec(text))) {
    const amount = Number(match[1].replace(',', '.'))
    const unit = respawnUnitMultiplier(match[2])
    if (!Number.isFinite(amount) || !unit) continue
    total += amount * unit.seconds
    if (!firstUnit) firstUnit = unit
    lastUnit = unit
    count += 1
  }
  if (!count && fallbackUnit) {
    const bare = text.match(/(\d+(?:[.,]\d+)?)/)
    if (bare) {
      const amount = Number(bare[1].replace(',', '.'))
      if (Number.isFinite(amount)) {
        total = amount * fallbackUnit.seconds
        firstUnit = fallbackUnit
        lastUnit = fallbackUnit
        count = 1
      }
    }
  }
  if (!count) return null
  return { seconds: total, firstUnit, lastUnit, count }
}

export function parseRespawn(raw) {
  const text = clean(raw)
  if (!text) return { type: 'unknown', text: '', seconds: null, varianceSeconds: null }
  // «Нет» — это не неизвестное значение, а явное отсутствие респауна:
  // так вики помечает призванных и квестовых NPC.
  if (/^нет$/i.test(text)) return { type: 'none', text, seconds: null, varianceSeconds: null }
  if (/фиксир/i.test(text)) return { type: 'fixed', text, seconds: null, varianceSeconds: null }
  // Вики пишет составные интервалы: «1 минута, 15 секунд»,
  // «16 минут, 40 секунд ± 1 минута, 40 секунд». Суммируем все пары,
  // иначе из первой «1 минуты» получалось 60 с вместо 75.
  const [basePart, ...varianceParts] = text.split('±')
  const base = parseRespawnSpan(basePart)
  if (!base) return { type: 'unknown', text, seconds: null, varianceSeconds: null }
  const variancePart = varianceParts.join('±')
  const variance = varianceParts.length
    ? parseRespawnSpan(variancePart, base.lastUnit ?? base.firstUnit)
    : null
  return {
    type: 'interval',
    text,
    seconds: Math.round(base.seconds),
    varianceSeconds: variance ? Math.round(variance.seconds) : null,
  }
}

export function parseItemRow($, row) {
  const $row = $(row)
  const $cells = $row.children('.flex-cell')
  const $itemCell = $cells.eq(0)
  const $link = $itemCell.find('a.item-name').first()
  if (!$link.length) return null

  const href = $link.attr('href') || ''
  const id = Number((href.match(/\/item\/(\d+)/) || [])[1]) || null
  const $content = $link.find('.item-name__content').first().clone()
  const grade = clean($content.find('.item-grade').first().text())
  const additional = clean($content.find('.item-name__additional').first().text())
  $content.find('.item-grade, .item-name__additional').remove()
  const name =
    clean($content.find('.item-name__class-1').first().text()) ||
    clean($content.text()) ||
    clean($link.attr('title'))

  const countText = clean($cells.eq(1).text())
  const chanceText = clean($cells.eq(2).text())

  return {
    id,
    name,
    grade: grade || null,
    additional: additional || null,
    icon: absolute($link.find('.item-icon img').first().attr('src')),
    panelIcon: absolute($link.find('.item-icon__panel').first().attr('src')),
    url: absolute(href),
    count: parseCount(countText),
    chance: parsePercent(chanceText),
    chanceText,
  }
}

export function parseDropTable($, pane) {
  const groups = []
  let current = null
  pane
    .find('.flex-table')
    .first()
    .children()
    .each((_, el) => {
      const $el = $(el)
      if ($el.hasClass('header-row')) return
      if ($el.hasClass('drop_group_divider')) {
        const text = clean($el.text())
        const match = text.match(/Шанс группы:\s*([\d.,]+)%\s*\(#(\d+)\)/i)
        current = {
          id: match ? Number(match[2]) : null,
          chance: match ? parsePercent(match[1]) : null,
          text,
          items: [],
        }
        groups.push(current)
        return
      }
      if (!$el.hasClass('flex-row')) return
      if (!current) {
        current = { id: null, chance: null, text: '', items: [] }
        groups.push(current)
      }
      const item = parseItemRow($, $el)
      if (item) current.items.push(item)
    })
  return groups
}

export function parseSkills($, root) {
  const skills = []
  root.find('a.item-name').each((_, el) => {
    const $a = $(el)
    if (!$a.closest('.npc_skill_list').length) return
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
  return skills
}

export function parseActiveSkills($) {
  const skills = []
  $('#active-skills tbody tr').each((_, el) => {
    const $row = $(el)
    const $a = $row.find('a.item-name').first()
    if (!$a.length) return
    const $content = $a.find('.item-name__content').first().clone()
    const levelText = clean($content.find('.item-name__additional').first().text())
    $content.find('.item-name__additional').remove()
    const name = clean($content.text())
    if (!name) return
    skills.push({
      name,
      level: levelText,
      description: cleanMultiline($row.find('.itemdesc-post__description').first().text()),
      icon: absolute($a.find('img').first().attr('src')),
      url: absolute($a.attr('href')),
    })
  })
  return skills
}

export function parseNpcHtml(html, entry) {
  const $ = cheerio.load(html)

  const $titleContent = $('.item_title .item-name__content').first().clone()
  $titleContent.find('.item-name__additional, .dropdown').remove()
  const name = clean($titleContent.text()) || entry.name

  const typeText = clean($('.item-name__type').first().text())
  const levelMatch = typeText.match(/Lv\.\s*(\d+)/i)
  const level = levelMatch ? Number(levelMatch[1]) : entry.level ?? null
  const race = clean(typeText.replace(/,?\s*Lv\.\s*\d+/i, ''))

  const statsRaw = []
  $('.stat_line').each((_, el) => {
    const label = clean($(el).find('.stat_name').first().text())
    if (!label) return
    const $value = $(el).children('span').first()
    const value = clean($value.length ? $value.text() : $(el).find('.stat_describe').first().text())
    statsRaw.push({ name: label, value })
  })
  const line = (label) => statsRaw.find((item) => item.name === label)?.value || ''
  const lineNode = (label) => {
    let found = null
    $('.stat_line').each((_, el) => {
      if (clean($(el).find('.stat_name').first().text()) === label) {
        found = $(el)
        return false
      }
      return undefined
    })
    return found
  }

  const englishNode = lineNode('In English')?.find('span').first().clone()
  if (englishNode) englishNode.find('.item-name__additional').remove()
  const englishName = clean(englishNode?.text() || '') || line('In English')

  const respawn = parseRespawn(line('Время возрождения'))
  const hpMp = splitPair(line('HP / MP'))
  const atk = splitPair(line('Физ. Атк. / Маг. Атк.'))
  const def = splitPair(line('Физ. Защ. / Маг. Защ.'))
  const accuracy = splitPair(line('Точность / Уклонение'))
  const exp = splitPair(line('Exp / SP'))

  const skills = parseSkills($, $('#other'))
  const activeSkills = parseActiveSkills($)

  const drops = parseDropTable($, $('#drop'))
  const spoil = parseDropTable($, $('#spoil'))

  // У большинства монстров «Локация» — это только кнопка карты, а не зона.
  const rawLocation = line('Локация')
  const location = /^Спавны на карте/i.test(rawLocation) ? '' : rawLocation

  return {
    name,
    nameEn: englishName,
    race,
    level,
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
    statsRaw,
    location,
    respawn,
    skills,
    activeSkills,
    drops,
    spoil,
  }
}

export function parseSpawnHtml(html) {
  const $ = cheerio.load(html)
  const img = $('.map-bg').first()
  const style = img.attr('style') || ''
  const width = Number((style.match(/width:\s*([\d.]+)px/) || [])[1]) || 3004
  const height = Number((style.match(/height:\s*([\d.]+)px/) || [])[1]) || width
  const points = []
  $('.spawn-point').each((_, el) => {
    const pointStyle = $(el).attr('style') || ''
    const top = Number((pointStyle.match(/top:\s*([\d.]+)px/) || [])[1])
    const left = Number((pointStyle.match(/left:\s*([\d.]+)px/) || [])[1])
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

export function parseEntryHref(href) {
  const match = String(href || '').match(/\/(?:lu4-gamma|gamma)\/npc\/(\d+)-([^/?#]+)/)
  if (!match) return null
  return { id: Number(match[1]), slug: match[2] }
}

export function parseListPage(html) {
  const $ = cheerio.load(html)
  const entries = []
  $('.find_items a.item-name').each((_, el) => {
    const $a = $(el)
    const ids = parseEntryHref($a.attr('href'))
    if (!ids) return
    const $content = $a.find('.item-name__content').first().clone()
    const levelText = clean($content.find('.item-name__additional').first().text())
    $content.find('.item-name__additional').remove()
    const levelMatch = levelText.match(/(\d+)/)
    entries.push({
      npcId: ids.id,
      slug: ids.slug,
      name: clean($content.text()),
      level: levelMatch ? Number(levelMatch[1]) : null,
      href: absolute($a.attr('href')),
      spawnUrl: `https://masterwork.wiki/gamma/npc/spawn/${ids.id}-${ids.slug}`,
      icon: absolute($a.find('img').first().attr('src')),
    })
  })
  return entries
}

export function resultTotal(html) {
  const $ = cheerio.load(html)
  const text = clean($('body').text())
  const match = text.match(/NPC\s+(\d[\d\s]*)/)
  return match ? toNumber(match[1]) : null
}
