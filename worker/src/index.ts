/**
 * Сторона сервера Const Party Pilot.
 *
 * Базы пати лежат файлами в GitHub-репозитории. Один файл на пати:
 *
 *   data/parties/<partyId>.json
 *
 * Токен GitHub хранится в секрете Worker'а и в браузер не попадает никогда.
 * Токены пати — случайные строки; сервер читает из них id пати и сверяет
 * секретную часть с хешем, который лежит в файле. Поэтому искать пати
 * приходится по прямому пути, а не перебором, а сами токены в репозитории
 * не хранятся — только их SHA-256.
 *
 * Два вида доступа:
 *
 *   Мастер-токен — один на пати, выдаётся при создании и при перевыпуске.
 *   Полные права, правит кого угодно, может выпускать и отзывать токены.
 *
 *   Токен персонажа — выпускается мастером на конкретного персонажа.
 *   Смотрит всё, правит этого персонажа, заведённые им цели, рынок и общие
 *   рейды; остальное — только мастер. Проверка идёт на сервере, по всему
 *   документу целиком, а не по нажатой кнопке.
 */
import {
  PISKAMER_FEED_PATH,
  PISKAMER_RATE_LIMIT_MESSAGE,
  PISKAMER_REACT_PATH,
  PISKAMER_TOKEN_INVALID_MESSAGE,
  PISKAMER_VOTES_FILE,
  applyPiskamerVote,
  buildPiskamerFeed,
  emptyPiskamerVoteState,
  extractPublicVideos,
  hitPiskamerRateLimit,
  isPiskamerReaction,
  issuePiskamerVoterToken,
  markPiskamerLineup,
  normalizePiskamerVoteState,
  piskamerBattleId,
  piskamerErrorStatus,
  piskamerIpKey,
  piskamerPhase,
  piskamerVoteBlockedMessage,
  piskamerVoterKey,
  pickPiskamerLineup,
  verifyPiskamerVoterToken,
  type PiskamerVideo,
  type PiskamerVoteState,
} from '../../shared/piskamer'

export interface Env {
  /** Секрет: fine-grained токен с правом Contents: Read and write. */
  GITHUB_TOKEN?: string
  REPO_OWNER?: string
  REPO_NAME?: string
  REPO_BRANCH?: string
  /** Каталог с базами внутри репозитория. */
  DATA_DIR?: string
  /** С какого адреса разрешены запросы. Пусто = любой. */
  ALLOWED_ORIGIN?: string
  /** Секрет для подписи токенов зрителей Писькамера и хешей адресов. */
  PISKAMER_SECRET?: string
}

/** Выпущенный токен персонажа. Сам токен в файле не лежит — только хеш. */
interface IssuedToken {
  /** Идентификатор записи в списке: по нему её отзывают. */
  id: string
  /** SHA-256 секретной части. */
  hash: string
  /** id персонажа, которому этот токен позволяет править. */
  charId: string
  /** Имя на момент выпуска: персонажа могли переименовать. */
  charName: string
  createdAt: string
  /**
   * Когда этим токеном последний раз пользовались.
   *
   * Пишется при явном входе и при успешной записи базы, а не при каждом
   * чтении: иначе каждый запрос страницы переписывал бы файл пати.
   */
  lastUsedAt?: string
}

interface PartyFile {
  partyId: string
  name: string
  createdAt: string
  /** SHA-256 секрета мастер-токена. */
  masterHash: string
  tokens: IssuedToken[]
  db: unknown
}

/**
 * Файл пати, прочитанный из репозитория.
 *
 * Поле tokenHash в нём больше не пишется, но в базах, созданных до
 * разделения на мастер-токен и токены персонажей, осталось — и именно в нём
 * лежит хеш того самого мастер-токена.
 */
interface StoredPartyFile extends Omit<PartyFile, 'masterHash'> {
  masterHash?: string
  /** Прежнее поле. Читается при миграции и больше не используется. */
  tokenHash?: string
}

const DEFAULT_OWNER = 'pickmebait'
const DEFAULT_REPO = 'lu4-party-pilot'
const DEFAULT_BRANCH = 'main'
const DEFAULT_DIR = 'data/parties'

/** Сколько секретных байт в токене: 20 байт = 160 бит, перебора не будет. */
const SECRET_BYTES = 20
const ID_BYTES = 8

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const cors = corsHeaders(request, env)
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })

    try {
      const url = new URL(request.url)
      const путь = url.pathname

      if (путь === '/api/party') {
        if (request.method === 'POST') return await createParty(request, env, cors)
        if (request.method === 'DELETE') return await deleteParty(request, env, cors)
        return json({ error: 'Нужен POST или DELETE' }, 405, cors)
      }
      if (путь === '/api/session') {
        if (request.method === 'POST') return await openSession(request, env, cors)
        return json({ error: 'Нужен POST' }, 405, cors)
      }
      if (путь === '/api/stats') {
        if (request.method !== 'GET') return json({ error: 'Нужен GET' }, 405, cors)
        return await readStats(env, cors)
      }
      if (путь === PISKAMER_FEED_PATH) {
        if (request.method !== 'GET') return json({ error: 'Нужен GET' }, 405, cors)
        return await readPiskamerFeed(request, env, cors)
      }
      if (путь === PISKAMER_REACT_PATH) {
        if (request.method !== 'POST') return json({ error: 'Нужен POST' }, 405, cors)
        return await writePiskamerReaction(request, env, cors)
      }
      if (путь === '/api/party/data') {
        return request.method === 'PUT'
          ? await writeData(request, env, cors)
          : await readData(request, env, cors)
      }
      if (путь === '/api/party/base') {
        return request.method === 'GET'
          ? await readBase(request, env, cors)
          : json({ error: 'Нужен GET' }, 405, cors)
      }
      if (путь === '/api/party/meta') {
        return url.searchParams.get('light') === '1'
          ? await readMetaLight(request, env, cors)
          : await readMeta(request, env, cors)
      }
      if (путь === '/api/party/name') return await renameParty(request, env, cors)
      if (путь === '/api/party/rotate') return await rotateMaster(request, env, cors)
      if (путь === '/api/party/tokens') {
        if (request.method === 'POST') return await issueToken(request, env, cors)
        if (request.method === 'DELETE') return await revokeToken(request, env, cors)
        return json({ error: 'Нужен POST или DELETE' }, 405, cors)
      }

      return json({ error: 'Неизвестный адрес' }, 404, cors)
    } catch (e) {
      /*
       * Лимит запросов GitHub — это не поломка сервера, а известное состояние:
       * лимит общий на токен и восстанавливается сам. Отвечаем 429 и говорим,
       * когда можно повторить. Клиент по этому ответу отступает, а не долбит
       * сохранение каждые полторы секунды, тратя остаток лимита.
       */
      if (e instanceof GitHubRateLimitError) {
        return json(
          { error: e.message, retryAfter: e.retryAfterSec, resetAt: e.resetAt },
          429,
          { ...cors, 'Retry-After': String(e.retryAfterSec) },
        )
      }
      return json({ error: e instanceof Error ? e.message : 'Внутренняя ошибка' }, 500, cors)
    }
  },
}

/* ------------------------------------------------------------- репозиторий */

interface RepoFile {
  sha: string
  data: PartyFile | null
  /** Отпечаток файла у GitHub. По нему чтение отвечает 304 и не тратит лимит. */
  etag?: string
  /** GitHub подтвердил, что файл не менялся с прошлого чтения. */
  notModified?: boolean
}

/**
 * Снимок файла пати для частого опроса.
 *
 * Мету спрашивают каждые семь секунд, а файл в GitHub один и тот же. Без
 * снимка каждая вкладка тратила бы запрос к GitHub на каждую проверку. Снимок
 * живёт семь секунд, а после этого обновляется условным запросом: если файл не
 * менялся, GitHub отвечает 304, и такой ответ не расходует основной лимит.
 *
 * ЗащищёнДо — короткая пауза после записи. GitHub раздаёт ветку не мгновенно,
 * и чтение, начатое сразу после записи, может вернуть прежний файл. Пока
 * защита стоит, такой ответ не затирает только что записанный снимок.
 */
interface СнимокФайла {
  sha: string
  etag: string
  data: PartyFile
  /** Когда началось чтение, из которого получен снимок. */
  fetchedAt: number
  /** До какого времени не заменять снимок более старым ответом GitHub. */
  защищёнДо: number
}

/** Сколько живёт снимок меты. Ровно столько же, сколько пауза опроса. */
const СНИМОК_МС = 7_000

/** Сколько после записи доверяем своему снимку, даже если GitHub ещё отстаёт. */
const ЗАЩИТА_ПОСЛЕ_ЗАПИСИ_МС = 5_000

const снимки = new Map<string, СнимокФайла>()
const поколения = new Map<string, number>()

/** Ключ снимка: репозиторий, ветка и файл. Токен сюда не входит — он проверяется отдельно. */
function ключСнимка(env: Env, partyId: string): string {
  const r = repo(env)
  return `${r.owner}/${r.name}@${r.branch}:${filePath(env, partyId)}`
}

function облачныйКеш(): Cache | null {
  try {
    return typeof caches !== 'undefined' && caches.default ? caches.default : null
  } catch {
    return null
  }
}

function адресСнимка(ключ: string): string {
  return `https://pp-cache.invalid/${encodeURIComponent(ключ)}`
}

async function прочитатьОблачныйСнимок(ключ: string): Promise<СнимокФайла | null> {
  const кеш = облачныйКеш()
  if (!кеш) return null
  try {
    const res = await кеш.match(адресСнимка(ключ))
    if (!res) return null
    const снимок = (await res.json()) as СнимокФайла
    if (!снимок?.sha || !снимок.data) return null
    return снимок
  } catch {
    return null
  }
}

async function сохранитьОблачныйСнимок(ключ: string, снимок: СнимокФайла): Promise<void> {
  const кеш = облачныйКеш()
  if (!кеш) return
  try {
    await кеш.put(
      адресСнимка(ключ),
      new Response(JSON.stringify(снимок), {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          // Срок проверяем сами по fetchedAt: Cache API не умеет TTL меньше минуты.
          'Cache-Control': 'public, max-age=86400',
        },
      }),
    )
  } catch {
    // Кеш — ускорение, а не источник истины. Не сохранился — прочитаем заново.
  }
}

/**
 * Кладёт снимок в кеш, не перетирая более свежий.
 *
 * Чтение, начатое до записи, может закончиться после неё. Его fetchedAt
 * меньше, поэтому запись, уже обновившая снимок, останется на месте.
 *
 * Облачный кеш записываем и ждём. Раньше запись уходила в фон, и её обещание
 * доживало до конца запроса, который его создал. Cloudflare такие обещания не
 * разрешает: в журнале появлялось «promise was created by a request that has
 * since ended». Пусть лучше ответ меты подождёт несколько миллисекунд.
 */
async function положитьСнимок(ключ: string, снимок: СнимокФайла): Promise<void> {
  const прежний = снимки.get(ключ)
  if (прежний && прежний.fetchedAt > снимок.fetchedAt) return
  снимки.set(ключ, снимок)
  await сохранитьОблачныйСнимок(ключ, снимок)
}

/**
 * После записи снимок обновляется сразу и защищается от отставания GitHub.
 *
 * Поколение сдвигается, чтобы чтение, начатое до записи, не положило поверх
 * свой прежний ответ.
 */
async function запомнитьЗапись(
  env: Env,
  partyId: string,
  data: PartyFile,
  sha: string,
  etag?: string,
): Promise<void> {
  const ключ = ключСнимка(env, partyId)
  поколения.set(ключ, (поколения.get(ключ) ?? 0) + 1)
  await положитьСнимок(ключ, {
    sha,
    etag: etag || `"${sha}"`,
    data,
    fetchedAt: Date.now(),
    защищёнДо: Date.now() + ЗАЩИТА_ПОСЛЕ_ЗАПИСИ_МС,
  })
}

/** Удалённую пати незачем держать в кеше: следующий запрос должен увидеть 404. */
async function забытьСнимок(env: Env, partyId: string): Promise<void> {
  const ключ = ключСнимка(env, partyId)
  поколения.set(ключ, (поколения.get(ключ) ?? 0) + 1)
  снимки.delete(ключ)
  const кеш = облачныйКеш()
  if (кеш) await кеш.delete(адресСнимка(ключ)).catch(() => undefined)
}

function repo(env: Env) {
  return {
    owner: (env.REPO_OWNER || DEFAULT_OWNER).trim(),
    name: (env.REPO_NAME || DEFAULT_REPO).trim(),
    branch: (env.REPO_BRANCH || DEFAULT_BRANCH).trim(),
  }
}

function dir(env: Env): string {
  return (env.DATA_DIR || DEFAULT_DIR).trim().replace(/^\/+|\/+$/g, '')
}

function apiBase(env: Env): string {
  const r = repo(env)
  return `https://api.github.com/repos/${r.owner}/${r.name}/contents`
}

function filePath(env: Env, partyId: string): string {
  return `${dir(env)}/${partyId}.json`
}

/** Сколько живёт публичный счётчик пати: новая пати появится на лендинге в пределах минуты. */
const СЧЁТЧИК_КЕШ_МС = 60_000

let счётчикКеш: { ключ: string; пати: number; когда: number } | null = null

