import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react'
import type { RaidAccount, RaidKill, RaidKillDrop } from '@/types'
import { useAccess, useOwnCharName } from '@/lib/access'
import {
  DEFAULT_NICK_COLOR,
  RAID_NICK_COLORS,
  isRaidEpic,
  lastRaidKill,
  raidCanMark,
  raidCanRecalc,
  raidClock,
  raidDateTime,
  raidDropTotals,
  raidEpicNext,
  raidEpicPhase,
  raidHistoryMatches,
  raidInputInstant,
  raidInputValue,
  raidIsPotential,
  raidKillChronicle,
  raidKillDrops,
  raidKillHistory,
  raidMarkerLayout,
  raidMatches,
  raidQueueOrder,
  raidQueueRange,
  raidStatus,
  raidTimelineSpan,
  raidTimelineTicks,
  raidWindowDay,
  raidWindowLabel,
  safeNickColor,
  useRaids,
  RAID_QUEUE_RANGES,
  type RaidBand,
  type RaidBoss,
  type RaidDropGroup,
  type RaidDropItem,
  type RaidHistoryFilters,
  type RaidKillRecord,
  type RaidPalkaFilter,
  type RaidQueueRange,
  type RaidStatus,
} from '@/lib/raids'
import {
  clearRaidKillOurs,
  markRaidKill,
  recalcRaidWindows,
  removeRaidKillAt,
  setRaidAccount,
  setRaidKillOurs,
  setRaidQueueHidden,
  toggleRaidFavorite,
  useDb,
} from '@/lib/store'
import {
  RAID_SA_CONDITION_LABEL,
  raidSaChanceLabel,
  raidSaSteps,
  raidSaTitle,
  type RaidSaStep,
} from '@/lib/raidSa'
import { browserTimeZone, zoneLabel } from '@/lib/timezone'
import { plural } from '@/lib/util'
import { Kpi } from './summary/bits'
import { ConfirmModal } from './ConfirmModal'
import { IconChevron, IconClose, IconFilter, IconSearch } from './Icons'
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

/** Быстрые фильтры по состоянию окна: остальные состояния в них не входят. */
type RaidStatusFilter = 'waiting' | 'open' | 'overdue'

const STATUS_FILTERS: readonly { key: RaidStatusFilter; label: string }[] = [
  { key: 'waiting', label: 'Ожидание' },
  { key: 'open', label: 'Окно возрождения' },
  { key: 'overdue', label: 'Просрочено' },
]

const MAP_URL = `${import.meta.env.BASE_URL}raids/map-labels.webp`

/*
 * Масштаб карты. По умолчанию открываем 300%: на таком увеличении подписи
 * посёлков и развилки читаются, а не превращаются в мелкую сетку. Дальше
 * колесо мыши ведёт плавно от 100% до 500%.
 */
const MAP_ZOOM_MIN = 1
const MAP_ZOOM_MAX = 5
const MAP_ZOOM_DEFAULT = 3
const MAP_ZOOM_STEP = 0.5

/** Запасные страницы для раскладки в одну колонку, где высоту нечем мерить. */
const QUEUE_PAGE_FALLBACK = 6
const CHRONICLE_PAGE_FALLBACK = 6
const CHRONICLE_MODAL_SIZES = [5, 10, 20] as const
const CHRONICLE_HOUR = 3_600_000

/** Вкладки карточки: досье не растёт в высоту, а листается разделами. */
type RaidCardTab = 'respawn' | 'history' | 'drops' | 'skills' | 'about'

/** Вкладки окна «Вся хроника»: записи и сводный дроп. */
type ChronicleTab = 'all' | 'ours' | 'drop'

/** Удаление конкретной отметки из истории босса. */
interface KillDeleteTarget {
  boss: RaidBoss
  kill: RaidKill
}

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

/** Звезда избранного: контур, пока босс не в избранном. */
function StarIcon() {
  return (
    <svg className="raids-star-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M8 1.7l1.9 3.8 4.2.6-3 3 .7 4.2L8 11.4l-3.8 1.9.7-4.2-3-3 4.2-.6z" />
    </svg>
  )
}

/** Корона эпического босса — вместо обычной точки. */
function CrownIcon() {
  return (
    <svg className="raids-crown-icon" viewBox="0 0 24 18" aria-hidden="true" focusable="false">
      <path d="M2.6 15.4h18.8l1.2-11-5.7 4.1L12 1.4 7.1 8.5 1.4 4.4z" />
      <path className="raids-crown-base" d="M3.4 16.9h17.2" />
    </svg>
  )
}

/** Кубок «убит нами»: отметка, которая идёт в KPI. */
function TrophyIcon() {
  return (
    <svg className="raids-trophy-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M4.2 2.4h7.6v4.1a3.8 3.8 0 0 1-7.6 0z" />
      <path d="M4.2 3.4H2.1v1.2a2.7 2.7 0 0 0 2.7 2.7M11.8 3.4h2.1v1.2a2.7 2.7 0 0 1-2.7 2.7" />
      <path d="M8 10.3v2.2M5.7 14.2h4.6" />
    </svg>
  )
}

/** Метка SA: фиолетовая, как редкий эффект в снаряжении. */
function SaBadge({
  steps,
  large = false,
}: {
  steps: readonly RaidSaStep[]
  large?: boolean
}) {
  const title = raidSaTitle(steps)
  return (
    <span
      className={`raids-sa-badge${large ? ' lg' : ''}`}
      title={title}
      aria-label={title}
    >
      SA
    </span>
  )
}

/** Кристалл SA на карте: маленькая метка в правом верхнем углу точки. */
function SaCrystalIcon() {
  return (
    <svg
      className="raids-sa-crystal-icon"
      viewBox="0 0 12 12"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M6 0.8 10.7 4.2 9 10.9H3L1.3 4.2Z" fill="currentColor" />
      <path
        d="M6 0.8v10.1M1.3 4.2h9.4M3.5 4.2 6 0.8l2.5 3.4M3.5 4.2l1.2 6.7M8.5 4.2 7.3 10.9"
        fill="none"
        stroke="color-mix(in srgb, #000 48%, transparent)"
        strokeWidth="0.55"
      />
    </svg>
  )
}

function SaCrystal({ steps }: { steps: readonly RaidSaStep[] }) {
  return (
    <span
      className="raids-sa-crystal"
      title={raidSaTitle(steps)}
      aria-hidden="true"
    >
      <SaCrystalIcon />
    </span>
  )
}

/** Стрелка по кругу: пересчёт просроченных окон. */
function RecalcIcon() {
  return (
    <svg className="raids-recalc-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M13.1 7.1a5.2 5.2 0 1 0-.4 3.2" />
      <path d="M13.4 2.8v4.4H9" />
    </svg>
  )
}

/** «12 345», «—». Характеристики приходят числами, но старые данные могут быть пустыми. */
function statLabel(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value)
    ? value.toLocaleString('ru-RU')
    : '—'
}

/** Компактный респаун для очереди: «8 ± 2 ч» вместо «8 часов ± 2 часа». */
function respawnShort(boss: RaidBoss): string {
  const respawn = boss.respawn
  if (respawn?.type === 'interval' && respawn.hours) {
    return respawn.varianceHours
      ? `${respawn.hours} ± ${respawn.varianceHours} ч`
      : `${respawn.hours} ч`
  }
  return respawn?.text || '—'
}

/** Короткая строка дропа: «Sword × 2, Ring +1». */
function dropLine(drops: readonly RaidKillDrop[], max = 2): string {
  const shown = drops
    .slice(0, max)
    .map((drop) => `${drop.name}${drop.count > 1 ? ` × ${drop.count}` : ''}`)
  return `${shown.join(', ')}${drops.length > max ? ` +${drops.length - max}` : ''}`
}

/** Уровень из поля: только цифры, 0–80. Пустое поле — фильтра нет. */
function levelOf(value: string): number | null {
  const digits = value.replace(/\D/g, '').slice(0, 3)
  if (!digits) return null
  return Math.min(80, Math.max(0, Number(digits)))
}

/**
 * Границы выбранного дня в поясе браузера.
 *
 * `input[type=date]` отдаёт календарную дату без времени. Считаем её местной
 * полночью, а «до» — последней миллисекундой дня, чтобы обе крайние даты
 * входили в диапазон.
 */
function raidDateStart(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 0, 0, 0, 0)
  return Number.isFinite(date.getTime()) ? date.getTime() : null
}

function raidDateEnd(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  // Полночь следующего дня, а не «+24 часа»: в день перевода часов сутки
  // могут быть короче или длиннее, и тогда крайняя дата теряла бы час.
  const next = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1, 0, 0, 0, 0)
  return Number.isFinite(next.getTime()) ? next.getTime() - 1 : null
}

/** Дата в подписи фильтра: «03.12.2026» вместо машинного «2026-12-03». */
function raidDateLabel(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  return match ? `${match[3]}.${match[2]}.${match[1]}` : value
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

/**
 * Кубки дропа в строке хроники.
 *
 * Ширина постоянная, поэтому строки с дропом и без него не разъезжаются:
 * пустой слот занимает столько же места, сколько предметы с «+N».
 * Количество показывается во всплывающей подсказке — на узкой правой
 * колонке цифры поверх иконок читались бы хуже самих предметов.
 */
function DropStrip({
  drops,
  max = 2,
}: {
  drops: readonly RaidKillDrop[]
  max?: number
}) {
  // Если предметы не помещаются, последний слот отдаём счётчику «+N»:
  // так строка не вылезает за фиксированную колонку и видно, что дроп есть.
  const shown = drops.slice(0, drops.length > max ? Math.max(1, max - 1) : max)
  const rest = drops.slice(shown.length)
  const label = drops.length
    ? `Дроп: ${drops.map((drop) => `${drop.name} × ${drop.count}`).join(', ')}`
    : undefined

  return (
    <span
      className={`raids-drop-strip${drops.length ? '' : ' is-empty'}`}
      aria-label={label}
      title={label}
    >
      {shown.map((drop, index) => (
        <span
          key={`${drop.name}-${drop.grade}-${index}`}
          className="raids-drop-cube"
          title={`${drop.name} · ${drop.count} шт.`}
        >
          <RaidImage
            src={drop.icon}
            name={drop.name}
            className="raids-drop-cube-img"
          />
        </span>
      ))}
      {rest.length > 0 && (
        <span
          className="raids-drop-more"
          title={rest.map((drop) => `${drop.name} × ${drop.count}`).join('\n')}
        >
          +{rest.length}
        </span>
      )}
    </span>
  )
}

function useEscape(onClose: () => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [enabled, onClose])
}

