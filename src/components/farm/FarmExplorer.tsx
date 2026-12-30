/*
 * «Фарм» — карта фарма (вариант C): полноэкранная карта спавнов с плавающими
 * списком и карточкой. Перенесено из design-mockups/farm-c-explorer.js на
 * React: статика берётся из public/farm.json, а цены и EV считаются из
 * db.market.prices текущей пати (см. lib/farm.ts).
 */
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import {
  CANVAS_TONES,
  LEVEL_TONES,
  METRIC_KEYS,
  SPOT_DAMAGE_MODES,
  buildFarmModel,
  fmt,
  fmtDate,
  levelBand,
  loadFarmData,
  metricOf,
  monsterInZone,
  plural,
  type FarmData,
  type FarmModel,
  type FarmMonsterModel,
  type MetricKey,
  type SpotDamageMode,
} from '@/lib/farm'
import { FarmMap } from '@/lib/farmMap'
import { assetUrl } from '@/lib/market'
import { useDb, useSession } from '@/lib/store'
import {
  SPOT_DEFAULT_KILL,
  SPOT_DEFAULT_WINDOW_SEC,
  SPOT_ESTIMATED_RESP,
  SPOT_GROUP_MAX,
  SPOT_HORIZON_MAX_H,
  SPOT_HORIZON_MIN_H,
  SPOT_OVERHIT_MAX,
  SPOT_WINDOWS,
  defaultSpotState,
  demoRowsForZone,
  type SpotRevMode,
  type SpotRow,
  type SpotState,
} from '@/lib/farmSpot'
import { buildDetailView, type DetailActions, type DetailContext } from './detailView'
import { FarmList } from './FarmList'
import { SpotCalc } from './SpotCalc'
import {
  ITEM_FILTERS,
  ITEM_GRADES,
  ZONE_BANDS,
  clampLevel,
  effectiveMap,
  filterItems,
  filterSpots,
  filterZones,
  monsterSelectionZone,
  resolveSelection,
  selectionKey,
  sortedZones,
  type ExplorerState,
  type ItemFilter,
  type ItemGrade,
  type Mode,
  type Selection,
  type ZoneBand,
} from './logic'
import { buildMapView, type FarmMapActions } from './mapView'
import { PillView } from './parts'

const MODES: { id: Mode; icon: string; label: string; sub: string }[] = [
  { id: 'spots', icon: '⚔', label: 'Споты', sub: 'опыт и выручка' },
  { id: 'items', icon: '◈', label: 'Предметы', sub: 'где добыть' },
  { id: 'zones', icon: '✦', label: 'Локации', sub: 'зоны карты' },
  { id: 'calc', icon: '∑', label: 'Просчитать спот', sub: 'калькулятор часа' },
]

/* ------------------------------------------- сохранение состояния в браузере */

/*
 * Снимок раздела привязан к пати: ключ без пати остался от прежней версии и
 * читается один раз как запасной, а затем стирается, иначе состояние одной
 * пати переезжало бы в следующую.
 *
 * В снимке лежит не только калькулятор, но и состояние каждого вида
 * («Споты», «Предметы», «Локации»): фильтры, выбранная строка, раскрытые
 * группы и скрытые в легенде цвета. Поэтому переход на другую вкладку
 * приложения или в другой вид и обратно не сбрасывает экран.
 */
const FARM_STATE_KEY = 'pp:farm:calc'
const FARM_STATE_KEY_PREFIX = 'pp:farm:calc:'
const FARM_STATE_VERSION = 3
const FARM_MODES: Mode[] = ['spots', 'items', 'zones', 'calc']
type ViewMode = 'spots' | 'items' | 'zones'
const VIEW_MODES: ViewMode[] = ['spots', 'items', 'zones']
const ITEM_GRADE_IDS: ItemGrade[] = ITEM_GRADES.map((grade) => grade.id)
const ZONE_BAND_IDS: ZoneBand[] = ZONE_BANDS.map((band) => band.id)

function farmStateKey(partyId: string): string {
  return partyId ? `${FARM_STATE_KEY_PREFIX}${partyId}` : FARM_STATE_KEY
}

/** Состояние одного вида «Фарма»: фильтры, выбор, легенда и раскрытые группы. */
interface SavedView {
  metric: MetricKey
  query: string
  zone: string
  itemQuery: string
  itemFilter: ItemFilter
  itemGrade: ItemGrade
  zoneQuery: string
  zoneBand: ZoneBand
  glowOff: string[]
  glowMasterOff: boolean
  sel: Selection | null
  expandedZones: string[]
  expandedSpots: string[]
}

interface FarmSnapshot {
  mode: Mode
  spotState: SpotState
  windowSec: number
  damage: SpotDamageMode
  leftOpen: boolean
  rightOpen: boolean
  views: Partial<Record<ViewMode, SavedView>>
}

const clampNum = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/**
 * Проверяет и нормализует строки спота из localStorage под текущую модель.
 *
 * После пересчёта респаунов (минуты и секунды целиком в секунды) старые
 * снимки могли хранить устаревшее число — например, 180 с вместо 200 у
 * Giant Remnant. Для снимков прошлой версии респаун известных монстров
 * берётся заново из данных, ручные правки Kill/Count сохраняются.
 */
function sanitizeSpotRows(
  model: FarmModel,
  raw: unknown,
  zoneId: string,
  refreshResp = false,
): SpotRow[] | null {
  if (!Array.isArray(raw)) return null
  const rows: SpotRow[] = []
  const seen = new Set<number>()
  for (const item of raw) {
    if (rows.length >= 50) break
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const id = Number(rec.id)
    const m = Number.isFinite(id) ? model.monsterById.get(id) : undefined
    if (!m || !monsterInZone(m, zoneId) || seen.has(id)) continue
    seen.add(id)
    const count = clampNum(Math.round(Number(rec.count) || 1), 1, 99)
    const defaultResp = m.respSec ?? SPOT_ESTIMATED_RESP
    const respRaw = Number(rec.resp)
    const resp = refreshResp
      ? defaultResp
      : Number.isFinite(respRaw)
        ? clampNum(Math.round(respRaw), 1, 7200)
        : defaultResp
    const killRaw = Number(rec.kill)
    const kill = Number.isFinite(killRaw)
      ? clampNum(Math.round(killRaw * 10) / 10, 1, 300)
      : SPOT_DEFAULT_KILL
    const est = refreshResp
      ? m.respSec == null
      : m.respSec == null && rec.est === true && Math.abs(resp - defaultResp) < 0.5
    rows.push({ id: m.id, count, resp, kill, est })
  }
  return rows
}

/** Восстанавливает SpotState из снимка, отбрасывая чужие id и неверные значения. */
function sanitizeSpotState(
  model: FarmModel,
  raw: unknown,
  fallback: SpotState,
  refreshResp = false,
): SpotState {
  if (!raw || typeof raw !== 'object') return fallback
  const rec = raw as Record<string, unknown>
  const levels = model.data.counts.levels
  const zoneId =
    typeof rec.zoneId === 'string' && model.zoneById.has(rec.zoneId)
      ? rec.zoneId
      : fallback.zoneId
  const lvlRaw = Number(rec.playerLvl)
  const playerLvl = Number.isFinite(lvlRaw)
    ? clampNum(Math.round(lvlRaw), levels.min, levels.max)
    : fallback.playerLvl
  const horizonRaw = Number(rec.horizonH)
  const horizonH = Number.isFinite(horizonRaw)
    ? clampNum(Math.round(horizonRaw), SPOT_HORIZON_MIN_H, SPOT_HORIZON_MAX_H)
    : fallback.horizonH
  const revMode: SpotRevMode =
    rec.revMode === 'drop' || rec.revMode === 'spoil' || rec.revMode === 'both'
      ? rec.revMode
      : 'both'
  const groupRaw = Number(rec.group)
  const group = Number.isFinite(groupRaw)
    ? clampNum(Math.round(groupRaw), 1, SPOT_GROUP_MAX)
    : 1
  const premium = rec.premium === true
  const overhitRaw = Number(rec.overhitPct)
  const overhitPct = Number.isFinite(overhitRaw)
    ? clampNum(Math.round(overhitRaw), 0, SPOT_OVERHIT_MAX)
    : 0
  const savedRows = sanitizeSpotRows(model, rec.rows, zoneId, refreshResp)
  let rows: SpotRow[]
  if (savedRows === null) rows = demoRowsForZone(model, zoneId)
  else if (!savedRows.length && Array.isArray(rec.rows) && rec.rows.length > 0)
    rows = demoRowsForZone(model, zoneId)
  else rows = savedRows
  return { zoneId, playerLvl, rows, horizonH, revMode, group, premium, overhitPct }
}