/**
 * Публичный счётчик пати для лендинга: сколько файлов data/parties/*.json
 * лежит в репозитории. Отдаём только число, без имён и содержимого баз.
 *
 * Считать приходится по файлам, а не по зашитой цифре: базы пати появляются
 * и удаляются без пересборки сайта. Ответ кешируется на минуту, чтобы
 * посетители лендинга не тратили лимит запросов к GitHub.
 */
async function readStats(env: Env, cors: Cors): Promise<Response> {
  const r = repo(env)
  const folder = dir(env)
  const ключ = `${r.owner}/${r.name}@${r.branch}:${folder}`
  const сейчас = Date.now()
  const headers = { ...cors, 'Cache-Control': 'public, max-age=60' }

  if (счётчикКеш && счётчикКеш.ключ === ключ && сейчас - счётчикКеш.когда < СЧЁТЧИК_КЕШ_МС) {
    return json({ parties: счётчикКеш.пати }, 200, headers)
  }

  const url = `${apiBase(env)}/${folder}?ref=${encodeURIComponent(r.branch)}`
  const res = await githubFetch(env, url, {}, 8_000)

  if (res.status === 404) {
    счётчикКеш = { ключ, пати: 0, когда: сейчас }
    return json({ parties: 0 }, 200, headers)
  }
  if (!res.ok) throw new Error(await describe(res))

  const entries = (await res.json()) as unknown
  const parties = Array.isArray(entries)
    ? entries.filter((entry) => {
        if (!entry || typeof entry !== 'object') return false
        const row = entry as { name?: unknown; type?: unknown }
        return (
          row.type === 'file' &&
          typeof row.name === 'string' &&
          row.name.endsWith('.json') &&
          row.name !== 'demo-local.json'
        )
      }).length
    : 0

  счётчикКеш = { ключ, пати: parties, когда: сейчас }
  return json({ parties }, 200, headers)
}

/* ------------------------------------------------------------- писькамер */

/**
 * Публичный «Писькамер»: доска почёта и батл публичных роликов.
 *
 * Наружу уходят только ролики с отметкой `public: true`; имена, состав и
 * остальная медиатека пати остаются внутри. Голоса лежат отдельным файлом
 * в репозитории, а не в файлах пати: иначе каждый клик зрителя переписывал
 * бы базу пати и будил синхронизацию у её участников.
 *
 * Список публичных роликов кешируется на полминуты: без кеша каждая
 * загрузка страницы перебирала бы все файлы пати и ела лимит GitHub.
 * Голоса читаются свежими, а после своей записи снимок голосов
 * придерживается несколько секунд, чтобы отставание ветки GitHub не
 * вернуло зрителю счётчики до его клика.
 */
const ПИСЬКАМЕР_КЕШ_МС = 30_000
const ПИСЬКАМЕР_ГОЛОСА_КЕШ_МС = 5_000

let piskamerVideosCache: { key: string; videos: PiskamerVideo[]; until: number } | null = null
const piskamerVotesCache = new Map<string, { state: PiskamerVoteState; until: number }>()
/** Окна частоты голосования с одного адреса: живут в памяти изолята. */
const piskamerRate = new Map<string, number[]>()

/**
 * Секрет для токенов зрителей и хешей адресов. Отдельный PISKAMER_SECRET
 * надёжнее; если его не задали, берём GITHUB_TOKEN, который всё равно есть
 * у Worker'а. Смена секрета просто выдаёт зрителям новые токены.
 */
function piskamerSecret(env: Env): string {
  return env.PISKAMER_SECRET?.trim() || env.GITHUB_TOKEN?.trim() || 'lu4-piskamer-local-secret'
}

function piskamerClientIp(request: Request): string {
  const cf = request.headers.get('CF-Connecting-IP')?.trim()
  if (cf) return cf
  const forwarded = request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim()
  return forwarded || 'unknown'
}

/** Запрос пришёл с чужого Origin, хотя ALLOWED_ORIGIN задан. */
function originDenied(request: Request, env: Env): boolean {
  const allowed = env.ALLOWED_ORIGIN?.trim()
  if (!allowed) return false
  const origin = request.headers.get('Origin')?.trim()
  return Boolean(origin) && origin !== allowed
}

function piskamerRepoKey(env: Env): string {
  const r = repo(env)
  return `${r.owner}/${r.name}@${r.branch}`
}

async function listPartyIds(env: Env): Promise<string[]> {
  const r = repo(env)
  const folder = dir(env)
  const res = await githubFetch(
    env,
    `${apiBase(env)}/${folder}?ref=${encodeURIComponent(r.branch)}`,
    {},
    8_000,
  )
  if (res.status === 404) return []
  if (!res.ok) throw new Error(await describe(res))
  const entries = (await res.json()) as unknown
  if (!Array.isArray(entries)) return []
  const ids: string[] = []
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue
    const row = entry as { name?: unknown; type?: unknown }
    if (row.type !== 'file' || typeof row.name !== 'string') continue
    if (!row.name.endsWith('.json') || row.name === 'demo-local.json') continue
    const id = row.name.slice(0, -5)
    if (/^[A-Za-z0-9_-]+$/.test(id)) ids.push(id)
  }
  return ids
}

async function readPublicVideos(env: Env): Promise<PiskamerVideo[]> {
  const r = repo(env)
  const key = `${piskamerRepoKey(env)}:${dir(env)}`
  const cached = piskamerVideosCache
  if (cached && cached.key === key && cached.until > Date.now()) return cached.videos

  try {
    const ids = await listPartyIds(env)
    const parts = await Promise.all(
      ids.map(async (id): Promise<PiskamerVideo[]> => {
        const res = await githubFetch(
          env,
          `${apiBase(env)}/${filePath(env, id)}?ref=${encodeURIComponent(r.branch)}`,
          {},
          8_000,
        )
        if (res.status === 404) return []
        if (!res.ok) throw new Error(await describe(res))
        const body = (await res.json()) as { content?: string }
        if (!body.content) return []
        try {
          const raw = JSON.parse(decodeBase64(body.content)) as StoredPartyFile
          const party = normalizeParty(raw, id)
          return extractPublicVideos(id, party.name, party.db)
        } catch {
          // Один битый файл пати не должен прятать ролики остальных.
          return []
        }
      }),
    )
    const videos = parts.flat()
    piskamerVideosCache = { key, videos, until: Date.now() + ПИСЬКАМЕР_КЕШ_МС }
    return videos
  } catch (error) {
    // GitHub временно недоступен — лучше показать чуть устаревшую ленту, чем пустоту.
    if (cached && cached.key === key) return cached.videos
    throw error
  }
}

interface RepoTextFile {
  sha: string
  text: string
}

async function readRepoText(env: Env, path: string): Promise<RepoTextFile | null> {
  const r = repo(env)
  const res = await githubFetch(
    env,
    `${apiBase(env)}/${path}?ref=${encodeURIComponent(r.branch)}`,
    {},
    8_000,
  )
  if (res.status === 404) return null
  if (!res.ok) throw new Error(await describe(res))
  const body = (await res.json()) as { sha?: string; content?: string }
  return {
    sha: body.sha ?? '',
    text: body.content ? decodeBase64(body.content) : '',
  }
}

