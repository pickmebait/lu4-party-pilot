import { useMemo, useState } from 'react'
import { TATTOO_SLOTS } from '@/types'
import { removeTattoo, setTattoo, type Branch } from '@/lib/store'
import { TATTOO_BY_ID, TATTOO_DYES, TATTOO_STATS } from '@/lib/tattoos'
import { Portal } from './Portal'
import { IconClose } from './Icons'

const ПО_СТАТУ = new Map<string, number>()
for (const dye of TATTOO_DYES) {
  ПО_СТАТУ.set(dye.stat, (ПО_СТАТУ.get(dye.stat) ?? 0) + 1)
}

/**
 * Три слота татуировок основы или саба.
 *
 * Краска — обычный предмет рынка, поэтому её id лежит в персонаже, а не копия
 * названия: после обновления базы подпись и иконка подтянутся сами. Слоты
 * стоят в один ряд и не сдвигаются при снятии: место краски в игре тоже
 * закреплено за конкретным слотом.
 *
 * Блок собран как строки оружия и брони: подпись слева, три компактные ячейки
 * справа. Раньше это были три высокие карточки под отдельной подписью, и
 * раздел переставал помещаться в экран по высоте.
 */
export function TattooBlock({
  ветка,
  татуировки,
  правый,
}: {
  ветка: Branch
  татуировки: (number | null)[]
  правый: boolean
}) {
  const [слот, setСлот] = useState<number | null>(null)
  const cells = Array.from({ length: TATTOO_SLOTS }, (_, index) => татуировки[index] ?? null)

  return (
    <section className="stack-row stack-tattoo">
      <div className="stack-head tattoo-head">
        <h4>Татуировки</h4>
        <div className="tattoo-slots">
          {cells.map((id, index) => {
            const dye = id ? TATTOO_BY_ID.get(id) : null
            const label = dye?.label ?? (id ? `Краска #${id}` : '')
            if (!id) {
              return правый ? (
                <button
                  key={index}
                  type="button"
                  className="tattoo-cell void"
                  title={`Татуировка ${index + 1}: выбрать краску`}
                  aria-label={`Татуировка ${index + 1}: выбрать краску`}
                  onClick={() => setСлот(index)}
                >
                  +
                </button>
              ) : (
                <div key={index} className="tattoo-cell void ro" title={`Татуировка ${index + 1}: пусто`}>
                  +
                </div>
              )
            }
            return (
              <div key={index} className="tattoo-cell filled">
                <button
                  type="button"
                  className="tattoo-pick"
                  disabled={!правый}
                  title={dye ? `${dye.name} · ${label}` : `Краска #${id}`}
                  aria-label={`Татуировка ${index + 1}: ${label}`}
                  onClick={() => правый && setСлот(index)}
                >
                  {dye ? (
                    <img
                      src={`${import.meta.env.BASE_URL}${dye.icon}`}
                      alt=""
                      width={16}
                      height={16}
                      loading="lazy"
                    />
                  ) : (
                    <span className="tattoo-fallback" aria-hidden="true">
                      ?
                    </span>
                  )}
                  <span className="tattoo-label">{label}</span>
                </button>
                {правый && (
                  <button
                    type="button"
                    className="cell-remove"
                    title={`Снять татуировку ${index + 1}`}
                    aria-label={`Снять татуировку ${index + 1}`}
                    onClick={() => removeTattoo(ветка, index)}
                  >
                    <IconClose />
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {слот !== null && правый && (
        <TattooPicker
          слот={слот}
          текущая={cells[слот]}
          onPick={(itemId) => {
            setTattoo(ветка, слот, itemId)
            setСлот(null)
          }}
          onRemove={() => {
            removeTattoo(ветка, слот)
            setСлот(null)
          }}
          onClose={() => setСлот(null)}
        />
      )}
    </section>
  )
}

export function TattooPicker({
  слот,
  текущая,
  onPick,
  onRemove,
  onClose,
}: {
  слот: number
  текущая: number | null
  onPick: (itemId: number) => void
  onRemove: () => void
  onClose: () => void
}) {
  const [поиск, setПоиск] = useState('')
  const [стат, setСтат] = useState<string | null>(null)
  const rows = useMemo(() => {
    const q = поиск.trim().toLowerCase()
    return TATTOO_DYES.filter((dye) => {
      if (стат && dye.stat !== стат) return false
      if (!q) return true
      return `${dye.label} ${dye.name} ${dye.stat}`.toLowerCase().includes(q)
    })
  }, [поиск, стат])

  return (
    <Portal>
      <div className="modal-backdrop" onClick={onClose}>
        <div
          className="modal tattoo-modal"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === 'Escape') onClose()
          }}
        >
          <h3>Татуировка · слот {слот + 1}</h3>
          <p className="hint">
            Краска даёт прибавку к одному стату и штраф к другому. Подпись показывает оба
            изменения, например «+3 DEX -3 CON».
          </p>
          <input
            className="input"
            type="search"
            placeholder="Поиск: STR, DEX, +3…"
            value={поиск}
            autoFocus
            onChange={(event) => setПоиск(event.target.value)}
          />
          <div className="chips tattoo-filter" role="group" aria-label="Фильтр по стату">
            <button
              type="button"
              className={`chip pick ${стат === null ? 'on' : ''}`}
              aria-pressed={стат === null}
              onClick={() => setСтат(null)}
            >
              все
              <span className="chip-count">{TATTOO_DYES.length}</span>
            </button>
            {TATTOO_STATS.map((s) => (
              <button
                key={s}
                type="button"
                className={`chip pick ${стат === s ? 'on' : ''}`}
                aria-pressed={стат === s}
                onClick={() => setСтат(s)}
              >
                +{s}
                <span className="chip-count">{ПО_СТАТУ.get(s) ?? 0}</span>
              </button>
            ))}
          </div>
          <div className="tattoo-list" role="listbox" aria-label="Краски">
            {rows.map((dye) => (
              <button
                key={dye.id}
                type="button"
                role="option"
                aria-selected={dye.id === текущая}
                className={`tattoo-option${dye.id === текущая ? ' on' : ''}`}
                title={`${dye.name} · #${dye.id}`}
                onClick={() => onPick(dye.id)}
              >
                <img src={`${import.meta.env.BASE_URL}${dye.icon}`} alt="" width={28} height={28} loading="lazy" />
                <span>
                  <b>{dye.label}</b>
                  <small>{dye.name}</small>
                </span>
              </button>
            ))}
            {!rows.length && <p className="hint">Ничего не найдено.</p>}
          </div>
          <div className="form-actions">
            {текущая ? (
              <button type="button" className="btn danger" onClick={onRemove}>
                Убрать
              </button>
            ) : null}
            <button type="button" className="btn" onClick={onClose}>
              Закрыть
            </button>
          </div>
        </div>
      </div>
    </Portal>
  )
}
