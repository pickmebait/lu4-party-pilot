/**
 * Клиент публичного API «Писькамера».
 *
 * Страница открывается без токена и без сессии: сервер отдаёт только
 * публичные ролики и счётчики реакций. Адрес API берётся из сборки
 * (VITE_API_URL), как у остального приложения; для локального демо его можно
 * подменить параметром `?api=http://127.0.0.1:8787`.
 *
 * Чтобы нельзя было голосовать сколько угодно раз, id зрителя придумывает не браузер,
 * а сервер: он выдаёт подписанный токен в ленте, страница хранит его и шлёт
 * обратно при голосовании. Подделать чужой токен без секрета сервера нельзя.
 */
import { API_URL } from '@/lib/config'
import {
  PISKAMER_FEED_PATH,
  PISKAMER_REACT_PATH,
  type PiskamerFeed,
  type PiskamerReactionKey,
  type PiskamerReactResponse,
} from '@shared/piskamer'

const VOTER_TOKEN_KEY = 'pp:piskamer:token'
const VOTER_TOKEN_RE = /^v1\.[a-f0-9]{16,64}\.\d{9,12}\.[a-f0-9]{32}$/

let voterToken: string | null | undefined

export class PiskamerApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'PiskamerApiError'
    this.status = status
  }
}

export function resolvePiskamerApi(): string {
  if (typeof window !== 'undefined') {
    const fromQuery = new URLSearchParams(window.location.search).get('api')?.trim() ?? ''
    if (/^https?:\/\/[^\s]+$/i.test(fromQuery)) return fromQuery.replace(/\/+$/, '')
  }
  return API_URL
}

/**
 * Демо-время из адреса страницы: `?at=2026-12-28T16:00:00Z`.
 *
 * Нужно только локальному демо, чтобы посмотреть подготовку, батл или
 * результаты в любое время суток. Боевой Worker параметр игнорирует.
 */
function demoAt(): string | null {
  if (typeof window === 'undefined') return null
  const raw = (new URLSearchParams(window.location.search).get('at') ?? '').trim().replace(/ /g, '+')
  if (!raw) return null
  const ms = Date.parse(raw)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

/** Подписанный токен зрителя, который сервер выдал этому браузеру. */
export function getPiskamerVoterToken(): string {
  if (voterToken !== undefined) return voterToken ?? ''
  voterToken = null
  try {
    const saved = localStorage.getItem(VOTER_TOKEN_KEY)
    if (saved && VOTER_TOKEN_RE.test(saved)) voterToken = saved
  } catch {
    /* приватный режим: токен проживёт до перезагрузки */
  }
  return voterToken ?? ''
}

function rememberPiskamerVoterToken(value: unknown): void {
  if (typeof value !== 'string' || !VOTER_TOKEN_RE.test(value)) return
  if (voterToken === value) return
  voterToken = value
  try {
    localStorage.setItem(VOTER_TOKEN_KEY, value)
  } catch {
    /* приватный режим: токен проживёт до перезагрузки */
  }
}

async function readJson(res: Response): Promise<any> {
  try {
    return await res.json()
  } catch {
    return null
  }
}

function feedError(res: Response, data: any): PiskamerApiError {
  const message = typeof data?.error === 'string' ? data.error : ''
  return new PiskamerApiError(message || `Сервер ответил ${res.status}`, res.status)
}

function looksLikeFeed(value: any): value is PiskamerFeed {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    typeof value.phase === 'string' &&
    Boolean(value.schedule) &&
    typeof value.schedule === 'object' &&
    Boolean(value.battle) &&
    typeof value.battle === 'object' &&
    Array.isArray(value.battle?.contenders) &&
    Array.isArray(value.hall)
  )
}

export async function fetchPiskamerFeed(
  api: string,
  signal?: AbortSignal,
): Promise<PiskamerFeed> {
  if (!api) throw new Error('Адрес публичного API не задан. Запустите демо: npm run demo')
  const params = new URLSearchParams()
  const token = getPiskamerVoterToken()
  if (token) params.set('token', token)
  const at = demoAt()
  if (at) params.set('at', at)
  const query = params.toString()
  const res = await fetch(`${api}${PISKAMER_FEED_PATH}${query ? `?${query}` : ''}`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal,
  })
  const data = await readJson(res)
  if (!res.ok) throw feedError(res, data)
  if (!looksLikeFeed(data)) throw new Error('Сервер прислал ленту в неожиданном виде')
  rememberPiskamerVoterToken(data.voterToken)
  return data
}

export async function sendPiskamerReaction(
  api: string,
  input: {
    battleId: string
    videoId: string
    reaction: PiskamerReactionKey
  },
): Promise<PiskamerReactResponse> {
  const at = demoAt()
  const body = {
    ...input,
    voterToken: getPiskamerVoterToken(),
    ...(at ? { at } : {}),
  }
  const res = await fetch(`${api}${PISKAMER_REACT_PATH}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await readJson(res)
  if (!res.ok) throw feedError(res, data)
  if (!data || typeof data !== 'object' || !looksLikeFeed(data.feed)) {
    throw new Error('Сервер не вернул обновлённую ленту')
  }
  rememberPiskamerVoterToken(data.feed.voterToken)
  return data as PiskamerReactResponse
}
