/**
 * «Писькамер»: общие правила публичной доски почёта.
 *
 * Модуль не знает ни про React, ни про GitHub, ни про диск: только чистые
 * правила отбора публичных роликов, состава батла, реакций и подсчёта очков.
 * Им пользуются и Worker, и локальный демо-API, и страница, поэтому один и
 * тот же ролик не может попасть в батл на сервере и не попасть на экране.
 *
 * Публичность — единственный пропуск в ленту: ролик попадает сюда, только
 * если пати сама поставила `public: true` в медиатеке. Остальное содержимое
 * базы пати наружу не отдаётся.
 */

export const PISKAMER_FEED_PATH = '/api/piskamer/feed'
export const PISKAMER_REACT_PATH = '/api/piskamer/react'
export const PISKAMER_VOTES_FILE = 'data/piskamer/votes.json'

/** Максимум роликов на шесте: четыре пати по одному или две пати по два (2 на 2). */
export const PISKAMER_MAX_CONTENDERS = 4

/** Минимум роликов в батле: два, обязательно от разных пати. */
export const PISKAMER_MIN_CONTENDERS = 2

/** Заявкой может стать публичный ролик не старше трёх суток. */
export const PISKAMER_MAX_VIDEO_AGE_MS = 3 * 24 * 60 * 60 * 1000

/** Сколько реакций один зритель может поставить за один батл (можно все в один ролик). */
export const PISKAMER_MAX_REACTIONS_PER_VOTER = 3

/** Сколько разных зрителей с одного IP-хеша могут голосовать в одном батле. */
export const PISKAMER_MAX_VOTERS_PER_IP = 3

/** Сколько запросов голосования с одного адреса пропускаем за окно. */
export const PISKAMER_RATE_LIMIT = 20
export const PISKAMER_RATE_WINDOW_MS = 60_000

/** Срок жизни подписанного токена зрителя. */
export const PISKAMER_VOTER_TOKEN_TTL_SEC = 30 * 24 * 60 * 60

/** Сколько реакций зритель уже поставил в батле: сумма по всем роликам. */
export function countPiskamerReactions(
  myVotes: Readonly<Record<string, readonly PiskamerReactionKey[]>>,
): number {
  let total = 0
  for (const list of Object.values(myVotes)) total += list.length
  return total
}

export const PISKAMER_REACTION_LIMIT_MESSAGE =
  'Лимит: за батл можно поставить не больше 3 реакций. Сними одну, чтобы поставить другую.'
export const PISKAMER_IP_LIMIT_MESSAGE =
  'С этого адреса уже голосуют трое. Новый голос не принимается — попробуй в следующем батле.'
export const PISKAMER_RATE_LIMIT_MESSAGE = 'Слишком часто. Подожди минуту и попробуй снова.'
export const PISKAMER_TOKEN_INVALID_MESSAGE = 'Сессия зрителя устарела. Обнови страницу.'

/**
 * Набор реакций. Это сатира над пафосом игровых роликов, а не оценка
 * людей: поэтому весь словарь — про ролик, а не про его автора.
 * Иконки реакций рисуются отдельно (свой SVG у страницы, не эмодзи).
 */
export const PISKAMER_REACTIONS = [
  {
    key: 'camshot',
    label: 'Камшот',
    weight: 3,
    hint: '+3. Ролик попал в цель, даже если цель этого не просила.',
  },
  {
    key: 'dick',
    label: 'Член',
    weight: 2,
    hint: '+2. Столько пафоса, что зритель невольно впечатлился.',
  },
  {
    key: 'burp',
    label: 'Рыгачка',
    weight: -1,
    hint: '−1. Смотреть можно, но организм почему-то против.',
  },
  {
    key: 'cringe',
    label: 'Кринж',
    weight: -2,
    hint: '−2. Автор старался. Получилось не совсем то, что планировалось.',
  },
  {
    key: 'clown',
    label: 'Клоун',
    weight: -2,
    hint: '−2. Цирк уехал, а этот ролик остался.',
  },
  {
    key: 'snooze',
    label: 'Скука',
    weight: -3,
    hint: '−3. Даже таймер респавна тикал бы веселее.',
  },
] as const

export type PiskamerReactionKey = (typeof PISKAMER_REACTIONS)[number]['key']

export interface PiskamerReactionDef {
  key: PiskamerReactionKey
  label: string
  /** Вклад реакции в хайп ролика: плюс тянет наверх, минус — на дно. */
  weight: number
  hint: string
}

export const PISKAMER_REACTION_KEYS: PiskamerReactionKey[] = PISKAMER_REACTIONS.map(
  (reaction) => reaction.key,
)

export function isPiskamerReaction(value: unknown): value is PiskamerReactionKey {
  return (
    typeof value === 'string' &&
    (PISKAMER_REACTION_KEYS as readonly string[]).includes(value)
  )
}

export function reactionDef(key: PiskamerReactionKey): PiskamerReactionDef {
  return PISKAMER_REACTIONS.find((reaction) => reaction.key === key) as PiskamerReactionDef
}

/* ------------------------------------------------------------------- счёт */

export type ReactionCounts = Record<PiskamerReactionKey, number>

export function emptyReactionCounts(): ReactionCounts {
  return {
    camshot: 0,
    dick: 0,
    burp: 0,
    cringe: 0,
    clown: 0,
    snooze: 0,
  }
}

/** Приводит счётчики из файла или запроса к шести неотрицательным числам. */
export function normalizeReactionCounts(raw: unknown): ReactionCounts {
  const out = emptyReactionCounts()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  const source = raw as Record<string, unknown>
  for (const key of PISKAMER_REACTION_KEYS) {
    const n = Math.trunc(Number(source[key]))
    out[key] = Number.isFinite(n) && n > 0 ? Math.min(n, 1_000_000_000) : 0
  }
  return out
}

