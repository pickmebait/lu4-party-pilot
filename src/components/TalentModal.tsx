import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  MAX_SUBS,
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
  talentsForClass,
  type TalentDef,
  type TalentKind,
  type TalentPoints,
} from '@/lib/talents'
import { Portal } from './Portal'
import { IconClose } from './Icons'

/** Основа и три саба: очки вида начисляются в каждом слоте класса. */
const СЛОТОВ_КЛАССА = MAX_SUBS + 1

/** Максимум очков вида: пороги уровней × число слотов класса. */
const МАКС_ПО_ВИДАМ = Object.fromEntries(
  TALENT_KINDS.map((kind) => [kind, TALENT_POINT_LEVELS[kind].length * СЛОТОВ_КЛАССА]),
) as Record<TalentKind, number>

const МАКС_ВСЕГО = TALENT_KINDS.reduce((sum, kind) => sum + МАКС_ПО_ВИДАМ[kind], 0)

const ПУСТОЙ_ПРЕСЕТ: TalentPreset = { name: '', talents: {} }

export function presetLabel(preset: TalentPreset | undefined, index: number): string {
  const name = preset?.name?.trim()
  return name || `Пресет ${index + 1}`
}

function склонение(n: number, формы: readonly [string, string, string]): string {
  const n10 = n % 10
  const n100 = n % 100
  if (n10 === 1 && n100 !== 11) return формы[0]
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return формы[1]
  return формы[2]
}

/** Копирование в буфер: основной путь и запасной для старых браузеров. */
async function скопироватьТекст(текст: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(текст)
      return true
    }
  } catch {
    /* ниже — запасной способ */
  }
  try {
    const область = document.createElement('textarea')
    область.value = текст
    область.setAttribute('readonly', '')
    область.style.position = 'fixed'
    область.style.opacity = '0'
    document.body.appendChild(область)
    область.select()
    const ok = document.execCommand('copy')
    область.remove()
    return ok
  } catch {
    return false
  }
}

