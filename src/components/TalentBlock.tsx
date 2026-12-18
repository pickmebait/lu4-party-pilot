import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  TALENT_NAME_MAX,
  TALENT_PRESETS,
  type TalentPreset,
} from '@/types'
import {
  clearTalentPreset,
  setTalentLevel,
  setTalentPresetName,
  type Branch,
} from '@/lib/store'
import {
  ARCHETYPE_LABELS,
  TALENT_KINDS,
  TALENT_KIND_LABELS,
  TALENT_KIND_SHORT,
  TALENT_POINT_LEVELS,
  archetypeOfClass,
  freePoints,
  presetSpentPoints,
  spentTotal,
  talentLevelIn,
  talentsByKind,
  type TalentDef,
  type TalentPoints,
} from '@/lib/talents'
import { Portal } from './Portal'
import { IconClose } from './Icons'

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
}: {
  ветка: Branch
  таланты: TalentPreset[]
  очкиТалантов: TalentPoints
  cls: string
  правый: boolean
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
          onClose={() => setПресет(null)}
        />
      )}
    </section>
  )
}

/**
 * Окно талантов ветки: четыре пресета, название и выбор уровней.
 *
 * Очки копятся на персонаже и общие для основы и всех сабов, поэтому запас
 * показан один раз на окно, а тратится он независимо в каждом пресете.
 * Кнопки уровней выше доступного просто не нажимаются; серверная проверка в
 * store всё равно повторяет то же правило, если база успела обновиться.
 */
