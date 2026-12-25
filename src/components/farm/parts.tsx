/*
 * Мелкие детали карточки «Фарма»: иконка с запасной буквой, пилюли над
 * картой и таблицы штрафов уровней (опыт, дроп и спойл).
 */
import { useState, type ReactNode } from 'react'
import { assetUrl } from '@/lib/market'
import {
  LOOT_PENALTY_RULES,
  XP_PENALTY_RULES,
  type EffectiveSpot,
  type FarmChestMark,
} from '@/lib/farm'

export function Icon({
  icon,
  name,
  cls = 'ico',
}: {
  icon: string | null | undefined
  name: string
  cls?: string
}) {
  const src = icon ? assetUrl(icon) : ''
  const [broken, setBroken] = useState<string | null>(null)
  if (!src || broken === src) {
    return (
      <span className={`${cls} fallback`} aria-hidden="true">
        {(name || '?').slice(0, 1).toUpperCase()}
      </span>
    )
  }
  return (
    <img
      className={cls}
      src={src}
      alt=""
      loading="lazy"
      draggable={false}
      onError={() => setBroken(src)}
    />
  )
}

const CHEST_TITLES: Record<FarmChestMark, string> = {
  on: 'В цене учтён сундучок: цена продажи NPC (включён в «Рынке»)',
  off: 'Цена по ¼ продажи NPC (авто): цены в базе пати нет',
}

/** Иконка сундучка рядом с ценой/выручкой: только отметка, без кликов. */
export function ChestMark({
  mark,
  className,
}: {
  mark?: FarmChestMark | null
  className?: string
}) {
  if (!mark) return null
  return (
    <span
      className={`farm-chest ${mark === 'on' ? 'is-on' : 'is-off'}${className ? ` ${className}` : ''}`}
      title={CHEST_TITLES[mark]}
      aria-label={mark === 'on' ? 'учтён сундучок' : '¼ NPC (авто)'}
      role="img"
    >
      <svg
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M2.2 6.2h11.6v6.6H2.2z" />
        <path d="M1.8 6.2 2.8 3.2h10.4l1 3" />
        <path d="M6.3 6.2v1.4h3.4V6.2" />
        <circle cx="8" cy="9.1" r="0.8" fill="currentColor" stroke="none" />
      </svg>
    </span>
  )
}

/** Цена или денежная сумма: цвет как у .item-price-big и значок «А» (адена). */
export function Price({
  children,
  className,
  chest,
}: {
  children: ReactNode
  className?: string
  /** Отметка сундучка: пользовательский ('on') или авто ¼ NPC ('off'). */
  chest?: FarmChestMark | null
}) {
  return (
    <span className={`farm-price${className ? ` ${className}` : ''}`} title="Адена">
      <span className="farm-price-ico" aria-hidden="true">
        A
      </span>
      <span className="farm-price-num">{children}</span>
      <ChestMark mark={chest} />
    </span>
  )
}

export interface PillSpec {
  label: string
  value?: string | number | null
  tone?: string
  /** Значение — деньги (адена): показывать цветом цены и со значком «А». */
  money?: boolean
  /** Отметка сундучка рядом с денежным значением. */
  chest?: FarmChestMark | null
}

export function pill(
  label: string,
  value?: string | number | null,
  tone = '',
  money = false,
  chest: FarmChestMark | null = null,
): PillSpec {
  return { label, value, tone, money, ...(chest ? { chest } : {}) }
}

export function PillView({ p }: { p: PillSpec }) {
  const hasValue = p.value != null && p.value !== ''
  return (
    <span className={`ex-pill${p.tone ? ` tone-${p.tone}` : ''}${p.money ? ' is-money' : ''}`}>
      <i />
      {p.label}
      {hasValue ? (
        <>
          {' '}
          <b>{p.money ? <Price chest={p.chest}>{p.value}</Price> : p.value}</b>
        </>
      ) : null}
    </span>
  )
}

/** Таблицы штрафов опыта и дропа/спойла; текущая разница подсвечивается. */
export function PenaltyTables({ diff }: { diff?: number }) {
  const clamped = diff == null ? null : Math.max(-15, Math.min(15, Math.round(diff)))
  return (
    <div className="pen-tables">
      <div className="pen-card">
        <div className="pen-card-head">
          <b>Штраф на опыт</b>
          <small>% опыта снимается</small>
        </div>
        <table className="pen-table">
          <thead>
            <tr>
              <th>ур. монстра − ур. игрока</th>
              <th>штраф</th>
            </tr>
          </thead>
          <tbody>
            {XP_PENALTY_RULES.map((rule) => {
              const on = clamped != null && clamped >= rule.min && clamped <= rule.max
              return (
                <tr key={rule.label} className={on ? 'on' : undefined}>
                  <td>{rule.label}</td>
                  <td>{rule.pct ? `−${rule.pct}%` : '0%'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="pen-card">
        <div className="pen-card-head">
          <b>Штраф на дроп и спойл</b>
          <small>монстры · % снимается</small>
        </div>
        <table className="pen-table">
          <thead>
            <tr>
              <th>ур. монстра − ур. игрока</th>
              <th>штраф</th>
            </tr>
          </thead>
          <tbody>
            {LOOT_PENALTY_RULES.map((rule) => {
              const on = clamped != null && clamped >= rule.min && clamped <= rule.max
              return (
                <tr key={rule.label} className={on ? 'on' : undefined}>
                  <td>{rule.label}</td>
                  <td>{rule.pct ? `−${rule.pct}%` : '0%'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** Блок «Штрафы уровней» в карточке монстра в режиме «Споты». */
export function PenaltyBlock({
  lvl,
  playerLvl,
  eff,
}: {
  lvl: number
  playerLvl: number
  eff: EffectiveSpot
}) {
  const sign = eff.diff > 0 ? `+${eff.diff}` : String(eff.diff)
  return (
    <div className="pen-box">
      <div className="pen-head">
        <span className="pen-title">Штрафы уровней</span>
        <span className="pen-sub">ур. монстра − ур. игрока</span>
      </div>
      <div className="pen-now">
        <span>
          Монстр L{lvl} − персонаж L{playerLvl} = <b>{sign}</b>
        </span>
        <span className="dim">итог = база × (1 − штраф)</span>
      </div>
      <div className="pen-apply">
        <span className="pen-line t-xp">
          <i />
          Опыт: <b>{eff.xpPct ? `−${eff.xpPct}%` : 'без штрафа'}</b>
          <small>×{eff.xpMult.toFixed(2).replace('.', ',')}</small>
        </span>
        <span className="pen-line t-drop">
          <i />
          Дроп и спойл: <b>{eff.lootPct ? `−${eff.lootPct}%` : 'без штрафа'}</b>
          <small>×{eff.lootMult.toFixed(2).replace('.', ',')}</small>
        </span>
      </div>
      <details className="ex-pen">
        <summary>
          Таблица штрафов <span>разница «ур. монстра − ур. игрока»</span>
        </summary>
        <PenaltyTables diff={eff.diff} />
      </details>
    </div>
  )
}