/** Сводка очков: кольцо «потрачено / доступно» и разбивка по видам. */
function TalentSummary({
  занято,
  свободно,
  бюджет,
}: {
  занято: TalentPoints
  свободно: TalentPoints
  бюджет: TalentPoints
}) {
  const всего = spentTotal(занято)
  const доступно = TALENT_KINDS.reduce((sum, kind) => sum + (бюджет[kind] ?? 0), 0)
  const свободноВсего = Math.max(0, доступно - всего)
  const скрытоВсего = Math.max(0, МАКС_ВСЕГО - доступно)
  const доля = доступно > 0 ? Math.min(1, всего / доступно) : 0
  const радиус = 35
  const длина = 2 * Math.PI * радиус
  const смещение = длина * (1 - доля)
  const идГрадиента = `pl-gold-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const title =
    `Потрачено ${всего} из ${доступно} доступных очков талантов, свободно ${свободноВсего}. ` +
    `Максимум ${МАКС_ВСЕГО}${скрытоВсего > 0 ? ` — ещё ${скрытоВсего} очк. откроется с уровнями сабов` : ''}.`

  return (
    <div className="pl-insp-summary">
      <div
        className="pl-summary"
        role="group"
        aria-label={`Очки талантов: потрачено ${всего} из ${доступно}`}
      >
        <div
          className="pl-donut"
          role="img"
          aria-label={`Потрачено ${всего} из ${доступно} очков`}
          title={title}
        >
          <svg viewBox="0 0 88 88" aria-hidden="true">
            <defs>
              <linearGradient id={идГрадиента} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" className="pl-stop-1" />
                <stop offset="1" className="pl-stop-2" />
              </linearGradient>
            </defs>
            <circle cx="44" cy="44" r={радиус} fill="none" stroke="var(--line)" strokeWidth="7" />
            <circle
              cx="44"
              cy="44"
              r={радиус}
              fill="none"
              stroke={`url(#${идГрадиента})`}
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={длина.toFixed(2)}
              strokeDashoffset={смещение.toFixed(2)}
              transform="rotate(-90 44 44)"
            />
          </svg>
          <div className="pl-donut-center">
            <b>{всего}</b>
            <span>из {доступно}</span>
          </div>
        </div>

        <div className="pl-breakdown">
          {TALENT_KINDS.map((kind) => {
            const s = занято[kind]
            const a = бюджет[kind] ?? 0
            const free = свободно[kind]
            const max = МАКС_ПО_ВИДАМ[kind] || Math.max(a, 1)
            const wSpent = Math.min(100, (s / max) * 100)
            const wFree = Math.max(0, Math.min(100 - wSpent, ((a - s) / max) * 100))
            const posAvail = Math.min(100, (a / max) * 100)
            const hidden = Math.max(0, max - a)
            const itemTitle =
              `${TALENT_KIND_LABELS[kind]}: потрачено ${s} из ${a} доступных, свободно ${free}. ` +
              `Максимум ${max}${hidden > 0 ? ` — ещё ${hidden} очк. может открыться с уровнями сабов` : ''}.`
            return (
              <div className="pl-break-item" key={kind} title={itemTitle}>
                <div className={`pl-break-row${free === 0 ? ' full' : ''}`}>
                  <span className="pl-break-name">{TALENT_KIND_SHORT[kind]}</span>
                  <span className="pl-break-val">
                    <b>{s}</b>/{a} <em>макс. {max}</em>
                  </span>
                </div>
                <div className="pl-break-bar">
                  {wSpent > 0 && (
                    <i className="seg-spent" style={{ width: `${wSpent.toFixed(2)}%` }} />
                  )}
                  {wFree > 0 && (
                    <i
                      className="seg-free"
                      style={{ left: `${wSpent.toFixed(2)}%`, width: `${wFree.toFixed(2)}%` }}
                    />
                  )}
                  {posAvail < 100 && (
                    <span className="seg-mark" style={{ left: `${posAvail.toFixed(1)}%` }} />
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/** Карточка выбранного таланта: уровень, эффект и тексты по уровням. */
function TalentInspector({
  talent,
  level,
  free,
  spent,
  avail,
  onSetLevel,
}: {
  talent: TalentDef | null
  level: number
  free: number
  spent: number
  avail: number
  onSetLevel: (level: number) => void
}) {
  if (!talent) {
    return <p className="pl-note">Для этой профессии нет доступных талантов.</p>
  }

  const max = talent.levels.length
  const shown = level > 0 ? level : 1
  const kindLabel = TALENT_KIND_SHORT[talent.kind].toLowerCase()
  const описание = (talent.levels[shown - 1] ?? talent.levels[0] ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  const пороги = TALENT_POINT_LEVELS[talent.kind].join(', ')

  let freeHint
  if (free > 0) {
    freeHint = (
      <>
        Свободно <b>{free}</b> из {avail} очк. вида «{kindLabel}» (потрачено {spent}).
      </>
    )
  } else if (avail === 0) {
    freeHint = (
      <>
        Очков вида «{kindLabel}» пока нет — они даются за уровни {пороги} в каждом слоте
        класса.
      </>
    )
  } else {
    freeHint = (
      <>
        Все очки вида «{kindLabel}» потрачены ({spent} из {avail}). Сними уровень, чтобы
        освободить.
      </>
    )
  }

  return (
    <>
      <div className="pl-insp-head">
        <div className="pl-label">Карточка таланта</div>
        <span className="pl-tag">{TALENT_KIND_SHORT[talent.kind]}</span>
      </div>

      <div className="pl-insp-hero">
        <span className="pl-insp-icon">
          <img
            src={`${import.meta.env.BASE_URL}${talent.icon}`}
            alt=""
            width={46}
            height={46}
            loading="lazy"
          />
        </span>
        <div>
          <h3>{talent.name}</h3>
          <p>
            {TALENT_KIND_LABELS[talent.kind]}
            {talent.archetype
              ? ` · ${ARCHETYPE_LABELS[talent.archetype] || talent.archetype}`
              : ''}{' '}
            · до {max} ур.
          </p>
        </div>
      </div>

      <div className="pl-sep" />

      <div className="pl-insp-levels">
        <div className="pl-label">
          Уровень <span>{level > 0 ? `изучен ${level} / ${max}` : 'не изучен'}</span>
        </div>
        <div
          className="pl-level-btns"
          role="group"
          aria-label={`Уровень таланта ${talent.name}`}
        >
          {Array.from({ length: max + 1 }, (_, n) => {
            const хватает = n <= level || n - level <= free
            const cls = [n === level ? 'on' : '', n === 0 ? 'zero' : '']
              .filter(Boolean)
              .join(' ')
            const title =
              n === 0
                ? 'Убрать талант'
                : хватает
                  ? `Уровень ${n}`
                  : `Не хватает ${n - level} очк.`
            return (
              <button
                key={n}
                type="button"
                className={cls || undefined}
                disabled={!хватает}
                aria-pressed={n === level}
                aria-label={`${talent.name}: уровень ${n}`}
                title={title}
                onClick={() => onSetLevel(n)}
              >
                {n}
              </button>
            )
          })}
        </div>
        <p className="pl-free-hint">{freeHint}</p>
      </div>

      <div className={`pl-effect${level === 0 ? ' preview' : ''}`}>
        <div className="pl-label">
          {level > 0 ? `Эффект · ур. ${level}` : 'Эффект · ур. 1 (превью)'}
        </div>
        <p>{описание}</p>
      </div>

      <div className="pl-levels-preview">
        <div className="pl-label">По уровням</div>
        {talent.levels.map((text, index) => {
          const n = index + 1
          const активна = n === shown
          return (
            <div
              key={n}
              className={`pl-lvl-line${активна && level > 0 ? ' on' : ''}${
                активна && level === 0 ? ' preview-on' : ''
              }`}
            >
              <span className="lv">ур. {n}</span>
              <span>{text.replace(/\s+/g, ' ').trim()}</span>
            </div>
          )
        })}
      </div>
    </>
  )
}

/**
 * Окно талантов ветки: вариант A · «Планер».
 *
 * Три колонки: слева пресеты, название пресета, состав сборки с копированием
 * и действия; в центре вкладки видов и сетка тайлов; справа закреплённая
 * сводка очков и карточка выбранного таланта. Очки копятся на персонаже и
 * общие для основы и сабов, а тратятся независимо в каждом пресете, поэтому
 * сводка показывает и доступный бюджет, и теоретический максимум вида.
 */
export function TalentModal({
  ветка,
  cls,
  пресеты,
  очкиТалантов,
  начальный = 0,
  onClose,
  charName,
  charLevel,
}: {
  ветка: Branch
  cls: string
  пресеты: TalentPreset[]
  очкиТалантов: TalentPoints
  начальный?: number
  onClose: () => void
  /** Подпись персонажа в шапке окна: имя и уровень ветки. */
  charName?: string
  charLevel?: number
}) {
  const [активный, setАктивный] = useState(
    Math.min(Math.max(0, начальный), TALENT_PRESETS - 1),
  )
  const [категория, setКатегория] = useState<TalentKind>('basic')
  const список = Array.from(
    { length: TALENT_PRESETS },
    (_, index) => пресеты[index] ?? ПУСТОЙ_ПРЕСЕТ,
  )
  const пресет = список[активный]
  const архетип = archetypeOfClass(cls)
  const группы = useMemo(() => talentsByKind(cls), [cls])
  const доступные = useMemo(() => talentsForClass(cls), [cls])
  const [выбранныйId, setВыбранныйId] = useState<number | null>(() => {
    const первые = TALENT_KINDS.flatMap((kind) => группы[kind])
    return группы.basic[0]?.id ?? первые[0]?.id ?? null
  })
  const [кПодсветке, setКПодсветке] = useState<number | null>(null)
  const [итогКопии, setИтогКопии] = useState<'ok' | 'fail' | null>(null)

  const имяПоля = useId()
  const полеИмени = useRef<HTMLInputElement>(null)
  const инспектор = useRef<HTMLDivElement>(null)
  const сетка = useRef<HTMLDivElement>(null)
  const таймерКопии = useRef<number | null>(null)

  const занято = useMemo(() => presetSpentPoints(пресет, cls), [пресет, cls])
  const свободно = useMemo(() => freePoints(очкиТалантов, занято), [очкиТалантов, занято])

  /** Состав сборки: только доступные профессии таланты, в порядке справочника. */
  const сборка = useMemo(() => {
    const out: { talent: TalentDef; level: number }[] = []
    for (const talent of доступные) {
      const level = talentLevelIn(пресет, talent.id)
      if (level > 0) out.push({ talent, level })
    }
    return out
  }, [доступные, пресет])

  const выбранный = useMemo<TalentDef | null>(() => {
    const вКатегории = группы[категория]
    return вКатегории.find((t) => t.id === выбранныйId) ?? вКатегории[0] ?? null
  }, [группы, категория, выбранныйId])

  const списокВида = группы[категория]
  const длинаИмени = Array.from(пресет.name).length

  // Окно открывается по ячейке, фокус остаётся на ней, поэтому Escape ловим
  // на окне целиком, а не на keydown внутри разметки окна.
  useEffect(() => {
    const нажать = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', нажать)
    return () => window.removeEventListener('keydown', нажать)
  }, [onClose])

  // Таймер подтверждения копирования не должен сработать после закрытия окна.
  useEffect(
    () => () => {
      if (таймерКопии.current !== null) window.clearTimeout(таймерКопии.current)
    },
    [],
  )

  // Переход из «В сборке»: тайл мог оказаться вне видимой части сетки.
  useEffect(() => {
    if (кПодсветке === null) return
    const id = кПодсветке
    setКПодсветке(null)
    const tile = сетка.current?.querySelector<HTMLElement>(`[data-talent-id="${id}"]`)
    tile?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [кПодсветке, категория, выбранныйId])

  const открытьВид = (kind: TalentKind) => {
    if (kind === категория) return
    setКатегория(kind)
    const вВиде = группы[kind]
    if (вВиде.length > 0 && !вВиде.some((t) => t.id === выбранныйId)) {
      setВыбранныйId(вВиде[0].id)
      if (инспектор.current) инспектор.current.scrollTop = 0
    }
  }

  const выбратьТалант = (id: number) => {
    setВыбранныйId(id)
    if (инспектор.current) инспектор.current.scrollTop = 0
  }

  const выбратьИзСборки = (talent: TalentDef) => {
    setКатегория(talent.kind)
    setВыбранныйId(talent.id)
    setКПодсветке(talent.id)
    if (инспектор.current) инспектор.current.scrollTop = 0
  }

  const скопироватьСборку = async () => {
    if (сборка.length === 0) return
    const текст = сборка
      .map(({ talent, level }) => `${talent.name} — ур. ${level}`)
      .join('\n')
    const ok = await скопироватьТекст(текст)
    setИтогКопии(ok ? 'ok' : 'fail')
    if (таймерКопии.current !== null) window.clearTimeout(таймерКопии.current)
    таймерКопии.current = window.setTimeout(() => {
      таймерКопии.current = null
      setИтогКопии(null)
    }, 1600)
  }

  const показатьПерсонажа = charName !== undefined || charLevel !== undefined
  const имяПерсонажа = charName?.trim() || 'Без имени'
  const букваАватара = Array.from(имяПерсонажа)[0]?.toUpperCase() ?? '?'
  const уровеньПерсонажа = typeof charLevel === 'number' && charLevel > 0 ? String(charLevel) : ''
  const подписьПерсонажа = [cls, уровеньПерсонажа].filter(Boolean).join(' · ') || '—'

  return (
    <Portal>
      <div className="modal-backdrop talent-backdrop" onClick={onClose}>
        <div
          className="modal talent-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Таланты"
          onClick={(event) => event.stopPropagation()}
        >
          <header className="pl-top">
            <div className="pl-title">
              <h2>Таланты</h2>
              <p>
                {cls || 'Профессия не указана'}
                {архетип
                  ? ` · архетип ${ARCHETYPE_LABELS[архетип]} (${архетип})`
                  : ' · архетип не определён'}
              </p>
            </div>
            {показатьПерсонажа && (
              <div className="pl-char" title="Персонаж и профессия">
                <span className="pl-char-ava" aria-hidden="true">
                  {букваАватара}
                </span>
                <span>
                  <b>{имяПерсонажа}</b>
                  <i>{подписьПерсонажа}</i>
                </span>
              </div>
            )}
            <button
              type="button"
              className="icon-btn pl-close"
              aria-label="Закрыть"
              title="Закрыть (Esc)"
              onClick={onClose}
            >
              <IconClose size={12} />
            </button>
          </header>

          <div className="pl-body">
            <aside className="pl-rail">
              <div>
                <div className="pl-label">
                  Пресеты <span>{TALENT_PRESETS} ячейки</span>
                </div>
                <div className="pl-presets">
                  {список.map((item, index) => {
                    const label = presetLabel(item, index)
                    const total = spentTotal(presetSpentPoints(item, cls))
                    const пустой = total === 0 && !item.name.trim()
                    const title = `Пресет ${index + 1}${
                      item.name.trim() ? `: ${item.name.trim()}` : ''
                    } · ${total > 0 ? `${total} очк.` : 'пусто'}`
                    return (
                      <button
                        key={index}
                        type="button"
                        className={`pl-preset${index === активный ? ' on' : ''}${
                          пустой ? ' empty' : ''
                        }`}
                        title={title}
                        aria-pressed={index === активный}
                        onClick={() => setАктивный(index)}
                      >
                        <span className="p-idx">{String(index + 1).padStart(2, '0')}</span>
                        <span className="p-name">{label}</span>
                        <span className="p-pts">{total > 0 ? `${total} очк.` : 'пусто'}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="pl-name">
                <label className="pl-label" htmlFor={имяПоля}>
                  Название пресета{' '}
                  <span>
                    {длинаИмени}/{TALENT_NAME_MAX}
                  </span>
                </label>
                <div className="pl-name-wrap">
                  <input
                    ref={полеИмени}
                    id={имяПоля}
                    className="pl-input"
                    type="text"
                    maxLength={TALENT_NAME_MAX}
                    autoComplete="off"
                    spellCheck={false}
                    value={пресет.name}
                    placeholder={`Пресет ${активный + 1}`}
                    onChange={(event) =>
                      setTalentPresetName(ветка, активный, event.target.value)
                    }
                  />
                  {пресет.name.length > 0 && (
                    <button
                      type="button"
                      className="pl-clear"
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
              </div>

              <div className="pl-chosen">
                <div className="pl-chosen-head">
                  <div className="pl-label pl-chosen-label">
                    В сборке{' '}
                    <span>
                      {сборка.length > 0
                        ? `${сборка.length} ${склонение(сборка.length, [
                            'талант',
                            'таланта',
                            'талантов',
                          ])}`
                        : 'пусто'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={`pl-copy${итогКопии === 'ok' ? ' copied' : ''}${
                      итогКопии === 'fail' ? ' failed' : ''
                    }`}
                    disabled={сборка.length === 0}
                    title={
                      итогКопии === 'ok'
                        ? 'Список талантов скопирован'
                        : итогКопии === 'fail'
                          ? 'Не удалось скопировать список'
                          : 'Скопировать список талантов в буфер обмена'
                    }
                    aria-label="Скопировать список талантов"
                    onClick={скопироватьСборку}
                  >
                    <svg
                      className="i-copy"
                      viewBox="0 0 16 16"
                      width="11"
                      height="11"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
                      <path d="M10.5 5.5V3.8A1.3 1.3 0 0 0 9.2 2.5H3.8A1.3 1.3 0 0 0 2.5 3.8v5.4a1.3 1.3 0 0 0 1.3 1.3h1.7" />
                    </svg>
                    <svg
                      className="i-check"
                      viewBox="0 0 16 16"
                      width="11"
                      height="11"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M3 8.4l3.2 3.2L13 4.8" />
                    </svg>
                    <span className="pl-copy-text">
                      {итогКопии === 'ok'
                        ? 'Скопировано'
                        : итогКопии === 'fail'
                          ? 'Не удалось'
                          : 'Копировать'}
                    </span>
                  </button>
                </div>
                <div className="pl-chosen-list">
                  {сборка.length > 0 ? (
                    сборка.map(({ talent, level }) => (
                      <button
                        key={talent.id}
                        type="button"
                        className="pl-chosen-row"
                        title={`${talent.name} · ур. ${level} из ${talent.levels.length}. Открыть в каталоге`}
                        onClick={() => выбратьИзСборки(talent)}
                      >
                        <span className="pl-chosen-icon">
                          <img
                            src={`${import.meta.env.BASE_URL}${talent.icon}`}
                            alt=""
                            width={19}
                            height={19}
                            loading="lazy"
                          />
                        </span>
                        <span className="pl-chosen-name">{talent.name}</span>
                        <span className="pl-chosen-lvl">ур. {level}</span>
                      </button>
                    ))
                  ) : (
                    <div className="pl-chosen-empty">
                      Пока ничего не выбрано.
                      <br />
                      Отметь таланты в центре — они появятся здесь.
                    </div>
                  )}
                </div>
              </div>

              <div className="pl-actions">
                <button
                  type="button"
                  className="btn danger pl-btn"
                  disabled={Object.keys(пресет.talents ?? {}).length === 0}
                  title="Снять все изученные таланты этого пресета"
                  onClick={() => clearTalentPreset(ветка, активный)}
                >
                  Очистить пресет
                </button>
                <button
                  type="button"
                  className="btn pl-btn pl-btn-ghost"
                  onClick={onClose}
                >
                  Закрыть
                </button>
              </div>
            </aside>

            <main className="pl-main">
              <div className="pl-tabs" role="tablist" aria-label="Виды талантов">
                {TALENT_KINDS.map((kind) => {
                  const вВиде = группы[kind]
                  const spent = занято[kind]
                  const avail = очкиТалантов[kind] ?? 0
                  return (
                    <button
                      key={kind}
                      type="button"
                      role="tab"
                      aria-selected={kind === категория}
                      className={`pl-tab${kind === категория ? ' on' : ''}`}
                      title={`${TALENT_KIND_LABELS[kind]} · ${вВиде.length} шт. · потрачено ${spent} из ${avail}`}
                      onClick={() => открытьВид(kind)}
                    >
                      <b>{TALENT_KIND_SHORT[kind]}</b>
                      <span>
                        {spent}/{avail} очк.
                      </span>
                    </button>
                  )
                })}
              </div>

              <div className="pl-main-head">
                <h3>{TALENT_KIND_LABELS[категория]}</h3>
                <span>
                  {списокВида.length} шт. · потрачено {занято[категория]} из{' '}
                  {очкиТалантов[категория] ?? 0}
                </span>
              </div>

              <div className="pl-grid-wrap">
                {списокВида.length > 0 ? (
                  <div className="pl-grid" ref={сетка}>
                    {списокВида.map((talent) => {
                      const level = talentLevelIn(пресет, talent.id)
                      const selected = выбранный?.id === talent.id
                      const всеУровни = talent.levels
                        .map((text, index) => `Ур. ${index + 1}: ${text.replace(/\s+/g, ' ').trim()}`)
                        .join('\n\n')
                      const title = `${talent.name} · ${
                        level > 0 ? `ур. ${level} из ${talent.levels.length}` : 'не изучен'
                      }\n${всеУровни}`
                      return (
                        <button
                          key={talent.id}
                          type="button"
                          data-talent-id={talent.id}
                          className={`pl-tile${level > 0 ? ' on' : ''}${
                            selected ? ' sel' : ''
                          }`}
                          title={title}
                          aria-pressed={selected}
                          onClick={() => выбратьТалант(talent.id)}
                        >
                          <span className="pl-tile-icon">
                            <img
                              src={`${import.meta.env.BASE_URL}${talent.icon}`}
                              alt=""
                              width={40}
                              height={40}
                              loading="lazy"
                            />
                            {level > 0 && <span className="pl-tile-lvl">{level}</span>}
                          </span>
                          <span className="pl-tile-name">{talent.name}</span>
                          <span className="pl-pips" aria-hidden="true">
                            {Array.from({ length: talent.levels.length }, (_, index) => (
                              <i key={index} className={index < level ? 'on' : undefined} />
                            ))}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <div className="pl-grid-empty">
                    {!архетип ? (
                      <>
                        <b>Архетип не определён</b>
                        <span>
                          Для этой профессии доступны только базовые и мастерские таланты.
                        </span>
                      </>
                    ) : (
                      <>
                        <b>В этом виде пока нет талантов</b>
                        <span>Выбери другой вид во вкладках выше.</span>
                      </>
                    )}
                  </div>
                )}
              </div>
            </main>

            <aside className="pl-inspector">
              <TalentSummary занято={занято} свободно={свободно} бюджет={очкиТалантов} />
              <div className="pl-insp-scroll" ref={инспектор} aria-live="polite">
                <TalentInspector
                  talent={выбранный}
                  level={выбранный ? talentLevelIn(пресет, выбранный.id) : 0}
                  free={выбранный ? свободно[выбранный.kind] : 0}
                  spent={выбранный ? занято[выбранный.kind] : 0}
                  avail={выбранный ? (очкиТалантов[выбранный.kind] ?? 0) : 0}
                  onSetLevel={(level) => {
                    if (выбранный) setTalentLevel(ветка, активный, выбранный.id, level)
                  }}
                />
              </div>
            </aside>
          </div>
        </div>
      </div>
    </Portal>
  )
}
