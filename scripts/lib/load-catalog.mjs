/**
 * Загрузка рынка для проверок и скриптов.
 *
 * Возвращает market.json без адаптера: items — только базовая экипировка
 * персонажей, sets — только броневые комплекты. Остальные записи рынка
 * (рецепты, расходники, SA, rare, +4) остаются доступны через loadMarket().
 */
import { readFileSync } from 'node:fs'
import {
  buildMarketVariants,
  isArmorSet,
  isBaseEquipment,
} from '../../src/lib/catalog-variants.ts'

export function loadMarket() {
  return JSON.parse(readFileSync(new URL('../../public/market.json', import.meta.url), 'utf8'))
}

export function loadMarketCatalog() {
  const market = loadMarket()
  return {
    ...market,
    items: market.items.filter(isBaseEquipment),
    sets: market.sets.filter(isArmorSet),
    variants: buildMarketVariants(market),
  }
}
