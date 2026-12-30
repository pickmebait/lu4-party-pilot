import { useEffect, useState, type FormEvent } from 'react'
import {
  MAX_PARTY_EVENT_NAME,
  formatDay,
  parseMinutes,
} from '@/lib/schedule'
import { addPartyEvent, removePartyEvent, формаОткрыта, useDb } from '@/lib/store'
import { useBackdropDismiss, useEscapeClose } from '@/lib/modal'
import { eventRepeatLabel, eventTimeLabel, partyEventToGame } from '@/lib/l2events'
import {
  PARTY_TIME_ZONE,
  inUserZone,
  instantOfWallTime,
  wallTimeAt,
} from '@/lib/timezone'
import { IconClose } from './Icons'

const ДНИ_ПОВТОРА: { value: number; label: string }[] = [
  { value: 1, label: 'Пн' },
  { value: 2, label: 'Вт' },
  { value: 3, label: 'Ср' },
  { value: 4, label: 'Чт' },
  { value: 5, label: 'Пт' },
  { value: 6, label: 'Сб' },
  { value: 7, label: 'Вс' },
]

/**
 * Окно добавления ивента пати.
 *
 * Мастер вводит название, дату и время в своём поясе; в базу, как и у
 * остальных событий расписания, уходят московские дата и время. Уже
 * добавленные ивенты перечислены здесь же, чтобы ошибочный можно было убрать.
 */
