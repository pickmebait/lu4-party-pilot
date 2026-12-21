/**
 * Подписи рынка без зависимостей от React и стора.
 *
 * Модуль чистый: его используют и интерфейс, и скрипты проверок. Поэтому здесь
 * нет ни `market.ts`, ни `@/types` — только работа со строкой названия.
 */

/** Красивое имя по строке: «Recipe: Dragon Slayer(60%)» → с пробелом. */
export function prettyName(name: string | null | undefined): string {
  return String(name || '').replace(/^(Recipe:\s*.+?)(\(\d+%\))$/i, '$1 $2')
}

/**
 * Тип умения для карточки рынка: «Эпическая книга», «Книга умения» и т.д.
 * У скиллбуков из группы «Эпические» свой тип, чтобы не называть их просто
 * книгами наравне с обычными свитками умений.
 */
export function skillKindLabel(item: {
  top?: string | null
  group?: string | null
  kind?: string | null
}): string {
  if (item.group === 'Эпические') return 'Эпическая книга'
  if (item.group === 'Книги') return 'Книга умения'
  if (item.group === 'Амулеты') return 'Амулет'
  if (item.group === 'Чертежи') return 'Чертёж'
  if (item.group === 'Баф слот') return 'Баф слот'
  if (item.kind === 'spellbook') return 'Книга умения'
  if (item.kind === 'amulet') return 'Амулет'
  if (item.kind === 'blueprint') return 'Чертёж'
  return item.group || 'Умение'
}

/**
 * Название предмета рынка для человека.
 *
 * Парное оружие в источнике пишется звёздочкой: «Keshanberk*Keshanberk» или
 * «Yaksa Mace*Yaksa Mace - Earth». Одинаковые половины сворачиваем в
 * «(парное)», разные — в « + ». Суффикс заточки (+4) сохраняем.
 */
export function displayName(item: { name?: string | null }): string {
  let raw = String(item?.name || '')
  let suffix = ''
  const plus4 = raw.match(/\s\+\d+$/)
  if (plus4) {
    suffix = plus4[0]
    raw = raw.slice(0, -suffix.length)
  }
  const parts = raw.split('*')
  let name: string
  if (parts.length < 2) {
    name = raw
  } else if (parts[0] === parts[1]) {
    name = `${parts[0]} (парное)`
  } else if (parts[1].startsWith(`${parts[0]} `)) {
    // Редкий вариант парного оружия: «Yaksa Mace*Yaksa Mace - Earth».
    name = `${parts[0]} (парное)${parts[1].slice(parts[0].length)}`
  } else {
    name = parts.join(' + ')
  }
  return `${prettyName(name)}${suffix}`
}
