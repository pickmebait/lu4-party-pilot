import { useId } from 'react'
import { newYearLogoVariant, type NewYearLogoVariant } from '@/lib/newyear'

/**
 * Новогодний знак вместо старого «Компаса».
 *
 * Старый знак остался в LogoMark.tsx нетронутым для будущего переиспользования.
 * Здесь два новогодних варианта на той же геометрии:
 *   A — «Полярная звезда»: компас с красной бусиной и морозными искрами;
 *   B — «Ёлочный шар»: компас внутри стеклянного шара с бантом и колпачком.
 *
 * Вариант выбирается случайно один раз на загрузку (newYearLogoVariant), поэтому
 * шапка приложения и лендинг показывают один и тот же знак.
 */
export function NewYearLogo({
  className,
  variant = newYearLogoVariant(),
}: {
  className?: string
  variant?: NewYearLogoVariant
}) {
  // useId даёт уникальные id для градиентов, чтобы два знака на странице
  // (например, в тестах или превью) не ссылались на один и тот же defs.
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const classes = `logo-mark ny-mark ny-mark-${variant}${className ? ` ${className}` : ''}`

  if (variant === 'a') {
    const glowId = `ny-glow-${uid}`
    return (
      <svg className={classes} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
        <defs>
          <radialGradient id={glowId} cx="50%" cy="50%" r="50%">
            <stop offset="0" className="ny-glow-stop-1" />
            <stop offset="1" className="ny-glow-stop-2" />
          </radialGradient>
        </defs>
        <circle className="lm-halo ny-halo" cx="50" cy="50" r="45" pathLength={1} />
        <g className="lm-slow ny-ticks">
          <path
            className="lm-line lm-thin"
            d="M50 1 V7 M50 93 V99 M1 50 H7 M93 50 H99 M15 15 L20 20 M80 80 L85 85 M85 15 L80 20 M20 80 L15 85"
            pathLength={1}
          />
        </g>
        <g className="ny-sparks">
          <path
            className="ny-spark s1"
            d="M19 14.6 Q19.7 18.3 23.4 19 Q19.7 19.7 19 23.4 Q18.3 19.7 14.6 19 Q18.3 18.3 19 14.6 Z"
          />
          <path
            className="ny-spark s2"
            d="M81 14.6 Q81.7 18.3 85.4 19 Q81.7 19.7 81 23.4 Q80.3 19.7 76.6 19 Q80.3 18.3 81 14.6 Z"
          />
          <path
            className="ny-spark s3"
            d="M81 76.6 Q81.7 80.3 85.4 81 Q81.7 81.7 81 85.4 Q80.3 81.7 76.6 81 Q80.3 80.3 81 76.6 Z"
          />
          <path
            className="ny-spark s4"
            d="M19 76.6 Q19.7 80.3 23.4 81 Q19.7 81.7 19 85.4 Q18.3 81.7 14.6 81 Q18.3 80.3 19 76.6 Z"
          />
        </g>
        <circle className="lm-line lm-thin" cx="50" cy="50" r="34" pathLength={1} />
        <path className="lm-line" d="M50 20 L57 43 L50 50 L43 43 Z" pathLength={1} />
        <path className="lm-line" d="M50 91 L43 57 L50 50 L57 57 Z" pathLength={1} />
        <path className="lm-line" d="M9 50 L43 43 L50 50 L43 57 Z" pathLength={1} />
        <path className="lm-line" d="M91 50 L57 57 L50 50 L57 43 Z" pathLength={1} />
        <path className="lm-fill" d="M50 24 L54 46 L50 50 L46 46 Z" />
        <circle className="lm-node ny-node-ring" cx="50" cy="50" r="5.2" />
        <circle className="ny-bead" cx="50" cy="50" r="3.4" />
        <circle className="ny-bead-shine" cx="49.1" cy="49.1" r="1.05" />
        <g className="ny-crown">
          <circle className="ny-crown-glow" cx="50" cy="8.5" r="15" fill={`url(#${glowId})`} />
          <path
            className="ny-crown-star"
            d="M50 -3 Q52.1 5 61 8 Q52.1 11 50 21 Q47.9 11 39 8 Q47.9 5 50 -3 Z"
          />
          <path
            className="ny-crown-core"
            d="M50 2.2 Q51 6.4 55.4 8 Q51 9.6 50 14.2 Q49 9.6 44.6 8 Q49 6.4 50 2.2 Z"
          />
          <circle className="ny-glint-dot g1" cx="66" cy="4.5" r="1.15" />
          <circle className="ny-glint-dot g2" cx="34.5" cy="5.5" r=".9" />
          <circle className="ny-glint-dot g3" cx="68.5" cy="13" r=".75" />
        </g>
      </svg>
    )
  }

  const ballId = `ny-ball-${uid}`
  return (
    <svg className={classes} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={ballId} cx="36%" cy="26%" r="78%">
          <stop offset="0" className="ny-stop-1" />
          <stop offset=".52" className="ny-stop-2" />
          <stop offset="1" className="ny-stop-3" />
        </radialGradient>
      </defs>
      <circle className="lm-halo ny-halo" cx="50" cy="53" r="45" pathLength={1} />
      <g className="ny-sway">
        <circle className="ny-loop" cx="50" cy="6.6" r="4.2" />
        <rect className="ny-neck" x="46.4" y="10" width="7.2" height="3.4" rx="1" />
        <circle className="ny-ball-fill" cx="50" cy="53" r="34" fill={`url(#${ballId})`} />
        <circle className="ny-ball-line lm-line" cx="50" cy="53" r="34" pathLength={1} />
        <g className="ny-inner-compass" transform="translate(50 53) scale(0.62) translate(-50 -50)">
          <circle className="ny-inner-ring" cx="50" cy="50" r="34" />
          <path className="ny-line" d="M50 9 L57 43 L50 50 L43 43 Z" />
          <path className="ny-line" d="M50 91 L43 57 L50 50 L57 57 Z" />
          <path className="ny-line" d="M9 50 L43 43 L50 50 L43 57 Z" />
          <path className="ny-line" d="M91 50 L57 57 L50 50 L57 43 Z" />
          <path className="ny-fill-north" d="M50 21 L54 46 L50 50 L46 46 Z" />
          <circle className="ny-center-dot" cx="50" cy="50" r="3.2" />
        </g>
        <g className="ny-frost-dots">
          <circle cx="70.5" cy="32.5" r="1.25" />
          <circle cx="29.5" cy="32.5" r="1.05" />
          <circle cx="70.5" cy="73.5" r="1.05" />
          <circle cx="29.5" cy="73.5" r="1.25" />
          <circle cx="50" cy="26.5" r=".85" opacity=".5" />
          <circle cx="50" cy="79.5" r=".8" opacity=".4" />
        </g>
        <path className="ny-glint" d="M27.5 44 A25.5 25.5 0 0 1 43 26.7" />
        <circle className="ny-glint-dot-b" cx="26.8" cy="52" r="1.35" />
        <path className="ny-cap" d="M43.6 11.6 H56.4 L58.6 21.4 H41.4 Z" />
        <path className="ny-cap-shine" d="M46.2 13.6 H53.8" />
        <path
          className="ny-bow"
          d="M50 20.2 C43.4 12.4 34.8 13.6 35.6 20.4 C36.3 26.2 44.2 25.4 50 20.2 Z"
        />
        <path
          className="ny-bow"
          d="M50 20.2 C56.6 12.4 65.2 13.6 64.4 20.4 C63.7 26.2 55.8 25.4 50 20.2 Z"
        />
        <circle className="ny-bow-knot" cx="50" cy="20.2" r="2.6" />
      </g>
    </svg>
  )
}
