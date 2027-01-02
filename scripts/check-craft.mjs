/**
 * Проверка расчёта крафтов в мастерской рынка.
 *
 * Выход рецепта не всегда равен единице: если рецепт даёт 5 штук, то на 10
 * нужных ингредиентов хватает двух попыток, а не десяти. Ошибка здесь
 * незаметна на рецептах с выходом 1 и ломает все зависимые числа — крафты,
 * закупку, адену и стоимость.
 *
 * Модель собирается на маленьком синтетическом рынке:
 *   A (×1) ← B ×1
 *   B (×5) ← C ×1
 *   C (×1) ← D ×2
 *   E (×1) ← B ×1
 */
import { build } from 'esbuild'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const ТЕСТ = `
import {
  buildCraftModel,
  buildRoute,
  clampCraftCount,
  scaleTree,
  treeStats,
} from '@/components/MarketCraft.tsx'

let пройдено = 0
const ошибки: string[] = []

const равно = (подпись: string, получили: unknown, ждём: unknown) => {
  пройдено++
  const a = JSON.stringify(получили)
  const b = JSON.stringify(ждём)
  if (a !== b) ошибки.push(подпись + '\\n      получили: ' + a + '\\n      ждём:     ' + b)
}

const ссылка = (id: number, name: string, amount = 1) => ({
  id, name, grade: 'C', icon: null, url: null, amount, kind: 'material',
})
const ссылкаРецепта = (id: number, name: string) => ({
  id, name, grade: 'NG', icon: null, url: null, amount: 1,
})
const рецепт = (
  id: number,
  name: string,
  amount: number,
  ingredients: ReturnType<typeof ссылка>[],
) => ({
  level: 1, mp: 10, successRate: 100,
  result: { id, name, grade: 'C', icon: null, url: null, amount },
  ingredients,
})
const предмет = (id: number, name: string, recipe: unknown = null) => ({
  id, name, kind: recipe ? 'recipe' : 'material', grade: 'C', recipe,
})

const items = [
  { id: 1, name: 'A', kind: 'material', grade: 'C' },
  { id: 2, name: 'B', kind: 'material', grade: 'C' },
  { id: 3, name: 'C', kind: 'material', grade: 'C' },
  { id: 4, name: 'D', kind: 'material', grade: 'C' },
  { id: 5, name: 'E', kind: 'material', grade: 'C' },
  предмет(101, 'Recipe: A', рецепт(1, 'A', 1, [ссылка(2, 'B', 1)])),
  предмет(102, 'Recipe: B', рецепт(2, 'B', 5, [ссылка(3, 'C', 1)])),
  предмет(103, 'Recipe: C', рецепт(3, 'C', 1, [ссылка(4, 'D', 2)])),
  предмет(105, 'Recipe: E', рецепт(5, 'E', 1, [ссылка(2, 'B', 1)])),
  {
    id: 6,
    name: 'Sealed Test',
    kind: 'base',
    top: 'equipment',
    group: 'Броня',
    grade: 'A',
    unseal: {
      a: 10, b: 20, adena: 300000,
      alternative: { catalyst: 2, adena: 350000 },
    },
  },
  {
    id: 7,
    name: 'Sealed Bundle',
    kind: 'base',
    top: 'equipment',
    group: 'Броня',
    grade: 'A',
    unseal: { a: 10, b: 20, adena: 300000 },
  },
  предмет(106, 'Recipe: Sealed Test', рецепт(6, 'Sealed Test', 1, [ссылка(4, 'D', 2)])),
  предмет(107, 'Recipe: Sealed Bundle', рецепт(7, 'Sealed Bundle', 3, [ссылка(4, 'D', 2)])),
  {
    id: 8,
    name: 'A Sword',
    kind: 'base',
    top: 'equipment',
    group: 'Оружие',
    grade: 'A',
  },
  {
    id: 9,
    name: 'B Ring',
    kind: 'base',
    top: 'equipment',
    group: 'Бижутерия',
    grade: 'B',
  },
  {
    id: 10,
    name: 'C Sword',
    kind: 'base',
    top: 'equipment',
    group: 'Оружие',
    grade: 'C',
  },
  {
    id: 11,
    name: 'A Soulshot',
    kind: 'base',
    top: 'consumable',
    group: 'Соски',
    grade: 'A',
  },
  предмет(108, 'Recipe: A Sword(60%)', рецепт(8, 'A Sword', 1, [ссылкаРецепта(108, 'Recipe: A Sword(60%)'), ссылка(4, 'D', 2)])),
  предмет(109, 'Recipe: B Ring', рецепт(9, 'B Ring', 1, [ссылкаРецепта(109, 'Recipe: B Ring'), ссылка(4, 'D', 1)])),
  предмет(110, 'Recipe: C Sword', рецепт(10, 'C Sword', 1, [ссылкаРецепта(110, 'Recipe: C Sword'), ссылка(4, 'D', 1)])),
  предмет(111, 'Recipe: A Soulshot', рецепт(11, 'A Soulshot', 1, [ссылкаРецепта(111, 'Recipe: A Soulshot'), ссылка(4, 'D', 1)])),
]
const model = buildCraftModel({ items } as any)

/* --- Дерево A ×10: B нужно 10, но при выходе 5 это 2 крафта, не 10 --- */
const statsA10 = treeStats(model.getTree(101)!.root, 10)
равно('A ×10: крафтов 10 (A) + 2 (B) + 2 (C)', statsA10.crafts, 14)
равно('A ×10: D нужно 4', [...statsA10.leaves.values()].map((row) => row.amount), [4])
равно('A ×10: рецептов в дереве 3', statsA10.recipeIds.size, 3)

const scaledA10 = scaleTree(model.getTree(101)!.root, 10)
const scaledB = scaledA10.children.find((node) => node.id === 2)!
равно('A ×10: B нужно 10, крафтов 2', [scaledB.amount, scaledB.crafts], [10, 2])
const scaledC = scaledB.children.find((node) => node.id === 3)!
равно('A ×10: C нужно 2, крафтов 2', [scaledC.amount, scaledC.crafts], [2, 2])
const scaledD = scaledC.children.find((node) => node.id === 4)!
равно('A ×10: D нужно 4', scaledD.amount, 4)

/* --- Выход 1 по-прежнему даёт один крафт на одну штуку --- */
const statsC5 = treeStats(model.getTree(103)!.root, 5)
равно('C ×5 (выход 1): крафтов 5, D ×10', [statsC5.crafts, statsC5.leaves.get(4)?.amount], [5, 10])

/* --- Выход у корня: B ×2 даёт 10 штук, C нужно 2, крафтов 2 --- */
const statsB2 = treeStats(model.getTree(102)!.root, 2)
равно('B ×2 (выход 5): крафтов 4, D ×4', [statsB2.crafts, statsB2.leaves.get(4)?.amount], [4, 4])
равно('B ×2: корень на выходе 10', scaleTree(model.getTree(102)!.root, 2).amount, 10)

/* --- Маршрут плана из одного предмета --- */
const routeOne = buildRoute([{ recipeId: 101, count: 10 }], model.getTree)
равно('маршрут A ×10: 14 крафтов, D ×4', [routeOne.stats.crafts, routeOne.stats.leaves.get(4)?.amount], [14, 4])
равно(
  'маршрут A ×10: слой 1 — B ×10, 2 крафта',
  [routeOne.tiers.get(1)!.get(2)!.amount, routeOne.tiers.get(1)!.get(2)!.crafts],
  [10, 2],
)
равно(
  'маршрут A ×10: слой 2 — C ×2, 2 крафта',
  [routeOne.tiers.get(2)!.get(3)!.amount, routeOne.tiers.get(2)!.get(3)!.crafts],
  [2, 2],
)

/* --- Два корня делят B на одном слое: 1 + 1 = 2 → ceil(2 / 5) = 1 крафт --- */
const routeTwo = buildRoute(
  [
    { recipeId: 101, count: 1 },
    { recipeId: 105, count: 1 },
  ],
  model.getTree,
)
равно(
  'два корня: общий B нужно 2, крафтов 1',
  [routeTwo.tiers.get(1)!.get(2)!.amount, routeTwo.tiers.get(1)!.get(2)!.crafts],
  [2, 1],
)
равно(
  'два корня: C из одного крафта B нужно 1 (не 2)',
  [routeTwo.tiers.get(2)!.get(3)!.amount, routeTwo.tiers.get(2)!.get(3)!.crafts, routeTwo.stats.leaves.get(4)?.amount],
  [1, 1, 2],
)
равно('два корня: крафтов 2 (корни) + 1 (B) + 1 (C) = 4', routeTwo.stats.crafts, 4)
равно('два корня: шагов 2 (корни) + 2 (слои) = 4', routeTwo.steps, 4)

/* --- распечатка запечатанного A-предмета --- */
const byId = new Map(items.map((item) => [item.id, item]))
const getItem = (id: number) => (byId.get(id) as any) ?? null
const routeUnsealOff = buildRoute(
  [{ recipeId: 106, count: 2 }],
  model.getTree,
  getItem,
)
равно(
  'без отметки распечатки слоя нет',
  [routeUnsealOff.unseals.length, routeUnsealOff.unsealTotals.a, routeUnsealOff.unsealTotals.adena],
  [0, 0, 0],
)
const routeUnseal = buildRoute(
  [{ recipeId: 106, count: 2, unseal: true }],
  model.getTree,
  getItem,
)
равно(
  'распечатка ×2: один предмет и итоги',
  [
    routeUnseal.unseals.length,
    routeUnseal.unseals[0].units,
    routeUnseal.unseals[0].a,
    routeUnseal.unseals[0].b,
    routeUnseal.unseals[0].adena,
  ],
  [1, 2, 20, 40, 600000],
)
равно(
  'распечатка: итоги и дополнительный шаг',
  [routeUnseal.unsealTotals, routeUnseal.steps - routeUnsealOff.steps],
  [{ a: 20, b: 40, catalyst: 0, adena: 600000 }, 1],
)
равно('распечатка: ключ привязан к рецепту', routeUnseal.unseals[0].recipeId, 106)
const routeUnsealBundle = buildRoute(
  [{ recipeId: 107, count: 2, unseal: true }],
  model.getTree,
  getItem,
)
равно(
  'распечатка с выходом ×3: 2 крафта = 6 предметов',
  [
    routeUnsealBundle.unseals[0].units,
    routeUnsealBundle.unseals[0].a,
    routeUnsealBundle.unseals[0].b,
    routeUnsealBundle.unseals[0].adena,
  ],
  [6, 60, 120, 1800000],
)
const routeUnsealBoth = buildRoute(
  [
    { recipeId: 106, count: 2, unseal: true },
    { recipeId: 107, count: 1, unseal: true },
  ],
  model.getTree,
  getItem,
)
равно(
  'распечатка двух предметов: общие итоги',
  routeUnsealBoth.unsealTotals,
  { a: 50, b: 100, catalyst: 0, adena: 1500000 },
)
const routeUnsealAlchemy = buildRoute(
  [{ recipeId: 106, count: 2, unseal: true, unsealKind: 'alchemy' }],
  model.getTree,
  getItem,
)
равно(
  'распечатка алхимией ×2: катализатор и адена, без кристаллов',
  [
    routeUnsealAlchemy.unseals[0].variant,
    routeUnsealAlchemy.unseals[0].units,
    routeUnsealAlchemy.unseals[0].a,
    routeUnsealAlchemy.unseals[0].b,
    routeUnsealAlchemy.unseals[0].catalyst,
    routeUnsealAlchemy.unseals[0].adena,
  ],
  ['alchemy', 2, 0, 0, 4, 700000],
)
равно(
  'распечатка алхимией: общие итоги',
  routeUnsealAlchemy.unsealTotals,
  { a: 0, b: 0, catalyst: 4, adena: 700000 },
)
const routeUnsealFallback = buildRoute(
  [{ recipeId: 107, count: 1, unseal: true, unsealKind: 'alchemy' }],
  model.getTree,
  getItem,
)
равно(
  'распечатка без альтернативы: выбор алхимии падает на кристаллы',
  [
    routeUnsealFallback.unseals[0].variant,
    routeUnsealFallback.unseals[0].catalyst,
    routeUnsealFallback.unseals[0].a,
    routeUnsealFallback.unseals[0].b,
  ],
  ['crystals', 0, 30, 60],
)
const routeUnsealMixed = buildRoute(
  [
    { recipeId: 106, count: 1, unseal: true, unsealKind: 'alchemy' },
    { recipeId: 107, count: 1, unseal: true },
  ],
  model.getTree,
  getItem,
)
равно(
  'распечатка смешанная: кристаллы, катализатор и адена вместе',
  routeUnsealMixed.unsealTotals,
  { a: 30, b: 60, catalyst: 2, adena: 1250000 },
)

/* --- рецепт в ингредиентах только у A/B оружия, брони и бижутерии --- */
const hasRecipeNode = (tree: ReturnType<typeof model.getTree>) =>
  Boolean(
    tree &&
      tree.root.children.some(
        (node) => node.kind === 'recipe' && node.id === tree.recipe.id,
      ),
  )
const treeAWeapon = model.getTree(108)!
const treeBRing = model.getTree(109)!
const treeCSword = model.getTree(110)!
const treeConsumable = model.getTree(111)!
равно(
  'A-оружие: рецепт есть в ингредиентах',
  [hasRecipeNode(treeAWeapon), treeAWeapon.recipe.ingredientCount, treeAWeapon.recipe.ingredients.length],
  [true, 2, 2],
)
равно(
  'B-бижутерия: рецепт есть в ингредиентах',
  [hasRecipeNode(treeBRing), treeBRing.recipe.ingredientCount],
  [true, 2],
)
равно(
  'C-оружие: рецепт убран из ингредиентов',
  [hasRecipeNode(treeCSword), treeCSword.recipe.ingredientCount, treeCSword.root.children.length],
  [false, 1, 1],
)
равно(
  'A-соски: рецепт убран из ингредиентов',
  [hasRecipeNode(treeConsumable), treeConsumable.recipe.ingredientCount],
  [false, 1],
)
const statsAWeapon = treeStats(treeAWeapon.root, 3)
равно(
  'A-оружие ×3: рецепт нужен ×3, D ×6, в ресурсы не входит',
  [statsAWeapon.recipeNeeds.get(108)?.amount, statsAWeapon.leaves.get(4)?.amount, statsAWeapon.leaves.has(108)],
  [3, 6, false],
)
const scaledAWeapon = scaleTree(treeAWeapon.root, 3)
равно(
  'A-оружие ×3: в дереве рецепт ×3',
  scaledAWeapon.children.find((node) => node.kind === 'recipe')?.amount,
  3,
)
равно(
  'B-бижутерия ×2: рецепт нужен ×2',
  treeStats(treeBRing.root, 2).recipeNeeds.get(109)?.amount,
  2,
)
const statsCSword = treeStats(treeCSword.root, 3)
равно(
  'C-оружие ×3: рецептов в закупке нет',
  [statsCSword.recipeNeeds.size, [...statsCSword.leaves.keys()]],
  [0, [4]],
)
равно(
  'A-соски ×2: рецептов в закупке нет',
  treeStats(treeConsumable.root, 2).recipeNeeds.size,
  0,
)
const routeRecipeNeeds = buildRoute(
  [
    { recipeId: 108, count: 2 },
    { recipeId: 109, count: 1 },
    { recipeId: 110, count: 3 },
  ],
  model.getTree,
  getItem,
)
равно(
  'маршрут: в списке закупки только рецепты A/B предметов с количеством',
  [...routeRecipeNeeds.stats.recipeNeeds.values()]
    .map((node) => [node.id, node.amount])
    .sort((a, b) => Number(a[0]) - Number(b[0])),
  [[108, 2], [109, 1]],
)
равно(
  'A-броня без ссылки рецепта в данных получает рецепт в закупке',
  buildRoute([{ recipeId: 106, count: 2 }], model.getTree, getItem)
    .stats.recipeNeeds.get(106)?.amount,
  2,
)

/* --- количество крафтов 1..9999 --- */
равно(
  'количество крафтов ограничено 1..9999',
  [clampCraftCount(0), clampCraftCount(-5), clampCraftCount(5), clampCraftCount(10000), clampCraftCount(12.9)],
  [1, 1, 5, 9999, 12],
)

export default { пройдено, ошибки }
`

const папка = mkdtempSync(join(tmpdir(), 'крафт-'))
const вход = join(папка, 'тест.mts')
const выход = join(папка, 'тест.mjs')
writeFileSync(вход, ТЕСТ, 'utf8')

try {
  await build({
    entryPoints: [вход],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    jsx: 'automatic',
    outfile: выход,
    logLevel: 'silent',
    define: { 'import.meta.env.BASE_URL': '"/"' },
    alias: { '@': new URL('../src', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1') },
  })
  const модуль = await import(pathToFileURL(выход).href)
  const { пройдено, ошибки } = модуль.default
  if (ошибки.length) {
    console.error(`ПРОВАЛЕНО ${ошибки.length} из ${пройдено}:`)
    for (const о of ошибки) console.error('  ✗ ' + о)
    process.exit(1)
  }
  console.log(`ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (${пройдено})`)
} finally {
  rmSync(папка, { recursive: true, force: true })
}
