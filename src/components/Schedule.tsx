/*
 * «Расписание · Пульт вечера».
 *
 * Экран отвечает на главный вопрос вечера — когда собираемся и кто придёт.
 * Сверху компактная карточка выбранного дня с циферблатом вечера 18:00–02:00
 * и явкой, рядом «События рядом». Ниже календарь и карточка дня с редактором:
 * «Ближайшее» — одна строка из семи дней (вчера, сегодня и пять следующих),
 * «Неделя» — ровная повестка в две колонки, «Месяц» — привычная сетка.
 *
 * Все данные настоящие: прайм, темы, выходные, отсутствия и опоздания лежат
 * в базе пати, события сервера считаются по календарю Lu4, время везде
 * пересчитано в пояс токена.
 */
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import type { Char, Schedule } from '@/types'
import {
  addDays,
  formatDay,
  formatDayRange,
  formatMinutes,
  formatMonth,
  formatWeekday,
  isoKey,
  parseKey,
  primeHoursOn,
  primeOf,
  primeThemeOf,
  type DayCell,
  type PrimeState,
} from '@/lib/schedule'
import { dayInfo, holidayName, type DayInfo } from '@/lib/holidays'
import {
  GAME_EVENTS,
  eventAt,
  eventClock,
  eventDateRange,
  eventRepeatLabel,
  eventSchedule,
  eventTimeLabel,
  eventTitle,
  eventWindow,
  eventsOn,
  partyEventToGame,
  type EventKind,
  type GameEvent,
} from '@/lib/l2events'
import {
  PARTY_TIME_ZONE,
  dayShiftBetween,
  formatZoneWindow,
  userWindow,
  zoneLabel,
} from '@/lib/timezone'
import {
  clearAway,
  clearLate,
  setAway,
  setLate,
  useDb,
  useTokenTimeZone,
} from '@/lib/store'
import { useAccess, useOwnCharName } from '@/lib/access'
import { useКалендарь, type Режим } from '@/lib/useScheduleCalendar'
import { roleOfClass } from '@/lib/roles'
import { plural } from '@/lib/util'
import { PultEditor } from './SchedulePultEditor'
import { PartyEventModal } from './SchedulePartyEventModal'

/* ------------------------------------------------------------------ словари */

const РЕЖИМЫ: { key: Режим; label: string; title: string }[] = [
  { key: 'ближайшее', label: 'Ближайшее', title: 'Вчера, сегодня и пять следующих дней' },
  { key: 'неделя', label: 'Неделя', title: 'Текущая и следующая недели' },
  { key: 'месяц', label: 'Месяц', title: 'Сетка всего месяца' },
]

const МЕСЯЦЫ_КОРОТКО = [
  'янв', 'фев', 'мар', 'апр', 'мая', 'июн',
  'июл', 'авг', 'сен', 'окт', 'ноя', 'дек',
]
const ДНИ_КОРОТКО = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']
const ДНИ_НЕДЕЛИ_ПН = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']

/** Роли для аватаров — те же иконки и цвета, что в настройках пати. */
const РОЛЬ_ВИД: Record<string, { key: string; label: string }> = {
  'танк': { key: 'tank', label: 'Танк' },
  'хил': { key: 'heal', label: 'Хил' },
  'бард': { key: 'bard', label: 'Бард' },
  'баф': { key: 'buff', label: 'Баф' },
  'ДД': { key: 'dd', label: 'ДД' },
  'без роли': { key: 'none', label: 'Без роли' },
}
const РОЛЬ_ИКОНКИ: Record<string, ReactNode> = {
  tank: (
    <>
      <path d="M12 3 5 6v5c0 4.4 2.9 7.6 7 9 4.1-1.4 7-4.6 7-9V6l-7-3Z" />
      <path d="M12 8.5v6M9 11.5h6" />
    </>
  ),
  heal: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  bard: (
    <>
      <path d="M9 17.5V6l10-2v11.5" />
      <circle cx="6.7" cy="17.5" r="2.3" />
      <circle cx="16.7" cy="15.5" r="2.3" />
    </>
  ),
  buff: (
    <>
      <path d="m12 3 2.3 5.7L20 11l-5.7 2.3L12 19l-2.3-5.7L4 11l5.7-2.3L12 3Z" />
      <path d="M19 16.5v3M17.5 18h3" />
    </>
  ),
  dd: (
    <>
      <path d="M14.5 4.5 19.5 9.5 9 20H4v-5L14.5 4.5Z" />
      <path d="m12 7 5 5M8 13l3 3" />
    </>
  ),
  none: (
    <>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </>
  ),
}

/* ------------------------------------------------------------------ утилиты */

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)

const AXIS_FROM = 18 * 60
const AXIS_SPAN = 8 * 60
function axisT(minutes: number): number {
  let v = minutes
  if (v < 12 * 60) v += 24 * 60
  return (v - AXIS_FROM) / AXIS_SPAN
}
const axisPct = (minutes: number) => clamp01(axisT(minutes)) * 100

const DIAL_START = 140
const DIAL_SWEEP = 260
const dialAngle = (t: number) => DIAL_START + DIAL_SWEEP * clamp01(t)
function dialPoint(r: number, deg: number) {
  const a = (deg * Math.PI) / 180
  return { x: 100 + r * Math.cos(a), y: 100 + r * Math.sin(a) }
}
function dialArc(t1: number, t2: number, r = 76): string {
  const a1 = dialAngle(t1)
  const a2 = dialAngle(t2)
  if (a2 - a1 < 0.8) return ''
  const p1 = dialPoint(r, a1)
  const p2 = dialPoint(r, a2)
  const large = a2 - a1 > 180 ? 1 : 0
  return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`
}

/** Длительность словами: «3 ч 30 мин», «2 ч». */
function durationWords(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  if (!h) return `${m} мин`
  return m ? `${h} ч ${m} мин` : `${h} ч`
}

/** Длительность коротко для пересечений: «1 ч», «0,5 ч». */
function hoursShort(minutes: number): string {
  return `${String(Math.round(minutes / 6) / 10).replace('.', ',')} ч`
}

function shiftWords(shift: number): string {
  return shift > 0 ? `+${shift} дн.` : `${shift} дн.`
}

function roleKeyOf(char: Char): string {
  return (РОЛЬ_ВИД[roleOfClass(char.cls)] ?? РОЛЬ_ВИД['без роли']).key
}

/* --------------------------------------------------------------- аватары */

function RoleAvatar({
  char,
  title,
  small = false,
}: {
  char: Char
  title?: string
  small?: boolean
}) {
  const роль = roleOfClass(char.cls)
  const вид = РОЛЬ_ВИД[роль] ?? РОЛЬ_ВИД['без роли']
  return (
    <span
      className={`pult-ri${small ? ' sm' : ''}`}
      data-role={вид.key}
      title={title ?? `${char.name || 'Без имени'} · ${вид.label}${char.cls ? ` · ${char.cls}` : ''}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {РОЛЬ_ИКОНКИ[вид.key]}
      </svg>
    </span>
  )
}

function RoleDot({ char }: { char: Char }) {
  return <i className="pult-role-dot" data-role={roleKeyOf(char)} aria-hidden="true" />
}

/* ------------------------------------------------------- модель дня «пульта» */

/**
 * События дня: серверные по календарю Lu4 и добавленные мастером ивенты пати.
 *
 * Серверные идут в прежнем порядке объявления, ивенты пати встают рядом по
 * времени начала. Для показа и подсчёта окна ивент пати превращается в
 * обычное событие вида party.
 */
function eventsForDay(schedule: Schedule, key: string, timeZone: string): GameEvent[] {
  const свои = (schedule.partyEvents ?? [])
    .map(partyEventToGame)
    .filter((event) => eventAt(event, key, timeZone) !== null)
  return [...eventsOn(key, timeZone), ...свои].sort(
    (a, b) => eventClock(a, key, timeZone) - eventClock(b, key, timeZone),
  )
}

export interface PultEvent {
  event: GameEvent
  kind: EventKind
  timeLabel: string
  title: string
  /** Начало и конец на местных часах, в минутах от полуночи (конец может быть > 1440). */
  start: number
  end: number
}

export interface PultDay {
  cell: DayCell
  key: string
  dayNum: number
  monthShort: string
  dowShort: string
  dowCap: string
  dowFull: string
  dateLabel: string
  dateLabelYear: string
  info: DayInfo
  holiday: string
  /** Подпись особого дня: праздник, рабочий среди выходных или сокращённый. */
  note: string
  prime: PrimeState
  theme: string
  /** Местное окно прайма (минуты на часах пользователя). */
  localWindow: { from: number; to: number } | null
  /** «21:00–23:30» на местных часах. */
  localLabel: string | null
  shift: number
  events: PultEvent[]
  conflicts: string[]
  away: Char[]
  late: Char[]
  attending: Char[]
  attendingCount: number
  rosterTotal: number
  pct: number
  isWeekend: boolean
  isHoliday: boolean
  isWorkday: boolean
  isShort: boolean
  isOff: boolean
  isToday: boolean
  isPast: boolean
  isOther: boolean
  picked: boolean
  title: string
}

