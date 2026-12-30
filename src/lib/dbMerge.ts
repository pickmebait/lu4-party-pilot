/**
 * Трёхстороннее слияние базы пати.
 *
 * Зачем это нужно. Правки лежат одним документом, и пока один человек правит
 * расписание, другой может сменить уровень персонажа. Обычное сохранение в
 * такой момент упирается в «в пати уже другое»: клиент видит чужую версию, но
 * не знает, что из неё уже есть у него, а что он менял сам. Человеку
 * приходится выбирать целиком — потерять свою правку или перетереть чужую.
 *
 * Здесь сравниваются три версии: та, от которой человек начал править
 * (основа), его текущая и серверная. Изменения обеих сторон накладываются
 * друг на друга. Если они не пересекаются, база собирается сама; если
 * пересекаются — возвращается список мест, и решение остаётся за человеком.
 *
 * Слияние намеренно осторожное: лучше показать выбор, чем молча потерять
 * чужую правку. Поэтому незнакомые массивы без ключей и поля, изменённые с
 * двух сторон по-разному, считаются конфликтом.
 */
import type {
  Db,
  MarketPriceEntry,
  MarketState,
  MediaState,
  MediaVideo,
  RaidAccount,
  RaidKill,
  RaidKillDrop,
  RaidsState,
  TalentPreset,
  TokenTimezone,
} from '@/types'
import { MAX_ARMOR_SETS, MAX_WEAPON_SETS, SLOT_KEYS, TALENT_PRESETS } from '@/types'
import { TALENT_KINDS, characterTalentPoints, presetSpentPoints } from './talents'
import { normalizeMedia } from './media'

/** Ячейки экипировки: место в массиве — номер ячейки, а не элемент множества. */
const ЯЧЕЙКИ = new Set<string>(SLOT_KEYS)

export interface ИтогСлиянияБазы {
  /** Собранная база. При конфликте — серверная версия без изменений. */
  db: Db
  /** Пути, которые не удалось слить. Пусто — слияние прошло целиком. */
  конфликты: string[]
}

/** Значение, которого в объекте быть не должно. */
const УДАЛИТЬ = Symbol('удалить')
type Значение = unknown | typeof УДАЛИТЬ

/** Поля-время: если обе стороны их меняли, берём более позднее. */
const ТАЙМСТЕМПЫ = new Set(['updatedAt', 'готовоAt', 'rejectedAt'])

function этоОбъект(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function примитив(value: unknown): boolean {
  return value === null || ['string', 'number', 'boolean'].includes(typeof value)
}

/**
 * Глубокое равенство без учёта порядка ключей.
 *
 * JSON.stringify здесь не годится: после слияния порядок ключей может
 * отличаться, а данные те же. Ложное «изменилось» на пустом месте привело бы
 * к лишним конфликтам.
 */
function равно(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== typeof b) return false
  if (a === null || b === null) return false

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i += 1) {
      if (!равно(a[i], b[i])) return false
    }
    return true
  }

  if (typeof a === 'object') {
    const ключиA = Object.keys(a as object)
    const ключиB = Object.keys(b as object)
    if (ключиA.length !== ключиB.length) return false
    for (const ключ of ключиA) {
      if (!(ключ in (b as object))) return false
      if (!равно((a as Record<string, unknown>)[ключ], (b as Record<string, unknown>)[ключ])) {
        return false
      }
    }
    return true
  }

  return false
}

/** Копия базы без служебных меток: их ставит сервер, спорить о них нечего. */
function безМеток(db: Db): Record<string, unknown> {
  const копия = structuredClone(db) as unknown as Record<string, unknown>
  delete копия.updatedAt
  delete копия.updatedBy
  return копия
}

/**
 * Запись истории цен, которую можно хранить и показывать.
 *
 * Те же правила, что у `normalizeMarket`: цена и время — числа, id — строка.
 * Битые записи отбрасываются, а не исправляются: выдуманная цена в истории
 * хуже, чем пропущенная.
 */
function живаяЦена(entry: unknown): entry is MarketPriceEntry {
  return (
    этоОбъект(entry) &&
    typeof entry.id === 'string' &&
    entry.id !== '' &&
    Number.isFinite(Number(entry.price)) &&
    Number(entry.price) >= 1 &&
    Number.isFinite(Number(entry.at)) &&
    Number(entry.at) > 0
  )
}

/**
 * Сливает историю цен одного предмета.
 *
 * Записи неизменяемы и различаются id, поэтому цена, добавленная другим
 * человеком, дописывается к своей, а не спорит за место в массиве. При
 * неизвестной основе удаление не отличить от чужого добавления: остаётся
 * серверная история плюс свои записи, которых она ещё не знает.
 *
 * Порядок всегда от старой цены к новой: на него опираются график и
 * подпись «последнее», а не только порядок прихода записей.
 */
function слитьЦены(
  было: unknown[],
  моё: unknown[],
  чужое: unknown[],
  вБазе: boolean,
  путь: string,
  конфликты: string[],
): MarketPriceEntry[] {
  let итог: unknown[]

  if (равно(моё, было)) итог = чужое
  else if (равно(чужое, было)) итог = моё
  else if (!вБазе) {
    const known = new Set(
      чужое
        .filter(этоОбъект)
        .map((entry) => entry.id)
        .filter((id): id is string => typeof id === 'string'),
    )
    итог = чужое.concat(
      моё.filter(
        (entry) =>
          !этоОбъект(entry) ||
          typeof entry.id !== 'string' ||
          !known.has(entry.id),
      ),
    )
  } else {
    итог = слитьПоКлючу(
      было,
      моё,
      чужое,
      путь,
      (entry) => (этоОбъект(entry) && typeof entry.id === 'string' ? entry.id : null),
      конфликты,
    )
  }

  return итог.filter(живаяЦена).sort((a, b) => a.at - b.at)
}

/**
 * Сливает только рынок: цены и избранное.
 *
 * Нужен при сохранении токеном персонажа: он вправе менять рынок наравне с
 * мастером, но остальную базу берёт с сервера. Основа может быть неизвестна —
 * тогда истории цен складываются по id записи.
 */
