/**
 * Проверка gear score.
 *
 * GS — не сумма статов, а нормализованная оценка комплекта, поэтому ошибка
 * здесь не бросает исключение и не ломает интерфейс: она просто тихо
 * показывает неверное число. Проверяем три вещи, которые нельзя увидеть
 * глазами в списке персонажей:
 *
 *   - средний A-комплект даёт около 1000, как и задумано шкалой;
 *   - после безопасной точки заточка прибавляет всё больше за уровень;
 *   - заточка видна в каждом слоте, включая шлем, перчатки и ботинки;
 *   - полный сет ценится выше разрозненных вещей, а общая заточка сета
 *     считается по самой слабой части;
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
  `export { gearScore, gearScoresForChar, effectPoints } from '@/lib/gear-score'`,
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
  const { gearScore, gearScoresForChar, effectPoints } = await import(pathToFileURL(выход).href)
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
  const слотыСета = (mods) => {
    const result = { ...слоты, legs: [] }
    for (const id of nightmare.pieces) {
      const item = поId.get(id)
      const key = item.slot === 'l_hand' ? 'lhand' : item.slot
      const mod = typeof mods === 'number' ? mods : (mods[key] ?? 0)
      result[key] = [{ itemId: id, mod }]
    }
    return result
  }

  const полный = gearScore({ cls: 'Paladin', slots: слотыСета(0) }, options)
  правда(
    'полный сет даёт бонус за полноту',
    полный.setCompletionBonus > 0 && полный.setName === nightmare.name,
    `сет ${полный.setName}, полнота ${полный.setCompletionBonus}`,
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
  const однаЧетвёрка = сЗаточкой({ head: 4, chest: 6, gloves: 6, feet: 6, lhand: 6 })

  равно('заточка сета считается по самой слабой части', однаЧетвёрка.setEnchantLevel, 4)
  равно('выше +6 бонус сета не растёт', сет8.setEnchantLevel, 6)
  правда(
    'бонус за общую заточку растёт на порогах 3, 4, 5 и 6',
    сет3.setEnchantBonus < сет4.setEnchantBonus &&
      сет4.setEnchantBonus < сет5.setEnchantBonus &&
      сет5.setEnchantBonus < сет6.setEnchantBonus,
    `3: ${сет3.setEnchantBonus}, 4: ${сет4.setEnchantBonus}, 5: ${сет5.setEnchantBonus}, 6: ${сет6.setEnchantBonus}`,
  )

  /* 6. Парное оружие: бонус заточки +4 считается сразу, как SA. */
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
  const физ = { damage: 'physical', armor: 'heavy', shield: true, weapons: ['Мечи'] }
  равно('PvP-урон даёт очки', effectPoints('Damage in PvP +10%.', физ), 40)
  равно('PvP-защита даёт очки', effectPoints('PvP Defense +10%.', физ), 40)
  равно('урон от PvP со знаком минус тоже считается', effectPoints('Damage from PvP -10%.', физ), 40)
  правда('обычный эффект даёт очки', effectPoints('P. Atk. +10%.', физ) > 0)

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
