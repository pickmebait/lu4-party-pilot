/**
 * Демо-пати: загрузка статического снимка и вход в песочницу.
 *
 * Страница демо живёт по адресу /demo/ (`demo/index.html`), а снимок лежит
 * на уровень выше — рядом с главной (`demo-party.json`). Снимок не требует
 * Worker'а: ни токенов, ни запросов на запись. Всё, что человек меняет в демо,
 * остаётся в его браузере; на сервер не уходит ничего.
 */
import {
  DEMO_SEED_KEY,
  leaveDemoParty,
  resetDemoParty,
  startDemoParty,
} from './store'

export interface DemoSnapshot {
  seed: string
  name: string
  db: unknown
}

const DEFAULT_DEMO_NAME = 'Полночные Грифоны · демо'
const CREATE_INTENT_KEY = 'pp:landing-auth'

function snapshotUrl(): string {
  // Страница демо лежит в /demo/, поэтому снимок берём уровнем выше.
  return new URL('../demo-party.json', document.baseURI).href
}

function parseSnapshot(raw: unknown): DemoSnapshot {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('демо-файл повреждён')
  }
  const data = raw as { seed?: unknown; name?: unknown; db?: unknown }
  if (typeof data.seed !== 'string' || !data.seed.trim()) {
    throw new Error('в демо-файле нет версии снимка')
  }
  if (!data.db || typeof data.db !== 'object' || Array.isArray(data.db)) {
    throw new Error('в демо-файле нет базы пати')
  }
  const name =
    typeof data.name === 'string' && data.name.trim() ? data.name.trim() : DEFAULT_DEMO_NAME
  return { seed: data.seed.trim(), name, db: data.db }
}

async function fetchSnapshot(signal?: AbortSignal): Promise<DemoSnapshot> {
  const res = await fetch(snapshotUrl(), { cache: 'no-store', signal })
  if (!res.ok) throw new Error(`демо-файл не загрузился (${res.status})`)
  return parseSnapshot(await res.json())
}

function storedSeed(): string | null {
  try {
    return localStorage.getItem(DEMO_SEED_KEY)
  } catch {
    return null
  }
}

function rememberSeed(seed: string): void {
  try {
    localStorage.setItem(DEMO_SEED_KEY, seed)
  } catch {
    /* приватный режим — демо всё равно откроется, просто без кэша версии */
  }
}

function errorText(error: unknown): string {
  return `Не удалось открыть демо-пати: ${error instanceof Error ? error.message : 'неизвестная ошибка'}. Попробуйте ещё раз.`
}

/**
 * Открывает демо-пати с лендинга.
 *
 * Если в браузере уже лежит песочница той же версии снимка, правки
 * сохраняются; после обновления снимка демо начинается заново. Ошибку
 * возвращаем текстом, чтобы лендинг показал её рядом с кнопкой.
 */
export async function enterDemoParty(): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const snapshot = await fetchSnapshot()
    const reuse = storedSeed() === snapshot.seed
    startDemoParty(snapshot.db, snapshot.name, reuse)
    rememberSeed(snapshot.seed)
    return { ok: true }
  } catch (error) {
    return { ok: false, error: errorText(error) }
  }
}

/** Сбрасывает песочницу к свежему снимку с сервера (статического файла). */
export async function resetDemoFromSnapshot(): Promise<
  { ok: true } | { ok: false; error: string }
> {
  try {
    const snapshot = await fetchSnapshot()
    resetDemoParty(snapshot.db)
    rememberSeed(snapshot.seed)
    return { ok: true }
  } catch (error) {
    return { ok: false, error: errorText(error) }
  }
}

/** Адрес лендинга: из /demo/ поднимаемся на уровень выше. */
function landingUrl(): string {
  try {
    const url = new URL(document.baseURI)
    url.pathname = url.pathname.replace(/\/demo(?:\/(?:index\.html)?)?$/, '/')
    url.search = ''
    url.hash = ''
    return url.href
  } catch {
    return '../'
  }
}

/**
 * Выходит из демо на лендинг. С `create` лендинг сразу откроет вкладку
 * создания собственной пати и прокрутит к карточке входа.
 *
 * Демо живёт на /demo/, поэтому после выхода уходим на главную. Намерение
 * «создать пати» переживает переход: оно лежит в sessionStorage этой вкладки.
 */
export function exitDemoParty(destination: 'landing' | 'create' = 'landing'): void {
  try {
    if (destination === 'create') {
      sessionStorage.setItem(CREATE_INTENT_KEY, 'create')
    } else {
      sessionStorage.removeItem(CREATE_INTENT_KEY)
    }
  } catch {
    /* приватный режим — откроется обычный вход */
  }
  leaveDemoParty()
  if (typeof window !== 'undefined') window.location.replace(landingUrl())
}

/** Забирает намерение лендинга один раз: «создать пати» после выхода из демо. */
export function takeLandingAuthIntent(): 'create' | null {
  try {
    const value = sessionStorage.getItem(CREATE_INTENT_KEY)
    sessionStorage.removeItem(CREATE_INTENT_KEY)
    return value === 'create' ? 'create' : null
  } catch {
    return null
  }
}
