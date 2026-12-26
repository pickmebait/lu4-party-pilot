import { useEffect, useState } from 'react'
import { setCharTag } from '@/lib/store'
import {
  CHAR_TAG_COLORS,
  CHAR_TAG_MAX,
  type CharTag,
  type CharTagColor,
} from '@/types'

/** Подписи цветов тега — для подсказок и доступного имени кнопки. */
export const ПОДПИСИ_ЦВЕТОВ_ТЕГА: Record<CharTagColor, string> = {
  gold: 'золотой',
  red: 'красный',
  blue: 'синий',
  green: 'зелёный',
  purple: 'фиолетовый',
  gray: 'серый',
}

/**
 * Короткая метка мастера рядом с именем персонажа.
 *
 * Показывается одинаково в списках, сводке, целях и настройках, поэтому
 * вынесена в один компонент: цвет и вид плашки не должны разъезжаться между
 * разделами.
 */
export function ПлашкаТега({
  tag,
  className,
  title,
}: {
  tag?: CharTag | null
  className?: string
  title?: string
}) {
  if (!tag || !tag.text) return null
  return (
    <span
      className={`char-tag char-tag--${tag.color}${className ? ` ${className}` : ''}`}
      title={title ?? `Тег мастера: ${tag.text} (${ПОДПИСИ_ЦВЕТОВ_ТЕГА[tag.color]})`}
      data-char-tag-color={tag.color}
    >
      {tag.text}
    </span>
  )
}

/** Текст тега в том же виде, в каком его сохранит хранилище. */
function текстТега(raw: string): string {
  return [...raw.replace(/\s+/g, ' ').trim()].slice(0, CHAR_TAG_MAX).join('').trim()
}

/**
 * Редактор тега персонажа для мастера.
 *
 * Показывается только у активных токенов: тег существует у того, кто может
 * войти по своему токену. Сохранение идёт через хранилище — сервер отдельно
 * проверяет, что поле меняет мастер, а не персонаж.
 */
export function РедакторТега({
  charId,
  name,
  tag,
  onToast,
}: {
  charId: string
  name: string
  tag?: CharTag | null
  onToast?: (text: string, tone?: 'ok' | 'bad') => void
}) {
  const [текст, setТекст] = useState(tag?.text ?? '')
  const [цвет, setЦвет] = useState<CharTagColor>(tag?.color ?? CHAR_TAG_COLORS[0])

  // Если тег поменяли извне (синхронизация, другой вклад), черновик следует
  // за сохранённым значением, но не сбрасывается на каждом фоновом опросе.
  useEffect(() => {
    setТекст(tag?.text ?? '')
    setЦвет(tag?.color ?? CHAR_TAG_COLORS[0])
  }, [tag?.text, tag?.color])

  const норма = текстТега(текст)
  const изменилось =
    норма !== (tag?.text ?? '') ||
    (норма !== '' && цвет !== (tag?.color ?? CHAR_TAG_COLORS[0]))

  const сохранить = () => {
    if (!изменилось) return
    if (!норма) {
      setCharTag(charId, null)
      setТекст('')
      onToast?.('Тег убран', 'ok')
      return
    }
    setCharTag(charId, { text: норма, color: цвет })
    setТекст(норма)
    onToast?.(`Тег «${норма}» сохранён`, 'ok')
  }

  const убрать = () => {
    if (!tag) return
    setCharTag(charId, null)
    setТекст('')
    onToast?.('Тег убран', 'ok')
  }

  return (
    <div className="char-tag-editor" data-char-tag-editor={charId}>
      <label className="char-tag-editor-label" htmlFor={`char-tag-${charId}`}>
        Тег
      </label>
      <div className="char-tag-editor-controls">
        <input
          id={`char-tag-${charId}`}
          className={`char-tag-input char-tag--${цвет}`}
          data-color={цвет}
          type="text"
          value={текст}
          placeholder="до 10 символов"
          aria-label={`Тег персонажа ${name}`}
          autoComplete="off"
          onChange={(e) => setТекст([...e.target.value].slice(0, CHAR_TAG_MAX).join(''))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              сохранить()
            }
          }}
        />
        <div className="char-tag-colors" role="group" aria-label="Цвет тега">
          {CHAR_TAG_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className={`char-tag-swatch char-tag--${c}${цвет === c ? ' on' : ''}`}
              title={ПОДПИСИ_ЦВЕТОВ_ТЕГА[c]}
              aria-label={ПОДПИСИ_ЦВЕТОВ_ТЕГА[c]}
              aria-pressed={цвет === c}
              data-tag-color={c}
              onClick={() => setЦвет(c)}
            />
          ))}
        </div>
        <div className="char-tag-editor-actions">
          {норма ? (
            <>
              <button
                className="btn sm"
                type="button"
                disabled={!изменилось}
                onClick={сохранить}
              >
                Сохранить тег
              </button>
              {tag ? (
                <button
                  className="btn sm ghost"
                  type="button"
                  onClick={убрать}
                >
                  Убрать
                </button>
              ) : null}
            </>
          ) : (
            <button
              className="btn sm"
              type="button"
              disabled={!tag}
              onClick={убрать}
            >
              Убрать тег
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
