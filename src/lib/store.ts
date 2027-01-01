import { useSyncExternalStore } from 'react'
import {
  CHAR_TAG_COLORS,
  CHAR_TAG_MAX,
  AFFILIATIONS,
  ARMOR_SLOTS,
  DEFAULT_AFFILIATION,
  MAX_ARMOR_SETS,
  MAX_MOD,
  MAX_SUBS,
  MAX_WEAPON_SETS,
  SLOTS,
  SLOT_KEYS,
  SLOT_MAX,
  TALENT_NAME_MAX,
  TALENT_PRESETS,
  TATTOO_SLOTS,
  WEAPON_SLOTS,
  type Affiliation,
  type ArmorSet,
  type Autoloot,
  type Char,
  type CharTag,
  type CharTagColor,
  type ChecklistItem,
  type Contacts,
  type Db,
  type Изменение,
  type MoveLog,
  type PartyMainSettings,
  type PartySlot,
  type TokenTimezone,
  type MarketPriceEntry,
  type MarketPriceSide,
  type MarketState,
  type MediaTag,
  type MediaVideo,
  type Pa,
  type PartyEvent,
  type PrimeWindow,
  type RaidAccount,
  type RaidKill,
  type RaidKillDrop,
  type RaidsState,
  type Schedule,
  type SetDef,
  type ItemEffectChoice,
  type SlotEntry,
  type SlotKey,
  type Sub,
  type TalentPreset,
  type WarehouseStack,
  type WeaponSet,
  type ВещьВИстории,
} from '@/types'
import type { MarketItem } from './market'
import {
  адресатДоступен,
  idЦели,
  normalizeGoals,
  предметыПослеПравки,
  цельВыполнена,
  цельМоя,
  type Goal,
} from './goals'
import {
  armorSetSlots,
  emptyArmorSet,
  emptySlots,
  emptyWeaponSet,
  equip,
  partnerOf,
  unequip,
  weaponSetSlots,
  type GearHolder,
} from './slots'
import {
  addOffs,
  cleanPartyEventName,
  cleanPrimeTheme,
  clearPrime as clearPrimeRule,
  clearPrimeTheme,
  daysBetween,
  isDateKey,
  removeOffs,
  setPrime,
  setPrimeTheme,
} from './schedule'
import { uid } from './util'
import { addDaysKey, isValidTimeZone, setTokenTimeZone, userTimeZone } from './timezone'
import { eventOn, partyEventToGame } from './l2events'
import { нормализоватьСостав } from './roles'
import { привестиНик } from './nick'
import { migrateTwoHanded, twoHandedIds } from './migrations'
import { DEFAULT_NICK_COLOR, RAID_RECALC_MAX, safeNickColor } from './raids'
import { cleanMediaTags, normalizeMedia, parseYouTube } from './media'
import {
  TALENT_BY_ID,
  characterTalentPoints,
  presetSpentPoints,
  talentLevelIn,
  talentsForClass,
} from './talents'

/**
 * Версия 21: у ролика медиатеки появилась отметка «публичный» (public) —
 * да или нет. У старых роликов поля нет, при чтении это «нет».
 *
 * Версия 20: у базы появилась медиатека пати — ссылки на YouTube-ролики
 * с тегами, автором и отметками. У старых баз поля нет, при чтении это
 * пустой список.
 *
 * Версия 19: у базы появились теги персонажей с токенами — короткая метка
 * мастера (до 10 символов и один из шести цветов). У старых баз поля нет,
 * при чтении это пустая карта.
 *
 * Версия 18: у базы появились настройки «Основного» — часовой пояс
 * мастер-токена и отдельно каждого токена персонажа. Раньше пояс жил только
 * в localStorage браузера и не переезжал вместе с пати.
 *
 * Версия 17: у базы пати появился состав — до девяти слотов ролей и
 * профессий. Старые базы получают норматив 4 ДД / 2 хил / 1 бард / 1 баф /
 * 1 танк при чтении.
 *
 * Версия 16: у персонажа и саба появились таланты — четыре пресета.
 *
 * Версия 14: у отметки рейда может быть несколько дропов — по одному из
 * каждой группы. Старое поле drop переносится в drops при чтении.
 *
 * Версия 13: у отметок рейдов появились «убит нами», дроп и пересчёт окна,
 * а у пати — избранные боссы.
 *
 * Версия 12: у базы появились рейды — отметки убийств и аккаунты боссов.
 *
 * Версия 11: у дней расписания появилась короткая тема прайма.
 *
 * Версия 10: у персонажа и саба появились дополнительные наборы оружия.
 *
 * Версия 8: у персонажа появился платный аккаунт.
 *
 * Версия 7: у базы появилось расписание прайма.
 *
 * Версия 6: саб-классы.
 * Версия 5: принадлежность.
 * Версия 4: контакты вне игры.
 * Версия 3: заточка в слоте стала числом от 0 до 16 (была произвольной
 * строкой). Старые значения переносятся функцией modOf, поэтому поднимать
 * версию для миграции не нужно — она и так вызывается при любой загрузке.
 *
 * Сабы, принадлежность, расписание и платный аккаунт приводятся
 * normalizeChar при каждой загрузке, поэтому поднимать версию ради них
 * необязательно — но её рост виден в базе, и по нему понятно, какие данные
 * приложение уже умеет читать.
 */
export const DB_VERSION = 21

/**
 * Сколько записей об изменении хранится.
 *
 * История растёт сама: каждое переодевание — запись, и год активной игры даёт
 * их тысячи. База лежит в репозитории обычным текстом, и он должен оставаться
 * читаемым, а не превращаться в простыню. Пятисот записей хватает на несколько
 * месяцев правки снаряжения, а стареть будут самые старые — там, где «как я
 * развивался» уже ничего не скажет.
 */
export const ПОТОЛОК_ИСТОРИИ = 500
const DB_KEY = 'pp:db'

/**
 * Версия базы, от которой начаты локальные правки.
 *
 * Без неё нельзя понять, что именно человек поменял: сравнение «моя копия
 * против серверной» показывает все различия сразу, включая чужие правки.
 * С основой видно две стороны отдельно, и их можно сложить, не теряя ни одну.
 *
 * Ключ отдельный от pp:db: база и её основа меняются в разные моменты.
 * Основа обновляется только принятой серверной версией, а база — каждым
 * движением в интерфейсе.
 */
const BASE_KEY = 'pp:base'

/*
 * Ключ сессии объявлен здесь, а рядом со своей сессией.
 *
 * Стоило оставить его ниже — и вызов loadSession() при инициализации базы
 * (он нужен, чтобы знать, чья это база) попал бы во временную мёртвую зону:
 * функция поднята в начало модуля, а ключ под ней ещё не инициализирован.
 * Ошибка при этом тихая: модуль не падает, база поднимается пустой, и человек
 * после перезагрузки видит «ничего не сохранилось» при данных, которые целы.
 */
const SESSION_KEY = 'pp:session'

/*
 * Демо-пати живёт рядом с настоящей, но в собственных ключах.
 *
 * Сессия, база и её основа демо не должны пересекаться с рабочими ключами:
 * иначе вход в демо перетёр бы локальную копию настоящей пати, а выход из
 * настоящей — правки в песочнице. id демо-пати постоянный, по нему store
 * выбирает нужный ключ хранилища.
 */
export const DEMO_PARTY_ID = 'demo-party'
export const DEMO_SEED_KEY = 'pp:demo:seed'
const DEMO_SESSION_KEY = 'pp:demo:session'
const DEMO_DB_KEY = 'pp:demo:db'
const DEMO_BASE_KEY = 'pp:demo:base'

export function emptyChar(): Char {
  return {
    id: uid('c'),
    name: '',
    cls: '',
    level: 0,
    affil: DEFAULT_AFFILIATION,
    slots: emptySlots(),
    talents: emptyTalentPresets(),
    tattoos: [null, null, null],
    subUnlocked: false,
    subs: [],
    away: {},
  }
}

/** Пустой саб-класс — чтобы не расходилось правило создания в двух местах. */
export function emptySub(): Sub {
  return {
    id: uid('s'),
    cls: '',
    level: 0,
    slots: emptySlots(),
    talents: emptyTalentPresets(),
    tattoos: [null, null, null],
  }
}

export function emptyDb(): Db {
  return {
    version: DB_VERSION,
    updatedAt: new Date().toISOString(),
    updatedBy: '',
    chars: [],
    warehouse: { stacks: [], log: [] },
    goals: [],
    sets: [],
    customNames: {},
    schedule: emptySchedule(),
    history: [],
    raids: { kills: {}, accounts: {}, favorites: [], queueHidden: [] },
    market: { prices: {}, favorites: [] },
    media: { videos: [] },
    composition: нормализоватьСостав(undefined),
    main: normalizeMain(undefined),
    charTags: {},
  }
}

/** Пустой часовой пояс токена: автоматически по клиенту. */
function normalizeTokenTimezone(raw: unknown): TokenTimezone {
  const t =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Partial<TokenTimezone>)
      : {}
  const mode = t.mode === 'manual' ? 'manual' : 'auto'
  const zone =
    typeof t.zone === 'string' && isValidTimeZone(t.zone) ? t.zone.trim() : ''
  return { mode, zone }
}

/**
 * Настройки «Основного» из базы.
 *
 * Часовой пояс — клиентская настройка, но хранится в базе пати, чтобы
 * переезжать вместе с пати и у каждого токена быть своим. Ключи charTz —
 * id персонажей, чьим токенам принадлежат пояса; мусор и выдуманные пояса
 * молча заменяются автоматическим поясом клиента.
 */
function normalizeMain(raw: unknown): PartyMainSettings {
  const итог: PartyMainSettings = {
    masterTz: { mode: 'auto', zone: '' },
    charTz: {},
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return итог
  const m = raw as { masterTz?: unknown; charTz?: unknown }
  итог.masterTz = normalizeTokenTimezone(m.masterTz)
  if (m.charTz && typeof m.charTz === 'object' && !Array.isArray(m.charTz)) {
    for (const [key, value] of Object.entries(m.charTz as Record<string, unknown>)) {
      if (!key || key.length > 120) continue
      итог.charTz[key] = normalizeTokenTimezone(value)
    }
  }
  return итог
}

/**
 * Теги персонажей из базы пати.
 *
 * Метку ставит только мастер, а хранится она отдельно от Char, поэтому
 * normalizeChar тег не трогает. Текст ограничен десятью символами (считаются
 * кодовые точки, чтобы эмодзи не разрезался пополам), цвет — один из шести;
 * пустой текст и тег несуществующего персонажа отбрасываются.
 */
function normalizeCharTags(
  raw: unknown,
  chars?: readonly Pick<Char, 'id'>[],
): Record<string, CharTag> {
  const итог: Record<string, CharTag> = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return итог
  const живые = chars ? new Set(chars.map((c) => c.id)) : null
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!id || id.length > 120) continue
    if (живые && !живые.has(id)) continue
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue
    const v = value as { text?: unknown; color?: unknown }
    const text =
      typeof v.text === 'string'
        ? [...v.text.replace(/\s+/g, ' ').trim()].slice(0, CHAR_TAG_MAX).join('').trim()
        : ''
    if (!text) continue
    const color = CHAR_TAG_COLORS.includes(v.color as CharTagColor)
      ? (v.color as CharTagColor)
      : CHAR_TAG_COLORS[0]
    итог[id] = { text, color }
  }
  return итог
}

/** Расписание без праймов — чтобы правила создания не расходились. */
export function emptySchedule(): Schedule {
  return { prime: {}, primeTheme: {}, offs: [], checklist: [], partyEvents: [] }
}

/**
 * Рейды из общей базы.
 *
 * Ключи — id боссов, но база приходит из сети, поэтому проверяется всё:
 * числовой ли ключ, массив ли отметки, настоящие ли в них даты. Старые
 * отметки обрезаются: история нужна для «когда убили в прошлый раз», а не
 * для архива на годы.
 */
/** Снимок выбранного дропа: принимаем только то, что умеем показать. */
function normalizeRaidDrop(raw: unknown): RaidKillDrop | null {
  if (!raw || typeof raw !== 'object') return null
  const d = raw as Partial<RaidKillDrop>
  const name = typeof d.name === 'string' ? d.name.trim().slice(0, 120) : ''
  if (!name) return null
  const число = Math.trunc(Number(d.count))
  const count = Number.isFinite(число) ? Math.min(99_999, Math.max(1, число)) : 1
  const icon =
    typeof d.icon === 'string' && d.icon.trim() ? d.icon.trim().slice(0, 300) : null
  const grade = typeof d.grade === 'string' ? d.grade.trim().slice(0, 8) : ''
  return { name, count, icon, grade }
}

/**
 * Список дропа из базы: новый массив плюс старое одиночное поле.
 *
 * Один предмет не может выпасть дважды из разных групп, поэтому дубли по
 * названию склеиваются. Потолок в 50 предметов защищает от испорченной базы
 * и совпадает с лимитом истории убийств.
 */
function normalizeRaidDrops(rawDrops: unknown, rawDrop?: unknown): RaidKillDrop[] {
  const source = Array.isArray(rawDrops) ? [...rawDrops] : []
  if (rawDrop !== undefined) source.push(rawDrop)
  const out: RaidKillDrop[] = []
  const seen = new Set<string>()
  for (const raw of source) {
    const drop = normalizeRaidDrop(raw)
    if (!drop || seen.has(drop.name)) continue
    seen.add(drop.name)
    out.push(drop)
    if (out.length >= 50) break
  }
  return out
}

function normalizeRaids(raw: unknown): RaidsState {
  const итог: RaidsState = { kills: {}, accounts: {}, favorites: [], queueHidden: [] }
  if (!raw || typeof raw !== 'object') return итог
  const r = raw as {
    kills?: unknown
    accounts?: unknown
    favorites?: unknown
    queueHidden?: unknown
  }

  if (r.kills && typeof r.kills === 'object' && !Array.isArray(r.kills)) {
    for (const [key, value] of Object.entries(r.kills as Record<string, unknown>)) {
      if (!/^\d+$/.test(key) || !Array.isArray(value)) continue
      const поВремени = new Map<string, RaidKill>()
      for (const item of value) {
        let запись: RaidKill | null = null
        if (typeof item === 'string') {
          const ts = Date.parse(item)
          if (Number.isFinite(ts)) {
            запись = { ts: new Date(ts).toISOString() }
          }
        } else if (item && typeof item === 'object') {
          const k = item as Partial<RaidKill>
          const ts = typeof k.ts === 'string' ? Date.parse(k.ts) : Number.NaN
          if (Number.isFinite(ts)) {
            const drops = normalizeRaidDrops(k.drops, k.drop)
            запись = { ts: new Date(ts).toISOString() }
            if (k.ours === true || drops.length) запись.ours = true
            if (drops.length) запись.drops = drops
            const пересчёт = Math.trunc(Number(k.recalc))
            if (Number.isFinite(пересчёт) && пересчёт > 0) {
              запись.recalc = Math.min(RAID_RECALC_MAX, пересчёт)
            }
          }
        }
        if (!запись) continue

        const было = поВремени.get(запись.ts)
        if (!было) {
          поВремени.set(запись.ts, запись)
          continue
        }
        if (запись.ours) было.ours = true
        if (запись.drops?.length) {
          const имена = new Set((было.drops ?? []).map((drop) => drop.name))
          for (const drop of запись.drops) {
            if (имена.has(drop.name)) continue
            имена.add(drop.name)
            if (!было.drops) было.drops = []
            было.drops.push(drop)
            if (было.drops.length >= 50) break
          }
        }
        const пересчёт = Math.max(было.recalc ?? 0, запись.recalc ?? 0)
        if (пересчёт > 0) было.recalc = пересчёт
      }

      const список = [...поВремени.values()]
        .sort((a, b) => a.ts.localeCompare(b.ts))
        .slice(-50)
      if (список.length) итог.kills[key] = список
    }
  }

  if (r.accounts && typeof r.accounts === 'object' && !Array.isArray(r.accounts)) {
    for (const [key, value] of Object.entries(r.accounts as Record<string, unknown>)) {
      if (!/^\d+$/.test(key) || !value || typeof value !== 'object') continue
      const a = value as Partial<RaidAccount>
      const login = typeof a.login === 'string' ? a.login.trim().slice(0, 80) : ''
      const password = typeof a.password === 'string' ? a.password.slice(0, 120) : ''
      const nick = typeof a.nick === 'string' ? a.nick.trim().slice(0, 40) : ''
      if (!login && !password && !nick) continue
      итог.accounts[key] = { login, password, nick, color: safeNickColor(a.color) }
    }
  }

  const прочитатьId = (value: unknown): string | null =>
    typeof value === 'number' && Number.isInteger(value)
      ? String(value)
      : typeof value === 'string' && /^\d+$/.test(value)
        ? value
        : null

  if (Array.isArray(r.favorites)) {
    const seen = new Set<string>()
    for (const value of r.favorites) {
      const id = прочитатьId(value)
      if (!id || seen.has(id)) continue
      seen.add(id)
      if (seen.size >= 2000) break
    }
    итог.favorites = [...seen]
  }

  if (Array.isArray(r.queueHidden)) {
    const seen = new Set<string>()
    for (const value of r.queueHidden) {
      const id = прочитатьId(value)
      if (!id || seen.has(id)) continue
      seen.add(id)
      if (seen.size >= 2000) break
    }
    итог.queueHidden = [...seen]
  }

  return итог
}

