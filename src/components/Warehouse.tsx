import { useMemo, useState } from 'react'
import type { CatalogApi } from '@/lib/catalog'
import { useAccess, useOwnCharName } from '@/lib/access'
import {
  addToWarehouse,
  dropFromWarehouse,
  setWarehouseCount,
  takeFromWarehouse,
  useDb,
} from '@/lib/store'
import { formatAgo, formatStamp, plural } from '@/lib/util'
import { gradeCode, gradeLabel } from '@/types'
import { ItemPicker, matches } from './ItemPicker'
import { ItemIcon } from './ItemIcon'
import { ReadOnlyNote } from './ReadOnlyNote'
import { SetsBlock } from './SetsBlock'

export function WarehouseView({ catalog }: { catalog: CatalogApi }) {
  const db = useDb()
  // Казна общая: токен персонажа её не правит.
  const { canEditParty: правый } = useAccess()
  const имяСвоего = useOwnCharName()
  const [q, setQ] = useState('')
  const [showLog, setShowLog] = useState(false)
  const [picking, setPicking] = useState(false)

  const rows = useMemo(() => {
    const list = db.warehouse.stacks
      .map((s) => ({
        ...s,
        name: catalog.nameOf(s.itemId),
        grade: catalog.byId(s.itemId)?.grade,
      }))
      .filter((s) => matches(s.name, q) || String(s.itemId) === q.trim())
    return list.sort((a, b) => a.name.localeCompare(b.name, 'ru'))
  }, [db.warehouse.stacks, q, catalog])

  const totals = useMemo(
    () => ({
      kinds: db.warehouse.stacks.length,
      items: db.warehouse.stacks.reduce((a, s) => a + s.count, 0),
    }),
    [db.warehouse.stacks],
  )

  const history = useMemo(
    () =>
      [...db.warehouse.log]
        .filter((l) => matches(catalog.nameOf(l.itemId), q))
        .slice(0, 200),
    [db.warehouse.log, q, catalog],
  )

  return (
    <section className="view">
      <div className="view-head">
        <h2>
          Общая казна{' '}
          <span className="muted">
            {totals.kinds} {plural(totals.kinds, 'позиция', 'позиции', 'позиций')} ·{' '}
            {totals.items} шт.
          </span>
        </h2>
        <div className="view-actions">
          <button className="btn" onClick={() => setShowLog((v) => !v)}>
            {showLog ? 'Скрыть историю' : `История (${db.warehouse.log.length})`}
          </button>
          {правый && (
            <button className="btn primary" onClick={() => setPicking(true)}>
              + Положить
            </button>
          )}
        </div>
      </div>

      {!правый && <ReadOnlyNote имя={имяСвоего} />}

      <input
        className="input filter-wide"
        placeholder="Поиск по названию или id…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />

      {rows.length === 0 && (
        <div className="empty">
          <p>Казна пуста.</p>
          <p className="hint">
            Кнопка «+ Положить» записывает предмет и сразу запоминает, кто его положил. Когда кто-то
            забирает вещь — жми «−», и запись появится в истории.
          </p>
        </div>
      )}

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Предмет</th>
              <th className="num">Кол-во</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const код = gradeCode(s.grade)
              return (
                <tr key={s.itemId}>
                  <td>
                    <div className="cell-title">
                      <ItemIcon item={catalog.byId(s.itemId)} name={s.name} size={28} />
                      <span className={код !== null ? `chip grade g${код}` : ''}>{s.name}</span>
                      {s.grade && <span className="chip grade">{gradeLabel(s.grade)}</span>}
                    </div>
                    <div className="cell-id">#{s.itemId}</div>
                  </td>
                  <td className="num">
                    {правый ? (
                      <div className="counter">
                        <button
                          className="icon-btn tiny"
                          title="Забрать одну штуку"
                          onClick={() => takeFromWarehouse(s.itemId, 1)}
                        >
                          −
                        </button>
                        <input
                          className="input tiny-input"
                          inputMode="numeric"
                          value={s.count}
                          onChange={(e) =>
                            setWarehouseCount(s.itemId, Number(e.target.value.replace(/\D/g, '')))
                          }
                        />
                        <button
                          className="icon-btn tiny"
                          title="Положить одну штуку"
                          onClick={() => addToWarehouse(s.itemId, 1)}
                        >
                          +
                        </button>
                      </div>
                    ) : (
                      <span className="counter-count">{s.count}</span>
                    )}
                  </td>
                  {правый ? (
                    <td className="right">
                      <button
                        className="icon-btn danger tiny"
                        title="Убрать позицию из казны"
                        onClick={() => dropFromWarehouse(s.itemId)}
                      >
                        🗑
                      </button>
                    </td>
                  ) : (
                    /* Пустая ячейка третьего столбца: иначе строки прижало бы
                       влево и шапка разошлась с ними по числу столбцов. */
                    <td className="right" />
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {showLog && (
        <div className="log-panel">
          <h3>История операций</h3>
          {history.length === 0 ? (
            <p className="hint">Пока пусто.</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Кто</th>
                  <th>Предмет</th>
                  <th className="num">Кол-во</th>
                  <th>Когда</th>
                </tr>
              </thead>
              <tbody>
                {history.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <span className={`chip ${l.dir === 'in' ? 'in' : 'out'}`}>
                        {l.dir === 'in' ? ' положил' : ' забрал'}
                      </span>{' '}
                      {l.who}
                    </td>
                    <td>{catalog.nameOf(l.itemId)}</td>
                    <td className="num">{l.count}</td>
                    <td className="muted" title={formatStamp(l.ts)}>
                      {formatAgo(l.ts)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      <SetsBlock catalog={catalog} />

      {picking && (
        <ItemPicker
          catalog={catalog}
          title="Что кладём в казну?"
          variants={false}
          onPick={(itemId) => addToWarehouse(itemId, 1)}
          onClose={() => setPicking(false)}
        />
      )}
    </section>
  )
}
