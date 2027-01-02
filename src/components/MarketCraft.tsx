/*
 * «Крафт» в разделе «Рынок».
 *
 * Дерево строится по рецептам из public/market.json: у каждого рецепта есть
 * ингредиенты, а у ингредиентов — свои рецепты. Так получается вложенный
 * крафт до первичного сырья. План из нескольких предметов, отметки шагов и
 * список закупки живут только в браузере (localStorage): это личный рабочий
 * список и в базе пати ему делать нечего.
 */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import {
  GROUP_ORDER,
  SUB_ORDERS,
  TOP_NAMES,
  UNSEAL_CATALYST_ID,
  UNSEAL_CATALYST_NAME,
  assetUrl,
  cheaperUnsealOption,
  createEffectivePriceDetails,
  formatPrice,
  itemGrade,
  recipeMarketCost,
  unsealAlternativeInAdena,
  unsealCostInAdena,
  type MarketData,
  type MarketItem,
  type MarketRecipe,
  type MarketRecipeLink,
  type MarketUnsealCost,
  type PriceEntry,
  type RecipeMarketCost,
  type UnsealOption,
} from '@/lib/market'
import { plural } from '@/lib/util'

const CRAFT_KEY = 'lu4.market.craft.v1'
const MAX_DEPTH = 6
const MIN_COUNT = 1
const MAX_COUNT = 9999
const CRYSTAL_A_ID = 1461
const CRYSTAL_B_ID = 1460
const UNSEAL_A_KEY = 'unseal:crystal-a'
const UNSEAL_B_KEY = 'unseal:crystal-b'
const UNSEAL_CATALYST_KEY = 'unseal:catalyst'
const UNSEAL_ADENA_KEY = 'unseal:adena'
const DEFAULT_PLAN = [5470, 5418]
const GRADES = ['all', 'A', 'B', 'C', 'D', 'NG'] as const
const CATEGORIES = [
  { id: 'all', label: 'Все' },
  { id: 'weapon', label: 'Оружие' },
  { id: 'armor', label: 'Броня' },
  { id: 'jewelry', label: 'Бижутерия' },
  { id: 'alchemy', label: 'Алхимия' },
  { id: 'other', label: 'Другое' },
] as const
const GRADE_RANK: Record<string, number> = {
  S: 0,
  A: 1,
  B: 2,
  C: 3,
  D: 4,
  NG: 5,
}

type GradeFilter = (typeof GRADES)[number]
type CategoryFilter = (typeof CATEGORIES)[number]['id']

function categoryOfGroup(group: string | null | undefined): Exclude<CategoryFilter, 'all'> {
  if (group === 'Оружие') return 'weapon'
  if (group === 'Броня') return 'armor'
  if (group === 'Бижутерия') return 'jewelry'
  if (group === 'Алхимия') return 'alchemy'
  return 'other'
}

type Notify = (text: string, kind?: 'сделано' | 'ошибка') => void

interface CraftEntry {
  recipeId: number
  count: number
  /** Учитывать распечатку запечатанного A-предмета (кристаллы/алхимия и адена). */
  unseal?: boolean
  /** Выбранный вариант распечатки; по умолчанию кристаллы. */
  unsealKind?: UnsealOption
}

interface CraftOutput {
  id: number
  name: string
  icon: string | null
  amount: number
  grade: string
  group: string
}

interface CraftRecipe {
  id: number
  name: string
  grade: string
  level: number | null
  mp: number | null
  successRate: number
  /** Шанс редкого результата при успешном крафте (B/A рецепты). */
  rareChance: number | null
  rareResultName: string | null
  output: CraftOutput
  ingredients: MarketRecipeLink[]
  ingredientCount: number
}

interface CatalogRecipe extends CraftRecipe {
  variants: number
}

interface CraftNode {
  id: number | null
  name: string
  icon: string | null
  grade: string | null
  kind: string
  /** Категория предмета в справочнике рынка (как в виде «Цены»). */
  top: string | null
  group: string | null
  sub: string | null
  /** Нужное количество этого предмета в дереве (у шаблона — на попытку). */
  amount: number
  /** Количество на одну попытку родителя; у корня — выход рецепта. */
  perCraft: number
  children: CraftNode[]
  recipeId: number | null
  level: number | null
  mp: number | null
  successRate: number | null
  yield: number
  crafts: number
  /** Стабильный ключ для раскрытия веток и отметок шагов. */
  key: string
  depth: number
}

interface CraftTree {
  recipe: CraftRecipe
  output: CraftOutput
  root: CraftNode
}

interface CraftModel {
  catalog: CatalogRecipe[]
  recipeById: Map<number, CraftRecipe>
  getTree: (id: number) => CraftTree | null
}

interface Producer {
  item: MarketItem
  recipe: MarketRecipe
  /** Ингредиенты без лишних рецептов (с рецептом только для A/B экипировки). */
  ingredients: MarketRecipeLink[]
}

interface RouteNode extends CraftNode {
  ingredients: Map<number | string, CraftNode>
}

interface CraftStats {
  crafts: number
  maxDepth: number
  adena: number
  leaves: Map<number | string, CraftNode>
  recipeIds: Set<number>
  /** Рецепты-предметы, которые нужно купить для A/B экипировки. */
  recipeNeeds: Map<number | string, CraftNode>
}

export interface RouteUnseal {
  recipeId: number
  outputId: number
  name: string
  icon: string | null
  grade: string | null
  group: string | null
  /** Сколько запечатанных предметов нужно распечатать. */
  units: number
  /** Выбранный вариант распечатки. */
  variant: UnsealOption
  /** Стоимость распечатки одной штуки (оба варианта). */
  cost: MarketUnsealCost
  a: number
  b: number
  catalyst: number
  adena: number
}

export interface UnsealTotals {
  a: number
  b: number
  catalyst: number
  adena: number
}

interface CraftRoute {
  stats: CraftStats
  tiers: Map<number, Map<number | string, RouteNode>>
  depths: number[]
  entries: CraftEntry[]
  steps: number
  unseals: RouteUnseal[]
  unsealTotals: UnsealTotals
}

interface UnsealPriceSet {
  a: number | null
  b: number | null
  catalyst: number | null
}

/** Общая стоимость распечатки каждого варианта по текущим ценам. */
function unsealVariantTotals(
  cost: MarketUnsealCost,
  units: number,
  prices: UnsealPriceSet,
): { crystals: number | null; alchemy: number | null; best: UnsealOption | null } {
  const crystalUnit = unsealCostInAdena(cost, prices.a, prices.b)
  const alchemyUnit = unsealAlternativeInAdena(cost.alternative, prices.catalyst)
  const crystals = crystalUnit != null ? crystalUnit * units : null
  const alchemy = alchemyUnit != null ? alchemyUnit * units : null
  return { crystals, alchemy, best: cheaperUnsealOption(crystals, alchemy) }
}

interface BuyGroup {
  key: string
  name: string
  top: string
  group: string
  sub: string | null
  rows: CraftNode[]
}

interface StoredCraft {
  plan?: unknown
  activeId?: unknown
  grade?: unknown
  category?: unknown
  done?: unknown
  buyDone?: unknown
}

const nodeKey = (node: { id: number | null; name: string }): number | string =>
  node.id ?? node.name

export function clampCraftCount(value: number): number {
  const count = Math.floor(Number(value))
  if (!Number.isFinite(count)) return MIN_COUNT
  return Math.min(MAX_COUNT, Math.max(MIN_COUNT, count))
}

function isSealedAGradeItem(item: MarketItem | null): boolean {
  return Boolean(
    item &&
      item.top === 'equipment' &&
      /^Sealed\s+/i.test(item.name) &&
      itemGrade(item) === 'A' &&
      item.unseal,
  )
}

const gradeModifier = (grade: string | null | undefined): string =>
  `is-${String(grade || 'NG').toLowerCase()}`

const isRecipeKind = (kind: string | null | undefined): boolean =>
  kind === 'recipe' || kind === 'recipe-other'

const CRAFT_RECIPE_GROUPS = new Set(['Оружие', 'Броня', 'Бижутерия'])

/** Рецепт-предмет расходуется на каждый крафт только у A/B экипировки. */
const needsCraftRecipe = (item: MarketItem | null | undefined): boolean =>
  Boolean(
    item &&
      item.top === 'equipment' &&
      CRAFT_RECIPE_GROUPS.has(item.group) &&
      (itemGrade(item) === 'A' || itemGrade(item) === 'B'),
  )

/* ------------------------------------------------------------------ модель */

export function buildCraftModel(data: MarketData): CraftModel {
  const byId = new Map(data.items.map((item) => [item.id, item]))

  const normalizeIngredients = (
    recipe: MarketRecipe,
    owner: MarketItem,
  ): MarketRecipeLink[] => {
    const ownerIsRecipe = isRecipeKind(owner.kind)
    const resultId = recipe.result?.id
    const outputItem =
      resultId != null ? byId.get(Number(resultId)) : undefined
    const keepRecipe = needsCraftRecipe(outputItem)
    const links: MarketRecipeLink[] = []
    let hasSelfRecipe = false
    for (const link of recipe.ingredients || []) {
      const source = link.id != null ? byId.get(Number(link.id)) : undefined
      const kind = link.kind || source?.kind || ''
      const isSelfRecipe =
        ownerIsRecipe &&
        ((link.id != null && Number(link.id) === owner.id) ||
          (link.id == null && link.name === owner.name))
      const isRecipeLink =
        isRecipeKind(link.kind) ||
        isRecipeKind(source?.kind) ||
        isSelfRecipe ||
        /^Recipe:/i.test(link.name || '')
      if (isRecipeLink) {
        if (!keepRecipe || !isSelfRecipe) continue
        hasSelfRecipe = true
        links.push({ ...link, kind: 'recipe' })
        continue
      }
      links.push({
        ...link,
        kind: kind === 'recipe-other' ? 'recipe' : kind || 'material',
      })
    }
    if (keepRecipe && !hasSelfRecipe && ownerIsRecipe) {
      links.unshift({
        id: owner.id,
        name: owner.name,
        grade: owner.grade,
        icon: owner.icon,
        url: owner.url ?? null,
        amount: 1,
        kind: 'recipe',
      })
    }
    return links
  }

  const recipes: CraftRecipe[] = []

  for (const item of data.items) {
    if (!isRecipeKind(item.kind) || item.hidden) continue
    const recipe = item.recipe
    const result = recipe?.result
    if (!recipe || recipe.hidden || !result || result.id == null) continue
    const outputItem = byId.get(result.id)
    const ingredients = normalizeIngredients(recipe, item)
    recipes.push({
      id: item.id,
      name: item.name,
      grade: item.grade,
      level: recipe.level,
      mp: recipe.mp,
      successRate: recipe.successRate ?? 100,
      rareChance: recipe.rareChance ?? null,
      rareResultName: recipe.rareResult?.name ?? null,
      output: {
        id: result.id,
        name: result.name,
        icon: result.icon || item.icon,
        amount: result.amount || 1,
        grade: result.grade || item.grade,
        group: outputItem?.group || item.group,
      },
      ingredients,
      ingredientCount: ingredients.length,
    })
  }

  recipes.sort((a, b) => {
    const rank = (GRADE_RANK[a.grade] ?? 9) - (GRADE_RANK[b.grade] ?? 9)
    return rank || a.output.name.localeCompare(b.output.name)
  })

  // В каталоге одна строка на предмет: варианты 60/100% не дублируются.
  // Остаётся лучший рецепт, а число вариантов показывается подписью.
  const unique = new Map<string, CatalogRecipe>()
  for (const recipe of recipes) {
    const key = `${recipe.output.id}|${recipe.output.name}`
    const seen = unique.get(key)
    if (!seen) {
      unique.set(key, { ...recipe, variants: 1 })
      continue
    }
    seen.variants += 1
    if (recipe.successRate > seen.successRate) {
      unique.set(key, { ...recipe, variants: seen.variants })
    }
  }
  const catalog = [...unique.values()]
  const recipeById = new Map(recipes.map((recipe) => [recipe.id, recipe]))
  const coveredOutputs = new Set(recipes.map((recipe) => recipe.output.id))

  // У части предметов рецепт встроен в сам предмет (без отдельного предмета-
  // рецепта). Для них «В крафт» использует синтетический id -id предмета,
  // чтобы дерево открывалось, а каталог мастерской не менялся.
  for (const item of data.items) {
    if (isRecipeKind(item.kind)) continue
    if (item.hidden) continue
    const recipe = item.recipe
    const result = recipe?.result
    if (!recipe || recipe.hidden || !result || result.id == null) continue
    if (coveredOutputs.has(result.id)) continue
    const outputItem = byId.get(result.id)
    const ingredients = normalizeIngredients(recipe, item)
    recipeById.set(-item.id, {
      id: -item.id,
      name: item.name,
      grade: item.grade,
      level: recipe.level,
      mp: recipe.mp,
      successRate: recipe.successRate ?? 100,
      rareChance: recipe.rareChance ?? null,
      rareResultName: recipe.rareResult?.name ?? null,
      output: {
        id: result.id,
        name: result.name,
        icon: result.icon || item.icon,
        amount: result.amount || 1,
        grade: result.grade || item.grade,
        group: outputItem?.group || item.group,
      },
      ingredients,
      ingredientCount: ingredients.length,
    })
  }

  // Кто производит предмет. Рецепты-предметы важнее обычных крафтов при
  // равном шансе: так в дереве остаётся рецепт, а не случайная альтернатива.
  const producers = new Map<number, Producer[]>()
  for (const item of data.items) {
    if (item.hidden) continue
    const variants = [item.recipe, ...(item.recipeVariants || [])]
    for (const recipe of variants) {
      if (!recipe || recipe.hidden || !recipe.result || recipe.result.id == null) continue
      const list = producers.get(recipe.result.id) || []
      list.push({ item, recipe, ingredients: normalizeIngredients(recipe, item) })
      producers.set(recipe.result.id, list)
    }
  }
  for (const list of producers.values()) {
    list.sort((a, b) => {
      const rate = (b.recipe.successRate ?? 0) - (a.recipe.successRate ?? 0)
      if (rate) return rate
      const aRecipe = String(a.item.kind || '').startsWith('recipe') ? 1 : 0
      const bRecipe = String(b.item.kind || '').startsWith('recipe') ? 1 : 0
      return bRecipe - aRecipe
    })
  }

  const trees = new Map<number, CraftTree>()

  const producerFor = (id: number | null): Producer | null => {
    if (id == null) return null
    return producers.get(id)?.[0] || null
  }

  const makeNode = (
    link: MarketRecipeLink,
    depth: number,
    pathIds: Set<number>,
    parentKey: string,
    index: number,
  ): CraftNode => {
    const source = link.id != null ? byId.get(link.id) : undefined
    const rawKind =
      link.kind || source?.kind || 'material'
    const kind = rawKind === 'recipe-other' ? 'recipe' : rawKind
    const perCraft = Number(link.amount) > 0 ? Number(link.amount) : 1
    const node: CraftNode = {
      id: link.id,
      name: link.name,
      icon: link.icon,
      grade: link.grade,
      kind,
      top: source?.top ?? null,
      group: source?.group ?? null,
      sub: source?.sub ?? null,
      amount: perCraft,
      perCraft,
      children: [],
      recipeId: null,
      level: null,
      mp: null,
      successRate: null,
      yield: 1,
      crafts: 1,
      key: `${parentKey}.${index}`,
      depth,
    }

    if (kind === 'recipe' || depth >= MAX_DEPTH) return node

    const producer = producerFor(link.id)
    if (!producer || (link.id != null && pathIds.has(link.id))) return node

    const yieldAmount = Math.max(1, Number(producer.recipe.result?.amount) || 1)
    const nextPath = new Set(pathIds)
    if (link.id != null) nextPath.add(link.id)

    node.recipeId = producer.item.id
    node.level = producer.recipe.level
    node.mp = producer.recipe.mp
    node.successRate = producer.recipe.successRate
    node.yield = yieldAmount
    node.children = producer.ingredients.map((ingredient, childIndex) =>
      makeNode(
        ingredient,
        depth + 1,
        nextPath,
        node.key,
        childIndex,
      ),
    )
    return node
  }

  const buildTree = (recipe: CraftRecipe): CraftTree => {
    const outputItem = byId.get(recipe.output.id)
    const yieldAmount = Math.max(1, Number(recipe.output.amount) || 1)
    const root: CraftNode = {
      id: recipe.output.id,
      name: recipe.output.name,
      icon: recipe.output.icon,
      grade: recipe.output.grade,
      kind: 'craft',
      top: outputItem?.top ?? null,
      group: outputItem?.group ?? null,
      sub: outputItem?.sub ?? null,
      amount: yieldAmount,
      perCraft: yieldAmount,
      children: [],
      recipeId: recipe.id,
      level: recipe.level,
      mp: recipe.mp,
      successRate: recipe.successRate,
      yield: yieldAmount,
      crafts: 1,
      key: `t${recipe.id}`,
      depth: 0,
    }
    root.children = recipe.ingredients.map((ingredient, index) =>
      makeNode(
        ingredient,
        1,
        new Set([recipe.output.id]),
        root.key,
        index,
      ),
    )
    return { recipe, output: recipe.output, root }
  }

  return {
    catalog,
    recipeById,
    getTree(id: number) {
      const key = Number(id)
      const cached = trees.get(key)
      if (cached) return cached
      const recipe = recipeById.get(key)
      if (!recipe) return null
      const tree = buildTree(recipe)
      trees.set(key, tree)
      return tree
    },
  }
}