/**
 * Приводит базу к тому виду, в котором приложение её хранит и сравнивает.
 *
 * Нужна слиянию: серверная копия приходит из файла и может не иметь полей,
 * которые клиент добавляет при чтении. Без приведения слияние принимало бы
 * такую разницу за чужую правку и показывало выбор на пустом месте.
 */
export function нормализоватьБазу(raw: unknown): Db {
  return normalizeDb(raw)
}

const MAX_MARKET_PRICE = 999_999_999_999

/**
 * Цены и избранное рынка из базы пати.
 *
 * Записи приходят из сети и из старого localStorage, поэтому проверяется всё:
 * цена, время, идентификатор записи. Битые записи отбрасываются, а не
 * исправляются — иначе история цен начнёт показывать выдуманные числа.
 */
function normalizeMarket(raw: unknown): MarketState {
  const итог: MarketState = { prices: {}, favorites: [] }
  if (!raw || typeof raw !== 'object') return итог
  const m = raw as { prices?: unknown; favorites?: unknown }

  if (m.prices && typeof m.prices === 'object' && !Array.isArray(m.prices)) {
    for (const [key, value] of Object.entries(m.prices as Record<string, unknown>)) {
      if (!/^\d+$/.test(key) || !Array.isArray(value)) continue
      const entries: MarketPriceEntry[] = []
      for (const row of value) {
        if (!row || typeof row !== 'object') continue
        const r = row as Partial<MarketPriceEntry>
        const price = Math.trunc(Number(r.price))
        const at = Math.trunc(Number(r.at))
        if (!Number.isFinite(price) || price < 1 || price > MAX_MARKET_PRICE) continue
        if (!Number.isFinite(at) || at <= 0) continue
        entries.push({
          id: typeof r.id === 'string' && r.id ? r.id : `m${at.toString(36)}`,
          price,
          at,
          side: r.side === 'buy' ? 'buy' : 'sale',
          ...(r.source === 'chest' ? { source: 'chest' as const } : {}),
        })
      }
      if (entries.length) {
        итог.prices[key] = entries.sort((a, b) => a.at - b.at)
      }
    }
  }

  if (Array.isArray(m.favorites)) {
    const seen = new Set<number>()
    for (const value of m.favorites) {
      const id = Math.trunc(Number(value))
      if (Number.isFinite(id) && id > 0 && !seen.has(id)) {
        seen.add(id)
        итог.favorites.push(id)
      }
    }
  }

  return итог
}

function normalizeDb(raw: unknown): Db {
  const base = emptyDb()
  if (!raw || typeof raw !== 'object') return base
  const d = raw as Partial<Db>
  const chars = Array.isArray(d.chars) ? d.chars.map(normalizeChar) : []

  // Склад приходит из сети и может быть чем угодно: без склада, со складами
  // вместо массива, с нулевым количеством. Проверка идёт по самому значению,
  // поэтому лишних утверждений тут не нужно.
  const склад = d.warehouse as { stacks?: unknown; log?: unknown } | undefined
  const стопки = Array.isArray(склад?.stacks) ? склад.stacks : []
  const stacks = стопки
    .filter((s): s is WarehouseStack => !!s && typeof (s as WarehouseStack).itemId === 'number')
    .map((s) => ({ itemId: s.itemId, count: Math.max(0, Math.trunc(s.count) || 0) }))
    .filter((s) => s.count > 0)
  const log = Array.isArray(склад?.log) ? (склад.log as MoveLog[]) : []

  return {
    version: DB_VERSION,
    updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : base.updatedAt,
    updatedBy: typeof d.updatedBy === 'string' ? d.updatedBy : '',
    chars,
    warehouse: { stacks, log },
    // Старые базы лежат полем wishes, где цель — это один предмет.
    // Читается оно, пока нового поля goals нет: выбрасывать чужие цели молча
    // нельзя, а писать наоборот — значит заставлять всех пересохранять базу.
    // Поле wishes в типе базы отсутствует намеренно: оно нужно только для чтения
    // старых баз, и описывать его в Db значит снова начать писать туда.
    goals: normalizeGoals(
      Array.isArray(d.goals) ? d.goals : (d as { wishes?: unknown }).wishes,
    ),
    sets: Array.isArray(d.sets) ? d.sets : [],
    customNames:
      d.customNames && typeof d.customNames === 'object' && !Array.isArray(d.customNames)
        ? (d.customNames as Record<string, string>)
        : {},
    schedule: normalizeSchedule(d.schedule),
    history: normalizeHistory(d.history),
    raids: normalizeRaids((d as { raids?: unknown }).raids),
    market: normalizeMarket((d as { market?: unknown }).market),
    media: normalizeMedia((d as { media?: unknown }).media),
    composition: нормализоватьСостав((d as { composition?: unknown }).composition),
    main: normalizeMain((d as { main?: unknown }).main),
    charTags: normalizeCharTags((d as { charTags?: unknown }).charTags, chars),
  }
}

/**
 * История приводится к тому виду, в котором её пишет приложение.
 *
 * Записи приходят из сети, а поле необязательное, поэтому проверяется всё:
 * без проверки один кривой объект в середине списка тихо ломает разбор всей
 * истории и уводит расчёты в молоко. Чужие и битые записи отбрасываются, а не
 * чинятся — дописанное неизвестно чем было.
 */
function normalizeHistory(сырое: unknown): Изменение[] {
  if (!Array.isArray(сырое)) return []
  const out: Изменение[] = []
  for (const за of сырое) {
    if (!за || typeof за !== 'object') continue
    const з = за as Record<string, unknown>
    if (typeof з.ts !== 'string' || typeof з.charId !== 'string') continue
    const кто = typeof з.кто === 'string' ? з.кто : ''
    if (з.вид === 'уровень') {
      const было = Math.trunc(Number(з.было))
      const стало = Math.trunc(Number(з.стало))
      if (!Number.isFinite(было) || !Number.isFinite(стало)) continue
      out.push({ ts: з.ts, кто, charId: з.charId, вид: 'уровень', было, стало })
      continue
    }
    if (з.вид === 'слот') {
      if (typeof з.слот !== 'string' || !(з.слот in SLOTS)) continue
      const номерНабора = Math.trunc(Number(з.weaponSet))
      const weaponSet =
        Number.isFinite(номерНабора) && номерНабора > 0 && номерНабора < MAX_WEAPON_SETS
          ? номерНабора
          : undefined
      const номерБрони = Math.trunc(Number(з.armorSet))
      const armorSet =
        Number.isFinite(номерБрони) &&
        номерБрони > 0 &&
        номерБрони < MAX_ARMOR_SETS &&
        (ARMOR_SLOTS as readonly string[]).includes(з.слот)
          ? номерБрони
          : undefined
      out.push({
        ts: з.ts,
        кто,
        charId: з.charId,
        вид: 'слот',
        слот: з.слот as SlotKey,
        subId: typeof з.subId === 'string' ? з.subId : null,
        ...(weaponSet ? { weaponSet } : {}),
        ...(armorSet ? { armorSet } : {}),
        было: слепокИстории(з.было),
        стало: слепокИстории(з.стало),
      })
    }
  }
  return out.slice(-ПОТОЛОК_ИСТОРИИ)
}

/**
 * Цели приводятся к тому виду, в котором их пишет приложение.
 *
 * Раньше список брался из сети как есть, и одно кривое значение внутри него
 * молча ломало счётчики в сводке и фильтры в разделе: сортировка по
 * `w.priority` на строке вместо числа, например, не падает, а раскидывает
 * цели в случайном порядке.
 *
 * Заодно снимается невозможное состояние: цель, помеченная и выполненной, и
 * отклонённой, остаётся выполненной — так она записана была раньше, когда
 * отклонения не существовало вовсе.
 */


/** Слепок слота из истории. */
function слепокИстории(сырое: unknown): (ВещьВИстории | null)[] {
  if (!Array.isArray(сырое)) return []
  const out: (ВещьВИстории | null)[] = []
  for (const ячейка of сырое) {
    if (!ячейка || typeof ячейка !== 'object') {
      out.push(null)
      continue
    }
    const в = ячейка as Record<string, unknown>
    const itemId = Math.trunc(Number(в.itemId))
    if (!Number.isFinite(itemId)) {
      out.push(null)
      continue
    }
    const вещь: ВещьВИстории = { itemId, mod: Math.max(0, Math.trunc(Number(в.mod)) || 0) }
    if (typeof в.sa === 'string' && в.sa) вещь.sa = в.sa
    if (в.rare === true) вещь.rare = true
    out.push(вещь)
  }
  return out
}

/**
 * Слоты приводятся к полному набору: сколько бы ячеек ни пришло, в базе
 * их столько, сколько в игре. Иначе добавление слота в справочнике тихо
 * ломало бы старые базы — ячейка была бы, а слота под неё нет.
 */
function normalizeSlotCells(slot: SlotKey, сырое: unknown): (SlotEntry | null)[] {
  const src = Array.isArray(сырое) ? (сырое as SlotEntry[]) : []
  const arr: (SlotEntry | null)[] = new Array(SLOT_MAX[slot]).fill(null)
  for (let i = 0; i < SLOT_MAX[slot]; i++) {
    const e = src[i]
    if (e && typeof e.itemId === 'number') {
      const entry: SlotEntry = { itemId: e.itemId, mod: modOf(e), spans: e.spans }
      // SA и редкий эффект — часть надетой вещи, а не справочника:
      // без переноса они терялись бы при каждой загрузке базы.
      if (typeof e.sa === 'string' && e.sa) entry.sa = e.sa
      if (e.rare === true) entry.rare = true
      arr[i] = entry
    }
  }
  return arr
}

function normalizeSlots(сырое: unknown): Char['slots'] {
  const slots = emptySlots()
  const old = (сырое ?? {}) as Record<string, unknown>
  for (const k of SLOT_KEYS) slots[k] = normalizeSlotCells(k, old[k])
  return slots
}

/**
 * Дополнительные наборы оружия: второй и третий.
 *
 * Приходят из сети, поэтому принимаем только массив объектов и не больше
 * двух наборов. Пустой набор — это тоже набор: человек нажал «Добавить»,
 * и прятать его при следующей загрузке значило бы отменять действие.
 */
function normalizeExtraWeaponSets(сырое: unknown): WeaponSet[] | undefined {
  if (!Array.isArray(сырое)) return undefined
  const out = сырое
    .filter((набор): набор is Record<string, unknown> => !!набор && typeof набор === 'object')
    .slice(0, MAX_WEAPON_SETS - 1)
    .map((набор) => ({
      rhand: normalizeSlotCells('rhand', набор.rhand),
      lhand: normalizeSlotCells('lhand', набор.lhand),
    }))
  return out.length > 0 ? out : undefined
}

/**
 * Дополнительные наборы брони: второй и третий.
 *
 * Приходят из сети, поэтому принимаем только массив объектов и не больше
 * двух наборов. Пустой набор — это тоже набор: человек нажал «Добавить»,
 * и прятать его при следующей загрузке значило бы отменять действие.
 */
function normalizeExtraArmorSets(сырое: unknown): ArmorSet[] | undefined {
  if (!Array.isArray(сырое)) return undefined
  const out = сырое
    .filter((набор): набор is Record<string, unknown> => !!набор && typeof набор === 'object')
    .slice(0, MAX_ARMOR_SETS - 1)
    .map((набор) => ({
      head: normalizeSlotCells('head', набор.head),
      chest: normalizeSlotCells('chest', набор.chest),
      legs: normalizeSlotCells('legs', набор.legs),
      gloves: normalizeSlotCells('gloves', набор.gloves),
      feet: normalizeSlotCells('feet', набор.feet),
    }))
  return out.length > 0 ? out : undefined
}

/**
 * Расписание приводится к виду, в котором на него можно опереться.
 *
 * Из сети приходит что угодно: без расписания, с окном, заканчивающимся
 * раньше начала, с мусором в ключах. Окно с from >= to отбрасываем — прайм,
 * который заканчивается раньше, чем начинается, не значит ничего, а
 * показать его в календаре значит запутать человека.
 */
function normalizeSchedule(сырое: unknown): Schedule {
  if (!сырое || typeof сырое !== 'object') return emptySchedule()
  const s = сырое as Record<string, unknown>
  const out = emptySchedule()

  const положить = (key: string, value: unknown) => {
    if (!isDateKey(key) || key in out.prime) return
    /*
     * null — это отмена из прежней версии базы. Отмены больше нет, и
     * такой день становится просто неназначенным: отличать его от «решения
     * не принято» было незачем.
     */
    if (value === null) return
    const w = windowOf(value)
    if (w) out.prime[key] = w
  }

  // Прайм по дням — нынешний вид.
  const prime = s.prime
  if (prime && typeof prime === 'object' && !Array.isArray(prime)) {
    for (const [key, value] of Object.entries(prime as Record<string, unknown>)) положить(key, value)
  }

  /*
   * Диапазоны были до переделки в по-дневный вид. Разворачиваем их в дни:
   * иначе у того, кто успел ими воспользоваться, расписание молча
   * опустело бы. В базе без диапазонов этот блок не стоит ничего.
   */
  const ranges = s.ranges
  if (Array.isArray(ranges)) {
    for (const r of ranges) {
      if (!r || typeof r !== 'object') continue
      const rr = r as { from?: unknown; to?: unknown; window?: unknown }
      const w = windowOf(rr.window)
      if (!w || typeof rr.from !== 'string' || typeof rr.to !== 'string') continue
      for (const key of daysBetween(rr.from, rr.to)) положить(key, w)
    }
  }

  const offs = s.offs
  if (Array.isArray(offs)) {
    out.offs = [
      ...new Set(offs.filter((k): k is string => typeof k === 'string' && isDateKey(k))),
    ].sort()
  }

  /*
   * Темы прайма. Оставляем только непустые подписи на днях, где прайм
   * действительно есть: тема без времени — это подпись к пустоте, и в
   * клетке она выглядела бы как событие, которого никто не назначал.
   */
  const themes = s.primeTheme
  if (themes && typeof themes === 'object' && !Array.isArray(themes)) {
    for (const [key, value] of Object.entries(themes as Record<string, unknown>)) {
      if (!isDateKey(key) || !(key in out.prime)) continue
      const тема = cleanPrimeTheme(value)
      if (тема) out.primeTheme[key] = тема
    }
  }

  /*
   * Чеклист приводится к списку: пустые пункты выбрасываем, иначе в списке
   * появляются невидимые строки, между которыми нельзя встать курсором, а
   * удалить их нечем.
   *
   * Отметки готовности в базе не хранятся: они личные, живут в текущей
   * вкладке и сбрасываются обновлением страницы. Поле done, если оно
   * осталось от прежней версии, просто игнорируется.
   */
  const checklist = s.checklist
  if (Array.isArray(checklist)) {
    out.checklist = checklist
      .filter((i): i is ChecklistItem => !!i && typeof i === 'object')
      .map((i) => ({
        id: typeof i.id === 'string' && i.id ? i.id : uid('c'),
        text: typeof i.text === 'string' ? i.text.trim() : '',
      }))
      .filter((i) => i.text.length > 0)
  }

  /*
   * Ивенты пати: только с настоящей датой, временем в пределах суток и
   * непустым названием. Чужие id заменяем, повторы отбрасываем, чтобы
   * список можно было безопасно сравнивать и сливать по id.
   */
  const partyEvents = s.partyEvents
  if (Array.isArray(partyEvents)) {
    const занятые = new Set<string>()
    for (const raw of partyEvents) {
      if (!raw || typeof raw !== 'object') continue
      const p = raw as Partial<PartyEvent>
      const name = cleanPartyEventName(p.name)
      if (!name || !isDateKey(p.date)) continue
      const timeRaw = Number(p.time)
      if (!Number.isFinite(timeRaw)) continue
      const durationRaw = Number(p.duration)
      const duration = Number.isFinite(durationRaw)
        ? Math.min(24 * 60, Math.max(0, Math.round(durationRaw)))
        : 0
      const endTimeRaw = Number(p.endTime)
      const endTime =
        p.endTime !== undefined && p.endTime !== null && Number.isFinite(endTimeRaw)
          ? Math.min(1439, Math.max(0, Math.round(endTimeRaw)))
          : undefined
      const weekdays = Array.isArray(p.weekdays)
        ? [
            ...new Set(
              p.weekdays.filter(
                (d): d is number =>
                  typeof d === 'number' && Number.isInteger(d) && d >= 1 && d <= 7,
              ),
            ),
          ].sort((a, b) => a - b)
        : []
      const endDate =
        isDateKey(p.endDate) &&
        (p.endDate > p.date || (weekdays.length > 0 && p.endDate === p.date))
          ? p.endDate
          : undefined
      const excludedDates = Array.isArray(p.excludedDates)
        ? [
            ...new Set(
              p.excludedDates.filter(
                (d): d is string => typeof d === 'string' && isDateKey(d),
              ),
            ),
          ].sort()
        : []
      let id = typeof p.id === 'string' && p.id ? p.id : uid('pe')
      while (занятые.has(id)) id = uid('pe')
      занятые.add(id)
      out.partyEvents.push({
        id,
        name,
        date: p.date,
        ...(endDate ? { endDate } : {}),
        time: Math.min(1439, Math.max(0, Math.round(timeRaw))),
        ...(endTime !== undefined ? { endTime } : {}),
        ...(weekdays.length ? { weekdays } : {}),
        ...(excludedDates.length ? { excludedDates } : {}),
        duration,
      })
    }
    out.partyEvents.sort(
      (a, b) => a.date.localeCompare(b.date) || a.time - b.time || a.name.localeCompare(b.name, 'ru'),
    )
  }

  return out
}