export function слитьРынок(
  база: MarketState | null | undefined,
  моя: MarketState | null | undefined,
  сервер: MarketState | null | undefined,
): MarketState {
  const пусто: MarketState = { prices: {}, favorites: [] }
  const б = база && typeof база === 'object' ? база : пусто
  const м = моя && typeof моя === 'object' ? моя : пусто
  const с = сервер && typeof сервер === 'object' ? сервер : пусто

  const prices: Record<string, MarketPriceEntry[]> = {}
  const ключи = new Set([
    ...Object.keys(б.prices ?? {}),
    ...Object.keys(м.prices ?? {}),
    ...Object.keys(с.prices ?? {}),
  ])

  for (const ключ of ключи) {
    const вБазе = Boolean(б.prices && ключ in б.prices)
    const было = Array.isArray(б.prices?.[ключ]) ? б.prices[ключ] : []
    const моё = Array.isArray(м.prices?.[ключ]) ? м.prices[ключ] : []
    const чужое = Array.isArray(с.prices?.[ключ]) ? с.prices[ключ] : []

    const итог = слитьЦены(было, моё, чужое, вБазе, `market.prices.${ключ}`, [])
    if (итог.length) prices[ключ] = итог
  }

  const favorites = слитьМножество(
    Array.isArray(б.favorites) ? б.favorites : [],
    Array.isArray(м.favorites) ? м.favorites : [],
    Array.isArray(с.favorites) ? с.favorites : [],
  ).filter((id): id is number => typeof id === 'number')

  return { prices, favorites }
}

/**
 * Слияние медиатеки: ролики складываются по id, а поля одного ролика —
 * по отдельности.
 *
 * Ролики общие для пати, их добавляют и мастер, и токены персонажей. Если
 * один поправил название, а другой отметил ролик просмотренным или поменял
 * «публичный», это не спор: изменения касаются разных полей, и терять одно
 * из-за другого нельзя. Поэтому каждое поле ролика сливается отдельно от
 * основы: меняла одна сторона — берём её значение; обе поменяли одно поле
 * по-разному — остаётся локальное. Добавленное одной стороной не пропадает,
 * удаление с одной стороны отменяется правкой с другой, а если ролик не
 * меняли, но удалили — он исчезает.
 *
 * Результат всегда приводится к каноническому виду: старые ролики без
 * отметки «публичный» получают «нет», порядок и лимит — как в normalizeMedia.
 */
export function слитьМедиа(
  база: MediaState | null | undefined,
  моя: MediaState | null | undefined,
  сервер: MediaState | null | undefined,
): MediaState {
  const известна = (value: MediaState | null | undefined): value is MediaState =>
    !!value && typeof value === 'object' && Array.isArray(value.videos)
  /*
   * Пропущенное поле (старый клиент) — не то же самое, что явный пустой
   * список: пустой список означает «удалили все ролики», а пропуск — «этот
   * клиент медиатеку не знает и не трогал».
   */
  if (!известна(моя) && !известна(сервер)) return normalizeMedia(база)
  if (!известна(моя)) return normalizeMedia(сервер)
  if (!известна(сервер)) return normalizeMedia(моя)

  const бКарта = new Map(normalizeMedia(база).videos.map((v) => [v.id, v]))
  const мКарта = new Map(normalizeMedia(моя).videos.map((v) => [v.id, v]))
  const сКарта = new Map(normalizeMedia(сервер).videos.map((v) => [v.id, v]))
  const ids = new Set([...бКарта.keys(), ...мКарта.keys(), ...сКарта.keys()])
  const итог: MediaVideo[] = []

  for (const id of ids) {
    const было = бКарта.get(id)
    const моё = мКарта.get(id)
    const чужое = сКарта.get(id)
    let выбрано: MediaVideo | undefined

    if (моё && чужое) {
      выбрано = слитьРолик(было, моё, чужое)
    } else if (моё) {
      // На сервере ролика нет: если он был в основе и я его не менял —
      // значит, его удалили; иначе оставляем свою новую или правленую запись.
      if (!было || !равно(моё, было)) выбрано = моё
    } else if (чужое) {
      if (!было || !равно(чужое, было)) выбрано = чужое
    }

    if (выбрано) итог.push(выбрано)
  }

  return normalizeMedia({ videos: итог })
}

/** Складывает одну и ту же запись ролика по полям, не теряя чужих правок. */
function слитьРолик(
  было: MediaVideo | undefined,
  моё: MediaVideo,
  чужое: MediaVideo,
): MediaVideo {
  if (равно(моё, чужое)) return моё
  if (!было) return моё
  if (равно(моё, было)) return чужое
  if (равно(чужое, было)) return моё
  /*
   * Обе стороны поменяли ролик, но, возможно, разные поля. Если поле
   * изменено только с одной стороны — берём её значение; если обе поменяли
   * его по-разному — остаётся локальное, последнее действие этого токена.
   */
  const итог: Record<string, unknown> = {}
  const былоПоля = было as unknown as Record<string, unknown>
  const моиПоля = моё as unknown as Record<string, unknown>
  const чужиеПоля = чужое as unknown as Record<string, unknown>
  const ключи = new Set([...Object.keys(былоПоля), ...Object.keys(моиПоля), ...Object.keys(чужиеПоля)])
  for (const ключ of ключи) {
    const б = былоПоля[ключ]
    const м = моиПоля[ключ]
    const с = чужиеПоля[ключ]
    const значение = равно(м, с) ? м : равно(м, б) ? с : м
    if (значение !== undefined) итог[ключ] = значение
  }
  return итог as unknown as MediaVideo
}

/* --------------------------------------------------- рейды и пояс токена */

function пустыеРейды(): RaidsState {
  return { kills: {}, accounts: {}, favorites: [], queueHidden: [] }
}