export interface PultContext {
  schedule: Schedule
  /** Все, кроме «Окна»: отсутствия и опоздания для списков и календаря. */
  основные: Char[]
  /** Основной состав: явка и аватары «придут». */
  roster: Char[]
  timeZone: string
  today: string
  picked: ReadonlySet<string>
}

export function cellFromKey(key: string, today: string): DayCell {
  const дата = parseKey(key)
  return { key, дата, месяц: дата.getMonth(), чужой: false, сегодня: key === today }
}

export function buildPultDay(cell: DayCell, ctx: PultContext): PultDay {
  const key = cell.key
  const дата = cell.дата
  const инфо = dayInfo(дата)
  const праздник = инфо.праздник ? holidayName(дата) : ''
  const note = инфо.праздник
    ? праздник
    : инфо.рабочий
      ? 'рабочий день'
      : инфо.сокращённый
        ? 'сокращённый день'
        : ''
  const prime = primeOf(ctx.schedule, key)
  const theme = prime.kind === 'окно' ? primeThemeOf(ctx.schedule, key) : ''
  const local = prime.kind === 'окно' ? userWindow(key, prime.window, ctx.timeZone) : null
  const localWindow = local ? { from: local.from.minutes, to: local.to.minutes } : null
  const localLabel = local ? formatZoneWindow(local) : null
  const shift = local ? dayShiftBetween(key, local.from.key) : 0

  const events: PultEvent[] = eventsForDay(ctx.schedule, key, ctx.timeZone).map((event) => {
    const окно = eventWindow(event, key, ctx.timeZone)
    const from = окно ? окно.from.minutes : 0
    const to = окно ? (окно.to.key > окно.from.key ? окно.to.minutes + 1440 : окно.to.minutes) : 0
    return {
      event,
      kind: event.kind,
      timeLabel: eventTimeLabel(event, key, ctx.timeZone),
      title: eventTitle(event, ctx.timeZone, key),
      start: from,
      end: to,
    }
  })

  const conflicts: string[] = []
  if (prime.kind === 'выходной' && events.length) {
    conflicts.push(`${events.map((ev) => ev.event.name).join(', ')} — в выходной пати`)
  }
  if (localWindow) {
    for (const ev of events) {
      if (!ev.event.durationMinutes) continue
      const overlap = Math.min(ev.end, localWindow.to) - Math.max(ev.start, localWindow.from)
      if (overlap > 0) {
        conflicts.push(`${ev.event.name} пересекается с праймом на ${hoursShort(overlap)}`)
      }
    }
  }

  const поАлфавиту = (a: Char, b: Char) =>
    (a.name || 'Без имени').localeCompare(b.name || 'Без имени', 'ru')
  const away = ctx.основные.filter((c) => c.away?.[key]).sort(поАлфавиту)
  const late = ctx.основные.filter((c) => !c.away?.[key] && c.late?.[key]).sort(поАлфавиту)
  const attending = ctx.roster.filter((c) => !c.away?.[key])
  const rosterTotal = ctx.roster.length
  const attendingCount = attending.length
  const pct = rosterTotal ? Math.round((attendingCount / rosterTotal) * 100) : 0

  const dow = дата.getDay()
  const dowShort = ДНИ_КОРОТКО[dow]
  const dowCap = cap(dowShort)
  const dowFull = formatWeekday(key)
  const dateLabel = formatDay(key)
  const dateLabelYear = formatDay(key, true)

  const title = [
    `${dowFull}, ${dateLabelYear}`,
    инфо.праздник ? праздник : '',
    инфо.рабочий ? 'рабочий день, объявленный на выходном' : '',
    инфо.сокращённый ? 'сокращённый рабочий день' : '',
    ...events.map((ev) => ev.title),
    prime.kind === 'окно'
      ? `прайм ${localLabel ?? ''}${shift ? ` (${shiftWords(shift)})` : ''}${
          ctx.timeZone !== PARTY_TIME_ZONE
            ? `, по Москве ${formatMinutes(prime.window.from)}–${formatMinutes(prime.window.to)}`
            : ''
        }${theme ? `, тема: ${theme}` : ''}`
      : prime.kind === 'выходной'
        ? 'выходной пати'
        : 'прайм не назначен',
    away.length ? `нет: ${away.map((c) => c.name || 'Без имени').join(', ')}` : '',
    late.length ? `опоздают: ${late.map((c) => c.name || 'Без имени').join(', ')}` : '',
  ]
    .filter(Boolean)
    .join(' · ')

  return {
    cell,
    key,
    dayNum: дата.getDate(),
    monthShort: МЕСЯЦЫ_КОРОТКО[дата.getMonth()],
    dowShort,
    dowCap,
    dowFull,
    dateLabel,
    dateLabelYear,
    info: инфо,
    holiday: праздник,
    note,
    prime,
    theme,
    localWindow,
    localLabel,
    shift,
    events,
    conflicts,
    away,
    late,
    attending,
    attendingCount,
    rosterTotal,
    pct,
    isWeekend: инфо.выходной,
    isHoliday: инфо.праздник,
    isWorkday: инфо.рабочий || инфо.сокращённый,
    isShort: инфо.сокращённый,
    isOff: prime.kind === 'выходной',
    isToday: cell.сегодня,
    isPast: key < ctx.today,
    isOther: cell.чужой,
    picked: ctx.picked.has(key),
    title,
  }
}

/* --------------------------------------------------------------- иконки */

function IconCheck({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12l5 5L20 7" />
    </svg>
  )
}
function IconCross({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  )
}
function IconClock({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4l2.5 1.5" />
    </svg>
  )
}
function IconWarn({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 4l9 16H3L12 4z" />
      <path d="M12 10v4M12 17v.5" />
    </svg>
  )
}
function IconLock({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="5" y="10" width="14" height="10" rx="2.5" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </svg>
  )
}

/* ------------------------------------------------------------ свои отметки */

function OwnButtons({
  day,
  свой,
  onAway,
  onLate,
  onAwayClick,
  onLateClick,
}: {
  day: PultDay
  свой?: Char
  onAway?: () => void
  onLate?: () => void
  onAwayClick: () => void
  onLateClick: () => void
}) {
  if (!свой) return null
  const away = !!свой.away?.[day.key]
  const late = !!свой.late?.[day.key]
  return (
    <span className="pult-own">
      <button
        type="button"
        className={`pult-own-btn away${away ? ' on' : ''}`}
        aria-pressed={away}
        aria-label={away ? 'Приду: снять отметку об отсутствии' : 'Не приду: отметить отсутствие'}
        title={away ? 'Приду: снять отметку об отсутствии' : 'Не приду: отметить отсутствие'}
        onMouseDown={(e) => {
          e.stopPropagation()
        }}
        onKeyDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          ;(onAway ?? onAwayClick)()
        }}
      >
        {away ? <IconCheck size={10} /> : <IconCross size={10} />}
      </button>
      <button
        type="button"
        className={`pult-own-btn late${late ? ' on' : ''}`}
        aria-pressed={late}
        aria-label={late ? 'Вовремя: снять отметку об опоздании' : 'Опоздаю: отметить опоздание'}
        title={late ? 'Вовремя: снять отметку об опоздании' : 'Опоздаю: отметить опоздание'}
        onMouseDown={(e) => {
          e.stopPropagation()
        }}
        onKeyDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          ;(onLate ?? onLateClick)()
        }}
      >
        {late ? <IconCheck size={10} /> : <IconClock size={10} />}
      </button>
    </span>
  )
}

/* ---------------------------------------------------------------- циферблат */

