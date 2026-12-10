// Builds the list of unique items that occur in monster drop and spoil
// groups. The source is the already parsed monster dataset, so item identity
// is taken from the item id, never from the display name: the wiki has
// different items with the same name and the same item with different names.
//
// Output: data/masterwork/items/list.json

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { clean } from './lib/items-parse.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const MONSTERS = join(ROOT, 'data/masterwork/monsters/parsed.json')
const BASE = join(ROOT, 'data/masterwork/items')
const OUT = join(BASE, 'list.json')

if (!existsSync(MONSTERS)) {
  console.error(`Нет данных монстров: ${MONSTERS}`)
  process.exit(1)
}

mkdirSync(BASE, { recursive: true })
const monsters = JSON.parse(readFileSync(MONSTERS, 'utf8'))
if (!Array.isArray(monsters) || !monsters.length) {
  console.error('parsed.json монстров пуст')
  process.exit(1)
}

const byId = new Map()
const add = (kind, monster, group, item) => {
  const id = Number(item.id)
  if (!id) return
  if (!byId.has(id)) {
    byId.set(id, {
      id,
      name: clean(item.name),
      grade: clean(item.grade) || null,
      icon: item.icon || null,
      panelIcon: item.panelIcon || null,
      url: item.url || null,
      dropRecords: 0,
      spoilRecords: 0,
      dropMonsters: new Set(),
      spoilMonsters: new Set(),
      names: new Set(),
      grades: new Set(),
      icons: new Set(),
      panelIcons: new Set(),
      urls: new Set(),
    })
  }
  const record = byId.get(id)
  if (kind === 'drop') {
    record.dropRecords += 1
    record.dropMonsters.add(monster.id)
  } else {
    record.spoilRecords += 1
    record.spoilMonsters.add(monster.id)
  }
  record.names.add(clean(item.name))
  record.grades.add(clean(item.grade) || '')
  record.icons.add(item.icon || '')
  record.panelIcons.add(item.panelIcon || '')
  record.urls.add(item.url || '')
}

for (const monster of monsters) {
  for (const [kind, groups] of [
    ['drop', monster.drops ?? []],
    ['spoil', monster.spoil ?? []],
  ]) {
    for (const group of groups) {
      for (const item of group.items ?? []) add(kind, monster, group, item)
    }
  }
}

const variants = []
const list = [...byId.values()]
  .sort((a, b) => a.id - b.id)
  .map((record) => {
    const names = [...record.names].filter(Boolean)
    const urls = [...record.urls].filter(Boolean)
    if (names.length > 1 || urls.length > 1) {
      variants.push({
        id: record.id,
        names,
        urls,
      })
    }
    return {
      id: record.id,
      name: record.name,
      grade: record.grade,
      icon: record.icon,
      panelIcon: record.panelIcon,
      url: record.url,
      dropRecords: record.dropRecords,
      spoilRecords: record.spoilRecords,
      dropMonsters: record.dropMonsters.size,
      spoilMonsters: record.spoilMonsters.size,
    }
  })

const missingUrl = list.filter((item) => !item.url)
if (missingUrl.length) {
  console.error(`У ${missingUrl.length} предметов нет ссылки на карточку:`)
  for (const item of missingUrl.slice(0, 20)) console.error(`  ${item.id} ${item.name}`)
  process.exit(1)
}

writeFileSync(OUT, JSON.stringify(list, null, 2) + '\n', 'utf8')

console.log(`Предметов в дропе/спойле: ${list.length}`)
console.log(
  `  записей: дроп ${list.reduce((sum, item) => sum + item.dropRecords, 0)}, ` +
    `спойл ${list.reduce((sum, item) => sum + item.spoilRecords, 0)}`,
)
console.log(`  файл: ${OUT}`)
if (variants.length) {
  console.warn(`  разные названия/ссылки у одного id: ${variants.length}`)
  for (const variant of variants.slice(0, 10)) {
    console.warn(`    ${variant.id}: ${variant.names.join(' | ')}`)
  }
}
