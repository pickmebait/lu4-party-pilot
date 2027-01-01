/**
 * Проверка демо-пати.
 *
 * Демо — единственный раздел приложения, который открывается без токена,
 * живёт по отдельному адресу /demo/ и питается статическим снимком
 * `public/demo-party.json`. Поэтому здесь проверяются сразу три вещи: что
 * снимок целый, наполнен разными кейсами и не тащит личные данные; что
 * страница /demo/ собирается отдельным входом Vite и открывается ссылками с
 * лендинга; и что клиентский код держит песочницу отдельно от настоящей пати —
 * свои ключи браузера, никаких запросов к Worker'у и честный сброс.
 *
 * Проверки статические: браузерные сценарии (вход, правка, сброс) гоняются
 * отдельно, а здесь ловятся ошибки, которые видно уже по файлам.
 */
import { readFileSync, existsSync } from 'node:fs'

const читать = (путь) =>
  readFileSync(new URL(`../${путь}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

let пройдено = 0
const ошибки = []

const есть = (подпись, текст, фрагмент) => {
  пройдено++
  if (!текст.includes(фрагмент)) ошибки.push(`${подпись}\n      нет: ${фрагмент}`)
}
const нет = (подпись, текст, фрагмент) => {
  пройдено++
  if (текст.includes(фрагмент)) ошибки.push(`${подпись}\n      лишнее: ${фрагмент}`)
}
const правда = (подпись, условие) => {
  пройдено++
  if (!условие) ошибки.push(подпись)
}

/* ------------------------------------------------------------ снимок */

const путь = new URL('../public/demo-party.json', import.meta.url)
правда('снимок демо-пати лежит рядом с сайтом', existsSync(путь))

let снимок = null
let сырой = ''
try {
  сырой = readFileSync(путь, 'utf8')
  снимок = JSON.parse(сырой)
} catch (e) {
  ошибки.push(`снимок демо-пати не читается: ${e.message}`)
}
пройдено++

if (снимок) {
  правда('у снимка есть версия seed', typeof снимок.seed === 'string' && снимок.seed.trim().length > 0)
  правда('снимок собран заново, а не на старой версии', снимок.seed !== '2027-01-01.1')
  правда('у снимка есть название пати', typeof снимок.name === 'string' && снимок.name.trim().length > 0)
  правда('снимок называется «Полночные Грифоны · демо»', снимок.name === 'Полночные Грифоны · демо')
  правда('у снимка есть база пати', !!снимок.db && typeof снимок.db === 'object' && !Array.isArray(снимок.db))

  const db = снимок.db ?? {}
  const chars = Array.isArray(db.chars) ? db.chars : []
  const charIds = new Set(chars.map((c) => c.id))
  const raidsData = JSON.parse(читать('public/raids.json'))
  const bosses = new Map(raidsData.bosses.map((b) => [String(b.id), b]))
  const market = JSON.parse(читать('public/market.json'))
  const itemIds = new Set(market.items.map((i) => i.id))

  const поПринадлежности = (key) => chars.filter((c) => c.affil === key).length
  правда('в снимке ровно девятнадцать вымышленных персонажей', chars.length === 19)
  правда('в снимке нет повторяющихся id персонажей', new Set(chars.map((c) => c.id)).size === chars.length)
  правда(
    'персонажи разложены по принадлежности: 9 в составе, 4 в десятке, 6 в окне',
    поПринадлежности('roster') === 9 && поПринадлежности('decade') === 4 && поПринадлежности('window') === 6,
  )
  правда('снимок собран на текущей версии схемы', Number(db.version) >= 21)
  правда('в базе есть расписание, рынок, казна, цели и медиатека', !!(db.schedule && db.market && db.warehouse && Array.isArray(db.goals) && db.media))

  /* --- история без битых персонажей --- */
  const история = Array.isArray(db.history) ? db.history : []
  правда('история изменений не пустая', история.length >= 50)
  правда(
    'в истории нет записей с несуществующими персонажами',
    история.every((h) => h && (h.charId === null || h.charId === undefined || charIds.has(h.charId))),
  )
  правда(
    'история изменений идёт в хронологическом порядке',
    история.every((h, i) => i === 0 || (Number.isFinite(Date.parse(h.ts)) && h.ts >= история[i - 1].ts)),
  )

  /* --- рейды --- */
  const kills = db.raids?.kills ?? {}
  const killIds = Object.keys(kills).filter((id) => (kills[id] ?? []).length > 0)
  правда('в рейдах не меньше пятнадцати боссов с отметками', killIds.length >= 15)
  правда('все боссы с отметками есть в справочнике', killIds.every((id) => bosses.has(id)))
  let всегоУбийств = 0
  let нашихУбийств = 0
  let сДропом = 0
  let поСути = false
  let окнаНеправильные = []
  for (const id of killIds) {
    const rows = kills[id]
    всегоУбийств += rows.length
    for (const r of rows) {
      if (r.ours) нашихУбийств++
      if (Array.isArray(r.drops) && r.drops.length) сДропом++
      if (r.recalc !== undefined) поСути = true
      if (!Number.isFinite(Date.parse(r.ts))) окнаНеправильные.push(id)
      for (const d of r.drops ?? []) {
        const boss = bosses.get(id)
        const real = (boss?.drops?.groups ?? []).some((g) => (g.items ?? []).some((it) => it.name === d.name))
        if (!real) окнаНеправильные.push(`${id}:${d.name}`)
      }
    }
    const ts = rows.map((r) => r.ts)
    if (JSON.stringify(ts) !== JSON.stringify([...ts].sort())) окнаНеправильные.push(`${id}:порядок`)
  }
  правда('все отметки рейдов корректны (время, порядок, дропы)', окнаНеправильные.length === 0)
  правда('в рейдах есть история убийств и наши отметки', всегоУбийств >= 30 && нашихУбийств >= 15)
  правда('у наших убийств записан дроп', сДропом >= 10)
  правда('есть отметки с пересчётом окна', поСути)
  правда(
    'есть интервальные боссы и эпические боссы',
    killIds.some((id) => bosses.get(id)?.respawn?.type === 'interval') &&
      killIds.some((id) => bosses.get(id)?.respawn?.type === 'fixed'),
  )
  правда(
    'в рейдах есть избранные боссы из справочника',
    Array.isArray(db.raids?.favorites) && db.raids.favorites.length >= 5 && db.raids.favorites.every((id) => bosses.has(String(id))),
  )
  правда(
    'скрытые из очереди боссы есть в справочнике',
    Array.isArray(db.raids?.queueHidden) && db.raids.queueHidden.every((id) => bosses.has(String(id))),
  )
  правда(
    'в рейдах есть аккаунты с паролями только у существующих боссов',
    Object.keys(db.raids?.accounts ?? {}).every((id) => bosses.has(id)),
  )

  /* --- казна, комплекты, цели, каталог --- */
  const stacks = db.warehouse?.stacks ?? []
  правда('казна наполнена предметами из справочника', stacks.length >= 12 && stacks.every((s) => itemIds.has(s.itemId) && s.count > 0))
  правда('в казне есть история перемещений', Array.isArray(db.warehouse?.log) && db.warehouse.log.length >= 8)
  правда(
    'все перемещения казны — предметы из справочника с разными направлениями',
    db.warehouse.log.every((l) => itemIds.has(l.itemId) && (l.dir === 'in' || l.dir === 'out')) &&
      db.warehouse.log.some((l) => l.dir === 'in') &&
      db.warehouse.log.some((l) => l.dir === 'out'),
  )
  правда(
    'комплекты собраны из частей справочника',
    Array.isArray(db.sets) && db.sets.length >= 8 && db.sets.every((s) => s.name && s.pieces.length >= 3 && s.pieces.every((p) => itemIds.has(p))),
  )
  правда('в казне есть части комплектов, которых ещё нет', stacks.some((s) => [918, 119, 854, 2383, 2400, 2405].includes(s.itemId)))
  правда(
    'цели наполнены разными состояниями',
    Array.isArray(db.goals) &&
      db.goals.length >= 10 &&
      db.goals.every((g) => g.id && Array.isArray(g.items) && g.items.length > 0 && g.items.every((it) => itemIds.has(it.itemId))) &&
      db.goals.some((g) => g.rejected === true) &&
      db.goals.some((g) => g.items.every((it) => it.готово)) &&
      db.goals.some((g) => g.items.some((it) => it.готово) && g.items.some((it) => !it.готово)) &&
      db.goals.some((g) => g.items.every((it) => !it.готово)),
  )
  правда(
    'цели заведены на разных персонажей и мастером',
    db.goals.some((g) => g.создатель === 'Мастер') &&
      new Set(db.goals.map((g) => g.forCharId).filter(Boolean)).size >= 4 &&
      db.goals.every((g) => !g.forCharId || charIds.has(g.forCharId)),
  )

  /* --- медиатека, метки, рынок, расписание --- */
  const videos = db.media?.videos ?? []
  const теги = new Set(['daily', 'siege', 'epic', 'olymp', 'guides', 'fun'])
  правда(
    'медиатека наполнена роликами YouTube',
    videos.length >= 6 &&
      new Set(videos.map((v) => v.id)).size === videos.length &&
      new Set(videos.map((v) => v.youtubeId)).size === videos.length &&
      videos.every(
        (v) =>
          /^[A-Za-z0-9_-]{11}$/.test(v.youtubeId) &&
          v.title &&
          v.authorName &&
          (v.authorCharId === undefined || charIds.has(v.authorCharId)) &&
          Number.isFinite(Date.parse(v.addedAt)) &&
          Array.isArray(v.tags) &&
          v.tags.length >= 1 &&
          v.tags.length <= 3 &&
          v.tags.every((t) => теги.has(t)),
      ),
  )
  правда('в медиатеке есть разные теги и отметки', videos.some((v) => v.favorite === true) && videos.some((v) => v.public === true) && videos.some((v) => v.watched === true))
  const цветаМеток = new Set(['gold', 'red', 'blue', 'green', 'purple', 'gray'])
  const метки = Object.entries(db.charTags ?? {})
  правда(
    'метки персонажей корректны и навешаны на разных людей',
    метки.length >= 5 &&
      метки.every(([id, t]) => charIds.has(id) && t && typeof t.text === 'string' && t.text.length > 0 && t.text.length <= 10 && цветаМеток.has(t.color)),
  )
  правда(
    'избранное рынка — реальные товары',
    Array.isArray(db.market?.favorites) && db.market.favorites.length >= 8 && db.market.favorites.every((id) => itemIds.has(id)),
  )
  правда(
    'цены в рынке — реальные товары с историей',
    Object.entries(db.market?.prices ?? {}).every(([id, rows]) => itemIds.has(Number(id)) && Array.isArray(rows) && rows.length > 0),
  )

  /* --- рынок: достаточно данных для аналитики и возможностей --- */
  const цены = db.market?.prices ?? {}
  const itemById = new Map(market.items.map((i) => [i.id, i]))
  const ценыНа = (accept) => Object.entries(цены).filter(([id]) => accept(itemById.get(Number(id)))).length
  const всеЦены = Object.values(цены)
  const всеСтроки = всеЦены.flat()
  const первыеДаты = всеСтроки.map((r) => r.at).filter((v) => Number.isFinite(v))
  const последниеДаты = первыеДаты.length ? Math.max(...первыеДаты) : 0
  const ранниеДаты = первыеДаты.length ? Math.min(...первыеДаты) : 0
  const днейИстории = первыеДаты.length ? Math.round((последниеДаты - ранниеДаты) / 86_400_000) : 0
  правда('в рынке есть история Master Coin для метрики MC', (цены['4037'] ?? []).length >= 2)
  правда(
    'в рынке есть цены на рецепты, материалы, расходники и экипировку',
    ценыНа((i) => i?.kind === 'recipe' || i?.kind === 'recipe-other') >= 8 &&
      ценыНа((i) => i?.kind === 'material' || i?.top === 'resources') >= 8 &&
      ценыНа((i) => i?.top === 'consumable' || i?.top === 'alchemy') >= 6 &&
      ценыНа((i) => i?.top === 'equipment') >= 8,
  )
  правда(
    'цены в рынке разные по времени и по сторонам',
    днейИстории >= 60 &&
      всеЦены.every((rows) => new Set(rows.map((r) => r.price)).size >= 2) &&
      всеСтроки.some((r) => r.side === 'buy') &&
      всеСтроки.some((r) => r.side !== 'buy'),
  )
  const прибыльныеФлипы = всеЦены.filter((rows) => {
    const продажа = [...rows].filter((r) => r.side !== 'buy').sort((a, b) => a.at - b.at).at(-1)
    const скупка = [...rows].filter((r) => r.side === 'buy').sort((a, b) => a.at - b.at).at(-1)
    return продажа && скупка && продажа.price > скупка.price
  }).length
  правда('в рынке минимум флипов — основу возможностей дают крафт и переработка', прибыльныеФлипы > 0 && прибыльныеФлипы <= 6)

  /* --- расписание: два месяца вперёд, пропуски и опоздания --- */
  const прайм = db.schedule?.prime ?? {}
  const дниПрайма = Object.keys(прайм).sort()
  правда(
    'расписание заполнено минимум на два месяца вперёд',
    дниПрайма.some((d) => d >= '2027-02-28') &&
      дниПрайма.filter((d) => d >= '2027-01-01' && d <= '2027-02-28').length >= 40,
  )
  const пропускиБудущие = chars.flatMap((c) =>
    Object.keys(c.away ?? {}).filter((d) => d >= '2027-01-05' && d <= '2027-02-28').map((d) => [c.id, d]),
  )
  const опозданияБудущие = chars.flatMap((c) =>
    Object.keys(c.late ?? {}).filter((d) => d >= '2027-01-05' && d <= '2027-02-28').map((d) => [c.id, d]),
  )
  правда(
    'на два месяца вперёд отмечены пропуски и опоздания разных персонажей',
    пропускиБудущие.length >= 15 &&
      опозданияБудущие.length >= 15 &&
      new Set(пропускиБудущие.map(([id]) => id)).size >= 8 &&
      new Set(опозданияБудущие.map(([id]) => id)).size >= 8,
  )
  правда(
    'ни один день не отмечен одновременно пропуском и опозданием',
    chars.every((c) => !Object.keys(c.away ?? {}).some((d) => d in (c.late ?? {}))),
  )
  const eventы = db.schedule?.partyEvents ?? []
  правда(
    'ивенты пати осмысленные и с настоящими датами',
    eventы.length >= 3 &&
      eventы.every((e) => e.name && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && Number.isFinite(e.time) && !/^[а-яё]{1,3}$/i.test(e.name)) &&
      eventы.some((e) => Array.isArray(e.weekdays) && e.weekdays.length > 0),
  )
  правда(
    'ивенты с повтором доходят до конца февраля',
    eventы.some((e) => Array.isArray(e.weekdays) && e.weekdays.length > 0 && typeof e.endDate === 'string' && e.endDate >= '2027-02-20'),
  )
  const темы = Object.entries(db.schedule?.primeTheme ?? {})
  правда(
    'темы прайма привязаны к дням прайма',
    темы.length >= 5 && темы.every(([key, text]) => key in (db.schedule?.prime ?? {}) && typeof text === 'string' && text.length <= 20),
  )
  правда(
    'темы прайма заполнены и на февраль',
    темы.filter(([key]) => key >= '2027-02-01' && key <= '2027-02-28').length >= 5,
  )

  /* --- личные данные и служебные секреты --- */
  правда('в снимке нет токенов пати', !/"tokens"\s*:/.test(сырой) && !/p2p_/.test(сырой) && !/Bearer\s/.test(сырой))
  правда('в снимке нет телефонных номеров', !/\+7\s?\d{3}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/.test(сырой))
  правда('в снимке нет почтовых адресов', !/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/i.test(сырой))
  правда('в снимке нет старых настоящих контактов', !/crnrs|neprefit|Sergey_Tikhanov|Sarg0r|Otmun/i.test(сырой))
  правда(
    'в снимке нет старых ников из прежней демо-базы',
    !/PickMeBait|PigWithBigDick|DaintyWilder|band1tos|Zarra|DOKTOP|Sargor|PickMeBaby|Swine|wmz|pigger|VirginMLT|Ellina/.test(сырой),
  )
  правда('в снимке нет прежнего названия пати', !/Поросята/.test(сырой))
  правда('в снимке нет локального имени демо-базы', !/demo-local/.test(сырой))
  const аккаунты = Object.values(db.raids?.accounts ?? {})
  правда(
    'рейдовые аккаунты — демонстрационные, а не старые черновики',
    аккаунты.length >= 4 &&
      аккаунты.every(
        (a) =>
          a &&
          typeof a.login === 'string' &&
          a.login.length >= 4 &&
          !['111', '1111'].includes(a.login) &&
          typeof a.password === 'string' &&
          a.password.length >= 6 &&
          /^#[0-9a-f]{6}$/i.test(a.color ?? '') &&
          a.nick,
      ),
  )
  const контакты = chars.map((c) => c.contacts).filter(Boolean)
  правда(
    'контакты персонажей — только вымышленные и без телефонов',
    контакты.length >= 3 &&
      контакты.every(
        (c) =>
          (!c.telegram || /_demo$/i.test(c.telegram)) &&
          (!c.discord || /_demo$/i.test(c.discord)) &&
          !c.phone,
      ),
  )
}

/* ------------------------------------------------------------ клиент */

const демо = читать('src/lib/demo.ts')
const стор = читать('src/lib/store.ts')
const корень = читать('src/Root.tsx')
const приложение = читать('src/App.tsx')
const полоса = читать('src/components/DemoBar.tsx')
const лендинг = читать('src/components/Landing.tsx')
const секции = читать('src/components/LandingSections.tsx')
const меню = читать('src/components/PartyMenu.tsx')
const стили = читать('src/demo.css')
const вход = читать('src/main.tsx')
const страницаДемо = читать('demo/index.html')
const входДемо = читать('src/demo/main.tsx')
const конфигVite = читать('vite.config.ts')
const путиСтатики = читать('src/lib/assets.ts')
const каталог = читать('src/lib/catalog.ts')
const рынок = читать('src/lib/market.ts')
const рейды = читать('src/lib/raids.ts')
const фарм = читать('src/lib/farm.ts')
const медиа = читать('src/components/Media.tsx')
const локальныйApi = читать('scripts/demo-api.mjs')

есть('снимок грузится с уровня выше страницы /demo/', демо, "new URL('../demo-party.json', document.baseURI)")
есть('снимок всегда свежий, без кэша браузера', демо, "cache: 'no-store'")
есть('запасное имя демо — новая пати', демо, "'Полночные Грифоны · демо'")
есть('ошибка демо показывается понятным текстом', демо, 'Не удалось открыть демо-пати:')
есть('есть вход в демо', демо, 'export async function enterDemoParty')
есть('есть сброс демо к снимку', демо, 'export async function resetDemoFromSnapshot')
есть('есть выход из демо с намерением создать пати', демо, 'export function exitDemoParty')
есть('выход из демо уводит на главную', демо, 'window.location.replace(landingUrl())')
есть('лендинг забирает намерение «создать пати»', демо, 'export function takeLandingAuthIntent')
есть('намерение живёт до перезагрузки вкладки', демо, "const CREATE_INTENT_KEY = 'pp:landing-auth'")
нет('демо не ходит на Worker', демо, 'workers.dev')
нет('демо не трогает настоящий вход', демо, 'signIn(')

есть('у демо свой id пати', стор, "export const DEMO_PARTY_ID = 'demo-party'")
есть('у демо своя сессия в браузере', стор, "const DEMO_SESSION_KEY = 'pp:demo:session'")
есть('у демо своя база в браузере', стор, "const DEMO_DB_KEY = 'pp:demo:db'")
есть('у демо своя основа для сравнения', стор, "const DEMO_BASE_KEY = 'pp:demo:base'")
есть('у демо помнится версия снимка', стор, "export const DEMO_SEED_KEY = 'pp:demo:seed'")
есть('демо не считает себя синхронизированным', стор, 'if (partyId === DEMO_PARTY_ID) return \'\'')
есть('включение демо сохраняет кэш той же версии', стор, 'export function startDemoParty(')
есть('у демо по умолчанию новая пати', стор, "name = 'Полночные Грифоны · демо'")
есть('есть сброс демо', стор, 'export function resetDemoParty(')
есть('есть выход из демо', стор, 'export function leaveDemoParty(')
есть('кэш демо проверяется по id пати и персонажам', стор, 'function hasDemoCache(): boolean')
есть('демо-сессия помечена флагом demo', стор, 'demo: true,')
есть('настоящий вход снимает демо-сессию, но не базу', стор, 'localStorage.removeItem(DEMO_SESSION_KEY)')

есть('корень не проверяет токен демо-пати на сервере', корень, 'if (!session || session.demo) return')
есть('на главной демо-сессия не подменяет лендинг', корень, 'const активная = session?.demo ? null : session')

есть('полоса демо показывается только в демо', приложение, '{демо && <DemoBar />}')
есть('в демо нет отметки свежести базы', приложение, '{!демо && <DbStatus />}')
есть('в демо нет полосы синхронизации', приложение, '{!демо && <SyncBar />}')
есть('в демо не запускается миграция вещей', приложение, 'if (session?.demo || session?.role !== \'master\' || !items?.length) return')

есть('в полосе демо есть сброс', полоса, 'Сбросить')
есть('сброс спрашивает подтверждение', полоса, 'Сбросить демо-пати?')
есть('сброс тянет свежий снимок', полоса, 'resetDemoFromSnapshot()')
есть('из демо можно просто выйти на лендинг', полоса, "exitDemoParty('landing')")
правда(
  'кнопка выхода стоит рядом со сбросом, перед созданием пати',
  полоса.indexOf('Сбросить\n') >= 0 &&
    полоса.indexOf('Сбросить\n') < полоса.indexOf("exitDemoParty('landing')") &&
    полоса.indexOf("exitDemoParty('landing')") < полоса.indexOf("exitDemoParty('create')"),
)
есть('из демо можно создать свою пати', полоса, 'Создать свою пати')
есть('кнопка создания открывает карточку создания', полоса, "exitDemoParty('create')")
есть('сброс сообщает о результате', полоса, 'Демо-пати сброшена')

есть('описание демо называет новую пати', страницаДемо, 'пати «Полночные Грифоны»')
есть('у демо своя страница index.html', страницаДемо, '<div id="root"></div>')
есть('страница демо помечена для скриптов', страницаДемо, 'data-page="demo"')
есть('страница демо подключает свой вход', страницаДемо, 'src="/src/demo/main.tsx"')
есть('у страницы демо свой заголовок', страницаДемо, '<title>Демо-пати — Const Party Pilot</title>')
есть('канонический адрес демо — /demo/', страницаДемо, 'rel="canonical" href="https://pickmebait.github.io/lu4-party-pilot/demo/"')
есть('демо закрыта от индексации', страницаДемо, 'name="robots" content="noindex, follow"')
есть('палитра на демо ставится до отрисовки', страницаДемо, "localStorage.getItem('pp:palette')")
есть('вход демо монтируется в React', входДемо, "createRoot(document.getElementById('root')!)")
есть('вход демо подключает общие стили', входДемо, "import '../styles.css'")
есть('вход демо подключает стили демо', входДемо, "import '../demo.css'")
есть('вход демо подключает ленивый трекер', входДемо, "const Трекер = lazy(() => import('../App'))")
есть('вход демо сам открывает песочницу', входДемо, 'enterDemoParty()')
есть('ошибка загрузки демо показывает повтор и путь на главную', входДемо, 'Попробовать снова')
есть('со страницы демо есть ссылка на главную', входДемо, 'href="../"')
есть('Vite собирает страницу демо', конфигVite, "'./demo/index.html'")
есть('dev-сервер отдаёт /demo/', конфигVite, "pathname === '/demo/'")
есть('dev-сервер ведёт /demo на /demo/', конфигVite, "pathname === '/demo'")

есть('статику из public считаем от корня сайта', путиСтатики, 'export function siteAsset(')
есть('у демо корень сайта на уровень выше', путиСтатики, "const demo = document.documentElement?.dataset?.page === 'demo'")
есть('путь к статике учитывает страницу демо', путиСтатики, "new URL(demo ? '../' : './', document.baseURI).href")
есть('справочник персонажей берёт market.json от корня сайта', каталог, "siteAsset('market.json')")
есть('рынок берёт market.json от корня сайта', рынок, "siteAsset('market.json')")
есть('рейды берут raids.json от корня сайта', рейды, "siteAsset('raids.json')")
есть('фарм берёт farm.json от корня сайта', фарм, "siteAsset('farm.json')")
есть('ссылка на Писькамер из медиа ведёт от корня сайта', медиа, "siteAsset('schlongoscope')")

есть('лендинг не загружает снимок демо сам', лендинг, 'takeLandingAuthIntent')
нет('лендинг больше не входит в демо на месте', лендинг, 'enterDemoParty')
есть('после демо лендинг открывает создание пати', лендинг, "setMode('create')")
есть('после демо лендинг прокручивает к форме входа', лендинг, "getElementById('login')")
есть('кнопка демо есть в шапке лендинга', секции, 'className="btn demo head-demo"')
правда(
  'кнопка демо в шапке лендинга идёт перед входом',
  секции.indexOf('className="btn demo head-demo"') >= 0 &&
    секции.indexOf('className="btn demo head-demo"') <
      секции.indexOf('className="btn ghost head-login"'),
)
есть('кнопка демо в шапке ведёт на /demo/', секции, 'className="btn demo head-demo" href="./demo/"')
есть('кнопка демо есть в первом экране', секции, 'className="hero-demo"')
есть('у демо-кнопки есть значок воспроизведения', секции, 'className="demo-play"')
есть(
  'кнопка демо первого экрана ведёт на /demo/',
  секции,
  'className="btn demo big hero-demo-btn" href="./demo/"',
)
правда(
  'все три кнопки демо на лендинге ведут на /demo/',
  (секции.match(/href="\.\/demo\/"/g) ?? []).length === 3,
)

есть('в меню пати у демо своя подпись', меню, "демо ? 'песочница'")
есть('в меню пати описание называет новую пати', меню, 'снимок пати «Полночные Грифоны»')
есть('локальный демо-API читает публичный снимок', локальныйApi, "join(ROOT, 'public', 'demo-party.json')")
есть('локальный демо-API берёт название из снимка', локальныйApi, 'saved?.name || seed.name || DEMO_NAME')
есть('локальный демо-API показывает новую пати', локальныйApi, "DEMO_NAME = 'Полночные Грифоны · демо'")
есть('у плашки демо свой цвет', меню, 'demo')
есть('стили демо подключены', вход, "import './demo.css'")
есть('стили демо описывают полосу', стили, '.demo-bar {')
есть('стили демо описывают экран загрузки', стили, '.demo-boot-card {')
нет('тост ошибки на лендинге убран', стили, '.landing .demo-toast {')
есть('на телефоне кнопка демо в шапке скрыта', стили, '.landing .head-demo {')

/* ------------------------------------------------------------ итог */

if (ошибки.length) {
  console.error(`ПРОВАЛЕНО ${ошибки.length} из ${пройдено}:`)
  for (const о of ошибки) console.error('  ✗ ' + о)
  process.exit(1)
}
console.log(`OK: ${пройдено} проверок демо-пати`)
