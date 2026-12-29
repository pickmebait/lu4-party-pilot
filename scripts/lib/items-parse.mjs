// Pure parsers for masterwork.wiki item cards.
//
// Item pages are not uniform: weapons, armor, jewelry, recipes, scrolls,
// materials and quest items have different sets of stat lines and tabs. The
// parser therefore keeps the raw ordered stats and only extracts well-known
// blocks (crystals, restrictions, enchant table, recipes, soul crystals).
// Everything else stays in `stats` so a new page shape does not lose data.

import * as cheerio from 'cheerio'

const decodeEntities = (value) =>
  String(value ?? '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')

export const clean = (value) =>
  decodeEntities(value).replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim()

export const cleanMultiline = (value) =>
  decodeEntities(value)
    .replace(/\u00a0/g, ' ')
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

export const toNumber = (value) => {
  const digits = String(value ?? '').replace(/[^0-9]/g, '')
  return digits ? Number(digits) : null
}

export const absolute = (url, base = 'https://masterwork.wiki') => {
  if (!url) return null
  try {
    return new URL(url, base).href
  } catch {
    return null
  }
}

const textWithBreaks = ($, el) => {
  const $clone = $(el).clone()
  $clone.find('br').replaceWith('\n')
  return cleanMultiline($clone.text())
}

export function parseItemLink($, el) {
  const $a = $(el)
  if (!$a.length) return null
  const href = $a.attr('href') || ''
  const id = Number((href.match(/\/item\/(\d+)/) || [])[1]) || null
  // Сайт использует класс item-name и для ссылок на NPC/умения. В базу
  // предметов попадают только ссылки с id предмета.
  if (!id) return null
  const $content = $a.find('.item-name__content').first().clone()
  const rawGrade = clean($content.find('.item-grade').first().text())
  const grade = /^(?:none|null|-)$/i.test(rawGrade) ? '' : rawGrade
  const additional = clean($content.find('.item-name__additional').first().text())
  // В блоке результата рецепта у редкого варианта рядом с именем стоит
  // пометка «Редкий» (класс item-class). В название она не входит.
  $content.find('.item-grade, .item-name__additional, .item-class, .dropdown').remove()
  const name =
    clean($content.find('.item-name__class-1').first().text()) ||
    clean($content.text()) ||
    clean($a.attr('title'))
  if (!name) return null
  const icon = absolute($a.find('.item-icon img').not('.item-icon__panel').first().attr('src'))
  const panelIcon = absolute($a.find('.item-icon__panel').first().attr('src'))
  return {
    id,
    name,
    grade: grade || null,
    additional: additional || null,
    icon,
    panelIcon,
    url: absolute(href),
  }
}

export function parseSkillLink($, el) {
  const $a = $(el)
  if (!$a.length) return null
  const href = $a.attr('href') || ''
  const id = Number((href.match(/\/skill\/(\d+)/) || [])[1]) || null
  const $content = $a.find('.item-name__content').first().clone()
  const levelText = clean($content.find('.item-name__additional').first().text())
  $content.find('.item-name__additional, .item-grade, .dropdown').remove()
  const name =
    clean($content.find('.item-name__class-1').first().text()) ||
    clean($content.text()) ||
    clean($a.attr('title'))
  if (!name) return null
  return {
    id,
    name,
    level: levelText || (href.match(/\/(\d+)$/) || [])[1] || null,
    icon: absolute($a.find('.item-icon img').not('.item-icon__panel').first().attr('src')),
    url: absolute(href),
  }
}

export function parseStatTable($, table) {
  const $table = $(table).first()
  if (!$table.length) return null
  const headers = []
  $table
    .find('thead tr')
    .first()
    .find('th, td')
    .each((_, cell) => headers.push(clean($(cell).text())))
  if (!headers.length) {
    $table
      .find('tr')
      .first()
      .find('th, td')
      .each((_, cell) => headers.push(clean($(cell).text())))
  }
  const rows = []
  $table.find('tbody tr').each((_, tr) => {
    const cells = []
    $(tr)
      .find('td, th')
      .each((__, cell) => cells.push(clean($(cell).text())))
    if (cells.length) rows.push(cells)
  })
  if (!rows.length) {
    $table.find('tr').each((index, tr) => {
      if (index === 0 && headers.length) return
      const cells = []
      $(tr)
        .find('td, th')
        .each((__, cell) => cells.push(clean($(cell).text())))
      if (cells.length) rows.push(cells)
    })
  }
  return headers.length || rows.length ? { headers, rows } : null
}

