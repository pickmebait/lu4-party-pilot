/**
 * Проверка системы доступа Worker'а без сети.
 *
 * Репозиторий подменён словарём в памяти: проверяется ровно то, что важно —
 * какие запросы сервер считает своими, кому что разрешает и что кладёт в
 * файл. Настоящий GitHub тут ни при чём, а серверный токен не нужен.
 *
 * Метку версии сервер ставит сам, поэтому после каждой записи её нужно
 * перечитывать: одна забытая метка дала бы 409 там, где проверка не про то.
 */
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const папка = mkdtempSync(join(tmpdir(), 'pp-worker-'))
const выход = join(папка, 'index.mjs')

await build({
  entryPoints: ['worker/src/index.ts'],
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  outfile: выход,
  logLevel: 'error',
})

const { default: worker } = await import(`file://${выход.replace(/\\/g, '/')}`)

/** Репозиторий в памяти: путь → { sha, содержимое в base64 }. */
const репозиторий = new Map()
/** История записей: путь → массив { sha, content, message }, от старых к новым. */
const история = new Map()
/** Сколько чтений после записи ещё отдадут прежний файл, как это делает GitHub. */
const ОТСТАВАНИЕ = 2
/** Что лежало в файле до последней записи. */
const прежнее = new Map()
const отставание = new Map()
const запросы = []
let лимитGitHub = false
/** Лимит, который включается только на чтениях после успешной записи. */
let лимитПослеЗаписи = false
let записьБыла = false
const b64 = (текст) => Buffer.from(текст, 'utf8').toString('base64')
const настоящийFetch = globalThis.fetch

globalThis.fetch = async (url, init = {}) => {
  const адрес = String(url)
  const условие = init.headers?.['If-None-Match'] ? ' (условный)' : ''
  запросы.push(`${init.method ?? 'GET'} ${адрес.replace('https://api.github.com/repos/', '')}${условие}`)

  if (!адрес.startsWith('https://api.github.com/')) return настоящийFetch(url, init)

  /*
   * Лимит GitHub: 403 с остатком 0 и сроком сброса. Проверяется отдельно в
   * конце, когда обычные сценарии уже прошли.
   */
  if (лимитGitHub) {
    return new Response(JSON.stringify({ message: 'API rate limit exceeded for user ID 1' }), {
      status: 403,
      headers: {
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 120),
        'retry-after': '120',
      },
    })
  }

  if (лимитПослеЗаписи && записьБыла && (init.method ?? 'GET') === 'GET') {
    return new Response(JSON.stringify({ message: 'API rate limit exceeded for user ID 1' }), {
      status: 403,
      headers: {
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 120),
      },
    })
  }

  /*
   * История коммитов: по ней сервер ищет основу старых правок. GitHub
   * отдаёт её отдельным адресом, а не вместе с содержимым файла.
   */
  if (адрес.includes('/commits')) {
    const url = new URL(адрес)
    const файл = decodeURIComponent(url.searchParams.get('path') ?? '')
    const список = [...(история.get(файл) ?? [])].reverse()
    return new Response(
      JSON.stringify(
        список.map((к) => ({
          sha: к.sha,
          commit: { message: к.message, committer: { date: new Date().toISOString() } },
        })),
      ),
      { status: 200 },
    )
  }

  const путь = decodeURIComponent(адрес.split('/contents/')[1].split('?')[0])
  const запись = репозиторий.get(путь) ?? null

  /*
   * Чтение на конкретном коммите. Обычное чтение приходит с ref=main и
   * должно отдавать текущий файл, а не последнюю запись из истории.
   */
  const ref = new URL(адрес).searchParams.get('ref')
  if (ref && ref !== 'main') {
    const старая = (история.get(путь) ?? []).find((к) => к.sha === ref)
    if (!старая) return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 })
    return new Response(JSON.stringify({ sha: старая.sha, content: старая.content }), {
      status: 200,
    })
  }

  /*
   * Отставание ветки — то, из-за чего ломался выпуск токена.
   *
   * GitHub раздаёт ветку не мгновенно: первые чтения после записи
   * возвращают прежний файл с прежним sha. Подмена повторяет это — иначе
   * проверки проходят на честном GitHub и падают на живом.
   */
  const отсталое = () => {
    const сколько = отставание.get(путь) ?? 0
    if (сколько <= 0) return null
    отставание.set(путь, сколько - 1)
    const старый = прежнее.get(путь)
    return старый && сколько > 0
      ? new Response(JSON.stringify({ sha: старый.sha, content: старый.content }), { status: 200 })
      : null
  }

  if (init.method === 'DELETE') {
    if (!запись) return new Response('{}', { status: 404 })
    прежнее.set(путь, запись)
    отставание.set(путь, ОТСТАВАНИЕ)
    репозиторий.delete(путь)
    return new Response('{}', { status: 200 })
  }

  if (init.method === 'PUT') {
    const тело = JSON.parse(init.body)
    // GitHub отдаёт 409, если файл уже кто-то изменил: без sha запись вслепую.
    if (запись && тело.sha && запись.sha !== тело.sha) {
      return new Response(JSON.stringify({ message: 'sha mismatch' }), { status: 409 })
    }
    const sha = `sha${репозиторий.size + 1}${запись ? 'x' : ''}${Date.now()}`
    // GitHub отдаёт содержимое файла уже в base64 — ещё раз кодировать нельзя.
    прежнее.set(путь, запись)
    отставание.set(путь, ОТСТАВАНИЕ)
    репозиторий.set(путь, { sha, content: тело.content })
    const список = история.get(путь) ?? []
    список.push({
      sha,
      content: тело.content,
      message: typeof тело.message === 'string' ? тело.message : '',
    })
    история.set(путь, список)
    if (лимитПослеЗаписи) записьБыла = true
    return new Response(JSON.stringify({ content: { sha } }), { status: 200 })
  }

  const отсталый = отсталое()
  if (отсталый) return отсталый

  if (!запись) return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 })

  /*
   * Условное чтение, как у GitHub: если отпечаток совпал, файл не изменился
   * и ответ 304 не тратит основной лимит. Без этого проверка кеша ничего бы
   * не проверяла.
   */
  const etag = `"${Buffer.from(запись.sha, 'utf8').toString('hex')}"`
  if (init.headers?.['If-None-Match'] === etag) {
    return new Response(null, { status: 304, headers: { etag } })
  }

  return new Response(JSON.stringify({ sha: запись.sha, content: запись.content }), {
    status: 200,
    headers: { etag },
  })
}

const окружение = {
  GITHUB_TOKEN: 'проверка',
  REPO_OWNER: 'o',
  REPO_NAME: 'r',
  REPO_BRANCH: 'main',
  DATA_DIR: 'data/parties',
}

const BASE = 'https://workers.test'