/** Окно приводится к паре чисел, или null, если это не окно. */
function windowOf(сырое: unknown): PrimeWindow | null {
  if (!сырое || typeof сырое !== 'object') return null
  const { from, to } = сырое as { from?: unknown; to?: unknown }
  if (typeof from !== 'number' || typeof to !== 'number') return null
  if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to) return null
  return { from, to }
}

/**
 * Отсутствия персонажа: только даты и только «весь день».
 *
 * В старых базах отметка лежала объектом `{ whole, window }`. Отсутствие на
 * часть дня больше не поддерживается, но терять прежние отметки нельзя:
 * человек отмечал, что его не будет, и после обновления это должно остаться
 * отсутствием на весь день. Новый вид — просто `true`.
 */
function normalizeAway(сырое: unknown): Record<string, true> {
  if (!сырое || typeof сырое !== 'object' || Array.isArray(сырое)) return {}
  const out: Record<string, true> = {}
  for (const [key, value] of Object.entries(сырое as Record<string, unknown>)) {
    if (!isDateKey(key)) continue
    if (value === true) {
      out[key] = true
      continue
    }
    if (!value || typeof value !== 'object') continue
    const v = value as { whole?: unknown; window?: unknown }
    if (v.whole === true || windowOf(v.window)) out[key] = true
  }
  return out
}

/** Опоздания персонажа: только даты и только `true`, как и отсутствия. */
function normalizeLate(сырое: unknown): Record<string, true> {
  if (!сырое || typeof сырое !== 'object' || Array.isArray(сырое)) return {}
  const out: Record<string, true> = {}
  for (const [key, value] of Object.entries(сырое as Record<string, unknown>)) {
    if (isDateKey(key) && value === true) out[key] = true
  }
  return out
}

function normalizeChar(c: Partial<Char>): Char {
  const сабы = Array.isArray(c.subs) ? c.subs : []
  const subUnlocked = c.subUnlocked === true || сабы.length > 0
  const away = normalizeAway(c.away)
  const late = normalizeLate(c.late)
  /*
   * В старых или битых базах день мог оказаться отмечен и отсутствием, и
   * опозданием. Отсутствие важнее: человек именно не придёт, а не опоздает.
   */
  for (const день of Object.keys(away)) delete late[день]
  return {
    id: c.id || uid('c'),
    name: привестиНик(c.name),
    cls: typeof c.cls === 'string' ? c.cls : '',
    level: Math.max(0, Math.trunc(Number(c.level)) || 0),
    // У персонажей, созданных до появления поля, стоит состав: он подходит
    // большинству, и человек поправит, если нужно.
    affil: affilOf(c.affil),
    slots: normalizeSlots(c.slots),
    extraWeaponSets: normalizeExtraWeaponSets(c.extraWeaponSets),
    extraArmorSets: normalizeExtraArmorSets(c.extraArmorSets),
    talents: normalizeTalentPresets(c.talents),
    tattoos: normalizeTattoos(c.tattoos),
    contacts: contactsOf(c.contacts),
    // Сабы есть только у тех, кто прошёл квест. Отметка ставится, когда
    // добавлен первый саб: иначе в старой базе с сабами отметка была бы
    // выключена, и они остались бы невидимыми вместе с квестом.
    subUnlocked,
    // Больше MAX_SUBS в игре не бывает, лишнее отбрасываем — иначе в
    // переключателе появились бы вкладки, которые нельзя увидеть.
    subs: (subUnlocked ? сабы : []).slice(0, MAX_SUBS).map(normalizeSub),
    away,
    ...(Object.keys(late).length ? { late } : {}),
    pa: paOf(c.pa),
    autoloot: autolootOf(c.autoloot),
    // Дату правки не придумываем при чтении: иначе каждый запуск делал бы
    // персонажа «только что обновлённым». Старые записи остаются без неё,
    // и напоминание берёт давность из истории.
    updatedAt:
      typeof c.updatedAt === 'string' && Number.isFinite(Date.parse(c.updatedAt))
        ? c.updatedAt
        : undefined,
  }
}

/**
 * Платный аккаунт приводится к паре «дата покупки + срок».
 *
 * Половинные сведения отбрасываются: дата без срока и срок без даты — это не
 * ПА, а половина ПА, и в шапке такая запись читалась бы как «осталось 0 дней»
 * или «осталось неизвестно сколько». Молчаливая пустота честнее.
 *
 * Срок принимается любым целым до года, а не только из списка PA_DAYS: список
 * — это то, что предлагает форма, а привести базу к нему значило бы выбросить
 * запись, если вариант добавят в игре.
 */
function paOf(сырое: unknown): Pa | undefined {
  if (!сырое || typeof сырое !== 'object') return undefined
  const src = сырое as Record<string, unknown>
  const from = typeof src.from === 'string' ? src.from.trim() : ''
  const days = Math.trunc(Number(src.days))
  if (!isDateKey(from)) return undefined
  if (!Number.isFinite(days) || days < 1 || days > 365) return undefined
  return { from, days }
}

/**
 * Автолут приводится к той же паре «дата + срок», что и ПА.
 *
 * Ноль дней — вечный агатион, а не поломка записи: вечные браслеты в игре
 * есть, и человек должен иметь возможность отметить их, не выдумывая срок.
 * Пустой срок без числа отбрасывается: Number(null) дал бы ноль и тихо
 * превратил бы половину записи в «навсегда».
 */
function autolootOf(сырое: unknown): Autoloot | undefined {
  if (!сырое || typeof сырое !== 'object') return undefined
  const src = сырое as Record<string, unknown>
  const from = typeof src.from === 'string' ? src.from.trim() : ''
  if (!isDateKey(from)) return undefined
  if (src.days === null || src.days === undefined || src.days === '') return undefined
  const days = Math.trunc(Number(src.days))
  if (!Number.isFinite(days) || days < 0 || days > 365) return undefined
  return { from, days }
}

function normalizeSub(s: Partial<Sub>): Sub {
  return {
    id: s.id || uid('s'),
    cls: typeof s.cls === 'string' ? s.cls : '',
    level: Math.max(0, Math.trunc(Number(s.level)) || 0),
    slots: normalizeSlots(s.slots),
    extraWeaponSets: normalizeExtraWeaponSets(s.extraWeaponSets),
    extraArmorSets: normalizeExtraArmorSets(s.extraArmorSets),
    talents: normalizeTalentPresets(s.talents),
    tattoos: normalizeTattoos(s.tattoos),
  }
}

/** Четыре пустых пресета талантов — общая форма для новых и старых веток. */
export function emptyTalentPresets(): TalentPreset[] {
  return Array.from({ length: TALENT_PRESETS }, () => ({ name: '', talents: {} }))
}

/**
 * Пресеты талантов приводятся к четырём ячейкам.
 *
 * Название обрезается до 16 символов, неизвестные id и нулевые уровни
 * отбрасываются, уровень таланта не превышает число его уровней в
 * справочнике. Место пресета в массиве сохраняется: ячейка в блоке — это и
 * есть номер пресета.
 */
function normalizeTalentPresets(raw: unknown): TalentPreset[] {
  const list = Array.isArray(raw) ? raw : []
  return Array.from({ length: TALENT_PRESETS }, (_, index) => {
    const item = list[index]
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { name: '', talents: {} }
    }
    const src = item as { name?: unknown; talents?: unknown }
    const name =
      typeof src.name === 'string' ? Array.from(src.name).slice(0, TALENT_NAME_MAX).join('') : ''
    const talents: Record<string, number> = {}
    if (src.talents && typeof src.talents === 'object' && !Array.isArray(src.talents)) {
      for (const [key, value] of Object.entries(src.talents as Record<string, unknown>)) {
        const id = Number(key)
        const def = TALENT_BY_ID.get(id)
        if (!def) continue
        const level = Math.trunc(Number(value))
        if (!Number.isFinite(level) || level <= 0) continue
        talents[String(id)] = Math.min(def.levels.length, level)
      }
    }
    return { name, talents }
  })
}

/**
 * Татуировки приводятся к трём ячейкам.
 *
 * Пустые id и лишние элементы отбрасываются: в базе могли остаться нули от
 * старой формы, а слотов в игре ровно три. Место в массиве сохраняется —
 * снятие второй краски не переносит третью на её место.
 */
function normalizeTattoos(raw: unknown): (number | null)[] {
  const list = Array.isArray(raw) ? raw : []
  return Array.from({ length: TATTOO_SLOTS }, (_, index) => {
    const id = Number(list[index])
    return Number.isInteger(id) && id > 0 ? id : null
  })
}

/** Принадлежность приводится к одному из трёх значений, остальное — состав. */
function affilOf(сырое: unknown): Affiliation {
  return typeof сырое === 'string' && сырое in AFFIL_LABELS ? (сырое as Affiliation) : DEFAULT_AFFILIATION
}

const AFFIL_LABELS: Record<string, true> = Object.fromEntries(
  AFFILIATIONS.map((a) => [a.key, true]),
)

/**
 * Контакты приводятся к строке, а пустой результат убирается целиком.
 *
 * Если оставить объект из пустых строк, в шапке персонажа будет висеть
 * кнопка контактов, которая ничего не открывает.
 */
function contactsOf(сырое: unknown): Contacts | undefined {
  if (!сырое || typeof сырое !== 'object') return undefined
  const src = сырое as Record<string, unknown>
  const out: Contacts = {}
  for (const ключ of ['realName', 'phone', 'telegram', 'discord'] as const) {
    const v = typeof src[ключ] === 'string' ? (src[ключ] as string).trim() : ''
    if (v) out[ключ] = v
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/**
 * Заточка приводится к числу от 0 до 16.
 *
 * В старых базах она лежала строкой («+16», «ТГ»), поэтому берём первое
 * число из строки: «+16» станет 16, «ТГ» — 0. Всё, что вне диапазона,
 * обрезается, иначе в ячейке появилось бы +99.
 */
function modOf(e: SlotEntry): number | undefined {
  const старое = e as { mod?: unknown; ench?: unknown }
  const сырое = старое.mod ?? старое.ench
  if (сырое === undefined || сырое === null || сырое === '') return undefined
  const n = typeof сырое === 'number' ? сырое : Number(String(сырое).match(/-?\d+/)?.[0])
  if (!Number.isFinite(n)) return undefined
  return Math.min(MAX_MOD, Math.max(0, Math.trunc(n)))
}

/**
 * Ключ пати, которому принадлежит база в этом браузере.
 *
 * Берётся из сохранённой сессии сразу, при загрузке модуля. Пока пати не
 * выбрана — он пустой, и тогда база сохраняется без пометки, а при следующей
 * загрузке та же база читается как чужая и отбрасывается: человек видел
 * «Сохранено», а после перезагрузки — пустой состав. Проверено на живом
 * сайте, поэтому пустой ключ здесь недопустим.
 */
let dbPartyId = loadSession()?.partyId ?? ''

/**
 * Читалась ли база этой пати из браузера.
 *
 * Пустая база после неудачного чтения — заглушка, а не пустая пати, и отдать
 * её как настоящую нельзя: у заглушки своя свежая метка, приложение решает,
 * что человек правил, и отправляет пустоту на сервер поверх настоящей базы.
 * Заметив такое, человек видит «Сохранено», а после перезагрузки — пустой
 * состав, и потерянную правку уже не вернуть.
 *
 * Пока признак снят, синхронизация тянет базу с сервера и не рискует ничего.
 */
let dbПрочитана = false

/**
 * Есть ли в браузере правки, которых ещё нет на сервере.
 *
 * Отдельный признак, а не сравнение меток: у сессии, которая ни разу не
 * видела сервер, сравнивать не с чем. Раньше отсутствие метки считалось
 * правкой само по себе — и старая копия базы уезжала на сервер поверх
 * свежего расписания. Теперь признак ставится только там, где база
 * действительно менялась человеком.
 */
let dbГрязная = false

/** База в браузере прочитана и принадлежит этой пати. */
export function базаПрочитана(): boolean {
  return dbПрочитана
}

/** В браузере есть несохранённые правки этой пати. */
export function естьНесохранённое(): boolean {
  return dbПрочитана && dbГрязная
}

/**
 * Версия, от которой начаты локальные правки.
 *
 * Пусто у старых установок, которые ещё ни разу не сохранялись после
 * появления основы. Тогда автоматическое слияние невозможно, и конфликт
 * разбирается выбором, как раньше.
 */
export function получитьОснову(): Db | null {
  return dbОснова
}

/**
 * Запоминает серверную версию, не трогая локальную.
 *
 * Нужно после записи, во время которой человек успел продолжить править:
 * на сервере теперь лежит отправленное, но выбрасывать новые правки из
 * браузера нельзя. Основа сдвигается, а база остаётся грязной и уйдёт
 * следующей записью.
 */
export function запомнитьОснову(next: unknown): void {
  const normalized = normalizeDb(next)
  dbОснова = { ...normalized, version: DB_VERSION }
  saveBase(dbОснова)
}

/**
 * Метка серверной версии из сохранённой сессии этой же пати.
 *
 * Нужна при чтении базы старого формата: там не было признака «грязная», и
 * отличить несохранённую правку от давно не сверенной копии можно только по
 * метке. Пустая метка ничего не доказывает — такие копии как раз и затирали
 * серверное расписание, поэтому правкой они не считаются.
 *
 * Чужая сессия не подходит: при входе в другую пати в хранилище ещё лежит
 * метка предыдущей, и сравнение с ней выдало бы чужое время за своё.
 */
function меткаСервера(partyId: string): string {
  if (partyId === DEMO_PARTY_ID) return ''
  if (typeof localStorage === 'undefined') return ''
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return ''
    const s = JSON.parse(raw) as { partyId?: unknown; lastSyncedAt?: unknown }
    if (s.partyId !== partyId) return ''
    return typeof s.lastSyncedAt === 'string' ? s.lastSyncedAt : ''
  } catch {
    return ''
  }
}

/**
 * Читает базу из браузера, если она принадлежит этой же пати.
 *
 * Чужая база не подходит: вошедшему в другую пати показывать персонажей
 * предыдущей — значит показать не то, чего он ждёт, и хуже того, отправить
 * правку не туда. Поэтому чужое и повреждённое одинаково дают пустую базу:
 * синхронизация подтянет настоящую с сервера.
 */
function loadState(partyId = dbPartyId): Db {
  dbПрочитана = false
  dbГрязная = false
  if (typeof localStorage === 'undefined') return emptyDb()
  try {
    const raw = localStorage.getItem(partyId === DEMO_PARTY_ID ? DEMO_DB_KEY : DB_KEY)
    if (!raw) return emptyDb()
    const сохранённое = JSON.parse(raw) as { partyId?: string; db?: unknown; dirty?: unknown }
    // База, сохранённая до появления пометки, чужой считается: чей это id,
    // не узнать, а показать лишнее хуже, чем не показать ничего.
    if (!сохранённое.partyId || сохранённое.partyId !== partyId) return emptyDb()
    dbПрочитана = true
    const загруженная = normalizeDb(сохранённое.db)
    /*
     * Старые записи не знают признака «грязная». Считать их правкой нельзя:
     * именно так старая копия без праймов уезжала на сервер. Но если сервер
     * уже был прочитан, а локальная метка новее — это настоящая правка,
     * сделанная до обновления. Её сохраняем: сервер отклонит запись по старой
     * метке, если кто-то успел вперёд, и ничего чужого не потеряется.
     */
    const метка = меткаСервера(partyId)
    dbГрязная =
      сохранённое.dirty === true ||
      (сохранённое.dirty === undefined && метка !== '' && (загруженная.updatedAt ?? '') > метка)
    return загруженная
  } catch {
    /* повреждённые данные не должны ронять приложение */
  }
  return emptyDb()
}

/**
 * Кладёт базу в браузер вместе с пометкой, чьей она пати.
 *
 * Пометка ставится здесь, а не на местах вызова, потому что писать базу будут
 * ещё: забытый приписочный try в одном из них сделал бы базу, которая при
 * следующем чтении посчитается чужой.
 */
function saveState(next: Db, dirty: boolean): void {
  dbГрязная = dirty
  try {
    const key = dbPartyId === DEMO_PARTY_ID ? DEMO_DB_KEY : DB_KEY
    localStorage.setItem(key, JSON.stringify({ partyId: dbPartyId, db: next, dirty }))
  } catch {
    /* приватный режим или переполнение — работаем без сохранения */
  }
}

/**
 * Основа локальных правок из этого браузера.
 *
 * Чужая основа не подходит так же, как чужая база: после входа в другую пати
 * в хранилище ещё лежит версия предыдущей, и слияние с ней приписало бы одному
 * документу изменения другого.
 */
function loadBase(partyId = dbPartyId): Db | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(partyId === DEMO_PARTY_ID ? DEMO_BASE_KEY : BASE_KEY)
    if (!raw) return null
    const сохранённое = JSON.parse(raw) as { partyId?: unknown; db?: unknown }
    if (сохранённое.partyId !== partyId) return null
    if (!сохранённое.db || typeof сохранённое.db !== 'object') return null
    return normalizeDb(сохранённое.db)
  } catch {
    return null
  }
}

