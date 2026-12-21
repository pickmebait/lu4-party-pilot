import { useEffect, useMemo, useState } from 'react'
import type { Char, Sub } from '@/types'
import { levelToSave } from '@/lib/classes'
import { привестиНик } from '@/lib/nick'
import { формаОткрыта } from '@/lib/store'
import { AffiliationSelect } from './AffiliationSelect'
import { NickInput } from './NickInput'
import { ClassSelect, LevelInput } from './ClassLevel'
import { AutolootEdit, autolootFromFields } from './AutolootEdit'
import { PaEdit, paFromFields } from './PaEdit'

/**
 * Форма правки персонажа.
 *
 * Живёт отдельно от карточки: ею пользуются оба вида раздела — и широкая
 * карточка, и строка во всю высоту. Держать две копии формы значило бы
 * через месяц поправить одну и забыть про вторую, а расходятся они тихо:
 * правка работает, но не та.
 *
 * Профессия и уровень принадлежат ветке, а имя и принадлежность — самому
 * персонажу. Поэтому форма отдаёт два патча, а не один: иначе правка саба
 * переписала бы профессию основной профессии — или наоборот, и человек
 * обнаружил бы это через месяц.
 *
 * занятые — профессии, которые персонажу уже нельзя занять: своя основная
 * и профессии остальных сабов. Список их не показывает, чтобы не предлагать
 * выбор, который всё равно запрещён.
 */
export function CharEditForm({
  char,
  саб,
  onDone,
  onCancel,
}: {
  char: Char
  саб: Sub | null
  onDone: (патч: Partial<Char>, патчСаба?: Partial<Sub>) => void
  onCancel: () => void
}) {
  const [name, setName] = useState(char.name)
  const [cls, setCls] = useState(саб ? саб.cls : char.cls)
  const [level, setLevel] = useState((саб ? саб.level : char.level) > 0 ? String(саб ? саб.level : char.level) : '')
  const [affil, setAffil] = useState(char.affil)
  const [paFrom, setPaFrom] = useState(char.pa?.from ?? '')
  const [autolootFrom, setAutolootFrom] = useState(char.autoloot?.from ?? '')

  /*
   * Пока форма открыта, базу извне не подставляют.
   *
   * Иначе автозагрузка чужой версии тихо выбросила бы набранное: правка
   * живёт в форме, а не в базе, и человек узнал бы об этом, лишь заметив,
   * что его правки нет в сохранённом.
   */
  useEffect(() => {
    формаОткрыта(true)
    return () => формаОткрыта(false)
  }, [])
  const [paDays, setPaDays] = useState(char.pa?.days ?? 30)
  const [autolootDays, setAutolootDays] = useState(char.autoloot?.days ?? 30)

  const занятые = useMemo(
    () => [char.cls, ...char.subs.filter((s) => s.id !== саб?.id).map((s) => s.cls)],
    [char.cls, char.subs, саб],
  )

  const save = () => {
    const пара = { cls, level: levelToSave(level) }
    // Платный аккаунт — свойство аккаунта, а не ветки: у саба своего нет, так
    // же как принадлежности.
    if (саб) onDone({ name: привестиНик(name), affil }, пара)
    else
      onDone({
        name: привестиНик(name),
        affil,
        ...пара,
        pa: paFromFields(paFrom, paDays),
        autoloot: autolootFromFields(autolootFrom, autolootDays),
      })
  }


  return (
    <div className="edit-form">
      {саб && <div className="edit-sub">Саб-класс</div>}
      <NickInput value={name} onChange={setName} autoFocus />
      <div className="row">
        <div className="grow">
          <ClassSelect value={cls} onChange={setCls} exclude={саб ? занятые : undefined} />
        </div>
        <LevelInput value={level} onChange={setLevel} />
      </div>
      {/* У саба своей принадлежности нет: она принадлежит персонажу целиком. */}
      {!саб && <AffiliationSelect value={affil} onChange={setAffil} />}
      {!саб && (
        <>
          <PaEdit
            from={paFrom}
            days={paDays}
            onFrom={setPaFrom}
            onDays={setPaDays}
            onClear={() => setPaFrom('')}
            заполнено={!!char.pa}
          />
          <AutolootEdit
            from={autolootFrom}
            days={autolootDays}
            onFrom={setAutolootFrom}
            onDays={setAutolootDays}
            onClear={() => setAutolootFrom('')}
            заполнено={!!char.autoloot}
          />
        </>
      )}
      <div className="row">
        <button className="btn tiny primary" onClick={save}>
          Сохранить
        </button>
        <button className="btn tiny" onClick={onCancel}>
          Отмена
        </button>
      </div>
    </div>
  )
}