/** Хайп: взвешенная сумма реакций. Именно он решает, кто лидер. */
export function reactionScore(counts: ReactionCounts): number {
  let score = 0
  for (const reaction of PISKAMER_REACTIONS) {
    score += (counts[reaction.key] || 0) * reaction.weight
  }
  return score
}

export function reactionTotal(counts: ReactionCounts): number {
  let total = 0
  for (const reaction of PISKAMER_REACTIONS) total += counts[reaction.key] || 0
  return total
}

/* ------------------------------------------------------------------ ролики */

/** Публичный ролик в том виде, в каком его видят зрители Писькамера. */
export interface PiskamerVideo {
  /** Глобальный ключ ролика: `<partyId>:<id ролика в медиатеке>`. */
  id: string
  youtubeId: string
  title: string
  description?: string
  tags: string[]
  authorName: string
  addedAt: string
  duration?: number
  partyId: string
  partyName: string
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/
const PARTY_ID = /^[A-Za-z0-9_-]{1,80}$/

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

/**
 * Достаёт публичные ролики из базы пати.
 *
 * Всё, что не помечено `public: true`, сюда не попадает — даже если у ролика
 * красивое название и тысяча просмотров. Битые записи пропускаются молча:
 * один старый ролик без ссылки не должен ронять всю ленту.
 */
export function extractPublicVideos(
  partyIdRaw: unknown,
  partyNameRaw: unknown,
  db: unknown,
): PiskamerVideo[] {
  const partyId = typeof partyIdRaw === 'string' ? partyIdRaw.trim() : ''
  if (!PARTY_ID.test(partyId)) return []
  const partyName = text(partyNameRaw, 60) || 'Безымянная пати'
  if (!db || typeof db !== 'object' || Array.isArray(db)) return []
  const media = (db as { media?: unknown }).media
  if (!media || typeof media !== 'object' || Array.isArray(media)) return []
  const videos = (media as { videos?: unknown }).videos
  if (!Array.isArray(videos)) return []

  const byId = new Map<string, PiskamerVideo>()
  for (const raw of videos) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const item = raw as Record<string, unknown>
    if (item.public !== true) continue
    const youtubeId = typeof item.youtubeId === 'string' ? item.youtubeId.trim() : ''
    if (!YOUTUBE_ID.test(youtubeId)) continue
    const title = text(item.title, 120)
    if (!title) continue
    const localId = text(item.id, 120) || youtubeId
    const id = `${partyId}:${localId}`
    if (byId.has(id)) continue

    const added = typeof item.addedAt === 'string' || typeof item.addedAt === 'number'
      ? new Date(item.addedAt)
      : new Date(0)
    if (Number.isNaN(added.getTime())) continue

    const tagSource = Array.isArray(item.tags) ? item.tags : []
    const tags: string[] = []
    for (const tag of tagSource) {
      if (typeof tag !== 'string' || !tag) continue
      if (tags.includes(tag)) continue
      tags.push(tag.slice(0, 24))
      if (tags.length >= 3) break
    }

    const video: PiskamerVideo = {
      id,
      youtubeId,
      title,
      tags,
      authorName: text(item.authorName, 60) || 'Безымянный герой',
      addedAt: added.toISOString(),
      partyId,
      partyName,
    }
    const description = typeof item.description === 'string'
      ? item.description.replace(/\r\n/g, '\n').trim().slice(0, 600)
      : ''
    if (description) video.description = description
    const dur = Math.trunc(Number(item.duration))
    if (Number.isFinite(dur) && dur > 0 && dur <= 86_400) video.duration = dur
    byId.set(id, video)
  }
  return [...byId.values()]
}

/** Убирает повторы по ключу: один и тот же ролик не должен драться сам с собой. */
export function uniquePiskamerVideos<T extends PiskamerVideo>(videos: readonly T[]): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const video of videos) {
    if (!video || typeof video.id !== 'string' || seen.has(video.id)) continue
    seen.add(video.id)
    out.push(video)
  }
  return out
}

/* ------------------------------------------------------------- батл и хеш */

/**
 * Небольшой детерминированный хеш (FNV-1a с перемешиванием).
 *
 * Нужен, чтобы состав батла менялся от даты к дате, но при одном и том же
 * дне был одинаковым у всех: иначе у одного зрителя на ринге были бы одни
 * пати, а у другого — другие, и голоса уходили бы в разные ролики.
 */
export function piskamerHash(input: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  h ^= h >>> 16
  h = Math.imul(h, 2246822507)
  h ^= h >>> 13
  h = Math.imul(h, 3266489909)
  return (h ^ (h >>> 16)) >>> 0
}

/** Фазы игрового дня по Москве. */
export type PiskamerPhase = 'closed' | 'prep' | 'battle' | 'results'

/** Формат схватки на шесте. */
export type PiskamerBattleFormat = 'one-on-one' | 'two-on-two' | 'three-way' | 'four-way'

/** Москва живёт по UTC+3 круглый год, без перевода часов. */
const MSK_OFFSET_MS = 3 * 60 * 60 * 1000

const PHASE_PREP_START_HOUR = 15
const PHASE_BATTLE_START_HOUR = 18
const PHASE_RESULTS_START_HOUR = 23
const PHASE_DAY_END_HOUR = 4

interface MoscowClock {
  year: number
  month: number
  day: number
  hour: number
}

function moscowClock(now: Date): MoscowClock {
  const shifted = new Date(now.getTime() + MSK_OFFSET_MS)
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
  }
}

/** Момент по Москве: `hour` часов указанного дня; dayShift сдвигает день на сутки. */
function moscowMoment(clock: MoscowClock, hour: number, dayShift = 0): Date {
  return new Date(
    Date.UTC(clock.year, clock.month, clock.day + dayShift, hour, 0, 0, 0) - MSK_OFFSET_MS,
  )
}

