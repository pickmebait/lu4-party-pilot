/**
 * Проверка данных и логики раздела «Фарм» без браузера.
 *
 * Следит за тем, что не видно на глаз: цены NPC у Unidentified-предметов
 * совпадают с обычными аналогами (иначе сундучок и авто-цена ¼ NPC для них
 * не работают), фильтр предметов умеет грейды, а список локаций для фильтра
 * отсортирован по алфавиту с «Все локации» первой строкой.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

let пройдено = 0
const ошибки = []
const правда = (подпись, условие, пояснение = '') => {
  пройдено++
  if (!условие) ошибки.push(подпись + (пояснение ? ': ' + пояснение : ''))
}
const равно = (подпись, получили, ждём) => {
  пройдено++
  if (JSON.stringify(получили) !== JSON.stringify(ждём)) {
    ошибки.push(подпись + ': получили ' + JSON.stringify(получили) + ', ждём ' + JSON.stringify(ждём))
  }
}

/* ------------------------------------------------------------------- данные */

const market = JSON.parse(readFileSync(new URL('../public/market.json', import.meta.url), 'utf8'))
const farm = JSON.parse(readFileSync(new URL('../public/farm.json', import.meta.url), 'utf8'))

const обычные = new Map(
  market.items
    .filter((item) => item && !/^Unidentified\s+/i.test(item.name || '') && item.npcPrice != null)
    .map((item) => [item.name, item.npcPrice]),
)
for (const [подпись, items] of [
  ['market.json', market.items],
  ['farm.json', farm.items],
]) {
  const unidentified = items.filter((item) => /^Unidentified\s+/i.test(item.name || ''))
  const безАналога = unidentified.filter(
    (item) => !обычные.has(item.name.replace(/^Unidentified\s+/i, '')),
  )
  const безЦены = unidentified.filter((item) => item.npcPrice == null)
  const неСовпали = unidentified.filter(
    (item) => item.npcPrice !== обычные.get(item.name.replace(/^Unidentified\s+/i, '')),
  )
  правда(
    `${подпись}: у Unidentified есть аналоги`,
    безАналога.length === 0,
    безАналога.slice(0, 3).map((i) => i.name).join(', '),
  )
  равно(`${подпись}: у всех Unidentified есть цена NPC`, безЦены.length, 0)
  равно(`${подпись}: цена NPC Unidentified равна аналогу`, неСовпали.length, 0)
}
правда('в market.json есть Unidentified-предметы', market.items.some((item) => /^Unidentified\s+/i.test(item.name || '')))
правда('в farm.json есть Unidentified-предметы', farm.items.some((item) => /^Unidentified\s+/i.test(item.name || '')))

/* ------------------------------------------------------------------- логика */

