/**
 * Локальный API для демо-пати «Поросята».
 *
 * Отдаёт приложению те же ответы, что и Worker, но читает базу из
 * data/parties/y3z7bzisne.json и пишет изменения в data/parties/demo-local.json.
 * Папка data/parties/ уже в .gitignore, поэтому демо-правки не попадут в git.
 *
 * Это не боевой Worker: здесь нет GitHub, токенов игроков и деплоя.
 */
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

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

const json = (res, body, status = 200) => {
  res.writeHead(status, { ...CORS, 'Content-Type': 'application/json; charset=utf-8' })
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

function unauthorized(res) {
  return json(res, { error: 'Неверный токен демо-пати' }, 401)
}

function sessionBody(party, port) {
  const updatedAt = party.db.updatedAt || party.updatedAt || new Date().toISOString()
  return {
    session: {
      token: DEMO_TOKEN,
      partyId: DEMO_PARTY_ID,
      name: party.name,
      role: 'master',
      charId: null,
      apiUrl: `http://127.0.0.1:${port}`,
      lastSyncedAt: updatedAt,
    },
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

      if (url.pathname === '/api/session' && req.method === 'POST') {
        const body = await readJson(req)
        if (tokenOf(req, url, body) !== DEMO_TOKEN) return unauthorized(res)
        const updatedAt = party.db.updatedAt || party.updatedAt
        return json(res, {
          partyId: DEMO_PARTY_ID,
          name: party.name,
          role: 'master',
          charId: null,
          chars: party.db.chars?.length ?? 0,
          updatedAt,
        })
      }

      if (url.pathname === '/api/party/data' && req.method === 'GET') {
        if (tokenOf(req, url, null) !== DEMO_TOKEN) return unauthorized(res)
        return json(res, party.db)
      }

      if (url.pathname === '/api/party/data' && req.method === 'PUT') {
        const body = await readJson(req)
        if (tokenOf(req, url, body) !== DEMO_TOKEN) return unauthorized(res)

        let payload = body
        if (payload?.сжато === true && typeof payload.данные === 'string') {
          payload = JSON.parse(gunzipSync(Buffer.from(payload.данные, 'base64')).toString('utf8'))
        }

        const next = payload?.db
        if (!next || typeof next !== 'object') {
          return json(res, { error: 'demo: в запросе нет db' }, 400)
        }

        party.db = { ...next, updatedAt: new Date().toISOString() }
        party.updatedAt = party.db.updatedAt
        saveParty(party)
        return json(res, { updatedAt: party.db.updatedAt })
      }

      if (url.pathname === '/api/party/meta' && req.method === 'GET') {
        if (tokenOf(req, url, null) !== DEMO_TOKEN) return unauthorized(res)
        return json(res, {
          partyId: DEMO_PARTY_ID,
          name: party.name,
          role: 'master',
          charId: null,
          createdAt: party.createdAt,
          ownCharId: null,
          updatedAt: party.db.updatedAt || party.updatedAt,
          updatedBy: party.db.updatedBy || '',
          chars: party.db.chars?.length ?? 0,
          tokens: [],
        })
      }

      if (url.pathname === '/api/party/base' && req.method === 'GET') {
        if (tokenOf(req, url, null) !== DEMO_TOKEN) return unauthorized(res)
        return json(res, { base: party.db })
      }

      if (url.pathname === '/api/party/name' && req.method === 'PATCH') {
        const body = await readJson(req)
        if (tokenOf(req, url, body) !== DEMO_TOKEN) return unauthorized(res)
        const name = String(body?.name || '').trim()
        if (!name) return json(res, { error: 'demo: пустое имя пати' }, 400)
        party.name = name
        saveParty(party)
        return json(res, { ok: true, name })
      }

      if (url.pathname === '/api/party/rotate' && req.method === 'POST') {
        if (tokenOf(req, url, null) !== DEMO_TOKEN) return unauthorized(res)
        return json(res, { token: DEMO_TOKEN, partyId: DEMO_PARTY_ID, name: party.name })
      }

      if (url.pathname === '/api/party/tokens' && req.method === 'POST') {
        const body = await readJson(req)
        if (tokenOf(req, url, body) !== DEMO_TOKEN) return unauthorized(res)
        const charId = String(body?.charId || '')
        const char = party.db.chars?.find((row) => row.id === charId)
        return json(res, {
          token: `demo-char-token-${charId || 'unknown'}`,
          charId,
          charName: char?.name || 'Демо-персонаж',
        })
      }

      if (url.pathname === '/api/party/tokens' && req.method === 'DELETE') {
        if (tokenOf(req, url, null) !== DEMO_TOKEN) return unauthorized(res)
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
        if (tokenOf(req, url, null) !== DEMO_TOKEN) return unauthorized(res)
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