/**
 * Игровой день: дата вечера батла по Москве.
 *
 * С 04:00 до 23:59 это сегодняшняя дата. С 00:00 до 04:00 ещё идёт вчерашний
 * вечер (показ результатов), поэтому игровой день остаётся вчерашним.
 * С 04:00 до 15:00 клуб закрыт, но это уже день следующего батла.
 */
export function piskamerBattleId(now: Date = new Date()): string {
  const clock = moscowClock(now)
  const dayShift = clock.hour < PHASE_DAY_END_HOUR ? -1 : 0
  return new Date(Date.UTC(clock.year, clock.month, clock.day + dayShift)).toISOString().slice(0, 10)
}

/**
 * Фаза текущего момента по Москве:
 *   04:00–15:00 — closed  (клуб закрыт)
 *   15:00–18:00 — prep    (подготовка батла и заявок)
 *   18:00–23:00 — battle  (голосование)
 *   23:00–04:00 — results (победитель в белых камшотах, остальные в зелёной блевоте)
 */
export function piskamerPhase(now: Date = new Date()): PiskamerPhase {
  const { hour } = moscowClock(now)
  if (hour < PHASE_DAY_END_HOUR) return 'results'
  if (hour < PHASE_PREP_START_HOUR) return 'closed'
  if (hour < PHASE_BATTLE_START_HOUR) return 'prep'
  if (hour < PHASE_RESULTS_START_HOUR) return 'battle'
  return 'results'
}

/** Почему сейчас нельзя голосовать; пустая строка, если голосование открыто. */
export function piskamerVoteBlockedMessage(phase: PiskamerPhase): string {
  switch (phase) {
    case 'prep':
      return 'Голосование ещё не открыто: батл стартует в 18:00 по Москве.'
    case 'results':
      return 'Голосование закрыто в 23:00 по Москве: победитель уже в камшотах.'
    case 'closed':
      return 'Клуб закрыт до 15:00 по Москве, а голосование начнётся в 18:00.'
    default:
      return ''
  }
}

export interface PiskamerSchedule {
  /** Игровой день по Москве: дата вечера батла. */
  battleId: string
  phase: PiskamerPhase
  /** Начало и конец текущей фазы. */
  phaseStartsAt: string
  phaseEndsAt: string
  /** 15:00 МСК — старт подготовки и приёма заявок. */
  prepStartsAt: string
  /** 18:00 МСК — старт голосования. */
  battleStartsAt: string
  /** 23:00 МСК — конец голосования и старт показа результатов. */
  resultsStartsAt: string
  /** 04:00 МСК следующего дня — конец показа и игрового дня. */
  dayEndsAt: string
}

/**
 * Расписание игрового дня по Москве.
 *
 *   04:00–15:00  клуб закрыт
 *   15:00–18:00  подготовка: заявки от пати
 *   18:00–23:00  батл: голосование за ролики на шесте
 *   23:00–04:00  результаты: победившая пати в белых камшотах, остальные в зелёной блевоте
 */
export function piskamerSchedule(now: Date = new Date()): PiskamerSchedule {
  const clock = moscowClock(now)
  const dayShift = clock.hour < PHASE_DAY_END_HOUR ? -1 : 0
  const dayStart = moscowMoment(clock, PHASE_DAY_END_HOUR, dayShift)
  const prepStarts = moscowMoment(clock, PHASE_PREP_START_HOUR, dayShift)
  const battleStarts = moscowMoment(clock, PHASE_BATTLE_START_HOUR, dayShift)
  const resultsStarts = moscowMoment(clock, PHASE_RESULTS_START_HOUR, dayShift)
  const dayEnds = moscowMoment(clock, PHASE_DAY_END_HOUR, dayShift + 1)
  const phase = piskamerPhase(now)
  const [phaseStart, phaseEnd] =
    phase === 'closed'
      ? [dayStart, prepStarts]
      : phase === 'prep'
        ? [prepStarts, battleStarts]
        : phase === 'battle'
          ? [battleStarts, resultsStarts]
          : [resultsStarts, dayEnds]
  return {
    battleId: piskamerBattleId(now),
    phase,
    phaseStartsAt: phaseStart.toISOString(),
    phaseEndsAt: phaseEnd.toISOString(),
    prepStartsAt: prepStarts.toISOString(),
    battleStartsAt: battleStarts.toISOString(),
    resultsStartsAt: resultsStarts.toISOString(),
    dayEndsAt: dayEnds.toISOString(),
  }
}

export function piskamerBattleFormatLabel(format: PiskamerBattleFormat): string {
  switch (format) {
    case 'one-on-one':
      return '1 на 1'
    case 'two-on-two':
      return '2 на 2'
    case 'three-way':
      return '3 пати'
    case 'four-way':
      return '4 пати'
  }
}

function seededPartyVideoScore(video: PiskamerVideo, battleId: string): number {
  return piskamerHash(`${battleId}|video|${video.id}|${video.youtubeId}`)
}

export interface PiskamerLineup<T extends PiskamerVideo> {
  format: PiskamerBattleFormat
  /** Ролики в порядке выхода на шест; в 2×2 пати чередуются. */
  videos: T[]
  /** Пати-участницы без повторов. */
  partyIds: string[]
}

export interface PiskamerLineupOptions {
  /** Кто уже попадал в батлы: id ролика → игровой день. */
  participated?: Record<string, string>
  /** Момент отбора: ролики старше трёх суток в заявки не попадают. */
  now?: Date
  /** Максимум роликов на шесте. */
  max?: number
}