/* --------------------------------------------------------------- деревья */

function defaultOpen(root: CraftNode): Set<string> {
  const open = new Set([root.key])
  let branch =
    root.children.find((node) => /Mithril Alloy/i.test(node.name)) ||
    root.children.find((node) => node.children.length)
  let guard = 0
  while (branch && guard < 3) {
    open.add(branch.key)
    branch = branch.children.find((node) => node.children.length)
    guard += 1
  }
  return open
}

function openAll(root: CraftNode): Set<string> {
  const open = new Set<string>()
  const walk = (node: CraftNode) => {
    open.add(node.key)
    node.children.forEach(walk)
  }
  walk(root)
  return open
}

function countNodes(root: CraftNode): number {
  return 1 + root.children.reduce((sum, child) => sum + countNodes(child), 0)
}

/**
 * Дерево-шаблон хранит количество ингредиента на одну попытку родителя.
 * Здесь разворачиваем его на нужное число крафтов: выход каждого рецепта
 * округляет число попыток вверх, а ингредиенты считаются уже от них.
 */
export function scaleTree(root: CraftNode, count: number): CraftNode {
  const rootCrafts = Math.max(1, Math.floor(Number(count) || 1))
  const scaleNode = (
    node: CraftNode,
    parentCrafts: number,
    isRoot: boolean,
  ): CraftNode => {
    if (isRoot) {
      return {
        ...node,
        amount: node.perCraft * rootCrafts,
        crafts: rootCrafts,
        children: node.children.map((child) =>
          scaleNode(child, rootCrafts, false),
        ),
      }
    }
    const amount = node.perCraft * parentCrafts
    const crafts =
      node.recipeId != null
        ? Math.max(1, Math.ceil(amount / Math.max(1, node.yield || 1)))
        : 1
    return {
      ...node,
      amount,
      crafts,
      children: node.children.map((child) => scaleNode(child, crafts, false)),
    }
  }
  return scaleNode(root, rootCrafts, true)
}

function addLeaf(
  leaves: Map<number | string, CraftNode>,
  node: CraftNode,
  amount: number,
): void {
  const key = nodeKey(node)
  const previous = leaves.get(key)
  if (previous) previous.amount += amount
  else leaves.set(key, { ...node, amount })
}

function statsOfScaledTree(root: CraftNode): CraftStats {
  let crafts = 0
  let maxDepth = 0
  let adena = 0
  const leaves = new Map<number | string, CraftNode>()
  const recipeIds = new Set<number>()
  const recipeNeeds = new Map<number | string, CraftNode>()

  const walk = (node: CraftNode) => {
    maxDepth = Math.max(maxDepth, node.depth)
    if (node.recipeId != null) {
      crafts += node.crafts || 1
      recipeIds.add(node.recipeId)
    }
    if (/^adena$/i.test(node.name)) {
      adena += node.amount
      return
    }
    if (!node.children.length || node.recipeId == null) {
      if (node.kind === 'recipe') addLeaf(recipeNeeds, node, node.amount)
      else addLeaf(leaves, node, node.amount)
      return
    }
    node.children.forEach(walk)
  }

  walk(root)
  return { crafts, maxDepth, leaves, adena, recipeIds, recipeNeeds }
}

export function treeStats(root: CraftNode, count = 1): CraftStats {
  return statsOfScaledTree(scaleTree(root, count))
}

const TOP_ORDER = Object.keys(TOP_NAMES)
const CRAFT_SUB_ORDER = ['A', 'B', 'C', 'D', 'NG', 'M']
const EQUIPMENT_SUB_ORDER = ['EPIC', 'A', 'B', 'C', 'D', 'NG']

function buyGroupLabel(top: string, group: string, sub: string | null): string {
  if (!top && !group) return 'Прочее'
  const topLabel = (top && TOP_NAMES[top]) || top || 'Прочее'
  const parts = [topLabel]
  if (group && group !== topLabel) parts.push(group)
  if (sub) parts.push(sub)
  return parts.join(' · ')
}

function buySubOrder(top: string, group: string): string[] {
  return (
    SUB_ORDERS[`${top}/${group}`] ||
    (top === 'craft'
      ? CRAFT_SUB_ORDER
      : top === 'equipment'
        ? EQUIPMENT_SUB_ORDER
        : [])
  )
}

function buyOrderIndex(value: string | null, order: string[]): number {
  if (!value) return -1
  const index = order.indexOf(value)
  return index < 0 ? order.length + 100 : index
}

function compareBuyGroups(a: BuyGroup, b: BuyGroup): number {
  const topA = buyOrderIndex(a.top, TOP_ORDER)
  const topB = buyOrderIndex(b.top, TOP_ORDER)
  if (topA !== topB) return topA - topB
  if (a.top !== b.top) return a.top.localeCompare(b.top, 'ru')

  const groupA = buyOrderIndex(a.group, GROUP_ORDER[a.top] || [])
  const groupB = buyOrderIndex(b.group, GROUP_ORDER[b.top] || [])
  if (groupA !== groupB) return groupA - groupB
  if (a.group !== b.group) return a.group.localeCompare(b.group, 'ru')

  const subA = buyOrderIndex(a.sub, buySubOrder(a.top, a.group))
  const subB = buyOrderIndex(b.sub, buySubOrder(b.top, b.group))
  if (subA !== subB) return subA - subB
  if ((a.sub || '') !== (b.sub || '')) {
    return (a.sub || '').localeCompare(b.sub || '', 'ru')
  }
  return a.key.localeCompare(b.key, 'ru')
}

function groupLeaves(leaves: Map<number | string, CraftNode>): BuyGroup[] {
  const groups = new Map<string, BuyGroup>()
  for (const leaf of leaves.values()) {
    const top = leaf.top || ''
    const group = leaf.group || ''
    const sub = leaf.sub || null
    const key = [top || 'other', group, sub || ''].filter(Boolean).join('/')
    const existing = groups.get(key)
    if (existing) {
      existing.rows.push(leaf)
      continue
    }
    groups.set(key, {
      key,
      name: buyGroupLabel(top, group, sub),
      top,
      group,
      sub,
      rows: [leaf],
    })
  }
  return [...groups.values()]
    .sort(compareBuyGroups)
    .map((group) => ({
      ...group,
      rows: group.rows.sort(
        (a, b) => b.amount - a.amount || a.name.localeCompare(b.name),
      ),
    }))
}

interface PlanDemand {
  template: CraftNode
  amount: number
}

function addDemand(
  bucket: Map<number | string, PlanDemand>,
  node: CraftNode,
  amount: number,
): void {
  const key = nodeKey(node)
  const previous = bucket.get(key)
  if (!previous) {
    bucket.set(key, { template: node, amount })
    return
  }
  previous.amount += amount
  if (!previous.template.children.length && node.children.length) {
    previous.template = node
  }
}

/**
 * Собирает крафты плана по слоям сверху вниз. Одинаковые заготовки на слое
 * складываются в одну позицию до расчёта попыток: тогда общая партия сама
 * округляется по выходу рецепта, а не складывает округления каждого предмета.
 */
