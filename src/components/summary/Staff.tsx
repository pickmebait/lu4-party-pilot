import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  основнаяГотовность,
  следующийПрайм,
  снаряжение,
  type АвтолутСводка,
  type ОсновнаяСводка,
  type ПремиумСводка,
  type Явка,
} from '@/lib/analytics'
import { useAccess } from '@/lib/access'
import { hideAttention, isAttentionHidden, useAttentionHides } from '@/lib/attentionHides'
import type { CatalogApi } from '@/lib/catalog'
import { isMarked, toggleChecklist, useChecklistMarks } from '@/lib/checklistSession'
import { eventsOn, eventTitle, eventWindow } from '@/lib/l2events'
import {
  lastRaidKill,
  raidClock,
  raidQueueOrder,
  raidStatus,
  raidWindowHitsPrime,
  raidWindowLabel,
  useRaids,
  type RaidBoss,
  type RaidStatus,
} from '@/lib/raids'
import { gearScoresForChar } from '@/lib/gear-score'
import {
  РОЛИ,
  РОЛЬ_ПОДПИСЬ,
  roleOfClass,
  составПоРолям,
  найтиРоль as найтиРольНорматива,
  type Роль,
} from '@/lib/roles'
import {
  ДНИ_НЕДЕЛИ,
  addDays,
  daysAround,
  formatDay,
  formatMinutes,
  formatWeekday,
  isoKey,
  parseKey,
  primeOf,
} from '@/lib/schedule'
import { dayShiftBetween, formatZoneWindow, instantOfWallTime, PARTY_TIME_ZONE, userWindow } from '@/lib/timezone'
import { AFFILIATIONS, affiliationLabel, type Affiliation, type Char, type CharTag, type Db } from '@/types'
import { plural } from '@/lib/util'
import {
  деньСловами,
  доСобытия,
  дробь,
  длительность,
  сдвигДня,
} from './format'
import type { СобытиеОси } from './model'
import { Kpi, ОсьПрайма, Повод } from './bits'
import { собратьВнимание, type ПоводВнимания } from './attention'
import { SegPill } from '../SegPill'
import { ChecklistModal } from '../ChecklistModal'
import { ПлашкаТега } from '../CharTag'

/* ------------------------------------------------------------- «Штаб» */

/*
 * На сервере раскладка всё равно не считается, а useLayoutEffect в SSR только
 * ругается в консоль. В браузере остаётся именно он: высоту списка надо
 * посчитать до первой отрисовки, иначе строки моргнут и прыгнут.
 */
const useПередОтрисовкой = typeof window === 'undefined' ? useEffect : useLayoutEffect

/**
 * Список поводов с прокруткой после N строк.
 *
 * Высоту считаем по самим строкам, а не по среднему размеру: тексты разной
 * длины, и на узком экране одна строка занимает две, а другая три.
 * Фиксированная высота обрезала бы четвёртую строку посередине или
 * показывала пятую, когда лимит — четыре.
 */
function СписокПоводов({
  scope,
  rows,
  поводы,
  скрыть,
}: {
  scope: 'me' | 'party'
  rows: number
  поводы: ПоводВнимания[]
  скрыть?: (повод: ПоводВнимания) => void
}) {
  const список = useRef<HTMLDivElement>(null)
  const [высота, setВысота] = useState<number | null>(null)

  useПередОтрисовкой(() => {
    const узел = список.current
    if (!узел) return

    const измерить = () => {
      const строки = [...узел.children] as HTMLElement[]
      if (строки.length <= rows) {
        setВысота(null)
        return
      }
      const зазор = parseFloat(getComputedStyle(узел).rowGap) || 0
      let сумма = 0
      for (let i = 0; i < rows; i++) {
        сумма += строки[i]?.getBoundingClientRect().height ?? 0
      }
      setВысота(Math.ceil(сумма + зазор * (rows - 1)))
    }

    измерить()

    if (typeof ResizeObserver === 'undefined') return
    const наблюдатель = new ResizeObserver(измерить)
    for (const строка of узел.children) наблюдатель.observe(строка)
    наблюдатель.observe(узел)
    return () => наблюдатель.disconnect()
  }, [rows, поводы.length])

  return (
    <div
      ref={список}
      className={`dash-att-list ${scope}`}
      data-rows={rows}
      style={высота !== null ? { maxHeight: `${высота}px` } : undefined}
    >
      {поводы.map((повод) => (
        <Повод
          key={повод.id}
          tag={повод.tag}
          tone={повод.tone}
          scope={повод.scope}
          title={повод.title}
          count={повод.count}
          onHide={повод.hide && скрыть ? () => скрыть(повод) : undefined}
          hideTitle={
            повод.hide === 'today'
              ? 'Скрыть до конца дня'
              : повод.hide === 'five-days'
                ? 'Скрыть на 5 дней'
                : undefined
          }
        >
          {повод.note}
        </Повод>
      ))}
    </div>
  )
}

/* ---------------------------------------------------- лента респавнов */

type СтрокаРеспавна = {
  boss: RaidBoss
  status: RaidStatus
}

/**
 * Карточка ближайшего окна: имя, время, статус и уровень.
 *
 * Это вариант B «Ленты респавнов»: одна карточка отвечает на вопрос «кто,
 * когда и насколько скоро» без наведения на шкалу. Открытое окно получает
 * зелёный акцент, ожидание остаётся золотым.
 */
function КарточкаРеспавна({ boss, status }: СтрокаРеспавна) {
  const окно = status.window
  if (!окно) return null

  const открыто = status.kind === 'open'
  const подпись = raidWindowLabel(окно)

  return (
    <article className={`raid-qcard${открыто ? ' open' : ''}`}>
      <div className="raid-qcard-top">
        <i className="raid-qcard-dot" aria-hidden="true" />
        <span className="raid-qcard-name" title={boss.name}>
          {boss.name}
        </span>
        <span className="raid-qcard-lv">{boss.level ?? '—'}</span>
      </div>
      <div className="raid-qcard-window" title={подпись}>
        {подпись}
      </div>
      <div className="raid-qcard-meta">
        <span>{открыто ? <b>открыто</b> : status.short}</span>
        <span>{открыто ? `до ${raidClock(окно.end)}` : boss.level ? `Lv. ${boss.level}` : '—'}</span>
      </div>
    </article>
  )
}

/** Строка сводной карточки «Ещё N»: короткое имя и начало окна. */
function СледующееОкно({ boss, status }: СтрокаРеспавна) {
  const окно = status.window
  if (!окно) return null

  return (
    <span className="raid-qmore-row">
      <b title={boss.name}>{boss.name}</b>
      <span title={raidWindowLabel(окно)}>{raidClock(окно.start)}</span>
    </span>
  )
}

/**
 * «Респавны рядом» — лента из трёх ближайших карточек и сводной.
 *
 * Очередь строится по тем же правилам, что в «Рейдах»: просроченные идут
 * в подпись под лентой, открытые и будущие — в карточки. Если отметок нет,
 * блок не исчезает совсем: короткая строка объясняет, откуда возьмутся окна.
 */
