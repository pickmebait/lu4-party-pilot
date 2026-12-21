// Builds the small dye catalogue used by the character tattoo block.
//
// Full dye cards live in the market (180 items, many shared icons). The
// character tattoo block does not need the full market cards, so the build
// picks only what the three tattoo slots need: id, name, icon and a short
// label like "+3 DEX -3 CON".
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const MARKET = join(ROOT, 'public/market.json')
const OUT = join(ROOT, 'src/lib/tattoos.json')
const STAT_ORDER = ['STR', 'DEX', 'CON', 'INT', 'WIT', 'MEN']

const market = JSON.parse(readFileSync(MARKET, 'utf8'))
const dyes = market.items.filter((item) => item.group === 'Краски')

const rows = []
for (const item of dyes) {
  const inside = String(item.name).match(/<([^>]+)>/)?.[1] ?? ''
  const effects = [...inside.matchAll(/([A-Za-z]{3})\s*([+-]\s*\d+)/g)].map((match) => ({
    stat: match[1].toUpperCase(),
    value: Number(match[2].replace(/\s+/g, '')),
  }))
  if (!effects.length) continue
  // Подпись в том же порядке, в каком статы стоят в названии: +3 DEX -3 CON.
  const label = effects
    .map((effect) => `${effect.value > 0 ? '+' : ''}${effect.value} ${effect.stat}`)
    .join(' ')
  rows.push({
    id: Number(item.id),
    name: item.name,
    icon: item.icon,
    label,
    greater: /^Greater Dye/i.test(item.name),
    stat: effects[0].stat,
    effects,
  })
}

const statRank = (stat) => {
  const index = STAT_ORDER.indexOf(stat)
  return index === -1 ? STAT_ORDER.length : index
}

rows.sort(
  (a, b) =>
    statRank(a.stat) - statRank(b.stat) ||
    Number(a.greater) - Number(b.greater) ||
    a.label.localeCompare(b.label, 'ru') ||
    a.id - b.id,
)

writeFileSync(OUT, JSON.stringify(rows, null, 2) + '\n', 'utf8')
console.log(`Красок для татуировок: ${rows.length} -> ${OUT}`)
console.log(
  '  без разобранных статов:',
  dyes.length - rows.length,
  '| обычных:',
  rows.filter((row) => !row.greater).length,
  '| Greater:',
  rows.filter((row) => row.greater).length,
)