/** Медиазапрос без внешних библиотек: нужен только один порог раскладки. */
function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(query).matches,
  )

  useEffect(() => {
    if (typeof window === 'undefined') return
    const media = window.matchMedia(query)
    const update = () => setMatches(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])

  return matches
}

/**
 * Сколько строк помещается в контейнер без прокрутки.
 *
 * Список очереди и хроника занимают остаток панели, поэтому их высота
 * известна только после раскладки. Меряем реальную строку, а не угадываем
 * по CSS: тогда при свёрнутой карте, свёрнутой очереди и разном числе
 * записей страница всегда заполняет доступное место.
 */
function useFitRows(
  ref: RefObject<HTMLElement | null>,
  selector: string,
  fallback: number,
  enabled: boolean,
  version: number,
): number {
  const [count, setCount] = useState(fallback)

  useEffect(() => {
    if (!enabled) return
    const el = ref.current
    if (!el) return

    let frame = 0

    /*
     * Меряем естественную высоту строки: число строк на странице
     * должно зависеть от их размера, а не от оставшегося места. Клон
     * без flex-grow страхует от будущих правил растяжения.
     */
    const rowHeight = () => {
      const row = el.querySelector<HTMLElement>(selector)
      if (!row) return 0
      const probe = row.cloneNode(true) as HTMLElement
      probe.setAttribute('aria-hidden', 'true')
      probe.style.flex = '0 0 auto'
      probe.style.visibility = 'hidden'
      probe.style.pointerEvents = 'none'
      el.appendChild(probe)
      const height = probe.getBoundingClientRect().height
      probe.remove()
      return height
    }

    const measure = () => {
      frame = 0
      const styles = window.getComputedStyle(el)
      const inner =
        el.clientHeight -
        (Number.parseFloat(styles.paddingTop) || 0) -
        (Number.parseFloat(styles.paddingBottom) || 0)
      const height = rowHeight()
      if (height <= 0 || inner <= 0) return
      const next = Math.max(1, Math.floor((inner + 0.5) / height))
      setCount((prev) => (prev === next ? prev : next))
    }

    const schedule = () => {
      if (frame) return
      frame = window.requestAnimationFrame(measure)
    }

    measure()
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
    observer?.observe(el)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      observer?.disconnect()
    }
  }, [enabled, fallback, ref, selector, version])

  return enabled ? count : fallback
}

/**
 * Окно «Вся хроника»: полная история убийств, свод дропа и фильтры.
 *
 * Обычная хроника показывает по одной последней записи на босса, а здесь
 * видны все отметки. Вёрстка повторяет окно выбора предмета: шапка, поиск,
 * вкладки, список и подвал с пагинацией. Условия поиска живут внутри окна:
 * при закрытии они сбрасываются вместе с ним.
 */
