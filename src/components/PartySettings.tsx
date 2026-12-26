import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import type { PartyMeta, TokenInfo } from '@/lib/api'
import {
  deleteParty,
  fetchMeta,
  issueCharToken,
  renameParty,
  revokeToken,
  rotateMaster,
} from '@/lib/api'
import {
  browserTimeZone,
  isValidTimeZone,
  PARTY_TIME_ZONE,
} from '@/lib/timezone'
import {
  signIn,
  signOut,
  updateSession,
  useDb,
  useSession,
  setComposition,
  setOwnTimezone,
  type PartySession,
} from '@/lib/store'
import { formatAgo, formatStamp, plural } from '@/lib/util'
import { CLASSES } from '@/lib/classes'
import {
  РОЛИ_СОСТАВА,
  классПоНазванию,
  подписьРолиСостава,
  рольСлота,
  рольСоставаПоРоли,
  roleOfClass,
  type РольСостава,
} from '@/lib/roles'
import type { Db, PartyRole, PartySlot, TokenTimezone } from '@/types'
import { Portal } from './Portal'
import { ПлашкаТега, РедакторТега } from './CharTag'

/* ------------------------------------------------------------------ иконки */

type ИмяИконки =
  | 'gear'
  | 'lock'
  | 'shield'
  | 'tank'
  | 'heal'
  | 'bard'
  | 'buff'
  | 'dd'
  | 'plus'
  | 'close'
  | 'search'
  | 'check'
  | 'trash'
  | 'user'
  | 'clock'
  | 'key'
  | 'copy'
  | 'refresh'
  | 'logout'
  | 'eye'
  | 'edit'

const ПУТИ: Record<ИмяИконки, ReactNode> = {
  gear: (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21h-4v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3v-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.5V3h4v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.5 1h.1v4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2.2" />
      <path d="M8.5 10.5V7.8a3.5 3.5 0 0 1 7 0v2.7" />
      <circle cx="12" cy="15.5" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3 5 6v5c0 4.4 2.9 7.6 7 9 4.1-1.4 7-4.6 7-9V6l-7-3Z" />
      <path d="m9.2 12.1 2 2 3.7-4" />
    </>
  ),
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
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4 4" />
    </>
  ),
  check: <path d="m5 12.5 4.2 4.2L19 7" />,
  trash: (
    <>
      <path d="M4.5 7h15M9.5 7V5h5v2M7 7l.8 12h8.4L17 7M10 10.5v5M14 10.5v5" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="15" r="3.5" />
      <path d="M10.5 12.5 19 4M15.5 7.5 18 10M12.8 10.2l2 2" />
    </>
  ),
  copy: (
    <>
      <rect x="8" y="8" width="11" height="11" rx="2" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </>
  ),
  refresh: (
    <>
      <path d="M19 12a7 7 0 0 1-12.2 4.7M5 12a7 7 0 0 1 12.2-4.7" />
      <path d="M17.5 3.5v4h-4M6.5 20.5v-4h4" />
    </>
  ),
  logout: <path d="M10 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4M14 8l4 4-4 4M18 12H9" />,
  eye: (
    <>
      <path d="M3.5 12S6.5 6 12 6s8.5 6 8.5 6-3 6-8.5 6-8.5-6-8.5-6Z" />
      <circle cx="12" cy="12" r="2.6" />
    </>
  ),
  edit: (
    <>
      <path d="M5 19h3.5L19 8.5 15.5 5 5 15.5V19Z" />
      <path d="m13.5 7 3.5 3.5" />
    </>
  ),
}

function Свг({ name }: { name: ИмяИконки }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ПУТИ[name]}
    </svg>
  )
}

function Иконка({ name, className }: { name: ИмяИконки; className?: string }) {
  return (
    <span className={'ico' + (className ? ' ' + className : '')} aria-hidden="true">
      <Свг name={name} />
    </span>
  )
}

function РольИконка({ role, className }: { role: PartyRole; className?: string }) {
  return (
    <span
      className={'ri' + (className ? ' ' + className : '')}
      data-role={role}
      aria-hidden="true"
    >
      <Свг name={role} />
    </span>
  )
}

/* ------------------------------------------------------------- часовые пояса */

interface ПоясОпция {
  id: string
  label: string
  offset: string
}

const БАЗОВЫЕ_ПОЯСА: ПоясОпция[] = [
  { id: 'Europe/Kaliningrad', label: 'Калининград', offset: 'UTC+2' },
  { id: 'Europe/Moscow', label: 'Москва', offset: 'UTC+3' },
  { id: 'Europe/Samara', label: 'Самара', offset: 'UTC+4' },
  { id: 'Asia/Yekaterinburg', label: 'Екатеринбург', offset: 'UTC+5' },
  { id: 'Asia/Omsk', label: 'Омск', offset: 'UTC+6' },
  { id: 'Asia/Krasnoyarsk', label: 'Красноярск', offset: 'UTC+7' },
  { id: 'Asia/Irkutsk', label: 'Иркутск', offset: 'UTC+8' },
  { id: 'Asia/Yakutsk', label: 'Якутск', offset: 'UTC+9' },
  { id: 'Asia/Vladivostok', label: 'Владивосток', offset: 'UTC+10' },
  { id: 'Asia/Magadan', label: 'Магадан', offset: 'UTC+11' },
  { id: 'Asia/Kamchatka', label: 'Камчатка', offset: 'UTC+12' },
  { id: 'Europe/Berlin', label: 'Берлин', offset: 'UTC+1' },
  { id: 'Asia/Dubai', label: 'Дубай', offset: 'UTC+4' },
  { id: 'Asia/Bangkok', label: 'Бангкок', offset: 'UTC+7' },
  { id: 'Asia/Tokyo', label: 'Токио', offset: 'UTC+9' },
]

function смещениеПояса(id: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: id,
      timeZoneName: 'shortOffset',
    }).formatToParts(new Date())
    const tz = parts.find((p) => p.type === 'timeZoneName')
    return tz ? tz.value.replace('GMT', 'UTC') : ''
  } catch {
    return ''
  }
}

const КЛИЕНТСКИЙ_ПОЯС = browserTimeZone() ?? PARTY_TIME_ZONE

const ПОЯСА: ПоясОпция[] = (() => {
  const список = БАЗОВЫЕ_ПОЯСА.map((o) => ({ ...o }))
  if (!список.some((o) => o.id === КЛИЕНТСКИЙ_ПОЯС)) {
    const город = КЛИЕНТСКИЙ_ПОЯС.split('/').pop()?.replace(/_/g, ' ') ?? КЛИЕНТСКИЙ_ПОЯС
    список.unshift({
      id: КЛИЕНТСКИЙ_ПОЯС,
      label: город,
      offset: смещениеПояса(КЛИЕНТСКИЙ_ПОЯС) || 'UTC',
    })
  }
  return список
})()

function поясПоИд(id: string): ПоясОпция {
  return (
    ПОЯСА.find((o) => o.id === id) ?? {
      id,
      label: id,
      offset: смещениеПояса(id) || 'UTC',
    }
  )
}

function подписьПояса(id: string): string {
  const o = поясПоИд(id)
  return `${o.label} (${o.offset})`
}

function времяВПоясе(id: string): string {
  try {
    return new Intl.DateTimeFormat('ru-RU', {
      timeZone: id,
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date())
  } catch {
    return '—'
  }
}

type ВидТокена = 'master' | 'char'

/* ------------------------------------------------------------------ вкладки */

type Вкладка = 'main' | 'composition' | 'access'

interface Тост {
  text: string
  tone?: 'ok' | 'bad'
}

interface МестноеСобытие {
  id: number
  kind: 'revoke' | 'reissue' | 'login' | 'issue' | 'created'
  text: string
  ts: number
}

type ДействиеДиалога =
  | { kind: 'reissue-master' }
  | { kind: 'delete-party' }
  | { kind: 'logout' }
  | { kind: 'revoke-char'; tokenId: string; charName: string }
  | { kind: 'reissue-char'; charId: string; charName: string }

interface Диалог {
  icon: ИмяИконки
  tone?: 'danger'
  title: string
  text: ReactNode
  confirmLabel: string
  action: ДействиеДиалога
}

function маскаМастера(): string {
  return 'p2p_m_••••••••'
}

function маскаТокена(token: string, вид: ВидТокена): string {
  const хвост = token.slice(-4)
  return вид === 'master' ? `p2p_m_••••${хвост}` : `p2p_c_••••${хвост}`
}

function нормальКласса(s: string): string {
  return s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim()
}

function текстДляКопирования(token: string): Promise<boolean> {
  const черезБуфер = async (): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(token)
      return true
    } catch {
      return false
    }
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = token
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    if (ok) return Promise.resolve(true)
  } catch {
    /* попробуем через буфер */
  }
  return черезБуфер()
}

