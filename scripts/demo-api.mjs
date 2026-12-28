/**
 * Локальный API для демо-пати «Поросята».
 *
 * Отдаёт приложению те же ответы, что и Worker, но читает базу из
 * data/parties/y3z7bzisne.json и пишет изменения в data/parties/demo-local.json.
 * Папка data/parties/ уже в .gitignore, поэтому демо-правки не попадут в git.
 *
 * Это не боевой Worker: здесь нет GitHub и деплоя, а токены персонажей лежат
 * прямо в локальном файле демо-пати — чтобы в демо можно было проверить
 * выпуск, перевыпуск, отзыв и вход по токену персонажа.
 */
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { countPartyFiles } from './party-count.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SEED_FILE = join(ROOT, 'data', 'parties', 'y3z7bzisne.json')
const STATE_FILE = join(ROOT, 'data', 'parties', 'demo-local.json')

/** Токен, который видит только локальная демо-сборка. */
export const DEMO_TOKEN = 'demo-master-token'

/** Отдельный id, чтобы демо-база не смешивалась с настоящей пати. */
export const DEMO_PARTY_ID = 'demo-local'

/** Название в шапке приложения. */
export const DEMO_NAME = 'Поросята · локально'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, If-None-Match',
  'Access-Control-Expose-Headers': 'ETag',
}

const json = (res, body, status = 200, extra = {}) => {
  res.writeHead(status, { ...CORS, 'Content-Type': 'application/json; charset=utf-8', ...extra })
  res.end(JSON.stringify(body))
}