async function writeRepoText(
  env: Env,
  path: string,
  text: string,
  sha: string,
  message: string,
): Promise<{ ok: true; sha: string } | { ok: false; error: string; conflict?: boolean }> {
  const r = repo(env)
  const body: Record<string, unknown> = {
    message,
    content: encodeBase64(text),
    branch: r.branch,
  }
  if (sha) body.sha = sha
  const res = await githubFetch(env, `${apiBase(env)}/${path}`, {
    method: 'PUT',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
  if (res.status === 409 || res.status === 422) {
    return { ok: false, error: 'Голоса изменились прямо сейчас. Повтори.', conflict: true }
  }
  if (!res.ok) return { ok: false, error: await describe(res) }
  const ответ = (await res.json()) as { content?: { sha?: string } }
  return { ok: true, sha: ответ.content?.sha ?? '' }
}

async function readPiskamerVotesFromRepo(
  env: Env,
): Promise<{ sha: string; state: PiskamerVoteState }> {
  const file = await readRepoText(env, PISKAMER_VOTES_FILE)
  if (!file) return { sha: '', state: emptyPiskamerVoteState() }
  try {
    return { sha: file.sha, state: normalizePiskamerVoteState(JSON.parse(file.text)) }
  } catch {
    // Битый файл голосов лечится следующей же записью: начнём с чистого счёта.
    return { sha: file.sha, state: emptyPiskamerVoteState() }
  }
}

async function readPiskamerVotesForFeed(env: Env): Promise<PiskamerVoteState> {
  const key = piskamerRepoKey(env)
  const cached = piskamerVotesCache.get(key)
  if (cached && cached.until > Date.now()) return cached.state
  const fresh = await readPiskamerVotesFromRepo(env)
  piskamerVotesCache.set(key, { state: fresh.state, until: Date.now() + ПИСЬКАМЕР_ГОЛОСА_КЕШ_МС })
  return fresh.state
}

/**
 * Отмечает ролики, попавшие в состав текущего игрового дня, и сохраняет это
 * в файл голосов. Пока клуб закрыт (04:00–15:00), состав ещё не выходит и
 * ничего не отмечается. Если запись не удалась из-за конфликта, пробуем ещё
 * раз; при прочих ошибках отдаём ленту по тому, что успели прочитать.
 */
async function ensurePiskamerParticipation(
  env: Env,
  videos: PiskamerVideo[],
  now: Date,
): Promise<PiskamerVoteState> {
  const battleId = piskamerBattleId(now)
  const phase = piskamerPhase(now)
  if (phase === 'closed') return readPiskamerVotesForFeed(env)

  const cacheKey = piskamerRepoKey(env)
  const cached = piskamerVotesCache.get(cacheKey)
  if (cached && cached.until > Date.now()) {
    const lineup = pickPiskamerLineup(videos, battleId, {
      participated: cached.state.participated,
      now,
    })
    const need = lineup?.videos ?? []
    if (need.every((video) => cached.state.participated[video.id] === battleId)) {
      return cached.state
    }
  }

  let lastState: PiskamerVoteState | null = null
  for (let attempt = 0; attempt < 3; attempt++) {
    const file = await readPiskamerVotesFromRepo(env)
    const lineup = pickPiskamerLineup(videos, battleId, {
      participated: file.state.participated,
      now,
    })
    const changed = markPiskamerLineup(file.state, battleId, lineup?.videos ?? [])
    if (!changed) {
      piskamerVotesCache.set(cacheKey, {
        state: file.state,
        until: Date.now() + ПИСЬКАМЕР_ГОЛОСА_КЕШ_МС,
      })
      return file.state
    }
    const saved = await writeRepoText(
      env,
      PISKAMER_VOTES_FILE,
      `${JSON.stringify(file.state, null, 2)}\n`,
      file.sha,
      'Писькамер: состав батла',
    )
    if (saved.ok) {
      piskamerVotesCache.set(cacheKey, {
        state: file.state,
        until: Date.now() + ПИСЬКАМЕР_ГОЛОСА_КЕШ_МС,
      })
      return file.state
    }
    lastState = file.state
    if (!saved.conflict) return file.state
  }
  return lastState ?? readPiskamerVotesForFeed(env)
}

async function readPiskamerFeed(request: Request, env: Env, cors: Cors): Promise<Response> {
  const url = new URL(request.url)
  const now = new Date()
  const secret = piskamerSecret(env)
  const presented = (url.searchParams.get('token') ?? '').trim()
  const verified = await verifyPiskamerVoterToken(presented, secret, now)
  // Валидный токен подтверждаем как есть, иначе выдаём новый: id зрителя
  // придумывает сервер, а не браузер.
  const token = verified
    ? { token: presented, id: verified.id }
    : await issuePiskamerVoterToken(secret, now)
  const voterKey = await piskamerVoterKey(token.id)
  const videos = await readPublicVideos(env)
  const state = await ensurePiskamerParticipation(env, videos, now)
  const feed = buildPiskamerFeed({
    videos,
    state,
    now,
    voterKey,
    voterToken: token.token,
  })
  return json(feed, 200, { ...cors, 'Cache-Control': 'no-store' })
}

async function writePiskamerReaction(request: Request, env: Env, cors: Cors): Promise<Response> {
  if (originDenied(request, env)) {
    return json({ error: 'Запросы с чужого адреса запрещены' }, 403, cors)
  }
  const body = await readJson(request)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return json({ error: 'Нужен JSON с реакцией' }, 400, cors)
  }
  const raw = body as Record<string, unknown>
  const battleId = typeof raw.battleId === 'string' ? raw.battleId.trim() : ''
  const videoId = typeof raw.videoId === 'string' ? raw.videoId.trim() : ''
  const tokenRaw = typeof raw.voterToken === 'string' ? raw.voterToken.trim() : ''
  const reaction = raw.reaction

  if (!battleId || battleId.length > 40) return json({ error: 'Не указан батл' }, 400, cors)
  if (!videoId || videoId.length > 160) return json({ error: 'Не указан ролик' }, 400, cors)
  if (!isPiskamerReaction(reaction)) return json({ error: 'Неизвестная реакция' }, 400, cors)
  if (!tokenRaw) return json({ error: PISKAMER_TOKEN_INVALID_MESSAGE }, 401, cors)

  const now = new Date()
  // Голосование идёт только с 18:00 до 23:00 по Москве.
  const phase = piskamerPhase(now)
  if (phase !== 'battle') {
    return json({ error: piskamerVoteBlockedMessage(phase) || 'Голосование закрыто' }, 409, cors)
  }
  if (battleId !== piskamerBattleId(now)) {
    return json({ error: 'Батл уже сменился. Обнови страницу.' }, 409, cors)
  }

  const secret = piskamerSecret(env)
  const verified = await verifyPiskamerVoterToken(tokenRaw, secret, now)
  if (!verified) return json({ error: PISKAMER_TOKEN_INVALID_MESSAGE }, 401, cors)
  const voterKey = await piskamerVoterKey(verified.id)

  const ipKey = await piskamerIpKey(secret, battleId, piskamerClientIp(request))
  if (!hitPiskamerRateLimit(piskamerRate, ipKey, now.getTime())) {
    return json({ error: PISKAMER_RATE_LIMIT_MESSAGE }, 429, cors)
  }

  const videos = await readPublicVideos(env)
  const cacheKey = piskamerRepoKey(env)

  for (let attempt = 0; attempt < 3; attempt++) {
    const file = await readPiskamerVotesFromRepo(env)
    const lineup = pickPiskamerLineup(videos, battleId, {
      participated: file.state.participated,
      now,
    })
    if (!lineup?.videos.some((video) => video.id === videoId)) {
      return json({ error: 'Этот ролик не участвует в текущем батле' }, 400, cors)
    }
    markPiskamerLineup(file.state, battleId, lineup.videos)
    let result
    try {
      result = applyPiskamerVote(
        file.state,
        { battleId, videoId, reaction, voterKey },
        { ipKey },
      )
    } catch (error) {
      return json(
        { error: error instanceof Error ? error.message : 'Голос не принят' },
        piskamerErrorStatus(error),
        cors,
      )
    }
    const saved = await writeRepoText(
      env,
      PISKAMER_VOTES_FILE,
      `${JSON.stringify(file.state, null, 2)}\n`,
      file.sha,
      'Писькамер: реакция зрителя',
    )
    if (saved.ok) {
      piskamerVotesCache.set(cacheKey, {
        state: file.state,
        until: Date.now() + ПИСЬКАМЕР_ГОЛОСА_КЕШ_МС,
      })
      const feed = buildPiskamerFeed({
        videos,
        state: file.state,
        now,
        voterKey,
        voterToken: tokenRaw,
      })
      return json(
        { voted: result.voted, reaction, videoId, feed },
        200,
        { ...cors, 'Cache-Control': 'no-store' },
      )
    }
    if (!saved.conflict) return json({ error: saved.error }, 500, cors)
  }

  return json(
    { error: 'Голоса не сохранились: файл слишком часто меняется. Попробуй ещё раз.' },
    409,
    cors,
  )
}

/** Пауза перед повторной попыткой. */
function пауза(мс: number): Promise<void> {
  return new Promise((окончить) => setTimeout(окончить, мс))
}

/** Сколько ждём раздачи записанного, не дольше. */
const ЖДАТЬ_СВЕЖЕСТИ_МС = 4000

/**
 * Первая и последняя пауза между чтениями при ожидании свежести.
 *
 * Раньше здесь стояло 250 мс на каждое чтение: за четыре секунды ожидания
 * уходило до шестнадцати запросов к GitHub. Лимит общий на токен, и такая
 * проверка съедала его быстрее, чем сами записи. Первое чтение по-прежнему
 * раннее — обычная свежесть наступает за доли секунды, — а дальше пауза
 * растёт: если GitHub ещё не раздал новое, спешить всё равно некуда.
 */
const ПАУЗА_СВЕЖЕСТИ_МС = 250
const ПАУЗА_СВЕЖЕСТИ_ПРЕДЕЛ_МС = 1000

/**
 * Чем прерывать запрос к GitHub, если он завис.
 *
 * Восемь оказалось мало: GitHub изредка думает дольше и ронял запись с
 * «не ответил вовремя» на живом сервере. Пятнадцать — с запасом, и всё же
 * предел: без него один зависший запрос держал ответ открытым минутами.
 */
const ТАЙМАУТ_GITHUB_МС = 15_000

/**
 * Читает файл пати из репозитория. Отсутствие файла — это не ошибка.
 *
 * Содержимое приходит как base64 вместе с sha блоба. Именно sha и служит
 * признаком свежести: если чтение отдало прежнее содержимое, sha будет от
 * прежней записи.
 */
async function readFile(
  env: Env,
  partyId: string,
  таймаут = ТАЙМАУТ_GITHUB_МС,
  etag?: string,
): Promise<RepoFile | { error: string }> {
  const r = repo(env)
  const url = `${apiBase(env)}/${filePath(env, partyId)}?ref=${encodeURIComponent(r.branch)}`
  const headers: Record<string, string> = {}
  /*
   * Условное чтение — главное, что экономит лимит.
   *
   * GitHub отвечает 304, если файл не менялся, и такой ответ не входит в
   * часовой лимит. Поэтому опрос раз в семь секунд стоит одного условного
   * запроса, а не полного чтения файла пати.
   */
  if (etag) headers['If-None-Match'] = etag
  const res = await githubFetch(env, url, { headers }, таймаут)

  if (res.status === 304) return { sha: '', data: null, etag, notModified: true }
  if (res.status === 404) return { sha: '', data: null }
  if (!res.ok) return { error: await describe(res) }

  const json = (await res.json()) as { sha?: string; content?: string }
  if (!json.sha || !json.content) return { sha: '', data: null }

  try {
    const raw = JSON.parse(decodeBase64(json.content)) as StoredPartyFile
    const etagОтвет = res.headers.get('etag') || `"${json.sha}"`
    return { sha: json.sha, data: normalizeParty(raw, partyId), etag: etagОтвет }
  } catch {
    return { error: 'Файл пати в репозитории повреждён: не читается JSON' }
  }
}

/**
 * Читает файл через семисекундный снимок.
 *
 * Так ходит только лёгкая мета. Вход, запись и полное чтение базы обязаны
 * видеть файл свежим: иначе после собственной записи сервер откажет по старому
 * отпечатку.
 */
async function readFileCached(env: Env, partyId: string): Promise<RepoFile | { error: string }> {
  const ключ = ключСнимка(env, partyId)
  let снимок = снимки.get(ключ)

  if (!снимок) {
    const изОблака = await прочитатьОблачныйСнимок(ключ)
    if (изОблака) {
      снимок = изОблака
      снимки.set(ключ, изОблака)
    }
  }

  if (снимок && Date.now() - снимок.fetchedAt < СНИМОК_МС) {
    return { sha: снимок.sha, data: снимок.data, etag: снимок.etag }
  }

  /*
   * Общую загрузку между запросами не держим.
   *
   * Раньше здесь лежала карта обещаний: пока снимок устарел, все вкладки
   * ждали одну загрузку. Но обещание, созданное в одном запросе, нельзя
   * разрешать в другом — Cloudflare обрывает такие ожидания ошибкой
   * «promise was created by a request that has since ended». Вкладок у пати
   * немного, а обновление идёт условным запросом, поэтому каждая проверка
   * спокойно читает сама.
   */
  return обновитьСнимок(env, partyId, ключ, снимок)
}

async function обновитьСнимок(
  env: Env,
  partyId: string,
  ключ: string,
  прежний: СнимокФайла | undefined,
): Promise<RepoFile | { error: string }> {
  const начало = Date.now()
  const поколение = поколения.get(ключ) ?? 0

  const чтение = await readFile(env, partyId, ТАЙМАУТ_GITHUB_МС, прежний?.etag)
  if ('error' in чтение) return чтение

  if (чтение.notModified) {
    if (!прежний) return { error: 'GitHub ответил 304, а сохранённого снимка нет' }
    const обновлённый: СнимокФайла = { ...прежний, fetchedAt: начало }
    await положитьСнимок(ключ, обновлённый)
    return { sha: прежний.sha, data: прежний.data, etag: прежний.etag }
  }

  if (!чтение.data) {
    /*
     * Файла больше нет. Мало выбросить снимок из памяти изолята: в облачном
     * кеше он тоже мог остаться, и соседний изолят отдал бы удалённую пати
     * ещё раз. Забываем снимок целиком.
     */
    await забытьСнимок(env, partyId)
    return чтение
  }

  /*
   * Пока запрос летел, пати могли записать. Тогда ответ GitHub заведомо
   * старее нашего снимка, и класть его обратно нельзя.
   */
  const текущий = снимки.get(ключ)
  if (поколения.get(ключ) !== поколение) {
    if (текущий) return { sha: текущий.sha, data: текущий.data, etag: текущий.etag }
    return чтение
  }
  if (текущий && текущий.защищёнДо > Date.now() && текущий.sha !== чтение.sha) {
    return { sha: текущий.sha, data: текущий.data, etag: текущий.etag }
  }

  const etag = чтение.etag || `"${чтение.sha}"`
  await положитьСнимок(ключ, {
    sha: чтение.sha,
    etag,
    data: чтение.data,
    fetchedAt: начало,
    защищёнДо: 0,
  })
  return { sha: чтение.sha, data: чтение.data, etag }
}

/**
 * Ждёт, пока репозиторий начнёт отдавать только что записанное содержимое.
 *
 * GitHub раздаёт ветку не мгновенно: сразу после записи чтение возвращает
 * прежний файл. На этом ломалось всё, что связано с выпуском токена, — на
 * выданный токен тут же отвечали «недействителен», и следующая же правка
 * упиралась в «в базе есть более свежая версия».
 *
 * Ждать дольше нескольких секунд нельзя: запись уже ушла на GitHub и не
 * сорвётся, а вот ответ клиенту, который висит, обрывает связь и заставляет
 * повторять — и повтор получает конфликт про собственную правку. Поэтому у
 * ожидания есть предел, а у каждого чтения — свой короткий таймаут.
 */
async function дождатьсяСвежести(env: Env, partyId: string, sha: string): Promise<void> {
  if (!sha) return
  const конец = Date.now() + ЖДАТЬ_СВЕЖЕСТИ_МС
  let паузаМс = ПАУЗА_СВЕЖЕСТИ_МС
  while (Date.now() < конец) {
    /*
     * Запись уже прошла, и если чтение упёрлось в лимит, ждать нечего:
     * данные в репозитории, а каждое следующее чтение только расходует
     * остаток лимита. Пусть клиент узнает о лимите из следующего запроса,
     * который и так случится не раньше сброса.
     */
    let чтение: RepoFile | { error: string }
    try {
      чтение = await readFile(env, partyId, 2000)
    } catch (e) {
      if (e instanceof GitHubRateLimitError) return
      throw e
    }
    if (!('error' in чтение) && чтение.sha === sha) {
      /*
       * GitHub уже раздаёт новую версию — защита больше не нужна. Заодно
       * кладём свежий файл в снимок: следующая проверка меты ответит сразу,
       * не дожидаясь, пока истечёт семисекундный срок.
       */
      if (чтение.data) {
        await положитьСнимок(ключСнимка(env, partyId), {
          sha: чтение.sha,
          etag: чтение.etag || `"${чтение.sha}"`,
          data: чтение.data,
          fetchedAt: Date.now(),
          защищёнДо: 0,
        })
      }
      return
    }
    await пауза(паузаМс)
    паузаМс = Math.min(паузаМс * 2, ПАУЗА_СВЕЖЕСТИ_ПРЕДЕЛ_МС)
  }
}

/** Ждёт, пока файл действительно исчез. Тот же лаг, что и после записи. */
async function дождатьсяИсчезновения(env: Env, partyId: string): Promise<void> {
  const конец = Date.now() + ЖДАТЬ_СВЕЖЕСТИ_МС
  let паузаМс = ПАУЗА_СВЕЖЕСТИ_МС
  while (Date.now() < конец) {
    let чтение: RepoFile | { error: string }
    try {
      чтение = await readFile(env, partyId, 2000)
    } catch (e) {
      if (e instanceof GitHubRateLimitError) return
      throw e
    }
    if (!('error' in чтение) && чтение.data === null) return
    await пауза(паузаМс)
    паузаМс = Math.min(паузаМс * 2, ПАУЗА_СВЕЖЕСТИ_ПРЕДЕЛ_МС)
  }
}

/**
 * Приводит файл к нынешнему виду.
 *
 * Базы, созданные до появления токенов персонажей, лежат со старым полем
 * tokenHash — это как раз хеш мастер-токена, он и становится мастерским.
 * Миграция проходит при каждом чтении и однажды записывается вместе с
 * ближайшей правкой базы.
 */
function normalizeParty(raw: StoredPartyFile, partyId: string): PartyFile {
  const masterHash = typeof raw.masterHash === 'string' && raw.masterHash
    ? raw.masterHash
    : typeof raw.tokenHash === 'string' ? raw.tokenHash : ''
  return {
    partyId,
    name: typeof raw.name === 'string' ? raw.name : 'Моя пати',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    masterHash,
    tokens: Array.isArray(raw.tokens) ? raw.tokens.filter(isIssuedToken) : [],
    db: raw.db ?? emptyDb(new Date().toISOString()),
  }
}

function isIssuedToken(t: unknown): t is IssuedToken {
  if (!t || typeof t !== 'object') return false
  const v = t as Record<string, unknown>
  return (
    typeof v.id === 'string' &&
    typeof v.hash === 'string' &&
    typeof v.charId === 'string' &&
    typeof v.createdAt === 'string' &&
    (v.lastUsedAt === undefined || typeof v.lastUsedAt === 'string')
  )
}

/** Пишет файл пати. Без sha GitHub отклонит — это защита от гонки. */
async function writeFile(
  env: Env,
  partyId: string,
  party: PartyFile,
  sha: string,
  message: string,
  waitFresh = true,
): Promise<{ ok: true; sha: string } | { error: string; conflict?: boolean }> {
  const r = repo(env)
  const body: Record<string, unknown> = {
    message,
    content: encodeBase64(`${JSON.stringify(party, null, 2)}\n`),
    branch: r.branch,
  }
  if (sha) body.sha = sha

  const res = await githubFetch(env, `${apiBase(env)}/${filePath(env, partyId)}`, {
    method: 'PUT',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })

  if (res.status === 409 || res.status === 422) {
    return { error: 'Файл в репозитории изменился прямо сейчас. Повтори сохранение.', conflict: true }
  }
  if (!res.ok) return { error: await describe(res) }

  const json = (await res.json()) as { content?: { sha?: string } }
  const shaОтвет = json.content?.sha ?? ''

  /*
   * Снимок обновляем сразу после успешной записи, не дожидаясь, пока GitHub
   * раздаст ветку. Иначе следующая же проверка меты в этой или соседней
   * вкладке прочитала бы прежний файл и откатила бы базу на экране.
   */
  if (shaОтвет) await запомнитьЗапись(env, partyId, party, shaОтвет)

  /*
   * Пока репозиторий не начал отдавать новое содержимое, читать базу рано:
   * всё, что спрашивают сразу после записи — право по только что выпущенному
   * токену, версия для проверки конфликта, — получит прежнее и откажет по
   * ошибке. Поэтому запись не считается законченной, пока чтение не
   * совпадёт с записанным.
   *
   * Отметке о входе ждать незачем: она не влияет на доступ, и задерживать
   * вход ради того, чтобы список токенов обновился секундой раньше, нельзя.
   */
  if (waitFresh) await дождатьсяСвежести(env, partyId, shaОтвет)

  return { ok: true, sha: shaОтвет }
}

/**
 * Сколько помним найденную основу и её отсутствие.
 *
 * Основа нужна только при конфликте, а он бывает редко. Кеш не даёт
 * повторять один и тот же поход в историю GitHub, если человек несколько раз
 * подряд нажимает сохранение или перезагружает вкладку.
 */
const ОСНОВА_КЕШ_МС = 10 * 60_000
const ОСНОВА_НЕТ_КЕШ_МС = 60_000
const ПРЕДЕЛ_КЕША_ОСНОВ = 40
const основаНайдена = new Map<string, { db: unknown; до: number }>()
const основаНеНайдена = new Map<string, number>()

/**
 * Ищет в истории репозитория версию, от которой начаты правки.
 *
 * Клиент присылает метку `updatedAt` своей основы. В сообщение каждого
 * коммита попадает та же метка с точностью до минуты, поэтому сначала
 * отбираем коммиты этой минуты, а потом сверяем точное время в самом файле.
 * Так мы не перебираем всю историю и не тратим лишние запросы.
 *
 * Возвращаем только точное совпадение: подставить чужую версию за основу
 * значит приписать документу не те изменения и молча потерять чужие.
 */
async function найтиОснову(
  env: Env,
  partyId: string,
  updatedAt: string,
): Promise<unknown | null> {
  if (!updatedAt) return null
  const время = new Date(updatedAt).getTime()
  if (Number.isNaN(время)) return null
  const ключ = `${partyId}@${updatedAt}`
  const найдено = основаНайдена.get(ключ)
  if (найдено && найдено.до > Date.now()) return найдено.db
  const неНайдено = основаНеНайдена.get(ключ)
  if (неНайдено && неНайдено > Date.now()) return null

  const r = repo(env)
  const минута = updatedAt.slice(0, 16).replace('T', ' ')
  /*
   * Ищем не с начала истории, а вокруг метки основы: её коммит записан в тот
   * же момент, поэтому окно в полминуты в обе стороны содержит нужную версию
   * и отсекает всю остальную историю — даже у пати с тысячами сохранений.
   * Запас нужен на расхождение часов Worker'а и GitHub.
   */
  const окно =
    `&since=${encodeURIComponent(new Date(время - 30_000).toISOString())}` +
    `&until=${encodeURIComponent(new Date(время + 30_000).toISOString())}`
  const адрес =
    `https://api.github.com/repos/${r.owner}/${r.name}/commits` +
    `?path=${encodeURIComponent(filePath(env, partyId))}` +
    `&sha=${encodeURIComponent(r.branch)}&per_page=100${окно}`

  const res = await githubFetch(env, адрес, {}, 4_000)
  if (!res.ok) return null

  const список = (await res.json()) as Array<{
    sha?: string
    commit?: { message?: string }
  }>
  if (!Array.isArray(список)) return null

  /*
   * В одну минуту может прийтись несколько записей: человек сохраняет
   * подряд. Поэтому кандидатов проверяем по очереди, а не берём первого.
   * Окно поиска узкое, так что десятка хватает даже на частые сохранения.
   */
  const кандидаты = список
    .filter(
      (к) =>
        typeof к.sha === 'string' &&
        typeof к.commit?.message === 'string' &&
        к.commit.message.includes(минута),
    )
    .slice(0, 10)

  for (const кандидат of кандидаты) {
    const файл = await readFileAt(env, partyId, кандидат.sha as string)
    if (!файл || typeof файл.db !== 'object' || файл.db === null) continue
    const метка = (файл.db as { updatedAt?: unknown }).updatedAt
    if (метка !== updatedAt) continue

    if (основаНайдена.size >= ПРЕДЕЛ_КЕША_ОСНОВ) основаНайдена.clear()
    основаНайдена.set(ключ, { db: файл.db, до: Date.now() + ОСНОВА_КЕШ_МС })
    основаНеНайдена.delete(ключ)
    return файл.db
  }

  if (основаНеНайдена.size >= ПРЕДЕЛ_КЕША_ОСНОВ) основаНеНайдена.clear()
  основаНеНайдена.set(ключ, Date.now() + ОСНОВА_НЕТ_КЕШ_МС)
  return null
}

/** Читает файл пати на конкретном коммите — для поиска основы. */
async function readFileAt(
  env: Env,
  partyId: string,
  ref: string,
): Promise<PartyFile | null> {
  const url = `${apiBase(env)}/${filePath(env, partyId)}?ref=${encodeURIComponent(ref)}`
  const res = await githubFetch(env, url, {}, 4_000)
  if (!res.ok) return null

  const json = (await res.json()) as { content?: string }
  if (!json.content) return null
  try {
    const raw = JSON.parse(decodeBase64(json.content)) as StoredPartyFile
    return normalizeParty(raw, partyId)
  } catch {
    return null
  }
}

/**
 * Отдаёт клиенту версию, от которой начаты его правки.
 *
 * Нужна старым копиям без локальной основы: после обновления она появится у
 * всех, но у кого-то в браузере уже лежит несохранённая правка. Без этой
 * версии конфликт приходится решать выбором «моя или серверная», хотя правки
 * могли не пересекаться.
 */
async function readBase(request: Request, env: Env, cors: Cors): Promise<Response> {
  const access = await authorize(env, request)
  if (!access.ok) return json({ error: access.error }, access.status, cors)

  const url = new URL(request.url)
  const updatedAt = (url.searchParams.get('updatedAt') ?? '').trim()
  if (!updatedAt) return json({ error: 'Не указана версия основы' }, 400, cors)

  const base = await найтиОснову(env, access.partyId, updatedAt)
  if (!base) {
    return json(
      { error: 'В истории пати нет версии, от которой начаты эти правки' },
      404,
      cors,
    )
  }
  return json({ base }, 200, cors)
}

/** Удаляет файл пати. Файла нет — считаем, что уже удалён. */
async function deleteFile(
  env: Env,
  partyId: string,
  sha: string,
  message: string,
): Promise<{ ok: true } | { error: string }> {
  const r = repo(env)
  const res = await githubFetch(env, `${apiBase(env)}/${filePath(env, partyId)}`, {
    method: 'DELETE',
    body: JSON.stringify({ message, sha, branch: r.branch }),
    headers: { 'Content-Type': 'application/json' },
  })
  if (res.status === 404) {
    // Файла нет: удалять уже нечего, но и ждать нечего — он и так отсутствует.
    await забытьСнимок(env, partyId)
    return { ok: true }
  }
  if (!res.ok) return { error: await describe(res) }
  await забытьСнимок(env, partyId)
  await дождатьсяИсчезновения(env, partyId)
  return { ok: true }
}

/**
 * GitHub отказал по лимиту, а не по правам.
 *
 * Оба случая приходят с кодом 403, и по коду их не различить. Различают
 * заголовки: x-ratelimit-remaining: 0 — кончился часовой лимит, retry-after —
 * GitHub просит подождать (вторичный лимит). Текст ответа говорит о том же,
 * но на него одного полагаться нельзя: GitHub меняет формулировки.
 *
 * Отдельный класс нужен верхнему обработчику: по нему он отвечает 429 и
 * называет время, когда можно повторить. Клиент по этому ответу отступает,
 * вместо того чтобы повторять сохранение каждые полторы секунды.
 */
class GitHubRateLimitError extends Error {
  readonly retryAfterSec: number
  readonly resetAt: string | null

  constructor(retryAfterSec: number, resetAt: string | null, detail: string) {
    super(сообщениеОЛимите(retryAfterSec, resetAt, detail))
    this.name = 'GitHubRateLimitError'
    this.retryAfterSec = retryAfterSec
    this.resetAt = resetAt
  }
}

/**
 * Узнаёт лимит по ответу GitHub. Возвращает null, если это обычный отказ.
 *
 * detail передаётся, когда тело уже прочитано (describe). В githubFetch тело
 * не трогаем: там достаточно заголовков, а тело ещё пригодится вызывающему.
 */
function лимитGitHub(res: Response, detail = ''): GitHubRateLimitError | null {
  if (res.status !== 403 && res.status !== 429) return null

  const осталось = res.headers.get('x-ratelimit-remaining')
  const retryAfter = res.headers.get('retry-after')
  const reset = res.headers.get('x-ratelimit-reset')
  const поЗаголовкам = осталось === '0' || retryAfter !== null
  const поТексту = /rate limit|abuse detection/i.test(detail)
  if (!поЗаголовкам && !поТексту) return null

  const сейчас = Date.now()
  const сбросМс = reset ? Number(reset) * 1000 : NaN
  const естьСброс = Number.isFinite(сбросМс) && сбросМс > сейчас
  const поReset = естьСброс ? Math.ceil((сбросМс - сейчас) / 1000) : 0
  const поЗаголовку = retryAfter ? Math.max(0, Math.ceil(Number(retryAfter))) : 0

  return new GitHubRateLimitError(
    поReset || поЗаголовку || 60,
    естьСброс ? new Date(сбросМс).toISOString() : null,
    detail,
  )
}

function сообщениеОЛимите(секунд: number, resetAt: string | null, detail: string): string {
  const когда = resetAt
    ? `Лимит сбросится в ${utcЧчМм(resetAt)}, через ${длительность(секунд)}.`
    : `Повторить можно через ${длительность(секунд)}.`
  const ответGitHub = detail ? ` Ответ GitHub: ${detail.slice(0, 240)}` : ''
  return (
    'GitHub отказывает: сработал лимит запросов. ' +
    `${когда} Это ограничение GitHub, а не права токена — после сброса сохранение пройдёт само.` +
    ответGitHub
  )
}

function utcЧчМм(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'неизвестно когда'
  const ч = String(d.getUTCHours()).padStart(2, '0')
  const м = String(d.getUTCMinutes()).padStart(2, '0')
  return `${ч}:${м} UTC`
}

function длительность(секунд: number): string {
  const с = Math.max(1, Math.ceil(секунд))
  if (с < 90) return `${с} с`
  const мин = Math.ceil(с / 60)
  if (мин < 90) return `${мин} мин`
  const ч = Math.floor(мин / 60)
  const остаток = мин % 60
  return остаток ? `${ч} ч ${остаток} мин` : `${ч} ч`
}

async function githubFetch(
  env: Env,
  url: string,
  init: RequestInit = {},
  таймаут = ТАЙМАУТ_GITHUB_МС,
): Promise<Response> {
  if (!env.GITHUB_TOKEN?.trim()) throw new Error('На сервере не задан GITHUB_TOKEN')

  /*
   * Запрос к GitHub прерывается по своему времени.
   *
   * Без этого один зависший запрос держал запись открытой: замер показал
   * семьдесят секунд и оборванную связь вместо ответа. Связь рвётся у клиента,
   * он повторяет запрос и получает «в базе более свежая версия» про правку,
   * которую только что успешно сохранил.
   */
  const отмена = new AbortController()
  const будильник = setTimeout(() => отмена.abort(), таймаут)

  const headers: Record<string, string> = {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    Accept: 'application/vnd.github+json',
    /*
     * Версия API зашита, а не берётся из заголовка по дате: GitHub отзывает
     * неподдерживаемые версии, и на 2022-11-02 перестал отвечать весь
     * сервер — ошибка приходила при любой записи в пати.
     *
     * Поддерживаются сейчас две: эта и 2026-03-10. Поддержка прежней
     * закончится, и напишем сюда новую, когда отключат и её.
     */
    'X-GitHub-Api-Version': '2022-11-28',
    /*
     * Просим GitHub не отдавать кэшированное содержимое: файл базы меняется
     * на каждой правке, и кэш по ветке здесь означает чтение не того, что
     * только что записали.
     */
    'Cache-Control': 'no-cache',
    'User-Agent': 'lu4-party-pilot',
    ...((init.headers as Record<string, string>) ?? {}),
  }

  try {
    const res = await fetch(url, { ...init, headers, signal: отмена.signal })
    /*
     * Лимит виден уже по заголовкам. Бросаем здесь, не читая тело: иначе
     * пришлось бы клонировать ответ, а вызывающему он уже не нужен — это
     * отказ, а не данные.
     */
    const лимит = лимитGitHub(res)
    if (лимит) throw лимит
    return res
  } catch (e) {
    // Обрыв по таймауту — это тоже сетевая ошибка, и о ней честнее сказать
    // прямо: «не дождались ответа», а не «GitHub ответил 500».
    if (отмена.signal.aborted) throw new Error('GitHub не ответил вовремя')
    throw e
  } finally {
    clearTimeout(будильник)
  }
}

async function describe(res: Response): Promise<string> {
  const text = await res.text().catch(() => '')
  let detail = ''
  try {
    const json = JSON.parse(text)
    detail = json?.message ?? ''
  } catch {
    detail = text.slice(0, 200)
  }

  /*
   * Лимит бывает виден только в тексте: заголовки не всегда доходят, а
   * вторичный лимит GitHub умеет отдавать 403 без x-ratelimit-remaining.
   * Проверяем до подсказки о правах, иначе человеку советуют чинить токен,
   * который в порядке, и он ищет причину не там.
   */
  const лимит = лимитGitHub(res, detail)
  if (лимит) throw лимит

  const hint =
    res.status === 401 || res.status === 403
      ? ' Проверь токен сервера: у него должно быть право Contents: Read and write на этот репозиторий.'
      : res.status === 404
        ? ' Проверь, что репозиторий существует и имя указано верно.'
        : ''
  return `GitHub ответил ${res.status}${detail ? `: ${detail}` : ''}${hint}`
}

/* ------------------------------------------------------------------ токены */

function randToken(nbytes: number): string {
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(nbytes))
  let bits = 0
  let value = 0
  let out = ''
  for (const b of bytes) {
    value = (value << 8) | b
    bits += 8
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += alphabet[(value << (5 - bits)) & 31]
  return out
}

function newPartyId(): string {
  return randToken(ID_BYTES).slice(0, 10)
}

type ParsedToken =
  | { partyId: string; kind: 'M' }
  | { partyId: string; kind: 'C'; charId: string }

/**
 * Мастер-токен: p2p_<id>_M_<секрет>
 * Токен персонажа: p2p_<id>_C_<idПерсонажа>_<секрет>
 *
 * Вид токена виден прямо в строке, поэтому приложение может показать, чем
 * именно вход, ещё до похода на сервер. Секретная часть всегда последняя и
 * всегда одинаковой длины — разбирать токен можно по фиксированным позициям,
 * а не гадая, где кончилось поле.
 */
function makeToken(partyId: string, kind: 'M' | 'C', charId = ''): string {
  const хвост = kind === 'C' ? `C_${charId}` : 'M'
  return `p2p_${partyId}_${хвост}_${randToken(SECRET_BYTES)}`
}

/**
 * Разбор токена.
 *
 * Кроме двух нынешних форм принимается прежняя — p2p_<id>_<секрет>. Так был
 * единственный токен на пати, и он у людей уже в телефонах и в переписке.
 * Форма прежняя мастерская: хеш секрета лежит в том же поле, что и раньше,
 * поэтому такой токен продолжает работать и после перехода.
 *
 * Сначала проверяются новые формы, потом прежняя: секрет нового токена
 * всегда длиннее, чем в прежнем формате, и формы не пересекаются.
 *
 * Идентификатор персонажа допускается от двух символов. Настоящие id длиннее
 * (время создания плюс случайная часть), но ограничение снизу нужно ровно
 * настолько, чтобы отсечь мусор, и не больше: токен, выпущенный на честный
 * короткий id, обязан работать.
 */
function parseToken(token: string): (ParsedToken & { secret: string }) | null {
  const s = token.trim()

  const m = s.match(/^p2p_([a-z0-9]{4,24})_M_([a-z0-9]{20,40})$/i)
  if (m) return { partyId: m[1], kind: 'M', secret: m[2] }

  const c = s.match(/^p2p_([a-z0-9]{4,24})_C_([a-z0-9]{2,32})_([a-z0-9]{20,40})$/i)
  if (c) return { partyId: c[1], kind: 'C', charId: c[2], secret: c[3] }

  const старый = s.match(/^p2p_([a-z0-9]{4,24})_([a-z0-9]{20,32})$/i)
  if (старый) return { partyId: старый[1], kind: 'M', secret: старый[2] }

  return null
}

function tokenSecret(token: string): string {
  const parts = token.split('_')
  return parts[parts.length - 1]
}

async function hashHex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Отмечает токен как использованный.
 *
 * Время ставится и при явном входе, и при успешной записи базы: мастеру важно
 * видеть, что персонаж не просто открыл приложение, а действительно работал.
 * Возвращается копия файла, чтобы отметка ушла одним PUT вместе с базой.
 */
function отметитьТокен(file: PartyFile, tokenId: string, when: string): PartyFile {
  return {
    ...file,
    tokens: file.tokens.map((t) => (t.id === tokenId ? { ...t, lastUsedAt: when } : t)),
  }
}

/**
 * Убирает токены персонажей, которых больше нет в базе.
 *
 * Токен персонажа существует только ради своего героя. После удаления героя
 * он переставал работать по смыслу, но запись оставалась в файле: мастер
 * видел в списке токен несуществующего персонажа, а сам токен продолжал
 * проходить проверку и мог читать базу пати. Чистим при записи базы, при
 * показе списка и при входе — это заодно убирает хвосты от удалений,
 * сделанных до появления этой проверки.
 */
function безТокеновУдалённых(file: PartyFile): PartyFile {
  const chars = (file.db as { chars?: unknown } | null | undefined)?.chars
  if (!Array.isArray(chars)) return file

  const живые = new Set(
    chars
      .map((c) => (c as { id?: unknown } | null)?.id)
      .filter((id): id is string => typeof id === 'string'),
  )
  const tokens = file.tokens.filter((t) => живые.has(t.charId))
  if (tokens.length === file.tokens.length) return file
  return { ...file, tokens }
}

function этословарь(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const ТЕГ_МАКС = 10
const ТЕГ_ЦВЕТА = ['gold', 'red', 'blue', 'green', 'purple', 'gray'] as const

/**
 * Приводит карту тегов к тому же виду, что и клиент.
 *
 * Мастер-токен — единственный, кто вправе менять теги, но запись всё равно
 * приходит из сети: пустой текст и чужой цвет не должны попадать в файл, а
 * тег персонажа без активного токена или без самого персонажа смысла не
 * имеет. Нормализация здесь тем важнее, что сравнение «неизменяемое» идёт по
 * сырому документу: без неё изменённый пробел выглядел бы как правка мастера.
 */
function нормализоватьТеги(
  raw: Record<string, unknown>,
  живые: Set<string> | null,
  сТокенами: ReadonlySet<string> | null,
): Record<string, { text: string; color: (typeof ТЕГ_ЦВЕТА)[number] }> {
  const итог: Record<string, { text: string; color: (typeof ТЕГ_ЦВЕТА)[number] }> = {}
  for (const [id, value] of Object.entries(raw)) {
    if (!id || id.length > 120) continue
    if (живые && !живые.has(id)) continue
    if (сТокенами && !сТокенами.has(id)) continue
    if (!этословарь(value)) continue
    const text =
      typeof value.text === 'string'
        ? [...value.text.replace(/\s+/g, ' ').trim()].slice(0, ТЕГ_МАКС).join('').trim()
        : ''
    if (!text) continue
    const color = ТЕГ_ЦВЕТА.includes(value.color as (typeof ТЕГ_ЦВЕТА)[number])
      ? (value.color as (typeof ТЕГ_ЦВЕТА)[number])
      : ТЕГ_ЦВЕТА[0]
    итог[id] = { text, color }
  }
  return итог
}

/**
 * Убирает теги персонажей из базы без переписывания остального.
 *
 * ids = null означает «убрать все теги» — так перевыпуск мастер-токена
 * отзывает сразу все токены персонажей. Иначе снимаются только перечисленные.
 * Если менять нечего, база возвращается тем же объектом, чтобы не двигать
 * версию на пустом месте.
 */
function безТеговПерсонажей(
  rawDb: unknown,
  ids: Set<string> | null,
): { db: unknown; changed: boolean } {
  if (!этословарь(rawDb)) return { db: rawDb, changed: false }
  const теги = rawDb.charTags
  if (!этословарь(теги) || Object.keys(теги).length === 0) {
    return { db: rawDb, changed: false }
  }
  const charTags: Record<string, unknown> = {}
  let changed = false
  for (const [id, tag] of Object.entries(теги)) {
    if (ids === null || ids.has(id)) {
      changed = true
      continue
    }
    charTags[id] = tag
  }
  if (!changed) return { db: rawDb, changed: false }

  const было = typeof rawDb.updatedAt === 'string' ? rawDb.updatedAt : ''
  const now = new Date().toISOString()
  return {
    db: {
      ...rawDb,
      charTags,
      updatedAt: now > было ? now : bumpMs(было || now),
      updatedBy: 'Мастер',
    },
    changed: true,
  }
}

/**
 * Закрепляет чистку токенов удалённых персонажей в репозитории.
 *
 * Если писать не удалось (например, файл только что изменил кто-то другой),
 * возвращаем исходный файл: показывать список, которого нет на сервере,
 * значит обещать несуществующее. Следующий запрос повторит чистку.
 */
async function отозватьТокеныУдалённых(
  env: Env,
  partyId: string,
  file: PartyFile,
  sha: string,
): Promise<{ file: PartyFile; sha: string }> {
  const очищенный = безТокеновУдалённых(file)
  if (очищенный === file) return { file, sha }

  try {
    const saved = await writeFile(
      env,
      partyId,
      очищенный,
      sha,
      `${file.name}: отозваны токены удалённых персонажей`,
    )
    return 'error' in saved ? { file, sha } : { file: очищенный, sha: saved.sha }
  } catch {
    /*
     * Чистка не должна мешать чтению базы и входу: если GitHub ответил
     * ошибкой, отдаём данные как есть. Следующий запрос повторит попытку,
     * а пока в списке токенов просто останется лишняя запись.
     */
    return { file, sha }
  }
}

/** Проверка доступа по файлу пати. Возвращает, чем именно вход. */
type Access =
  | {
      ok: true
      partyId: string
      file: PartyFile
      sha: string
      /** Отпечаток файла: по нему лёгкая мета отвечает 304. */
      etag: string
      master: true
      charId: null
      tokenId: null
    }
  | {
      ok: true
      partyId: string
      file: PartyFile
      sha: string
      etag: string
      master: false
      charId: string
      tokenId: string
    }
  | { ok: false; error: string; status: number }

/** Чем читать файл при проверке доступа: свежим или из снимка. */
type ЧтениеФайла = (env: Env, partyId: string) => Promise<RepoFile | { error: string }>

async function authorize(
  env: Env,
  request: Request,
  читать: ЧтениеФайла = readFile,
): Promise<Access> {
  const denied = (error: string, status = 401): Access => ({ ok: false, error, status })

  const header = request.headers.get('Authorization') ?? ''
  const token = header.replace(/^Bearer\s+/i, '').trim()
  if (!token) return denied('Нет токена')

  const parsed = parseToken(token)
  if (!parsed) return denied('Токен недействителен')

  const file = await читать(env, parsed.partyId)
  if ('error' in file) return denied(file.error, 502)
  if (!file.data) return denied('Токен не подходит. Проверь, что скопировал целиком.')

  const hash = await hashHex(parsed.secret)
  const etag = file.etag || (file.sha ? `"${file.sha}"` : '')

  if (parsed.kind === 'M') {
    if (hash !== file.data.masterHash) return denied('Токен недействителен')
    return {
      ok: true,
      partyId: parsed.partyId,
      file: file.data,
      sha: file.sha,
      etag,
      master: true,
      charId: null,
      tokenId: null,
    }
  }

  const выпущен = file.data.tokens.find((t) => t.hash === hash)
  if (!выпущен) return denied('Токен недействителен: его отозвали или мастер выпустил новый.')
  if (выпущен.charId !== parsed.charId) return denied('Токен недействителен')
  /*
   * Запись токена могла остаться от удалённого персонажа — например, если
   * почистить файл в тот момент не удалось. Отказываем по самой базе, а не
   * только по списку токенов: доступ не должен зависеть от удачной записи.
   */
  if (!естьПерсонаж(file.data.db, parsed.charId)) {
    return denied('Токен недействителен: персонажа больше нет в пати.')
  }

  return {
    ok: true,
    partyId: parsed.partyId,
    file: file.data,
    sha: file.sha,
    etag,
    master: false,
    charId: parsed.charId,
    tokenId: выпущен.id,
  }
}

/** Только мастер. Остальным 403 — молча давать доступ к выдаче токенов нельзя. */
function требуетсяМастер(access: Access): access is Extract<Access, { ok: true }> {
  if (!access.ok) return false
  return access.master
}

/* -------------------------------------------------------------- обработчики */

/** Создаёт пати: новый файл в репозитории и мастер-токен, показываемый один раз. */
async function createParty(request: Request, env: Env, cors: Cors): Promise<Response> {
  const body = await readJson(request)
  const name = cleanName(body?.name)

  // Пробуем несколько раз: partyId короткий, collision возможен.
  for (let attempt = 0; attempt < 4; attempt++) {
    const partyId = newPartyId()
    const existing = await readFile(env, partyId)
    if ('error' in existing) return json({ error: existing.error }, 502, cors)
    if (existing.data) continue

    const token = makeToken(partyId, 'M')
    const now = new Date().toISOString()

    const party: PartyFile = {
      partyId,
      name,
      createdAt: now,
      masterHash: await hashHex(tokenSecret(token)),
      tokens: [],
      db: emptyDb(now),
    }

    const saved = await writeFile(env, partyId, party, '', `${name}: создана пати (${partyId})`)
    if ('error' in saved) {
      if (saved.conflict) continue
      return json({ error: saved.error }, 502, cors)
    }

    return json({ token, partyId, name, role: 'master' }, 200, cors)
  }

  return json({ error: 'Не удалось выбрать свободное имя пати, попробуй ещё раз' }, 503, cors)
}

/**
 * Удаляет пати целиком.
 *
 * Отдельная голая кнопка: файл пати удаляется из репозитория безвозвратно, и
 * вместе с ним уходят все персонажи, казна и расписание. Подтверждение с
 * тридцатисекундной паузой — на стороне интерфейса.
 */
async function deleteParty(request: Request, env: Env, cors: Cors): Promise<Response> {
  const access = await authorize(env, request)
  if (!access.ok) return json({ error: access.error }, access.status, cors)
  if (!требуетсяМастер(access)) {
    return json({ error: 'Удалить пати может только тот, у кого мастер-токен.' }, 403, cors)
  }

  const done = await deleteFile(
    env,
    access.partyId,
    access.sha,
    `${access.file.name}: пати удалена`,
  )
  if ('error' in done) return json({ error: done.error }, 502, cors)
  return json({ ok: true, partyId: access.partyId }, 200, cors)
}

/**
 * Переименование пати.
 *
 * Отдельная запись в файл, а не поле в базе: имя пати живёт в шапке файла и
 * показывается всем, кто вошёл, — от состава до токена персонажа. Правка
 * базы переписывала бы всю базу ради одной строки и заставила бы каждого
 * участника подтягивать копию из-за переименования.
 *
 * Имя пати в файле — не украшение: по нему пишется commit пати и ищется пати
 * в списке правок. Переименование правит и то, и другое, потому что запись
 * берёт новое имя.
 */
async function renameParty(request: Request, env: Env, cors: Cors): Promise<Response> {
  const access = await authorize(env, request)
  if (!access.ok) return json({ error: access.error }, access.status, cors)
  if (!требуетсяМастер(access)) {
    return json({ error: 'Переименовать пати может только тот, у кого мастер-токен.' }, 403, cors)
  }

  const body = await readJson(request)
  const имя = проверкаИмениПати(body?.name)
  if (!имя.ok) return json({ error: имя.error }, 400, cors)

  // Заодно отсекаем переименование в то же самое: лишняя запись в
  // репозитории ничего не меняет, а в истории правок выглядит как дело.
  if (имя.value === access.file.name) {
    return json({ ok: true, name: access.file.name }, 200, cors)
  }

  /*
   * Конфликт здесь почти никогда не о названии.
   *
   * Проверка идёт по отпечатку файла, а он сдвигается от любой чужой записи:
   * стоит кому-то из пати в это же время сохранить правку персонажа, и
   * отпечаток уже не тот. Переименование трогает одну строку в шапке и ничего в
   * базе, поэтому повтор ничего не теряет — а человек, назвавший пати в разгар
   * чужой работы, получил бы отказ и решил бы, что правка запрещена.
   *
   * Две попытки, а не цикл: третья означала бы, что пишет вся пати сразу, и
   * тогда верное место для отказа — уже человек.
   */
  let свежий = access
  for (let попытка = 0; попытка < 2; попытка++) {
    const party: PartyFile = { ...свежий.file, name: имя.value }
    const saved = await writeFile(
      env,
      свежий.partyId,
      party,
      свежий.sha,
      `${свежий.file.name} → ${имя.value}: переименована пати`,
    )
    if (!('error' in saved)) return json({ ok: true, name: имя.value }, 200, cors)
    if (!saved.conflict) return json({ error: saved.error }, 502, cors)

    const заново = await authorize(env, request)
    if (!заново.ok) return json({ error: заново.error }, заново.status, cors)
    if (!требуетсяМастер(заново)) {
      return json({ error: 'Права мастер-токена отозваны, пока переименовывали пати.' }, 403, cors)
    }
    // Пока шёл повтор, пати уже переименовали в это же имя — дело сделано.
    if (заново.file.name === имя.value) {
      return json({ ok: true, name: имя.value }, 200, cors)
    }
    свежий = заново
  }

  return json({ error: 'Файл пати меняют слишком часто, попробуй ещё раз', conflict: true }, 409, cors)
}

async function openSession(request: Request, env: Env, cors: Cors): Promise<Response> {
  const body = await readJson(request)
  const token = String(body?.token ?? '').trim()
  if (!token) return json({ error: 'Токен не указан' }, 400, cors)

  const parsed = parseToken(token)
  if (!parsed) return json({ error: 'Токен не подходит. Проверь, что скопировал целиком.' }, 401, cors)

  const file = await readFile(env, parsed.partyId)
  if ('error' in file) return json({ error: file.error }, 502, cors)
  if (!file.data) return json({ error: 'Токен не подходит. Проверь, что скопировал целиком.' }, 401, cors)

  /*
   * Токен персонажа, которого уже нет в базе, перестаёт работать до
   * проверки пароля. Заодно убираем все такие хвосты: иначе токен удалённого
   * героя мог бы читать пати, пока мастер не откроет список токенов.
   */
  const очищенный = await отозватьТокеныУдалённых(env, parsed.partyId, file.data, file.sha)
  const данные = очищенный.file
  const sha = очищенный.sha

  const hash = await hashHex(parsed.secret)

  if (parsed.kind === 'M') {
    if (hash !== данные.masterHash) {
      return json({ error: 'Токен не подходит. Проверь, что скопировал целиком.' }, 401, cors)
    }
    return json(
      {
        partyId: данные.partyId,
        name: данные.name,
        role: 'master',
        chars: countChars(данные.db),
      },
      200,
      cors,
    )
  }

  const выпущен = данные.tokens.find((t) => t.hash === hash)
  if (!выпущен || выпущен.charId !== parsed.charId) {
    return json(
      { error: 'Токен не подходит: его отозвали или мастер выпустил новый.' },
      401,
      cors,
    )
  }

  /*
   * Если почистить файл не удалось, запись токена ещё здесь. Героя при этом
   * уже нет, и входить от его имени нельзя.
   */
  if (!естьПерсонаж(данные.db, parsed.charId)) {
    return json({ error: 'Токен не подходит: персонажа больше нет в пати.' }, 401, cors)
  }

  /*
   * Отметка о входе.
   *
   * Только при явном входе по токену: проверка сохранённой сессии при каждом
   * открытии страницы идёт без неё, иначе файл пати переписывался бы на
   * каждую перезагрузку. Ошибку записи глотаем: вход важнее отметки, а
   * список токенов просто покажет прежнее время.
   */
  if (body?.touch === true) {
    const сейчас = new Date().toISOString()
    try {
      await writeFile(
        env,
        parsed.partyId,
        отметитьТокен(данные, выпущен.id, сейчас),
        sha,
        `${данные.name}: вход по токену «${выпущен.charName}»`,
        false,
      )
    } catch {
      // Отметка не должна мешать входу.
    }
  }

  return json(
    {
      partyId: данные.partyId,
      name: данные.name,
      role: 'char',
      charId: parsed.charId,
      charName: charName(данные.db, parsed.charId),
      chars: countChars(данные.db),
    },
    200,
    cors,
  )
}

async function readData(request: Request, env: Env, cors: Cors): Promise<Response> {
  const access = await authorize(env, request)
  if (!access.ok) return json({ error: access.error }, access.status, cors)
  const file = await отозватьТокеныУдалённых(env, access.partyId, access.file, access.sha)
  return json(file.file.db ?? emptyDb(new Date().toISOString()), 200, cors)
}

async function readMeta(request: Request, env: Env, cors: Cors): Promise<Response> {
  const access = await authorize(env, request)
  if (!access.ok) return json({ error: access.error }, access.status, cors)

  const очищенный = await отозватьТокеныУдалённых(env, access.partyId, access.file, access.sha)
  const file = очищенный.file
  const db = file.db as { updatedAt?: string; updatedBy?: string }
  const тело: Record<string, unknown> = {
    name: file.name,
    partyId: file.partyId,
    createdAt: file.createdAt,
    role: access.master ? 'master' : 'char',
    ownCharId: access.charId,
    updatedAt: db?.updatedAt ?? null,
    updatedBy: db?.updatedBy ?? null,
    chars: countChars(file.db),
  }

  // Список выпущенных токенов видит только мастер: он их и выдаёт.
  if (access.master) {
    тело.tokens = file.tokens.map((t) => ({
      id: t.id,
      charId: t.charId,
      charName: charName(file.db, t.charId) ?? t.charName,
      createdAt: t.createdAt,
      lastUsedAt: t.lastUsedAt ?? null,
    }))
  }

  return json(тело, 200, cors)
}

/**
 * Лёгкая мета для опроса каждые семь секунд.
 *
 * Отличается от полной тремя вещами:
 *
 *   — не отдаёт список токенов даже мастеру: он нужен только экрану доступа,
 *     а не плашке актуальности;
 *   — читает файл из семисекундного снимка и условным запросом к GitHub,
 *     поэтому 304 не тратит лимит;
 *   — отвечает ETag и умеет 304. Вкладка, у которой ничего не изменилось,
 *     получает пустой ответ вместо копии меты.
 *
 * Чистку токенов удалённых персонажей здесь не делаем: она может писать
 * файл, а фоновая проверка не должна превращаться в запись.
 */
async function readMetaLight(request: Request, env: Env, cors: Cors): Promise<Response> {
  const access = await authorize(env, request, readFileCached)
  if (!access.ok) return json({ error: access.error }, access.status, cors)

  const file = access.file
  const db = file.db as { updatedAt?: string; updatedBy?: string }
  const etag = access.etag

  if (etag && request.headers.get('If-None-Match') === etag) {
    return new Response(null, {
      status: 304,
      headers: {
        ...cors,
        ETag: etag,
        'Access-Control-Expose-Headers': 'ETag',
      },
    })
  }

  const тело = {
    name: file.name,
    partyId: file.partyId,
    createdAt: file.createdAt,
    role: access.master ? 'master' : 'char',
    ownCharId: access.charId,
    updatedAt: db?.updatedAt ?? null,
    updatedBy: db?.updatedBy ?? null,
    chars: countChars(file.db),
  }

  return json(тело, 200, {
    ...cors,
    ETag: etag,
    'Access-Control-Expose-Headers': 'ETag',
  })
}

/**
 * Медиатека из записи клиента с сохранением отметки «публичный».
 *
 * Клиент прежних версий не знает поля public и при чтении выбрасывает его
 * из всех роликов. Если принять такую запись как есть, отметки «да» молча
 * стали бы «нет» даже у роликов, которых человек не касался. Поэтому при
 * отсутствующем или небулевом public берём прежнее значение по id ролика;
 * у остальных ставим false — раз отметки нет, значит «нет».
 */
function медиаДляЗаписи(
  пришло: Record<string, unknown>,
  текущая: unknown,
): Record<string, unknown> {
  const старые =
    этословарь(текущая) && Array.isArray(текущая.videos) ? текущая.videos : []
  const было = new Map<string, boolean>()
  for (const v of старые) {
    if (этословарь(v) && typeof v.id === 'string' && typeof v.public === 'boolean') {
      было.set(v.id, v.public)
    }
  }
  const videos = (пришло.videos as unknown[]).map((v) => {
    if (!этословарь(v)) return v
    const id = typeof v.id === 'string' ? v.id : ''
    const pub = typeof v.public === 'boolean' ? v.public : id ? было.get(id) === true : false
    return { ...v, public: pub }
  })
  return { ...пришло, videos }
}

async function writeData(request: Request, env: Env, cors: Cors): Promise<Response> {
  const access = await authorize(env, request)
  if (!access.ok) return json({ error: access.error }, access.status, cors)

  const body = await readJson(request)
  const incoming = body?.db
  if (!isDbLike(incoming)) return json({ error: 'Данные выглядят повреждёнными' }, 400, cors)

  const current = access.file.db as {
    updatedAt?: string
    market?: unknown
    media?: unknown
    version?: unknown
    composition?: unknown
    main?: unknown
    charTags?: unknown
  }

  /*
   * Клиент прежней версии не знает про рынок и прислал бы базу без него.
   * Если такую запись принять, общие цены и избранное пати исчезнут. Поэтому
   * рынок из текущей базы подставляется в запись старого клиента: он его не
   * трогал, а новый клиент увидит цены на месте.
   *
   * Условие — именно отсутствие рынка в записи, а не только старый номер
   * версии: тестовая база и базы прежних версий могут не иметь поля version,
   * но присланный рынок всё равно нужно сохранить.
   *
   * Неполный рынок тоже не затирает недостающее: клиент, который знает
   * только цены или только избранное, не должен молча стереть вторую
   * половину. Пустые `prices: {}` и `favorites: []` — это настоящее удаление
   * и остаются как есть.
   */
  const incomingDb = incoming as Record<string, unknown>
  /*
   * Состав пати, как и рынок, не должен пропадать от записи старого клиента:
   * он поля не знает и не прислал бы его. Текущий состав подставляется в
   * такую запись целиком.
   */
  if (!Array.isArray(incomingDb.composition) && Array.isArray(current.composition)) {
    incomingDb.composition = current.composition
  }
  const текущийРынок = current.market as { prices?: unknown; favorites?: unknown } | undefined
  if (текущийРынок && typeof текущийРынок === 'object') {
    const рынок = incomingDb.market
    if (!рынок || typeof рынок !== 'object' || Array.isArray(рынок)) {
      incomingDb.market = текущийРынок
    } else {
      const m = рынок as Record<string, unknown>
      if (!m.prices || typeof m.prices !== 'object' || Array.isArray(m.prices)) {
        m.prices = текущийРынок.prices ?? {}
      }
      if (!Array.isArray(m.favorites)) {
        m.favorites = текущийРынок.favorites ?? []
      }
    }
  }
  /*
   * Медиатека, как и рынок, не должна пропадать от записи старого клиента:
   * он поля не знает и не прислал бы его. Если пришёл не объект с массивом
   * роликов (старый клиент или мусор), подставляем текущую медиатеку.
   * Пустой список videos: [] — это настоящее удаление и остаётся как есть.
   *
   * Если же ролики пришли, но без новой отметки «публичный» (клиент прежней
   * версии её не знает и выбрасывает при чтении), сохраняем прежние значения
   * по id: иначе одна чужая правка молча обнулила бы все «да».
   */
  const текущаяМедиа = current.media
  const пришлаМедиа = incomingDb.media
  if (этословарь(пришлаМедиа) && Array.isArray(пришлаМедиа.videos)) {
    incomingDb.media = медиаДляЗаписи(пришлаМедиа, текущаяМедиа)
  } else if (
    этословарь(текущаяМедиа) &&
    Array.isArray(текущаяМедиа.videos)
  ) {
    incomingDb.media = current.media
  }
  /*
   * Настройки «Основного» (часовые пояса токенов), как и рынок, не должны
   * пропадать от записи старого клиента, который этого поля ещё не знает.
   */
  if (current.main && typeof current.main === 'object' && !Array.isArray(current.main)) {
    const текущее = current.main as { masterTz?: unknown; charTz?: unknown }
    const пришедшее = incomingDb.main
    if (!пришедшее || typeof пришедшее !== 'object' || Array.isArray(пришедшее)) {
      incomingDb.main = current.main
    } else {
      const m = пришедшее as Record<string, unknown>
      if (!m.masterTz || typeof m.masterTz !== 'object' || Array.isArray(m.masterTz)) {
        if (текущее.masterTz !== undefined) m.masterTz = текущее.masterTz
      }
      if (!m.charTz || typeof m.charTz !== 'object' || Array.isArray(m.charTz)) {
        if (текущее.charTz !== undefined) m.charTz = текущее.charTz
      }
    }
  }
  /*
   * Теги персонажей — ещё одно поле, которого старый клиент не знает.
   * Отсутствие или мусор вместо него не должны стирать уже поставленные
   * метки. Заодно снимаем теги с удалённых персонажей и с тех, у кого больше
   * нет активного токена: тег существует только у персонажа с доступом.
   */
  const текущиеТеги = этословарь(current.charTags) ? current.charTags : {}
  const исходныеТеги = этословарь(incomingDb.charTags)
    ? incomingDb.charTags
    : structuredClone(текущиеТеги)
  const живые = new Set<string>()
  if (Array.isArray(incomingDb.chars)) {
    for (const c of incomingDb.chars as { id?: unknown }[]) {
      if (typeof c?.id === 'string') живые.add(c.id)
    }
  }
  incomingDb.charTags = нормализоватьТеги(
    исходныеТеги as Record<string, unknown>,
    живые,
    new Set(access.file.tokens.map((t) => t.charId)),
  )

  /*
   * Токен персонажа правит только своего персонажа.
   *
   * Проверяется весь документ целиком, а не отдельные поля: запретить легко,
   * пропустить легко, и список запрещённого однажды станет короче списка
   * добавленного. Сравнивается всё, кроме персонажа, которому токен
   * принадлежит, заведённых им целей и служебных меток «кто и когда записал».
   *
   * Порядок персонажей в списке — это вид, а не данные: он меняется от
   * сортировки и не считается попыткой подменить чужого.
   */
  if (!access.master) {
    const tokenCharIds = new Set(access.file.tokens.map((t) => t.charId))
    const своихБольшеНет =
      Array.isArray(incomingDb.chars) &&
      !(incomingDb.chars as { id?: unknown }[]).some((c) => c?.id === access.charId)
    const было = неизменяемое(access.file.db, access.charId, tokenCharIds, своихБольшеНет)
    const стало = неизменяемое(incoming, access.charId, tokenCharIds, своихБольшеНет)
    if (было !== стало) {
      /*
       * Отказ отдаёт текущую базу.
       *
       * Почти всегда это не попытка подменить чужого, а обычная совместная
       * работа: человек правит своего персонажа, а у него в копии устарел
       * соседский, потому что сосед только что сохранился. Раньше такой
       * отказ был тупиком — сохранить нельзя было вообще, пока не нажмёшь
       * «Загрузить», а это теряло правку на середине работы.
       *
       * С базой в ответе клиент может взять её и подставить своего
       * персонажа — ровно то, что этому токену и разрешено.
       */
      return json(
        {
          error: 'В пати есть более свежая версия. Твои изменения подставлены в неё.',
          forbidden: true,
          db: access.file.db,
        },
        403,
        cors,
      )
    }
  }

  // Оптимистичная блокировка: если клиент правил поверх старой версии,
  // молча затирать чужое изменение нельзя.
  const base = body?.baseUpdatedAt
  if (typeof base === 'string' && current.updatedAt && current.updatedAt !== base) {
    /*
     * Повтор после обрыва связи.
     *
     * Связь с сервером рвётся уже после того, как запись сделана, и клиент
     * повторяет запрос. Без этой оговорки человек, нажавший «Сохранить» и
     * увидевший обрыв, получал бы «в базе более свежая версия» про собственное
     * только что сохранённое — и выбирал бы, какую из двух версий своих правок
     * оставить.
     *
     * Отличить повтор от настоящего спора можно только сравнением: если в базе
     * уже ровно то, что просят записать, запись состоялась, и повтор должен
     * её подтвердить, а не отвергнуть.
     */
    if (одноИТоЖе(incoming, access.file.db)) {
      return json({ ok: true, updatedAt: current.updatedAt }, 200, cors)
    }

    return json(
      {
        error: 'В базе есть более свежая версия. Сначала загрузи данные.',
        conflict: true,
        db: access.file.db,
      },
      409,
      cors,
    )
  }

  /*
   * Метку версии ставит сервер, а не клиент.
   *
   * Иначе версию определяет тот, кто её прислал, и две записи подряд из
   * одного клиента выглядели бы как одна и та же версия: следующая проверка
   * «не затер ли кто-то моё» прошла бы, хотя база уже другая.
   *
   * Метка обязана отличаться от прежней, поэтому при совпадении (две записи
   * в одну миллисекунду) она сдвигается вперёд.
   */
  const now = new Date().toISOString()
  const updatedAt = now > (current.updatedAt ?? '') ? now : bumpMs(current.updatedAt ?? now)

  const db = { ...(incoming as object), updatedAt }

  /*
   * Сохранение базы — тоже активность токена.
   *
   * Мастеру важно видеть не только явный вход с экрана, но и работу: иначе
   * у персонажа, который каждый день правит своего героя, в списке токенов
   * висит «активности не было». Отметка уходит тем же PUT, что и база, так
   * что отдельной записи в репозиторий не появляется.
   */
  const party: PartyFile = безТокеновУдалённых(
    access.master
      ? { ...access.file, db }
      : отметитьТокен({ ...access.file, db }, access.tokenId, now),
  )

  const who = party.db && typeof party.db === 'object' ? (party.db as { updatedBy?: string }).updatedBy : ''
  const saved = await writeFile(
    env,
    access.partyId,
    party,
    access.sha,
    `${who || 'без ника'}: обновил базу пати (${updatedAt.slice(0, 16).replace('T', ' ')})`,
  )
  if (!('error' in saved)) return json({ ok: true, updatedAt }, 200, cors)

  /*
   * Отказ по отпечатку — не обязательно чужое действие.
   *
   * Два одинаковых запроса, ушедших одновременно, читают файл до записи и
   * несут один отпечаток. Первый записывает, второй упирается в изменившийся
   * отпечаток и получает «файл изменился прямо сейчас» — хотя в базе ровно то,
   * что он сам и хотел положить. Воспроизводится в шести случаях из шести, и
   * человек, который правит пати в одиночку, видит «кто-то опередил».
   *
   * Прежде чем ругаться, перечитываем файл: если там уже наша база, запись
   * состоялась, и повтор должен её подтвердить. Отличаться могут только
   * метки — их сервер ставит сам, и в одноИТоЖе они не в счёт.
   */
  if (saved.conflict) {
    const заново = await authorize(env, request)
    if (заново.ok && одноИТоЖе(заново.file.db, incoming)) {
      return json(
        { ok: true, updatedAt: (заново.file.db as { updatedAt?: string }).updatedAt ?? updatedAt },
        200,
        cors,
      )
    }
  }

  return json({ error: saved.error, conflict: saved.conflict ?? false }, 409, cors)
}

/**
 * Новый мастер-токен. Все ранее выпущенные токены персонажей перестают
 * работать: держать в руках потерянный доступ нельзя, иначе старый мастер,
 * у которого токен увели, продолжил бы раздавать права.
 */
async function rotateMaster(request: Request, env: Env, cors: Cors): Promise<Response> {
  const access = await authorize(env, request)
  if (!access.ok) return json({ error: access.error }, access.status, cors)
  if (!требуетсяМастер(access)) {
    return json({ error: 'Перевыпустить мастер-токен может только мастер.' }, 403, cors)
  }

  const token = makeToken(access.partyId, 'M')
  const очищенная = безТеговПерсонажей(access.file.db, null)
  const party: PartyFile = {
    ...access.file,
    masterHash: await hashHex(tokenSecret(token)),
    tokens: [],
    db: очищенная.db,
  }

  const saved = await writeFile(
    env,
    access.partyId,
    party,
    access.sha,
    `${access.file.name}: перевыпущен мастер-токен, старые отозваны`,
  )
  if ('error' in saved) return json({ error: saved.error }, 409, cors)

  return json({ token, partyId: access.partyId, name: access.file.name }, 200, cors)
}

/**
 * Выпуск токена персонажа. На того же персонажа — перевыпуск: прежний
 * отзывается, новый показывается один раз.
 */
async function issueToken(request: Request, env: Env, cors: Cors): Promise<Response> {
  const access = await authorize(env, request)
  if (!access.ok) return json({ error: access.error }, access.status, cors)
  if (!требуетсяМастер(access)) {
    return json({ error: 'Выпустить токен может только мастер.' }, 403, cors)
  }

  const body = await readJson(request)
  const charId = String(body?.charId ?? '').trim()
  if (!charId) return json({ error: 'Персонаж не указан' }, 400, cors)

  const имя = charName(access.file.db, charId)
  if (!имя) return json({ error: 'Персонажа с таким id нет в пати' }, 404, cors)

  const token = makeToken(access.partyId, 'C', charId)
  const запись: IssuedToken = {
    id: randToken(6),
    hash: await hashHex(tokenSecret(token)),
    charId,
    charName: имя,
    createdAt: new Date().toISOString(),
  }

  const party: PartyFile = {
    ...access.file,
    // Перевыпуск на того же персонажа заменяет прежний, а не копится рядом.
    tokens: [...access.file.tokens.filter((t) => t.charId !== charId), запись],
  }

  const saved = await writeFile(
    env,
    access.partyId,
    party,
    access.sha,
    `${access.file.name}: выпущен токен для «${имя}»`,
  )
  if ('error' in saved) return json({ error: saved.error }, 409, cors)

  return json({ token, charId, charName: имя, id: запись.id }, 200, cors)
}

async function revokeToken(request: Request, env: Env, cors: Cors): Promise<Response> {
  const access = await authorize(env, request)
  if (!access.ok) return json({ error: access.error }, access.status, cors)
  if (!требуетсяМастер(access)) {
    return json({ error: 'Отозвать токен может только мастер.' }, 403, cors)
  }

  const id = new URL(request.url).searchParams.get('id') ?? ''
  if (!id) return json({ error: 'Токен не указан' }, 400, cors)
  const отзываемый = access.file.tokens.find((t) => t.id === id)
  if (!отзываемый) {
    return json({ error: 'Такого токена нет' }, 404, cors)
  }

  /*
   * Вместе с токеном уходит и тег персонажа: метка существует только у того,
   * кто может войти по своему токену. Если тега не было, база не меняется.
   */
  const очищенная = безТеговПерсонажей(access.file.db, new Set([отзываемый.charId]))
  const party: PartyFile = {
    ...access.file,
    db: очищенная.db,
    tokens: access.file.tokens.filter((t) => t.id !== id),
  }
  const saved = await writeFile(env, access.partyId, party, access.sha, `${access.file.name}: отозван токен`)
  if ('error' in saved) return json({ error: saved.error }, 409, cors)

  return json({ ok: true }, 200, cors)
}

/**
 * Обе базы несут одно и то же содержимое.
 *
 * Служебные метки «кто и когда записал» не в счёт: при повторе запроса они
 * те же, но при «сохранить без изменений» могут отличаться — и это всё равно
 * одна и та же база.
 */
function одноИТоЖе(a: unknown, b: unknown): boolean {
  const безМеток = (v: unknown) => {
    const копия = structuredClone(v) as Record<string, unknown>
    delete копия.updatedAt
    delete копия.updatedBy
    return стабильныйJson(копия)
  }
  try {
    return безМеток(a) === безМеток(b)
  } catch {
    return false
  }
}

/** Следующая миллисекунда после отметки — чтобы версия всегда двигалась вперёд. */
function bumpMs(iso: string): string {
  const t = new Date(iso).getTime()
  return Number.isNaN(t) ? new Date().toISOString() : new Date(t + 1).toISOString()
}

/* ------------------------------------------------------------------ помощники */

/**
 * Всё, что токен персонажа менять не должен, приведённое к строке.
 *
 * Свой персонаж вынимается и не сравнивается, служебные метки снимаются,
 * остальные персонажи сортируются по id — их порядок в списке это вид, а не
 * данные.
 *
 * Остальные персонажи сравниваются целиком, а не по одному идентификатору:
 * сверять только список id значило бы пропустить любую правку чужого
 * снаряжения, контактов или отсутствий.
 *
 * Свои цели тоже вынимаются: список целей общий, но цель помнит создателя, и
 * персонаж вправе вести заведённые им. Без этого исключения отметка «добыто»
 * уходила бы на сервер и возвращалась отказом — документ менялся бы ровно в
 * том месте, которое токену и разрешено. Чужие цели остаются в сравнении
 * целиком, поэтому подменить или удалить их по-прежнему нельзя.
 */
/**
 * Состав пати по умолчанию: 4 ДД, 2 хила, 1 бард, 1 баф, 1 танк.
 *
 * Копия клиентского норматива: Worker собирает базу без общих модулей с
 * приложением, а старые базы без поля состава должны сравниваться так же,
 * как их видит новый клиент после normalizeDb.
 */
const СОСТАВ_ПО_УМОЛЧАНИЮ = [
  { role: 'dd' },
  { role: 'dd' },
  { role: 'dd' },
  { role: 'dd' },
  { role: 'heal' },
  { role: 'heal' },
  { role: 'bard' },
  { role: 'buff' },
  { role: 'tank' },
]

interface ПоясДляСравнения {
  mode: 'auto' | 'manual'
  zone: string
}

function поясДляСравнения(v: unknown): ПоясДляСравнения {
  const t =
    v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
  return {
    mode: t.mode === 'manual' ? 'manual' : 'auto',
    zone: typeof t.zone === 'string' ? t.zone : '',
  }
}

/**
 * «Основное» для сравнения прав токена персонажа.
 *
 * Свой часовой пояс персонаж менять вправе — эта запись вынимается из
 * charTz. Часовой пояс мастер-токена и пояса остальных персонажей остаются
 * в сравнении, как и всё остальное. Отсутствующее поле у старой базы
 * считается пустым, чтобы обычная запись нового клиента не упиралась в
 * «настройки изменены».
 */
function основноеДляСравнения(raw: unknown, ownCharId: string) {
  const m =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {}
  const сырые =
    m.charTz && typeof m.charTz === 'object' && !Array.isArray(m.charTz)
      ? (m.charTz as Record<string, unknown>)
      : {}
  const charTz: Record<string, ПоясДляСравнения> = {}
  for (const key of Object.keys(сырые).sort()) {
    if (!key || key === ownCharId) continue
    charTz[key] = поясДляСравнения(сырые[key])
  }
  return { masterTz: поясДляСравнения(m.masterTz), charTz }
}

function неизменяемое(
  db: unknown,
  ownCharId: string,
  tokenCharIds: ReadonlySet<string> | null = null,
  безСвоегоТега = false,
): string {
  const d = structuredClone(db) as Record<string, unknown>
  delete d.updatedAt
  delete d.updatedBy
  /*
   * Рынок — общие данные пати: цены и избранное вправе менять и мастер, и
   * любой персонаж. Поэтому сравнение его не учитывает, иначе сохранение
   * цены токеном персонажа возвращалось бы отказом «в пати уже другое».
   */
  delete d.market
  /*
   * Рейды — общий раздел: токен персонажа правит отметки убийств, аккаунты
   * боссов, избранное и очередь так же, как мастер. Остальные общие ветки
   * (состав, казна, расписание, цели) остаются в сравнении.
   */
  delete d.raids
  /*
   * Медиатека — общий раздел: ссылки на YouTube добавляют и мастер, и
   * участники пати. Поэтому токен персонажа вправе менять её так же, как
   * рынок и рейды.
   */
  delete d.media
  /*
   * Старая база могла не знать про состав пати. Новый клиент подставляет
   * норматив при чтении, и без такого же допущения его обычная запись
   * своего персонажа упиралась бы в «состав изменён».
   */
  if (!Array.isArray(d.composition)) d.composition = structuredClone(СОСТАВ_ПО_УМОЛЧАНИЮ)
  /*
   * Теги персонажей меняет только мастер. Поле обязано оставаться в
   * сравнении (в отличие от market и raids), а отсутствие в старой базе
   * считается пустой картой — иначе обычная запись нового клиента с
   * charTags: {} выглядела бы сменой тегов. Обе стороны приводятся к тому же
   * виду, что и при записи: иначе старый мусор в тегах (лишний пробел или
   * метка без токена) навсегда запирал бы токен персонажа в отказе.
   */
  const живые = new Set<string>()
  if (Array.isArray(d.chars)) {
    for (const c of d.chars as { id?: unknown }[]) {
      if (typeof c?.id === 'string') живые.add(c.id)
    }
  }
  const тегиДляСравнения = нормализоватьТеги(
    этословарь(d.charTags) ? d.charTags : {},
    живые,
    tokenCharIds,
  )
  /*
   * Удаление своего персонажа уносит и его тег: сервер снимет метку при
   * записи, а клиент уже не пришлёт её вместе с удалённым героем. Без этой
   * оговорки сравнение видело бы в удалении чужую правку тегов и отказывало.
   * Пока персонаж на месте, его тег остаётся в сравнении и токеном не меняется.
   */
  if (безСвоегоТега) delete тегиДляСравнения[ownCharId]
  d.charTags = тегиДляСравнения
  /* Часовой пояс своего токена персонаж меняет сам, остальное — нет. */
  d.main = основноеДляСравнения(d.main, ownCharId)
  if (Array.isArray(d.chars)) {
    d.chars = (d.chars as { id?: unknown }[])
      .filter((c) => c?.id !== ownCharId)
      .sort((a, b) => String(a?.id ?? '').localeCompare(String(b?.id ?? '')))
  }
  if (Array.isArray(d.goals)) {
    d.goals = (d.goals as { создатель?: unknown }[]).filter(
      (цель) => цель?.создатель !== ownCharId,
    )
  }
  return стабильныйJson(d)
}

/**
 * JSON с отсортированными ключами объектов.
 *
 * Порядок ключей в документе — не данные: новый клиент кладёт поля в одном
 * порядке, старая база получает недостающие поля при сравнении, и обычный
 * JSON.stringify счёл бы это разными документами. Сортировка убирает эту
 * ложную разницу.
 */
function стабильныйJson(value: unknown): string {
  const привести = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map((x) => (x === undefined ? null : привести(x)))
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>
      const out: Record<string, unknown> = {}
      for (const k of Object.keys(o).sort()) {
        if (o[k] === undefined) continue
        out[k] = привести(o[k])
      }
      return out
    }
    return v
  }
  return JSON.stringify(привести(value)) ?? 'null'
}

