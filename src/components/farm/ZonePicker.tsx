/*
 * Выбор локации для «Просчитать спот»: кнопка в стиле выбранной локации и
 * попап с поиском (как createZonePicker из мокапа spot-calc/ui.js).
 * Список — по алфавиту, поиск идёт по названию, подсказке, id и уровням.
 */
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
} from 'react'
import { fmt, plural, type FarmModel, type FarmZone } from '@/lib/farm'
import { spotZoneInfo } from '@/lib/farmSpot'

interface ZonePickerProps {
  model: FarmModel
  value: string
  onChange: (zoneId: string) => void
}

interface ZoneOption {
  zone: FarmZone
  monsters: number
  lvlMin: number
  lvlMax: number
}

const PIN_SVG = (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12 21s6.2-5.4 6.2-10.4A6.2 6.2 0 0 0 5.8 10.6C5.8 15.6 12 21 12 21Z"
      stroke="currentColor"
      strokeWidth="1.6"
    />
    <circle cx="12" cy="10.5" r="2.1" fill="currentColor" />
  </svg>
)

const SEARCH_SVG = (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="11" cy="11" r="6.5" stroke="currentColor" strokeWidth="1.7" />
    <path d="M16 16l4.2 4.2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
  </svg>
)

export function ZonePicker({ model, value, onChange }: ZonePickerProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [popPos, setPopPos] = useState<{
    left: number
    top?: number
    bottom?: number
    width: number
    listMax: number
  } | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  // Алфавитный порядок без мутации исходного массива модели.
  const options = useMemo<ZoneOption[]>(() => {
    return [...model.data.zones]
      .sort((a, b) => a.name.localeCompare(b.name, 'en'))
      .map((zone) => {
        const info = spotZoneInfo(model, zone.id)
        return {
          zone,
          monsters: info.list.length,
          lvlMin: info.lvlMin,
          lvlMax: info.lvlMax,
        }
      })
  }, [model])

  const selected = useMemo(
    () => options.find((o) => o.zone.id === value) ?? null,
    [options, value],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter((o) =>
      `${o.zone.name} ${o.zone.hint || ''} ${o.zone.id} ${o.zone.levelMin} ${o.zone.levelMax} ${o.lvlMin} ${o.lvlMax}`
        .toLowerCase()
        .includes(q),
    )
  }, [options, query])

  // Попап позиционируется фиксированно рядом с кнопкой и переворачивается вверх,
  // если снизу не хватает места: на телефоне список не уезжает за экран и не
  // обрезается скролл-контейнером раздела.
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const btn = btnRef.current
      if (!btn) return
      const rect = btn.getBoundingClientRect()
      const vw = window.innerWidth
      const vh = window.innerHeight
      if (rect.bottom < 0 || rect.top > vh) {
        setOpen(false)
        return
      }
      const GAP = 6
      const MARGIN = 12
      const width = Math.min(430, vw - MARGIN * 2)
      const left = Math.min(
        Math.max(MARGIN, rect.left),
        Math.max(MARGIN, vw - MARGIN - width),
      )
      const below = vh - rect.bottom - GAP - MARGIN
      const above = rect.top - GAP - MARGIN
      const openBelow = below >= 220 || below >= above
      const space = Math.max(120, openBelow ? below : above)
      // Высота поиска (34) + отступ (6) + внутренние поля попапа (16).
      const listMax = Math.max(60, Math.min(316, space - 56))
      setPopPos(
        openBelow
          ? { left, top: rect.bottom + GAP, width, listMax }
          : { left, bottom: vh - rect.top + GAP, width, listMax },
      )
    }
    place()
    const onScroll = (e: Event) => {
      const t = e.target
      if (t instanceof Node && rootRef.current?.contains(t)) return
      place()
    }
    window.addEventListener('resize', onScroll)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('resize', onScroll)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open])

  // Открытие: чистый поиск и фокус в поле.
  useEffect(() => {
    if (!open) {
      setPopPos(null)
      return
    }
    setQuery('')
    const id = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(id)
  }, [open])

  // Держим выбранную строку в зоне видимости списка.
  useEffect(() => {
    if (!open) return
    const id = requestAnimationFrame(() => {
      const list = listRef.current
      const active = list?.querySelector<HTMLElement>('.zp-opt.on')
      if (!list || !active) return
      const listRect = list.getBoundingClientRect()
      const activeRect = active.getBoundingClientRect()
      if (activeRect.top < listRect.top) {
        list.scrollTop -= listRect.top - activeRect.top + 4
      } else if (activeRect.bottom > listRect.bottom) {
        list.scrollTop += activeRect.bottom - listRect.bottom + 4
      }
    })
    return () => cancelAnimationFrame(id)
  }, [open, query, value])

  // Клик вне попапа закрывает его.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [open])

  function close(focusButton: boolean) {
    setOpen(false)
    if (focusButton) btnRef.current?.focus()
  }

  function choose(zoneId: string) {
    if (!model.zoneById.has(zoneId)) return
    close(true)
    onChange(zoneId)
  }

  function handleBlur(e: FocusEvent<HTMLDivElement>) {
    if (!open) return
    const next = e.relatedTarget as Node | null
    if (next && !rootRef.current?.contains(next)) setOpen(false)
  }

  function handleRootKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape' && open) {
      e.preventDefault()
      e.stopPropagation()
      close(true)
    }
  }

  function handleInputKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault()
      if (filtered.length) choose(filtered[0].zone.id)
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      listRef.current?.querySelector<HTMLButtonElement>('.zp-opt')?.focus()
    }
  }

  function handleListKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const list = listRef.current
    if (!list) return
    const opts = Array.from(list.querySelectorAll<HTMLButtonElement>('.zp-opt'))
    const active = document.activeElement as HTMLElement | null
    const idx = opts.indexOf(active as HTMLButtonElement)
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      const next = idx < 0 ? 0 : Math.min(opts.length - 1, idx + 1)
      opts[next]?.focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (idx <= 0) inputRef.current?.focus()
      else opts[idx - 1]?.focus()
    } else if (e.key === 'Home') {
      e.preventDefault()
      opts[0]?.focus()
    } else if (e.key === 'End') {
      e.preventDefault()
      opts[opts.length - 1]?.focus()
    } else if (e.key === 'Enter') {
      const zoneId = active?.dataset.zone
      if (zoneId) {
        e.preventDefault()
        choose(zoneId)
      }
    }
  }

  const selectedHint = selected ? selected.zone.hint || 'Локация' : ''
  const selectedPts = selected?.zone.pts ?? 0
  const popStyle: CSSProperties = popPos
    ? {
        position: 'fixed',
        left: popPos.left,
        top: popPos.top ?? 'auto',
        bottom: popPos.bottom ?? 'auto',
        right: 'auto',
        width: popPos.width,
        maxWidth: 'none',
      }
    : { visibility: 'hidden' }

  return (
    <div
      ref={rootRef}
      className={`zp${open ? ' open' : ''}`}
      onBlur={handleBlur}
      onKeyDown={handleRootKeyDown}
    >
      <button
        ref={btnRef}
        type="button"
        id="sc-zone-btn"
        className="zp-btn"
        data-zone={selected?.zone.id}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls="sc-zone-pop"
        onClick={() => (open ? close(false) : setOpen(true))}
      >
        <span className="zp-pin" aria-hidden="true">
          {PIN_SVG}
        </span>
        <span className="zp-txt">
          <b>{selected?.zone.name ?? 'Локация не выбрана'}</b>
          <small>
            {selected
              ? `${selectedHint} · ур. ${selected.lvlMin}–${selected.lvlMax} · ${selected.monsters} ${plural(selected.monsters, 'монстр', 'монстра', 'монстров')} · ${fmt(selectedPts)} ${plural(selectedPts, 'точка', 'точки', 'точек')} спавна`
              : 'Выберите локацию из списка'}
          </small>
        </span>
        <span className="zp-chev" aria-hidden="true">
          ▾
        </span>
      </button>

      <div
        className="zp-pop"
        id="sc-zone-pop"
        hidden={!open}
        style={popStyle}
        data-placement={popPos?.bottom != null ? 'top' : 'bottom'}
      >
        <label className="zp-search">
          {SEARCH_SVG}
          <input
            ref={inputRef}
            id="sc-zone-search"
            type="search"
            placeholder="Поиск локации: Blazing, Aden, Tower…"
            autoComplete="off"
            aria-label="Поиск локации"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
          />
        </label>
        <div
          ref={listRef}
          className="zp-list"
          role="listbox"
          aria-label={`Локации: выбрано ${selected?.zone.name ?? '—'}`}
          onKeyDown={handleListKeyDown}
          style={popPos ? { maxHeight: `${popPos.listMax}px` } : undefined}
        >
          {filtered.length ? (
            filtered.map((o) => {
              const on = o.zone.id === value
              return (
                <button
                  key={o.zone.id}
                  type="button"
                  className={`zp-opt${on ? ' on' : ''}`}
                  role="option"
                  aria-selected={on}
                  data-zone={o.zone.id}
                  onClick={() => choose(o.zone.id)}
                >
                  <span className="zp-opt-main">
                    <b>{o.zone.name}</b>
                    <small>
                      {o.zone.hint || ''} · ур. {o.lvlMin}–{o.lvlMax}
                    </small>
                  </span>
                  <span className="zp-opt-side">
                    {o.monsters} {plural(o.monsters, 'моб', 'моба', 'мобов')}
                  </span>
                </button>
              )
            })
          ) : (
            <div className="zp-empty">
              Локация не найдена. Попробуйте часть названия или уровень.
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