function ЛентаРеспавнов({
  db,
  сейчас,
  прайм,
  onOpenRaids,
}: {
  db: Db
  сейчас: Date
  /** Окно следующего прайма в абсолютных моментах; null — прайма нет. */
  прайм: { start: number; end: number } | null
  onOpenRaids?: () => void
}) {
  const естьОтметки = useMemo(
    () => Object.keys(db.raids.kills).length > 0,
    [db.raids.kills],
  )
  const { data, loading, error } = useRaids(естьОтметки)
  const теперь = сейчас.getTime()
  const скрытые = useMemo(
    () => new Set(db.raids.queueHidden),
    [db.raids.queueHidden],
  )

  const очереди = useMemo(() => {
    const bosses = data?.bosses ?? []
    const строки: СтрокаРеспавна[] = []
    for (const boss of bosses) {
      if (boss.respawn?.type !== 'interval') continue
      if (скрытые.has(String(boss.id))) continue
      const kill = lastRaidKill(db.raids.kills[String(boss.id)])
      if (!kill) continue
      const ts = Date.parse(kill.ts)
      if (!Number.isFinite(ts)) continue
      const cycles = 1 + Math.max(0, Math.trunc(kill.recalc ?? 0))
      const status = raidStatus(boss, ts, теперь, cycles)
      if (status.window) строки.push({ boss, status })
    }

    const ordered = raidQueueOrder(строки)
    return {
      open: ordered.filter((row) => row.status.kind === 'open'),
      waiting: ordered.filter((row) => row.status.kind === 'waiting'),
      overdue: ordered.filter((row) => row.status.kind === 'overdue'),
    }
  }, [data, db.raids.kills, скрытые, теперь])

  const будущие = [...очереди.open, ...очереди.waiting]
  const вПрайм = будущие.filter((row) => raidWindowHitsPrime(row.status.window, прайм)).length
  const карточки = будущие.slice(0, 3)
  const остальные = будущие.slice(3)
  const всего = будущие.length + очереди.overdue.length
  const ссылка = onOpenRaids ? (
    <button className="raid-link" type="button" onClick={onOpenRaids}>
      Все рейды →
    </button>
  ) : null

  return (
    <div className="raid-strip">
      <div className="raid-strip-head">
        <span className="raid-block-title">
          <span className="raid-radar" aria-hidden="true" />
          Респавны рядом
        </span>
        {всего > 0 && !loading && !error && (
          <span className="raid-chips">
            {очереди.open.length > 0 && (
              <span className="raid-chip open">
                <i aria-hidden="true" />
                {очереди.open.length} открыто
              </span>
            )}
            {очереди.waiting.length > 0 && (
              <span className="raid-chip wait">
                <i aria-hidden="true" />
                {очереди.waiting.length} скоро
              </span>
            )}
            {очереди.overdue.length > 0 && (
              <span className="raid-chip late">
                <i aria-hidden="true" />
                {очереди.overdue.length} просрочено
              </span>
            )}
            {прайм && (
              <span
                className="raid-chip prime"
                title="Окна респауна, попадающие в следующий прайм"
              >
                <i aria-hidden="true" />
                {вПрайм} в прайм
              </span>
            )}
          </span>
        )}
      </div>

      {loading && !data ? (
        <div className="raid-strip-empty">
          <span>Считаем окна респауна…</span>
        </div>
      ) : error ? (
        <div className="raid-strip-empty">
          <span>Окна респауна сейчас недоступны.</span>
          {ссылка}
        </div>
      ) : всего === 0 ? (
        <div className="raid-strip-empty">
          <span>Отметьте убийство в «Рейдах» — здесь появятся ближайшие окна.</span>
          {ссылка}
        </div>
      ) : (
        <>
          {будущие.length > 0 && (
            <div className="raid-cards">
              {карточки.map(({ boss, status }) => (
                <КарточкаРеспавна key={boss.id} boss={boss} status={status} />
              ))}
              {остальные.length > 0 && (
                <article className="raid-qmore">
                  <span className="raid-qmore-title">Ещё {остальные.length}</span>
                  {остальные.slice(0, 2).map(({ boss, status }) => (
                    <СледующееОкно key={boss.id} boss={boss} status={status} />
                  ))}
                </article>
              )}
            </div>
          )}
          <div className="raid-strip-foot">
            {очереди.overdue.length > 0 ? (
              <span>
                Просрочено: <b>{очереди.overdue[0].boss.name}</b> ·{' '}
                {raidWindowLabel(очереди.overdue[0].status.window)}
              </span>
            ) : (
              <span className="raid-strip-note">Окна по отметкам убийств</span>
            )}
            {очереди.overdue.length > 1 && (
              <span className="raid-strip-more">и ещё {очереди.overdue.length - 1}</span>
            )}
            {ссылка}
          </div>
        </>
      )}
    </div>
  )
}

/* ---------------------------------------------------- «Паспорт пати» */

/*
 * Карточка «Кто в пати» повторяет мок-вариант C: пять равных плиток ролей,
 * плотная ведомость по принадлежностям и блок «Заменит основу».
 *
 * Замены считаются по правилам варианта C:
 *  - заменить можно только основу персонажа из «Состава»;
 *  - «Состав» не может заменять другую основу;
 *  - источник — только персонаж из «Десятки» или «Окна»: его основа
 *    (любого уровня) или саб той же роли, но саб — только 75-го уровня;
 *  - саб саба не заменяет, владелец сам себя не заменяет.
 */

const SUB_MIN_LEVEL = 75
const REP_LIMIT = 2
const LEVEL_SCALE = 75
const GS_SCALE = 2000

const МЕСТО_СОСТАВ = affiliationLabel('roster')
const МЕСТО_ДЕСЯТКА = affiliationLabel('decade')
const МЕСТО_ОКНО = affiliationLabel('window')
const НАПРАВЛЕНИЕ_ЗАМЕН = `${МЕСТО_ДЕСЯТКА}/${МЕСТО_ОКНО} → ${МЕСТО_СОСТАВ}`
const ИСТОЧНИКИ_РОД = 'Окна и Десятки'
const ЗАМЕТКА_ИСТОЧНИК = `${НАПРАВЛЕНИЕ_ЗАМЕН}: основа или саб 75`
const ЗАМЕТКА_75 = `только замены 75 · ${НАПРАВЛЕНИЕ_ЗАМЕН}`
const ЗАМЕТКА_ПУСТО = 'кандидатов из Окна и Десятки нет'

type КлючРоли = 'tank' | 'heal' | 'bard' | 'buff' | 'dd' | 'none'

const КЛЮЧ_РОЛИ: Record<Роль, КлючРоли> = {
  танк: 'tank',
  хил: 'heal',
  бард: 'bard',
  баф: 'buff',
  ДД: 'dd',
  'без роли': 'none',
}

const РОЛИ_ПАСПОРТА: readonly Роль[] = РОЛИ.filter((р) => р !== 'без роли')

const ИКОНКИ_РОЛЕЙ: Record<КлючРоли, ReactNode> = {
  tank: (
    <path
      d="M8 1.8l4.4 1.6v4c0 2.8-1.8 5-4.4 6-2.6-1-4.4-3.2-4.4-6v-4L8 1.8z"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
  ),
  heal: <path d="M6.6 2.4h2.8v4.2h4.2v2.8H9.4v4.2H6.6V9.4H2.4V6.6h4.2V2.4z" fill="currentColor" />,
  bard: (
    <>
      <path
        d="M6.5 12V4.3l6.2-1.4v7.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx="4.6" cy="12.2" r="1.9" fill="currentColor" />
      <circle cx="10.9" cy="10.5" r="1.9" fill="currentColor" />
    </>
  ),
  buff: (
    <>
      <path
        d="M7 1.6l1.4 3.5 3.5 1.4-3.5 1.4L7 11.4 5.6 7.9 2.1 6.5l3.5-1.4L7 1.6z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M12.6 10.2l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6.6-1.5z"
        fill="currentColor"
      />
    </>
  ),
  dd: (
    <path
      d="M13.4 2.6L6.1 9.9M13.4 2.6l-1.3.2-1.8.8M13.4 2.6l-.2 1.3-.8 1.8M4.9 8.3l2.8 2.8M3.5 9.7l2.8 2.8M4.8 14l2.9-2.9"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinejoin="round"
      strokeLinecap="round"
    />
  ),
  none: (
    <>
      <circle cx="8" cy="8" r="5.2" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M5.5 8h5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </>
  ),
}

interface ПаспортСаба {
  id: string
  cls: string
  level: number
  role: Роль
  gs: number
  setName: string | null
  filled: number
  totalSlots: number
}

interface ПаспортПерсонажа {
  id: string
  name: string
  /** Тег мастера: живёт в базе пати отдельно от персонажа. */
  tag?: CharTag | null
  cls: string
  level: number
  role: Роль
  affil: Affiliation
  away: Record<string, true>
  late: Record<string, true>
  gs: number
  setName: string | null
  filled: number
  totalSlots: number
  subs: ПаспортСаба[]
}

interface ЕдиницаЗамены {
  kind: 'main' | 'sub'
  owner: ПаспортПерсонажа
  cls: string
  role: Роль
  level: number
  gs: number
  setName: string | null
  id: string
  sameClass: boolean
  viable: boolean
}

interface РольПаспорта {
  role: Роль
  label: string
  mains: ПаспортПерсонажа[]
  targets: ПаспортПерсонажа[]
  subsCount: number
  units: ЕдиницаЗамены[]
  ready: ЕдиницаЗамены[]
  zero: ЕдиницаЗамены[]
  at75: ЕдиницаЗамены[]
}

interface СвязьЗамены {
  target: ПаспортПерсонажа
  unit: ЕдиницаЗамены
}

interface МодельПаспорта {
  roles: РольПаспорта[]
  allSubs: ПаспортСаба[]
  rosterMains: ПаспортПерсонажа[]
  targetEntries: Map<string, ЕдиницаЗамены[]>
  links: СвязьЗамены[]
  links75: СвязьЗамены[]
  withMains: РольПаспорта[]
  readyRoles: РольПаспорта[]
  missingRoles: РольПаспорта[]
  roles75: РольПаспорта[]
  missing75Roles: РольПаспорта[]
  targetsTotal: number
  coveredCount: number
  covered75Count: number
  linksCount: number
  links75Count: number
  ownerCount: number
  owner75Count: number
  sourceCount: number
  source75Count: number
}

type СортировкаПаспорта = 'role' | 'lvl' | 'gs'

const ВАРИАНТЫ_СОРТИРОВКИ = [
  { key: 'role', label: 'По роли', title: 'Сначала по ролям, затем по уровню' },
  { key: 'lvl', label: 'По уровню', title: 'Сначала старшие по уровню' },
  { key: 'gs', label: 'По GS', title: 'Сначала с лучшим GS' },
] as const satisfies readonly {
  key: СортировкаПаспорта
  label: string
  title: string
}[]

function ключРоли(role: Роль): КлючРоли {
  return КЛЮЧ_РОЛИ[role] ?? 'none'
}

function классРоли(role: Роль): string {
  return `r-${ключРоли(role)}`
}

