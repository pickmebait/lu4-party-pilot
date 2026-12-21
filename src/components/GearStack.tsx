import { useEffect, useState } from 'react'
import {
  ARMOR_SLOTS,
  MAX_ARMOR_SETS,
  MAX_WEAPON_SETS,
  SLOT_GROUPS,
  SLOTS,
  WEAPON_SLOTS,
  type ArmorSet,
  type Char,
  type SlotEntry,
  type SlotKey,
  type TalentPreset,
  type WeaponSet,
} from '@/types'
import type { CatalogApi } from '@/lib/catalog'
import { setLabel } from '@/lib/market'
import type { GearScoreResult } from '@/lib/gear-score'
import type { TalentPoints } from '@/lib/talents'
import { armorSetsOf, weaponSetsOf } from '@/lib/slots'
import {
  addArmorSet,
  addWeaponSet,
  removeArmorSet,
  removeWeaponSet,
  setSlotMod,
  unequipItem,
  type Branch,
} from '@/lib/store'
import { ItemIcon } from './ItemIcon'
import { findVariant } from './ItemPicker'
import { IconClose } from './Icons'
import { TalentBlock } from './TalentBlock'
import { TattooBlock } from './TattooBlock'

export function GearStack({
  ветка,
  слоты,
  допНаборы = [],
  допБроня = [],
  татуировки = [null, null, null],
  таланты = [],
  очкиТалантов = { basic: 0, master: 0, arch: 0, archmaster: 0 },
  cls = '',
  catalog,
  правый,
  score,
  onPick,
  charName,
  charLevel,
}: {
  ветка: Branch
  слоты: Char['slots']
  /** Второй и третий наборы оружия: первый уже лежит в слотах. */
  допНаборы?: readonly WeaponSet[]
  /** Второй и третий наборы брони: первый уже лежит в слотах. */
  допБроня?: readonly ArmorSet[]
  /** Краски в трёх слотах выбранной ветки. */
  татуировки?: readonly (number | null)[]
  /** Четыре пресета талантов выбранной ветки. */
  таланты?: readonly TalentPreset[]
  /** Общий запас очков талантов персонажа. */
  очкиТалантов?: TalentPoints
  /** Профессия ветки — от неё зависят доступные таланты архетипа. */
  cls?: string
  catalog: CatalogApi
  /** Можно ли править эту ветку. У чужого персонажа — только смотреть. */
  правый: boolean
  /** GS ветки: подсказывает, какой набор дал лучший результат. */
  score?: GearScoreResult | null
  onPick: (target: Branch, slot: SlotKey, index: number) => void
  /** Подпись персонажа в шапке окна талантов. */
  charName?: string
  charLevel?: number
}) {
  const наборы = weaponSetsOf(слоты, допНаборы)
  const броня = armorSetsOf(слоты, допБроня)
  const основа: Branch = { charId: ветка.charId, subId: ветка.subId }

  /*
   * Открытый набор у оружия и брони свой: переключение доспеха не должно
   * перелистывать оружие. Номер хранится как индекс, а не как Branch: база
   * могла обновиться с сервера и наборов стать меньше — тогда индекс просто
   * подрезается до последнего существующего.
   */
  const [открытыйНабор, setОткрытыйНабор] = useState(0)
  const [открытаяБроня, setОткрытаяБроня] = useState(0)

  /*
   * При смене саба наборы принадлежат уже другой ветке. Открытым снова
   * становится первый: третий набор основы не должен показываться на сабе,
   * где его никогда не было.
   */
  useEffect(() => {
    setОткрытыйНабор(0)
    setОткрытаяБроня(0)
  }, [ветка.charId, ветка.subId])

  const номерНабора = Math.min(открытыйНабор, наборы.length - 1)
  const номерБрони = Math.min(открытаяБроня, броня.length - 1)
  const набор = наборы[номерНабора]
  const доспех = броня[номерБрони]
  const веткаНабора: Branch =
    номерНабора === 0 ? основа : { ...основа, weaponSet: номерНабора }
  const веткаБрони: Branch =
    номерБрони === 0 ? основа : { ...основа, armorSet: номерБрони }

  const добавитьНабор = () => {
    const номер = addWeaponSet(основа)
    if (номер !== null) setОткрытыйНабор(номер)
  }

  const удалитьНабор = () => {
    if (наборы.length <= 1) return
    removeWeaponSet(основа, номерНабора)
    // Открытым становится соседний набор: предыдущий, если убрали последний,
    // иначе тот, что встал на освободившееся место.
    setОткрытыйНабор(Math.min(номерНабора, наборы.length - 2))
  }

  const добавитьБроню = () => {
    const номер = addArmorSet(основа)
    if (номер !== null) setОткрытаяБроня(номер)
  }

  const удалитьБроню = () => {
    if (броня.length <= 1) return
    removeArmorSet(основа, номерБрони)
    setОткрытаяБроня(Math.min(номерБрони, броня.length - 2))
  }

  return (
    <div className="gear-stack">
      <TattooBlock ветка={основа} татуировки={[...татуировки]} правый={правый} />
      <TalentBlock
        ветка={основа}
        таланты={[...таланты]}
        очкиТалантов={очкиТалантов}
        cls={cls}
        правый={правый}
        charName={charName}
        charLevel={charLevel}
      />

      {SLOT_GROUPS.map((group) => {
        if (group.key === 'weapon') {
          return (
            <section key={group.key} className="stack-row stack-weapon">
              <SetTabs
                подпись="Оружие"
                набор="оружия"
                количество={наборы.length}
                открытый={номерНабора}
                предел={MAX_WEAPON_SETS}
                правый={правый}
                лучший={score?.weaponSet}
                onSelect={setОткрытыйНабор}
                onAdd={добавитьНабор}
                onRemove={удалитьНабор}
              />
              <div
                className="stack-slots"
                role="tabpanel"
                aria-label={`Набор оружия ${номерНабора + 1}`}
              >
                {WEAPON_SLOTS.map((key) => (
                  <SlotCells
                    key={key}
                    ветка={веткаНабора}
                    cells={набор[key]}
                    catalog={catalog}
                    slot={key}
                    правый={правый}
                    onPick={(index) => onPick(веткаНабора, key, index)}
                  />
                ))}
              </div>
            </section>
          )
        }

        if (group.key === 'armor') {
          return (
            <section key={group.key} className="stack-row stack-armor">
              <SetTabs
                подпись="Броня"
                набор="брони"
                количество={броня.length}
                открытый={номерБрони}
                предел={MAX_ARMOR_SETS}
                правый={правый}
                лучший={score?.armorSet}
                onSelect={setОткрытаяБроня}
                onAdd={добавитьБроню}
                onRemove={удалитьБроню}
              />
              <div
                className="stack-slots"
                role="tabpanel"
                aria-label={`Набор брони ${номерБрони + 1}`}
              >
                {ARMOR_SLOTS.map((key) => (
                  <SlotCells
                    key={key}
                    ветка={веткаБрони}
                    cells={доспех[key]}
                    catalog={catalog}
                    slot={key}
                    правый={правый}
                    onPick={(index) => onPick(веткаБрони, key, index)}
                  />
                ))}
              </div>
            </section>
          )
        }

        return (
          <section key={group.key} className={`stack-row stack-${group.key}`}>
            <h4>{group.label}</h4>
            <div className="stack-slots">
              {group.slots.map((key) => (
                <SlotCells
                  key={key}
                  ветка={основа}
                  cells={слоты[key] ?? []}
                  catalog={catalog}
                  slot={key}
                  правый={правый}
                  onPick={(index) => onPick(основа, key, index)}
                />
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

/**
 * Вкладки наборов и действия над ними.
 *
 * Раньше каждый набор рисовался отдельным блоком друг под другом: к третьему
 * набору карточка вырастала так, что в экран помещался один персонаж. Теперь
 * у группы одна панель и полоска вкладок — номера наборов рядом с подписью,
 * а справа добавление и удаление открытого. Удалять последний набор нельзя:
 * хотя бы один должен остаться, иначе ветке некуда надевать оружие.
 */
function SetTabs({
  подпись,
  набор,
  количество,
  открытый,
  предел,
  правый,
  лучший,
  onSelect,
  onAdd,
  onRemove,
}: {
  подпись: string
  /** Родительный падеж: «набор оружия», «набор брони». */
  набор: string
  количество: number
  открытый: number
  предел: number
  правый: boolean
  /** Индекс набора, который вошёл в лучший комплект по GS. */
  лучший?: number
  onSelect: (index: number) => void
  onAdd: () => void
  onRemove: () => void
}) {
  // Единственный набор всегда «лучший»: звёздочка нужна только там, где
  // есть с чем сравнивать.
  const показыватьЛучший = количество > 1 && лучший !== undefined
  const лучшийНомер = показыватьЛучший ? лучший + 1 : null

  return (
    <div className="stack-head">
      <h4>{подпись}</h4>
      <div className="segmented set-tabs" role="tablist" aria-label={`Наборы ${набор}`}>
        {Array.from({ length: количество }, (_, i) => (
          <button
            key={i}
            type="button"
            role="tab"
            className={`${i === открытый ? 'on' : ''}${
              показыватьЛучший && i === лучший ? ' best' : ''
            }`.trim()}
            aria-selected={i === открытый}
            aria-label={`Набор ${набор} ${i + 1}${
              показыватьЛучший && i === лучший ? ', лучший по GS' : ''
            }`}
            title={`Набор ${набор} ${i + 1}${
              лучшийНомер === null
                ? ''
                : i === лучший
                  ? ' · лучший по GS (в текущем комплекте)'
                  : ` · лучший по GS — набор ${лучшийНомер}`
            }`}
            onClick={() => onSelect(i)}
          >
            {i + 1}
          </button>
        ))}
      </div>
      {правый && (
        <div className="stack-actions">
          {количество < предел && (
            <button
              type="button"
              className="btn tiny"
              title={`Добавить ещё один набор ${набор}`}
              onClick={onAdd}
            >
              Добавить
            </button>
          )}
          <button
            type="button"
            className="set-del"
            disabled={количество <= 1}
            aria-label={`Удалить открытый набор ${набор}`}
            title={
              количество <= 1
                ? `Нельзя удалить последний набор ${набор}`
                : `Удалить открытый набор ${набор}`
            }
            onClick={onRemove}
          >
            <IconClose size={10} />
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * Ячейки одного слота: у серёг и колец их по две, у остальных по одной.
 *
 * Обёртка разворачивается в ячейки через display: contents — благодаря этому
 * ячейки разных слотов становятся соседями сетки, у брони пять ячеек в
 * столбик, у бижутерии тоже пять, и пары не рвутся.
 */
function SlotCells({
  ветка,
  cells,
  catalog,
  slot,
  правый,
  onPick,
}: {
  ветка: Branch
  cells: readonly (SlotEntry | null)[]
  catalog: CatalogApi
  slot: SlotKey
  правый: boolean
  onPick: (index: number) => void
}) {
  const def = SLOTS[slot]
  const arr = cells

  return (
    <div className="gear-slot">
      {arr.map((entry, i) => {
        if (!entry) {
          /*
           * Пустая ячейка — не кнопка. У чужого персонажа она просто не
           * нажимается, а в форме правки открывает пикер напрямую: пикер —
           * тот же клик по месту, что был и раньше, но без накладных расходов
           * на понятие «выбрать пустую ячейку».
           */
          if (!правый) {
            return (
              <div key={i} className="gear-cell void ro" title={`${def.label}: пусто`}>
                +
              </div>
            )
          }
          return (
            <button
              key={i}
              className="gear-cell void"
              title={`${def.label}: выбрать предмет`}
              onClick={() => onPick(i)}
            >
              +
            </button>
          )
        }

        const item = catalog.byId(entry.itemId)
        const name = catalog.nameOf(entry.itemId)
        const вариант = findVariant(catalog, entry.itemId, entry)
        const grade = item?.grade
        const gradeCss = gradeCode(grade)
        const mod = entry.mod ?? 0
        const редкие = item?.rareEffects?.length
          ? item.rareEffects
          : item?.rareEffect
            ? [item.rareEffect]
            : []
        const активныеБонусы = (item?.enchantBonuses ?? []).filter((б) => mod >= б.mod)

        /*
         * Вторая ячейка пары — призрак. У парного и двуручного оружия,
         * а также у цельной брони на экране две ячейки, но предмет один.
         * Вторая ячейка только показывает, что место занято: без SA,
         * редкого эффекта, заточки и кнопок, иначе она выглядит как
         * отдельная вещь, которой нет.
         */
        const ghost = entry.spans === true

        return (
          <div
            key={i}
            className={`gear-cell filled ${
              gradeCss !== null ? `g${gradeCss}` : ''
            } ${entry.spans ? 'spans' : ''}${ghost ? ' ghost' : ''}`}
            title={
              ghost
                ? `${def.label}: ${name} · занимает два слота`
                : [
                    `${def.label}: ${name}`,
                    grade ? `ранг ${grade}` : '',
                    item ? setLabel(item) : '',
                    `№${entry.itemId}`,
                    entry.mod ? `заточка +${entry.mod}` : '',
                    entry.sa ? `SA: ${entry.sa}` : '',
                    entry.sa && item?.saCommon?.description
                      ? `общее для всех SA: ${item.saCommon.description}`
                      : '',
                    ...активныеБонусы.map((б) => `с +${б.mod}: ${б.description}`),
                    entry.rare
                      ? `редкий эффект: ${редкие
                          .map((э) => [э.name, э.description].filter(Boolean).join(': '))
                          .join('; ')}`
                      : '',
                    entry.spans ? 'занимает два слота' : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')
            }
          >
            {/*
              Иконка берётся из справочника, а не из названия: двенадцать
              одинаковых иконок на ткани в ячейке одинаково бесполезны, и
              текстура — единственное, что их различает.
            */}
            <div className="cell-icon">
              <ItemIcon item={item} icon={вариант?.icon} name={name} />
            </div>
            {/* Грейд перед названием: в списке вещей он уже стоит так же. */}
            {!ghost && grade && (
              <span className={`tag grade cell-grade g-${grade}`}>{grade}</span>
            )}
            <span className="cell-name">{name}</span>
            {/* Выбранные свойства видны метками: без них непонятно, что
                SA и редкий эффект действительно записались. На второй
                ячейке пары этих меток быть не должно. */}
            {!ghost && (entry.sa || entry.rare || активныеБонусы.length > 0) && (
              <span className="cell-effects">
                {entry.sa && (
                  <span
                    className="cell-effect"
                    title={`SA: ${entry.sa}${
                      item?.saCommon?.description
                        ? ` · общее: ${item.saCommon.description}`
                        : ''
                    }`}
                  >
                    {entry.sa}
                  </span>
                )}
                {entry.rare && (
                  <span
                    className="cell-effect rare"
                    title={
                      редкие.length
                        ? `Редкий эффект: ${редкие
                            .map((э) => [э.name, э.description].filter(Boolean).join(': '))
                            .join('; ')}`
                        : 'Редкий эффект'
                    }
                  >
                    R
                  </span>
                )}
                {активныеБонусы.map((б, j) => (
                  <span
                    className="cell-effect bonus"
                    key={j}
                    title={`Бонус заточки +${б.mod}: ${б.description}`}
                  >
                    +{б.mod}
                  </span>
                ))}
              </span>
            )}

            {/*
              Заточка — одной строкой: сначала число, справа кнопки. Стоит
              перед снятием, а само снятие появляется при наведении на
              ячейку, чтобы крестик не висел на каждой вещи постоянно.
            */}
            {ghost ? (
              <span className="cell-ghost-mark" title="Предмет занимает два слота">
                2 слота
              </span>
            ) : (
              <div className="cell-enchant">
                <span className={`mod-value${mod > 0 ? ' on' : ''}`}>+{mod}</span>
                {/* Кнопки — только своей вещи: чужую заточка не трогает. */}
                {правый && (
                  <>
                    <button
                      className="mod-btn"
                      onClick={() => setSlotMod(ветка, slot, i, mod + 1)}
                      title="Добавить заточку на 1"
                    >
                      +
                    </button>
                    <button
                      className="mod-btn"
                      onClick={() => setSlotMod(ветка, slot, i, mod - 1)}
                      title="Убавить заточку на 1"
                    >
                      −
                    </button>
                  </>
                )}
              </div>
            )}

            {/* Снятие — по наведению на ячейку, но место под него оставлено
                всегда: иначе название прыгало бы при каждом касании. */}
            {правый && !ghost && (
              <button
                className="cell-remove"
                title="Снять"
                onClick={() => unequipItem(ветка, slot, i)}
              >
                <IconClose />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** Числовой код грейда для цвета рамки, либо null если грейда нет. */
function gradeCode(grade?: string): number | null {
  if (!grade) return null
  const codes: Record<string, number> = {
    NG: 0,
    D: 1,
    C: 2,
    B: 3,
    A: 4,
    S: 5,
  }
  return codes[grade] ?? null
}
