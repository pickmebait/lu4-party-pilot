/**
 * Проверка правил раздела персонажей.
 *
 * Три вещи, которые считались в четырёх местах по-разному и потому разошлись
 * бы при первой же правке: занятые слоты, границы уровня и годность ника.
 *
 * Проверка запускает код, а не читает исходник: ошибка в подсчёте слотов не
 * бросает исключения, она тихо показывает в шапке «9 из 12» вместо «11 из 12»,
 * и заметить это можно только сверкой с известным ответом.
 */
import { build } from 'esbuild'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const ТЕСТ = `
import { слотыВетки, слотыПерсонажа } from '@/lib/derived.ts'
import {
  addArmorSet,
  addChar,
  addSub,
  addWeaponSet,
  clearLate,
  clearMarksAll,
  clearTalentPreset,
  emptyChar,
  emptyDb,
  emptyTalentPresets,
  equipItem,
  getDb,
  makeSubMain,
  migrateGear,
  removeArmorSet,
  removeTattoo,
  removeWeaponSet,
  replaceDb,
  setAway,
  setLate,
  setTalentLevel,
  setTalentPresetName,
  setSubUnlocked,
  setTattoo,
  tattoosOf,
  talentsOf,
  updateSub,
} from '@/lib/store.ts'
import {
  ARCHETYPES,
  TALENTS,
  TALENT_KINDS,
  archetypeOfClass,
  branchTalentPoints,
  characterTalentPoints,
  freePoints,
  presetSpentPoints,
  talentLevelIn,
  talentsByKind,
  talentsForClass,
} from '@/lib/talents.ts'
import { CLASSES } from '@/lib/classes.ts'
import { TALENT_NAME_MAX, TALENT_PRESETS } from '@/types.ts'
import { migrateTwoHanded, twoHandedIds } from '@/lib/migrations.ts'
import { levelForInput, levelToSave, LEVEL_MIN, LEVEL_MAX } from '@/lib/classes.ts'
import { привестиНик, написаноБезПробелов, НИК_МАКС } from '@/lib/nick.ts'
import {
  autolootLeft,
  autolootUntil,
  autolootUrgency,
  isAutolootForever,
} from '@/lib/autoloot.ts'

let пройдено = 0
const ошибки: string[] = []
const равно = (подпись, получили, ждём) => {
  пройдено++
  const a = JSON.stringify(получили)
  const b = JSON.stringify(ждём)
  if (a !== b) ошибки.push(подпись + '\\n      получили: ' + a + '\\n      ждём:     ' + b)
}
const правда = (подпись, условие) => {
  пройдено++
  if (!условие) ошибки.push(подпись)
}

const вещь = (itemId, mod) => ({ itemId, mod })

/* ---------------------------------------------------- таланты: справочник */

const поВидам = (kind) => TALENTS.filter((t) => t.kind === kind)
равно('в справочнике 206 талантов', TALENTS.length, 206)
равно('базовых талантов 38', поВидам('basic').length, 38)
равно('мастерских талантов 24', поВидам('master').length, 24)
равно(
  'талантов архетипа по 8 на каждый из 9 архетипов',
  ARCHETYPES.map(
    (a) => TALENTS.filter((t) => t.kind === 'arch' && t.archetype === a).length,
  ),
  Array(ARCHETYPES.length).fill(8),
)
равно(
  'мастерских талантов архетипа тоже по 8',
  ARCHETYPES.map(
    (a) => TALENTS.filter((t) => t.kind === 'archmaster' && t.archetype === a).length,
  ),
  Array(ARCHETYPES.length).fill(8),
)
равно('id талантов уникальны', new Set(TALENTS.map((t) => t.id)).size, TALENTS.length)
равно('названия талантов уникальны', new Set(TALENTS.map((t) => t.name)).size, TALENTS.length)
правда(
  'у талантов нужное число уровней',
  TALENTS.every(
    (t) =>
      t.levels.length === (t.kind === 'basic' || t.kind === 'arch' ? 3 : 1) &&
      t.levels.every((text) => typeof text === 'string' && text.trim().length > 0),
  ),
)
правда(
  'у каждого таланта своя иконка в talents/',
  TALENTS.every(
    (t) => typeof t.icon === 'string' && t.icon.startsWith('talents/') && t.icon.endsWith('.png'),
  ),
)

равно(
  'все профессии справочника привязаны к архетипу',
  CLASSES.filter((c) => !archetypeOfClass(c)),
  [],
)
равно('Plains Walker — тот же Разбойник', archetypeOfClass('Plains Walker'), 'Rogue')
равно('Terramancer — Маг', archetypeOfClass('Terramancer'), 'Wizard')
равно('незнакомая профессия без архетипа', archetypeOfClass('Незнакомая'), null)

const видыГладиатора = talentsByKind('Gladiator')
равно(
  'Gladiator получает 38 базовых, 24 мастерских и 8+8 своих архетипов',
  Object.fromEntries(TALENT_KINDS.map((kind) => [kind, видыГладиатора[kind].length])),
  { basic: 38, master: 24, arch: 8, archmaster: 8 },
)
правда(
  'таланты архетипа Gladiator относятся к Warrior',
  видыГладиатора.arch.every((t) => t.archetype === 'Warrior') &&
    видыГладиатора.archmaster.every((t) => t.archetype === 'Warrior'),
)
const видыБезАрхетипа = talentsByKind('Незнакомая')
равно(
  'без архетипа доступны только универсальные таланты',
  Object.fromEntries(TALENT_KINDS.map((kind) => [kind, видыБезАрхетипа[kind].length])),
  { basic: 38, master: 24, arch: 0, archmaster: 0 },
)
правда(
  'чужие архетипы не попадают в список профессии',
  talentsForClass('Bishop').every(
    (t) => t.kind === 'basic' || t.kind === 'master' || t.archetype === 'Healer',
  ),
)

равно('до 39 уровня очков нет', branchTalentPoints(39), {
  basic: 0,
  master: 0,
  arch: 0,
  archmaster: 0,
})
равно(
  'базовые очки начисляются на 40, 45, 50 и 60',
  [39, 40, 44, 45, 49, 50, 59, 60, 75].map((l) => branchTalentPoints(l).basic),
  [0, 1, 1, 2, 2, 3, 3, 4, 4],
)
равно(
  'мастерское очко начисляется на 70',
  [69, 70, 75].map((l) => branchTalentPoints(l).master),
  [0, 1, 1],
)
равно(
  'очки архетипа начисляются на 55 и 65',
  [54, 55, 64, 65, 75].map((l) => branchTalentPoints(l).arch),
  [0, 1, 1, 2, 2],
)
равно(
  'мастерское архетипа начисляется на 75',
  [74, 75].map((l) => branchTalentPoints(l).archmaster),
  [0, 1],
)
равно('ветка 75 уровня даёт 8 очков', branchTalentPoints(75), {
  basic: 4,
  master: 1,
  arch: 2,
  archmaster: 1,
})
равно(
  'четыре слота по 75 дают максимум 32 очка',
  characterTalentPoints({ level: 75, subs: [{ level: 75 }, { level: 75 }, { level: 75 }] }),
  { basic: 16, master: 4, arch: 8, archmaster: 4 },
)

const базаA = TALENTS.find((t) => t.kind === 'basic')
const базаB = TALENTS.find((t) => t.kind === 'basic' && t.id !== базаA.id)
const базаC = TALENTS.find(
  (t) => t.kind === 'basic' && t.id !== базаA.id && t.id !== базаB.id,
)
const архВоин = TALENTS.find((t) => t.kind === 'arch' && t.archetype === 'Warrior')
const архЦелитель = TALENTS.find((t) => t.kind === 'arch' && t.archetype === 'Healer')
const мастA = TALENTS.find((t) => t.kind === 'master')
const архМаст = TALENTS.filter((t) => t.kind === 'archmaster' && t.archetype === 'Warrior')

/* --------------------------------------------------------------- слоты */

// Пустая ветка: слотов в игре двенадцать, занято ни одного.
равно('пустая ветка', слотыВетки({}), { занято: 0, всего: 0 })

// Ветка из двух ячеек в кольцах: считаются обе, а не только первая.
равно(
  'кольца считаются по ячейкам',
  слотыВетки({ ring: [вещь(1, 10), null] }),
  { занято: 1, всего: 2 },
)
равно(
  'обе вещи в кольцах заняты',
  слотыВетки({ ring: [вещь(1, 10), вещь(2, 10)] }),
  { занято: 2, всего: 2 },
)

// Нормализованная ветка: полный набор слотов, шесть занято из двенадцати.
const полная = {
  rhand: [вещь(10, 16)],
  lhand: [null],
  head: [вещь(11, 16)],
  chest: [вещь(12, 16)],
  legs: [вещь(13, 16)],
  gloves: [null],
  feet: [вещь(14, 16)],
  neck: [вещь(15, 16)],
  ear: [вещь(16, 16), null],
  ring: [вещь(17, 16), вещь(18, 16)],
}
равно('нормализованная ветка', слотыВетки(полная), { занято: 9, всего: 12 })

// Дополнительный набор оружия — это ещё две ячейки, и занятая в нём вещь
// входит в счёт наравне с первым набором.
равно(
  'дополнительный набор добавляет две ячейки',
  слотыВетки(полная, [{ rhand: [вещь(30, 12)], lhand: [null] }]),
  { занято: 10, всего: 14 },
)

/*
 * Область видимости названа и различается намеренно: у персонажа с сабом на
 * карточке двенадцать слотов, а в сводке — двадцать четыре.
 *
 * Здесь саб пока сырой, без нормализации, и в нём ровно один слот. Считается
 * то, что на самом деле есть: функция не додумывает недостающие слоты, иначе
 * она показывала бы «занято из двадцати четырёх» тому, у кого надето одно.
 */
const персонаж = {
  id: 'c1', name: 'Алекс', cls: 'SM', level: 85, affil: 'роster',
  slots: полная, subUnlocked: true,
  subs: [{ id: 's1', cls: 'Paladin', level: 80, slots: { rhand: [вещь(20, 15)] } }],
  contacts: {}, away: {},
}
равно('ветка персонажа', слотыВетки(персонаж.slots), { занято: 9, всего: 12 })
равно('саб без нормализации — один слот', слотыПерсонажа(персонаж), { занято: 10, всего: 13 })

// Нормализованный саб добавляет свои двенадцать, и вместе выходит двадцать четыре.
const сНормализованнымСабом = { ...персонаж, subs: [{ ...персонаж.subs[0], slots: полная }] }
равно('нормализованный саб — 24 слота', слотыПерсонажа(сНормализованнымСабом), { занято: 18, всего: 24 })
равно('саб считается отдельно', слотыВетки(персонаж.subs[0].slots), { занято: 1, всего: 1 })

// Пустые слоты не считаются занятыми, но входят в общее число.
правда(
  'пустая ячейка не занята',
  слотыВетки({ rhand: [null] }).занято === 0,
)
правда(
  'пустая ячейка входит в общее число',
  слотыВетки({ rhand: [null] }).всего === 1,
)

/* ---------------------------------------------------- наборы оружия */

/*
 * Наборы проверяются на живом хранилище, а не на копии объекта: важно, что
 * кнопка добавляет набор именно той ветке, куда нажали, и что удаление
 * первого набора не теряет второй. Ошибка здесь не бросает исключения —
 * она просто оставляет человека с пустой рукой.
 */
const id = addChar({ name: 'Наборы', cls: 'Abyss Walker', level: 75 })
setSubUnlocked(id, true)
const subId = addSub(id)
правда('саб создан для проверки наборов', typeof subId === 'string')

const main = { charId: id, subId: null }
const sub = { charId: id, subId }
const сейчас = () => getDb().chars.find((c) => c.id === id)
const наборы = () => сейчас().extraWeaponSets ?? []
const наборыСаба = () => сейчас().subs.find((s) => s.id === subId)?.extraWeaponSets ?? []

равно('второй набор получает номер 1', addWeaponSet(main), 1)
равно('третий набор получает номер 2', addWeaponSet(main), 2)
равно('четвёртый набор не добавляется', addWeaponSet(main), null)
равно('у основной профессии два дополнительных набора', наборы().length, 2)
равно('у саба пока нет дополнительных наборов', наборыСаба(), [])
равно('саб добавляет свой набор независимо', addWeaponSet(sub), 1)
равно('у саба появился один набор', наборыСаба().length, 1)
равно('наборы основной профессии не задеты', наборы().length, 2)

equipItem(main, 'rhand', 0, { id: 101 })
equipItem({ ...main, weaponSet: 1 }, 'rhand', 0, { id: 102 })
equipItem({ ...main, weaponSet: 2 }, 'rhand', 0, { id: 103 })

равно('вещь первого набора на месте', сейчас().slots.rhand[0].itemId, 101)
равно('вещь второго набора на месте', наборы()[0].rhand[0].itemId, 102)
равно('вещь третьего набора на месте', наборы()[1].rhand[0].itemId, 103)
правда(
  'правка дополнительного набора попадает в историю с номером',
  (getDb().history ?? []).some(
    (з) => з.вид === 'слот' && з.charId === id && з.weaponSet === 1,
  ),
)

removeWeaponSet(main, 0)
равно('после удаления первого набора на его месте второй', сейчас().slots.rhand[0].itemId, 102)
равно('третий набор сдвинулся на место второго', наборы()[0].rhand[0].itemId, 103)
равно('после удаления первого осталось два набора', 1 + наборы().length, 2)

removeWeaponSet(main, 1)
равно('последний набор не удаляется', 1 + наборы().length, 1)
равно('вещь в последнем наборе осталась', сейчас().slots.rhand[0].itemId, 102)
равно('удаление на основной не трогает саб', наборыСаба().length, 1)

/* ------------------------------------------------------- наборы брони */

/*
 * Наборы брони устроены как наборы оружия: первый лежит в обычных слотах,
 * дополнительные — отдельным полем. Проверяем тот же набор действий, что и
 * у оружия, плюс цельный доспех: он занимает верх и низ одного набора, а не
 * соседнего.
 */
const броня = () => сейчас().extraArmorSets ?? []
const броняСаба = () => сейчас().subs.find((s) => s.id === subId)?.extraArmorSets ?? []

равно('второй набор брони получает номер 1', addArmorSet(main), 1)
равно('третий набор брони получает номер 2', addArmorSet(main), 2)
равно('четвёртый набор брони не добавляется', addArmorSet(main), null)
равно('у основной профессии два дополнительных набора брони', броня().length, 2)
равно('у саба пока нет дополнительных наборов брони', броняСаба(), [])
равно('саб добавляет свой набор брони независимо', addArmorSet(sub), 1)
равно('у саба появился один набор брони', броняСаба().length, 1)
равно('наборы брони основной профессии не задеты', броня().length, 2)

equipItem(main, 'head', 0, { id: 201 })
equipItem({ ...main, armorSet: 1 }, 'head', 0, { id: 202 })
equipItem({ ...main, armorSet: 2 }, 'chest', 0, { id: 203, fullbody: true })

равно('вещь первого набора брони на месте', сейчас().slots.head[0].itemId, 201)
равно('вещь второго набора брони на месте', броня()[0].head[0].itemId, 202)
равно('цельный доспех третьего набора занял верх', броня()[1].chest[0].itemId, 203)
равно('цельный доспех третьего набора занял низ', броня()[1].legs[0].itemId, 203)
правда('вторая клетка цельного доспеха помечена', броня()[1].legs[0].spans === true)
правда(
  'правка набора брони попадает в историю с номером',
  (getDb().history ?? []).some(
    (з) => з.вид === 'слот' && з.charId === id && з.armorSet === 1,
  ),
)

/*
 * Набор брони принимает только броню, а набор оружия — только оружие.
 * Без этого клик по чужому слоту записал бы вещь не в тот набор.
 */
equipItem({ ...main, armorSet: 1 }, 'rhand', 0, { id: 204 })
равно('набор брони не принимает оружие', сейчас().slots.rhand[0].itemId, 102)
равно('вещь в набор брони не попала', броня()[0].rhand, undefined)

равно('набору оружия добавили место', addWeaponSet(main), 1)
equipItem({ ...main, weaponSet: 1 }, 'head', 0, { id: 205 })
равно('набор оружия не принимает броню', сейчас().slots.head[0].itemId, 201)
равно('вещь в набор оружия не попала', (сейчас().extraWeaponSets ?? [])[0].head, undefined)

removeArmorSet(main, 0)
равно('после удаления первого набора на его месте второй', сейчас().slots.head[0].itemId, 202)
равно('третий набор брони сдвинулся на место второго', броня()[0].chest[0].itemId, 203)
равно('после удаления первого набора осталось два набора брони', 1 + броня().length, 2)

removeArmorSet(main, 1)
равно('последний набор брони не удаляется', 1 + броня().length, 1)
равно('вещь в последнем наборе брони осталась', сейчас().slots.head[0].itemId, 202)
равно('удаление на основной не трогает набор брони саба', броняСаба().length, 1)

// Счёт слотов: дополнительный набор брони добавляет пять ячеек, и занятая
// в нём вещь входит в счёт наравне с первым набором.
равно(
  'дополнительный набор брони добавляет пять ячеек',
  слотыВетки(полная, [], [
    { head: [вещь(40, 5)], chest: [null], legs: [null], gloves: [null], feet: [null] },
  ]),
  { занято: 10, всего: 17 },
)
равно(
  'наборы брони персонажа входят в общий счёт',
  слотыПерсонажа({ ...персонаж, extraArmorSets: [
    { head: [вещь(41, 5)], chest: [null], legs: [null], gloves: [null], feet: [null] },
  ] }),
  { занято: 11, всего: 18 },
)

/* ------------------------------------------------------------ татуировки */

/*
 * Три ячейки на ветку, и место в массиве — это слот. Снятие второй краски
 * не должно сдвигать третью; у основы и саба наборы независимые.
 */
setTattoo(main, 0, 4601)
setTattoo(main, 2, 4607)
равно('краски легли в свои слоты', tattoosOf(сейчас(), null), [4601, null, 4607])
равно('у саба свои пустые татуировки', tattoosOf(сейчас(), subId), [null, null, null])

setTattoo(sub, 1, 4606)
равно('краска саба попала в его слот', tattoosOf(сейчас(), subId), [null, 4606, null])
равно('краска саба не тронула основу', tattoosOf(сейчас(), null), [4601, null, 4607])

setTattoo(main, 1, 4606)
равно('вторая ячейка занята', tattoosOf(сейчас(), null), [4601, 4606, 4607])
setTattoo(main, 1, 0)
равно('снятие второй краски не сдвигает третью', tattoosOf(сейчас(), null), [4601, null, 4607])

setTattoo(main, 3, 4606)
setTattoo(main, -1, 4606)
равно('краска вне трёх ячеек не ставится', tattoosOf(сейчас(), null), [4601, null, 4607])

removeTattoo(sub, 1)
равно('снятие краски очищает только свой слот', tattoosOf(сейчас(), subId), [null, null, null])

/* ---------------------------------------------------- смена основы и саба */

/*
 * «Сделать основой» меняет профили местами целиком: профессию, уровень,
 * экипировку и дополнительные наборы. Иначе новая основа осталась бы с
 * чужими доспехами. Саб при этом сохраняет id, чтобы открытая вкладка не
 * потерялась, а остальные сабы не меняются.
 */
const обмен = addChar({ name: 'Обмен', cls: 'Sorcerer', level: 80 })
setSubUnlocked(обмен, true)
const сабОбмена = addSub(обмен)
updateSub(обмен, сабОбмена, { cls: 'Paladin', level: 75 })
const второйСаб = addSub(обмен)
updateSub(обмен, второйСаб, { cls: 'Bishop', level: 60 })

const основаВетка = { charId: обмен, subId: null }
const сабВетка = { charId: обмен, subId: сабОбмена }
equipItem(основаВетка, 'rhand', 0, { id: 301 })
equipItem(сабВетка, 'rhand', 0, { id: 302 })
addWeaponSet(основаВетка)
addWeaponSet(сабВетка)
equipItem({ ...основаВетка, weaponSet: 1 }, 'rhand', 0, { id: 401 })
equipItem({ ...сабВетка, weaponSet: 1 }, 'rhand', 0, { id: 402 })
setTalentPresetName(основаВетка, 0, 'Основа')
setTalentLevel(основаВетка, 0, базаA.id, 1)
setTalentPresetName(сабВетка, 0, 'Саб')
setTalentLevel(сабВетка, 0, базаA.id, 2)

const обменянный = () => getDb().chars.find((c) => c.id === обмен)
const бывшийСаб = () => обменянный().subs.find((s) => s.id === сабОбмена)
const историяДо = (getDb().history ?? []).length

правда('обмен основы и саба выполнен', makeSubMain(обмен, сабОбмена))
равно('саб стал основной профессией', обменянный().cls, 'Paladin')
равно('вместе с профессией переехал уровень', обменянный().level, 75)
равно('новая основа получила экипировку саба', обменянный().slots.rhand[0].itemId, 302)
равно('новой основе достался набор саба', обменянный().extraWeaponSets[0].rhand[0].itemId, 402)
равно('основа стала сабом', бывшийСаб().cls, 'Sorcerer')
равно('в саб переехал уровень основы', бывшийСаб().level, 80)
равно('в сабе осталась экипировка основы', бывшийСаб().slots.rhand[0].itemId, 301)
равно('в сабе остался набор основы', бывшийСаб().extraWeaponSets[0].rhand[0].itemId, 401)
равно('id саба не изменился', бывшийСаб().id, сабОбмена)
равно(
  'остальные сабы не тронуты',
  обменянный().subs.find((s) => s.id === второйСаб).cls,
  'Bishop',
)
равно(
  'пресеты талантов переехали вместе с профессией',
  talentsOf(обменянный(), null)[0],
  { name: 'Саб', talents: { [String(базаA.id)]: 2 } },
)
равно(
  'бывшая основа сохранила свои пресеты в сабе',
  talentsOf(обменянный(), сабОбмена)[0],
  { name: 'Основа', talents: { [String(базаA.id)]: 1 } },
)
равно('несуществующий саб не меняет основу', makeSubMain(обмен, 'нет-такого'), false)
равно('обмен не пишет историю переодевания', (getDb().history ?? []).length, историяДо)

/* ------------------------------------------------ миграция двуручного оружия */

/*
 * Кастеты стали двуручными. Миграция должна не просто дорисовать вторую
 * руку, а сохранить всё, что было надето слева: вещь уходит в казну с
 * заточкой, SA и редким эффектом, а не пропадает.
 */
const idКастета = 268
const idsКастетов = twoHandedIds([
  { id: idКастета, weaponClass: 'Кастеты', twoHanded: true },
  { id: 9999, weaponClass: 'Меч' },
])
равно('двуручное находится по признаку справочника', [...idsКастетов], [idКастета])

const кастет = (mod = 10) => ({ itemId: idКастета, mod, sa: 'Health' })
const вРуке = (item) => ({ rhand: [item], lhand: [null] })
const базаСКастетом = (slots, extra = {}) => ({
  ...emptyDb(),
  chars: [{ ...emptyChar(), id: 'fist', name: 'Кулак', slots, ...extra }],
})
const момент = '2026-10-24T00:00:00.000Z'

const исходная = базаСКастетом(вРуке(кастет()))
const раз = migrateTwoHanded(исходная, idsКастетов, момент)
равно('кастет мигрировал', раз.changed, true)
равно('правая рука без spans', раз.db.chars[0].slots.rhand, [кастет()])
равно(
  'левая рука — вторая ячейка кастета',
  раз.db.chars[0].slots.lhand,
  [{ ...кастет(), spans: true }],
)
равно('при пустой левой руке в казну ничего не ушло', раз.moved, [])
равно('казна не тронута', раз.db.warehouse, исходная.warehouse)

const повтор = migrateTwoHanded(раз.db, idsКастетов, момент)
равно('повторная миграция ничего не меняет', повтор.changed, false)
правда('повторная миграция возвращает ту же базу', повтор.db === раз.db)

const сЩитом = базаСКастетом({
  rhand: [кастет()],
  lhand: [{ itemId: 100, mod: 5, sa: 'Health', rare: true }],
})
сЩитом.warehouse = { stacks: [{ itemId: 100, count: 2 }], log: [] }
const снят = migrateTwoHanded(сЩитом, idsКастетов, момент)
равно('снятая вещь отмечена', снят.moved, [100])
равно(
  'снятая вещь добавлена в существующую стопку',
  снят.db.warehouse.stacks,
  [{ itemId: 100, count: 3 }],
)
равно(
  'в левой руке теперь кастет',
  снят.db.chars[0].slots.lhand,
  [{ ...кастет(), spans: true }],
)
const запись = снят.db.warehouse.log[0]
равно(
  'запись в журнале от миграции',
  { who: запись.who, dir: запись.dir, itemId: запись.itemId, count: запись.count, ts: запись.ts },
  { who: 'Миграция', dir: 'in', itemId: 100, count: 1, ts: момент },
)
правда(
  'в журнале сохранены свойства снятой вещи',
  запись.note.includes('заточка +5') &&
    запись.note.includes('SA: Health') &&
    запись.note.includes('редкий эффект'),
)

const сНовым = базаСКастетом({
  rhand: [кастет()],
  lhand: [{ itemId: 101 }],
})
const новый = migrateTwoHanded(сНовым, idsКастетов, момент)
равно('новая вещь в казне одной штукой', новый.db.warehouse.stacks, [
  { itemId: 101, count: 1 },
])

/*
 * Миграция проходит по всем веткам: основная профессия, сабы и наборы
 * оружия. Иначе мастер поправил бы только первый набор, а в остальных
 * кастет остался бы односторонним.
 */
const ветки = базаСКастетом(
  { rhand: [кастет()], lhand: [null] },
  {
    subUnlocked: true,
    subs: [
      { id: 's1', cls: 'Paladin', level: 80, slots: { rhand: [кастет(5)], lhand: [{ itemId: 200 }] } },
    ],
    extraWeaponSets: [
      { rhand: [кастет(7)], lhand: [null] },
      { rhand: [кастет(8)], lhand: [{ itemId: 201, sa: 'Haste' }] },
    ],
  },
)
const поВсемВеткам = migrateTwoHanded(ветки, idsКастетов, момент)
равно(
  'в сабе вторая рука занята',
  поВсемВеткам.db.chars[0].subs[0].slots.lhand,
  [{ ...кастет(5), spans: true }],
)
равно(
  'во втором наборе вторая рука занята',
  поВсемВеткам.db.chars[0].extraWeaponSets[0].lhand,
  [{ ...кастет(7), spans: true }],
)
равно(
  'в третьем наборе вещь ушла в казну',
  поВсемВеткам.db.chars[0].extraWeaponSets[1].lhand,
  [{ ...кастет(8), spans: true }],
)
равно(
  'из саба и набора сняты обе вещи',
  [...поВсемВеткам.moved].sort((a, b) => a - b),
  [200, 201],
)

// Второй кастет в левой руке — отдельная вещь, а не пара: её тоже в казну.
const двеВещи = базаСКастетом({
  rhand: [кастет()],
  lhand: [кастет(3)],
})
const однаВещь = migrateTwoHanded(двеВещи, idsКастетов, момент)
равно('второй кастет не пропал', однаВещь.moved, [idКастета])
равно('второй кастет лёг в казну', однаВещь.db.warehouse.stacks, [
  { itemId: idКастета, count: 1 },
])

const готово = базаСКастетом({
  rhand: [кастет()],
  lhand: [{ ...кастет(), spans: true }],
})
равно('исправленная база не переписывается', migrateTwoHanded(готово, idsКастетов).changed, false)

/*
 * Порядок полей не должен означать изменение.
 *
 * База приходит из normalizeSlotCells, где spans стоит перед sa и rare, а
 * миграция собирала вторую руку копией правой и дописывала spans в конец.
 * Поля те же, значения те же — но JSON.stringify видел другую строку и
 * сообщал changed. На живой базе это давало коммит каждые несколько секунд:
 * saved → migrate → saved. Проверяем именно тот порядок, что даёт хранилище.
 */
const поПорядкуХранилища = базаСКастетом({
  rhand: [{ itemId: idКастета, mod: 4, rare: true }],
  lhand: [{ itemId: idКастета, mod: 4, spans: true, rare: true }],
})
равно(
  'порядок полей не считается изменением',
  migrateTwoHanded(поПорядкуХранилища, idsКастетов, момент).changed,
  false,
)

const сSAПоПорядкуХранилища = базаСКастетом({
  rhand: [{ itemId: idКастета, mod: 10, sa: 'Health' }],
  lhand: [{ itemId: idКастета, mod: 10, spans: true, sa: 'Health' }],
})
равно(
  'порядок полей с SA не считается изменением',
  migrateTwoHanded(сSAПоПорядкуХранилища, idsКастетов, момент).changed,
  false,
)

const неКастет = базаСКастетом({
  rhand: [{ itemId: 5 }],
  lhand: [{ itemId: 6 }],
})
const безКастетов = migrateTwoHanded(неКастет, idsКастетов)
равно('обычное оружие не трогается', безКастетов.changed, false)
правда('база без двуручных возвращается как есть', безКастетов.db === неКастет)
равно('пустой набор двуручных ничего не делает', migrateTwoHanded(исходная, new Set()).changed, false)

/*
 * Копьё — тоже двуручное. Признак приходит из справочника, поэтому миграция
 * обязана закрыть левую руку и у него, а не только у кастета.
 */
const idКопья = 297
const idsКопий = twoHandedIds([
  { id: idКопья, weaponClass: 'Копья', twoHanded: true },
  { id: idКастета, weaponClass: 'Кастеты', twoHanded: true },
])
const копьё = { itemId: idКопья, mod: 4, sa: 'Guidance' }
const сКопьём = базаСКастетом(вРуке(копьё))
const миграцияКопья = migrateTwoHanded(сКопьём, idsКопий, момент)
равно('копьё мигрировало', миграцияКопья.changed, true)
равно(
  'у копья вторая рука занята',
  миграцияКопья.db.chars[0].slots.lhand,
  [{ ...копьё, spans: true }],
)
равно('у копья в казну ничего не ушло', миграцияКопья.moved, [])

// Обёртка хранилища — то, что запускает приложение после загрузки справочника.
const стараяБаза = базаСКастетом(вРуке(кастет()))
replaceDb(стараяБаза)
равно(
  'обёртка мигрирует базу',
  migrateGear([{ id: idКастета, weaponClass: 'Кастеты', twoHanded: true }]),
  true,
)
равно(
  'обёртка записала вторую руку',
  getDb().chars[0].slots.lhand,
  [{ ...кастет(), spans: true }],
)
равно(
  'повторный запуск обёртки молчит',
  migrateGear([{ id: idКастета, weaponClass: 'Кастеты', twoHanded: true }]),
  false,
)

/*
 * Старая база могла не знать о татуировках вовсе, а в новой могли остаться
 * нули от прежней формы. При загрузке всегда должно получиться три ячейки,
 * и место краски сохраняется.
 */
const безТату = базаСКастетом(вРуке(кастет()))
delete безТату.chars[0].tattoos
replaceDb(безТату)
равно('старая база получила три пустые ячейки', getDb().chars[0].tattoos, [null, null, null])

const сМусором = базаСКастетом(вРуке(кастет()))
сМусором.chars[0].tattoos = [4601, 'мусор', 4606, 4607]
replaceDb(сМусором)
равно('мусор и лишние ячейки отброшены', getDb().chars[0].tattoos, [4601, null, 4606])

/* ---------------------------------------------- отсутствия и опоздания */

const безОпозданий = базаСКастетом(вРуке(кастет()))
delete безОпозданий.chars[0].late
replaceDb(безОпозданий)
равно('старая база без опозданий не обрастает пустым полем', getDb().chars[0].late, undefined)

const сОпозданиями = базаСКастетом(вРуке(кастет()), {
  away: { '2026-10-07': true },
  late: {
    '2026-10-07': true,
    '2026-10-08': true,
    '2026-10-09': 'да',
    'не-дата': true,
  },
})
replaceDb(сОпозданиями)
равно(
  'при пересечении отсутствие важнее опоздания, мусор отброшен',
  getDb().chars[0].late,
  { '2026-10-08': true },
)

replaceDb(базаСКастетом(вРуке(кастет()), { away: { '2026-10-07': true } }))
setLate('fist', ['2026-10-07', '2026-10-08'])
равно('опоздание снимает отсутствие на тот же день', getDb().chars[0].away, {})
равно(
  'опоздание записано',
  getDb().chars[0].late,
  { '2026-10-07': true, '2026-10-08': true },
)
setAway('fist', ['2026-10-07'])
равно('отсутствие снимает опоздание на тот же день', getDb().chars[0].late, {
  '2026-10-08': true,
})
равно('отсутствие записано', getDb().chars[0].away, { '2026-10-07': true })
setLate('fist', ['2026-10-09'])
clearLate('fist', ['2026-10-08'])
равно('снятие опоздания не трогает чужие дни', getDb().chars[0].late, {
  '2026-10-09': true,
})
clearMarksAll(['2026-10-07', '2026-10-09'])
равно(
  'снять у всех убирает и отсутствия, и опоздания',
  [getDb().chars[0].away, getDb().chars[0].late],
  [{}, undefined],
)

/* ------------------------------------------------- таланты: хранилище */

const идТал = addChar({ name: 'Талант', cls: 'Gladiator', level: 75 })
setSubUnlocked(идТал, true)
const сабТал = addSub(идТал)
updateSub(идТал, сабТал, { cls: 'Paladin', level: 75 })
const веткаТал = { charId: идТал, subId: null }
const веткаТалСаб = { charId: идТал, subId: сабТал }
const талСейчас = () => getDb().chars.find((c) => c.id === идТал)
const талОсн = () => talentsOf(талСейчас(), null)
const талСб = () => talentsOf(талСейчас(), сабТал)

равно('новая ветка получила 4 пустых пресета', талОсн(), emptyTalentPresets())
равно('у саба свои 4 пустых пресета', талСб(), emptyTalentPresets())

const длинноеИмя = 'Очень длинное название пресета'
setTalentPresetName(веткаТал, 0, длинноеИмя)
равно(
  'название пресета обрезано до 16 символов',
  талОсн()[0].name,
  Array.from(длинноеИмя).slice(0, TALENT_NAME_MAX).join(''),
)
setTalentPresetName(веткаТал, 4, 'Мимо')
равно('пятый пресет не создаётся', талОсн().length, TALENT_PRESETS)

setTalentLevel(веткаТал, 0, архЦелитель.id, 1)
равно('талант чужого архетипа не записывается', талОсн()[0].talents[String(архЦелитель.id)], undefined)
setTalentLevel(веткаТал, 0, базаA.id, 99)
равно('уровень сверх максимума не пишется', талОсн()[0].talents[String(базаA.id)], undefined)

setTalentLevel(веткаТал, 0, базаA.id, 3)
setTalentLevel(веткаТал, 0, базаB.id, 3)
равно(
  'три уровня двух базовых талантов записаны',
  [talentLevelIn(талОсн()[0], базаA.id), talentLevelIn(талОсн()[0], базаB.id)],
  [3, 3],
)
равно('базовые очки пресета посчитаны', presetSpentPoints(талОсн()[0], 'Gladiator').basic, 6)
равно(
  'свободных базовых осталось два',
  freePoints(characterTalentPoints(талСейчас()), presetSpentPoints(талОсн()[0], 'Gladiator')).basic,
  2,
)
setTalentLevel(веткаТал, 0, базаC.id, 3)
равно(
  'третий талант на 3 уровень не помещается в запас',
  талОсн()[0].talents[String(базаC.id)],
  undefined,
)
setTalentLevel(веткаТал, 0, базаC.id, 2)
равно(
  'на оставшиеся два очка третий берётся на второй уровень',
  талОсн()[0].talents[String(базаC.id)],
  2,
)
равно('потрачено ровно восемь базовых очков', presetSpentPoints(талОсн()[0], 'Gladiator').basic, 8)

setTalentLevel(веткаТал, 0, архВоин.id, 3)
равно('талант архетипа взят на 3 уровень', talentLevelIn(талОсн()[0], архВоин.id), 3)
const архВоин2 = TALENTS.find(
  (t) => t.kind === 'arch' && t.archetype === 'Warrior' && t.id !== архВоин.id,
)
setTalentLevel(веткаТал, 0, архВоин2.id, 2)
равно(
  'на пятое очко архетипа не хватает запаса',
  талОсн()[0].talents[String(архВоин2.id)],
  undefined,
)
setTalentLevel(веткаТал, 0, архВоин2.id, 1)
равно(
  'на оставшееся очко второй талант архетипа взят',
  талОсн()[0].talents[String(архВоин2.id)],
  1,
)

setTalentLevel(веткаТал, 0, архМаст[0].id, 1)
setTalentLevel(веткаТал, 0, архМаст[1].id, 1)
setTalentLevel(веткаТал, 0, архМаст[2].id, 1)
равно(
  'третий мастерский архетипа не влезает в два очка',
  талОсн()[0].talents[String(архМаст[2].id)],
  undefined,
)

const мастB = TALENTS.find((t) => t.kind === 'master' && t.id !== мастA.id)
const мастC = TALENTS.find(
  (t) => t.kind === 'master' && t.id !== мастA.id && t.id !== мастB.id,
)
setTalentLevel(веткаТал, 0, мастA.id, 1)
setTalentLevel(веткаТал, 0, мастB.id, 1)
setTalentLevel(веткаТал, 0, мастC.id, 1)
равно(
  'два мастерских таланта взяты, третий не влезает',
  [
    талОсн()[0].talents[String(мастA.id)],
    талОсн()[0].talents[String(мастB.id)],
    талОсн()[0].talents[String(мастC.id)],
  ],
  [1, 1, undefined],
)

setTalentPresetName(веткаТал, 1, 'Второй')
setTalentLevel(веткаТал, 1, базаA.id, 3)
равно('второй пресет тратит свой запас независимо', presetSpentPoints(талОсн()[1], 'Gladiator').basic, 3)
равно('первый пресет не изменился', presetSpentPoints(талОсн()[0], 'Gladiator').basic, 8)
setTalentPresetName(веткаТал, 1, '')
равно('название пресета можно очистить', талОсн()[1].name, '')
равно(
  'очистка названия не трогает выбранные таланты',
  талОсн()[1].talents[String(базаA.id)],
  3,
)
setTalentPresetName(веткаТал, 1, 'Второй')

setTalentLevel(веткаТалСаб, 0, базаA.id, 3)
равно('саб тратит тот же запас независимо от основы', presetSpentPoints(талСб()[0], 'Paladin').basic, 3)
равно('основа от саба не поменялась', presetSpentPoints(талОсн()[0], 'Gladiator').basic, 8)
const архРыцарь = TALENTS.find((t) => t.kind === 'arch' && t.archetype === 'Knight')
setTalentLevel(веткаТалСаб, 0, архРыцарь.id, 2)
равно('саб изучает таланты своего архетипа', talentLevelIn(талСб()[0], архРыцарь.id), 2)

setTalentLevel(веткаТал, 0, базаA.id, 1)
равно(
  'понижение уровня пересчитывает запас',
  [talentLevelIn(талОсн()[0], базаA.id), presetSpentPoints(талОсн()[0], 'Gladiator').basic],
  [1, 6],
)
setTalentLevel(веткаТал, 0, базаA.id, 0)
равно('нулевой уровень убирает талант', талОсн()[0].talents[String(базаA.id)], undefined)
равно('после снятия базовых стало 5', presetSpentPoints(талОсн()[0], 'Gladiator').basic, 5)

const имяДо = талОсн()[0].name
clearTalentPreset(веткаТал, 0)
равно('очистка снимает все таланты пресета', талОсн()[0].talents, {})
равно('очистка сохраняет название пресета', талОсн()[0].name, имяДо)
равно('соседний пресет не очищен', талОсн()[1].talents[String(базаA.id)], 3)
равно('пресет саба не очищен', талСб()[0].talents[String(базаA.id)], 3)
равно(
  'талант архетипа чужой профессии не занимает очки',
  presetSpentPoints({ name: '', talents: { [String(архВоин.id)]: 2 } }, 'Bishop').arch,
  0,
)

const стараяСТалантами = базаСКастетом(вРуке(кастет()))
delete стараяСТалантами.chars[0].talents
стараяСТалантами.chars[0].subUnlocked = true
стараяСТалантами.chars[0].subs = [{ id: 's-old', cls: 'Paladin', level: 75, slots: {} }]
replaceDb(стараяСТалантами)
равно(
  'старая база получила 4 пустых пресета основы',
  getDb().chars[0].talents,
  emptyTalentPresets(),
)
равно(
  'старая база получила 4 пустых пресета саба',
  getDb().chars[0].subs[0].talents,
  emptyTalentPresets(),
)

const сырыеТаланты = базаСКастетом(вРуке(кастет()))
сырыеТаланты.chars[0].talents = [
  {
    name: '12345678901234567890',
    talents: {
      [базаA.id]: 99,
      [базаB.id]: 'мусор',
      987654321: 2,
      [архВоин.id]: 2,
    },
  },
  null,
  { name: 42, talents: [1, 2, 3] },
  { name: 'Четвёртый', talents: { [базаC.id]: -1, [мастA.id]: 1.9 } },
  { name: 'Лишний', talents: {} },
]
replaceDb(сырыеТаланты)
const норма = getDb().chars[0].talents
равно('в базе всегда ровно 4 пресета', норма.length, 4)
равно('длинное имя обрезано при загрузке', норма[0].name, '1234567890123456')
равно(
  'уровень ограничен, мусор и неизвестные id отброшены',
  норма[0].talents,
  { [String(базаA.id)]: 3, [String(архВоин.id)]: 2 },
)
равно('пустой пресет стал формой по умолчанию', норма[1], { name: '', talents: {} })
равно('нестроковое имя и массив талантов отброшены', норма[2], { name: '', talents: {} })
равно(
  'дробный уровень усечён, отрицательный отброшен',
  норма[3],
  { name: 'Четвёртый', talents: { [String(мастA.id)]: 1 } },
)

/* ------------------------------------------------------------- автолут */

равно('автолут: остаток считается от покупки', autolootLeft({ from: '2026-10-01', days: 30 }, '2026-10-11'), 20)
равно('автолут: последний день — один', autolootLeft({ from: '2026-10-01', days: 30 }, '2026-10-30'), 1)
равно('автолут: после срока — ноль', autolootLeft({ from: '2026-10-01', days: 30 }, '2026-10-31'), 0)
равно('автолут: просрочка не обрезается', autolootLeft({ from: '2026-10-01', days: 3 }, '2026-10-10'), -6)
равно('автолут: пустой — null', autolootLeft(undefined, '2026-10-11'), null)
равно('автолут: дата без срока — null', autolootLeft({ from: 'мусор', days: 30 }, '2026-10-11'), null)
равно('автолут: дата окончания', autolootUntil({ from: '2026-10-01', days: 30 }, '2026-10-11'), '2026-10-31')
равно('автолут: порог срочности — три дня', [autolootUrgency(3), autolootUrgency(4)], ['low', 'ok'])
правда('автолут: вечный не истекает', isAutolootForever({ from: '2026-01-01', days: 0 }) && autolootLeft({ from: '2026-01-01', days: 0 }, '2030-01-01') === Infinity)
равно('автолут: у вечного нет даты окончания', autolootUntil({ from: '2026-01-01', days: 0 }, '2026-10-11'), '')

const базаАвтолута = emptyDb()
базаАвтолута.chars = [
  { ...emptyChar(), id: 'a1', name: 'Срок', autoloot: { from: '2026-10-01', days: 30 } },
  { ...emptyChar(), id: 'a2', name: 'Вечный', autoloot: { from: '2026-10-01', days: 0 } },
  { ...emptyChar(), id: 'a3', name: 'Половина', autoloot: { from: '2026-10-01', days: null } },
  { ...emptyChar(), id: 'a4', name: 'Мусор', autoloot: { from: 'когда-то', days: 30 } },
  { ...emptyChar(), id: 'a5', name: 'Без поля' },
]
replaceDb(базаАвтолута)
равно(
  'автолут сохраняется при загрузке, половинные и битые записи отброшены',
  getDb().chars.map((c) => c.autoloot ?? null),
  [
    { from: '2026-10-01', days: 30 },
    { from: '2026-10-01', days: 0 },
    null,
    null,
    null,
  ],
)

/* -------------------------------------------------------------- уровень */

// При вводе: только цифры, не больше двух, верхняя граница сразу.
равно('буквы отбрасываются', levelForInput('a1b2'), '12')
равно('больше двух цифр не берём', levelForInput('123'), '12')
равно('выше потолка режется', levelForInput('99'), String(LEVEL_MAX))
равно('ноль при наборе остаётся нулём', levelForInput('0'), '0')
равно('пустое поле — пустое', levelForInput(''), '')
правда('пробелы и минус не мешают', levelForInput(' -4') === '4')

/*
 * При сохранении границы полные, и это не расхождение, а разное назначение:
 * в поле «0» в начале ввода — ещё не ноль, а в базе ноль означает «не указан».
 */
равно('пустое поле сохраняется нулём', levelToSave(''), 0)
равно('ноль при сохранении поднимается к минимуму', levelToSave('0'), LEVEL_MIN)
равно('выше потолка режется при сохранении', levelToSave('99'), LEVEL_MAX)
равно('обычное значение без изменений', levelToSave('42'), 42)
равно('разбирается и мусор', levelToSave('abc'), 0)
равно('хвост после двух цифр отбрасывается', levelToSave('4212'), 42)

/* ----------------------------------------------------------------- ник */

равно('пробелы убираются', привестиНик('А л е к с'), 'Алекс')
равно('длинный ник обрезается', привестиНик('а'.repeat(40)).length, НИК_МАКС)
равно('счёт по символам, а не по байтам', привестиНик('а'.repeat(16)).length, 16)
равно('иероглифы — символы, а не байты', привестиНик('战'.repeat(16)).length, 16)
равно('короткий китайский ник целиком', привестиНик('战战战战战战').length, 6)
равно('не строка — пусто', привестиНик(null), '')
равно('сырое не обрезается', написаноБезПробелов('а'.repeat(40)).length, 40)

export default { пройдено, ошибки }
`

const папка = mkdtempSync(join(tmpdir(), 'персонажи-'))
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