async function call(path, { method = 'GET', body, token, headers: extra } = {}) {
  const headers = { Accept: 'application/json', ...(extra ?? {}) }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await worker.fetch(
    new Request(BASE + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    окружение,
  )
  const текст = await res.text()
  let json = null
  try {
    json = JSON.parse(текст)
  } catch {
    json = { raw: текст }
  }
  return { status: res.status, json, headers: res.headers }
}

let провалено = 0
const шаг = (ok, что, детали = '') => {
  if (!ok) провалено++
  console.log(`${ok ? 'ОК  ' : 'СБОЙ'} ${что}${детали && !ok ? ` — ${детали}` : ''}`)
}

/* ------------------------------------------------------------------ создание */

const создан = await call('/api/party', { method: 'POST', body: { name: 'Ночная гильдия' } })
шаг(
  создан.status === 200 && /^p2p_[a-z0-9]+_M_[a-z0-9]{32}$/.test(создан.json?.token ?? ''),
  'мастер-токен создан и разбирается на части',
  создан.json?.token,
)
шаг(создан.json?.role === 'master', 'роль при создании — мастер', создан.json?.role)

const мастер = создан.json.token
const partyId = создан.json.partyId
const файл = () =>
  JSON.parse(Buffer.from(репозиторий.get(`data/parties/${partyId}.json`).content, 'base64').toString())

шаг(typeof файл().masterHash === 'string' && файл().masterHash.length === 64,
  'в файле лежит хеш мастер-токена, а не сам токен')
шаг(!JSON.stringify(файл()).includes(мастер), 'сам мастер-токен в репозиторий не попал')
шаг(Array.isArray(файл().tokens) && файл().tokens.length === 0, 'список токенов персонажей создан пустым')

const стартоваяБаза = await call('/api/party/data', { token: мастер })
const составНовой = стартоваяБаза.json?.composition ?? []
const счётРолей = (role) => составНовой.filter((с) => с.role === role).length
шаг(
  стартоваяБаза.status === 200 &&
    составНовой.length === 9 &&
    счётРолей('dd') === 4 &&
    счётРолей('heal') === 2 &&
    счётРолей('bard') === 1 &&
    счётРолей('buff') === 1 &&
    счётРолей('tank') === 1,
  'новая пати получает состав 4 ДД / 2 хил / 1 бард / 1 баф / 1 танк',
  JSON.stringify(составНовой),
)
шаг(
  стартоваяБаза.json?.main?.masterTz?.mode === 'auto' &&
    typeof стартоваяБаза.json?.main?.charTz === 'object' &&
    Object.keys(стартоваяБаза.json?.main?.charTz ?? {}).length === 0,
  'новая пати получает пустые настройки часовых поясов',
  JSON.stringify(стартоваяБаза.json?.main),
)

/*
 * База, созданная до разделения на мастер-токен и токены персонажей.
 *
 * Прежний токен был один на пати и лежит у людей в телефонах и в переписке.
 * Если бы перестал работать, все существующие пати остались бы без доступа
 * вместе со всей базой, поэтому проверяем, что он входит и что его хеш,
 * лежавший в поле tokenHash, продолжает работать как мастерский.
 */
const СТАРЫЙ_ПАРТY = 'stara1234567'
const СТАРЫЙ_СЕКРЕТ = 'k3m9x2q7v5b8n1z4c6d0f3h7j2l5r8t1'
const СТАРЫЙ_ТОКЕН = `p2p_${СТАРЫЙ_ПАРТY}_${СТАРЫЙ_СЕКРЕТ}`
const хеш = async (значение) => {
  const данные = new TextEncoder().encode(значение)
  const дайджест = await crypto.subtle.digest('SHA-256', данные)
  return [...new Uint8Array(дайджест)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

репозиторий.set(`data/parties/${СТАРЫЙ_ПАРТY}.json`, {
  sha: 's1',
  content: b64(
    JSON.stringify({
      partyId: СТАРЫЙ_ПАРТY,
      name: 'Старая пати',
      createdAt: '2025-01-01T00:00:00.000Z',
      tokenHash: await хеш(СТАРЫЙ_СЕКРЕТ),
      tokensIssued: 3,
      db: {
        version: 8,
        updatedAt: '2025-02-02T00:00:00.000Z',
        updatedBy: 'Старый мастер',
        chars: [НОВЫЙ_СТАРЫЙ('old1', 'Древний')],
        warehouse: { stacks: [], log: [] },
        wishes: [],
        sets: [],
        schedule: { prime: {}, offs: [], checklist: [] },
        customNames: {},
      },
    }),
  ),
})

function НОВЫЙ_СТАРЫЙ(id, имя) {
  return {
    id, name: имя, cls: 'Knight', level: 80, affil: 'состав',
    slots: {}, subs: [], subUnlocked: false, contacts: {}, away: {}, pa: null,
  }
}

const стараяСессия = await call('/api/session', {
  method: 'POST',
  body: { token: СТАРЫЙ_ТОКЕН },
})
шаг(
  стараяСессия.status === 200 && стараяСессия.json?.role === 'master',
  'прежний токен продолжает работать и считается мастерским',
  стараяСессия.json?.error ?? стараяСессия.json?.role,
)

const стараяМета = await call('/api/party/meta', { token: СТАРЫЙ_ТОКЕН })
шаг(
  стараяМета.status === 200 && Array.isArray(стараяМета.json.tokens) &&
    стараяМета.json.tokens.length === 0,
  'прежняя база читается, список токенов для неё пуст',
  стараяМета.status,
)

const стараяПрава = await call('/api/party/tokens', {
  method: 'POST',
  token: СТАРЫЙ_ТОКЕН,
  body: { charId: 'old1' },
})
шаг(
  стараяПрава.status === 200 && стараяПрава.json.token.includes('_C_old1_'),
  'прежним токеном можно выпустить токен персонажа',
  стараяПрава.json?.error,
)

const чужаяСекретная = await call('/api/session', {
  method: 'POST',
  body: { token: `p2p_${СТАРЫЙ_ПАРТY}_${СТАРЫЙ_СЕКРЕТ.slice(0, -1)}w` },
})
шаг(чужаяСекретная.status === 401, 'похожий, но не тот прежний токен не подходит', чужаяСекретная.status)

/* --------------------------------------------------------------- персонажи */

const НОВЫЙ = (id, имя) => ({
  id, name: имя, cls: 'Knight', level: 80, affil: 'состав',
  slots: {}, subs: [], subUnlocked: false, contacts: {}, away: {}, pa: null,
})

const база = {
  version: 8,
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: '',
  chars: [НОВЫЙ('charOne', 'Первый'), НОВЫЙ('charTwo', 'Второй')],
  warehouse: { stacks: [], log: [] },
  wishes: [],
  sets: [],
  schedule: { prime: {}, offs: [], checklist: [] },
  customNames: {},
}

// Метка версии обязательна: вслепую затирать чужую запись нельзя.
const начальная = await call('/api/party/data', { token: мастер })
const вслепую = await call('/api/party/data', {
  method: 'PUT',
  token: мастер,
  body: { db: база, baseUpdatedAt: '' },
})
шаг(вслепую.status === 409, 'запись без метки версии отбита', вслепую.status)

/*
 * Запись с нуля: мастер читает свежую метку сам, иначе любой прошедший
 * раньше опыт другого токена оставил бы здесь заведомо устаревшую версию.
 */
let метка = начальная.json.updatedAt
const записать = async (db, token = мастер) => {
  if (token === мастер) {
    const свежее = await call('/api/party/data', { token: мастер })
    метка = свежее.json.updatedAt
  }
  const res = await call('/api/party/data', {
    method: 'PUT',
    token,
    body: { db, baseUpdatedAt: token === мастер ? метка : чужаяМетка },
  })
  if (res.status === 200 && token !== мастер) чужаяМетка = res.json.updatedAt
  return res
}
let чужаяМетка = метка

шаг((await записать(база)).status === 200, 'мастер записал базу')

/* ------------------------------------------------- ужатое тело запроса */

/*
 * Тело крупнее 33 000 байт до воркера не доходит: соединение рвётся на
 * девятнадцатой секунде, и это не зависит ни от протокола, ни от повторов.
 * Поэтому базу жмут по дороге, а в репозиторий кладут обычный читаемый JSON.
 *
 * Проверяем три вещи: ужатое тело меньше обычного, распакованное равно
 * отправленному, а испорченное ужатое тело отбивается, а не роняет сервер.
 */
const ужать = async (значение) => {
  const поток = new Blob([JSON.stringify(значение)])
    .stream()
    .pipeThrough(new CompressionStream('gzip'))
  const байты = new Uint8Array(await new Response(поток).arrayBuffer())
  let бинарный = ''
  for (const байт of байты) бинарный += String.fromCharCode(байт)
  return { сжато: true, данные: btoa(бинарный) }
}

const свежаяМетка = (await call('/api/party/data', { token: мастер })).json.updatedAt

// База намеренно крупная: полная пати на 24 персонажа весит около 23 КБ,
// а с заполненными контактами и заточкой переваливает за превал в 33 КБ.
const большая = {
  ...база,
  chars: Array.from({ length: 24 }, (_, i) => ({
    ...база.chars[0],
    id: `б${i}`,
    name: `Персонаж ${i}`,
    contacts: Object.fromEntries(
      Array.from({ length: 60 }, (_, k) => [`контакт${k}`, `Заметка ${k} для персонажа ${i}`]),
    ),
    slots: {
      helmet: { id: 100 + i, name: `Шлем ${i}`, enchant: 15, grade: 'S' },
      chest: { id: 200 + i, name: `Корслет ${i}`, enchant: 15, grade: 'S' },
      weapon: { id: 300 + i, name: `Оружие ${i}`, enchant: 15, grade: 'S' },
      shield: { id: 400 + i, name: `Щит ${i}`, enchant: 15, grade: 'S' },
    },
  })),
}

const полезная = { db: большая, baseUpdatedAt: свежаяМетка }
const сжатая = await ужать(полезная)
const доСжатия = JSON.stringify(полезная).length

шаг(доСжатия > 40_000, 'проверяемая база и правда переваливает за превал', String(доСжатия))
шаг(
  сжатая.данные.length < доСжатия / 5,
  'ужатая база в разы меньше обычной',
  `было ${доСжатия}, стало ${сжатая.данные.length}`,
)

const записатьУжатым = await call('/api/party/data', { method: 'PUT', token: мастер, body: сжатая })
шаг(записатьУжатым.status === 200, 'ужатая запись принята', записатьУжатым.status)

const прочитано = await call('/api/party/data', { token: мастер })
шаг(
  JSON.stringify(прочитано.json.chars) === JSON.stringify(большая.chars),
  'после распаковки база та же самая',
)
шаг(
  !JSON.stringify(файл()).includes('сжато'),
  'в репозиторий лёг обычный JSON, а не ужатое тело',
)

const мусорный = await call('/api/party/data', {
  method: 'PUT',
  token: мастер,
  body: { сжато: true, данные: 'это не base64 вовсе' },
})
шаг(
  мусорный.status === 400,
  'испорченное ужатое тело отбито, а не роняет сервер',
  мусорный.status,
)

const неужатый = await call('/api/party/data', {
  method: 'PUT',
  token: мастер,
  body: { db: база, baseUpdatedAt: прочитано.json.updatedAt },
})
шаг(неужатый.status === 200, 'обычное тело по-прежнему принимается', неужатый.status)

/* ------------------------------------------------------------------ токены */

const выдан = await call('/api/party/tokens', {
  method: 'POST',
  token: мастер,
  body: { charId: 'charTwo' },
})
шаг(
  выдан.status === 200 && выдан.json.token.includes('_C_charTwo_'),
  'токен персонажа несёт id персонажа прямо в себе',
  выдан.json?.token,
)
const игрок = выдан.json.token
шаг(!JSON.stringify(файл()).includes(игрок), 'токен персонажа в репозиторий не попал')
шаг(
  файл().tokens.length === 1 && файл().tokens[0].charId === 'charTwo',
  'в файле появилась запись о выданном токене',
)
шаг(!файл().tokens[0].lastUsedAt, 'у нового токена ещё нет отметки о входе')

/* ------------------------------------------------- теги персонажей */

/** Правка базы мастером поверх свежей версии — метка не должна отставать. */
const мастерПравка = async (правка) => {
  const чтение = await call('/api/party/data', { token: мастер })
  const копия = structuredClone(чтение.json)
  правка(копия)
  return call('/api/party/data', {
    method: 'PUT',
    token: мастер,
    body: { db: копия, baseUpdatedAt: чтение.json.updatedAt },
  })
}

const тегиЗаписаны = await мастерПравка((db) => {
  db.charTags = {
    charTwo: { text: '  Разведка   луны  ', color: 'rainbow' },
    charOne: { text: 'Без токена', color: 'green' },
    нетТакого: { text: 'Призрак', color: 'blue' },
  }
})
шаг(
  тегиЗаписаны.status === 200 &&
    JSON.stringify(файл().db.charTags) ===
      JSON.stringify({ charTwo: { text: 'Разведка л', color: 'gold' } }),
  'теги нормализуются: до 10 символов, назначенный цвет, только персонаж с токеном',
  JSON.stringify(файл().db.charTags),
)

const тегБезПоля = await мастерПравка((db) => {
  delete db.charTags
})
шаг(
  тегБезПоля.status === 200 &&
    файл().db.charTags?.charTwo?.text === 'Разведка л',
  'запись старого клиента без поля не стирает уже поставленные теги',
  JSON.stringify(файл().db.charTags),
)

const тегиСамому = await (async () => {
  const чтение = await call('/api/party/data', { token: игрок })
  const копия = structuredClone(чтение.json)
  копия.charTags = { charTwo: { text: 'Сам себе', color: 'red' } }
  return call('/api/party/data', {
    method: 'PUT',
    token: игрок,
    body: { db: копия, baseUpdatedAt: чтение.json.updatedAt },
  })
})()
шаг(
  тегиСамому.status === 403 &&
    файл().db.charTags?.charTwo?.text === 'Разведка л',
  'токен персонажа не может менять теги',
  `${тегиСамому.status} ${JSON.stringify(файл().db.charTags)}`,
)

/*
 * Отметка о входе ставится только по явному входу. Проверка сохранённой
 * сессии при открытии страницы идёт без touch и не должна переписывать файл
 * пати на каждую перезагрузку.
 */
const входБезОтметки = await call('/api/session', { method: 'POST', body: { token: игрок } })
шаг(
  входБезОтметки.status === 200 && !файл().tokens[0].lastUsedAt,
  'проверка сессии без явного входа не ставит отметку',
  входБезОтметки.status,
)
const входСТокеном = await call('/api/session', {
  method: 'POST',
  body: { token: игрок, touch: true },
})
шаг(
  входСТокеном.status === 200 && typeof файл().tokens[0].lastUsedAt === 'string',
  'явный вход записывает время активности',
  файл().tokens[0].lastUsedAt,
)
const отметкаВхода = файл().tokens[0].lastUsedAt
шаг(
  /^\d{4}-\d{2}-\d{2}T/.test(отметкаВхода),
  'время входа хранится полной датой',
  отметкаВхода,
)

const неТотПерсонаж = await call('/api/party/tokens', {
  method: 'POST',
  token: мастер,
  body: { charId: 'нетТакого' },
})
шаг(неТотПерсонаж.status === 404, 'токен на несуществующего персонажа не выпускается', неТотПерсонаж.status)

// Подмена id персонажа прямо в токене.
const подделка = игрок.replace('_C_charTwo_', '_C_charOne_')
const подделкаРез = await call('/api/session', { method: 'POST', body: { token: подделка } })
шаг(подделкаРез.status === 401, 'подмена id персонажа в токене не проходит', подделкаРез.status)

const чужойВыпуск = await call('/api/party/tokens', {
  method: 'POST',
  token: игрок,
  body: { charId: 'charOne' },
})
шаг(чужойВыпуск.status === 403, 'токен персонажа не может выпустить токен', чужойВыпуск.status)

const чужойОтзыв = await call(`/api/party/tokens?id=${файл().tokens[0].id}`, {
  method: 'DELETE',
  token: игрок,
})
шаг(чужойОтзыв.status === 403, 'токен персонажа не может отозвать токен', чужойОтзыв.status)

const чужойРотация = await call('/api/party/rotate', { method: 'POST', token: игрок })
шаг(чужойРотация.status === 403, 'токен персонажа не может перевыпустить мастер-токен', чужойРотация.status)

const чужоеУдаление = await call('/api/party', { method: 'DELETE', token: игрок })
шаг(чужоеУдаление.status === 403, 'токен персонажа не может удалить пати', чужоеУдаление.status)

/* ------------------------------------------------------------------- мета */

const метаМ = await call('/api/party/meta', { token: мастер })
шаг(метаМ.json?.tokens?.length === 1, 'мастер видит список выпущенных токенов')
шаг(метаМ.json?.tokens?.[0]?.hash === undefined, 'в списке токенов нет отпечатков')
шаг(метаМ.json?.tokens?.[0]?.charName === 'Второй', 'в списке видно имя персонажа')
шаг(
  метаМ.json?.tokens?.[0]?.lastUsedAt === отметкаВхода,
  'мастер видит время последней активности по токену',
  метаМ.json?.tokens?.[0]?.lastUsedAt,
)

const метаИ = await call('/api/party/meta', { token: игрок })
шаг(
  метаИ.status === 200 && метаИ.json.tokens === undefined,
  'токен персонажа список токенов не получает',
)
шаг(метаИ.json?.ownCharId === 'charTwo', 'сервер сообщает, чей это персонаж', метаИ.json?.ownCharId)

const свояПравкаСТегами = await (async () => {
  const чтение = await call('/api/party/data', { token: игрок })
  const копия = structuredClone(чтение.json)
  копия.chars.find((c) => c.id === 'charTwo').level = 81
  return call('/api/party/data', {
    method: 'PUT',
    token: игрок,
    body: { db: копия, baseUpdatedAt: чтение.json.updatedAt },
  })
})()
шаг(
  свояПравкаСТегами.status === 200 &&
    файл().db.charTags?.charTwo?.text === 'Разведка л',
  'теги с сервера не мешают персонажу править своего героя',
  `${свояПравкаСТегами.status} ${свояПравкаСТегами.json?.error ?? ''}`,
)

/* -------------------------------------------------------------- переименование */

const переименовал = await call('/api/party/name', {
  method: 'PATCH',
  token: мастер,
  body: { name: '  Ночная гильдия, второй состав  ' },
})
шаг(
  переименовал.status === 200 && переименовал.json.name === 'Ночная гильдия, второй состав',
  'мастер переименовывает пати, края у названия обрезаются',
  `${переименовал.status} ${переименовал.json?.name ?? переименовал.json?.error}`,
)
шаг(файл().name === 'Ночная гильдия, второй состав', 'новое название попало в файл пати', файл().name)

// Переименование меняет шапку файла, а не базу: иначе правка одной строки
// тащила бы за собой копию базы у каждого, кто вошёл.
шаг(
  файл().db.updatedAt === база.updatedAt || файл().db.chars.length === база.chars.length,
  'переименование не трогает базу',
  файл().db.updatedAt,
)

const метаПосле = await call('/api/party/meta', { token: мастер })
шаг(метаПосле.json?.name === 'Ночная гильдия, второй состав', 'новое название видно в метаданных')

const пустоеИмя = await call('/api/party/name', { method: 'PATCH', token: мастер, body: { name: '   ' } })
шаг(пустоеИмя.status === 400, 'пустое название отвергается, а не заменяется на «Моя пати»', пустоеИмя.status)

const длинноеИмя = await call('/api/party/name', { method: 'PATCH', token: мастер, body: { name: 'я'.repeat(41) } })
шаг(длинноеИмя.status === 400, 'название длиннее сорока символов отвергается', длинноеИмя.status)

шаг(
  файл().name === 'Ночная гильдия, второй состав',
  'отвергнутые переименования не меняют файл',
  файл().name,
)

// Тем же именем переименовывать незачем: лишняя запись в репозитории ничего
// не меняет, а в истории правок выглядит как дело.
const записиДо = запросы.length
const вСвоё = await call('/api/party/name', {
  method: 'PATCH',
  token: мастер,
  body: { name: 'Ночная гильдия, второй состав' },
})
шаг(вСвоё.status === 200, 'переименование в то же имя не считается ошибкой', вСвоё.status)
шаг(
  запросы.length - записиДо <= 1,
  'переименование в то же имя не пишет в репозиторий',
  запросы.slice(записиДо).join(' | '),
)

const чужаяПравка = await call('/api/party/name', {
  method: 'PATCH',
  token: игрок,
  body: { name: 'Переименовано персонажем' },
})
шаг(чужаяПравка.status === 403, 'токен персонажа пати не переименовывает', чужаяПравка.status)
шаг(
  файл().name === 'Ночная гильдия, второй состав',
  'неудачная попытка не меняет название',
  файл().name,
)

/*
 * Гонка при переименовании.
 *
 * Отпечаток файла сдвигает любая запись, а не только переименование: стоит
 * кому-то из пати в этот же миг сохранить правку персонажа, и переименование
 * наталкивается на отказ. Повтор на сервере нужен именно для этого.
 *
 * Гонку устраивает подмена: когда заглушка GitHub отдаёт 409, она подменяет
 * файл чужой записью базы. Ровно то же самое делает живой репозиторий, когда
 * мимо проходит чужая правка, и без этого проверка проходила бы вхолостую.
 */
const началоГонки = await call('/api/party/data', { token: мастер })
const передГонкой = structuredClone(началоГонки.json)
передГонкой.chars.find((c) => c.id === 'charOne').level = 82

const подменитьЧужуюЗапись = () => {
  const путьФайла = `data/parties/${partyId}.json`
  const запись = репозиторий.get(путьФайла)
  // В репозитории лежит base64, как и отдаёт GitHub, — разбирать надо его.
  const прежний = JSON.parse(Buffer.from(запись.content, 'base64').toString('utf8'))
  репозиторий.set(путьФайла, {
    sha: `чужой-${запись.sha}`,
    content: b64(JSON.stringify({ ...прежний, db: передГонкой }, null, 2) + '\n'),
  })
}

const безПодмены = globalThis.fetch
let гонок = 0
globalThis.fetch = async (url, init = {}) => {
  if (String(url).includes('api.github.com/') && init.method === 'PUT') {
    const тело = JSON.parse(init.body ?? '{}')
    if (typeof тело.message === 'string' && тело.message.includes('переименована пати')) {
      гонок++
      if (гонок === 1) {
        подменитьЧужуюЗапись()
        return new Response(JSON.stringify({ message: 'sha mismatch' }), { status: 409 })
      }
    }
  }
  return безПодмены(url, init)
}

const приГонке = await call('/api/party/name', {
  method: 'PATCH',
  token: мастер,
  body: { name: 'Гонка разрешилась' },
})
globalThis.fetch = безПодмены

шаг(
  гонок === 2,
  'первая запись наткнулась на гонку, вторая прошла',
  гонок,
)
шаг(
  приГонке.status === 200 && приГонке.json.name === 'Гонка разрешилась',
  'переименование повторяется после чужой записи в базе',
  `${приГонке.status} ${приГонке.json?.error ?? приГонке.json?.name}`,
)
шаг(файл().name === 'Гонка разрешилась', 'после гонки имя новое', файл().name)
шаг(
  файл().db.chars.find((c) => c.id === 'charOne').level === 82,
  'чужая запись базы не потерялась при повторе',
  файл().db.chars.find((c) => c.id === 'charOne').level,
)

/* --------------------------------------------------- границы прав на запись */

const читает = await call('/api/party/data', { token: игрок })
шаг(читает.status === 200 && читает.json.chars.length === 2, 'токен персонажа читает всю базу')
чужаяМетка = читает.json.updatedAt

const соСвоим = () => {
  const копия = structuredClone(читает.json)
  копия.chars.find((c) => c.id === 'charTwo').level = 81
  return копия
}

// Порядок персонажей в списке — это вид, а не данные: перестановка не запрещена.
const переставленная = соСвоим()
переставленная.chars.reverse()
переставленная.chars.find((c) => c.id === 'charTwo').pa = { from: '2026-01-01', days: 30 }
шаг(
  (await записать(переставленная, игрок)).status === 200,
  'свой персонаж правится, порядок списка не считается правкой',
)

/*
 * Сохранение персонажем — второй источник отметки.
 *
 * Одного входа с экрана мало: персонаж мог войти давно и с тех пор каждый
 * день править героя, а мастер видел бы «активности не было». Отметка должна
 * обновляться тем же запросом, что и база, и быть видна мастеру в метаданных.
 */
const отметкаЗаписи = файл().tokens[0].lastUsedAt
шаг(
  typeof отметкаЗаписи === 'string' && отметкаЗаписи > отметкаВхода,
  'сохранение персонажем обновляет время активности',
  `${отметкаВхода} → ${отметкаЗаписи}`,
)
const метаПослеЗаписи = await call('/api/party/meta', { token: мастер })
шаг(
  метаПослеЗаписи.json?.tokens?.[0]?.lastUsedAt === отметкаЗаписи,
  'мастер видит активность после сохранения персонажем',
  метаПослеЗаписи.json?.tokens?.[0]?.lastUsedAt,
)

// Дальше все попытки ломают чужие данные, поэтому чужое состояние каждый раз
// берётся заново: иначе отказ объяснялся бы уже сделанной правкой.
const попыткаЧужого = async (порча, что) => {
  const начало = await call('/api/party/data', { token: игрок })
  const копия = structuredClone(начало.json)
  порча(копия)
  const res = await call('/api/party/data', {
    method: 'PUT',
    token: игрок,
    body: { db: копия, baseUpdatedAt: начало.json.updatedAt },
  })
  шаг(res.status === 403, что, res.json?.error ?? res.status)
  return начало.json.updatedAt
}

await попыткаЧужого((db) => { db.chars.find((c) => c.id === 'charOne').level = 99 },
  'правка чужого персонажа отклонена')
await попыткаЧужого((db) => { db.chars = db.chars.filter((c) => c.id !== 'charOne') },
  'удаление чужого персонажа отклонено')
await попыткаЧужого((db) => { db.chars.push(НОВЫЙ('charThree', 'Третий')) },
  'добавление чужого персонажа отклонено')
await попыткаЧужого((db) => { db.chars.find((c) => c.id === 'charOne').contacts.phone = '+7 900' },
  'правка чужих контактов отклонена')
await попыткаЧужого((db) => { db.warehouse.stacks.push({ itemId: 57, count: 3 }) },
  'правка общей казны отклонена')
await попыткаЧужого((db) => { db.wishes.push({ id: 'w', itemId: 1, count: 1, priority: 2, done: false }) },
  'правка хотелок отклонена')
await попыткаЧужого((db) => { db.schedule.offs.push('2026-05-01') },
  'правка расписания отклонена')
await попыткаЧужого((db) => { db.schedule.checklist.push({ id: 'i', text: 'пункт' }) },
  'правка чеклиста отклонена')
await попыткаЧужого((db) => { db.sets.push({ id: 's', name: 'Комплект', pieces: [1, 2] }) },
  'правка комплектов отклонена')
// updatedBy — служебная метка «кто записал», её сравнение не проверяет:
// иначе токен персонажа не смог бы сохранить изменения в принципе.
{
  const начало = await call('/api/party/data', { token: игрок })
  const копия = structuredClone(начало.json)
  копия.chars.find((c) => c.id === 'charTwo').level = 82
  копия.updatedBy = 'Второй'
  const res = await call('/api/party/data', {
    method: 'PUT',
    token: игрок,
    body: { db: копия, baseUpdatedAt: начало.json.updatedAt },
  })
  шаг(res.status === 200, 'служебную метку updatedBy менять можно', res.json?.error)
}

// Рынок — общие данные пати: цены и избранное вправе менять и персонаж.
{
  const начало = await call('/api/party/data', { token: игрок })
  const копия = structuredClone(начало.json)
  копия.market = {
    prices: { '1': [{ id: 'mp1', price: 1500, at: 1765000000000 }] },
    favorites: [1],
  }
  const res = await call('/api/party/data', {
    method: 'PUT',
    token: игрок,
    body: { db: копия, baseUpdatedAt: начало.json.updatedAt },
  })
  шаг(res.status === 200, 'персонаж может менять рынок пати', res.json?.error)
  /*
   * Читаем файл пати напрямую: заглушка GitHub после записи ещё пару чтений
   * отдаёт прежнюю ветку, и обычный GET показал бы рынок до правки.
   */
  const рынок = файл().db?.market
  шаг(
    рынок?.prices?.['1']?.[0]?.price === 1500 && рынок?.favorites?.includes(1),
    'рынок персонажа сохранился в пати',
    JSON.stringify(рынок),
  )
}

// Клиент прежней версии не присылает рынок — сервер обязан его сохранить.
{
  // Заглушка GitHub отдаёт после записи пару устаревших чтений; гасим их,
  // чтобы сервер прочитал актуальную метку версии.
  await call('/api/party/data', { token: мастер })
  await call('/api/party/data', { token: мастер })
  const состояние = structuredClone(файл().db)
  const безРынка = structuredClone(состояние)
  delete безРынка.market
  const res = await call('/api/party/data', {
    method: 'PUT',
    token: мастер,
    body: { db: безРынка, baseUpdatedAt: состояние.updatedAt },
  })
  шаг(res.status === 200, 'база старого клиента без рынка принимается', res.json?.error)
  шаг(
    файл().db?.market?.prices?.['1']?.[0]?.price === 1500,
    'старый клиент не стирает рынок пати',
    JSON.stringify(файл().db?.market),
  )
}

// Клиент знает только половину рынка — недостающую сервер обязан сохранить.
{
  await call('/api/party/data', { token: мастер })
  await call('/api/party/data', { token: мастер })
  const состояние = structuredClone(файл().db)
  const неполный = structuredClone(состояние)
  неполный.market = { favorites: [2] }
  const res = await call('/api/party/data', {
    method: 'PUT',
    token: мастер,
    body: { db: неполный, baseUpdatedAt: состояние.updatedAt },
  })
  шаг(res.status === 200, 'неполный рынок принимается', res.json?.error)
  шаг(
    файл().db?.market?.prices?.['1']?.[0]?.price === 1500,
    'неполный рынок не стирает цены',
    JSON.stringify(файл().db?.market),
  )
  шаг(
    файл().db?.market?.favorites?.includes(2),
    'переданное избранное сохраняется',
    JSON.stringify(файл().db?.market),
  )
}

// Медиатека — общая: ролик может добавить и мастер, и токен персонажа.
{
  await call('/api/party/data', { token: мастер })
  await call('/api/party/data', { token: мастер })
  const начало = await call('/api/party/data', { token: игрок })
  const копия = structuredClone(начало.json)
  копия.media = {
    videos: [
      {
        id: 'mv1',
        youtubeId: 'dQw4w9WgXcQ',
        title: 'Осада Гирана',
        tags: ['siege'],
        authorCharId: 'charTwo',
        authorName: 'Второй',
        addedAt: '2026-12-27T10:00:00.000Z',
        public: true,
      },
    ],
  }
  const res = await call('/api/party/data', {
    method: 'PUT',
    token: игрок,
    body: { db: копия, baseUpdatedAt: начало.json.updatedAt },
  })
  шаг(res.status === 200, 'персонаж может добавлять ролики в медиатеку', res.json?.error)
  шаг(
    файл().db?.media?.videos?.[0]?.title === 'Осада Гирана',
    'медиатека персонажа сохранилась в пати',
    JSON.stringify(файл().db?.media),
  )
  шаг(
    файл().db?.media?.videos?.[0]?.public === true,
    'отметка «публичный» сохраняется вместе с роликом',
    JSON.stringify(файл().db?.media),
  )
}

// Клиент прежней версии не знает отметку «публичный» и выбрасывает её из
// роликов при чтении. Сервер обязан сохранить прежние «да» по id ролика.
{
  await call('/api/party/data', { token: мастер })
  await call('/api/party/data', { token: мастер })
  const состояние = structuredClone(файл().db)
  const старыйКлиент = structuredClone(состояние)
  const прежний = { ...старыйКлиент.media.videos[0] }
  delete прежний.public
  старыйКлиент.media.videos = [
    прежний,
    {
      id: 'mv2',
      youtubeId: '9bZkp7q19f0',
      title: 'Второй ролик',
      tags: ['daily'],
      authorName: 'Мастер',
      addedAt: '2026-12-27T11:00:00.000Z',
      public: 'да',
    },
  ]
  const res = await call('/api/party/data', {
    method: 'PUT',
    token: мастер,
    body: { db: старыйКлиент, baseUpdatedAt: состояние.updatedAt },
  })
  шаг(res.status === 200, 'запись старого клиента с роликами принимается', res.json?.error)
  шаг(
    файл().db?.media?.videos?.find((v) => v.id === 'mv1')?.public === true,
    'старый клиент не обнуляет чужую отметку «публичный»',
    JSON.stringify(файл().db?.media),
  )
  шаг(
    файл().db?.media?.videos?.find((v) => v.id === 'mv2')?.public === false,
    'ролик без отметки или с мусором считается непубличным',
    JSON.stringify(файл().db?.media),
  )
}

// Новый клиент вправе снять отметку: явное false не заменяется прежним true.
{
  await call('/api/party/data', { token: мастер })
  await call('/api/party/data', { token: мастер })
  const состояние = structuredClone(файл().db)
  const копия = structuredClone(состояние)
  копия.media.videos[0].public = false
  const res = await call('/api/party/data', {
    method: 'PUT',
    token: мастер,
    body: { db: копия, baseUpdatedAt: состояние.updatedAt },
  })
  шаг(res.status === 200, 'снятие отметки «публичный» сохраняется', res.json?.error)
  шаг(
    файл().db?.media?.videos?.find((v) => v.id === 'mv1')?.public === false,
    'явное «нет» не подменяется прежним «да»',
    JSON.stringify(файл().db?.media),
  )
}

// Старый клиент не присылает медиатеку — сервер обязан её сохранить.
{
  await call('/api/party/data', { token: мастер })
  await call('/api/party/data', { token: мастер })
  const состояние = structuredClone(файл().db)
  const безМедиа = structuredClone(состояние)
  delete безМедиа.media
  const res = await call('/api/party/data', {
    method: 'PUT',
    token: мастер,
    body: { db: безМедиа, baseUpdatedAt: состояние.updatedAt },
  })
  шаг(res.status === 200, 'база старого клиента без медиатеки принимается', res.json?.error)
  шаг(
    файл().db?.media?.videos?.[0]?.title === 'Осада Гирана',
    'старый клиент не стирает медиатеку пати',
    JSON.stringify(файл().db?.media),
  )
}

// Своего персонажа удалить можно: это правка своего персонажа.
{
  const начало = await call('/api/party/data', { token: игрок })
  const копия = structuredClone(начало.json)
  копия.chars = копия.chars.filter((c) => c.id !== 'charTwo')
  const res = await call('/api/party/data', {
    method: 'PUT',
    token: игрок,
    body: { db: копия, baseUpdatedAt: начало.json.updatedAt },
  })
  шаг(res.status === 200, 'своего персонажа удалить можно — это его правка', res.json?.error)
  if (res.status === 200) await записать(база)
}

/* --------------------------------------------- цели токена персонажа */

/*
 * Цели — общий список, но у каждой есть создатель, и токен персонажа вправе
 * вести заведённые им. Сервер обязан пропустить такую правку: иначе отметка
 * «добыто» возвращалась бы отказом, клиент сливал бы её обратно и получал бы
 * тот же отказ по кругу.
 *
 * Чужие цели при этом остаются неприкосновенными — в том числе цели,
 * заведённые другим персонажем.
 */
const целиПати = await call('/api/party', {
  method: 'POST',
  body: { name: 'Цели персонажа' },
})
const целиМастер = целиПати.json.token

const цель = (id, создатель, готово = false) => ({
  id,
  items: [
    {
      itemId: 100,
      count: 1,
      готово,
      готовоAt: готово ? '2026-01-01T00:00:00.000Z' : undefined,
    },
  ],
  priority: 2,
  seeker: 'Проверка',
  forCharId: 'goalTwo',
  создатель,
})

const цельНачало = await call('/api/party/data', { token: целиМастер })
const цельБаза = structuredClone(цельНачало.json)
цельБаза.chars = [НОВЫЙ('goalOne', 'Первый'), НОВЫЙ('goalTwo', 'Второй')]
цельБаза.goals = [цель('g-master', 'Мастер')]
const цельЗапись = await call('/api/party/data', {
  method: 'PUT',
  token: целиМастер,
  body: { db: цельБаза, baseUpdatedAt: цельНачало.json.updatedAt },
})
шаг(цельЗапись.status === 200, 'база с целями записана мастером', цельЗапись.json?.error)

const цельТокен = await call('/api/party/tokens', {
  method: 'POST',
  token: целиМастер,
  body: { charId: 'goalTwo' },
})
const цельИгрок = цельТокен.json.token

/** Свежая база и правка поверх неё: метка версии не должна отставать. */
const цельПравка = async (правка) => {
  const чтение = await call('/api/party/data', { token: цельИгрок })
  const копия = structuredClone(чтение.json)
  правка(копия)
  return call('/api/party/data', {
    method: 'PUT',
    token: цельИгрок,
    body: { db: копия, baseUpdatedAt: чтение.json.updatedAt },
  })
}

const свояЦель = await цельПравка((db) => {
  db.goals.push(цель('g-own', 'goalTwo'))
})
шаг(свояЦель.status === 200, 'персонаж заводит свою цель', свояЦель.json?.error)

const отметил = await цельПравка((db) => {
  const г = db.goals.find((x) => x.id === 'g-own')
  г.items[0].готово = true
  г.items[0].готовоAt = '2026-01-02T00:00:00.000Z'
})
шаг(отметил.status === 200, 'персонаж отмечает добытое в своей цели', отметил.json?.error)

const чужаяЦель = await цельПравка((db) => {
  db.goals.find((x) => x.id === 'g-master').note = 'подменено'
})
шаг(чужаяЦель.status === 403, 'чужую цель персонаж не правит', чужаяЦель.json?.error)

const удалениеЧужой = await цельПравка((db) => {
  db.goals = db.goals.filter((x) => x.id !== 'g-master')
})
шаг(удалениеЧужой.status === 403, 'чужую цель персонаж не удаляет', удалениеЧужой.json?.error)

const подложенная = await цельПравка((db) => {
  db.goals.push(цель('g-подложенная', 'Мастер'))
})
шаг(
  подложенная.status === 403,
  'цель от чужого имени не подкладывается',
  подложенная.json?.error,
)

const удалениеСвоей = await цельПравка((db) => {
  db.goals = db.goals.filter((x) => x.id !== 'g-own')
})
шаг(удалениеСвоей.status === 200, 'свою цель персонаж может убрать', удалениеСвоей.json?.error)

/* --------------------------------------------------- рейды и состав */

const рейдПравка = await цельПравка((db) => {
  db.raids = {
    kills: { '777': [{ ts: '2026-01-02T00:00:00.000Z' }] },
    accounts: { '777': { login: 'demo', password: 'secret', nick: 'Ник' } },
    favorites: [777],
    queueHidden: ['5'],
  }
})
шаг(рейдПравка.status === 200, 'токен персонажа правит рейды так же, как мастер', рейдПравка.json?.error)

const составТокеном = await цельПравка((db) => {
  db.composition = [{ role: 'tank' }]
})
шаг(
  составТокеном.status === 403,
  'состав пати токену персонажа не подчиняется',
  составТокеном.json?.error,
)

const чтениеМастера = await call('/api/party/data', { token: целиМастер })
const сСоставом = structuredClone(чтениеМастера.json)
сСоставом.composition = [
  { role: 'dd' },
  { role: 'dd' },
  { role: 'heal', cls: 'Bishop' },
  { role: 'tank' },
]
const записьСостава = await call('/api/party/data', {
  method: 'PUT',
  token: целиМастер,
  body: { db: сСоставом, baseUpdatedAt: чтениеМастера.json.updatedAt },
})
шаг(записьСостава.status === 200, 'мастер сохраняет состав пати', записьСостава.json?.error)
const послеСостава = await call('/api/party/data', { token: целиМастер })
шаг(
  JSON.stringify(послеСостава.json?.composition) === JSON.stringify(сСоставом.composition),
  'состав пати читается обратно',
  JSON.stringify(послеСостава.json?.composition),
)

/* ------------------------------------------- часовые пояса токенов */

const поясСвой = await цельПравка((db) => {
  db.main = {
    masterTz: { mode: 'auto', zone: '' },
    charTz: { ...(db.main?.charTz ?? {}), goalTwo: { mode: 'manual', zone: 'Asia/Tokyo' } },
  }
})
шаг(поясСвой.status === 200, 'токен персонажа сохраняет свой часовой пояс', поясСвой.json?.error)
const поясПосле = await call('/api/party/data', { token: целиМастер })
шаг(
  поясПосле.json?.main?.charTz?.goalTwo?.zone === 'Asia/Tokyo',
  'часовой пояс токена персонажа лёг в базу пати',
  JSON.stringify(поясПосле.json?.main),
)

const чужойПоясМастера = await цельПравка((db) => {
  db.main.masterTz = { mode: 'manual', zone: 'Asia/Tokyo' }
})
шаг(
  чужойПоясМастера.status === 403,
  'часовой пояс мастера токену персонажа не подчиняется',
  чужойПоясМастера.json?.error,
)

const поясДругого = await цельПравка((db) => {
  db.main.charTz.goalOne = { mode: 'manual', zone: 'Europe/Berlin' }
})
шаг(
  поясДругого.status === 403,
  'чужой часовой пояс токену персонажа не подчиняется',
  поясДругого.json?.error,
)

const чтениеПояса = await call('/api/party/data', { token: целиМастер })
const сПоясом = structuredClone(чтениеПояса.json)
сПоясом.main.masterTz = { mode: 'manual', zone: 'Europe/Berlin' }
const записьПояса = await call('/api/party/data', {
  method: 'PUT',
  token: целиМастер,
  body: { db: сПоясом, baseUpdatedAt: чтениеПояса.json.updatedAt },
})
шаг(записьПояса.status === 200, 'мастер сохраняет свой часовой пояс', записьПояса.json?.error)
const послеПояса = await call('/api/party/data', { token: целиМастер })
шаг(
  послеПояса.json?.main?.masterTz?.zone === 'Europe/Berlin' &&
    послеПояса.json?.main?.charTz?.goalTwo?.zone === 'Asia/Tokyo',
  'часовые пояса мастера и персонажа хранятся раздельно',
  JSON.stringify(послеПояса.json?.main),
)

const поясСвойЕщё = await цельПравка((db) => {
  db.main.charTz.goalTwo = { mode: 'manual', zone: 'Asia/Seoul' }
})
шаг(
  поясСвойЕщё.status === 200,
  'токен персонажа меняет свой пояс при чужом поясе мастера',
  поясСвойЕщё.json?.error,
)

/* ------------------------------------------------------- гонка записи (409) */

const гонка = structuredClone(база)
гонка.chars[0].level = 55
const передНовойЗаписью = await call('/api/party/data', { token: мастер })
const основаГонки = передНовойЗаписью.json.updatedAt
const приняли = await записать(гонка)
шаг(приняли.status === 200, 'мастер записал новую версию', приняли.json?.error)

/*
 * Основа из истории. Старые копии не знают `pp:base`, и без этой версии
 * конфликт приходится решать выбором «моя или серверная». Сервер ищет её по
 * метке в сообщениях коммитов и отдаёт только точное совпадение.
 */
const найдена = await call(
  `/api/party/base?updatedAt=${encodeURIComponent(основаГонки)}`,
  { token: мастер },
)
шаг(
  найдена.status === 200 &&
    найдена.json?.base?.updatedAt === основаГонки &&
    найдена.json?.base?.chars?.[0]?.level === передНовойЗаписью.json.chars[0].level,
  'сервер находит основу правок в истории пати',
  найдена.json?.error ?? найдена.status,
)

const нетОсновы = await call(
  `/api/party/base?updatedAt=${encodeURIComponent('2020-01-01T00:00:00.000Z')}`,
  { token: мастер },
)
шаг(нетОсновы.status === 404, 'несуществующая основа не выдумывается', нетОсновы.status)

const основаБезТокена = await call(
  `/api/party/base?updatedAt=${encodeURIComponent(основаГонки)}`,
)
шаг(основаБезТокена.status === 401, 'история пати не отдаётся без токена', основаБезТокена.status)

const отстал = structuredClone(база)
отстал.chars[1].level = 50
const конфликт = await call('/api/party/data', {
  method: 'PUT',
  token: мастер,
  body: { db: отстал, baseUpdatedAt: начальная.json.updatedAt },
})
шаг(
  конфликт.status === 409 && конфликт.json?.db,
  'запись поверх чужой версии отбита и возвращает чужой документ',
  конфликт.status,
)

/*
 * Повтор после обрыва связи.
 *
 * Связь рвётся уже после того, как запись сделана, и клиент повторяет
 * запрос с той же старой меткой. Такой повтор должен подтвердить запись, а
 * не отвечать конфликтом: иначе человек, нажавший «Сохранить» и увидевший
 * обрыв, выбирал бы между двумя версиями своих правок.
 */
const повтор = await call('/api/party/data', {
  method: 'PUT',
  token: мастер,
  body: { db: гонка, baseUpdatedAt: начальная.json.updatedAt },
})
шаг(
  повтор.status === 200 && повтор.json.updatedAt === приняли.json.updatedAt,
  'повтор той же записи подтверждает её, а не отвечает конфликтом',
  повтор.json?.error ?? повтор.status,
)

// Повтор с той же меткой, но другим содержимым — это уже спор, а не повтор.
const спор = await call('/api/party/data', {
  method: 'PUT',
  token: мастер,
  body: { db: отстал, baseUpdatedAt: начальная.json.updatedAt },
})
шаг(спор.status === 409, 'с той же старой меткой, но другими данными — конфликт', спор.status)

шаг((await записать(база)).status === 200, 'база возвращена для дальнейших проверок')

/* ------------------------------------------------------- перевыпуск и отзыв */

const теговыйТокен = await call('/api/party/tokens', {
  method: 'POST',
  token: мастер,
  body: { charId: 'charTwo' },
})
шаг(
  теговыйТокен.status === 200 && файл().tokens.length === 1,
  'перед проверкой тега токен персонажа выпущен заново',
  `${теговыйТокен.status} ${файл().tokens.length}`,
)

const тегПередПеревыпуском = await мастерПравка((db) => {
  db.charTags = { charTwo: { text: 'Танк', color: 'red' } }
})
шаг(
  тегПередПеревыпуском.status === 200 &&
    файл().db.charTags?.charTwo?.text === 'Танк',
  'тег персонажа записан мастером',
  JSON.stringify(файл().db.charTags),
)

const перевыпуск = await call('/api/party/tokens', {
  method: 'POST',
  token: мастер,
  body: { charId: 'charTwo' },
})
шаг(
  перевыпуск.status === 200 && перевыпуск.json.token !== теговыйТокен.json.token,
  'перевыпуск токена персонажа выдал новый',
)
шаг(файл().tokens.length === 1, 'прежний токен того же персонажа не копится рядом', файл().tokens.length)
шаг(
  файл().db.charTags?.charTwo?.text === 'Танк' && файл().db.charTags.charTwo.color === 'red',
  'перевыпуск токена сохраняет тег персонажа',
  JSON.stringify(файл().db.charTags),
)

const мёртвый = await call('/api/session', { method: 'POST', body: { token: игрок } })
шаг(мёртвый.status === 401, 'прежний токен персонажа перестал работать', мёртвый.json?.error)

const передОтзывом = файл().db.updatedAt
const отзыв = await call(`/api/party/tokens?id=${файл().tokens[0].id}`, {
  method: 'DELETE',
  token: мастер,
})
шаг(отзыв.status === 200 && файл().tokens.length === 0, 'отзыв убирает токен из списка', отзыв.status)
шаг(
  JSON.stringify(файл().db.charTags) === '{}' &&
    файл().db.updatedBy === 'Мастер' &&
    файл().db.updatedAt > передОтзывом,
  'отзыв токена убирает тег персонажа и сдвигает метку базы',
  JSON.stringify(файл().db.charTags),
)
const отозванный = await call('/api/session', {
  method: 'POST',
  body: { token: перевыпуск.json.token },
})
шаг(отозванный.status === 401, 'отозванный токен не входит', отозванный.status)

/* --------------------------------------------------- перевыпуск мастер-токена */

await call('/api/party/tokens', { method: 'POST', token: мастер, body: { charId: 'charOne' } })
шаг(файл().tokens.length === 1, 'токен персонажа выпущен заново перед сменой мастер-токена')
const тегПередРотацией = await мастерПравка((db) => {
  db.charTags = {
    charOne: { text: 'Хил', color: 'green' },
    charTwo: { text: 'Без токена', color: 'red' },
  }
})
шаг(
  тегПередРотацией.status === 200 &&
    JSON.stringify(файл().db.charTags) ===
      JSON.stringify({ charOne: { text: 'Хил', color: 'green' } }),
  'тег без активного токена отбрасывается при записи',
  JSON.stringify(файл().db.charTags),
)

const передРотацией = файл().db.updatedAt
const новаяРотация = await call('/api/party/rotate', { method: 'POST', token: мастер })
шаг(
  новаяРотация.status === 200 && новаяРотация.json.token !== мастер,
  'мастер-токен перевыпущен',
)
шаг(файл().tokens.length === 0, 'смена мастер-токена отозвала все токены персонажей', файл().tokens.length)
шаг(
  JSON.stringify(файл().db.charTags) === '{}' &&
    файл().db.updatedBy === 'Мастер' &&
    файл().db.updatedAt > передРотацией,
  'смена мастер-токена убирает все теги персонажей',
  JSON.stringify(файл().db.charTags),
)

const старыйМастер = await call('/api/session', { method: 'POST', body: { token: мастер } })
шаг(старыйМастер.status === 401, 'прежний мастер-токен перестал работать')

const мастер2 = новаяРотация.json.token
const новыйМастерВход = await call('/api/session', { method: 'POST', body: { token: мастер2 } })
шаг(новыйМастерВход.json?.role === 'master', 'новый мастер-токен входит как мастер')

/* -------------------------------------------------------------- границы входа */

for (const [что, токен] of [
  ['пустой токен', ''],
  ['мусор', 'не токен'],
  ['старый формат', 'p2p_abcdefgh_M_0123456789abcdef0123456789'],
  ['без секрета', 'p2p_abcdefgh_M_'],
  ['слишком короткий секрет', `p2p_${partyId}_M_abc`],
  ['слишком длинный секрет', `p2p_${partyId}_M_${'a'.repeat(60)}`],
]) {
  const попытка = await call('/api/session', { method: 'POST', body: { token: токен } })
  // Пустой токен — незаполненное поле (400), всё прочее — отказ (401).
  шаг(
    попытка.status === 401 || попытка.status === 400,
    `вход отбит: ${что}`,
    попытка.status,
  )
}

const безТокена = await call('/api/party/data')
шаг(безТокена.status === 401, 'чтение базы без токена отбито')

const кривойТокен = 'p2p_zzzzzzzzzz_M_aaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const неТакаяПати = await call('/api/party/data', { token: кривойТокен })
шаг(неТакаяПати.status === 401, 'токен неизвестной пати отбит', неТакаяПати.json?.error)

const безСекрета = await worker.fetch(
  new Request(BASE + '/api/party', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  }),
  { ...окружение, GITHUB_TOKEN: undefined },
)
шаг(
  безСекрета.status === 500,
  'без серверного токена сервер падает с понятной ошибкой',
  безСекрета.status,
)

/* --------------------------------------------------------------- CORS и пути */

const options = await worker.fetch(
  new Request(BASE + '/api/party', { method: 'OPTIONS', headers: { Origin: 'https://x.pages.dev' } }),
  { ...окружение, ALLOWED_ORIGIN: 'https://x.pages.dev' },
)
шаг(options.status === 204, 'OPTIONS отвечает без тела')
шаг(
  options.headers.get('Access-Control-Allow-Methods')?.includes('DELETE'),
  'CORS разрешает DELETE',
  options.headers.get('Access-Control-Allow-Methods'),
)

/*
 * PATCH в списке разрешённых методов.
 *
 * Забыть его можно незаметно: запрос с телом и нестандартным методом уходит
 * из браузера через предварительную проверку, и если метода в списке нет, она
 * не проходит. Ошибка при этом выглядит как обрыв связи («Failed to fetch»),
 * а не как отказ сервера, и в Node проверка её не увидит вовсе: там нет
 * предпроверки. Из Node такой запрос проходит с первого раза, из браузера —
 * никогда.
 */
const разрешённые = (options.headers.get('Access-Control-Allow-Methods') ?? '').split(',').map((м) => м.trim())
for (const метод of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
  шаг(разрешённые.includes(метод), `CORS разрешает ${метод}`, разрешённые.join(', '))
}

const чужойДомен = await worker.fetch(
  new Request(BASE + '/api/party/meta', { method: 'GET', headers: { Origin: 'https://evil.example' } }),
  { ...окружение, ALLOWED_ORIGIN: 'https://x.pages.dev' },
)
шаг(
  чужойДомен.headers.get('Access-Control-Allow-Origin') !== '*',
  'чужому домен Origin не выдаётся',
  чужойДомен.headers.get('Access-Control-Allow-Origin'),
)

const несуществующий = await call('/api/нетакого', { token: мастер2 })
шаг(несуществующий.status === 404, 'неизвестный адрес отвечает 404')

const неверныйМетод = await call('/api/session', { method: 'GET' })
шаг(неверныйМетод.status === 405, 'неверный метод отвечает 405', неверныйМетод.status)

/* ---------------------------------------------------------------- удаление */

const удаление = await call('/api/party', { method: 'DELETE', token: мастер2 })
шаг(
  удаление.status === 200 && !репозиторий.has(`data/parties/${partyId}.json`),
  'удаление пати убирает файл',
)
const послеУдаления = await call('/api/session', { method: 'POST', body: { token: мастер2 } })
шаг(послеУдаления.status === 401, 'после удаления пати токен не входит', послеУдаления.status)

/* ------------------------------------------------------------- лёгкая мета */

/*
 * Плашка актуальности спрашивает мету каждые семь секунд. Проверяем три
 * вещи, ради которых появился отдельный режим: в ответе нет токенов, повтор
 * не ходит в GitHub, а условный запрос после снимка не тратит лимит.
 */
const лёгкая = await call('/api/party', {
  method: 'POST',
  body: { name: 'Лёгкая мета' },
})
const лёгкийТокен = лёгкая.json.token
const лёгкийId = лёгкая.json.partyId

const метаЛёгкая = await call('/api/party/meta?light=1', { token: лёгкийТокен })
шаг(
  метаЛёгкая.status === 200 && метаЛёгкая.json?.tokens === undefined,
  'лёгкая мета не отдаёт список токенов даже мастеру',
  метаЛёгкая.json?.tokens,
)
шаг(
  typeof метаЛёгкая.json?.updatedAt === 'string',
  'лёгкая мета называет версию базы',
  метаЛёгкая.json?.updatedAt,
)

const доПовтора = запросы.length
const метаПовтор = await call('/api/party/meta?light=1', { token: лёгкийТокен })
шаг(
  метаПовтор.status === 200 && запросы.length === доПовтора,
  'повторная лёгкая мета отвечает из снимка, не трогая GitHub',
  запросы.slice(доПовтора).join(' | '),
)

const отпечаток = метаЛёгкая.headers.get('etag')
шаг(typeof отпечаток === 'string' && отпечаток.length > 0, 'лёгкая мета отдаёт ETag')
const метаБезИзменений = await call('/api/party/meta?light=1', {
  token: лёгкийТокен,
  headers: { 'If-None-Match': отпечаток },
})
шаг(
  метаБезИзменений.status === 304,
  'вкладка с тем же ETag получает 304 вместо копии меты',
  метаБезИзменений.status,
)

const базаЛёгкая = await call('/api/party/data', { token: лёгкийТокен })
const базаСПравкой = structuredClone(базаЛёгкая.json)
базаСПравкой.chars.push(НОВЫЙ('lightChar', 'Свет'))
const записьЛёгкая = await call('/api/party/data', {
  method: 'PUT',
  token: лёгкийТокен,
  body: { db: базаСПравкой, baseUpdatedAt: базаЛёгкая.json.updatedAt },
})
const метаПослеЗаписиЛёгкая = await call('/api/party/meta?light=1', { token: лёгкийТокен })
шаг(
  записьЛёгкая.status === 200 &&
    метаПослеЗаписиЛёгкая.json?.updatedAt === записьЛёгкая.json?.updatedAt,
  'после записи лёгкая мета сразу видит новую версию, не дожидаясь GitHub',
  `${метаПослеЗаписиЛёгкая.json?.updatedAt} / ${записьЛёгкая.json?.updatedAt}`,
)

/*
 * Снимок живёт семь секунд. Сдвигаем часы, чтобы он устарел, и проверяем,
 * что обновление идёт условным запросом: GitHub отвечает 304, и это не
 * расходует основной лимит.
 */
const настоящееВремя = Date.now
const доУсловного = запросы.length
Date.now = () => настоящееВремя() + 8_000
const метаУсловная = await call('/api/party/meta?light=1', { token: лёгкийТокен })
Date.now = настоящееВремя
шаг(
  метаУсловная.status === 200 && запросы.length - доУсловного === 1,
  'устаревший снимок обновляется одним запросом, а не пачкой',
  запросы.slice(доУсловного).join(' | '),
)
шаг(
  /\(условный\)/.test(запросы[запросы.length - 1] ?? ''),
  'обновление снимка идёт с If-None-Match, а не полным чтением',
  запросы[запросы.length - 1],
)

const заголовкиCors = await worker.fetch(
  new Request(BASE + '/api/party/meta', {
    method: 'OPTIONS',
    headers: { Origin: 'https://pickmebait.github.io' },
  }),
  окружение,
)
шаг(
  (заголовкиCors.headers.get('Access-Control-Allow-Headers') ?? '').includes('If-None-Match'),
  'CORS разрешает условный заголовок If-None-Match',
  заголовкиCors.headers.get('Access-Control-Allow-Headers'),
)
шаг(
  (заголовкиCors.headers.get('Access-Control-Expose-Headers') ?? '').includes('ETag'),
  'CORS отдаёт ETag вкладке',
  заголовкиCors.headers.get('Access-Control-Expose-Headers'),
)
шаг(
  репозиторий.has(`data/parties/${лёгкийId}.json`),
  'лёгкая пати осталась в репозитории',
)

/* ------------------------------------- лимит пришёл уже после успешной записи */

/*
 * Запись могла пройти, а следующее за ней чтение свежести — упереться в
 * лимит. Это не повод говорить «не сохранено»: данные уже в репозитории, а
 * повтор клиента создал бы ложный конфликт с собственной записью. Проверяем,
 * что сервер в этом случае отвечает успехом и не ждёт впустую.
 */
const поСлеЗаписи = await call('/api/party', {
  method: 'POST',
  body: { name: 'Лимит после записи' },
})
const токенПослеЗаписи = поСлеЗаписи.json.token
const поСлеЗаписиId = поСлеЗаписи.json.partyId
const данныеДо = await call('/api/party/data', { token: токенПослеЗаписи })
const данныеПосле = structuredClone(данныеДо.json)
данныеПосле.chars.push(НОВЫЙ('limitChar', 'После записи'))
лимитПослеЗаписи = true
const записьПриЛимите = await call('/api/party/data', {
  method: 'PUT',
  token: токенПослеЗаписи,
  body: { db: данныеПосле, baseUpdatedAt: данныеДо.json.updatedAt },
})
шаг(
  записьПриЛимите.status === 200,
  'лимит на чтении после записи не превращает сохранение в отказ',
  записьПриЛимите.json?.error ?? записьПриЛимите.status,
)
const файлПослеЗаписи = JSON.parse(
  Buffer.from(репозиторий.get(`data/parties/${поСлеЗаписиId}.json`).content, 'base64').toString(),
)
шаг(
  файлПослеЗаписи.db.chars.some((c) => c.id === 'limitChar'),
  'запись при этом действительно легла в репозиторий',
)
лимитПослеЗаписи = false
записьБыла = false

/* ------------------------------------------------------- лимит запросов GitHub */

/*
 * Лимит — не поломка сервера и не нехватка прав. Проверяем все три вещи,
 * которые важны клиенту: код 429, срок повтора и отсутствие ложного совета
 * про токен. Без этого приложение снова начало бы долбить GitHub каждые
 * полторы секунды и тратить остаток лимита.
 */
лимитGitHub = true
const ответЛимита = await call('/api/session', { method: 'POST', body: { token: мастер2 } })
шаг(ответЛимита.status === 429, 'лимит GitHub превращается в 429, а не в 500', ответЛимита.status)
шаг(
  typeof ответЛимита.json?.retryAfter === 'number' && ответЛимита.json.retryAfter >= 100,
  'сервер называет, через сколько повторять',
  ответЛимита.json?.retryAfter,
)
шаг(
  typeof ответЛимита.json?.resetAt === 'string' && !Number.isNaN(Date.parse(ответЛимита.json.resetAt)),
  'сервер называет время сброса лимита',
  ответЛимита.json?.resetAt,
)
шаг(
  /Лимит сбросится|Повторить можно/.test(ответЛимита.json?.error ?? ''),
  'в сообщении есть когда ждать',
  ответЛимита.json?.error,
)
шаг(
  !/Проверь токен сервера/.test(ответЛимита.json?.error ?? ''),
  'лимит не выдаётся за нехватку прав',
  ответЛимита.json?.error,
)

const сыройЛимит = await worker.fetch(
  new Request(BASE + '/api/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: мастер2 }),
  }),
  окружение,
)
шаг(
  сыройЛимит.headers.get('Retry-After') !== null,
  'клиент может узнать срок повтора и из заголовка',
  сыройЛимит.headers.get('Retry-After'),
)
лимитGitHub = false

console.log('')
console.log(`Запросов к GitHub: ${запросы.length}`)
console.log(провалено === 0 ? 'ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ' : `ПРОВАЛЕНО: ${провалено}`)
process.exit(провалено === 0 ? 0 : 1)