function saveBase(next: Db | null): void {
  try {
    const key = dbPartyId === DEMO_PARTY_ID ? DEMO_BASE_KEY : BASE_KEY
    if (next) localStorage.setItem(key, JSON.stringify({ partyId: dbPartyId, db: next }))
    else localStorage.removeItem(key)
  } catch {
    /* приватный режим или переполнение — слияние будет недоступно */
  }
}

/**
 * Основа для чистой копии, сохранённой до появления `pp:base`.
 *
 * Чистая копия — это ровно та версия, которую человек видит и от которой
 * начнёт править. Без неё первая же правка при расхождении с сервером не
 * сможет слиться и покажет выбор, хотя делить нечего.
 *
 * Метку времени берём из самой копии, а не из сессии. Слияние применяется,
 * только когда она совпала с `lastSyncedAt`, и подмена метки выдала бы одну
 * версию за другую. Если метки разошлись, лучше показать выбор, чем сложить
 * документ с чужой основой. Грязную копию основой не делаем: в ней уже лежат
 * несохранённые правки, и слияние приняло бы их за исходное состояние.
 */
function основаИзЧистой(next: Db): Db | null {
  if (!dbПрочитана || dbГрязная) return null
  if (!next.updatedAt) return null
  return { ...next, version: DB_VERSION }
}

let db: Db = loadState(dbPartyId)
let dbОснова: Db | null = loadBase(dbPartyId)
if (!dbОснова) {
  dbОснова = основаИзЧистой(db)
  if (dbОснова) saveBase(dbОснова)
}
const listeners = new Set<() => void>()