/** Проверяет выбор из снимка: id должны существовать в текущей модели. */
function sanitizeSelection(model: FarmModel, mode: ViewMode, raw: unknown): Selection | null {
  if (!raw || typeof raw !== 'object') return null
  const rec = raw as Record<string, unknown>
  const num = (v: unknown): number | null => {
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  if (mode === 'spots') {
    if (rec.type !== 'monster') return null
    const id = num(rec.id)
    const m = id != null ? model.monsterById.get(id) : undefined
    if (!m) return null
    const fromZone =
      typeof rec.fromZone === 'string' && model.zoneById.has(rec.fromZone) && monsterInZone(m, rec.fromZone)
        ? rec.fromZone
        : undefined
    // Старый снимок без зоны открывает основную локацию монстра.
    return { type: 'monster', id: m.id, fromZone: fromZone ?? m.zone }
  }
  if (mode === 'items') {
    if (rec.type === 'monster') {
      const id = num(rec.id)
      const fromItem = num(rec.fromItem)
      if (id == null || fromItem == null) return null
      if (!model.monsterById.has(id) || !model.itemById.has(fromItem)) return null
      return { type: 'monster', id, fromItem }
    }
    if (rec.type === 'item') {
      const id = num(rec.id)
      if (id == null || !model.itemById.has(id)) return null
      const sel: Extract<Selection, { type: 'item' }> = { type: 'item', id }
      const fromMonster = num(rec.fromMonster)
      if (fromMonster != null && model.monsterById.has(fromMonster)) {
        sel.fromMonster = fromMonster
        if (rec.fromMode === 'spots' || rec.fromMode === 'items' || rec.fromMode === 'zones') {
          sel.fromMode = rec.fromMode
        }
        if (typeof rec.fromZone === 'string' && model.zoneById.has(rec.fromZone)) {
          sel.fromZone = rec.fromZone
        }
        const fromItem = num(rec.fromItem)
        if (fromItem != null && model.itemById.has(fromItem)) sel.fromItem = fromItem
      }
      return sel
    }
    return null
  }
  if (rec.type === 'zone') {
    return typeof rec.id === 'string' && model.zoneById.has(rec.id)
      ? { type: 'zone', id: rec.id }
      : null
  }
  if (rec.type === 'monster') {
    const id = num(rec.id)
    const fromZone =
      typeof rec.fromZone === 'string' && model.zoneById.has(rec.fromZone) ? rec.fromZone : null
    if (id == null || fromZone == null || !model.monsterById.has(id)) return null
    return { type: 'monster', id, fromZone }
  }
  return null
}

function sanitizeSavedView(model: FarmModel, mode: ViewMode, raw: unknown): SavedView | null {
  if (!raw || typeof raw !== 'object') return null
  const rec = raw as Record<string, unknown>
  const text = (v: unknown) => (typeof v === 'string' ? v : '')
  const list = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  const metric: MetricKey = METRIC_KEYS.includes(rec.metric as MetricKey)
    ? (rec.metric as MetricKey)
    : 'xp'
  const zoneRaw = text(rec.zone)
  const zone = zoneRaw && model.zoneById.has(zoneRaw) ? zoneRaw : ''
  const itemFilter: ItemFilter =
    rec.itemFilter === 'priced' || rec.itemFilter === 'drop' || rec.itemFilter === 'spoil'
      ? rec.itemFilter
      : 'all'
  const itemGrade: ItemGrade = ITEM_GRADE_IDS.includes(rec.itemGrade as ItemGrade)
    ? (rec.itemGrade as ItemGrade)
    : 'all'
  const zoneBand: ZoneBand = ZONE_BAND_IDS.includes(rec.zoneBand as ZoneBand)
    ? (rec.zoneBand as ZoneBand)
    : 'all'
  return {
    metric,
    query: text(rec.query),
    zone,
    itemQuery: text(rec.itemQuery),
    itemFilter,
    itemGrade,
    zoneQuery: text(rec.zoneQuery),
    zoneBand,
    glowOff: list(rec.glowOff),
    glowMasterOff: rec.glowMasterOff === true,
    sel: sanitizeSelection(model, mode, rec.sel),
    expandedZones: list(rec.expandedZones).filter((id) => model.zoneById.has(id)),
    expandedSpots: list(rec.expandedSpots).filter((id) => model.zoneById.has(id)),
  }
}

type ViewFields = Pick<
  ExplorerState,
  | 'metric'
  | 'query'
  | 'zone'
  | 'itemQuery'
  | 'itemFilter'
  | 'itemGrade'
  | 'zoneQuery'
  | 'zoneBand'
  | 'glowOff'
  | 'glowMasterOff'
  | 'sel'
  | 'expandedZones'
  | 'expandedSpots'
>

/** Значения вида по умолчанию: «Споты» открываются на «Опыт» и «Все». */
function defaultViewFields(): ViewFields {
  return {
    metric: 'xp',
    query: '',
    zone: '',
    itemQuery: '',
    itemFilter: 'all',
    itemGrade: 'all',
    zoneQuery: '',
    zoneBand: 'all',
    glowOff: new Set<string>(),
    glowMasterOff: false,
    sel: null,
    expandedZones: new Set<string>(),
    expandedSpots: new Set<string>(),
  }
}

function viewFields(view: SavedView | undefined): ViewFields {
  if (!view) return defaultViewFields()
  return {
    metric: view.metric,
    query: view.query,
    zone: view.zone,
    itemQuery: view.itemQuery,
    itemFilter: view.itemFilter,
    itemGrade: view.itemGrade,
    zoneQuery: view.zoneQuery,
    zoneBand: view.zoneBand,
    glowOff: new Set(view.glowOff),
    glowMasterOff: view.glowMasterOff,
    sel: view.sel,
    expandedZones: new Set(view.expandedZones),
    expandedSpots: new Set(view.expandedSpots),
  }
}

/** Снимок текущего вида для карты сохранённых состояний. */
function pickView(s: ExplorerState, mode: Mode): SavedView | null {
  if (mode === 'calc') return null
  return {
    metric: s.metric,
    query: s.query,
    zone: s.zone,
    itemQuery: s.itemQuery,
    itemFilter: s.itemFilter,
    itemGrade: s.itemGrade,
    zoneQuery: s.zoneQuery,
    zoneBand: s.zoneBand,
    glowOff: [...s.glowOff],
    glowMasterOff: s.glowMasterOff,
    sel: s.sel,
    expandedZones: [...s.expandedZones],
    expandedSpots: [...s.expandedSpots],
  }
}

function loadFarmSnapshot(
  model: FarmModel,
  initialLevel: number,
  partyId: string,
): FarmSnapshot | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const key = farmStateKey(partyId)
    const raw =
      localStorage.getItem(key) ??
      (key !== FARM_STATE_KEY ? localStorage.getItem(FARM_STATE_KEY) : null)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const rec = parsed as Record<string, unknown>
    const fallbackSpot = defaultSpotState(model, initialLevel)
    const mode = FARM_MODES.includes(rec.mode as Mode) ? (rec.mode as Mode) : 'spots'
    const windowSec = SPOT_WINDOWS.some((w) => w.sec === rec.windowSec)
      ? Number(rec.windowSec)
      : SPOT_DEFAULT_WINDOW_SEC
    // Снимки до пересчёта респаунов получают секунды из актуальных данных.
    const version = Number(rec.v) || 0
    const refreshResp = version < 2
    const damage: SpotDamageMode =
      rec.damage === 'phys' ||
      rec.damage === 'magic' ||
      rec.damage === 'kdl' ||
      rec.damage === 'alchemy'
        ? rec.damage
        : 'all'
    const views: Partial<Record<ViewMode, SavedView>> = {}
    if (rec.views && typeof rec.views === 'object') {
      const rawViews = rec.views as Record<string, unknown>
      for (const viewMode of VIEW_MODES) {
        const view = sanitizeSavedView(model, viewMode, rawViews[viewMode])
        if (view) views[viewMode] = view
      }
    }
    return {
      mode,
      spotState: sanitizeSpotState(model, rec.spotState, fallbackSpot, refreshResp),
      windowSec,
      damage,
      leftOpen: rec.leftOpen !== false,
      rightOpen: rec.rightOpen !== false,
      views,
    }
  } catch {
    return null
  }
}

