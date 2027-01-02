// Применяет стоимость распечатки из data/masterwork/posts/unseal.json
// (пост вики 616) к public/market.json.
//
// Запечатанным предметам A-грейда добавляется unseal = { a, b, adena } —
// сколько Crystal (A-Grade), Crystal (B-Grade) и адены нужно на распечатку.
// Для части предметов есть альтернатива: unseal.alternative = { catalyst, adena } —
// распечатка алхимией через Gilded Unsealing Catalyst Tier A (id 39649).
// Сетам добавляется unseal = { base, rare } — суммарная стоимость распечатки
// всего сета для обычных и редких частей по данным вики.
//
// Скрипт идемпотентный: ключи только добавляются/обновляются, порядок
// остальных полей не меняется.

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const MARKET_PATH = join(ROOT, 'public/market.json')
const UNSEAL_PATH = join(ROOT, 'data/masterwork/posts/unseal.json')

const market = JSON.parse(readFileSync(MARKET_PATH, 'utf8'))
const unseal = JSON.parse(readFileSync(UNSEAL_PATH, 'utf8'))

const costOf = (row) => ({
  a: row.a,
  b: row.b,
  adena: row.adena,
  ...(row.alternative
    ? {
        alternative: {
          catalyst: row.alternative.catalyst,
          adena: row.alternative.adena,
        },
      }
    : {}),
})
const itemsById = new Map(market.items.map((item) => [Number(item.id), item]))

let itemsUpdated = 0
for (const row of unseal.items ?? []) {
  const item = itemsById.get(Number(row.id))
  if (!item) continue
  item.unseal = costOf(row)
  itemsUpdated += 1
}

let setsUpdated = 0
for (const row of unseal.sets ?? []) {
  const matches = market.sets.filter(
    (set) => set.name === row.name && set.group === row.group,
  )
  for (const set of matches) {
    set.unseal = { base: costOf(row.base), rare: costOf(row.rare) }
    setsUpdated += 1
  }
}

writeFileSync(MARKET_PATH, `${JSON.stringify(market, null, 2)}\n`, 'utf8')
console.log('Распечатка: предметов', itemsUpdated, '· сетов', setsUpdated)
