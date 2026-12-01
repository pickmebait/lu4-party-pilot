import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import type { RaidAccount } from '@/types'
import { useAccess, useOwnCharName } from '@/lib/access'
import {
  DEFAULT_NICK_COLOR,
  RAID_NICK_COLORS,
  lastRaidKill,
  raidCanMark,
  raidClock,
  raidDateTime,
  raidInputInstant,
  raidInputValue,
  raidKillChronicle,
  raidMarkerLayout,
  raidMatches,
  raidStatus,
  raidWindowDay,
  raidWindowLabel,
  safeNickColor,
  useRaids,
  type RaidBoss,
  type RaidDropGroup,
  type RaidPalkaFilter,
  type RaidStatus,
} from '@/lib/raids'
import { markRaidKill, removeLastRaidKill, setRaidAccount, useDb } from '@/lib/store'
import { browserTimeZone, zoneLabel } from '@/lib/timezone'
import { plural } from '@/lib/util'
import { Kpi } from './summary/bits'
import { ReadOnlyNote } from './ReadOnlyNote'

/*
 * Рейды Lu4: Gamma.
 *
 * Справочник статический: его собирает скрипт и кладёт в public/raids.json.
 * Отметки убийств и аккаунты — общие данные пати, поэтому живут в базе.
 *
 * Компоновка «Пульт»: слева ростер, в центре карта и карточка выбранного
 * босса, справа очередь респауна. Сверху — цифры и фильтры, как в «Штабе»:
 * сначала видно, сколько боссов и что происходит, потом уже список.
 */

const STATS: { key: string; label: string }[] = [
  { key: 'hp', label: 'HP' },
  { key: 'mp', label: 'MP' },
  { key: 'pAtk', label: 'Физ. атк.' },
  { key: 'mAtk', label: 'Маг. атк.' },
  { key: 'pDef', label: 'Физ. защ.' },
  { key: 'mDef', label: 'Маг. защ.' },
  { key: 'accuracy', label: 'Точн.' },
  { key: 'evasion', label: 'Уклон.' },
  { key: 'exp', label: 'Exp' },
  { key: 'sp', label: 'SP' },
]

const MAP_URL = `${import.meta.env.BASE_URL}raids/map.jpg`

/*
 * Масштаб карты. По умолчанию открываем 300%: на таком увеличении подписи
 * посёлков и развилки читаются, а не превращаются в мелкую сетку. Дальше
 * колесо мыши ведёт плавно от 100% до 500%.
 */
const MAP_ZOOM_MIN = 1
const MAP_ZOOM_MAX = 5
const MAP_ZOOM_DEFAULT = 3
const MAP_ZOOM_STEP = 0.5

/** Прицел для быстрой отметки убийства в ростре. */
function CrosshairIcon() {
  return (
    <svg className="raids-kill-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <circle cx="8" cy="8" r="4.3" fill="none" stroke="currentColor" strokeWidth="1.35" />
      <circle cx="8" cy="8" r="1.1" fill="currentColor" />
      <path
        d="M8 1.2v3.1M8 11.7v3.1M1.2 8h3.1M11.7 8h3.1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
    </svg>
  )
}

/** «12 345», «—». Характеристики приходят числами, но старые данные могут быть пустыми. */
function statLabel(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value)
    ? value.toLocaleString('ru-RU')
    : '—'
}

/** Уровень из поля: только цифры, 0–80. Пустое поле — фильтра нет. */
function levelOf(value: string): number | null {
  const digits = value.replace(/\D/g, '').slice(0, 3)
  if (!digits) return null
  return Math.min(80, Math.max(0, Number(digits)))
}

/** Локальная картинка справочника: внешние адреса не подставляем. */
function raidAsset(path?: string | null): string | null {
  if (!path) return null
  // В справочнике только локальные пути. Если туда попал внешний адрес,
  // лучше показать букву, чем снова тянуть картинку с вики.
  if (/^(?:[a-z]+:)?\/\//i.test(path) || path.startsWith('data:')) return null
  return `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`
}

/** Картинка с буквой-заглушкой: часть иконок может не отдаться. */
function RaidImage({
  src,
  name,
  className = '',
}: {
  src?: string | null
  name: string
  className?: string
}) {
  const [failed, setFailed] = useState(false)
  const url = raidAsset(src)

  useEffect(() => {
    setFailed(false)
  }, [src])

  if (!url || failed) {
    return (
      <span className={`raids-img-fallback ${className}`} aria-hidden="true">
        {(name.trim().charAt(0) || '?').toUpperCase()}
      </span>
    )
  }

  return (
    <img
      className={className}
      src={url}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  )
}

function useEscape(onClose: () => void) {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])
}

/* --------------------------------------------------------------- модалки */