const ТЕСТ = `
import {
  ITEM_GRADES,
  filterItems,
  filterZones,
  resolveSelection,
  sortedZones,
} from '@/components/farm/logic.ts'
import { latestSalePrices } from '@/lib/farm.ts'
import { chestPrice } from '@/lib/chestPrice.ts'

const items = [
  { id: 1, name: 'Alpha', grade: 'A', drop: 3, spoil: 1, price: 100, priceChest: null, gradeClass: '' },
  { id: 2, name: 'Beta', grade: 'NG', drop: 0, spoil: 2, price: 50, priceChest: null },
  { id: 3, name: 'Gamma', grade: 'A', drop: 2, spoil: 0, price: null, priceChest: null },
  { id: 4, name: 'Delta', grade: 'B', drop: 1, spoil: 1, price: 10, priceChest: null },
]
const model = {
  items,
  ev: new Map([
    [1, { total: 300, drop: 200, spoil: 100 }],
    [2, { total: 100, drop: 0, spoil: 100 }],
    [3, { total: 50, drop: 50, spoil: 0 }],
    [4, { total: 20, drop: 10, spoil: 10 }],
  ]),
  data: {
    zones: [
      { id: 'z3', name: 'Tower of Insolence', hint: 'Party', levelMin: 70, levelMax: 75 },
      { id: 'z1', name: 'Abandoned Camp', hint: 'Solo', levelMin: 1, levelMax: 19 },
      { id: 'z2', name: 'Blazing Swamp', hint: 'Solo', levelMin: 60, levelMax: 75 },
    ],
  },
  zoneById: new Map([
    ['z1', { id: 'z1' }],
    ['z2', { id: 'z2' }],
    ['z3', { id: 'z3' }],
  ]),
  monsterById: new Map([
    [10, { id: 10, zone: 'z1' }],
    [11, { id: 11, zone: 'z2' }],
  ]),
  itemById: new Map(items.map((it) => [it.id, it])),
}

export const данные = {
  grades: ITEM_GRADES.map((g) => g.id),
  allCount: filterItems(model, '', 'all', 'all').length,
  gradeA: filterItems(model, '', 'all', 'A').map((it) => it.id),
  spoilA: filterItems(model, '', 'spoil', 'A').map((it) => it.id),
  pricedB: filterItems(model, '', 'priced', 'B').map((it) => it.id),
  queryDrop: filterItems(model, 'alp', 'drop', 'all').map((it) => it.id),
  zonesSorted: sortedZones(model).map((z) => z.id),
  zonesBand: filterZones(model, '', '1-19').map((z) => z.id),
  selZoneOk: resolveSelection({ type: 'zone', id: 'z1' }, 'zones', [], items, [model.data.zones[1]], model),
  selMonsterFiltered: resolveSelection({ type: 'monster', id: 11, fromZone: 'z2' }, 'zones', [], items, [model.data.zones[1]], model),
  selMonsterVisible: resolveSelection({ type: 'monster', id: 10, fromZone: 'z1' }, 'zones', [], items, [model.data.zones[1]], model),
  chestPrice: chestPrice(1000),
  manualPrice: latestSalePrices({ '5': [{ id: 'a', price: 1234, at: 5, side: 'sale' }] }).get(5),
  chestEntry: latestSalePrices({ '5': [{ id: 'b', price: 1000, at: 6, side: 'sale', source: 'chest' }] }).get(5),
  buyIgnored: latestSalePrices({ '5': [{ id: 'c', price: 999, at: 7, side: 'buy' }] }).get(5),
}
`

const папка = mkdtempSync(join(process.cwd(), 'node_modules', '.pp-farm-'))
const вход = join(папка, 'тест.ts')
const выход = join(папка, 'тест.mjs')
writeFileSync(вход, ТЕСТ, 'utf8')

let данные
try {
  await build({
    entryPoints: [вход],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    outfile: выход,
    logLevel: 'silent',
    packages: 'external',
    alias: { '@': new URL('../src', import.meta.url).pathname.replace(/^[/\\]([A-Za-z]:)/, '$1') },
    define: {
      'import.meta.env.VITE_API_URL': JSON.stringify('https://api.example.test'),
      'import.meta.env.BASE_URL': JSON.stringify('/'),
    },
  })
  данные = (await import(pathToFileURL(выход).href)).данные
} finally {
  rmSync(папка, { recursive: true, force: true })
}

равно('грейды предметов: Все и известные грейды', данные.grades, ['all', 'NG', 'D', 'C', 'B', 'A', 'S'])
равно('фильтр предметов: все', данные.allCount, 4)
равно('фильтр предметов: грейд A', данные.gradeA, [1, 3])
равно('фильтр предметов: спойл + грейд A', данные.spoilA, [1])
равно('фильтр предметов: с ценой + грейд B', данные.pricedB, [4])
равно('фильтр предметов: поиск + дроп', данные.queryDrop, [1])
равно('локации для фильтра: по алфавиту', данные.zonesSorted, ['z1', 'z2', 'z3'])
равно('локации: полоса уровней фильтрует', данные.zonesBand, ['z1'])
правда('выбор локации остаётся, пока зона в списке', данные.selZoneOk?.type === 'zone')
равно('выбор монстра скрытой фильтром зоны сбрасывается', данные.selMonsterFiltered, null)
правда('выбор монстра видимой зоны остаётся', данные.selMonsterVisible?.type === 'monster')
равно('сундучок: четверть NPC', данные.chestPrice, 250)
равно('цена продажи из базы пати', данные.manualPrice, {
  price: 1234,
  at: 5,
  src: 'база пати',
  chest: null,
})
равно('сундучок в истории: четверть NPC и отметка on', данные.chestEntry, {
  price: 250,
  at: 6,
  src: 'сундучок',
  chest: 'on',
})
равно('скупка не заменяет цену продажи', данные.buyIgnored, undefined)

if (ошибки.length) {
  console.error(`ПРОВАЛЕНО ${ошибки.length} из ${пройдено}:`)
  for (const ошибка of ошибки) console.error('  ✗ ' + ошибка)
  process.exit(1)
}
console.log(`ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (${пройдено})`)
