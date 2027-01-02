/**
 * Проверка времени и цен рынка.
 *
 * Цена хранится моментом (epoch-ms), а показывается в поясе пользователя —
 * так же, как время в расписании и рейдах. Ошибка здесь не роняет сохранение,
 * но история цен начинает путать дни и «последнее обновление» врёт.
 *
 * Пояс передаётся в формат явно, поэтому проверка не зависит от часов машины.
 */
import { build } from 'esbuild'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const ТЕСТ = `
import {
  ALL_EQUIPMENT_KIND_TABS,
  KIND_TABS,
  cheaperUnsealOption,
  createEffectivePriceResolver,
  formatAge,
  formatDate,
  formatDateTime,
  parsePrice,
  staleOf,
  unsealAlternativeInAdena,
  unsealCostInAdena,
} from '@/lib/market.ts'

let пройдено = 0
const ошибки: string[] = []

const равно = (подпись: string, получили: unknown, ждём: unknown) => {
  пройдено++
  const a = JSON.stringify(получили)
  const b = JSON.stringify(ждём)
  if (a !== b) ошибки.push(подпись + '\\n      получили: ' + a + '\\n      ждём:     ' + b)
}

const правда = (подпись: string, условие: boolean) => {
  пройдено++
  if (!условие) ошибки.push(подпись)
}

/* ---------------------------------------------------------- время в поясе */

/* 10 января 2026, 20:30 UTC: в Москве ещё 23:30, во Владивостоке уже 06:30. */
const МОМЕНТ = Date.UTC(2026, 0, 10, 20, 30)

равно('дата в поясе пользователя', formatDate(МОМЕНТ, 'Europe/Moscow'), '10 янв. 26')
равно('восточный пояс переводит дату на следующие сутки', formatDate(МОМЕНТ, 'Asia/Vladivostok'), '11 янв. 26')
равно('время в поясе пользователя', formatDateTime(МОМЕНТ, 'Europe/Moscow'), '10.01.26, 23:30')
равно('восточный пояс показывает своё время', formatDateTime(МОМЕНТ, 'Asia/Vladivostok'), '11.01.26, 06:30')
равно('пустая цена показывает прочерк', formatDate(null), '—')
равно('битое время показывает прочерк', formatDateTime(0), '—')

/* -------------------------------------------------------------- свежесть */

const сутки = 86_400_000
const история = [{ id: 'a', price: 10, at: МОМЕНТ }]
const свежая = staleOf(1, () => история, МОМЕНТ + 6 * сутки)
равно('свежесть считается в сутках', Math.floor(свежая.days ?? -1), 6)
равно('шесть суток — ещё не устарело', свежая.group, 'fresh')
равно('без цены свежести нет', staleOf(1, () => [], МОМЕНТ).group, 'none')
равно('возраст словами', formatAge(1), '1 день')
равно('возраст во множественном числе', formatAge(3), '3 дня')

/* ------------------------------------------------------------------ цены */

равно('цена с k', parsePrice('1.5k'), 1500)
равно('цена с kk', parsePrice('1,25kk'), 1250000)
равно('цена с пробелами', parsePrice('1 250 000'), 1250000)
равно('ноль не цена', parsePrice(0), null)
равно('пустая строка не цена', parsePrice(''), null)
равно('цена сверх потолка обрезается', parsePrice('9999999999999'), 999_999_999_999)

/* ------------------------------------------------- эффективная цена ресурса */

const предмет = (id: number, name: string, recipe: any = null, variants: any[] = []) =>
  ({ id, name, kind: recipe ? 'material' : 'material', grade: 'NG', recipe, recipeVariants: variants }) as any
const рецепт = (
  результат: [number, string],
  ингредиенты: [number, string, number][],
  opts: { chance?: number; amount?: number } = {},
) => ({
  level: 1,
  mp: 10,
  successRate: opts.chance ?? 100,
  ingredients: ингредиенты.map(([id, name, amount]) => ({
    id,
    name,
    grade: null,
    icon: null,
    url: null,
    amount,
  })),
  result: {
    id: результат[0],
    name: результат[1],
    grade: null,
    icon: null,
    url: null,
    amount: opts.amount ?? 1,
  },
})

const руда = предмет(1, 'Руда')
const уголь = предмет(2, 'Уголь')
const слиток = предмет(3, 'Слиток', рецепт([3, 'Слиток'], [[1, 'Руда', 2], [2, 'Уголь', 3], [57, 'Adena', 50]]))
const дешёвый = предмет(4, 'Дешёвый', рецепт([4, 'Дешёвый'], [[1, 'Руда', 1]]))
const редкий = предмет(5, 'Редкий', рецепт([5, 'Редкий'], [[3, 'Слиток', 2]], { chance: 50, amount: 2 }))
const рецептПредмет = предмет(6, 'Рецепт: Слиток', рецепт([3, 'Слиток'], [[1, 'Руда', 1]]))
const циклА = предмет(7, 'Цикл А', рецепт([7, 'Цикл А'], [[8, 'Цикл Б', 1], [1, 'Руда', 1]]))
const циклБ = предмет(8, 'Цикл Б', рецепт([8, 'Цикл Б'], [[7, 'Цикл А', 1]]))
const дыра = предмет(9, 'Дыра', рецепт([9, 'Дыра'], [[999, 'Неизвестно', 1]]))
const все = [руда, уголь, слиток, дешёвый, редкий, рецептПредмет, циклА, циклБ, дыра]
const поId = new Map(все.map((i) => [i.id, i]))
const цены: Record<number, number> = { 1: 100, 2: 40, 3: 1000 }
const эффективная = createEffectivePriceResolver(поId, (id) => цены[id] ?? null)

равно('без рецепта берётся рыночная цена', эффективная(руда), {
  price: 100,
  mode: 'buy',
  marketPrice: 100,
  craftPrice: null,
})
равно('без своей цены берётся стоимость крафта', эффективная(дешёвый), {
  price: 100,
  mode: 'craft',
  marketPrice: null,
  craftPrice: 100,
})
равно('крафт дешевле рынка — берём крафт', эффективная(слиток), {
  price: 370,
  mode: 'craft',
  marketPrice: 1000,
  craftPrice: 370,
})
цены[3] = 300
const эффективная2 = createEffectivePriceResolver(поId, (id) => цены[id] ?? null)
равно('рынок дешевле крафта — берём рынок', эффективная2(слиток), {
  price: 300,
  mode: 'buy',
  marketPrice: 300,
  craftPrice: 370,
})
цены[5] = 500
const эффективная3 = createEffectivePriceResolver(поId, (id) => цены[id] ?? null)
равно('шанс и количество на выходе учтены в крафте', эффективная3(редкий), {
  price: 500,
  mode: 'buy',
  marketPrice: 500,
  craftPrice: 600,
})
delete цены[5]
const эффективная4 = createEffectivePriceResolver(поId, (id) => цены[id] ?? null)
равно('без своей цены шанс и выход дают стоимость крафта', эффективная4(редкий), {
  price: 600,
  mode: 'craft',
  marketPrice: null,
  craftPrice: 600,
})
равно('рецепт-предмет не крафтит сам себя', эффективная(рецептПредмет), null)
равно('цикл рецептов не зацикливает расчёт', эффективная(циклА), null)
равно('неизвестный ингредиент не ломает расчёт', эффективная(дыра), null)

/* ------------------------------------------------- вкладки вида экипировки */

равно(
  'вкладки экипировки: распечатанное, рарное, запечатанное, инкрустации, рецепты, куски',
  KIND_TABS.map((tab) => tab.label),
  ['Распечатанное', 'Рарное', 'Запечатанное', 'Инкрустации', 'Рецепты', 'Куски'],
)
равно(
  'ключи вкладок экипировки не меняются',
  KIND_TABS.map((tab) => tab.key),
  ['base', 'rare', 'sealed', 'inlay', 'recipe', 'part'],
)
равно(
  'вкладки общей экипировки: Все, Распечатанное, Рарное, Запечатанное, Инкрустации, SA, Рецепты, Куски',
  ALL_EQUIPMENT_KIND_TABS.map((tab) => tab.label),
  ['Все', 'Распечатанное', 'Рарное', 'Запечатанное', 'Инкрустации', 'SA', 'Рецепты', 'Куски'],
)
равно(
  'ключи вкладок общей экипировки',
  ALL_EQUIPMENT_KIND_TABS.map((tab) => tab.key),
  ['all', 'base', 'rare', 'sealed', 'inlay', 'sa', 'recipe', 'part'],
)

/* ------------------------------------------- распечатка (пост вики 616) */

равно(
  'итог распечатки в адене по ценам кристаллов',
  unsealCostInAdena({ a: 36, b: 54, adena: 600_000 }, 44_500, 24_000),
  3_498_000,
)
равно(
  'без цены кристалла итог распечатки не считается',
  unsealCostInAdena({ a: 36, b: 54, adena: 600_000 }, 44_500, null),
  null,
)
равно(
  'без данных распечатки итога нет',
  unsealCostInAdena(null, 44_500, 24_000),
  null,
)
равно(
  'итог распечатки алхимией: катализаторы по цене рынка плюс адена',
  unsealAlternativeInAdena({ catalyst: 2, adena: 1_650_000 }, 4_800_000),
  11_250_000,
)
равно(
  'без цены катализатора итог алхимии не считается',
  unsealAlternativeInAdena({ catalyst: 2, adena: 1_650_000 }, null),
  null,
)
равно(
  'без альтернативы итога алхимии нет',
  unsealAlternativeInAdena(undefined, 4_800_000),
  null,
)
равно(
  'выгоднее кристаллы, когда они дешевле',
  cheaperUnsealOption(3_498_000, 11_250_000),
  'crystals',
)
равно(
  'выгоднее алхимия, когда она дешевле',
  cheaperUnsealOption(11_250_000, 7_100_000),
  'alchemy',
)
равно(
  'равная стоимость — выгодного варианта нет',
  cheaperUnsealOption(5_000_000, 5_000_000),
  null,
)
равно(
  'без цены одного из вариантов выгодный не определяется',
  cheaperUnsealOption(5_000_000, null),
  null,
)

export default { пройдено, ошибки }
`