/* -------------------------------------------------------------- компонент */

/**
 * Настройки пати: три вкладки (Основное, Состав пати, Доступ и токены).
 *
 * Перенесено из мок-апа full.html: у мастера всё меняется сразу, без кнопки
 * «Сохранить». Вид окна зависит от типа токена, которым вошли: мастер-токен
 * правит, токен персонажа видит те же вкладки в режиме только для просмотра
 * (и может менять лишь часовой пояс своего токена). Настоящие права всё равно
 * проверяет сервер: здесь кнопки лишь не предлагают того, что не сработает.
 */
export function PartySettings({ onClose }: { onClose: () => void }) {
  const сессия = useSession()
  const db = useDb()

  if (!сессия) return null
  return <ОкноНастроек сессия={сессия} onClose={onClose} db={db} />
}

function ОкноНастроек({
  сессия,
  onClose,
  db,
}: {
  сессия: PartySession
  onClose: () => void
  db: Db
}) {
  const мастер = сессия.role === 'master'
  const [вкладка, setВкладка] = useState<Вкладка>('main')
  const [мета, setМета] = useState<PartyMeta | null>(null)
  const [ошибкаМеты, setОшибкаМеты] = useState<string | null>(null)
  const [занят, setЗанят] = useState<string | null>(null)
  const [выдан, setВыдан] = useState<{ title: string; token: string; sub: string } | null>(
    null,
  )
  const [формаВыпуска, setФормаВыпуска] = useState(false)
  const [выбранныйПерсонаж, setВыбранныйПерсонаж] = useState('')
  const [пикер, setПикер] = useState<number | null>(null)
  const [поискКласса, setПоискКласса] = useState('')
  const [сохранённая, setСохранённая] = useState('')
  const [диалог, setДиалог] = useState<Диалог | null>(null)
  const [тост, setТост] = useState<Тост | null>(null)
  const [черновик, setЧерновик] = useState(сессия.name)
  const [имяСохранено, setИмяСохранено] = useState(false)
  const [местныеСобытия, setМестныеСобытия] = useState<МестноеСобытие[]>([])
  const номерЗапроса = useRef(0)
  const номерСобытия = useRef(0)
  const таймерТоста = useRef<number | null>(null)
  const контент = useRef<HTMLElement>(null)
  const поискПоля = useRef<HTMLInputElement>(null)

  const canManage = мастер
  const entries = db.composition
  const этосвой = сессия.role === 'char' ? сессия.charId : null
  const своёИмя =
    этосвой ? (db.chars.find((c) => c.id === этосвой)?.name?.trim() ?? '') : ''

  /* Имя персонажа нужно только в режиме токена персонажа. */
  const имяПерсонажа = мастер ? '' : своёИмя || 'персонаж'

  /*
   * Часовой пояс своего токена из базы пати: у мастера — masterTz, у токена
   * персонажа — запись charTz по id персонажа. У каждого токена он свой.
   */
  const мойПояс: TokenTimezone = мастер
    ? db.main.masterTz
    : сессия.charId
      ? (db.main.charTz[сессия.charId] ?? { mode: 'auto', zone: '' })
      : { mode: 'auto', zone: '' }
  const идПояса =
    мойПояс.mode === 'auto' || !isValidTimeZone(мойПояс.zone)
      ? КЛИЕНТСКИЙ_ПОЯС
      : мойПояс.zone

  const показатьТост = useCallback((text: string, tone?: 'ok' | 'bad') => {
    setТост({ text, tone })
    if (таймерТоста.current !== null) window.clearTimeout(таймерТоста.current)
    таймерТоста.current = window.setTimeout(() => setТост(null), 2800)
  }, [])

  const обновитьМета = useCallback(
    async (токен?: string) => {
      const номер = ++номерЗапроса.current
      const res = await fetchMeta(сессия.apiUrl, токен ?? сессия.token)
      if (номер !== номерЗапроса.current) return
      if (res.ok) {
        setМета(res.value)
        setОшибкаМеты(null)
      } else {
        setОшибкаМеты(res.error)
      }
    },
    [сессия.apiUrl, сессия.token],
  )

  const добавитьСобытие = useCallback(
    (kind: МестноеСобытие['kind'], text: string) => {
      номерСобытия.current += 1
      const id = номерСобытия.current
      setМестныеСобытия((prev) => [{ id, kind, text, ts: Date.now() }, ...prev])
    },
    [],
  )

  /* Данные панели и закрытие окна. */
  useEffect(() => {
    обновитьМета()
    return () => {
      номерЗапроса.current++
    }
  }, [обновитьМета])

  useEffect(() => {
    if (вкладка === 'access') обновитьМета()
  }, [вкладка, обновитьМета])

  useEffect(() => {
    const прежний = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = прежний
      if (таймерТоста.current !== null) window.clearTimeout(таймерТоста.current)
    }
  }, [])

  /* Escape: сначала диалог, потом выбор слота, потом форма выпуска. */
  useEffect(() => {
    const наКлавишу = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return
      if (диалог) {
        e.preventDefault()
        setДиалог(null)
        return
      }
      if (пикер !== null) {
        e.preventDefault()
        setПикер(null)
        setПоискКласса('')
        return
      }
      if (формаВыпуска) {
        e.preventDefault()
        setФормаВыпуска(false)
        setВыбранныйПерсонаж('')
        return
      }
      e.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', наКлавишу)
    return () => window.removeEventListener('keydown', наКлавишу)
  }, [диалог, пикер, формаВыпуска, onClose])

  /* Имя пати синхронизируется с сессией, если его сменили снаружи. */
  useEffect(() => {
    setЧерновик(сессия.name)
  }, [сессия.name])

  /* Фокус в поиск профессии при открытии выбора слота. */
  useEffect(() => {
    if (вкладка !== 'composition' || пикер === null || !canManage) return
    const поле = поискПоля.current
    if (поле) поле.focus({ preventScroll: true })
    const узел = контент.current
    if (!узел) return
    const кадр = requestAnimationFrame(() => {
      const блок = узел.querySelector('.va-picker')
      if (!блок) return
      const pr = блок.getBoundingClientRect()
      const cr = узел.getBoundingClientRect()
      const ниже = pr.bottom - (cr.bottom - 8)
      if (ниже > 0) узел.scrollTop += ниже
      else if (pr.top < cr.top + 4) узел.scrollTop -= cr.top + 4 - pr.top
    })
    return () => cancelAnimationFrame(кадр)
  }, [вкладка, пикер, canManage])

  const прокрутитьВверх = () => {
    if (контент.current) контент.current.scrollTop = 0
  }

  /* ------------------------------------------------------------- имя и пояс */

  const сохранитьИмя = async () => {
    if (!canManage) return
    const новое = черновик.replace(/\s+/g, ' ').trim()
    if (!новое) {
      setЧерновик(сессия.name)
      показатьТост('Название пати не может быть пустым', 'bad')
      return
    }
    if (новое.length > 40) {
      setЧерновик(сессия.name)
      показатьТост('Название длиннее 40 символов', 'bad')
      return
    }
    if (новое === сессия.name) {
      setЧерновик(новое)
      return
    }
    setЗанят('name')
    const res = await renameParty(сессия.apiUrl, сессия.token, новое)
    setЗанят(null)
    if (!res.ok) {
      показатьТост(res.error, 'bad')
      return
    }
    updateSession({ name: res.value.name })
    setЧерновик(res.value.name)
    setИмяСохранено(true)
    показатьТост('Название пати сохранено', 'ok')
    обновитьМета()
  }

  const выбратьРежимПояса = (mode: 'auto' | 'manual') => {
    const следующий: TokenTimezone = {
      mode,
      zone: мойПояс.zone || КЛИЕНТСКИЙ_ПОЯС,
    }
    setOwnTimezone(следующий)
    setСохранённая('')
    const ид =
      следующий.mode === 'auto' || !isValidTimeZone(следующий.zone)
        ? КЛИЕНТСКИЙ_ПОЯС
        : следующий.zone
    показатьТост(
      `Часовой пояс ${названиеТокена(мастер, имяПерсонажа)}: ${следующий.mode === 'auto' ? 'автоматически · ' : ''}${подписьПояса(ид)}`,
      'ok',
    )
  }

  const выбратьПояс = (zone: string) => {
    if (!isValidTimeZone(zone)) return
    const следующий: TokenTimezone = { mode: 'manual', zone }
    setOwnTimezone(следующий)
    setСохранённая('')
    показатьТост(
      `Часовой пояс ${названиеТокена(мастер, имяПерсонажа)}: ${подписьПояса(zone)}`,
      'ok',
    )
  }

  /* --------------------------------------------------------------- вкладки */

  const переключитьВкладку = (next: Вкладка) => {
    if (next === вкладка) return
    setВкладка(next)
    setПикер(null)
    setПоискКласса('')
    setФормаВыпуска(false)
    setВыбранныйПерсонаж('')
    setСохранённая('')
    прокрутитьВверх()
  }

  /* ------------------------------------------------------------------ состав */

  const открытьПикер = (i: number) => {
    if (!canManage) return
    const индекс = Math.min(Math.max(0, i), entries.length)
    if (индекс === entries.length && entries.length >= 9) return
    setПикер(индекс)
    setПоискКласса('')
    setСохранённая('')
  }

  const закрытьПикер = () => {
    setПикер(null)
    setПоискКласса('')
  }

  const отметитьСохранение = (n: number) => {
    const текст = `Сохранено · ${n} из 9 слотов`
    setСохранённая(текст)
    показатьТост(`Состав сохранён · ${n} из 9 слотов`, 'ok')
  }

  const применитьСлот = (слот: PartySlot) => {
    if (!canManage || пикер === null) return
    const следующий = entries.slice()
    if (пикер < следующий.length) следующий[пикер] = слот
    else if (следующий.length < 9) следующий.push(слот)
    else return
    setComposition(следующий)
    setПикер(null)
    setПоискКласса('')
    отметитьСохранение(следующий.length)
  }

  const удалитьСлот = (i: number) => {
    if (!canManage) return
    if (entries.length <= 1) {
      показатьТост(
        'Нельзя убрать последний слот: в составе должен остаться хотя бы 1 человек.',
        'bad',
      )
      return
    }
    if (i < 0 || i >= entries.length) return
    const следующий = entries.filter((_, idx) => idx !== i)
    setComposition(следующий)
    setПикер(null)
    setПоискКласса('')
    отметитьСохранение(следующий.length)
  }

  /* ----------------------------------------------------------------- токены */

  const токены: TokenInfo[] = Array.isArray(мета?.tokens) ? мета.tokens : []
  const списокИзвестен = Array.isArray(мета?.tokens)
  const доступныеПерсонажи = useMemo(
    () => db.chars.filter((c) => !токены.some((t) => t.charId === c.id)),
    [db.chars, токены],
  )
  const выбранный =
    доступныеПерсонажи.find((c) => c.id === выбранныйПерсонаж) ?? доступныеПерсонажи[0]

  const выпуститьТокен = async (charId: string, имя: string, перевыпуск: boolean) => {
    if (!canManage) return
    setЗанят(перевыпуск ? `char:${charId}` : 'issue')
    const res = await issueCharToken(сессия.apiUrl, сессия.token, charId)
    setЗанят(null)
    if (!res.ok) {
      показатьТост(res.error, 'bad')
      return
    }
    const имяТокена = res.value.charName?.trim() || имя.trim() || 'персонажа'
    setВыдан({
      title: `Новый токен · ${имяТокена}`,
      token: res.value.token,
      sub: перевыпуск
        ? `Старый токен «${имяТокена}» больше не действует. Токен показывается один раз — передайте его персонажу.`
        : `Токен персонажа «${имяТокена}» выпущен. Он показывается один раз — передайте его персонажу.`,
    })
    if (перевыпуск) добавитьСобытие('reissue', `Токен ${имяТокена} перевыпущен`)
    setФормаВыпуска(false)
    setВыбранныйПерсонаж('')
    setВкладка('access')
    setСохранённая('')
    прокрутитьВверх()
    await обновитьМета()
    показатьТост(
      `Токен «${имяТокена}» ${перевыпуск ? 'перевыпущен' : 'выпущен'} — сохраните новый токен`,
      'ok',
    )
  }

  const отозватьТокен = async (t: TokenInfo) => {
    if (!canManage) return
    setЗанят(`revoke:${t.id}`)
    const res = await revokeToken(сессия.apiUrl, сессия.token, t.id)
    setЗанят(null)
    if (!res.ok) {
      показатьТост(res.error, 'bad')
      return
    }
    const имя = t.charName?.trim() || 'персонажа'
    добавитьСобытие('revoke', `Токен ${имя} отозван`)
    setВыдан(null)
    await обновитьМета()
    показатьТост(`Токен «${имя}» отозван — доступ закрыт`, 'ok')
  }

  const перевыпуститьМастер = async () => {
    if (!мастер) return
    setЗанят('master')
    const res = await rotateMaster(сессия.apiUrl, сессия.token)
    setЗанят(null)
    if (!res.ok) {
      показатьТост(res.error, 'bad')
      return
    }
    signIn({ ...сессия, token: res.value.token })
    await обновитьМета(res.value.token)
    setВыдан({
      title: 'Новый мастер-токен',
      token: res.value.token,
      sub: 'Старый мастер-токен больше не действует, все токены персонажей тоже отозваны. Токен показывается один раз — сохраните его.',
    })
    добавитьСобытие('reissue', 'Мастер-токен перевыпущен')
    setВкладка('access')
    setСохранённая('')
    прокрутитьВверх()
    показатьТост('Мастер-токен перевыпущен — старый больше не действует', 'ok')
  }

  const удалитьПати = async () => {
    if (!мастер) return
    setЗанят('delete')
    const res = await deleteParty(сессия.apiUrl, сессия.token)
    setЗанят(null)
    if (!res.ok) {
      показатьТост(res.error, 'bad')
      return
    }
    signOut()
    location.reload()
  }

  const выйти = () => {
    signOut()
    location.reload()
  }

  const скопировать = async () => {
    if (!выдан) return
    const ok = await текстДляКопирования(выдан.token)
    показатьТост(
      ok ? 'Токен скопирован в буфер обмена' : 'Не удалось скопировать — выделите токен вручную',
      ok ? 'ok' : 'bad',
    )
  }

  const открытьДиалог = (d: Диалог) => setДиалог(d)

  const подтвердитьДиалог = () => {
    const d = диалог
    if (!d) return
    setДиалог(null)
    switch (d.action.kind) {
      case 'reissue-master':
        перевыпуститьМастер()
        break
      case 'delete-party':
        удалитьПати()
        break
      case 'logout':
        выйти()
        break
      case 'revoke-char':
        отозватьТокен({
          id: d.action.tokenId,
          charId: '',
          charName: d.action.charName,
          createdAt: '',
        })
        break
      case 'reissue-char':
        выпуститьТокен(d.action.charId, d.action.charName, true)
        break
    }
  }

  /* ------------------------------------------------------------------ журнал */

  const события = useMemo(() => {
    interface Строка {
      kind: МестноеСобытие['kind']
      text: string
      meta: string
      ts: number
      order: number
    }
    const список: Строка[] = []
    let order = 0
    if (мета?.createdAt) {
      список.push({
        kind: 'created',
        text: 'Мастер-токен создан вместе с пати',
        meta: formatStamp(мета.createdAt, идПояса),
        ts: Date.parse(мета.createdAt) || 0,
        order: order++,
      })
    }
    for (const t of токены) {
      const имя = t.charName?.trim() || 'Персонаж'
      список.push({
        kind: 'issue',
        text: `Токен ${имя} создан`,
        meta: formatStamp(t.createdAt, идПояса),
        ts: Date.parse(t.createdAt) || 0,
        order: order++,
      })
      if (t.lastUsedAt) {
        список.push({
          kind: 'login',
          text: `${имя} — вход в пати по токену персонажа`,
          meta: formatStamp(t.lastUsedAt, идПояса),
          ts: Date.parse(t.lastUsedAt) || 0,
          order: order++,
        })
      }
    }
    if (!мастер && !списокИзвестен && мета) {
      список.push({
        kind: 'login',
        text: `${своёИмя || 'Персонаж'} — вход в пати по токену персонажа`,
        meta: `${formatStamp(new Date().toISOString(), идПояса)} · этот браузер`,
        ts: Date.now(),
        order: order++,
      })
    }
    for (const e of местныеСобытия) {
      список.push({
        kind: e.kind,
        text: e.text,
        meta: `${formatStamp(new Date(e.ts).toISOString(), идПояса)} · мастер-токен`,
        ts: e.ts,
        order: order++,
      })
    }
    return список.sort((a, b) => b.ts - a.ts || b.order - a.order)
  }, [мета, токены, местныеСобытия, идПояса, мастер, списокИзвестен, своёИмя])

  /* ---------------------------------------------------------------- разметка */

  const n = entries.length
  const показанноеИмя = черновик.trim() || сессия.name || 'Пати'
  const имяАктивное = имяСохранено && черновик.trim() === сессия.name
  const активныхТокенов = списокИзвестен
    ? токены.length + 1
    : мастер
      ? 1
      : 2
  const счётчикСобытий = `${события.length} ${plural(события.length, 'событие', 'события', 'событий')}`

  const действияВПодвале = (
    <>
      {canManage ? (
        <button
          className="btn"
          type="button"
          disabled={занят === 'master'}
          onClick={() =>
            открытьДиалог({
              icon: 'refresh',
              title: 'Перевыпустить мастер-токен?',
              text: (
                <>
                  Старый мастер-токен перестанет работать сразу после подтверждения, а все
                  токены персонажей будут отозваны. <b>Новый токен покажется один раз</b> —
                  его нужно сохранить.
                </>
              ),
              confirmLabel: 'Перевыпустить',
              action: { kind: 'reissue-master' },
            })
          }
        >
          <Иконка name="refresh" />
          Перевыпустить мастер-токен
        </button>
      ) : null}
      <button
        className="btn"
        type="button"
        onClick={() =>
          открытьДиалог({
            icon: 'logout',
            title: 'Выйти из пати?',
            text: canManage
              ? 'Токены и настройки останутся в силе. Чтобы снова открыть настройки, понадобится токен.'
              : `Токен персонажа ${имяПерсонажа} останется активным. Для следующего входа снова понадобится ваш токен.`,
            confirmLabel: 'Выйти',
            action: { kind: 'logout' },
          })
        }
      >
        <Иконка name="logout" />
        Выйти
      </button>
      {canManage ? (
        <button
          className="btn danger-ghost"
          type="button"
          disabled={занят === 'delete'}
          onClick={() =>
            открытьДиалог({
              icon: 'trash',
              tone: 'danger',
              title: `Удалить пати «${показанноеИмя}»?`,
              text: (
                <>
                  Все токены — мастер и персонажей — будут отозваны, состав, название и
                  настройки удалятся. <b>Восстановить пати будет нельзя.</b>
                </>
              ),
              confirmLabel: 'Удалить пати',
              action: { kind: 'delete-party' },
            })
          }
        >
          <Иконка name="trash" />
          Удалить пати
        </button>
      ) : null}
    </>
  )

  let статус = ''
  if (canManage) {
    if (вкладка === 'composition') {
      статус =
        сохранённая || `Автосохранение · ${n} из 9 слотов · изменения сохраняются сразу`
    } else if (вкладка === 'main') {
      статус = 'Автосохранение · название и часовой пояс применяются сразу'
    } else {
      статус = 'Автосохранение · действия с токенами применяются сразу'
    }
  } else {
    статус = `Только просмотр · токен персонажа ${имяПерсонажа}`
  }

  return (
    <Portal>
      <div className="ps-root">
        <div className="pc-scrim" aria-hidden="true" onClick={onClose} />
        <div className="pc-modal-wrap full-wrap">
          <section
            className="settings-modal"
            id="ps-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Настройки пати"
          >
            <header className="modal-head">
              <div className="mh-icon" aria-hidden="true">
                <Иконка name="gear" />
              </div>
              <div className="mh-main">
                <span className="eyebrow">Настройки пати</span>
                <div className="mh-title-row">
                  <h1>{показанноеИмя}</h1>
                  <span className={`token-pill ${мастер ? 'master' : 'char'}`}>
                    {мастер ? 'мастер-токен' : 'токен персонажа'}
                  </span>
                </div>
                <p className="mh-sub">
                  {мастер
                    ? `${db.chars.length} ${plural(db.chars.length, 'персонаж', 'персонажа', 'персонажей')} · полные права · изменения сохраняются сразу`
                    : `Персонаж ${имяПерсонажа} · только просмотр · вход по токену персонажа`}
                </p>
              </div>
              <button
                className="mh-close"
                type="button"
                aria-label="Закрыть настройки"
                title="Закрыть"
                onClick={onClose}
              >
                <Иконка name="close" />
              </button>
            </header>

            <div className="settings-body">
              <aside className="settings-nav" aria-label="Разделы настроек">
                <div className="nav-label">Разделы</div>
                <button
                  className={`nav-item${вкладка === 'main' ? ' active' : ''}`}
                  type="button"
                  data-tab="main"
                  aria-current={вкладка === 'main' ? 'page' : undefined}
                  onClick={() => переключитьВкладку('main')}
                >
                  <span className="nav-ico">
                    <Иконка name="user" />
                  </span>
                  <span className="nav-copy">
                    <b>Основное</b>
                    <small>название и пояс</small>
                  </span>
                </button>
                <button
                  className={`nav-item${вкладка === 'composition' ? ' active' : ''}`}
                  type="button"
                  data-tab="composition"
                  aria-current={вкладка === 'composition' ? 'page' : undefined}
                  onClick={() => переключитьВкладку('composition')}
                >
                  <span className="nav-ico">
                    <Иконка name="shield" />
                  </span>
                  <span className="nav-copy">
                    <b>Состав пати</b>
                    <small>роли и профессии</small>
                  </span>
                  <span className={`nav-badge${n === 0 ? ' is-zero' : ''}`}>{n}/9</span>
                </button>
                <button
                  className={`nav-item${вкладка === 'access' ? ' active' : ''}`}
                  type="button"
                  data-tab="access"
                  aria-current={вкладка === 'access' ? 'page' : undefined}
                  onClick={() => переключитьВкладку('access')}
                >
                  <span className="nav-ico">
                    <Иконка name="lock" />
                  </span>
                  <span className="nav-copy">
                    <b>Доступ и токены</b>
                    <small>персонажи и мастер</small>
                  </span>
                  <span className="nav-count">{активныхТокенов}</span>
                </button>
                <div className="nav-spacer" />
                <div className={`master-note${canManage ? '' : ' is-view'}`}>
                  <div className="mn-head">
                    <Иконка name={canManage ? 'shield' : 'lock'} />
                    <b>{canManage ? 'Права мастера' : 'Только просмотр'}</b>
                  </div>
                  {canManage ? (
                    <p>
                      Название, состав и токены меняются сразу после действия — кнопки
                      «Сохранить» нет. Отзыв и перевыпуск действуют мгновенно.
                    </p>
                  ) : (
                    <p>
                      Токен персонажа {имяПерсонажа} видит название, состав и активность. Часовой
                      пояс своего токена можно выбрать самому, остальное меняет мастер-токен.
                    </p>
                  )}
                </div>
                <p className="zone-note">
                  Время токена: {подписьПояса(идПояса)} · {времяВПоясе(идПояса)}
                  {мойПояс.mode === 'auto' ? ' · авто' : ''}
                </p>
              </aside>

              <main className="settings-content" ref={контент}>
                {вкладка === 'main' && (
                  <>
                    <ШапкаРаздела
                      kicker="Настройки пати · Основное"
                      title="Основное"
                      badge={
                        canManage ? (
                          <span className="mode-pill edit">
                            <Иконка name="edit" />
                            Можно менять название
                          </span>
                        ) : (
                          <span className="mode-pill view">
                            <Иконка name="eye" />
                            Только просмотр названия
                          </span>
                        )
                      }
                      desc={
                        canManage
                          ? 'Название пати и часовой пояс своего токена. Название меняет только мастер-токен, а пояс у каждого токена свой — автоматически по клиенту или вручную.'
                          : 'Название пати доступно для просмотра, а часовой пояс можно выбрать для своего токена — автоматически по часовому поясу клиента или вручную.'
                      }
                    />
                    <div className="fp-stack">
                      <section className="fp-card">
                        <div className="fp-card-head">
                          <div className="fp-card-title">
                            <Иконка name="user" />
                            <div>
                              <b>Название пати</b>
                              <small>Видно всем, кто вошёл в пати</small>
                            </div>
                          </div>
                          {canManage ? (
                            <span className="mode-pill edit">
                              <Иконка name="edit" />
                              Можно менять
                            </span>
                          ) : (
                            <span className="mode-pill view">
                              <Иконка name="eye" />
                              Только просмотр
                            </span>
                          )}
                        </div>
                        {canManage ? (
                          <>
                            <label className="fp-label" htmlFor="ps-party-name">
                              Название пати
                            </label>
                            <div className="fp-input-row">
                              <input
                                className="fp-input"
                                id="ps-party-name"
                                type="text"
                                maxLength={40}
                                value={черновик}
                                autoComplete="off"
                                spellCheck={false}
                                aria-label="Название пати"
                                disabled={занят === 'name'}
                                onChange={(e) => {
                                  setЧерновик(e.target.value)
                                  setИмяСохранено(false)
                                }}
                                onBlur={сохранитьИмя}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault()
                                    e.currentTarget.blur()
                                  }
                                }}
                              />
                              <span className={`fp-saved${имяАктивное ? ' on' : ''}`}>
                                {имяАктивное ? 'Сохранено' : 'Автосохранение'}
                              </span>
                            </div>
                            <p className="fp-hint">
                              Новое название сразу появится в шапке и у всех, кто откроет
                              пати. Менять название может только мастер-токен.
                            </p>
                          </>
                        ) : (
                          <>
                            <div className="fp-label">Название пати</div>
                            <div className="fp-readonly">
                              <span>{показанноеИмя}</span>
                              <Иконка name="lock" />
                            </div>
                            <p className="fp-hint">
                              Менять название может только мастер-токен. Вам оно доступно для
                              просмотра.
                            </p>
                          </>
                        )}
                        <div className="fp-meta-row">
                          <span>
                            <b>{мета?.chars ?? db.chars.length}</b>{' '}
                            {plural(
                              мета?.chars ?? db.chars.length,
                              'персонаж',
                              'персонажа',
                              'персонажей',
                            )}
                          </span>
                          <span>
                            Создана{' '}
                            <b>{мета?.createdAt ? formatStamp(мета.createdAt, идПояса) : '—'}</b>
                          </span>
                          <span>
                            Изменена{' '}
                            <b>
                              {мета?.updatedAt ? formatAgo(мета.updatedAt) : '—'}
                              {мета?.updatedAt && мета?.updatedBy
                                ? ` · ${мета.updatedBy}`
                                : ''}
                            </b>
                          </span>
                        </div>
                      </section>

                      <section className="fp-card">
                        <div className="fp-card-head">
                          <div className="fp-card-title">
                            <Иконка name="clock" />
                            <div>
                              <b>Часовой пояс токена</b>
                              <small>
                                {названиеТокена(мастер, имяПерсонажа)} · сейчас{' '}
                                <span className="fp-live">{времяВПоясе(идПояса)}</span> ·{' '}
                                {подписьПояса(идПояса)}
                              </small>
                            </div>
                          </div>
                          <span className="mode-pill edit">
                            <Иконка name="edit" />
                            Свой у каждого токена
                          </span>
                        </div>
                        <div
                          className="tz-options"
                          role="radiogroup"
                          aria-label="Часовой пояс токена"
                        >
                          <label
                            className={`tz-option${мойПояс.mode === 'auto' ? ' on' : ''}`}
                          >
                            <input
                              type="radio"
                              name="ps-tz"
                              value="auto"
                              checked={мойПояс.mode === 'auto'}
                              onChange={() => выбратьРежимПояса('auto')}
                            />
                            <span className="tz-radio" aria-hidden="true" />
                            <span className="tz-copy">
                              <b>Автоматически</b>
                              <small>
                                По часовому поясу клиента:{' '}
                                {КЛИЕНТСКИЙ_ПОЯС} · {поясПоИд(КЛИЕНТСКИЙ_ПОЯС).offset}
                              </small>
                            </span>
                          </label>
                          <label
                            className={`tz-option${мойПояс.mode === 'manual' ? ' on' : ''}`}
                          >
                            <input
                              type="radio"
                              name="ps-tz"
                              value="manual"
                              checked={мойПояс.mode === 'manual'}
                              onChange={() => выбратьРежимПояса('manual')}
                            />
                            <span className="tz-radio" aria-hidden="true" />
                            <span className="tz-copy">
                              <b>Выбрать вручную</b>
                              <small>Город и смещение из списка ниже</small>
                            </span>
                          </label>
                        </div>
                        <div
                          className={`tz-manual${мойПояс.mode === 'manual' ? '' : ' is-off'}`}
                        >
                          <label className="fp-label" htmlFor="ps-tz-select">
                            Часовой пояс
                          </label>
                          <select
                            id="ps-tz-select"
                            className="fh-select"
                            value={идПояса}
                            disabled={мойПояс.mode !== 'manual'}
                            onChange={(e) => выбратьПояс(e.target.value)}
                          >
                            {ПОЯСА.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.label} · {o.offset} ({o.id})
                              </option>
                            ))}
                          </select>
                          <p className="fp-hint">
                            {мойПояс.mode === 'auto'
                              ? `Пояс определяется по клиенту: ${подписьПояса(КЛИЕНТСКИЙ_ПОЯС)}. Чтобы зафиксировать пояс вручную, выберите «Выбрать вручную».`
                              : `Время в пати и журнале активности для этого токена показывается в выбранном поясе. Настройка хранится в базе пати и действует только на ${мастер ? 'мастер-токен.' : `токен персонажа ${имяПерсонажа}.`}`}
                          </p>
                        </div>
                      </section>
                    </div>
                  </>
                )}

                {вкладка === 'composition' && (
                  <>
                    <ШапкаРаздела
                      kicker={`Состав пати · 9 слотов · ${canManage ? 'автосохранение' : 'только просмотр'}`}
                      title="Состав пати"
                      badge={
                        canManage ? (
                          <span className="only-master">
                            <Иконка name="lock" />
                            Только мастер
                          </span>
                        ) : (
                          <span className="only-view">
                            <Иконка name="eye" />
                            Только просмотр
                          </span>
                        )
                      }
                      desc={
                        canManage
                          ? 'Кого пати планирует в поле: от 1 до 9 ролей и/или профессий. Профессия сама определяет роль. Каждое действие сохраняется сразу.'
                          : 'Кого пати планирует в поле: от 1 до 9 ролей и/или профессий. Профессия сама определяет роль. Состав меняет только мастер-токен.'
                      }
                      right={
                        <div
                          className={`count-pill${n >= 1 ? ' is-valid' : ''}`}
                          title="Занято слотов из 9"
                          aria-live="polite"
                        >
                          <b>{n}</b>
                          <span>/ 9</span>
                        </div>
                      }
                    />
                    {canManage ? (
                      <div className="va-toolbar">
                        <div className="va-tip">
                          <Иконка name="user" />
                          <span>
                            <b>Кого берём в пати.</b> Нажмите на слот, чтобы выбрать роль или
                            профессию
                            <span className="va-tip-long"> · профессия сама даёт роль</span>.
                          </span>
                        </div>
                        <div className="va-toolbar-right">
                          <span className={`va-auto${сохранённая ? ' on' : ''}`}>
                            <Иконка name="check" />
                            {сохранённая ? 'Сохранено' : 'Сохраняется сразу'}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="va-toolbar">
                        <div className="va-tip va-tip-view">
                          <Иконка name="lock" />
                          <span>
                            <b>Только просмотр.</b> Менять состав может мастер-токен.
                          </span>
                        </div>
                      </div>
                    )}

                    <div
                      className="slots-grid"
                      role="group"
                      aria-label="Слоты состава, максимум 9"
                    >
                      {Array.from({ length: 9 }, (_, i) => {
                        if (i < entries.length) {
                          const слот = entries[i]
                          const подпись =
                            слот.cls || подписьРолиСостава(слот.role) || 'Слот'
                          const названиеРоли = подписьРолиСостава(слот.role)
                          const тег = слот.cls ? (
                            <span className="slot-role-tag">{названиеРоли}</span>
                          ) : (
                            <span className="slot-kind">роль</span>
                          )
                          if (!canManage) {
                            return (
                              <div
                                key={i}
                                className={`slot filled readonly${слот.cls ? '' : ' role-only'}`}
                                data-role={слот.role}
                                data-slot={i}
                              >
                                <РольИконка role={слот.role} />
                                <span className="slot-main">
                                  <span className="slot-title">{подпись}</span>
                                  {тег}
                                </span>
                                <span className="slot-num">
                                  {String(i + 1).padStart(2, '0')}
                                </span>
                              </div>
                            )
                          }
                          const активен = пикер === i
                          return (
                            <div
                              key={i}
                              className={`slot filled${активен ? ' active' : ''}${слот.cls ? '' : ' role-only'}`}
                              data-role={слот.role}
                              data-slot={i}
                              role="button"
                              tabIndex={0}
                              aria-label={`Слот ${i + 1}: ${подпись}${слот.cls ? `, ${названиеРоли}` : ''}. Нажмите, чтобы изменить`}
                              onClick={() => открытьПикер(i)}
                              onKeyDown={(e) => {
                                if (e.target !== e.currentTarget) return
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault()
                                  открытьПикер(i)
                                }
                              }}
                            >
                              <РольИконка role={слот.role} />
                              <span className="slot-main">
                                <span className="slot-title">{подпись}</span>
                                {тег}
                              </span>
                              <span className="slot-num">
                                {String(i + 1).padStart(2, '0')}
                              </span>
                              <button
                                type="button"
                                className="slot-remove"
                                title={`Убрать слот ${i + 1}`}
                                aria-label={`Убрать слот ${i + 1}`}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  удалитьСлот(i)
                                }}
                              >
                                <Иконка name="close" />
                              </button>
                            </div>
                          )
                        }
                        if (!canManage) {
                          return (
                            <div key={i} className="slot empty readonly">
                              <span className="slot-lock">
                                <Иконка name="lock" />
                              </span>
                              <span>Свободно</span>
                              <span className="slot-num">
                                {String(i + 1).padStart(2, '0')}
                              </span>
                            </div>
                          )
                        }
                        const активен =
                          пикер === i && i === entries.length
                        return (
                          <button
                            key={i}
                            type="button"
                            className={`slot empty${активен ? ' active' : ''}`}
                            data-empty="1"
                            data-index={i}
                            aria-label={`Слот ${i + 1}: добавить роль или профессию`}
                            onClick={() => открытьПикер(i)}
                          >
                            <span className="slot-plus">
                              <Иконка name="plus" />
                            </span>
                            <span>Добавить</span>
                            <span className="slot-num">
                              {String(i + 1).padStart(2, '0')}
                            </span>
                          </button>
                        )
                      })}
                    </div>

                    {canManage && пикер !== null && <ПикерСлота
                      номер={пикер + 1}
                      новый={пикер >= entries.length}
                      редактируемый={пикер < entries.length ? entries[пикер] : null}
                      поиск={поискКласса}
                      наПоиск={setПоискКласса}
                      полеПоиска={поискПоля}
                      onЗакрыть={закрытьПикер}
                      onРоль={(r: РольСостава) => применитьСлот({ role: r.id })}
                      onКласс={(имя) => {
                        const канон = классПоНазванию(имя)
                        if (!канон) return
                        const role = рольСоставаПоРоли(roleOfClass(канон))
                        if (role) применитьСлот({ role, cls: канон })
                      }}
                    />}

                    <div className="va-summary">
                      <span className="va-sum-label">Состав</span>
                      <div className="va-sum-chips">
                        {entries.length === 0 ? (
                          <div className="va-sum-empty">
                            Пока пусто — добавьте хотя бы один слот, чтобы состав появился.
                          </div>
                        ) : (
                          группироватьСлоты(entries).map((g) => (
                            <span
                              key={g.key}
                              className="sum-chip"
                              data-role={g.role}
                            >
                              <РольИконка role={g.role} />
                              <b>{g.cls || подписьРолиСостава(g.role)}</b>
                              {g.cls ? (
                                <span className="sc-role">{подписьРолиСостава(g.role)}</span>
                              ) : null}
                              {g.count > 1 ? (
                                <span className="sc-count">×{g.count}</span>
                              ) : null}
                            </span>
                          ))
                        )}
                      </div>
                    </div>
                  </>
                )}

                {вкладка === 'access' && (
                  <>
                    <ШапкаРаздела
                      kicker="Доступ и токены · выпуск, отзыв и активность"
                      title="Доступ и токены"
                      badge={
                        canManage ? (
                          <span className="mode-pill edit">
                            <Иконка name="edit" />
                            Управление токенами
                          </span>
                        ) : (
                          <span className="mode-pill view">
                            <Иконка name="eye" />
                            Только просмотр
                          </span>
                        )
                      }
                      desc={
                        canManage
                          ? 'Выпуск, отзыв и перевыпуск токенов персонажей. Журнал и активность — сразу.'
                          : 'Список токенов, даты создания и журнал активности. Менять токены может только мастер.'
                      }
                      right={
                        <div className="stat-pill" title="Активных токенов">
                          <b>{активныхТокенов}</b>
                          <span>активных</span>
                        </div>
                      }
                    />
                    <div className="fp-stack">
                      {canManage && выдан ? (
                        <div className="token-reveal" role="status">
                          <div className="tr-main">
                            <span className="tr-kicker">
                              <Иконка name="key" />
                              {выдан.title}
                            </span>
                            <code>{выдан.token}</code>
                            <p>{выдан.sub}</p>
                          </div>
                          <div className="tr-actions">
                            <button
                              className="btn primary sm"
                              type="button"
                              onClick={скопировать}
                            >
                              <Иконка name="copy" />
                              Скопировать
                            </button>
                            <button
                              className="btn ghost sm"
                              type="button"
                              onClick={() => setВыдан(null)}
                            >
                              Скрыть
                            </button>
                          </div>
                        </div>
                      ) : null}

                      <section className="fp-card">
                        <div className="fp-card-head">
                          <div className="fp-card-title">
                            <Иконка name="key" />
                            <div>
                              <b>Токены доступа</b>
                              <small>
                                Мастер-токен и токены персонажей · создание и статус
                              </small>
                            </div>
                          </div>
                          {canManage ? (
                            <button
                              className="btn primary sm"
                              type="button"
                              disabled={
                                доступныеПерсонажи.length === 0 || занят === 'issue'
                              }
                              title={
                                доступныеПерсонажи.length > 0
                                  ? undefined
                                  : db.chars.length === 0
                                    ? 'В пати пока нет персонажей'
                                    : 'У всех персонажей уже есть активные токены'
                              }
                              onClick={() => {
                                setФормаВыпуска(true)
                                setВыбранныйПерсонаж(
                                  доступныеПерсонажи[0]?.id ?? '',
                                )
                                setСохранённая('')
                              }}
                            >
                              <Иконка name="plus" />
                              Выпустить токен персонажа
                            </button>
                          ) : (
                            <span className="mode-pill view">
                              <Иконка name="eye" />
                              Только просмотр
                            </span>
                          )}
                        </div>

                        {canManage && формаВыпуска ? (
                          <div className="issue-form">
                            <div className="issue-copy">
                              <b>Новый токен персонажа</b>
                              <span>
                                Доступ к своей карточке и рейдам, остальное — только просмотр.
                              </span>
                            </div>
                            <div className="issue-controls">
                              <select
                                id="ps-issue-char"
                                className="fh-select sm"
                                aria-label="Персонаж для нового токена"
                                value={выбранный?.id ?? ''}
                                onChange={(e) => setВыбранныйПерсонаж(e.target.value)}
                              >
                                {доступныеПерсонажи.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name || 'Без имени'}
                                  </option>
                                ))}
                              </select>
                              <button
                                className="btn primary sm"
                                type="button"
                                disabled={!выбранный || занят === 'issue'}
                                onClick={() => {
                                  if (!выбранный) return
                                  выпуститьТокен(
                                    выбранный.id,
                                    выбранный.name || 'Без имени',
                                    false,
                                  )
                                }}
                              >
                                <Иконка name="plus" />
                                Выпустить
                              </button>
                              <button
                                className="btn ghost sm"
                                type="button"
                                onClick={() => {
                                  setФормаВыпуска(false)
                                  setВыбранныйПерсонаж('')
                                }}
                              >
                                Отмена
                              </button>
                            </div>
                          </div>
                        ) : null}

                        {!canManage ? (
                          <div className="readonly-banner">
                            <Иконка name="lock" />
                            <span>
                              <b>Только просмотр.</b> Выпускать, отзывать и перевыпускать
                              токены может мастер-токен. Ниже — создание токенов и
                              активность.
                            </span>
                          </div>
                        ) : null}

                        {ошибкаМеты ? (
                          <p className="hint ps-error">{ошибкаМеты}</p>
                        ) : null}

                        <div className="tk-list">
                          <div className="tk-card is-master" data-token-row="master">
                            <span className="tk-ico" aria-hidden="true">
                              <Иконка name="shield" />
                            </span>
                            <div className="tk-main">
                              <div className="tk-title-row">
                                <b>Мастер-токен</b>
                                <span className="tk-tag">
                                  {мастер ? 'этот браузер' : 'токен пати'}
                                </span>
                                <span className="tk-status active">Активен</span>
                              </div>
                              <div className="tk-id">
                                {мастер ? маскаТокена(сессия.token, 'master') : маскаМастера()}
                              </div>
                              <div className="tk-meta">
                                <span>
                                  Создан:{' '}
                                  <b>
                                    {мета?.createdAt
                                      ? formatStamp(мета.createdAt, идПояса)
                                      : '—'}
                                  </b>
                                </span>
                                <span>
                                  Активность:{' '}
                                  <b>{мастер ? 'сейчас · этот браузер' : '—'}</b>
                                </span>
                                <span>
                                  Права: <b>полные</b>
                                </span>
                              </div>
                            </div>
                            {canManage ? (
                              <div className="tk-actions">
                                <button
                                  className="btn sm"
                                  type="button"
                                  disabled={занят === 'master'}
                                  onClick={() =>
                                    открытьДиалог({
                                      icon: 'refresh',
                                      title: 'Перевыпустить мастер-токен?',
                                      text: (
                                        <>
                                          Старый мастер-токен перестанет работать сразу после
                                          подтверждения, а все токены персонажей будут
                                          отозваны. <b>Новый токен покажется один раз</b> — его
                                          нужно сохранить.
                                        </>
                                      ),
                                      confirmLabel: 'Перевыпустить',
                                      action: { kind: 'reissue-master' },
                                    })
                                  }
                                >
                                  <Иконка name="refresh" />
                                  Перевыпустить
                                </button>
                              </div>
                            ) : null}
                          </div>

                          {токены.map((t) => {
                            const имя = t.charName?.trim() || 'Персонаж'
                            const буква = имя.charAt(0).toUpperCase() || '?'
                            return (
                              <div className="tk-card" key={t.id} data-token-row={t.id}>
                                <span className="tk-ico char" aria-hidden="true">
                                  {буква}
                                </span>
                                <div className="tk-main">
                                  <div className="tk-title-row">
                                    <b>{имя}</b>
                                    <ПлашкаТега tag={db.charTags[t.charId]} className="tk-char-tag" />
                                    <span className="tk-tag">токен персонажа</span>
                                    <span className="tk-status active">Активен</span>
                                  </div>
                                  <div className="tk-id">
                                    {`p2p_c_••••${t.id.slice(-4)}`}
                                  </div>
                                  <div className="tk-meta">
                                    <span title={`Токен выпущен ${formatAgo(t.createdAt)}`}>
                                      Создан:{' '}
                                      <b>{formatStamp(t.createdAt, идПояса)}</b>
                                    </span>
                                    <span
                                      title={
                                        t.lastUsedAt
                                          ? `Последняя активность ${formatAgo(t.lastUsedAt)}`
                                          : 'Этим токеном ещё ни разу не пользовались'
                                      }
                                    >
                                      Активность:{' '}
                                      <b>
                                        {t.lastUsedAt
                                          ? formatStamp(t.lastUsedAt, идПояса)
                                          : 'ещё не использовался'}
                                      </b>
                                    </span>
                                  </div>
                                </div>
                                {canManage ? (
                                  <div className="tk-actions">
                                    <button
                                      className="btn sm"
                                      type="button"
                                      disabled={занят !== null}
                                      onClick={() =>
                                        открытьДиалог({
                                          icon: 'refresh',
                                          title: `Перевыпустить токен ${имя}?`,
                                          text: (
                                            <>
                                              Старый токен {имя} перестанет работать.{' '}
                                              <b>Новый токен покажется один раз</b> — передайте
                                              его персонажу.
                                            </>
                                          ),
                                          confirmLabel: 'Перевыпустить',
                                          action: {
                                            kind: 'reissue-char',
                                            charId: t.charId,
                                            charName: имя,
                                          },
                                        })
                                      }
                                    >
                                      <Иконка name="refresh" />
                                      Перевыпустить
                                    </button>
                                    <button
                                      className="btn sm danger-ghost"
                                      type="button"
                                      disabled={занят !== null}
                                      onClick={() =>
                                        открытьДиалог({
                                          icon: 'trash',
                                          tone: 'danger',
                                          title: `Отозвать токен ${имя}?`,
                                          text: `Персонаж ${имя} сразу потеряет доступ к пати по этому токену. Выпустить новый токен можно будет в любой момент.`,
                                          confirmLabel: 'Отозвать токен',
                                          action: {
                                            kind: 'revoke-char',
                                            tokenId: t.id,
                                            charName: имя,
                                          },
                                        })
                                      }
                                    >
                                      <Иконка name="trash" />
                                      Отозвать
                                    </button>
                                  </div>
                                ) : null}
                                {canManage ? (
                                  <РедакторТега
                                    charId={t.charId}
                                    name={имя}
                                    tag={db.charTags[t.charId]}
                                    onToast={показатьТост}
                                  />
                                ) : null}
                              </div>
                            )
                          })}

                          {!мастер && !списокИзвестен ? (
                            <div className="tk-card" data-token-row="own">
                              <span className="tk-ico char" aria-hidden="true">
                                {(своёИмя || 'П').charAt(0).toUpperCase()}
                              </span>
                              <div className="tk-main">
                                <div className="tk-title-row">
                                  <b>{своёИмя || 'Ваш персонаж'}</b>
                                  <ПлашкаТега
                                    tag={этосвой ? db.charTags[этосвой] : undefined}
                                    className="tk-char-tag"
                                  />
                                  <span className="tk-tag">этот браузер</span>
                                  <span className="tk-status active">Активен</span>
                                </div>
                                <div className="tk-id">
                                  {маскаТокена(сессия.token, 'char')}
                                </div>
                                <div className="tk-meta">
                                  <span>
                                    Создан: <b>—</b>
                                  </span>
                                  <span>
                                    Активность: <b>сейчас · этот браузер</b>
                                  </span>
                                  <span>
                                    Права: <b>свой персонаж и рейды</b>
                                  </span>
                                </div>
                              </div>
                            </div>
                          ) : null}
                        </div>

                      </section>

                      <section className="fp-card">
                        <div className="fp-card-head">
                          <div className="fp-card-title">
                            <Иконка name="clock" />
                            <div>
                              <b>Активность и создание</b>
                              <small>Журнал токенов пати · {счётчикСобытий}</small>
                            </div>
                          </div>
                          <span className="mode-pill view">
                            <Иконка name="eye" />
                            Видно обоим токенам
                          </span>
                        </div>
                        <ol className="act-log">
                          {события.length === 0 ? (
                            <li className="act-item">
                              <div className="act-copy">
                                <b>Пока пусто</b>
                                <span>События появятся после выпуска токенов.</span>
                              </div>
                            </li>
                          ) : (
                            события.map((a, i) => (
                              <li className="act-item" data-kind={a.kind} key={`${a.kind}:${a.ts}:${i}`}>
                                <span className="act-ico" aria-hidden="true">
                                  <Иконка name={иконкаСобытия(a.kind)} />
                                </span>
                                <div className="act-copy">
                                  <b>{a.text}</b>
                                  <span>{a.meta}</span>
                                </div>
                              </li>
                            ))
                          )}
                        </ol>
                      </section>
                    </div>
                  </>
                )}
              </main>
            </div>

            <footer className="modal-foot">
              <div className={`foot-status ${canManage ? 'is-ok' : 'is-view'}`}>
                <span className="status-dot" aria-hidden="true" />
                <span id="ps-status-text">{статус}</span>
              </div>
              <div className="foot-actions">{действияВПодвале}</div>
            </footer>
          </section>
        </div>

        <div className="fh-dialog-layer" hidden={!диалог}>
          {диалог ? (
            <div
              className="fh-dialog"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="ps-dialog-title"
            >
              <div className="fh-dialog-head">
                <span
                  className={`fh-dialog-ico${диалог.tone === 'danger' ? ' danger' : ''}`}
                  aria-hidden="true"
                >
                  <Иконка name={диалог.icon} />
                </span>
                <div>
                  <h3 id="ps-dialog-title">{диалог.title}</h3>
                  <p>{диалог.text}</p>
                </div>
              </div>
              <div className="fh-dialog-actions">
                <button
                  className="btn ghost"
                  type="button"
                  data-dialog="cancel"
                  onClick={() => setДиалог(null)}
                >
                  Отмена
                </button>
                <button
                  className={`btn ${диалог.tone === 'danger' ? 'danger' : 'primary'}`}
                  type="button"
                  data-dialog="ok"
                  autoFocus
                  onClick={подтвердитьДиалог}
                >
                  {диалог.confirmLabel}
                </button>
              </div>
            </div>
          ) : null}
        </div>

        {тост ? (
          <div
            className={`pc-toast show${тост.tone ? ' ' + тост.tone : ''}`}
            role="status"
            aria-live="polite"
          >
            {тост.text}
          </div>
        ) : null}
      </div>
    </Portal>
  )
}