export function buildRoute(
  entries: CraftEntry[],
  getTree: (id: number) => CraftTree | null,
  getItem?: (id: number) => MarketItem | null,
): CraftRoute {
  let crafts = 0
  let adena = 0
  let maxDepth = 0
  const leaves = new Map<number | string, CraftNode>()
  const recipeIds = new Set<number>()
  const recipeNeeds = new Map<number | string, CraftNode>()
  const unseals: RouteUnseal[] = []
  const tiers = new Map<number, Map<number | string, RouteNode>>()
  let demand = new Map<number | string, PlanDemand>()

  for (const entry of entries) {
    const tree = getTree(entry.recipeId)
    if (!tree) continue
    const root = tree.root
    const entryCount = Math.max(1, Math.floor(entry.count) || 1)
    if (root.recipeId != null) {
      crafts += entryCount
      recipeIds.add(root.recipeId)
    }
    if (entry.unseal && getItem) {
      const outputItem = getItem(tree.output.id)
      const cost = outputItem?.unseal
      if (outputItem && cost && isSealedAGradeItem(outputItem)) {
        const units = entryCount * Math.max(1, Number(tree.output.amount) || 1)
        const alternative = cost.alternative ?? null
        const variant: UnsealOption =
          entry.unsealKind === 'alchemy' && alternative ? 'alchemy' : 'crystals'
        unseals.push({
          recipeId: entry.recipeId,
          outputId: tree.output.id,
          name: tree.output.name,
          icon: tree.output.icon,
          grade: tree.output.grade,
          group: tree.output.group,
          units,
          variant,
          cost,
          a: variant === 'crystals' ? cost.a * units : 0,
          b: variant === 'crystals' ? cost.b * units : 0,
          catalyst:
            variant === 'alchemy' && alternative ? alternative.catalyst * units : 0,
          adena:
            (variant === 'alchemy' && alternative ? alternative.adena : cost.adena) *
            units,
        })
      }
    }
    for (const child of root.children) {
      const childAmount = child.perCraft * entryCount
      maxDepth = Math.max(maxDepth, child.depth)
      if (/^adena$/i.test(child.name)) {
        adena += childAmount
        continue
      }
      addDemand(demand, child, childAmount)
    }
  }

  let depth = 1
  while (demand.size) {
    const next = new Map<number | string, PlanDemand>()
    const bucket = new Map<number | string, RouteNode>()
    for (const [key, row] of demand) {
      const node = row.template
      const amount = row.amount
      maxDepth = Math.max(maxDepth, node.depth)
      if (node.recipeId == null) {
        if (node.kind === 'recipe') addLeaf(recipeNeeds, node, amount)
        else addLeaf(leaves, node, amount)
        continue
      }
      const yieldAmount = Math.max(1, Number(node.yield) || 1)
      const nodeCrafts = Math.max(1, Math.ceil(amount / yieldAmount))
      crafts += nodeCrafts
      recipeIds.add(node.recipeId)
      if (!node.children.length && node.kind !== 'recipe') {
        addLeaf(leaves, node, amount)
      }
      const ingredients = new Map<number | string, CraftNode>()
      const children: CraftNode[] = []
      for (const child of node.children) {
        const childAmount = child.perCraft * nodeCrafts
        const scaledChild: CraftNode = {
          ...child,
          amount: childAmount,
          crafts: 1,
          children: [],
        }
        children.push(scaledChild)
        const childKey = nodeKey(child)
        const previous = ingredients.get(childKey)
        if (previous) previous.amount += childAmount
        else ingredients.set(childKey, { ...scaledChild })
        maxDepth = Math.max(maxDepth, child.depth)
        if (/^adena$/i.test(child.name)) {
          adena += childAmount
          continue
        }
        addDemand(next, child, childAmount)
      }
      bucket.set(key, {
        ...node,
        amount,
        crafts: nodeCrafts,
        children,
        ingredients,
      })
    }
    if (bucket.size) tiers.set(depth, bucket)
    demand = next
    depth += 1
    if (depth > MAX_DEPTH + 2) break
  }

  const depths = [...tiers.keys()].sort((a, b) => b - a)
  const unsealTotals = unseals.reduce(
    (sum, row) => ({
      a: sum.a + row.a,
      b: sum.b + row.b,
      catalyst: sum.catalyst + row.catalyst,
      adena: sum.adena + row.adena,
    }),
    { a: 0, b: 0, catalyst: 0, adena: 0 },
  )
  const steps =
    [...tiers.values()].reduce((sum, bucket) => sum + bucket.size, 0) +
    entries.length +
    unseals.length
  return {
    stats: { crafts, maxDepth, leaves, adena, recipeIds, recipeNeeds },
    tiers,
    depths,
    entries,
    steps,
    unseals,
    unsealTotals,
  }
}

function countRouteDone(route: CraftRoute, done: Set<string>): number {
  let count = 0
  for (const [depth, bucket] of route.tiers) {
    for (const node of bucket.values()) {
      if (done.has(`all:${depth}:${nodeKey(node)}`)) count += 1
    }
  }
  for (const entry of route.entries) {
    if (done.has(`final:all:${entry.recipeId}`)) count += 1
  }
  for (const unseal of route.unseals) {
    if (done.has(`unseal:all:${unseal.recipeId}`)) count += 1
  }
  return count
}

/* ---------------------------------------------------------------- хранение */

interface InitialCraft {
  plan: CraftEntry[]
  activeId: number | 'all'
  grade: GradeFilter
  category: CategoryFilter
  done: string[]
  buyDone: string[]
}

function readCraftState(model: CraftModel): InitialCraft {
  const fallbackPlan = DEFAULT_PLAN.filter((id) =>
    model.recipeById.has(id),
  ).map((recipeId) => ({ recipeId, count: 1 }))
  const fallback: InitialCraft = {
    plan: fallbackPlan,
    activeId: fallbackPlan[0]?.recipeId ?? 'all',
    grade: 'all',
    category: 'all',
    done: [],
    buyDone: [],
  }

  try {
    const raw = window.localStorage.getItem(CRAFT_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as StoredCraft
    if (!parsed || typeof parsed !== 'object') return fallback
    if (!Array.isArray(parsed.plan)) return fallback

    const plan: CraftEntry[] = []
    for (const row of parsed.plan) {
      if (!row || typeof row !== 'object') continue
      const recipeId = Number((row as { recipeId?: unknown }).recipeId)
      if (!Number.isFinite(recipeId) || !model.recipeById.has(recipeId)) {
        continue
      }
      if (plan.some((entry) => entry.recipeId === recipeId)) continue
      const rawCount = Number((row as { count?: unknown }).count)
      const unseal = (row as { unseal?: unknown }).unseal === true
      const rawUnsealKind = (row as { unsealKind?: unknown }).unsealKind
      const unsealKind: UnsealOption | undefined =
        unseal && (rawUnsealKind === 'alchemy' || rawUnsealKind === 'crystals')
          ? rawUnsealKind
          : undefined
      plan.push({
        recipeId,
        count: Number.isFinite(rawCount) ? clampCraftCount(rawCount) : 1,
        ...(unseal ? { unseal: true } : {}),
        ...(unsealKind ? { unsealKind } : {}),
      })
    }
    // Старый план мог состоять только из скрытых 100%-рецептов: заменяем
    // его парой по умолчанию, но сохранённый пустой план уважаем.
    if (!plan.length && parsed.plan.length) plan.push(...fallbackPlan)

    let activeId: number | 'all'
    if (parsed.activeId === 'all') {
      activeId = 'all'
    } else {
      const active = Number(parsed.activeId)
      activeId = plan.some((entry) => entry.recipeId === active)
        ? active
        : plan[0]?.recipeId ?? 'all'
    }

    const grade =
      typeof parsed.grade === 'string' &&
      (GRADES as readonly string[]).includes(parsed.grade)
        ? (parsed.grade as GradeFilter)
        : 'all'
    const category =
      typeof parsed.category === 'string' &&
      CATEGORIES.some((item) => item.id === parsed.category)
        ? (parsed.category as CategoryFilter)
        : 'all'
    const done = Array.isArray(parsed.done)
      ? parsed.done.filter((item): item is string => typeof item === 'string')
      : []
    const buyDone = Array.isArray(parsed.buyDone)
      ? parsed.buyDone.filter(
          (item): item is string => typeof item === 'string',
        )
      : []

    return { plan, activeId, grade, category, done, buyDone }
  } catch {
    return fallback
  }
}

function copyText(text: string, ok: string, notify: Notify): void {
  if (!navigator.clipboard?.writeText) {
    notify('Буфер обмена недоступен', 'ошибка')
    return
  }
  navigator.clipboard
    .writeText(text)
    .then(() => notify(ok))
    .catch(() => notify('Не удалось скопировать', 'ошибка'))
}

/* ------------------------------------------------------------------- иконки */

function IconSearch() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      aria-hidden="true"
    >
      <circle cx="7" cy="7" r="4.2" />
      <path d="m10.2 10.2 3 3" strokeLinecap="round" />
    </svg>
  )
}

function IconPlus() {
  return (
    <svg
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M6 2v8M2 6h8" />
    </svg>
  )
}

function IconClose() {
  return (
    <svg
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="m3 3 6 6M9 3 3 9" />
    </svg>
  )
}

function IconCheck() {
  return (
    <svg
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m2.5 6.2 2.2 2.2 4.8-5" />
    </svg>
  )
}

function IconChevron() {
  return (
    <svg
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m4 2.5 3.5 3.5L4 9.5" />
    </svg>
  )
}

function IconBag() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 8h14l1 12H4L5 8Z" />
      <path d="M9 9V6a3 3 0 0 1 6 0v3" />
    </svg>
  )
}

function IconAnvil() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 8h11a3 3 0 0 0 3 3h2v2h-4l-2 3v4h-2v-4H8v4H6v-4l-2-3V8Z" />
      <path d="M4 8V6h7v2" />
    </svg>
  )
}

function IconCopy() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      aria-hidden="true"
    >
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 5.5v-2a1.5 1.5 0 0 0-1.5-1.5H4a1.5 1.5 0 0 0-1.5 1.5V9A1.5 1.5 0 0 0 4 10.5h1.5" />
    </svg>
  )
}

function IconLayers() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m8 2 6 3-6 3-6-3 6-3Z" />
      <path d="m2 8 6 3 6-3M2 11l6 3 6-3" />
    </svg>
  )
}

function IconExpand() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 2H2v4M10 14h4v-4M14 6V2h-4M2 10v4h4" />
    </svg>
  )
}

function IconCollapse() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 6h4V2M14 10h-4v4M10 2v4h4M6 14v-4H2" />
    </svg>
  )
}

function IconUnseal() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8 1.8 12.4 5 8 14.2 3.6 5 8 1.8Z" />
      <path d="M3.6 5h8.8M8 1.8 6.2 5 8 14.2 9.8 5 8 1.8Z" />
    </svg>
  )
}

function IconStar() {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="m8 1.8 1.8 4 4.4.4-3.3 3 .9 4.3L8 11.4l-3.8 2.1.9-4.3-3.3-3 4.4-.4L8 1.8Z" />
    </svg>
  )
}

function CraftIcon({
  icon,
  name,
  size,
  className,
}: {
  icon?: string | null
  name: string
  size?: 'sm' | 'xs' | 'lg' | 'xl'
  className?: string
}) {
  const [failedIcon, setFailedIcon] = useState<string | null>(null)
  const classes = [
    'cv-ico',
    size ? `is-${size}` : '',
    className || '',
  ]
    .filter(Boolean)
    .join(' ')
  if (!icon || failedIcon === icon) {
    return (
      <span className={`${classes} cv-ico-fallback`} aria-hidden="true">
        {name.trim().charAt(0).toUpperCase() || '?'}
      </span>
    )
  }
  return (
    <img
      className={classes}
      src={assetUrl(icon)}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailedIcon(icon)}
    />
  )
}

function GradeBadge({ grade }: { grade: string | null | undefined }) {
  return (
    <span className={`cv-grade ${gradeModifier(grade)}`}>
      {grade || 'NG'}
    </span>
  )
}

/* -------------------------------------------------------------------- шапка */

function CraftPlanPill({
  plan,
  getTree,
  onClear,
}: {
  plan: CraftEntry[]
  getTree: (id: number) => CraftTree | null
  onClear: () => void
}) {
  if (!plan.length) {
    return (
      <div className="cv-plan-pill" title="План крафта пуст">
        <span>План пуст</span>
        <button
          className="cv-plan-clear"
          type="button"
          disabled
          title="План уже пуст"
        >
          Очистить
        </button>
      </div>
    )
  }
  return (
    <div className="cv-plan-pill" title="Предметы в плане крафта">
      <span className="cv-plan-icos">
        {plan.slice(0, 3).map((entry) => {
          const tree = getTree(entry.recipeId)
          if (!tree) return null
          return (
            <CraftIcon
              key={entry.recipeId}
              icon={tree.output.icon}
              name={tree.output.name}
            />
          )
        })}
      </span>
      <span>В плане</span>
      <b>{plan.length}</b>
      <button
        className="cv-plan-clear"
        type="button"
        onClick={onClear}
        title="Обнулить план крафта"
      >
        Очистить
      </button>
    </div>
  )
}

/* ------------------------------------------------------------------ каталог */