function saveFarmSnapshot(snapshot: FarmSnapshot, partyId: string): void {
  try {
    if (typeof localStorage === 'undefined') return
    const key = farmStateKey(partyId)
    localStorage.setItem(key, JSON.stringify({ v: FARM_STATE_VERSION, ...snapshot }))
    if (key !== FARM_STATE_KEY) localStorage.removeItem(FARM_STATE_KEY)
  } catch {
    // Приватный режим или переполненное хранилище — просто не запоминаем.
  }
}

interface LegendGlowGroup {
  id: string
  label: string
  color: string
}

const ITEM_GLOW_GROUPS: LegendGlowGroup[] = [
  { id: 'drop', label: 'дроп', color: CANVAS_TONES.drop },
  { id: 'spoil', label: 'спойл', color: CANVAS_TONES.spoil },
  { id: 'both', label: 'дроп + спойл', color: CANVAS_TONES.both },
]

function levelGlowGroups(): LegendGlowGroup[] {
  return LEVEL_TONES.map((t) => ({
    id: t.id as string,
    label: t.label,
    color: t.color,
  }))
}

function legendGlowGroups(mode: Mode): LegendGlowGroup[] {
  return mode === 'items' ? ITEM_GLOW_GROUPS : levelGlowGroups()
}

/** Все группы свечения режима (только кластеры; подсветка выбора не скрывается). */
function allGlowIds(mode: Mode): string[] {
  return legendGlowGroups(mode).map((g) => g.id)
}

/** Ввод уровня персонажа: число со стрелками −/+ (ползунок — рядом). */
function LevelInput({
  value,
  min,
  max,
  onChange,
}: {
  value: number
  min: number
  max: number
  onChange: (v: number) => void
}) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => {
    setDraft(String(value))
  }, [value])
  const commit = (raw: string) => {
    if (raw.trim() === '') {
      setDraft('')
      return
    }
    const n = Number(raw.replace(',', '.'))
    if (!Number.isFinite(n)) {
      setDraft(raw)
      return
    }
    const next = Math.max(min, Math.min(max, Math.round(n)))
    setDraft(String(next))
    if (next !== value) onChange(next)
  }
  const step = (delta: number) => {
    const next = Math.max(min, Math.min(max, value + delta))
    if (next !== value) onChange(next)
  }
  return (
    <span className="ex-lvl-ctl">
      <button
        type="button"
        className="ex-step"
        onClick={() => step(-1)}
        disabled={value <= min}
        aria-label="Уровень на 1 ниже"
      >
        −
      </button>
      <input
        id="player-lvl"
        className="ex-lvl-input"
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        value={draft}
        onChange={(e) => commit(e.target.value)}
        onBlur={() => setDraft(String(value))}
        aria-label="Уровень персонажа"
      />
      <button
        type="button"
        className="ex-step"
        onClick={() => step(1)}
        disabled={value >= max}
        aria-label="Уровень на 1 выше"
      >
        +
      </button>
    </span>
  )
}

/* ------------------------------------------------------------------ загрузка */

export function FarmView() {
  const [data, setData] = useState<FarmData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    setError(null)
    setData(null)
    loadFarmData(attempt > 0)
      .then((next) => {
        if (alive) setData(next)
      })
      .catch((cause: unknown) => {
        if (!alive) return
        setError(
          cause instanceof Error
            ? `Данные фарма не загрузились (${cause.message}).`
            : 'Данные фарма не загрузились.',
        )
      })
    return () => {
      alive = false
    }
  }, [attempt])

  if (!data && !error) {
    return (
      <section className="view farm-view" aria-label="Фарм">
        <div className="empty farm-state">
          <b>Загружаю карту фарма…</b>
          Монстры, точки спавна и предметы подтягиваются из данных приложения.
        </div>
      </section>
    )
  }

  if (error || !data) {
    return (
      <section className="view farm-view" aria-label="Фарм">
        <div className="empty farm-state">
          <b>Фарм не открылся</b>
          {error}
          <br />
          <button
            className="btn accent"
            type="button"
            style={{ marginTop: 12 }}
            onClick={() => setAttempt((n) => n + 1)}
          >
            Повторить
          </button>
        </div>
      </section>
    )
  }

  return <FarmBody data={data} />
}

/* -------------------------------------------------------------------- модель */

function FarmBody({ data }: { data: FarmData }) {
  const db = useDb()
  const session = useSession()
  const partyId = session?.partyId ?? ''
  const model = useMemo(
    () => buildFarmModel(data, db.market.prices),
    [data, db.market.prices],
  )
  const lv = data.counts.levels
  // Уровень по умолчанию — уровень основы: своего персонажа, а если его нет,
  // первого персонажа пати (именно основа, а не саб-класс).
  const ownChar = session?.charId ? db.chars.find((c) => c.id === session.charId) : undefined
  const initialLevel = clampLevel(ownChar?.level ?? db.chars[0]?.level ?? lv.max, lv)
  // Ключ по пати: при смене пати снимок калькулятора читается заново.
  return <FarmExplorer key={partyId} model={model} initialLevel={initialLevel} partyId={partyId} />
}

/* ------------------------------------------------------------------ обозреватель */