/**
 * Можно ли ролику быть заявкой на батл этого дня.
 *
 * Публичный ролик подходит, если он не старше трёх суток и ещё не участвовал
 * в батлах. Исключение — ролик, уже выбранный в состав этого же дня: он
 * остаётся в нём до конца дня, даже если перевалил за три дня.
 */
export function isPiskamerVideoEligible(
  video: Pick<PiskamerVideo, 'id' | 'addedAt'>,
  battleId: string,
  options: { participated?: Record<string, string>; now?: Date } = {},
): boolean {
  const day = options.participated?.[video.id]
  if (day) return day === battleId
  const added = Date.parse(video.addedAt)
  if (!Number.isFinite(added)) return false
  const now = options.now ?? new Date()
  return now.getTime() - added <= PISKAMER_MAX_VIDEO_AGE_MS
}

/**
 * Алгоритм отбора на шест.
 *
 *   1. В заявки попадают только публичные ролики не старше трёх суток,
 *      которые ещё не участвовали в батлах.
 *   2. Заявки делятся по пати; внутри пати детерминированный хеш от даты
 *      сортирует ролики, пати сортируются таким же хешем.
 *   3. Форматы:
 *      - 2 на 2: ровно две пати, и у каждой есть хотя бы по два ролика;
 *      - 3 пати / 4 пати: по одному ролику от каждой;
 *      - 1 на 1: две пати по одному ролику.
 *
 * Если подходящих заявок меньше чем от двух пати, раунд пропускается: null.
 * Никаких любимчиков и ручного выбора: состав каждый день перетасовывается.
 */
export function pickPiskamerLineup<T extends PiskamerVideo>(
  videos: readonly T[],
  battleId: string,
  options: PiskamerLineupOptions = {},
): PiskamerLineup<T> | null {
  const byParty = new Map<string, T[]>()
  for (const video of uniquePiskamerVideos(videos)) {
    if (
      !isPiskamerVideoEligible(video, battleId, {
        participated: options.participated,
        now: options.now,
      })
    ) {
      continue
    }
    const list = byParty.get(video.partyId)
    if (list) list.push(video)
    else byParty.set(video.partyId, [video])
  }

  const parties = [...byParty.entries()]
    .map(([partyId, list]) => ({
      partyId,
      sorted: [...list].sort(
        (a, b) =>
          seededPartyVideoScore(b, battleId) - seededPartyVideoScore(a, battleId) ||
          b.addedAt.localeCompare(a.addedAt) ||
          a.id.localeCompare(b.id),
      ),
      seed: piskamerHash(`${battleId}|party|${partyId}`),
    }))
    .sort((a, b) => b.seed - a.seed || a.partyId.localeCompare(b.partyId))

  const max = options.max ?? PISKAMER_MAX_CONTENDERS
  const limit = Math.min(PISKAMER_MAX_CONTENDERS, Math.max(0, Math.floor(max)))
  if (limit < PISKAMER_MIN_CONTENDERS || parties.length < PISKAMER_MIN_CONTENDERS) return null

  if (limit >= 4 && parties.length === 2 && parties.every((party) => party.sorted.length >= 2)) {
    const [first, second] = parties
    return {
      format: 'two-on-two',
      videos: [first.sorted[0], second.sorted[0], first.sorted[1], second.sorted[1]],
      partyIds: [first.partyId, second.partyId],
    }
  }

  const chosen = parties.slice(0, limit)
  const format: PiskamerBattleFormat =
    chosen.length === 2 ? 'one-on-one' : chosen.length === 3 ? 'three-way' : 'four-way'
  return {
    format,
    videos: chosen.map((party) => party.sorted[0]),
    partyIds: chosen.map((party) => party.partyId),
  }
}

/** Ролики на шесте без формата: удобно для проверки «участвует ли ролик в батле». */
export function pickPiskamerContenders<T extends PiskamerVideo>(
  videos: readonly T[],
  battleId: string,
  options: PiskamerLineupOptions = {},
): T[] {
  return pickPiskamerLineup(videos, battleId, options)?.videos ?? []
}

/* --------------------------------------------------------------- голоса */

export interface PiskamerBattleState {
  /** Счётчики текущего батла: id ролика → реакции. */
  votes: Record<string, ReactionCounts>
  /** Бюллетени: ключ зрителя → id ролика → выбранные реакции. */
  ballots: Record<string, Record<string, PiskamerReactionKey[]>>
  /**
   * Ключи зрителей, голосовавших в этом батле: ключ зрителя → хеш IP.
   * Нужно только для мягкого лимита «не больше N зрителей с одного адреса».
   */
  voters?: Record<string, string>
}

export interface PiskamerVoteState {
  version: 1
  /** Хайп за всё время: id ролика → реакции. Доска почёта живёт по нему. */
  totals: Record<string, ReactionCounts>
  /** Батлы по датам. Старые чистятся, чтобы файл не пух. */
  battles: Record<string, PiskamerBattleState>
  /**
   * Ролики, попавшие в состав батла: id ролика → игровой день.
   * Хранится бессрочно: по нему отсеиваются будущие заявки и блокируется
   * удаление ролика из кинозала пати.
   */
  participated: Record<string, string>
}

export function emptyPiskamerVoteState(): PiskamerVoteState {
  return { version: 1, totals: {}, battles: {}, participated: {} }
}

/**
 * Запоминает ролики, попавшие в состав батла. Возвращает true, если список
 * участников пополнился (значит, состояние стоит сохранить).
 */
export function markPiskamerLineup(
  state: PiskamerVoteState,
  battleId: string,
  videos: readonly Pick<PiskamerVideo, 'id'>[],
): boolean {
  const day = validKey(battleId, 40)
  if (!day) return false
  let changed = false
  for (const video of videos) {
    const id = validKey(video?.id)
    if (!id) continue
    if (!state.participated[id]) {
      state.participated[id] = day
      changed = true
    }
  }
  return changed
}