function CraftCatalogPanel({
  catalog,
  catalogCount,
  query,
  grade,
  category,
  activeId,
  planIds,
  searchRef,
  onQuery,
  onGrade,
  onCategory,
  onPick,
}: {
  catalog: CatalogRecipe[]
  catalogCount: number
  query: string
  grade: GradeFilter
  category: CategoryFilter
  activeId: number | 'all'
  planIds: Set<number>
  searchRef: RefObject<HTMLInputElement>
  onQuery: (value: string) => void
  onGrade: (value: GradeFilter) => void
  onCategory: (value: CategoryFilter) => void
  onPick: (recipeId: number) => void
}) {
  return (
    <aside className="cv-panel cv-catalog">
      <div className="cv-panel-head">
        <h2>Рецепты</h2>
        <span className="cv-count">{formatPrice(catalogCount)}</span>
        <span className="cv-spacer" />
        <span className="cv-chip is-dim" title="Показаны лучшие варианты рецептов">
          все варианты
        </span>
      </div>
      <div className="cv-catalog-tools">
        <div className="cv-search">
          <IconSearch />
          <input
            ref={searchRef}
            type="search"
            placeholder="Найти рецепт…"
            autoComplete="off"
            value={query}
            aria-label="Поиск рецепта"
            onChange={(event) => onQuery(event.target.value)}
          />
        </div>
        <div className="cv-grades" role="group" aria-label="Грейд рецепта">
          {GRADES.map((value) => (
            <button
              key={value}
              className={`cv-grade-btn${grade === value ? ' is-on' : ''}`}
              type="button"
              aria-pressed={grade === value}
              onClick={() => onGrade(value)}
            >
              {value === 'all' ? 'Все' : value}
            </button>
          ))}
        </div>
        <div className="cv-cats" role="group" aria-label="Категория предмета">
          {CATEGORIES.map((item) => (
            <button
              key={item.id}
              className={`cv-cat-btn${category === item.id ? ' is-on' : ''}`}
              type="button"
              aria-pressed={category === item.id}
              onClick={() => onCategory(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="cv-catalog-count">
          <span>
            <b>{formatPrice(catalog.length)}</b>{' '}
            {plural(catalog.length, 'рецепт', 'рецепта', 'рецептов')}
          </span>
          <span>из {formatPrice(catalogCount)}</span>
        </div>
      </div>
      <div className="cv-list">
        {catalog.map((recipe) => (
          <button
            key={recipe.id}
            className={`cv-row${recipe.id === activeId ? ' is-on' : ''}`}
            type="button"
            onClick={() => onPick(recipe.id)}
          >
            <CraftIcon icon={recipe.output.icon} name={recipe.output.name} />
            <span className="cv-row-main">
              <span className="cv-row-name">
                {recipe.output.name} <GradeBadge grade={recipe.grade} />
              </span>
              <span className="cv-row-sub">
                <b>{recipe.successRate}%</b>
                {recipe.rareChance != null && (
                  <>
                    <i className="cv-dot" />
                    <span className="cv-rare-sub">редкий {recipe.rareChance}%</span>
                  </>
                )}
                <i className="cv-dot" />
                {recipe.ingredientCount} ингр.
                <i className="cv-dot" />
                ур. {recipe.level ?? '—'}
                {recipe.variants > 1 && (
                  <>
                    <i className="cv-dot" />
                    {recipe.variants} вар.
                  </>
                )}
                {planIds.has(recipe.id) && (
                  <>
                    <i className="cv-dot" />
                    в плане
                  </>
                )}
              </span>
            </span>
            <span className="cv-row-chevron">
              <IconChevron />
            </span>
          </button>
        ))}
        {catalog.length === 0 && (
          <div className="cv-empty">
            <IconSearch />
            <span>
              Ничего не найдено.
              <br />
              Попробуйте другое название или грейд.
            </span>
          </div>
        )}
      </div>
    </aside>
  )
}

/* --------------------------------------------------------------------- вкладки */

function CraftTabs({
  plan,
  activeId,
  getTree,
  onSelect,
  onClose,
  onAdd,
}: {
  plan: CraftEntry[]
  activeId: number | 'all'
  getTree: (id: number) => CraftTree | null
  onSelect: (id: number | 'all') => void
  onClose: (id: number) => void
  onAdd: () => void
}) {
  const totalCrafts = plan.reduce((sum, entry) => sum + entry.count, 0)
  return (
    <div className="cv-tabs" role="tablist" aria-label="Предметы плана">
      <button
        className={`cv-tab${activeId === 'all' ? ' is-on' : ''}`}
        type="button"
        role="tab"
        aria-selected={activeId === 'all'}
        title={`Крафтов по всем предметам плана: ${formatPrice(totalCrafts)}`}
        onClick={() => onSelect('all')}
      >
        <span className="cv-tab-all">
          <IconLayers />
        </span>
        <span>Все</span>
        <b className="cv-tab-n">{formatPrice(totalCrafts)}</b>
      </button>
      {plan.map((entry) => {
        const tree = getTree(entry.recipeId)
        if (!tree) return null
        return (
          <div
            key={entry.recipeId}
            className={`cv-tab${entry.recipeId === activeId ? ' is-on' : ''}`}
          >
            <button
              className="cv-tab-main"
              type="button"
              role="tab"
              aria-selected={entry.recipeId === activeId}
              onClick={() => onSelect(entry.recipeId)}
            >
              <CraftIcon icon={tree.output.icon} name={tree.output.name} />
              <span>{tree.output.name}</span>
              <b className="cv-tab-n" title={`Крафтов: ${entry.count}`}>
                ×{formatPrice(entry.count)}
              </b>
            </button>
            <button
              className="cv-tab-x"
              type="button"
              title="Убрать из плана"
              aria-label={`Убрать «${tree.output.name}» из плана`}
              onClick={() => onClose(entry.recipeId)}
            >
              <IconClose />
            </button>
          </div>
        )
      })}
      <button className="cv-tab-add" type="button" onClick={onAdd}>
        ＋ Добавить предмет
      </button>
    </div>
  )
}

/* ------------------------------------------------------------- дерево крафта */

function CraftTreeNode({
  node,
  open,
  onToggle,
  unitPriceOf,
  itemOfNode,
  onOpenItem,
  hideRoot = false,
}: {
  /** Узел уже развёрнут на нужное количество крафтов (см. scaleTree). */
  node: CraftNode
  open: Set<string>
  onToggle: (key: string) => void
  /** Эффективная цена одной единицы ингредиента по рынку. */
  unitPriceOf: (node: CraftNode) => number | null
  itemOfNode: (node: CraftNode) => MarketItem | null
  onOpenItem: (item: MarketItem) => void
  hideRoot?: boolean
}) {
  if (hideRoot && node.depth === 0) {
    return (
      <>
        {node.children.map((child) => (
          <CraftTreeNode
            key={child.key}
            node={child}
            open={open}
            onToggle={onToggle}
            unitPriceOf={unitPriceOf}
            itemOfNode={itemOfNode}
            onOpenItem={onOpenItem}
          />
        ))}
      </>
    )
  }

  const hasKids = node.children.length > 0
  const isOpen = hasKids && open.has(node.key)
  const sub = node.recipeId
    ? `${node.successRate ?? 100}% · ур. ${node.level ?? '—'} · выход ${formatPrice(
        node.yield,
      )} · ${node.children.length} ${plural(
        node.children.length,
        'ингредиент',
        'ингредиента',
        'ингредиентов',
      )}`
    : node.kind === 'recipe'
      ? 'рецепт · расходуется при крафте'
      : 'базовый ресурс · закупка'
  const qty = Math.max(1, Math.round(node.amount || 1))
  const crafts = Math.max(1, node.crafts || 1)
  const unitPrice = unitPriceOf(node)
  const cost = unitPrice != null ? unitPrice * qty : null
  const item = itemOfNode(node)

  return (
    <div className="cv-node">
      <div className={`cv-tree-row${isOpen ? ' is-open' : ''}`}>
        {hasKids ? (
          <button
            className="cv-toggle"
            type="button"
            aria-label={isOpen ? 'Свернуть ветку' : 'Развернуть ветку'}
            aria-expanded={isOpen}
            onClick={() => onToggle(node.key)}
          >
            <IconChevron />
          </button>
        ) : (
          <span className="cv-toggle is-blank" />
        )}
        <button
          className={`cv-tree-open${item ? '' : ' is-static'}`}
          type="button"
          disabled={!item}
          title={item ? `Открыть карточку: ${node.name}` : undefined}
          onClick={() => {
            if (item) onOpenItem(item)
          }}
        >
          <CraftIcon icon={node.icon} name={node.name} />
          <span className="cv-tree-main">
            <span className="cv-tree-name">
              {node.name} <GradeBadge grade={node.grade} />
              {node.depth === 0 && (
                <span className="cv-chip is-gold cv-root-chip">результат</span>
              )}
            </span>
            <span className="cv-tree-sub">{sub}</span>
          </span>
          <span className="cv-tree-right">
            <span className="cv-tree-crafts">
              {node.recipeId
                ? `крафт ×${formatPrice(crafts)}`
                : 'закупить'}
            </span>
            <span className="cv-tree-qty">×{formatPrice(qty)}</span>
            <span
              className={`cv-tree-cost${cost == null ? ' is-none' : ''}`}
              title={
                unitPrice != null
                  ? `${formatPrice(unitPrice)} ₳ за шт. × ${formatPrice(qty)}`
                  : 'Цена не указана в разделе «Цены»'
              }
            >
              {cost != null ? `${formatPrice(cost)} ₳` : 'нет цены'}
            </span>
          </span>
        </button>
      </div>
      {hasKids && isOpen && (
        <div className="cv-tree-children">
          {node.children.map((child) => (
            <CraftTreeNode
              key={child.key}
              node={child}
              open={open}
              onToggle={onToggle}
              unitPriceOf={unitPriceOf}
              itemOfNode={itemOfNode}
              onOpenItem={onOpenItem}
            />
          ))}
        </div>
      )}
    </div>
  )
}

/* --------------------------------------------------------------- предмет */

function CraftQtyInput({
  recipeId,
  count,
  onCount,
}: {
  recipeId: number
  count: number
  onCount: (count: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const cancelRef = useRef(false)
  const startRef = useRef(count)

  useEffect(() => {
    cancelRef.current = false
    setDraft(null)
  }, [recipeId])

  const commit = (raw: string | null) => {
    const digits = String(raw ?? '').replace(/\D/g, '')
    const next = digits ? clampCraftCount(Number(digits)) : count
    setDraft(null)
    if (next !== count) onCount(next)
  }

  return (
    <input
      className="cv-qty-val"
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      maxLength={5}
      value={draft ?? String(count)}
      aria-label="Количество крафтов"
      title={`Количество крафтов (от ${MIN_COUNT} до ${MAX_COUNT})`}
      onFocus={(event) => {
        cancelRef.current = false
        startRef.current = count
        setDraft(String(count))
        event.currentTarget.select()
      }}
      onChange={(event) => {
        const raw = event.target.value.replace(/\D/g, '').slice(0, 5)
        setDraft(raw)
        if (raw) {
          const next = clampCraftCount(Number(raw))
          if (next !== count) onCount(next)
        }
      }}
      onBlur={() => {
        if (cancelRef.current) {
          cancelRef.current = false
          setDraft(null)
          return
        }
        commit(draft)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          event.currentTarget.blur()
          return
        }
        if (event.key === 'Escape') {
          cancelRef.current = true
          setDraft(null)
          if (startRef.current !== count) onCount(startRef.current)
          event.currentTarget.blur()
          return
        }
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault()
          const parsed = draft !== null && draft !== '' ? Number(draft) : count
          const base = Number.isFinite(parsed) ? parsed : count
          const next = clampCraftCount(
            base + (event.key === 'ArrowUp' ? 1 : -1),
          )
          cancelRef.current = false
          setDraft(null)
          if (next !== count) onCount(next)
        }
      }}
    />
  )
}

function CraftItemDetail({
  tree,
  stats,
  positions,
  count,
  marketCost,
  unitPriceOf,
  itemOfNode,
  unsealActive,
  unsealKind,
  unsealPrices,
  onToggleUnseal,
  onPickUnseal,
  onOpenItem,
  open,
  onToggle,
  onCollapse,
  onExpand,
  onCopy,
  onCount,
}: {
  tree: CraftTree
  stats: CraftStats
  positions: number
  count: number
  /** Общая стоимость ингредиентов по рынку (включая адену из рецепта). */
  marketCost: RecipeMarketCost | null
  unitPriceOf: (node: CraftNode) => number | null
  itemOfNode: (node: CraftNode) => MarketItem | null
  unsealActive: boolean
  unsealKind: UnsealOption
  unsealPrices: UnsealPriceSet
  onToggleUnseal: () => void
  onPickUnseal: (kind: UnsealOption) => void
  onOpenItem: (item: MarketItem) => void
  open: Set<string>
  onToggle: (key: string) => void
  onCollapse: () => void
  onExpand: () => void
  onCopy: () => void
  onCount: (count: number) => void
}) {
  const scaledRoot = scaleTree(tree.root, count)
  const outputItem = itemOfNode(tree.root)
  const unsealCost =
    isSealedAGradeItem(outputItem) && outputItem?.unseal
      ? outputItem.unseal
      : null
  const outputUnits =
    Math.max(1, Math.floor(count) || 1) *
    Math.max(1, Number(tree.output.amount) || 1)
  const unsealAlt = unsealCost?.alternative ?? null
  const unsealVariant: UnsealOption =
    unsealAlt && unsealKind === 'alchemy' ? 'alchemy' : 'crystals'
  const unsealTotals = unsealCost
    ? unsealVariantTotals(unsealCost, outputUnits, unsealPrices)
    : { crystals: null, alchemy: null, best: null }
  const unsealSummary = unsealCost
    ? unsealVariant === 'alchemy' && unsealAlt
      ? `${UNSEAL_CATALYST_NAME} ×${formatPrice(unsealAlt.catalyst * outputUnits)}, адена ${formatPrice(unsealAlt.adena * outputUnits)}`
      : `Crystal (A-Grade) ×${formatPrice(unsealCost.a * outputUnits)}, Crystal (B-Grade) ×${formatPrice(unsealCost.b * outputUnits)}, адена ${formatPrice(unsealCost.adena * outputUnits)}`
    : ''
  return (
    <>
      <div className="cv-hero">
        <CraftIcon
          icon={tree.output.icon}
          name={tree.output.name}
          size="xl"
          className="is-gold"
        />
        <div className="cv-hero-main">
          <h1>{tree.output.name}</h1>
          <div className="cv-hero-meta">
            <GradeBadge grade={tree.output.grade} />
            <span className="cv-chip">{tree.output.group || 'Крафт'}</span>
            <span className="cv-chip is-craft">
              {tree.recipe.successRate}% шанс
            </span>
            {tree.recipe.rareChance != null && (
              <span
                className="cv-chip is-rare"
                title="Шанс скрафтить редкую вещь при успешном крафте"
              >
                {tree.recipe.rareChance}% редкий
              </span>
            )}
            <span className="cv-chip">
              ур. {tree.recipe.level ?? '—'} · MP {tree.recipe.mp ?? '—'}
            </span>
            <span className="cv-chip is-dim">
              выход ×{formatPrice(tree.output.amount)}
            </span>
          </div>
          <div className="cv-hero-recipe">
            Рецепт: <b>{tree.recipe.name}</b> ·{' '}
            {tree.recipe.ingredientCount}{' '}
            {plural(
              tree.recipe.ingredientCount,
              'ингредиент',
              'ингредиента',
              'ингредиентов',
            )}
            {tree.recipe.rareChance != null && (
              <>
                {' '}
                · шанс редкой вещи <b>{tree.recipe.rareChance}%</b>
                {tree.recipe.rareResultName ? (
                  <> ({tree.recipe.rareResultName})</>
                ) : null}
              </>
            )}
          </div>
        </div>
        <div className="cv-hero-actions">
          <button className="cv-ghost" type="button" onClick={onCopy}>
            <IconCopy /> Состав
          </button>
          <div className="cv-qty-col">
            <div className="cv-qty" role="group" aria-label="Количество крафтов">
              <button
                className="cv-qty-btn"
                type="button"
                onClick={() => onCount(clampCraftCount(count - 1))}
                disabled={count <= MIN_COUNT}
                aria-label="Меньше крафтов"
                title={count <= MIN_COUNT ? 'Минимум 1 крафт' : 'Уменьшить количество'}
              >
                −
              </button>
              <span className="cv-qty-mark" aria-hidden="true">
                ×
              </span>
              <CraftQtyInput
                recipeId={tree.recipe.id}
                count={count}
                onCount={onCount}
              />
              <button
                className="cv-qty-btn"
                type="button"
                onClick={() => onCount(clampCraftCount(count + 1))}
                disabled={count >= MAX_COUNT}
                aria-label="Больше крафтов"
                title={
                  count >= MAX_COUNT
                    ? 'Максимум 9999 крафтов'
                    : 'Увеличить количество'
                }
              >
                +
              </button>
            </div>
            {unsealCost && (
              <button
                className={`cv-unseal-toggle${unsealActive ? ' is-on' : ''}`}
                type="button"
                aria-pressed={unsealActive}
                onClick={onToggleUnseal}
                title={
                  unsealActive
                    ? `Распечатка указана: ${unsealSummary}. Нажмите, чтобы убрать из закупки`
                    : `Добавить распечатку в закупку и слой «Распечатать»: ${unsealSummary}`
                }
              >
                <span className="cv-unseal-check" aria-hidden="true">
                  <IconCheck />
                </span>
                Распечатка
              </button>
            )}
            {unsealCost && unsealAlt && (
              <div
                className="cv-unseal-opts"
                role="group"
                aria-label="Вариант распечатки"
              >
                <button
                  type="button"
                  className={`cv-unseal-opt${
                    unsealActive && unsealVariant === 'crystals' ? ' is-active' : ''
                  }${unsealTotals.best === 'crystals' ? ' is-best' : ''}`}
                  aria-pressed={unsealActive && unsealVariant === 'crystals'}
                  title="Распечатать кристаллами A/B"
                  onClick={() => onPickUnseal('crystals')}
                >
                  <span>Кристаллами</span>
                  <b>
                    {unsealTotals.crystals != null
                      ? `${formatPrice(unsealTotals.crystals)} ₳`
                      : 'нет цен'}
                  </b>
                  {unsealTotals.best === 'crystals' && <i>выгоднее</i>}
                </button>
                <button
                  type="button"
                  className={`cv-unseal-opt${
                    unsealActive && unsealVariant === 'alchemy' ? ' is-active' : ''
                  }${unsealTotals.best === 'alchemy' ? ' is-best' : ''}`}
                  aria-pressed={unsealActive && unsealVariant === 'alchemy'}
                  title={`Распечатать алхимией: ${UNSEAL_CATALYST_NAME}`}
                  onClick={() => onPickUnseal('alchemy')}
                >
                  <span>Алхимией</span>
                  <b>
                    {unsealTotals.alchemy != null
                      ? `${formatPrice(unsealTotals.alchemy)} ₳`
                      : 'нет цены'}
                  </b>
                  {unsealTotals.best === 'alchemy' && <i>выгоднее</i>}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="cv-stats">
        <div className="cv-stat">
          <span>Глубина дерева</span>
          <b>
            {stats.maxDepth + 1}
            <small>ур.</small>
          </b>
        </div>
        <div className="cv-stat">
          <span>Крафтов всего</span>
          <b>{formatPrice(stats.crafts)}</b>
        </div>
        <div className="cv-stat">
          <span>Базовых ресурсов</span>
          <b>
            {formatPrice(stats.leaves.size)}
            <small>поз.</small>
          </b>
        </div>
        <div
          className="cv-stat is-gold"
          title={
            marketCost
              ? `Все ингредиенты по рынку и адена из рецепта${
                  count > 1
                    ? ` за ${formatPrice(count)} ${plural(
                        count,
                        'крафт',
                        'крафта',
                        'крафтов',
                      )}`
                    : ' за попытку'
                } · с учётом шанса: ${formatPrice(
                  Math.round(marketCost.expectedCost * count),
                )} ₳`
              : 'Укажите цены ингредиентов в разделе «Цены»'
          }
        >
          <span>Стоимость крафта</span>
          {marketCost ? (
            <b>
              {formatPrice(Math.round(marketCost.attemptCost * count))}
              <small>₳</small>
            </b>
          ) : (
            <b className="is-empty">Укажите цены</b>
          )}
        </div>
      </div>

      <section className="cv-panel cv-tree-panel">
        <div className="cv-panel-head">
          <h2>Дерево крафта</h2>
          <span className="cv-count">
            {positions} {plural(positions, 'позиция', 'позиции', 'позиций')}
          </span>
          <span className="cv-spacer" />
          <div className="cv-tree-tools">
            <button className="cv-ghost" type="button" onClick={onCollapse}>
              <IconCollapse /> Свернуть
            </button>
            <button className="cv-ghost" type="button" onClick={onExpand}>
              <IconExpand /> Развернуть
            </button>
          </div>
        </div>
        <div className="cv-tree">
          <CraftTreeNode
            node={scaledRoot}
            open={open}
            onToggle={onToggle}
            unitPriceOf={unitPriceOf}
            itemOfNode={itemOfNode}
            onOpenItem={onOpenItem}
            hideRoot
          />
        </div>
      </section>
    </>
  )
}

/* ---------------------------------------------------------------- весь план */

function CraftAllPlan({
  route,
  done,
  doneCount,
  getTree,
  itemFor,
  planCost,
  onOpenItem,
  onToggleStep,
  onReset,
  onAdd,
}: {
  route: CraftRoute
  done: Set<string>
  doneCount: number
  getTree: (id: number) => CraftTree | null
  itemFor: (
    id: number | null | undefined,
    name: string,
  ) => MarketItem | null
  /** Общая цена ингредиентов плана по рынку. */
  planCost: RecipeMarketCost | null
  onOpenItem: (item: MarketItem) => void
  onToggleStep: (key: string) => void
  onReset: () => void
  onAdd: () => void
}) {
  if (!route.entries.length) {
    return (
      <div className="cv-empty cv-route-empty">
        <IconAnvil />
        <span>
          В плане пока ничего нет.
          <br />
          Добавьте предмет из каталога слева.
        </span>
        <button className="cv-ghost" type="button" onClick={onAdd}>
          <IconPlus /> Добавить предмет
        </button>
      </div>
    )
  }

  const leaves = [...route.stats.leaves.values()].sort(
    (a, b) => b.amount - a.amount,
  )
  const unsealDone = route.unseals.filter((row) =>
    done.has(`unseal:all:${row.recipeId}`),
  ).length
  const unsealsReady =
    route.unseals.length > 0 && unsealDone === route.unseals.length
  const shownLeaves = leaves.slice(0, 16)
  const recipeNeeds = [...route.stats.recipeNeeds.values()]
  const recipeKinds = recipeNeeds.length
  const recipeCount = recipeNeeds.reduce((sum, node) => sum + node.amount, 0)
  const names = route.entries
    .map((entry) => getTree(entry.recipeId)?.output.name)
    .filter((name): name is string => Boolean(name))
  const percent = route.steps
    ? Math.round((doneCount / route.steps) * 100)
    : 0

  return (
    <div className="cv-route">
      <div className="cv-route-head">
        <span className="cv-stack">
          {route.entries.slice(0, 3).map((entry) => {
            const tree = getTree(entry.recipeId)
            if (!tree) return null
            return (
              <CraftIcon
                key={entry.recipeId}
                icon={tree.output.icon}
                name={tree.output.name}
              />
            )
          })}
        </span>
        <div className="cv-route-main">
          <h1>Сводный маршрут</h1>
          <div className="cv-route-sub">
            <span className="cv-recipe-tag">
              {route.entries.length}{' '}
              {plural(
                route.entries.length,
                'предмет',
                'предмета',
                'предметов',
              )}
            </span>
            <span className="cv-route-recipe">
              {names.slice(0, 2).join(', ')}
              {names.length > 2 ? ` и ещё ${names.length - 2}` : ''}
            </span>
          </div>
        </div>
        <div className="cv-route-stats">
          <div className="cv-route-stat">
            <span>Слоёв</span>
            <b>
              {route.depths.length + 2 + (route.unseals.length ? 1 : 0)}
            </b>
          </div>
          <div className="cv-route-stat">
            <span>Крафтов</span>
            <b>{formatPrice(route.stats.crafts)}</b>
          </div>
          <div
            className="cv-route-stat is-gold"
            title={
              planCost
                ? `Стоимость всех ингредиентов плана по рынку и адены из рецептов · с учётом шанса: ${formatPrice(
                    Math.round(planCost.expectedCost),
                  )} ₳`
                : 'Укажите цены ингредиентов в разделе «Цены»'
            }
          >
            <span>Стоимость крафта</span>
            {planCost ? (
              <b>{formatPrice(Math.round(planCost.attemptCost))}</b>
            ) : (
              <b className="is-empty">Укажите цены</b>
            )}
          </div>
        </div>
      </div>

      <div className="cv-route-tools">
        <span className="cv-plan-tag">
          <IconLayers /> Весь план
        </span>
        <span className="cv-tool-label">
          {route.entries.length}{' '}
          {plural(route.entries.length, 'предмет', 'предмета', 'предметов')} ·{' '}
          {formatPrice(route.stats.crafts)}{' '}
          {plural(route.stats.crafts, 'крафт', 'крафта', 'крафтов')}
        </span>
        <span className="cv-spacer" />
        <span className="cv-progress-label">
          {doneCount} из {route.steps} шагов
        </span>
        <span className="cv-progress">
          <i style={{ width: `${percent}%` }} />
        </span>
        <button className="cv-ghost" type="button" onClick={onReset}>
          Сбросить ✓
        </button>
      </div>

      <div className="cv-scroll">
        <div className="cv-timeline">
          <div className="cv-tier is-raw">
            <div className="cv-tier-marker">
              <IconBag />
            </div>
            <div className="cv-tier-head">
              <h3>Сырьё · закупка</h3>
              <span>
                {leaves.length}{' '}
                {plural(leaves.length, 'ресурс', 'ресурса', 'ресурсов')}
                {recipeKinds > 0 && (
                  <>
                    {' '}
                    · {formatPrice(recipeKinds)}{' '}
                    {plural(recipeKinds, 'рецепт', 'рецепта', 'рецептов')}
                  </>
                )}
              </span>
              <span className="cv-tier-line" />
              <span className="cv-tier-money">
                {formatPrice(route.stats.adena)} адены
              </span>
            </div>
            <div className="cv-leaf-chips">
              {shownLeaves.map((leaf) => (
                <span
                  className="cv-leaf"
                  key={nodeKey(leaf)}
                  title={leaf.name}
                >
                  <CraftIcon icon={leaf.icon} name={leaf.name} size="sm" />
                  <span className="cv-leaf-name">{leaf.name}</span>
                  <span className="cv-leaf-qty">
                    ×{formatPrice(leaf.amount)}
                  </span>
                </span>
              ))}
              {leaves.length > shownLeaves.length && (
                <span className="cv-leaf is-more">
                  +{leaves.length - shownLeaves.length} ещё
                </span>
              )}
              <span className="cv-leaf is-adena">
                <span className="cv-adena-badge">A</span>
                <span className="cv-leaf-name">Адена</span>
                <span className="cv-leaf-qty">
                  ×{formatPrice(route.stats.adena)}
                </span>
              </span>
              {recipeCount > 0 && (
                <span
                  className="cv-leaf is-recipe"
                  title={recipeNeeds
                    .map((node) => `${node.name} ×${formatPrice(node.amount)}`)
                    .join(', ')}
                >
                  <CraftIcon
                    icon="icons-mw/etc_recipe_violet_i00.png"
                    name="Рецепты"
                    size="sm"
                  />
                  <span className="cv-leaf-name">Рецепты</span>
                  <span className="cv-leaf-qty">
                    ×{formatPrice(recipeCount)}
                  </span>
                </span>
              )}
            </div>
          </div>

          {route.depths.map((depth, index) => {
            const bucket = route.tiers.get(depth)
            if (!bucket) return null
            const nodes = [...bucket.values()].sort(
              (a, b) => b.crafts - a.crafts,
            )
            const crafts = nodes.reduce((sum, node) => sum + node.crafts, 0)
            const ready = nodes.filter((node) =>
              done.has(`all:${depth}:${nodeKey(node)}`),
            ).length
            const allDone = ready === nodes.length
            const label =
              index === route.depths.length - 1 ? 'сборка' : 'переработка'
            return (
              <div
                key={depth}
                className={`cv-tier${allDone ? ' is-ready' : ''}`}
              >
                <div className="cv-tier-marker">
                  {allDone ? <IconCheck /> : index + 1}
                </div>
                <div className="cv-tier-head">
                  <h3>
                    Слой {index + 1} · {label}
                  </h3>
                  <span>
                    {nodes.length}{' '}
                    {plural(nodes.length, 'позиция', 'позиции', 'позиций')} ·{' '}
                    {formatPrice(crafts)}{' '}
                    {plural(crafts, 'крафт', 'крафта', 'крафтов')}
                  </span>
                  <span className="cv-tier-line" />
                  <span className="cv-tier-done">
                    {ready}/{nodes.length}
                  </span>
                </div>
                <div className="cv-cards">
                  {nodes.map((node) => {
                    const key = `all:${depth}:${nodeKey(node)}`
                    const isDone = done.has(key)
                    const recipe = node.recipeId
                      ? getTree(node.recipeId)?.recipe
                      : undefined
                    const ingredients = [...node.ingredients.values()]
                      .sort((a, b) => b.amount - a.amount)
                      .slice(0, 4)
                    const rest = node.ingredients.size - ingredients.length
                    const nodeItem = itemFor(node.id, node.name)
                    return (
                      <article
                        key={key}
                        className={`cv-card${isDone ? ' is-done' : ''}${
                          nodeItem ? ' is-clickable' : ''
                        }`}
                        role={nodeItem ? 'button' : undefined}
                        tabIndex={nodeItem ? 0 : undefined}
                        title={
                          nodeItem
                            ? `Открыть карточку: ${node.name}`
                            : undefined
                        }
                        onClick={() => {
                          if (nodeItem) onOpenItem(nodeItem)
                        }}
                        onKeyDown={(e) => {
                          if (!nodeItem || e.target !== e.currentTarget) return
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            onOpenItem(nodeItem)
                          }
                        }}
                      >
                        <div className="cv-card-top">
                          <CraftIcon
                            icon={node.icon}
                            name={node.name}
                            size="sm"
                          />
                          <div className="cv-card-main">
                            <div className="cv-card-name" title={node.name}>
                              {node.name}
                            </div>
                            <div className="cv-card-qty">
                              нужно <b>×{formatPrice(node.amount)}</b>
                            </div>
                          </div>
                          <span className="cv-card-crafts">
                            {formatPrice(node.crafts)} кр.
                          </span>
                          <button
                            className="cv-sc-check"
                            type="button"
                            title={
                              isDone ? 'Снять отметку' : 'Отметить готовым'
                            }
                            aria-pressed={isDone}
                            onClick={(e) => {
                              e.stopPropagation()
                              onToggleStep(key)
                            }}
                          >
                            <IconCheck />
                          </button>
                        </div>
                        <div className="cv-card-recipe">
                          {recipe?.name || 'рецепт'}
                        </div>
                        <div className="cv-card-mats">
                          {ingredients.map((child) => {
                            const childItem = itemFor(child.id, child.name)
                            return (
                              <button
                                key={nodeKey(child)}
                                className="cv-mat"
                                type="button"
                                disabled={!childItem}
                                title={
                                  childItem
                                    ? `Открыть карточку: ${child.name}`
                                    : undefined
                                }
                                onClick={(e) => {
                                  e.stopPropagation()
                                  if (childItem) onOpenItem(childItem)
                                }}
                              >
                                {child.name}{' '}
                                <b>×{formatPrice(child.amount)}</b>
                              </button>
                            )
                          })}
                          {rest > 0 && <span>+{rest}</span>}
                        </div>
                      </article>
                    )
                  })}
                </div>
              </div>
            )
          })}

          <div
            className={`cv-tier is-final${
              route.entries.every((entry) =>
                done.has(`final:all:${entry.recipeId}`),
              ) && route.entries.length
                ? ' is-ready'
                : ''
            }`}
          >
            <div className="cv-tier-marker">
              {route.entries.every((entry) =>
                done.has(`final:all:${entry.recipeId}`),
              ) ? (
                <IconCheck />
              ) : (
                <IconStar />
              )}
            </div>
            <div className="cv-tier-head">
              <h3>Результат</h3>
              <span>
                {route.entries.length}{' '}
                {plural(
                  route.entries.length,
                  'предмет',
                  'предмета',
                  'предметов',
                )}{' '}
                · финальная сборка
              </span>
              <span className="cv-tier-line" />
              <span className="cv-tier-done">
                {doneCount}/{route.steps}
              </span>
            </div>
            <div className="cv-cards is-multi">
              {route.entries.map((entry) => {
                const tree = getTree(entry.recipeId)
                if (!tree) return null
                const stats = treeStats(tree.root, entry.count)
                const outputAmount =
                  Math.max(1, Math.floor(entry.count) || 1) *
                  Math.max(1, Number(tree.output.amount) || 1)
                const key = `final:all:${entry.recipeId}`
                const isDone = done.has(key)
                const finalItem = itemFor(tree.output.id, tree.output.name)
                return (
                  <article
                    key={key}
                    className={`cv-card is-final${isDone ? ' is-done' : ''}${
                      finalItem ? ' is-clickable' : ''
                    }`}
                    role={finalItem ? 'button' : undefined}
                    tabIndex={finalItem ? 0 : undefined}
                    title={
                      finalItem
                        ? `Открыть карточку: ${tree.output.name}`
                        : undefined
                    }
                    onClick={() => {
                      if (finalItem) onOpenItem(finalItem)
                    }}
                    onKeyDown={(e) => {
                      if (!finalItem || e.target !== e.currentTarget) return
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onOpenItem(finalItem)
                      }
                    }}
                  >
                    <div className="cv-final-row">
                      <CraftIcon
                        icon={tree.output.icon}
                        name={tree.output.name}
                        size="lg"
                      />
                      <div className="cv-final-main">
                        <div className="cv-final-name">
                          {tree.output.name} <GradeBadge grade={tree.output.grade} />
                        </div>
                        <div className="cv-final-sub">
                          {tree.recipe.name} · {tree.recipe.successRate}%
                          {tree.recipe.rareChance != null
                            ? ` · редкий ${tree.recipe.rareChance}%`
                            : ''}
                        </div>
                        <div className="cv-final-tags">
                          <span className="cv-chip is-craft">
                            {formatPrice(stats.crafts)}{' '}
                            {plural(
                              stats.crafts,
                              'крафт',
                              'крафта',
                              'крафтов',
                            )}
                          </span>
                          <span className="cv-chip is-dim">
                            {stats.leaves.size} ресурсов
                          </span>
                          <span className="cv-chip is-gold">
                            {formatPrice(stats.adena)} адены
                          </span>
                        </div>
                      </div>
                      <button
                        className="cv-sc-check cv-final-check"
                        type="button"
                        title={isDone ? 'Снять отметку' : 'Готово'}
                        aria-pressed={isDone}
                        onClick={(e) => {
                          e.stopPropagation()
                          onToggleStep(key)
                        }}
                      >
                        <IconCheck />
                      </button>
                      <div
                        className="cv-final-side"
                        title={`${formatPrice(entry.count)} ${plural(
                          entry.count,
                          'крафт',
                          'крафта',
                          'крафтов',
                        )} × выход ${formatPrice(tree.output.amount)}`}
                      >
                        <span>на выходе</span>
                        <b>×{formatPrice(outputAmount)}</b>
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          </div>

          {route.unseals.length > 0 && (
            <div
              className={`cv-tier is-unseal${unsealsReady ? ' is-ready' : ''}`}
            >
              <div className="cv-tier-marker">
                {unsealsReady ? <IconCheck /> : <IconUnseal />}
              </div>
              <div className="cv-tier-head">
                <h3>Распечатать</h3>
                <span>
                  {route.unseals.length}{' '}
                  {plural(
                    route.unseals.length,
                    'предмет',
                    'предмета',
                    'предметов',
                  )}
                  {route.unsealTotals.a > 0 && (
                    <>
                      {' · '}
                      <b>{formatPrice(route.unsealTotals.a)}</b> A-крист.
                    </>
                  )}
                  {route.unsealTotals.b > 0 && (
                    <>
                      {' · '}
                      <b>{formatPrice(route.unsealTotals.b)}</b> B-крист.
                    </>
                  )}
                  {route.unsealTotals.catalyst > 0 && (
                    <>
                      {' · '}
                      <b>{formatPrice(route.unsealTotals.catalyst)}</b>{' '}
                      катализатор
                    </>
                  )}
                  {route.unsealTotals.adena > 0 && (
                    <>
                      {' · '}
                      <b>{formatPrice(route.unsealTotals.adena)}</b> адены
                    </>
                  )}
                </span>
                <span className="cv-tier-line" />
                <span className="cv-tier-done">
                  {unsealDone}/{route.unseals.length}
                </span>
              </div>
              <div className="cv-cards">
                {route.unseals.map((unseal) => {
                  const key = `unseal:all:${unseal.recipeId}`
                  const isDone = done.has(key)
                  const unsealItem = itemFor(unseal.outputId, unseal.name)
                  const crystalA = itemFor(
                    CRYSTAL_A_ID,
                    'Crystal (A-Grade)',
                  )
                  const crystalB = itemFor(
                    CRYSTAL_B_ID,
                    'Crystal (B-Grade)',
                  )
                  const catalyst = itemFor(
                    UNSEAL_CATALYST_ID,
                    UNSEAL_CATALYST_NAME,
                  )
                  const byAlchemy =
                    unseal.variant === 'alchemy' &&
                    Boolean(unseal.cost.alternative)
                  return (
                    <article
                      key={key}
                      className={`cv-card cv-unseal-card${
                        isDone ? ' is-done' : ''
                      }${unsealItem ? ' is-clickable' : ''}`}
                      role={unsealItem ? 'button' : undefined}
                      tabIndex={unsealItem ? 0 : undefined}
                      title={
                        unsealItem
                          ? `Открыть карточку: ${unseal.name}`
                          : undefined
                      }
                      onClick={() => {
                        if (unsealItem) onOpenItem(unsealItem)
                      }}
                      onKeyDown={(e) => {
                        if (!unsealItem || e.target !== e.currentTarget) return
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          onOpenItem(unsealItem)
                        }
                      }}
                    >
                      <div className="cv-card-top">
                        <CraftIcon
                          icon={unseal.icon}
                          name={unseal.name}
                          size="sm"
                        />
                        <div className="cv-card-main">
                          <div className="cv-card-name" title={unseal.name}>
                            {unseal.name}
                          </div>
                          <div className="cv-card-qty">
                            распечатать <b>×{formatPrice(unseal.units)}</b>
                          </div>
                        </div>
                        <span
                          className="cv-card-crafts"
                          title={
                            byAlchemy
                              ? `Распечатка алхимией: ${UNSEAL_CATALYST_NAME}`
                              : 'Распечатка кристаллами A/B'
                          }
                        >
                          {byAlchemy ? 'алхимия' : 'распечатка'}
                        </span>
                        <button
                          className="cv-sc-check"
                          type="button"
                          title={
                            isDone ? 'Снять отметку' : 'Отметить готовым'
                          }
                          aria-pressed={isDone}
                          onClick={(e) => {
                            e.stopPropagation()
                            onToggleStep(key)
                          }}
                        >
                          <IconCheck />
                        </button>
                      </div>
                      <div className="cv-card-mats">
                        {byAlchemy ? (
                          <button
                            className="cv-mat"
                            type="button"
                            disabled={!catalyst}
                            title={
                              catalyst
                                ? `Открыть карточку: ${UNSEAL_CATALYST_NAME}`
                                : UNSEAL_CATALYST_NAME
                            }
                            onClick={(e) => {
                              e.stopPropagation()
                              if (catalyst) onOpenItem(catalyst)
                            }}
                          >
                            {UNSEAL_CATALYST_NAME}{' '}
                            <b>×{formatPrice(unseal.catalyst)}</b>
                          </button>
                        ) : (
                          <>
                            <button
                              className="cv-mat"
                              type="button"
                              disabled={!crystalA}
                              title={
                                crystalA
                                  ? 'Открыть карточку: Crystal (A-Grade)'
                                  : undefined
                              }
                              onClick={(e) => {
                                e.stopPropagation()
                                if (crystalA) onOpenItem(crystalA)
                              }}
                            >
                              Crystal (A-Grade){' '}
                              <b>×{formatPrice(unseal.a)}</b>
                            </button>
                            <button
                              className="cv-mat"
                              type="button"
                              disabled={!crystalB}
                              title={
                                crystalB
                                  ? 'Открыть карточку: Crystal (B-Grade)'
                                  : undefined
                              }
                              onClick={(e) => {
                                e.stopPropagation()
                                if (crystalB) onOpenItem(crystalB)
                              }}
                            >
                              Crystal (B-Grade){' '}
                              <b>×{formatPrice(unseal.b)}</b>
                            </button>
                          </>
                        )}
                        <span>
                          Адена <b>×{formatPrice(unseal.adena)}</b>
                        </span>
                      </div>
                    </article>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ закупка */

function CraftBuyRail({
  stats,
  planCost,
  groups,
  recipes,
  unsealTotals,
  unsealCount,
  crystalA,
  crystalB,
  catalyst,
  positions,
  marked,
  buyDone,
  onToggle,
  onReset,
  onCopy,
}: {
  stats: CraftStats
  /** Общая стоимость всего плана по рынку (включая адену из рецептов). */
  planCost: RecipeMarketCost | null
  groups: BuyGroup[]
  recipes: CraftNode[]
  unsealTotals: UnsealTotals
  unsealCount: number
  crystalA: MarketItem | null
  crystalB: MarketItem | null
  catalyst: MarketItem | null
  positions: number
  marked: number
  buyDone: Set<string>
  onToggle: (key: string) => void
  onReset: () => void
  onCopy: () => void
}) {
  const unsealRows = [
    ...(unsealTotals.a > 0
      ? [
          {
            key: UNSEAL_A_KEY,
            name: 'Crystal (A-Grade)',
            icon: crystalA?.icon ?? null,
            sub: 'для распечатки',
            qty: unsealTotals.a,
            adena: false,
          },
        ]
      : []),
    ...(unsealTotals.b > 0
      ? [
          {
            key: UNSEAL_B_KEY,
            name: 'Crystal (B-Grade)',
            icon: crystalB?.icon ?? null,
            sub: 'для распечатки',
            qty: unsealTotals.b,
            adena: false,
          },
        ]
      : []),
    ...(unsealTotals.catalyst > 0
      ? [
          {
            key: UNSEAL_CATALYST_KEY,
            name: UNSEAL_CATALYST_NAME,
            icon: catalyst?.icon ?? null,
            sub: 'распечатка алхимией',
            qty: unsealTotals.catalyst,
            adena: false,
          },
        ]
      : []),
    ...(unsealTotals.adena > 0
      ? [
          {
            key: UNSEAL_ADENA_KEY,
            name: 'Адена',
            icon: null,
            sub: 'оплата распечатки',
            qty: unsealTotals.adena,
            adena: true,
          },
        ]
      : []),
  ]
  return (
    <aside className="cv-panel cv-buy">
      <div className="cv-panel-head">
        <h2>Список закупки</h2>
        <span className="cv-count">{positions}</span>
        <span className="cv-spacer" />
        <span className="cv-chip is-dim" title="Базовые ресурсы, рецепты и адена">
          база
        </span>
      </div>

      <div className="cv-buy-summary">
        <div>
          <span>Позиций закупки</span>
          <b>{formatPrice(positions)}</b>
        </div>
        <div>
          <span>Крафтов</span>
          <b>{formatPrice(stats.crafts)}</b>
        </div>
        <div className="is-gold">
          <span>Стоимость крафта</span>
          {planCost ? (
            <b>
              {formatPrice(Math.round(planCost.attemptCost))}
              <small>₳</small>
            </b>
          ) : (
            <b className="is-empty">Укажите цены</b>
          )}
        </div>
        <div>
          <span>Слоёв в плане</span>
          <b>
            {stats.maxDepth + 1}
            <small>ур.</small>
          </b>
        </div>
      </div>

      <div className="cv-buy-tools">
        <span className="cv-chip" title="Отмечайте купленное">
          {marked} отмечено
        </span>
        <span className="cv-spacer" />
        <button className="cv-ghost cv-buy-reset" type="button" onClick={onReset}>
          Сбросить ✓
        </button>
      </div>

      <div className="cv-buy-list">
        {groups.map((group) => {
          const total = group.rows.reduce(
            (sum, leaf) => sum + leaf.amount,
            0,
          )
          return (
            <div key={group.key}>
              <div className="cv-buy-group">
                {group.name}
                <span className="cv-spacer" />
                <b>{formatPrice(total)} шт.</b>
              </div>
              {group.rows.map((leaf) => {
                const key = `${group.key}:${nodeKey(leaf)}`
                const isDone = buyDone.has(key)
                return (
                  <button
                    key={key}
                    className={`cv-buy-row${isDone ? ' is-done' : ''}`}
                    type="button"
                    onClick={() => onToggle(key)}
                  >
                    <span className="cv-check">
                      <IconCheck />
                    </span>
                    <CraftIcon
                      icon={leaf.icon}
                      name={leaf.name}
                      size="sm"
                    />
                    <span className="cv-buy-main">
                      <span className="cv-buy-name">{leaf.name}</span>
                      <span className="cv-buy-sub">базовый ресурс</span>
                    </span>
                    <span className="cv-buy-qty">×{formatPrice(leaf.amount)}</span>
                  </button>
                )
              })}
            </div>
          )
        })}

        {recipes.length > 0 && (
          <div>
            <div className="cv-buy-group">
              Рецепты
              <span className="cv-spacer" />
              <b>
                {formatPrice(
                  recipes.reduce((sum, node) => sum + node.amount, 0),
                )}{' '}
                шт.
              </b>
            </div>
            {recipes.map((recipe) => {
              const key = `recipe:${nodeKey(recipe)}`
              const isDone = buyDone.has(key)
              return (
                <button
                  key={key}
                  className={`cv-buy-row${isDone ? ' is-done' : ''}`}
                  type="button"
                  onClick={() => onToggle(key)}
                >
                  <span className="cv-check">
                    <IconCheck />
                  </span>
                  <CraftIcon
                    icon={recipe.icon}
                    name={recipe.name}
                    size="sm"
                  />
                  <span className="cv-buy-main">
                    <span className="cv-buy-name">{recipe.name}</span>
                    <span className="cv-buy-sub">расходуется при крафте</span>
                  </span>
                  <span className="cv-buy-qty">
                    ×{formatPrice(recipe.amount)}
                  </span>
                </button>
              )
            })}
          </div>
        )}

        {unsealCount > 0 && (
          <div>
            <div className="cv-buy-group">
              Распечатка
              <span className="cv-spacer" />
              <b>
                {unsealCount}{' '}
                {plural(unsealCount, 'предмет', 'предмета', 'предметов')}
              </b>
            </div>
            {unsealRows.map((row) => {
              const isDone = buyDone.has(row.key)
              return (
                <button
                  key={row.key}
                  className={`cv-buy-row${isDone ? ' is-done' : ''}`}
                  type="button"
                  onClick={() => onToggle(row.key)}
                >
                  <span className="cv-check">
                    <IconCheck />
                  </span>
                  {row.adena ? (
                    <span className="cv-adena-ico">A</span>
                  ) : (
                    <CraftIcon
                      icon={row.icon}
                      name={row.name}
                      size="sm"
                    />
                  )}
                  <span className="cv-buy-main">
                    <span className="cv-buy-name">{row.name}</span>
                    <span className="cv-buy-sub">{row.sub}</span>
                  </span>
                  <span className="cv-buy-qty">
                    ×{formatPrice(row.qty)}
                  </span>
                </button>
              )
            })}
          </div>
        )}

        <div>
          <div className="cv-buy-group">
            Оплата крафта
            <span className="cv-spacer" />
            <b>{formatPrice(stats.adena)}</b>
          </div>
          <button
            className={`cv-buy-row${buyDone.has('adena') ? ' is-done' : ''}`}
            type="button"
            onClick={() => onToggle('adena')}
          >
            <span className="cv-check">
              <IconCheck />
            </span>
            <span className="cv-adena-ico">A</span>
            <span className="cv-buy-main">
              <span className="cv-buy-name">Адена</span>
              <span className="cv-buy-sub">сборы крафта</span>
            </span>
            <span className="cv-buy-qty">×{formatPrice(stats.adena)}</span>
          </button>
        </div>
      </div>

      <div className="cv-buy-foot">
        <button className="cv-gold" type="button" onClick={onCopy}>
          <IconCopy /> Скопировать список
        </button>
      </div>
    </aside>
  )
}

/* ------------------------------------------------------------------- экран */

export interface CraftFocus {
  recipeId: number
}

export function MarketCraftView({
  data,
  priceOf,
  notify,
  viewSwitch,
  focus,
  onFocusHandled,
  onOpenItem,
}: {
  data: MarketData
  /** Последняя цена продажи предмета на рынке — для общей цены крафта. */
  priceOf: (id: number) => PriceEntry | null
  notify: Notify
  viewSwitch: ReactNode
  focus?: CraftFocus | null
  onFocusHandled?: () => void
  /** Открыть карточку предмета — ту же, что и в виде «Цены». */
  onOpenItem: (item: MarketItem) => void
}) {
  const model = useMemo(() => buildCraftModel(data), [data])
  const itemsById = useMemo(
    () => new Map(data.items.map((item) => [item.id, item])),
    [data.items],
  )
  const itemsByName = useMemo(() => {
    const map = new Map<string, MarketItem>()
    for (const item of data.items) if (!map.has(item.name)) map.set(item.name, item)
    return map
  }, [data.items])
  const effectiveOf = useMemo(
    () => createEffectivePriceDetails(itemsById, (id) => priceOf(id)?.price ?? null, itemsByName),
    [itemsById, itemsByName, priceOf],
  )
  const itemFor = (
    id: number | null | undefined,
    name: string,
  ): MarketItem | null =>
    (id != null ? itemsById.get(Number(id)) : undefined) ??
    itemsByName.get(name) ??
    null
  const itemOfNode = (node: CraftNode): MarketItem | null =>
    itemFor(node.id, node.name)

  /*
   * Общая цена рецепта по рынку — та же, что в карточке «Цен»: сумма
   * эффективных цен ингредиентов (купить или скрафтить дешевле). Рецепт-предмет
   * входит в ингредиенты A/B экипировки и учитывается как обычный материал.
   */
  const recipeCostOf = (tree: CraftTree | null): RecipeMarketCost | null => {
    if (!tree) return null
    const recipe = tree.recipe
    const unitPriceOfLink = (link: MarketRecipeLink): number | null => {
      if ((link.id != null && Number(link.id) === 57) || /^adena$/i.test(link.name)) return 1
      const target =
        (link.id != null ? itemsById.get(Number(link.id)) : undefined) ??
        itemsByName.get(link.name) ??
        null
      if (!target) return null
      return effectiveOf(target)?.price ?? null
    }
    return recipeMarketCost(
      { ingredients: recipe.ingredients, successRate: recipe.successRate },
      unitPriceOfLink,
    )
  }
  const initial = useMemo(() => readCraftState(model), [model])
  const [plan, setPlan] = useState<CraftEntry[]>(initial.plan)
  const [activeId, setActiveId] = useState<number | 'all'>(initial.activeId)
  const [grade, setGrade] = useState<GradeFilter>(initial.grade)
  const [category, setCategory] = useState<CategoryFilter>(initial.category)
  const [query, setQuery] = useState('')
  const [done, setDone] = useState<Set<string>>(() => new Set(initial.done))
  const [buyDone, setBuyDone] = useState<Set<string>>(
    () => new Set(initial.buyDone),
  )
  const [openMap, setOpenMap] = useState<Record<number, Set<string>>>({})
  const searchRef = useRef<HTMLInputElement>(null)
  const focusRef = useRef<CraftFocus | null>(null)

  // Переход «В крафт» из вида «Возможности»: добавляем рецепт в план
  // мастерской (если его там ещё нет) и сразу открываем его дерево.
  useEffect(() => {
    if (!focus || focusRef.current === focus) return
    focusRef.current = focus
    if (model.recipeById.has(focus.recipeId)) {
      const recipeId = focus.recipeId
      setPlan((previous) =>
        previous.some((entry) => entry.recipeId === recipeId)
          ? previous
          : [...previous, { recipeId, count: 1 }],
      )
      setActiveId(recipeId)
      setGrade('all')
      setCategory('all')
      setQuery('')
    }
    onFocusHandled?.()
  }, [focus, model, onFocusHandled])

  useEffect(() => {
    try {
      window.localStorage.setItem(
        CRAFT_KEY,
        JSON.stringify({
          plan,
          activeId,
          grade,
          category,
          done: [...done],
          buyDone: [...buyDone],
        }),
      )
    } catch {
      // Приватный режим или переполненное хранилище: план просто не
      // переживёт перезагрузку, экран продолжает работать.
    }
  }, [plan, activeId, grade, category, done, buyDone])

  useEffect(() => {
    if (activeId !== 'all' && !plan.some((entry) => entry.recipeId === activeId)) {
      setActiveId(plan[0]?.recipeId ?? 'all')
    }
  }, [activeId, plan])

  const planIds = useMemo(
    () => new Set(plan.map((entry) => entry.recipeId)),
    [plan],
  )

  const catalog = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return model.catalog.filter((recipe) => {
      if (grade !== 'all' && recipe.grade !== grade) return false
      if (category !== 'all' && categoryOfGroup(recipe.output.group) !== category) {
        return false
      }
      if (!needle) return true
      return (
        recipe.output.name.toLowerCase().includes(needle) ||
        recipe.name.toLowerCase().includes(needle) ||
        String(recipe.output.id).includes(needle)
      )
    })
  }, [category, grade, model.catalog, query])

  const activeTree =
    activeId === 'all' ? null : model.getTree(activeId)
  const currentTab: number | 'all' = activeTree ? activeId : 'all'
  const activeEntry = activeTree
    ? plan.find((entry) => entry.recipeId === activeTree.recipe.id)
    : undefined
  const activeCount = activeEntry?.count ?? 1
  const unsealActive = Boolean(activeEntry?.unseal)
  const activeUnsealKind: UnsealOption =
    activeEntry?.unsealKind === 'alchemy' ? 'alchemy' : 'crystals'
  const detail = useMemo(() => {
    if (!activeTree) return null
    return {
      stats: treeStats(activeTree.root, activeCount),
      positions: countNodes(activeTree.root),
    }
  }, [activeTree, activeCount])

  const open = useMemo(() => {
    if (!activeTree) return new Set<string>()
    return openMap[activeTree.recipe.id] ?? defaultOpen(activeTree.root)
  }, [activeTree, openMap])

  const route = useMemo(
    () =>
      buildRoute(
        plan,
        model.getTree,
        (id) => itemsById.get(Number(id)) ?? null,
      ),
    [itemsById, model, plan],
  )
  const crystalA = useMemo(
    () =>
      itemsById.get(CRYSTAL_A_ID) ??
      itemsByName.get('Crystal (A-Grade)') ??
      null,
    [itemsById, itemsByName],
  )
  const crystalB = useMemo(
    () =>
      itemsById.get(CRYSTAL_B_ID) ??
      itemsByName.get('Crystal (B-Grade)') ??
      null,
    [itemsById, itemsByName],
  )
  const catalyst = useMemo(
    () =>
      itemsById.get(UNSEAL_CATALYST_ID) ??
      itemsByName.get(UNSEAL_CATALYST_NAME) ??
      null,
    [itemsById, itemsByName],
  )
  const unsealPrices = useMemo<UnsealPriceSet>(
    () => ({
      a: crystalA ? effectiveOf(crystalA)?.price ?? null : null,
      b: crystalB ? effectiveOf(crystalB)?.price ?? null : null,
      catalyst: catalyst ? effectiveOf(catalyst)?.price ?? null : null,
    }),
    [catalyst, crystalA, crystalB, effectiveOf],
  )
  const activeCost = activeTree ? recipeCostOf(activeTree) : null
  /* Цена одной единицы ингредиента по рынку — для строк дерева крафта. */
  const unitPriceOfNode = (node: CraftNode): number | null => {
    if ((node.id != null && Number(node.id) === 57) || /^adena$/i.test(node.name)) return 1
    const item =
      (node.id != null ? itemsById.get(Number(node.id)) : undefined) ??
      itemsByName.get(node.name) ??
      null
    if (!item) return null
    return effectiveOf(item)?.price ?? null
  }
  const planCost = useMemo(() => {
    if (!plan.length) return null
    let attemptCost = 0
    let expectedCost = 0
    for (const entry of plan) {
      const cost = recipeCostOf(model.getTree(entry.recipeId))
      if (!cost) return null
      attemptCost += cost.attemptCost * entry.count
      expectedCost += cost.expectedCost * entry.count
    }
    return { attemptCost, expectedCost }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, model, effectiveOf, itemsById, itemsByName])
  const doneCount = useMemo(
    () => countRouteDone(route, done),
    [done, route],
  )
  const buyGroups = useMemo(
    () => groupLeaves(route.stats.leaves),
    [route.stats.leaves],
  )
  const buyRecipes = useMemo(
    () =>
      [...route.stats.recipeNeeds.values()].sort(
        (a, b) => b.amount - a.amount || a.name.localeCompare(b.name, 'ru'),
      ),
    [route.stats.recipeNeeds],
  )
  const unsealPositions = route.unseals.length
    ? (route.unsealTotals.a > 0 ? 1 : 0) +
      (route.unsealTotals.b > 0 ? 1 : 0) +
      (route.unsealTotals.catalyst > 0 ? 1 : 0)
    : 0
  const positions =
    route.stats.leaves.size + buyRecipes.length + unsealPositions
  const markedBuy = useMemo(() => {
    let count = 0
    for (const group of buyGroups) {
      for (const leaf of group.rows) {
        if (buyDone.has(`${group.key}:${nodeKey(leaf)}`)) count += 1
      }
    }
    for (const recipe of buyRecipes) {
      if (buyDone.has(`recipe:${nodeKey(recipe)}`)) count += 1
    }
    if (buyDone.has('adena')) count += 1
    if (route.unseals.length) {
      if (route.unsealTotals.a > 0 && buyDone.has(UNSEAL_A_KEY)) count += 1
      if (route.unsealTotals.b > 0 && buyDone.has(UNSEAL_B_KEY)) count += 1
      if (route.unsealTotals.catalyst > 0 && buyDone.has(UNSEAL_CATALYST_KEY)) {
        count += 1
      }
      if (route.unsealTotals.adena > 0 && buyDone.has(UNSEAL_ADENA_KEY)) {
        count += 1
      }
    }
    return count
  }, [buyDone, buyGroups, buyRecipes, route])

  const focusCatalog = () => {
    searchRef.current?.focus()
    searchRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
    })
  }

  const openRecipe = (recipeId: number) => {
    setPlan((previous) =>
      previous.some((entry) => entry.recipeId === recipeId)
        ? previous
        : [...previous, { recipeId, count: 1 }],
    )
    setActiveId(recipeId)
  }

  const closeRecipe = (recipeId: number) => {
    const rest = plan.filter((entry) => entry.recipeId !== recipeId)
    setPlan(rest)
    if (activeId === recipeId) setActiveId(rest[0]?.recipeId ?? 'all')
  }

  const setRecipeCount = (recipeId: number, next: number) => {
    const count = clampCraftCount(next)
    setPlan((previous) =>
      previous.map((entry) =>
        entry.recipeId === recipeId && entry.count !== count
          ? { ...entry, count }
          : entry,
      ),
    )
  }

  const clearPlan = () => {
    setPlan([])
    setActiveId('all')
    setDone(new Set())
    setBuyDone(new Set())
  }

  const toggleUnseal = (recipeId: number) => {
    const entry = plan.find((row) => row.recipeId === recipeId)
    if (!entry) return
    const next = !entry.unseal
    setPlan((previous) =>
      previous.map((row) =>
        row.recipeId === recipeId
          ? next
            ? { ...row, unseal: true }
            : { recipeId: row.recipeId, count: row.count }
          : row,
      ),
    )
    if (!next) {
      setDone((previous) => {
        const key = `unseal:all:${recipeId}`
        if (!previous.has(key)) return previous
        const updated = new Set(previous)
        updated.delete(key)
        return updated
      })
    }
  }

  /* Выбор варианта распечатки сразу включает её в план. */
  const pickUnseal = (recipeId: number, kind: UnsealOption) => {
    setPlan((previous) =>
      previous.map((row) =>
        row.recipeId === recipeId
          ? { ...row, unseal: true, unsealKind: kind }
          : row,
      ),
    )
  }

  const toggleStep = (key: string) => {
    setDone((previous) => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const toggleBuy = (key: string) => {
    setBuyDone((previous) => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const toggleNode = (key: string) => {
    if (!activeTree) return
    const recipeId = activeTree.recipe.id
    setOpenMap((previous) => {
      const current = new Set(
        previous[recipeId] ?? defaultOpen(activeTree.root),
      )
      if (current.has(key)) current.delete(key)
      else current.add(key)
      return { ...previous, [recipeId]: current }
    })
  }

  const collapseTree = () => {
    if (!activeTree) return
    setOpenMap((previous) => ({
      ...previous,
      [activeTree.recipe.id]: new Set([activeTree.root.key]),
    }))
  }

  const expandTree = () => {
    if (!activeTree) return
    setOpenMap((previous) => ({
      ...previous,
      [activeTree.recipe.id]: openAll(activeTree.root),
    }))
  }

  const copyComposition = () => {
    if (!activeTree) return
    const stats = treeStats(activeTree.root, activeCount)
    const outputUnits =
      Math.max(1, Math.floor(activeCount) || 1) *
      Math.max(1, Number(activeTree.output.amount) || 1)
    const lines = [
      `${activeTree.output.name} ×${formatPrice(outputUnits)} (крафтов ×${formatPrice(activeCount)})`,
      `Рецепт: ${activeTree.recipe.name}`,
      '',
      ...[...stats.recipeNeeds.values()]
        .sort((a, b) => b.amount - a.amount)
        .map((node) => `${node.name} ×${formatPrice(node.amount)}`),
      ...[...stats.leaves.values()]
        .sort((a, b) => b.amount - a.amount)
        .map((leaf) => `${leaf.name} ×${formatPrice(leaf.amount)}`),
      `Адена: ${formatPrice(stats.adena)}`,
    ]
    copyText(lines.join('\n'), 'Состав скопирован', notify)
  }

  const copyBuy = () => {
    if (!plan.length) {
      notify('План пуст', 'ошибка')
      return
    }
    const names = plan
      .map((entry) => model.getTree(entry.recipeId)?.output.name)
      .filter((name): name is string => Boolean(name))
      .join(', ')
    const lines = [
      `Список закупки: ${names}`,
      `${positions} позиций · ${formatPrice(route.stats.crafts)} крафтов · ${formatPrice(route.stats.adena)} адены`,
      '',
    ]
    buyGroups.forEach((group) => {
      lines.push(`[${group.name}]`)
      group.rows.forEach((leaf) =>
        lines.push(`${leaf.name} ×${formatPrice(leaf.amount)}`),
      )
      lines.push('')
    })
    if (buyRecipes.length) {
      lines.push('[Рецепты]')
      buyRecipes.forEach((recipe) =>
        lines.push(`${recipe.name} ×${formatPrice(recipe.amount)}`),
      )
      lines.push('')
    }
    lines.push(`[Адена] ${formatPrice(route.stats.adena)}`)
    if (route.unseals.length) {
      lines.push('')
      lines.push(
        `[Распечатка] ${route.unseals
          .map((row) => `${row.name} ×${formatPrice(row.units)}`)
          .join(', ')}`,
      )
      if (route.unsealTotals.a > 0) {
        lines.push(
          `Crystal (A-Grade) ×${formatPrice(route.unsealTotals.a)}`,
        )
      }
      if (route.unsealTotals.b > 0) {
        lines.push(
          `Crystal (B-Grade) ×${formatPrice(route.unsealTotals.b)}`,
        )
      }
      if (route.unsealTotals.catalyst > 0) {
        lines.push(
          `${UNSEAL_CATALYST_NAME} ×${formatPrice(route.unsealTotals.catalyst)}`,
        )
      }
      if (route.unsealTotals.adena > 0) {
        lines.push(`Адена ×${formatPrice(route.unsealTotals.adena)}`)
      }
    }
    copyText(lines.join('\n'), 'Список закупки скопирован', notify)
  }

  return (
    <div className="craft-view">
      <div className="view-head mk-view-head cv-head">
        <div className="view-actions affil">{viewSwitch}</div>
        <span className="cv-head-note">
          <b>Мастерская</b> · рецепты, ресурсы и вложенный крафт
        </span>
        <span className="cv-head-spacer" />
        <CraftPlanPill
          plan={plan}
          getTree={model.getTree}
          onClear={clearPlan}
        />
      </div>

      <div className="cv-layout">
        <CraftCatalogPanel
          catalog={catalog}
          catalogCount={model.catalog.length}
          query={query}
          grade={grade}
          category={category}
          activeId={currentTab}
          planIds={planIds}
          searchRef={searchRef}
          onQuery={setQuery}
          onGrade={setGrade}
          onCategory={setCategory}
          onPick={openRecipe}
        />

        <section className="cv-center">
          <CraftTabs
            plan={plan}
            activeId={currentTab}
            getTree={model.getTree}
            onSelect={setActiveId}
            onClose={closeRecipe}
            onAdd={focusCatalog}
          />
          {activeTree && detail ? (
            <CraftItemDetail
              tree={activeTree}
              stats={detail.stats}
              positions={detail.positions}
              count={activeCount}
              marketCost={activeCost}
              unitPriceOf={unitPriceOfNode}
              itemOfNode={itemOfNode}
              unsealActive={unsealActive}
              unsealKind={activeUnsealKind}
              unsealPrices={unsealPrices}
              onToggleUnseal={() => toggleUnseal(activeTree.recipe.id)}
              onPickUnseal={(kind) => pickUnseal(activeTree.recipe.id, kind)}
              onOpenItem={onOpenItem}
              open={open}
              onToggle={toggleNode}
              onCollapse={collapseTree}
              onExpand={expandTree}
              onCopy={copyComposition}
              onCount={(next) => setRecipeCount(activeTree.recipe.id, next)}
            />
          ) : (
            <CraftAllPlan
              route={route}
              done={done}
              doneCount={doneCount}
              getTree={model.getTree}
              itemFor={itemFor}
              planCost={planCost}
              onOpenItem={onOpenItem}
              onToggleStep={toggleStep}
              onReset={() => setDone(new Set())}
              onAdd={focusCatalog}
            />
          )}
        </section>

        <CraftBuyRail
          stats={route.stats}
          planCost={planCost}
          groups={buyGroups}
          recipes={buyRecipes}
          unsealTotals={route.unsealTotals}
          unsealCount={route.unseals.length}
          crystalA={crystalA}
          crystalB={crystalB}
          catalyst={catalyst}
          positions={positions}
          marked={markedBuy}
          buyDone={buyDone}
          onToggle={toggleBuy}
          onReset={() => setBuyDone(new Set())}
          onCopy={copyBuy}
        />
      </div>
    </div>
  )
}
