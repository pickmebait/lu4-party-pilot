/**
 * Проверка модели рейдов: окно респауна, статусы, фильтры и карта.
 *
 * Раздел не сохраняет собственных данных: справочник статический, а отметки
 * и аккаунты лежат в общей базе. Поэтому ошибка здесь не роняет сохранение,
 * а просто показывает неверное окно — и до неё нужно добраться проверкой,
 * а не глазами через шесть часов после убийства.
 */
import { build } from 'esbuild'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// Тесты времени не должны зависеть от пояса машины, на которой их запустили.
process.env.TZ = 'Europe/Moscow'

const ТЕСТ = `
import {
  DEFAULT_NICK_COLOR,
  flatRaidDrops,
  lastRaidKill,
  raidClock,
  raidDuration,
  raidEpicNext,
  raidEpicPhase,
  raidInputInstant,
  raidInputValue,
  raidKillChronicle,
  raidKillDrops,
  raidMarkerLayout,
  raidCanMark,
  raidCanRecalc,
  raidIsPotential,
  raidMatches,
  raidQueueRange,
  raidStatus,
  raidTimelineSpan,
  raidTimelineStep,
  raidTimelineTicks,
  raidWindow,
  raidWindowDay,
  raidWindowLabel,
  safeNickColor,
} from '@/lib/raids.ts'

let пройдено = 0
const ошибки = []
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

const ЧАС = 3_600_000
const НАЧАЛО = Date.UTC(2026, 0, 10, 12)
const item = (name, chance = '10%') => ({ name, grade: '', icon: null, count: '1', chance, chanceValue: 10, effectiveChance: 10, url: null })
const boss = {
  id: 25375,
  name: 'Zombie Lord Ferkel',
  nameEn: 'Zombie Lord Ferkel Raid Boss',
  type: 'Нежить',
  level: 20,
  band: { key: '20-39', label: '20–39', from: 20, to: 39 },
  section: 'Боссы 20-24 ур.',
  respawn: { type: 'interval', text: '6 часов ± 2 часа', hours: 6, varianceHours: 2 },
  stats: { hp: 87695 },
  skills: [],
  drops: {
    groups: [
      { chance: 100, id: null, items: [item('Ring Mail Breastplate')] },
      { chance: 100, id: null, items: [item('Ring Mail Breastplate'), item('Bone Staff')] },
    ],
    uniqueCount: 2,
    top: [],
  },
  description: '',
  icon: null,
  image: null,
  map: { image: '', width: 3004, height: 3004, point: { x: 10, y: 20 } },
  url: 'https://masterwork.wiki/lu4-gamma/npc/25375-zombie-lord-ferkel',
  spawnUrl: 'https://masterwork.wiki/lu4-gamma/npc/spawn/25375-zombie-lord-ferkel',
}

/* ------------------------------------------------------------- респаун */

равно(
  'окно с разбросом начинается раньше среднего',
  raidWindow(boss, НАЧАЛО),
  { start: НАЧАЛО + 4 * ЧАС, end: НАЧАЛО + 8 * ЧАС },
)
равно(
  'без разброса окно — точное время',
  raidWindow({ ...boss, respawn: { ...boss.respawn, varianceHours: null } }, НАЧАЛО),
  { start: НАЧАЛО + 6 * ЧАС, end: НАЧАЛО + 6 * ЧАС },
)
равно(
  'второй цикл добавляет ещё один диапазон',
  raidWindow(boss, НАЧАЛО, 2),
  { start: НАЧАЛО + 8 * ЧАС, end: НАЧАЛО + 16 * ЧАС },
)
const быстрый = { ...boss, respawn: { ...boss.respawn, hours: 4, varianceHours: 2 } }
равно(
  '4±2: первое окно +2…+6',
  raidWindow(быстрый, НАЧАЛО),
  { start: НАЧАЛО + 2 * ЧАС, end: НАЧАЛО + 6 * ЧАС },
)
равно(
  '4±2: после пересчёта +4…+12',
  raidWindow(быстрый, НАЧАЛО, 2),
  { start: НАЧАЛО + 4 * ЧАС, end: НАЧАЛО + 12 * ЧАС },
)
равно(
  '4±2: третий цикл +6…+18',
  raidWindow(быстрый, НАЧАЛО, 3),
  { start: НАЧАЛО + 6 * ЧАС, end: НАЧАЛО + 18 * ЧАС },
)
правда(
  'пересчёт доступен, пока диапазон уже суток',
  raidCanRecalc(raidStatus(быстрый, НАЧАЛО, НАЧАЛО + 31 * ЧАС, 5)),
)
правда(
  'на сутках пересчёт останавливается',
  !raidCanRecalc(raidStatus(быстрый, НАЧАЛО, НАЧАЛО + 40 * ЧАС, 6)),
)
равно('без отметки окна нет', raidWindow(boss, null), null)

const местное = (день, час) => new Date(2026, 0, день, час).getTime()
const дневное = raidWindow(boss, местное(10, 10))
равно('окно внутри суток подписано временем', raidWindowLabel(дневное), '14:00–18:00')
равно('у окна внутри суток есть день', raidWindowDay(дневное), '10 янв')
const ночное = raidWindow(
  { ...boss, respawn: { ...boss.respawn, varianceHours: 4 } },
  местное(10, 18),
)
равно('окно через полночь подписано датами', raidWindowLabel(ночное), '10 янв, 20:00 — 11 янв, 04:00')
равно('у окна через полночь день не дублируется', raidWindowDay(ночное), '')
равно('у фиксированного респауна окна нет', raidWindow(
  { ...boss, respawn: { type: 'fixed', text: 'каждый вторник', hours: null, varianceHours: null } },
  НАЧАЛО,
), null)

/* -------------------------------------------------------------- статусы */

равно('без отметки — не отслеживается', raidStatus(boss, null, НАЧАЛО).kind, 'untracked')
равно('за час до окна — ждём', raidStatus(boss, НАЧАЛО, НАЧАЛО + 3 * ЧАС).kind, 'waiting')
равно('в начале окна — открыто', raidStatus(boss, НАЧАЛО, НАЧАЛО + 4 * ЧАС).kind, 'open')
равно('в конце окна — ещё открыто', raidStatus(boss, НАЧАЛО, НАЧАЛО + 8 * ЧАС).kind, 'open')
равно('после окна — просрочено', raidStatus(boss, НАЧАЛО, НАЧАЛО + 9 * ЧАС).kind, 'overdue')
равно(
  'у фиксированного окна нет, но отметка сохраняется',
  raidStatus({ ...boss, respawn: { type: 'fixed', text: 'вторник', hours: null, varianceHours: null } }, НАЧАЛО, НАЧАЛО),
  { kind: 'epic', label: 'эпический босс', short: 'эпик', window: null, kill: НАЧАЛО, cycles: 1 },
)
правда('интервального можно отметить', raidCanMark(boss))
правда(
  'фиксированного можно отметить',
  raidCanMark({ ...boss, respawn: { type: 'fixed', text: 'вторник', hours: null, varianceHours: null } }),
)

/* ------------------------------------------------------- эпики и пульсация */

{
  const эпик = {
    ...boss,
    id: 29001,
    name: 'Ant Queen',
    respawn: { type: 'fixed', text: 'каждую неделю, 22:00', hours: null, varianceHours: null },
  }
  // Ant Queen: ближайший якорь 26 октября 2026, 22:00 по Москве = 19:00 UTC.
  const респ = Date.UTC(2026, 9, 26, 19, 0)
  const ближайший = raidEpicNext(эпик, Date.UTC(2026, 9, 26, 10, 0))
  равно('в ростре у эпика время респа, а не «эпик»', ближайший?.label, 'сегодня, 22:00')
  равно('ближайший респ отдаёт точный момент', ближайший?.at, респ)
  равно('днём до респа эпик ещё не пульсирует', raidEpicPhase(эпик, респ - 2 * ЧАС), 'today')
  равно('за час до респа начинается пульс', raidEpicPhase(эпик, респ - ЧАС), 'pulse')
  равно('в момент респа пульс продолжается', raidEpicPhase(эпик, респ), 'pulse')
  равно('через час после респа пульс ещё идёт', raidEpicPhase(эпик, респ + ЧАС), 'pulse')
  равно('через час и минуту эпик снова серый', raidEpicPhase(эпик, респ + ЧАС + 60_000), 'off')
  равно('в чужой день респа нет — серый', raidEpicPhase(эпик, респ - 24 * ЧАС), 'off')
  равно(
    'во время пульса ростер показывает сегодняшний респ',
    raidEpicNext(эпик, респ + 30 * 60_000)?.label,
    'сегодня, 22:00',
  )
  равно(
    'после пульса ростер показывает следующий круг',
    raidEpicNext(эпик, респ + ЧАС + 60_000)?.label,
    'через 7 дн, 22:00',
  )
  равно('у обычного босса фазы эпика нет', raidEpicPhase(boss, респ), 'off')
}
правда(
  'неизвестного отметить нельзя',
  !raidCanMark({ ...boss, respawn: { type: 'unknown', text: '', hours: null, varianceHours: null } }),
)

const последняя = lastRaidKill([
  { ts: '2026-01-10T15:00:00.000Z' },
  { ts: 'ерунда' },
  { ts: '2026-01-10T13:00:00.000Z' },
])
равно(
  'последняя отметка выбирается по времени, а не по порядку',
  последняя?.ts,
  '2026-01-10T15:00:00.000Z',
)
равно('пустой список отметок', lastRaidKill(undefined), null)

равно('двадцать секунд — меньше минуты', raidDuration(20_000), 'меньше минуты')
равно('пять минут', raidDuration(5 * 60_000), '5 мин')
равно('час и пять минут', raidDuration(65 * 60_000), '1 ч 5 мин')
равно('сутки и два часа', raidDuration(26 * ЧАС), '1 д 2 ч')

/* -------------------------------------------------------------- фильтры */

const фильтр = (patch = {}) => ({
  from: null,
  to: null,
  band: null,
  query: '',
  onlyTracked: false,
  palka: 'all',
  ...patch,
})
правда('пустой фильтр пропускает', raidMatches(boss, фильтр(), false))
правда('нижняя граница уровня', !raidMatches(boss, фильтр({ from: 21 }), false))
правда('верхняя граница уровня', !raidMatches(boss, фильтр({ to: 19 }), false))
правда('свой диапазон пропускает', raidMatches(boss, фильтр({ from: 20, to: 20 }), false))
правда('полоса уровня', raidMatches(boss, фильтр({ band: '20-39' }), false))
правда('чужая полоса не проходит', !raidMatches(boss, фильтр({ band: '40-51' }), false))
правда('поиск по имени', raidMatches(boss, фильтр({ query: 'ferkel' }), false))
правда('поиск по английскому имени', raidMatches(boss, фильтр({ query: 'raid boss' }), false))
правда('поиск по типу', raidMatches(boss, фильтр({ query: 'нежить' }), false))
правда('поиск по дропу', raidMatches(boss, фильтр({ query: 'ring mail' }), false))
правда('неизвестный запрос не проходит', !raidMatches(boss, фильтр({ query: 'нет такого' }), false))
правда('без отметки фильтр отсекает', !raidMatches(boss, фильтр({ onlyTracked: true }), false))
правда('с отметкой фильтр пропускает', raidMatches(boss, фильтр({ onlyTracked: true }), true))
правда('с палилкой пропускает только с аккаунтом', raidMatches(boss, фильтр({ palka: 'with' }), false, true))
правда('с палилкой отсекает без аккаунта', !raidMatches(boss, фильтр({ palka: 'with' }), false, false))
правда('без палилки пропускает без аккаунта', raidMatches(boss, фильтр({ palka: 'without' }), false, false))
правда('без палилки отсекает с аккаунтом', !raidMatches(boss, фильтр({ palka: 'without' }), false, true))

равно('плоский список дропа склеивает группы', flatRaidDrops(boss).length, 3)

/* -------------------------------------------------------------- хроника */

const дроп = { name: 'Bone Staff', count: 2, icon: null, grade: '' }
const второйДроп = { name: 'Bone Shield', count: 1, icon: null, grade: '' }
const хроника = raidKillChronicle([boss, { ...boss, id: 2, name: 'Второй' }], {
  25375: [
    { ts: '2026-01-10T13:00:00.000Z' },
    { ts: '2026-01-10T15:00:00.000Z', ours: true, drops: [дроп, второйДроп] },
  ],
  2: [{ ts: '2026-01-10T16:00:00.000Z' }],
})
равно('в хронике по строке на босса', хроника.length, 2)
равно('свежий босс идёт первым', хроника[0].boss.id, 2)
равно('у босса берётся последнее убийство', хроника[1].ts, Date.parse('2026-01-10T15:00:00.000Z'))
равно('наше убийство помечено', хроника[1].ours, true)
равно('дропы попадают в хронику', хроника[1].drops, [дроп, второйДроп])
равно('старое одиночное поле читается', raidKillDrops({ ts: '2026-01-10T15:00:00.000Z', drop: дроп }), [дроп])
равно('новый массив важнее старого поля', raidKillDrops({ ts: '2026-01-10T15:00:00.000Z', drops: [второйДроп], drop: дроп }), [второйДроп])
равно('без дропа список пуст', raidKillDrops({ ts: '2026-01-10T15:00:00.000Z', ours: true }), [])
равно('чужое убийство без дропа', хроника[0].ours, false)
равно('без отметок хроника пуста', raidKillChronicle([boss], {}).length, 0)

/* ------------------------------------------------------ пояс и ввод времени */

равно('время показывается в поясе пользователя', raidClock(НАЧАЛО), '15:00')
равно('поле даты заполняется в поясе пользователя', raidInputValue(НАЧАЛО), '2026-01-10T15:00')
равно('ввод даты разбирается в поясе пользователя', raidInputInstant('2026-01-10T15:00'), НАЧАЛО)
равно('несуществующая дата не проходит', raidInputInstant('2026-02-30T15:00'), null)
равно('несуществующий час не проходит', raidInputInstant('2026-01-10T25:00'), null)
равно('пустое значение не проходит', raidInputInstant(''), null)

/* ------------------------------------------------------------- таймлайн */

равно('4 часа — деления по часу', raidTimelineStep(4 * ЧАС), ЧАС)
равно('12 часов — деления по три часа', raidTimelineStep(12 * ЧАС), 3 * ЧАС)
равно('сутки — деления по шесть часов', raidTimelineStep(24 * ЧАС), 6 * ЧАС)
равно('шкала суток ровно сутки', raidTimelineSpan('24h', [], НАЧАЛО), 24 * ЧАС)

const тики = raidTimelineTicks(НАЧАЛО, 24 * ЧАС)
равно('первая отметка — сейчас', тики[0], {
  at: НАЧАЛО,
  day: '10 янв',
  time: 'сейчас',
  now: true,
})
равно('дальше ровные часы', тики.slice(1).map((tick) => tick.time), [
  '18:00',
  '00:00',
  '06:00',
  '12:00',
])
равно('полночь подписана новым днём', тики[2].day, '11 янв')

const близко = raidTimelineTicks(Date.UTC(2026, 0, 10, 20, 50), 4 * ЧАС)
равно(
  'деление вплотную к «сейчас» пропускается',
  близко.slice(1).map((tick) => tick.time),
  ['01:00', '02:00', '03:00'],
)

const строкиОчереди = [
  { id: 'просрочка', status: { kind: 'overdue', window: { start: НАЧАЛО - 2 * ЧАС, end: НАЧАЛО - ЧАС } } },
  { id: 'близко', status: { kind: 'waiting', window: { start: НАЧАЛО + 2 * ЧАС, end: НАЧАЛО + 3 * ЧАС } } },
  { id: 'далеко', status: { kind: 'waiting', window: { start: НАЧАЛО + 10 * ЧАС, end: НАЧАЛО + 11 * ЧАС } } },
]
равно(
  'в четырёх часах остаются просрочка и близкое окно',
  raidQueueRange(строкиОчереди, '4h', НАЧАЛО).map((row) => row.id),
  ['просрочка', 'близко'],
)

правда(
  'пересчитанное окно — потенциальный респ',
  raidIsPotential(raidStatus(boss, НАЧАЛО, НАЧАЛО + 20 * ЧАС, 2)),
)
правда(
  'обычное окно не потенциальное',
  !raidIsPotential(raidStatus(boss, НАЧАЛО, НАЧАЛО + 20 * ЧАС, 1)),
)

/* ----------------------------------------------------------------- карта */

const третий = { ...boss, id: 3, map: { ...boss.map, point: { x: 10.1, y: 20 } } }
const четвёртый = { ...boss, id: 4, map: { ...boss.map, point: { x: 50, y: 50 } } }
const точки = raidMarkerLayout([boss, третий, четвёртый])
равно('на карте три точки', точки.length, 3)
const одиночная = точки.find((row) => row.boss.id === 4)
равно('одиночная точка стоит на месте', [одиночная.x, одиночная.y, одиночная.offset], [50, 50, false])
const совпавшие = точки.filter((row) => row.boss.id !== 4)
правда('совпавшие точки разведены', совпавшие[0].offset && совпавшие[1].offset)
правда('совпавшие точки не стоят друг на друге', совпавшие[0].x !== совпавшие[1].x || совпавшие[0].y !== совпавшие[1].y)

равно('цвет ника принимается в нижнем регистре', safeNickColor('#7EE0A3'), '#7ee0a3')
равно('не hex — золотой по умолчанию', safeNickColor('red'), DEFAULT_NICK_COLOR)
равно('пустой цвет — золотой по умолчанию', safeNickColor(null), DEFAULT_NICK_COLOR)

export default { пройдено, ошибки }
`

const папка = mkdtempSync(join(tmpdir(), 'рейды-'))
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
