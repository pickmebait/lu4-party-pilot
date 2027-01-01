import { useState } from 'react'
import { siteAsset } from '@/lib/assets'
import type { MarketItem } from '@/lib/market'

/**
 * Иконка предмета.
 *
 * Часть иконок во внешнем справочнике отсутствует (18 файлов отдают 404), поэтому
 * при ошибке загрузки показываем заглушку с первой буквой названия —
 * список остаётся читаемым, а не пустым.
 */
export function ItemIcon({
  item,
  icon,
  name,
  size = 24,
}: {
  item?: MarketItem | null
  /** Иконка конкретной строки-варианта рынка; важнее иконки базовой вещи. */
  icon?: string
  name: string
  size?: number
}) {
  const [failed, setFailed] = useState(false)
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?'
  const src = icon || item?.icon

  if (!src || failed) {
    return (
      <span
        className="icon-fallback"
        style={{ width: size, height: size, fontSize: Math.round(size * 0.5) }}
        aria-hidden="true"
      >
        {initial}
      </span>
    )
  }

  return (
    <img
      className="icon"
      src={siteAsset(src)}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  )
}