function emit() {
  for (const l of listeners) l()
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export function useDb(): Db {
  return useSyncExternalStore(
    subscribe,
    () => db,
    () => db,
  )
}

/**
 * Пояс текущего токена для компонентов.
 *
 * Подписывается на базу и сессию, поэтому при смене часового пояса в
 * настройках компонент перерисуется, а мемоизированные расчёты с датами
 * смогут пересчитаться (пояс входит в их зависимости).
 */
export function useTokenTimeZone(): string {
  useDb()
  useSession()
  return userTimeZone()
}

/**
 * Подпись автора правки.
 *
 * Раньше здесь было поле, куда человек вписывал свой ник. Оно оказалось
 * лишним: кто передвигает вещь в казне и кто сохраняет базу и так известен —
 * это персонаж, ради которого он вошёл по своему токену. Спрашивать то же
 * самое вторым полем — значит получить два разных ответа и историю, где
 * один и тот же человек записан по-разному.
 */
export function авторПравки(): string {
  const кто = session
  if (!кто) return ''
  if (кто.role === 'char' && кто.charId) {
    return db.chars.find((c) => c.id === кто.charId)?.name?.trim() ?? ''
  }
  return 'Мастер'
}

/**
 * Пояс текущего токена → в общий форматтер времени.
 *
 * У мастер-токена пояс лежит в main.masterTz, у токена персонажа — в
 * main.charTz[charId]. Режим auto (или отсутствие записи) отдаёт выбор
 * поясу клиента; ручной режим — выбранному поясу. После смены базы, сессии
 * или токена функция вызывается заново, чтобы весь интерфейс показывал
 * время в одном поясе.
 */
function syncTokenTimeZone(): void {
  const текущая = session
  if (!текущая) {
    setTokenTimeZone(null)
    return
  }
  const настройка =
    текущая.role === 'master'
      ? db.main?.masterTz
      : текущая.charId
        ? db.main?.charTz?.[текущая.charId]
        : undefined
  setTokenTimeZone(настройка?.mode === 'manual' ? настройка.zone : null)
}

/** Любое изменение данных проходит через сюда: метка времени + сохранение. */
function commit(next: Db): void {
  dbПрочитана = true
  db = { ...next, version: DB_VERSION, updatedAt: new Date().toISOString(), updatedBy: авторПравки() }
  saveState(db, true)
  syncTokenTimeZone()
  emit()
}

export function getDb(): Db {
  return db
}

/**
 * Миграция снаряжения, которой нужен справочник предметов.
 *
 * Двуручное оружие занимает обе руки, но по одному itemId этого не видно:
 * признак лежит в справочнике, а не в базе пати. Поэтому такая миграция
 * запускается после его загрузки, а не при чтении базы.
 *
 * Сохраняем только когда есть что менять: иначе каждая загрузка страницы
 * двигала бы updatedAt, и база уезжала бы на сервер без единой правки.
 */
export function migrateGear(items: readonly MarketItem[]): boolean {
  const итог = migrateTwoHanded(db, twoHandedIds(items))
  if (!итог.changed) return false
  commit(итог.db)
  return true
}

/* ---------------------------------------------------------------- персонажи */

export function addChar(partial: Partial<Char> = {}): string {
  const c = normalizeChar({
    ...emptyChar(),
    ...partial,
    updatedAt: new Date().toISOString(),
  })
  commit({ ...db, chars: [...db.chars, c] })
  return c.id
}

export function updateChar(id: string, patch: Partial<Char>): void {
  const прежний = findChar(id)
  const следующий = {
    ...прежний,
    ...patch,
    name: привестиНик(patch.name ?? прежний?.name ?? ''),
    updatedAt: new Date().toISOString(),
  }
  // Уровень и снаряжение правятся и здесь, а не только через слоты персонажа:
  // без этой записи левеление не попало бы в историю и «как я рос» обрывалось
  // бы на том дне, когда переодевали последний раз.
  const записи = прежний ? diffChar(прежний, следующий as Char, авторПравки()) : []
  commit({ ...сИстория(записи), chars: db.chars.map((c) => (c.id === id ? (следующий as Char) : c)) })
}

/**
 * Контакты персонажа.
 *
 * Отдельная функция, а не updateChar, потому что пустые строки должны
 * убираться: иначе в шапке остаётся кнопка контактов у персонажа, у
 * которого заполнено одно поле из четырёх, а остальные пустые.
 */
export function setCharContacts(id: string, contacts: Contacts | undefined): void {
  const updatedAt = new Date().toISOString()
  commit({
    ...db,
    chars: db.chars.map((c) =>
      c.id === id ? { ...c, contacts: contactsOf(contacts), updatedAt } : c,
    ),
  })
}

export function removeChar(id: string): void {
  const charTags = { ...db.charTags }
  delete charTags[id]
  commit({
    ...db,
    chars: db.chars.filter((c) => c.id !== id),
    charTags,
  })
}

/**
 * Тег персонажа: ставит, меняет или убирает мастер-токен.
 *
 * Сервер отдельно проверяет, что токен персонажа не трогает это поле: тег
 * принадлежит мастеру и не должен меняться самим персонажем. Пустой текст
 * означает «убрать тег», как и явный null.
 */
export function setCharTag(charId: string, tag: CharTag | null): void {
  if (!db.chars.some((c) => c.id === charId)) return
  const прежний = db.charTags[charId]
  const charTags = { ...db.charTags }
  if (!tag) {
    if (!прежний) return
    delete charTags[charId]
  } else {
    const норма = normalizeCharTags({ [charId]: tag }, db.chars)[charId]
    if (!норма) {
      if (!прежний) return
      delete charTags[charId]
    } else {
      if (прежний && прежний.text === норма.text && прежний.color === норма.color) return
      charTags[charId] = норма
    }
  }
  commit({ ...db, charTags })
}

/** Перевыпуск мастер-токена отзывает все токены персонажей — и их теги. */
export function clearCharTags(): void {
  if (Object.keys(db.charTags).length === 0) return
  commit({ ...db, charTags: {} })
}

/* ---------------------------------------------------------- основная и сабы */

/**
 * Какая ветка экипировки правится.
 *
 * null — основная профессия, иначе id саб-класса. Всё, что трогает слоты,
 * принимает её: без неё надеть меч на саб и снять с основной профессии было
 * бы не отличить.
 */
export type Branch = {
  charId: string
  subId: string | null
  /**
   * Номер дополнительного набора оружия: 1 или 2. Не задан — первый набор,
   * который лежит в обычных слотах rhand/lhand.
   */
  weaponSet?: number
  /**
   * Номер дополнительного набора брони: 1 или 2. Не задан — первый набор,
   * который лежит в обычных слотах head/chest/legs/gloves/feet.
   */
  armorSet?: number
}

function findChar(charId: string): Char | undefined {
  return db.chars.find((c) => c.id === charId)
}

/** Слоты ветки. Для отсутствующего саба — пустые, а не чужие. */
function slotsOf(char: Char, subId: string | null): Char['slots'] {
  if (!subId) return char.slots
  return char.subs.find((s) => s.id === subId)?.slots ?? emptySlots()
}

/** Дополнительные наборы оружия ветки. */
function extraWeaponSetsOf(char: Char, subId: string | null): WeaponSet[] | undefined {
  if (!subId) return char.extraWeaponSets
  return char.subs.find((s) => s.id === subId)?.extraWeaponSets
}

/** Дополнительные наборы брони ветки. */
function extraArmorSetsOf(char: Char, subId: string | null): ArmorSet[] | undefined {
  if (!subId) return char.extraArmorSets
  return char.subs.find((s) => s.id === subId)?.extraArmorSets
}

/** Татуировки ветки: у основы и каждого саба свои три слота. */
export function tattoosOf(char: Char, subId: string | null): (number | null)[] {
  const raw = subId ? char.subs.find((s) => s.id === subId)?.tattoos : char.tattoos
  return normalizeTattoos(raw)
}

/** Копия персонажа с заменёнными татуировками выбранной ветки. */
function withTattoos(char: Char, subId: string | null, tattoos: (number | null)[]): Char {
  const next = normalizeTattoos(tattoos)
  if (!subId) return { ...char, tattoos: next }
  return {
    ...char,
    subs: char.subs.map((sub) => (sub.id === subId ? { ...sub, tattoos: next } : sub)),
  }
}

/** Пресеты талантов ветки: у основы и каждого саба свои четыре. */
export function talentsOf(char: Char, subId: string | null): TalentPreset[] {
  const raw = subId ? char.subs.find((s) => s.id === subId)?.talents : char.talents
  return normalizeTalentPresets(raw)
}

/** Копия персонажа с заменёнными пресетами талантов выбранной ветки. */
function withTalents(char: Char, subId: string | null, talents: TalentPreset[]): Char {
  const next = normalizeTalentPresets(talents)
  if (!subId) return { ...char, talents: next }
  return {
    ...char,
    subs: char.subs.map((sub) => (sub.id === subId ? { ...sub, talents: next } : sub)),
  }
}

/** Профессия выбранной ветки: у саба своя, у основы — профессия персонажа. */
function classOfBranch(char: Char, subId: string | null): string {
  if (!subId) return char.cls
  return char.subs.find((sub) => sub.id === subId)?.cls ?? ''
}

/**
 * Копия персонажа с новыми слотами, наборами оружия и наборами брони.
 *
 * Всё лежит в одном месте — у основной профессии или у выбранного саба, —
 * поэтому менять части надо вместе: иначе удаление набора, сдвинувшее первый
 * набор на место второго, оставило бы старые слоты в другой ветке.
 */
function withGearParts(
  char: Char,
  subId: string | null,
  slots: Char['slots'],
  extraWeaponSets: WeaponSet[] | undefined,
  extraArmorSets: ArmorSet[] | undefined,
): Char {
  const оружие = extraWeaponSets && extraWeaponSets.length > 0 ? extraWeaponSets : undefined
  const броня = extraArmorSets && extraArmorSets.length > 0 ? extraArmorSets : undefined
  if (!subId) {
    return { ...char, slots, extraWeaponSets: оружие, extraArmorSets: броня }
  }
  return {
    ...char,
    subs: char.subs.map((s) =>
      s.id === subId ? { ...s, slots, extraWeaponSets: оружие, extraArmorSets: броня } : s,
    ),
  }
}

/**
 * Копия персонажа с изменёнными слотами ветки.
 *
 * Правила надевания работают с GearHolder — любым набором слотов, — и
 * правят его на месте. Осталось разложить результат обратно: в основную
 * профессию или в нужного саба, в первый набор, в дополнительный набор
 * оружия или в дополнительный набор брони.
 */
function withGear(
  char: Char,
  subId: string | null,
  mutate: (h: GearHolder) => void,
  weaponSet = 0,
  armorSet = 0,
): Char {
  if (weaponSet > 0) {
    const sets = [...(extraWeaponSetsOf(char, subId) ?? [])]
    const набор = sets[weaponSet - 1]
    if (!набор) return char
    const holder: GearHolder = {
      slots: weaponSetSlots({
        rhand: [...набор.rhand],
        lhand: [...набор.lhand],
      }),
    }
    mutate(holder)
    sets[weaponSet - 1] = {
      rhand: holder.slots.rhand ?? new Array(SLOTS.rhand.max).fill(null),
      lhand: holder.slots.lhand ?? new Array(SLOTS.lhand.max).fill(null),
    }
    return withGearParts(
      char,
      subId,
      slotsOf(char, subId),
      sets,
      extraArmorSetsOf(char, subId),
    )
  }

  if (armorSet > 0) {
    const sets = [...(extraArmorSetsOf(char, subId) ?? [])]
    const набор = sets[armorSet - 1]
    if (!набор) return char
    const holder: GearHolder = {
      slots: armorSetSlots({
        head: [...набор.head],
        chest: [...набор.chest],
        legs: [...набор.legs],
        gloves: [...набор.gloves],
        feet: [...набор.feet],
      }),
    }
    mutate(holder)
    sets[armorSet - 1] = {
      head: holder.slots.head ?? new Array(SLOTS.head.max).fill(null),
      chest: holder.slots.chest ?? new Array(SLOTS.chest.max).fill(null),
      legs: holder.slots.legs ?? new Array(SLOTS.legs.max).fill(null),
      gloves: holder.slots.gloves ?? new Array(SLOTS.gloves.max).fill(null),
      feet: holder.slots.feet ?? new Array(SLOTS.feet.max).fill(null),
    }
    return withGearParts(
      char,
      subId,
      slotsOf(char, subId),
      extraWeaponSetsOf(char, subId),
      sets,
    )
  }

  const holder: GearHolder = { slots: { ...slotsOf(char, subId) } }
  mutate(holder)
  return withGearParts(
    char,
    subId,
    holder.slots,
    extraWeaponSetsOf(char, subId),
    extraArmorSetsOf(char, subId),
  )
}

/** Есть ли у персонажа такой саб. Иначе правка ушла бы в никуда. */
function hasSub(char: Char, subId: string | null): boolean {
  return subId === null || char.subs.some((s) => s.id === subId)
}

/** Слоты выбранного набора: первого, дополнительного оружия или брони. */
function cellsOf(
  char: Char,
  target: Branch,
): Partial<Record<SlotKey, (SlotEntry | null)[]>> {
  const номерОружия = target.weaponSet ?? 0
  if (номерОружия > 0) {
    const набор = (extraWeaponSetsOf(char, target.subId) ?? [])[номерОружия - 1]
    return набор ? weaponSetSlots(набор) : {}
  }
  const номерБрони = target.armorSet ?? 0
  if (номерБрони > 0) {
    const набор = (extraArmorSetsOf(char, target.subId) ?? [])[номерБрони - 1]
    return набор ? armorSetSlots(набор) : {}
  }
  return slotsOf(char, target.subId)
}

/**
 * Разница между двумя состояниями персонажа.
 *
 * Сравниваются только снаряжение и уровень: переодевание и левеление — это то,
 * ради чего история и заводилась. Имя, класс, контакты и отсутствия меняются
 * часто и ничего не говорят о том, как рос персонаж.
 *
 * Двуручное оружие занимает два слота, поэтому надеть его — две записи. Это
 * верно, а не дубль: состояние действительно изменилось в обоих слотах, и при
 * обратном ходе оба и откатываются.
 */
function diffChar(было: Char, стало: Char, кто: string): Изменение[] {
  const ts = new Date().toISOString()
  const записи: Изменение[] = []

  if (было.level !== стало.level) {
    записи.push({ ts, кто, charId: стало.id, вид: 'уровень', было: было.level, стало: стало.level })
  }

  interface ВеткаДляСравнения {
    subId: string | null
    slots: Char['slots']
    extraWeaponSets?: readonly WeaponSet[]
    extraArmorSets?: readonly ArmorSet[]
  }

  const ветки: ВеткаДляСравнения[] = [
    {
      subId: null,
      slots: было.slots,
      extraWeaponSets: было.extraWeaponSets,
      extraArmorSets: было.extraArmorSets,
    },
    ...было.subs.map((s) => ({
      subId: s.id,
      slots: s.slots,
      extraWeaponSets: s.extraWeaponSets,
      extraArmorSets: s.extraArmorSets,
    })),
  ]
  const новыеВетки = new Map<string | null, ВеткаДляСравнения>([
    [
      null,
      {
        subId: null,
        slots: стало.slots,
        extraWeaponSets: стало.extraWeaponSets,
        extraArmorSets: стало.extraArmorSets,
      },
    ],
    ...стало.subs.map(
      (s) =>
        [
          s.id,
          {
            subId: s.id,
            slots: s.slots,
            extraWeaponSets: s.extraWeaponSets,
            extraArmorSets: s.extraArmorSets,
          },
        ] as [string, ВеткаДляСравнения],
    ),
  ])

  for (const ветка of ветки) {
    const после = новыеВетки.get(ветка.subId)
    const послеСлоты = после?.slots ?? emptySlots()
    for (const слот of SLOT_KEYS) {
      const прежде = слепокЯчеек(ветка.slots[слот])
      const теперь = слепокЯчеек(послеСлоты[слот])
      if (слепкиРавны(прежде, теперь)) continue
      записи.push({
        ts,
        кто,
        charId: стало.id,
        вид: 'слот',
        слот,
        subId: ветка.subId,
        было: прежде,
        стало: теперь,
      })
    }

    /*
     * Дополнительные наборы сравниваются отдельно: у них нет собственных
     * слотов в SLOT_KEYS, но оружие в них — такая же часть экипировки, и
     * без этого история молчала бы о правках второго и третьего наборов.
     * Номер набора хранится в записи, чтобы откат попал в тот же набор.
     */
    const старыеНаборы = ветка.extraWeaponSets ?? []
    const новыеНаборы = после?.extraWeaponSets ?? []
    const количествоНаборов = Math.max(старыеНаборы.length, новыеНаборы.length)
    for (let i = 0; i < количествоНаборов; i++) {
      for (const слот of WEAPON_SLOTS) {
        const пустые = new Array(SLOT_MAX[слот]).fill(null)
        const прежде = слепокЯчеек(старыеНаборы[i]?.[слот] ?? пустые)
        const теперь = слепокЯчеек(новыеНаборы[i]?.[слот] ?? пустые)
        if (слепкиРавны(прежде, теперь)) continue
        записи.push({
          ts,
          кто,
          charId: стало.id,
          вид: 'слот',
          слот,
          subId: ветка.subId,
          weaponSet: i + 1,
          было: прежде,
          стало: теперь,
        })
      }
    }

    /*
     * Наборы брони сравниваются так же, как наборы оружия: у них нет
     * собственных слотов в SLOT_KEYS, но броня в них — такая же часть
     * экипировки, и без этого история молчала бы о правках второго и
     * третьего наборов. Номер набора отдельный от weaponSet: номера
     * наборов брони и оружия независимы.
     */
    const стараяБроня = ветка.extraArmorSets ?? []
    const новаяБроня = после?.extraArmorSets ?? []
    const количествоБрони = Math.max(стараяБроня.length, новаяБроня.length)
    for (let i = 0; i < количествоБрони; i++) {
      for (const слот of ARMOR_SLOTS) {
        const пустые = new Array(SLOT_MAX[слот]).fill(null)
        const прежде = слепокЯчеек(стараяБроня[i]?.[слот] ?? пустые)
        const теперь = слепокЯчеек(новаяБроня[i]?.[слот] ?? пустые)
        if (слепкиРавны(прежде, теперь)) continue
        записи.push({
          ts,
          кто,
          charId: стало.id,
          вид: 'слот',
          слот,
          subId: ветка.subId,
          armorSet: i + 1,
          было: прежде,
          стало: теперь,
        })
      }
    }
  }

  return записи
}

/**
 * Слепок слота для истории: все ячейки, а не только первая.
 *
 * В кольцах и серьгах вещей по две, и средняя заточка по одной из них считалась
 * бы вдвое выше настоящей, а восстановление прошлого состояния оставило бы
 * вторую ячейку такой, какой она стала сегодня.
 */
function слепокЯчеек(ячейки: (SlotEntry | null)[] | undefined): (ВещьВИстории | null)[] {
  const out: (ВещьВИстории | null)[] = []
  for (const вещь of ячейки ?? []) {
    if (!вещь) {
      out.push(null)
      continue
    }
    const слепок: ВещьВИстории = {
      itemId: вещь.itemId,
      mod: Math.max(0, Math.trunc(вещь.mod ?? 0) || 0),
    }
    if (вещь.sa) слепок.sa = вещь.sa
    if (вещь.rare) слепок.rare = true
    out.push(слепок)
  }
  return out
}

/** Одинаковы ли слепки по содержимому, а не по ссылкам. */
function слепкиРавны(
  один: (ВещьВИстории | null)[],
  два: (ВещьВИстории | null)[],
): boolean {
  if (один.length !== два.length) return false
  return один.every(
    (вещь, i) =>
      (вещь === null) === (два[i] === null) &&
      (вещь === null ||
        (вещь.itemId === два[i]!.itemId &&
          вещь.mod === два[i]!.mod &&
          вещь.sa === два[i]!.sa &&
          !!вещь.rare === !!два[i]!.rare)),
  )
}

/** История со свежими записями, обрезанная по потолку. */
function сИстория(записи: Изменение[]): Db {
  if (записи.length === 0) return db
  return { ...db, history: [...(db.history ?? []), ...записи].slice(-ПОТОЛОК_ИСТОРИИ) }
}

function commitChar(charId: string, next: Char): void {
  const прежний = findChar(charId)
  const обновлённый = { ...next, updatedAt: new Date().toISOString() }
  const записи = прежний ? diffChar(прежний, обновлённый, авторПравки()) : []
  commit({
    ...сИстория(записи),
    chars: db.chars.map((c) => (c.id === charId ? обновлённый : c)),
  })
}

/**
 * Отметка «квест на саб-класс пройден».
 *
 * Снимание отметки прячет сабов, но не стирает: отметили по ошибке —
 * вернули и ничего не потеряли. Проверку на MAX_SUBS держит addSub, здесь
 * она тоже нужна: в базе могло прийти четвёртый.
 */
export function setSubUnlocked(charId: string, on: boolean): void {
  const char = findChar(charId)
  if (!char) return
  commitChar(charId, {
    ...char,
    subUnlocked: on,
    subs: on ? char.subs.slice(0, MAX_SUBS) : char.subs,
  })
}

/**
 * Добавляет саб-класс и возвращает его id, либо null, если добавлять нельзя.
 *
 * Отказ здесь, а не в интерфейсе: кнопка может остаться на экране после
 * того, как данные обновились с сервера, где сабов уже три.
 */
export function addSub(charId: string): string | null {
  const char = findChar(charId)
  if (!char || !char.subUnlocked || char.subs.length >= MAX_SUBS) return null
  const sub = emptySub()
  commitChar(charId, { ...char, subs: [...char.subs, sub] })
  return sub.id
}

/** Правка профессии и уровня саб-класса. */
export function updateSub(charId: string, subId: string, patch: Partial<Sub>): void {
  const char = findChar(charId)
  if (!char || !hasSub(char, subId)) return
  commitChar(charId, {
    ...char,
    subs: char.subs.map((s) => (s.id === subId ? { ...s, ...patch } : s)),
  })
}

/** Удаляет саб-класс вместе с его экипировкой. */
export function removeSub(charId: string, subId: string): void {
  const char = findChar(charId)
  if (!char) return
  commitChar(charId, { ...char, subs: char.subs.filter((s) => s.id !== subId) })
}

/**
 * Делает выбранный саб основной профессией, а основу ставит на его место.
 *
 * Меняются местами целые профили: профессия, уровень и экипировка. Иначе
 * бывшая основа осталась бы с чужими доспехами, а новый основной — без
 * своих. Саб сохраняет id, чтобы открытая вкладка не потерялась.
 *
 * История здесь не пишется: это не переодевание и не рост уровня, а обмен
 * местами. Иначе один клик записал бы десятки «снял/надел» по каждому слоту
 * и вытеснил бы из неё настоящие изменения.
 */
export function makeSubMain(charId: string, subId: string): boolean {
  const char = findChar(charId)
  const sub = char?.subs.find((s) => s.id === subId)
  if (!char || !sub) return false

  const бывшаяОснова: Sub = {
    id: sub.id,
    cls: char.cls,
    level: char.level,
    slots: char.slots,
    extraWeaponSets: char.extraWeaponSets,
    extraArmorSets: char.extraArmorSets,
    talents: char.talents,
    tattoos: char.tattoos,
  }

  commit({
    ...db,
    chars: db.chars.map((c) =>
      c.id === charId
        ? {
            ...c,
            cls: sub.cls,
            level: sub.level,
            slots: sub.slots,
            extraWeaponSets: sub.extraWeaponSets,
            extraArmorSets: sub.extraArmorSets,
            talents: sub.talents,
            tattoos: sub.tattoos,
            subs: c.subs.map((s) => (s.id === subId ? бывшаяОснова : s)),
            updatedAt: new Date().toISOString(),
          }
        : c,
    ),
  })
  return true
}

/**
 * Добавляет пустой набор оружия и возвращает его номер.
 *
 * Номер — тот же, что ждёт Branch.weaponSet: 1 у второго набора, 2 у
 * третьего. Первый набор существует всегда и создаётся вместе с веткой.
 * Отказ здесь, а не только в кнопке: база могла обновиться с сервера, пока
 * человек смотрел на карточку.
 */
export function addWeaponSet(target: Branch): number | null {
  const char = findChar(target.charId)
  if (!char || !hasSub(char, target.subId)) return null
  const наборы = extraWeaponSetsOf(char, target.subId) ?? []
  if (1 + наборы.length >= MAX_WEAPON_SETS) return null
  const следующие = [...наборы, emptyWeaponSet()]
  commitChar(
    target.charId,
    withGearParts(
      char,
      target.subId,
      slotsOf(char, target.subId),
      следующие,
      extraArmorSetsOf(char, target.subId),
    ),
  )
  return следующие.length
}

/**
 * Удаляет набор оружия. Последний набор не удаляется.
 *
 * Если удаляют первый, на его место встаёт второй: первый набор — это
 * обычные слоты rhand/lhand, и оставлять их пустыми, сдвигая остальные,
 * значило бы потерять оружие без всякой причины.
 */
export function removeWeaponSet(target: Branch, weaponSet: number): void {
  const char = findChar(target.charId)
  if (!char || !hasSub(char, target.subId)) return
  const наборы = [...(extraWeaponSetsOf(char, target.subId) ?? [])]
  if (1 + наборы.length <= 1) return

  const номер = Math.trunc(weaponSet)
  if (!Number.isFinite(номер) || номер < 0) return

  if (номер === 0) {
    const [первый, ...остальные] = наборы
    if (!первый) return
    const слоты = {
      ...slotsOf(char, target.subId),
      rhand: первый.rhand,
      lhand: первый.lhand,
    }
    commitChar(
      target.charId,
      withGearParts(
        char,
        target.subId,
        слоты,
        остальные,
        extraArmorSetsOf(char, target.subId),
      ),
    )
    return
  }

  const индекс = номер - 1
  if (!наборы[индекс]) return
  наборы.splice(индекс, 1)
  commitChar(
    target.charId,
    withGearParts(
      char,
      target.subId,
      slotsOf(char, target.subId),
      наборы,
      extraArmorSetsOf(char, target.subId),
    ),
  )
}

/**
 * Добавляет пустой набор брони и возвращает его номер.
 *
 * Номер — тот же, что ждёт Branch.armorSet: 1 у второго набора, 2 у
 * третьего. Первый набор существует всегда и создаётся вместе с веткой.
 * Отказ здесь, а не только в кнопке: база могла обновиться с сервера, пока
 * человек смотрел на карточку.
 */
export function addArmorSet(target: Branch): number | null {
  const char = findChar(target.charId)
  if (!char || !hasSub(char, target.subId)) return null
  const наборы = extraArmorSetsOf(char, target.subId) ?? []
  if (1 + наборы.length >= MAX_ARMOR_SETS) return null
  const следующие = [...наборы, emptyArmorSet()]
  commitChar(
    target.charId,
    withGearParts(
      char,
      target.subId,
      slotsOf(char, target.subId),
      extraWeaponSetsOf(char, target.subId),
      следующие,
    ),
  )
  return следующие.length
}

/**
 * Удаляет набор брони. Последний набор не удаляется.
 *
 * Если удаляют первый, на его место встаёт второй: первый набор — это
 * обычные слоты брони, и оставлять их пустыми, сдвигая остальные, значило
 * бы потерять доспех без всякой причины.
 */
export function removeArmorSet(target: Branch, armorSet: number): void {
  const char = findChar(target.charId)
  if (!char || !hasSub(char, target.subId)) return
  const наборы = [...(extraArmorSetsOf(char, target.subId) ?? [])]
  if (1 + наборы.length <= 1) return

  const номер = Math.trunc(armorSet)
  if (!Number.isFinite(номер) || номер < 0) return

  if (номер === 0) {
    const [первый, ...остальные] = наборы
    if (!первый) return
    const слоты = {
      ...slotsOf(char, target.subId),
      head: первый.head,
      chest: первый.chest,
      legs: первый.legs,
      gloves: первый.gloves,
      feet: первый.feet,
    }
    commitChar(
      target.charId,
      withGearParts(
        char,
        target.subId,
        слоты,
        extraWeaponSetsOf(char, target.subId),
        остальные,
      ),
    )
    return
  }

  const индекс = номер - 1
  if (!наборы[индекс]) return
  наборы.splice(индекс, 1)
  commitChar(
    target.charId,
    withGearParts(
      char,
      target.subId,
      slotsOf(char, target.subId),
      extraWeaponSetsOf(char, target.subId),
      наборы,
    ),
  )
}

/**
 * Надевает предмет с учётом правил занятости слотов.
 * Возвращает подписи слотов, которые пришлось занять заново.
 */
export function equipItem(
  target: Branch,
  slot: SlotKey,
  index: number,
  item: MarketItem,
  choice?: ItemEffectChoice,
): string[] {
  const char = findChar(target.charId)
  if (!char || !hasSub(char, target.subId)) return []
  if ((target.weaponSet ?? 0) > 0 && !WEAPON_SLOTS.includes(slot as (typeof WEAPON_SLOTS)[number])) {
    return []
  }
  if ((target.armorSet ?? 0) > 0 && !ARMOR_SLOTS.includes(slot as (typeof ARMOR_SLOTS)[number])) {
    return []
  }

  let displaced: string[] = []
  const copy = withGear(
    char,
    target.subId,
    (h) => {
      displaced = equip(h, slot, index, item, choice)
    },
    target.weaponSet ?? 0,
    target.armorSet ?? 0,
  )
  commitChar(target.charId, copy)
  return displaced
}

/** Снимает предмет. Двуручное оружие и цельная броня освобождают оба слота. */
export function unequipItem(target: Branch, slot: SlotKey, index: number): void {
  const char = findChar(target.charId)
  if (!char || !hasSub(char, target.subId)) return
  if ((target.weaponSet ?? 0) > 0 && !WEAPON_SLOTS.includes(slot as (typeof WEAPON_SLOTS)[number])) {
    return
  }
  if ((target.armorSet ?? 0) > 0 && !ARMOR_SLOTS.includes(slot as (typeof ARMOR_SLOTS)[number])) {
    return
  }
  commitChar(
    target.charId,
    withGear(
      char,
      target.subId,
      (h) => unequip(h, slot, index),
      target.weaponSet ?? 0,
      target.armorSet ?? 0,
    ),
  )
}

/**
 * Ставит краску в слот татуировки. null очищает слот.
 *
 * Татуировки не участвуют в наборах оружия и брони: это свойства ветки,
 * поэтому номер набора в Branch здесь не используется.
 */
export function setTattoo(target: Branch, index: number, itemId: number | null): void {
  const char = findChar(target.charId)
  if (!char || !hasSub(char, target.subId)) return
  if (!Number.isInteger(index) || index < 0 || index >= TATTOO_SLOTS) return
  const id = Number(itemId)
  const clean = Number.isInteger(id) && id > 0 ? id : null
  const tattoos = tattoosOf(char, target.subId).slice()
  if (tattoos[index] === clean) return
  tattoos[index] = clean
  commitChar(target.charId, withTattoos(char, target.subId, tattoos))
}

export function removeTattoo(target: Branch, index: number): void {
  setTattoo(target, index, null)
}

/**
 * Название пресета талантов. Пустое имя допустимо: в ячейке тогда стоит
 * «Пресет N».
 */
export function setTalentPresetName(target: Branch, index: number, name: string): void {
  const char = findChar(target.charId)
  if (!char || !hasSub(char, target.subId)) return
  if (!Number.isInteger(index) || index < 0 || index >= TALENT_PRESETS) return
  const presets = talentsOf(char, target.subId)
  const clean = Array.from(String(name ?? '')).slice(0, TALENT_NAME_MAX).join('')
  if (presets[index].name === clean) return
  presets[index] = { ...presets[index], name: clean }
  commitChar(target.charId, withTalents(char, target.subId, presets))
}

/**
 * Уровень таланта в пресете ветки. Ноль снимает талант.
 *
 * Проверки здесь, а не только в окне: база могла обновиться с сервера, пока
 * окно открыто, и тогда поднятие уровня сверх запаса или чужой архетип не
 * должны записаться. Очки копятся на персонаже, поэтому бюджет — общий запас
 * основы и всех сабов, а тратится независимо в каждом пресете.
 */
export function setTalentLevel(
  target: Branch,
  index: number,
  talentId: number,
  level: number,
): void {
  const char = findChar(target.charId)
  if (!char || !hasSub(char, target.subId)) return
  if (!Number.isInteger(index) || index < 0 || index >= TALENT_PRESETS) return
  const def = TALENT_BY_ID.get(Number(talentId))
  if (!def) return

  const cls = classOfBranch(char, target.subId)
  if (!talentsForClass(cls).some((talent) => talent.id === def.id)) return

  const next = Math.trunc(Number(level))
  if (!Number.isFinite(next) || next < 0 || next > def.levels.length) return

  const presets = talentsOf(char, target.subId)
  const preset = presets[index]
  const old = talentLevelIn(preset, def.id)
  if (old === next) return

  if (next > old) {
    const budget = characterTalentPoints(char)
    const spent = presetSpentPoints(preset, cls)
    if (spent[def.kind] - old + next > budget[def.kind]) return
  }

  const talents = { ...preset.talents }
  if (next === 0) delete talents[String(def.id)]
  else talents[String(def.id)] = next
  presets[index] = { ...preset, talents }
  commitChar(target.charId, withTalents(char, target.subId, presets))
}

/** Снимает все таланты пресета, оставляя его название. */
export function clearTalentPreset(target: Branch, index: number): void {
  const char = findChar(target.charId)
  if (!char || !hasSub(char, target.subId)) return
  if (!Number.isInteger(index) || index < 0 || index >= TALENT_PRESETS) return
  const presets = talentsOf(char, target.subId)
  if (Object.keys(presets[index].talents).length === 0) return
  presets[index] = { ...presets[index], talents: {} }
  commitChar(target.charId, withTalents(char, target.subId, presets))
}

/**
 * Вторая клетка, если предмет занимает обе.
 *
 * Двуручное оружие лежит и в правой руке, и в левой, цельная броня — в
 * верхе и в низу. В базе это две записи одного предмета, и без сверки они
 * расходятся: заточка, поставленная в одной клетке, не появлялась бы в
 * другой, а на экране один и тот же предмет показывал бы разные значения.
 *
 * Само правило поиска пары живёт в slots.ts — там же, где надевание и
 * снятие. Держать его здесь в третий раз значит через месяц забыть, что
 * одно из правил поправили, а другое нет.
 */
function partnerEntry(
  holder: GearHolder,
  slot: SlotKey,
  index: number,
): { slot: SlotKey; index: number } | null {
  const entry = holder.slots[slot]?.[index]
  if (!entry) return null

  const другой = partnerOf(holder, slot, entry.itemId, entry.spans === true)
  if (!другой) return null

  const позиция = (holder.slots[другой] ?? []).findIndex(
    (e) => e?.itemId === entry.itemId && (e?.spans === true || entry.spans === true),
  )
  return позиция === -1 ? null : { slot: другой, index: позиция }
}

/**
 * Заточка надетой вещи.
 *
 * Это не отдельный предмет, а свойство вещи в слоте: при снятии и
 * надевании заново она сбрасывается, как и заточка в игре.
 */
export function setSlotMod(
  target: Branch,
  slot: SlotKey,
  index: number,
  mod: number,
): void {
  const char = findChar(target.charId)
  if (!char || !hasSub(char, target.subId)) return
  if ((target.weaponSet ?? 0) > 0 && !WEAPON_SLOTS.includes(slot as (typeof WEAPON_SLOTS)[number])) {
    return
  }
  if ((target.armorSet ?? 0) > 0 && !ARMOR_SLOTS.includes(slot as (typeof ARMOR_SLOTS)[number])) {
    return
  }
  const cur = cellsOf(char, target)[slot]?.[index]
  if (!cur) return

  const значение = Math.min(MAX_MOD, Math.max(0, Math.trunc(mod) || 0))
  const copy = withGear(
    char,
    target.subId,
    (h) => {
      const arr = [...(h.slots[slot] ?? [])]
      arr[index] = { ...cur, mod: значение || undefined }
      h.slots[slot] = arr

      // У многослотного предмета вторая клетка показывает то же самое.
      const пара = partnerEntry(h, slot, index)
      const второй = пара ? h.slots[пара.slot]?.[пара.index] : null
      if (пара && второй) {
        const arr2 = [...(h.slots[пара.slot] ?? [])]
        arr2[пара.index] = { ...второй, mod: значение || undefined }
        h.slots[пара.slot] = arr2
      }
    },
    target.weaponSet ?? 0,
    target.armorSet ?? 0,
  )

  commitChar(target.charId, copy)
}

/* --------------------------------------------------------------- расписание */

/**
 * Прайм на выбранные дни.
 *
 * Выходной при этом снимается. Раньше он оставался, и тогда прайм писался в
 * базу, но календарь всё равно показывал «выходной»: выходной проверялся
 * первым, и время под ним было не видно. Выглядело это как «изменения не
 * записываются», хотя запись была. Сказать «в этот день играем с 20:00» и
 * оставить рядом «выходной» — противоречие, и лучше снимать тот, кто слабее.
 */
export function assignPrime(days: string[], window: PrimeWindow, theme = ''): void {
  const s = db.schedule
  commit({
    ...db,
    schedule: {
      ...s,
      prime: setPrime(s.prime, days, window),
      primeTheme: setPrimeTheme(s.primeTheme, days, theme),
      offs: removeOffs(s.offs, days),
    },
  })
}

/**
 * Очищает дни: снимает и прайм, и выходной.
 *
 * Одной кнопкой потому, что это одно и то же «здесь ничего не решено»:
 * оставлять после очистки выходной было бы странно — человек снял всё
 * назначение, а часть его осталась бы висеть.
 */
export function clearPrime(days: string[]): void {
  const s = db.schedule
  commit({
    ...db,
    schedule: {
      ...s,
      prime: clearPrimeRule(s.prime, days),
      primeTheme: clearPrimeTheme(s.primeTheme, days),
      offs: removeOffs(s.offs, days),
    },
  })
}

export function markOffs(days: string[]): void {
  const s = db.schedule
  commit({
    ...db,
    schedule: {
      ...s,
      offs: addOffs(s.offs, days),
      // Выходной отменяет прайм на день, а тема прайма без прайма не значит
      // ничего: оставлять её скрытой до снятия выходного — хранить загадку.
      primeTheme: clearPrimeTheme(s.primeTheme, days),
    },
  })
}

/** Снимает выходной. Прайм, назначенный на этот день, остаётся. */
export function unmarkOffs(days: string[]): void {
  const s = db.schedule
  commit({ ...db, schedule: { ...s, offs: removeOffs(s.offs, days) } })
}

/**
 * Добавляет ивент пати. Дата и время уже московские — так их хранит база.
 *
 * Пустое название, кривая дата или время вне суток не создают запись:
 * вернём null, чтобы форма могла не закрыться, если поля не дозаполнены.
 */
export function addPartyEvent(input: {
  name: string
  date: string
  endDate?: string
  time: number
  endTime?: number
  weekdays?: number[]
  duration?: number
}): string | null {
  const name = cleanPartyEventName(input.name)
  if (!name || !isDateKey(input.date)) return null
  const timeRaw = Number(input.time)
  if (!Number.isFinite(timeRaw)) return null
  const time = Math.min(1439, Math.max(0, Math.round(timeRaw)))
  const weekdays = Array.isArray(input.weekdays)
    ? [
        ...new Set(
          input.weekdays.filter(
            (d) => Number.isInteger(d) && d >= 1 && d <= 7,
          ),
        ),
      ].sort((a, b) => a - b)
    : []
  let endDate: string | undefined
  if (input.endDate) {
    if (!isDateKey(input.endDate) || input.endDate < input.date) return null
    if (input.endDate > input.date || (weekdays.length > 0 && input.endDate === input.date)) {
      endDate = input.endDate
    }
  }
  let endTime: number | undefined
  if (input.endTime !== undefined) {
    const endTimeRaw = Number(input.endTime)
    if (!Number.isFinite(endTimeRaw)) return null
    const cleanEndTime = Math.min(1439, Math.max(0, Math.round(endTimeRaw)))
    if (cleanEndTime !== time) endTime = cleanEndTime
  }
  const durationRaw = Number(input.duration ?? 0)
  const duration = Number.isFinite(durationRaw)
    ? Math.min(24 * 60, Math.max(0, Math.round(durationRaw)))
    : 0
  const event: PartyEvent = {
    id: uid('pe'),
    name,
    date: input.date,
    ...(endDate ? { endDate } : {}),
    time,
    ...(endTime !== undefined ? { endTime } : {}),
    ...(weekdays.length ? { weekdays } : {}),
    duration,
  }
  const partyEvents = [...db.schedule.partyEvents, event].sort(
    (a, b) => a.date.localeCompare(b.date) || a.time - b.time || a.name.localeCompare(b.name, 'ru'),
  )
  commit({ ...db, schedule: { ...db.schedule, partyEvents } })
  return event.id
}

/** Удаляет ивент пати целиком — со всеми повторами и диапазоном. */
export function removePartyEvent(id: string): void {
  if (!db.schedule.partyEvents.some((e) => e.id === id)) return
  commit({
    ...db,
    schedule: {
      ...db.schedule,
      partyEvents: db.schedule.partyEvents.filter((e) => e.id !== id),
    },
  })
}

/**
 * Убирает ивент пати только с указанных московских дат.
 *
 * Одиночный ивент удаляется целиком, а у диапазона или повтора дата
 * запоминается в excludedDates — остальные копии остаются на месте. Если
 * ограниченный диапазон опустел полностью, запись тоже удаляется.
 */
export function removePartyEventDays(id: string, dates: string[]): void {
  const event = db.schedule.partyEvents.find((e) => e.id === id)
  if (!event) return
  const убрать = [...new Set(dates.filter((d) => isDateKey(d)))]
  if (!убрать.length) return

  if (!event.endDate && !event.weekdays?.length) {
    if (убрать.includes(event.date)) removePartyEvent(id)
    return
  }

  const excluded = new Set([...(event.excludedDates ?? []), ...убрать])
  let осталось = !event.endDate
  if (event.endDate) {
    const base = partyEventToGame({ ...event, excludedDates: [] })
    let key = event.date
    while (key <= event.endDate) {
      if (!excluded.has(key) && eventOn(base, key)) {
        осталось = true
        break
      }
      key = addDaysKey(key, 1)
    }
  }

  if (!осталось) {
    commit({
      ...db,
      schedule: {
        ...db.schedule,
        partyEvents: db.schedule.partyEvents.filter((e) => e.id !== id),
      },
    })
    return
  }

  const excludedDates = [...excluded].sort()
  commit({
    ...db,
    schedule: {
      ...db.schedule,
      partyEvents: db.schedule.partyEvents.map((e) =>
        e.id === id ? { ...e, excludedDates } : e,
      ),
    },
  })
}

/**
 * Отсутствие персонажа на выбранные дни.
 *
 * Отмечается только весь день: «не выйду после десяти» больше не отдельное
 * состояние, и хранить для него окно незачем. Опоздание на тот же день
 * снимается: человек либо не придёт, либо придёт позже.
 */
export function setAway(charId: string, days: string[]): void {
  const char = findChar(charId)
  if (!char || !days.length) return
  const away = { ...(char.away ?? {}) }
  const late = { ...(char.late ?? {}) }
  for (const d of days) {
    away[d] = true
    delete late[d]
  }
  const next: Char = { ...char, away }
  if (Object.keys(late).length) next.late = late
  else delete next.late
  commitChar(charId, next)
}

/** Снимает отметки об отсутствии с выбранных дней. */
export function clearAway(charId: string, days: string[]): void {
  const char = findChar(charId)
  if (!char || !days.length) return
  const away = { ...(char.away ?? {}) }
  for (const d of days) delete away[d]
  commitChar(charId, { ...char, away })
}

/**
 * Опоздание персонажа на выбранные дни.
 *
 * Отдельное от отсутствия поле: опоздавший считается пришедшим и не создаёт
 * дефицита роли. На тот же день снимается отсутствие — два взаимоисключающих
 * состояния на одну дату только путали бы, кто же всё-таки придёт.
 */
export function setLate(charId: string, days: string[]): void {
  const char = findChar(charId)
  if (!char || !days.length) return
  const late = { ...(char.late ?? {}) }
  const away = { ...(char.away ?? {}) }
  for (const d of days) {
    late[d] = true
    delete away[d]
  }
  commitChar(charId, { ...char, late, away })
}

/** Снимает отметки об опоздании с выбранных дней. */
export function clearLate(charId: string, days: string[]): void {
  const char = findChar(charId)
  if (!char || !days.length) return
  const late = { ...(char.late ?? {}) }
  for (const d of days) delete late[d]
  const next: Char = { ...char }
  if (Object.keys(late).length) next.late = late
  else delete next.late
  commitChar(charId, next)
}

/**
 * Снимает отметки отсутствия и опоздания со всех на выбранных днях.
 *
 * Отдельное действие от clearAway/clearLate: снять своё легко, а разобрать
 * диапазон на праздник, где отметились четверо, приходилось вручную по
 * каждому. Пустой список дней означает, что снимать нечего, и база не
 * трогается.
 */
export function clearMarksAll(days: string[]): void {
  if (!days.length) return
  const убрать = new Set(days)
  let затронуто = 0
  const chars = db.chars.map((c) => {
    const былоAway = c.away ?? {}
    const былоLate = c.late ?? {}
    const away = Object.fromEntries(Object.entries(былоAway).filter(([d]) => !убрать.has(d)))
    const late = Object.fromEntries(Object.entries(былоLate).filter(([d]) => !убрать.has(d)))
    if (
      Object.keys(away).length === Object.keys(былоAway).length &&
      Object.keys(late).length === Object.keys(былоLate).length
    ) {
      return c
    }
    затронуто++
    const next: Char = { ...c, away }
    if (Object.keys(late).length) next.late = late
    else delete next.late
    return next
  })
  if (!затронуто) return
  commit({ ...db, chars })
}

/* -------------------------------------------------------------- чеклист */

/**
 * Сохраняет весь чеклист одной записью.
 *
 * Пункты с прежним id остаются собой: личные отметки в текущей вкладке
 * привязаны к id, и пересоздание сбросило бы их. Новые строки получают id
 * только при сохранении, пустые — отбрасываются.
 */
export function saveChecklist(items: readonly { id?: string; text: string }[]): void {
  const известные = new Set(db.schedule.checklist.map((i) => i.id))
  const занятые = new Set<string>()
  const пункты: ChecklistItem[] = []
  for (const item of items) {
    const text = item.text.trim()
    if (!text) continue
    let id =
      item.id && известные.has(item.id) && !занятые.has(item.id) ? item.id : uid('ck')
    while (занятые.has(id)) id = uid('ck')
    занятые.add(id)
    пункты.push({ id, text })
  }
  commit({ ...db, schedule: { ...db.schedule, checklist: пункты } })
}

/* ------------------------------------------------------------------- рейды */

/** Сколько отметок одного босса хранится. */
const RAID_KILLS_LIMIT = 50

/**
 * Отметка убийства босса.
 *
 * Время можно передать любое, в том числе из прошлого: окно респауна
 * считается от него. Повторная отметка тем же временем не дублируется.
 * Новая отметка начинает первый цикл окна и не наследует пересчёты старой.
 */
export function markRaidKill(bossId: number, at: number = Date.now()): void {
  if (!Number.isFinite(at)) return
  const key = String(bossId)
  const было = db.raids.kills[key] ?? []
  const iso = new Date(at).toISOString()
  if (было.some((kill) => kill.ts === iso)) return
  const запись: RaidKill = { ts: iso }
  const kills = {
    ...db.raids.kills,
    [key]: [...было, запись].sort((a, b) => a.ts.localeCompare(b.ts)).slice(-RAID_KILLS_LIMIT),
  }
  commit({ ...db, raids: { ...db.raids, kills } })
}

/**
 * Снимает конкретную отметку убийства.
 *
 * В окне «Вся хроника» видна вся история, поэтому удалять там последнюю
 * запись по клику на старую строку было бы обманом: человек указывает на
 * конкретное убийство, его и убираем.
 */
export function removeRaidKillAt(bossId: number, ts: string): void {
  const key = String(bossId)
  const было = db.raids.kills[key] ?? []
  const осталось = было.filter((kill) => kill.ts !== ts)
  if (осталось.length === было.length) return
  const kills = { ...db.raids.kills }
  if (осталось.length) kills[key] = осталось
  else delete kills[key]
  commit({ ...db, raids: { ...db.raids, kills } })
}

/** Снимок дропа перед записью: пустое название не сохраняем. */
function cleanRaidDrop(drop: RaidKillDrop): RaidKillDrop | null {
  const name = drop.name.trim().slice(0, 120)
  if (!name) return null
  const число = Math.trunc(Number(drop.count))
  return {
    name,
    count: Number.isFinite(число) ? Math.min(99_999, Math.max(1, число)) : 1,
    icon: drop.icon ? String(drop.icon).slice(0, 300) : null,
    grade: drop.grade ? String(drop.grade).trim().slice(0, 8) : '',
  }
}

/** Список дропа перед записью: чистим и склеиваем повторы по названию. */
function cleanRaidDrops(drops: readonly RaidKillDrop[]): RaidKillDrop[] {
  const out: RaidKillDrop[] = []
  const seen = new Set<string>()
  for (const drop of drops) {
    const clean = cleanRaidDrop(drop)
    if (!clean || seen.has(clean.name)) continue
    seen.add(clean.name)
    out.push(clean)
    if (out.length >= 50) break
  }
  return out
}

/**
 * Отметить убийство как «наше» и запомнить выпавший дроп.
 *
 * Дроп можно не указывать: тогда отметка всё равно считается нашей, но в
 * хронике не будет подписи предмета. Снятие отметки — отдельной функцией,
 * чтобы «без дропа» не превращалось в «не наше».
 */
export function setRaidKillOurs(
  bossId: number,
  ts: string,
  drops: readonly RaidKillDrop[],
): void {
  const key = String(bossId)
  const было = db.raids.kills[key] ?? []
  const index = было.findIndex((kill) => kill.ts === ts)
  if (index < 0) return
  const старый = было[index]
  const запись: RaidKill = { ts: старый.ts, ours: true }
  if (старый.recalc) запись.recalc = старый.recalc
  const чистые = cleanRaidDrops(drops)
  if (чистые.length) запись.drops = чистые
  const kills = {
    ...db.raids.kills,
    [key]: было.map((kill, i) => (i === index ? запись : kill)),
  }
  commit({ ...db, raids: { ...db.raids, kills } })
}

/** Снять отметку «убит нами» вместе с выбранным дропом. */
export function clearRaidKillOurs(bossId: number, ts: string): void {
  const key = String(bossId)
  const было = db.raids.kills[key] ?? []
  const index = было.findIndex((kill) => kill.ts === ts)
  if (index < 0) return
  const старый = было[index]
  const запись: RaidKill = { ts: старый.ts }
  if (старый.recalc) запись.recalc = старый.recalc
  const kills = {
    ...db.raids.kills,
    [key]: было.map((kill, i) => (i === index ? запись : kill)),
  }
  commit({ ...db, raids: { ...db.raids, kills } })
}

/**
 * Пересчитать просроченные окна на следующий цикл.
 *
 * Меняется только последняя отметка каждого босса: старые убийства остаются
 * историей. Ограничение по циклам повторяет правило из `raidCanRecalc`.
 */
export function recalcRaidWindows(bossIds: readonly number[]): void {
  if (!bossIds.length) return
  const keys = new Set(bossIds.filter((id) => Number.isFinite(id)).map(String))
  const kills = { ...db.raids.kills }
  let changed = false

  for (const key of keys) {
    const было = kills[key]
    if (!было?.length) continue
    const последняя = было[было.length - 1]
    const пересчёт = Math.max(0, Math.trunc(последняя.recalc ?? 0))
    if (пересчёт >= RAID_RECALC_MAX) continue
    kills[key] = [
      ...было.slice(0, -1),
      { ...последняя, recalc: пересчёт + 1 },
    ]
    changed = true
  }

  if (changed) commit({ ...db, raids: { ...db.raids, kills } })
}

/** Избранное босса: повторное нажатие убирает звезду. */
export function toggleRaidFavorite(bossId: number): void {
  const key = String(bossId)
  const favorites = db.raids.favorites.includes(key)
    ? db.raids.favorites.filter((id) => id !== key)
    : [...db.raids.favorites, key]
  commit({ ...db, raids: { ...db.raids, favorites } })
}

/**
 * Новая цена рынка.
 *
 * Цена не перезаписывает прежнюю, а дописывается в историю: по ней видно, как
 * менялась стоимость и когда её последний раз смотрели. Поэтому отдельной
 * записи нужен свой id — по нему цену можно удалить, не трогая остальные.
 */
export function setMarketPrice(
  itemId: number,
  price: number,
  side: MarketPriceSide = 'sale',
): void {
  const id = Math.trunc(Number(itemId))
  const value = Math.trunc(Number(price))
  if (!Number.isFinite(id) || id <= 0) return
  if (!Number.isFinite(value) || value < 1 || value > MAX_MARKET_PRICE) return
  const key = String(id)
  const entry: MarketPriceEntry = {
    id: uid('mp'),
    price: value,
    at: Date.now(),
    side: side === 'buy' ? 'buy' : 'sale',
  }
  const before = db.market.prices[key] ?? []
  // Новая цена продажи снимает отметку сундучка: ручной ввод важнее неё.
  const base =
    side === 'buy'
      ? before
      : before.filter((row) => !(row.source === 'chest' && row.side !== 'buy'))
  const entries = [...base, entry].sort((a, b) => a.at - b.at)
  commit({
    ...db,
    market: { ...db.market, prices: { ...db.market.prices, [key]: entries } },
  })
}

/**
 * Сундучок предмета: включает или снимает цену продажи, равную цене NPC.
 *
 * Включённый сундучок — обычная запись истории продажи с source: 'chest' и
 * полной ценой NPC. Повторное нажатие удаляет такие записи и возвращает
 * прежнюю историю. Без цены NPC переключение невозможно (null).
 */
export function toggleMarketChestPrice(
  itemId: number,
  npcPrice: number | null | undefined,
): boolean | null {
  const id = Math.trunc(Number(itemId))
  if (!Number.isFinite(id) || id <= 0) return null
  const value = Math.trunc(Number(npcPrice))
  if (
    npcPrice == null ||
    !Number.isFinite(value) ||
    value < 1 ||
    value > MAX_MARKET_PRICE
  ) {
    return null
  }
  const key = String(id)
  const entries = db.market.prices[key] ?? []
  const sale = entries
    .filter((row) => row.side !== 'buy')
    .sort((a, b) => a.at - b.at)
  const active = Boolean(sale.length && sale[sale.length - 1].source === 'chest')
  let next: MarketPriceEntry[]
  if (active) {
    next = entries.filter((row) => !(row.side !== 'buy' && row.source === 'chest'))
  } else {
    const lastAt = entries.reduce((max, row) => Math.max(max, Number(row.at) || 0), 0)
    const entry: MarketPriceEntry = {
      id: uid('mp'),
      price: value,
      at: Math.max(Date.now(), lastAt + 1),
      side: 'sale',
      source: 'chest',
    }
    next = [...entries, entry].sort((a, b) => a.at - b.at)
  }
  const prices = { ...db.market.prices }
  if (next.length) prices[key] = next
  else delete prices[key]
  commit({ ...db, market: { ...db.market, prices } })
  return !active
}

/** Удалить одну запись истории цен; остальные остаются на месте. */
export function removeMarketPrice(itemId: number, entryId: string): void {
  const key = String(Math.trunc(Number(itemId)))
  if (!key || key === 'NaN') return
  const entries = (db.market.prices[key] ?? []).filter((entry) => entry.id !== entryId)
  const prices = { ...db.market.prices }
  if (entries.length) prices[key] = entries
  else delete prices[key]
  commit({ ...db, market: { ...db.market, prices } })
}

/** Избранное рынка: повторное нажатие убирает звезду. */
export function toggleMarketFavorite(itemId: number): boolean {
  const id = Math.trunc(Number(itemId))
  if (!Number.isFinite(id) || id <= 0) return false
  const active = !db.market.favorites.includes(id)
  const favorites = active
    ? [...db.market.favorites, id]
    : db.market.favorites.filter((value) => value !== id)
  commit({ ...db, market: { ...db.market, favorites } })
  return active
}

/**
 * Перенос старых localStorage-цен в базу пати.
 *
 * Ключи localStorage были общими для всех пати, поэтому переносим их один раз
 * в текущую пати и сразу забываем: иначе те же цены появились бы и в следующей.
 * Уже имеющиеся записи не теряются — истории складываются по id.
 */
export function mergeMarketState(state: MarketState): void {
  const prices: Record<string, MarketPriceEntry[]> = { ...db.market.prices }
  let changed = false
  for (const [key, entries] of Object.entries(state.prices ?? {})) {
    if (!Array.isArray(entries) || !entries.length) continue
    const known = new Set((prices[key] ?? []).map((entry) => entry.id))
    const added = entries.filter((entry) => entry && !known.has(entry.id))
    if (!added.length) continue
    prices[key] = [...(prices[key] ?? []), ...added].sort((a, b) => a.at - b.at)
    changed = true
  }
  const favorites = [...db.market.favorites]
  for (const id of state.favorites ?? []) {
    if (!favorites.includes(id)) {
      favorites.push(id)
      changed = true
    }
  }
  if (!changed) return
  commit({ ...db, market: { prices, favorites } })
}

/* ------------------------------------------------------------------ медиа */

function mediaVideoClean(raw: MediaVideo): MediaVideo | null {
  return normalizeMedia({ videos: [raw] }).videos[0] ?? null
}

/**
 * Добавить ролик в медиатеку.
 *
 * Автор берётся из текущей сессии: токен персонажа подписывает ролик своим
 * именем, мастер — «Мастер». Ссылка и название проверяются ещё раз здесь,
 * чтобы в базу не попала запись, которую не переварит normalizeMedia.
 */
export function addMediaVideo(input: {
  youtubeId: string
  title: string
  description?: string
  tags: MediaTag[]
  duration?: number
  public?: boolean
}): string | null {
  const parsed = parseYouTube(input.youtubeId)
  if (!parsed) return null
  const title = input.title.replace(/\s+/g, ' ').trim()
  if (!title) return null
  const tags = cleanMediaTags(input.tags)
  if (!tags.length) return null
  const session = getSession()
  const authorCharId = session?.role === 'char' && session.charId ? session.charId : undefined
  const raw: MediaVideo = {
    id: uid('mv'),
    youtubeId: parsed.id,
    title,
    tags,
    authorName: авторПравки() || 'Мастер',
    addedAt: new Date().toISOString(),
    public: input.public === true,
  }
  if (authorCharId) raw.authorCharId = authorCharId
  const description = (input.description ?? '').trim()
  if (description) raw.description = description
  if (Number.isFinite(Number(input.duration)) && Number(input.duration) > 0) {
    raw.duration = Math.round(Number(input.duration))
  }
  const video = mediaVideoClean(raw)
  if (!video) return null
  // Заодно держим медиатеку в пределах лимита: normalizeMedia оставляет
  // самые свежие ролики и не даёт списку расти бесконечно.
  const media = normalizeMedia({ videos: [...(db.media?.videos ?? []), video] })
  commit({ ...db, media })
  return media.videos.some((v) => v.id === video.id) ? video.id : null
}

/**
 * Изменить ролик: ссылку, название, описание, теги или отметку «публичный».
 * Отметки «в избранном» и «просмотрено» не трогаются.
 */
export function updateMediaVideo(
  id: string,
  patch: Partial<Pick<MediaVideo, 'youtubeId' | 'title' | 'description' | 'tags' | 'public'>>,
): boolean {
  const index = (db.media?.videos ?? []).findIndex((v) => v.id === id)
  if (index < 0) return false
  const prev = db.media.videos[index]
  const nextYoutube = patch.youtubeId !== undefined ? parseYouTube(patch.youtubeId)?.id : prev.youtubeId
  if (!nextYoutube) return false
  const nextTitle = patch.title !== undefined ? patch.title.replace(/\s+/g, ' ').trim() : prev.title
  if (!nextTitle) return false
  const nextTags = patch.tags !== undefined ? cleanMediaTags(patch.tags) : prev.tags
  if (!nextTags.length) return false
  const merged: MediaVideo = {
    ...prev,
    youtubeId: nextYoutube,
    title: nextTitle,
    tags: nextTags,
    public: patch.public !== undefined ? patch.public === true : prev.public === true,
  }
  if (patch.description !== undefined) {
    const desc = patch.description.replace(/\r\n/g, '\n').trim()
    if (desc) merged.description = desc
    else delete merged.description
  }
  const clean = mediaVideoClean(merged)
  if (!clean) return false
  const videos = db.media.videos.map((v, i) => (i === index ? clean : v))
  commit({ ...db, media: { videos } })
  return true
}

/** Удалить ролик из медиатеки. */
export function removeMediaVideo(id: string): boolean {
  const videos = db.media?.videos ?? []
  if (!videos.some((v) => v.id === id)) return false
  commit({ ...db, media: { videos: videos.filter((v) => v.id !== id) } })
  return true
}

/** Переключить общую отметку ролика: избранное или просмотрено. */
export function toggleMediaVideoFlag(id: string, key: 'favorite' | 'watched'): boolean | null {
  const videos = db.media?.videos ?? []
  const index = videos.findIndex((v) => v.id === id)
  if (index < 0) return null
  const prev = videos[index]
  const next = !prev[key]
  const merged: MediaVideo = { ...prev }
  if (next) merged[key] = true
  else delete merged[key]
  const clean = mediaVideoClean(merged)
  if (!clean) return null
  const updated = videos.map((v, i) => (i === index ? clean : v))
  commit({ ...db, media: { videos: updated } })
  return next
}

/**
 * Состав пати: сохраняется сразу целым списком слотов.
 *
 * Менять его вправе только мастер-токен (сервер отклонит правку чужого
 * токена), поэтому здесь нет отдельной проверки роли: интерфейс не
 * показывает редактирование токену персонажа, а сервер сверяет документ.
 */
export function setComposition(composition: PartySlot[]): void {
  commit({ ...db, composition: нормализоватьСостав(composition) })
}

/**
 * Часовой пояс текущего токена — в базу пати.
 *
 * У мастер-токена свой пояс, у каждого токена персонажа — свой, по id
 * персонажа. Токен персонажа вправе менять только собственную запись: это
 * же правило проверяет сервер, сверяя остальной документ.
 */
export function setOwnTimezone(tz: TokenTimezone): void {
  if (!session) return
  const норма = normalizeTokenTimezone(tz)
  if (session.role === 'master') {
    commit({ ...db, main: { ...db.main, masterTz: норма } })
    return
  }
  const charId = session.charId
  if (!charId) return
  commit({
    ...db,
    main: { ...db.main, charTz: { ...db.main.charTz, [charId]: норма } },
  })
}

/**
 * Слежение за боссом в очереди респауна.
 *
 * Скрытие — это не удаление отметок: хроника и карточка босса продолжают
 * показывать всю историю. Поэтому список скрытых живёт отдельно от `kills`.
 */
export function setRaidQueueHidden(bossId: number, hidden: boolean): void {
  const key = String(bossId)
  const есть = db.raids.queueHidden.includes(key)
  if (hidden === есть) return
  const queueHidden = hidden
    ? [...db.raids.queueHidden, key]
    : db.raids.queueHidden.filter((id) => id !== key)
  commit({ ...db, raids: { ...db.raids, queueHidden } })
}

/**
 * Аккаунт босса: логин, пароль и ник.
 *
 * Пустой аккаунт удаляется, а не остаётся пустой записью: карточка должна
 * снова предложить «добавить», а не показывать прочерки.
 */
export function setRaidAccount(bossId: number, account: RaidAccount | null): void {
  const accounts = { ...db.raids.accounts }
  const key = String(bossId)
  if (!account) {
    delete accounts[key]
  } else {
    const чистый: RaidAccount = {
      login: account.login.trim().slice(0, 80),
      password: account.password.slice(0, 120),
      nick: account.nick.trim().slice(0, 40),
      color: safeNickColor(account.color || DEFAULT_NICK_COLOR),
    }
    if (!чистый.login && !чистый.password && !чистый.nick) delete accounts[key]
    else accounts[key] = чистый
  }
  commit({ ...db, raids: { ...db.raids, accounts } })
}

/* -------------------------------------------------------------------- казна */

function pushLog(dir: 'in' | 'out', itemId: number, count: number, who: string, note?: string) {
  return [
    {
      id: uid('l'),
      ts: new Date().toISOString(),
      who: who || 'неизвестно',
      itemId,
      count,
      dir,
      note: note || undefined,
    },
    ...db.warehouse.log,
  ].slice(0, 500)
}

export function addToWarehouse(itemId: number, count = 1, who?: string): void {
  if (count <= 0) return
  commit({
    ...db,
    warehouse: {
      stacks: сложитьВКазну(db.warehouse.stacks, [{ itemId, count }]),
      log: pushLog('in', itemId, count, who ?? авторПравки()),
    },
  })
}

export function takeFromWarehouse(itemId: number, count = 1, who?: string): void {
  const i = db.warehouse.stacks.findIndex((s) => s.itemId === itemId)
  if (i < 0) return
  const take = Math.min(count, db.warehouse.stacks[i].count)
  if (take <= 0) return
  const stacks = db.warehouse.stacks.map((s, idx) =>
    idx === i ? { ...s, count: s.count - take } : s,
  )
  commit({
    ...db,
    warehouse: {
      stacks: stacks.filter((s) => s.count > 0),
      log: pushLog('out', itemId, take, who ?? авторПравки()),
    },
  })
}

export function setWarehouseCount(itemId: number, count: number): void {
  const c = Math.max(0, Math.trunc(count) || 0)
  const stacks = db.warehouse.stacks
    .map((s) => (s.itemId === itemId ? { ...s, count: c } : s))
    .filter((s) => s.count > 0)
  commit({ ...db, warehouse: { ...db.warehouse, stacks } })
}

/** Пересчёт остатка без записи в историю — для ручной правки числа. */
export function dropFromWarehouse(itemId: number): void {
  commit({
    ...db,
    warehouse: { ...db.warehouse, stacks: db.warehouse.stacks.filter((s) => s.itemId !== itemId) },
  })
}

/* --------------------------------------------------------------------- цели */

/**
 * Вправе ли вести эту цель.
 *
 * Правило живёт в goals.ts рядом с моделью и проверяется запуском; здесь
 * только читается сессия. Смысл простой: список целей общий на всех, поэтому
 * токен персонажа не даёт права закрыть чужую — иначе любой мог бы отметить
 * добытым то, чего никто не добывал, и пати поверила бы.
 */
export function можетВестиЦель(цель: Goal): boolean {
  return цельМоя(цель, session?.charId ?? null, session?.role !== 'char')
}

/** Вправе ли завести цель для такого персонажа. */
export function можетСоздаватьДля(charId: string | undefined): boolean {
  return адресатДоступен(charId, session?.charId ?? null, session?.role !== 'char')
}

/**
 * Завести цель целиком.
 *
 * Предметы приходят уже выбранными: одна цель — один список, а не пятнадцать
 * целей по одной. Так видно, что вещи добываются вместе, и одна галочка
 * показывает, что из десяти пунктов взяли четыре.
 */
export function addGoal(цель: Omit<Goal, 'id'>): void {
  if (цель.items.length === 0) return
  commit({ ...db, goals: [...db.goals, { id: idЦели(), ...цель }] })
}

/** Что можно поменять в заведённой цели. */
export interface ПравкаЦели {
  priority: Goal['priority']
  forCharId?: string
  note?: string
  /** Новый набор требований: предмет, заточка и выбранные эффекты. */
  items: { itemId: number; mod?: number; sa?: string; rare?: boolean }[]
}

/**
 * Правка заведённой цели.
 *
 * Список предметов пересобирается, а не заменяется целиком: одинаковые вещь
 * и заточка сохраняют отметку «добыто». Иначе исправление опечатки в
 * комментарии обнуляло бы прогресс, и человеку пришлось бы отмечать всё
 * заново.
 *
 * Отклонённая цель остаётся отклонённой, пока в ней есть недобытые предметы.
 * Если правкой из неё убрали всё несделанное, состояние «отклонена и при
 * этом выполнена» становится невозможным — отказ снимается.
 */
export function updateGoal(id: string, правка: ПравкаЦели): void {
  const цель = найтиЦель(id)
  if (!цель || правка.items.length === 0) return

  const items = предметыПослеПравки(цель.items, правка.items)
  const rejected = цель.rejected === true && items.some((п) => !п.готово)

  заменитьЦель(id, (прежняя) => ({
    ...прежняя,
    priority: правка.priority,
    forCharId: правка.forCharId || undefined,
    note: правка.note?.trim() || undefined,
    items,
    rejected,
    rejectedAt: rejected ? прежняя.rejectedAt : undefined,
  }))
}

function заменитьЦель(id: string, правка: (цель: Goal) => Goal): void {
  commit({
    ...db,
    goals: db.goals.map((цель) => (цель.id === id ? правка(цель) : цель)),
  })
}

function найтиЦель(id: string): Goal | undefined {
  return db.goals.find((цель) => цель.id === id)
}

/**
 * Отметка добытым одного предмета внутри цели.
 *
 * Дата ставится только при новой отметке и снимается при снятии: вернуть
 * предмет и оставить дату добычи было бы историей, которой не было.
 */
export function отметитьПредмет(id: string, номер: number, готово: boolean): void {
  const цель = найтиЦель(id)
  if (!цель || !цель.items[номер]) return
  заменитьЦель(id, (прежняя) => ({
    ...прежняя,
    items: прежняя.items.map((п, i) =>
      i === номер ? { ...п, готово, готовоAt: готово ? new Date().toISOString() : undefined } : п,
    ),
  }))
}

/** Отметить добытым всё сразу — кнопка «Готово» под прогрессом. */
export function отметитьВсё(id: string, готово: boolean): void {
  const цель = найтиЦель(id)
  if (!цель) return
  const сейчас = new Date().toISOString()
  заменитьЦель(id, (прежняя) => ({
    ...прежняя,
    items: прежняя.items.map((п) => ({
      ...п,
      готово,
      готовоAt: готово ? п.готовоAt ?? сейчас : undefined,
    })),
  }))
}

/**
 * Отказ: не сделали и делать не будем.
 *
 * Выполненную цель отклонить нельзя: она сделана, и «решено не делать» про
 * неё бессмысленно. Раньше вызов молча снимал выполнение, и цель, которую
 * человек закрыл как добытую, возвращалась в работу из-под отказа.
 */
export function отклонитьЦель(id: string): void {
  const цель = найтиЦель(id)
  if (!цель || цельВыполнена(цель)) return
  заменитьЦель(id, (прежняя) => ({
    ...прежняя,
    rejected: true,
    rejectedAt: new Date().toISOString(),
  }))
}

export function вернутьЦель(id: string): void {
  заменитьЦель(id, (цель) => ({ ...цель, rejected: false, rejectedAt: undefined }))
}

export function removeGoal(id: string): void {
  commit({ ...db, goals: db.goals.filter((цель) => цель.id !== id) })
}

/**
 * «Всё добыто» одной записью.
 *
 * Раньше кнопка клала каждый предмет в казну отдельным вызовом и только потом
 * отмечала цель: пятнадцать предметов — пятнадцать записей в базу, и если
 * вкладка закрылась на середине, казна получила часть вещей, а цель осталась
 * неотмеченной. Теперь это одна запись: либо всё сложилось, либо ничего.
 *
 * Уже добытые предметы в казну не кладутся повторно — иначе кнопка «добыто
 * всё» удваивала бы то, что человек уже положил руками.
 */
export function добытьВсё(id: string): void {
  const цель = найтиЦель(id)
  if (!цель) return
  const добирать = цель.items.filter((п) => !п.готово)
  if (добирать.length === 0) return

  const сейчас = new Date().toISOString()
  const кто = авторПравки() || 'неизвестно'

  /*
   * Записи кладутся в начало журнала, а не в конец.
   *
   * Журнал хранит новые сверху, и обрезка до пятисот отбрасывает хвост. При
   * добавлении в конец свежие передачи оказались бы самыми старыми, обрезка
   * выкинула бы именно их, и «последние 500» перестало бы означать последние.
   */
  const записи = добирать.map<MoveLog>((п) => ({
    id: uid('l'),
    ts: сейчас,
    who: кто,
    itemId: п.itemId,
    count: п.count,
    dir: 'in',
  }))

  commit({
    ...db,
    warehouse: {
      stacks: сложитьВКазну(db.warehouse.stacks, добирать),
      log: [...записи, ...db.warehouse.log].slice(0, 500),
    },
    goals: db.goals.map((г) =>
      г.id === id
        ? {
            ...г,
            items: г.items.map((п) =>
              п.готово ? п : { ...п, готово: true, готовоAt: п.готовоAt ?? сейчас },
            ),
          }
        : г,
    ),
  })
}

/**
 * Складывает предметы в казну, не трогая базу.
 *
 * Общая часть для addToWarehouse и добытьВсё: одна и та же раскладка стопок и
 * одна и та же сортировка, иначе казна после двух разных путей выглядела бы
 * отсортированной по-разному.
 */
function сложитьВКазну(
  стопки: WarehouseStack[],
  добирать: { itemId: number; count: number }[],
): WarehouseStack[] {
  const копия = [...стопки]
  for (const { itemId, count } of добирать) {
    if (count <= 0) continue
    const i = копия.findIndex((s) => s.itemId === itemId)
    if (i >= 0) копия[i] = { ...копия[i], count: копия[i].count + count }
    else копия.push({ itemId, count })
  }
  return копия.sort((a, b) => a.itemId - b.itemId)
}

/* ---------------------------------------------------------------------- сеты */

export function addSet(s: Omit<SetDef, 'id'>): string {
  const set: SetDef = { id: uid('s'), ...s }
  commit({ ...db, sets: [...db.sets, set] })
  return set.id
}

export function updateSet(id: string, patch: Partial<SetDef>): void {
  commit({ ...db, sets: db.sets.map((s) => (s.id === id ? { ...s, ...patch } : s)) })
}

export function removeSet(id: string): void {
  commit({ ...db, sets: db.sets.filter((s) => s.id !== id) })
}

/* ------------------------------------------------------- сессия пати */

export interface PartySession {
  /** Токен доступа. Хранится только в этом браузере. */
  token: string
  partyId: string
  name: string
  /**
   * Вид токена: master — полные права, char — только свой персонаж.
   * Разница проверяется ещё и на сервере, здесь она нужна, чтобы не показывать
   * кнопки, которые всё равно не сработают.
   */
  role: 'master' | 'char'
  /** Чей это персонаж. Есть только у токена персонажа. */
  charId: string | null
  /** Адрес Worker'а с базой. */
  apiUrl: string
  /**
   * Метка версии базы на сервере, на которой основаны локальные правки.
   *
   * Отдельная от db.updatedAt: та меняется при каждом локальном изменении,
   * а эта нужна для проверки «не затер ли кто-то моё». Пока совпадает с тем,
   * что лежит на сервере, — сохранение проходит без конфликта.
   */
  lastSyncedAt: string
  /**
   * Сессия демо-пати: токена и сервера нет, база живёт только в этом браузере.
   * Настоящие сессии поля не имеют.
   */
  demo?: boolean
}

let session: PartySession | null = loadSession()
// При запуске сразу приводим пояс интерфейса к поясу сохранённого токена.
syncTokenTimeZone()

function readStoredJson(key: string): unknown {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as unknown) : null
  } catch {
    return null
  }
}