/**
 * Поле, изменённое с одной или двух сторон.
 *
 * Если меняла только одна сторона — берём её значение. Если обе поменяли
 * по-разному, оставляем локальное: для токена персонажа это его последнее
 * действие, терять его молча нельзя. Для мастера такой спор разбирает
 * обычное слияние баз и показывает человеку выбор.
 */
function слитьПоле<T>(
  база: T | undefined,
  моя: T | undefined,
  сервер: T | undefined,
): T | undefined {
  if (равно(моя, сервер)) return моя
  if (равно(моя, база)) return сервер
  if (равно(сервер, база)) return моя
  return моя ?? сервер ?? база
}

/** Список выпавшего дропа: по названию предмета, без потери чужих добавлений. */
function слитьДропы(
  база: RaidKillDrop[] | undefined,
  моя: RaidKillDrop[] | undefined,
  сервер: RaidKillDrop[] | undefined,
): RaidKillDrop[] | undefined {
  const б = new Map((база ?? []).map((d) => [d.name, d]))
  const м = new Map((моя ?? []).map((d) => [d.name, d]))
  const с = new Map((сервер ?? []).map((d) => [d.name, d]))
  const порядок: string[] = []
  const запомнить = (list: RaidKillDrop[] | undefined) => {
    for (const d of list ?? []) if (!порядок.includes(d.name)) порядок.push(d.name)
  }
  запомнить(сервер)
  запомнить(база)
  запомнить(моя)
  const итог: RaidKillDrop[] = []
  for (const имя of порядок) {
    const выбрано = слитьПоле(б.get(имя), м.get(имя), с.get(имя))
    if (выбрано) итог.push({ ...выбрано })
    if (итог.length >= 50) break
  }
  return итог.length ? итог : undefined
}

function слитьУбийство(
  база: RaidKill | undefined,
  моя: RaidKill | undefined,
  сервер: RaidKill | undefined,
): RaidKill | undefined {
  if (база === undefined) {
    if (моя === undefined) return сервер ? structuredClone(сервер) : undefined
    if (сервер === undefined) return structuredClone(моя)
    if (равно(моя, сервер)) return structuredClone(моя)
  } else {
    if (равно(моя, сервер)) return моя ? structuredClone(моя) : undefined
    if (равно(моя, база)) return сервер ? structuredClone(сервер) : undefined
    if (равно(сервер, база)) return моя ? structuredClone(моя) : undefined
    // Обе стороны меняли запись, и одна из них её удалила: побеждает действие
    // этого токена — удаление, если удалил он, или правка, если правил он.
    if (моя === undefined) return undefined
    if (сервер === undefined) return structuredClone(моя)
  }
  const б = (база ?? {}) as Partial<RaidKill>
  const м = моя as RaidKill
  const с = сервер as RaidKill
  const итог: RaidKill = { ts: м.ts || с.ts || б.ts || '' }
  const ours = слитьПоле(б.ours, м.ours, с.ours)
  const recalc = слитьПоле(б.recalc, м.recalc, с.recalc)
  const drops = слитьДропы(б.drops, м.drops, с.drops)
  if (drops) {
    итог.ours = true
    итог.drops = drops
  } else if (ours === true) {
    итог.ours = true
  }
  if (typeof recalc === 'number' && recalc > 0) итог.recalc = Math.trunc(recalc)
  return итог
}

function слитьУбийстваБосса(
  база: RaidKill[] | undefined,
  моя: RaidKill[] | undefined,
  сервер: RaidKill[] | undefined,
): RaidKill[] | undefined {
  const б = new Map((база ?? []).map((k) => [k.ts, k]))
  const м = new Map((моя ?? []).map((k) => [k.ts, k]))
  const с = new Map((сервер ?? []).map((k) => [k.ts, k]))
  const все = new Set([...б.keys(), ...м.keys(), ...с.keys()])
  const итог: RaidKill[] = []
  for (const ts of все) {
    const запись = слитьУбийство(б.get(ts), м.get(ts), с.get(ts))
    if (запись) итог.push(запись)
  }
  итог.sort((a, b) => a.ts.localeCompare(b.ts))
  const обрез = итог.slice(-50)
  return обрез.length ? обрез : undefined
}

function слитьАккаунт(
  база: RaidAccount | undefined,
  моя: RaidAccount | undefined,
  сервер: RaidAccount | undefined,
): RaidAccount | undefined {
  if (база === undefined) {
    // Оба завели аккаунт одного босса независимо: не смешиваем логин одного
    // с паролем другого, берём локальный вариант.
    if (моя && сервер) return { ...моя }
    if (моя) return { ...моя }
    return сервер ? { ...сервер } : undefined
  }
  if (равно(моя, сервер)) return моя ? { ...моя } : undefined
  if (равно(моя, база)) return сервер ? { ...сервер } : undefined
  if (равно(сервер, база)) return моя ? { ...моя } : undefined
  if (моя === undefined) return undefined
  if (сервер === undefined) return { ...моя }
  const поле = <K extends keyof RaidAccount>(k: K): RaidAccount[K] => {
    const выбрано = слитьПоле(база[k], моя[k], сервер[k])
    return (выбрано ?? моя[k] ?? сервер[k]) as RaidAccount[K]
  }
  return {
    login: поле('login'),
    password: поле('password'),
    nick: поле('nick'),
    color: поле('color'),
  }
}

/**
 * Слияние раздела «Рейды» для токена персонажа (и как помощник для слияния
 * баз): убийства по времени, аккаунты по боссам, избранное и очередь — как
 * множества. Без основы удаления не применяются, а добавления обеих сторон
 * сохраняются: чужие данные не теряются молча.
 */
