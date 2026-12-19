import { useState } from 'react'
import { TALENT_PRESETS, type TalentPreset } from '@/types'
import type { Branch } from '@/lib/store'
import { presetSpentPoints, spentTotal, type TalentPoints } from '@/lib/talents'
import { TalentModal } from './TalentModal'

export { TalentModal }

function presetLabel(preset: TalentPreset | undefined, index: number): string {
  const name = preset?.name?.trim()
  return name || `Пресет ${index + 1}`
}

function presetTotal(preset: TalentPreset | undefined, cls: string): number {
  return spentTotal(presetSpentPoints(preset, cls))
}

/**
 * Четыре пресета талантов основы или саба.
 *
 * Как и татуировки, блок стоит одной строкой: подпись слева и ячейки справа.
 * Ячейка — не талант, а пресет: в ней название (до 16 символов) и сколько
 * очков в нём потрачено. По нажатию открывается окно, где пресеты
 * переключаются вкладками, а таланты выбираются по видам очков.
 */
export function TalentBlock({
  ветка,
  таланты,
  очкиТалантов,
  cls,
  правый,
  charName,
  charLevel,
}: {
  ветка: Branch
  таланты: TalentPreset[]
  очкиТалантов: TalentPoints
  cls: string
  правый: boolean
  /** Подпись персонажа в шапке окна талантов. */
  charName?: string
  charLevel?: number
}) {
  const [пресет, setПресет] = useState<number | null>(null)
  const список = Array.from(
    { length: TALENT_PRESETS },
    (_, index) => таланты[index] ?? { name: '', talents: {} },
  )

  return (
    <section className="stack-row stack-talent">
      <div className="stack-head talent-head">
        <h4>Таланты</h4>
        <div className="talent-slots">
          {список.map((preset, index) => {
            const label = presetLabel(preset, index)
            const total = presetTotal(preset, cls)
            const заполнен = Boolean(preset.name.trim()) || total > 0
            const title = [
              `Пресет ${index + 1}${preset.name.trim() ? `: ${preset.name.trim()}` : ''}`,
              total > 0 ? `${total} очк.` : 'пусто',
            ].join(' · ')
            if (!правый) {
              return (
                <div
                  key={index}
                  className={`talent-cell ${заполнен ? 'filled' : 'void'} ro`}
                  title={title}
                >
                  <span className="talent-cell-name">{label}</span>
                  <small>{total > 0 ? `${total} очк.` : 'пусто'}</small>
                </div>
              )
            }
            return (
              <button
                key={index}
                type="button"
                className={`talent-cell ${заполнен ? 'filled' : 'void'}`}
                title={`${title} — открыть настройку`}
                aria-label={`Таланты, ${title}`}
                onClick={() => setПресет(index)}
              >
                <span className="talent-cell-name">{label}</span>
                <small>{total > 0 ? `${total} очк.` : 'пусто'}</small>
              </button>
            )
          })}
        </div>
      </div>

      {пресет !== null && правый && (
        <TalentModal
          ветка={ветка}
          cls={cls}
          пресеты={список}
          очкиТалантов={очкиТалантов}
          начальный={пресет}
          charName={charName}
          charLevel={charLevel}
          onClose={() => setПресет(null)}
        />
      )}
    </section>
  )
}
