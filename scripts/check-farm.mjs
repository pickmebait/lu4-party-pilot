/**
 * Проверка данных и логики раздела «Фарм» без браузера.
 *
 * Следит за тем, что не видно на глаз: цены NPC у Unidentified-предметов
 * совпадают с обычными аналогами (иначе сундучок и авто-цена ¼ NPC для них
 * не работают), фильтр предметов умеет грейды, а список локаций для фильтра
 * отсортирован по алфавиту с «Все локации» первой строкой.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

/* ---------------------------------------------------- Tower of Insolence */

const zoneOf = (id) => farm.zones.find((z) => z.id === id)
const monsterOf = (id) => farm.monsters.find((m) => m.id === id)
const idsOf = (list) => list.map((m) => m.id).sort((a, b) => a - b)

const z11 = zoneOf('tower-of-insolence-11th-floor')
const z12 = zoneOf('tower-of-insolence-12th-floor')
const z13 = zoneOf('tower-of-insolence-13th-floor')
const monsIn11 = farm.monsters.filter((m) => m.zone === 'tower-of-insolence-11th-floor')
const monsIn12 = farm.monsters.filter((m) => m.zone === 'tower-of-insolence-12th-floor')
const monsIn13 = farm.monsters.filter((m) => m.zone === 'tower-of-insolence-13th-floor')
const amon = monsterOf(5080)

равно('Tower 11: только L73, 6 монстров', [z11?.levelMin, z11?.levelMax, z11?.primary, z11?.monsters], [73, 73, 6, 6])
равно('Tower 11: 27 точек', z11?.pts, 27)
равно(
  'Tower 11: состав монстров',
  idsOf(monsIn11),
  [5073, 21068, 21072, 21081, 21082, 21083],
)
равно('Tower 12: L74, 3 основных + 3 Amon, 24 точки', [z12?.levelMin, z12?.levelMax, z12?.primary, z12?.monsters, z12?.pts], [74, 74, 3, 6, 24])
равно('Tower 12: основные монстры', idsOf(monsIn12), [5074, 5075, 5076])
равно('Tower 13: L74, 6 монстров, 37 точек', [z13?.levelMin, z13?.levelMax, z13?.primary, z13?.monsters, z13?.pts], [74, 74, 6, 6, 37])
равно('Tower 13: основные монстры', idsOf(monsIn13), [5077, 5078, 5079, 5080, 5081, 5082])
равно('Tower: 5074–5076 перенесены на 12-й этаж', [5074, 5075, 5076].map((id) => monsterOf(id)?.zone), [
  'tower-of-insolence-12th-floor',
  'tower-of-insolence-12th-floor',
  'tower-of-insolence-12th-floor',
])
равно('Tower: 5077–5079 перенесены на 13-й этаж', [5077, 5078, 5079].map((id) => monsterOf(id)?.zone), [
  'tower-of-insolence-13th-floor',
  'tower-of-insolence-13th-floor',
  'tower-of-insolence-13th-floor',
])
равно('Tower: у Amon 1 точка на 12-м и 3 на 13-м', [
  amon?.zone,
  amon?.pts.length,
  amon?.pointZones?.filter((z) => z === 'tower-of-insolence-12th-floor').length,
  amon?.pointZones?.filter((z) => z === 'tower-of-insolence-13th-floor').length,
], ['tower-of-insolence-13th-floor', 4, 1, 3])
равно(
  'Tower: Captain of the Guards и Spirits 5081/5082 — по точке на 12-м и 13-м',
  [5081, 5082].map((id) => {
    const m = monsterOf(id)
    return {
      zone: m?.zone,
      pts: m?.pts.length,
      z12: m?.pointZones?.filter((z) => z === 'tower-of-insolence-12th-floor').length,
      z13: m?.pointZones?.filter((z) => z === 'tower-of-insolence-13th-floor').length,
    }
  }),
  [
    { zone: 'tower-of-insolence-13th-floor', pts: 2, z12: 1, z13: 1 },
    { zone: 'tower-of-insolence-13th-floor', pts: 2, z12: 1, z13: 1 },
  ],
)
равно('Tower: сумма точек локаций равна всем точкам', farm.zones.reduce((s, z) => s + z.pts, 0), farm.counts.points)

/* ------------------------------------------- Reagent Carrier и Reagent Cache */

const reagentTiers = ['D', 'C', 'B', 'A', 'M']
const reagentTierOf = (lvl) =>
  lvl <= 39 ? 'D' : lvl <= 55 ? 'C' : lvl <= 64 ? 'B' : lvl <= 69 ? 'A' : 'M'
const reagentCarriers = farm.monsters.filter((m) => m.reagent === true)
const reagentCounts = Object.fromEntries(
  reagentTiers.map((t) => [t, reagentCarriers.filter((m) => reagentTierOf(m.lvl) === t).length]),
)
правда(
  'Reagent Cache: в farm.json есть все пять грейдов с иконками',
  reagentTiers.every((t) => {
    const def = farm.reagentCaches?.[t]
    return (
      Boolean(def?.name?.includes(`Reagent Cache Tier ${t}`)) &&
      Boolean(def?.icon) &&
      existsSync(join(process.cwd(), 'public', def.icon))
    )
  }),
  JSON.stringify(farm.reagentCaches),
)
равно('Reagent Carrier: 247 монстров', reagentCarriers.length, 247)
равно('Reagent Carrier: грейды по уровням (D/C/B/A/M)', reagentCounts, {
  D: 88,
  C: 59,
  B: 34,
  A: 35,
  M: 31,
})
равно(
  'Reagent Carrier: уровни всех монстров в диапазоне 20–75',
  reagentCarriers.filter((m) => m.lvl < 20 || m.lvl > 75).length,
  0,
)
правда(
  'Reagent Carrier: флаг стоит только у части монстров',
  reagentCarriers.length > 0 &&
    reagentCarriers.length < farm.monsters.length &&
    farm.monsters.every((m) => m.reagent === undefined || m.reagent === true),
)
равно(
  'Reagent Carrier: монстры Tower 12/13 с кешем M',
  [5076, 5080, 5081, 5082].map((id) => ({
    id,
    reagent: monsterOf(id)?.reagent === true,
    tier: reagentTierOf(monsterOf(id)?.lvl ?? 0),
  })),
  [
    { id: 5076, reagent: true, tier: 'M' },
    { id: 5080, reagent: true, tier: 'M' },
    { id: 5081, reagent: true, tier: 'M' },
    { id: 5082, reagent: true, tier: 'M' },
  ],
)

/* ------------------------------------------------------------------- логика */