export function слитьРейды(
  база: RaidsState | null | undefined,
  моя: RaidsState | null | undefined,
  сервер: RaidsState | null | undefined,
): RaidsState {
  const б = база ?? null
  const м = моя ?? пустыеРейды()
  const с = сервер ?? пустыеРейды()
  const kills: Record<string, RaidKill[]> = {}
  const ключиУбийств = new Set([
    ...Object.keys(б?.kills ?? {}),
    ...Object.keys(м.kills ?? {}),
    ...Object.keys(с.kills ?? {}),
  ])
  for (const key of ключиУбийств) {
    const список = слитьУбийстваБосса(
      б?.kills?.[key],
      м.kills?.[key],
      с.kills?.[key],
    )
    if (список) kills[key] = список
  }
  const accounts: Record<string, RaidAccount> = {}
  const ключиАккаунтов = new Set([
    ...Object.keys(б?.accounts ?? {}),
    ...Object.keys(м.accounts ?? {}),
    ...Object.keys(с.accounts ?? {}),
  ])
  for (const key of ключиАккаунтов) {
    const аккаунт = слитьАккаунт(
      б?.accounts?.[key],
      м.accounts?.[key],
      с.accounts?.[key],
    )
    if (аккаунт) accounts[key] = аккаунт
  }
  return {
    kills,
    accounts,
    favorites: слитьМножество(
      б?.favorites ?? [],
      м.favorites ?? [],
      с.favorites ?? [],
    ) as string[],
    queueHidden: слитьМножество(
      б?.queueHidden ?? [],
      м.queueHidden ?? [],
      с.queueHidden ?? [],
    ) as string[],
  }
}

/**
 * Часовой пояс своего токена при слиянии правок персонажа.
 *
 * Пояс мастера и пояса остальных персонажей приходят с сервера, а свой
 * персонаж меняет сам: если он его не трогал — берём серверный, если трогал —
 * его правку.
 */
export function слитьЧасовойПояс(
  база: TokenTimezone | null | undefined,
  моя: TokenTimezone | null | undefined,
  сервер: TokenTimezone | null | undefined,
): TokenTimezone | null {
  const б = база ?? undefined
  const м = моя ?? undefined
  const с = сервер ?? undefined
  if (равно(м, с)) return м ? { ...м } : null
  if (б !== undefined && равно(м, б)) return с ? { ...с } : null
  if (б !== undefined && равно(с, б)) return м ? { ...м } : null
  if (м === undefined && б === undefined) return с ? { ...с } : null
  return м ? { ...м } : null
}

/** Порядок отметок убийств: от старых к новым, не больше 50 на босса. */
function упорядочитьУбийства(db: Pick<Db, 'raids'>): void {
  const kills = db.raids?.kills
  if (!kills || typeof kills !== 'object') return
  for (const key of Object.keys(kills)) {
    const список = kills[key]
    if (!Array.isArray(список)) {
      delete kills[key]
      continue
    }
    const отсортировано = [...список]
      .sort((a, b) => String(a?.ts ?? '').localeCompare(String(b?.ts ?? '')))
      .slice(-50)
    if (отсортировано.length) kills[key] = отсортировано
    else delete kills[key]
  }
}

/**
 * Сливает локальные и серверные правки поверх общей основы.
 *
 * `база` — версия, от которой человек начал править (последняя полученная с
 * сервера). `моя` — текущая локальная. `сервер` — то, что сейчас лежит в пати.
 */
export function слитьБазы(база: Db, моя: Db, сервер: Db): ИтогСлиянияБазы {
  const конфликты: string[] = []
  const итог = слитьЗначение(безМеток(база), безМеток(моя), безМеток(сервер), 'база', конфликты)

  if (конфликты.length || итог === УДАЛИТЬ || !этоОбъект(итог)) {
    return {
      db: сервер,
      конфликты: конфликты.length ? конфликты : ['база'],
    }
  }

  const db = {
    ...(итог as unknown as Db),
    version: моя.version,
    updatedAt: моя.updatedAt,
    updatedBy: моя.updatedBy,
  }
  // После слияния отметки убийств снова идут по времени: последняя — та,
  // от которой считается окно респауна.
  упорядочитьУбийства(db)

  /*
   * День не может быть одновременно праймом и выходным. По отдельности эти
   * поля слились бы мирно — одно пришло от человека, другое с сервера, — а
   * вместе дали бы расписание, которого не хотел никто.
   *
   * Спором считается только то, что пришло с разных сторон. Если обе метки
   * уже были в одной копии, это её собственная ошибка, и слияние тут ни при
   * чём. Старые базы могли не иметь расписания вовсе, поэтому чтение
   * осторожное.
   */
  const prime = db.schedule?.prime ?? {}
  const offs = Array.isArray(db.schedule?.offs) ? db.schedule.offs : []
  const primeБазы = база.schedule?.prime ?? {}
  const offsБазы = Array.isArray(база.schedule?.offs) ? база.schedule.offs : []
  const primeМоей = моя.schedule?.prime ?? {}
  const offsМоей = Array.isArray(моя.schedule?.offs) ? моя.schedule.offs : []
  const primeСервера = сервер.schedule?.prime ?? {}
  const offsСервера = Array.isArray(сервер.schedule?.offs) ? сервер.schedule.offs : []

  const спорныеДни = Object.keys(prime).filter((день) => {
    if (!offs.includes(день)) return false
    if (день in primeБазы && offsБазы.includes(день)) return false
    const мойПрайм = день in primeМоей
    const мойВыходной = offsМоей.includes(день)
    const серверПрайм = день in primeСервера
    const серверВыходной = offsСервера.includes(день)
    return (мойПрайм && серверВыходной) || (мойВыходной && серверПрайм)
  })
  if (спорныеДни.length) {
    return {
      db: сервер,
      конфликты: спорныеДни.map((день) => `schedule.${день}`),
    }
  }

  /*
   * Слияние может сложить правки, каждая из которых по отдельности влезала в
   * запас очков, а вместе — нет: например, двое взяли разные таланты одного
   * вида на последнее очко или уровень персонажа на сервере успел упасть.
   * Молча оставлять перерасход нельзя: окно талантов покажет «5 из 4», и
   * следующая же правка упрётся в непонятный запрет. Возвращаем выбор
   * человеку, как при любом пересечении правок.
   */
  const перерасход = перерасходТалантов(db, база)
  if (перерасход.length) {
    return { db: сервер, конфликты: перерасход }
  }

  return { db, конфликты: [] }
}

