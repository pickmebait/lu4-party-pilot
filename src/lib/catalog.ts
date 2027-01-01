import { useCallback, useEffect, useMemo, useState } from 'react'
import type { MarketVariant } from '@/types'
import { siteAsset } from './assets'
import { buildMarketVariants, isBaseEquipment } from './catalog-variants'
import type { MarketData, MarketItem } from './market'
import { normalize } from './util'

/*
 * Справочник персонажей — это public/market.json напрямую: раздел
 * «Персонажи» и «Рынок» смотрят на один и тот же источник. Здесь только
 * загрузка, индекс базовой экипировки и строки-варианты для пикера.
 */
const MARKET_URL = siteAsset('market.json')

interface CatalogState {
  loading: boolean
  catalog: MarketData | null
  error: string | null
}

export interface CatalogApi extends CatalogState {
  count: number
  /** Откуда взят справочник — показываем в подсказке под списком. */
  source?: string
  /** Предмет по id или null, если его нет в справочнике. */
  byId: (id: number) => MarketItem | null
  /** Название для показа. Никогда не пустая строка. */
  nameOf: (id: number) => string
  /** Поиск по названию, техническому имени и id. */
  search: (q: string, limit?: number) => MarketItem[]
  /** Сколько предметов подходит под фильтр слота — для подсказки в пикере. */
  countMatching: (accepts: (item: MarketItem) => boolean) => number
  /** Все базовые предметы справочника — нужно для подсчёта вариантов в фильтрах. */
  all: () => MarketItem[]
  /** Строки-варианты рынка для пикера: база, SA, редкий вариант и +4. */
  variants: () => MarketVariant[]
  /** Предметы, которые уже есть в инвентаре/казне — чтобы выбирать из них. */
  knownIds: Set<number>
}

const EMPTY: CatalogState = { loading: true, catalog: null, error: null }

let cache: CatalogState = EMPTY
let baseItems: MarketItem[] = []
let variantRows: MarketVariant[] = []
let index: Map<number, MarketItem> | null = null
let byName: Map<string, MarketItem[]> | null = null
const subscribers = new Set<() => void>()

/** Техническое имя из ссылки на карточку: /item/123-slug → slug. */
function slugFromUrl(url: unknown): string | undefined {
  if (typeof url !== 'string' || !url) return undefined
  const tail = url.split('/').pop()
  if (!tail) return undefined
  const clean = tail.replace(/[?#].*$/, '').replace(/^\d+-/, '')
  return clean || undefined
}

function buildIndex(items: MarketItem[]) {
  index = new Map()
  byName = new Map()
  for (const it of items) {
    index.set(it.id, it)
    const keys = new Set<string>()
    keys.add(normalize(it.name))
    const slug = slugFromUrl(it.url)
    if (slug) {
      const t = normalize(slug)
      keys.add(t)
      // «avadon_boots» должно находиться по «boots» — режем на части.
      for (const part of t.split(/[\s_\-.]+/)) if (part.length >= 3) keys.add(part)
    }
    // Ищем и по типу, и по комплекту: игроки часто помнят не имя, а сет.
    if (it.set) keys.add(normalize(it.set))
    if (it.weaponType) keys.add(normalize(it.weaponType))
    if (it.armorItemType) keys.add(normalize(it.armorItemType))
    for (const k of keys) {
      if (!k) continue
      const arr = byName!.get(k)
      if (arr) arr.push(it)
      else byName!.set(k, [it])
    }
  }
}

async function load() {
  try {
    const res = await fetch(MARKET_URL, { cache: 'no-cache' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const json = (await res.json()) as MarketData
    baseItems = Array.isArray(json.items) ? json.items.filter(isBaseEquipment) : []
    variantRows = buildMarketVariants(json)
    buildIndex(baseItems)
    cache = { loading: false, catalog: json, error: null }
  } catch (e) {
    baseItems = []
    variantRows = []
    index = null
    byName = null
    cache = {
      loading: false,
      catalog: null,
      error:
        e instanceof Error
          ? `Справочник предметов не загрузился (${e.message}). Приложение работает, но искать предметы по названию нельзя — заполни поле вручную.`
          : 'Справочник предметов не загрузился',
    }
  }
  for (const s of subscribers) s()
}

export function startCatalogLoad(): void {
  if (cache.loading) void load()
}

function subscribe(cb: () => void): () => void {
  subscribers.add(cb)
  if (cache.loading) void load()
  return () => subscribers.delete(cb)
}

/** Подписка на справочник. Первый рендер отдаёт loading, дальше — данные. */
export function useCatalog(
  knownIds: Set<number>,
  customNames: Record<string, string> = {},
): CatalogApi {
  const [state, setState] = useState<CatalogState>(cache)

  useEffect(() => {
    setState(cache)
    return subscribe(() => setState(cache))
  }, [])

  const byId = useCallback(
    (id: number): MarketItem | null => (index ? (index.get(id) ?? null) : null),
    [],
  )

  const nameOf = useCallback(
    (id: number): string => {
      const mine = customNames[String(id)]
      if (mine) return mine
      const it = index?.get(id)
      if (it) return it.name
      return `Предмет #${id}`
    },
    [customNames],
  )

  const search = useCallback((q: string, limit = 60): MarketItem[] => {
    if (!byName) return []
    const query = normalize(q)
    if (!query) return []

    // Сначала точное совпадение начала строки, потом вхождение — так
    // «клинок» показывает «Клинок Драко» выше, чем «Кровавый Клинок».
    const starts: MarketItem[] = []
    const inner: MarketItem[] = []
    const seen = new Set<number>()

    const push = (list: MarketItem[] | undefined, bucket: MarketItem[]) => {
      if (!list) return
      for (const it of list) {
        if (seen.has(it.id)) continue
        seen.add(it.id)
        bucket.push(it)
      }
    }

    if (/^\d+$/.test(query)) {
      const id = Number(query)
      const exact = index?.get(id)
      if (exact) {
        push([exact], starts)
      }
      // с id 1146 находим и соседние диапазоны
      push(byName.get(query), starts)
    }

    for (const [key, list] of byName) {
      if (key.startsWith(query)) push(list, starts)
      else if (key.includes(query)) push(list, inner)
    }

    // В группе «вхождение не в начале» короткие названия полезнее длинных:
    // по запросу «драко» «Клинок Драко» интереснее, чем «Костюм Драко Охотника».
    inner.sort((a, b) => a.name.length - b.name.length)

    return [...starts, ...inner].slice(0, limit)
  }, [])

  const all = useCallback((): MarketItem[] => baseItems, [])

  const variants = useCallback((): MarketVariant[] => variantRows, [])

  const countMatching = useCallback(
    (accepts: (item: MarketItem) => boolean): number => {
      if (!index) return 0
      let n = 0
      for (const it of index.values()) if (accepts(it)) n++
      return n
    },
    [],
  )

  return useMemo(
    () => ({
      ...state,
      count: baseItems.length,
      source: state.catalog?.source,
      byId,
      nameOf,
      search,
      countMatching,
      all,
      variants,
      knownIds,
    }),
    [state, byId, nameOf, search, countMatching, all, variants, knownIds],
  )
}