/** Есть ли в базе персонаж с таким id. Имя может быть пустым — это не важно. */
function естьПерсонаж(db: unknown, charId: string): boolean {
  if (!db || typeof db !== 'object') return false
  const chars = (db as { chars?: unknown }).chars
  return (
    Array.isArray(chars) &&
    chars.some((c) => (c as { id?: unknown } | null)?.id === charId)
  )
}

function charName(db: unknown, charId: string): string | null {
  if (!db || typeof db !== 'object') return null
  const chars = (db as { chars?: unknown }).chars
  if (!Array.isArray(chars)) return null
  const найден = chars.find((c) => (c as { id?: string })?.id === charId) as
    | { name?: string }
    | undefined
  return найден?.name?.trim() || null
}

function countChars(db: unknown): number {
  if (!db || typeof db !== 'object') return 0
  const chars = (db as { chars?: unknown }).chars
  return Array.isArray(chars) ? chars.length : 0
}

function emptyDb(now: string) {
  return {
    version: 1,
    updatedAt: now,
    updatedBy: '',
    chars: [],
    warehouse: { stacks: [], log: [] },
    goals: [],
    sets: [],
    customNames: {},
    market: { prices: {}, favorites: [] },
    media: { videos: [] },
    composition: structuredClone(СОСТАВ_ПО_УМОЛЧАНИЮ),
    main: { masterTz: { mode: 'auto', zone: '' }, charTz: {} },
    charTags: {},
  }
}

