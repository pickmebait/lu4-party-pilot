import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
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
import { РОЛИ, РОЛЬ_ПОДПИСЬ, roleOfClass, rolesOfSubs } from '@/lib/roles'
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
import { AFFILIATIONS, type Char, type Db } from '@/types'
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

/* ------------------------------------------------------------- «Штаб» */

/**
 * Показывать в «Кто в пати» сабы, а не основы.
 *
 * Сабы собраны в одну вкладку: у персонажа их до трёх, и раскладывать пати
 * по отдельным веткам значило бы прятать остальные его профессии. Здесь
 * сразу видно, какие роли пати может закрыть любым из своих сабов.
 *
 * Как и режим сводки, выбор живёт в модуле: иначе он сбрасывался бы при
 * каждом возврате на вкладку.
 */
let выбранныеСабы = false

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
  начальныеСабы,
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
  /** Начальная вкладка классов; в приложении не задаётся, нужна проверкам. */
  начальныеСабы?: boolean
}) {
  useChecklistMarks()
  useAttentionHides()
  const { master, ownCharId } = useAccess()
  const [фильтр, setФильтр] = useState<'all' | 'me' | 'party'>('all')
  const видимыйФильтр = master && фильтр === 'me' ? 'all' : фильтр
  const [чеклистОткрыт, setЧеклистОткрыт] = useState(false)

  const [сабы, setСабы] = useState(начальныеСабы ?? выбранныеСабы)
  const выбратьСабы = (новые: boolean) => {
    выбранныеСабы = новые
    setСабы(новые)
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

  /*
   * Основы — роль основного класса. Сабы — сразу все профессии персонажа:
   * вкладка одна, а ролей у человека может быть несколько, и прятать две
   * из трёх значило бы показывать не весь запас пати. Пустой саб не
   * превращается в «Без роли»: это незаполненная строка, а не класс.
   */
  const естьСабы = db.chars.some((c) => c.subs.some((s) => s.cls.trim()))
  const показыватьСабы = сабы && естьСабы
  /*
   * На вкладке сабов в счёт идут только персонажи с заполненным сабом:
   * остальные не участвуют в ролях, уровнях и распределении по местам.
   * Вкладка «основ» по-прежнему показывает всю пати.
   */
  const участники = показыватьСабы
    ? db.chars.filter((c) => c.subs.some((s) => s.cls.trim()))
    : db.chars
  const участникиПоМестам = AFFILIATIONS.map((a) => ({
    ...a,
    сколько: участники.filter((c) => c.affil === a.key).length,
  }))
  const роли = РОЛИ.map((роль) => ({
    роль,
    люди: участники.filter((c) =>
      показыватьСабы ? rolesOfSubs(c).includes(роль) : roleOfClass(c.cls) === роль,
    ),
  }))

  /*
   * Уровни на вкладке сабов считаются по самим сабам: у каждой профессии
   * свой уровень, поэтому один человек может стоять сразу в нескольких
   * строках. Уровень основы на этой вкладке не подмешивается. Цвет полоски
   * по-прежнему означает место персонажа в пати.
   */
  type СтрокаУровня = { персонаж: Char; уровень: number; класс?: string }
  const строкиУровней: СтрокаУровня[] = показыватьСабы
    ? участники.flatMap((c) =>
        c.subs
          .filter((s) => s.cls.trim())
          .map((s) => ({ персонаж: c, уровень: s.level, класс: s.cls })),
      )
    : участники.map((c) => ({ персонаж: c, уровень: c.level }))
  const поУровням = new Map<number, СтрокаУровня[]>()
  for (const с of строкиУровней) {
    const люди = поУровням.get(с.уровень) ?? []
    люди.push(с)
    поУровням.set(с.уровень, люди)
  }
  const уровни = [...поУровням.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([уровень, люди]) => ({
      уровень,
      сколько: люди.length,
      кто: люди
        .map((с) =>
          с.класс
            ? `${с.персонаж.name || 'Без имени'} (${с.класс})`
            : с.персонаж.name || 'Без имени',
        )
        .join(', '),
      места: AFFILIATIONS.map((a) => ({
        key: a.key,
        label: a.label,
        сколько: люди.filter((с) => с.персонаж.affil === a.key).length,
      })).filter((м) => м.сколько > 0),
    }))
  const максимумУровня = Math.max(1, ...уровни.map((у) => у.сколько))
  const сУровнем = строкиУровней.filter((с) => с.уровень > 0)
  const среднийУровень = сУровнем.length
    ? Math.round(сУровнем.reduce((всего, с) => всего + с.уровень, 0) / сУровнем.length)
    : 0
  const безУровняСтрок = строкиУровней.filter((с) => с.уровень <= 0)
  const безУровняЗаписи = [
    ...безУровняСтрок
      .reduce((карта, с) => {
        const имя = с.персонаж.name || 'Без имени'
        const классы = карта.get(имя) ?? []
        if (с.класс) классы.push(с.класс)
        карта.set(имя, классы)
        return карта
      }, new Map<string, string[]>())
      .entries(),
  ].map(([имя, классы]) => (классы.length ? `${имя} (${классы.join(', ')})` : имя))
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
  const свободны = следующий
    ? основные.filter((c) => !c.away?.[следующий.день])
    : []
  const отсутствуют = следующий
    ? основные.filter((c) => c.away?.[следующий.день]).map((c) => c.name || 'Без имени')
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
                    <b>{отсутствуют.length} не смогут</b>
                    <span className="dash-free-names"> — {отсутствуют.join(', ')}</span>
                  </span>
                ) : (
                  <span className="dash-free">
                    <span className="dash-pulse" />
                    <b>Все {свободны.length} придут</b>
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
                    ? `${formatDay(д)} · ${пришло} из ${всегоОсновных}${ушли.length ? ` · нет: ${ушли.map((c) => c.name || 'Без имени').join(', ')}` : ' · все были'}`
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

        <section className="dash-card dash-roles-card">
          <div className="dash-card-head">
            <h3>Кто в пати</h3>
            <span className="dash-card-tail">
              {участники.length} {plural(участники.length, 'персонаж', 'персонажа', 'персонажей')}
            </span>
          </div>

          {/* Две вкладки вместо веток: «Основы» — основные классы, «Сабы» —
              сразу все саб-классы пати. У человека их до трёх, и роли на
              одной вкладке складываются из всего набора. */}
          {естьСабы && (
            <div className="segmented sub-tabs dash-role-tabs" role="group" aria-label="Классы">
              <button
                type="button"
                className={показыватьСабы ? '' : 'on'}
                title="Основные профессии"
                onClick={() => выбратьСабы(false)}
              >
                Основы
              </button>
              <button
                type="button"
                className={показыватьСабы ? 'on' : ''}
                title="Роли по всем сабам пати"
                onClick={() => выбратьСабы(true)}
              >
                Сабы
              </button>
            </div>
          )}

          <div className="dash-affil-bar">
            {участникиПоМестам.map((м) => (
              <i
                key={м.key}
                className={`dash-affil-${м.key}`}
                style={{ width: `${(м.сколько / участники.length) * 100}%` }}
              />
            ))}
          </div>
          <div className="dash-affil-legend">
            {участникиПоМестам.map((м) => (
              <span key={м.key}>
                <i className={`dash-affil-${м.key}`} />
                {м.label} {м.сколько}
              </span>
            ))}
          </div>

          <div className="dash-role-grid">
            {роли.map(({ роль, люди }) => {
              const пустойПрофиль =
                !показыватьСабы &&
                роль === 'без роли' &&
                люди.length === 1 &&
                !люди[0].cls.trim() &&
                (готовность.поПерсонажам.find((п) => п.charId === люди[0].id)?.занято ?? 0) === 0
              /*
               * На вкладке сабов один и тот же ник может стоять в разных
               * ролях. Подсказка у имени называет именно те сабы, из-за
               * которых человек попал в эту ячейку.
               */
              const подписьСаба = (c: Char) => {
                if (!показыватьСабы) return undefined
                const классы = c.subs
                  .filter((s) => s.cls.trim() && roleOfClass(s.cls) === роль)
                  .map((s) => s.cls)
                return классы.length ? `${c.name || 'Без имени'}: ${классы.join(', ')}` : undefined
              }
              return (
                <div key={роль} className={`dash-role${роль === 'без роли' ? ' norole' : ''}`}>
                  <b>{люди.length}</b>
                  <span>{РОЛЬ_ПОДПИСЬ[роль]}</span>
                  <small title={люди.map((c) => c.name || 'Без имени').join(', ')}>
                    {люди.map((c, i) => (
                      <Fragment key={c.id}>
                        {i > 0 && ', '}
                        <span className={`dash-name-${c.affil}`} title={подписьСаба(c)}>
                          {c.name || 'Без имени'}
                        </span>
                      </Fragment>
                    ))}
                    {пустойПрофиль ? ' — пустой профиль' : ''}
                  </small>
                </div>
              )
            })}
          </div>

          {уровни.length > 0 && (
            <>
              <div className="dash-levels">
                {уровни.map((у) => (
                  <div className="dash-level-line" key={у.уровень}>
                    <span>{у.уровень > 0 ? у.уровень : '—'}</span>
                    <span className="dash-lv-bar">
                      {у.места.map((м) => (
                        <i
                          key={м.key}
                          className={`dash-affil-${м.key}`}
                          style={{ width: `${(м.сколько / максимумУровня) * 100}%` }}
                          title={`${м.label}: ${м.сколько}`}
                        />
                      ))}
                    </span>
                    <b title={у.кто}>{у.сколько}</b>
                  </div>
                ))}
              </div>
              <div className="dash-roles-foot">
                {среднийУровень > 0 && (
                  <>
                    Средний уровень{показыватьСабы ? ' сабов' : ''} {среднийУровень}
                  </>
                )}
                {безУровняЗаписи.length > 0 && (
                  <>
                    {среднийУровень > 0 && ' · '}у{' '}
                    {безУровняЗаписи.join(', ')} уровень не задан
                  </>
                )}
                {среднийУровень === 0 && безУровняЗаписи.length === 0 && 'Уровни не заданы'}
              </div>
            </>
          )}
        </section>
      </div>

      {master && чеклистОткрыт && (
        <ChecklistModal onClose={() => setЧеклистОткрыт(false)} />
      )}
    </>
  )
}
