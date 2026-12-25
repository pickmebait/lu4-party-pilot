/**
 * Сундучок: цена продажи NPC из данных и её четверть для фарма.
 *
 * Сундучок у предмета ставит цену продажи, равную цене продажи NPC, а в
 * пересчётах фарма она берётся как четверть цены NPC. Здесь только расчёт
 * доли — само состояние сундучка живёт в истории цен базы пати.
 */

/** Доля цены продажи NPC, которую учитывает фарм при включённом сундучке. */
export const CHEST_PRICE_SHARE = 0.25

/** Полная цена продажи NPC из данных; null, если её нет. */
export function npcSalePrice(npcPrice: number | null | undefined): number | null {
  if (npcPrice == null || !Number.isFinite(Number(npcPrice)) || Number(npcPrice) < 1) return null
  return Math.trunc(Number(npcPrice))
}

/** Четверть цены NPC; null, если цены NPC нет. */
export function chestPrice(npcPrice: number | null | undefined): number | null {
  const full = npcSalePrice(npcPrice)
  if (full == null) return null
  return Math.max(1, Math.round(full * CHEST_PRICE_SHARE))
}