export function PultDial({ day }: { day: PultDay }) {
  const p = day.prime
  const trackCls = `pult-dial-track${p.kind === 'выходной' ? ' off' : ''}`
  let primeArc: ReactNode = null
  let centerLabel = 'ПЛАН'
  let centerMain = 'не задан'
  let centerSub = 'время не выбрано'
  let bigCls = 'pult-dial-big small'
  let subCls = 'pult-dial-sub muted'
  if (p.kind === 'окно' && day.localWindow) {
    const arc = dialArc(axisT(day.localWindow.from), axisT(day.localWindow.to))
    if (arc) primeArc = <path className="pult-dial-prime" d={arc} />
    const dur = Math.max(0, p.window.to - p.window.from)
    const hh = Math.floor(dur / 60)
    const mm = dur % 60
    centerLabel = 'ПРАЙМ'
    centerMain = mm ? `${hh} ч ${mm} м` : `${hh} ч`
    bigCls = 'pult-dial-big'
    const chars = Array.from(day.theme || '')
    const theme = chars.length > 12 ? chars.slice(0, 11).join('') + '…' : chars.join('')
    centerSub = theme ? `«${theme}»` : 'без темы'
    subCls = theme ? 'pult-dial-sub' : 'pult-dial-sub muted'
  } else if (p.kind === 'выходной') {
    centerMain = 'выходной'
    centerSub = 'прайм не задаётся'
  }
  const tickLabels = ['18', '20', '22', '00', '02']
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t, i) => {
    const ang = dialAngle(t)
    const a = dialPoint(84.5, ang)
    const b = dialPoint(90, ang)
    const lp = dialPoint(95.6, ang)
    return (
      <g key={tickLabels[i]}>
        <line className="pult-dial-tick" x1={a.x.toFixed(1)} y1={a.y.toFixed(1)} x2={b.x.toFixed(1)} y2={b.y.toFixed(1)} />
        <text className="pult-dial-tick-label" x={lp.x.toFixed(1)} y={(lp.y + 3).toFixed(1)} textAnchor="middle">
          {tickLabels[i]}
        </text>
      </g>
    )
  })
  const marks = day.events.map((ev, index) => {
    const c = dialPoint(76, dialAngle(axisT(ev.start)))
    return (
      <g key={`${ev.event.id}-${index}`}>
        <title>{ev.title}</title>
        <circle className={`pult-dial-halo ${ev.kind}`} cx={c.x.toFixed(1)} cy={c.y.toFixed(1)} r="10" />
        <circle className={`pult-dial-ev ${ev.kind}`} cx={c.x.toFixed(1)} cy={c.y.toFixed(1)} r="5.2" />
      </g>
    )
  })
  const aria =
    p.kind === 'окно'
      ? `Прайм ${day.localLabel ?? ''}${day.theme ? `, тема ${day.theme}` : ''}`
      : p.kind === 'выходной'
        ? 'Выходной пати'
        : 'Прайм не назначен'
  return (
    <svg className="pult-dial" viewBox="0 0 200 200" role="img" aria-label={aria}>
      <defs>
        <linearGradient id="pultPrimeGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--accent-2)" />
          <stop offset="1" stopColor="var(--accent)" />
        </linearGradient>
        {/* Выходной — такая же плавная дуга, только красная, без пунктира. */}
        <linearGradient id="pultOffGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--err)" stopOpacity="0.62" />
          <stop offset="1" stopColor="var(--err)" stopOpacity="0.34" />
        </linearGradient>
      </defs>
      <path className={trackCls} d={dialArc(0, 1)} />
      {primeArc}
      {marks}
      {ticks}
      <text className="pult-dial-cap" x="100" y="86" textAnchor="middle">
        {centerLabel}
      </text>
      <text className={bigCls} x="100" y="107" textAnchor="middle">
        {centerMain}
      </text>
      <text className={subCls} x="100" y="123" textAnchor="middle">
        {centerSub}
      </text>
      <text className="pult-dial-bottom" x="100" y="185" textAnchor="middle">
        ОСЬ ВЕЧЕРА · 18:00–02:00
      </text>
    </svg>
  )
}

/* ------------------------------------------------------------ события рядом */

export interface PultUpcoming {
  key: string
  date: Date
  event: GameEvent
  timeLabel: string
  daysAhead: number
  /** Первый конфликт дня (событие в выходной или пересечение с праймом). */
  conflict: string
}

function whenText(daysAhead: number): string {
  if (daysAhead === 0) return 'сегодня'
  if (daysAhead === 1) return 'завтра'
  return `через ${daysAhead} ${plural(daysAhead, 'день', 'дня', 'дней')}`
}

/** Подпись дня у события в ленте: диапазон, повтор или обычная дата. */
function eventWhenText(
  event: GameEvent,
  date: Date,
  key: string,
  timeZone: string,
  short: boolean,
): string {
  const range = eventDateRange(event, timeZone)
  if (range) return range
  const repeat = eventRepeatLabel(event)
  if (repeat) return `по ${repeat}`
  return short
    ? `${ДНИ_КОРОТКО[date.getDay()]}, ${date.getDate()} ${МЕСЯЦЫ_КОРОТКО[date.getMonth()]}`
    : `${ДНИ_КОРОТКО[date.getDay()]}, ${formatDay(key)}`
}

