/**
 * Проверка справочника монстров.
 *
 * Справочник статический: только данные вики, без аккаунтов и отметок
 * убийств. Все картинки и карта спавна должны лежать в public/, чтобы раздел
 * не зависел от masterwork.wiki.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseRespawn } from './lib/monsters-parse.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const INDEX = join(ROOT, 'public/monsters/index.json')
const DIR = join(ROOT, 'public/monsters')
const PUBLIC = join(ROOT, 'public')
const FARM = join(PUBLIC, 'farm.json')
const LIST = join(ROOT, 'data/masterwork/monsters/list.json')

/*
 * Вики отдаёт эти страницы без таблиц дропа и спойла: в поиске они помечены
 * как NPC с дропом, но на самой карточке нет ни одного предмета. Это
 * квестовые и призванные NPC, а не сбой парсера, поэтому пустой дроп для них
 * допустим. Список закрытый: если у обычного монстра пропадёт дроп, проверка
 * по-прежнему упадёт.
 */
const БЕЗ_ДРОПА = new Set([
  27017, 27021, 27036, 27037, 27059, 27060, 27061, 27062, 27063, 27064, 27065,
  27066, 27067, 27068, 27069, 27070, 34662,
])
const безДропаНеНайдены = new Set(БЕЗ_ДРОПА)

let пройдено = 0
const ошибки = []

const правда = (подпись, условие) => {
  пройдено++
  if (!условие) ошибки.push(подпись)
}

if (!existsSync(INDEX)) {
  console.error('Нет public/monsters/index.json. Запустите npm run monsters:build.')
  process.exit(1)
}

const index = JSON.parse(readFileSync(INDEX, 'utf8'))
const monsters = Array.isArray(index.monsters) ? index.monsters : []
const expected = existsSync(LIST) ? JSON.parse(readFileSync(LIST, 'utf8')).length : 998
const farmMonsters = existsSync(FARM) ? JSON.parse(readFileSync(FARM, 'utf8')).monsters ?? [] : []
const farmById = new Map(farmMonsters.map((m) => [Number(m.id), m]))

правда('список монстров не пуст', expected > 0)
правда(`в индексе ${expected} монстров`, index.count === expected && monsters.length === expected)
правда('индекс не содержит аккаунтов', !('accounts' in index) && !('kills' in index))

// Разбор респауна: вики пишет составные интервалы, их нужно суммировать,
// а не брать только первую пару «число + единица».
const respawnCases = [
  ['1 минута, 15 секунд', 'interval', 75, null],
  ['3 минуты, 50 секунд ± 5 секунд', 'interval', 230, 5],
  ['16 минут, 40 секунд ± 1 минута, 40 секунд', 'interval', 1000, 100],
  ['1 час, 50 минут ± 10 минут', 'interval', 6600, 600],
  ['8 минут, 20 секунд ± 1 минута', 'interval', 500, 60],
  ['20 минут ± 5 минут', 'interval', 1200, 300],
  ['10 секунд', 'interval', 10, null],
  ['1,5 минуты ± 30 секунд', 'interval', 90, 30],
  ['Нет', 'none', null, null],
]
for (const [text, type, seconds, varianceSeconds] of respawnCases) {
  const parsed = parseRespawn(text)
  правда(
    `респаун «${text}» разобран как ${seconds ?? '—'} с`,
    parsed.type === type &&
      parsed.seconds === seconds &&
      parsed.varianceSeconds === varianceSeconds,
  )
}

const respawnDiffsFarm = []
let respawnKnown = 0
let respawnNone = 0

const ids = new Set()
const assets = new Set()
const addAsset = (value) => {
  if (typeof value === 'string' && value) assets.add(value)
}
addAsset('monsters/map.jpg')

let dropItems = 0
let spoilItems = 0
let spawnPoints = 0
let withSpoil = 0
let withDrops = 0
const missingSpawn = []