export function parseRestrictions($, root) {
  const restrictions = []
  $(root)
    .find('.item_restriction')
    .each((_, el) => {
      const $el = $(el)
      const name = clean($el.text())
      if (!name) return
      const src = $el.find('img').first().attr('src') || ''
      restrictions.push({
        name,
        allowed: src.includes('check-yes') ? true : src.includes('check-no') ? false : null,
      })
    })
  return restrictions
}

function parseStatLine($, el) {
  const $el = $(el)
  const name = clean($el.find('.stat_name').first().text())
  if (!name) return null

  const $direct = $el.children('span').first()
  const directValue = $direct.length ? clean($direct.text()) : ''
  const $statValue = $el.find('.stat_value').first()
  const statValue = $statValue.length ? clean($statValue.text()) : ''
  const $toggle = $el.find('.dropdown-toggle').first()
  const toggleValue = $toggle.length ? clean($toggle.text()) : ''
  const $describe = $el.find('.stat_describe').first()
  const describeValue = $describe.length ? textWithBreaks($, $describe) : ''
  let value = directValue || statValue || toggleValue || describeValue

  const $table = $el.find('table').first()
  const links = []
  const topLinks = []
  $el.find('a.item-name').each((_, link) => {
    const item = parseItemLink($, link)
    if (!item) return
    links.push(item)
    if (!$(link).closest('.dropdown-menu').length) topLinks.push(item)
  })
  const restrictions = parseRestrictions($, $el)

  // У специальных строк ценность — это не весь вложенный текст: рецепты,
  // камни души и ограничения уже разложены в отдельные поля. В stats
  // оставляем короткое читаемое значение, чтобы JSON не пух от разметки.
  if (/^Ограничения$/i.test(name) && restrictions.length) value = ''
  if (/^Рецепты$/i.test(name) && topLinks.length) value = topLinks.map((item) => item.name).join('; ')
  if (/Кристалл.*Души/i.test(name) && topLinks.length) {
    value = topLinks
      .map((item) => (item.additional ? `${item.name} (${item.additional})` : item.name))
      .join('; ')
  }
  if (/Предметные умения/i.test(name)) {
    const names = []
    $el.find('a[href*="/skill/"]').each((_, link) => {
      const skill = parseSkillLink($, link)
      if (skill) names.push(skill.name)
    })
    if (names.length) value = names.join('; ')
  }

  return {
    name,
    value,
    table: $table.length ? parseStatTable($, $table) : null,
    links,
    topLinks,
    restrictions,
  }
}

function parseSoulCrystals($, el) {
  const crystals = []
  const seen = new Set()
  $(el)
    .find('a.item-name')
    .each((_, link) => {
      const $link = $(link)
      if ($link.closest('.dropdown-menu').length) return
      const item = parseItemLink($, link)
      if (!item) return
      const key = `${item.id}:${item.additional || ''}`
      if (seen.has(key)) return
      seen.add(key)

      const $menu = $link.closest('.dropdown').find('.dropdown-menu').first()
      const requirements = []
      $menu.find('a.item-name').each((__, requirement) => {
        const required = parseItemLink($, requirement)
        if (!required) return
        const $small = $(requirement).next('small')
        const amountText = $small.length ? clean($small.text()) : ''
        requirements.push({
          ...required,
          amount: amountText ? toNumber(amountText) : null,
        })
      })
      crystals.push({ ...item, requirements })
    })
  return crystals.length ? crystals : null
}

function parseSkills($, el) {
  const skills = []
  const seen = new Set()
  $(el)
    .find('a[href*="/skill/"]')
    .each((_, link) => {
      const skill = parseSkillLink($, link)
      if (!skill) return
      const key = skill.id ?? skill.name
      if (seen.has(key)) return
      seen.add(key)
      skills.push(skill)
    })
  return skills.length ? skills : null
}

function parseContainerRows($, pane) {
  const rows = []
  const $pane = $(pane)
  if (!$pane.length) return rows
  const $table = $pane.find('.flex-table').first()
  if (!$table.length) return rows
  $table.children('.flex-row').each((_, row) => {
    const $row = $(row)
    if ($row.hasClass('header-row')) return
    const $cells = $row.children('.flex-cell')
    const $link = $cells.eq(0).find('a.item-name').first()
    const item = $link.length ? parseItemLink($, $link) : null
    const count = clean($cells.eq(1).text())
    const type = clean($cells.eq(2).text())
    if (!item && !count && !type) return
    rows.push({
      item,
      count: count || null,
      type: type || null,
    })
  })
  return rows
}

function parseEnchant($) {
  const $pane = $('#enchant')
  if (!$pane.length) return null
  const $table = $pane.find('.flex-table').first()
  if (!$table.length) return null
  const headers = []
  $table
    .children('.header-row')
    .first()
    .find('.flex-cell')
    .each((_, cell) => headers.push(clean($(cell).text())))
  const rows = []
  $table.children('.flex-row').each((_, row) => {
    const $row = $(row)
    if ($row.hasClass('header-row')) return
    const cells = []
    $row.find('.flex-cell').each((__, cell) => cells.push(clean($(cell).text())))
    if (cells.length) rows.push(cells)
  })
  return headers.length || rows.length ? { headers, rows } : null
}

