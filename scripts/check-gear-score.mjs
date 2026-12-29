/**
 * Проверка gear score.
 *
 * GS — не сумма статов, а нормализованная оценка комплекта, поэтому ошибка
 * здесь не бросает исключение и не ломает интерфейс: она просто тихо
 * показывает неверное число. Проверяем ключевые вещи, которые нельзя увидеть
 * глазами в списке персонажей:
 *
 *   - средний A-комплект даёт около 1000, как и задумано шкалой;
 *   - после безопасной точки заточка прибавляет всё больше за уровень;
 *   - заточка видна в каждом слоте, включая шлем, перчатки и ботинки;
 *   - SA одного грейда стоят одинаково, а бонус +4 парного оружия равен SA;
 *   - полный сет ценится выше разрозненных вещей, а общая заточка сета
 *     считается по самой слабой части;
 *   - родные типы брони и оружия зависят от профессии;
 *   - щит обязателен для одноручного оружия и необязателен для кинжала;
 *   - чужое оружие и броня не получают полный вес.
 *
 * Часть проверок идёт на настоящей партии из data/parties, чтобы формула
 * проверялась на живых сочетаниях классов и вещей, а не только на синтетике.
 */
import { build } from 'esbuild'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadMarket, loadMarketCatalog } from './lib/load-catalog.mjs'

const корень = new URL('..', import.meta.url)
const каталог = loadMarketCatalog()
const рынок = loadMarket()
const партия = JSON.parse(
  readFileSync(new URL('../data/parties/y3z7bzisne.json', import.meta.url), 'utf8'),
).db

/* --------------------------------------------------------------- проверки */

let пройдено = 0
const ошибки = []

function правда(имя, условие, подробности = '') {
  пройдено += 1
  if (!условие) ошибки.push(`${имя}${подробности ? ` — ${подробности}` : ''}`)
}