function ChronicleModal({
  all,
  ours,
  bands,
  canEdit,
  initialTab,
  onChoose,
  onMarkOurs,
  onDelete,
  onClose,
  suspended = false,
}: {
  all: readonly RaidKillRecord[]
  ours: readonly RaidKillRecord[]
  bands: readonly RaidBand[]
  canEdit: boolean
  initialTab: 'all' | 'ours'
  onChoose: (id: number) => void
  onMarkOurs: (record: RaidKillRecord) => void
  onDelete: (record: RaidKillRecord) => void
  onClose: () => void
  /** Поверх окна открыт редактор дропа или подтверждение: Escape не закрывает хронику. */
  suspended?: boolean
}) {
  useEscape(onClose, !suspended)

  const [tab, setTab] = useState<ChronicleTab>(initialTab)
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(10)
  const [q, setQ] = useState('')
  const [from, setFrom] = useState<number | null>(null)
  const [to, setTo] = useState<number | null>(null)
  const [band, setBand] = useState<string | null>(null)
  const [onlyEpic, setOnlyEpic] = useState(false)
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  // Фильтры свёрнуты: в окне истории на первом плане список, а условия
  // открываются кнопкой. Активные фильтры всё равно видны чипами.
  const [filtersOpen, setFiltersOpen] = useState(false)

  const filters: RaidHistoryFilters = useMemo(
    () => ({
      query: q,
      from,
      to,
      band,
      onlyEpic,
      dateFrom: raidDateStart(dateFrom),
      dateTo: raidDateEnd(dateTo),
    }),
    [q, from, to, band, onlyEpic, dateFrom, dateTo],
  )

  const filteredAll = useMemo(
    () => all.filter((row) => raidHistoryMatches(row, filters)),
    [all, filters],
  )
  const filteredOurs = useMemo(
    () => filteredAll.filter((row) => row.ours),
    [filteredAll],
  )
  const dropRows = useMemo(() => raidDropTotals(filteredAll), [filteredAll])

  const rows: readonly RaidKillRecord[] = tab === 'ours' ? filteredOurs : filteredAll
  const total = tab === 'drop' ? dropRows.length : rows.length
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const safePage = Math.min(page, pages - 1)
  const pageRows = rows.slice(safePage * pageSize, (safePage + 1) * pageSize)
  const pageDrops = dropRows.slice(safePage * pageSize, (safePage + 1) * pageSize)
  const first = total ? safePage * pageSize + 1 : 0
  const last = Math.min((safePage + 1) * pageSize, total)

  const activeChips: { key: string; label: string; clear: () => void }[] = []
  if (band) {
    const label = bands.find((item) => item.key === band)?.label ?? band
    activeChips.push({
      key: 'band',
      label: `Уровень: ${label}`,
      clear: () => setBand(null),
    })
  }
  if (from !== null || to !== null) {
    activeChips.push({
      key: 'level',
      label:
        from !== null && to !== null
          ? `Уровень: ${from}–${to}`
          : from !== null
            ? `Уровень: от ${from}`
            : `Уровень: до ${to}`,
      clear: () => {
        setFrom(null)
        setTo(null)
      },
    })
  }
  if (onlyEpic) {
    activeChips.push({
      key: 'epic',
      label: 'Только эпики',
      clear: () => setOnlyEpic(false),
    })
  }
  if (dateFrom || dateTo) {
    activeChips.push({
      key: 'date',
      label: `Дата: ${raidDateLabel(dateFrom) || '…'} — ${raidDateLabel(dateTo) || '…'}`,
      clear: () => {
        setDateFrom('')
        setDateTo('')
      },
    })
  }

  const hasFilters = q.trim().length > 0 || activeChips.length > 0

  const resetAll = () => {
    setQ('')
    setFrom(null)
    setTo(null)
    setBand(null)
    setOnlyEpic(false)
    setDateFrom('')
    setDateTo('')
  }

  useEffect(() => {
    setPage(0)
  }, [tab, pageSize, q, from, to, band, onlyEpic, dateFrom, dateTo])

  useEffect(() => {
    setPage((value) => Math.min(value, pages - 1))
  }, [pages])

  return (
    <div className="modal-backdrop picker-backdrop" onClick={onClose}>
      <div
        className="modal picker-modal raids-chron-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Вся хроника"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="picker-head">
          <div className="picker-head-text">
            <h3>Вся хроника</h3>
            <p className="picker-sub">
              {hasFilters
                ? `В фильтре ${filteredAll.length} из ${all.length}`
                : `Всего ${all.length} · наших убийств ${ours.length}`}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn picker-close"
            onClick={onClose}
            aria-label="Закрыть"
          >
            ×
          </button>
        </header>

        <div className="picker-search raids-chron-search">
          <IconSearch size={15} />
          <input
            className="picker-search-input"
            type="search"
            placeholder="Поиск по боссу или дропу…"
            aria-label="Поиск по боссу или дропу"
            value={q}
            onChange={(event) => setQ(event.target.value)}
            autoComplete="off"
          />
          {q.length > 0 && (
            <button
              type="button"
              className="picker-search-clear"
              onClick={() => setQ('')}
              aria-label="Очистить поиск"
              title="Очистить поиск"
            >
              <IconClose size={9} />
            </button>
          )}
        </div>

        <div className="picker-toolbar raids-chron-toolbar">
          <button
            type="button"
            className={`picker-filter-btn${filtersOpen ? ' on' : ''}`}
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((value) => !value)}
          >
            <IconFilter size={13} />
            Фильтры
            {activeChips.length > 0 && (
              <span className="picker-filter-count">{activeChips.length}</span>
            )}
            <span className={`picker-caret${filtersOpen ? ' up' : ''}`} aria-hidden="true">
              <IconChevron size={9} />
            </span>
          </button>

          {activeChips.length > 0 && (
            <div className="picker-active-chips">
              {activeChips.map((chip) => (
                <span className="picker-active-chip" key={chip.key}>
                  {chip.label}
                  <button
                    type="button"
                    onClick={chip.clear}
                    aria-label={`Снять фильтр «${chip.label}»`}
                    title="Снять фильтр"
                  >
                    <IconClose size={8} />
                  </button>
                </span>
              ))}
            </div>
          )}

          {hasFilters && (
            <button type="button" className="link-btn picker-reset" onClick={resetAll}>
              Сбросить всё
            </button>
          )}
        </div>

        {filtersOpen && (
          <div className="filters open raids-chron-filters">
            <div className="filter-row">
              <span className="filter-label">Уровень</span>
              <div className="raids-chron-filter-body">
                <div className="raids-chron-level">
                  <input
                    className="input raids-level-input"
                    inputMode="numeric"
                    aria-label="Уровень от"
                    placeholder="—"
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
                    placeholder="—"
                    value={to ?? ''}
                    onChange={(event) => {
                      setTo(levelOf(event.target.value))
                      setBand(null)
                    }}
                  />
                </div>
                <div className="raids-chips">
                  {bands.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className={`chip raids-chip${band === item.key ? ' on' : ''}`}
                      onClick={() => {
                        setBand(band === item.key ? null : item.key)
                        setFrom(null)
                        setTo(null)
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="filter-row">
              <span className="filter-label">Дата</span>
              <div className="raids-chron-dates">
                <label>
                  <span>от</span>
                  <input
                    className="input raids-chron-date"
                    type="date"
                    aria-label="Дата от"
                    value={dateFrom}
                    onChange={(event) => setDateFrom(event.target.value)}
                  />
                </label>
                <span className="raids-chron-dash">—</span>
                <label>
                  <span>до</span>
                  <input
                    className="input raids-chron-date"
                    type="date"
                    aria-label="Дата до"
                    value={dateTo}
                    onChange={(event) => setDateTo(event.target.value)}
                  />
                </label>
              </div>
            </div>

            <div className="filter-row">
              <span className="filter-label">Особые</span>
              <label className="raids-check">
                <input
                  type="checkbox"
                  checked={onlyEpic}
                  onChange={(event) => setOnlyEpic(event.target.checked)}
                />
                Только эпики
              </label>
            </div>
          </div>
        )}

        <div
          className="raids-chronicle-tabs raids-chron-modal-tabs"
          role="tablist"
          aria-label="Вся хроника"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'all'}
            className={tab === 'all' ? 'on' : ''}
            onClick={() => setTab('all')}
          >
            Хроника <span>{filteredAll.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'ours'}
            className={tab === 'ours' ? 'on' : ''}
            onClick={() => setTab('ours')}
          >
            Наши убийства <span>{filteredOurs.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'drop'}
            className={tab === 'drop' ? 'on' : ''}
            onClick={() => setTab('drop')}
          >
            Дроп <span>{dropRows.length}</span>
          </button>
        </div>

        <div className="picker-list">
          {tab === 'drop' ? (
            pageDrops.length ? (
              pageDrops.map((drop) => (
                <div key={`${drop.name}-${drop.grade}`} className="raids-chron-drop-row">
                  <span className="raids-drop-cube raids-chron-drop-icon">
                    <RaidImage
                      src={drop.icon}
                      name={drop.name}
                      className="raids-drop-cube-img"
                    />
                  </span>
                  <span className="raids-chronicle-name">
                    <b>{drop.name}</b>
                    <small>
                      {drop.grade || 'без грейда'} · в {drop.kills}{' '}
                      {plural(drop.kills, 'убийстве', 'убийствах', 'убийствах')}
                    </small>
                  </span>
                  <span className="raids-chron-drop-total">× {drop.count}</span>
                </div>
              ))
            ) : (
              <div className="raids-chronicle-empty">
                {hasFilters
                  ? 'Под эти условия не подошёл ни один предмет.'
                  : 'В отмеченных убийствах дропа пока нет.'}
              </div>
            )
          ) : pageRows.length ? (
            pageRows.map((record, index) => {
              const { boss, ts, ours: own, drops } = record
              const saSteps = raidSaSteps(boss.name)
              return (
                <div
                  key={`${boss.id}-${ts}-${index}`}
                  className={`raids-chronicle-item raids-chron-modal-row${own ? ' ours' : ''}`}
                  role="button"
                  tabIndex={0}
                  title={
                    own
                      ? `${boss.name} · наш дроп: ${
                          drops.length ? dropLine(drops, 8) : 'без дропа'
                        }`
                      : `${boss.name} · запись хроники`
                  }
                  onClick={() => {
                    onChoose(boss.id)
                    onClose()
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      onChoose(boss.id)
                      onClose()
                    }
                  }}
                >
                  <i
                    className={`raids-qdot ${
                      boss.respawn?.type === 'fixed' ? 'epic' : 'unknown'
                    }`}
                  />
                  <span className="raids-chronicle-name">
                    <span className="raids-chron-title">
                      {saSteps && <SaBadge steps={saSteps} />}
                      <b title={boss.name}>{boss.name}</b>
                    </span>
                    <small>
                      Lv. {boss.level ?? '—'}
                      {own
                        ? drops.length
                          ? ' · есть дроп'
                          : ' · без дропа'
                        : ' · запись хроники'}
                    </small>
                  </span>
                  <span className="raids-chronicle-date">{raidDateTime(ts)}</span>
                  <DropStrip drops={drops} max={10} />
                  <span className="raids-chronicle-actions">
                    <button
                      type="button"
                      className={`raids-icon-btn ours${own ? ' on' : ''}`}
                      title={
                        own
                          ? 'Изменить отметку «убит нами» и дроп'
                          : 'Убит нами — указать дроп'
                      }
                      aria-label={`Убит нами: ${boss.name}`}
                      aria-pressed={own}
                      disabled={!canEdit}
                      onClick={(event) => {
                        event.stopPropagation()
                        onMarkOurs(record)
                      }}
                      onKeyDown={(event) => event.stopPropagation()}
                    >
                      <TrophyIcon />
                    </button>
                    <button
                      type="button"
                      className="raids-icon-btn del"
                      title="Удалить отметку"
                      aria-label={`Удалить отметку: ${boss.name}`}
                      disabled={!canEdit}
                      onClick={(event) => {
                        event.stopPropagation()
                        onDelete(record)
                      }}
                      onKeyDown={(event) => event.stopPropagation()}
                    >
                      ×
                    </button>
                  </span>
                </div>
              )
            })
          ) : (
            <div className="raids-chronicle-empty">
              {tab === 'ours'
                ? hasFilters
                  ? 'Под эти условия не подошло ни одного нашего убийства.'
                  : 'Наших убийств пока нет.'
                : hasFilters
                  ? 'Под эти условия не подошла ни одна запись.'
                  : 'В хронике пока нет ни одной отметки.'}
            </div>
          )}
        </div>

        <footer className="picker-footer">
          <div className="picker-foot-main">
            <span className="picker-foot-info">
              {total
                ? `${first}–${last} из ${total}`
                : tab === 'drop'
                  ? 'Предметов нет'
                  : 'Записей нет'}
            </span>
            <div className="picker-pager">
              <button
                type="button"
                className="pg"
                onClick={() => setPage(safePage - 1)}
                disabled={safePage <= 0}
                aria-label="Предыдущая страница"
                title="Предыдущая страница"
              >
                ‹
              </button>
              <span className="pg-num" aria-live="polite">
                {safePage + 1} / {pages}
              </span>
              <button
                type="button"
                className="pg"
                onClick={() => setPage(safePage + 1)}
                disabled={safePage >= pages - 1}
                aria-label="Следующая страница"
                title="Следующая страница"
              >
                ›
              </button>
              <div
                className="pg-size"
                role="group"
                aria-label={tab === 'drop' ? 'Предметов на странице' : 'Записей на странице'}
              >
                {CHRONICLE_MODAL_SIZES.map((size) => (
                  <button
                    key={size}
                    type="button"
                    className={`pg-size-btn${pageSize === size ? ' on' : ''}`}
                    onClick={() => setPageSize(size)}
                    title={`${size} ${
                      tab === 'drop' ? 'предметов' : 'записей'
                    } на странице`}
                  >
                    {size}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </footer>
      </div>
    </div>
  )
}

/** Компактная пагинация очереди и хроники: диапазон и две стрелки. */
function RaidsPager({
  page,
  pages,
  total,
  from,
  to,
  label,
  onChange,
}: {
  page: number
  pages: number
  total: number
  from: number
  to: number
  label: string
  onChange: (page: number) => void
}) {
  if (total <= 0) return null
  return (
    <div className="raids-pager" aria-label={label}>
      <span className="raids-pager-info">
        {from}–{to} из {total}
      </span>
      <div className="raids-pager-buttons">
        <button
          type="button"
          className="raids-pager-btn"
          onClick={() => onChange(page - 1)}
          disabled={page <= 0}
          aria-label="Предыдущая страница"
        >
          ‹
        </button>
        <span className="raids-pager-num" aria-live="polite">
          {page + 1} / {pages}
        </span>
        <button
          type="button"
          className="raids-pager-btn"
          onClick={() => onChange(page + 1)}
          disabled={page >= pages - 1}
          aria-label="Следующая страница"
        >
          ›
        </button>
      </div>
    </div>
  )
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

/**
 * Окно «убит нами»: выбрать дроп по группам и его количество.
 *
 * В каждой группе может выпасть только один предмет, поэтому выбор идёт
 * радиокнопками внутри группы, а не общим списком. Количество задаётся у
 * выбранного предмета. «Без дропа» очищает весь выбор, но отметка остаётся
 * нашей и попадает в KPI.
 */
function OursModal({
  boss,
  kill,
  onClose,
  onClear,
}: {
  boss: RaidBoss
  kill: RaidKill
  onClose: () => void
  /** Снятие отметки подтверждается отдельным окном, как удаление саба. */
  onClear: () => void
}) {
  /*
   * Группы справочника плюс предметы из старой отметки, которых уже нет в
   * списке: иначе при редактировании сохранённый дроп молча исчез бы.
   */
  const groups = useMemo(() => {
    const base: { index: number; chance: number | null; items: RaidDropItem[] }[] = []
    for (const group of boss.drops?.groups ?? []) {
      if (!group.items?.length) continue
      base.push({ index: base.length, chance: group.chance, items: group.items })
    }
    const known = new Set(base.flatMap((group) => group.items.map((item) => item.name)))
    const extra = raidKillDrops(kill).filter((drop) => drop.name && !known.has(drop.name))
    if (extra.length) {
      base.push({
        index: base.length,
        chance: null,
        items: extra.map((drop) => ({
          name: drop.name,
          grade: drop.grade,
          icon: drop.icon,
          count: '',
          chance: '',
          chanceValue: null,
          effectiveChance: null,
          url: null,
        })),
      })
    }
    return base
  }, [boss, kill])

  interface Pick {
    name: string
    count: string
  }
  type Picks = Record<number, Pick>

  const [picks, setPicks] = useState<Picks>(() => {
    const out: Picks = {}
    for (const drop of raidKillDrops(kill)) {
      const group = groups.find(
        (item) => !out[item.index] && item.items.some((entry) => entry.name === drop.name),
      )
      if (group) out[group.index] = { name: drop.name, count: String(drop.count) }
    }
    return out
  })
  const [error, setError] = useState('')
  useEscape(onClose)

  const chosen = groups.flatMap((group) => {
    const pick = picks[group.index]
    if (!pick) return []
    const item = group.items.find((entry) => entry.name === pick.name)
    return item ? [{ group, item, pick }] : []
  })
  const total = chosen.reduce((sum, row) => sum + (Number(row.pick.count) || 0), 0)

  const choose = (groupIndex: number, item: RaidDropItem) => {
    setPicks((prev) => {
      const current = prev[groupIndex]
      if (current?.name === item.name) {
        const next = { ...prev }
        delete next[groupIndex]
        return next
      }
      return { ...prev, [groupIndex]: { name: item.name, count: '1' } }
    })
    setError('')
  }

  const save = () => {
    const drops: RaidKillDrop[] = []
    for (const { item, pick } of chosen) {
      const number = Math.trunc(Number(pick.count))
      if (!Number.isFinite(number) || number < 1) {
        setError(`Укажите количество для «${item.name}».`)
        return
      }
      drops.push({
        name: item.name,
        count: Math.max(1, Math.min(99_999, number)),
        icon: item.icon,
        grade: item.grade,
      })
    }
    setRaidKillOurs(boss.id, kill.ts, drops)
    onClose()
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal small raids-drop-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Убит нами"
        onClick={(event) => event.stopPropagation()}
      >
        <h3>Убит нами — {boss.name}</h3>
        <p className="hint">
          В каждой группе можно выбрать только один предмет. Количество — то,
          что реально выпало пати. Такие убийства подсвечиваются в хронике и
          попадают в KPI «Убито РБ».
        </p>

        <button
          type="button"
          className={`raids-drop-none${chosen.length ? '' : ' on'}`}
          aria-pressed={!chosen.length}
          onClick={() => {
            setPicks({})
            setError('')
          }}
        >
          <span className="raids-drop-choice-fallback">—</span>
          <span>
            <b>Без дропа</b>
            <small>Сохранить отметку без предметов</small>
          </span>
        </button>

        <div className="raids-drop-groups">
          {groups.map((group, index) => (
            <section key={group.index} className="raids-drop-group-card">
              <div className="raids-drop-group-head">
                Группа {index + 1}
                {group.chance !== null && <span>{group.chance}%</span>}
              </div>
              <div className="raids-drop-group-items">
                {group.items.map((item) => {
                  const pick = picks[group.index]
                  const isPicked = pick?.name === item.name
                  return (
                    <div
                      key={`${item.name}-${item.grade}`}
                      className={`raids-drop-slot${isPicked ? ' on' : ''}`}
                    >
                      <button
                        type="button"
                        className={`raids-drop-choice${isPicked ? ' on' : ''}`}
                        aria-pressed={isPicked}
                        onClick={() => choose(group.index, item)}
                        title={`${item.name}${item.chance ? ` · ${item.chance}` : ''}`}
                      >
                        <RaidImage
                          src={item.icon}
                          name={item.name}
                          className="raids-drop-choice-icon"
                        />
                        <span>{item.name}</span>
                        {item.chance && <small>{item.chance}</small>}
                      </button>
                      {isPicked && (
                        <label className="raids-drop-qty">
                          <span>шт.</span>
                          <input
                            className="input"
                            type="number"
                            min={1}
                            max={99_999}
                            inputMode="numeric"
                            value={pick.count}
                            onChange={(event) => {
                              const value = event.target.value
                              setPicks((prev) => ({
                                ...prev,
                                [group.index]: { name: item.name, count: value },
                              }))
                              setError('')
                            }}
                          />
                        </label>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>
          ))}
          {!groups.length && (
            <p className="raids-note">
              У этого босса дроп не указан — сохраните отметку без дропа.
            </p>
          )}
        </div>

        {chosen.length > 0 && (
          <p className="raids-drop-summary">
            Выбрано: {chosen.length}{' '}
            {chosen.length === 1 ? 'предмет' : chosen.length < 5 ? 'предмета' : 'предметов'}
            {total > 0 ? ` · ${total} шт.` : ''}
          </p>
        )}
        {error && <p className="raids-error">{error}</p>}

        <div className="form-actions">
          {kill.ours && (
            <button className="btn danger" onClick={onClear}>
              Снять отметку
            </button>
          )}
          <button className="btn" onClick={onClose}>
            Отмена
          </button>
          <button className="btn primary" onClick={save}>
            Сохранить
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
            <div
              key={`${item.name}-${itemIndex}`}
              className="raids-drop-row"
              title={`${item.name}\nШанс: ${item.chance}${item.count ? `\nКоличество: ${item.count}` : ''}`}
            >
              <RaidImage src={item.icon} name={item.name} className="raids-drop-icon" />
              <span className="raids-drop-name">{item.name}</span>
              <small>{item.chance}</small>
              {item.grade && <i className={`tag grade g-${item.grade}`}>{item.grade}</i>}
            </div>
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
  const [onlyFavorites, setOnlyFavorites] = useState(false)
  const [onlyEpic, setOnlyEpic] = useState(false)
  const [statusFilter, setStatusFilter] = useState<RaidStatusFilter[]>([])
  const [filtersOpen, setFiltersOpen] = useState(false)

  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [cardTab, setCardTab] = useState<RaidCardTab>('respawn')
  const [mapOpen, setMapOpen] = useState(true)
  const [queueOpen, setQueueOpen] = useState(true)
  const [zoom, setZoom] = useState(MAP_ZOOM_DEFAULT)
  const [mapDragging, setMapDragging] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [revealed, setRevealed] = useState(false)
  const [killBoss, setKillBoss] = useState<RaidBoss | null>(null)
  const [accountBoss, setAccountBoss] = useState<RaidBoss | null>(null)
  const [chronicleTab, setChronicleTab] = useState<'all' | 'ours'>('all')
  const [queueRange, setQueueRange] = useState<RaidQueueRange>('24h')
  const [hideOverdue, setHideOverdue] = useState(false)
  const [queuePage, setQueuePage] = useState(0)
  const [chroniclePage, setChroniclePage] = useState(0)
  const [chronicleOpen, setChronicleOpen] = useState(false)
  const [oursKill, setOursKill] = useState<{ boss: RaidBoss; kill: RaidKill } | null>(null)
  const [killToDelete, setKillToDelete] = useState<KillDeleteTarget | null>(null)
  const [oursToClear, setOursToClear] = useState<{ boss: RaidBoss; kill: RaidKill } | null>(null)
  const [sideHeight, setSideHeight] = useState<number | null>(null)

  const wideSideLayout = useMediaQuery('(min-width: 1181px)')
  const queueListRef = useRef<HTMLDivElement | null>(null)
  const chronicleListRef = useRef<HTMLDivElement | null>(null)
  const cardRef = useRef<HTMLElement | null>(null)
  const centerRef = useRef<HTMLDivElement | null>(null)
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

    el.scrollLeft = fx * el.scrollWidth - cx
    el.scrollTop = fy * el.scrollHeight - cy
    setZoom(clamped)
  }, [])

  /**
   * Поставить точку карты в центр окна, не меняя масштаб.
   *
   * Прокрутка считается от размеров холста: проценты те же, что у маркеров.
   * Повторяем в следующем кадре — после выбора строки карта может ещё
   * перестроиться, и первый расчёт оказался бы по старой высоте.
   */
  const centerMapPoint = useCallback((x: number, y: number) => {
    const el = mapRef.current
    if (!el) return
    const apply = () => {
      el.scrollLeft = (el.scrollWidth * x) / 100 - el.clientWidth / 2
      el.scrollTop = (el.scrollHeight * y) / 100 - el.clientHeight / 2
    }
    apply()
    window.requestAnimationFrame(apply)
    mapCenteredRef.current = true
  }, [])

  /** Центр карты на боссе: используется при выборе строки и маркера. */
  const centerMapOnBoss = useCallback(
    (boss: RaidBoss | null | undefined) => {
      const point = boss?.map?.point
      if (point) centerMapPoint(point.x, point.y)
    },
    [centerMapPoint],
  )

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  /*
   * Ростер и очередь должны заканчиваться там же, где карта с карточкой.
   * Высоту центральной колонки знает только браузер — карточка меняется от
   * вкладки и выбранного босса, поэтому измеряем её и передаём боковым
   * панелям. На узких экранах CSS возвращает им обычную высоту.
   */
  useEffect(() => {
    const el = centerRef.current
    if (!el) return
    const измерить = () => setSideHeight(Math.round(el.getBoundingClientRect().height))
    измерить()
    const наблюдатель =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(измерить)
    наблюдатель?.observe(el)
    return () => наблюдатель?.disconnect()
  }, [data])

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
  const favoriteSet = useMemo(() => new Set(db.raids.favorites), [db.raids.favorites])
  const queueHiddenSet = useMemo(
    () => new Set(db.raids.queueHidden),
    [db.raids.queueHidden],
  )

  const selected = bosses.find((boss) => boss.id === selectedId) ?? bosses[0] ?? null

  useEffect(() => {
    setRevealed(false)
  }, [selected?.id])

  const derived = useMemo(() => {
    const statuses = new Map<number, RaidStatus>()
    for (const boss of bosses) {
      const kill = lastRaidKill(kills[String(boss.id)])
      const ts = kill ? Date.parse(kill.ts) : null
      const cycles = 1 + Math.max(0, Math.trunc(kill?.recalc ?? 0))
      statuses.set(
        boss.id,
        raidStatus(boss, ts !== null && Number.isFinite(ts) ? ts : null, now, cycles),
      )
    }

    /*
     * Скрытые из очереди остаются в статусах и карточке — у них просто нет
     * строки в очереди. История убийств при этом не теряется.
     */
    const tracked = bosses.filter(
      (boss) =>
        boss.respawn?.type === 'interval' &&
        statuses.get(boss.id)?.kill != null &&
        !queueHiddenSet.has(String(boss.id)),
    )

    const queue = raidQueueOrder(
      tracked.flatMap((boss) => {
        const status = statuses.get(boss.id)
        if (!status?.window) return []
        return [{ boss, status, start: status.window.start }]
      }),
    )

    return {
      statuses,
      tracked,
      queue,
      recalc: queue.filter((row) => raidCanRecalc(row.status)),
      open: tracked.filter((boss) => statuses.get(boss.id)?.kind === 'open'),
      waiting: queue.filter((row) => row.status.kind === 'waiting'),
    }
  }, [bosses, kills, now, queueHiddenSet])

  /*
   * Масштаб очереди. Счётчики считаются для всех четырёх видов сразу: они
   * стоят в переключателе, и человек должен видеть, где что появится, не
   * переключаясь туда-обратно. Просроченные в цифру не входят: они видны
   * в любом масштабе и считаются отдельно под шкалой, иначе все четыре
   * вкладки показывали бы одно и то же число.
   */
  const rangeCounts = useMemo(() => {
    const counts = {} as Record<RaidQueueRange, number>
    for (const meta of RAID_QUEUE_RANGES) {
      const end = meta.hours ? now + meta.hours * 3_600_000 : Number.POSITIVE_INFINITY
      counts[meta.key] = derived.queue.filter(
        ({ status }) =>
          status.kind !== 'overdue' &&
          status.window !== null &&
          status.window.start <= end,
      ).length
    }
    return counts
  }, [derived.queue, now])

  const queueRows = useMemo(
    () => raidQueueRange(derived.queue, queueRange, now),
    [derived.queue, queueRange, now],
  )

  const timelineSpan = useMemo(
    () => raidTimelineSpan(queueRange, derived.queue, now),
    [queueRange, derived.queue, now],
  )

  const timelineTicks = useMemo(
    () => raidTimelineTicks(now, timelineSpan),
    [now, timelineSpan],
  )

  /*
   * Полосы на шкале. Окно, начавшееся до «сейчас», показываем от левого края;
   * полосы раскладываем по дорожкам, чтобы соседние окна не перекрывались.
   * Просроченные сюда не попадают: для них в списке есть красная отметка и
   * кнопка пересчёта, а рисовать окно в прошлом на шкале «вперёд» нельзя.
   */
  const timelineBars = useMemo(() => {
    const end = now + timelineSpan
    const laneEnds: number[] = []
    const bars: {
      boss: RaidBoss
      status: RaidStatus
      left: number
      width: number
      lane: number
    }[] = []
    for (const { boss, status } of queueRows) {
      const window = status.window
      if (!window) continue
      const start = Math.max(now, window.start)
      const stop = Math.min(end, window.end)
      if (stop <= start) continue
      const gap = Math.max(15 * 60_000, timelineSpan * 0.004)
      let lane = laneEnds.findIndex((last) => last + gap <= start)
      if (lane < 0) {
        lane = laneEnds.length
        laneEnds.push(stop)
      } else {
        laneEnds[lane] = stop
      }
      bars.push({
        boss,
        status,
        left: ((start - now) / timelineSpan) * 100,
        width: Math.max(0.9, ((stop - start) / timelineSpan) * 100),
        lane,
      })
    }
    return { bars, lanes: Math.max(1, laneEnds.length) }
  }, [queueRows, now, timelineSpan])

  const visible = useMemo(
    () =>
      bosses.filter((boss) => {
        const status = derived.statuses.get(boss.id)
        return (
          (!onlyFavorites || favoriteSet.has(String(boss.id))) &&
          (!onlyEpic || isRaidEpic(boss)) &&
          (!statusFilter.length || statusFilter.some((kind) => status?.kind === kind)) &&
          raidMatches(
            boss,
            { from, to, band, query, onlyTracked, palka },
            status?.kill != null,
            Boolean(accounts[String(boss.id)]),
          )
        )
      }),
    [
      bosses,
      from,
      to,
      band,
      query,
      onlyTracked,
      palka,
      onlyFavorites,
      onlyEpic,
      statusFilter,
      favoriteSet,
      accounts,
      derived.statuses,
    ],
  )

  /*
   * Сортировка ростера: избранные всегда сверху, дальше уровень от большего
   * к меньшему. Внутри полосы это даёт привычный порядок «сначала сложные»,
   * а звезда не теряется среди сотни строк.
   */
  const sortedVisible = useMemo(
    () =>
      [...visible].sort((a, b) => {
        const favA = favoriteSet.has(String(a.id)) ? 1 : 0
        const favB = favoriteSet.has(String(b.id)) ? 1 : 0
        if (favA !== favB) return favB - favA
        return (b.level ?? -1) - (a.level ?? -1) || a.name.localeCompare(b.name, 'ru')
      }),
    [visible, favoriteSet],
  )

  const bandCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const boss of bosses) {
      const key = boss.band?.key ?? 'unknown'
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return counts
  }, [bosses])

  const markers = useMemo(
    () => raidMarkerLayout(sortedVisible.filter((boss) => boss.map?.point)),
    [sortedVisible],
  )

  /* Выбор босса центрирует карту на его точке, не меняя текущий масштаб. */
  useEffect(() => {
    if (!mapOpen || selectedId === null) return
    centerMapOnBoss(bosses.find((boss) => boss.id === selectedId))
  }, [mapOpen, selectedId, bosses, centerMapOnBoss])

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
  const oursChronicle = useMemo(() => chronicle.filter((row) => row.ours), [chronicle])
  const chronicleRows = chronicleTab === 'ours' ? oursChronicle : chronicle
  const history = useMemo(() => raidKillHistory(bosses, kills), [bosses, kills])
  const oursHistory = useMemo(() => history.filter((row) => row.ours), [history])

  const queueVisibleRows = useMemo(
    () => (hideOverdue ? queueRows.filter((row) => row.status.kind !== 'overdue') : queueRows),
    [hideOverdue, queueRows],
  )
  const overdueCount = queueRows.filter((row) => row.status.kind === 'overdue').length

  const queueFit = useFitRows(
    queueListRef,
    '.raids-qitem',
    QUEUE_PAGE_FALLBACK,
    wideSideLayout && queueOpen,
    queueVisibleRows.length,
  )
  const chronicleFit = useFitRows(
    chronicleListRef,
    '.raids-chronicle-item',
    CHRONICLE_PAGE_FALLBACK,
    wideSideLayout,
    chronicleRows.length,
  )
  const queuePageSize = wideSideLayout ? queueFit : QUEUE_PAGE_FALLBACK
  const chroniclePageSize = wideSideLayout ? chronicleFit : CHRONICLE_PAGE_FALLBACK

  const queuePages = Math.max(1, Math.ceil(queueVisibleRows.length / queuePageSize))
  const queuePageSafe = Math.min(queuePage, queuePages - 1)
  const queuePageRows = queueVisibleRows.slice(
    queuePageSafe * queuePageSize,
    (queuePageSafe + 1) * queuePageSize,
  )
  const queueFrom = queueVisibleRows.length ? queuePageSafe * queuePageSize + 1 : 0
  const queueTo = Math.min((queuePageSafe + 1) * queuePageSize, queueVisibleRows.length)

  const chroniclePages = Math.max(1, Math.ceil(chronicleRows.length / chroniclePageSize))
  const chroniclePageSafe = Math.min(chroniclePage, chroniclePages - 1)
  const chroniclePageRows = chronicleRows.slice(
    chroniclePageSafe * chroniclePageSize,
    (chroniclePageSafe + 1) * chroniclePageSize,
  )
  const chronicleFrom = chronicleRows.length
    ? chroniclePageSafe * chroniclePageSize + 1
    : 0
  const chronicleTo = Math.min(
    (chroniclePageSafe + 1) * chroniclePageSize,
    chronicleRows.length,
  )

  useEffect(() => {
    setQueuePage(0)
  }, [queueRange, hideOverdue])

  useEffect(() => {
    setQueuePage((page) => Math.min(page, queuePages - 1))
  }, [queuePages])

  useEffect(() => {
    setChroniclePage(0)
  }, [chronicleTab])

  useEffect(() => {
    setChroniclePage((page) => Math.min(page, chroniclePages - 1))
  }, [chroniclePages])

  /*
   * Дележ высоты правой колонки.
   *
   * Считаем не «примерно по числу записей», а по площади, которую реально
   * просят строки: очередь выше (68 px), хроника ниже (43 px). Поэтому
   * длинная очередь получает больше места, чем короткая хроника, и наоборот.
   * Минимумы в CSS гарантируют хотя бы одну строку плюс шапку и пагинатор.
   */
  const queueGrow = Math.max(1, queueVisibleRows.length) * 68
  const chronicleGrow = Math.max(1, chronicleRows.length) * 43

  const mapCount = bosses.filter((boss) => boss.map?.point).length
  const intervalCount = bosses.filter(
    (boss) =>
      boss.respawn?.type === 'interval' && !queueHiddenSet.has(String(boss.id)),
  ).length
  const nearest = derived.waiting[0] ?? null
  const soonCount = derived.waiting.filter(
    (row) => row.status.window !== null && row.status.window.start <= now + CHRONICLE_HOUR,
  ).length
  const overdueAll = derived.queue.filter((row) => row.status.kind === 'overdue').length

  const resetFilters = () => {
    setFrom(null)
    setTo(null)
    setBand(null)
    setQuery('')
    setOnlyTracked(false)
    setPalka('all')
    setOnlyFavorites(false)
    setOnlyEpic(false)
    setStatusFilter([])
  }

  const toggleStatusFilter = (key: RaidStatusFilter) => {
    setStatusFilter((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    )
  }

  const activeFilterCount =
    (band !== null || from !== null || to !== null ? 1 : 0) +
    (onlyTracked ? 1 : 0) +
    (palka !== 'all' ? 1 : 0) +
    (onlyFavorites ? 1 : 0) +
    (onlyEpic ? 1 : 0) +
    statusFilter.length

  /* Esc закрывает панель фильтров; на телефоне она ведёт себя как шторка. */
  useEscape(() => setFiltersOpen(false))

  const choose = (id: number) => {
    setSelectedId(id)
    centerMapOnBoss(bosses.find((boss) => boss.id === id))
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
  const selectedEpic = selected ? isRaidEpic(selected) : false
  const selectedEpicNext = selected && selectedEpic ? raidEpicNext(selected, now) : null
  const selectedSaSteps = selected ? raidSaSteps(selected.name) : null

  return (
    <section className="view raids-view">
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
              sub={`${Math.max(0, intervalCount - derived.tracked.length)} без данных`}
            />
            <Kpi
              label="Окно возрождения"
              value={derived.open.length}
              sub={`в течение часа: ${soonCount > 0 ? `+${soonCount}` : soonCount} · просрочено: ${overdueAll}`}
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
              value={oursHistory.length}
              sub={oursHistory[0]?.boss.name ?? 'наших убийств нет'}
            />
          </div>

          <div className={`raids-filters${filtersOpen ? ' sheet-open' : ''}`}>
            <div className="raids-filter-row">
              <input
                className="input raids-search"
                type="search"
                placeholder="Поиск по дропу или боссу…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                autoComplete="off"
              />

              <button
                type="button"
                className={`btn raids-filter-toggle${filtersOpen ? ' on' : ''}`}
                aria-expanded={filtersOpen}
                aria-controls="raids-filters"
                onClick={() => setFiltersOpen((value) => !value)}
              >
                {filtersOpen ? 'Скрыть фильтры' : 'Раскрыть фильтры'}
                {activeFilterCount > 0 && <span>{activeFilterCount}</span>}
              </button>

              <div className="raids-filter-active">
                {band && (
                  <button
                    type="button"
                    className="raids-active-chip"
                    title="Убрать фильтр по уровню"
                    onClick={() => setBand(null)}
                  >
                    {data.bands?.find((item) => item.key === band)?.label ?? band}
                    <span aria-hidden="true">×</span>
                  </button>
                )}
                {(from !== null || to !== null) && (
                  <button
                    type="button"
                    className="raids-active-chip"
                    title="Убрать диапазон уровней"
                    onClick={() => {
                      setFrom(null)
                      setTo(null)
                    }}
                  >
                    {from ?? '…'}–{to ?? '…'}
                    <span aria-hidden="true">×</span>
                  </button>
                )}
                {statusFilter.map((key) => {
                  const meta = STATUS_FILTERS.find((item) => item.key === key)
                  if (!meta) return null
                  return (
                    <button
                      key={key}
                      type="button"
                      className="raids-active-chip"
                      title={`Убрать статус «${meta.label}»`}
                      onClick={() => toggleStatusFilter(key)}
                    >
                      {meta.label}
                      <span aria-hidden="true">×</span>
                    </button>
                  )
                })}
                {onlyTracked && (
                  <button
                    type="button"
                    className="raids-active-chip"
                    title="Показывать всех, не только отмеченных"
                    onClick={() => setOnlyTracked(false)}
                  >
                    Есть данные
                    <span aria-hidden="true">×</span>
                  </button>
                )}
                {palka === 'with' && (
                  <button
                    type="button"
                    className="raids-active-chip"
                    title="Убрать фильтр палилки"
                    onClick={() => setPalka('all')}
                  >
                    С палилкой
                    <span aria-hidden="true">×</span>
                  </button>
                )}
                {palka === 'without' && (
                  <button
                    type="button"
                    className="raids-active-chip"
                    title="Убрать фильтр палилки"
                    onClick={() => setPalka('all')}
                  >
                    Без палилки
                    <span aria-hidden="true">×</span>
                  </button>
                )}
                {onlyFavorites && (
                  <button
                    type="button"
                    className="raids-active-chip"
                    title="Показать всех, не только избранных"
                    onClick={() => setOnlyFavorites(false)}
                  >
                    Только избранное
                    <span aria-hidden="true">×</span>
                  </button>
                )}
                {onlyEpic && (
                  <button
                    type="button"
                    className="raids-active-chip"
                    title="Показать всех, не только эпиков"
                    onClick={() => setOnlyEpic(false)}
                  >
                    Только эпики
                    <span aria-hidden="true">×</span>
                  </button>
                )}
                <span className="raids-filter-count">
                  {visible.length} / {bosses.length}
                </span>
                {activeFilterCount > 0 && (
                  <button type="button" className="link-btn" onClick={resetFilters}>
                    сбросить
                  </button>
                )}
              </div>
            </div>

            {filtersOpen && (
              <>
                <button
                  type="button"
                  className="raids-filter-backdrop"
                  aria-label="Закрыть фильтры"
                  onClick={() => setFiltersOpen(false)}
                />
                <div className="raids-filter-sheet" id="raids-filters">
                  <div className="raids-filter-group">
                    <b>Уровень</b>
                    <div className="raids-range">
                      <span>от</span>
                      <input
                        className="input raids-level-input"
                        inputMode="numeric"
                        aria-label="Уровень от"
                        placeholder="—"
                        value={from ?? ''}
                        onChange={(event) => {
                          setFrom(levelOf(event.target.value))
                          setBand(null)
                        }}
                      />
                      <span>до</span>
                      <input
                        className="input raids-level-input"
                        inputMode="numeric"
                        aria-label="Уровень до"
                        placeholder="—"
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
                  </div>

                  <div className="raids-filter-group">
                    <b>Статус</b>
                    {STATUS_FILTERS.map((item) => (
                      <label key={item.key} className="raids-check">
                        <input
                          type="checkbox"
                          checked={statusFilter.includes(item.key)}
                          onChange={() => toggleStatusFilter(item.key)}
                        />
                        {item.label}
                      </label>
                    ))}
                  </div>

                  <div className="raids-filter-group">
                    <b>Данные</b>
                    <label className="raids-check">
                      <input
                        type="checkbox"
                        checked={onlyTracked}
                        onChange={(event) => setOnlyTracked(event.target.checked)}
                      />
                      Есть данные
                    </label>
                    <label className="raids-check">
                      <input
                        type="checkbox"
                        checked={palka === 'with'}
                        onChange={(event) => setPalka(event.target.checked ? 'with' : 'all')}
                      />
                      С палилкой
                    </label>
                    <label className="raids-check">
                      <input
                        type="checkbox"
                        checked={palka === 'without'}
                        onChange={(event) => setPalka(event.target.checked ? 'without' : 'all')}
                      />
                      Без палилки
                    </label>
                  </div>

                  <div className="raids-filter-group">
                    <b>Особые</b>
                    <label className="raids-check">
                      <input
                        type="checkbox"
                        checked={onlyFavorites}
                        onChange={(event) => setOnlyFavorites(event.target.checked)}
                      />
                      Только избранное
                    </label>
                    <label className="raids-check">
                      <input
                        type="checkbox"
                        checked={onlyEpic}
                        onChange={(event) => setOnlyEpic(event.target.checked)}
                      />
                      Только эпики
                    </label>
                  </div>

                  <div className="raids-filter-sheet-foot">
                    <span className="raids-filter-note">
                      Найдено {visible.length} из {bosses.length}
                    </span>
                    <button
                      type="button"
                      className="btn primary"
                      onClick={() => setFiltersOpen(false)}
                    >
                      Показать {visible.length}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          <div
            className="raids-main"
            style={
              sideHeight
                ? ({ '--raids-col-height': `${sideHeight}px` } as CSSProperties)
                : undefined
            }
          >
            <aside className="raids-panel raids-roster">
              <div className="raids-panel-head">
                <b>Ростер боссов</b>
                <span className="raids-accent">{visible.length}</span>
              </div>
              <div className="raids-roster-list">
                {sortedVisible.map((boss) => {
                  const status = derived.statuses.get(boss.id)
                  const isSelected = selected?.id === boss.id
                  const palkaAccount = accounts[String(boss.id)] ?? null
                  const favorite = favoriteSet.has(String(boss.id))
                  const epicNext = isRaidEpic(boss) ? raidEpicNext(boss, now) : null
                  const saSteps = raidSaSteps(boss.name)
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
                          <button
                            type="button"
                            className={`raids-fav${favorite ? ' on' : ''}`}
                            title={
                              canEditParty
                                ? favorite
                                  ? 'Убрать из избранного'
                                  : 'Добавить в избранное'
                                : 'Избранное вносит мастер пати'
                            }
                            aria-label={
                              favorite
                                ? `Убрать из избранного: ${boss.name}`
                                : `Добавить в избранное: ${boss.name}`
                            }
                            aria-pressed={favorite}
                            disabled={!canEditParty}
                            onClick={(event) => {
                              event.stopPropagation()
                              toggleRaidFavorite(boss.id)
                            }}
                            onKeyDown={(event) => event.stopPropagation()}
                          >
                            <StarIcon />
                          </button>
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
                        <span className="raids-row-name">
                          <span className="raids-row-name-text" title={boss.name}>
                            {boss.name}
                          </span>
                          {saSteps && <SaBadge steps={saSteps} />}
                        </span>
                        <span className="raids-row-sub">
                          <i className={`raids-dot ${status?.kind ?? 'unknown'}`} />
                          {epicNext
                            ? `респ ${epicNext.label}`
                            : `${status?.label ?? 'нет данных'} · ${boss.respawn?.text || '—'}`}
                        </span>
                      </span>
                      <span className="raids-quick">
                        <span className="raids-quick-time">
                          {epicNext
                            ? raidDateTime(epicNext.at)
                            : status?.window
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

            <div className="raids-center" ref={centerRef}>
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
                        } as CSSProperties}
                      >
                        <img
                          className="raids-map-img"
                          src={MAP_URL}
                          alt="Карта Lu4: Gamma с названиями локаций"
                          decoding="async"
                          draggable={false}
                        />
                        <div className="raids-map-markers">
                          {markers.map(({ boss, x, y }) => {
                            const status = derived.statuses.get(boss.id)
                            const isSelected = selected?.id === boss.id
                            const epic = isRaidEpic(boss)
                            const epicPhase = epic ? raidEpicPhase(boss, now) : null
                            const epicNext = epic ? raidEpicNext(boss, now) : null
                            const saSteps = raidSaSteps(boss.name)
                            return (
                              <button
                                key={boss.id}
                                type="button"
                                className={`raids-marker ${status?.kind ?? 'unknown'}${epic ? ' epic' : ''}${epicPhase === 'off' ? ' epic-off' : ''}${epicPhase === 'pulse' ? ' epic-pulse' : ''}${isSelected ? ' selected' : ''}`}
                                style={
                                  {
                                    left: `${x}%`,
                                    top: `${y}%`,
                                    '--pulse-delay': `${-((boss.id % 17) * 0.13)}s`,
                                  } as CSSProperties
                                }
                                onClick={() => choose(boss.id)}
                                aria-label={`${boss.name} — ${status?.label ?? 'нет данных'}`}
                              >
                                {epic && (
                                  <>
                                    <span className="raids-epic-halo" aria-hidden="true" />
                                    <CrownIcon />
                                    <span className="raids-epic-dot" aria-hidden="true" />
                                  </>
                                )}
                                {saSteps && <SaCrystal steps={saSteps} />}
                                <span className="raids-marker-tip">
                                  <b>{boss.name}</b>
                                  <small>
                                    Lv. {boss.level ?? '—'}
                                    {boss.type ? ` · ${boss.type}` : ''}
                                  </small>
                                  <small>{status?.label ?? 'нет данных'}</small>
                                  {status?.window && (
                                    <small>{raidWindowLabel(status.window)}</small>
                                  )}
                                  {epicNext && <small>Эпик · респ {epicNext.label}</small>}
                                </span>
                                {isSelected && epicNext && (
                                  <span className="raids-map-tag">
                                    Эпик · респ {epicNext.label}
                                  </span>
                                )}
                                {isSelected && !epicNext && status?.window && (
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
                    <span className="waiting" title="Данные есть, но окно респа ещё не началось">
                      <i /> Ожидание
                    </span>
                    <span className="open" title="Диапазон респа начался и ещё не закончился">
                      <i /> Окно возрождения
                    </span>
                    <span className="overdue" title="Респ прошёл, окно закрылось">
                      <i /> Просрочено
                    </span>
                    <span className="epic" title="Фиксированный респ, время по расписанию">
                      <i /> Эпик
                    </span>
                    <span className="untracked" title="Нет отметки о респе">
                      <i /> Нет данных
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
                  <div className="raids-card-hero">
                    <RaidImage
                      src={selected.image ?? selected.icon}
                      name={selected.name}
                      className="raids-card-hero-img"
                    />
                    <div className="raids-card-hero-body">
                      <div className="raids-kicker">
                        <span className="raids-level">Lv. {selected.level ?? '—'}</span>
                        {selected.type && <span className="chip">{selected.type}</span>}
                        {selected.band?.label && (
                          <span className="chip subtle">{selected.band.label}</span>
                        )}
                        {selectedEpic && <span className="chip raids-epic-chip">Эпик</span>}
                      </div>
                      <h2>
                        {selected.name}
                        {selectedSaSteps && <SaBadge steps={selectedSaSteps} large />}
                      </h2>
                      <div className="raids-sub">{selected.section}</div>
                    </div>
                    <div className="raids-hero-side">
                      <div className="raids-hero-stats" aria-label="Характеристики босса">
                        {STATS.map((stat) => (
                          <span key={stat.key} className="raids-stat">
                            <small>{stat.label}</small>
                            <b>{statLabel(selected.stats?.[stat.key])}</b>
                          </span>
                        ))}
                      </div>
                      <div className="raids-actions raids-hero-actions">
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

                  <div className="raids-card-tabs" role="tablist" aria-label="Разделы карточки">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={cardTab === 'respawn'}
                      className={cardTab === 'respawn' ? 'on' : ''}
                      onClick={() => setCardTab('respawn')}
                    >
                      Респаун
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={cardTab === 'history'}
                      className={cardTab === 'history' ? 'on' : ''}
                      onClick={() => setCardTab('history')}
                    >
                      История <span>{bossKills.length}</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={cardTab === 'drops'}
                      className={cardTab === 'drops' ? 'on' : ''}
                      onClick={() => setCardTab('drops')}
                    >
                      Дроп <span>{selected.drops?.uniqueCount ?? 0}</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={cardTab === 'skills'}
                      className={cardTab === 'skills' ? 'on' : ''}
                      onClick={() => setCardTab('skills')}
                    >
                      Умения <span>{(selected.skills ?? []).length}</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={cardTab === 'about'}
                      className={cardTab === 'about' ? 'on' : ''}
                      onClick={() => setCardTab('about')}
                    >
                      Описание
                    </button>
                  </div>

                  <div className="raids-card-tabbody" role="tabpanel">
                    {cardTab === 'respawn' && (
                      <div className="raids-card-grid">
                        <div className="raids-card-col">
                          <div className="raids-label">
                            Респаун <span>{selected.respawn?.text || 'неизвестен'}</span>
                          </div>
                          <div className="raids-respawn">
                            <span className={`raids-status ${selectedStatus?.kind ?? 'unknown'}`}>
                              {selectedStatus?.label ?? 'нет данных'}
                            </span>
                            {selectedStatus?.window ? (
                              <span className="raids-window">
                                окно <b>{raidWindowLabel(selectedStatus.window)}</b>{' '}
                                {raidWindowDay(selectedStatus.window)}
                              </span>
                            ) : selectedEpicNext ? (
                              <span className="raids-window">
                                респ <b>{selectedEpicNext.label}</b>
                              </span>
                            ) : (
                              <span className="raids-window">
                                {selected.respawn?.type === 'interval'
                                  ? 'отметьте убийство, чтобы увидеть окно'
                                  : 'время не рассчитывается'}
                              </span>
                            )}
                          </div>
                          {selectedStatus && raidIsPotential(selectedStatus) && (
                            <p className="raids-potential-note">
                              Окно пересчитано: это потенциальный респ, а не точный диапазон.
                            </p>
                          )}

                          {queueHiddenSet.has(String(selected.id)) && (
                            <p className="raids-queue-hidden-note">
                              Босс убран из очереди респауна. История убийств сохранена.
                              {canEditParty && (
                                <button
                                  type="button"
                                  className="link-btn"
                                  onClick={() => setRaidQueueHidden(selected.id, false)}
                                >
                                  вернуть в очередь
                                </button>
                              )}
                            </p>
                          )}

                          {bossKills.length > 0 && (
                            <div className="raids-kill-log">
                              <span>последние:</span>
                              {[...bossKills]
                                .slice(-3)
                                .reverse()
                                .map((kill) => (
                                  <b key={kill.ts}>{raidDateTime(Date.parse(kill.ts))}</b>
                                ))}
                              <button
                                type="button"
                                className="link-btn"
                                onClick={() => setCardTab('history')}
                              >
                                вся история · {bossKills.length}
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="raids-card-col">
                          <div className="raids-label">
                            Аккаунт палилки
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

                          {selectedEpic && (
                            <>
                              <div className="raids-label raids-label-gap">Расписание</div>
                              <p className="raids-note">
                                {selectedEpicNext
                                  ? `Ближайший респ: ${selectedEpicNext.label}.`
                                  : 'Ближайший респ по расписанию не рассчитан.'}
                              </p>
                            </>
                          )}
                        </div>
                      </div>
                    )}

                    {cardTab === 'history' && (
                      <div className="raids-tab-section">
                        <div className="raids-label">
                          История убийств <span>{bossKills.length}</span>
                        </div>
                        {bossKills.length === 0 ? (
                          <div className="raids-chronicle-empty">
                            У этого босса ещё нет отметок. История появится после первого
                            убийства.
                          </div>
                        ) : (
                          <div className="raids-boss-history">
                            {[...bossKills].reverse().map((kill) => {
                              const ts = Date.parse(kill.ts)
                              const own = kill.ours === true
                              const drops = own ? raidKillDrops(kill) : []
                              return (
                                <div
                                  key={kill.ts}
                                  className={`raids-boss-history-row${own ? ' ours' : ''}`}
                                  title={
                                    own
                                      ? `Наше убийство${drops.length ? ` · ${dropLine(drops, 8)}` : ' · без дропа'}`
                                      : 'Запись хроники'
                                  }
                                >
                                  <span className="raids-boss-history-date">
                                    {raidDateTime(ts)}
                                  </span>
                                  <span className="raids-boss-history-kind">
                                    {own
                                      ? drops.length
                                        ? `наше · ${drops.length} ${plural(drops.length, 'предмет', 'предмета', 'предметов')}`
                                        : 'наше · без дропа'
                                      : 'запись хроники'}
                                  </span>
                                  <DropStrip drops={drops} max={8} />
                                  <span className="raids-chronicle-actions">
                                    <button
                                      type="button"
                                      className={`raids-icon-btn ours${own ? ' on' : ''}`}
                                      title={
                                        own
                                          ? 'Изменить отметку «убит нами» и дроп'
                                          : 'Убит нами — указать дроп'
                                      }
                                      aria-label={`Убит нами: ${selected.name}`}
                                      aria-pressed={own}
                                      disabled={!canEditParty}
                                      onClick={() => setOursKill({ boss: selected, kill })}
                                    >
                                      <TrophyIcon />
                                    </button>
                                    <button
                                      type="button"
                                      className="raids-icon-btn del"
                                      title="Удалить отметку"
                                      aria-label={`Удалить отметку: ${selected.name}`}
                                      disabled={!canEditParty}
                                      onClick={() => setKillToDelete({ boss: selected, kill })}
                                    >
                                      ×
                                    </button>
                                  </span>
                                </div>
                              )
                            })}
                          </div>
                        )}
                        <p className="raids-note raids-history-note">
                          Убрать босса из очереди можно кнопкой × в очереди — история
                          убийств при этом останется.
                        </p>
                      </div>
                    )}

                    {cardTab === 'drops' && (
                      <div className="raids-tab-section">
                        <div className="raids-label">
                          Дроп <span>{selected.drops?.uniqueCount ?? 0}</span>
                        </div>
                        <Drops groups={selected.drops?.groups} />
                      </div>
                    )}

                    {cardTab === 'skills' && (
                      <div className="raids-tab-section">
                        <div className="raids-label">
                          Умения <span>{(selected.skills ?? []).length}</span>
                        </div>
                        <Skills boss={selected} />
                      </div>
                    )}

                    {cardTab === 'about' && (
                      <div className="raids-tab-section raids-about">
                        {selected.description ? (
                          <p className="raids-about-text">{selected.description}</p>
                        ) : (
                          <p className="raids-note">Описание в справочнике не указано.</p>
                        )}
                        {selectedSaSteps && (
                          <div className="raids-sa-info">
                            <div className="raids-label">
                              SA · прокачка Soul Crystal
                            </div>
                            <p className="raids-note">
                              Шанс повысить уровень Soul Crystal при убийстве босса.
                            </p>
                            <div className="raids-sa-list">
                              {selectedSaSteps.map((step) => (
                                <div
                                  className="raids-sa-row"
                                  key={`${step.from}-${step.to}`}
                                >
                                  <b className="raids-sa-level">
                                    {step.from} → {step.to}
                                  </b>
                                  <span className="raids-sa-chance">
                                    {raidSaChanceLabel(step.chance)}
                                  </span>
                                  <span className="raids-sa-cond">
                                    {RAID_SA_CONDITION_LABEL[step.condition]}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        <div className="raids-about-facts">
                          <span>
                            <small>Раздел</small>
                            <b>{selected.section || '—'}</b>
                          </span>
                          <span>
                            <small>Тип</small>
                            <b>{selected.type || '—'}</b>
                          </span>
                          <span>
                            <small>Уровень</small>
                            <b>
                              {selected.level ?? '—'}
                              {selected.band?.label ? ` · ${selected.band.label}` : ''}
                            </b>
                          </span>
                          <span>
                            <small>Респаун</small>
                            <b>{selected.respawn?.text || '—'}</b>
                          </span>
                          {selectedEpic && (
                            <span>
                              <small>Ближайший респ</small>
                              <b>{selectedEpicNext?.label ?? '—'}</b>
                            </span>
                          )}
                          <span>
                            <small>Дроп</small>
                            <b>{selected.drops?.uniqueCount ?? 0} предметов</b>
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </section>
            </div>

            <aside className={`raids-panel raids-queue${queueOpen ? '' : ' queue-collapsed'}`}>
              <div className="raids-panel-head">
                <b>Очередь респауна</b>
                <div className="raids-map-tools">
                  {derived.recalc.length > 0 && (
                    <button
                      type="button"
                      className="raids-tool raids-recalc"
                      title="Пересчитать просроченные окна на следующий цикл"
                      aria-label="Пересчитать просроченные окна"
                      onClick={() =>
                        recalcRaidWindows(derived.recalc.map((row) => row.boss.id))
                      }
                    >
                      <RecalcIcon />
                      {derived.recalc.length > 1 && <span>{derived.recalc.length}</span>}
                    </button>
                  )}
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
                <div
                  className="raids-queue-main"
                  style={wideSideLayout ? { flexGrow: queueGrow } : undefined}
                >
                  <div className="raids-timeline">
                    <div className="raids-tl-tabs" role="tablist" aria-label="Масштаб очереди">
                      {RAID_QUEUE_RANGES.map((meta) => (
                        <button
                          key={meta.key}
                          type="button"
                          role="tab"
                          aria-selected={queueRange === meta.key}
                          className={queueRange === meta.key ? 'on' : ''}
                          title={`${meta.label}: ${rangeCounts[meta.key]} ${plural(
                            rangeCounts[meta.key],
                            'окно',
                            'окна',
                            'окон',
                          )} впереди`}
                          onClick={() => setQueueRange(meta.key)}
                        >
                          {meta.short} <span>{rangeCounts[meta.key]}</span>
                        </button>
                      ))}
                    </div>

                    <div className="raids-tl-axis" aria-hidden="true">
                      {timelineTicks.map((tick, index) => {
                        const left = ((tick.at - now) / timelineSpan) * 100
                        const edge =
                          index === 0 ? ' start' : left > 90 ? ' end' : ''
                        const showDay =
                          index === 0 || timelineTicks[index - 1]?.day !== tick.day
                        return (
                          <span
                            key={tick.at}
                            className={`raids-tl-tick${tick.now ? ' now' : ''}${edge}`}
                            style={{ left: `${left}%` }}
                          >
                            <small>{showDay ? tick.day : '\u00a0'}</small>
                            <b>{tick.time}</b>
                          </span>
                        )
                      })}
                    </div>

                    <div
                      className="raids-track"
                      style={{ height: `${Math.max(46, 12 + timelineBars.lanes * 11)}px` }}
                    >
                      {timelineTicks.map((tick) =>
                        tick.now ? null : (
                          <span
                            key={tick.at}
                            className="raids-tl-line"
                            style={{ left: `${((tick.at - now) / timelineSpan) * 100}%` }}
                          />
                        ),
                      )}
                      {timelineBars.bars.map((bar) => {
                        const potential = raidIsPotential(bar.status)
                        return (
                          <button
                            key={bar.boss.id}
                            type="button"
                            className={`raids-bar ${bar.status.kind}${potential ? ' potential' : ''}${selected?.id === bar.boss.id ? ' selected' : ''}`}
                            style={{
                              left: `${bar.left}%`,
                              width: `${bar.width}%`,
                              top: `${5 + bar.lane * 11}px`,
                            }}
                            title={`${bar.boss.name} · ${raidWindowLabel(bar.status.window)}${potential ? ' · потенциальный респ после пересчёта' : ''}`}
                            aria-label={`${bar.boss.name}: ${raidWindowLabel(bar.status.window)}`}
                            onClick={() => choose(bar.boss.id)}
                          >
                            {potential && <span className="raids-bar-mark">≈</span>}
                          </button>
                        )
                      })}
                      <span className="raids-now" />
                    </div>

                    <div className="raids-tl-foot">
                      <span>
                        {RAID_QUEUE_RANGES.find((item) => item.key === queueRange)?.label ??
                          'Всё время'}
                      </span>
                      {overdueCount > 0 && (
                        <span className="raids-tl-due-wrap">
                          <span className="raids-tl-due">просрочено: {overdueCount}</span>
                          <label className="raids-overdue-toggle">
                            <input
                              type="checkbox"
                              checked={hideOverdue}
                              onChange={(event) => setHideOverdue(event.target.checked)}
                            />
                            убрать просроченные
                          </label>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="raids-queue-list" ref={queueListRef}>
                    {queueVisibleRows.length ? (
                      queuePageRows.map(({ boss, status }) => {
                        const potential = raidIsPotential(status)
                        const saSteps = raidSaSteps(boss.name)
                        return (
                          <div
                            key={boss.id}
                            className={`raids-qitem${potential ? ' potential' : ''}`}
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
                              <span className="raids-qname-title">
                                {saSteps && <SaBadge steps={saSteps} />}
                                <b>{boss.name}</b>
                              </span>
                              <small>
                                Lv. {boss.level ?? '—'} · {respawnShort(boss)}
                                {potential && (
                                  <i
                                    className="raids-qpotential"
                                    title="Потенциальный респ после пересчёта: окно приблизительное"
                                  >
                                    потенц. респ
                                  </i>
                                )}
                              </small>
                            </span>
                            <span className="raids-qtime">
                              <b>
                                {potential && '≈ '}
                                {status.window ? raidWindowLabel(status.window) : '—'}
                              </b>
                              <small>{status.short}</small>
                            </span>
                            <span className="raids-qactions">
                              <button
                                type="button"
                                className="raids-icon-btn del"
                                title="Убрать из очереди"
                                aria-label={`Убрать из очереди: ${boss.name}`}
                                disabled={!canEditParty}
                                onClick={(event) => {
                                  event.stopPropagation()
                                  setRaidQueueHidden(boss.id, true)
                                }}
                                onKeyDown={(event) => event.stopPropagation()}
                              >
                                ×
                              </button>
                            </span>
                          </div>
                        )
                      })
                    ) : (
                      <div className="raids-qempty">
                        {hideOverdue && overdueCount > 0
                          ? 'Все окна в этом масштабе просрочены и скрыты фильтром.'
                          : 'В этом масштабе окон нет.'}
                        <br />
                        Выберите «Все» или поставьте прицел в ростре.
                      </div>
                    )}
                  </div>

                  <RaidsPager
                    page={queuePageSafe}
                    pages={queuePages}
                    total={queueVisibleRows.length}
                    from={queueFrom}
                    to={queueTo}
                    label="Страницы очереди респауна"
                    onChange={setQueuePage}
                  />

                  <div className="raids-hint">
                    Просроченные остаются в списке при любом масштабе. Полоса с «≈» и
                    пометкой «потенц.» — респ после пересчёта, а не точное окно.
                    Пересчитать можно кнопкой в шапке.
                  </div>
                </div>
              )}

              <div
                className="raids-chronicle"
                style={wideSideLayout ? { flexGrow: chronicleGrow } : undefined}
              >
                <div className="raids-chronicle-head">
                  <div className="raids-chronicle-tabs" role="tablist" aria-label="Хроника">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={chronicleTab === 'all'}
                      className={chronicleTab === 'all' ? 'on' : ''}
                      onClick={() => setChronicleTab('all')}
                    >
                      Хроника <span>{history.length}</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={chronicleTab === 'ours'}
                      className={chronicleTab === 'ours' ? 'on' : ''}
                      onClick={() => setChronicleTab('ours')}
                    >
                      Наши убийства <span>{oursHistory.length}</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    className="raids-chronicle-all"
                    onClick={() => setChronicleOpen(true)}
                    title="Показать все записи хроники"
                  >
                    Все хроника
                  </button>
                </div>
                <div className="raids-chronicle-list" ref={chronicleListRef}>
                  {chronicleRows.length ? (
                    chroniclePageRows.map(({ boss, ts, kill, ours, drops }) => {
                      const saSteps = raidSaSteps(boss.name)
                      return (
                      <div
                        key={boss.id}
                        className={`raids-chronicle-item${ours ? ' ours' : ''}`}
                        role="button"
                        tabIndex={0}
                        title={
                          ours
                            ? `${boss.name} · наш дроп: ${
                                drops.length ? dropLine(drops, 8) : 'без дропа'
                              }`
                            : undefined
                        }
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
                          <span className="raids-chron-title">
                            {saSteps && <SaBadge steps={saSteps} />}
                            <b title={boss.name}>{boss.name}</b>
                          </span>
                          <small>
                            Lv. {boss.level ?? '—'}
                            {ours
                              ? drops.length
                                ? ' · есть дроп'
                                : ' · без дропа'
                              : ''}
                          </small>
                        </span>
                        <span className="raids-chronicle-date">{raidDateTime(ts)}</span>
                        <DropStrip drops={drops} />
                        <span className="raids-chronicle-actions">
                          <button
                            type="button"
                            className={`raids-icon-btn ours${ours ? ' on' : ''}`}
                            title={
                              ours
                                ? 'Изменить отметку «убит нами» и дроп'
                                : 'Убит нами — указать дроп'
                            }
                            aria-label={`Убит нами: ${boss.name}`}
                            aria-pressed={ours}
                            disabled={!canEditParty}
                            onClick={(event) => {
                              event.stopPropagation()
                              setOursKill({ boss, kill })
                            }}
                            onKeyDown={(event) => event.stopPropagation()}
                          >
                            <TrophyIcon />
                          </button>
                          <button
                            type="button"
                            className="raids-icon-btn del"
                            title="Удалить последнюю отметку"
                            aria-label={`Удалить последнюю отметку: ${boss.name}`}
                            disabled={!canEditParty}
                            onClick={(event) => {
                              event.stopPropagation()
                              setKillToDelete({ boss, kill })
                            }}
                            onKeyDown={(event) => event.stopPropagation()}
                          >
                            ×
                          </button>
                        </span>
                      </div>
                      )
                    })
                  ) : (
                    <div className="raids-chronicle-empty">
                      {chronicleTab === 'ours'
                        ? 'Наших убийств пока нет. Отметьте кубком дроп в хронике.'
                        : 'Пока никого не убили. Отметки появятся здесь.'}
                    </div>
                  )}
                </div>
                <RaidsPager
                  page={chroniclePageSafe}
                  pages={chroniclePages}
                  total={chronicleRows.length}
                  from={chronicleFrom}
                  to={chronicleTo}
                  label="Страницы хроники"
                  onChange={setChroniclePage}
                />
              </div>
            </aside>
          </div>
        </>
      )}

      {chronicleOpen && (
        <ChronicleModal
          all={history}
          ours={oursHistory}
          bands={data?.bands ?? []}
          canEdit={canEditParty}
          initialTab={chronicleTab}
          onChoose={choose}
          /*
           * Редактор дропа и подтверждение удаления открываются поверх
           * хроники: после «Сохранить», «Отмена» или удаления человек
           * возвращается к тому же списку с фильтрами и страницей.
           */
          suspended={Boolean(oursKill || killToDelete || oursToClear)}
          onMarkOurs={(record) => {
            setOursKill({ boss: record.boss, kill: record.kill })
          }}
          onDelete={(record) => {
            setKillToDelete({ boss: record.boss, kill: record.kill })
          }}
          onClose={() => setChronicleOpen(false)}
        />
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
      {oursKill && (
        <OursModal
          boss={oursKill.boss}
          kill={oursKill.kill}
          onClose={() => setOursKill(null)}
          onClear={() => {
            setOursToClear(oursKill)
            setOursKill(null)
          }}
        />
      )}
      {killToDelete && (
        <ConfirmModal
          заголовок={`Удалить отметку «${killToDelete.boss.name}» от ${raidDateTime(
            Date.parse(killToDelete.kill.ts),
          )}?`}
          текст="Эта отметка исчезнет из хроники. Если она последняя, окно респауна пересчитается по предыдущей отметке или пропадёт."
          кнопка="Удалить отметку"
          пауза={0}
          onConfirm={() => {
            removeRaidKillAt(killToDelete.boss.id, killToDelete.kill.ts)
            setKillToDelete(null)
          }}
          onCancel={() => setKillToDelete(null)}
        />
      )}
      {oursToClear && (
        <ConfirmModal
          заголовок={`Снять отметку «${oursToClear.boss.name}»?`}
          текст="Запись останется в хронике, но перестанет считаться нашей: дроп исчезнет, убийство уйдёт из «Наших убийств» и KPI «Убито РБ»."
          кнопка="Снять отметку"
          пауза={0}
          onConfirm={() => {
            clearRaidKillOurs(oursToClear.boss.id, oursToClear.kill.ts)
            setOursToClear(null)
          }}
          onCancel={() => setOursToClear(null)}
        />
      )}
    </section>
  )
}