/** Пустой пресет — заготовка для старой базы, где поля талантов ещё не было. */
function пустойПресет(): TalentPreset {
  return { name: '', talents: {} }
}

/** Пустой дополнительный набор экипировки — заготовка для старой основы. */
function пустойДопНабор(ключ: string): Record<string, (null)[]> {
  const слоты =
    ключ === 'extraWeaponSets'
      ? ['rhand', 'lhand']
      : ['head', 'chest', 'legs', 'gloves', 'feet']
  return Object.fromEntries(слоты.map((слот) => [слот, [null]]))
}

/**
 * Сливает дополнительные наборы оружия или брони по местам.
 *
 * Второй и третий наборы — это две ячейки, как пресеты талантов: место в
 * массиве значит номер набора, а не порядок элементов множества. Внутри
 * набор — обычный объект слотов, и правки в разных наборах или в разных
 * слотах одного набора не спорят. Старая основа могла не знать поля вовсе:
 * отсутствие считаем пустым списком, а добавленный одной стороной набор не
 * мешает правке уже существующего. Две разные вещи в одном и том же слоте
 * по-прежнему конфликт. Удаление набора спорит только с правкой того же
 * набора; если набор удалён с одной стороны, а другую не трогали — удаление
 * остаётся в силе.
 */
function слитьДопНаборы(
  база: unknown,
  моя: unknown,
  сервер: unknown,
  путь: string,
  конфликты: string[],
): unknown[] | undefined {
  const ключ = путь.split('.').pop() ?? ''
  const предел = ключ === 'extraWeaponSets' ? MAX_WEAPON_SETS - 1 : MAX_ARMOR_SETS - 1
  const б = Array.isArray(база) ? база : []
  const м = Array.isArray(моя) ? моя : []
  const с = Array.isArray(сервер) ? сервер : []
  if (б.length > предел || м.length > предел || с.length > предел) {
    конфликты.push(путь)
    return undefined
  }
  /*
   * Если обе стороны укоротили список, оставшиеся наборы сдвинулись, и по
   * местам уже не понять, какой набор кто удалил. Лучше спросить.
   */
  if (м.length < б.length && с.length < б.length && !равно(моя, сервер)) {
    конфликты.push(путь)
    return undefined
  }

  const длина = Math.max(б.length, м.length, с.length)
  const итог: unknown[] = []
  for (let index = 0; index < длина; index += 1) {
    const путьМеста = `${путь}[${index}]`
    const вБазе = index < б.length
    const вМоей = index < м.length
    const вСервере = index < с.length

    if (!вБазе) {
      if (вМоей && вСервере) {
        const значение = слитьЗначение(
          пустойДопНабор(ключ),
          м[index],
          с[index],
          путьМеста,
          конфликты,
        )
        if (значение !== УДАЛИТЬ) итог.push(значение)
      } else if (вМоей) {
        итог.push(м[index])
      } else if (вСервере) {
        итог.push(с[index])
      }
      continue
    }

    if (!вМоей && !вСервере) continue
    if (!вМоей) {
      if (равно(с[index], б[index])) continue
      конфликты.push(путьМеста)
      continue
    }
    if (!вСервере) {
      if (равно(м[index], б[index])) continue
      конфликты.push(путьМеста)
      continue
    }

    const значение = слитьЗначение(б[index], м[index], с[index], путьМеста, конфликты)
    if (значение !== УДАЛИТЬ) итог.push(значение)
  }
  return итог.length ? итог : undefined
}

/**
 * Сливает четыре пресета талантов одной ветки по местам.
 *
 * Массив пресетов — фиксированные четыре ячейки, как слоты татуировок: место
 * в массиве значит номер пресета, а не порядок элементов множества. Внутри
 * ячейки название и таланты сливаются как обычные поля, поэтому правка имени
 * одного пресета не спорит с выбором таланта в нём же. Старые копии могли
 * знать меньше четырёх пресетов — недостающие места считаются пустыми.
 */
function слитьПресетыТалантов(
  база: unknown[],
  моя: unknown[],
  сервер: unknown[],
  путь: string,
  конфликты: string[],
): unknown[] {
  const взять = (список: unknown[], index: number): unknown => {
    const значение = index < список.length ? список[index] : undefined
    return значение === null || значение === undefined ? пустойПресет() : значение
  }
  const итог: unknown[] = []
  for (let index = 0; index < TALENT_PRESETS; index += 1) {
    const значение = слитьЗначение(
      взять(база, index),
      взять(моя, index),
      взять(сервер, index),
      `${путь}[${index}]`,
      конфликты,
    )
    итог.push(значение === УДАЛИТЬ ? пустойПресет() : значение)
  }
  return итог
}

/**
 * Излишки очков талантов по местам: ключ — путь пресета и вид очков.
 *
 * Считается только доступное профессии ветки — как и в окне талантов:
 * таланты старого архетипа после смены профессии не должны сами по себе
 * превращать слияние в спор. Запас общий для основы и сабов, а тратится он
 * независимо в каждом пресете, поэтому каждый пресет сверяется с общим
 * запасом персонажа.
 */
function излишкиТалантов(db: Pick<Db, 'chars'>): Map<string, number> {
  const излишки = new Map<string, number>()
  const проверить = (
    cls: string,
    presets: unknown,
    бюджет: ReturnType<typeof characterTalentPoints>,
    путь: string,
  ) => {
    if (!Array.isArray(presets)) return
    const класс = typeof cls === 'string' ? cls : ''
    for (let index = 0; index < presets.length; index += 1) {
      const занято = presetSpentPoints(presets[index] as TalentPreset, класс)
      for (const kind of TALENT_KINDS) {
        const лишнее = занято[kind] - бюджет[kind]
        if (лишнее > 0) излишки.set(`${путь}[${index}].${kind}`, лишнее)
      }
    }
  }

  for (const char of db.chars) {
    const subs = Array.isArray(char?.subs) ? char.subs : []
    const бюджет = characterTalentPoints({
      level: Number(char?.level) || 0,
      subs: subs.map((sub) => ({ level: Number(sub?.level) || 0 })),
    })
    const ид = char?.id ?? '?'
    проверить(char?.cls ?? '', char?.talents, бюджет, `chars.${ид}.talents`)
    for (const sub of subs) {
      проверить(
        sub?.cls ?? '',
        sub?.talents,
        бюджет,
        `chars.${ид}.subs.${sub?.id ?? '?'}.talents`,
      )
    }
  }

  return излишки
}

