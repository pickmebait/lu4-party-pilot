import type { ReactNode } from 'react'
import { archetypeOfClass, type Archetype } from '@/lib/talents'

/**
 * Маленькая иконка класса для плашки профессии.
 *
 * Рисуется по архетипу профессии (воин, лучник, разбойник, маг, чародей,
 * лекарь, рыцарь, бард, призыватель), поэтому не тянет отдельные картинки и
 * наследует цвет текста. Неизвестная профессия получает нейтральный ромб.
 */
const ICONS: Record<Archetype, ReactNode> = {
  Warrior: (
    <>
      <path d="M4 20 17 7" />
      <path d="M14 4h6v6" />
      <path d="m7 13 4 4" />
    </>
  ),
  Archer: (
    <>
      <path d="M5 19c0-7 5-12 12-12" />
      <path d="M5 19 18 6" />
      <path d="M13 6h5v5" />
    </>
  ),
  Rogue: (
    <>
      <path d="M12 3 15 10v5H9v-5l3-7Z" />
      <path d="M8 15h8M12 15v6" />
    </>
  ),
  Wizard: (
    <>
      <path d="M6 20 15 7" />
      <path d="M15 3l1.2 3.3L19 7.5l-2.8 1.2L15 12l-1.2-3.3L11 7.5l2.8-1.2L15 3Z" />
    </>
  ),
  Enchanter: (
    <>
      <path d="M11 3l1.4 4L16 8.5l-3.6 1.5L11 14l-1.4-4L6 8.5l3.6-1.5L11 3Z" />
      <path d="M18 14l.8 2.2L21 17l-2.2.8L18 20l-.8-2.2L15 17l2.2-.8L18 14Z" />
    </>
  ),
  Healer: (
    <>
      <path d="M9 4h6v5h5v6h-5v5H9v-5H4V9h5V4Z" />
    </>
  ),
  Knight: (
    <>
      <path d="M12 3 19 6v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3Z" />
      <path d="M12 7v9" />
    </>
  ),
  Bard: (
    <>
      <path d="M9 18V6l9-2v12" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="15.5" cy="16" r="2.5" />
    </>
  ),
  Summoner: (
    <>
      <circle cx="12" cy="12" r="4" />
      <ellipse cx="12" cy="12" rx="8.5" ry="3.5" transform="rotate(-25 12 12)" />
    </>
  ),
}

const FALLBACK = (
  <>
    <path d="M12 3 21 12 12 21 3 12 12 3Z" />
    <circle cx="12" cy="12" r="2" />
  </>
)

export function ClassIcon({ cls, size = 11 }: { cls?: string; size?: number }) {
  const archetype = cls ? archetypeOfClass(cls) : null
  return (
    <svg
      className="cls-ico"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {archetype ? ICONS[archetype] : FALLBACK}
    </svg>
  )
}