const ТЕСТ = `
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ITEM_GRADES,
  SPOT_LIST_LIMIT,
  buildSpotGroups,
  effectiveMap,
  filterItems,
  filterSpots,
  filterZones,
  monsterSelectionZone,
  resolveSelection,
  selectionKey,
  sortedZones,
  spotZoneStats,
} from '@/components/farm/logic.ts'
import {
  FARM_ARCHIVE_DAYS,
  REAGENT_TIER_ORDER,
  SPOT_DAMAGE_MODES,
  UNKNOWN_RESPAWN_SEC,
  buildFarmModel,
  compareAlchemyZones,
  effectiveSpot,
  isFarmPriceCovered,
  latestSalePrices,
  metricFromEff,
  monsterCacheFlowInZone,
  monsterInZone,
  monsterPointZone,
  monsterReagentCache,
  monsterRespawnEstimated,
  monsterZoneIds,
  monsterZonePointCount,
  reagentCacheTier,
  spotMatch,
  zoneReagentCaches,
} from '@/lib/farm.ts'
import { searchSpotMonsters } from '@/lib/farmSpot.ts'
import { buildMapView } from '@/components/farm/mapView.ts'
import { chestPrice } from '@/lib/chestPrice.ts'
import { FarmMap } from '@/lib/farmMap.ts'

// Камера карты без DOM: clamp() зависит только от размеров и масштаба.
const карта = (vw, vh, zoom) => {
  const m = Object.create(FarmMap.prototype)
  m.vw = vw
  m.vh = vh
  m.base = Math.min(vw, vh)
  m.zoom = zoom
  m.tx = 0
  m.ty = 0
  return m
}
const предел = (m, tx, ty) => {
  m.tx = tx
  m.ty = ty
  m.clamp()
  return { tx: m.tx, ty: m.ty }
}
const широкая = карта(1404, 799, 3)
const сторона3 = широкая.base * широкая.zoom
const вправо = предел(широкая, 1e6, 0).tx
const влево = предел(широкая, -1e6, 0).tx
const вниз = предел(широкая, 0, 1e6).ty
const вверх = предел(широкая, 0, -1e6).ty
const узкая = карта(1145, 799, 3)
const узкаяВправо = предел(узкая, 1e6, 0).tx
const сто = карта(1404, 799, 1)
const стоMax = предел(сто, 1e6, 1e6)
const стоMin = предел(сто, -1e6, -1e6)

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

// Монстр с точками в двух локациях: 1 точка в z2 и 3 в z3.
const splitMonster = {
  id: 5080,
  zone: 'z3',
  pointZones: ['z2', 'z3', 'z3', 'z3'],
  pts: [[0, 0], [1, 1], [2, 2], [3, 3]],
  xp: 100,
  respSec: 60,
}
const statMonsters = [
  splitMonster,
  { id: 2, zone: 'z2', pts: [[0, 0], [1, 1]], xp: 50, respSec: 60 },
]
const statSplit = Object.fromEntries(
  [...spotZoneStats(statMonsters, 'xp', new Map())].map(([id, s]) => [
    id,
    { n: s.n, pts: s.pts, hourly: s.hourly, avg: s.avg },
  ]),
)

const realFarm = JSON.parse(readFileSync(join(process.cwd(), 'public', 'farm.json'), 'utf8'))
const realModel = buildFarmModel(realFarm, null)
const z11 = 'tower-of-insolence-11th-floor'
const z12 = 'tower-of-insolence-12th-floor'
const z13 = 'tower-of-insolence-13th-floor'
const zoneSummary = (id) => ({
  pts: realModel.zonePts.get(id)?.length ?? 0,
  monsterIds: realModel.zoneMonsters.get(id)?.map((m) => m.id).sort((a, b) => a - b) ?? [],
  pointIds: [...(realModel.zonePointIds.get(id) ?? [])].sort((a, b) => a - b),
})
const amonReal = realModel.monsterById.get(5080)
const amonKin = Object.fromEntries(
  [5081, 5082].map((id) => {
    const m = realModel.monsterById.get(id)
    return [
      id,
      m
        ? {
            zone: m.zone,
            counts: {
              z12: monsterZonePointCount(m, z12),
              z13: monsterZonePointCount(m, z13),
            },
            zoneIds: monsterZoneIds(m),
            in12: monsterInZone(m, z12),
            in13: monsterInZone(m, z13),
          }
        : null,
    ]
  }),
)
const spotsByZone = {
  z12: filterSpots(realModel, '', z12, 'xp', 75).map((m) => m.id).sort((a, b) => a - b),
  z13: filterSpots(realModel, '', z13, 'xp', 75).map((m) => m.id).sort((a, b) => a - b),
  search12: filterSpots(realModel, '12th floor', '', 'xp', 75).some((m) => m.id === 5080),
  search13: filterSpots(realModel, '13th floor', '', 'xp', 75).some((m) => m.id === 5080),
}

// «Споты»: локации сортируются по всем своим монстрам, затем внутри
// локации идут монстры; лимит строк режет только по целым локациям.
const spotsMagic67 = filterSpots(realModel, '', '', 'xp', 67, undefined, 'magic')
const eff67 = effectiveMap(realModel, 67)
const viewMagic67 = buildSpotGroups(realModel, spotsMagic67, 'xp', eff67, 'magic')
const forbiddenGroup = viewMagic67.groups.find((g) => g.zoneId === 'the-forbidden-gateway')
const expectedMagicOrder = [...viewMagic67.zoneStats.entries()]
  .filter(([id]) => viewMagic67.groups.some((g) => g.zoneId === id))
  .sort(
    ([a, sa], [b, sb]) =>
      sb.rating - sa.rating ||
      sb.avg - sa.avg ||
      sb.compat - sa.compat ||
      (realModel.zoneById.get(a)?.name || '').localeCompare(
        realModel.zoneById.get(b)?.name || '',
        'ru',
      ),
  )
  .map(([id]) => id)
const spotNoCutBad = []
for (const lvl of [1, 10, 20, 40, 67, 75]) {
  const eff = effectiveMap(realModel, lvl)
  for (const damage of ['all', 'phys', 'magic', 'kdl', 'alchemy']) {
    for (const metric of ['xp', 'drop', 'spoil', 'total']) {
      const list = filterSpots(realModel, '', '', metric, lvl, undefined, damage)
      const view = buildSpotGroups(realModel, list, metric, eff, damage)
      if (view.truncated) spotNoCutBad.push(lvl + '/' + damage + '/' + metric + ':truncated')
      for (const g of view.groups) {
        const total = view.zoneStats.get(g.zoneId)?.n ?? -1
        if (g.rows.length !== total) {
          spotNoCutBad.push(
            lvl + '/' + damage + '/' + metric + '/' + g.zoneId + ':' + g.rows.length + '!=' + total,
          )
        }
      }
    }
  }
}
const spotNoCut = {
  forbiddenIds: (forbiddenGroup?.rows ?? []).map((r) => r.m.id).sort((a, b) => a - b),
  forbiddenExpected: spotsMagic67
    .filter((m) => monsterInZone(m, 'the-forbidden-gateway'))
    .map((m) => m.id)
    .sort((a, b) => a - b),
  groups: viewMagic67.groups.length,
  totalGroups: viewMagic67.totalGroups,
  shownRows: viewMagic67.shownRows,
  totalRows: viewMagic67.totalRows,
  truncated: viewMagic67.truncated,
  order: viewMagic67.groups.map((g) => g.zoneId),
  expectedOrder: expectedMagicOrder,
  bad: spotNoCutBad,
}

// Синтетика для лимита: 9 локаций по 30 монстров = 270 строк.
// В лимит 250 помещаются первые 8 локаций целиком (240), девятая не входит.
const syntheticZones = Array.from({ length: 9 }, (_, i) => {
  const id = 'sz' + i
  return [id, { id, name: 'Зона ' + i, hint: '', levelMin: 1, levelMax: 75 }]
})
const syntheticModel = {
  zoneById: new Map(syntheticZones),
  zoneAlchemy: new Map(),
}
const syntheticMonsters = []
const syntheticEff = new Map()
for (let z = 0; z < 9; z += 1) {
  for (let j = 0; j < 30; j += 1) {
    const id = (z + 1) * 1000 + j
    const value = (9 - z) * 1000 - j
    syntheticMonsters.push({
      id,
      zone: 'sz' + z,
      name: 'M' + id,
      race: '',
      lvl: 67,
      pts: [[0, 0]],
      respSec: 60,
      xp: value,
      drop: 0,
      spoil: 0,
      total: 0,
    })
    syntheticEff.set(id, { xp: value, xpMult: 1, lootMult: 1 })
  }
}
const syntheticView = buildSpotGroups(
  syntheticModel,
  syntheticMonsters,
  'xp',
  syntheticEff,
  'all',
)
const oversizeMonsters = syntheticMonsters.slice(0, 260).map((m, i) => ({
  ...m,
  id: 900000 + i,
  zone: 'big',
}))
const oversizeEff = new Map(
  oversizeMonsters.map((m) => [m.id, { xp: m.xp, xpMult: 1, lootMult: 1 }]),
)
const smallTail = { ...syntheticMonsters[0], id: 950000, zone: 'tail', xp: 1 }
const oversizeView = buildSpotGroups(
  {
    zoneById: new Map([
      ['big', { id: 'big', name: 'Big', hint: '', levelMin: 1, levelMax: 75 }],
      ['tail', { id: 'tail', name: 'Tail', hint: '', levelMin: 1, levelMax: 75 }],
    ]),
    zoneAlchemy: new Map(),
  },
  [...oversizeMonsters, smallTail],
  'xp',
  new Map([...oversizeEff, [smallTail.id, { xp: 1, xpMult: 1, lootMult: 1 }]]),
  'all',
)
const spotCap = {
  limit: SPOT_LIST_LIMIT,
  groupIds: syntheticView.groups.map((g) => g.zoneId),
  rowsPerGroup: syntheticView.groups.map((g) => g.rows.length),
  shownRows: syntheticView.shownRows,
  totalRows: syntheticView.totalRows,
  totalGroups: syntheticView.totalGroups,
  truncated: syntheticView.truncated,
  oversizeGroups: oversizeView.groups.map((g) => [g.zoneId, g.rows.length]),
  oversizeShownRows: oversizeView.shownRows,
  oversizeTotalRows: oversizeView.totalRows,
  oversizeTruncated: oversizeView.truncated,
}

// Раздельный выбор пинов и строк одного монстра на разных этажах.
const allSpots = filterSpots(realModel, '', '', 'xp', 75)
const spots12 = filterSpots(realModel, '', z12, 'xp', 75)
const spots13 = filterSpots(realModel, '', z13, 'xp', 75)
const sel12 = { type: 'monster', id: 5080, fromZone: z12 }
const sel13 = { type: 'monster', id: 5080, fromZone: z13 }
const zoneName = (id) => realFarm.zones.find((z) => z.id === id)?.name ?? ''
const amonPinsOf = (view) => view.pins.filter((p) => p.monsterId === 5080)
const activeAmon = (view) => amonPinsOf(view).filter((p) => p.active).map((p) => p.zoneId)
const pillValue = (view, label) => view.pills.find((p) => p.label === label)?.value
const spotsPicked = []
const itemsPicked = []
const zonesPicked = []
const spotsActions = { pickMonster: (id, zoneId) => spotsPicked.push([id, zoneId]), selectZone: () => {} }
const itemsActions = { pickMonster: (id, zoneId) => itemsPicked.push([id, zoneId]), selectZone: () => {} }
const zonesActions = { pickMonster: (id, zoneId) => zonesPicked.push([id, zoneId]), selectZone: () => {} }
const spotsMap = (sel, list, spotZone, actions) =>
  buildMapView(realModel, 'spots', 'xp', 75, sel, list, [], [], actions, undefined, false, undefined, spotZone)
const spotsMap12 = spotsMap(sel12, allSpots, '', spotsActions)
const spotsMap13 = spotsMap(sel13, allSpots, '', spotsActions)
const spotsMapFiltered = spotsMap(sel12, spots12, z12, spotsActions)
for (const pin of amonPinsOf(spotsMap12)) pin.onClick?.()
let amonItemId = null
for (const [id, info] of realModel.itemInfo) {
  if (info.rows.some((r) => r.monster.id === 5080)) {
    amonItemId = id
    break
  }
}
const itemsMap12 =
  amonItemId == null
    ? null
    : buildMapView(
        realModel,
        'items',
        'xp',
        75,
        { type: 'monster', id: 5080, fromItem: amonItemId, fromZone: z12 },
        [],
        realModel.items,
        [],
        itemsActions,
      )
for (const pin of itemsMap12 ? amonPinsOf(itemsMap12) : []) pin.onClick?.()
const zonesMap12 = buildMapView(
  realModel,
  'zones',
  'xp',
  75,
  sel12,
  [],
  [],
  [realModel.zoneById.get(z12)],
  zonesActions,
)
for (const pin of amonPinsOf(zonesMap12)) pin.onClick?.()

// Reagent Carrier: грейд кеша по уровню, иконка в карточке и у пина.
const reagentBoundaries = [null, 19, 20, 39, 40, 55, 56, 64, 65, 69, 70, 75, 76].map(
  (lvl) => [lvl, reagentCacheTier(lvl)],
)
const carrierD = realModel.monsterById.get(20048)
const carrierM = realModel.monsterById.get(5076)
const nonCarrier = realModel.monsterById.get(5007)
const reagentPinMonsters = [carrierD, nonCarrier].filter(Boolean)
const reagentMap = buildMapView(
  realModel,
  'spots',
  'xp',
  75,
  null,
  reagentPinMonsters,
  [],
  [],
  spotsActions,
)
const reagentPinBadges = reagentMap.pins
  .filter((p) => reagentPinMonsters.some((m) => m.id === p.monsterId))
  .map((p) => ({
    id: p.monsterId,
    badge: p.badge ? { icon: p.badge.icon, title: p.badge.title } : null,
  }))
const zoneGrades = (id) =>
  zoneReagentCaches(realModel, id).map((g) => ({
    tier: g.tier,
    count: g.count,
    icon: g.info.icon,
    title: g.title,
  }))
let reagentZoneBad = 0
let reagentZoneEmptyBad = 0
let reagentZonesWithGrades = 0
let reagentMultiGradeZones = 0
for (const [id, a] of realModel.zoneAlchemy) {
  const list = zoneReagentCaches(realModel, id)
  const sum = list.reduce((s, g) => s + g.count, 0)
  if (sum !== a.carriers) reagentZoneBad++
  if ((list.length > 0) !== (a.carriers > 0)) reagentZoneEmptyBad++
  if (list.length > 0) reagentZonesWithGrades++
  if (list.length > 1) reagentMultiGradeZones++
  const order = list.map((g) => REAGENT_TIER_ORDER.indexOf(g.tier))
  if (order.some((v, i) => i > 0 && v <= order[i - 1])) reagentZoneBad++
  if (list.some((g) => !g.info.icon.includes('unrefined_reagent_box_'))) reagentZoneBad++
}
const reagentInfo = {
  boundaries: reagentBoundaries,
  d: carrierD ? monsterReagentCache(realModel, carrierD) : null,
  m: carrierM ? monsterReagentCache(realModel, carrierM) : null,
  noSkill: nonCarrier ? monsterReagentCache(realModel, nonCarrier) : 'missing',
  noModel: carrierD ? monsterReagentCache(null, carrierD) : 'missing',
  fakeNoData: monsterReagentCache({ data: {} }, { reagent: true, lvl: 45 }),
  noReagentFlag: monsterReagentCache(realModel, { lvl: 45 }),
  unknownTier: monsterReagentCache(realModel, { reagent: true, lvl: 10 }),
  pinBadges: reagentPinBadges,
  cached: realModel.monsters.filter((m) => m.reagent === true).length,
  zoneOrder: REAGENT_TIER_ORDER,
  zones: {
    blazingSwamp: zoneGrades('blazing-swamp'),
    lizardmen: zoneGrades('plains-of-the-lizardmen'),
    tower13: zoneGrades('tower-of-insolence-13th-floor'),
    noCarriers: zoneGrades('giants-cave-entrance'),
    unknown: zoneGrades('no-such-zone'),
    withGrades: reagentZonesWithGrades,
    multiGrade: reagentMultiGradeZones,
    bad: reagentZoneBad,
    emptyBad: reagentZoneEmptyBad,
  },
}

const selectionSplit = {
  normalizeMissing: resolveSelection({ type: 'monster', id: 5080 }, 'spots', allSpots, [], [], realModel, ''),
  keep12: resolveSelection(sel12, 'spots', allSpots, [], [], realModel, ''),
  keep13: resolveSelection(sel13, 'spots', allSpots, [], [], realModel, ''),
  filter12ok: resolveSelection(sel12, 'spots', spots12, [], [], realModel, z12),
  filter12other: resolveSelection(sel13, 'spots', spots12, [], [], realModel, z12),
  filter13ok: resolveSelection(sel13, 'spots', spots13, [], [], realModel, z13),
  filter13other: resolveSelection(sel12, 'spots', spots13, [], [], realModel, z13),
  staleZone: resolveSelection({ type: 'monster', id: 5080, fromZone: 'nowhere' }, 'spots', allSpots, [], [], realModel, ''),
  zonesStale: resolveSelection({ type: 'monster', id: 5080, fromZone: z11 }, 'zones', [], [], [realModel.zoneById.get(z13)], realModel),
  itemsKeep:
    amonItemId == null
      ? null
      : resolveSelection({ type: 'monster', id: 5080, fromItem: amonItemId, fromZone: z12 }, 'items', [], [], [], realModel),
  itemsStale:
    amonItemId == null
      ? null
      : resolveSelection({ type: 'monster', id: 5080, fromItem: amonItemId, fromZone: z11 }, 'items', [], [], [], realModel),
  key12: selectionKey(sel12),
  key13: selectionKey(sel13),
  zoneOf: {
    z12: monsterSelectionZone(realModel, amonReal, z12),
    z13: monsterSelectionZone(realModel, amonReal, z13),
    z11: monsterSelectionZone(realModel, amonReal, z11),
    none: monsterSelectionZone(realModel, amonReal, null),
    unknown: monsterSelectionZone(realModel, amonReal, 'nope'),
  },
}
const mapsSplit = {
  active12: activeAmon(spotsMap12),
  active13: activeAmon(spotsMap13),
  pins12: amonPinsOf(spotsMap12).map((p) => p.zoneId),
  activeFiltered: activeAmon(spotsMapFiltered),
  pinsFiltered: amonPinsOf(spotsMapFiltered).map((p) => p.zoneId),
  highlights12: spotsMap12.highlights?.length ?? 0,
  highlights13: spotsMap13.highlights?.length ?? 0,
  fit12: spotsMap12.fitPoints?.length ?? 0,
  fit13: spotsMap13.fitPoints?.length ?? 0,
  fitKey12: spotsMap12.fitKey,
  fitKey13: spotsMap13.fitKey,
  pill12: pillValue(spotsMap12, 'Точек спавна'),
  pill13: pillValue(spotsMap13, 'Точек спавна'),
  spotsPicked,
  amonItemId,
  itemsActive: itemsMap12 ? activeAmon(itemsMap12) : [],
  itemsHighlights: itemsMap12?.highlights?.length ?? 0,
  itemsFitKey: itemsMap12?.fitKey ?? '',
  itemsPill: itemsMap12 ? pillValue(itemsMap12, 'Точек') : null,
  itemsPicked,
  zonesActive: activeAmon(zonesMap12),
  zonesHighlights: zonesMap12.highlights?.length ?? 0,
  zonesFitKey: zonesMap12.fitKey,
  zonesPicked,
  zoneNames: { z12: zoneName(z12), z13: zoneName(z13) },
}

// Алхимия: доля Reagent Carrier'ов среди всех монстров спота, поток кешей,
// простота и сортировка спотов по баллу (при равенстве — по точкам носителей).
const alchemySimpleRange = realModel.monsters.reduce(
  (acc, m) => ({ min: Math.min(acc.min, m.simpleK), max: Math.max(acc.max, m.simpleK) }),
  { min: Infinity, max: -Infinity },
)
const alchemyZonesWithCarriers = [...realModel.zoneAlchemy.values()].filter((a) => a.carriers > 0)
let alchemyBad = 0
for (const [id, a] of realModel.zoneAlchemy) {
  if (a.share !== (a.monsters > 0 ? a.carriers / a.monsters : 0)) alchemyBad++
  if (Math.abs(a.score - a.effFlow * a.simple) > 1e-6) alchemyBad++
  if (Math.abs(a.effFlow - a.flow * a.share) > 1e-6) alchemyBad++
  if (a.estimated !== (a.estimatedFlow || a.estimatedSimple)) alchemyBad++
  const list = realModel.zoneMonsters.get(id) ?? []
  const n = list.filter((m) => monsterZonePointCount(m, id) > 0).length
  if (n !== a.monsters) alchemyBad++
}
const alchemyZone = (id) => {
  const a = realModel.zoneAlchemy.get(id)
  if (!a) return null
  const r = (v, k) => Math.round(v * k) / k
  return {
    zoneId: a.zoneId,
    monsters: a.monsters,
    carriers: a.carriers,
    share: r(a.share, 10000),
    pts: a.pts,
    carrierPts: a.carrierPts,
    flow: r(a.flow, 100),
    effFlow: r(a.effFlow, 100),
    simple: r(a.simple, 10000),
    score: r(a.score, 100),
    estimatedFlow: a.estimatedFlow,
    estimatedSimple: a.estimatedSimple,
    estimated: a.estimated,
  }
}
const fakeZone = (score, carrierPts, flow = 0, simple = 1) => ({
  zoneId: 'x',
  monsters: 1,
  carriers: 1,
  share: 1,
  pts: carrierPts,
  carrierPts,
  flow,
  effFlow: flow,
  simple,
  score,
  estimatedFlow: false,
  estimatedSimple: false,
  estimated: false,
})
const alchemySpots75 = filterSpots(realModel, '', '', 'xp', 75, undefined, 'alchemy')
const alchemySpotsZ12 = filterSpots(realModel, '', z12, 'xp', 75, undefined, 'alchemy')
const alchemySpotsNoCarrier = filterSpots(realModel, '', 'giants-cave-entrance', 'xp', 75, undefined, 'alchemy')
const alchemySpots40 = filterSpots(realModel, '', '', 'xp', 40, undefined, 'alchemy')
const alchemyPresent75 = [
  ...new Set(
    alchemySpots75.flatMap((m) =>
      monsterZoneIds(m).filter((id) => (realModel.zoneAlchemy.get(id)?.carriers ?? 0) > 0),
    ),
  ),
]
alchemyPresent75.sort((a, b) =>
  compareAlchemyZones(realModel.zoneAlchemy.get(a), realModel.zoneAlchemy.get(b)),
)
const alchemyZoneOrder = new Map(alchemyPresent75.map((id, i) => [id, i]))
let alchemyPrevRank = -1
let alchemySingleOrder = true
for (const m of alchemySpots75) {
  const ids = monsterZoneIds(m).filter((id) => alchemyZoneOrder.has(id))
  if (ids.length !== 1) continue
  const rank = alchemyZoneOrder.get(ids[0])
  if (rank < alchemyPrevRank) alchemySingleOrder = false
  alchemyPrevRank = rank
}
const m5079 = realModel.monsterById.get(5079)
const m5081 = realModel.monsterById.get(5081)
const m5128 = realModel.monsterById.get(5128)
const m5129 = realModel.monsterById.get(5129)
const alchemy = {
  modes: SPOT_DAMAGE_MODES.map((m) => [m.key, m.label]),
  simpleRange: alchemySimpleRange,
  unknownRespawn: UNKNOWN_RESPAWN_SEC,
  matchCarrier: m5128 ? spotMatch(m5128, 'alchemy') : null,
  matchNonCarrier: m5129 ? spotMatch(m5129, 'alchemy') : null,
  simpleCarrier: m5128?.simpleK ?? null,
  simpleNonCarrier: m5129?.simpleK ?? null,
  flow5081: m5081 ? monsterCacheFlowInZone(m5081, 1) : null,
  est5081: m5081 ? monsterRespawnEstimated(m5081) : null,
  est5079: m5079 ? monsterRespawnEstimated(m5079) : null,
  flow5079: m5079 ? Math.round(monsterCacheFlowInZone(m5079, 11) * 100) / 100 : null,
  flowNonCarrier: m5129 ? monsterCacheFlowInZone(m5129, 89) : null,
  zones: {
    blackRock: alchemyZone('black-rock-hill'),
    antNest: alchemyZone('the-ant-nest'),
    blackbanner: alchemyZone('ancient-battleground-blackbanner-camp'),
    tower13: alchemyZone('tower-of-insolence-13th-floor'),
    tanor: alchemyZone('tanor-canyon'),
    carriersCount: alchemyZonesWithCarriers.length,
    bad: alchemyBad,
  },
  compare: {
    higherScoreFirst: compareAlchemyZones(fakeZone(200, 5), fakeZone(100, 50)) < 0,
    tieMorePtsFirst: compareAlchemyZones(fakeZone(100.1, 5), fakeZone(100.4, 50)) > 0,
    tieSame: compareAlchemyZones(fakeZone(100.2, 5), fakeZone(100.3, 5)) === 0,
  },
  list: {
    len75: alchemySpots75.length,
    nonCarriers75: alchemySpots75.filter((m) => !m.reagent).length,
    onlyCarrierZones: alchemySpots75.every((m) =>
      monsterZoneIds(m).some((id) => (realModel.zoneAlchemy.get(id)?.carriers ?? 0) > 0),
    ),
    topPresent: alchemyPresent75[0] ?? null,
    topReagent: alchemySpots75[0]?.reagent === true,
    topInBestZone: alchemySpots75[0]
      ? monsterZoneIds(alchemySpots75[0]).includes(alchemyPresent75[0])
      : false,
    singleOrder: alchemySingleOrder,
    z12Ids: alchemySpotsZ12.map((m) => m.id),
    z12CarriersFirst:
      alchemySpotsZ12.findIndex((m) => !m.reagent) ===
      alchemySpotsZ12.filter((m) => m.reagent).length,
    noCarrierZone: alchemySpotsNoCarrier.length,
    nonCarriers40: alchemySpots40.filter((m) => !m.reagent).length,
  },
}

// «Добавить моба» в «Просчитать спот»: пустой запрос — только выбранная
// локация, введённый запрос ищет по всем монстрам справочника.
const searchEmpty = searchSpotMonsters(realModel, 'blazing-swamp', '')
const searchAmon = searchSpotMonsters(realModel, 'blazing-swamp', 'Amon')
const searchById = searchSpotMonsters(realModel, 'blazing-swamp', '5080')
const blazingSortedIds = (realModel.zoneMonsters.get('blazing-swamp') ?? [])
  .slice()
  .sort((a, b) => a.lvl - b.lvl || a.name.localeCompare(b.name, 'en'))
  .map((m) => m.id)
const spotSearchInfo = {
  emptyIds: searchEmpty.map((m) => m.id),
  expectedEmptyIds: blazingSortedIds,
  emptyHasAmon: searchEmpty.some((m) => m.id === 5080),
  amonIds: searchAmon.map((m) => m.id).sort((a, b) => a - b),
  expectedAmonIds: realModel.monsters
    .filter((m) => m.name.toLowerCase().includes('amon'))
    .map((m) => m.id)
    .sort((a, b) => a - b),
  amonZones: [...new Set(searchAmon.map((m) => m.zone))].sort(),
  byId: searchById.map((m) => m.id),
  caseInsensitive:
    searchSpotMonsters(realModel, 'blazing-swamp', 'aMoN').length === searchAmon.length,
}

// Цены и покрытие: авто-¼ NPC и архив не покрывают позицию, свежая/неархивная
// продажа и явный сундучок — покрывают; выручка при этом считается по-прежнему.
const COVER_NOW = Date.UTC(2026, 11, 30, 12, 0, 0)
const DAY_MS = 24 * 60 * 60 * 1000
const covItems = [
  { id: 1, name: 'Fresh', grade: 'NG', icon: null, npcPrice: null, drop: 1, spoil: 0 },
  { id: 2, name: 'Stale', grade: 'NG', icon: null, npcPrice: null, drop: 0, spoil: 1 },
  { id: 3, name: 'Archive', grade: 'NG', icon: null, npcPrice: null, drop: 1, spoil: 0 },
  { id: 4, name: 'AutoNPC', grade: 'NG', icon: null, npcPrice: 4000, drop: 0, spoil: 1 },
  { id: 5, name: 'Chest', grade: 'NG', icon: null, npcPrice: 4000, drop: 1, spoil: 0 },
  { id: 6, name: 'BuyOnly', grade: 'NG', icon: null, npcPrice: 4000, drop: 0, spoil: 1 },
  { id: 7, name: 'NoPrice', grade: 'NG', icon: null, npcPrice: null, drop: 1, spoil: 0 },
  { id: 8, name: 'JustBeforeArchive', grade: 'NG', icon: null, npcPrice: null, drop: 0, spoil: 1 },
]
const covPrices = {
  1: [{ id: 'p1', price: 1000, at: COVER_NOW - DAY_MS, side: 'sale' }],
  2: [{ id: 'p2', price: 2000, at: COVER_NOW - 20 * DAY_MS, side: 'sale' }],
  3: [{ id: 'p3', price: 3000, at: COVER_NOW - 30 * DAY_MS, side: 'sale' }],
  5: [{ id: 'p5', price: 4000, at: COVER_NOW - 60 * DAY_MS, side: 'sale', source: 'chest' }],
  6: [{ id: 'p6', price: 9000, at: COVER_NOW - DAY_MS, side: 'buy' }],
  8: [{ id: 'p8', price: 4000, at: COVER_NOW - (30 * DAY_MS - 1), side: 'sale' }],
}
const covMonster = {
  id: 1, name: 'Coverage', lvl: 67, race: '', icon: null, zone: 'z1',
  xp: 1000, sp: 0, hp: 100, mp: 0, pAtk: 0, mAtk: 0, pDef: 100, mDef: 100,
  accuracy: 0, evasion: 0, resp: '', respSec: 60, adena: 100,
  loot: [
    [1, 1, 10, 1], [2, 2, 10, 2], [3, 1, 10, 1], [4, 2, 10, 2],
    [5, 1, 10, 1], [6, 2, 10, 2], [7, 1, 10, 1], [8, 2, 10, 2],
  ],
  pts: [[1, 1]],
}
const covData = {
  generatedAt: 'test',
  counts: { monsters: 1, points: 1, zones: 1, items: covItems.length, levels: { min: 1, max: 75 } },
  zones: [{
    id: 'z1', name: 'Coverage Zone', hint: '', x: 1, y: 1,
    pts: 1, monsters: 1, primary: 1, levelMin: 1, levelMax: 75,
  }],
  items: covItems,
  monsters: [covMonster],
}
const covModel = buildFarmModel(covData, covPrices, COVER_NOW)
const covMon = covModel.monsters[0]
const covItemState = (id) => {
  const it = covModel.itemById.get(id)
  return {
    price: it.price,
    src: it.priceSrc,
    chest: it.priceChest,
    covered: it.priceCovered,
  }
}
const coverageInfo = {
  archiveDays: FARM_ARCHIVE_DAYS,
  direct: {
    exactly30: isFarmPriceCovered({ price: 1, priceAt: COVER_NOW - 30 * DAY_MS, priceChest: null }, COVER_NOW),
    justBefore30: isFarmPriceCovered({ price: 1, priceAt: COVER_NOW - (30 * DAY_MS - 1), priceChest: null }, COVER_NOW),
    stale20: isFarmPriceCovered({ price: 1, priceAt: COVER_NOW - 20 * DAY_MS, priceChest: null }, COVER_NOW),
    explicitChestOld: isFarmPriceCovered({ price: 1, priceAt: COVER_NOW - 365 * DAY_MS, priceChest: 'on' }, COVER_NOW),
    autoNpc: isFarmPriceCovered({ price: 1, priceAt: null, priceChest: 'off' }, COVER_NOW),
    noPrice: isFarmPriceCovered({ price: null, priceAt: COVER_NOW, priceChest: null }, COVER_NOW),
    noDate: isFarmPriceCovered({ price: 1, priceAt: null, priceChest: null }, COVER_NOW),
  },
  items: {
    fresh: covItemState(1),
    stale: covItemState(2),
    archive: covItemState(3),
    autoNpc: covItemState(4),
    chest: covItemState(5),
    buyOnly: covItemState(6),
    noPrice: covItemState(7),
    justBeforeArchive: covItemState(8),
  },
  monster: {
    lootN: covMon.lootN,
    pricedN: covMon.pricedN,
    cov: covMon.cov,
    dropM: covMon.dropM,
    adena: covMon.adena,
    drop: covMon.drop,
    spoil: covMon.spoil,
    total: covMon.total,
  },
}

// Штрафы уровня в «Спотах»: эффективные значения меняют порядок монстров,
// рейтинг локаций, статистику в час и соответствие урону.
const mkPenMonster = (id, lvl, zone, xp, baseDrop, extra = {}) => {
  const adena = baseDrop * 0.6
  const dropM = baseDrop - adena
  return {
    id, name: 'P' + id, race: '', lvl, zone, xp, sp: 0, hp: 100, mp: 0,
    pAtk: 0, mAtk: 0, pDef: 100, mDef: 100, accuracy: 0, evasion: 0,
    resp: '', respSec: 60, adena, loot: [], pts: [[0, 0]],
    dropM, drop: baseDrop, spoil: 0, total: baseDrop,
    physK: 1, magK: 1, kdlK: 1, simpleK: 1,
    ...extra,
  }
}
const penA = mkPenMonster(1, 72, 'zA', 1000, 1000)
const penB = mkPenMonster(2, 67, 'zB', 900, 900)
const penEff = new Map([
  [penA.id, effectiveSpot(penA, 67)],
  [penB.id, effectiveSpot(penB, 67)],
])
const penModel = {
  monsters: [penA, penB],
  zoneById: new Map([
    ['zA', { id: 'zA', name: 'Zone A' }],
    ['zB', { id: 'zB', name: 'Zone B' }],
  ]),
  zoneAlchemy: new Map(),
  zoneMonsters: new Map([['zA', [penA]], ['zB', [penB]]]),
}
const penXpList = filterSpots(penModel, '', '', 'xp', 67, penEff, 'all')
const penDropList = filterSpots(penModel, '', '', 'drop', 67, penEff, 'all')
const penXpView = buildSpotGroups(penModel, penXpList, 'xp', penEff, 'all')
const penDropView = buildSpotGroups(penModel, penDropList, 'drop', penEff, 'all')
const penXpStats = penXpView.zoneStats
const penDropStats = penDropView.zoneStats
const compatHigh = mkPenMonster(21, 72, 'zC', 1000, 1000, { physK: 1.4 })
const compatLow = mkPenMonster(22, 67, 'zC', 1000, 1000, { physK: 0.7 })
const compatEffHigh = effectiveSpot(compatHigh, 67)
const compatEffLow = effectiveSpot(compatLow, 67)
const compatStat = spotZoneStats(
  [compatHigh, compatLow],
  'xp',
  new Map([[compatHigh.id, compatEffHigh], [compatLow.id, compatEffLow]]),
  'phys',
).get('zC')
const compatPenaltyHigh = (compatEffHigh.xpMult + compatEffHigh.lootMult) / 2
const compatPenaltyLow = (compatEffLow.xpMult + compatEffLow.lootMult) / 2
const compatRate = 3600 / 60
const compatExpected =
  (compatHigh.physK * compatRate * compatPenaltyHigh +
    compatLow.physK * compatRate * compatPenaltyLow) /
  (compatRate * compatPenaltyHigh + compatRate * compatPenaltyLow)
const fitC = mkPenMonster(23, 65, 'zD', 1000, 1000)
const fitD = mkPenMonster(24, 70, 'zD', 1000, 1000)
const fitModel = {
  monsters: [fitC, fitD],
  zoneById: new Map([['zD', { id: 'zD', name: 'Zone D' }]]),
  zoneAlchemy: new Map(),
  zoneMonsters: new Map([['zD', [fitC, fitD]]]),
}
const fitEff = effectiveMap(fitModel, 60)
const blazing67 = filterSpots(realModel, '', 'blazing-swamp', 'xp', 67)
const blazing67Eff = effectiveMap(realModel, 67)
const blazing67View = buildSpotGroups(
  realModel,
  blazing67,
  'xp',
  blazing67Eff,
  'all',
  'blazing-swamp',
)
let blazing67Pts = 0
let blazing67Hourly = 0
let blazing67BaseHourly = 0
for (const m of blazing67) {
  const p = monsterZonePointCount(m, 'blazing-swamp')
  const rate = m.respSec != null && m.respSec > 0 ? 3600 / m.respSec : 0
  blazing67Pts += p
  blazing67Hourly += p * metricFromEff(blazing67Eff.get(m.id), 'xp') * rate
  blazing67BaseHourly += p * m.xp * rate
}
const blazing67Stat = blazing67View.zoneStats.get('blazing-swamp')
const m5054 = realModel.monsterById.get(5054)
const eff5054 = m5054 ? effectiveSpot(m5054, 67) : null
const penaltyInfo = {
  effA: {
    diff: penEff.get(1).diff,
    xpPct: penEff.get(1).xpPct,
    lootPct: penEff.get(1).lootPct,
    xp: penEff.get(1).xp,
    drop: penEff.get(1).drop,
  },
  effB: { diff: penEff.get(2).diff, xp: penEff.get(2).xp, drop: penEff.get(2).drop },
  metricA: [metricFromEff(penEff.get(1), 'xp'), metricFromEff(penEff.get(1), 'drop')],
  xpOrder: penXpList.map((m) => m.id),
  dropOrder: penDropList.map((m) => m.id),
  xpGroupOrder: penXpView.groups.map((g) => g.zoneId),
  dropGroupOrder: penDropView.groups.map((g) => g.zoneId),
  xpZoneStats: {
    zA: { n: penXpStats.get('zA').n, pts: penXpStats.get('zA').pts, hourly: penXpStats.get('zA').hourly, avg: penXpStats.get('zA').avg },
    zB: { n: penXpStats.get('zB').n, pts: penXpStats.get('zB').pts, hourly: penXpStats.get('zB').hourly, avg: penXpStats.get('zB').avg },
  },
  dropZoneStats: {
    zA: { avg: penDropStats.get('zA').avg },
    zB: { avg: penDropStats.get('zB').avg },
  },
  compat: {
    actual: compatStat.compat,
    expected: compatExpected,
    unweighted: (compatHigh.physK + compatLow.physK) / 2,
  },
  suitability: {
    c: fitEff.get(23).xpPct < 50 && fitEff.get(23).lootPct < 50,
    d: fitEff.get(24).xpPct < 50 && fitEff.get(24).lootPct < 50,
    eligible: filterSpots(fitModel, '', '', 'xp', 60, fitEff, 'all').map((m) => m.id),
  },
  real: {
    inBlazing: blazing67.some((m) => m.id === 5054),
    penalizedXp: blazing67.filter((m) => blazing67Eff.get(m.id).xpPct > 0).length,
    penalizedLoot: blazing67.filter((m) => blazing67Eff.get(m.id).lootPct > 0).length,
    m5054: eff5054
      ? { xpPct: eff5054.xpPct, lootPct: eff5054.lootPct, xp: eff5054.xp }
      : null,
    zoneAvg: blazing67Stat?.avg ?? null,
    expectedAvg: blazing67Pts > 0 ? blazing67Hourly / blazing67Pts : null,
    baseAvg: blazing67Pts > 0 ? blazing67BaseHourly / blazing67Pts : null,
    statPts: blazing67Stat?.pts ?? null,
    expectedPts: blazing67Pts,
    groupRows: blazing67View.groups[0]?.rows.length ?? 0,
    filteredRows: blazing67.length,
  },
}

// Рейтинг локаций в «Спотах»: выбранная метрика × соответствие урону.
// Синтетика: совместимость меняет порядок (rzBoost выше rzRaw по дропу с
// магией, хотя сырой дроп у rzRaw больше), а rzLowDrop с максимальным маг.
// коэффициентом остаётся внизу из-за низкой метрики.
const rzDefs = [
  ['rzRaw', 150, 260, 1.0],
  ['rzBoost', 100, 200, 1.4],
  ['rzMid', 200, 180, 1.25],
  ['rzLowDrop', 120, 110, 1.4],
]
const rzModel = {
  monsters: [],
  zoneById: new Map(
    rzDefs.map(([id]) => [id, { id, name: 'Рейтинг ' + id, hint: '', levelMin: 60, levelMax: 70 }]),
  ),
  zoneAlchemy: new Map(),
  zoneMonsters: new Map(),
}
rzDefs.forEach(([zone, xp, drop, magK], i) => {
  const m = mkPenMonster(9001 + i, 66, zone, xp, drop, { magK, respSec: 3600 })
  rzModel.monsters.push(m)
  rzModel.zoneMonsters.set(zone, [m])
})
const rzEff = effectiveMap(rzModel, 66)
const rzView = (metric, damage) =>
  buildSpotGroups(
    rzModel,
    filterSpots(rzModel, '', '', metric, 66, rzEff, damage),
    metric,
    rzEff,
    damage,
  )
const rzDropMagic = rzView('drop', 'magic')
const rzDropAll = rzView('drop', 'all')
const rzXpMagic = rzView('xp', 'magic')
const rzOrder = (view) => view.groups.map((g) => g.zoneId)
const rzRating = (view, zoneId) => {
  const st = view.zoneStats.get(zoneId)
  return {
    rating: st ? Math.round(st.rating) : null,
    avg: st?.avg ?? null,
    compat: st?.compat ?? null,
  }
}

// Реальные данные: на 66-м уровне «Дроп + Маг» не ставит Blazing Swamp
// первым только из-за максимального маг. коэффициента; рейтинги по всем
// метрикам и режимам урона не растут сверху вниз и равны avg × compat.
const eff66r = effectiveMap(realModel, 66)
const realDropMagic66 = buildSpotGroups(
  realModel,
  filterSpots(realModel, '', '', 'drop', 66, eff66r, 'magic'),
  'drop',
  eff66r,
  'magic',
)
const realXpMagic66 = buildSpotGroups(
  realModel,
  filterSpots(realModel, '', '', 'xp', 66, eff66r, 'magic'),
  'xp',
  eff66r,
  'magic',
)
const spotRatingBad = []
for (const lvl of [1, 10, 20, 40, 66, 67, 75]) {
  const eff = effectiveMap(realModel, lvl)
  for (const damage of ['all', 'phys', 'magic', 'kdl']) {
    for (const metric of ['xp', 'drop', 'spoil', 'total']) {
      const view = buildSpotGroups(
        realModel,
        filterSpots(realModel, '', '', metric, lvl, eff, damage),
        metric,
        eff,
        damage,
      )
      let prev = Infinity
      for (const g of view.groups) {
        const st = view.zoneStats.get(g.zoneId)
        const expected = damage === 'all' ? st.avg : st.avg * st.compat
        if (Math.abs(st.rating - expected) > 1e-9) {
          spotRatingBad.push(lvl + '/' + damage + '/' + metric + '/' + g.zoneId + ':rating')
        }
        if (st.rating > prev + 1e-9) {
          spotRatingBad.push(lvl + '/' + damage + '/' + metric + '/' + g.zoneId + ':order')
        }
        prev = st.rating
      }
    }
  }
}
const spotRatingInfo = {
  synthetic: {
    dropMagicOrder: rzOrder(rzDropMagic),
    dropAllOrder: rzOrder(rzDropAll),
    xpMagicOrder: rzOrder(rzXpMagic),
    boostDropMagic: rzRating(rzDropMagic, 'rzBoost'),
    rawDropMagic: rzRating(rzDropMagic, 'rzRaw'),
    lowDropMagic: rzRating(rzDropMagic, 'rzLowDrop'),
  },
  realDropMagic66: {
    top: realDropMagic66.groups[0]?.zoneId ?? null,
    blazingIndex: realDropMagic66.groups.findIndex((g) => g.zoneId === 'blazing-swamp'),
    orderOk: realDropMagic66.groups.every((g, i) => {
      if (i === 0) return true
      const prev = realDropMagic66.zoneStats.get(realDropMagic66.groups[i - 1].zoneId).rating
      return prev >= realDropMagic66.zoneStats.get(g.zoneId).rating - 1e-9
    }),
    topIsMax: realDropMagic66.groups.every((g) => {
      if (g.zoneId === realDropMagic66.groups[0]?.zoneId) return true
      return (
        realDropMagic66.zoneStats.get(realDropMagic66.groups[0].zoneId).rating >=
        realDropMagic66.zoneStats.get(g.zoneId).rating - 1e-9
      )
    }),
  },
  realXpMagic66: {
    orderOk: realXpMagic66.groups.every((g, i) => {
      if (i === 0) return true
      const prev = realXpMagic66.zoneStats.get(realXpMagic66.groups[i - 1].zoneId).rating
      return prev >= realXpMagic66.zoneStats.get(g.zoneId).rating - 1e-9
    }),
  },
  bad: spotRatingBad,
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
  map: {
    вправо,
    влево: 1404 - (влево + сторона3),
    вниз,
    вверх: 799 - (вверх + сторона3),
    узкаяВправо,
    area: карта(1145, 799, 3).visibleArea(),
    стоMax: { tx: стоMax.tx, ty: стоMax.ty, base: сто.base },
    стоMin: { tx: стоMin.tx, ty: стоMin.ty },
  },
  split: {
    zoneIds: monsterZoneIds(splitMonster),
    counts: {
      z1: monsterZonePointCount(splitMonster, 'z1'),
      z2: monsterZonePointCount(splitMonster, 'z2'),
      z3: monsterZonePointCount(splitMonster, 'z3'),
    },
    inZone: {
      z1: monsterInZone(splitMonster, 'z1'),
      z2: monsterInZone(splitMonster, 'z2'),
      z3: monsterInZone(splitMonster, 'z3'),
    },
    pointZones: [0, 1, 2, 3].map((i) => monsterPointZone(splitMonster, i)),
    plainCounts: {
      z1: monsterZonePointCount({ zone: 'z1', pts: [[0, 0], [1, 1]] }, 'z1'),
      z2: monsterZonePointCount({ zone: 'z1', pts: [[0, 0], [1, 1]] }, 'z2'),
    },
    stats: statSplit,
  },
  real: {
    z11: zoneSummary(z11),
    z12: zoneSummary(z12),
    z13: zoneSummary(z13),
    amon: amonReal
      ? {
          zone: amonReal.zone,
          pointZones: amonReal.pointZones,
          counts: {
            z12: monsterZonePointCount(amonReal, z12),
            z13: monsterZonePointCount(amonReal, z13),
          },
          zoneIds: monsterZoneIds(amonReal),
        }
      : null,
    amonKin,
    spotsByZone,
  },
  reagent: reagentInfo,
  alchemy,
  selectionSplit,
  mapsSplit,
  spotNoCut,
  spotCap,
  spotSearchInfo,
  coverageInfo,
  penaltyInfo,
  spotRatingInfo,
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

// Карта: запас за край должен освобождать края из-под панелей-оверлеев
// (правая панель 356px + 12px отступа), но оставаться небольшим.
const запас = данные.map
правда('карта: за левый/правый край можно утащить на запас', запас.вправо > 0 && запас.влево > 0)
правда('карта: за верхний/нижний край можно утащить на запас', запас.вниз > 0 && запас.вверх > 0)
правда('карта: запас по горизонтали не меньше правой панели', запас.вправо >= 356 + 12 && запас.влево >= 356 + 12)
правда('карта: запас по горизонтали не больше 440px', запас.вправо <= 440 && запас.влево <= 440)
правда('карта: на узком десктопе край тоже выходит из-под панели', запас.узкаяВправо >= 356 + 12)
правда('карта: запас по вертикали не больше 220px', запас.вниз > 0 && запас.вниз <= 220 && запас.вверх > 0 && запас.вверх <= 220)
равно('карта: рабочая область — всё поле, без оглядки на панели', запас.area, {
  left: 0,
  right: 0,
  width: 1145,
  height: 799,
  cx: 572.5,
  cy: 399.5,
})
правда(
  'карта на 100%: от центра можно сдвинуть на запас, но не больше',
  запас.стоMax.tx > (1404 - запас.стоMax.base) / 2 &&
    запас.стоMax.tx <= (1404 - запас.стоMax.base) / 2 + 440 &&
    запас.стоMin.tx >= (1404 - запас.стоMax.base) / 2 - 440 &&
    запас.стоMax.ty > 0 &&
    запас.стоMin.ty < 0,
)

// Монстр с точками в нескольких локациях: помощники и статистика по зонам.
равно('мультизона: порядок локаций (основная первой)', данные.split.zoneIds, ['z3', 'z2'])
равно('мультизона: точки считаются по своей локации', данные.split.counts, { z1: 0, z2: 1, z3: 3 })
равно('мультизона: присутствие в локациях', данные.split.inZone, { z1: false, z2: true, z3: true })
равно('мультизона: локация каждой точки', данные.split.pointZones, ['z2', 'z3', 'z3', 'z3'])
равно('обычный монстр: все точки в основной локации', данные.split.plainCounts, { z1: 2, z2: 0 })
равно('статистика локаций: точки делятся между локациями', данные.split.stats, {
  z3: { n: 1, pts: 3, hourly: 18000, avg: 6000 },
  z2: { n: 2, pts: 3, hourly: 12000, avg: 4000 },
})

// Реальная модель farm.json: точки, монстры и пины разнесены по этажам.
равно('модель: 11-й этаж — 27 точек и 6 монстров', [данные.real.z11.pts, данные.real.z11.monsterIds.length], [27, 6])
равно('модель: 12-й этаж — 24 точки, включая Amon, Captain и Spirits', данные.real.z12, {
  pts: 24,
  monsterIds: [5074, 5075, 5076, 5080, 5081, 5082],
  pointIds: [5074, 5075, 5076, 5080, 5081, 5082],
})
равно('модель: 13-й этаж — 37 точек и 6 монстров', данные.real.z13, {
  pts: 37,
  monsterIds: [5077, 5078, 5079, 5080, 5081, 5082],
  pointIds: [5077, 5078, 5079, 5080, 5081, 5082],
})
равно('модель: Amon — 1 точка на 12-м, 3 на 13-м', данные.real.amon, {
  zone: 'tower-of-insolence-13th-floor',
  pointZones: [
    'tower-of-insolence-12th-floor',
    'tower-of-insolence-13th-floor',
    'tower-of-insolence-13th-floor',
    'tower-of-insolence-13th-floor',
  ],
  counts: { z12: 1, z13: 3 },
  zoneIds: ['tower-of-insolence-13th-floor', 'tower-of-insolence-12th-floor'],
})
равно('модель: Captain of the Guards и Spirits — по точке на 12-м и 13-м', данные.real.amonKin, {
  5081: {
    zone: 'tower-of-insolence-13th-floor',
    counts: { z12: 1, z13: 1 },
    zoneIds: ['tower-of-insolence-13th-floor', 'tower-of-insolence-12th-floor'],
    in12: true,
    in13: true,
  },
  5082: {
    zone: 'tower-of-insolence-13th-floor',
    counts: { z12: 1, z13: 1 },
    zoneIds: ['tower-of-insolence-13th-floor', 'tower-of-insolence-12th-floor'],
    in12: true,
    in13: true,
  },
})
равно('споты: фильтр 12-го этажа включает Amon, Captain и Spirits', данные.real.spotsByZone.z12, [
  5074, 5075, 5076, 5080, 5081, 5082,
])
равно('споты: фильтр 13-го этажа включает Amon и всех 13-х', данные.real.spotsByZone.z13, [5077, 5078, 5079, 5080, 5081, 5082])
правда('споты: поиск по этажу находит монстра с точками на двух этажах', данные.real.spotsByZone.search12 && данные.real.spotsByZone.search13)

равно(
  'Споты (Маг, 67): The Forbidden Gateway показывает всех 7 монстров без обрезки',
  данные.spotNoCut.forbiddenIds,
  [5031, 5032, 5033, 5034, 5035, 20670, 20671],
)
равно(
  'Споты (Маг, 67): группы включают все подходящие локации целиком',
  [
    данные.spotNoCut.forbiddenExpected,
    данные.spotNoCut.groups,
    данные.spotNoCut.totalGroups,
    данные.spotNoCut.shownRows,
    данные.spotNoCut.totalRows,
    данные.spotNoCut.truncated,
  ],
  [
    [5031, 5032, 5033, 5034, 5035, 20670, 20671],
    данные.spotNoCut.totalGroups,
    данные.spotNoCut.totalGroups,
    данные.spotNoCut.totalRows,
    данные.spotNoCut.totalRows,
    false,
  ],
)
равно(
  'Споты: локации отсортированы по всем своим монстрам (Маг, 67)',
  данные.spotNoCut.order,
  данные.spotNoCut.expectedOrder,
)
правда(
  'Споты: внутри локаций нет обрезки ни в одном режиме, метрике и уровне',
  данные.spotNoCut.bad.length === 0,
  данные.spotNoCut.bad.slice(0, 5).join('; '),
)

// Рейтинг локаций: метрика × соответствие урону, а не одно соответствие.
const рейтинг = данные.spotRatingInfo
равно(
  'Споты: рейтинг локаций в «Дроп + Маг» — метрика × соответствие (rzBoost выше rzRaw)',
  рейтинг.synthetic.dropMagicOrder,
  ['rzBoost', 'rzRaw', 'rzMid', 'rzLowDrop'],
)
равно(
  'Споты: в «Дроп + Все» локации идут по сырой метрике',
  рейтинг.synthetic.dropAllOrder,
  ['rzRaw', 'rzBoost', 'rzMid', 'rzLowDrop'],
)
равно(
  'Споты: при смене метрики на «Опыт + Маг» порядок считается по опыту × соответствию',
  рейтинг.synthetic.xpMagicOrder,
  ['rzMid', 'rzLowDrop', 'rzRaw', 'rzBoost'],
)
равно(
  'Споты: рейтинг локации равен avg × compat, а низкий дроп не спасает максимальный коэффициент',
  [
    рейтинг.synthetic.boostDropMagic,
    рейтинг.synthetic.rawDropMagic,
    рейтинг.synthetic.lowDropMagic,
  ],
  [
    { rating: 280, avg: 200, compat: 1.4 },
    { rating: 260, avg: 260, compat: 1 },
    { rating: 154, avg: 110, compat: 1.4 },
  ],
)
правда(
  'Споты (66, Маг): Blazing Swamp не первый по дропу, порядок рейтингов не растёт',
  рейтинг.realDropMagic66.top !== 'blazing-swamp' &&
    рейтинг.realDropMagic66.blazingIndex !== 0 &&
    рейтинг.realDropMagic66.orderOk &&
    рейтинг.realDropMagic66.topIsMax,
  JSON.stringify(рейтинг.realDropMagic66),
)
правда(
  'Споты (66, Маг): порядок локаций по опыту тоже не растёт сверху вниз',
  рейтинг.realXpMagic66.orderOk,
  JSON.stringify(рейтинг.realXpMagic66),
)
правда(
  'Споты: во всех метриках и режимах урона рейтинг равен avg × compat и отсортирован по убыванию',
  рейтинг.bad.length === 0,
  рейтинг.bad.slice(0, 5).join('; '),
)

равно(
  'Споты: лимит 250 режет только по целым локациям (8×30, девятая не влезает)',
  [
    данные.spotCap.limit,
    данные.spotCap.groupIds,
    данные.spotCap.rowsPerGroup,
    данные.spotCap.shownRows,
    данные.spotCap.totalRows,
    данные.spotCap.totalGroups,
    данные.spotCap.truncated,
  ],
  [
    250,
    ['sz0', 'sz1', 'sz2', 'sz3', 'sz4', 'sz5', 'sz6', 'sz7'],
    [30, 30, 30, 30, 30, 30, 30, 30],
    240,
    270,
    9,
    true,
  ],
)
равно(
  'Споты: большая первая локация не дробится даже сверх лимита',
  [
    данные.spotCap.oversizeGroups,
    данные.spotCap.oversizeShownRows,
    данные.spotCap.oversizeTotalRows,
    данные.spotCap.oversizeTruncated,
  ],
  [[['big', 260]], 260, 261, true],
)

// «Добавить моба» в «Просчитать спот»: пустой запрос — только выбранная
// локация, введённый запрос ищет по всем монстрам справочника.
const поиск = данные.spotSearchInfo
равно(
  'Просчитать спот: пустой запрос каталога — только монстры выбранной локации',
  поиск.emptyIds,
  поиск.expectedEmptyIds,
)
равно(
  'Просчитать спот: в каталоге выбранной локации нет чужих монстров',
  поиск.emptyHasAmon,
  false,
)
равно(
  'Просчитать спот: запрос ищет по всем локациям и находит Amon',
  поиск.amonIds,
  поиск.expectedAmonIds,
)
правда(
  'Просчитать спот: поиск находит монстров из других локаций',
  поиск.amonIds.includes(5080) &&
    поиск.amonZones.includes('tower-of-insolence-13th-floor') &&
    поиск.amonZones.includes('tower-of-insolence-11th-floor'),
  JSON.stringify(поиск.amonZones),
)
равно('Просчитать спот: поиск по id монстра', поиск.byId, [5080])
правда('Просчитать спот: поиск не зависит от регистра', поиск.caseInsensitive)

// Покрытие ценами рынка: авто-¼ NPC и архив не покрывают позицию, свежая
// продажа (включая «устаревшую», но не архивную) и явный сундучок — покрывают.
const покр = данные.coverageInfo
равно('Покрытие ценами: порог архива — 30 дней', покр.archiveDays, 30)
равно('Покрытие ценами: свежая продажа и явный сундучок покрывают, авто и архив — нет', покр.direct, {
  exactly30: false,
  justBefore30: true,
  stale20: true,
  explicitChestOld: true,
  autoNpc: false,
  noPrice: false,
  noDate: false,
})
равно(
  'Покрытие ценами: статусы позиций — авто ¼ NPC и архив не покрыты, свежие продажи и сундучок покрыты',
  покр.items,
  {
    fresh: { price: 1000, src: 'база пати', chest: null, covered: true },
    stale: { price: 2000, src: 'база пати', chest: null, covered: true },
    archive: { price: 3000, src: 'база пати', chest: null, covered: false },
    autoNpc: { price: 1000, src: '¼ NPC (авто)', chest: 'off', covered: false },
    chest: { price: 1000, src: 'сундучок', chest: 'on', covered: true },
    buyOnly: { price: 1000, src: '¼ NPC (авто)', chest: 'off', covered: false },
    noPrice: { price: null, src: null, chest: null, covered: false },
    justBeforeArchive: { price: 4000, src: 'база пати', chest: null, covered: true },
  },
)
равно(
  'Покрытие ценами: счётчик позиций монстра исключает авто ¼ NPC и архив',
  {
    lootN: покр.monster.lootN,
    pricedN: покр.monster.pricedN,
    cov: покр.monster.cov,
  },
  { lootN: 8, pricedN: 4, cov: 0.5 },
)
равно(
  'Покрытие ценами: выручка монстра по-прежнему считает авто и архивные цены',
  [
    покр.monster.dropM,
    покр.monster.adena,
    покр.monster.drop,
    покр.monster.spoil,
    покр.monster.total,
  ],
  [5000, 100, 5100, 16000, 21100],
)

// Штрафы уровня в «Спотах»: эффективные значения меняют порядок монстров,
// рейтинг локаций, статистику в час и соответствие урону.
const шт = данные.penaltyInfo
равно(
  'Штрафы уровня: эффективные опыт и выручка монстра считаются с штрафом',
  [шт.effA, шт.effB, шт.metricA],
  [
    { diff: 5, xpPct: 15, lootPct: 30, xp: 850, drop: 700 },
    { diff: 0, xp: 900, drop: 900 },
    [850, 700],
  ],
)
равно(
  'Штрафы уровня: штраф меняет порядок монстров по опыту и по дропу',
  [шт.xpOrder, шт.dropOrder, шт.xpGroupOrder, шт.dropGroupOrder],
  [[2, 1], [2, 1], ['zB', 'zA'], ['zB', 'zA']],
)
равно(
  'Штрафы уровня: статистика локаций в час считается по эффективным значениям',
  [
    шт.xpZoneStats.zA,
    шт.xpZoneStats.zB,
    шт.dropZoneStats.zA,
    шт.dropZoneStats.zB,
  ],
  [
    { n: 1, pts: 1, hourly: 51000, avg: 51000 },
    { n: 1, pts: 1, hourly: 54000, avg: 54000 },
    { avg: 42000 },
    { avg: 54000 },
  ],
)
правда(
  'Штрафы уровня: соответствие локации урону взвешивается с учётом штрафов',
  Math.abs(шт.compat.actual - шт.compat.expected) < 1e-9 &&
    Math.abs(шт.compat.actual - шт.compat.unweighted) > 1e-6,
  JSON.stringify(шт.compat),
)
равно(
  'Штрафы уровня: монстры с штрафом 50% и выше не попадают в подходящие споты',
  [шт.suitability.c, шт.suitability.d, шт.suitability.eligible],
  [true, false, [23]],
)
правда(
  'Штрафы уровня: у Blazing Swamp на 67-м уровне штрафы видны в списке и статистике',
  шт.real.inBlazing &&
    шт.real.penalizedXp > 0 &&
    шт.real.penalizedLoot > 0 &&
    шт.real.m5054?.xpPct === 15 &&
    шт.real.m5054?.lootPct === 30 &&
    Math.abs(шт.real.m5054.xp - 14994 * 0.85) < 1e-6 &&
    шт.real.statPts === шт.real.expectedPts &&
    шт.real.zoneAvg < шт.real.baseAvg &&
    Math.abs(шт.real.zoneAvg - шт.real.expectedAvg) < 1e-6 &&
    шт.real.groupRows === шт.real.filteredRows,
  JSON.stringify(шт.real),
)

// Reagent Carrier: грейд кеша по уровню, иконка в карточке и у пина.
равно('Reagent Cache: грейд по уровню на границах диапазонов', данные.reagent.boundaries, [
  [null, null],
  [19, null],
  [20, 'D'],
  [39, 'D'],
  [40, 'C'],
  [55, 'C'],
  [56, 'B'],
  [64, 'B'],
  [65, 'A'],
  [69, 'A'],
  [70, 'M'],
  [75, 'M'],
  [76, null],
])
равно('Reagent Cache: модель знает 247 носителей', данные.reagent.cached, 247)
равно('Reagent Cache: Lesser Succubus L20 — кеш D', данные.reagent.d, {
  id: 39455,
  name: 'Ashen Reagent Cache Tier D',
  icon: 'icons-mw/unrefined_reagent_box_d.png',
  tier: 'D',
  title: 'Reagent Carrier · Ashen Reagent Cache Tier D',
})
равно('Reagent Cache: Platinum Guardian Chief L74 — кеш M', данные.reagent.m, {
  id: 39459,
  name: 'Aetheric Reagent Cache Tier M',
  icon: 'icons-mw/unrefined_reagent_box_m.png',
  tier: 'M',
  title: 'Reagent Carrier · Aetheric Reagent Cache Tier M',
})
равно('Reagent Cache: без свойства, модели или подходящего уровня — null', {
  noSkill: данные.reagent.noSkill,
  noModel: данные.reagent.noModel,
  fakeNoData: данные.reagent.fakeNoData,
  noReagentFlag: данные.reagent.noReagentFlag,
  unknownTier: данные.reagent.unknownTier,
}, {
  noSkill: null,
  noModel: null,
  fakeNoData: null,
  noReagentFlag: null,
  unknownTier: null,
})
равно(
  'карта: круглая иконка Reagent Cache только у пинов носителей',
  данные.reagent.pinBadges,
  [
    {
      id: 20048,
      badge: {
        icon: 'icons-mw/unrefined_reagent_box_d.png',
        title: 'Reagent Carrier · Ashen Reagent Cache Tier D',
      },
    },
    { id: 5007, badge: null },
  ],
)
равно('Споты: порядок грейдов Reagent Cache — старший первым', данные.reagent.zoneOrder, [
  'M',
  'A',
  'B',
  'C',
  'D',
])
равно(
  'Споты: у Blazing Swamp две иконки — M (4 монстра) и A (1 монстр)',
  данные.reagent.zones.blazingSwamp,
  [
    {
      tier: 'M',
      count: 4,
      icon: 'icons-mw/unrefined_reagent_box_m.png',
      title: 'Reagent Carrier · Aetheric Reagent Cache Tier M · 4 монстра в споте',
    },
    {
      tier: 'A',
      count: 1,
      icon: 'icons-mw/unrefined_reagent_box_a.png',
      title: 'Reagent Carrier · Gilded Reagent Cache Tier A · 1 монстр в споте',
    },
  ],
)
равно(
  'Споты: у Plains of the Lizardmen — C (1) и D (2), старший грейд выше',
  данные.reagent.zones.lizardmen,
  [
    {
      tier: 'C',
      count: 1,
      icon: 'icons-mw/unrefined_reagent_box_c.png',
      title: 'Reagent Carrier · Argent Reagent Cache Tier C · 1 монстр в споте',
    },
    {
      tier: 'D',
      count: 2,
      icon: 'icons-mw/unrefined_reagent_box_d.png',
      title: 'Reagent Carrier · Ashen Reagent Cache Tier D · 2 монстра в споте',
    },
  ],
)
равно('Споты: у Tower 13 один грейд — M (4 монстра)', данные.reagent.zones.tower13, [
  {
    tier: 'M',
    count: 4,
    icon: 'icons-mw/unrefined_reagent_box_m.png',
    title: 'Reagent Carrier · Aetheric Reagent Cache Tier M · 4 монстра в споте',
  },
])
равно(
  'Споты: локация без носителей и неизвестная локация — без иконок кешей',
  [данные.reagent.zones.noCarriers, данные.reagent.zones.unknown],
  [[], []],
)
равно(
  'Споты: иконки грейдов есть у 121 локации (из них 11 с несколькими грейдами), счётчики сходятся с алхимией',
  [
    данные.reagent.zones.withGrades,
    данные.reagent.zones.multiGrade,
    данные.reagent.zones.bad,
    данные.reagent.zones.emptyBad,
  ],
  [121, 11, 0, 0],
)

// Алхимия: режим, простота, доля носителей, поток кешей, балл и порядок спотов.
const а = данные.alchemy
равно('Алхимия: режим добавлен к фильтру урона', а.modes, [
  ['all', 'Все'],
  ['phys', 'Физ'],
  ['magic', 'Маг'],
  ['kdl', 'КДЛ'],
  ['alchemy', 'Алхимия'],
])
правда(
  'Алхимия: простота всех монстров в диапазоне 0,6–1,4',
  а.simpleRange.min === 0.6 && а.simpleRange.max === 1.4,
)
равно(
  'Алхимия: spotMatch возвращает простоту монстра',
  [а.matchCarrier, а.matchNonCarrier],
  [а.simpleCarrier, а.simpleNonCarrier],
)
равно(
  'Алхимия: неизвестный респаун оценивается 30 с (≈)',
  [а.unknownRespawn, а.flow5081, а.est5081, а.est5079, а.flow5079],
  [30, 120, true, false, 182.49],
)
равно('Алхимия: у монстра без Reagent Carrier потока кешей нет', а.flowNonCarrier, 0)
равно(
  'Алхимия: зон с носителями 121, формулы доли и балла согласованы',
  [а.zones.carriersCount, а.zones.bad],
  [121, 0],
)
равно('Алхимия: Black Rock Hill — 100% носителей, без оценки', а.zones.blackRock, {
  zoneId: 'black-rock-hill',
  monsters: 1,
  carriers: 1,
  share: 1,
  pts: 32,
  carrierPts: 32,
  flow: 7680,
  effFlow: 7680,
  simple: 1.2136,
  score: 9320.45,
  estimatedFlow: false,
  estimatedSimple: false,
  estimated: false,
})
равно('Алхимия: The Ant Nest — доля 3 из 11 монстров, 175 точек носителей', а.zones.antNest, {
  zoneId: 'the-ant-nest',
  monsters: 11,
  carriers: 3,
  share: 0.2727,
  pts: 658,
  carrierPts: 175,
  flow: 27440,
  effFlow: 7483.64,
  simple: 1.0652,
  score: 7971.94,
  estimatedFlow: false,
  estimatedSimple: false,
  estimated: false,
})
равно(
  'Алхимия: Blackbanner Camp — доля 6 из 26 монстров, а не по точкам',
  а.zones.blackbanner,
  {
    zoneId: 'ancient-battleground-blackbanner-camp',
    monsters: 26,
    carriers: 6,
    share: 0.2308,
    pts: 1011,
    carrierPts: 451,
    flow: 15955.64,
    effFlow: 3682.07,
    simple: 1.1697,
    score: 4306.86,
    estimatedFlow: false,
    estimatedSimple: false,
    estimated: false,
  },
)
равно('Алхимия: Tower 13 — респаун без данных оценивается (≈)', а.zones.tower13, {
  zoneId: 'tower-of-insolence-13th-floor',
  monsters: 6,
  carriers: 4,
  share: 0.6667,
  pts: 37,
  carrierPts: 16,
  flow: 444.09,
  effFlow: 296.06,
  simple: 0.9282,
  score: 274.79,
  estimatedFlow: true,
  estimatedSimple: true,
  estimated: true,
})
равно('Алхимия: сравнение локаций — балл, при равенстве точки носителей', а.compare, {
  higherScoreFirst: true,
  tieMorePtsFirst: true,
  tieSame: true,
})
правда(
  'Алхимия: в списке есть и носители, и обычные монстры спота',
  а.list.len75 > 0 && а.list.nonCarriers75 > 0,
)
правда('Алхимия: в списке только локации с Reagent Carrier', а.list.onlyCarrierZones)
правда(
  'Алхимия: первым идёт носитель из лучшей локации',
  а.list.topReagent && а.list.topInBestZone,
)
правда('Алхимия: локации идут по убыванию балла', а.list.singleOrder)
равно(
  'Алхимия: 12-й этаж Tower — 4 носителя выше обычных монстров, все 6 на месте',
  а.list.z12Ids,
  [5076, 5082, 5081, 5080, 5075, 5074],
)
равно('Алхимия: фильтр локации без носителей даёт пустой список', а.list.noCarrierZone, 0)
правда(
  'Алхимия: при 40-м уровне обычные монстры тоже остаются в списке',
  а.list.nonCarriers40 > 0,
)

// Раздельный выбор: один и тот же монстр на разных этажах — разные карточки и пины.
const выбор = данные.selectionSplit
равно('выбор спота: зона монстра сохраняется как указана (12-й этаж)', выбор.keep12?.fromZone, 'tower-of-insolence-12th-floor')
равно('выбор спота: зона монстра сохраняется как указана (13-й этаж)', выбор.keep13?.fromZone, 'tower-of-insolence-13th-floor')
равно('выбор спота: старая запись без зоны открывается в основной локации', выбор.normalizeMissing?.fromZone, 'tower-of-insolence-13th-floor')
правда('выбор спота: карточка 12-го этажа видна при фильтре 12-го', выбор.filter12ok?.fromZone === 'tower-of-insolence-12th-floor')
равно('выбор спота: карточка 13-го этажа скрыта при фильтре 12-го', выбор.filter12other, null)
правда('выбор спота: карточка 13-го этажа видна при фильтре 13-го', выбор.filter13ok?.fromZone === 'tower-of-insolence-13th-floor')
равно('выбор спота: карточка 12-го этажа скрыта при фильтре 13-го', выбор.filter13other, null)
равно('выбор спота: несуществующая зона откатывается к основной', выбор.staleZone?.fromZone, 'tower-of-insolence-13th-floor')
равно('выбор локации: устаревшая зона монстра заменяется основной', выбор.zonesStale?.fromZone, 'tower-of-insolence-13th-floor')
равно('выбор предмета: зона монстра сохраняется, если она валидна', выбор.itemsKeep?.fromZone, 'tower-of-insolence-12th-floor')
равно('выбор предмета: чужая зона у выбранного монстра сбрасывается', выбор.itemsStale?.fromZone, undefined)
правда('выбор: ключи монстра на разных этажах различаются', выбор.key12 !== выбор.key13)
равно('локация выбора монстра: 12-й, 13-й и откаты', выбор.zoneOf, {
  z12: 'tower-of-insolence-12th-floor',
  z13: 'tower-of-insolence-13th-floor',
  z11: 'tower-of-insolence-13th-floor',
  none: 'tower-of-insolence-13th-floor',
  unknown: 'tower-of-insolence-13th-floor',
})

const кары = данные.mapsSplit
равно('карта спотов: выбран Amon на 12-м — активен только пин 12-го', кары.active12, ['tower-of-insolence-12th-floor'])
равно('карта спотов: выбран Amon на 13-м — активен только пин 13-го', кары.active13, ['tower-of-insolence-13th-floor'])
равно('карта спотов: без фильтра у Amon два пина (13-й и 12-й)', кары.pins12, [
  'tower-of-insolence-13th-floor',
  'tower-of-insolence-12th-floor',
])
равно('карта спотов: с фильтром 12-го у Amon только пин 12-го', кары.pinsFiltered, ['tower-of-insolence-12th-floor'])
равно('карта спотов: выбран Amon на 12-м — активен только пин 12-го в фильтре', кары.activeFiltered, ['tower-of-insolence-12th-floor'])
равно('карта спотов: подсветка только точек выбранного этажа', [кары.highlights12, кары.highlights13], [1, 3])
равно('карта спотов: центрирование только на точки выбранного этажа', [кары.fit12, кары.fit13], [1, 3])
правда(
  'карта спотов: ключ центрирования различает этажи',
  кары.fitKey12 === 'sp:5080:tower-of-insolence-12th-floor' &&
    кары.fitKey13 === 'sp:5080:tower-of-insolence-13th-floor',
)
равно('карта спотов: пилюля точек считает выбранный этаж', [кары.pill12, кары.pill13], [
  '1 · ' + кары.zoneNames.z12,
  '3 · ' + кары.zoneNames.z13,
])
равно('карта спотов: клик по пину передаёт его этаж', кары.spotsPicked, [
  [5080, 'tower-of-insolence-13th-floor'],
  [5080, 'tower-of-insolence-12th-floor'],
])
правда('карта предметов: предмет с Amon найден', кары.amonItemId != null)
равно('карта предметов: выбран Amon на 12-м — активен только пин 12-го', кары.itemsActive, ['tower-of-insolence-12th-floor'])
равно('карта предметов: подсветка и пилюля только по 12-му этажу', [кары.itemsHighlights, кары.itemsPill], [1, '1 · ' + кары.zoneNames.z12])
правда('карта предметов: клик по пину передаёт его этаж', JSON.stringify(кары.itemsPicked) === JSON.stringify([
  [5080, 'tower-of-insolence-13th-floor'],
  [5080, 'tower-of-insolence-12th-floor'],
]))
равно('карта локаций: выбран Amon на 12-м — активен только пин 12-го', кары.zonesActive, ['tower-of-insolence-12th-floor'])
равно('карта локаций: подсветка только точек 12-го этажа', кары.zonesHighlights, 1)
правда('карта локаций: ключ центрирования по выбранному этажу', кары.zonesFitKey === 'znm:5080:tower-of-insolence-12th-floor')
равно('карта локаций: клик по пину передаёт этаж', кары.zonesPicked, [[5080, 'tower-of-insolence-12th-floor']])

/* --------------------------------------------------- вёрстка шапки спота */

const farmList = readFileSync(new URL('../src/components/farm/FarmList.tsx', import.meta.url), 'utf8')
const farmCss = readFileSync(new URL('../src/farm.css', import.meta.url), 'utf8')
const statsRule = farmCss.match(/\.ex-spot-zone-stats\s*\{([^}]*)\}/)?.[1] ?? ''
правда(
  'споты: подписи метрик сокращены до «в час»',
  farmList.includes("'опыт / в час'") &&
    farmList.includes("'выручка / в час'") &&
    farmList.includes('/ в час`') &&
    !farmList.includes('точка в час'),
)
правда(
  'споты: список не режет spotList до группировки',
  !farmList.includes('spotList.slice(0, LIST_LIMIT)') &&
    farmList.includes('buildSpotGroups(') &&
    farmList.includes('Показаны первые'),
)
правда(
  'споты: шапка локации показывает рейтинг метрики с поправкой на урон',
  farmList.includes('stats?.rating') &&
    farmList.includes('metric.fmt(rating)') &&
    farmList.includes('×${damageShort}/ч'),
)
правда(
  'споты: колонка статистики вмещает «выручка / в час» и не залезает на локацию',
  /width:\s*132px/.test(statsRule) && /min-width:\s*132px/.test(statsRule),
  statsRule.trim(),
)
const sumCountRule =
  farmCss.match(/\.ex-spot-zone-sum,\s*\.farm-view \.ex-spot-zone-cnt\s*\{([^}]*)\}/)?.[1] ?? ''
const compatRule = farmCss.match(/\.ex-spot-zone-compat\s*\{([^}]*)\}/)?.[1] ?? ''
правда(
  'споты: строки статистики ограничены шириной колонки',
  /max-width:\s*100%/.test(sumCountRule) && /max-width:\s*100%/.test(compatRule),
)

if (ошибки.length) {
  console.error(`ПРОВАЛЕНО ${ошибки.length} из ${пройдено}:`)
  for (const ошибка of ошибки) console.error('  ✗ ' + ошибка)
  process.exit(1)
}
console.log(`ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (${пройдено})`)