function validKey(value: unknown, max = 160): string {
  if (typeof value !== 'string') return ''
  const v = value.trim()
  if (!v || v.length > max) return ''
  return v
}

/** Приводит файл голосов к безопасному виду: мусор из файла не должен ломать батл. */
export function normalizePiskamerVoteState(raw: unknown): PiskamerVoteState {
  const out = emptyPiskamerVoteState()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  const source = raw as Record<string, unknown>

  if (source.totals && typeof source.totals === 'object' && !Array.isArray(source.totals)) {
    for (const [videoId, counts] of Object.entries(source.totals as Record<string, unknown>)) {
      const key = validKey(videoId)
      if (!key) continue
      const clean = normalizeReactionCounts(counts)
      if (reactionTotal(clean) > 0) out.totals[key] = clean
    }
  }

  if (
    source.participated &&
    typeof source.participated === 'object' &&
    !Array.isArray(source.participated)
  ) {
    for (const [videoId, rawDay] of Object.entries(
      source.participated as Record<string, unknown>,
    )) {
      const key = validKey(videoId)
      const day = validKey(rawDay, 40)
      if (key && day) out.participated[key] = day
    }
  }

  if (source.battles && typeof source.battles === 'object' && !Array.isArray(source.battles)) {
    for (const [battleId, rawBattle] of Object.entries(
      source.battles as Record<string, unknown>,
    )) {
      const bId = validKey(battleId, 40)
      if (!bId || !rawBattle || typeof rawBattle !== 'object' || Array.isArray(rawBattle)) {
        continue
      }
      const battleRaw = rawBattle as Record<string, unknown>
      const battle: PiskamerBattleState = { votes: {}, ballots: {} }
      if (
        battleRaw.votes &&
        typeof battleRaw.votes === 'object' &&
        !Array.isArray(battleRaw.votes)
      ) {
        for (const [videoId, counts] of Object.entries(
          battleRaw.votes as Record<string, unknown>,
        )) {
          const key = validKey(videoId)
          if (!key) continue
          const clean = normalizeReactionCounts(counts)
          if (reactionTotal(clean) > 0) battle.votes[key] = clean
        }
      }
      if (
        battleRaw.ballots &&
        typeof battleRaw.ballots === 'object' &&
        !Array.isArray(battleRaw.ballots)
      ) {
        for (const [voterKey, rawBallot] of Object.entries(
          battleRaw.ballots as Record<string, unknown>,
        )) {
          const vKey = validKey(voterKey, 80)
          if (!vKey || !rawBallot || typeof rawBallot !== 'object' || Array.isArray(rawBallot)) {
            continue
          }
          const ballot: Record<string, PiskamerReactionKey[]> = {}
          for (const [videoId, rawList] of Object.entries(
            rawBallot as Record<string, unknown>,
          )) {
            const key = validKey(videoId)
            if (!key || !Array.isArray(rawList)) continue
            const list: PiskamerReactionKey[] = []
            for (const reaction of rawList) {
              if (isPiskamerReaction(reaction) && !list.includes(reaction)) list.push(reaction)
            }
            if (list.length) ballot[key] = list
          }
          if (Object.keys(ballot).length) battle.ballots[vKey] = ballot
        }
      }
      if (
        battleRaw.voters &&
        typeof battleRaw.voters === 'object' &&
        !Array.isArray(battleRaw.voters)
      ) {
        const voters: Record<string, string> = {}
        for (const [voterKey, rawIpKey] of Object.entries(
          battleRaw.voters as Record<string, unknown>,
        )) {
          const vKey = validKey(voterKey, 80)
          const ipKey = validKey(rawIpKey, 80)
          if (vKey && ipKey) voters[vKey] = ipKey
        }
        if (Object.keys(voters).length) battle.voters = voters
      }
      if (
        reactionTotalEntries(battle.votes) > 0 ||
        Object.keys(battle.ballots).length > 0 ||
        Object.keys(battle.voters ?? {}).length > 0
      ) {
        out.battles[bId] = battle
      }
    }
  }

  return out
}

function reactionTotalEntries(votes: Record<string, ReactionCounts>): number {
  let total = 0
  for (const counts of Object.values(votes)) total += reactionTotal(counts)
  return total
}

export interface PiskamerVoteInput {
  battleId: string
  videoId: string
  reaction: PiskamerReactionKey
  /** Уже хешированный ключ зрителя (из подписанного токена): сырой id в файл не пишем. */
  voterKey: string
}

export interface PiskamerVoteResult {
  /** true — реакция добавлена, false — снята повторным нажатием. */
  voted: boolean
  myVotes: Record<string, PiskamerReactionKey[]>
}

export interface PiskamerVoteOptions {
  keepBattles?: number
  /** Хеш IP зрителя для мягкого лимита «не больше N зрителей с адреса». */
  ipKey?: string
  /** Сколько реакций можно поставить за батл (по умолчанию 3). */
  maxReactions?: number
  /** Сколько разных зрителей с одного IP-хеша пускаем в батл (по умолчанию 3). */
  maxVotersPerIp?: number
}

/** HTTP-статус ошибки голосования: 429 у лимитов частоты и адреса, иначе 400. */
export function piskamerErrorStatus(error: unknown): number {
  const status =
    error && typeof error === 'object' ? (error as { status?: unknown }).status : undefined
  return typeof status === 'number' && status >= 400 && status < 600 ? status : 400
}

function piskamerVoteError(message: string, status = 400): Error {
  const error = new Error(message) as Error & { status?: number }
  error.status = status
  return error
}

