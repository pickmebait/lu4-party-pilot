/**
 * Проверка локальных ресурсов раздела «Рейды».
 *
 * Справочник должен быть статическим: ни отметок убийств, ни аккаунтов в нём
 * нет — они лежат в базе пати. Все картинки — только из public/, без hotlink
 * на masterwork.wiki.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DATA = join(ROOT, 'public/raids.json')
const LIST = join(ROOT, 'data/masterwork/raids/raw/list.json')
const PUBLIC = join(ROOT, 'public')

let пройдено = 0
const ошибки = []

const правда = (подпись, условие) => {
  пройдено++
  if (!условие) ошибки.push(подпись)
}

if (!existsSync(DATA)) {
  console.error('Нет public/raids.json. Запустите npm run raids:build.')
  process.exit(1)
}

const data = JSON.parse(readFileSync(DATA, 'utf8'))
const bosses = Array.isArray(data.bosses) ? data.bosses : []
const expectedBosses = existsSync(LIST) ? JSON.parse(readFileSync(LIST, 'utf8')).length : bosses.length

правда(`справочник содержит ${expectedBosses} боссов`, bosses.length === expectedBosses)
правда('в справочнике нет отметок убийств', !('kills' in data) && !('raids' in data))
правда('в справочнике нет аккаунтов', !('accounts' in data))

const assets = new Set()
const add = (value) => {
  if (typeof value === 'string' && value) assets.add(value)
}

for (const boss of bosses) {
  правда(`у босса ${boss.id} нет отметок`, !('kills' in boss) && !('accounts' in boss))
  правда(`у босса ${boss.id} нет пароля`, !('password' in boss) && !('login' in boss))
  add(boss.icon)
  add(boss.image)
  add(boss.map?.image)
  for (const skill of boss.skills ?? []) {
    правда(`у умения ${skill.name} есть картинка`, typeof skill.icon === 'string' && !!skill.icon)
    add(skill.icon)
  }
  for (const group of boss.drops?.groups ?? []) {
    for (const item of group.items ?? []) {
      правда(`у предмета ${item.name} есть картинка`, typeof item.icon === 'string' && !!item.icon)
      add(item.icon)
    }
  }
}

for (const path of assets) {
  правда(`картинка ${path} лежит локально`, !/^(?:[a-z]+:)?\/\//i.test(path))
  const file = join(PUBLIC, path.replace(/^\/+/, ''))
  правда(`файл ${path} существует`, existsSync(file) && statSync(file).size > 0)
}

правда('в справочнике есть карта', bosses.every((boss) => boss.map?.image === 'raids/map.jpg'))
правда('карта лежит локально', existsSync(join(PUBLIC, 'raids/map.jpg')))
правда(
  'карта с названиями локаций лежит локально',
  existsSync(join(PUBLIC, 'raids/map-labels.webp')),
)

const remote = [...assets].filter((path) => /^(?:[a-z]+:)?\/\//i.test(path))
правда('среди картинок нет адресов вики', remote.length === 0)

if (ошибки.length) {
  console.error(`ПРОВАЛЕНО ${ошибки.length} из ${пройдено}:`)
  for (const ошибка of ошибки.slice(0, 30)) console.error('  ✗ ' + ошибка)
  if (ошибки.length > 30) console.error(`  … ещё ${ошибки.length - 30}`)
  process.exit(1)
}

console.log(`ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (${пройдено}, картинок: ${assets.size})`)