function FarmExplorer({
  model,
  initialLevel,
  partyId,
}: {
  model: FarmModel
  initialLevel: number
  partyId: string
}) {
  // Снимок читаем один раз при открытии раздела: режим, состояние калькулятора,
  // выбранное окно ленты и состояния видов переживают перезагрузку и возврат
  // на вкладку «Фарм».
  const [restored] = useState(() => loadFarmSnapshot(model, initialLevel, partyId))
  const viewsRef = useRef<Partial<Record<ViewMode, SavedView>>>(restored?.views ?? {})
  const [state, setState] = useState<ExplorerState>(() => {
    const mode = restored?.mode ?? 'spots'
    const view = mode === 'calc' ? undefined : restored?.views?.[mode]
    return {
      mode,
      damage: restored?.damage ?? 'all',
      playerLvl: restored?.spotState.playerLvl ?? initialLevel,
      ...viewFields(view),
      leftOpen: restored?.leftOpen ?? true,
      rightOpen: restored?.rightOpen ?? true,
    }
  })

  const levels = model.data.counts.levels
  const counts = model.data.counts
  // Состояние 4-го режима «Просчитать спот» живёт, пока открыт раздел «Фарм».
  const [spotState, setSpotState] = useState<SpotState>(() =>
    restored?.spotState ?? defaultSpotState(model, initialLevel),
  )
  // Окно ленты времени поднято сюда, чтобы сохраняться вместе с состоянием спота.
  const [windowSec, setWindowSec] = useState<number>(() =>
    restored?.windowSec ?? SPOT_DEFAULT_WINDOW_SEC,
  )
  const isCalc = state.mode === 'calc'

  // Сохраняем снимок при любом изменении: фильтры видов, выбранные строки,
  // раскрытые группы и состояние калькулятора переживают уход с вкладки.
  useEffect(() => {
    const views = { ...viewsRef.current }
    const current = pickView(state, state.mode)
    if (current && state.mode !== 'calc') views[state.mode as ViewMode] = current
    saveFarmSnapshot(
      {
        mode: state.mode,
        spotState,
        windowSec,
        damage: state.damage,
        leftOpen: state.leftOpen,
        rightOpen: state.rightOpen,
        views,
      },
      partyId,
    )
  }, [state, spotState, windowSec, partyId])

  /* --------------------------------------------------------------- выборки */

  const effMap = useMemo(() => effectiveMap(model, state.playerLvl), [model, state.playerLvl])
  const spotList = useMemo(
    () =>
      filterSpots(
        model,
        state.query,
        state.zone,
        state.metric,
        state.playerLvl,
        effMap,
        state.damage,
      ),
    [model, state.query, state.zone, state.metric, state.playerLvl, effMap, state.damage],
  )
  const itemList = useMemo(
    () => filterItems(model, state.itemQuery, state.itemFilter, state.itemGrade),
    [model, state.itemQuery, state.itemFilter, state.itemGrade],
  )
  const zoneList = useMemo(
    () => filterZones(model, state.zoneQuery, state.zoneBand),
    [model, state.zoneQuery, state.zoneBand],
  )
  const sel = useMemo(
    () => resolveSelection(state.sel, state.mode, spotList, itemList, zoneList, model, state.zone),
    [state.sel, state.mode, spotList, itemList, zoneList, model, state.zone],
  )
  const selKey = selectionKey(sel)

  /* ---------------------------------------------------------------- ссылки */

  const rootRef = useRef<HTMLElement>(null)
  const mapRootRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<FarmMap | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const detailRef = useRef<HTMLDivElement>(null)
  const modelRef = useRef(model)
  modelRef.current = model

  const prevScrollRef = useRef(0)
  const resetListScrollRef = useRef(false)
  const revealSelRef = useRef(false)
  const firstListPassRef = useRef(true)
  const lastListSigRef = useRef('')
  const lastDetailKeyRef = useRef('')
  const skipRevealRef = useRef(false)
  const lastMapKeyRef = useRef('')

  const mapPickRef = useRef<(id: number, zoneId?: string) => void>(() => {})
  const actionsRef = useRef<FarmMapActions>({
    pickMonster: () => {},
    selectZone: () => {},
  })
  const mapActions = useMemo<FarmMapActions>(
    () => ({
      pickMonster: (id, zoneId) => actionsRef.current.pickMonster(id, zoneId),
      selectZone: (id) => actionsRef.current.selectZone(id),
    }),
    [],
  )

  /* --------------------------------------------------------- производные вида */

  const minLvl = levels.min
  const maxLvl = levels.max
  const priceDate = model.pricesUpdatedAt != null ? fmtDate(model.pricesUpdatedAt) : null
  const priceNote = `цены на ${priceDate ?? '—'}`

  const mapView = useMemo(
    () =>
      buildMapView(
        model,
        state.mode,
        state.metric,
        state.playerLvl,
        sel,
        spotList,
        itemList,
        zoneList,
        mapActions,
        state.glowOff,
        state.glowMasterOff,
        isCalc ? { zoneId: spotState.zoneId, rows: spotState.rows } : undefined,
        state.zone,
      ),
    [
      model,
      state.mode,
      state.metric,
      state.playerLvl,
      sel,
      spotList,
      itemList,
      zoneList,
      mapActions,
      state.glowOff,
      state.glowMasterOff,
      isCalc,
      spotState.zoneId,
      spotState.rows,
      state.zone,
    ],
  )

  const listSig = [
    state.mode,
    state.query,
    state.playerLvl,
    state.zone,
    state.itemQuery,
    state.itemFilter,
    state.itemGrade,
    state.zoneQuery,
    state.zoneBand,
    state.metric,
    state.damage,
  ].join('|')

  const gradeOptions = useMemo(
    () =>
      ITEM_GRADES.filter(
        (grade) => grade.id === 'all' || model.items.some((it) => (it.grade || 'NG') === grade.id),
      ),
    [model],
  )
  const zoneOptions = useMemo(() => sortedZones(model), [model])
  // Правая панель открыта только когда что-то выбрано: пустая карточка не занимает место.
  const rightVisible = sel != null && state.rightOpen

  // Фильтр или легенда могли скрыть выбранную строку — снимаем выбор,
  // чтобы карточка закрылась и не висела с чужими данными.
  useEffect(() => {
    if (state.mode === 'calc' || !state.sel) return
    if (sel) return
    setState((s) => (s.sel ? { ...s, sel: null } : s))
  }, [state.mode, state.sel, sel])

  const leftMeta = useMemo(() => {
    if (state.mode === 'spots') {
      const metric = metricOf(state.metric)
      const damageMode = SPOT_DAMAGE_MODES.find((m) => m.key === state.damage)
      return {
        title: 'Споты фарма',
        sub:
          state.damage === 'alchemy'
            ? `${fmt(spotList.length)} из ${fmt(model.monsters.length)} · споты с Reagent Carrier · штрафы ниже 50%`
            : spotList.length === model.monsters.length
              ? `все ${fmt(model.monsters.length)} монстров`
              : `${fmt(spotList.length)} из ${fmt(model.monsters.length)} · штрафы ниже 50%`,
        count:
          state.damage === 'all'
            ? `сортировка: ${metric.label.toLowerCase()}`
            : state.damage === 'alchemy'
              ? 'сортировка: алхимия — кеши/ч × доля × простота'
              : `сортировка: ${metric.label.toLowerCase()} × ${damageMode?.label.toLowerCase() ?? ''}`,
      }
    }
    if (state.mode === 'items') {
      const pricedN = itemList.filter((it) => it.price != null).length
      return {
        title: 'Предметы в луте',
        sub: `${fmt(itemList.length)} из ${fmt(model.items.length)} · ${fmt(pricedN)} с ценой`,
        count: 'рейтинг по вкладу в выручку (EV)',
      }
    }
    const zonesTotal = model.data.zones.length
    return {
      title: 'Локации фарма',
      sub:
        zoneList.length === zonesTotal
          ? `все ${zonesTotal} ${plural(zonesTotal, 'локация', 'локации', 'локаций')}`
          : `${zoneList.length} из ${zonesTotal} локаций`,
      count: 'клик по зоне — точки и топ споты',
    }
  }, [state.mode, state.metric, state.damage, model, spotList, itemList, zoneList])

  const hasActiveFilters =
    state.mode === 'spots'
      ? Boolean(state.query.trim() || state.zone)
      : state.mode === 'items'
        ? Boolean(state.itemQuery.trim() || state.itemFilter !== 'all' || state.itemGrade !== 'all')
        : Boolean(state.zoneQuery.trim() || state.zoneBand !== 'all')

  const searchValue =
    state.mode === 'spots' ? state.query : state.mode === 'items' ? state.itemQuery : state.zoneQuery
  const searchPlaceholder =
    state.mode === 'spots'
      ? 'Монстр, ID, раса или локация…'
      : state.mode === 'items'
        ? 'Название или ID: Scroll, Tallum, Oriharukon…'
        : 'Локация или английское название: Aden, Giran, Swamp…'

  /* ------------------------------------------------------------- действия */

  /**
   * Переход в другой вид: состояние текущего вида остаётся в памяти раздела,
   * а целевой вид получает свои прежние фильтры, выбор и легенду.
   */
  function applyTargetView(s: ExplorerState, mode: ViewMode): ExplorerState {
    if (s.mode !== 'calc') {
      const cur = pickView(s, s.mode)
      if (cur) viewsRef.current = { ...viewsRef.current, [s.mode]: cur }
    }
    if (s.mode === mode) return s
    return { ...s, ...viewFields(viewsRef.current[mode]), mode }
  }

  function setMode(mode: Mode) {
    if (state.mode === mode) return
    resetListScrollRef.current = true
    if (rootRef.current) rootRef.current.scrollTop = 0
    setState((s) => {
      if (s.mode === mode) return s
      if (s.mode !== 'calc') {
        const cur = pickView(s, s.mode)
        if (cur) viewsRef.current = { ...viewsRef.current, [s.mode]: cur }
      }
      if (mode === 'calc') return { ...s, mode, sel: null }
      return { ...s, ...viewFields(viewsRef.current[mode]), mode }
    })
  }

  function handleMetric(metric: MetricKey) {
    if (state.metric === metric) return
    setState((s) => ({ ...s, metric }))
  }

  function handleDamage(damage: SpotDamageMode) {
    if (state.damage === damage) return
    setState((s) => ({ ...s, damage }))
  }

  function handlePlayerLvl(value: number) {
    const lvl = clampLevel(value, levels)
    // Уровень общий с «Просчитать спот»: держим SpotState синхронным.
    setSpotState((s) => (s.playerLvl === lvl ? s : { ...s, playerLvl: lvl }))
    if (lvl === state.playerLvl) return
    resetListScrollRef.current = true
    setState((s) => ({ ...s, playerLvl: lvl }))
  }

  // Уровень из «Просчитать спот»: общий с разделом и синхронный с SpotState.
  function handleCalcLvl(value: number) {
    handlePlayerLvl(value)
  }

  function handleZoneChange(zone: string) {
    resetListScrollRef.current = true
    setState((s) => ({ ...s, zone }))
  }

  function handleSearch(value: string) {
    resetListScrollRef.current = true
    setState((s) => {
      const cur = s.sel
      if (s.mode === 'spots') return { ...s, query: value }
      if (s.mode === 'items') {
        let nextSel = cur
        if (cur?.type === 'monster' && cur.fromItem != null) nextSel = { type: 'item', id: cur.fromItem }
        else if (cur?.type === 'item') nextSel = { type: 'item', id: cur.id }
        return { ...s, itemQuery: value, sel: nextSel }
      }
      let nextSel = cur
      if (cur?.type === 'monster' && cur.fromZone != null) nextSel = { type: 'zone', id: cur.fromZone }
      else if (cur?.type === 'zone') nextSel = { type: 'zone', id: cur.id }
      return { ...s, zoneQuery: value, sel: nextSel }
    })
  }

  function handleItemFilter(itemFilter: ItemFilter) {
    resetListScrollRef.current = true
    setState((s) => {
      const cur = s.sel
      let nextSel = cur
      if (cur?.type === 'monster' && cur.fromItem != null) nextSel = { type: 'item', id: cur.fromItem }
      else if (cur?.type === 'item') nextSel = { type: 'item', id: cur.id }
      return { ...s, itemFilter, sel: nextSel }
    })
  }

  function handleItemGrade(itemGrade: ItemGrade) {
    resetListScrollRef.current = true
    setState((s) => {
      const cur = s.sel
      let nextSel = cur
      if (cur?.type === 'monster' && cur.fromItem != null) nextSel = { type: 'item', id: cur.fromItem }
      else if (cur?.type === 'item') nextSel = { type: 'item', id: cur.id }
      return { ...s, itemGrade, sel: nextSel }
    })
  }

  function handleZoneBand(zoneBand: ZoneBand) {
    resetListScrollRef.current = true
    setState((s) => {
      const cur = s.sel
      let nextSel = cur
      if (cur?.type === 'monster' && cur.fromZone != null) nextSel = { type: 'zone', id: cur.fromZone }
      else if (cur?.type === 'zone') nextSel = { type: 'zone', id: cur.id }
      return { ...s, zoneBand, sel: nextSel }
    })
  }

  function pickMonsterFromList(id: number, zoneId?: string) {
    const m = model.monsterById.get(id)
    if (!m) return
    const fromZone = monsterSelectionZone(model, m, zoneId)
    setState((s) => ({
      ...s,
      sel: { type: 'monster', id, fromZone },
      rightOpen: true,
    }))
  }

  function pickItemFromList(id: number) {
    setState((s) => ({
      ...s,
      expandedZones: new Set<string>(),
      sel: { type: 'item', id },
      rightOpen: true,
    }))
  }

  function pickZoneFromList(id: string) {
    setState((s) => ({
      ...s,
      sel: { type: 'zone', id },
      rightOpen: true,
    }))
  }

  function resetSpots() {
    resetListScrollRef.current = true
    setState((s) => ({ ...s, query: '', zone: '' }))
  }

  function resetItems() {
    resetListScrollRef.current = true
    setState((s) => ({ ...s, itemQuery: '', itemFilter: 'all', itemGrade: 'all' }))
  }

  function resetZones() {
    resetListScrollRef.current = true
    setState((s) => ({ ...s, zoneQuery: '', zoneBand: 'all' }))
  }

  /**
   * Группа легенды, к которой относится выбранный монстр:
   * в «Спотах» и «Локациях» — полоса уровней, в «Предметах» — тон строки
   * добычи (дроп / спойл / оба).
   */
  function selectedMonsterGroup(s: ExplorerState, m: FarmMonsterModel): string | null {
    if (s.mode === 'items') {
      const selNow = s.sel
      const itemId =
        selNow?.type === 'item' ? selNow.id : selNow?.type === 'monster' ? selNow.fromItem ?? null : null
      if (itemId == null) return null
      const row = model.itemInfo.get(itemId)?.rows.find((r) => r.monster.id === m.id)
      if (!row) return null
      return row.both ? 'both' : row.drop ? 'drop' : 'spoil'
    }
    return levelBand(m.lvl).id
  }

  function toggleGlowGroup(group: string) {
    setState((s) => {
      const next = new Set(s.glowOff)
      const turningOff = !next.has(group)
      if (turningOff) next.add(group)
      else next.delete(group)
      let nextSel = s.sel
      if (turningOff && nextSel) {
        if (s.mode === 'items' && nextSel.type === 'monster' && nextSel.fromItem != null) {
          // Скрыли выбранный пин монстра — карточка возвращается к предмету.
          const m = model.monsterById.get(nextSel.id)
          if (m && selectedMonsterGroup(s, m) === group) {
            nextSel = { type: 'item', id: nextSel.fromItem }
          }
        } else if (s.mode === 'spots' && nextSel.type === 'monster') {
          const m = model.monsterById.get(nextSel.id)
          if (m && levelBand(m.lvl).id === group) nextSel = null
        } else if (s.mode === 'zones') {
          if (nextSel.type === 'zone') {
            if (model.zoneBand.get(nextSel.id) === group) nextSel = null
          } else if (nextSel.type === 'monster') {
            const m = model.monsterById.get(nextSel.id)
            if (m && levelBand(m.lvl).id === group) nextSel = null
          }
        }
      }
      const selChanged = nextSel !== s.sel
      if (selChanged) skipRevealRef.current = true
      return { ...s, glowOff: next, sel: nextSel }
    })
  }

  function toggleAllGlow() {
    setState((s) => {
      const ids = allGlowIds(s.mode)
      const anyOn = !s.glowMasterOff && ids.some((id) => !s.glowOff.has(id))
      if (anyOn) return { ...s, glowMasterOff: true }
      return { ...s, glowMasterOff: false, glowOff: new Set<string>() }
    })
  }

  function handleReset() {
    if (state.mode === 'spots') resetSpots()
    else if (state.mode === 'items') resetItems()
    else resetZones()
  }

  function openItemFromMonster(itemId: number, ctx: DetailContext) {
    if (!model.itemById.has(itemId)) return
    revealSelRef.current = true
    resetListScrollRef.current = true
    setState((s) => {
      const next = applyTargetView(s, 'items')
      return {
        ...next,
        // Подсветку легенды сбрасываем, чтобы пины открытого предмета были видны.
        glowOff: new Set<string>(),
        glowMasterOff: false,
        sel: {
          type: 'item',
          id: itemId,
          fromMonster: ctx.monsterId,
          fromMode: ctx.mode,
          fromZone: ctx.fromZone,
          fromItem: ctx.fromItem,
        },
        rightOpen: true,
      }
    })
  }

  function openMonsterFromItem(monsterId: number, zoneId?: string): boolean {
    const cur = sel
    const itemId = cur?.type === 'item' ? cur.id : cur?.type === 'monster' ? cur.fromItem ?? null : null
    const m = model.monsterById.get(monsterId)
    if (itemId == null || !model.itemById.has(itemId) || !m) return false
    const fromZone =
      zoneId && model.zoneById.has(zoneId) && monsterInZone(m, zoneId) ? zoneId : undefined
    setState((s) => ({
      ...s,
      sel: {
        type: 'monster',
        id: monsterId,
        fromItem: itemId,
        ...(fromZone ? { fromZone } : {}),
      },
      rightOpen: true,
    }))
    return true
  }

  function openMonsterFromZone(monsterId: number, zoneId?: string): boolean {
    const cur = sel
    const m = model.monsterById.get(monsterId)
    if (!m) return false
    const fallback =
      cur?.type === 'zone' ? cur.id : cur?.type === 'monster' ? cur.fromZone : undefined
    const chosen = monsterSelectionZone(model, m, zoneId ?? fallback)
    if (!model.zoneById.has(chosen)) return false
    setState((s) => ({
      ...s,
      sel: { type: 'monster', id: monsterId, fromZone: chosen },
      rightOpen: true,
    }))
    return true
  }

  function selectZone(zoneId: string) {
    if (!model.zoneById.has(zoneId)) return
    revealSelRef.current = true
    setState((s) => ({
      ...s,
      sel: { type: 'zone', id: zoneId },
      rightOpen: true,
    }))
  }

  function openZone(zoneId: string) {
    if (!model.zoneById.has(zoneId)) return
    revealSelRef.current = true
    resetListScrollRef.current = true
    setState((s) => {
      const next = applyTargetView(s, 'zones')
      const zones = filterZones(model, next.zoneQuery, next.zoneBand)
      const clears = !zones.some((z) => z.id === zoneId)
      return {
        ...next,
        ...(clears ? { zoneQuery: '', zoneBand: 'all' as ZoneBand } : {}),
        glowOff: new Set<string>(),
        glowMasterOff: false,
        sel: { type: 'zone', id: zoneId },
        expandedZones: new Set<string>(),
        rightOpen: true,
      }
    })
  }

  function enterZoneSpots(zoneId: string) {
    if (!model.zoneById.has(zoneId)) return
    resetListScrollRef.current = true
    setState((s) => {
      const next = applyTargetView(s, 'spots')
      return {
        ...next,
        zone: zoneId,
        query: '',
        expandedZones: new Set<string>(),
        expandedSpots: new Set<string>([zoneId]),
        glowOff: new Set<string>(),
        glowMasterOff: false,
        sel: null,
        rightOpen: true,
      }
    })
  }

  function backToItem(itemId: number) {
    if (!model.itemById.has(itemId)) return
    setState((s) => ({
      ...s,
      expandedZones: new Set<string>(),
      sel: { type: 'item', id: itemId },
      rightOpen: true,
    }))
  }

  function backToZone(zoneId: string) {
    if (!model.zoneById.has(zoneId)) return
    revealSelRef.current = true
    setState((s) => ({
      ...s,
      sel: { type: 'zone', id: zoneId },
      rightOpen: true,
    }))
  }

  function toggleZone(zoneId: string) {
    setState((s) => {
      const next = new Set(s.expandedZones)
      if (next.has(zoneId)) next.delete(zoneId)
      else next.add(zoneId)
      return { ...s, expandedZones: next }
    })
  }

  function toggleSpotZone(zoneId: string) {
    setState((s) => {
      const next = new Set(s.expandedSpots)
      if (next.has(zoneId)) next.delete(zoneId)
      else next.add(zoneId)
      return { ...s, expandedSpots: next }
    })
  }

  function expandSpotZone(zoneId: string) {
    setState((s) => {
      if (s.expandedSpots.has(zoneId)) return s
      const next = new Set(s.expandedSpots)
      next.add(zoneId)
      return { ...s, expandedSpots: next }
    })
  }

  function backToMonster() {
    const cur = sel
    if (!cur || cur.type !== 'item' || cur.fromMonster == null) return
    const m = model.monsterById.get(cur.fromMonster)
    if (!m) return
    const fromMode: ViewMode =
      cur.fromMode === 'zones' ? 'zones' : cur.fromMode === 'items' ? 'items' : 'spots'
    const fromZone = cur.fromZone
    const fromItem = cur.fromItem
    revealSelRef.current = true
    if (fromMode === 'spots') {
      setState((s) => {
        const next = applyTargetView(s, 'spots')
        const spots = filterSpots(
          model,
          next.query,
          next.zone,
          next.metric,
          next.playerLvl,
          effMap,
          next.damage,
        )
        const zoneId = monsterSelectionZone(model, m, fromZone)
        // Монстр виден, только если он проходит поиск и фильтр именно его локации.
        const hidden = !spots.some((x) => x.id === m.id) || (Boolean(next.zone) && next.zone !== zoneId)
        const expandedSpots = new Set(next.expandedSpots)
        expandedSpots.add(zoneId)
        return {
          ...next,
          ...(hidden ? { query: '', zone: '' } : {}),
          expandedSpots,
          glowOff: new Set<string>(),
          glowMasterOff: false,
          sel: { type: 'monster', id: m.id, fromZone: zoneId },
          rightOpen: true,
        }
      })
    } else if (fromMode === 'zones') {
      setState((s) => {
        const next = applyTargetView(s, 'zones')
        const zoneId = monsterSelectionZone(model, m, fromZone)
        const zones = filterZones(model, next.zoneQuery, next.zoneBand)
        const clears = !zones.some((z) => z.id === zoneId)
        return {
          ...next,
          ...(clears ? { zoneQuery: '', zoneBand: 'all' as ZoneBand } : {}),
          glowOff: new Set<string>(),
          glowMasterOff: false,
          sel: { type: 'monster', id: m.id, fromZone: zoneId },
          rightOpen: true,
        }
      })
    } else {
      setState((s) => {
        const next = applyTargetView(s, 'items')
        const zoneId = fromZone ? monsterSelectionZone(model, m, fromZone) : undefined
        return {
          ...next,
          glowOff: new Set<string>(),
          glowMasterOff: false,
          sel: {
            type: 'monster',
            id: m.id,
            fromItem: fromItem ?? undefined,
            ...(zoneId ? { fromZone: zoneId } : {}),
          },
          rightOpen: true,
        }
      })
    }
  }

  function closePanel(which: 'left' | 'right') {
    setState((s) => (which === 'left' ? { ...s, leftOpen: false } : { ...s, rightOpen: false }))
  }

  function closeDetails() {
    // Закрытие карточки крестиком не двигает карту: камера остаётся на месте.
    skipRevealRef.current = true
    setState((s) => ({ ...s, sel: null, rightOpen: false }))
  }

  function openPanel(which: 'left' | 'right') {
    setState((s) => (which === 'left' ? { ...s, leftOpen: true } : { ...s, rightOpen: true }))
  }

  /* ---------------------------------------------------------------- эффекты */

  // Карта живёт на протяжении всего раздела, в том числе в «Просчитать спот»
  // (там она служит фоном: подсветка локации и пины каналов спота).
  useEffect(() => {
    const root = mapRootRef.current
    if (!root) return
    const m = new FarmMap(root, {
      mapUrl: assetUrl('raids/map-labels.webp'),
      allPoints: modelRef.current.allPoints,
      pointsByMon: modelRef.current.pointsByMon,
      onPickMonster: (id) => mapPickRef.current(id),
      onPickBackground: () => {},
    })
    mapRef.current = m
    // Первый слой карты (после StrictMode или возврата на вкладку «Фарм»)
    // должен заново применить центрирование из mapView.
    lastMapKeyRef.current = ''
    return () => {
      m.destroy()
      mapRef.current = null
    }
  }, [])

  // Модель пересобралась (например, обновились цены пати) — обновляем точки.
  useEffect(() => {
    mapRef.current?.setPoints(model.allPoints, model.pointsByMon)
  }, [model])

  // Слои карты, пины, пилюли и центрирование выбранного без смены масштаба.
  useEffect(() => {
    const m = mapRef.current
    if (!m) return
    m.setPickScope(mapView.pickIds)
    m.setLayers(mapView.clusters, mapView.highlights)
    m.setPins(mapView.pins)
    const keyChanged = mapView.fitKey !== lastMapKeyRef.current
    lastMapKeyRef.current = mapView.fitKey
    const skipReveal = skipRevealRef.current
    skipRevealRef.current = false
    if (!skipReveal && keyChanged && mapView.fitPoints && mapView.fitPoints.length) {
      m.centerOn(mapView.fitPoints)
    }
  }, [mapView])

  // Свежие обработчики для карты (она создана один раз и держит замыкание).
  useEffect(() => {
    actionsRef.current = {
      pickMonster: (id, zoneId) => mapPickRef.current(id, zoneId),
      selectZone: (id) => {
        skipRevealRef.current = true
        selectZone(id)
      },
    }
    mapPickRef.current = (id: number, zoneId?: string) => {
      if (state.mode === 'calc') return
      if (state.mode === 'spots') {
        if (!spotList.some((m) => m.id === id)) return
        const m = model.monsterById.get(id)
        if (!m) return
        revealSelRef.current = true
        skipRevealRef.current = true
        const selectedZone = monsterSelectionZone(model, m, zoneId)
        setState((s) => {
          let expanded = s.expandedSpots
          if (!expanded.has(selectedZone)) {
            const next = new Set(expanded)
            next.add(selectedZone)
            expanded = next
          }
          return {
            ...s,
            expandedSpots: expanded,
            sel: { type: 'monster', id, fromZone: selectedZone },
            rightOpen: true,
          }
        })
      } else if (state.mode === 'items') {
        if (openMonsterFromItem(id, zoneId)) skipRevealRef.current = true
      } else {
        if (openMonsterFromZone(id, zoneId)) skipRevealRef.current = true
      }
    }
  })

  // Запоминаем позицию прокрутки списка до его обновления.
  useEffect(() => {
    const el = listRef.current
    if (!el) return
    const onScroll = () => {
      prevScrollRef.current = el.scrollTop
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [])

  useLayoutEffect(() => {
    const el = listRef.current
    if (!el) return
    if (firstListPassRef.current) {
      firstListPassRef.current = false
      // После возврата на вкладку «Фарм» прокручиваем список к восстановленной строке.
      if (selKey) revealSelRef.current = true
    }
    const keep = listSig === lastListSigRef.current
    lastListSigRef.current = listSig
    const reset = resetListScrollRef.current
    resetListScrollRef.current = false
    if (revealSelRef.current) {
      revealSelRef.current = false
      const on = el.querySelector<HTMLElement>('.ex-row.on')
      if (on) {
        const top = on.offsetTop
        const h = on.offsetHeight
        if (top < el.scrollTop + 4 || top + h > el.scrollTop + el.clientHeight - 4) {
          el.scrollTop = Math.max(0, top - el.clientHeight / 2 + h / 2)
        }
        prevScrollRef.current = el.scrollTop
        return
      }
    }
    const empty =
      state.mode === 'spots' ? !spotList.length : state.mode === 'items' ? !itemList.length : !zoneList.length
    el.scrollTop = reset || empty ? 0 : keep ? prevScrollRef.current : 0
    prevScrollRef.current = el.scrollTop
  }, [listSig, selKey, model, spotList, itemList, zoneList, state.mode])

  /* -------------------------------------------------------------- карточка */

  const detailActions: DetailActions = {
    openItemFromMonster,
    openMonsterFromItem,
    openMonsterFromZone,
    backToItem,
    backToZone,
    backToMonster,
    toggleZone,
    openZone,
    enterZoneSpots,
  }
  const detail = buildDetailView(
    model,
    state.mode,
    state.metric,
    state.playerLvl,
    state.expandedZones,
    sel,
    spotList,
    itemList,
    zoneList,
    detailActions,
    state.damage,
  )

  useLayoutEffect(() => {
    const el = detailRef.current
    if (!el) return
    if (detail.key !== lastDetailKeyRef.current) {
      lastDetailKeyRef.current = detail.key
      el.scrollTop = 0
    }
  }, [detail.key])

  /* ------------------------------------------------------------------- вид */

  const legendGroups = legendGlowGroups(state.mode)
  const glowIds = allGlowIds(state.mode)
  const glowOnIds = state.glowMasterOff
    ? []
    : glowIds.filter((id) => !state.glowOff.has(id))
  const allGlowOn = glowOnIds.length === glowIds.length
  const someGlowOn = glowOnIds.length > 0
  const glowStatus = allGlowOn ? 'включено' : someGlowOn ? 'включено частично' : 'выключено'

  const topBar = (
    <header className="ex-top glass">
      <div className="ex-modes" role="tablist" aria-label="Режим раздела">
        {MODES.map((mm) => (
          <button
            key={mm.id}
            type="button"
            className={`ex-mode${state.mode === mm.id ? ' on' : ''}`}
            data-mode={mm.id}
            role="tab"
            aria-selected={state.mode === mm.id}
            onClick={() => setMode(mm.id)}
          >
            <i aria-hidden="true">{mm.icon}</i>
            <span>
              <b>{mm.label}</b>
              <small>
                {mm.id === 'zones'
                  ? `${counts.zones} ${plural(counts.zones, 'зона', 'зоны', 'зон')} карты`
                  : mm.sub}
              </small>
            </span>
          </button>
        ))}
      </div>
      <div className="ex-top-stats" aria-label="Сводка данных">
        <span>
          <b>{fmt(counts.monsters)}</b> монстров
        </span>
        <span>
          <b>{fmt(counts.zones)}</b> локаций
        </span>
        <span>
          <b>{fmt(counts.points)}</b> точек спавна
        </span>
        <span className="accent">
          <b>{fmt(model.priceCount)}</b>{' '}
          {plural(model.priceCount, 'предмет', 'предмета', 'предметов')} с ценой
        </span>
      </div>
    </header>
  )

  return (
    <section
      ref={rootRef}
      className="view farm-view farm-root"
      aria-label="Фарм"
    >
      <div
        className={`ex-stage${isCalc ? ' ex-stage-calc' : ''}${state.leftOpen ? '' : ' left-closed'}`}
      >
        <div className="ex-map-wrap">
          <div id="map" className="ex-map" ref={mapRootRef} />
          {!isCalc ? (
            <>
          <div className="ex-mapinfo" id="map-info">
            {mapView.pills.map((p, i) => (
              <PillView key={`${p.label}:${i}`} p={p} />
            ))}
          </div>
          <div className="ex-legend glass" id="map-legend" role="group" aria-label="Легенда свечения карты">
            <button
              type="button"
              className={`ex-glow-all${allGlowOn ? ' on' : someGlowOn ? ' part' : ''}`}
              data-glow-all
              aria-pressed={allGlowOn}
              aria-label={`Всё свечение: ${glowStatus}`}
              title={
                allGlowOn
                  ? 'Всё свечение включено — нажмите, чтобы выключить (пины останутся)'
                  : someGlowOn
                    ? 'Часть свечения включена — нажмите, чтобы выключить всё (пины останутся)'
                    : 'Свечение выключено — нажмите, чтобы включить всё'
              }
              onClick={toggleAllGlow}
            >
              <i aria-hidden="true" />
              Свечение
              <b>{allGlowOn ? 'вкл' : someGlowOn ? 'часть' : 'выкл'}</b>
            </button>
            <span className="ex-legend-sep" aria-hidden="true" />
            {legendGroups.map((g) => {
              const on = !state.glowOff.has(g.id)
              return (
                <button
                  key={g.id}
                  type="button"
                  className={`lg${on ? '' : ' off'}`}
                  data-glow-group={g.id}
                  aria-pressed={on}
                  title={`${g.label}: свечение, пины и точки респауна ${on ? 'включены' : 'скрыты'} — клик, чтобы ${on ? 'скрыть' : 'показать'}`}
                  onClick={() => toggleGlowGroup(g.id)}
                >
                  <i style={{ '--c': g.color } as CSSProperties} />
                  {g.label}
                </button>
              )
            })}
            {state.mode === 'items' ? (
              <span className="lg static" title="Точки остальных монстров приглушены">
                <i style={{ '--c': 'var(--muted)' } as CSSProperties} />
                прочие точки приглушены
              </span>
            ) : null}
            <span className="ex-note">
              {state.mode === 'items'
                ? 'свечение — где выгоднее добывать; клик по группе скрывает свечение, пины монстров этого цвета и их точки респауна; карточка монстра вернётся к предмету'
                : state.mode === 'zones'
                  ? 'свечение — плотность точек в зоне; клик по группе скрывает пины локаций и монстров этого цвета и их точки респауна, выбранная карточка закрывается'
                  : 'свечение — плотность и выгода монстров; клик по группе скрывает пины монстров этого цвета и их точки респауна, выбранный спот закрывается'}
            </span>
          </div>
            </>
          ) : null}
        </div>

        {topBar}

        {isCalc ? (
          <div className="ex-calc" id="calc-layer">
            <SpotCalc
              model={model}
              state={spotState}
              setState={setSpotState}
              playerLvl={state.playerLvl}
              defaultLevel={initialLevel}
              onPlayerLvl={handleCalcLvl}
              windowSec={windowSec}
              onWindowSec={setWindowSec}
            />
          </div>
        ) : (
          <>
        <aside
          className="ex-panel ex-left glass"
          id="left"
          aria-label="Список и фильтры"
          hidden={!state.leftOpen}
        >
          <div className="ex-p-head">
            <div>
              <h3 id="left-title">{leftMeta.title}</h3>
              <small id="left-sub">{leftMeta.sub}</small>
            </div>
            <button
              type="button"
              className="ex-x"
              onClick={() => closePanel('left')}
              title="Свернуть список"
              aria-label="Свернуть список"
            >
              ‹
            </button>
          </div>

          <div className="ex-filters">
            <div className="field ex-search">
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="11" cy="11" r="6.5" stroke="currentColor" strokeWidth="1.7" />
                <path d="M16 16l4.2 4.2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              </svg>
              <input
                id="search"
                type="search"
                placeholder={searchPlaceholder}
                autoComplete="off"
                aria-label="Поиск"
                value={searchValue}
                onChange={(e) => handleSearch(e.target.value)}
              />
            </div>

            <div className="ex-fset" id="spots-filters" hidden={state.mode !== 'spots'}>
              <div className="seg ex-metric" id="metric-seg" role="group" aria-label="Метрика рейтинга">
                {METRIC_KEYS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    data-metric={key}
                    className={state.metric === key ? 'on' : undefined}
                    aria-pressed={state.metric === key}
                    onClick={() => handleMetric(key)}
                  >
                    {metricOf(key).label}
                  </button>
                ))}
              </div>
              <div
                className="seg ex-metric ex-damage"
                id="damage-seg"
                role="group"
                aria-label="Режим рейтинга спотов"
              >
                {SPOT_DAMAGE_MODES.map((mode) => (
                  <button
                    key={mode.key}
                    type="button"
                    data-damage={mode.key}
                    className={state.damage === mode.key ? 'on' : undefined}
                    aria-pressed={state.damage === mode.key}
                    title={mode.hint}
                    onClick={() => handleDamage(mode.key)}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
              <div className="ex-range-row">
                <div className="ex-mini ex-lvl-mini">
                  <span>Уровень персонажа</span>
                  <LevelInput
                    value={state.playerLvl}
                    min={minLvl}
                    max={maxLvl}
                    onChange={handlePlayerLvl}
                  />
                </div>
                <label className="ex-mini ex-zone-sel">
                  Локация
                  <select
                    className="select"
                    id="zone-sel"
                    aria-label="Локация"
                    value={state.zone}
                    onChange={(e) => handleZoneChange(e.target.value)}
                  >
                    <option value="">Все локации · {counts.zones}</option>
                    {zoneOptions.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name} · {z.monsters}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            <div className="ex-fset" id="items-filters" hidden={state.mode !== 'items'}>
              <div
                className="seg ex-metric"
                id="item-chips"
                role="group"
                aria-label="Фильтр предметов"
              >
                {ITEM_FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    data-ifilter={f.id}
                    className={state.itemFilter === f.id ? 'on' : undefined}
                    aria-pressed={state.itemFilter === f.id}
                    onClick={() => handleItemFilter(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div
                className="seg ex-metric ex-damage"
                id="item-grades"
                role="group"
                aria-label="Грейд предметов"
              >
                {gradeOptions.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    data-igrade={g.id}
                    className={state.itemGrade === g.id ? 'on' : undefined}
                    aria-pressed={state.itemGrade === g.id}
                    onClick={() => handleItemGrade(g.id)}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
              <span className="ex-hint">
                рейтинг по вкладу в выручку (EV) · {priceNote} · без цены — ¼ NPC (авто)
              </span>
            </div>

            <div className="ex-fset" id="zones-filters" hidden={state.mode !== 'zones'}>
              <div className="chips" id="zone-bands" role="group" aria-label="Полоса уровней">
                {ZONE_BANDS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className={`chip${state.zoneBand === b.id ? ' on' : ''}`}
                    data-band={b.id}
                    aria-pressed={state.zoneBand === b.id}
                    onClick={() => handleZoneBand(b.id)}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
              <span className="ex-hint">
                свечение на карте — плотность точек спавна в зоне; группы уровней — в легенде
              </span>
            </div>
          </div>

          <FarmList
            model={model}
            mode={state.mode}
            metricKey={state.metric}
            playerLvl={state.playerLvl}
            damage={state.damage}
            spotList={spotList}
            itemList={itemList}
            zoneList={zoneList}
            zoneFilter={state.zone}
            effMap={effMap}
            sel={sel}
            listRef={listRef}
            onPickMonster={pickMonsterFromList}
            onPickItem={pickItemFromList}
            onPickZone={pickZoneFromList}
            onResetSpots={resetSpots}
            onResetItems={resetItems}
            onResetZones={resetZones}
            expandedSpots={state.expandedSpots}
            onToggleSpotZone={toggleSpotZone}
            onExpandSpotZone={expandSpotZone}
          />

          <div className="ex-p-foot">
            <span id="left-count">{leftMeta.count}</span>
            <button
              type="button"
              className="wb-link"
              id="left-reset"
              hidden={!hasActiveFilters}
              onClick={handleReset}
            >
              Сбросить
            </button>
          </div>
        </aside>

        <button
          type="button"
          className="ex-reopen ex-reopen-left glass"
          data-panel-open="left"
          hidden={state.leftOpen}
          onClick={() => openPanel('left')}
        >
          <span aria-hidden="true">›</span> Список
        </button>

        <aside
          className="ex-panel ex-right glass"
          id="right"
          aria-label="Карточка"
          hidden={!rightVisible}
        >
          <div className="ex-p-head">
            <div>
              <h3 id="detail-title">{detail.title}</h3>
              <small id="detail-sub">{detail.sub}</small>
            </div>
            <div className="ex-p-actions">
              <button
                type="button"
                className="ex-x"
                onClick={() => closePanel('right')}
                title="Свернуть карточку"
                aria-label="Свернуть карточку"
              >
                ›
              </button>
              <button
                type="button"
                className="ex-x ex-x-close"
                onClick={closeDetails}
                title="Закрыть детали"
                aria-label="Закрыть детали"
              >
                ×
              </button>
            </div>
          </div>
          <div className="ex-detail" id="detail" ref={detailRef}>
            {detail.content}
          </div>
        </aside>

        <button
          type="button"
          className="ex-reopen ex-reopen-right glass"
          data-panel-open="right"
          hidden={sel == null || state.rightOpen}
          onClick={() => openPanel('right')}
        >
          <span aria-hidden="true">‹</span> Детали
        </button>
          </>
        )}
      </div>

      {!isCalc ? (
        <footer className="ex-foot">
          <span>
            Данные карты фарма · {fmt(counts.monsters)} монстров и {fmt(counts.points)} точек
            спавна · цены из базы этой пати, без цены — ¼ NPC (авто)
          </span>
          <span>
            Выручка — ожидание за одно убийство: шанс × количество × цена · Adena по 1 адене ·
            без цены и NPC — 0
          </span>
        </footer>
      ) : null}
    </section>
  )
}