export function PartyEventModal({
  initialDate,
  initialTime,
  timeZone,
  onClose,
}: {
  /** День клетки календаря, на которую открыли окно. */
  initialDate: string
  /** Время в виде поля «21:00» — в поясе пользователя. */
  initialTime: string
  timeZone: string
  onClose: () => void
}) {
  const db = useDb()
  const [название, setНазвание] = useState('')
  const [дата, setДата] = useState(initialDate)
  const [датаКонца, setДатаКонца] = useState('')
  const [время, setВремя] = useState(initialTime)
  const [времяКонца, setВремяКонца] = useState('')
  const [дниНедели, setДниНедели] = useState<number[]>([])
  const [ошибка, setОшибка] = useState('')

  useEffect(() => {
    формаОткрыта(true)
    return () => формаОткрыта(false)
  }, [])

  useEscapeClose(onClose)
  const backdrop = useBackdropDismiss(onClose)

  const можно = Boolean(название.trim() && дата && время)

  const добавить = (event: FormEvent) => {
    event.preventDefault()
    if (!можно) return
    const минуты = parseMinutes(время)
    if (!время.includes(':') || !Number.isFinite(минуты)) {
      setОшибка('Укажите время в формате ЧЧ:ММ.')
      return
    }
    let длительность = 0
    if (времяКонца) {
      if (!времяКонца.includes(':')) {
        setОшибка('Укажите время окончания в формате ЧЧ:ММ.')
        return
      }
      const минутыКонца = parseMinutes(времяКонца)
      if (!Number.isFinite(минутыКонца)) {
        setОшибка('Укажите время окончания в формате ЧЧ:ММ.')
        return
      }
      if (минутыКонца !== минуты) {
        длительность = (минутыКонца - минуты + 24 * 60) % (24 * 60)
      }
    }
    if (датаКонца && датаКонца < дата) {
      setОшибка('Дата окончания не может быть раньше даты начала.')
      return
    }
    const момент = instantOfWallTime({ key: дата, minutes: минуты }, timeZone)
    const московское = wallTimeAt(момент, PARTY_TIME_ZONE)
    let московскийКонец: string | undefined
    if (датаКонца) {
      const конецМомент = instantOfWallTime(
        { key: датаКонца, minutes: минуты },
        timeZone,
      )
      const конецМосквы = wallTimeAt(конецМомент, PARTY_TIME_ZONE)
      if (конецМосквы.key < московское.key) {
        setОшибка('Дата окончания не может быть раньше даты начала.')
        return
      }
      if (
        конецМосквы.key > московское.key ||
        (дниНедели.length > 0 && конецМосквы.key === московское.key)
      ) {
        московскийКонец = конецМосквы.key
      }
    }
    const московскоеВремяКонца =
      длительность > 0 ? (московское.minutes + длительность) % (24 * 60) : undefined
    const id = addPartyEvent({
      name: название,
      date: московское.key,
      endDate: московскийКонец,
      time: московское.minutes,
      endTime: московскоеВремяКонца,
      weekdays: дниНедели,
      duration: длительность,
    })
    if (!id) {
      setОшибка('Проверьте название, дату и время.')
      return
    }
    onClose()
  }

  const события = db.schedule.partyEvents
  const вСвоёмПоясе = timeZone !== PARTY_TIME_ZONE

  return (
    <div className="modal-backdrop" {...backdrop}>
      <div
        className="modal pult-pe-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pult-pe-title"
      >
        <div className="modal-head">
          <h3 id="pult-pe-title">Добавить ивент пати</h3>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="Закрыть">
            <IconClose />
          </button>
        </div>

        <p className="hint">
          Ивент пати появится в календаре и в «Событиях рядом» отдельным цветом.
          {вСвоёмПоясе
            ? ` Время в вашем поясе (${timeZone}); в базу сохраняется по Москве.`
            : ' Время указывается по Москве.'}{' '}
          Дата и время окончания необязательны: без них событие будет точкой в указанное время.
          Отмеченные дни недели включают повтор с даты начала (и до даты окончания, если она указана).
        </p>

        <form className="form pult-pe-form" onSubmit={добавить}>
          <label>
            Название
            <input
              className="input"
              value={название}
              maxLength={MAX_PARTY_EVENT_NAME}
              placeholder="например: Сбор на фарм"
              autoFocus
              onChange={(e) => {
                setНазвание(e.target.value)
                setОшибка('')
              }}
            />
          </label>
          <div className="pult-pe-row">
            <label>
              Дата
              <input
                className="input"
                type="date"
                value={дата}
                required
                onChange={(e) => {
                  const новая = e.target.value
                  setДата(новая)
                  if (новая && датаКонца && датаКонца < новая) setДатаКонца('')
                  setОшибка('')
                }}
              />
            </label>
            <label>
              Время
              <input
                className="input"
                type="time"
                value={время}
                required
                onChange={(e) => {
                  setВремя(e.target.value)
                  setОшибка('')
                }}
              />
            </label>
          </div>
          <div className="pult-pe-row pult-pe-end-row">
            <label>
              Дата окончания
              <input
                className="input"
                type="date"
                value={датаКонца}
                min={дата || undefined}
                onChange={(e) => {
                  setДатаКонца(e.target.value)
                  setОшибка('')
                }}
              />
            </label>
            <label>
              Время окончания
              <input
                className="input"
                type="time"
                value={времяКонца}
                onChange={(e) => {
                  setВремяКонца(e.target.value)
                  setОшибка('')
                }}
              />
            </label>
          </div>
          <div className="pult-pe-repeat">
            <span className="pult-pe-repeat-label">Повтор по дням недели</span>
            <div className="pult-pe-days" role="group" aria-label="Повтор по дням недели">
              {ДНИ_ПОВТОРА.map((д) => {
                const отмечен = дниНедели.includes(д.value)
                return (
                  <label
                    key={д.value}
                    className={`pult-pe-day${отмечен ? ' on' : ''}`}
                    title={`Повторять по ${д.label.toLowerCase()}`}
                  >
                    <input
                      type="checkbox"
                      checked={отмечен}
                      onChange={() =>
                        setДниНедели((было) =>
                          было.includes(д.value)
                            ? было.filter((x) => x !== д.value)
                            : [...было, д.value].sort((a, b) => a - b),
                        )
                      }
                    />
                    <span>{д.label}</span>
                  </label>
                )
              })}
            </div>
          </div>
          {ошибка && (
            <div className="pult-pe-error" role="alert">
              {ошибка}
            </div>
          )}
          <div className="form-actions">
            <button className="btn" type="button" onClick={onClose}>
              Отмена
            </button>
            <button className="btn primary" type="submit" disabled={!можно}>
              Добавить
            </button>
          </div>
        </form>

        {события.length > 0 && (
          <div className="pult-pe-existing">
            <div className="pult-pe-existing-title">
              Добавленные ивенты <span className="cnt">{события.length}</span>
            </div>
            <ul className="pult-pe-list">
              {события.map((pe) => {
                const wall = inUserZone(pe.date, pe.time, timeZone)
                const конец = pe.endDate
                  ? inUserZone(pe.endDate, pe.time, timeZone)
                  : null
                const событие = partyEventToGame(pe)
                const повтор = eventRepeatLabel(событие)
                const диапазон =
                  конец && конец.key !== wall.key
                    ? `${formatDay(wall.key)} – ${formatDay(конец.key)}`
                    : formatDay(wall.key)
                const датаТекст = повтор
                  ? `${повтор}${конец && конец.key !== wall.key ? ` до ${formatDay(конец.key)}` : ''}`
                  : диапазон
                const меткаВремени = eventTimeLabel(событие, wall.key, timeZone)
                return (
                  <li key={pe.id}>
                    <span className="pult-ev-dot party" aria-hidden="true" />
                    <span className="pult-pe-name" title={pe.name}>
                      {pe.name}
                    </span>
                    <span className="pult-pe-when">
                      {датаТекст} · {меткаВремени}
                    </span>
                    <button
                      className="icon-btn tiny"
                      type="button"
                      title="Убрать ивент"
                      aria-label={`Убрать ивент «${pe.name}»`}
                      onClick={() => removePartyEvent(pe.id)}
                    >
                      <IconClose />
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </div>
    </div>
  )
}