/* ---------------------------------------------------------------- помощники */

function названиеТокена(мастер: boolean, имя: string): string {
  return мастер ? 'мастер-токена' : `токена персонажа ${имя}`
}

function иконкаСобытия(kind: МестноеСобытие['kind']): ИмяИконки {
  if (kind === 'login') return 'user'
  if (kind === 'revoke') return 'trash'
  if (kind === 'reissue') return 'refresh'
  if (kind === 'issue') return 'key'
  return 'shield'
}

function ШапкаРаздела({
  kicker,
  title,
  badge,
  desc,
  right,
}: {
  kicker: string
  title: string
  badge?: ReactNode
  desc: string
  right?: ReactNode
}) {
  return (
    <div className="content-head">
      <div className="ch-copy">
        <div className="variant-kicker">
          <span>{kicker}</span>
        </div>
        <div className="ch-title-row">
          <h2>{title}</h2>
          {badge}
        </div>
        <p className="ch-desc">{desc}</p>
      </div>
      {right}
    </div>
  )
}

interface ГруппаСлотов {
  key: string
  role: PartyRole
  cls: string | null
  count: number
}

function группироватьСлоты(entries: PartySlot[]): ГруппаСлотов[] {
  const карта = new Map<string, ГруппаСлотов>()
  for (const e of entries) {
    const ключ = e.cls ? `cls:${e.cls}` : `role:${e.role}`
    const роль = e.cls ? (рольСоставаПоРоли(рольСлота(e)) ?? e.role) : e.role
    const была = карта.get(ключ)
    if (была) была.count += 1
    else карта.set(ключ, { key: ключ, role: роль, cls: e.cls ?? null, count: 1 })
  }
  return [...карта.values()]
}