/**
 * Ставит или снимает реакцию. Один зритель может поставить ролику каждую
 * реакцию по разу, но всего за батл — не больше трёх реакций (хоть три
 * одному ролику, хоть по одной трём); повторное нажатие снимает реакцию и
 * освобождает место. Голос учитывается и в текущем батле, и в общем хайпе.
 * Если передан ipKey, с одного адреса пускаем не больше трёх разных
 * зрителей за батл — лишние получают ошибку 429.
 */
export function applyPiskamerVote(
  state: PiskamerVoteState,
  input: PiskamerVoteInput,
  options: PiskamerVoteOptions = {},
): PiskamerVoteResult {
  const battleId = validKey(input.battleId, 40)
  const videoId = validKey(input.videoId)
  const voterKey = validKey(input.voterKey, 80)
  if (!battleId || !videoId || !voterKey) throw new Error('Не хватает данных для голоса')
  if (!isPiskamerReaction(input.reaction)) throw new Error('Неизвестная реакция')

  const battle = state.battles[battleId] ?? { votes: {}, ballots: {} }
  const reaction = input.reaction
  const ballot = battle.ballots[voterKey] ?? {}
  const list = [...(ballot[videoId] ?? [])]
  const index = list.indexOf(reaction)
  const voted = index === -1

  if (voted) {
    const limit = Math.max(
      1,
      Math.floor(options.maxReactions ?? PISKAMER_MAX_REACTIONS_PER_VOTER),
    )
    let used = 0
    for (const reactions of Object.values(ballot)) used += reactions.length
    if (used >= limit) throw piskamerVoteError(PISKAMER_REACTION_LIMIT_MESSAGE)
  }

  const ipKey = validKey(options.ipKey, 80)
  if (ipKey) {
    const voters = battle.voters ?? {}
    if (!voters[voterKey]) {
      const limit = Math.max(1, Math.floor(options.maxVotersPerIp ?? PISKAMER_MAX_VOTERS_PER_IP))
      let sameIp = 0
      for (const value of Object.values(voters)) if (value === ipKey) sameIp += 1
      if (sameIp >= limit) throw piskamerVoteError(PISKAMER_IP_LIMIT_MESSAGE, 429)
    }
  }

  // Все проверки пройдены — только теперь меняем состояние.
  state.battles[battleId] = battle
  if (voted) list.push(reaction)
  else list.splice(index, 1)
  const nextBallot = { ...ballot }
  if (list.length) nextBallot[videoId] = list
  else delete nextBallot[videoId]
  if (Object.keys(nextBallot).length) battle.ballots[voterKey] = nextBallot
  else delete battle.ballots[voterKey]
  if (ipKey) {
    const voters = battle.voters ?? (battle.voters = {})
    if (!voters[voterKey]) voters[voterKey] = ipKey
  }

  const battleVotes = normalizeReactionCounts(battle.votes[videoId])
  const totals = normalizeReactionCounts(state.totals[videoId])
  const delta = voted ? 1 : -1
  battleVotes[reaction] = Math.max(0, battleVotes[reaction] + delta)
  totals[reaction] = Math.max(0, totals[reaction] + delta)
  if (reactionTotal(battleVotes) > 0) battle.votes[videoId] = battleVotes
  else delete battle.votes[videoId]
  if (reactionTotal(totals) > 0) state.totals[videoId] = totals
  else delete state.totals[videoId]

  pruneOldBattles(state, battleId, Math.max(1, Math.floor(options.keepBattles ?? 2)))

  const myVotes: Record<string, PiskamerReactionKey[]> = {}
  const own = battle.ballots[voterKey] ?? {}
  for (const [id, reactions] of Object.entries(own)) myVotes[id] = [...reactions]
  return { voted, myVotes }
}

function pruneOldBattles(state: PiskamerVoteState, current: string, keep: number): void {
  const ids = Object.keys(state.battles).sort()
  if (ids.length <= keep) return
  const older = ids.filter((id) => id !== current).sort()
  const save = new Set([current, ...older.slice(-(keep - 1))])
  for (const id of ids) {
    if (!save.has(id)) delete state.battles[id]
  }
}

/* ------------------------------------------------------------------- лента */

export interface PiskamerFeedVideo extends PiskamerVideo {
  allTime: ReactionCounts
  allTimeScore: number
  allTimeVotes: number
  /** Участие в батлах: current — в составе текущего дня, passed — уже прошёл батл. */
  battleStatus: 'current' | 'passed' | null
  /** Игровой день, в который ролик попал в батл; null — ещё не попадал. */
  battleId: string | null
  /** Ролик подходит в заявки: не старше трёх суток и ещё не участвовал в батле. */
  eligible: boolean
}

export interface PiskamerContender extends PiskamerFeedVideo {
  /** Реакции именно текущего батла: голосовать можно с 18:00 до 23:00 по Москве. */
  votes: ReactionCounts
  score: number
  voteCount: number
}

export interface PiskamerBattleFeed {
  id: string
  /** Формат схватки; null, если раунд пропущен. */
  format: PiskamerBattleFormat | null
  /** Раунд пропущен: публичных роликов меньше чем от двух разных пати. */
  skipped: boolean
  /** Почему раунд пропущен; null, если состав есть. */
  skipReason: string | null
  /** 18:00 МСК — старт голосования. */
  startsAt: string
  /** 23:00 МСК — конец голосования. */
  endsAt: string
  /** 04:00 МСК следующего дня — конец показа результатов. */
  resultsUntil: string
  /** Лидер идёт первым; при равенстве — в порядке детерминированной тасовки. */
  contenders: PiskamerContender[]
  totalVotes: number
  /** null, пока в батле нет ни одного голоса: корону никто не заслужил. */
  leaderId: string | null
  /**
   * Победившая пати в фазе results. null, если победителя нет: никто не
   * голосовал или у всех участников хайп отрицательный.
   */
  winnerPartyId: string | null
  /** Пати, уходящие в зелёную блевоту в фазе results. */
  loserPartyIds: string[]
}