export function TalentModal({
  ветка,
  cls,
  пресеты,
  очкиТалантов,
  начальный = 0,
  onClose,
}: {
  ветка: Branch
  cls: string
  пресеты: TalentPreset[]
  очкиТалантов: TalentPoints
  начальный?: number
  onClose: () => void
}) {
  const [активный, setАктивный] = useState(
    Math.min(Math.max(0, начальный), TALENT_PRESETS - 1),
  )
  const имяПоля = useId()
  const полеИмени = useRef<HTMLInputElement>(null)
  const список = Array.from(
    { length: TALENT_PRESETS },
    (_, index) => пресеты[index] ?? { name: '', talents: {} },
  )
  const пресет = список[активный]
  const архетип = archetypeOfClass(cls)
  const группы = useMemo(() => talentsByKind(cls), [cls])
  const занято = useMemo(() => presetSpentPoints(пресет, cls), [пресет, cls])
  const свободно = freePoints(очкиТалантов, занято)
  const всего = spentTotal(занято)
  const доступно = Object.values(очкиТалантов).reduce((sum, n) => sum + n, 0)

  // Окно открывается по ячейке, фокус остаётся на ней, поэтому Escape ловим
  // на окне целиком, а не на keydown внутри разметки окна.
  useEffect(() => {
    const нажать = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', нажать)
    return () => window.removeEventListener('keydown', нажать)
  }, [onClose])

  return (
    <Portal>
      <div className="modal-backdrop" onClick={onClose}>
        <div
          className="modal talent-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Таланты"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === 'Escape') onClose()
          }}
        >
          <div className="talent-modal-top">
            <div className="talent-modal-head">
              <div className="talent-modal-title">
                <h3>Таланты</h3>
                <p className="hint talent-context">
                  {cls || 'Профессия не указана'}
                  {архетип
                    ? ` · архетип ${ARCHETYPE_LABELS[архетип]} (${архетип})`
                    : ' · архетип не определён'}
                </p>
              </div>
              <button
                type="button"
                className="icon-btn talent-close"
                aria-label="Закрыть"
                title="Закрыть"
                onClick={onClose}
              >
                <IconClose size={12} />
              </button>
            </div>

            <div className="segmented talent-presets" role="tablist" aria-label="Пресеты талантов">
              {список.map((item, index) => (
                <button
                  key={index}
                  type="button"
                  role="tab"
                  aria-selected={index === активный}
                  className={index === активный ? 'on' : ''}
                  title={`Пресет ${index + 1}${item.name.trim() ? `: ${item.name.trim()}` : ''}`}
                  onClick={() => setАктивный(index)}
                >
                  {presetLabel(item, index)}
                </button>
              ))}
            </div>

            <div className="talent-name-field">
              <label htmlFor={имяПоля}>Название пресета</label>
              <div className="talent-name-row">
                <div className="talent-name-box">
                  <input
                    ref={полеИмени}
                    id={имяПоля}
                    className="input"
                    type="text"
                    maxLength={TALENT_NAME_MAX}
                    value={пресет.name}
                    placeholder={`Пресет ${активный + 1}`}
                    onChange={(event) =>
                      setTalentPresetName(ветка, активный, event.target.value)
                    }
                  />
                  {пресет.name.length > 0 && (
                    <button
                      type="button"
                      className="talent-name-clear"
                      aria-label="Очистить название пресета"
                      title="Очистить название"
                      onClick={() => {
                        setTalentPresetName(ветка, активный, '')
                        полеИмени.current?.focus()
                      }}
                    >
                      <IconClose size={9} />
                    </button>
                  )}
                </div>
                <span className="talent-name-count">
                  {Array.from(пресет.name).length}/{TALENT_NAME_MAX}
                </span>
              </div>
            </div>

            <div
              className="talent-points"
              role="group"
              aria-label={`Очки талантов: потрачено ${всего} из ${доступно}`}
            >
              {TALENT_KINDS.map((kind) => {
                const пороги = TALENT_POINT_LEVELS[kind].join(', ')
                return (
                  <div
                    key={kind}
                    className={`talent-point${свободно[kind] === 0 ? ' full' : ''}`}
                    title={`${TALENT_KIND_LABELS[kind]}: потрачено ${занято[kind]} из ${очкиТалантов[kind]}, свободно ${свободно[kind]}. Очко даётся за уровни ${пороги} в каждом слоте класса (основа и три саба).`}
                  >
                    <span>{TALENT_KIND_SHORT[kind]}</span>
                    <b>
                      {занято[kind]}/{очкиТалантов[kind]}
                    </b>
                    <small>свободно {свободно[kind]}</small>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="talent-groups">
            {TALENT_KINDS.map((kind) => {
              const списокТалантов = группы[kind]
              if (!списокТалантов.length) return null
              return (
                <section
                  key={kind}
                  className="talent-group"
                  aria-label={TALENT_KIND_LABELS[kind]}
                >
                  <div className="talent-group-head">
                    <h4>{TALENT_KIND_LABELS[kind]}</h4>
                    <span>
                      {списокТалантов.length} шт. · потрачено {занято[kind]} из{' '}
                      {очкиТалантов[kind]}
                    </span>
                  </div>
                  <div className="talent-list">
                    {списокТалантов.map((talent) => (
                      <TalentRow
                        key={talent.id}
                        talent={talent}
                        level={talentLevelIn(пресет, talent.id)}
                        free={свободно[talent.kind]}
                        onSet={(level) =>
                          setTalentLevel(ветка, активный, talent.id, level)
                        }
                      />
                    ))}
                  </div>
                </section>
              )
            })}
            {!архетип && (
              <p className="hint talent-note">
                Для этой профессии архетип не определён, поэтому доступны только
                универсальные таланты.
              </p>
            )}
          </div>

          <div className="form-actions talent-actions">
            <button
              type="button"
              className="btn danger"
              disabled={Object.keys(пресет.talents).length === 0}
              title="Снять все изученные таланты этого пресета"
              onClick={() => clearTalentPreset(ветка, активный)}
            >
              Очистить пресет
            </button>
            <button type="button" className="btn" onClick={onClose}>
              Закрыть
            </button>
          </div>
        </div>
      </div>
    </Portal>
  )
}

function TalentRow({
  talent,
  level,
  free,
  onSet,
}: {
  talent: TalentDef
  level: number
  free: number
  onSet: (level: number) => void
}) {
  const максимум = talent.levels.length
  const показанный = level > 0 ? level : 1
  // В карточке таланта описание идёт одной строкой без пустых абзацев:
  // в вики условия разделены пустыми строками, а в трёхстрочной ячейке
  // пустая строка съедала треть текста. Полный текст с абзацами — в title.
  const описание = (talent.levels[показанный - 1] ?? talent.levels[0] ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  const всеОписания = talent.levels
    .map((text, index) => `Ур. ${index + 1}: ${text}`)
    .join('\n\n')

  return (
    <div className={`talent-row${level > 0 ? ' on' : ''}`}>
      <img
        className="talent-icon"
        src={`${import.meta.env.BASE_URL}${talent.icon}`}
        alt=""
        width={28}
        height={28}
        loading="lazy"
      />
      <div className="talent-info">
        <div className="talent-title">
          <b>{talent.name}</b>
          {level > 0 && <span className="talent-level-tag">ур. {level}</span>}
        </div>
        <p
          className={`talent-desc${level > 0 ? '' : ' preview'}`}
          title={всеОписания}
        >
          <span className="talent-desc-lvl">ур. {показанный}</span>
          {описание}
        </p>
      </div>
      <div
        className="talent-levels"
        role="group"
        aria-label={`Уровень таланта ${talent.name}`}
      >
        {Array.from({ length: максимум + 1 }, (_, n) => {
          const хватает = n <= level || n - level <= free
          return (
            <button
              key={n}
              type="button"
              className={`${n === level ? 'on' : ''}${n === 0 ? ' zero' : ''}`.trim()}
              disabled={!хватает}
              aria-pressed={n === level}
              aria-label={`${talent.name}: уровень ${n}`}
              title={
                n === 0
                  ? 'Убрать талант'
                  : хватает
                    ? `Уровень ${n}`
                    : `Не хватает ${n - level} очк.`
              }
              onClick={() => onSet(n)}
            >
              {n}
            </button>
          )
        })}
      </div>
    </div>
  )
}