function ПикерСлота({
  номер,
  новый,
  редактируемый,
  поиск,
  наПоиск,
  полеПоиска,
  onЗакрыть,
  onРоль,
  onКласс,
}: {
  номер: number
  новый: boolean
  редактируемый: PartySlot | null
  поиск: string
  наПоиск: (value: string) => void
  полеПоиска: RefObject<HTMLInputElement>
  onЗакрыть: () => void
  onРоль: (r: РольСостава) => void
  onКласс: (имя: string) => void
}) {
  const q = нормальКласса(поиск)
  const список = CLASSES.filter((c) => !q || нормальКласса(c).includes(q))
  const подзаголовок = новый || !редактируемый
    ? 'новый слот'
    : `сейчас: ${редактируемый.cls || подписьРолиСостава(редактируемый.role)}${
        редактируемый.cls ? ` · ${подписьРолиСостава(редактируемый.role)}` : ''
      }`

  return (
    <div className="va-picker" role="group" aria-label={`Выбор для слота ${номер}`}>
      <div className="picker-head">
        <div className="picker-head-copy">
          <b>Слот {номер}</b>
          <span>· {подзаголовок}</span>
        </div>
        <button
          type="button"
          className="picker-close"
          data-close-picker
          aria-label="Закрыть выбор"
          onClick={onЗакрыть}
        >
          <Иконка name="close" />
        </button>
      </div>
      <div className="picker-cols">
        <div>
          <div className="picker-label">
            <span>Роль</span>
            <small>без профессии</small>
          </div>
          <div className="picker-roles">
            {РОЛИ_СОСТАВА.map((r) => {
              const включена =
                !!редактируемый && !редактируемый.cls && редактируемый.role === r.id
              return (
                <button
                  key={r.id}
                  type="button"
                  className={`role-pick${включена ? ' on' : ''}`}
                  data-role={r.id}
                  onClick={() => onРоль(r)}
                >
                  <РольИконка role={r.id} />
                  <span>{r.label}</span>
                  <Иконка name="check" className="pick-check" />
                </button>
              )
            })}
          </div>
        </div>
        <div>
          <div className="picker-label">
            <span>Профессия</span>
            <small>роль подставится сама</small>
          </div>
          <div className="picker-search">
            <Иконка name="search" />
            <input
              ref={полеПоиска}
              type="text"
              value={поиск}
              onChange={(e) => наПоиск(e.target.value)}
              placeholder="Найти профессию из 32…"
              autoComplete="off"
              spellCheck={false}
              aria-label="Поиск профессии"
            />
          </div>
          <div className="class-grid">
            {список.length === 0 ? (
              <div className="class-empty">
                Профессия не найдена. Проверьте написание или выберите роль слева.
              </div>
            ) : (
              список.map((c) => {
                const role = рольСоставаПоРоли(roleOfClass(c))
                if (!role) return null
                const включена = редактируемый?.cls === c
                return (
                  <button
                    key={c}
                    type="button"
                    className={`class-pick${включена ? ' on' : ''}`}
                    data-role={role}
                    title={`${c} · ${подписьРолиСостава(role)}`}
                    onClick={() => onКласс(c)}
                  >
                    <span className="role-dot" />
                    <span className="cp-name">{c}</span>
                    <span className="cp-role">{подписьРолиСостава(role)}</span>
                  </button>
                )
              })
            )}
          </div>
        </div>
      </div>
    </div>
  )
}


