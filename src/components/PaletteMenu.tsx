import { useEffect, useRef, useState } from 'react'
import { PALETTES, applyPalette, loadPalette } from '@/lib/palette'

/**
 * Палитра в «тихом пульте».
 *
 * Раньше восемь кружков всегда стояли в шапке и занимали почти 170 пикселей —
 * место, которого с каждым новым разделом становится меньше. Теперь на виду
 * только кружок текущей темы: он отвечает на вопрос «какая палитра включена»,
 * а остальные открываются по клику. Список тот же, порядок тот же, меняется
 * только способ добраться до него.
 *
 * На телефоне кнопка прячется, а ряд кружков показывается сразу: там он
 * помещается в строку инструментов и не отнимает высоту у содержимого.
 */
export function PaletteMenu() {
  const [текущая, setТекущая] = useState(loadPalette)
  const [открыта, setОткрыта] = useState(false)
  const корень = useRef<HTMLDivElement>(null)
  const кнопка = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!открыта) return

    const мимо = (e: PointerEvent) => {
      if (!корень.current?.contains(e.target as Node)) setОткрыта(false)
    }
    const клавиша = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setОткрыта(false)
      кнопка.current?.focus()
    }

    document.addEventListener('pointerdown', мимо)
    document.addEventListener('keydown', клавиша)
    return () => {
      document.removeEventListener('pointerdown', мимо)
      document.removeEventListener('keydown', клавиша)
    }
  }, [открыта])

  const выбрана = PALETTES.find((p) => p.id === текущая) ?? PALETTES[0]
  const градиент = (p: (typeof PALETTES)[number]) =>
    `linear-gradient(135deg, ${p.swatch[0]} 0 45%, ${p.swatch[1]} 45% 72%, ${p.swatch[2]} 72% 100%)`

  return (
    <div className={`palette-menu${открыта ? ' on' : ''}`} ref={корень}>
      <button
        ref={кнопка}
        type="button"
        className="palette-menu-btn"
        title={`Палитра оформления — ${выбрана.name}`}
        aria-label={`Палитра оформления. Сейчас: ${выбрана.name}`}
        aria-haspopup="true"
        aria-expanded={открыта}
        onClick={() => setОткрыта((v) => !v)}
      >
        <span
          className="palette-menu-dot"
          style={{ background: градиент(выбрана) }}
          aria-hidden="true"
        />
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      <div className="palette-pop">
        <span className="palette-pop-title">Палитра</span>
        <div className="palettes" role="group" aria-label="Палитра оформления">
          {PALETTES.map((p) => {
            const включена = p.id === текущая
            return (
              <button
                key={p.id}
                type="button"
                className={`palette${включена ? ' on' : ''}`}
                title={p.name}
                aria-label={p.name}
                aria-pressed={включена}
                style={{ background: градиент(p) }}
                onClick={() => {
                  applyPalette(p.id)
                  setТекущая(p.id)
                  setОткрыта(false)
                }}
              />
            )
          })}
        </div>
      </div>
    </div>
  )
}