/**
 * Перерасход, который появился или вырос именно из-за слияния.
 *
 * Если в основе перерасход уже был (например, уровень опустили раньше, а
 * таланты ещё не успели пересобрать), чужая правка в другом поле не должна
 * превращаться в спор: сравниваем излишек с тем, что было в основе.
 */
function перерасходТалантов(
  db: Pick<Db, 'chars'>,
  основа: Pick<Db, 'chars'>,
): string[] {
  const было = излишкиТалантов(основа)
  const проблемы: string[] = []
  for (const [ключ, лишнее] of излишкиТалантов(db)) {
    if (лишнее > (было.get(ключ) ?? 0)) проблемы.push(ключ)
  }
  return проблемы
}

/**
 * Слияние карты тегов персонажей по ключам-персонажам.
 *
 * Поле появилось в версии 19: у старой основы, а иногда и у одной из сторон
 * его нет вовсе — это пустая карта. Разные персонажи не спорят, а один и тот
 * же тег, изменённый с двух сторон по-разному, — конфликт: склеивать текст
 * одной стороны с цветом другой нельзя.
 */
function слитьТегиПерсонажей(
  база: unknown,
  моя: unknown,
  сервер: unknown,
  путь: string,
  конфликты: string[],
): Record<string, unknown> {
  const какКарта = (v: unknown): Record<string, unknown> => (этоОбъект(v) ? v : {})
  const б = какКарта(база)
  const м = какКарта(моя)
  const с = какКарта(сервер)
  const итог: Record<string, unknown> = {}
  const ключи = new Set([...Object.keys(б), ...Object.keys(м), ...Object.keys(с)])

  for (const id of ключи) {
    const вБазе = id in б
    const вМоей = id in м
    const вСервере = id in с
    const было = вБазе ? б[id] : undefined
    const моё = вМоей ? м[id] : undefined
    const чужое = вСервере ? с[id] : undefined

    if (равно(моё, чужое)) {
      if (моё !== undefined) итог[id] = моё
    } else if (равно(моё, было)) {
      if (чужое !== undefined) итог[id] = чужое
    } else if (равно(чужое, было)) {
      if (моё !== undefined) итог[id] = моё
    } else {
      конфликты.push(`${путь}.${id}`)
    }
  }

  return итог
}

function слитьЗначение(
  база: unknown,
  моя: unknown,
  сервер: unknown,
  путь: string,
  конфликты: string[],
): Значение {
  // Ни одна сторона не меняла — берём что угодно.
  if (равно(моя, сервер)) return моя
  // Я не менял — принимаю серверное.
  if (равно(моя, база)) return сервер
  // На сервере не менялось — оставляю своё.
  if (равно(сервер, база)) return моя

  const последний = путь.split('.').pop() ?? ''
  if (
    ТАЙМСТЕМПЫ.has(последний) &&
    typeof моя === 'string' &&
    typeof сервер === 'string'
  ) {
    // Время изменения — не содержание: более позднее и есть настоящее.
    return моя > сервер ? моя : сервер
  }

  if (этоОбъект(база) && этоОбъект(моя) && этоОбъект(сервер)) {
    return слитьОбъекты(база, моя, сервер, путь, конфликты)
  }

  if (Array.isArray(база) && Array.isArray(моя) && Array.isArray(сервер)) {
    return слитьМассивы(база, моя, сервер, путь, конфликты)
  }

  конфликты.push(путь || 'база')
  return моя
}