/**
 * Похожа ли база на настоящую.
 *
 * Поле целей принимается в обеих формах: новое `goals`, где цель это список
 * предметов, и прежнее `wishes`, где цель была одним предметом. Требование
 * одного поля означало бы, что старая база перестала бы приниматься, а новая
 * перестала бы записываться — и человек, у которого в базе лежит его работа,
 * не смог бы её сохранить.
 *
 * Сервер сверяет документ целиком и не разбирает цели по частям: ему достаточно
 * убедиться, что это база, а не мусор.
 */
function isDbLike(v: unknown): boolean {
  if (!v || typeof v !== 'object') return false
  const d = v as Record<string, unknown>
  const естьЦели = Array.isArray(d.goals) || Array.isArray(d.wishes)
  return (
    typeof d.updatedAt === 'string' &&
    Array.isArray(d.chars) &&
    !!d.warehouse &&
    typeof d.warehouse === 'object' &&
    Array.isArray((d.warehouse as Record<string, unknown>).stacks) &&
    естьЦели
  )
}

function cleanName(v: unknown): string {
  const s = typeof v === 'string' ? v.trim() : ''
  return s.slice(0, 40) || 'Моя пати'
}

/**
 * Имя пати при переименовании.
 *
 * Отдельная проверка, а не cleanName: при создании пустое имя тихо
 * становится «Моя пати», а при переименовании пати в «Моя пати» человек
 * думает, что назвал её, и потом удивляется, почему в шапке не то.
 * Пустое имя при переименовании — ошибка, а не замена.
 */
