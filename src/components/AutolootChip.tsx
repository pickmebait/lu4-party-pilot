import { useState } from 'react'
import type { Autoloot } from '@/types'
import {
  autolootDateRu,
  autolootLeft,
  autolootUrgency,
  autolootUntil,
  isAutolootForever,
} from '@/lib/autoloot'

/**
 * Автолут в шапке персонажа: сколько дней осталось.
 *
 * Полная копия плашки ПА по смыслу: по нажатию переключается с остатка на
 * дату окончания и обратно. Незаполненный автолут виден красным вопросом, а
 * не пропадает — иначе отсутствие браслета читалось бы как «всё в порядке».
 * Вечный агатион показывается отдельно: у него нет даты окончания.
 */
export function AutolootChip({
  autoloot,
  compact = false,
}: {
  autoloot?: Autoloot
  compact?: boolean
}) {
  const [дата, setДата] = useState(false)
  const осталось = autolootLeft(autoloot)

  if (осталось === null || !autoloot) {
    return (
      <span
        className={`chip autoloot low${compact ? ' compact' : ''}`}
        title="Автолут не заполнен: не указаны дата покупки и срок"
      >
        {compact ? 'АЛ ?' : 'Автолут ?'}
      </span>
    )
  }

  if (isAutolootForever(autoloot)) {
    return (
      <span
        className={`chip autoloot forever${compact ? ' compact' : ''}`}
        title={`Автолут навсегда: куплен ${autolootDateRu(autoloot.from)}`}
      >
        {compact ? 'АЛ навсегда' : 'Автолут навсегда'}
      </span>
    )
  }

  const срочность = autolootUrgency(осталось)
  const класс = `chip autoloot${compact ? ' compact' : ''}${срочность === 'low' ? ' low' : ''}`
  const конец = autolootUntil(autoloot)
  const подпись = compact
    ? дата
      ? `АЛ до ${autolootDateRu(конец)}`
      : осталось <= 0
        ? 'АЛ истёк'
        : `АЛ ${осталось} дн.`
    : дата
      ? осталось <= 0
        ? `истёк ${autolootDateRu(конец)}`
        : `до ${autolootDateRu(конец)}`
      : осталось <= 0
        ? 'Автолут истёк'
        : `Автолут ${осталось} дн.`

  return (
    <button
      type="button"
      className={класс}
      aria-pressed={дата}
      title={`${дата ? 'Показать остаток дней' : 'Показать дату окончания'}. Куплен ${autolootDateRu(autoloot.from)} на ${autoloot.days} дн., действует до ${autolootDateRu(конец)}`}
      onClick={() => setДата((v) => !v)}
    >
      {подпись}
    </button>
  )
}
