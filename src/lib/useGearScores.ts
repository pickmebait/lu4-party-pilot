import { useMemo } from 'react'
import type { Char } from '@/types'
import type { CatalogApi } from './catalog'
import { gearScoresForChar, type GearScores } from './gear-score'

/**
 * GS основы и сабов для карточки или строки.
 *
 * Считается по загруженному справочнику: пока его нет, показывать нечего.
 * Результат запоминается между перерисовками — сам расчёт перебирает до
 * девяти сочетаний наборов на каждую ветку, и делать это на каждое движение
 * мыши в карточке незачем.
 */
export function useGearScores(char: Char, catalog: CatalogApi): GearScores | null {
  const справочник = catalog.catalog

  return useMemo(() => {
    if (!справочник || справочник.items.length === 0) return null
    return gearScoresForChar(char, {
      items: справочник.items,
      sets: справочник.sets,
    })
  }, [char, справочник])
}
