import { useState } from 'react'
import { AFFILIATIONS } from '@/types'
import type { CatalogApi } from '@/lib/catalog'
import { useAccess } from '@/lib/access'
import { useBackdropDismiss, useEscapeClose } from '@/lib/modal'
import { addChar, emptyChar, useDb } from '@/lib/store'
import { sortedChars } from '@/lib/derived'
import { СписокПерсонажей, type Вид, type Фильтр } from './CharList'
import { QuickAddForm } from './QuickAddForm'
import { SegPill } from './SegPill'
import { SlotPicker, type PickerTarget } from './SlotPicker'

/*
 * Вид и фильтр начинаются с одного и того же места при каждом входе в раздел:
 * строка и «Все». Так проще найти нужного человека, а выбранную колонку или
 * чужую принадлежность не приходится сбрасывать вручную. Обновление базы
 * раздел не пересоздаёт, поэтому выбранный вид во время работы не слетает.
 */
const НАЧАЛЬНЫЙ_ВИД: Вид = 'строка'
const НАЧАЛЬНЫЙ_ФИЛЬТР: Фильтр = 'все'

const ВИДЫ: { key: Вид; label: string; подсказка: string }[] = [
  { key: 'строка', label: 'Строка', подсказка: 'Персонажи в строку, карточка целиком' },
  { key: 'колонка', label: 'Колонка', подсказка: 'Персонажи в столбец, компактно' },
]

const ФИЛЬТРЫ: { key: Фильтр; label: string }[] = [
  { key: 'все', label: 'Все' },
  ...AFFILIATIONS.map((a) => ({ key: a.key, label: a.label })),
]

export function CharsView({ catalog }: { catalog: CatalogApi }) {
  const [target, setTarget] = useState<PickerTarget | null>(null)
  const [quickAdd, setQuickAdd] = useState(false)
  const [фильтр, setФильтр] = useState<Фильтр>(НАЧАЛЬНЫЙ_ФИЛЬТР)
  const [вид, setВид] = useState<Вид>(НАЧАЛЬНЫЙ_ВИД)
  useEscapeClose(() => setQuickAdd(false), quickAdd)
  const quickAddBackdrop = useBackdropDismiss(() => setQuickAdd(false))

  const выбратьФильтр = (новый: Фильтр) => {
    setФильтр(новый)
  }
  const выбратьВид = (новый: Вид) => {
    setВид(новый)
  }

  const db = useDb()
  const { master, ownCharId } = useAccess()
  // Свой персонаж — сверху: его ищут в первую очередь, а найти его в
  // середине списка приходилось бы перебирать чужие карточки.
  const все = sortedChars(db.chars, ownCharId)
  const показанные = фильтр === 'все' ? все : все.filter((c) => c.affil === фильтр)

  return (
    <section className="view">
      <div className="view-head chars-head">
        <div className="view-actions affil chars-filters">
          {/*
           * Фильтр и вид стоят слева, как в расписании и сводке: заголовок
           * раздела повторял бы подпись вкладки, а место нужно самим
           * карточкам. Кнопка добавления — справа, у неё другое назначение.
           */}
          <SegPill
            варианты={ФИЛЬТРЫ}
            значение={фильтр}
            onВыбрать={выбратьФильтр}
            ariaLabel="Фильтр по принадлежности"
          />
          <SegPill
            варианты={ВИДЫ.map((в) => ({
              key: в.key,
              label: в.label,
              title: в.подсказка,
            }))}
            значение={вид}
            onВыбрать={выбратьВид}
            ariaLabel="Вид раздела"
          />
          {фильтр !== 'все' && (
            <span className="head-note">
              показано {показанные.length} из {все.length}
            </span>
          )}
        </div>

        {/*
          Добавление персонажа доступно только мастеру: новый персонаж не
          может оказаться «своим» у того, кто вошёл по токену персонажа,
          и сервер такой состав всё равно не примет.
        */}
        {master && (
          <button className="btn tiny primary chars-add" onClick={() => setQuickAdd(true)}>
            <span className="chars-add-long">Добавить персонажа</span>
            <span className="chars-add-short">Добавить</span>
          </button>
        )}
      </div>

      <div className={вид === 'строка' ? 'chars-grid' : 'chars-col'}>
        <СписокПерсонажей
          вид={вид}
          chars={показанные}
          всего={все.length}
          фильтр={фильтр}
          сбросить={() => выбратьФильтр('все')}
          catalog={catalog}
          onPick={(ветка, slot, index) => setTarget({ ...ветка, slot, index })}
          charTags={db.charTags}
        />
      </div>

      {quickAdd && (
        <div className="modal-backdrop" {...quickAddBackdrop}>
          <div className="modal small">
            <h3>Новый персонаж</h3>
            <QuickAddForm
              onDone={(name, cls, level, affil) => {
                addChar({ ...emptyChar(), name, cls, level, affil })
                setQuickAdd(false)
              }}
              onCancel={() => setQuickAdd(false)}
            />
          </div>
        </div>
      )}

      {target && <SlotPicker target={target} catalog={catalog} onClose={() => setTarget(null)} />}
    </section>
  )
}
