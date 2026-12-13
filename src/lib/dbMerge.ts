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
import type { Db, MarketPriceEntry, MarketState } from '@/types'
import { SLOT_KEYS } from '@/types'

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

  return { db, конфликты: [] }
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

  const ключ = ключЭлемента(путь)
  if (ключ && [...база, ...моя, ...сервер].every((элемент) => ключ(элемент) !== null)) {
    return слитьПоКлючу(база, моя, сервер, путь, ключ, конфликты)
  }

  /*
   * Строки и числа — это множества: даты выходных, избранное, части сета.
   *
   * Ячейки экипировки и татуировок — исключение: у них фиксированная длина,
   * и место в массиве значит, в какую руку или слот надета вещь. Как
   * множество их сливать нельзя: две разные вещи в одной пустой ячейке
   * схлопнулись бы в две записи подряд, и порядок слотов сломался бы.
   * Их разбирает ветка по индексам ниже.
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

  if (['chars', 'goals', 'sets', 'checklist', 'subs'].includes(последний)) {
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

  if (последний === 'items' && путь.startsWith('goals.')) {
    return (элемент) => {
      if (!этоОбъект(элемент) || typeof элемент.itemId !== 'number') return null
      const mod = typeof элемент.mod === 'number' ? элемент.mod : ''
      const sa = typeof элемент.sa === 'string' ? элемент.sa : ''
      return `${элемент.itemId}|${mod}|${sa}|${элемент.rare === true ? 1 : 0}`
    }
  }

  if (путь.startsWith('raids.kills.')) {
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
