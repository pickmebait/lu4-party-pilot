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

const корень = new URL('..', import.meta.url)
const каталог = JSON.parse(readFileSync(new URL('../public/items.json', import.meta.url), 'utf8'))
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

const grade = (item, value) => item.gradeName === 'A' && value(item) > 0
const closest = (items, value, target) =>
  [...items].sort((a, b) => Math.abs(value(a) - target) - Math.abs(value(b) - target))[0]

/** Средний A-комплект: каждая вещь ближе всего к медиане своего слота. */
function среднийКомплект() {
  const A = каталог.items.filter((item) => item.gradeName === 'A')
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
  `export { gearScore, gearScoresForChar, effectPoints } from '@/lib/gear-score'
export { ARCHETYPES, armorFit, shieldPolicyFor, weaponFit } from '@/lib/gear-archetypes'`,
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
  const { gearScore, gearScoresForChar, effectPoints, ARCHETYPES, armorFit, shieldPolicyFor, weaponFit } =
    await import(pathToFileURL(выход).href)
  const options = { items: каталог.items, sets: каталог.sets }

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
    (item) => item.gradeName === 'A' && item.fullbody && item.armorType === 'heavy',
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
    (item) => item.gradeName === 'A' && item.fullbody && item.armorType === 'light',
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
    (set) => set.name === 'Nightmare Set' && set.type === 'heavy',
  )
  const слотыСета = (mods, withShield = true) => {
    const result = { ...слоты, legs: [], lhand: [] }
    for (const id of nightmare.pieces) {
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
    (item) => item.gradeName === 'A' && item.slot === 'r_hand' && item.twoHanded,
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
        item.gradeName === 'A' && item.slot === 'head' && !nightmare.pieces.includes(item.id),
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
    (item) => item.gradeName === 'B' && item.dual && item.enchantBonuses?.length,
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
    (item) => item.gradeName === 'A' && item.dual && item.enchantBonuses?.length,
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
  const A = каталог.items.filter((item) => item.gradeName === 'A')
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

  const обычныйЩит = каталог.items.find(
    (item) => item.slot === 'l_hand' && !item.rareEffects?.length && !item.rareEffect,
  )
  const редкийЩит = A.find(
    (item) => item.slot === 'l_hand' && (item.rareEffects?.length || item.rareEffect),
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