function realSessionFrom(raw: unknown): PartySession | null {
  if (!raw || typeof raw !== 'object') return null
  const s = raw as PartySession
  if (s.demo === true) return null
  if (!s.token || !s.apiUrl || !s.partyId || !s.name) return null
  if (s.role !== 'master' && s.role !== 'char') return null
  return s
}

function demoSessionFrom(raw: unknown): PartySession | null {
  if (!raw || typeof raw !== 'object') return null
  const s = raw as PartySession
  if (s.demo !== true || s.partyId !== DEMO_PARTY_ID || s.role !== 'master') return null
  if (typeof s.name !== 'string' || !s.name) return null
  return {
    token: typeof s.token === 'string' ? s.token : 'demo',
    partyId: DEMO_PARTY_ID,
    name: s.name,
    role: 'master',
    charId: null,
    apiUrl: '',
    lastSyncedAt: '',
    demo: true,
  }
}

function loadSession(): PartySession | null {
  // Настоящая сессия важнее: она могла остаться от рабочей пати, пока человек
  // смотрел демо на /demo/. Сама страница демо всё равно включает песочницу
  // заново при загрузке, а на главной должна открыться настоящая пати.
  const real = realSessionFrom(readStoredJson(SESSION_KEY))
  if (real) return real
  return demoSessionFrom(readStoredJson(DEMO_SESSION_KEY))
}