export interface PiskamerFeed {
  phase: PiskamerPhase
  schedule: PiskamerSchedule
  battle: PiskamerBattleFeed
  /** Доска почёта: все публичные ролики по общему хайпу за всё время. */
  hall: PiskamerFeedVideo[]
  /** Все ролики, попавшие в батлы: id ролика → игровой день. */
  participated: Record<string, string>
  publicCount: number
  partyCount: number
  myVotes: Record<string, PiskamerReactionKey[]>
  /** Подписанный токен зрителя: сервер выдаёт его или подтверждает присланный. */
  voterToken?: string
  generatedAt: string
  demo?: boolean
}

/** Ответ на нажатие реакции: что случилось и лента уже с новыми счётчиками. */
export interface PiskamerReactResponse {
  voted: boolean
  reaction: PiskamerReactionKey
  videoId: string
  feed: PiskamerFeed
}

/** Сортировка претендентов: хайп, затем число реакций, затем порядок тасовки. */
export function rankPiskamerContenders<T extends { score: number; voteCount: number }>(
  contenders: readonly T[],
): T[] {
  return contenders
    .map((item, index) => ({ item, index }))
    .sort(
      (a, b) =>
        b.item.score - a.item.score ||
        b.item.voteCount - a.item.voteCount ||
        a.index - b.index,
    )
    .map((row) => row.item)
}

export interface BuildPiskamerFeedParams {
  videos: readonly PiskamerVideo[]
  state: PiskamerVoteState
  now?: Date
  voterKey?: string
  /** Токен зрителя, который сервер выдал или подтвердил для этого запроса. */
  voterToken?: string
  demo?: boolean
}

/**
 * Собирает публичную ленту: фазу дня, батл на шесте, доску почёта и голоса зрителя.
 *
 * Функция ничего не пишет и не меняет state — её можно звать на каждый
 * запрос и в проверках. Батл есть всегда (даже если раунд пропущен — тогда
 * `skipped: true`), чтобы странице не приходилось угадывать фазу по null.
 */
export function buildPiskamerFeed({
  videos,
  state,
  now = new Date(),
  voterKey,
  voterToken,
  demo,
}: BuildPiskamerFeedParams): PiskamerFeed {
  const unique = uniquePiskamerVideos(videos)
  const schedule = piskamerSchedule(now)
  const battleId = schedule.battleId
  const phase = schedule.phase
  const participated = state.participated ?? {}
  // Голоса батла имеют смысл только в голосовании и показе результатов:
  // до 18:00 и после 04:00 в файле может лежать вчерашняя или демо-заготовка.
  const battleState =
    phase === 'battle' || phase === 'results' ? state.battles[battleId] : undefined
  const lineup = pickPiskamerLineup(unique, battleId, { participated, now })
  const eligibleIds = new Set(
    unique
      .filter((video) => isPiskamerVideoEligible(video, battleId, { participated, now }))
      .map((video) => video.id),
  )
  const lineupIds = new Set((lineup?.videos ?? []).map((video) => video.id))
  // Состав выходит на шест с 15:00 до 04:00; в закрытой фазе дня ещё нет.
  const activeLineup = phase !== 'closed'
  const eligibleVideos = unique.filter((video) => eligibleIds.has(video.id))

  const hall: PiskamerFeedVideo[] = unique.map((video) => {
    const allTime = normalizeReactionCounts(state.totals[video.id])
    const day = participated[video.id] ?? null
    const battleStatus: 'current' | 'passed' | null =
      activeLineup && lineupIds.has(video.id) ? 'current' : day ? 'passed' : null
    return {
      ...video,
      allTime,
      allTimeScore: reactionScore(allTime),
      allTimeVotes: reactionTotal(allTime),
      battleStatus,
      battleId: day,
      eligible: eligibleIds.has(video.id),
    }
  })
  hall.sort(
    (a, b) =>
      b.allTimeScore - a.allTimeScore ||
      b.allTimeVotes - a.allTimeVotes ||
      b.addedAt.localeCompare(a.addedAt) ||
      a.id.localeCompare(b.id),
  )

  const base = (lineup?.videos ?? []).map((video) => {
    const hallRow = hall.find((row) => row.id === video.id)!
    const votes = normalizeReactionCounts(battleState?.votes[video.id])
    return {
      ...hallRow,
      votes,
      score: reactionScore(votes),
      voteCount: reactionTotal(votes),
    }
  })
  const contenders = rankPiskamerContenders(base)
  const totalVotes = contenders.reduce((sum, row) => sum + row.voteCount, 0)
  const leader = totalVotes > 0 && contenders.length ? contenders[0] : null
  const leaderId = leader ? leader.id : null
  // Корона и победа — только при положительном хайпе лидера. Если у всех
  // участников хайп отрицательный (или нулевой), победителя нет и все в блевоте.
  const winnerPartyId = phase === 'results' && leader && leader.score > 0 ? leader.partyId : null
  const partyIds = lineup?.partyIds ?? []
  const loserPartyIds =
    phase === 'results' ? partyIds.filter((partyId) => partyId !== winnerPartyId) : []

  let skipReason: string | null = null
  if (!lineup) {
    if (unique.length === 0) {
      skipReason = 'Нет ни одного публичного ролика.'
    } else if (eligibleVideos.length === 0) {
      skipReason = 'Заявок нет: все публичные ролики уже участвовали в батлах или старше трёх дней.'
    } else if (new Set(eligibleVideos.map((video) => video.partyId)).size < 2) {
      skipReason = 'Заявки есть только у одной пати — нужна хотя бы ещё одна.'
    } else {
      skipReason = 'В заявках нет роликов от двух разных пати.'
    }
  }

  const battle: PiskamerBattleFeed = {
    id: battleId,
    format: lineup?.format ?? null,
    skipped: !lineup,
    skipReason,
    startsAt: schedule.battleStartsAt,
    endsAt: schedule.resultsStartsAt,
    resultsUntil: schedule.dayEndsAt,
    contenders,
    totalVotes,
    leaderId,
    winnerPartyId,
    loserPartyIds,
  }

  const myVotes: Record<string, PiskamerReactionKey[]> = {}
  if (voterKey && battleState?.ballots[voterKey]) {
    for (const [videoId, reactions] of Object.entries(battleState.ballots[voterKey])) {
      myVotes[videoId] = [...reactions]
    }
  }

  const feed: PiskamerFeed = {
    phase,
    schedule,
    battle,
    hall,
    participated: { ...participated },
    publicCount: unique.length,
    partyCount: new Set(unique.map((video) => video.partyId)).size,
    myVotes,
    generatedAt: now.toISOString(),
  }
  if (voterToken) feed.voterToken = voterToken
  if (demo) feed.demo = true
  return feed
}