function KillModal({ boss, onClose }: { boss: RaidBoss; onClose: () => void }) {
  const [value, setValue] = useState(() => raidInputValue(Date.now()))
  const [error, setError] = useState('')
  useEscape(onClose)

  const save = () => {
    const ts = raidInputInstant(value)
    if (ts === null) {
      setError('Укажите дату и время.')
      return
    }
    if (ts > Date.now() + 60_000) {
      setError('Будущее время не подходит: отметьте прошедшее убийство.')
      return
    }
    markRaidKill(boss.id, ts)
    onClose()
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal small"
        role="dialog"
        aria-modal="true"
        aria-label="Отметка убийства"
        onClick={(event) => event.stopPropagation()}
      >
        <h3>Отметка убийства</h3>
        <p className="hint">
          <b>{boss.name}</b> · окно следующего респауна считается от указанного времени.
          Дата может быть в прошлом — тогда отметка сразу покажет, когда босс появится снова.
        </p>
        <label className="raids-field">
          <span>Дата и время</span>
          <input
            type="datetime-local"
            className="input"
            value={value}
            max={raidInputValue(Date.now())}
            onChange={(event) => {
              setValue(event.target.value)
              setError('')
            }}
          />
        </label>
        {error && <p className="raids-error">{error}</p>}
        <div className="form-actions">
          <button className="btn" onClick={onClose}>
            Отмена
          </button>
          <button className="btn primary" onClick={save} disabled={!value}>
            Отметить
          </button>
        </div>
      </div>
    </div>
  )
}