for (const entry of monsters) {
  правда(`у монстра ${entry.id} уникальный id`, !ids.has(entry.id))
  ids.add(entry.id)
  правда(`у монстра ${entry.id} есть имя`, typeof entry.name === 'string' && entry.name.length > 0)
  правда(
    `у монстра ${entry.id} корректный уровень`,
    entry.level === null ||
      (Number.isFinite(entry.level) && entry.level >= 1 && entry.level <= 99),
  )
  правда(`у монстра ${entry.id} есть раса`, typeof entry.race === 'string' && entry.race.length > 0)
  addAsset(entry.icon)

  const file = join(DIR, `${entry.id}.json`)
  if (!existsSync(file)) {
    ошибки.push(`нет карточки ${entry.id}.json`)
    пройдено++
    continue
  }
  const card = JSON.parse(readFileSync(file, 'utf8'))
  правда(`карточка ${entry.id} совпадает по id`, card.id === entry.id)
  правда(`карточка ${entry.id} совпадает по имени`, card.name === entry.name)
  правда(`у карточки ${entry.id} есть статы`, !!card.stats && Number.isFinite(card.stats.hp))

  // Респаун: пересчитываем текст с вики тем же парсером и сверяем карточку,
  // индекс и farm.json. Так «1 минута, 15 секунд» не превратится в 60 с.
  const respawn = card.respawn ?? {}
  const respawnParsed = parseRespawn(respawn.text || '')
  if (respawnParsed.type === 'none') respawnNone += 1
  if (respawnParsed.seconds != null) respawnKnown += 1
  правда(
    `у карточки ${entry.id} тип респауна «${respawnParsed.type}»`,
    respawn.type === respawnParsed.type,
  )
  правда(
    `у карточки ${entry.id} секунды респауна ${respawnParsed.seconds ?? '—'} совпадают с текстом «${respawn.text ?? ''}»`,
    respawn.seconds === respawnParsed.seconds &&
      (respawn.varianceSeconds ?? null) === respawnParsed.varianceSeconds,
  )
  правда(
    `в индексе у ${entry.id} respawnSeconds ${respawnParsed.seconds ?? '—'}`,
    (entry.respawnSeconds ?? null) === respawnParsed.seconds,
  )
  const farmEntry = farmById.get(entry.id)
  if (farmEntry) {
    if (
      (farmEntry.respSec ?? null) !== respawnParsed.seconds ||
      (farmEntry.resp ?? null) !== (respawn.text ?? null)
    ) {
      respawnDiffsFarm.push(entry.id)
    }
  }

  const безДропа = БЕЗ_ДРОПА.has(entry.id)
  if (безДропа) безДропаНеНайдены.delete(entry.id)
  правда(
    безДропа
      ? `у карточки ${entry.id} пустой дроп, как на вики`
      : `у карточки ${entry.id} есть дроп`,
    безДропа
      ? Array.isArray(card.drops) && card.drops.length === 0
      : Array.isArray(card.drops) && card.drops.length > 0,
  )
  правда(
    `у карточки ${entry.id} есть точки спавна`,
    Array.isArray(card.spawn?.points) && card.spawn.points.length > 0,
  )
  правда(`карта спавна ${entry.id} локальная`, card.spawn?.image === 'monsters/map.jpg')

  if (card.drops?.length) withDrops += 1
  if (card.spoil?.length) withSpoil += 1
  if (!card.spawn?.points?.length) missingSpawn.push(entry.id)

  for (const skill of [...(card.skills ?? []), ...(card.activeSkills ?? [])]) {
    правда(`у умения ${skill.name} есть имя`, typeof skill.name === 'string' && skill.name.length > 0)
    if (typeof skill.icon === 'string' && skill.icon) addAsset(skill.icon)
  }

  for (const group of [...(card.drops ?? []), ...(card.spoil ?? [])]) {
    for (const item of group.items ?? []) {
      правда(`у предмета ${item.name} есть имя`, typeof item.name === 'string' && item.name.length > 0)
      if (typeof item.icon === 'string' && item.icon) addAsset(item.icon)
      if (typeof item.panelIcon === 'string' && item.panelIcon) addAsset(item.panelIcon)
    }
  }

  dropItems += (card.drops ?? []).reduce((sum, group) => sum + (group.items?.length ?? 0), 0)
  spoilItems += (card.spoil ?? []).reduce((sum, group) => sum + (group.items?.length ?? 0), 0)
  spawnPoints += card.spawn?.points?.length ?? 0

  for (const point of card.spawn?.points ?? []) {
    правда(`точка ${entry.id} в пределах карты`, point.x >= 0 && point.x <= 100 && point.y >= 0 && point.y <= 100)
  }
}

for (const path of assets) {
  правда(`картинка ${path} не hotlink`, !/^(?:[a-z]+:)?\/\//i.test(path))
  const file = join(PUBLIC, path.replace(/^\/+/, ''))
  правда(`файл ${path} существует`, existsSync(file) && statSync(file).size > 0)
}

правда('карта спавна лежит локально', existsSync(join(PUBLIC, 'monsters/map.jpg')))
правда('карточек ровно столько же, сколько записей', readdirSync(DIR).filter((f) => /^\d+\.json$/.test(f)).length === expected)
правда('есть монстры с дропом', withDrops === expected - БЕЗ_ДРОПА.size)
правда('все карточки без дропа на месте', безДропаНеНайдены.size === 0)
правда('есть монстры со спойлом', withSpoil > 0)
правда('у всех монстров есть точки спавна', missingSpawn.length === 0)
правда('есть монстры с известным респауном', respawnKnown > 0)
правда('есть монстры без респауна («Нет»)', respawnNone > 0)
правда(
  `в farm.json респаун совпадает с карточками${respawnDiffsFarm.length ? `: расходятся ${respawnDiffsFarm.slice(0, 8).join(', ')}` : ''}`,
  respawnDiffsFarm.length === 0,
)
const caveMaiden = monsters.find((m) => m.id === 20134)
правда(
  'Cave Maiden (20134): 1 минута, 15 секунд = 75 с',
  caveMaiden?.respawnSeconds === 75 && farmById.get(20134)?.respSec === 75,
)
const giantRemnant = monsters.find((m) => m.id === 5052)
правда(
  'Giant Remnant (5052): 3 минуты, 20 секунд ± 20 секунд = 200 с, допуск ±20 с остаётся в тексте',
  giantRemnant?.respawnSeconds === 200 &&
    farmById.get(5052)?.respSec === 200 &&
    farmById.get(5052)?.resp === '3 минуты, 20 секунд ± 20 секунд',
)

const remote = [...assets].filter((path) => /^(?:[a-z]+:)?\/\//i.test(path))
правда('среди картинок нет адресов вики', remote.length === 0)

console.log(
  `монстров: ${monsters.length}, дроп: ${dropItems}, спойл: ${spoilItems} (${withSpoil} монстров), точек: ${spawnPoints}`,
)
console.log(`картинок: ${assets.size}`)

if (ошибки.length) {
  console.error(`ПРОВАЛЕНО ${ошибки.length} из ${пройдено}:`)
  for (const ошибка of ошибки.slice(0, 30)) console.error('  ✗ ' + ошибка)
  if (ошибки.length > 30) console.error(`  … ещё ${ошибки.length - 30}`)
  process.exit(1)
}

console.log(`ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (${пройдено})`)