/** Шанс получить редкую вещь при успешном крафте (строка из описания рецепта). */
function parseRareChance(description) {
  const lines = String(description || '').split('\n')
  const line = lines.find((row) =>
    /Chance of obtaining a Rare item|Rare item on success|редк[а-яё]*\s+(?:предмет|вещ)/i.test(row),
  )
  if (!line) return null
  const match = line.match(/([\d.,]+)\s*%/)
  if (!match) return null
  const value = Number(match[1].replace(',', '.'))
  return Number.isFinite(value) ? value : null
}

function parseRecipe($, part, description = '') {
  const $part = $(part)
  const $required = $part.find('.recipe_content > div').first()
  const ingredients = []
  const seen = new Set()
  $required.find('a.item-name').each((_, link) => {
    const $link = $(link)
    const $accordion = $link.closest('.accordion')
    // Внутри рецепта бывают раскрытые подрецепты. Берём только верхний
    // уровень, иначе один и тот же ингредиент попадёт в список несколько раз.
    if ($accordion.length && $accordion.parents('.accordion').length) return
    const item = parseItemLink($, link)
    if (!item) return
    const key = item.id ?? item.name
    if (seen.has(key)) return
    seen.add(key)
    const amountText = $accordion.find('.material-amount').first().text()
    ingredients.push({
      ...item,
      amount: amountText ? toNumber(amountText) : null,
    })
  })

  const $result = $part.find('.recipe_result').first()
  const $resultLinks = $result.find('a.item-name')
  const resultLink = $result.length ? parseItemLink($, $resultLinks.first()) : null
  // Результат крафта показывает количество в скобках: «Wooden Arrow NG (500 шт.)».
  // Без него рецепт отвечает «что», но не «сколько», поэтому сохраняем число
  // рядом с предметом результата.
  const resultAmount = resultLink
    ? toNumber(clean($resultLinks.first().text()).match(/\(([^)]*?шт[^)]*)\)/i)?.[1])
    : null
  const result = resultLink ? { ...resultLink, amount: resultAmount } : null

  // У B/A-рецептов на вики рядом с обычным результатом показан редкий вариант:
  // «Keshanberk B или Keshanberk - Destruction B Редкий». Берём отдельную
  // ссылку, чтобы её можно было показать в карточке рецепта.
  let rareResult = null
  $resultLinks.each((index, link) => {
    if (rareResult) return
    const $link = $(link)
    const rareClass = clean($link.find('.item-class').text())
    const markedRare =
      /редк|rare/i.test(rareClass) || $link.find('.item-name__class-2').length > 0
    if (!markedRare) return
    const item = parseItemLink($, link)
    if (!item || (result && item.id === result.id)) return
    if (index === 0 && $resultLinks.length < 2) return
    rareResult = { ...item, amount: null }
  })

  const rareChance = parseRareChance(description)
  const text = cleanMultiline($result.text())
  const level = text.match(/(?:Уровень|Level)\s*(\d+)/i)?.[1]
  const mp = text.match(/(?:Расход\s*MP|MP)\s*([\d\s]+)/i)?.[1]
  const success = text.match(/(?:Шанс успеха|Success rate)\s*([\d.,]+)\s*%/i)?.[1]

  return {
    level: level ? Number(level) : null,
    mp: mp ? toNumber(mp) : null,
    successRate: success ? Number(success.replace(',', '.')) : null,
    ingredients,
    result,
    ...(rareChance != null ? { rareChance } : {}),
    ...(rareResult ? { rareResult } : {}),
  }
}

function categoryOf(name, typeText, description) {
  const parts = (typeText || '')
    .split('/')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)
  const type = parts[0] || ''
  // Щит на вики лежит внутри «Доспехов», но в каталоге персонажей это
  // отдельная категория, поэтому проверяем её до брони.
  if (parts.some((part) => part === 'щит' || part.startsWith('щит '))) return 'shield'
  if (type.startsWith('оружие')) return 'weapon'
  if (type.startsWith('доспехи')) return 'armor'
  if (type.startsWith('аксессуар')) return 'jewelry'
  if (type.startsWith('деньги')) return 'money'
  if (type.startsWith('материал')) return 'material'
  if (type.startsWith('свиток')) return 'scroll'
  if (type.startsWith('рецепт')) return 'recipe'
  if (/^recipe\b/i.test(name)) return 'recipe'
  if (/^(?:blessed\s+)?scroll\b/i.test(name)) return 'scroll'
  if (/^spellbook\b/i.test(name)) return 'spellbook'
  if (/^(?:greater\s+)?(?:blessed\s+)?(?:soul\s*shot|spirit\s*shot)\b/i.test(name)) {
    return 'consumable'
  }
  if (/potion|elixir|herb/i.test(name)) return 'consumable'
  if (/^(chest|box|sack|package|capsule|case)\b/i.test(name)) return 'container'
  if (/^(key|quest|q\.)\b/i.test(name)) return 'quest'
  if (/arrow|bolt/i.test(name)) return 'ammo'
  if (/material used|craf(?:t|ts)ing material|used by craftsmen/i.test(description || '')) {
    return 'material'
  }
  return 'other'
}