const sessionListeners = new Set<() => void>()

export function useSession(): PartySession | null {
  return useSyncExternalStore(
    (cb) => {
      sessionListeners.add(cb)
      return () => sessionListeners.delete(cb)
    },
    () => session,
    () => session,
  )
}

export function getSession(): PartySession | null {
  return session
}

function saveSession(next: PartySession | null): void {
  const было = session
  session = next
  try {
    if (next?.demo) {
      localStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(next))
    } else if (next) {
      // Настоящий вход вытесняет демо-сессию, но не трогает демо-базу:
      // вернуться в песочницу можно с теми же правками.
      localStorage.removeItem(DEMO_SESSION_KEY)
      localStorage.setItem(SESSION_KEY, JSON.stringify(next))
    } else if (было?.demo) {
      localStorage.removeItem(DEMO_SESSION_KEY)
    } else {
      localStorage.removeItem(SESSION_KEY)
    }
  } catch {
    /* приватный режим — сессия живёт только до перезагрузки */
  }
  syncTokenTimeZone()
  for (const l of sessionListeners) l()
}

function hasDemoCache(): boolean {
  const raw = readStoredJson(DEMO_DB_KEY)
  if (!raw || typeof raw !== 'object') return false
  const saved = raw as { partyId?: unknown; db?: unknown }
  if (saved.partyId !== DEMO_PARTY_ID) return false
  if (!saved.db || typeof saved.db !== 'object') return false
  return Array.isArray((saved.db as { chars?: unknown }).chars)
}

