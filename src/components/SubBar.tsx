import { MAX_SUBS, type Char, type Sub } from '@/types'
import { gearScoreTitle, type GearScores } from '@/lib/gear-score'
import { addSub, setSubUnlocked } from '@/lib/store'

/**
 * Отметка о квесте на саб-класс и переключатель веток.
 *
 * Отметка стоит впереди и всегда на виду: пока квест не пройден, сабов
 * быть не может, и прятать это под настройку значило бы искать кнопку.
 *
 * Сабы перечислены профессией, а не «саб 1/2/3»: узнать, где какой, по
 * подписи можно, по номеру — нельзя. Пустой саб подписан «Саб N», чтобы
 * вкладки не слипались одинаковыми заглушками.
 */
export function SubBar({
  char,
  сабы,
  активный,
  правый,
  scores,
  onSelect,
  onPromote,
  onRemove,
}: {
  char: Char
  сабы: Sub[]
  активный: string | null
  /** Можно ли править этого персонажа. У чужого — только переключать вид. */
  правый: boolean
  /** GS основы и сабов: на вкладках видно, что даёт каждая ветка. */
  scores?: GearScores | null
  onSelect: (subId: string | null) => void
  /** Просит сделать саб основной профессией. */
  onPromote: (subId: string) => void
  /** Просит об удалении саба — само удаление делает карточка, у которой
   *  открывается окно подтверждения. */
  onRemove: (subId: string) => void
}) {
  const полный = сабы.length >= MAX_SUBS

  const оценка = (subId: string | null) => {
    if (!scores) return null
    return subId ? (scores.subs[subId] ?? null) : scores.main
  }

  const подпись = (base: string, subId: string | null) => {
    const score = оценка(subId)
    return score ? `${base} · ${gearScoreTitle(score)}` : base
  }

  return (
    <div className="sub-bar">
      {/*
        Полоса сверху: отметка о квесте и действия. Вкладки перенесены под
        них — на общей строке вкладки упирались в кнопки шапки и ложились
        на три строки, а так им достаётся вся ширина карточки.

        У чужого персонажа полоса пустая: отметку снять и саба добавить нельзя.
        Пустой блок не вырезается — иначе карточки разной высоты, а в виде
        «Колонка» иконки снаряжения встали бы на разные горизонтали.
      */}
      <div className="sub-bar-top">
        {правый && (
          <>
            <button
              type="button"
              className={`sub-flag${char.subUnlocked ? ' on' : ''}`}
              title={
                char.subUnlocked
                  ? 'Квест на саб-класс пройден. Нажмите, чтобы убрать сабов'
                  : 'Квест на саб-класс ещё не пройден. Отметить, что пройден'
              }
              onClick={() => {
                // Снятие отметки возвращает показ основной профессии: выбранного
                // саба через мгновение не станет, и пустые слоты снятого саба
                // смотрелись бы как потерянная экипировка основной профессии.
                setSubUnlocked(char.id, !char.subUnlocked)
                if (char.subUnlocked) onSelect(null)
              }}
            >
              {char.subUnlocked ? '✓ Квест на саб' : '✕ Квест на саб'}
            </button>

            {/*
              Пока показан саб, рядом стоят два действия: сделать его основой
              или удалить. Добавление остаётся на виду только для основной
              профессии — с выбранным сабом для этого достаточно нажать «Осн.».

              Пока отметки о квесте нет, действий нет вовсе: добавление всё
              равно отклонится, и висящая кнопка, которая ничего не делает,
              только обещает возможность, которой на сервере нет.
            */}
            {char.subUnlocked &&
              (активный ? (
                <>
                  <button
                    type="button"
                    className="sub-add"
                    title="Сделать выбранный саб основной профессией. Основа встанет на его место"
                    onClick={() => onPromote(активный)}
                  >
                    Сделать основой
                  </button>
                  <button
                    type="button"
                    className="sub-del"
                    title="Удалить выбранный саб-класс вместе с его экипировкой"
                    onClick={() => onRemove(активный)}
                  >
                    Удалить саб
                  </button>
                </>
              ) : (
                !полный && (
                  <button
                    type="button"
                    className="sub-add"
                    title={`Добавить саб-класс (${сабы.length} из ${MAX_SUBS})`}
                    onClick={() => {
                      const id = addSub(char.id)
                      if (id) onSelect(id)
                    }}
                  >
                    Добавить саб
                  </button>
                )
              ))}
          </>
        )}
      </div>

      {char.subUnlocked ? (
        <div className="segmented sub-tabs">
          <button
            type="button"
            className={активный === null ? 'on' : ''}
            title={подпись('Основная профессия', null)}
            onClick={() => onSelect(null)}
          >
            <span className="sub-label">Осн.</span>
            {оценка(null) && <span className="sub-gs">GS {оценка(null)!.total}</span>}
          </button>
          {сабы.map((s, i) => (
            <button
              key={s.id}
              type="button"
              className={активный === s.id ? 'on' : ''}
              title={подпись(
                s.cls ? `Саб-класс: ${s.cls}` : `Саб-класс ${i + 1}, профессия не указана`,
                s.id,
              )}
              onClick={() => onSelect(s.id)}
            >
              <span className="sub-label">{s.cls || `Саб ${i + 1}`}</span>
              {оценка(s.id) && <span className="sub-gs">GS {оценка(s.id)!.total}</span>}
            </button>
          ))}
        </div>
      ) : (
        /*
         * Пока квест не пройден, вкладок нет, но полоса нужна: без неё
         * снаряжение в карточке поднимается выше, чем у соседей, и в строке
         * карточек ломается общая линия. «Осн.» — единственная вкладка,
         * которая есть всегда; «Добавить саб» не показываем, добавить его нельзя.
         */
        <div className="segmented sub-tabs stub-tabs">
          <button
            type="button"
            className="on"
            title={подпись('Основная профессия', null)}
            onClick={() => onSelect(null)}
          >
            <span className="sub-label">Осн.</span>
            {оценка(null) && <span className="sub-gs">GS {оценка(null)!.total}</span>}
          </button>
        </div>
      )}
    </div>
  )
}