export function parseItemHtml(html, entry = {}) {
  if (!html || html.includes('Preparing Answers') || !html.includes('item_title')) {
    throw new Error('not an item card')
  }

  const $ = cheerio.load(html)
  const $title = $('.item_title').first()
  if (!$title.length) throw new Error('item title not found')

  const $content = $title.find('.item-name__content').first().clone()
  const rawGrade = clean($content.find('.item-grade').first().text())
  const grade = /^(?:none|null|-)$/i.test(rawGrade) ? '' : rawGrade
  $content.find('.item-grade, .dropdown').remove()
  const name = clean($content.text()) || clean(entry.name)
  const rawTypeText = clean($title.find('.item-name__type').first().text())
  // На части страниц вики в середине типа стоит литерал None — это дырка в
  // их данных, а не настоящий тип. Убираем только такие заглушки.
  const typePath = rawTypeText
    ? rawTypeText
        .split(/\s*\/\s*/)
        .map(clean)
        .filter((part) => part && !/^(?:none|null|-)$/i.test(part))
    : []
  const typeText = typePath.join(' / ')

  const icon = absolute($('.item-icon img').not('.item-icon__panel').first().attr('src'))
  const panelIcon = absolute($('.item-icon__panel').first().attr('src'))

  const $head = $('.item_part').first().children('.item_head').first()
  const descriptions = []
  $head.nextAll('.stat_line').each((_, el) => {
    const text = textWithBreaks($, el)
    if (text) descriptions.push(text)
  })

  const stats = []
  let crystals = null
  let recipes = null
  let soulCrystals = null
  let skills = null
  let restrictions = null

  $('#result-stats .stat_line').each((_, el) => {
    const stat = parseStatLine($, el)
    if (!stat) return
    stats.push({ name: stat.name, value: stat.value })
    if (/^Кол-во кристаллов$/i.test(stat.name) && stat.table) crystals = stat.table
    if (/^Рецепт/i.test(stat.name)) recipes = stat.topLinks
    if (/Кристалл.*Души/i.test(stat.name)) soulCrystals = parseSoulCrystals($, el)
    if (/Предметные умения/i.test(stat.name)) skills = parseSkills($, el)
    if (/^Ограничения$/i.test(stat.name)) restrictions = stat.restrictions
  })

  const description = descriptions.join('\n\n')
  let recipe = null
  const additional = []
  $('.item_part_additional').each((_, part) => {
    const heading = clean($(part).find('.item_head').first().text())
    if (/Рецепт|Recipe/i.test(heading)) {
      recipe = parseRecipe($, part, description)
      return
    }
    const items = []
    $(part)
      .find('a.item-name')
      .each((__, link) => {
        const item = parseItemLink($, link)
        if (item) items.push(item)
      })
    if (items.length) additional.push({ heading, items })
  })

  const nameEn = stats.find((stat) => /^In English$/i.test(stat.name))?.value || null
  const url = clean(entry.url) || null
  const slug = url ? (url.match(/\/item\/\d+-([^/?#]+)/) || [])[1] || null : null
  const containedIn = parseContainerRows($, $('#contained'))
  const contains = parseContainerRows($, $('#capsule'))
  let category = categoryOf(name, typeText, description)
  // Явный список содержимого — самый надёжный признак контейнера, даже если
  // в названии нет слова chest/box.
  if (category === 'other' && contains.length) category = 'container'

  return {
    id: Number(entry.id) || null,
    name,
    nameEn,
    slug,
    grade: grade || clean(entry.grade) || null,
    typeText,
    typePath,
    category,
    icon: icon || clean(entry.icon) || null,
    panelIcon: panelIcon || clean(entry.panelIcon) || null,
    url,
    description,
    stats,
    crystals,
    restrictions: restrictions || [],
    enchant: parseEnchant($),
    recipes: recipes || null,
    soulCrystals,
    skills,
    recipe,
    containedIn,
    contains,
    additional,
  }
}