function проверкаИмениПати(v: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const s = typeof v === 'string' ? v.trim() : ''
  if (!s) return { ok: false, error: 'Название не может быть пустым' }
  if (s.length > 40) return { ok: false, error: 'Название длиннее 40 символов' }
  return { ok: true, value: s }
}

/**
 * Тело запроса может быть ужатым, и это не украшение, а необходимость.
 *
 * Проверено замером: тело запроса больше 33 000 байт до воркера не доходит
 * вовсе — соединение рвётся на девятнадцатой секунде, и никакое повторение не
 * помогает. Черта одна и та же по HTTP/1.1 и по HTTP/2, по чужому хосту тело
 * такого веса уходит без единой заминки, а значит и обойти её нельзя иначе,
 * как уменьшить само тело.
 *
 * База — это повторяющиеся поля игровых данных, и жмётся она в десять раз.
 * Полная пати на 24 персонажа — 23 килобайта, а по дороге два.
 *
 * Сжимается только передача. В репозиторий по-прежнему ложится обычный
 * читаемый JSON: файл остаётся страховкой, в которую можно заглянуть глазами.
 *
 * Старое тело принимается как раньше — на случай, пока у кого-то в кэше
 * лежит прежняя версия приложения.
 */
async function readJson(request: Request): Promise<any> {
  let тело: any
  try {
    тело = await request.json()
  } catch {
    return null
  }

  if (тело?.сжато !== true || typeof тело.данные !== 'string') return тело

  try {
    const сырое = decodeBase64ToBytes(тело.данные)
    const распакованный = new Blob([сырое]).stream().pipeThrough(new DecompressionStream('gzip'))
    return JSON.parse(await new Response(распакованный).text())
  } catch {
    /*
     * Не распаковалось — отвечаем отказом, а не падением: тело с таким
     * содержимым означает либо порчу на дороге, либо чужой клиент, и
     * продолжать с ним незачем.
     */
    return null
  }
}

function json(body: unknown, status: number, cors: Cors): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors },
  })
}

type Cors = Record<string, string>

function corsHeaders(request: Request, env: Env): Cors {
  const origin = request.headers.get('Origin') ?? ''
  const allowed = env.ALLOWED_ORIGIN?.trim()
  const value = allowed ? (origin === allowed ? origin : allowed) : '*'
  return {
    'Access-Control-Allow-Origin': value,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, If-None-Match',
    'Access-Control-Expose-Headers': 'ETag',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store',
  }
}

function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

function decodeBase64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\n/g, ''))
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}

function decodeBase64(b64: string): string {
  return new TextDecoder().decode(decodeBase64ToBytes(b64))
}