function слитьОбъекты(
  база: Record<string, unknown>,
  моя: Record<string, unknown>,
  сервер: Record<string, unknown>,
  путь: string,
  конфликты: string[],
): Record<string, unknown> {
  const итог: Record<string, unknown> = {}
  const ключи = new Set([...Object.keys(база), ...Object.keys(моя), ...Object.keys(сервер)])

  for (const ключ of ключи) {
    const вБазе = ключ in база
    const вМоей = ключ in моя
    const вСервере = ключ in сервер
    const путьКлюча = путь ? `${путь}.${ключ}` : ключ

    /*
     * Рынок — общие данные пати: его правят и мастер, и токен персонажа, а у
     * баз прежних версий поля могло не быть вовсе. Обычное слияние приняло бы
     * такой раздел за спор двух добавлений, поэтому цены и избранное
     * складывает отдельный слиятель: по id записи и без потери чужих цен.
     */
    if (ключ === 'market' && путь === 'база' && вМоей && вСервере) {
      итог[ключ] = слитьРынок(
        база[ключ] as MarketState,
        моя[ключ] as MarketState,
        сервер[ключ] as MarketState,
      )
      continue
    }

    /*
     * Медиатека — тоже общая ветка, которую правят все токены. Ролики
     * складываются по id, поэтому добавление с двух сторон не спор, а
     * отсутствие поля у старой базы считается пустым списком.
     */
    if (ключ === 'media' && путь === 'база' && (вМоей || вСервере || вБазе)) {
      итог[ключ] = слитьМедиа(
        база[ключ] as MediaState,
        моя[ключ] as MediaState,
        сервер[ключ] as MediaState,
      )
      continue
    }

    /*
     * Теги персонажей — карта по id персонажа, и правки разных персонажей
     * независимы, как разные пресеты талантов. Отсутствие поля у старой базы
     * считается пустой картой: иначе первое же добавление тега выглядело бы
     * спором двух добавлений. Тег одного персонажа сравнивается целиком —
     * текст и цвет не склеиваются между сторонами.
     */
    if (ключ === 'charTags' && путь === 'база') {
      итог[ключ] = слитьТегиПерсонажей(
        база[ключ],
        моя[ключ],
        сервер[ключ],
        путьКлюча,
        конфликты,
      )
      continue
    }

    if (
      (ключ === 'extraWeaponSets' || ключ === 'extraArmorSets') &&
      /(^|\.)chars\./.test(путь)
    ) {
      const значение = слитьДопНаборы(
        база[ключ],
        моя[ключ],
        сервер[ключ],
        путьКлюча,
        конфликты,
      )
      if (значение !== undefined) итог[ключ] = значение
      continue
    }

    /*
     * Старая основа персонажа могла не знать слова «таланты» вовсе. Тогда
     * обе стороны, правившие таланты, выглядели бы как два независимых
     * добавления одного поля, и слияние спорило бы на пустом месте.
     * Считаем отсутствие поля четырьмя пустыми пресетами и складываем как
     * обычно; если пресеты у сторон совпали, слияние их так и оставит.
     */
    if (
      ключ === 'talents' &&
      /(^|\.)chars\./.test(путь) &&
      !вБазе &&
      вМоей &&
      вСервере &&
      Array.isArray(моя[ключ]) &&
      Array.isArray(сервер[ключ])
    ) {
      итог[ключ] = слитьПресетыТалантов([], моя[ключ], сервер[ключ], путьКлюча, конфликты)
      continue
    }

    // Ключа не было в основе: его добавили с одной или с двух сторон.
    if (!вБазе) {
      if (вМоей && вСервере) {
        if (равно(моя[ключ], сервер[ключ])) итог[ключ] = моя[ключ]
        else конфликты.push(путьКлюча)
      } else if (вМоей) {
        итог[ключ] = моя[ключ]
      } else if (вСервере) {
        итог[ключ] = сервер[ключ]
      }
      continue
    }

    // Ключ удалён с одной стороны.
    if (!вМоей && !вСервере) continue
    if (!вМоей) {
      if (равно(сервер[ключ], база[ключ])) continue // удалил я
      конфликты.push(путьКлюча)
      continue
    }
    if (!вСервере) {
      if (равно(моя[ключ], база[ключ])) continue // удалили на сервере
      конфликты.push(путьКлюча)
      continue
    }

    const значение = слитьЗначение(база[ключ], моя[ключ], сервер[ключ], путьКлюча, конфликты)
    if (значение !== УДАЛИТЬ) итог[ключ] = значение
  }

  return итог
}

function слитьМассивы(
  база: unknown[],
  моя: unknown[],
  сервер: unknown[],
  путь: string,
  конфликты: string[],
): unknown[] {
  /*
   * История и журнал казны только дописываются. Объединяем их как множество
   * записей: серверная остаётся основой, локальные новые дописываются. Так
   * обрезка старого на сервере не отменяется локальной копией.
   */
  if (путь === 'history' || путь.endsWith('.history')) {
    return объединитьИсторию(база, моя, сервер)
  }

  /*
   * Пресеты талантов — четыре места ветки. Их нельзя сливать как множество
   * (порядок ячеек сломался бы), и по общему правилу фиксированной длины они
   * тоже не годятся: старая копия могла хранить меньше четырёх пресетов.
   */
  if (путь.split('.').pop() === 'talents') {
    return слитьПресетыТалантов(база, моя, сервер, путь, конфликты)
  }

  /*
   * Состав пати — один связный список: число слотов и их порядок значат всё.
   * Складывать слоты по индексам или как множество нельзя: две разные правки
   * состава — это спор, а не повод склеить половину одной с половиной другой.
   */
  if (путь.split('.').pop() === 'composition') {
    конфликты.push(путь)
    return моя
  }

  const ключ = ключЭлемента(путь)
  if (ключ && [...база, ...моя, ...сервер].every((элемент) => ключ(элемент) !== null)) {
    return слитьПоКлючу(база, моя, сервер, путь, ключ, конфликты)
  }

  /*
   * Строки и числа — это множества: даты выходных, избранное, части сета.
   *
   * Ячейки экипировки, татуировки и пресеты талантов — исключение: у них
   * фиксированная длина, и место в массиве значит, в какую руку, слот или
   * пресет легла правка. Как множество их сливать нельзя: две разные вещи в
   * одной пустой ячейке схлопнулись бы в две записи подряд, и порядок слотов
   * или пресетов сломался бы. Их разбирает ветка по индексам ниже, а внутри
   * пресета объект талантов сливается по id талантов, как обычный объект.
   */
  const последний = путь.split('.').pop() ?? ''
  if (
    последний !== 'tattoos' &&
    !ЯЧЕЙКИ.has(последний) &&
    база.every(примитив) &&
    моя.every(примитив) &&
    сервер.every(примитив)
  ) {
    return слитьМножество(база, моя, сервер)
  }

  /*
   * Массивы фиксированной длины (ячейки колец, наборы оружия) сливаем по
   * индексам: кольцо №1 и кольцо №2 — разные места, и правки в них не спорят.
   */
  if (база.length === моя.length && база.length === сервер.length) {
    const итог: unknown[] = []
    for (let i = 0; i < база.length; i += 1) {
      const значение = слитьЗначение(база[i], моя[i], сервер[i], `${путь}[${i}]`, конфликты)
      итог.push(значение === УДАЛИТЬ ? null : значение)
    }
    return итог
  }

  конфликты.push(путь)
  return моя
}