export function PultNextCard({
  items,
  timeZone,
  onGo,
  isMaster = false,
  onAddEvent,
}: {
  items: PultUpcoming[]
  timeZone: string
  onGo: (key: string) => void
  /** Мастеру доступна кнопка добавления ивента пати. */
  isMaster?: boolean
  onAddEvent?: () => void
}) {
  const head = (
    <div className="pult-nx-head">
      <span className="pult-nx-kicker">События рядом</span>
      {isMaster && onAddEvent ? (
        <button
          type="button"
          className="pult-nx-add"
          title={`Добавить ивент пати${items.length ? ` · ${items.length} на 45 дней` : ''}`}
          onClick={onAddEvent}
        >
          <span className="pult-nx-add-plus" aria-hidden="true">
            +
          </span>
          Добавить
        </button>
      ) : (
        items.length > 0 && <span className="pult-nx-count">{items.length} на 45 дней</span>
      )}
    </div>
  )
  if (!items.length) {
    return (
      <section className="pult-next" aria-label="События сервера рядом">
        {head}
        <div className="pult-empty-hint">В ближайшие недели событий нет</div>
      </section>
    )
  }
  const [first, ...others] = items
  const rest = others.slice(0, 4)
  return (
    <section className="pult-next" aria-label="События сервера рядом">
      {head}
      <button
        className="pult-nx-hero"
        type="button"
        data-kind={first.event.kind}
        title={`Открыть день: ${eventTitle(first.event, timeZone, first.key)}`}
        onClick={() => onGo(first.key)}
      >
        <span className={`pult-ev-dot ${first.event.kind}`} aria-hidden="true" />
        <span className="pult-nx-info">
          <span className="pult-nx-name">{first.event.name}</span>
          <span className="pult-nx-meta">
            {eventWhenText(first.event, first.date, first.key, timeZone, true)} ·{' '}
            {first.timeLabel}
          </span>
        </span>
        <span className="pult-nx-when">{whenText(first.daysAhead)}</span>
      </button>
      <div className="pult-nx-list">
        {rest.map(({ event, date, key, timeLabel, conflict }, index) => (
          <button
            key={`${key}-${event.id}-${index}`}
            className="pult-nx-row"
            type="button"
            data-kind={event.kind}
            title={`Открыть день: ${eventTitle(event, timeZone, key)}`}
            onClick={() => onGo(key)}
          >
            <span className="pult-nx-date">
              <b>{date.getDate()}</b>
              <span>{МЕСЯЦЫ_КОРОТКО[date.getMonth()]}</span>
            </span>
            <span className="pult-nx-main">
              <span className="pult-nx-t">
                <b>{event.name}</b>
                {conflict && (
                  <span className="pult-nx-warn" title={conflict}>
                    ⚠
                  </span>
                )}
              </span>
              <span className="pult-nx-sub">
                {eventWhenText(event, date, key, timeZone, false)}
              </span>
            </span>
            <span className="pult-nx-time">{timeLabel}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

/* ------------------------------------------------------------ герой вечера */

export function PultHero({
  day,
  selectedCount,
  свой,
  next,
  upcoming,
  timeZone,
  onGo,
  isMaster,
  onAddEvent,
  onOwnAway,
  onOwnLate,
}: {
  day: PultDay
  selectedCount: number
  свой?: Char
  next: PultUpcoming | null
  /** События рядом: блок встроен в героя справа. */
  upcoming?: PultUpcoming[]
  timeZone: string
  onGo?: (key: string) => void
  isMaster?: boolean
  onAddEvent?: () => void
  onOwnAway: () => void
  onOwnLate: () => void
}) {
  const p = day.prime
  const timeText =
    p.kind === 'окно'
      ? day.localLabel ?? ''
      : p.kind === 'выходной'
        ? 'Выходной пати'
        : 'Прайм не назначен'
  const timeCls = p.kind === 'окно' ? '' : p.kind === 'выходной' ? ' small' : ' small none'

  const meta: ReactNode[] = []
  if (p.kind === 'окно') {
    meta.push(
      <span className="pult-meta-item" key="dur">
        <b>{durationWords(p.window.to - p.window.from)}</b>
      </span>,
    )
    if (day.theme) {
      meta.push(
        <span className="pult-theme-pill" key="theme">
          Тема · {day.theme}
        </span>,
      )
    } else {
      meta.push(
        <span className="pult-meta-item" key="theme">
          без темы
        </span>,
      )
    }
    if (p.window.from < 21 * 60 || p.window.to > 23 * 60 + 30) {
      meta.push(
        <span className="pult-meta-note" key="window" title="Прайм вне привычного окна 21:00–23:30">
          нестандартное окно
        </span>,
      )
    }
    if (day.shift !== 0) {
      meta.push(
        <span
          className="pult-meta-note"
          key="shift"
          title={`У вас это ${day.shift > 0 ? 'следующий' : 'предыдущий'} день`}
        >
          у вас {shiftWords(day.shift)}
        </span>,
      )
    }
  } else if (p.kind === 'выходной') {
    meta.push(
      <span className="pult-meta-item" key="off">
        прайм и тема не назначаются
      </span>,
    )
  } else {
    meta.push(
      <span className="pult-meta-item" key="none">
        время не выбрано
      </span>,
    )
  }

  const badges: ReactNode[] = []
  if (day.note) {
    badges.push(
      <span
        className={`pult-badge${day.isHoliday || day.isShort ? ' holiday' : ''}`}
        key="note"
      >
        {day.isHoliday ? '★ ' : ''}
        {day.note}
      </span>,
    )
  }
  if (day.isToday) {
    badges.push(
      <span className="pult-badge today" key="today">
        Сегодня
      </span>,
    )
  }
  if (selectedCount > 1) {
    badges.push(
      <span className="pult-badge shift" key="shift">
        первый из {selectedCount} выделенных
      </span>,
    )
  }

  const alertText = day.conflicts.length
    ? `${day.conflicts[0]}${day.conflicts.length > 1 ? ` +${day.conflicts.length - 1}` : ''}`
    : ''

  const ownAway = !!свой?.away?.[day.key]
  const ownLate = !!свой?.late?.[day.key]

  return (
    <section className="pult-hero" aria-label="Карточка выбранного дня">
      <div className="pult-hero-top">
        <div className="pult-hero-eyebrow">
          <span className={`pult-live-dot${day.isToday ? '' : ' idle'}`} aria-hidden="true" />
          {cap(day.dowFull)}, {day.dayNum} {formatDay(day.key).split(' ').slice(1).join(' ')}
        </div>
        <div className="pult-hero-badges">{badges}</div>
      </div>
      <div className="pult-hero-main">
        <div className="pult-hero-info">
          <div className="pult-hero-label">{p.kind === 'окно' ? 'Прайм' : 'План вечера'}</div>
          <div
            className={`pult-hero-time num${timeCls}`}
            title={
              p.kind === 'окно' && timeZone !== PARTY_TIME_ZONE
                ? `По Москве: ${formatMinutes(p.window.from)}–${formatMinutes(p.window.to)}`
                : undefined
            }
          >
            {timeText}
          </div>
          <div className="pult-hero-meta">{meta}</div>
          {/*
           * Слот тревоги занимает место всегда: иначе в день с конфликтом
           * событий вся колонка выше прыгала бы вверх при переключении дней.
           */}
          <div className="pult-hero-alert-slot">
            {alertText && (
              <div className="pult-hero-alert" title={day.conflicts.join('; ')}>
                <IconWarn size={12} />
                <span>{alertText}</span>
              </div>
            )}
          </div>
        </div>
        <div className="pult-hero-dial">
          <PultDial day={day} />
        </div>
        <div className="pult-hero-att">
          <div className="pult-hero-att-top">
            <div className="pult-hero-att-label">
              Придут{' '}
              <b className="num">
                {day.attendingCount}
                <small>/{day.rosterTotal}</small>
              </b>
            </div>
            {day.attending.length > 0 && (
              <div
                className="pult-avatar-stack"
                title={`Придут: ${day.attending.map((c) => c.name || 'Без имени').join(', ')}`}
              >
                {day.attending.slice(0, 4).map((c) => (
                  <RoleAvatar key={c.id} char={c} />
                ))}
                {day.attending.length > 4 && (
                  <span className="pult-av-more">+{day.attending.length - 4}</span>
                )}
              </div>
            )}
          </div>
          <div
            className="pult-hero-bar"
            role="img"
            aria-label={`Придут ${day.attendingCount} из ${day.rosterTotal}`}
          >
            <span className="ok" style={{ width: `${day.pct}%` }} />
            <span className="no" style={{ width: `${100 - day.pct}%` }} />
          </div>
          <div className="pult-hero-people">
            {day.away.map((c) => (
              <span
                key={c.id}
                className="pult-h-person away"
                title={`Не придёт: ${c.name || 'Без имени'}${c.cls ? ` · ${c.cls}` : ''}`}
              >
                <RoleAvatar char={c} title="" small />
                <span className="pult-hp-name">{c.name || 'Без имени'}</span>
              </span>
            ))}
            {day.late.map((c) => (
              <span
                key={c.id}
                className="pult-h-person late"
                title={`Опоздает: ${c.name || 'Без имени'}${c.cls ? ` · ${c.cls}` : ''}`}
              >
                <RoleAvatar char={c} title="" small />
                <span className="pult-hp-name">{c.name || 'Без имени'}</span>
              </span>
            ))}
            {day.away.length === 0 && day.late.length === 0 && (
              <span className="pult-h-person none">все в строю</span>
            )}
          </div>
          {свой && (
            <div className="pult-hero-own">
              <div className="pult-hero-own-label">
                Ваша отметка · <b>{свой.name || 'Без имени'}</b>
              </div>
              <div className="pult-hero-own-btns">
                <button
                  type="button"
                  className={`pult-own-btn wide away${ownAway ? ' on' : ''}`}
                  aria-pressed={ownAway}
                  title={ownAway ? 'Приду: снять отметку об отсутствии' : 'Не приду: отметить отсутствие'}
                  onClick={onOwnAway}
                >
                  {ownAway ? (
                    <>
                      <IconCheck size={11} /> Приду
                    </>
                  ) : (
                    'Не приду'
                  )}
                </button>
                <button
                  type="button"
                  className={`pult-own-btn wide late${ownLate ? ' on' : ''}`}
                  aria-pressed={ownLate}
                  title={ownLate ? 'Вовремя: снять отметку об опоздании' : 'Опоздаю: отметить опоздание'}
                  onClick={onOwnLate}
                >
                  {ownLate ? (
                    <>
                      <IconCheck size={11} /> Вовремя
                    </>
                  ) : (
                    'Опоздаю'
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="pult-hero-foot">
        {day.events.length > 0 ? (
          <>
            <span className="pult-foot-label">События дня</span>
            {day.events.map((ev, index) => (
              <span key={`${ev.event.id}-${index}`} className={`pult-ev-tag ${ev.kind}`} title={ev.title}>
                <span className={`pult-ev-dot ${ev.kind}`} aria-hidden="true" />
                {ev.event.name} <span className="pult-ev-time">{ev.timeLabel}</span>
              </span>
            ))}
          </>
        ) : (
          <>
            <span className="pult-foot-label">
              {p.kind === 'выходной' ? 'Выходной пати' : 'Событий в этот день нет'}
            </span>
            {next && (
              <>
                <span className="pult-foot-sep" aria-hidden="true" />
                <span className="pult-foot-next">
                  Ближайшее: <b>{next.event.name}</b> · {ДНИ_КОРОТКО[next.date.getDay()]},{' '}
                  {next.date.getDate()} {МЕСЯЦЫ_КОРОТКО[next.date.getMonth()]} · {next.timeLabel}
                </span>
              </>
            )}
          </>
        )}
      </div>
      {upcoming && onGo && (
        <PultNextCard
          items={upcoming}
          timeZone={timeZone}
          onGo={onGo}
          isMaster={isMaster}
          onAddEvent={onAddEvent}
        />
      )}
    </section>
  )
}

/* ------------------------------------------------------------- карточка дня */

export function PultDayCard({
  day,
  selectedCount,
  isMaster,
  свой,
  onEdit,
  onOwnAway,
  onOwnLate,
}: {
  day: PultDay
  selectedCount: number
  isMaster: boolean
  свой?: Char
  onEdit: () => void
  onOwnAway: () => void
  onOwnLate: () => void
}) {
  const p = day.prime
  const multi =
    selectedCount > 1 ? <span className="pult-sel-tag">первый из {selectedCount}</span> : null
  const attBits: string[] = []
  if (day.away.length) {
    attBits.push(
      `${day.away.length} не ${plural(day.away.length, 'придёт', 'придут', 'придут')}`,
    )
  }
  if (day.late.length) {
    attBits.push(`${day.late.length} ${plural(day.late.length, 'опоздает', 'опоздают', 'опоздают')}`)
  }

  const primeValue =
    p.kind === 'окно' ? day.localLabel ?? '' : p.kind === 'выходной' ? 'Выходной пати' : 'Не назначен'
  const primeValueCls = p.kind === 'окно' ? '' : p.kind === 'выходной' ? ' off' : ' none'
  const primeSub =
    p.kind === 'окно'
      ? `${durationWords(p.window.to - p.window.from)}${day.theme ? ` · тема «${day.theme}»` : ' · без темы'}${
          day.shift ? ` · у вас ${shiftWords(day.shift)}` : ''
        }`
      : p.kind === 'выходной'
        ? 'прайм и тема не назначаются'
        : 'время не выбрано'

  const ownAway = !!свой?.away?.[day.key]
  const ownLate = !!свой?.late?.[day.key]

  return (
    <div className="pult-dc">
      <div className="pult-dc-kicker">Карточка дня</div>
      <div className="pult-dc-date">
        {cap(day.dowFull)}, {day.dayNum} {day.dateLabel.split(' ').slice(1).join(' ')}
        {multi}
      </div>
      <div className="pult-dc-sub">
        {day.isToday ? 'Сегодня · ' : ''}прайм, события, явка и отсутствия
      </div>

      <div className="pult-dc-tiles">
        <div className="pult-dc-tile">
          <div className="pult-dc-tile-k">Прайм</div>
          <span className={`pult-dc-tile-v${primeValueCls}`}>{primeValue}</span>
          <span className="pult-dc-tile-sub">{primeSub}</span>
        </div>
        <div className="pult-dc-tile">
          <div className="pult-dc-tile-k">Явка</div>
          <span className="pult-dc-tile-v">
            {day.attendingCount} из {day.rosterTotal}
          </span>
          <span className="pult-dc-tile-sub">
            {attBits.length ? attBits.join(' · ') : 'все на месте, без опозданий'}
          </span>
        </div>
      </div>

      {day.events.length > 0 && (
        <div className="pult-dc-block">
          <div className="pult-dc-block-title">
            События <span className="cnt">{day.events.length}</span>
          </div>
          <div className="pult-ev-list">
            {day.events.map((ev, index) => (
              <span key={`${ev.event.id}-${index}`} className={`pult-ev-chip ${ev.kind}`} title={ev.title}>
                <span className={`pult-ev-dot ${ev.kind}`} aria-hidden="true" />
                <b>{ev.event.name}</b>
                <span className="pult-ev-time">{ev.timeLabel}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {day.note && (
        <div className="pult-dc-alert holiday">
          <span aria-hidden="true">★</span>
          <span>
            <b>{day.note}</b>
          </span>
        </div>
      )}
      {day.conflicts.map((text) => (
        <div className="pult-dc-alert warn" key={text}>
          <IconWarn size={12} />
          <span>{text}</span>
        </div>
      ))}
      {p.kind === 'нет' && isMaster && (
        <div className="pult-dc-alert info">
          <IconClock size={12} />
          <span>Прайм на этот день не назначен. Откройте редактор, чтобы задать время и тему.</span>
        </div>
      )}

      <div className="pult-dc-block">
        <div className="pult-dc-block-title">
          Не придут <span className="cnt">{day.away.length}</span>
        </div>
        {day.away.length === 0 ? (
          <div className="pult-empty-hint">{day.rosterTotal === 0 ? 'в пати пока никого нет' : 'все на месте'}</div>
        ) : (
          day.away.map((c) => (
            <div className="pult-person-row" key={c.id}>
              <RoleAvatar char={c} />
              <div className="pult-person-info">
                <div className="pult-person-name">{c.name || 'Без имени'}</div>
                <div className="pult-person-cls">
                  {c.cls || 'профессия не указана'}
                  {c.level ? ` · ур. ${c.level}` : ''}
                </div>
              </div>
              <span className="pult-tag away">не придёт</span>
            </div>
          ))
        )}
      </div>

      {day.late.length > 0 && (
        <div className="pult-dc-block">
          <div className="pult-dc-block-title">
            Опоздают <span className="cnt">{day.late.length}</span>
          </div>
          {day.late.map((c) => (
            <div className="pult-person-row" key={c.id}>
              <RoleAvatar char={c} />
              <div className="pult-person-info">
                <div className="pult-person-name">{c.name || 'Без имени'}</div>
                <div className="pult-person-cls">
                  {c.cls || 'профессия не указана'}
                  {c.level ? ` · ур. ${c.level}` : ''}
                </div>
              </div>
              <span className="pult-tag late">опоздает</span>
            </div>
          ))}
        </div>
      )}

      <div className="pult-dc-block">
        <div className="pult-dc-block-title">
          Придут <span className="cnt">{day.attendingCount}</span>
        </div>
        {day.attendingCount === 0 ? (
          <div className="pult-empty-hint">в составе никого не осталось</div>
        ) : (
          <div className="pult-chips">
            {day.attending.map((c) => {
              const late = !c.away?.[day.key] && !!c.late?.[day.key]
              return (
                <span
                  key={c.id}
                  className={`pult-pchip${late ? ' late' : ''}`}
                  title={`${c.name || 'Без имени'}${c.cls ? ` · ${c.cls}` : ''}${late ? ' · опоздает' : ''}`}
                >
                  <RoleDot char={c} />
                  {late ? '~ ' : ''}
                  {c.name || 'Без имени'}
                </span>
              )
            })}
          </div>
        )}
      </div>

      {свой && (
        <div className="pult-dc-own">
          <div className="pult-dc-own-label">
            Ваша отметка · <b>{свой.name || 'Без имени'}</b>
          </div>
          <div className="pult-dc-own-btns">
            <button
              type="button"
              className={`pult-own-btn wide away${ownAway ? ' on' : ''}`}
              aria-pressed={ownAway}
              onClick={onOwnAway}
            >
              {ownAway ? (
                <>
                  <IconCheck size={11} /> Приду
                </>
              ) : (
                'Не приду'
              )}
            </button>
            <button
              type="button"
              className={`pult-own-btn wide late${ownLate ? ' on' : ''}`}
              aria-pressed={ownLate}
              onClick={onOwnLate}
            >
              {ownLate ? (
                <>
                  <IconCheck size={11} /> Вовремя
                </>
              ) : (
                'Опоздаю'
              )}
            </button>
          </div>
        </div>
      )}

      {isMaster && (
        <button className="pult-btn soft sm wide to-editor" type="button" onClick={onEdit}>
          <span>Редактировать эти дни</span>
          <span aria-hidden="true">→</span>
        </button>
      )}
    </div>
  )
}

/* ------------------------------------------------------------ клетки календаря */

const имена = (list: Char[]): string =>
  list.map((c) => c.name || 'Без имени').join(', ')

function DayMarks({ day }: { day: PultDay }) {
  return (
    <>
      {day.isToday && <span className="pult-ic-today" title="Сегодня" />}
      {day.note && (
        <span className="pult-ic-star" title={day.note}>
          ★
        </span>
      )}
      {day.conflicts.length > 0 && (
        <span className="pult-ic-warn" title={day.conflicts.join('; ')}>
          ⚠
        </span>
      )}
    </>
  )
}

function DayAxis({ day }: { day: PultDay }) {
  const p = day.prime
  const bar =
    p.kind === 'окно' && day.localWindow ? (
      <span
        className="pult-axis-primebar"
        style={{
          left: `${axisPct(day.localWindow.from)}%`,
          width: `${Math.max(3, axisPct(day.localWindow.to) - axisPct(day.localWindow.from))}%`,
        }}
      />
    ) : null
  return (
    <>
      <div className="pult-axis-track">
        {bar}
        {day.events.map((ev, index) => (
          <span
            key={`${ev.event.id}-${index}`}
            className={`pult-axis-mark ${ev.kind}`}
            style={{ left: `${axisPct(ev.start)}%` }}
            title={ev.title}
          />
        ))}
      </div>
      <div className="pult-axis-ticks" aria-hidden="true">
        <span>18</span>
        <span>20</span>
        <span>22</span>
        <span>00</span>
        <span>02</span>
      </div>
    </>
  )
}

interface CellHandlers {
  onStart: (cell: DayCell) => void
  onPick: (cell: DayCell) => void
  onEnter: (key: string) => void
  onOwnAway: () => void
  onOwnLate: () => void
}

function cellA11y(day: PultDay, h: CellHandlers) {
  return {
    role: 'button' as const,
    tabIndex: 0,
    'aria-pressed': day.picked,
    'aria-label': day.title,
    title: day.title,
    onMouseDown: () => h.onStart(day.cell),
    onMouseEnter: () => h.onEnter(day.key),
    onKeyDown: (e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (e.target !== e.currentTarget) return
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        h.onPick(day.cell)
      }
    },
  }
}

function dayClasses(day: PultDay, base: string): string {
  const cls = [base]
  if (day.isOther) cls.push('other')
  if (day.isWeekend) cls.push('weekend')
  if (day.isHoliday) cls.push('holiday')
  if (day.isWorkday) cls.push('workday')
  if (day.isToday) cls.push('today')
  if (day.picked) cls.push('picked')
  if (day.isOff) cls.push('off')
  if (day.isPast && !day.isToday) cls.push('past')
  if (day.conflicts.length > 0) cls.push('has-conflict')
  return cls.join(' ')
}

/** «Ближайшее»: одна строка из семи крупных карточек. */
export function PultNearestCard({
  day,
  свой,
  handlers,
}: {
  day: PultDay
  свой?: Char
  handlers: CellHandlers
}) {
  const p = day.prime
  const primeText =
    p.kind === 'окно'
      ? day.localLabel ?? ''
      : p.kind === 'выходной'
        ? 'Выходной'
        : 'Прайм не назначен'
  const primeCls = p.kind === 'выходной' ? ' off' : p.kind === 'нет' ? ' none' : ''
  const sub =
    p.kind === 'окно'
      ? day.theme
        ? day.theme
        : 'без темы'
      : day.note || (p.kind === 'выходной' ? 'выходной пати' : 'время не выбрано')
  const показанные = day.events.slice(0, 2)
  const скрыто = day.events.length - показанные.length
  const evTitle = day.events.map((e) => e.title).join('; ')
  const moreTitle = `Ещё ${скрыто} ${plural(скрыто, 'событие', 'события', 'событий')}`

  return (
    <div className={dayClasses(day, 'pult-nc')} {...cellA11y(day, handlers)}>
      <div className="pult-nc-top">
        <div className="pult-nc-date">
          <span className="pult-nc-num num">{day.dayNum}</span>
          <span className="pult-nc-dow">{day.dowCap}</span>
        </div>
        <div className="pult-nc-flags">
          <DayMarks day={day} />
          <OwnButtons
            day={day}
            свой={свой}
            onAwayClick={handlers.onOwnAway}
            onLateClick={handlers.onOwnLate}
          />
        </div>
      </div>
      <div className="pult-nc-axis">
        <DayAxis day={day} />
        {показанные.length > 0 && (
          <div className="pult-nc-events" title={evTitle}>
            {показанные.map((ev, index) => (
              <div
                key={`${ev.event.id}-${index}`}
                className={`pult-nc-ev ${ev.kind}`}
                title={ev.title}
              >
                {ev.event.name} {ev.timeLabel}
              </div>
            ))}
            {скрыто > 0 && (
              <span className="pult-ev-more pult-nc-more" title={moreTitle}>
                +{скрыто}
              </span>
            )}
          </div>
        )}
      </div>
      <div className="pult-nc-att">
        <b className="num">
          {day.attendingCount}
          <small>/{day.rosterTotal}</small>
        </b>
        <span className="pult-mini-bar" aria-hidden="true">
          <i style={{ width: `${day.pct}%` }} />
          <u style={{ width: `${100 - day.pct}%` }} />
        </span>
      </div>
      <div className="pult-nc-people">
        {day.away.length > 0 && (
          <div className="pult-nc-p away" title={`Не придут: ${имена(day.away)}`}>
            <b>−{day.away.length}</b>
            <span>{имена(day.away)}</span>
          </div>
        )}
        {day.late.length > 0 && (
          <div className="pult-nc-p late" title={`Опоздают: ${имена(day.late)}`}>
            <b>~{day.late.length}</b>
            <span>{имена(day.late)}</span>
          </div>
        )}
        {day.away.length === 0 && day.late.length === 0 && (
          <div className="pult-nc-p none">все на месте</div>
        )}
      </div>
      <div className="pult-nc-plan">
        <span className={`pult-nc-prime${primeCls}`}>{primeText}</span>
        <span className={`pult-nc-sub${p.kind === 'окно' && day.theme ? ' theme' : ''}`}>
          {sub}
        </span>
        <div
          className="pult-nc-conflict"
          title={day.conflicts.length ? day.conflicts.join('; ') : undefined}
        >
          {day.conflicts.length > 0 ? `⚠ ${day.conflicts[0]}` : '\u00a0'}
        </div>
      </div>
    </div>
  )
}

/** «Неделя»: ровная строка повестки — одна высота у всех дней. */
export function PultWeekRow({
  day,
  свой,
  handlers,
}: {
  day: PultDay
  свой?: Char
  handlers: CellHandlers
}) {
  const p = day.prime
  const primeText =
    p.kind === 'окно'
      ? day.localLabel ?? ''
      : p.kind === 'выходной'
        ? 'Выходной'
        : 'Прайм не назначен'
  const primeCls = p.kind === 'выходной' ? ' off' : p.kind === 'нет' ? ' none' : ''
  const sub =
    p.kind === 'окно' ? (
      day.theme ? (
        <span className="pult-ag-theme">{day.theme}</span>
      ) : (
        <span className="pult-ag-dim">без темы</span>
      )
    ) : (
      <span className="pult-ag-dim">
        {day.note || (p.kind === 'выходной' ? 'выходной пати' : 'время не выбрано')}
      </span>
    )
  const evText = day.events.map((ev) => `${ev.event.name} ${ev.timeLabel}`).join(' · ')
  const показанные = day.events.slice(0, 2)
  const скрыто = day.events.length - показанные.length
  const moreTitle = `Ещё ${скрыто} ${plural(скрыто, 'событие', 'события', 'событий')}`

  return (
    <div className={dayClasses(day, 'pult-ag-row')} {...cellA11y(day, handlers)}>
      <div className="pult-ag-date">
        <span className="pult-ag-num num">{day.dayNum}</span>
        <span className="pult-ag-dowline">
          {day.dowCap}
          <span className="pult-ag-icons">
            <DayMarks day={day} />
          </span>
        </span>
      </div>
      <div className="pult-ag-plan">
        <span className={`pult-ag-prime${primeCls}`}>{primeText}</span>
        <span className="pult-ag-sub">{sub}</span>
      </div>
      <div className="pult-ag-axis">
        <DayAxis day={day} />
        <div className="pult-ag-evline" title={evText || undefined}>
          {показанные.map((ev, index) => (
            <span
              key={`${ev.event.id}-${index}`}
              className={`pult-ag-ev ${ev.kind}`}
            >
              {ev.event.name} {ev.timeLabel}
            </span>
          ))}
          {скрыто > 0 && (
            <span className="pult-ev-more pult-ag-more" title={moreTitle}>
              +{скрыто}
            </span>
          )}
        </div>
      </div>
      <div className="pult-ag-att">
        <div className="pult-ag-att-top">
          <b className="num">
            {day.attendingCount}
            <small>/{day.rosterTotal}</small>
          </b>
          <span className="pult-mini-bar" aria-hidden="true">
            <i style={{ width: `${day.pct}%` }} />
            <u style={{ width: `${100 - day.pct}%` }} />
          </span>
        </div>
        <div className="pult-ag-lines">
          {day.away.length > 0 && (
            <div className="pult-ag-p away" title={`Не придут: ${имена(day.away)}`}>
              −{day.away.length} {имена(day.away)}
            </div>
          )}
          {day.late.length > 0 && (
            <div className="pult-ag-p late" title={`Опоздают: ${имена(day.late)}`}>
              ~{day.late.length} {имена(day.late)}
            </div>
          )}
          {day.away.length === 0 && day.late.length === 0 && (
            <div className="pult-ag-p none">все на месте</div>
          )}
        </div>
      </div>
      {свой && (
        <div className="pult-ag-flags">
          <OwnButtons
            day={day}
            свой={свой}
            onAwayClick={handlers.onOwnAway}
            onLateClick={handlers.onOwnLate}
          />
        </div>
      )}
    </div>
  )
}

/** «Месяц»: клетка месячной сетки. */
export function PultMonthCell({
  day,
  свой,
  handlers,
}: {
  day: PultDay
  свой?: Char
  handlers: CellHandlers
}) {
  const p = day.prime
  const primeText =
    p.kind === 'окно'
      ? day.localLabel ?? ''
      : p.kind === 'выходной'
        ? 'Выходной'
        : 'Прайм не назначен'
  const primeCls = p.kind === 'выходной' ? ' off' : p.kind === 'нет' ? ' none' : ''
  let sub: ReactNode = null
  if (p.kind === 'окно') {
    sub = day.theme ? (
      <span className="pult-mc-theme">{day.theme}</span>
    ) : (
      <span className="pult-mc-note">без темы</span>
    )
  } else if (day.note) {
    sub = (
      <span className={`pult-mc-note${day.isHoliday || day.isShort ? ' holiday' : ''}`}>
        {day.isHoliday ? '★ ' : ''}
        {day.note}
      </span>
    )
  } else if (p.kind === 'выходной') {
    sub = <span className="pult-mc-note">прайм не назначается</span>
  } else {
    sub = <span className="pult-mc-note">время не выбрано</span>
  }

  return (
    <div className={dayClasses(day, 'pult-mc')} {...cellA11y(day, handlers)}>
      <div className="pult-mc-top">
        <span className="pult-mc-num num">{day.dayNum}</span>
        <span className="pult-mc-icons">
          <DayMarks day={day} />
        </span>
        <OwnButtons
          day={day}
          свой={свой}
          onAwayClick={handlers.onOwnAway}
          onLateClick={handlers.onOwnLate}
        />
      </div>
      {day.events.length > 0 && (() => {
        const показанные = day.events.slice(0, 2)
        const скрыто = day.events.length - показанные.length
        return (
          <div className="pult-mc-events">
            {показанные.map((ev, index) => (
              <div key={`${ev.event.id}-${index}`} className={`pult-mc-ev ${ev.kind}`} title={ev.title}>
                <span className={`pult-ev-dot ${ev.kind}`} aria-hidden="true" />
                <b>{ev.event.name}</b>
                <span className="num">{ev.timeLabel}</span>
              </div>
            ))}
            {скрыто > 0 && (
              <span
                className="pult-ev-more pult-mc-more"
                title={`Ещё ${скрыто} ${plural(скрыто, 'событие', 'события', 'событий')}`}
              >
                +{скрыто}
              </span>
            )}
          </div>
        )
      })()}
      <div className="pult-mc-mid">
        <div className="pult-mc-att">
          <b className="num">
            {day.attendingCount}
            <small>/{day.rosterTotal}</small>
          </b>
          <span className="pult-mini-bar" aria-hidden="true">
            <i style={{ width: `${day.pct}%` }} />
            <u style={{ width: `${100 - day.pct}%` }} />
          </span>
        </div>
        {(day.away.length > 0 || day.late.length > 0) && (
          <div className="pult-mc-people">
            {day.away.length > 0 && (
              <div className="pult-mc-p away" title={`Не придут: ${имена(day.away)}`}>
                <b>−{day.away.length}</b>
                <span>{имена(day.away)}</span>
              </div>
            )}
            {day.late.length > 0 && (
              <div className="pult-mc-p late" title={`Опоздают: ${имена(day.late)}`}>
                <b>~{day.late.length}</b>
                <span>{имена(day.late)}</span>
              </div>
            )}
          </div>
        )}
        <div className="pult-mc-plan">
          <span className={`pult-mc-prime${primeCls}`}>{primeText}</span>
          {sub}
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------- сам «Пульт» */

export function ScheduleView() {
  const db = useDb()
  const пояс = useTokenTimeZone()
  const { master: мастер, ownCharId: свойId } = useAccess()
  const имяСвоего = useOwnCharName()
  const свой = !мастер && свойId ? db.chars.find((c) => c.id === свойId) : undefined
  const [кто, setКто] = useState('')
  const [вкладка, setВкладка] = useState<'день' | 'редактор'>('день')
  const [ивентОткрыт, setИвентОткрыт] = useState(false)
  const календарь = useRef<HTMLDivElement>(null)
  const боковаяПанель = useRef<HTMLDivElement>(null)

  /*
   * Выбор дня открывает карточку, но не выбивает из редактора: там дни
   * выделяют протяжкой, и переключение вкладки на каждом нажатии мешало бы
   * довести выделение до конца.
   */
  const открытьДень = () =>
    setВкладка((текущая) => (текущая === 'редактор' ? текущая : 'день'))

  const {
    сегодня,
    месяц,
    режим,
    обзор,
    выбор,
    клетки,
    кСегодня,
    начать,
    выделитьДо,
    закончитьВыбор,
    выделитьНеделю,
    выделитьВыходные,
    выделитьМесяц,
    выбратьРежим,
    листнуть,
    вернутьсяКСегодня,
    перейтиКДню,
    сброситьВыбор,
  } = useКалендарь(открытьДень)

  /* На узком экране месячная сетка прокручивается вбок: показываем выбранный день. */
  useLayoutEffect(() => {
    const root = календарь.current
    if (!root) return
    const scroller = root.querySelector<HTMLElement>('.pult-m-scroll')
    if (!scroller || scroller.scrollWidth <= scroller.clientWidth + 1) return
    const цель =
      root.querySelector<HTMLElement>('.pult-mc.picked') ||
      root.querySelector<HTMLElement>('.pult-mc.today')
    if (!цель) return
    const рамка = scroller.getBoundingClientRect()
    const день = цель.getBoundingClientRect()
    const левыйКрай = день.left - рамка.left
    if (левыйКрай >= 0 && левыйКрай + день.width <= scroller.clientWidth) return
    scroller.scrollLeft += левыйКрай - (scroller.clientWidth - день.width) / 2
  }, [месяц, кСегодня, режим, обзор])

  /* Кого можно отметить в редакторе: основной состав и десятка, без «Окна». */
  const героиДляРедактора = useMemo(
    () => db.chars.filter((c) => c.affil !== 'window'),
    [db.chars],
  )
  const герой = мастер
    ? героиДляРедактора.some((c) => c.id === кто)
      ? кто
      : (героиДляРедактора[0]?.id ?? '')
    : ''

  /* Отсутствия и явка считаются без «Окна»; состав — только основа. */
  const основныеДляКалендаря = useMemo(
    () => db.chars.filter((c) => c.affil !== 'window'),
    [db.chars],
  )
  const составПати = useMemo(
    () => db.chars.filter((c) => c.affil === 'roster'),
    [db.chars],
  )
  const pickedSet = useMemo(() => new Set(выбор), [выбор])

  const ctx = useMemo<PultContext>(
    () => ({
      schedule: db.schedule,
      основные: основныеДляКалендаря,
      roster: составПати,
      timeZone: пояс,
      today: сегодня,
      picked: pickedSet,
    }),
    [db.schedule, основныеДляКалендаря, составПати, пояс, сегодня, pickedSet],
  )

  const дни = useMemo(
    () => клетки.map((клетка) => buildPultDay(клетка, ctx)),
    [клетки, ctx],
  )
  const дниПоКлючу = useMemo(() => new Map(дни.map((д) => [д.key, д])), [дни])

  /* Выбранный день показываем, даже если выделение ушло за пределы периода. */
  const выбранныйКлюч = выбор.length ? выбор[0] : сегодня
  const выбранныйДень = useMemo(() => {
    const готовый = дниПоКлючу.get(выбранныйКлюч)
    if (готовый) return готовый
    return buildPultDay(cellFromKey(выбранныйКлюч, сегодня), {
      ...ctx,
      picked: new Set([выбранныйКлюч]),
    })
  }, [выбранныйКлюч, дниПоКлючу, ctx, сегодня])

  /* События сервера на 45 дней вперёд — для рейла и подписи «Ближайшее». */
  const ближайшие = useMemo<PultUpcoming[]>(() => {
    const out: PultUpcoming[] = []
    let key = сегодня
    const показанныеИвенты = new Set<string>()
    for (let ahead = 0; ahead < 45; ahead += 1) {
      const date = parseKey(key)
      const events = eventsForDay(db.schedule, key, пояс)
      if (events.length) {
        const модель =
          дниПоКлючу.get(key) ?? buildPultDay(cellFromKey(key, сегодня), ctx)
        for (const event of events) {
          // Диапазон ивента пати не повторяем каждый день в ленте: показываем
          // его один раз — в первый попавшийся день окна.
          if (event.kind === 'party') {
            if (показанныеИвенты.has(event.id)) continue
            показанныеИвенты.add(event.id)
          }
          out.push({
            key,
            date,
            event,
            timeLabel: eventTimeLabel(event, key, пояс),
            daysAhead: ahead,
            conflict: модель.conflicts[0] ?? '',
          })
        }
      }
      key = isoKey(addDays(parseKey(key), 1))
    }
    return out
  }, [сегодня, пояс, ctx, дниПоКлючу, db.schedule])

  const своихКлеток = useMemo(() => клетки.filter((к) => !к.чужой), [клетки])
  const выходныхВПериоде = useMemo(
    () => своихКлеток.filter((к) => db.schedule.offs.includes(к.key)).length,
    [своихКлеток, db.schedule.offs],
  )
  const часовПрайма = useMemo(
    () => primeHoursOn(db.schedule, своихКлеток.map((к) => к.key)),
    [db.schedule, своихКлеток],
  )
  const заголовокПериода =
    режим === 'месяц' ? formatMonth(месяц) : formatDayRange(клетки.map((к) => к.key))
  const заметкаРежима =
    режим === 'месяц'
      ? 'месяц'
      : режим === 'неделя'
        ? 'две недели'
        : 'вчера, сегодня и 5 следующих дней'

  /* Своё отсутствие и опоздание персонаж переключает сам. */
  const переключитьСвоё = (key: string) => {
    if (!свой) return
    if (свой.away?.[key]) clearAway(свой.id, [key])
    else setAway(свой.id, [key])
  }
  const переключитьОпоздание = (key: string) => {
    if (!свой) return
    if (свой.late?.[key]) clearLate(свой.id, [key])
    else setLate(свой.id, [key])
  }

  const обработчики = (day: PultDay): CellHandlers => ({
    onStart: начать,
    onPick: (cell) => {
      начать(cell)
      закончитьВыбор()
    },
    onEnter: выделитьДо,
    onOwnAway: () => переключитьСвоё(day.key),
    onOwnLate: () => переключитьОпоздание(day.key),
  })

  const активнаяВкладка = мастер ? вкладка : 'день'
  const датаСегодня = parseKey(сегодня)

  /*
   * Карточка дня живёт в панели высотой с календарь и при длинном дне
   * прокручивается внутри. При смене дня или вкладки возвращаем её наверх:
   * иначе после 31 декабря следующий день открывался бы «с середины».
   */
  useEffect(() => {
    const body = боковаяПанель.current
    if (body) body.scrollTop = 0
  }, [выбранныйКлюч, активнаяВкладка])

  return (
    <section
      className="view pult-view"
      data-master={мастер ? 'true' : 'false'}
      onMouseUp={закончитьВыбор}
      onMouseLeave={закончитьВыбор}
    >
      <div className="pult-wrap">
        <div className="pult-head">
          <div className="pult-head-actions">
            <span
              className="pult-chip gold"
              title="Время событий, прайма и отсутствий пересчитано из московского в пояс токена. Дни календаря остаются прежними."
            >
              <IconClock size={13} />
              {пояс === PARTY_TIME_ZONE ? 'Москва · UTC+3' : zoneLabel(пояс)}
            </span>
            <span className="pult-chip">
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                aria-hidden="true"
              >
                <rect x="3" y="5" width="18" height="16" rx="3" />
                <path d="M3 10h18M8 3v4M16 3v4" />
              </svg>
              Сегодня · {ДНИ_КОРОТКО[датаСегодня.getDay()]}, {датаСегодня.getDate()}{' '}
              {МЕСЯЦЫ_КОРОТКО[датаСегодня.getMonth()]}
            </span>
          </div>
        </div>

        {!мастер && (
          <div className="pult-role-banner">
            <IconLock size={15} />
            <span>
              <b>Вы вошли как {имяСвоего || 'свой персонаж'}.</b> Прайм, тема и выходные — у
              мастера. Своё отсутствие и опоздание отмечайте кнопками в карточке вечера или прямо
              в календаре.
            </span>
          </div>
        )}

        <div className="pult-layout">
          <PultHero
            day={выбранныйДень}
            selectedCount={выбор.length}
            свой={свой}
            next={ближайшие[0] ?? null}
            upcoming={ближайшие}
            timeZone={пояс}
            onGo={перейтиКДню}
            isMaster={мастер}
            onAddEvent={() => setИвентОткрыт(true)}
            onOwnAway={() => переключитьСвоё(выбранныйКлюч)}
            onOwnLate={() => переключитьОпоздание(выбранныйКлюч)}
          />

          <section className="pult-cal" aria-label="Календарь">
            <div className="pult-cal-head">
              <div className="pult-seg" role="tablist" aria-label="Вид календаря">
                {РЕЖИМЫ.map((р) => (
                  <button
                    key={р.key}
                    type="button"
                    role="tab"
                    aria-selected={режим === р.key}
                    className={режим === р.key ? 'on' : ''}
                    title={р.title}
                    onClick={() => выбратьРежим(р.key)}
                  >
                    {р.label}
                  </button>
                ))}
              </div>
              <div className="pult-period-nav">
                <button
                  className="pult-icon-btn"
                  type="button"
                  title={режим === 'месяц' ? 'Предыдущий месяц' : 'Предыдущие семь дней'}
                  aria-label={режим === 'месяц' ? 'Предыдущий месяц' : 'Предыдущие семь дней'}
                  onClick={() => листнуть(-1)}
                >
                  ‹
                </button>
                <b className="pult-period-title">{заголовокПериода}</b>
                <button
                  className="pult-icon-btn"
                  type="button"
                  title={режим === 'месяц' ? 'Следующий месяц' : 'Следующие семь дней'}
                  aria-label={режим === 'месяц' ? 'Следующий месяц' : 'Следующие семь дней'}
                  onClick={() => листнуть(1)}
                >
                  ›
                </button>
                <button className="pult-btn soft sm" type="button" onClick={вернутьсяКСегодня}>
                  Сегодня
                </button>
              </div>
              <span className="pult-selected-pill">
                {выбор.length === 0
                  ? 'Выделение снято'
                  : выбор.length === 1
                    ? 'Выбран 1 день'
                    : `Выбрано ${выбор.length} ${plural(выбор.length, 'день', 'дня', 'дней')}`}
              </span>
            </div>

            <div className="pult-cal-subhead">
              <span className="pult-period-summary">
                {часовПрайма > 0 ? (
                  <>
                    <b>{String(часовПрайма).replace('.', ',')} ч</b> прайма
                  </>
                ) : (
                  'прайм не назначен'
                )}{' '}
                ·{' '}
                {выходныхВПериоде > 0 ? (
                  <>
                    <b>
                      {выходныхВПериоде}{' '}
                      {plural(выходныхВПериоде, 'выходной', 'выходных', 'выходных')}
                    </b>
                  </>
                ) : (
                  'без выходных'
                )}{' '}
                <span className="pult-dim">· {заметкаРежима}</span>
              </span>
              <div className="pult-tools">
                <span className="pult-tools-label">Выделить</span>
                <button
                  className="pult-pick"
                  type="button"
                  title="Неделя вокруг последнего выделенного дня, иначе вокруг сегодняшнего"
                  onClick={выделитьНеделю}
                >
                  неделю
                </button>
                <button
                  className="pult-pick"
                  type="button"
                  title="Субботы и воскресенья показанного периода"
                  onClick={выделитьВыходные}
                >
                  выходные
                </button>
                <button
                  className="pult-pick"
                  type="button"
                  title="Все дни показанного периода"
                  onClick={выделитьМесяц}
                >
                  месяц
                </button>
                <button
                  className="pult-pick ghost"
                  type="button"
                  title="Снять выделение"
                  onClick={сброситьВыбор}
                >
                  снять
                </button>
              </div>
            </div>

            <div className="pult-view-pane" ref={календарь}>
              {режим === 'месяц' ? (
                <div className="pult-m-scroll">
                  <div className="pult-m-dows" aria-hidden="true">
                    {ДНИ_НЕДЕЛИ_ПН.map((д, i) => (
                      <span key={д} className={i >= 5 ? 'we' : ''}>
                        {д}
                      </span>
                    ))}
                  </div>
                  <div className="pult-m-grid">
                    {дни.map((day) => (
                      <PultMonthCell
                        key={day.key}
                        day={day}
                        свой={свой}
                        handlers={обработчики(day)}
                      />
                    ))}
                  </div>
                </div>
              ) : режим === 'неделя' ? (
                <div className="pult-agenda">
                  {[дни.slice(0, 7), дни.slice(7, 14)].map((chunk, index) => (
                    <div className="pult-agenda-col" key={index}>
                      <div className="pult-agenda-head">
                        <b>{index === 0 ? 'Эта неделя' : 'Следующая неделя'}</b>
                        <span>{formatDayRange(chunk.map((д) => д.key))}</span>
                      </div>
                      <div className="pult-agenda-list">
                        {chunk.map((day) => (
                          <PultWeekRow
                            key={day.key}
                            day={day}
                            свой={свой}
                            handlers={обработчики(day)}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="pult-near-grid">
                  {дни.map((day) => (
                    <PultNearestCard
                      key={day.key}
                      day={day}
                      свой={свой}
                      handlers={обработчики(day)}
                    />
                  ))}
                </div>
              )}
            </div>

            <div className="pult-legend" aria-label="Обозначения календаря">
              <div className="pult-legend-group">
                <b>События:</b>
                {GAME_EVENTS.map((event) => (
                  <span
                    key={event.id}
                    className="pult-legend-item"
                    title={`${eventTitle(event, пояс)} · ${eventSchedule(event, пояс)}`}
                  >
                    <span className={`pult-ev-dot ${event.kind}`} aria-hidden="true" />
                    {event.name}{' '}
                    <span className="pult-legend-dim">
                      {eventTimeLabel(event, undefined, пояс)}
                    </span>
                  </span>
                ))}
                <span
                  className="pult-legend-item"
                  title="Ивент, добавленный мастером в «Событиях рядом»"
                >
                  <span className="pult-ev-dot party" aria-hidden="true" />
                  ивент пати
                </span>
              </div>
              <div className="pult-legend-sep" aria-hidden="true" />
              <div className="pult-legend-group">
                <span className="pult-legend-item">
                  <span className="pult-lsw workday" aria-hidden="true" />
                  рабочий
                </span>
                <span className="pult-legend-item">
                  <span className="pult-lsw weekend" aria-hidden="true" />
                  выходной
                </span>
                <span className="pult-legend-item">
                  <span className="pult-lsw holiday" aria-hidden="true" />
                  праздник / сокращённый
                </span>
                <span className="pult-legend-item">
                  <span className="pult-lsw off" aria-hidden="true" />
                  выходной пати
                </span>
                <span className="pult-legend-item">
                  <span className="pult-lsw away" aria-hidden="true" />
                  кто-то отсутствует
                </span>
                <span className="pult-legend-item">
                  <span className="pult-lsw late" aria-hidden="true" />
                  кто-то опоздает
                </span>
                <span className="pult-legend-item">
                  <span className="pult-lsw today" aria-hidden="true" />
                  сегодня
                </span>
                <span className="pult-legend-item">
                  <span className="pult-lsw picked" aria-hidden="true" />
                  выбрано
                </span>
              </div>
            </div>
          </section>

          {/*
           * Обёртка занимает место в сетке, но сама ничего не весит по высоте:
           * высоту ряда задаёт календарь, а карточка дня растягивается ровно
           * на неё и прокручивается внутри. Поэтому выбор «длинного» дня
           * (праздник, события, конфликт) больше не растягивает страницу.
           */}
          <div className="pult-side-cell">
          <aside className="pult-side" aria-label="Карточка дня и редактор">
            <div className="pult-tabs" role="tablist" aria-label="Блок расписания">
              <button
                type="button"
                role="tab"
                aria-selected={активнаяВкладка === 'день'}
                className={`pult-tab${активнаяВкладка === 'день' ? ' on' : ''}`}
                onClick={() => setВкладка('день')}
              >
                Карточка дня
              </button>
              {мастер ? (
                <button
                  type="button"
                  role="tab"
                  aria-selected={вкладка === 'редактор'}
                  className={`pult-tab${вкладка === 'редактор' ? ' on' : ''}`}
                  onClick={() => setВкладка('редактор')}
                >
                  Редактор
                </button>
              ) : (
                <button
                  type="button"
                  role="tab"
                  className="pult-tab"
                  disabled
                  title="Редактор доступен только мастеру"
                >
                  <IconLock size={11} /> Редактор
                </button>
              )}
            </div>
            <div className="pult-side-body" role="tabpanel" ref={боковаяПанель}>
              {активнаяВкладка === 'день' ? (
                <PultDayCard
                  day={выбранныйДень}
                  selectedCount={выбор.length}
                  isMaster={мастер}
                  свой={свой}
                  onEdit={() => {
                    // Карточка показывает сегодня, даже если выделение снято:
                    // редактор должен открыться с этим днём, а не с пустым выбором.
                    if (!выбор.length) перейтиКДню(выбранныйКлюч)
                    setВкладка('редактор')
                  }}
                  onOwnAway={() => переключитьСвоё(выбранныйКлюч)}
                  onOwnLate={() => переключитьОпоздание(выбранныйКлюч)}
                />
              ) : (
                <PultEditor
                  выбор={выбор}
                  герой={герой}
                  chars={db.chars}
                  пояс={пояс}
                  onСменаГероя={setКто}
                  onСнятьВыделение={сброситьВыбор}
                />
              )}
            </div>
          </aside>
          </div>
        </div>
      </div>
      {мастер && ивентОткрыт && (
        <PartyEventModal
          initialDate={выбранныйКлюч}
          initialTime={formatMinutes(выбранныйДень.localWindow?.from ?? 20 * 60)}
          timeZone={пояс}
          onClose={() => setИвентОткрыт(false)}
        />
      )}
    </section>
  )
}

