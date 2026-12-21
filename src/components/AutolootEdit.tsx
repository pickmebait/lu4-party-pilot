/**
 * Правка автолута в форме персонажа.
 *
 * Повторяет блок ПА: дата покупки и срок, а рядом сразу видно остаток.
 * Поля пустые — автолут не заполнен. В списке сроков есть «Навсегда»:
 * вечные браслеты и агатионы автолута не истекают.
 */
import { useMemo } from 'react'
import type { Autoloot } from '@/types'
import { AUTOLOOT_DAYS } from '@/types'
import { autolootLeft, autolootUrgency, isAutolootForever } from '@/lib/autoloot'
import { IconClose } from './Icons'

export function AutolootEdit({
  from,
  days,
  onFrom,
  onDays,
  onClear,
  заполнено,
}: {
  from: string
  days: number
  onFrom: (v: string) => void
  onDays: (v: number) => void
  onClear: () => void
  заполнено: boolean
}) {
  /*
   * Ноль — «Навсегда», остальные сроки — из списка игры плюс текущее
   * значение: запись с нестандартным сроком не должна пропадать из выбора.
   */
  const варианты = useMemo(() => {
    const положительные = [...new Set<number>([...AUTOLOOT_DAYS, days].filter((d) => d > 0))].sort(
      (a, b) => a - b,
    )
    return [0, ...положительные]
  }, [days])

  const осталось = autolootLeft(from ? { from, days } : undefined)
  const вечный = isAutolootForever(from ? { from, days } : undefined)

  return (
    <div className="pa-edit autoloot-edit">
      <div className="pa-edit-title">
        Автолут
        {осталось !== null && (
          <span className={`pa-edit-left${autolootUrgency(осталось) === 'low' ? ' low' : ''}`}>
            {вечный
              ? 'навсегда'
              : осталось > 0
                ? `осталось ${осталось} дн.`
                : осталось === 0
                  ? 'истекает сегодня'
                  : 'истёк'}
          </span>
        )}
      </div>

      <div className="pa-edit-fields">
        <label>
          Дата покупки
          <input className="input" type="date" value={from} onChange={(e) => onFrom(e.target.value)} />
        </label>

        <label>
          На сколько
          <select className="input" value={days} onChange={(e) => onDays(Number(e.target.value))}>
            {варианты.map((d) => (
              <option key={d} value={d}>
                {d === 0 ? 'Навсегда' : `${d} дн.`}
              </option>
            ))}
          </select>
        </label>

        {заполнено && (
          <button className="btn pa-edit-clear" onClick={onClear} title="Убрать дату и срок">
            <IconClose />
          </button>
        )}
      </div>

      {осталось === null && <p className="hint">Пусто — автолут не заполнен.</p>}
    </div>
  )
}

/** Собирает пару из полей формы: пустая дата означает «не заполнено». */
export function autolootFromFields(from: string, days: number): Autoloot | undefined {
  return from ? { from, days } : undefined
}
