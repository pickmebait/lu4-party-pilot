import { useEffect, useMemo, useState } from 'react'
import type { Char, PrimeWindow } from '@/types'
import {
  MAX_PRIME_THEME,
  cleanPrimeTheme,
  formatDay,
  minutesForField,
  minutesFromField,
  offWord,
  primeOf,
  primeOn,
  primeThemeOf,
} from '@/lib/schedule'
import {
  PARTY_TIME_ZONE,
  dayShiftBetween,
  formatZoneWindow,
  inUserZone,
  partyWindowFromClock,
  userWindow,
} from '@/lib/timezone'
import {
  eventAt,
  eventRepeatLabel,
  eventTimeLabel,
  partyEventToGame,
  partyOccurrenceDate,
} from '@/lib/l2events'
import {
  assignPrime,
  clearAway,
  clearLate,
  clearMarksAll,
  clearPrime,
  getDb,
  markOffs,
  removePartyEventDays,
  setAway,
  setLate,
  unmarkOffs,
  useDb,
} from '@/lib/store'

/** Стандартное окно прайма — с чего начинаем, когда назначаем заново. */
const ПО_УМОЛЧАНИЮ: PrimeWindow = { from: 21 * 60, to: 23 * 60 + 30 }

/** Московское окно в тех же часах, но на стенных часах пользователя. */
function местноеОкно(
  dayKey: string | undefined,
  окно: PrimeWindow,
  timeZone: string,
): PrimeWindow {
  if (!dayKey) return окно
  const local = userWindow(dayKey, окно, timeZone)
  return { from: local.from.minutes, to: local.to.minutes }
}

/** Диапазон выделения: «7 октября 2026» или «7–9 октября». */
function диапазонВыбора(выбор: string[]): string {
  if (!выбор.length) return 'Дни не выбраны'
  if (выбор.length === 1) return formatDay(выбор[0], true)
  const [день1, месяц1] = formatDay(выбор[0]).split(' ')
  const [день2, месяц2] = formatDay(выбор[выбор.length - 1]).split(' ')
  return месяц1 === месяц2
    ? `${день1}–${день2} ${месяц2}`
    : `${день1} ${месяц1} — ${день2} ${месяц2}`
}

/**
 * Редактор выделенных дней в «Пульте вечера».
 *
 * Логика та же, что у прежнего редактора: поля показывают местные часы
 * пользователя, в базу уходит московское окно; действия не сбрасывают
 * выделение. Отличия — во внешнем виде и в отметках: отсутствие и опоздание
 * ставятся кнопками-переключателями, а снимаются одной кнопкой «Снять
 * отметки» (или «Снять у всех» сразу для всего состава).
 */
