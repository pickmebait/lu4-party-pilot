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

export function parseRespawn(raw) {
  const text = clean(raw)
  if (!text) return { type: 'unknown', text: '', seconds: null, varianceSeconds: null }
  // «Нет» — это не неизвестное значение, а явное отсутствие респауна:
  // так вики помечает призванных и квестовых NPC.
  if (/^нет$/i.test(text)) return { type: 'none', text, seconds: null, varianceSeconds: null }
  if (/фиксир/i.test(text)) return { type: 'fixed', text, seconds: null, varianceSeconds: null }
  const unitPattern = 'секунд|сек|час|ч\\.|мин|дн|сут|с\\.'
  const match = text.match(new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*(${unitPattern})`, 'i'))
  if (!match) return { type: 'unknown', text, seconds: null, varianceSeconds: null }
  const amount = Number(match[1].replace(',', '.'))
  const unit = match[2].toLowerCase()
  const seconds = /сек|^с\./.test(unit)
    ? amount
    : /мин/.test(unit)
      ? amount * 60
      : /час|ч\./.test(unit)
        ? amount * 3600
        : amount * 86400
  const varianceMatch = text.match(
    new RegExp(`±\\s*(\\d+(?:[.,]\\d+)?)\\s*(${unitPattern})?`, 'i'),
  )
  let varianceSeconds = null
  if (varianceMatch) {
    const value = Number(varianceMatch[1].replace(',', '.'))
    const varianceUnit = (varianceMatch[2] || unit).toLowerCase()
    const multiplier = /сек|^с\./.test(varianceUnit)
      ? 1
      : /мин/.test(varianceUnit)
        ? 60
        : /час|ч\./.test(varianceUnit)
          ? 3600
          : 86400
    varianceSeconds = value * multiplier
  }
  return {
    type: 'interval',
    text,
    seconds: Math.round(seconds),
    varianceSeconds: varianceSeconds === null ? null : Math.round(varianceSeconds),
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
  const match = String(href || '').match(/\/lu4-gamma\/npc\/(\d+)-([^/?#]+)/)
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
      spawnUrl: `https://masterwork.wiki/lu4-gamma/npc/spawn/${ids.id}-${ids.slug}`,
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