function равно(имя, факт, ожидание) {
  правда(имя, Object.is(факт, ожидание), `получено ${JSON.stringify(факт)}, ожидалось ${JSON.stringify(ожидание)}`)
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

const armorValue = (item) => (item.physDef ?? 0) + (item.mpIncrease ?? 0) * 0.15
const jewelryValue = (item) => (item.mDef ?? 0) + (item.mpIncrease ?? 0) * 0.2

const grade = (item, value) => item.grade === 'A' && value(item) > 0
const closest = (items, value, target) =>
  [...items].sort((a, b) => Math.abs(value(a) - target) - Math.abs(value(b) - target))[0]

/** Средний A-комплект: каждая вещь ближе всего к медиане своего слота. */
function среднийКомплект() {
  const A = каталог.items.filter((item) => item.grade === 'A')
  const heavy = (slot) =>
    closest(
      A.filter((item) => item.slot === slot && item.armorType === 'heavy' && !item.fullbody),
      armorValue,
      median(
        A.filter((item) => item.slot === slot && item.armorType === 'heavy' && !item.fullbody).map(
          armorValue,
        ),
      ),
    )
  const jewelry = (slot) => {
    const items = A.filter((item) => item.slot === slot)
    return closest(items, jewelryValue, median(items.map(jewelryValue)))
  }
  const swords = A.filter((item) => item.slot === 'r_hand' && item.weaponClass === 'Мечи')
  const shields = A.filter((item) => item.slot === 'l_hand')
  const head = A.filter((item) => item.slot === 'head')

  return {
    rhand: [{ itemId: closest(swords, (i) => i.atkPhys, median(swords.map((i) => i.atkPhys))).id }],
    lhand: [{ itemId: closest(shields, (i) => i.physDef, median(shields.map((i) => i.physDef))).id }],
    head: [{ itemId: closest(head, armorValue, median(head.map(armorValue))).id }],
    chest: [{ itemId: heavy('chest').id }],
    legs: [{ itemId: heavy('legs').id }],
    gloves: [{ itemId: heavy('gloves').id }],
    feet: [{ itemId: heavy('feet').id }],
    neck: [{ itemId: jewelry('neck').id }],
    ear: [{ itemId: jewelry('l_ear').id }, { itemId: jewelry('l_ear').id }],
    ring: [{ itemId: jewelry('l_ring').id }, { itemId: jewelry('l_ring').id }],
  }
}

function персонаж(cls, slots, extra = {}) {
  return {
    id: 'test',
    name: 'Тест',
    cls,
    level: 75,
    affil: 'roster',
    slots,
    subUnlocked: false,
    subs: [],
    away: {},
    ...extra,
  }
}

/* --------------------------------------------------------------- сборка */

const папка = mkdtempSync(join(tmpdir(), 'gs-'))
const вход = join(папка, 'тест.mts')
const выход = join(папка, 'тест.mjs')
writeFileSync(
  вход,
  `export { gearScore, gearScoresForChar, gearScoreTitle, effectPoints } from '@/lib/gear-score'
export { ARCHETYPES, armorFit, shieldPolicyFor, weaponFit } from '@/lib/gear-archetypes'
export { isArmorSet, rareEffectsByBase } from '@/lib/catalog-variants'`,
  'utf8',
)

try {
  await build({
    entryPoints: [вход],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    outfile: выход,
    logLevel: 'silent',
    alias: {
      '@': new URL('../src', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
    },
  })
  const {
    gearScore,
    gearScoresForChar,
    gearScoreTitle,
    effectPoints,
    ARCHETYPES,
    armorFit,
    shieldPolicyFor,
    weaponFit,
    isArmorSet,
    rareEffectsByBase,
  } = await import(pathToFileURL(выход).href)
  const options = { items: рынок.items, sets: рынок.sets }

  /* 1. Нормализация: средний A-комплект ≈ 1000. */
  const слоты = среднийКомплект()
  const средний = gearScore({ cls: 'Paladin', slots: слоты }, options)
  правда(
    'средний A-комплект даёт около 1000',
    Math.abs(средний.base - 1000) <= 25,
    `база ${средний.base}`,
  )
  равно('у среднего комплекта нет эффектов', средний.effectBonus, 0)

  /* 2. Заточка: после +3 каждый уровень прибавляет больше предыдущего. */
  const заточки = []
  for (let mod = 0; mod <= 10; mod += 1) {
    const result = gearScore(
      {
        cls: 'Paladin',
        slots: { ...слоты, rhand: [{ itemId: слоты.rhand[0].itemId, mod }] },
      },
      options,
    )
    заточки.push(result.total)
  }
  const шаги = заточки.slice(1).map((value, index) => value - заточки[index])
  const безопасная = 3
  const до = шаги.slice(0, безопасная)
  const после = шаги.slice(безопасная)
  правда(
    'до безопасной точки шаг ровный',
    Math.max(...до) - Math.min(...до) <= 1,
    `шаги ${шаги.join(', ')}`,
  )
  правда(
    'первый шаг после +3 больше любого шага до +3',
    после[0] > Math.max(...до),
    `шаги ${шаги.join(', ')}`,
  )
  правда(
    'каждый следующий шаг после +3 больше предыдущего',
    шаги.slice(безопасная + 1).every((step, index) => step > шаги[безопасная + index]),
    `шаги ${шаги.join(', ')}`,
  )

  /* 3. Цельная броня: безопасная точка +4, а не +3. */
  const fullbody = каталог.items.find(
    (item) => item.grade === 'A' && item.fullbody && item.armorType === 'heavy',
  )
  const fullbodyScores = []
  for (let mod = 0; mod <= 8; mod += 1) {
    fullbodyScores.push(
      gearScore(
        {
          cls: 'Paladin',
          slots: { ...слоты, chest: [{ itemId: fullbody.id, mod }] },
        },
        options,
      ).total,
    )
  }
  const fullbodySteps = fullbodyScores.slice(1).map((value, index) => value - fullbodyScores[index])
  const fullbodyДо = fullbodySteps.slice(0, 4)
  const fullbodyПосле = fullbodySteps.slice(4)
  правда(
    'цельная броня: до +4 шаги примерно ровные',
    Math.max(...fullbodyДо) - Math.min(...fullbodyДо) <= 1,
    `шаги ${fullbodySteps.join(', ')}`,
  )
  правда(
    'цельная броня: после +4 каждый шаг больше любого шага до +4',
    fullbodyПосле[0] > Math.max(...fullbodyДо) &&
      fullbodyПосле.every((step, index) => index === 0 || step > fullbodyПосле[index - 1]),
    `шаги ${fullbodySteps.join(', ')}`,
  )

  /* 4. Заточка видна в каждом слоте, даже в шлеме, перчатках и ботинках. */
  for (const slot of ['head', 'chest', 'legs', 'gloves', 'feet']) {
    const scores = []
    for (let mod = 0; mod <= 4; mod += 1) {
      const result = gearScore(
        {
          cls: 'Paladin',
          slots: { ...слоты, [slot]: [{ itemId: слоты[slot][0].itemId, mod }] },
        },
        options,
      )
      scores.push(result.total)
    }
    const steps = scores.slice(1).map((value, index) => value - scores[index])
    правда(
      `заточка ${slot}: каждый уровень меняет GS`,
      steps.every((step) => step > 0),
      `шаги ${steps.join(', ')}`,
    )
  }

  /* 4b. Цельная броня заменяет только верх и низ: шлем, перчатки и
   * ботинки остаются отдельными слотами и должны менять GS. */
  const цельная = каталог.items.find(
    (item) => item.grade === 'A' && item.fullbody && item.armorType === 'light',
  )
  const сЦельной = {
    ...слоты,
    chest: [{ itemId: цельная.id, mod: 0 }],
    legs: [{ itemId: цельная.id, mod: 0, spans: true }],
  }
  for (const slot of ['head', 'gloves', 'feet']) {
    const scores = []
    for (let mod = 0; mod <= 3; mod += 1) {
      scores.push(
        gearScore(
          {
            cls: 'Paladin',
            slots: { ...сЦельной, [slot]: [{ itemId: слоты[slot][0].itemId, mod }] },
          },
          options,
        ).total,
      )
    }
    const steps = scores.slice(1).map((value, index) => value - scores[index])
    правда(
      `цельная броня: заточка ${slot} меняет GS`,
      steps.every((step) => step > 0),
      `шаги ${steps.join(', ')}`,
    )
  }

  /* 5. Полный комплект сильнее разрозненных вещей и ценит общую заточку. */
  const поId = new Map(каталог.items.map((item) => [item.id, item]))
  const nightmare = каталог.sets.find(
    (set) => set.name === 'Nightmare Set' && set.types.includes('heavy'),
  )
  const слотыСета = (mods, withShield = true) => {
    const result = { ...слоты, legs: [], lhand: [] }
    for (const id of nightmare.pieces) {
      // В рынке щит входит в pieces, но в GS он необязательная часть.
      if (id === nightmare.shieldPiece) continue
      const item = поId.get(id)
      const key = item.slot === 'l_hand' ? 'lhand' : item.slot
      const mod = typeof mods === 'number' ? mods : (mods[key] ?? 0)
      result[key] = [{ itemId: id, mod }]
    }
    // Щит — необязательная часть: без него комплект всё равно полный,
    // но его собственные бонусы должны работать только со щитом.
    if (withShield && nightmare.shieldPiece) {
      const mod = typeof mods === 'number' ? mods : (mods.lhand ?? 0)
      result.lhand = [{ itemId: nightmare.shieldPiece, mod }]
    }
    return result
  }

  const полный = gearScore({ cls: 'Paladin', slots: слотыСета(0) }, options)
  правда(
    'полный сет даёт бонус за полноту',
    полный.setCompletionBonus > 0 && полный.setName === nightmare.name,
    `сет ${полный.setName}, полнота ${полный.setCompletionBonus}`,
  )

  const безЩита = gearScore({ cls: 'Paladin', slots: слотыСета(0, false) }, options)
  правда(
    'без щита комплект остаётся полным',
    безЩита.setName === nightmare.name && безЩита.setCompletionBonus > 0,
    `сет ${безЩита.setName}, полнота ${безЩита.setCompletionBonus}`,
  )
  правда(
    'щит комплекта добавляет свой бонус',
    полный.setEffectBonus > безЩита.setEffectBonus,
    `со щитом ${полный.setEffectBonus}, без щита ${безЩита.setEffectBonus}`,
  )

  const двуручный = каталог.items.find(
    (item) => item.grade === 'A' && item.slot === 'r_hand' && item.twoHanded,
  )
  const сДвуручным = gearScore(
    {
      cls: 'Destroyer',
      slots: { ...слотыСета(0, false), rhand: [{ itemId: двуручный.id }] },
    },
    options,
  )
  правда(
    'двуручный класс собирает сет без щита',
    сДвуручным.setName === nightmare.name && сДвуручным.setCompletionBonus > 0,
    `сет ${сДвуручным.setName}, полнота ${сДвуручным.setCompletionBonus}`,
  )

  const чужойШлем = closest(
    каталог.items.filter(
      (item) =>
        item.grade === 'A' && item.slot === 'head' && !nightmare.pieces.includes(item.id),
    ),
    armorValue,
    armorValue(поId.get(nightmare.pieces.find((id) => поId.get(id)?.slot === 'head'))),
  )
  const разрозненный = gearScore(
    { cls: 'Paladin', slots: { ...слотыСета(0), head: [{ itemId: чужойШлем.id }] } },
    options,
  )
  правда(
    'полный сет сильнее набора с чужой вещью',
    полный.total > разрозненный.total,
    `полный ${полный.total}, разрозненный ${разрозненный.total}`,
  )

  const сЗаточкой = (mods) => gearScore({ cls: 'Paladin', slots: слотыСета(mods) }, options)
  const сет3 = сЗаточкой(3)
  const сет4 = сЗаточкой(4)
  const сет5 = сЗаточкой(5)
  const сет6 = сЗаточкой(6)
  const сет8 = сЗаточкой(8)
  const сет10 = сЗаточкой(10)
  const однаЧетвёрка = сЗаточкой({ head: 4, chest: 6, gloves: 6, feet: 6, lhand: 6 })

  равно('заточка сета считается по самой слабой части', однаЧетвёрка.setEnchantLevel, 4)
  равно('на +8 заточка сета считается по таблице +8', сет8.setEnchantLevel, 8)
  равно('на +10 заточка сета считается по таблице +10', сет10.setEnchantLevel, 10)
  правда(
    'после +6 бонус сета продолжает расти за счёт HP',
    сет8.setEnchantBonus > сет6.setEnchantBonus &&
      сет10.setEnchantBonus > сет8.setEnchantBonus,
    `6: ${сет6.setEnchantBonus}, 8: ${сет8.setEnchantBonus}, 10: ${сет10.setEnchantBonus}`,
  )
  правда(
    'бонус за общую заточку растёт на порогах 3, 4, 5 и 6',
    сет3.setEnchantBonus < сет4.setEnchantBonus &&
      сет4.setEnchantBonus < сет5.setEnchantBonus &&
      сет5.setEnchantBonus < сет6.setEnchantBonus,
    `3: ${сет3.setEnchantBonus}, 4: ${сет4.setEnchantBonus}, 5: ${сет5.setEnchantBonus}, 6: ${сет6.setEnchantBonus}`,
  )

  /* 6. SA: все варианты одного грейда стоят одинаково; +4 dual — как SA. */
  const soul = каталог.items.find((item) => item.name === 'Soul Separator')
  const сSA = (sa, mod = 3) =>
    gearScore(
      { cls: 'Abyss Walker', slots: { ...слоты, rhand: [{ itemId: soul.id, mod, sa }] } },
      options,
    )
  const фокус = сSA('Focus')
  const крит = сSA('Critical Damage')
  const хаст = сSA('Haste')
  равно('SA одного грейда: Focus и Critical Damage равны', фокус.effectBonus, крит.effectBonus)
  равно('SA одного грейда: Focus и Haste равны', фокус.effectBonus, хаст.effectBonus)
  равно('SA одного грейда: полный GS не зависит от выбора SA', фокус.total, крит.total)

  const dualB = каталог.items.find(
    (item) => item.grade === 'B' && item.dual && item.enchantBonuses?.length,
  )
  const bDual4 = gearScore(
    { cls: 'Abyss Walker', slots: { ...слоты, rhand: [{ itemId: dualB.id, mod: 4 }] } },
    options,
  )
  правда(
    'A-оружие с SA сильнее B-парного +4',
    фокус.total > bDual4.total,
    `A ${фокус.total}, B+4 ${bDual4.total}`,
  )
  правда(
    'A-оружие +0 с SA сильнее B-парного +4',
    сSA('Focus', 0).total > bDual4.total,
    `A+0 ${сSA('Focus', 0).total}, B+4 ${bDual4.total}`,
  )

  const dual = каталог.items.find(
    (item) => item.grade === 'A' && item.dual && item.enchantBonuses?.length,
  )
  const дуалДо = gearScore(
    { cls: 'Gladiator', slots: { ...слоты, rhand: [{ itemId: dual.id, mod: 3 }] } },
    options,
  )
  const дуалПосле = gearScore(
    { cls: 'Gladiator', slots: { ...слоты, rhand: [{ itemId: dual.id, mod: 4 }] } },
    options,
  )
  правда(
    'парное оружие: бонус +4 входит в GS целиком',
    дуалПосле.effectBonus - дуалДо.effectBonus >= 150,
    `эффекты ${дуалДо.effectBonus} → ${дуалПосле.effectBonus}`,
  )
  правда(
    'парное оружие: бонус +4 виден как эффект',
    дуалПосле.effects.some((effect) => effect.label.includes('заточка +4') && effect.points >= 150),
    дуалПосле.effects.map((effect) => effect.label).join(', '),
  )
  const аSA = фокус.effects.find((effect) => effect.label.includes('SA Focus'))?.points
  const аDual = дуалПосле.effects.find((effect) => effect.label.includes('заточка +4'))?.points
  const бDual = bDual4.effects.find((effect) => effect.label.includes('заточка +4'))?.points
  const dualPvp = (dual.enchantBonuses ?? []).some((bonus) => /PvP/i.test(bonus.description))
  равно('+4 парного A = A-SA + общий PvP', аDual, аSA + (dualPvp ? 20 : 0))
  правда(
    'бонус +4 парного масштабируется грейдом',
    аDual > бDual,
    `A ${аDual}, B ${бDual}`,
  )

  /* 7. Чужое оружие не получает полный вес. */
  const A = каталог.items.filter((item) => item.grade === 'A')
  const staff = A.find((item) => item.weaponClass === 'Двуручные посохи')
  const sword = A.find((item) => item.weaponClass === 'Мечи')
  const магСКинжалом = gearScore(
    { cls: 'Sorcerer', slots: { ...слоты, rhand: [{ itemId: sword.id }] } },
    options,
  )
  const магСПосохом = gearScore(
    { cls: 'Sorcerer', slots: { ...слоты, rhand: [{ itemId: staff.id }] } },
    options,
  )
  правда(
    'магу посох выгоднее меча',
    магСПосохом.total > магСКинжалом.total,
    `посох ${магСПосохом.total}, меч ${магСКинжалом.total}`,
  )

  /* 8. Лучший набор выбирается, а не первый попавшийся. */
  const сДополнительным = персонаж('Paladin', { ...слоты, rhand: [null], lhand: [null] }, {
    extraWeaponSets: [
      {
        rhand: [{ itemId: слоты.rhand[0].itemId }],
        lhand: [{ itemId: слоты.lhand[0].itemId }],
      },
    ],
  })
  const лучшее = gearScoresForChar(сДополнительным, options).main
  равно('пустая первая рука уступает второму набору', лучшее.weaponSet, 1)

  /* 9. PvP-эффекты входят в GS, олимпиадные — нет. */
  const физ = { damage: 'physical', armor: 'heavy', weapons: ['Мечи'] }
  равно('PvP-урон даёт очки', effectPoints('Damage in PvP +10%.', физ), 40)
  равно('PvP-защита даёт очки', effectPoints('PvP Defense +10%.', физ), 40)
  равно('урон от PvP со знаком минус тоже считается', effectPoints('Damage from PvP -10%.', физ), 40)
  правда('обычный эффект даёт очки', effectPoints('P. Atk. +10%.', физ) > 0)
  равно('P. Crit. Damage +240 считается', effectPoints('P. Crit. Damage +240.', физ), 240)
  равно(
    'процентный P. Crit. Damage не считается дважды',
    effectPoints('P. Crit. Damage +10%.', физ),
    40,
  )

  /* 9b. Русские бонусы комплектов и заточки из статей 362/558 и 556. */
  равно('русский Физ. Атк. считается', effectPoints('Физ. Атк. +4%', физ), 32)
  равно('русский Макс. HP считается', effectPoints('Макс. HP +100', физ), 15)
  равно('русский Физ. Защ. без процентов считается', effectPoints('Физ. Защ. +100', физ), 40)
  равно('русское сопротивление считается', effectPoints('Сопротивление сну +70%', физ), 70)
  равно('русский расход MP физ. умений — это выгода', effectPoints('Расход MP Физ. умений -10%', физ), 20)
  равно('русские статы считаются', effectPoints('СИЛ +2', физ), 12)
  равно('русская заточка сета считается', effectPoints('Физ. Защ. +280', физ), 112)

  /* 9c. Броня по профессиям: родные типы дают полный вес. */
  const броня = (cls, kind) => armorFit(ARCHETYPES[cls], { armorType: kind })

  for (const cls of ['Bishop', 'Elven Elder', 'Prophet', 'Shillien Elder']) {
    равно(`${cls}: мантия — родная броня`, броня(cls, 'magic'), 1)
    равно(`${cls}: лёгкая — родная броня`, броня(cls, 'light'), 1)
    правда(`${cls}: тяжёлая — не родная броня`, броня(cls, 'heavy') < 1, `вес ${броня(cls, 'heavy')}`)
  }

  равно('Bounty Hunter: тяжёлая — родная броня', броня('Bounty Hunter', 'heavy'), 1)
  равно('Bounty Hunter: лёгкая — родная броня', броня('Bounty Hunter', 'light'), 1)
  правда('Bounty Hunter: мантия — не родная броня', броня('Bounty Hunter', 'magic') < 1, `вес ${броня('Bounty Hunter', 'magic')}`)

  for (const cls of ['Bladedancer', 'Swordsinger']) {
    равно(`${cls}: тяжёлая — родная броня`, броня(cls, 'heavy'), 1)
    равно(`${cls}: лёгкая — родная броня`, броня(cls, 'light'), 1)
    правда(`${cls}: мантия — не родная броня`, броня(cls, 'magic') < 1, `вес ${броня(cls, 'magic')}`)
  }

  for (const cls of ['Destroyer', 'Gladiator', 'Tyrant', 'Warlord', 'Warsmith']) {
    равно(`${cls}: тяжёлая — родная броня`, броня(cls, 'heavy'), 1)
    равно(`${cls}: лёгкая — родная броня`, броня(cls, 'light'), 1)
    правда(`${cls}: мантия — не родная броня`, броня(cls, 'magic') < 1, `вес ${броня(cls, 'magic')}`)
  }

  for (const cls of ['Elemental Summoner', 'Overlord', 'Phantom Summoner', 'Warlock', 'Warcryer']) {
    for (const kind of ['heavy', 'light', 'magic']) {
      равно(`${cls}: ${kind} — родная броня`, броня(cls, kind), 1)
    }
  }

  for (const cls of ['Necromancer', 'Sorcerer', 'Spellhowler', 'Spellsinger']) {
    равно(`${cls}: мантия — родная броня`, броня(cls, 'magic'), 1)
    правда(`${cls}: тяжёлая — не родная броня`, броня(cls, 'heavy') < 1, `вес ${броня(cls, 'heavy')}`)
    правда(`${cls}: лёгкая — не родная броня`, броня(cls, 'light') < 1, `вес ${броня(cls, 'light')}`)
  }

  /* 9d. Штатное оружие по профессиям. */
  const оружиеА = (weaponClass) => A.find((item) => item.weaponClass === weaponClass)
  const копьё = оружиеА('Копья')
  const кастет = оружиеА('Кастеты')
  const топор = оружиеА('Топоры')
  const парныеМечи = оружиеА('Парные мечи')
  const парныеТопоры = оружиеА('Парные топоры')
  const меч = оружиеА('Мечи')
  const магМеч = оружиеА('Магические мечи')
  const посох = оружиеА('Двуручные посохи')
  const лук = оружиеА('Луки')
  const магКинжал = каталог.items.find((item) => item.weaponClass === 'Магические кинжалы')
  const фит = (cls, item) => weaponFit(ARCHETYPES[cls], item)

  равно('Warlord: копьё — штатное оружие', фит('Warlord', копьё), 1)
  правда('Warlord: меч — не штатное', фит('Warlord', меч) < 1, `вес ${фит('Warlord', меч)}`)
  равно('Tyrant: кастет — штатное оружие', фит('Tyrant', кастет), 1)
  правда('Tyrant: меч — не штатное', фит('Tyrant', меч) < 1, `вес ${фит('Tyrant', меч)}`)
  равно('Gladiator: парные мечи — штатные', фит('Gladiator', парныеМечи), 1)
  равно('Gladiator: парные топоры — штатные', фит('Gladiator', парныеТопоры), 1)
  правда('Gladiator: одноручный меч — не штатный', фит('Gladiator', меч) < 1, `вес ${фит('Gladiator', меч)}`)

  for (const cls of [
    'Sorcerer',
    'Spellhowler',
    'Spellsinger',
    'Necromancer',
    'Bishop',
    'Elven Elder',
    'Prophet',
    'Shillien Elder',
  ]) {
    равно(`${cls}: магический меч — штатное оружие`, фит(cls, магМеч), 1)
    равно(`${cls}: посох — штатное оружие`, фит(cls, посох), 1)
    равно(`${cls}: магический кинжал — штатное оружие`, фит(cls, магКинжал), 1)
    правда(`${cls}: физический меч — не штатное`, фит(cls, меч) < 1, `вес ${фит(cls, меч)}`)
  }

  for (const cls of ['Elemental Summoner', 'Overlord', 'Phantom Summoner', 'Warlock', 'Warcryer']) {
    равно(`${cls}: меч — штатное оружие`, фит(cls, меч), 1)
    равно(`${cls}: посох — штатное оружие`, фит(cls, посох), 1)
    равно(`${cls}: лук — штатное оружие`, фит(cls, лук), 1)
  }

  for (const cls of ['Bladedancer', 'Swordsinger']) {
    равно(`${cls}: меч — штатное физическое оружие`, фит(cls, меч), 1)
    равно(`${cls}: копьё — штатное физическое оружие`, фит(cls, копьё), 1)
    равно(`${cls}: лук — штатное физическое оружие`, фит(cls, лук), 1)
    правда(`${cls}: посох — не штатное`, фит(cls, посох) < 1, `вес ${фит(cls, посох)}`)
  }

  /* 9e. Гибридный урон: физ. и маг. идут с полным весом. */
  const гибрид = ARCHETYPES['Elemental Summoner']
  правда('гибрид: физ. урон считается', effectPoints('P. Atk. +10%.', гибрид) > 0)
  правда('гибрид: маг. урон считается', effectPoints('M. Atk. +10%.', гибрид) > 0)
  равно(
    'гибрид: физ. и маг. атака весят одинаково',
    effectPoints('P. Atk. +10%.', гибрид),
    effectPoints('M. Atk. +10%.', гибрид),
  )

  /* 9f. Щит зависит от оружия: обязателен, необязателен или не считается. */
  равно('одноручный меч требует щит', shieldPolicyFor(меч), 'required')
  равно('одноручный топор требует щит', shieldPolicyFor(топор), 'required')
  равно('кинжал: щит необязателен', shieldPolicyFor(soul), 'optional-rare')
  равно('магический кинжал: щит необязателен', shieldPolicyFor(магКинжал), 'optional-rare')
  равно('двуручный посох: щит не нужен', shieldPolicyFor(посох), 'none')
  равно('парные мечи: щит не нужен', shieldPolicyFor(парныеМечи), 'none')
  равно('без оружия: щит не считается', shieldPolicyFor(null), 'none')

  const паладинСоЩитом = gearScore({ cls: 'Paladin', slots: слоты }, options)
  const паладинБезЩита = gearScore({ cls: 'Paladin', slots: { ...слоты, lhand: [] } }, options)
  правда(
    'одноручному классу без щита GS падает',
    паладинБезЩита.total < паладинСоЩитом.total,
    `со щитом ${паладинСоЩитом.total}, без щита ${паладинБезЩита.total}`,
  )

  const rareShieldBaseIds = new Set(
    рынок.items
      .filter(
        (item) =>
          item.kind === 'rare' &&
          typeof item.targetId === 'number' &&
          (item.rareEffects?.length || item.rareEffect),
      )
      .map((item) => item.targetId),
  )
  const обычныйЩит = каталог.items.find(
    (item) => item.slot === 'l_hand' && !rareShieldBaseIds.has(item.id),
  )
  const редкийЩит = A.find(
    (item) => item.slot === 'l_hand' && rareShieldBaseIds.has(item.id),
  )
  const дагерщикБезЩита = gearScore(
    {
      cls: 'Abyss Walker',
      slots: { ...слоты, rhand: [{ itemId: soul.id, mod: 3 }], lhand: [] },
    },
    options,
  )
  const дагерщикСОбычным = gearScore(
    {
      cls: 'Abyss Walker',
      slots: {
        ...слоты,
        rhand: [{ itemId: soul.id, mod: 3 }],
        lhand: [{ itemId: обычныйЩит.id }],
      },
    },
    options,
  )
  равно(
    'с кинжалом обычный щит не влияет на GS',
    дагерщикСОбычным.total,
    дагерщикБезЩита.total,
  )
  const дагерщикСРедким = gearScore(
    {
      cls: 'Abyss Walker',
      slots: {
        ...слоты,
        rhand: [{ itemId: soul.id, mod: 3 }],
        lhand: [{ itemId: редкийЩит.id, rare: true }],
      },
    },
    options,
  )
  правда(
    'с кинжалом редкий щит добавляет GS',
    дагерщикСРедким.total > дагерщикБезЩита.total,
    `без щита ${дагерщикБезЩита.total}, с редким ${дагерщикСРедким.total}`,
  )

  const двуручныйМеч = оружиеА('Двуручные мечи')
  const разрушительСоЩитом = gearScore(
    {
      cls: 'Destroyer',
      slots: {
        ...слоты,
        rhand: [{ itemId: двуручныйМеч.id }],
        lhand: [{ itemId: редкийЩит.id, rare: true }],
      },
    },
    options,
  )
  const разрушительБезЩита = gearScore(
    {
      cls: 'Destroyer',
      slots: { ...слоты, rhand: [{ itemId: двуручныйМеч.id }], lhand: [] },
    },
    options,
  )
  равно(
    'при двуручном оружии щит не влияет на GS',
    разрушительСоЩитом.total,
    разрушительБезЩита.total,
  )

  const блок = 'Шанс Блока Щитом +10%'
  правда('блок щита считается при активном щите', effectPoints(блок, физ, true) > 0)
  равно('блок щита не считается без щита', effectPoints(блок, физ, false), 0)

  /* 10. Живая партия: числа конечные и в разумном диапазоне. */
  for (const char of партия.chars) {
    const scores = gearScoresForChar(char, options)
    правда(
      `партия: ${char.name} — GS конечный`,
      Number.isFinite(scores.main.total) && scores.main.total >= 0 && scores.main.total <= 5000,
      `${scores.main.total}`,
    )
    for (const sub of char.subs ?? []) {
      const score = scores.subs[sub.id]
      правда(
        `партия: ${char.name} / ${sub.cls || 'саб'} — GS конечный`,
        score && Number.isFinite(score.total) && score.total >= 0 && score.total <= 5000,
        `${score?.total}`,
      )
    }
  }

  /* 10b. Живой случай: у PickMeBait цельная броня, но шлем всё равно
   * должен реагировать на заточку — иначе баг «5 → 6 и GS не меняется». */
  const bait = партия.chars.find((char) => char.name === 'PickMeBait')
  if (bait?.slots.head?.[0]) {
    const head = bait.slots.head[0]
    const mod = head.mod ?? 0
    const до = gearScoresForChar(bait, options).main
    const после = gearScoresForChar(
      { ...bait, slots: { ...bait.slots, head: [{ ...head, mod: mod + 1 }] } },
      options,
    ).main
    правда(
      `PickMeBait: заточка шлема +${mod} → +${mod + 1} меняет GS`,
      после.total > до.total,
      `${до.total} → ${после.total}`,
    )
  }

  /* 10c. Татуировки — свойства ветки, а не экипировка: в GS они не входят. */
  {
    const безКрасок = персонаж('Paladin', слоты)
    const сКрасками = { ...безКрасок, tattoos: [4601, 4606, 4607] }
    const сСабом = {
      ...безКрасок,
      subUnlocked: true,
      subs: [{ id: 's1', cls: 'Paladin', level: 75, slots: слоты, tattoos: [4601, 4606, 4607] }],
    }
    const базовый = gearScoresForChar(безКрасок, options).main
    const сТату = gearScoresForChar(сКрасками, options).main
    равно('татуировки не меняют GS основы', сТату.total, базовый.total)
    равно('татуировки не меняют базу GS', сТату.base, базовый.base)
    равно(
      'татуировки саба не меняют его GS',
      gearScoresForChar(сСабом, options).subs.s1.total,
      базовый.total,
    )
  }

  /* 11. Новые эффекты рынка: MP, дальность, сопротивления, PvP-криты,
   * лечение, вампиризм, шансы контроля, вес и защитные оговорки. */
  равно('MP Recovery +15% считается', effectPoints('MP Recovery +15%.', физ), 30)
  равно('MP recovery +1 считается', effectPoints('MP recovery +1', физ), 2)
  равно('Skill MP Consumption -5% — это выгода', effectPoints('Skill MP Consumption -5%.', физ), 10)
  равно(
    'All Skills MP Consumption -5% — это выгода',
    effectPoints('All Skills MP Consumption -5%', физ),
    10,
  )
  равно(
    'эпический Incoming Heal +10% считается',
    effectPoints('Incoming Heal and HP Restoration Power +10%', физ),
    20,
  )
  равно('Poison Chance +30% считается', effectPoints('Poison Chance +30%', физ), 45)
  равно('Bleed Chance +30% считается', effectPoints('Bleed Chance +30%', физ), 45)
  равно(
    'P. Skills Crit. Damage +10% считается',
    effectPoints('P. Skills Crit. Damage +10%', физ),
    40,
  )
  равно(
    'P. Critical Damage by 2% считается',
    effectPoints('P. Critical Damage by 2%.', физ),
    8,
  )
  равно(
    'шанс оглушить обычной атакой даёт очки',
    effectPoints('Has a chance to stun an enemy during a regular attack', физ),
    25,
  )

  const лучник = ARCHETYPES['Silver Ranger']
  равно(
    'With Bow: Attack Range +100 и Skills Range +10% считаются лучнику',
    effectPoints('With Bow: Attack Range +100 Skills Range +10%.', лучник),
    45,
  )
  равно(
    'дальность лука не считается тому, кто не может носить лук',
    effectPoints('With Bow: Attack Range +100 Skills Range +10%.', физ),
    10,
  )
  равно(
    'сопротивления Shock/Mental/Fear/Silence считаются вместе',
    effectPoints('Increases Shock and Mental/Fear/Silence resistances by 3%.', физ),
    3,
  )
  равно(
    'Hold/Root resistance и P.Critical Damage в одной фразе считаются оба',
    effectPoints('Increases Hold/Root resistance by 3% and P.Critical Damage by 1%.', физ),
    7,
  )
  равно(
    'Sleep/Paralyze resistance и все 6 стихий считаются вместе',
    effectPoints(
      'Increases Sleep and Paralyze resistances by 3% and resist to all 6 elements by 1.',
      физ,
    ),
    9,
  )
  равно(
    'русское сопротивление магическому урону считается',
    effectPoints('Сопротивление магическому урону +1', физ),
    2,
  )
  равно('русский шанс блокировки магии считается', effectPoints('Шанс блокировки магии +2', физ), 4)
  равно(
    'вампиризм восстанавливает очки только физическим классам',
    effectPoints('Восстановление HP +9% от нанесённого ближнего урона', физ),
    36,
  )
  равно(
    'вампиризм не считается магу',
    effectPoints('Восстановление HP +9% от нанесённого ближнего урона', ARCHETYPES.Sorcerer),
    0,
  )
  равно('обычное восстановление HP — не вампиризм', effectPoints('Восстановление HP +9%', физ), 18)
  равно(
    'мощность входящего лечения считается',
    effectPoints('Мощность входящего лечения +10%', физ),
    20,
  )

  /* 11b. Отрицательные статы штрафуют, защитные оговорки и вес — нет. */
  равно('Макс. HP -270 уменьшает GS', effectPoints('Макс. HP -270', физ), -40)
  равно('ВЫН -1 уменьшает GS', effectPoints('ВЫН (CON) -1', физ), -4)
  равно('ИНТ -2 уменьшает GS магу', effectPoints('ИНТ (INT) -2', ARCHETYPES.Sorcerer), -12)
  равно('«Не снижает МДР» ничего не даёт', effectPoints('Не снижает МДР', физ), 0)
  равно(
    '«Не увеличивает Физ. Атк.» ничего не даёт',
    effectPoints('Не увеличивает Физ. Атк.', физ),
    0,
  )
  равно('лимит веса не входит в GS', effectPoints('Лимит веса +5795', физ), 0)
  равно('объём лёгких не входит в GS', effectPoints('Объем легких +200', физ), 0)

  /* 12. Встроенные и редкие эффекты предметов. */
  const sirra = поId.get(8678)
  const sirraБез = gearScore(
    { cls: 'Paladin', slots: { ...слоты, rhand: [{ itemId: sirra.id }] } },
    options,
  )
  const sirraС = gearScore(
    { cls: 'Paladin', slots: { ...слоты, rhand: [{ itemId: sirra.id, rare: true }] } },
    options,
  )
  const sirraЭффект = sirraБез.effects.find((effect) => effect.label.includes('редкий Great Gale'))
  правда(
    'встроенный редкий эффект boss-оружия работает без флага rare',
    sirraЭффект?.points === 60,
    sirraБез.effects.map((effect) => `${effect.label}:${effect.points}`).join(', '),
  )
  равно('флаг rare не удваивает встроенный эффект boss-оружия', sirraС.total, sirraБез.total)

  const elemental = поId.get(150)
  const elementalБез = gearScore(
    { cls: 'Sorcerer', slots: { ...слоты, rhand: [{ itemId: elemental.id }] } },
    options,
  )
  const elementalС = gearScore(
    { cls: 'Sorcerer', slots: { ...слоты, rhand: [{ itemId: elemental.id, rare: true }] } },
    options,
  )
  правда(
    'обычный редкий эффект не работает без флага rare',
    !elementalБез.effects.some((effect) => effect.label.includes('редкий')),
    elementalБез.effects.map((effect) => effect.label).join(', '),
  )
  const elementalЭффект = elementalС.effects.find(
    (effect) => effect.label.includes('редкий Cleverness'),
  )
  равно('обычный редкий эффект с флагом rare даёт MP Recovery', elementalЭффект?.points, 30)
  равно('обычный редкий эффект не удваивается', elementalС.effectBonus, 30)
  правда(
    'база с полным описанием не подменяется обрезанным rare-ребёнком',
    rareEffectsByBase(рынок.items)
      .get(289)?.[0]?.description?.includes('Attack Range +100') === true,
    JSON.stringify(rareEffectsByBase(рынок.items).get(289)),
  )
  const soulBow = поId.get(289)
  const soulBowЛучник = gearScore(
    {
      cls: 'Silver Ranger',
      slots: { ...слоты, rhand: [{ itemId: soulBow.id, rare: true }], lhand: [] },
    },
    options,
  )
  const soulBowЭффект = soulBowЛучник.effects.find((effect) =>
    effect.label.includes('редкий Clairvoyance'),
  )
  равно('Soul Bow: дальность и Skills Range считаются лучнику', soulBowЭффект?.points, 45)

  /* 13. Шлемы с вариантами H./L./M. получают эффект под тип надетой брони. */
  const nightmareHeavy = каталог.sets.find(
    (set) => set.name === 'Nightmare Set' && set.types.includes('heavy'),
  )
  const nightmareLight = каталог.sets.find(
    (set) => set.name === 'Nightmare Set' && set.types.includes('light'),
  )
  const nightmareMagic = каталог.sets.find(
    (set) => set.name === 'Nightmare Set' && set.types.includes('magic'),
  )
  const шлемВарианты = рынок.items.filter(
    (item) =>
      item.kind === 'rare' &&
      item.targetId === 2418 &&
      (item.rareEffects?.length || item.rareEffect),
  )
  const эффектШлема = (kind) => {
    const вариант = шлемВарианты.find((item) => item.setTypes?.includes(kind))
    return (вариант.rareEffects ?? [вариант.rareEffect])[0]
  }
  const проверитьШлем = (cls, набор, kind) => {
    const chest = набор.pieces.find((id) => поId.get(id)?.slot === 'chest')
    const weaponClass = kind === 'magic' ? 'Двуручные посохи' : kind === 'light' ? 'Кинжалы' : 'Мечи'
    const weapon = каталог.items.find(
      (item) =>
        item.grade === 'A' &&
        item.slot === 'r_hand' &&
        item.weaponClass === weaponClass &&
        !item.dual &&
        (kind !== 'heavy' || !item.twoHanded),
    )
    const score = gearScore(
      {
        cls,
        slots: {
          ...слоты,
          rhand: [{ itemId: weapon.id }],
          lhand: kind === 'heavy' ? слоты.lhand : [],
          chest: [{ itemId: chest }],
          head: [{ itemId: 2418, rare: true }],
        },
      },
      options,
    )
    const ожидаемый = эффектШлема(kind)
    const label = `Helm of Nightmare: редкий ${ожидаемый.name}`
    const пункты = effectPoints(ожидаемый.description, ARCHETYPES[cls])
    const найден = score.effects.find((effect) => effect.label === label)
    правда(
      `редкий шлем Nightmare (${kind}): выбран вариант ${kind.toUpperCase()}`,
      найден?.points === пункты && пункты > 0,
      `ожидалось ${label} = ${пункты}, получено ${score.effects.map((effect) => `${effect.label}:${effect.points}`).join(', ')}`,
    )
    правда(
      `редкий шлем Nightmare (${kind}): чужие варианты не считаются`,
      !score.effects.some(
        (effect) => effect.label.includes('Helm of Nightmare: редкий') && effect.label !== label,
      ),
      score.effects.map((effect) => effect.label).join(', '),
    )
  }
  проверитьШлем('Paladin', nightmareHeavy, 'heavy')
  проверитьШлем('Swordsinger', nightmareLight, 'light')
  проверитьШлем('Sorcerer', nightmareMagic, 'magic')

  /* 14. Редкий комплект: set.rareBonuses — сумма всех редких частей. */
  const rareSets = каталог.sets.filter(
    (set) =>
      isArmorSet(set) &&
      set.rareBonuses?.length &&
      ['heavy', 'light', 'magic'].includes(set.types[0]),
  )
  равно('броневых сетов с rareBonuses — 24', rareSets.length, 24)
  for (const set of rareSets) {
    const type = set.types[0]
    const cls = type === 'heavy' ? 'Paladin' : type === 'light' ? 'Swordsinger' : 'Sorcerer'
    const arch = ARCHETYPES[cls]
    const weaponClass = type === 'heavy' ? 'Мечи' : type === 'light' ? 'Кинжалы' : 'Двуручные посохи'
    const weapon = каталог.items.find(
      (item) =>
        item.grade === 'A' &&
        item.slot === 'r_hand' &&
        item.weaponClass === weaponClass &&
        !item.dual &&
        (type !== 'heavy' || !item.twoHanded),
    )
    const required = (set.basePieces?.length ? set.basePieces : set.pieces).filter(
      (id) => id !== set.shieldPiece,
    )
    const базовые = {
      rhand: [{ itemId: weapon.id }],
      lhand: [],
      neck: [],
      ear: [],
      ring: [],
    }
    const поставитьРедкость = (rareIds, withShield, mod) => {
      const result = { ...базовые }
      for (const id of required) {
        result[поId.get(id).slot] = [{ itemId: id, rare: rareIds.includes(id), mod }]
      }
      if (withShield && set.shieldPiece) {
        result.lhand = [{ itemId: set.shieldPiece, rare: true, mod }]
      }
      return result
    }
    const suffix = type === 'heavy' ? 'H.' : type === 'light' ? 'L.' : 'M.'
    const armorGroup = set.rareBonuses.find((group) => group.label?.trim().endsWith(suffix))
    const shieldGroup = set.rareBonuses.find(
      (group) => group.label?.trim().toLowerCase() === 'щит',
    )
    const fit = armorFit(arch, { armorType: type })
    const безРедкости = gearScore({ cls, slots: поставитьРедкость([], false, 6) }, options)
    const полныйРедкий = gearScore(
      { cls, slots: поставитьРедкость(required, Boolean(set.shieldPiece), 6) },
      options,
    )
    const текстБрони = armorGroup.bonuses.join(' ')
    const текстСоЩитом = [текстБрони, ...(shieldGroup?.bonuses ?? [])].join(' ')
    const ожидаемыйРедкий = Math.round(effectPoints(текстБрони, arch, false) * fit)
    const ожидаемыйРедкийСоЩитом = Math.round(
      effectPoints(текстСоЩитом, arch, Boolean(set.shieldPiece)) * fit,
    )
    правда(
      `редкий сет ${set.name} (${type}): выбран этот сет`,
      полныйРедкий.setName === set.name,
      `выбран ${полныйРедкий.setName}`,
    )
    равно(
      `редкий сет ${set.name} (${type}): rareBonuses учтены суммой`,
      полныйРедкий.setRareBonus,
      set.shieldPiece ? ожидаемыйРедкийСоЩитом : ожидаемыйРедкий,
    )
    правда(
      `редкий сет ${set.name} (${type}): редкие части не посчитаны дважды`,
      !полныйРедкий.effects.some((effect) => effect.label.includes('редкий')),
      полныйРедкий.effects.map((effect) => effect.label).join(', '),
    )
    правда(
      `редкий сет ${set.name} (${type}): полный редкий сет выше обычного`,
      полныйРедкий.setRareBonus > 0 && полныйРедкий.total > безРедкости.total,
      `обычный ${безРедкости.total}, редкий ${полныйРедкий.total}`,
    )
    правда(
      `редкий сет ${set.name} (${type}): подсказка GS показывает редкие очки`,
      gearScoreTitle(полныйРедкий).includes(`редкие +${полныйРедкий.setRareBonus}`),
      gearScoreTitle(полныйРедкий),
    )
    if (set.shieldPiece) {
      const безЩита = gearScore({ cls, slots: поставитьРедкость(required, false, 6) }, options)
      равно(
        `редкий сет ${set.name} (${type}): без щита rare-бонус только брони`,
        безЩита.setRareBonus,
        Math.round(effectPoints(текстБрони, arch, false) * fit),
      )
    }
    const однаРедкая = gearScore(
      { cls, slots: поставитьРедкость([required[0]], false, 0) },
      options,
    )
    равно(
      `редкий сет ${set.name} (${type}): частично редкий сет не берёт сумму`,
      однаРедкая.setRareBonus,
      0,
    )
    правда(
      `редкий сет ${set.name} (${type}): частично редкий сет даёт эффект своей части`,
      однаРедкая.effects.some((effect) => effect.label.includes('редкий') && effect.points !== 0),
      однаРедкая.effects.map((effect) => `${effect.label}:${effect.points}`).join(', '),
    )
  }

  /* 14b. Бижутерные наборы не участвуют в GS как сеты брони. */
  const ювелирные = рынок.sets.filter((set) => set.id?.startsWith('jewelry-'))
  правда('ювелирные наборы есть в рынке', ювелирные.length > 0)
  правда(
    'ювелирные наборы не считаются броневыми сетами',
    ювелирные.every((set) => !isArmorSet(set)),
    ювелирные.map((set) => set.id).join(', '),
  )
  {
    const набор = рынок.sets.find((set) => set.id === 'jewelry-majestic-set')
    const pieceOf = (slot) => набор.pieces.find((id) => поId.get(id).slot === slot)
    const ear = pieceOf('l_ear')
    const ring = pieceOf('l_ring')
    const слотыЮвелирки = {
      ...слоты,
      neck: [{ itemId: pieceOf('neck'), rare: true }],
      ear: [
        { itemId: ear, rare: true },
        { itemId: ear, rare: true },
      ],
      ring: [
        { itemId: ring, rare: true },
        { itemId: ring, rare: true },
      ],
    }
    const результат = gearScore({ cls: 'Paladin', slots: слотыЮвелирки }, options)
    равно('ювелирный набор не даёт setRareBonus', результат.setRareBonus, 0)
    правда(
      'ювелирный набор не выбирается как сет брони',
      результат.setName !== 'Majestic Set',
      `сет ${результат.setName}`,
    )
  }

  /* 15. Эпические предметы и олимпиадные короны. */
  for (const [id, cls, expected] of [
    [6660, 'Paladin', 223],
    [6661, 'Paladin', 128],
    [6662, 'Paladin', 174],
    [36454, 'Sorcerer', 197],
    [6659, 'Paladin', 91],
  ]) {
    const item = поId.get(id)
    равно(
      `эпический предмет ${item.name} (${cls}) считается`,
      effectPoints(item.epicBonuses.join(' '), ARCHETYPES[cls]),
      expected,
    )
  }
  {
    const эпик = gearScore(
      {
        cls: 'Paladin',
        slots: { ...слоты, ring: [{ itemId: 6662 }, слоты.ring[1]] },
      },
      options,
    )
    const эффект = эпик.effects.find(
      (item) => item.label.includes('Ring of Core') && item.label.includes('эпический'),
    )
    равно('эпический бонус кольца входит в эффекты персонажа', эффект?.points, 174)
  }
  равно(
    'олимпиадная корона не даёт очков за Resistance to Stun',
    effectPoints('Resistance to Stun +80%. (Только для Олимпиады)', физ),
    0,
  )
  равно(
    'олимпиадная корона не даёт очков за Immunity to Stun',
    effectPoints('Immunity to Stun. (Только для Олимпиады)', физ),
    0,
  )
  {
    const корона = поId.get(6834)
    const сКороной = gearScore(
      { cls: 'Paladin', slots: { ...слоты, head: [{ itemId: корона.id }] } },
      options,
    )
    const сФлагом = gearScore(
      { cls: 'Paladin', slots: { ...слоты, head: [{ itemId: корона.id, rare: true }] } },
      options,
    )
    правда(
      'олимпиадная корона не добавляет эффектов в GS',
      сКороной.effectBonus === 0 && сФлагом.effectBonus === 0,
      `${сКороной.effectBonus} / ${сФлагом.effectBonus}`,
    )
  }

  /* ------------------------------------------------------------- вывод */
  console.log('Средний A-комплект:', средний.total, `(база ${средний.base})`)
  console.log('Заточка меча:', заточки.join(' → '))
  console.log('Цельная броня:', fullbodyScores.join(' → '))
  console.log('\nЖивая партия:')
  for (const char of партия.chars) {
    const scores = gearScoresForChar(char, options)
    const формат = (score) =>
      `${String(score.total).padStart(4)}  база ${String(score.base).padStart(4)}  эффекты ${String(score.effectBonus).padStart(4)}  ${score.best}`
    console.log(`  ${char.name} (${char.cls}): ${формат(scores.main)}`)
    for (const sub of char.subs ?? []) {
      console.log(`    ${sub.cls || 'саб'}: ${формат(scores.subs[sub.id])}`)
    }
  }

  if (process.env.GS_EFFECTS) {
    for (const char of партия.chars) {
      const scores = gearScoresForChar(char, options)
      const all = [scores.main, ...Object.values(scores.subs)]
      for (const score of all) {
        if (!score.effects.length) continue
        console.log(`\n  эффекты ${char.name}:`)
        for (const effect of score.effects) console.log(`    ${effect.points}\t${effect.label}`)
      }
    }
  }

  if (ошибки.length) {
    console.error(`\nПРОВАЛЕНО ${ошибки.length} из ${пройдено}:`)
    for (const ошибка of ошибки) console.error('  ✗ ' + ошибка)
    process.exit(1)
  }
  console.log(`\nВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (${пройдено})`)
} finally {
  rmSync(папка, { recursive: true, force: true })
}