const readBody = (req) =>
  new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > 8 * 1024 * 1024) {
        reject(new Error('тело запроса больше 8 МБ'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })

async function readJson(req) {
  const raw = await readBody(req)
  return raw ? JSON.parse(raw) : null
}

function readJsonFile(file) {
  return JSON.parse(readFileSync(file, 'utf8'))
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function loadParty({ reset = false } = {}) {
  if (reset && existsSync(STATE_FILE)) unlinkSync(STATE_FILE)

  if (!existsSync(SEED_FILE)) {
    throw new Error(`Нет файла демо-пати: ${SEED_FILE}`)
  }

  const seed = readJsonFile(SEED_FILE)
  const saved = existsSync(STATE_FILE) ? readJsonFile(STATE_FILE) : null
  const db = saved?.db ? clone(saved.db) : clone(seed.db)

  return {
    partyId: DEMO_PARTY_ID,
    name: saved?.name || DEMO_NAME,
    createdAt: saved?.createdAt || seed.createdAt || new Date().toISOString(),
    updatedAt: saved?.updatedAt || db.updatedAt || new Date().toISOString(),
    tokens: Array.isArray(saved?.tokens) ? saved.tokens : [],
    db,
  }
}

function saveParty(party) {
  mkdirSync(dirname(STATE_FILE), { recursive: true })
  writeFileSync(STATE_FILE, JSON.stringify(party, null, 2), 'utf8')
}

function tokenOf(req, url, body) {
  const header = String(req.headers.authorization || '')
  const match = /^Bearer\s+(.+)$/i.exec(header)
  return (match?.[1] || body?.token || url.searchParams.get('token') || '').trim()
}

/** Кто пришёл: мастер-токен или токен персонажа из локального списка. */
function authOf(party, token) {
  if (!token) return null
  if (token === DEMO_TOKEN) return { role: 'master', charId: null, token, entry: null }
  const entry = (party.tokens || []).find((t) => t.token === token)
  if (!entry) return null
  return { role: 'char', charId: entry.charId, token, entry }
}

function unauthorized(res) {
  return json(res, { error: 'Неверный токен демо-пати' }, 401)
}

function nameOfChar(db, charId) {
  return db.chars?.find((row) => row.id === charId)?.name?.trim() || 'Персонаж'
}

const CHAR_TAG_MAX = 10
const CHAR_TAG_COLORS = ['gold', 'red', 'blue', 'green', 'purple', 'gray']

/**
 * Теги персонажей: та же нормализация, что у Worker и клиента. Тег живёт
 * только у существующего персонажа с активным токеном; текст — до 10 символов,
 * цвет — один из шести.
 */
function normalizeCharTags(raw, db, tokens) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const alive = new Set(
    (db.chars || []).map((c) => c?.id).filter((id) => typeof id === 'string'),
  )
  const withTokens = new Set((tokens || []).map((t) => t.charId))
  const out = {}
  for (const [id, value] of Object.entries(raw)) {
    if (!id || id.length > 120 || !alive.has(id) || !withTokens.has(id)) continue
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue
    const text =
      typeof value.text === 'string'
        ? [...value.text.replace(/\s+/g, ' ').trim()]
            .slice(0, CHAR_TAG_MAX)
            .join('')
            .trim()
        : ''
    if (!text) continue
    const color = CHAR_TAG_COLORS.includes(value.color) ? value.color : CHAR_TAG_COLORS[0]
    out[id] = { text, color }
  }
  return out
}

const sameTags = (a, b) =>
  JSON.stringify(Object.entries(a).sort(([x], [y]) => x.localeCompare(y))) ===
  JSON.stringify(Object.entries(b).sort(([x], [y]) => x.localeCompare(y)))

/** Снимает теги отозванных персонажей (или все, если ids === null). */
function clearCharTags(party, ids) {
  const tags = party.db.charTags
  if (!tags || typeof tags !== 'object' || Array.isArray(tags)) return
  const next = {}
  let changed = false
  for (const [id, tag] of Object.entries(tags)) {
    if (ids === null || ids.has(id)) {
      changed = true
      continue
    }
    next[id] = tag
  }
  if (!changed) return
  const now = new Date().toISOString()
  const was = typeof party.db.updatedAt === 'string' ? party.db.updatedAt : ''
  const updatedAt = now > was ? now : new Date(new Date(was || now).getTime() + 1).toISOString()
  party.db = { ...party.db, charTags: next, updatedAt, updatedBy: 'Мастер' }
  party.updatedAt = updatedAt
}

function tokenList(party) {
  return (party.tokens || []).map((t) => ({
    id: t.id,
    charId: t.charId,
    charName: nameOfChar(party.db, t.charId) || t.charName,
    createdAt: t.createdAt,
    lastUsedAt: t.lastUsedAt ?? null,
  }))
}

function sessionOf(party, auth, port) {
  return {
    token: auth.token,
    partyId: DEMO_PARTY_ID,
    name: party.name,
    role: auth.role,
    charId: auth.charId,
    apiUrl: `http://127.0.0.1:${port}`,
    lastSyncedAt: party.db.updatedAt || party.updatedAt || new Date().toISOString(),
  }
}

function sessionBody(party, port) {
  const master = { role: 'master', charId: null, token: DEMO_TOKEN, entry: null }
  return {
    session: sessionOf(party, master, port),
    db: party.db,
  }
}

/**
 * Поднимает локальный API.
 *
 * Возвращает промис с сервером и адресом. Порт можно задать через DEMO_API_PORT
 * или аргументом; --reset стирает прошлые локальные правки.
 */
export function startDemoApi({ port = Number(process.env.DEMO_API_PORT || 8787), reset = false } = {}) {
  let party = loadParty({ reset })
  let actualPort = port

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${actualPort}`)

    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS)
      res.end()
      return
    }

    try {
      if (url.pathname === '/') {
        res.writeHead(200, { ...CORS, 'Content-Type': 'text/plain; charset=utf-8' })
        res.end(
          [
            'Локальный демо-API Const Party Pilot',
            `Пати: ${party.name}`,
            `Токен: ${DEMO_TOKEN}`,
            `База: ${STATE_FILE}`,
            '',
            'Приложение: npm run demo',
          ].join('\n'),
        )
        return
      }

      if (url.pathname === '/demo/seed') {
        return json(res, sessionBody(party, actualPort))
      }

      // Публичный счётчик пати для лендинга: файлы data/parties без демо-копии.
      if (url.pathname === '/api/stats' && req.method === 'GET') {
        return json(res, { parties: countPartyFiles(ROOT) }, 200, { 'Cache-Control': 'no-store' })
      }

      if (url.pathname === '/api/session' && req.method === 'POST') {
        const body = await readJson(req)
        const auth = authOf(party, tokenOf(req, url, body))
        if (!auth) return unauthorized(res)
        if (auth.entry && body?.touch) {
          auth.entry.lastUsedAt = new Date().toISOString()
          saveParty(party)
        }
        const updatedAt = party.db.updatedAt || party.updatedAt
        return json(res, {
          partyId: DEMO_PARTY_ID,
          name: party.name,
          role: auth.role,
          charId: auth.charId,
          charName: auth.charId ? nameOfChar(party.db, auth.charId) : null,
          chars: party.db.chars?.length ?? 0,
          updatedAt,
        })
      }

      if (url.pathname === '/api/party/data' && req.method === 'GET') {
        const auth = authOf(party, tokenOf(req, url, null))
        if (!auth) return unauthorized(res)
        return json(res, party.db)
      }

      if (url.pathname === '/api/party/data' && req.method === 'PUT') {
        const body = await readJson(req)
        const auth = authOf(party, tokenOf(req, url, body))
        if (!auth) return unauthorized(res)

        let payload = body
        if (payload?.сжато === true && typeof payload.данные === 'string') {
          payload = JSON.parse(gunzipSync(Buffer.from(payload.данные, 'base64')).toString('utf8'))
        }

        const next = payload?.db
        if (!next || typeof next !== 'object') {
          return json(res, { error: 'demo: в запросе нет db' }, 400)
        }

        const currentTags = normalizeCharTags(party.db.charTags, party.db, party.tokens)
        const incomingTags = next.charTags
        const sourceTags =
          incomingTags && typeof incomingTags === 'object' && !Array.isArray(incomingTags)
            ? incomingTags
            : currentTags
        const charTags = normalizeCharTags(sourceTags, next, party.tokens)
        if (
          auth.role !== 'master' &&
          !sameTags(charTags, normalizeCharTags(party.db.charTags, next, party.tokens))
        ) {
          return json(
            res,
            {
              error: 'В пати есть более свежая версия. Твои изменения подставлены в неё.',
              forbidden: true,
              db: party.db,
            },
            403,
          )
        }

        party.db = { ...next, charTags, updatedAt: new Date().toISOString() }
        party.updatedAt = party.db.updatedAt
        if (auth.entry) auth.entry.lastUsedAt = party.db.updatedAt
        saveParty(party)
        return json(res, { updatedAt: party.db.updatedAt })
      }

      if (url.pathname === '/api/party/meta' && req.method === 'GET') {
        const auth = authOf(party, tokenOf(req, url, null))
        if (!auth) return unauthorized(res)
        const light = url.searchParams.get('light') === '1'
        const body = {
          partyId: DEMO_PARTY_ID,
          name: party.name,
          role: auth.role,
          charId: auth.charId,
          charName: auth.charId ? nameOfChar(party.db, auth.charId) : null,
          createdAt: party.createdAt,
          ownCharId: auth.charId,
          updatedAt: party.db.updatedAt || party.updatedAt,
          updatedBy: party.db.updatedBy || '',
          chars: party.db.chars?.length ?? 0,
        }
        if (auth.role === 'master' && !light) body.tokens = tokenList(party)
        return json(res, body)
      }

      if (url.pathname === '/api/party/base' && req.method === 'GET') {
        const auth = authOf(party, tokenOf(req, url, null))
        if (!auth) return unauthorized(res)
        return json(res, { base: party.db })
      }

      if (url.pathname === '/api/party/name' && req.method === 'PATCH') {
        const body = await readJson(req)
        const auth = authOf(party, tokenOf(req, url, body))
        if (!auth) return unauthorized(res)
        if (auth.role !== 'master') {
          return json(res, { error: 'Название пати меняет только мастер-токен' }, 403)
        }
        const name = String(body?.name || '').replace(/\s+/g, ' ').trim()
        if (!name) return json(res, { error: 'Название не может быть пустым' }, 400)
        if (name.length > 40) return json(res, { error: 'Название длиннее 40 символов' }, 400)
        party.name = name
        saveParty(party)
        return json(res, { ok: true, name })
      }

      if (url.pathname === '/api/party/rotate' && req.method === 'POST') {
        const auth = authOf(party, tokenOf(req, url, null))
        if (!auth) return unauthorized(res)
        if (auth.role !== 'master') {
          return json(res, { error: 'Мастер-токен перевыпускает только мастер' }, 403)
        }
        // Как настоящий Worker: перевыпуск мастер-токена отзывает токены
        // персонажей, а вместе с ними уходят и их теги.
        clearCharTags(party, null)
        saveParty(party)
        return json(res, { token: DEMO_TOKEN, partyId: DEMO_PARTY_ID, name: party.name })
      }

      if (url.pathname === '/api/party/tokens' && req.method === 'POST') {
        const body = await readJson(req)
        const auth = authOf(party, tokenOf(req, url, body))
        if (!auth) return unauthorized(res)
        if (auth.role !== 'master') {
          return json(res, { error: 'Токены выпускает только мастер-токен' }, 403)
        }
        const charId = String(body?.charId || '')
        const char = party.db.chars?.find((row) => row.id === charId)
        if (!char) return json(res, { error: 'Персонаж не найден' }, 404)
        const createdAt = new Date().toISOString()
        const token = `demo-char-token-${charId}-${Math.random().toString(36).slice(2, 10)}`
        const entry = {
          id: `tdemo${Math.random().toString(36).slice(2, 10)}`,
          token,
          charId,
          charName: char.name || 'Демо-персонаж',
          createdAt,
          lastUsedAt: null,
        }
        party.tokens = [...(party.tokens || []).filter((t) => t.charId !== charId), entry]
        saveParty(party)
        return json(res, { token, charId, charName: char.name || 'Демо-персонаж' })
      }

      if (url.pathname === '/api/party/tokens' && req.method === 'DELETE') {
        const auth = authOf(party, tokenOf(req, url, null))
        if (!auth) return unauthorized(res)
        if (auth.role !== 'master') {
          return json(res, { error: 'Токены отзывает только мастер-токен' }, 403)
        }
        const id = url.searchParams.get('id') || ''
        const removed = (party.tokens || []).find((t) => t.id === id)
        party.tokens = (party.tokens || []).filter((t) => t.id !== id)
        if (removed) clearCharTags(party, new Set([removed.charId]))
        saveParty(party)
        return json(res, { ok: true })
      }

      if (url.pathname === '/api/party' && req.method === 'POST') {
        return json(res, {
          partyId: DEMO_PARTY_ID,
          name: party.name,
          role: 'master',
          charId: null,
          token: DEMO_TOKEN,
        })
      }

      if (url.pathname === '/api/party' && req.method === 'DELETE') {
        const auth = authOf(party, tokenOf(req, url, null))
        if (!auth) return unauthorized(res)
        if (auth.role !== 'master') {
          return json(res, { error: 'Пати удаляет только мастер-токен' }, 403)
        }
        return json(res, { ok: true, partyId: DEMO_PARTY_ID })
      }

      return json(res, { error: 'demo: неизвестный запрос' }, 404)
    } catch (error) {
      return json(res, { error: `demo: ${error.message}` }, 400)
    }
  })

  return new Promise((resolve, reject) => {
    const onError = (error) => {
      if (error.code === 'EADDRINUSE') {
        reject(
          new Error(
            `Порт ${port} уже занят. Закрой старый демо-сервер или задай другой DEMO_API_PORT.`,
          ),
        )
        return
      }
      reject(error)
    }

    server.once('error', onError)
    server.listen(port, '127.0.0.1', () => {
      server.off('error', onError)
      actualPort = server.address().port
      resolve({ server, port: actualPort, url: `http://127.0.0.1:${actualPort}`, party })
    })
  })
}