function demoSession(name: string): PartySession {
  return {
    token: 'demo',
    partyId: DEMO_PARTY_ID,
    name,
    role: 'master',
    charId: null,
    apiUrl: '',
    lastSyncedAt: '',
    demo: true,
  }
}

/**
 * Вход в пати.
 *
 * Если это другая пати, база в браузере ей не принадлежит: под неё ищется
 * своя, а не та, что осталась от прошлой. Иначе человек вошёл в пати, которой
 * ещё нет, — и увидел бы персонажей той, из которой вышел.
 *
 * Порядок важен: вызывающий сначала входит, потом кладёт базу. Обратный
 * порядок стирал бы только что загруженное с сервера.
 */
export function signIn(next: PartySession): void {
  if (next.partyId !== dbPartyId) {
    dbPartyId = next.partyId
    db = loadState(next.partyId)
    dbОснова = loadBase(next.partyId)
    if (!dbОснова) {
      dbОснова = основаИзЧистой(db)
      if (dbОснова) saveBase(dbОснова)
    }
    emit()
  }
  saveSession(next)
}

/**
 * Включает демо-пати.
 *
 * Снимок — обычная база пати без токенов и сервера. При повторном входе с тем
 * же снимком правки из браузера сохраняются; если снимок обновился или кэша
 * нет, песочница начинается заново. Настоящие ключи браузера не трогаются.
 */
export function startDemoParty(
  snapshot: unknown,
  name = 'Полночные Грифоны · демо',
  reuseCached = true,
): void {
  dbPartyId = DEMO_PARTY_ID
  if (reuseCached && hasDemoCache()) {
    db = loadState(DEMO_PARTY_ID)
    dbОснова = loadBase(DEMO_PARTY_ID)
    if (!dbОснова) {
      dbОснова = основаИзЧистой(db)
      if (dbОснова) saveBase(dbОснова)
    }
  } else {
    db = normalizeDb(snapshot)
    dbПрочитана = true
    dbГрязная = false
    saveState(db, false)
    dbОснова = db
    saveBase(dbОснова)
  }
  emit()
  saveSession(demoSession(name))
}

/** Возвращает демо-пати к исходному снимку, не выходя из песочницы. */
export function resetDemoParty(snapshot: unknown): void {
  dbPartyId = DEMO_PARTY_ID
  db = normalizeDb(snapshot)
  dbПрочитана = true
  dbГрязная = false
  saveState(db, false)
  dbОснова = db
  saveBase(dbОснова)
  syncTokenTimeZone()
  emit()
}

/** Выходит из демо-пати на лендинг. Локальные правки песочницы остаются. */
export function leaveDemoParty(): void {
  if (session?.demo) saveSession(null)
  else if (session) signOut()
}

/** Точечное изменение сессии — метки синхронизации, например. */
export function updateSession(patch: Partial<PartySession>): void {
  if (!session) return
  saveSession({ ...session, ...patch })
}

export function signOut(): void {
  saveSession(null)
}

/* --------------------------------------------------- открытые формы правки */

/**
 * Сколько форм правки сейчас открыто.
 *
 * Форма правит персонажа только по нажатию «Сохранить», а до этого держит
 * правку у себя и в базе её нет. Поэтому подставлять базу извне, пока
 * форма открыта, нельзя: подмена тихо выбросила бы то, что человек набирал.
 *
 * Счётчик, а не флаг: форм может быть несколько, и закрытие одной не должно
 * открывать подмену под оставшимися.
 */
let открытыхФорм = 0
const formListeners = new Set<() => void>()

export function формаОткрыта(открыта: boolean): void {
  const было = открытыхФорм > 0
  открытыхФорм = Math.max(0, открытыхФорм + (открыта ? 1 : -1))
  if (было !== открытыхФорм > 0) {
    for (const l of formListeners) l()
  }
}

export function естьОткрытаяФорма(): boolean {
  return открытыхФорм > 0
}

/**
 * Открыта ли сейчас хоть одна форма правки.
 *
 * Отдельная подписка, а не чтение в цикле: появление и закрытие формы должно
 * перезапускать отложенное сохранение, иначе правка ждала бы лишние секунды
 * или, наоборот, не дождалась бы.
 */
export function useОткрытаяФорма(): boolean {
  return useSyncExternalStore(
    (cb) => {
      formListeners.add(cb)
      return () => formListeners.delete(cb)
    },
    () => открытыхФорм > 0,
    () => открытыхФорм > 0,
  )
}

/* ------------------------------------------------------------- общие операции */

/**
 * Заменяет базу целиком — вход в пати, импорт файла, принятие чужой версии.
 *
 * Важно: метку updatedAt берём из входящих данных, а не ставим новую.
 * Здесь мы не меняем игровые данные, а принимаем уже существующие.
 * Если бы ставили своё время, следующая же запись выглядела бы как
 * конфликт с сервером.
 */
export function replaceDb(next: unknown): void {
  dbПрочитана = true
  const normalized = normalizeDb(next)
  db = { ...normalized, version: DB_VERSION }
  saveState(db, false)
  // Принятая серверная версия становится основой для следующих правок.
  dbОснова = db
  saveBase(dbОснова)
  syncTokenTimeZone()
  emit()
}

/**
 * Принимает результат слияния, который ещё не записан на сервер.
 *
 * Отличие от replaceDb принципиальное: там принятая версия уже лежит в пати,
 * а здесь в базе есть и чужие изменения, и свои. Поэтому признак «грязная»
 * остаётся, и автосохранение отправит результат следом. Метку времени ставим
 * свою: содержимое изменилось именно сейчас.
 */
export function принятьСлияние(next: unknown): void {
  dbПрочитана = true
  const normalized = normalizeDb(next)
  db = { ...normalized, version: DB_VERSION, updatedAt: new Date().toISOString() }
  saveState(db, true)
  syncTokenTimeZone()
  emit()
}