function классМеста(affil: Affiliation): string {
  return `af-${affil}`
}

function ИконкаРоли({ role, размер }: { role: Роль; размер?: 'sm' }) {
  return (
    <span
      className={`role-ico${размер ? ` ${размер}` : ''} ${классРоли(role)}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 16 16">{ИКОНКИ_РОЛЕЙ[ключРоли(role)]}</svg>
    </span>
  )
}

function ТочкаРоли({ role }: { role: Роль }) {
  return <i className={`role-dot ${классРоли(role)}`} aria-hidden="true" />
}

function среднее(значения: number[]): number {
  const список = значения.filter((v) => Number.isFinite(v) && v > 0)
  if (!список.length) return 0
  return список.reduce((сумма, v) => сумма + v, 0) / список.length
}

function дробь1(v: number): string {
  return v ? v.toFixed(1).replace('.', ',') : '—'
}

function числоФормат(v: number): string {
  return Math.round(v || 0).toLocaleString('ru-RU')
}

function форматGS(gs: number): string {
  return gs > 0 ? числоФормат(gs) : '—'
}

function текстУровня(level: number): string {
  return level > 0 ? String(level) : '—'
}

function процентУровня(level: number): number {
  return Math.max(0, Math.min(100, ((Number(level) || 0) / LEVEL_SCALE) * 100))
}

function процентGS(gs: number): number {
  return Math.max(0, Math.min(100, ((Number(gs) || 0) / GS_SCALE) * 100))
}

function варианты(n: number): string {
  return `${n} ${plural(n, 'вариант', 'варианта', 'вариантов')}`
}

function владельцы(n: number): string {
  return `${n} ${plural(n, 'персонажа', 'персонажей', 'персонажей')}`
}

function местоСостав(c: { affil: Affiliation }): boolean {
  return c.affil === 'roster'
}

function местоИсточник(c: { affil: Affiliation }): boolean {
  return c.affil === 'decade' || c.affil === 'window'
}

function тотЖеКласс(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

function единицаОсновы(owner: ПаспортПерсонажа): ЕдиницаЗамены {
  return {
    kind: 'main',
    owner,
    cls: owner.cls,
    role: owner.role,
    level: owner.level,
    gs: owner.gs,
    setName: owner.setName,
    id: owner.id,
    sameClass: false,
    viable: owner.level > 0,
  }
}

function единицаСаба(owner: ПаспортПерсонажа, sub: ПаспортСаба): ЕдиницаЗамены {
  return {
    kind: 'sub',
    owner,
    cls: sub.cls,
    role: sub.role,
    level: sub.level,
    gs: sub.gs,
    setName: sub.setName,
    id: sub.id,
    sameClass: false,
    viable: sub.level > 0,
  }
}

function кандидатыРоли(chars: ПаспортПерсонажа[], role: Роль): ЕдиницаЗамены[] {
  const список: ЕдиницаЗамены[] = []
  for (const owner of chars) {
    if (!местоИсточник(owner)) continue
    if (owner.role === role) список.push(единицаОсновы(owner))
    for (const sub of owner.subs) {
      if (sub.role === role && sub.level >= SUB_MIN_LEVEL) список.push(единицаСаба(owner, sub))
    }
  }
  return список
}

function сравнитьЕдиницы(a: ЕдиницаЗамены, b: ЕдиницаЗамены): number {
  const az = a.level <= 0 ? 1 : 0
  const bz = b.level <= 0 ? 1 : 0
  if (az !== bz) return az - bz
  if (!!a.sameClass !== !!b.sameClass) return a.sameClass ? -1 : 1
  if (b.level !== a.level) return b.level - a.level
  if (b.gs !== a.gs) return b.gs - a.gs
  return (
    a.owner.name.localeCompare(b.owner.name, 'ru') ||
    a.cls.localeCompare(b.cls, 'ru') ||
    (a.kind === 'main' ? -1 : 1)
  )
}

function заменыОсновы(chars: ПаспортПерсонажа[], target: ПаспортПерсонажа): ЕдиницаЗамены[] {
  if (!местоСостав(target)) return []
  const role = target.role
  return кандидатыРоли(chars, role)
    .filter((u) => u.owner.id !== target.id)
    .map((u) => ({ ...u, sameClass: тотЖеКласс(u.cls, target.cls), viable: u.level > 0 }))
    .sort(сравнитьЕдиницы)
}

/*
 * Замены на ближайший прайм. Это не то же самое, что блок «Заменит основу»
 * в паспорте: там кандидат есть у каждой основы, здесь — только когда роли
 * в «Составе» не хватает до сохранённого в настройках состава пати (у старой
 * пати без поля — норматив 4 ДД, 2 хила, 1 бард, 1 баф, 1 танк) с учётом
 * отсутствий. Это работает и когда приходят все: если сам состав не добирает
 * роль, подсказка всё равно нужна. Если роль и так закрыта с запасом
 * (например, ДД больше, чем слотов ДД в составе), замену не ищем.
 *
 * «Десятка» и «Окно» — источник замен, а не часть норматива. Кандидаты —
 * только «Десятка» и «Окно» по правилу паспорта: основа любого уровня или
 * саб 75 той же роли, свободные в этот день. Сначала берём «Десятку», если
 * её не хватает — «Окно». Замена из «Десятки» закрывает роль, а «Окно» —
 * только подсказка: даже если окно нашлось, всё равно просим найти игрока.
 * Если вариантов нет совсем, подсказываем, кого искать: «найдите ДД».
 */
interface ЗаменаНаПрайм {
  role: Роль
  tone: 'decade' | 'window' | 'none'
  names: string[]
  /** Сколько игроков роли ещё нужно найти: «найдите 2 ДД». */
  сколько: number
  /** Часть нехватки уже закрыта «Десяткой»: в подсказке будет «найдите ещё». */
  ещё: boolean
}

function подобратьЗаменыНаПрайм(
  все: ПаспортПерсонажа[],
  основные: ПаспортПерсонажа[],
  день: string,
  составПати: Db['composition'] | undefined,
): ЗаменаНаПрайм[] {
  // Замену ищем только для «Состава» (roster), а не для «Десятки».
  // Отсутствия внутри «Состава» уменьшают число присутствующих; опоздавшие
  // считаются пришедшими и дефицита роли не создают. Если отсутствующих
  // нет, сравниваем с нормативом весь состав.
  const состав = основные.filter((c) => c.affil === 'roster')
  const отсутствуют = состав.filter((c) => c.away?.[день])
  const присутствуют = состав.filter((c) => !c.away?.[день])
  const есть = new Map<Роль, number>()
  for (const c of присутствуют) {
    if (c.role === 'без роли') continue
    есть.set(c.role, (есть.get(c.role) ?? 0) + 1)
  }

  const занятые = new Set<string>()
  const итог: ЗаменаНаПрайм[] = []
  for (const норма of составПоРолям(составПати)) {
    const роль: Роль = норма.role
    const дефицит = норма.need - (есть.get(роль) ?? 0)
    if (дефицит <= 0) continue
    const цели = отсутствуют.filter((c) => c.role === роль)
    const кандидаты = кандидатыРоли(все, роль)
      .filter((u) => u.viable && !u.owner.away?.[день])
      .map((u) => ({
        ...u,
        sameClass: цели.some((t) => тотЖеКласс(u.cls, t.cls)),
      }))
      .sort(сравнитьЕдиницы)
    const взять = (affil: Affiliation, сколько: number): ЕдиницаЗамены[] => {
      const взятые: ЕдиницаЗамены[] = []
      for (const u of кандидаты) {
        if (взятые.length >= сколько) break
        if (u.owner.affil !== affil) continue
        if (занятые.has(u.owner.id)) continue
        if (взятые.some((v) => v.owner.id === u.owner.id)) continue
        взятые.push(u)
      }
      for (const u of взятые) занятые.add(u.owner.id)
      return взятые
    }
    const изДесятки = взять('decade', дефицит)
    const изОкна = взять('window', дефицит - изДесятки.length)
    if (изДесятки.length > 0) {
      итог.push({
        role: роль,
        tone: 'decade',
        names: изДесятки.map((u) => u.owner.name),
        сколько: 0,
        ещё: false,
      })
    }
    if (изОкна.length > 0) {
      итог.push({
        role: роль,
        tone: 'window',
        names: изОкна.map((u) => u.owner.name),
        сколько: 0,
        ещё: false,
      })
    }
    /*
     * «Окно» — подсказка, а не закрытая замена: показываем её, но роль всё
     * равно просим найти. Число — сколько ещё не хватает после «Десятки»:
     * окно его не уменьшает, «ещё» — когда часть уже закрыта «Десяткой».
     */
    const осталось = дефицит - изДесятки.length
    if (осталось > 0) {
      итог.push({
        role: роль,
        tone: 'none',
        names: [],
        сколько: осталось,
        ещё: изДесятки.length > 0,
      })
    }
  }
  return итог
}

function найтиРоль(role: Роль): string {
  return найтиРольНорматива(role)
}

function построитьМодельПаспорта(chars: ПаспортПерсонажа[]): МодельПаспорта {
  const allSubs = chars.flatMap((c) => c.subs)
  const roles: РольПаспорта[] = РОЛИ_ПАСПОРТА.map((role) => {
    const mains = chars.filter((c) => c.role === role)
    const targets = mains.filter(местоСостав)
    const units = targets.length
      ? кандидатыРоли(chars, role)
          .map((u) => ({ ...u, viable: u.level > 0 }))
          .sort(сравнитьЕдиницы)
      : []
    return {
      role,
      label: РОЛЬ_ПОДПИСЬ[role],
      mains,
      targets,
      subsCount: allSubs.filter((s) => s.role === role).length,
      units,
      ready: units.filter((u) => u.viable),
      zero: units.filter((u) => !u.viable),
      at75: units.filter((u) => u.level >= SUB_MIN_LEVEL),
    }
  })

  const rosterMains = chars.filter(местоСостав)
  const targetEntries = new Map<string, ЕдиницаЗамены[]>()
  const links: СвязьЗамены[] = []
  for (const target of rosterMains) {
    const units = заменыОсновы(chars, target)
    targetEntries.set(target.id, units)
    for (const unit of units) links.push({ target, unit })
  }
  const links75 = links.filter((l) => l.unit.level >= SUB_MIN_LEVEL)
  const withMains = roles.filter((r) => r.mains.length > 0)
  const readyRoles = roles.filter((r) => links.some((l) => l.target.role === r.role))
  const roles75 = roles.filter((r) => links75.some((l) => l.target.role === r.role))
  const coveredTargets = rosterMains.filter((t) => (targetEntries.get(t.id) ?? []).length > 0)
  const covered75Targets = rosterMains.filter((t) =>
    (targetEntries.get(t.id) ?? []).some((u) => u.level >= SUB_MIN_LEVEL),
  )
  const ownerIds = new Set(links.map((l) => l.unit.owner.id))
  const owner75Ids = new Set(links75.map((l) => l.unit.owner.id))

  return {
    roles,
    allSubs,
    rosterMains,
    targetEntries,
    links,
    links75,
    withMains,
    readyRoles,
    missingRoles: withMains.filter((r) => !readyRoles.includes(r)),
    roles75,
    missing75Roles: withMains.filter((r) => !roles75.includes(r)),
    targetsTotal: rosterMains.length,
    coveredCount: coveredTargets.length,
    covered75Count: covered75Targets.length,
    linksCount: links.length,
    links75Count: links75.length,
    ownerCount: ownerIds.size,
    owner75Count: owner75Ids.size,
    sourceCount: roles.reduce((сумма, r) => сумма + r.ready.length, 0),
    source75Count: roles.reduce((сумма, r) => сумма + r.at75.length, 0),
  }
}

function порядокРоли(role: Роль): number {
  const i = РОЛИ.indexOf(role)
  return i === -1 ? РОЛИ.length : i
}

function отсортироватьПерсонажей(
  chars: ПаспортПерсонажа[],
  mode: СортировкаПаспорта,
): ПаспортПерсонажа[] {
  const copy = [...chars]
  if (mode === 'lvl') {
    copy.sort((a, b) => b.level - a.level || a.name.localeCompare(b.name, 'ru'))
  } else if (mode === 'gs') {
    copy.sort((a, b) => (b.gs || 0) - (a.gs || 0) || a.name.localeCompare(b.name, 'ru'))
  } else {
    copy.sort(
      (a, b) =>
        порядокРоли(a.role) - порядокРоли(b.role) ||
        b.level - a.level ||
        a.name.localeCompare(b.name, 'ru'),
    )
  }
  return copy
}

function ЧипСаба({ s }: { s: ПаспортСаба }) {
  const lvl = s.level
  const zero = lvl <= 0
  const maxed = lvl >= 75
  const cls = ['vc-chip', классРоли(s.role), zero ? 'is-zero' : '', maxed ? 'is-max' : '']
    .filter(Boolean)
    .join(' ')
  const title =
    `${s.cls} · ${РОЛЬ_ПОДПИСЬ[s.role]} · уровень ${lvl || '—'}` +
    (maxed ? ' · максимум 75' : '') +
    (s.gs > 0 ? ` · GS ${числоФормат(s.gs)}` : '') +
    (s.setName ? ` · ${s.setName}` : '')
  return (
    <span className={cls} title={title}>
      <ТочкаРоли role={s.role} />
      <span className="vc-chip-cls">{s.cls}</span>
      <b className="num">{текстУровня(lvl)}</b>
      {s.gs > 0 && <em className="num">· {числоФормат(s.gs)}</em>}
    </span>
  )
}

function ЧипЗамены({ unit }: { unit: ЕдиницаЗамены }) {
  const owner = unit.owner
  const lvl = unit.level
  const zero = lvl <= 0
  const same = unit.sameClass
  const low = lvl > 0 && lvl < 60
  const вид = unit.kind === 'main' ? 'основа' : 'саб 75'
  const cls = [
    'rep-chip',
    'vc-rep',
    классРоли(unit.role),
    классМеста(owner.affil),
    unit.kind === 'main' ? 'is-main' : 'is-sub',
    zero ? 'is-zero' : '',
    low ? 'is-low' : '',
    same ? 'is-same' : '',
  ]
    .filter(Boolean)
    .join(' ')
  const title =
    `${owner.name} — ${owner.cls} (${РОЛЬ_ПОДПИСЬ[owner.role]}, ${affiliationLabel(owner.affil)})` +
    ` → ${вид} ${unit.cls} · ${РОЛЬ_ПОДПИСЬ[unit.role]} · ур. ${lvl || '—'}` +
    (unit.gs > 0 ? ` · GS ${числоФормат(unit.gs)}` : '') +
    (unit.setName ? ` · ${unit.setName}` : '') +
    (same ? ' · тот же класс' : '') +
    (zero ? ' · не начат' : '')
  return (
    <span
      className={cls}
      title={title}
      data-rep-owner={owner.id}
      data-rep-affil={owner.affil}
      data-rep-kind={unit.kind}
      data-rep-level={lvl}
    >
      <ТочкаРоли role={unit.role} />
      <span className="rep-who">{owner.name}</span>
      <em className="vc-rep-aff">{affiliationLabel(owner.affil)}</em>
      <span className="rep-arrow" aria-hidden="true">
        →
      </span>
      <em className="vc-rep-kind">{вид}</em>
      <span className="rep-sub">{unit.cls}</span>
      <b className="rep-lvl num">{zero ? '—' : lvl}</b>
      {same && <em className="rep-flag rep-flag-same">тот же класс</em>}
      {zero && <em className="rep-flag rep-flag-zero">не начат</em>}
      {unit.gs > 0 && <span className="rep-gs num">GS {числоФормат(unit.gs)}</span>}
    </span>
  )
}

function БлокЗамен({
  target,
  candidates,
  замены75,
  открыт,
  onToggle,
}: {
  target: ПаспортПерсонажа
  candidates: ЕдиницаЗамены[] | undefined
  замены75: boolean
  открыт: boolean
  onToggle: (id: string) => void
}) {
  if (!местоСостав(target)) return null
  const all = (candidates ?? []).filter((u) => местоИсточник(u.owner))
  const visible = замены75 ? all.filter((u) => u.level >= SUB_MIN_LEVEL) : all
  if (замены75 && !visible.length) return null
  const ready = visible.filter((u) => u.viable)
  const shown = открыт ? visible : visible.slice(0, REP_LIMIT)
  const hidden = visible.length - shown.length
  const note = замены75 ? ЗАМЕТКА_75 : visible.length ? ЗАМЕТКА_ИСТОЧНИК : ЗАМЕТКА_ПУСТО
  return (
    <div
      className={`vc-reps${ready.length ? '' : ' is-empty'}`}
      aria-label={`Замены для ${target.name}`}
    >
      <div className="vc-reps-cap">
        <span>Заменит основу</span>
        <i className={ready.length ? '' : 'is-warn'}>{ready.length}</i>
        <small>{note}</small>
      </div>
      {visible.length ? (
        <div className="vc-repchips">
          {shown.map((u) => (
            <ЧипЗамены key={`${u.kind}:${u.id}`} unit={u} />
          ))}
          {visible.length > REP_LIMIT && (
            <button
              type="button"
              className="vc-repmore"
              data-rep-toggle={target.id}
              aria-expanded={открыт}
              onClick={() => onToggle(target.id)}
            >
              {открыт ? 'свернуть' : `ещё ${hidden}`}
            </button>
          )}
        </div>
      ) : (
        <span className="vc-repnone">Нет подходящих замен из Окна и Десятки</span>
      )}
    </div>
  )
}

function СтрокаПаспорта({
  c,
  candidates,
  замены75,
  открыт,
  onToggle,
}: {
  c: ПаспортПерсонажа
  candidates: ЕдиницаЗамены[] | undefined
  замены75: boolean
  открыт: boolean
  onToggle: (id: string) => void
}) {
  const lvl = c.level
  const subs = c.subs
  const gsTitle = `${c.setName ? `${c.setName} · ` : ''}${c.filled}/${c.totalSlots} слотов`
  return (
    <div className={`vc-row ${классРоли(c.role)}`}>
      <div className="vc-who">
        <ИконкаРоли role={c.role} />
        <div className="vc-who-t">
          <div className="vc-nick-row">
            <span className="vc-nick">{c.name}</span>
            <ПлашкаТега tag={c.tag} className="vc-char-tag" />
            <span className="vc-role-tag" title={`Роль: ${РОЛЬ_ПОДПИСЬ[c.role]}`}>
              {РОЛЬ_ПОДПИСЬ[c.role]}
            </span>
          </div>
          <span className="vc-cls">{c.cls}</span>
        </div>
      </div>
      <div className="vc-metrics">
        <div className="vc-metric lvl" title={`Уровень основы: ${lvl || '—'}`}>
          <b>
            <small className="mob-cap">ур.</small>
            <span className="num">{текстУровня(lvl)}</span>
          </b>
          <span className={`bar${lvl > 0 ? '' : ' empty'}`}>
            <i style={{ width: `${процентУровня(lvl).toFixed(1)}%` }} />
          </span>
        </div>
        <div className="vc-metric gs" title={gsTitle}>
          <b>
            <small className="mob-cap">GS</small>
            <span className="num">{форматGS(c.gs)}</span>
          </b>
          <span className={`bar${c.gs > 0 ? '' : ' empty'}`}>
            <i style={{ width: `${процентGS(c.gs).toFixed(1)}%` }} />
          </span>
        </div>
      </div>
      <div className="vc-subs">
        {subs.length ? (
          subs.map((s, i) => <ЧипСаба key={`${s.id}:${i}`} s={s} />)
        ) : (
          <span className="vc-nosubs">сабы не заполнены</span>
        )}
      </div>
      <БлокЗамен
        target={c}
        candidates={candidates}
        замены75={замены75}
        открыт={открыт}
        onToggle={onToggle}
      />
    </div>
  )
}

function ГруппаПаспорта({
  chars,
  affil,
  sort,
  targetEntries,
  замены75,
  раскрытые,
  onToggle,
}: {
  chars: ПаспортПерсонажа[]
  affil: Affiliation
  sort: СортировкаПаспорта
  targetEntries: Map<string, ЕдиницаЗамены[]>
  замены75: boolean
  раскрытые: Set<string>
  onToggle: (id: string) => void
}) {
  const all = chars.filter((c) => c.affil === affil)
  const list = отсортироватьПерсонажей(all, sort)
  const subs = all.flatMap((c) => c.subs)
  const maxedSubs = subs.filter((s) => s.level >= 75).length
  const avgLvl = среднее(all.map((c) => c.level))
  const avgGs = среднее(all.map((c) => c.gs))
  const gsCount = all.filter((c) => c.gs > 0).length
  return (
    <>
      <div className={`vc-group ${классМеста(affil)}`}>
        <span className="vc-group-name">
          <i aria-hidden="true" />
          {affiliationLabel(affil)} <span className="vc-group-cnt">{all.length}</span>
        </span>
        <span className="vc-group-stats">
          <span>
            ср. ур. <b>{дробь1(avgLvl)}</b>
          </span>
          <span>
            ср. GS <b>{avgGs ? числоФормат(avgGs) : '—'}</b>
            {avgGs ? ` (${gsCount} из ${all.length})` : ''}
          </span>
          <span>
            сабы: <b>{subs.length}</b>
            {subs.length > 0 && (
              <>
                {' '}
                · на 75:{' '}
                <b className={maxedSubs ? 'is-max-stat' : ''}>{maxedSubs}</b> · ср. ур.{' '}
                <b>{дробь1(среднее(subs.map((s) => s.level)))}</b>
              </>
            )}
          </span>
        </span>
      </div>
      {list.map((c) => (
        <СтрокаПаспорта
          key={c.id}
          c={c}
          candidates={targetEntries.get(c.id)}
          замены75={замены75}
          открыт={раскрытые.has(c.id)}
          onToggle={onToggle}
        />
      ))}
    </>
  )
}

export function Штаб({
  db,
  сегодня,
  сейчас,
  часовойПояс,
  основные,
  явка30,
  готовность,
  премиум,
  автолут,
  catalog,
  onOpenSchedule,
  onOpenRaids,
}: {
  db: Db
  сегодня: string
  сейчас: Date
  /** Пояс пользователя: в нём же показываются окно и ось прайма. */
  часовойПояс: string
  /** Персонажи без «Окна»: запасные не входят в показатели состава. */
  основные: Char[]
  явка30: Явка
  готовность: ОсновнаяСводка
  премиум: ПремиумСводка
  автолут: АвтолутСводка
  /** Справочник предметов для названий в целях; без него — «Предмет #id». */
  catalog?: CatalogApi
  onOpenSchedule?: () => void
  /** Переход в «Рейды» из ленты респавнов. */
  onOpenRaids?: () => void
}) {
  useChecklistMarks()
  useAttentionHides()
  const { master, ownCharId } = useAccess()
  const [фильтр, setФильтр] = useState<'all' | 'me' | 'party'>('all')
  const видимыйФильтр = master && фильтр === 'me' ? 'all' : фильтр
  const [чеклистОткрыт, setЧеклистОткрыт] = useState(false)
  const [сортировка, setСортировка] = useState<СортировкаПаспорта>('role')
  const [замены75, setЗамены75] = useState(false)
  const [раскрытые, setРаскрытые] = useState<Set<string>>(() => new Set())

  const переключитьРаскрытие = (id: string) => {
    setРаскрытые((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const всего = db.chars.length
  const всегоОсновных = основные.length
  const составПоМестам = AFFILIATIONS.map((a) => ({
    ...a,
    сколько: db.chars.filter((c) => c.affil === a.key).length,
  }))
  /*
   * «Окно» — запасные: в составе, явке и экипировке они не считаются, но
   * в списке «Кто в пати» остаются, чтобы было видно, кто ещё есть.
   */
  const основнойПоМестам = составПоМестам.filter((м) => м.key !== 'window')
  const готовностьОсновная = useMemo(
    () => основнаяГотовность(db, основные),
    [db, основные],
  )
  const комплекты = useMemo(() => снаряжение(db).комплекты, [db])

  const справочник = catalog?.catalog
  const паспорт = useMemo<ПаспортПерсонажа[]>(() => {
    const данные = справочник && справочник.items.length > 0 ? справочник : null
    return db.chars.map((c) => {
      const scores = данные
        ? gearScoresForChar(c, { items: данные.items, sets: данные.sets })
        : null
      const main = scores?.main
      const subs: ПаспортСаба[] = []
      for (const s of c.subs) {
        const cls = s.cls.trim()
        if (!cls) continue
        const subScore = scores?.subs[s.id]
        subs.push({
          id: s.id,
          cls,
          level: Number(s.level) || 0,
          role: roleOfClass(cls),
          gs: subScore?.total ?? 0,
          setName: subScore?.setName ?? null,
          filled: subScore?.filled ?? 0,
          totalSlots: subScore?.totalSlots ?? 0,
        })
      }
      return {
        id: c.id,
        name: c.name || 'Без имени',
        tag: db.charTags[c.id],
        cls: c.cls.trim(),
        level: Number(c.level) || 0,
        role: roleOfClass(c.cls),
        affil: c.affil,
        away: c.away ?? {},
        late: c.late ?? {},
        gs: main?.total ?? 0,
        setName: main?.setName ?? null,
        filled: main?.filled ?? 0,
        totalSlots: main?.totalSlots ?? 0,
        subs,
      }
    })
  }, [db.chars, db.charTags, справочник])
  const паспортМодель = useMemo(() => построитьМодельПаспорта(паспорт), [паспорт])

  const следующий = следующийПрайм(db.schedule, сейчас.getTime())
  const местноеОкно = следующий
    ? userWindow(следующий.день, следующий.окно, часовойПояс)
    : null
  const сдвиг = местноеОкно ? dayShiftBetween(следующий!.день, местноеОкно.from.key) : 0
  const доСтарта = следующий?.доНачала ?? 0
  const доКонца = следующий?.доКонца ?? 0
  /*
   * Окно прайма для сверки с респаунами: следующиеПрайм отдаёт московские
   * минуты, а окна боссов лежат в абсолютных моментах, поэтому переводим
   * границы в UTC один раз здесь.
   */
  const окноПрайма = следующий
    ? {
        start: instantOfWallTime(
          { key: следующий.день, minutes: следующий.окно.from },
          PARTY_TIME_ZONE,
        ),
        end: instantOfWallTime(
          { key: следующий.день, minutes: следующий.окно.to },
          PARTY_TIME_ZONE,
        ),
      }
    : null

  /*
   * События ищутся по местным датам прайма, а не по дню пати: у восточных
   * поясов вечер переходит на соседнюю дату, и ивент должен стоять рядом с
   * праймом на той же шкале. Если окно пересекает полночь, нужны обе даты.
   */
  const событияОси: СобытиеОси[] = []
  if (местноеОкно) {
    for (const день of new Set([местноеОкно.from.key, местноеОкно.to.key])) {
      for (const event of eventsOn(день, часовойПояс)) {
        const окно = eventWindow(event, день, часовойПояс)
        if (!окно) continue
        событияОси.push({
          id: `${event.id}:${окно.from.key}`,
          kind: event.kind,
          минута:
            окно.from.minutes +
            dayShiftBetween(местноеОкно.from.key, окно.from.key) * 1440,
          name: event.name,
          время: formatMinutes(окно.from.minutes),
          title: eventTitle(event, часовойПояс, день),
        })
      }
    }
  }

  // 14 дней — две недели вперёд, включая сегодняшний вечер.
  const дни14 = daysAround(сегодня, 0, 13)
  const праймы14 = дни14.filter((д) => primeOf(db.schedule, д).kind === 'окно')
  const выходные14 = дни14.filter((д) => primeOf(db.schedule, д).kind === 'выходной')
  const окна14 = праймы14.map((д) => {
    const состояние = primeOf(db.schedule, д)
    return состояние.kind === 'окно' ? состояние.window : null
  })
  const часов14 = Math.round(
    окна14.reduce((всего, о) => всего + (о ? о.to - о.from : 0), 0) / 6,
  ) / 10
  /*
   * Одинаковость окон проверяется уже на месте, а не по Москве: на переходе
   * на летнее время одни и те же 21:00–23:30 по Москве приходятся на разные
   * местные часы, и сводка не должна называть их одним временем.
   */
  const местные14 = праймы14.map((д, i) => {
    const окно = окна14[i]
    return окно ? userWindow(д, окно, часовойПояс) : null
  })
  const первоеОкно = местные14.find((о) => о !== null) ?? null
  const одинаковыеОкна =
    первоеОкно !== null &&
    местные14.every(
      (о) =>
        о &&
        о.from.minutes === первоеОкно.from.minutes &&
        о.to.minutes === первоеОкно.to.minutes &&
        dayShiftBetween(о.from.key, о.to.key) ===
          dayShiftBetween(первоеОкно.from.key, первоеОкно.to.key),
    )
  const местноеОкно14 = первоеОкно

  const отсутствия14 = db.chars
    .map((c) => ({
      персонаж: c,
      дни: праймы14.filter((д) => c.away?.[д]),
    }))
    .filter((п) => п.дни.length > 0)
  /*
   * В дашбордах «Окно» не считается. Отдельный список нужен только для
   * подписи под ближайшим праймом: в «Требует внимания» запасные остаются.
   */
  const отсутствия14Основных = отсутствия14.filter(
    (п) => п.персонаж.affil !== 'window',
  )

  const отметки = db.schedule.checklist
  const готово = отметки.filter((п) => isMarked(п.id)).length
  const прогресс = отметки.length ? Math.round((готово / отметки.length) * 100) : 0

  const истекли = премиум.поПерсонажам.filter(
    (п): п is typeof п & { осталось: number } => п.осталось !== null && п.осталось <= 0,
  )
  const истекают = премиум.поПерсонажам.filter(
    (п): п is typeof п & { осталось: number } =>
      п.осталось !== null && п.осталось > 0 && п.осталось <= 7,
  )
  const истеклиАЛ = автолут.поПерсонажам.filter(
    (п): п is typeof п & { осталось: number } => п.осталось !== null && п.осталось <= 0,
  )
  const истекаютАЛ = автолут.поПерсонажам.filter(
    (п): п is typeof п & { осталось: number } =>
      п.осталось !== null &&
      Number.isFinite(п.осталось) &&
      п.осталось > 0 &&
      п.осталось <= 7,
  )
  const основныеИд = new Set(основные.map((c) => c.id))
  const основныеПаспорт = паспорт.filter((c) => основныеИд.has(c.id))
  const свободны = следующий
    ? основные.filter((c) => !c.away?.[следующий.день])
    : []
  const отсутствуют = следующий
    ? основные.filter((c) => c.away?.[следующий.день]).map((c) => c.name || 'Без имени')
    : []
  /*
   * Опоздавшие входят в «свободны»: они придут, просто позже. Отдельный
   * список нужен только чтобы назвать их в подвале ближайшего прайма.
   */
  const опаздывают = следующий
    ? основные
        .filter((c) => !c.away?.[следующий.день] && c.late?.[следующий.день])
        .map((c) => c.name || 'Без имени')
    : []
  const заменыНаПрайм = следующий
    ? подобратьЗаменыНаПрайм(паспорт, основныеПаспорт, следующий.день, db.composition)
    : []

  /*
   * Прайм на ближайшую неделю: нужен только сам факт окон. Разное время
   * больше не отдельный повод — в списке остался `T-PRIME-MISSING`.
   */
  const дни7 = daysAround(сегодня, 0, 6)
  const праймы7 = дни7.filter((д) => primeOf(db.schedule, д).kind === 'окно')

  const обновлено = Date.parse(db.updatedAt)
  const днейБезОбновления = Number.isFinite(обновлено)
    ? Math.floor((сейчас.getTime() - обновлено) / 86_400_000)
    : null

  const первыйНеотмеченный = отметки.find((п) => !isMarked(п.id))?.text ?? null
  const внимание = собратьВнимание({
    db,
    сегодня,
    сейчас,
    основные,
    явка30,
    готовность,
    премиум,
    автолут,
    комплекты,
    следующий,
    праймы7,
    праймы14,
    часовойПояс,
    ownCharId,
    master,
    catalog,
    checklist: {
      готово,
      всего: отметки.length,
      первый: первыйНеотмеченный,
    },
    днейБезОбновления,
    скрыто: (id) => (ownCharId ? isAttentionHidden(ownCharId, id, сегодня) : false),
  })

  const личныеПоводы = внимание.личные
  const патиПоводы = внимание.пати
  const личныйРаздел = !master && !!ownCharId
  const всегоПоводов = личныеПоводы.length + патиПоводы.length
  const показатьЛичное = личныйРаздел && видимыйФильтр !== 'party'
  const показатьПати = видимыйФильтр !== 'me'

  const скрытьПовод = (id: string, hide: 'today' | 'five-days') => {
    if (!ownCharId) return
    const до =
      hide === 'today' ? сегодня : isoKey(addDays(parseKey(сегодня), 4))
    hideAttention(ownCharId, id, до)
  }

  const свод = паспортМодель
  const всеСабы = свод.allSubs
  const срУровень = среднее(паспорт.map((c) => c.level))
  const срGS = среднее(паспорт.map((c) => c.gs))
  const сводка = замены75
    ? `${паспорт.length} персонажей · фильтр «Замены 75»: ${свод.links75Count} из ${свод.linksCount} замен · ${свод.covered75Count} из ${свод.targetsTotal} основ Состава · ${свод.roles75.length} из ${свод.withMains.length} ролей · сабы: ${всеСабы.length} · ср. ур. ${дробь1(срУровень)} · ср. GS ${числоФормат(срGS)}`
    : `${паспорт.length} персонажей · ${всеСабы.length} ${plural(всеСабы.length, 'саб', 'саба', 'сабов')} · замены: ${свод.coveredCount} из ${свод.targetsTotal} основ Состава (${варианты(свод.linksCount)} от ${владельцы(свод.ownerCount)} ${ИСТОЧНИКИ_РОД}) · ${свод.readyRoles.length} из ${свод.withMains.length} ролей · ср. ур. ${дробь1(срУровень)} · ср. GS ${числоФормат(срGS)}`

  return (
    <>
      <div className="dash-kpis five">
        <Kpi
          label="Состав"
          value={
            <>
              {всегоОсновных} <small>чел.</small>
            </>
          }
          sub={основнойПоМестам.map((м) => `${м.сколько} ${м.label.toLowerCase()}`).join(' · ')}
        />
        <Kpi
          label="Явка за 30 дней"
          value={
            явка30.праймов > 0 ? (
              <>
                {дробь(явка30.средняя)} <small>из {всегоОсновных}</small>
              </>
            ) : (
              '—'
            )
          }
          sub={
            явка30.праймов > 0
              ? `${явка30.полных} полных сборов из ${явка30.праймов} праймов`
              : 'праймов за 30 дней нет'
          }
        />
        <Kpi
          label="Экипировка"
          value={`${готовностьОсновная.собраны}/${готовностьОсновная.всего}`}
          progress={
            готовностьОсновная.всего > 0
              ? готовностьОсновная.собраны / готовностьОсновная.всего
              : 0
          }
          sub={
            <>
              средняя заточка{' '}
              <span className="dash-accent">+{дробь(готовностьОсновная.средняя)}</span> ·{' '}
              {готовностьОсновная.слотов} основных слотов
            </>
          }
        />
        <Kpi
          label="Премиум"
          value={`${премиум.активен + премиум.истекает}/${всего}`}
          sub={
            премиум.заполнен === 0 ? (
              'ПА не заполнен'
            ) : (
              <>
                {истекают.length > 0 && (
                  <span className="dash-warn-text">
                    {истекают.length} {plural(истекают.length, 'истекает', 'истекают', 'истекают')}
                  </span>
                )}
                {истекают.length > 0 && истекли.length > 0 && ' · '}
                {истекли.length > 0 && (
                  <span className="dash-bad-text">
                    {истекли.length} {plural(истекли.length, 'истёк', 'истекли', 'истекли')}
                  </span>
                )}
                {истекают.length === 0 && истекли.length === 0 && 'все продлены'}
              </>
            )
          }
        />
        <Kpi
          label="Автолут"
          value={`${автолут.активен + автолут.истекает}/${всего}`}
          sub={
            автолут.заполнен === 0 ? (
              'автолут не заполнен'
            ) : (
              <>
                {истекаютАЛ.length > 0 && (
                  <span className="dash-warn-text">
                    {истекаютАЛ.length}{' '}
                    {plural(истекаютАЛ.length, 'истекает', 'истекают', 'истекают')}
                  </span>
                )}
                {истекаютАЛ.length > 0 && истеклиАЛ.length > 0 && ' · '}
                {истеклиАЛ.length > 0 && (
                  <span className="dash-bad-text">
                    {истеклиАЛ.length} {plural(истеклиАЛ.length, 'истёк', 'истекли', 'истекли')}
                  </span>
                )}
                {истекаютАЛ.length === 0 && истеклиАЛ.length === 0 && 'у всех есть'}
              </>
            )
          }
        />
      </div>

      <div className="dash-grid-hero">
        <section className="dash-card dash-prime-card">
          {следующий && местноеОкно ? (
            <>
              <div className="dash-prime-top">
                <div>
                  <span className="dash-mark gold">Следующий прайм</span>
                  <h2 className="dash-prime-time">{formatZoneWindow(местноеОкно)}</h2>
                  <div className="dash-prime-sub">
                    <b>
                      {деньСловами(следующий.день, сегодня)},{' '}
                      {formatWeekday(следующий.день)}
                    </b>{' '}
                    · {длительность(следующий.окно.to - следующий.окно.from)}
                    {сдвиг !== 0 && <span className="dash-shift"> ({сдвигДня(сдвиг)})</span>}
                    {' · '}
                    {следующий.тема || 'окно по расписанию'}
                  </div>
                </div>
                <div className="dash-countdown">
                  <b>{доСтарта > 0 ? доСобытия(доСтарта) : 'сейчас'}</b>
                  <span>
                    {доСтарта > 0
                      ? 'до старта'
                      : `ещё ${доСобытия(Math.max(0, доКонца))}`}
                  </span>
                </div>
              </div>

              <ОсьПрайма
                окно={местноеОкно}
                сейчас={сейчас}
                часовойПояс={часовойПояс}
                события={событияОси}
              />

              <ЛентаРеспавнов
                db={db}
                сейчас={сейчас}
                прайм={окноПрайма}
                onOpenRaids={onOpenRaids}
              />

              <div className="dash-prime-foot">
                {отсутствуют.length > 0 ? (
                  <span className="dash-free bad">
                    <span className="dash-pulse bad" />
                    <b>
                      {свободны.length} из {основные.length} придут
                    </b>
                    <span className="dash-free-names">
                      {' '}
                      — не смогут: {отсутствуют.join(', ')}
                    </span>
                  </span>
                ) : (
                  <span className="dash-free">
                    <span className="dash-pulse" />
                    <b>Все {свободны.length} придут</b>
                  </span>
                )}
                {опаздывают.length > 0 && (
                  <span
                    className="dash-free late"
                    title={`Опоздают, но придут: ${опаздывают.join(', ')}`}
                  >
                    <span className="dash-pulse warn" />
                    <b>{опаздывают.length === 1 ? 'Опоздает' : 'Опоздают'}:</b>
                    <span className="dash-free-names">{опаздывают.join(', ')}</span>
                  </span>
                )}
                {заменыНаПрайм.length > 0 && (
                  <span className="dash-free-reps" aria-label="Замены на ближайший прайм">
                    {заменыНаПрайм.map((з, i) => {
                      const роль = РОЛЬ_ПОДПИСЬ[з.role]
                      const имена = з.names.join(', ')
                      const естьОкно = заменыНаПрайм.some(
                        (д) => д.role === з.role && д.tone === 'window',
                      )
                      const подсказка =
                        з.tone === 'none'
                          ? `Роль «${роль}» в дефиците (не хватает ${з.сколько}) — найдите${з.ещё ? ' ещё' : ''} игрока${естьОкно ? ' (в Окне есть кандидат)' : ''}`
                          : `Роль «${роль}»: замена ${имена} · ${affiliationLabel(з.tone)}`
                      return (
                        <span
                          key={`${з.role}:${з.tone}:${i}`}
                          className={`dash-free-rep ${з.tone}`}
                          data-role={классРоли(з.role)}
                          title={подсказка}
                        >
                          {з.tone === 'decade' ? (
                            <>
                              есть замена <b>{имена}</b> 10ка
                            </>
                          ) : з.tone === 'window' ? (
                            <>
                              есть Окно <b>{имена}</b>
                            </>
                          ) : (
                            <>
                              найдите{з.ещё ? ' ещё' : ''}
                              {з.сколько > 1 ? ` ${з.сколько}` : ''}{' '}
                              <b>{найтиРоль(з.role)}</b>
                            </>
                          )}
                        </span>
                      )
                    })}
                  </span>
                )}
                <span className="dash-muted-note">
                  {отсутствия14Основных.length > 0
                    ? `отсутствия на 14 дней у ${отсутствия14Основных.length} ${plural(отсутствия14Основных.length, 'человека', 'человек', 'человек')}`
                    : 'на 14 дней отсутствий не заявлено'}
                </span>
                {onOpenSchedule && (
                  <button className="btn dash-btn" type="button" onClick={onOpenSchedule}>
                    Расписание →
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <span className="dash-mark">Прайм</span>
              <h2 className="dash-prime-time dash-prime-empty">не назначен</h2>
              <p className="dash-prime-sub">
                На ближайшие два месяца в расписании нет прайма. Назначить время можно в
                разделе «Расписание».
              </p>
              {onOpenSchedule && (
                <div className="dash-prime-foot">
                  <button className="btn dash-btn" type="button" onClick={onOpenSchedule}>
                    Открыть расписание →
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        <section className="dash-card dash-check-card">
          <div className="dash-check-top">
            <h3>Подготовить к прайму</h3>
            <span className="dash-check-count">
              {готово} из {отметки.length}
            </span>
          </div>
          <div className="dash-progress" aria-hidden="true">
            <i style={{ width: `${прогресс}%` }} />
          </div>
          {отметки.length === 0 ? (
            <p className="hint">
              {master
                ? 'Чеклист пуст. Нажмите «Изменить», чтобы добавить пункты.'
                : 'Чеклист пока пуст.'}
            </p>
          ) : (
            <ul className="dash-check-list">
              {отметки.slice(0, 6).map((п) => {
                const отмечен = isMarked(п.id)
                return (
                  <li key={п.id}>
                    <button
                      type="button"
                      className={`dash-check-item${отмечен ? ' done' : ''}`}
                      aria-pressed={отмечен}
                      onClick={() => toggleChecklist(п.id)}
                    >
                      <span className="dash-check-box" aria-hidden="true">
                        {отмечен ? '✓' : ''}
                      </span>
                      <span>{п.text}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {отметки.length > 6 && (
            <p className="dash-mini">и ещё {отметки.length - 6}</p>
          )}
          <div className="dash-check-foot">
            <span>Общий чеклист пати</span>
            {master && (
              <button
                className="btn tiny"
                type="button"
                onClick={() => setЧеклистОткрыт(true)}
              >
                Изменить
              </button>
            )}
          </div>
        </section>
      </div>

      <section className="dash-card dash-strip-card">
        <div className="dash-strip-head">
          <h3>Ближайшие 14 дней</h3>
          <span className="dash-strip-sub">
            {праймы14.length === 0
              ? 'прайм не назначен'
              : `${одинаковыеОкна && местноеОкно14 ? `прайм ${formatZoneWindow(местноеОкно14)}` : 'прайм по расписанию'} · ${праймы14.length} ${plural(праймы14.length, 'прайм', 'прайма', 'праймов')}${выходные14.length ? ` · ${выходные14.length} ${plural(выходные14.length, 'выходной', 'выходных', 'выходных')}` : ''} · ${дробь(часов14)} ч`}
          </span>
          <div className="dash-legend">
            <span>
              <i className="dash-sw today" />
              сегодня
            </span>
            <span>
              <i className="dash-sw prime" />
              прайм
            </span>
            <span>
              <i className="dash-sw off" />
              выходной пати
            </span>
          </div>
        </div>
        <div className="dash-days-scroll">
          <div className="dash-days">
            {дни14.map((д) => {
              const состояние = primeOf(db.schedule, д)
              /*
               * «Окно» — запасные: в явке они не участвуют, поэтому и в
               * полосе «Ближайшие 14 дней» их отсутствия не считаются.
               */
              const ушли = основные.filter((c) => c.away?.[д])
              const опоздают = основные.filter(
                (c) => !c.away?.[д] && c.late?.[д],
              )
              const пришло = всегоОсновных - ушли.length
              const класс = [
                'dash-day',
                д === сегодня ? 'today' : '',
                состояние.kind === 'выходной' ? 'off' : '',
                состояние.kind === 'окно' ? 'prime' : '',
                состояние.kind === 'окно' && ушли.length ? 'partial' : '',
                состояние.kind === 'нет' ? 'none' : '',
              ]
                .filter(Boolean)
                .join(' ')
              const подсказка =
                состояние.kind === 'выходной'
                  ? `${formatDay(д)} · выходной пати`
                  : состояние.kind === 'окно'
                    ? `${formatDay(д)} · ${пришло} из ${всегоОсновных}${ушли.length ? ` · нет: ${ушли.map((c) => c.name || 'Без имени').join(', ')}` : ' · все были'}${опоздают.length ? ` · опоздают: ${опоздают.map((c) => c.name || 'Без имени').join(', ')}` : ''}`
                    : `${formatDay(д)} · прайм не назначен`
              return (
                <div key={д} className={класс} title={подсказка}>
                  <span className="dash-day-dow">
                    {ДНИ_НЕДЕЛИ[(parseKey(д).getDay() + 6) % 7]}
                  </span>
                  <span className="dash-day-num">{parseKey(д).getDate()}</span>
                  <span className="dash-day-bar" />
                  <span className="dash-day-meta">
                    {состояние.kind === 'выходной' ? (
                      <>
                        <span className="dash-day-meta-full">выходной</span>
                        <span className="dash-day-meta-short">вых</span>
                      </>
                    ) : состояние.kind === 'окно' ? (
                      `${пришло}/${всегоОсновных}`
                    ) : (
                      '—'
                    )}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      <div className="dash-grid-bottom">
        <section className="dash-card dash-attention">
          <div className="dash-card-head dash-att-head">
            <h3>{личныйРаздел ? 'Требует внимания' : 'Требует внимания пати'}</h3>
            <span className="dash-card-sub">
              {всегоПоводов} {plural(всегоПоводов, 'повод', 'повода', 'поводов')}
            </span>
            {/*
              У мастера личных строк нет, поэтому «Меня» ему не предлагается.
              «Все» и «Пати» показывают одно и то же, но так карточка совпадает
              с утверждённым макетом и не прыгает при смене роли. На телефоне
              мастер-фильтр скрыт: там оба варианта заняли бы строку ради
              одного списка.
            */}
            {личныйРаздел ? (
              <SegPill
                className="dash-att-filter"
                варианты={
                  [
                    { key: 'all', label: 'Все' },
                    { key: 'me', label: 'Меня' },
                    { key: 'party', label: 'Пати' },
                  ] as const
                }
                значение={видимыйФильтр}
                onВыбрать={setФильтр}
                ariaLabel="Фильтр внимания"
              />
            ) : (
              <SegPill
                className="dash-att-filter dash-att-filter-master"
                варианты={
                  [
                    { key: 'all', label: 'Все' },
                    { key: 'party', label: 'Пати' },
                  ] as const
                }
                значение={видимыйФильтр === 'party' ? 'party' : 'all'}
                onВыбрать={setФильтр}
                ariaLabel="Фильтр внимания"
              />
            )}
          </div>

          {показатьЛичное && (
            <div className="dash-att-group">
              <div className="dash-att-group-head">
                <span>Ждёт меня</span>
                <i aria-hidden="true" />
                <b>{личныеПоводы.length}</b>
              </div>
              {личныеПоводы.length === 0 ? (
                <div className="dash-att-empty">По вам всё в порядке.</div>
              ) : (
                <СписокПоводов
                  scope="me"
                  rows={4}
                  поводы={личныеПоводы}
                  скрыть={(повод) => {
                    if (повод.hide) скрытьПовод(повод.id, повод.hide)
                  }}
                />
              )}
            </div>
          )}

          {показатьПати && (
            <div className="dash-att-group">
              {/*
                У мастера личного раздела нет, и заголовок карточки уже
                называет пати — второй такой же строкой он только дублирует
                сам себя. У персонажа подпись нужна: она отделяет пати от
                «Ждёт меня».
              */}
              {личныйРаздел && (
                <div className="dash-att-group-head">
                  <span>Требует внимания пати</span>
                  <i aria-hidden="true" />
                  <b>{патиПоводы.length}</b>
                </div>
              )}
              {патиПоводы.length === 0 ? (
                <div className="dash-att-empty">
                  {личныйРаздел &&
                  видимыйФильтр === 'all' &&
                  личныеПоводы.length > 0
                    ? 'У остальных всё в порядке; ваши замечания — в блоке «Ждёт меня».'
                    : 'Всё в порядке: роли закрыты, прайм назначен, ПА продлён, контакты и снаряжение заполнены.'}
                </div>
              ) : (
                <СписокПоводов scope="party" rows={5} поводы={патиПоводы} />
              )}
            </div>
          )}
        </section>

        <section className="dash-card dash-roles-card" aria-label="Кто в пати — паспорт пати">
          <header className="dr-head">
            <div>
              <span className="dr-eyebrow">Сводка · состав пати</span>
              <h2 className="dr-title">
                Кто в <em>пати</em>
              </h2>
              <p className="dr-sub">{сводка}</p>
            </div>
            <div className="dr-tail">
              <div
                className="seg"
                role="group"
                aria-label="Сортировка внутри принадлежностей"
              >
                {ВАРИАНТЫ_СОРТИРОВКИ.map((вариант) => (
                  <button
                    key={вариант.key}
                    type="button"
                    className={сортировка === вариант.key ? 'on' : undefined}
                    title={вариант.title}
                    aria-pressed={сортировка === вариант.key}
                    onClick={() => setСортировка(вариант.key)}
                  >
                    {вариант.label}
                  </button>
                ))}
              </div>
              <label
                className="switch"
                title="Оставить только замены уровня 75: саб на замену — только 75, остальные замены скрыть"
              >
                <input
                  type="checkbox"
                  checked={замены75}
                  onChange={(e) => setЗамены75(e.target.checked)}
                />
                <span className="switch-track" />
                <span>Замены 75</span>
              </label>
            </div>
          </header>

          <div className="vc-tiles">
            {свод.roles
              .filter((r) => r.mains.length > 0)
              .map((r) => {
                const ready = r.ready.length
                const zero = r.zero.length
                const at75 = r.at75.length
                const title =
                  `${r.label}: ${r.mains.length} ${plural(r.mains.length, 'основа', 'основы', 'основ')}` +
                  ` · сабов роли: ${r.subsCount}` +
                  ` · кандидатов замены из Окна и Десятки: ${ready}${zero ? ` · не начат: ${zero}` : ''}` +
                  ` · замены 75: ${at75} · заменяют только основы Состава`
                return (
                  <div
                    key={r.role}
                    className={`vc-tile vc-role-tile ${классРоли(r.role)}`}
                    title={title}
                  >
                    <div className="vc-tile-cap">
                      <ИконкаРоли role={r.role} размер="sm" />
                      <span className="vc-role-label">{r.label}</span>
                      <b
                        className="vc-role-cnt num"
                        title={`Основ в роли: ${r.mains.length}`}
                      >
                        {r.mains.length}
                      </b>
                    </div>
                    <div className="vc-role-names">
                      {r.mains.map((c, i) => (
                        <span
                          key={c.id}
                          className={`vc-role-name ${классМеста(c.affil)}`}
                          title={`${c.cls} · ${affiliationLabel(c.affil)}`}
                        >
                          {c.name}
                          <ПлашкаТега tag={c.tag} className="vc-role-name-tag" />
                          {i < r.mains.length - 1 && <i className="vc-role-sep">,</i>}
                        </span>
                      ))}
                    </div>
                    <div className="vc-role-foot">
                      <span className="vc-role-stat">
                        сабы <b>{r.subsCount}</b>
                      </span>
                      <span
                        className={`vc-role-stat vc-role-rep${ready ? '' : ' is-zero'}`}
                      >
                        замен <b>{ready}</b>
                      </span>
                      <span className={`vc-role-stat vc-role-max${at75 ? ' is-on' : ''}`}>
                        замен 75 <b>{at75}</b>
                      </span>
                    </div>
                  </div>
                )
              })}
          </div>

          <div
            className={`vc-table${замены75 ? ' only-rep75' : ''}`}
            tabIndex={0}
            role="group"
            aria-label="Ведомость состава пати"
          >
            <div className="vc-cols" aria-hidden="true">
              <span>Персонаж</span>
              <span className="vc-cols-m">
                <i>Уровень</i>
                <i>GS</i>
              </span>
              <span>Сабы · уровень · GS</span>
            </div>
            {AFFILIATIONS.map((a) => (
              <ГруппаПаспорта
                key={a.key}
                chars={паспорт}
                affil={a.key}
                sort={сортировка}
                targetEntries={свод.targetEntries}
                замены75={замены75}
                раскрытые={раскрытые}
                onToggle={переключитьРаскрытие}
              />
            ))}
          </div>
        </section>
      </div>

      {master && чеклистОткрыт && (
        <ChecklistModal onClose={() => setЧеклистОткрыт(false)} />
      )}
    </>
  )
}