/* ------------------------------------------------------------------ зритель */

const VOTER_ID = /^[A-Za-z0-9_-]{8,80}$/

/** Проверка анонимного id зрителя, который браузер хранит у себя. */
export function isValidPiskamerVoter(value: unknown): value is string {
  return typeof value === 'string' && VOTER_ID.test(value)
}

/**
 * Хеш анонимного id зрителя. В файле голосов лежит только он: сам id —
 * случайная строка из браузера, но и её незачем хранить в публичном
 * репозитории.
 */
export async function piskamerVoterKey(voterId: string): Promise<string> {
  const bytes = new TextEncoder().encode('piskamer:voter:' + voterId)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const view = new Uint8Array(digest)
  let hex = ''
  for (let i = 0; i < 12; i++) hex += view[i].toString(16).padStart(2, '0')
  return hex
}

/* ------------------------------------------- токен зрителя и лимиты */

export interface PiskamerVoterToken {
  token: string
  id: string
  /** ISO-время, до которого токен действителен. */
  expiresAt: string
}

const VOTER_TOKEN_RE = /^v1\.([a-f0-9]{16,64})\.(\d{9,12})\.([a-f0-9]{32})$/

function toHex(bytes: Uint8Array): string {
  let hex = ''
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0')
  return hex
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message))
  return toHex(new Uint8Array(signature))
}

function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/**
 * Выдаёт подписанный токен зрителя: `v1.<id>.<exp>.<подпись>`.
 *
 * Подпись — HMAC-SHA256 секретом сервера, поэтому клиент не может просто
 * придумать себе новый id зрителя: токен либо выдан сервером, либо не
 * пройдёт проверку.
 */
export async function issuePiskamerVoterToken(
  secret: string,
  now: Date = new Date(),
  ttlSec: number = PISKAMER_VOTER_TOKEN_TTL_SEC,
): Promise<PiskamerVoterToken> {
  const bytes = new Uint8Array(12)
  crypto.getRandomValues(bytes)
  const id = toHex(bytes)
  const exp = Math.floor(now.getTime() / 1000) + Math.max(60, Math.floor(ttlSec))
  const signature = (await hmacSha256Hex(secret, `piskamer:voter:v1:${id}:${exp}`)).slice(0, 32)
  return {
    token: `v1.${id}.${exp}.${signature}`,
    id,
    expiresAt: new Date(exp * 1000).toISOString(),
  }
}

/** Проверяет подпись и срок токена зрителя; при ошибке возвращает null. */
export async function verifyPiskamerVoterToken(
  token: unknown,
  secret: string,
  now: Date = new Date(),
): Promise<{ id: string; expiresAt: string } | null> {
  if (typeof token !== 'string') return null
  const match = VOTER_TOKEN_RE.exec(token.trim())
  if (!match) return null
  const id = match[1]
  const exp = Number(match[2])
  const signature = match[3]
  if (!Number.isFinite(exp) || exp * 1000 <= now.getTime()) return null
  const expected = (await hmacSha256Hex(secret, `piskamer:voter:v1:${id}:${exp}`)).slice(0, 32)
  if (!safeEqualHex(signature, expected)) return null
  return { id, expiresAt: new Date(exp * 1000).toISOString() }
}

/**
 * Хеш адреса для мягкого лимита голосов: HMAC с секретом сервера от IP и
 * игрового дня. Сырой IP в файл голосов не попадает.
 */
export async function piskamerIpKey(secret: string, battleId: string, ip: string): Promise<string> {
  const full = await hmacSha256Hex(secret, `piskamer:ip:v1:${battleId}:${ip}`)
  return full.slice(0, 24)
}

/**
 * Скользящее окно частоты запросов: true — запрос можно пропустить,
 * false — лимит исчерпан. Карта живёт в памяти изолята или процесса.
 */
export function hitPiskamerRateLimit(
  store: Map<string, number[]>,
  key: string,
  nowMs: number,
  limit: number = PISKAMER_RATE_LIMIT,
  windowMs: number = PISKAMER_RATE_WINDOW_MS,
): boolean {
  const cutoff = nowMs - windowMs
  const recent = (store.get(key) ?? []).filter((stamp) => stamp > cutoff)
  if (recent.length >= limit) {
    store.set(key, recent)
    return false
  }
  recent.push(nowMs)
  store.set(key, recent)
  if (store.size > 2000) {
    for (const [entryKey, stamps] of store) {
      if (!stamps.length || stamps[stamps.length - 1] <= cutoff) store.delete(entryKey)
    }
  }
  return true
}