const папка = mkdtempSync(join(tmpdir(), 'рынок-'))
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

  // Инкрустации: 624 предмета в 12 комплектах брони (по 48 или 60 на комплект).
  const market = JSON.parse(readFileSync(new URL('../public/market.json', import.meta.url), 'utf8'))
  const inlays = market.items.filter((item) => item.kind === 'inlay')
  const inlaySets = market.sets.filter((set) => set.inlays)
  const dataErrors = []
  const check = (label, condition) => {
    if (!condition) dataErrors.push(label)
  }
  check('в рынке 624 инкрустации', inlays.length === 624)
  check(
    'инкрустации 3-го уровня скрыты из витрины',
    inlays.filter((item) => item.hidden).length === 208 &&
      inlays.every((item) => Boolean(item.hidden) === (item.inlay?.level === 3)) &&
      inlays.filter((item) => !item.hidden).length === 416,
  )
  check('инкрустации есть у 12 комплектов брони', inlaySets.length === 12)
  check(
    'счётчики видимых инкрустаций комплектов сходятся',
    market.sets.reduce((sum, set) => sum + (set.inlayCount || 0), 0) === 416 &&
      inlaySets.every((set) => set.inlayCount === (set.inlays.options.length === 10 ? 40 : 32)),
  )
  check('счётчик видимых инкрустаций в market.json', market.counts.inlays === 416)
  check(
    'у каждой инкрустации есть опция, уровень и сет',
    inlays.every(
      (item) =>
        item.inlay &&
        typeof item.inlay.option === 'string' &&
        item.inlay.level >= 1 &&
        item.inlay.level <= 3 &&
        ['magic', 'light', 'heavy'].includes(item.setTypes?.[0]) &&
        inlaySets.some((set) => set.id === `set-${item.inlay.setId}`),
    ),
  )
  check(
    'обычных и Foundation-инкрустаций по половине',
    inlays.filter((item) => item.isRare).length === 312 &&
      inlays.filter((item) => item.inlay?.foundation).length === 312,
  )
  check(
    'уровни 1, 2 и 3 представлены поровну',
    [1, 2, 3].every(
      (level) => inlays.filter((item) => item.inlay?.level === level).length === 208,
    ),
  )
  check(
    'в базовые части комплектов инкрустации не попали',
    inlaySets.every(
      (set) =>
        (set.basePieces || []).every(
          (id) => !inlays.some((item) => item.id === id),
        ),
    ),
  )
  check(
    'у опций инкрустаций есть бонусы уровней 1 и 2',
    inlaySets.every((set) =>
      set.inlays.options.every(
        (option) =>
          option.levels.some((level) => level.level === 1 && level.bonuses?.length) &&
          option.levels.some((level) => level.level === 2 && level.bonuses?.length),
      ),
    ),
  )

  // Распечатка: 70 запечатанных A-предметов и 14 A-сетов (пост вики 616).
  const sealedA = market.items.filter(
    (item) =>
      item.top === 'equipment' && /^Sealed\s+/i.test(item.name) && item.grade === 'A',
  )
  const unsealSets = market.sets.filter((set) => set.unseal)
  const aSets = market.sets.filter((set) => set.grade === 'A')
  check(
    'стоимость распечатки есть у 70 запечатанных A-предметов',
    sealedA.length === 70 &&
      sealedA.every(
        (item) =>
          item.unseal &&
          item.unseal.a > 0 &&
          item.unseal.b > 0 &&
          item.unseal.adena > 0,
      ),
  )
  check(
    'стоимость распечатки есть ровно у 14 A-сетов',
    aSets.length === 14 &&
      unsealSets.length === 14 &&
      aSets.every(
        (set) =>
          set.unseal &&
          set.unseal.base?.a > 0 &&
          set.unseal.base?.b > 0 &&
          set.unseal.base?.adena > 0 &&
          set.unseal.rare?.a > 0 &&
          set.unseal.rare?.b > 0 &&
          set.unseal.rare?.adena > 0,
      ),
  )
  check(
    'распечатка Sealed Dark Crystal Helmet: 36A/54B/600k и 60A/90B/1M',
    JSON.stringify(market.items.find((item) => item.id === 5289)?.unseal) ===
      JSON.stringify({ a: 36, b: 54, adena: 600_000 }) &&
      JSON.stringify(market.items.find((item) => item.id === 11426)?.unseal) ===
        JSON.stringify({ a: 60, b: 90, adena: 1_000_000 }),
  )
  check(
    'распечатка сетов Dark Crystal Heavy и Phoenix Jewelry по вики',
    JSON.stringify(
      market.sets.find((set) => set.id === 'set-dark-crystal-set-heavy')?.unseal,
    ) ===
      JSON.stringify({
        base: { a: 180, b: 270, adena: 3_000_000 },
        rare: { a: 300, b: 450, adena: 5_000_000 },
      }) &&
      JSON.stringify(
        market.sets.find((set) => set.id === 'jewelry-phoenix-set')?.unseal,
      ) ===
        JSON.stringify({
          base: { a: 84, b: 126, adena: 1_470_000 },
          rare: { a: 110, b: 165, adena: 1_950_000 },
        }),
  )
  const withAlternative = sealedA.filter((item) => item.unseal?.alternative)
  check(
    'альтернатива алхимией есть ровно у 30 запечатанных A-предметов',
    withAlternative.length === 30 &&
      withAlternative.every(
        (item) =>
          item.unseal.alternative.catalyst > 0 &&
          item.unseal.alternative.adena === item.unseal.adena,
      ) &&
      sealedA
        .filter((item) => !item.unseal.alternative)
        .every(
          (item) =>
            !('alternative' in item.unseal) ||
            item.unseal.alternative == null,
        ),
  )
  check(
    'альтернатива алхимией: катализатор и адена по видам брони',
    JSON.stringify([
      market.items.find((item) => item.id === 5287)?.unseal.alternative,
      market.items.find((item) => item.id === 5288)?.unseal.alternative,
      market.items.find((item) => item.id === 5293)?.unseal.alternative,
      market.items.find((item) => item.id === 11422)?.unseal.alternative,
      market.items.find((item) => item.id === 11420)?.unseal.alternative,
      market.items.find((item) => item.id === 11423)?.unseal.alternative,
      market.items.find((item) => item.id === 5311)?.unseal.alternative,
      market.items.find((item) => item.id === 11459)?.unseal.alternative,
    ]) ===
      JSON.stringify([
        { catalyst: 1, adena: 990_000 },
        { catalyst: 1, adena: 810_000 },
        { catalyst: 2, adena: 1_800_000 },
        { catalyst: 2, adena: 1_650_000 },
        { catalyst: 1, adena: 1_350_000 },
        { catalyst: 3, adena: 3_000_000 },
        { catalyst: 3, adena: 2_700_000 },
        { catalyst: 5, adena: 4_500_000 },
      ]),
  )
  check(
    'у сетов нет альтернативы алхимией (она относится к конкретным вещам)',
    unsealSets.every(
      (set) =>
        !('alternative' in (set.unseal.base ?? {})) &&
        !('alternative' in (set.unseal.rare ?? {})),
    ),
  )
  check(
    'катализатор алхимии Gilded Unsealing Catalyst Tier A есть в рынке',
    (() => {
      const catalyst = market.items.find((item) => item.id === 39649)
      return catalyst?.name === 'Gilded Unsealing Catalyst Tier A'
    })(),
  )
  check(
    'у каждого запечатанного A-предмета есть сет со стоимостью распечатки',
    sealedA.every((item) =>
      market.sets.some(
        (set) => set.name === item.set && set.group === item.group && set.unseal,
      ),
    ),
  )
  if (dataErrors.length) {
    console.error(`ПРОВАЛЕНЫ ДАННЫЕ (${dataErrors.length}):`)
    for (const error of dataErrors) console.error('  ✗ ' + error)
    process.exit(1)
  }
  console.log(`ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (${пройдено} + данные инкрустаций и распечатки)`)
} finally {
  rmSync(папка, { recursive: true, force: true })
}