export function PultEditor({
  выбор,
  герой,
  chars,
  пояс = PARTY_TIME_ZONE,
  onСменаГероя,
  onСнятьВыделение,
}: {
  выбор: string[]
  герой: string
  chars: Char[]
  пояс?: string
  onСменаГероя: (id: string) => void
  onСнятьВыделение: () => void
}) {
  /* Подписка на базу: сводка «сейчас …» и кнопки должны меняться сразу. */
  const { schedule: сейчас } = useDb()
  const [окно, setОкно] = useState<PrimeWindow>(() =>
    местноеОкно(выбор[0], ПО_УМОЛЧАНИЮ, пояс),
  )
  const [тема, setТема] = useState('')
  const первый = выбор[0]
  const n = выбор.length

  /* Ивенты пати, которые попадают на выбранные дни (включая диапазоны). */
  const ивентыВыбора = useMemo(() => {
    if (!выбор.length) return []
    return сейчас.partyEvents
      .filter((pe) => {
        const событие = partyEventToGame(pe)
        return выбор.some((key) => eventAt(событие, key, пояс) !== null)
      })
      .map((pe) => {
        const событие = partyEventToGame(pe)
        const начало = inUserZone(pe.date, pe.time, пояс)
        const конец = pe.endDate ? inUserZone(pe.endDate, pe.time, пояс) : null
        const конецТекст = конец && конец.key !== начало.key ? formatDay(конец.key) : ''
        const повтор = eventRepeatLabel(событие)
        const даты = выбор
          .map((key) => partyOccurrenceDate(событие, key, пояс))
          .filter((key): key is string => Boolean(key))
        return {
          pe,
          даты,
          когда: повтор
            ? `${повтор}${конецТекст ? ` до ${конецТекст}` : ''}`
            : `${formatDay(начало.key)}${конецТекст ? ` – ${конецТекст}` : ''}`,
          время: eventTimeLabel(событие, начало.key, пояс),
        }
      })
  }, [выбор, пояс, сейчас.partyEvents])

  /*
   * Подставляем то, что уже стоит на первом выбранном дне. Перечитываем
   * только при смене дня или пояса, чтобы обновление базы от другого
   * человека не затирало набранное время.
   */
  useEffect(() => {
    if (!первый) {
      setОкно(ПО_УМОЛЧАНИЮ)
      setТема('')
      return
    }
    const { schedule } = getDb()
    const текущее = primeOf(schedule, первый)
    if (текущее.kind === 'окно') setОкно(местноеОкно(первый, текущее.window, пояс))
    else if (текущее.kind === 'нет') setОкно(местноеОкно(первый, ПО_УМОЛЧАНИЮ, пояс))
    setТема(primeThemeOf(schedule, первый))
  }, [первый, пояс])

  /** Что стоит на выделенных днях прямо сейчас. */
  const чтоТам = useMemo(() => {
    if (!выбор.length) return ''
    const описание = (key: string) => {
      const вид = primeOf(сейчас, key)
      if (вид.kind === 'окно') {
        const темаДня = primeThemeOf(сейчас, key)
        const время = formatZoneWindow(userWindow(key, вид.window, пояс))
        return `${время}${темаДня ? ` · ${темаДня}` : ''}`
      }
      return вид.kind === 'выходной' ? 'выходной' : 'прайм не назначен'
    }
    if (выбор.length === 1) return `сейчас ${описание(первый)}`
    const видимые = выбор
      .slice(0, 3)
      .map((key) => `${formatDay(key).split(' ')[0]}-го ${описание(key)}`)
    const остаток = выбор.length - видимые.length
    return `${видимые.join(' · ')}${остаток > 0 ? ` · ещё ${остаток} дн.` : ''}`
  }, [выбор, первый, пояс, сейчас])

  /*
   * Поля показывают местные часы, а база хранит московские. Пересчёт идёт
   * по первому выбранному дню; null — окно не помещается в сутки или попалo
   * в дырку перевода часов: тогда кнопка гаснет.
   */
  const канонПрайма = useMemo(
    () => (первый ? partyWindowFromClock(первый, окно.from, окно.to, пояс) : null),
    [первый, окно, пояс],
  )
  const сдвигДня = useMemo(() => {
    if (!первый) return 0
    const local = userWindow(первый, канонПрайма ?? ПО_УМОЛЧАНИЮ, пояс)
    return dayShiftBetween(первый, local.from.key)
  }, [первый, канонПрайма, пояс])

  /** Сколько человек отмечено на выделенных днях — для «Снять у всех». */
  const отмечено = useMemo(() => {
    let count = 0
    for (const c of chars) {
      if (выбор.some((k) => c.away?.[k] || c.late?.[k])) count += 1
    }
    return count
  }, [выбор, chars])

  /** Отметки выбранного героя на выделенных днях. */
  const уходов = useMemo(() => {
    const c = chars.find((x) => x.id === герой)
    if (!c) return 0
    return выбор.filter((k) => c.away?.[k]).length
  }, [герой, выбор, chars])
  const опозданий = useMemo(() => {
    const c = chars.find((x) => x.id === герой)
    if (!c) return 0
    return выбор.filter((k) => c.late?.[k] && !c.away?.[k]).length
  }, [герой, выбор, chars])

  const выходныхВВыборе = выбор.filter((k) => сейчас.offs.includes(k)).length
  const естьЧтоОчистить = primeOn(сейчас, выбор)

  const геройОбъект = chars.find((c) => c.id === герой)
  const имяГероя = геройОбъект?.name || 'Без имени'

  /* Список героев для отметок: только основной состав и десятка, по алфавиту. */
  const списокГероев = useMemo(
    () =>
      chars
        .filter((c) => c.affil !== 'window')
        .sort((a, b) =>
          (a.name || 'Без имени').localeCompare(b.name || 'Без имени', 'ru'),
        ),
    [chars],
  )

  const назначитьПрайм = () => {
    if (!канонПрайма || !выбор.length) return
    assignPrime(выбор, канонПрайма, тема)
  }
  const очистить = () => {
    clearPrime(выбор)
    setТема('')
  }
  const сделатьВыходным = () => {
    markOffs(выбор)
    setТема('')
  }
  const снятьВыходной = () => unmarkOffs(выбор)

  const отметитьОтсутствие = () => {
    if (герой && выбор.length) setAway(герой, выбор)
  }
  const отметитьОпоздание = () => {
    if (герой && выбор.length) setLate(герой, выбор)
  }
  const снятьОтметки = () => {
    if (!герой || !выбор.length) return
    clearAway(герой, выбор)
    clearLate(герой, выбор)
  }
  const очиститьВсеОтметки = () => clearMarksAll(выбор)

  const состояниеГероя = !n
    ? 'сначала выделите дни'
    : уходов || опозданий
      ? [
          уходов ? `отсутствует: ${уходов} ${pluralDays(уходов)}` : '',
          опозданий ? `опоздает: ${опозданий} ${pluralDays(опозданий)}` : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : 'отметок нет'

  return (
    <div className="pult-ed">
      <div className="pult-ed-summary">
        <div className="pult-ed-sum-main">
          <div className="pult-ed-sum-top">
            <span className="pult-ed-sum-k">Выделение</span>
            <span className="pult-ed-range">{диапазонВыбора(выбор)}</span>
            <span className="pult-ed-count">
              {n ? `${n} ${pluralDays(n)}` : 'нет выбора'}
            </span>
          </div>
          <span className="pult-ed-now">
            {чтоТам || 'выберите дни в календаре'}
          </span>
        </div>
        <button
          className="pult-x"
          type="button"
          title="Снять выделение"
          aria-label="Снять выделение"
          disabled={!n}
          onClick={onСнятьВыделение}
        >
          ×
        </button>
      </div>

      {пояс !== PARTY_TIME_ZONE && (
        <p className="pult-ed-tz">
          Время в вашем поясе: {пояс}
          {сдвигДня !== 0 && ` (${сдвигДня > 0 ? '+' : ''}${сдвигДня} дн.)`}. В базу
          сохраняется по Москве.
        </p>
      )}

      <div className="pult-ed-block">
        <div className="pult-ed-title">
          <span className="pult-ed-ic warm" aria-hidden="true">
            ◷
          </span>
          Прайм и тема
        </div>
        <div className="pult-ed-times">
          <label className="pult-ed-label">
            начало
            <input
              className="pult-input"
              type="time"
              value={minutesForField(окно.from, false)}
              onChange={(e) =>
                setОкно({ ...окно, from: minutesFromField(e.target.value, false) })
              }
            />
          </label>
          <label className="pult-ed-label">
            конец
            <input
              className="pult-input"
              type="time"
              value={minutesForField(окно.to, true)}
              onChange={(e) =>
                setОкно({ ...окно, to: minutesFromField(e.target.value, true) })
              }
            />
          </label>
        </div>
        <label className="pult-ed-theme">
          <span className="pult-theme-label">
            тема прайма
            <span>
              {Array.from(тема).length}/{MAX_PRIME_THEME}
            </span>
          </span>
          <input
            className="pult-input"
            value={тема}
            maxLength={MAX_PRIME_THEME}
            placeholder="например, КХ"
            onChange={(e) => setТема(e.target.value)}
            onBlur={() => setТема(cleanPrimeTheme(тема))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && канонПрайма && выбор.length) назначитьПрайм()
              e.stopPropagation()
            }}
          />
        </label>
        <div className="pult-ed-actions">
          <button
            className="pult-btn primary wide"
            type="button"
            disabled={!канонПрайма || !выбор.length}
            title="Сохранить время и тему на выбранные дни"
            onClick={назначитьПрайм}
          >
            Назначить прайм
          </button>
          <div className="pult-ed-row">
            {n > 0 && выходныхВВыборе === выбор.length ? (
              <button className="pult-btn" type="button" onClick={снятьВыходной}>
                Снять {offWord(выбор.length)}
              </button>
            ) : (
              <button
                className="pult-btn"
                type="button"
                disabled={!n}
                title="Пати не собирается в эти дни"
                onClick={сделатьВыходным}
              >
                Сделать {выбор.length > 1 ? 'выходными' : 'выходным'}
              </button>
            )}
            <button
              className="pult-btn ghost"
              type="button"
              disabled={!n || !естьЧтоОчистить}
              title="Снять с выбранных дней прайм и выходной; отметки отсутствий остаются"
              onClick={очистить}
            >
              Очистить
            </button>
          </div>
        </div>
        {!канонПрайма && n > 0 && (
          <p className="pult-ed-warn">
            В вашем поясе не получается окно с таким началом и концом. Проверьте время.
          </p>
        )}
      </div>

      {ивентыВыбора.length > 0 && (
        <div className="pult-ed-block pult-ed-party-block">
          <div className="pult-ed-title">
            <span className="pult-ed-ic party" aria-hidden="true">
              ◆
            </span>
            Ивенты пати
            <span className="pult-ed-title-cnt">{ивентыВыбора.length}</span>
          </div>
          <ul className="pult-ed-party-list">
            {ивентыВыбора.map(({ pe, даты, когда, время }) => (
              <li key={pe.id}>
                <span className="pult-ev-dot party" aria-hidden="true" />
                <span className="pult-ed-party-main">
                  <b>{pe.name}</b>
                  <small>
                    {когда} · {время}
                  </small>
                </span>
                <button
                  className="pult-btn danger sm"
                  type="button"
                  title={`Удалить ивент пати «${pe.name}» только с выбранных дней`}
                  onClick={() => removePartyEventDays(pe.id, даты)}
                >
                  Удалить
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="pult-ed-block">
        <div className="pult-ed-title">
          <span className="pult-ed-ic" aria-hidden="true">
            ☺
          </span>
          Отсутствие и опоздание
        </div>
        <label className="pult-ed-who">
          <span className="pult-ed-label">Кого отмечаем</span>
          <select
            className="pult-input"
            value={герой}
            disabled={!списокГероев.length}
            title="Кого отмечаем"
            onChange={(e) => onСменаГероя(e.target.value)}
          >
            {списокГероев.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name || 'Без имени'}
                {c.cls ? ` — ${c.cls}` : ''}
              </option>
            ))}
          </select>
        </label>
        <div className="pult-ed-marks">
          <button
            className="pult-btn"
            type="button"
            disabled={!n || !герой}
            title="Отметить отсутствие на все выделенные дни"
            onClick={отметитьОтсутствие}
          >
            Не приду
          </button>
          <button
            className="pult-btn late"
            type="button"
            disabled={!n || !герой}
            title="Отметить опоздание на все выделенные дни"
            onClick={отметитьОпоздание}
          >
            Опоздаю
          </button>
          <button
            className="pult-btn ghost"
            type="button"
            disabled={!n || !герой || !(уходов || опозданий)}
            title="Снять у выбранного героя и отсутствие, и опоздание"
            onClick={снятьОтметки}
          >
            Снять отметки
          </button>
        </div>
        <div className="pult-ed-danger-row">
          <span className="pult-ed-hero">
            <b>{имяГероя}</b>: {состояниеГероя}
          </span>
          <button
            className="pult-btn danger sm"
            type="button"
            disabled={!n || отмечено === 0}
            title="Снять отсутствия и опоздания у всех персонажей на выбранные дни"
            onClick={очиститьВсеОтметки}
          >
            Снять у всех
          </button>
        </div>
      </div>
    </div>
  )
}

function pluralDays(n: number): string {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return 'день'
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'дня'
  return 'дней'
}