function ключЭлемента(путь: string): ((элемент: unknown) => string | null) | null {
  const последний = путь.split('.').pop() ?? ''

  if (['chars', 'goals', 'sets', 'checklist', 'partyEvents', 'subs'].includes(последний)) {
    return (элемент) =>
      этоОбъект(элемент) && typeof элемент.id === 'string' ? элемент.id : null
  }

  if (последний === 'stacks') {
    return (элемент) =>
      этоОбъект(элемент) && typeof элемент.itemId === 'number'
        ? String(элемент.itemId)
        : null
  }

  if (последний === 'log') {
    return (элемент) =>
      этоОбъект(элемент) && typeof элемент.id === 'string' ? элемент.id : null
  }

  if (последний === 'items' && /(^|\.)goals\./.test(путь)) {
    return (элемент) => {
      if (!этоОбъект(элемент) || typeof элемент.itemId !== 'number') return null
      const mod = typeof элемент.mod === 'number' ? элемент.mod : ''
      const sa = typeof элемент.sa === 'string' ? элемент.sa : ''
      return `${элемент.itemId}|${mod}|${sa}|${элемент.rare === true ? 1 : 0}`
    }
  }

  if (/(^|\.)raids\.kills\./.test(путь)) {
    return (элемент) =>
      этоОбъект(элемент) && typeof элемент.ts === 'string' ? элемент.ts : null
  }

  return null
}

interface КартаКлючей {
  карта: Map<string, unknown>
  порядок: string[]
}

function поКлючам(массив: unknown[], ключ: (элемент: unknown) => string | null): КартаКлючей {
  const карта = new Map<string, unknown>()
  const порядок: string[] = []

  for (let i = 0; i < массив.length; i += 1) {
    const базовый = ключ(массив[i])
    if (базовый === null) continue
    let уникальный = базовый
    let номер = 1
    while (карта.has(уникальный)) {
      уникальный = `${базовый}#${номер}`
      номер += 1
    }
    карта.set(уникальный, массив[i])
    порядок.push(уникальный)
  }

  return { карта, порядок }
}

function слитьПоКлючу(
  база: unknown[],
  моя: unknown[],
  сервер: unknown[],
  путь: string,
  ключ: (элемент: unknown) => string | null,
  конфликты: string[],
): unknown[] {
  const б = поКлючам(база, ключ)
  const м = поКлючам(моя, ключ)
  const с = поКлючам(сервер, ключ)

  const элементы = new Map<string, unknown>()
  const всеКлючи = new Set([...б.карта.keys(), ...м.карта.keys(), ...с.карта.keys()])

  for (const к of всеКлючи) {
    const вБазе = б.карта.has(к)
    const вМоей = м.карта.has(к)
    const вСервере = с.карта.has(к)

    if (вБазе && вМоей && вСервере) {
      const значение = слитьЗначение(
        б.карта.get(к),
        м.карта.get(к),
        с.карта.get(к),
        `${путь}.${к}`,
        конфликты,
      )
      if (значение !== УДАЛИТЬ) элементы.set(к, значение)
      continue
    }

    if (вБазе && вМоей && !вСервере) {
      // Удалили на сервере, а я менял — это спор.
      if (равно(м.карта.get(к), б.карта.get(к))) continue
      конфликты.push(`${путь}.${к}`)
      continue
    }

    if (вБазе && !вМоей && вСервере) {
      // Удалил я, а на сервере меняли — тоже спор.
      if (равно(с.карта.get(к), б.карта.get(к))) continue
      конфликты.push(`${путь}.${к}`)
      continue
    }

    if (!вБазе && вМоей && вСервере) {
      // Оба добавили одно и то же место.
      if (равно(м.карта.get(к), с.карта.get(к))) элементы.set(к, м.карта.get(к))
      else конфликты.push(`${путь}.${к}`)
      continue
    }

    if (!вБазе && вМоей) {
      элементы.set(к, м.карта.get(к))
      continue
    }

    if (!вБазе && вСервере) {
      элементы.set(к, с.карта.get(к))
    }
  }

  /*
   * Порядок берём серверный. Если сервер его не менял, а человек менял —
   * уважаем порядок человека: он мог переставить персонажей вручную.
   */
  const порядок = равно(с.порядок, б.порядок) ? м.порядок : с.порядок
  const итог: unknown[] = []
  for (const к of порядок) {
    if (!элементы.has(к)) continue
    итог.push(элементы.get(к))
    элементы.delete(к)
  }
  for (const [к, значение] of элементы) {
    void к
    итог.push(значение)
  }

  return итог
}

function слитьМножество(база: unknown[], моя: unknown[], сервер: unknown[]): unknown[] {
  const б = new Set(база)
  const м = new Set(моя)
  const с = new Set(сервер)
  const итог = new Set(с)

  // Локальное удаление убирает элемент, если сервер его не менял. Для
  // примитивов «изменить» значит «удалить и добавить другое значение».
  for (const элемент of б) {
    if (!м.has(элемент) && с.has(элемент)) итог.delete(элемент)
  }

  // Локальное добавление дописываем, если сервер его ещё не знает.
  for (const элемент of м) {
    if (!б.has(элемент)) итог.add(элемент)
  }

  const порядок = равно(сервер, база) ? моя : сервер
  const итогПорядком: unknown[] = []
  for (const элемент of порядок) {
    if (итог.has(элемент)) итогПорядком.push(элемент)
  }
  for (const элемент of моя) {
    if (итог.has(элемент) && !итогПорядком.includes(элемент)) итогПорядком.push(элемент)
  }
  for (const элемент of итог) {
    if (!итогПорядком.includes(элемент)) итогПорядком.push(элемент)
  }

  return итогПорядком
}

/**
 * История только дописывается. Серверная версия — основа; локальные записи,
 * которых не было в основе и нет на сервере, добавляются. Старые записи,
 * которые сервер уже обрезал, не возвращаем.
 */
function объединитьИсторию(база: unknown[], моя: unknown[], сервер: unknown[]): unknown[] {
  const итог = [...сервер]
  const есть = new Set(сервер.map((запись) => JSON.stringify(запись)))

  for (const запись of моя) {
    const отпечаток = JSON.stringify(запись)
    if (есть.has(отпечаток)) continue
    if (база.some((старая) => равно(старая, запись))) continue
    есть.add(отпечаток)
    итог.push(запись)
  }

  return итог.sort((a, b) => {
    const ta = этоОбъект(a) && typeof a.ts === 'string' ? a.ts : ''
    const tb = этоОбъект(b) && typeof b.ts === 'string' ? b.ts : ''
    return tb.localeCompare(ta)
  })
}