function AccountModal({
  boss,
  account,
  onClose,
}: {
  boss: RaidBoss
  account: RaidAccount | null
  onClose: () => void
}) {
  const [login, setLogin] = useState(account?.login ?? '')
  const [password, setPassword] = useState(account?.password ?? '')
  const [nick, setNick] = useState(account?.nick ?? '')
  const [color, setColor] = useState(account?.color ?? DEFAULT_NICK_COLOR)
  useEscape(onClose)

  const clean = () => {
    setRaidAccount(boss.id, {
      login,
      password,
      nick,
      color: safeNickColor(color),
    })
    onClose()
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal small"
        role="dialog"
        aria-modal="true"
        aria-label="Аккаунт босса"
        onClick={(event) => event.stopPropagation()}
      >
        <h3>Аккаунт — {boss.name}</h3>
        <p className="hint">
          Эти данные видны всей пати. Пароль в карточке скрыт, пока его не покажут кнопкой.
        </p>

        <div className="form">
          <label>
            Аккаунт
            <input
              className="input"
              value={login}
              onChange={(event) => setLogin(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder="login"
            />
          </label>
          <label>
            Пароль
            <input
              className="input"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              spellCheck={false}
              placeholder="password"
            />
          </label>
          <label>
            Ник
            <input
              className="input"
              value={nick}
              onChange={(event) => setNick(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder="ник персонажа"
            />
          </label>

          <div className="raids-colors-field">
            <span>Цвет метки</span>
            <div className="raids-colors">
              {RAID_NICK_COLORS.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  className={`raids-swatch${color === swatch ? ' on' : ''}`}
                  style={{ '--sw': swatch } as CSSProperties}
                  onClick={() => setColor(swatch)}
                  aria-label={`Цвет ${swatch}`}
                  aria-pressed={color === swatch}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="form-actions">
          {account && (
            <button
              className="btn danger"
              onClick={() => {
                setRaidAccount(boss.id, null)
                onClose()
              }}
            >
              Очистить
            </button>
          )}
          <button className="btn" onClick={onClose}>
            Отмена
          </button>
          <button className="btn primary" onClick={clean}>
            Сохранить
          </button>
        </div>
      </div>
    </div>
  )
}

/* --------------------------------------------------------------- блоки */

function Skills({ boss }: { boss: RaidBoss }) {
  const skills = boss.skills ?? []
  if (!skills.length) return <p className="raids-note">Умения не указаны.</p>

  return (
    <div className="raids-skills">
      {skills.map((skill, index) => (
        <details key={`${skill.name}-${index}`} className="raids-skill">
          <summary>
            <RaidImage src={skill.icon} name={skill.name} className="raids-skill-icon" />
            <b>{skill.name}</b>
            {skill.level && <span>{skill.level}</span>}
          </summary>
          <p>{skill.description || 'Описание не указано.'}</p>
          {skill.url && (
            <a href={skill.url} target="_blank" rel="noreferrer">
              страница умения ↗
            </a>
          )}
        </details>
      ))}
    </div>
  )
}

function Drops({ groups }: { groups?: RaidDropGroup[] }) {
  if (!groups?.length) return <p className="raids-note">Дроп не указан.</p>

  return (
    <div className="raids-drops">
      {groups.map((group, groupIndex) => (
        <div key={groupIndex} className="raids-drop-group">
          {group.chance !== null && (
            <div className="raids-drop-group-head">
              группа {groupIndex + 1}
              <span>{group.chance}%</span>
            </div>
          )}
          {group.items.map((item, itemIndex) => (
            <a
              key={`${item.name}-${itemIndex}`}
              className="raids-drop-row"
              href={item.url ?? undefined}
              target="_blank"
              rel="noreferrer"
              title={`${item.name}\nШанс: ${item.chance}${item.count ? `\nКоличество: ${item.count}` : ''}`}
            >
              <RaidImage src={item.icon} name={item.name} className="raids-drop-icon" />
              <span className="raids-drop-name">{item.name}</span>
              <small>{item.chance}</small>
              {item.grade && <i className={`tag grade g-${item.grade}`}>{item.grade}</i>}
            </a>
          ))}
        </div>
      ))}
    </div>
  )
}

/* --------------------------------------------------------------- раздел */

export function RaidsView() {
  const { data, loading, error } = useRaids()
  const db = useDb()
  const { canEditParty } = useAccess()
  const имяСвоего = useOwnCharName()

  const [from, setFrom] = useState<number | null>(null)
  const [to, setTo] = useState<number | null>(null)
  const [band, setBand] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [onlyTracked, setOnlyTracked] = useState(false)
  const [palka, setPalka] = useState<RaidPalkaFilter>('all')

  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [mapOpen, setMapOpen] = useState(true)
  const [queueOpen, setQueueOpen] = useState(true)
  const [zoom, setZoom] = useState(MAP_ZOOM_DEFAULT)
  const [mapDragging, setMapDragging] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [revealed, setRevealed] = useState(false)
  const [killBoss, setKillBoss] = useState<RaidBoss | null>(null)
  const [accountBoss, setAccountBoss] = useState<RaidBoss | null>(null)

  const cardRef = useRef<HTMLElement | null>(null)
  const mapRef = useRef<HTMLDivElement | null>(null)
  const mapCanvasRef = useRef<HTMLDivElement | null>(null)
  const mapZoomRef = useRef(MAP_ZOOM_DEFAULT)
  const mapCenteredRef = useRef(false)
  const mapDragRef = useRef<{
    pointerId: number
    x: number
    y: number
    left: number
    top: number
  } | null>(null)

  /*
   * Масштаб меняем сразу в DOM, а состояние — для подписи и кнопок.
   *
   * Иначе колесо и кнопки ждали бы перерисовку React, и точка под курсором
   * успевала бы уехать. Ширина холста в процентах, поэтому прокрутка
   * остаётся обычной: перетаскивание — это scrollLeft/scrollTop.
   */
  const applyMapZoom = useCallback((next: number, anchorX?: number, anchorY?: number) => {
    const clamped = Math.min(MAP_ZOOM_MAX, Math.max(MAP_ZOOM_MIN, next))
    const el = mapRef.current
    const canvas = mapCanvasRef.current
    const old = mapZoomRef.current
    if (Math.abs(clamped - old) < 0.001) return
    if (!el || !canvas) {
      mapZoomRef.current = clamped
      setZoom(clamped)
      return
    }

    const cx = anchorX ?? el.clientWidth / 2
    const cy = anchorY ?? el.clientHeight / 2
    const fx = (el.scrollLeft + cx) / Math.max(1, el.scrollWidth)
    const fy = (el.scrollTop + cy) / Math.max(1, el.scrollHeight)

    mapZoomRef.current = clamped
    canvas.style.width = `${clamped * 100}%`
    canvas.style.height = `${clamped * 100}%`

    el.scrollLeft = fx * el.scrollWidth - cx
    el.scrollTop = fy * el.scrollHeight - cy
    setZoom(clamped)
  }, [])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  /* Колесо над картой: без шагов, с сохранением точки под курсором. */
  useEffect(() => {
    const el = mapRef.current
    if (!mapOpen || !el) return

    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      let delta = event.deltaY
      if (event.deltaMode === 1) delta *= 16
      else if (event.deltaMode === 2) delta *= el.clientHeight
      delta = Math.max(-240, Math.min(240, delta))
      const rect = el.getBoundingClientRect()
      applyMapZoom(
        mapZoomRef.current * Math.exp(-delta * 0.0016),
        event.clientX - rect.left,
        event.clientY - rect.top,
      )
    }

    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
    /*
     * data в зависимостях: пока справочник грузится, карты в DOM ещё нет,
     * и без перезапуска эффекта слушатель колеса некуда было бы повесить.
     */
  }, [mapOpen, applyMapZoom, data])

  /* Закрыли карту — при следующем открытии снова ищем сгусток маркеров. */
  useEffect(() => {
    if (!mapOpen) mapCenteredRef.current = false
  }, [mapOpen])

  const bosses = data?.bosses ?? []
  const kills = db.raids.kills
  const accounts = db.raids.accounts

  const selected = bosses.find((boss) => boss.id === selectedId) ?? bosses[0] ?? null

  useEffect(() => {
    setRevealed(false)
  }, [selected?.id])

  const derived = useMemo(() => {
    const statuses = new Map<number, RaidStatus>()
    for (const boss of bosses) {
      statuses.set(boss.id, raidStatus(boss, lastRaidKill(kills[String(boss.id)]), now))
    }

    const tracked = bosses.filter(
      (boss) => boss.respawn?.type === 'interval' && statuses.get(boss.id)?.kill != null,
    )

    const queue = tracked
      .flatMap((boss) => {
        const status = statuses.get(boss.id)
        if (!status?.window) return []
        return [{ boss, status, start: status.window.start }]
      })
      .sort((a, b) => a.start - b.start)

    return {
      statuses,
      tracked,
      queue,
      open: tracked.filter((boss) => statuses.get(boss.id)?.kind === 'open'),
      waiting: queue.filter((row) => row.status.kind === 'waiting'),
    }
  }, [bosses, kills, now])

  const visible = useMemo(
    () =>
      bosses.filter((boss) =>
        raidMatches(
          boss,
          { from, to, band, query, onlyTracked, palka },
          derived.statuses.get(boss.id)?.kill != null,
          Boolean(accounts[String(boss.id)]),
        ),
      ),
    [bosses, from, to, band, query, onlyTracked, palka, accounts, derived.statuses],
  )

  const groups = useMemo(() => {
    const out: { key: string; label: string; bosses: RaidBoss[] }[] = []
    for (const boss of visible) {
      const key = boss.band?.key ?? 'unknown'
      const last = out[out.length - 1]
      if (!last || last.key !== key) {
        out.push({ key, label: boss.band?.label ?? 'Без уровня', bosses: [boss] })
      } else {
        last.bosses.push(boss)
      }
    }
    return out
  }, [visible])

  const bandCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const boss of bosses) {
      const key = boss.band?.key ?? 'unknown'
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return counts
  }, [bosses])

  const markers = useMemo(
    () => raidMarkerLayout(visible.filter((boss) => boss.map?.point)),
    [visible],
  )

  /*
   * При открытии показываем не геометрический центр карты — там часто пусто, —
   * а середину сгустка маркеров. Медиана устойчивее среднего: пара дальних
   * точек не уводит вид к краю.
   */
  useEffect(() => {
    if (!mapOpen || mapCenteredRef.current || !markers.length) return
    const el = mapRef.current
    if (!el) return
    const frame = window.requestAnimationFrame(() => {
      const xs = markers.map((marker) => marker.x).sort((a, b) => a - b)
      const ys = markers.map((marker) => marker.y).sort((a, b) => a - b)
      const mx = xs[Math.floor(xs.length / 2)]
      const my = ys[Math.floor(ys.length / 2)]
      el.scrollLeft = (el.scrollWidth * mx) / 100 - el.clientWidth / 2
      el.scrollTop = (el.scrollHeight * my) / 100 - el.clientHeight / 2
      mapCenteredRef.current = true
    })
    return () => window.cancelAnimationFrame(frame)
  }, [mapOpen, markers])

  const chronicle = useMemo(() => raidKillChronicle(bosses, kills), [bosses, kills])

  const mapCount = bosses.filter((boss) => boss.map?.point).length
  const intervalCount = bosses.filter((boss) => boss.respawn?.type === 'interval').length
  const nearest = derived.waiting[0] ?? null

  const resetFilters = () => {
    setFrom(null)
    setTo(null)
    setBand(null)
    setQuery('')
    setOnlyTracked(false)
    setPalka('all')
  }

  const choose = (id: number) => {
    setSelectedId(id)
    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 960px)').matches) {
      requestAnimationFrame(() => {
        cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })
    }
  }

  /*
   * Перетаскивание карты левой кнопкой. На маркере не начинаем: у него своё
   * нажатие — выбрать босса. Тянуть за пределы карты некуда: scrollLeft
   * сам ограничивается размером холста.
   */
  const startMapDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return
    if ((event.target as HTMLElement).closest('.raids-marker')) return
    const el = mapRef.current
    if (!el) return
    mapDragRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: el.scrollLeft,
      top: el.scrollTop,
    }
    el.setPointerCapture(event.pointerId)
    setMapDragging(true)
    event.preventDefault()
  }

  const moveMapDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = mapDragRef.current
    const el = mapRef.current
    if (!drag || !el || drag.pointerId !== event.pointerId) return
    el.scrollLeft = drag.left - (event.clientX - drag.x)
    el.scrollTop = drag.top - (event.clientY - drag.y)
  }

  const endMapDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = mapDragRef.current
    const el = mapRef.current
    if (!drag || !el || drag.pointerId !== event.pointerId) return
    mapDragRef.current = null
    if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId)
    setMapDragging(false)
  }

  const bossKills = selected ? (kills[String(selected.id)] ?? []) : []
  const selectedStatus = selected ? derived.statuses.get(selected.id) : undefined
  const account = selected ? (accounts[String(selected.id)] ?? null) : null

  return (
    <section className="view raids-view">
      <div className="view-head raids-head">
        <h2>
          Рейды <span className="muted">Lu4: Gamma</span>
        </h2>
      </div>

      {!canEditParty && <ReadOnlyNote имя={имяСвоего} />}

      {loading && (
        <div className="empty">
          <p>Загружаем справочник рейдов…</p>
        </div>
      )}

      {!loading && error && (
        <div className="empty">
          <p>{error}</p>
          <p className="hint">
            Справочник лежит в <code>public/raids.json</code>. Проверьте файл и обновите страницу.
          </p>
        </div>
      )}

      {!loading && !error && data && (
        <>
          <div className="dash-kpis raids-kpis">
            <Kpi
              label="Всего РБ"
              value={bosses.length}
              sub={`${mapCount} ${plural(mapCount, 'точка', 'точки', 'точек')} на карте`}
            />
            <Kpi
              label="В фильтре"
              value={visible.length}
              sub={query ? `поиск: «${query}»` : `из ${bosses.length}`}
            />
            <Kpi
              label="Отмечено"
              value={derived.tracked.length}
              sub={`${Math.max(0, intervalCount - derived.tracked.length)} без отметки`}
            />
            <Kpi
              label="Окно открыто"
              value={derived.open.length}
              sub={derived.open.length ? 'можно идти' : 'тихо'}
            />
            <Kpi
              label="Ближайший"
              value={nearest ? raidClock(nearest.start) : '—'}
              sub={
                nearest
                  ? nearest.boss.name
                  : derived.tracked.length
                    ? 'будущих окон нет'
                    : 'нет отметок'
              }
            />
            <Kpi
              label="Убито РБ"
              value={chronicle.length}
              sub={chronicle[0]?.boss.name ?? 'хроника пуста'}
            />
          </div>

          <div className="raids-filters">
            <div className="raids-filter-row">
              <input
                className="input raids-search"
                type="search"
                placeholder="Поиск по дропу или боссу…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                autoComplete="off"
              />

              <div className="raids-range">
                <span>уровень</span>
                <input
                  className="input raids-level-input"
                  inputMode="numeric"
                  aria-label="Уровень от"
                  placeholder="от"
                  value={from ?? ''}
                  onChange={(event) => {
                    setFrom(levelOf(event.target.value))
                    setBand(null)
                  }}
                />
                <span>—</span>
                <input
                  className="input raids-level-input"
                  inputMode="numeric"
                  aria-label="Уровень до"
                  placeholder="до"
                  value={to ?? ''}
                  onChange={(event) => {
                    setTo(levelOf(event.target.value))
                    setBand(null)
                  }}
                />
              </div>

              <div className="raids-chips">
                {(data.bands ?? []).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className={`chip raids-chip${band === item.key ? ' on' : ''}`}
                    onClick={() => {
                      setBand(band === item.key ? null : item.key)
                      setFrom(null)
                      setTo(null)
                    }}
                    title={`${item.label}: ${bandCounts.get(item.key) ?? 0} боссов`}
                  >
                    {item.label}
                    <span>{bandCounts.get(item.key) ?? 0}</span>
                  </button>
                ))}
              </div>

              <label className="raids-check">
                <input
                  type="checkbox"
                  checked={onlyTracked}
                  onChange={(event) => setOnlyTracked(event.target.checked)}
                />
                только с отметкой
              </label>

              <label className="raids-check">
                <input
                  type="checkbox"
                  checked={palka === 'with'}
                  onChange={(event) => setPalka(event.target.checked ? 'with' : 'all')}
                />
                с палилкой
              </label>

              <label className="raids-check">
                <input
                  type="checkbox"
                  checked={palka === 'without'}
                  onChange={(event) => setPalka(event.target.checked ? 'without' : 'all')}
                />
                без палилки
              </label>

              <span className="raids-filter-count">
                {visible.length} / {bosses.length}
              </span>
              <button type="button" className="link-btn" onClick={resetFilters}>
                сбросить
              </button>
            </div>
          </div>

          <div className="raids-main">
            <aside className="raids-panel raids-roster">
              <div className="raids-panel-head">
                <b>Ростер боссов</b>
                <span className="raids-accent">{visible.length}</span>
              </div>
              <div className="raids-roster-list">
                {groups.map((group) => (
                  <div key={group.key}>
                    <div className="raids-band-row">
                      {group.label}
                      <span>{group.bosses.length}</span>
                    </div>
                    {group.bosses.map((boss) => {
                      const status = derived.statuses.get(boss.id)
                      const isSelected = selected?.id === boss.id
                      const palkaAccount = accounts[String(boss.id)] ?? null
                      return (
                        <div
                          key={boss.id}
                          className={`raids-row${isSelected ? ' selected' : ''}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => choose(boss.id)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              choose(boss.id)
                            }
                          }}
                        >
                          <span className="raids-thumb">
                            <RaidImage
                              src={boss.image ?? boss.icon}
                              name={boss.name}
                              className="raids-thumb-img"
                            />
                          </span>
                          <span className="raids-row-main">
                            <span className="raids-row-top">
                              <i className="raids-lv">Lv. {boss.level ?? '—'}</i>
                              {boss.type && <i className="raids-type">{boss.type}</i>}
                              <i
                                className={`raids-palka${palkaAccount ? ' on' : ''}`}
                                title={
                                  palkaAccount
                                    ? `Палилка: ${palkaAccount.nick || palkaAccount.login || 'указана'}`
                                    : 'Палилка не указана'
                                }
                              >
                                {palkaAccount ? 'палилка' : 'без палилки'}
                              </i>
                            </span>
                            <span className="raids-row-name">{boss.name}</span>
                            <span className="raids-row-sub">
                              <i className={`raids-dot ${status?.kind ?? 'unknown'}`} />
                              {status?.label ?? 'без отметки'} · {boss.respawn?.text || '—'}
                            </span>
                          </span>
                          <span className="raids-quick">
                            <span className="raids-quick-time">
                              {status?.window
                                ? `${raidClock(status.window.start)}–${raidClock(status.window.end)}`
                                : (status?.short ?? '—')}
                            </span>
                            <button
                              type="button"
                              className="raids-quick-kill"
                              title={
                                canEditParty
                                  ? 'Отметить убийство сейчас'
                                  : 'Отметки вносит мастер пати'
                              }
                              aria-label={`Отметить убийство: ${boss.name}`}
                              disabled={!canEditParty || !raidCanMark(boss)}
                              onClick={(event) => {
                                event.stopPropagation()
                                markRaidKill(boss.id)
                              }}
                            >
                              <CrosshairIcon />
                            </button>
                          </span>
                        </div>
                      )
                    })}
                  </div>
                ))}
                {!visible.length && (
                  <div className="raids-roster-empty">
                    Ничего не нашлось.
                    <br />
                    Измените уровень или поиск.
                  </div>
                )}
              </div>
              <div className="raids-foot">
                <span>
                  обновлено{' '}
                  {data.generatedAt && Number.isFinite(Date.parse(data.generatedAt))
                    ? new Date(data.generatedAt).toLocaleDateString('ru-RU')
                    : '—'}
                </span>
                <span
                  className="raids-zone"
                  title="Время респаунов и отметок показано в вашем часовом поясе."
                >
                  {zoneLabel(browserTimeZone())}
                </span>
              </div>
            </aside>

            <div className="raids-center">
            <section className="raids-panel raids-map-panel">
              <div className="raids-panel-head">
                <b>
                  Карта спавнов <span className="raids-accent">{markers.length}</span>
                </b>
                <div className="raids-map-tools">
                  {mapOpen && (
                    <>
                      <button
                        type="button"
                        className="raids-tool"
                        title="Отдалить"
                        aria-label="Отдалить карту"
                        disabled={zoom <= MAP_ZOOM_MIN}
                        onClick={() => applyMapZoom(mapZoomRef.current - MAP_ZOOM_STEP)}
                      >
                        −
                      </button>
                      <span className="raids-zoom">{Math.round(zoom * 100)}%</span>
                      <button
                        type="button"
                        className="raids-tool"
                        title="Приблизить"
                        aria-label="Приблизить карту"
                        disabled={zoom >= MAP_ZOOM_MAX}
                        onClick={() => applyMapZoom(mapZoomRef.current + MAP_ZOOM_STEP)}
                      >
                        +
                      </button>
                      <button
                        type="button"
                        className="raids-tool"
                        title="Показать карту целиком"
                        disabled={zoom <= MAP_ZOOM_MIN}
                        onClick={() => applyMapZoom(MAP_ZOOM_MIN)}
                      >
                        1:1
                      </button>
                      <span className="raids-tool-sep" />
                    </>
                  )}
                  <button
                    type="button"
                    className="raids-tool raids-collapse"
                    aria-expanded={mapOpen}
                    onClick={() => setMapOpen((value) => !value)}
                  >
                    {mapOpen ? 'Свернуть' : 'Развернуть'}
                  </button>
                </div>
              </div>

              {mapOpen && (
                <>
                  <div className="raids-map-body">
                    <div
                      className={`raids-map-scroll${mapDragging ? ' dragging' : ''}`}
                      ref={mapRef}
                      onPointerDown={startMapDrag}
                      onPointerMove={moveMapDrag}
                      onPointerUp={endMapDrag}
                      onPointerCancel={endMapDrag}
                      onLostPointerCapture={endMapDrag}
                    >
                      <div
                        className="raids-map-canvas"
                        ref={mapCanvasRef}
                        style={{
                          width: `${zoom * 100}%`,
                          height: `${zoom * 100}%`,
                        } as CSSProperties}
                      >
                        <img
                          className="raids-map-img"
                          src={MAP_URL}
                          alt="Карта Lu4: Gamma"
                          decoding="async"
                          draggable={false}
                        />
                        <div className="raids-map-markers">
                          {markers.map(({ boss, x, y }) => {
                            const status = derived.statuses.get(boss.id)
                            const isSelected = selected?.id === boss.id
                            return (
                              <button
                                key={boss.id}
                                type="button"
                                className={`raids-marker ${status?.kind ?? 'unknown'}${isSelected ? ' selected' : ''}`}
                                style={
                                  {
                                    left: `${x}%`,
                                    top: `${y}%`,
                                    '--pulse-delay': `${-((boss.id % 17) * 0.13)}s`,
                                  } as CSSProperties
                                }
                                onClick={() => choose(boss.id)}
                                aria-label={`${boss.name} — ${status?.label ?? 'без отметки'}`}
                              >
                                <span className="raids-marker-tip">
                                  <b>{boss.name}</b>
                                  <small>
                                    Lv. {boss.level ?? '—'}
                                    {boss.type ? ` · ${boss.type}` : ''}
                                  </small>
                                  <small>{status?.label ?? 'без отметки'}</small>
                                  {status?.window && (
                                    <small>{raidWindowLabel(status.window)}</small>
                                  )}
                                </span>
                                {isSelected && status?.window && (
                                  <span className="raids-map-tag">
                                    {raidWindowLabel(status.window)}
                                  </span>
                                )}
                              </button>
                            )
                          })}
                        </div>
                        {!markers.length && (
                          <div className="raids-map-empty">
                            Под фильтр не попал ни один босс с точкой на карте.
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="raids-map-legend">
                    <span className="waiting">
                      <i /> ждём
                    </span>
                    <span className="open">
                      <i /> окно
                    </span>
                    <span className="overdue">
                      <i /> просрочено
                    </span>
                    <span className="fixed">
                      <i /> фикс
                    </span>
                    <span className="untracked">
                      <i /> без отметки
                    </span>
                    <span className="raids-legend-note">
                      колесо — масштаб · перетаскивание — сдвиг
                    </span>
                  </div>
                </>
              )}
            </section>

            <section className="raids-panel raids-card" ref={cardRef}>
              {!selected ? (
                <div className="raids-card-empty">
                  <b>Босс не выбран</b>
                  Выберите строку в ростре или точку на карте.
                </div>
              ) : (
                <>
                  <div className="raids-card-head">
                    <div className="raids-card-art">
                      <RaidImage
                        src={selected.image ?? selected.icon}
                        name={selected.name}
                        className="raids-card-art-img"
                      />
                    </div>
                    <div className="raids-card-info">
                      <div className="raids-kicker">
                        <span className="raids-level">Lv. {selected.level ?? '—'}</span>
                        {selected.type && <span className="chip">{selected.type}</span>}
                        {selected.band?.label && (
                          <span className="chip subtle">{selected.band.label}</span>
                        )}
                      </div>
                      <h2>{selected.name}</h2>
                      <div className="raids-sub">{selected.section}</div>
                      {selected.description && (
                        <p className="raids-desc">{selected.description}</p>
                      )}
                      <div className="raids-actions">
                        <button
                          className="btn primary"
                          disabled={!canEditParty || !raidCanMark(selected)}
                          title={
                            canEditParty
                              ? 'Отметить убийство текущим временем'
                              : 'Отметки вносит мастер пати'
                          }
                          onClick={() => markRaidKill(selected.id)}
                        >
                          Отметить убийство
                        </button>
                        <button
                          className="btn"
                          disabled={!canEditParty || !raidCanMark(selected)}
                          onClick={() => setKillBoss(selected)}
                        >
                          Время в прошлом
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="raids-card-body">
                    <div className="raids-card-col">
                      <div className="raids-label">
                        Респаун <span>{selected.respawn?.text || 'неизвестен'}</span>
                      </div>
                      <div className="raids-respawn">
                        <span className={`raids-status ${selectedStatus?.kind ?? 'unknown'}`}>
                          {selectedStatus?.label ?? 'без отметки'}
                        </span>
                        {selectedStatus?.window ? (
                          <span className="raids-window">
                            окно <b>{raidWindowLabel(selectedStatus.window)}</b>{' '}
                            {raidWindowDay(selectedStatus.window)}
                          </span>
                        ) : (
                          <span className="raids-window">
                            {selected.respawn?.type === 'interval'
                              ? 'отметьте убийство, чтобы увидеть окно'
                              : 'время не рассчитывается'}
                          </span>
                        )}
                      </div>

                      {bossKills.length > 0 && (
                        <div className="raids-kill-log">
                          <span>последние:</span>
                          {[...bossKills]
                            .slice(-3)
                            .reverse()
                            .map((ts) => (
                              <b key={ts}>{raidDateTime(Date.parse(ts))}</b>
                            ))}
                          {canEditParty && (
                            <button
                              type="button"
                              className="link-btn"
                              onClick={() => {
                                if (window.confirm('Снять последнюю отметку убийства?')) {
                                  removeLastRaidKill(selected.id)
                                }
                              }}
                            >
                              снять
                            </button>
                          )}
                        </div>
                      )}

                      <div className="raids-label raids-label-gap">
                        Характеристики
                      </div>
                      <div className="raids-stats">
                        {STATS.map((stat) => (
                          <span key={stat.key} className="raids-stat">
                            <small>{stat.label}</small>
                            <b>{statLabel(selected.stats?.[stat.key])}</b>
                          </span>
                        ))}
                      </div>

                      <div className="raids-label raids-label-gap">
                        Умения <span>{(selected.skills ?? []).length}</span>
                      </div>
                      <Skills boss={selected} />
                    </div>

                    <div className="raids-card-col">
                      <div className="raids-label">
                        Аккаунт
                        {account && <span>{account.nick || account.login}</span>}
                      </div>
                      {account ? (
                        <div className="raids-account">
                          <div className="raids-account-row">
                            <span>акк</span>
                            <b>{account.login || '—'}</b>
                          </div>
                          <div className="raids-account-row">
                            <span>пароль</span>
                            <b className="raids-pass">
                              {account.password
                                ? revealed
                                  ? account.password
                                  : '••••••••'
                                : '—'}
                            </b>
                            {account.password && (
                              <button
                                type="button"
                                className="link-btn"
                                onClick={() => setRevealed((value) => !value)}
                              >
                                {revealed ? 'скрыть' : 'показать'}
                              </button>
                            )}
                          </div>
                          <div className="raids-account-row">
                            <span>ник</span>
                            <b
                              className="raids-nick"
                              style={{ '--nick': account.color } as CSSProperties}
                            >
                              {account.nick || '—'}
                            </b>
                          </div>
                          {canEditParty && (
                            <button
                              type="button"
                              className="link-btn raids-account-edit"
                              onClick={() => setAccountBoss(selected)}
                            >
                              изменить
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="raids-account empty">
                          <span>аккаунт не указан</span>
                          {canEditParty && (
                            <button
                              type="button"
                              className="link-btn"
                              onClick={() => setAccountBoss(selected)}
                            >
                              добавить
                            </button>
                          )}
                        </div>
                      )}

                      <div className="raids-label raids-label-gap">
                        Дроп <span>{selected.drops?.uniqueCount ?? 0}</span>
                      </div>
                      <Drops groups={selected.drops?.groups} />
                    </div>
                  </div>
                </>
              )}
            </section>
            </div>

            <aside className="raids-panel raids-queue">
              <div className="raids-panel-head">
                <b>Очередь респауна</b>
                <div className="raids-map-tools">
                  <span className="raids-accent">{derived.queue.length}</span>
                  <button
                    type="button"
                    className="raids-tool raids-collapse"
                    aria-expanded={queueOpen}
                    onClick={() => setQueueOpen((value) => !value)}
                  >
                    {queueOpen ? 'Свернуть' : 'Развернуть'}
                  </button>
                </div>
              </div>

              {queueOpen && (
                <>
                  <div className="raids-timeline">
                    <div className="raids-axis">
                      <span>сейчас</span>
                      <span>{raidClock(now + 12 * 3_600_000)}</span>
                      <span>{raidClock(now + 24 * 3_600_000)}</span>
                    </div>
                    <div className="raids-track">
                      {derived.queue.map((row, index) => {
                        if (!row.status.window) return null
                        const span = 24 * 3_600_000
                        const start = Math.max(now, row.status.window.start)
                        const stop = Math.min(now + span, row.status.window.end)
                        if (stop <= start) return null
                        const left = ((start - now) / span) * 100
                        const width = Math.max(0.5, ((stop - start) / span) * 100)
                        return (
                          <span
                            key={row.boss.id}
                            className={`raids-bar ${row.status.kind}`}
                            style={{
                              left: `${left}%`,
                              width: `${width}%`,
                              top: `${5 + (index % 4) * 11}px`,
                            }}
                            title={`${row.boss.name} · ${raidWindowLabel(row.status.window)}`}
                          />
                        )
                      })}
                      <span className="raids-now" />
                    </div>
                  </div>

                  <div className="raids-queue-list">
                    {derived.queue.length ? (
                      derived.queue.map(({ boss, status }) => (
                        <div
                          key={boss.id}
                          className="raids-qitem"
                          role="button"
                          tabIndex={0}
                          onClick={() => choose(boss.id)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              choose(boss.id)
                            }
                          }}
                        >
                          <i className={`raids-qdot ${status.kind}`} />
                          <span className="raids-qname">
                            <b>{boss.name}</b>
                            <small>
                              Lv. {boss.level ?? '—'} · {boss.respawn?.text || '—'}
                            </small>
                          </span>
                          <span className="raids-qtime">
                            <b>{status.window ? raidWindowLabel(status.window) : '—'}</b>
                            <small>{status.short}</small>
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="raids-qempty">
                        Нет отмеченных боссов.
                        <br />
                        Поставьте прицел в ростре — здесь появится окно.
                      </div>
                    )}
                  </div>

                  <div className="raids-hint">
                    Отметка убийства пересчитывает окно от указанного времени. Время можно ввести
                    в прошлом.
                  </div>
                </>
              )}

              <div className="raids-chronicle">
                <div className="raids-chronicle-head">
                  <b>Хроника</b>
                  <span className="raids-accent">{chronicle.length}</span>
                </div>
                <div className="raids-chronicle-list">
                  {chronicle.length ? (
                    chronicle.map(({ boss, ts }) => (
                      <div
                        key={boss.id}
                        className="raids-chronicle-item"
                        role="button"
                        tabIndex={0}
                        onClick={() => choose(boss.id)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            choose(boss.id)
                          }
                        }}
                      >
                        <i className={`raids-qdot ${derived.statuses.get(boss.id)?.kind ?? 'unknown'}`} />
                        <span className="raids-chronicle-name">
                          <b>{boss.name}</b>
                          <small>Lv. {boss.level ?? '—'}</small>
                        </span>
                        <span className="raids-chronicle-date">{raidDateTime(ts)}</span>
                      </div>
                    ))
                  ) : (
                    <div className="raids-chronicle-empty">
                      Пока никого не убили. Отметки появятся здесь.
                    </div>
                  )}
                </div>
              </div>
            </aside>
          </div>
        </>
      )}

      {killBoss && (
        <KillModal
          boss={killBoss}
          onClose={() => setKillBoss(null)}
        />
      )}
      {accountBoss && (
        <AccountModal
          boss={accountBoss}
          account={accounts[String(accountBoss.id)] ?? null}
          onClose={() => setAccountBoss(null)}
        />
      )}
    </section>
  )
}
