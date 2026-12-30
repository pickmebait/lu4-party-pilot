/*
 * «Просчитать спот» — вариант C «Секундомер» из мок-апа spot-calc.
 * Монитор с лентой времени, пульт каналов (точек спавна) и диагноз
 * симуляции. Расчёт — в lib/farmSpot.ts, данные — из FarmModel.
 */
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react'
import {
  effectiveSpot,
  fmt,
  fmtCompact,
  fmtDate,
  mergeChest,
  monsterMetricChest,
  pct,
  plural,
  type EffectiveSpot,
  type FarmModel,
  type FarmMonsterModel,
  type MetricKey,
} from '@/lib/farm'
import {
  ROW_COLORS,
  SPOT_DEFAULT_HORIZON_H,
  SPOT_DEFAULT_WINDOW_SEC,
  SPOT_GROUP_MAX,
  SPOT_HORIZON_MAX_H,
  SPOT_HORIZON_MIN_H,
  SPOT_OVERHIT_MAX,
  SPOT_REV_MODES,
  SPOT_WINDOWS,
  defaultSpotState,
  demoRowsForZone,
  fmtMath,
  fmtSec,
  fmtTick,
  makeSpotRow,
  searchSpotMonsters,
  simulateSpot,
  spotGroupBonus,
  spotOverhitMult,
  spotRevPerEff,
  spotTimeline,
  spotXpMult,
  spotZoneInfo,
  type SpotRevMode,
  type SpotRow,
  type SpotSim,
  type SpotState,
} from '@/lib/farmSpot'
import { ChestMark, Icon } from './parts'
import { ZonePicker } from './ZonePicker'

interface SpotCalcProps {
  model: FarmModel
  state: SpotState
  setState: Dispatch<SetStateAction<SpotState>>
  playerLvl: number
  defaultLevel: number
  onPlayerLvl: (level: number) => void
  windowSec: number
  onWindowSec: (sec: number) => void
}

interface NumFieldProps {
  id?: string
  field: string
  rowIndex?: number
  value: number
  min: number
  max: number
  step?: number
  parseMode?: 'int' | 'decimal'
  onCommit: (value: number) => void
  ariaLabel: string
}

/** Числовое поле с локальным черновиком: не мешает стирать и набирать значение. */
function NumField({
  id,
  field,
  rowIndex,
  value,
  min,
  max,
  step,
  parseMode = 'int',
  onCommit,
  ariaLabel,
}: NumFieldProps) {
  const [draft, setDraft] = useState(() => String(value))
  useEffect(() => {
    setDraft(String(value))
  }, [value])

  const handleChange = (raw: string) => {
    setDraft(raw)
    const trimmed = raw.trim()
    if (trimmed === '') return
    const parsed = Number(trimmed.replace(',', '.'))
    if (!Number.isFinite(parsed)) return
    onCommit(Math.min(max, Math.max(min, parsed)))
  }

  return (
    <input
      id={id}
      type="number"
      inputMode={parseMode === 'decimal' ? 'decimal' : 'numeric'}
      min={min}
      max={max}
      step={step ?? 1}
      value={draft}
      data-field={field}
      data-row={rowIndex}
      onChange={(e) => handleChange(e.target.value)}
      onBlur={() => setDraft(String(value))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
      aria-label={ariaLabel}
    />
  )
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

function windowWord(sec: number): string {
  const mins = Math.round(sec / 60)
  return `${mins} ${plural(mins, 'минута', 'минуты', 'минут')}`
}

function rangeMaxFor(row: SpotRow, field: 'resp' | 'kill'): number {
  if (field === 'resp') return Math.max(100, Math.ceil(row.resp / 60) * 60)
  return Math.max(30, Math.ceil(row.kill))
}

function pctFor(value: number, min: number, max: number): number {
  if (max <= min) return 0
  return clamp(((value - min) / (max - min)) * 100, 0, 100)
}

function killLabel(v: number): string {
  return `${fmtMath(v, v % 1 ? 1 : 0)} с`
}

function penaltyBadge(eff: EffectiveSpot, m: FarmMonsterModel, playerLvl: number): ReactNode {
  const parts: string[] = []
  if (eff.xpPct > 0) parts.push(`−${eff.xpPct}% XP`)
  if (eff.lootPct > 0) parts.push(`−${eff.lootPct}% добыча`)
  if (!parts.length) return null
  return (
    <span
      className="sc-pen"
      title={`Штраф за разницу уровней: монстр ${m.lvl}, персонаж ${playerLvl}. Опыт: −${eff.xpPct}%, добыча и адена: −${eff.lootPct}%.`}
    >
      {parts.join(' · ')}
    </span>
  )
}

function verdictFor(
  sim: SpotSim,
  hasRows: boolean,
): { cls: 'respawn' | 'kill' | 'mixed'; label: string; callout: string } {
  if (!hasRows || sim.bottleneck === 'none') {
    return {
      cls: 'mixed',
      label: 'Пульт пуст',
      callout:
        'Добавьте мобов из локации, задайте число точек, респаун и время убийства — лента времени и диагноз пересчитаются сразу.',
    }
  }
  if (sim.bottleneck === 'respawn') {
    return {
      cls: 'respawn',
      label: 'Узкое место — респаун',
      callout: `Добавьте ещё 1–2 точки спавна или выберите моба с меньшим респауном: простой ${fmtMath(sim.waitPct, 1)}% времени сейчас съедает темп.`,
    }
  }
  if (sim.bottleneck === 'kill') {
    return {
      cls: 'kill',
      label: 'Узкое место — убийство',
      callout: `Точки почти не простаивают. Можно убрать лишних мобов или сократить время убийства — игрок занят ${fmtMath(sim.busyPct, 1)}% времени.`,
    }
  }
  return {
    cls: 'mixed',
    label: 'Респаун и бой сбалансированы',
    callout: `Респаун почти совпадает со временем убийства: простой ${fmtMath(sim.waitPct, 1)}% времени. Состав собран ровно.`,
  }
}

export function SpotCalc({
  model,
  state,
  setState,
  playerLvl,
  defaultLevel,
  onPlayerLvl,
  windowSec,
  onWindowSec,
}: SpotCalcProps) {
  const [trayOpen, setTrayOpen] = useState(false)
  const [trayQuery, setTrayQuery] = useState('')
  const trayInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!trayOpen) return
    const id = requestAnimationFrame(() => trayInputRef.current?.focus())
    return () => cancelAnimationFrame(id)
  }, [trayOpen])

  const horizonH = clamp(
    Math.round(state.horizonH || SPOT_DEFAULT_HORIZON_H),
    SPOT_HORIZON_MIN_H,
    SPOT_HORIZON_MAX_H,
  )
  const horizonSec = horizonH * 3600
  const revMode: SpotRevMode =
    state.revMode === 'drop' || state.revMode === 'spoil' || state.revMode === 'both'
      ? state.revMode
      : 'both'
  const group = clamp(Math.round(Number(state.group) || 1), 1, SPOT_GROUP_MAX)
  const premium = Boolean(state.premium)
  const overhitPct = clamp(Math.round(Number(state.overhitPct) || 0), 0, SPOT_OVERHIT_MAX)
  const overhitMult = spotOverhitMult(overhitPct)
  const groupXpMult = spotXpMult(group, premium)
  const groupBonus = spotGroupBonus(group)
  const revLabel = SPOT_REV_MODES.find((m) => m.key === revMode)?.label ?? 'Дроп + спойл'
  const zone = useMemo(() => spotZoneInfo(model, state.zoneId), [model, state.zoneId])
  const sim = useMemo(
    () =>
      simulateSpot(model, state.rows, playerLvl, horizonSec, {
        revMode,
        group,
        premium,
        overhitPct,
      }),
    [model, state.rows, playerLvl, horizonSec, revMode, group, premium, overhitPct],
  )
  const windowSecCurrent = SPOT_WINDOWS.some((w) => w.sec === windowSec)
    ? windowSec
    : SPOT_DEFAULT_WINDOW_SEC
  const timeline = useMemo(
    () => spotTimeline(model, state.rows, Math.min(windowSecCurrent, horizonSec)),
    [model, state.rows, windowSecCurrent, horizonSec],
  )
  const traySearching = trayQuery.trim().length > 0
  const trayList = useMemo(
    () => searchSpotMonsters(model, state.zoneId, trayQuery),
    [model, state.zoneId, trayQuery],
  )
  const verdict = verdictFor(sim, state.rows.length > 0)

  const levels = model.data.counts.levels
  const mobs = state.rows.reduce((sum, r) => sum + r.count, 0)
  const priceDate = fmtDate(model.pricesUpdatedAt)
  const revKey: MetricKey =
    revMode === 'drop' ? 'drop' : revMode === 'spoil' ? 'spoil' : 'total'
  const revChest = mergeChest(
    ...state.rows.map((row) => {
      const m = model.monsterById.get(row.id)
      return m ? monsterMetricChest(m, revKey) : null
    }),
  )

  /* -------------------------------------------------------------- действия */

  function setHorizon(value: number) {
    const next = clamp(Math.round(value), SPOT_HORIZON_MIN_H, SPOT_HORIZON_MAX_H)
    setState((prev) => (prev.horizonH === next ? prev : { ...prev, horizonH: next }))
  }

  function setRevMode(mode: SpotRevMode) {
    setState((prev) => (prev.revMode === mode ? prev : { ...prev, revMode: mode }))
  }

  function setGroup(value: number) {
    const next = clamp(Math.round(value), 1, SPOT_GROUP_MAX)
    if (!Number.isFinite(next)) return
    setState((prev) => (prev.group === next ? prev : { ...prev, group: next }))
  }

  function setPremium(value: boolean) {
    setState((prev) => (prev.premium === value ? prev : { ...prev, premium: value }))
  }

  function setOverhit(value: number) {
    const next = clamp(Math.round(Number(value) || 0), 0, SPOT_OVERHIT_MAX)
    if (!Number.isFinite(next)) return
    setState((prev) => (prev.overhitPct === next ? prev : { ...prev, overhitPct: next }))
  }

  function patchRow(index: number, make: (row: SpotRow) => SpotRow) {
    setState((prev) => ({
      ...prev,
      rows: prev.rows.map((r, i) => (i === index ? make(r) : r)),
    }))
  }

  function setCount(index: number, value: number) {
    const count = clamp(Math.round(value), 1, 99)
    patchRow(index, (r) => (r.count === count ? r : { ...r, count }))
  }

  function setResp(index: number, value: number) {
    const resp = clamp(Math.round(value), 1, 7200)
    patchRow(index, (r) => {
      // Ручная правка респауна снимает флаг оценки у мобов без данных.
      const est = false
      if (r.resp === resp && r.est === est) return r
      return { ...r, resp, est }
    })
  }

  function setKill(index: number, value: number, fromSlider: boolean) {
    const kill = clamp(fromSlider ? Math.round(value * 2) / 2 : Math.round(value * 10) / 10, 1, 300)
    patchRow(index, (r) => (r.kill === kill ? r : { ...r, kill }))
  }

  function stepCount(index: number, delta: number) {
    setState((prev) => {
      const row = prev.rows[index]
      if (!row) return prev
      const count = clamp(row.count + delta, 1, 99)
      if (count === row.count) return prev
      return {
        ...prev,
        rows: prev.rows.map((r, i) => (i === index ? { ...r, count } : r)),
      }
    })
  }

  function removeRow(index: number) {
    setState((prev) => ({ ...prev, rows: prev.rows.filter((_, i) => i !== index) }))
  }

  function addMonster(id: number) {
    const m = model.monsterById.get(id)
    if (!m) return
    setState((prev) => {
      const index = prev.rows.findIndex((r) => r.id === id)
      if (index >= 0) {
        if (prev.rows[index].count >= 99) return prev
        return {
          ...prev,
          rows: prev.rows.map((r, i) =>
            i === index ? { ...r, count: Math.min(99, r.count + 1) } : r,
          ),
        }
      }
      return { ...prev, rows: [...prev.rows, makeSpotRow(m)] }
    })
  }

  function handleZoneChange(zoneId: string) {
    if (!model.zoneById.has(zoneId)) return
    setState((prev) => ({
      ...prev,
      zoneId,
      rows: demoRowsForZone(model, zoneId),
    }))
    setTrayQuery('')
  }

  function handleReset() {
    setState(defaultSpotState(model, defaultLevel))
    onPlayerLvl(defaultLevel)
    onWindowSec(SPOT_DEFAULT_WINDOW_SEC)
    setTrayOpen(false)
    setTrayQuery('')
  }

  /* --------------------------------------------------------------- монитор */

  const tl = timeline
  const waitSec = tl.events
    .filter((e) => e.type === 'wait')
    .reduce((sum, e) => sum + e.seconds, 0)
  const timelineKills = tl.events.filter((e) => e.type === 'kill' && !e.partial).length

  const timelineSegs = tl.events.map((e, idx) => {
    const w = Math.max(0, (e.seconds / windowSecCurrent) * 100)
    if (e.type === 'wait') {
      const label = w >= 5 ? `${fmtMath(e.seconds, e.seconds >= 10 ? 0 : 1)} с` : ''
      return (
        <span
          key={`w:${idx}`}
          className="sc-seg wait"
          style={{ width: `${w.toFixed(3)}%` }}
          title={`Ожидание респауна · ${fmtMath(e.seconds, 1)} с`}
        >
          {label}
        </span>
      )
    }
    const rc = ROW_COLORS[(e.row ?? 0) % ROW_COLORS.length]
    const label = w >= 5 ? `${fmtMath(e.seconds, e.seconds % 1 ? 1 : 0)}с` : ''
    const title = `${e.monster?.name ?? ''} · ${fmtMath(e.kill ?? 0, (e.kill ?? 0) % 1 ? 1 : 0)} с${e.partial ? ' (часть убийства)' : ''}`
    return (
      <span
        key={`k:${idx}`}
        className={`sc-seg kill${e.partial ? ' partial' : ''}`}
        style={{ width: `${w.toFixed(3)}%`, '--rc': rc } as CSSProperties}
        title={title}
      >
        {label}
      </span>
    )
  })
  if (!state.rows.length) {
    timelineSegs.length = 0
  }

  const tickN = SPOT_WINDOWS.find((w) => w.sec === windowSecCurrent)?.tickN ?? 4
  const ticks = Array.from({ length: tickN + 1 }, (_, i) => (
    <span key={i}>{fmtTick((windowSecCurrent * i) / tickN, windowSecCurrent)}</span>
  ))

  /* ---------------------------------------------------------------- диагноз */

  const busy = clamp(sim.busyPct, 0, 100)
  const wait = clamp(sim.waitPct, 0, 100)
  const cycle = sim.killsPerHour > 0 ? 3600 / sim.killsPerHour : 0
  const waitPerKill =
    sim.killsPerHour > 0 ? ((3600 * sim.waitPct) / 100) / sim.killsPerHour : 0
  const xpPerHour = sim.xpPerHour
  const revPerHour = sim.revPerHour
  const xpMultTitle =
    group === 1
      ? `Соло: 100% опыта${premium ? ' · премиум ×1,5' : ''}`
      : `Группа ${group}: бонус ${Math.round(groupBonus * 100)}% делится на ${group} участников — каждому ${fmtMath((groupBonus / group) * 100, 1)}%${premium ? ' · премиум ×1,5' : ''}`
  const overhitTitle =
    overhitPct > 0
      ? `Оверхит ${overhitPct}% мобов: +25% опыта за каждого, множитель опыта ×${fmtMath(overhitMult, 3)}`
      : 'Оверхит выключен: 0% мобов. Укажите долю мобов, убиваемых оверхитом (+25% опыта за каждого)'

  return (
    <div className="sc-wrap">
      <section className="sc-bar" aria-label="Параметры расчёта">
        <div className="sc-bar-top">
          <div className="sc-bar-loc">
            <span className="sc-cap" id="sc-zone-cap">
              Локация спота
            </span>
            <ZonePicker model={model} value={state.zoneId} onChange={handleZoneChange} />
          </div>

          <div className="sc-bar-facts">
            <span className="sc-fact">
              <b>{zone.list.length}</b> {plural(zone.list.length, 'монстр', 'монстра', 'монстров')}
            </span>
            <span className="sc-fact">
              ур. <b>{zone.lvlMin}–{zone.lvlMax}</b>
            </span>
            <span className="sc-fact">
              респаун известен у <b>{zone.knownResp}/{zone.list.length}</b>
            </span>
            <span className="sc-fact hint">
              {zone.zone?.hint || ''} · {fmt(zone.zone?.pts ?? 0)}{' '}
              {plural(zone.zone?.pts ?? 0, 'точка', 'точки', 'точек')} спавна
            </span>
          </div>

          <button
            type="button"
            className="btn ghost sc-reset"
            id="sc-reset"
            title="Вернуть демонстрационный спот"
            aria-label="Сбросить параметры спота"
            onClick={handleReset}
          >
            ↺ <span className="sc-reset-txt">Сбросить</span>
          </button>
        </div>

        <div className="sc-bar-bottom">
          <div className="sc-bar-controls">
            <div className="sc-bar-lvl">
              <span className="sc-cap">Уровень персонажа</span>
              <div className="sc-lvl">
                <button
                  type="button"
                  onClick={() => onPlayerLvl(playerLvl - 1)}
                  disabled={playerLvl <= levels.min}
                  aria-label="Уровень на 1 меньше"
                >
                  −
                </button>
                <NumField
                  id="sc-lvl-input"
                  field="lvl"
                  value={playerLvl}
                  min={levels.min}
                  max={levels.max}
                  parseMode="int"
                  onCommit={(v) => onPlayerLvl(Math.round(v))}
                  ariaLabel="Уровень персонажа"
                />
                <button
                  type="button"
                  onClick={() => onPlayerLvl(playerLvl + 1)}
                  disabled={playerLvl >= levels.max}
                  aria-label="Уровень на 1 больше"
                >
                  +
                </button>
              </div>
            </div>

            <div className="sc-param sc-param-group">
              <span className="sc-cap sc-param-cap">
                <span>Группа</span>
                <output
                  htmlFor="sc-group"
                  data-out="xp-mult"
                  id="sc-xp-mult"
                  className="sc-mod-val"
                  title={xpMultTitle}
                >
                  ×{fmtMath(groupXpMult, 2)} XP
                </output>
              </span>
              <select
                id="sc-group"
                className="select sc-group-sel"
                value={group}
                aria-label="Размер группы"
                title={xpMultTitle}
                onChange={(e) => setGroup(Number(e.target.value))}
              >
                <option value={1}>Соло</option>
                {Array.from({ length: SPOT_GROUP_MAX - 1 }, (_, i) => i + 2).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>

            <div className="sc-param sc-param-prem">
              <span className="sc-cap">Премиум</span>
              <button
                type="button"
                id="sc-premium"
                className={`sc-prem${premium ? ' on' : ''}`}
                role="switch"
                aria-checked={premium}
                aria-label="Премиум-аккаунт: опыт ×1,5"
                title="Премиум-аккаунт: опыт ×1,5"
                onClick={() => setPremium(!premium)}
              >
                <i aria-hidden="true" />
                <span>{premium ? 'включён' : 'выключен'}</span>
                <b>×1,5</b>
              </button>
            </div>

            <div className="sc-param sc-param-overhit">
              <span className="sc-cap sc-param-cap" title={overhitTitle}>
                <span>Оверхит</span>
                <output
                  htmlFor="sc-overhit"
                  data-out="overhit-mult"
                  id="sc-overhit-mult"
                  className="sc-mod-val"
                  title={overhitTitle}
                >
                  ×{fmtMath(overhitMult, 3)} XP
                </output>
              </span>
              <div className="sc-slider sc-overhit">
                <input
                  id="sc-overhit"
                  type="range"
                  className="range"
                  min={0}
                  max={SPOT_OVERHIT_MAX}
                  step={1}
                  value={overhitPct}
                  style={
                    {
                      '--pct': `${pctFor(overhitPct, 0, SPOT_OVERHIT_MAX).toFixed(1)}%`,
                    } as CSSProperties
                  }
                  aria-label="Оверхит: доля оверхиченных мобов, процентов"
                  aria-valuetext={`${overhitPct}% мобов`}
                  title={overhitTitle}
                  onChange={(e) => setOverhit(Number(e.target.value))}
                />
                <label className="sc-num sc-overhit-num" title={overhitTitle}>
                  <NumField
                    field="overhit"
                    value={overhitPct}
                    min={0}
                    max={SPOT_OVERHIT_MAX}
                    parseMode="int"
                    onCommit={setOverhit}
                    ariaLabel="Оверхит: доля оверхиченных мобов, процентов"
                  />
                  <span>%</span>
                </label>
              </div>
            </div>

            <div className="sc-param sc-param-rev">
              <span className="sc-cap">Выручка</span>
              <div
                className="seg sc-rev-seg"
                id="sc-rev-seg"
                role="group"
                aria-label="Что входит в выручку"
              >
                {SPOT_REV_MODES.map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    data-rev={m.key}
                    data-metric={m.key === 'both' ? 'total' : m.key}
                    className={revMode === m.key ? 'on' : undefined}
                    aria-pressed={revMode === m.key}
                    title={m.hint}
                    onClick={() => setRevMode(m.key)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="sc-bar-horizon">
            <span className="sc-cap sc-horizon-cap">
              <span>Горизонт симуляции</span>
              <span className="sc-horizon-range">1–24 ч</span>
            </span>
            <div className="sc-horizon">
              <input
                id="sc-horizon"
                type="range"
                className="range"
                min={SPOT_HORIZON_MIN_H}
                max={SPOT_HORIZON_MAX_H}
                step={1}
                value={horizonH}
                style={
                  {
                    '--pct': `${pctFor(horizonH, SPOT_HORIZON_MIN_H, SPOT_HORIZON_MAX_H).toFixed(1)}%`,
                  } as CSSProperties
                }
                aria-label="Горизонт симуляции, часов"
                aria-valuetext={`${horizonH} ${plural(horizonH, 'час', 'часа', 'часов')}`}
                onChange={(e) => setHorizon(Number(e.target.value))}
              />
              <output htmlFor="sc-horizon" data-out="horizon" className="sc-horizon-val">
                {horizonH} ч
              </output>
            </div>
          </div>
        </div>
      </section>

      <section className="sc-monitor" id="sc-monitor" aria-label="Показания секундомера">
        <div className="sc-mon-inner">
          <div className="sc-mon-top">
            <div>
              <div className="sc-mon-title">
                <span className="sc-live">
                  <i />
                  симуляция {horizonH} ч
                </span>
                <span className="sc-mon-zone">
                  {zone.zone?.name || '—'} · ур. персонажа {playerLvl} · {mobs}{' '}
                  {plural(mobs, 'моб', 'моба', 'мобов')} в {state.rows.length}{' '}
                  {plural(state.rows.length, 'канале', 'каналах', 'каналах')}
                </span>
              </div>
              <p className="sc-mon-kicker">
                {verdict.label}: игрок в бою <b>{fmtMath(sim.busyPct, 1)}%</b> времени, ждёт респаун{' '}
                <b>{fmtMath(sim.waitPct, 1)}%</b>. Лента ниже показывает первые{' '}
                {windowWord(windowSecCurrent)} этого цикла.
              </p>
            </div>
            <div className="sc-readouts">
              <div
                className="sc-ro xp"
                title={`${fmt(xpPerHour)} XP в час${overhitPct > 0 ? ` · оверхит ${overhitPct}% (×${fmtMath(overhitMult, 3)})` : ''}`}
              >
                <div className="sc-ro-cap">
                  <span className="sc-xp-badge">XP</span> опыт в час
                </div>
                <div className="sc-ro-val">
                  {fmtCompact(xpPerHour)}
                  <small> XP</small>
                </div>
                <div className="sc-ro-sub">
                  <b>{fmt(xpPerHour)}</b> XP/ч
                </div>
              </div>
              <div className="sc-ro rev" title={`${revLabel}: ${fmt(revPerHour)} адены в час`}>
                <div className="sc-ro-cap">
                  <span className="sc-money-badge">A</span> выручка в час
                </div>
                <div className="sc-ro-val">
                  {fmtCompact(revPerHour)}
                  <small> адены</small>
                  <ChestMark mark={revChest} />
                </div>
                <div className="sc-ro-sub">
                  <b>{fmt(revPerHour)}</b> адены/ч
                </div>
              </div>
              <div className="sc-ro kills">
                <div className="sc-ro-cap">⚔ убийств в час</div>
                <div className="sc-ro-val">
                  {fmt(Math.round(sim.killsPerHour))}
                  <small>/ч</small>
                </div>
                <div className="sc-ro-sub">
                  <b>{fmt(Math.round(sim.revPerKill))}</b> выручки за убийство
                  <ChestMark mark={revChest} />
                </div>
              </div>
            </div>
          </div>

          <div className="sc-time">
            <div className="sc-time-head">
              <div className="sc-time-title">
                <span className="eyebrow">Лента времени</span>
                <span className="sc-time-sub">
                  окно {windowWord(windowSecCurrent)} после старта · все точки готовы · цвет = канал
                </span>
              </div>
              <div className="sc-windows" role="group" aria-label="Длительность окна ленты">
                {SPOT_WINDOWS.map((w) => (
                  <button
                    key={w.sec}
                    type="button"
                    data-window={w.sec}
                    className={w.sec === windowSecCurrent ? 'on' : undefined}
                    aria-pressed={w.sec === windowSecCurrent}
                    onClick={() => onWindowSec(w.sec)}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
            </div>
            <div
              className="sc-timeline"
              role="img"
              aria-label={`Лента времени: ${timelineKills} убийств и ${fmtMath(waitSec, 1)} секунд ожидания за окно`}
            >
              {state.rows.length ? (
                timelineSegs
              ) : (
                <div className="sc-tl-empty">Лента появится, когда на пульте будет хотя бы один канал</div>
              )}
              {state.rows.length ? <i className="sc-playhead" /> : null}
            </div>
            <div className="sc-ticks">{ticks}</div>
            <div className="sc-time-legend">
              {state.rows.map((r, i) => {
                const m = model.monsterById.get(r.id)
                return (
                  <span key={r.id} className="sc-tl-key">
                    <i style={{ '--c': ROW_COLORS[i % ROW_COLORS.length] } as CSSProperties} />
                    {m?.name || `#${r.id}`}
                  </span>
                )
              })}
              <span className="sc-tl-key">
                <i className="wait-key" />
                ожидание респауна
              </span>
              <span className="sc-tl-sum">
                за окно: <b>{timelineKills}</b> {plural(timelineKills, 'убийство', 'убийства', 'убийств')} ·
                простой <b>{fmtMath(waitSec, 1)} с</b> · оверхит <b>{overhitPct}%</b> (×
                {fmtMath(overhitMult, 3)})
              </span>
            </div>
          </div>
        </div>
      </section>

      <div className="sc-lower">
        <section className="sc-rack" aria-label="Каналы спота">
          <header className="sc-rack-head">
            <div>
              <span className="eyebrow">Пульт состава</span>
              <h2>
                Каналы спота{' '}
                <span id="sc-rack-count">
                  {state.rows.length} {plural(state.rows.length, 'канал', 'канала', 'каналов')} ·{' '}
                  {mobs} {plural(mobs, 'моб', 'моба', 'мобов')}
                </span>
              </h2>
            </div>
            <button
              type="button"
              className="btn accent sc-tray-toggle"
              id="sc-tray-toggle"
              aria-expanded={trayOpen}
              aria-controls="sc-tray"
              onClick={() => setTrayOpen((open) => !open)}
            >
              {trayOpen ? '− Скрыть каталог' : '＋ Добавить моба'}
            </button>
          </header>

          <div className="sc-tray" id="sc-tray" hidden={!trayOpen}>
            <div className="sc-tray-top">
              <label className="field sc-tray-search">
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <circle cx="11" cy="11" r="6.5" stroke="currentColor" strokeWidth="1.7" />
                  <path
                    d="M16 16l4.2 4.2"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                  />
                </svg>
                <input
                  ref={trayInputRef}
                  id="sc-tray-search"
                  type="search"
                  placeholder="Поиск моба: в локации или по всем локациям — Warden, Orc, 21112…"
                  autoComplete="off"
                  aria-label="Поиск монстра в выбранной локации или по всем локациям"
                  value={trayQuery}
                  onChange={(e) => setTrayQuery(e.target.value)}
                />
              </label>
              <span className="sc-tray-hint">
                {traySearching
                  ? `Поиск по всем локациям: ${trayList.length} ${plural(trayList.length, 'монстр', 'монстра', 'монстров')} · клик добавляет канал`
                  : `Мобы локации ${zone.zone?.name || '—'} · клик добавляет канал`}
              </span>
            </div>
            <div className="sc-tray-list" id="sc-tray-list">
              {trayList.length ? (
                trayList.map((m) => {
                  const c = state.rows.find((r) => r.id === m.id)?.count ?? 0
                  const mZone = model.zoneById.get(m.zone)?.name || m.zone
                  const showZone = traySearching && m.zone !== state.zoneId
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className={`sc-tray-item${c ? ' in' : ''}`}
                      data-add={m.id}
                      title={`${c ? 'Добавить ещё точку' : 'Добавить канал'}: ${m.name}${
                        showZone ? ` · ${mZone}` : ''
                      }`}
                      onClick={() => addMonster(m.id)}
                    >
                      <Icon icon={m.icon} name={m.name} cls="ico small" />
                      <span className="sc-tray-info">
                        <b>{m.name}</b>
                        <small title={showZone ? mZone : undefined}>
                          {showZone ? `${mZone} · ` : ''}ур. {m.lvl} · {fmt(m.xp)} XP ·{' '}
                          {m.respSec != null ? `респ. ${fmtSec(m.respSec)}` : 'респ. н/д'}
                        </small>
                      </span>
                      <span className="sc-tray-side">
                        {c ? <em>×{c}</em> : null}
                        <i className="sc-tray-plus" aria-hidden="true">
                          +
                        </i>
                      </span>
                    </button>
                  )
                })
              ) : (
                <div className="empty sc-tray-empty">
                  <b>Ничего не найдено</b>
                  <p>
                    {traySearching
                      ? `Во всех локациях нет мобов по запросу «${trayQuery}».`
                      : 'В выбранной локации нет монстров.'}
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="sc-channels" id="sc-channels">
            {!state.rows.length ? (
              <div className="empty sc-ch-empty">
                <b>На пульте пока нет каналов</b>
                <p>
                  Добавьте мобов из локации, задайте число точек, респаун и время убийства — лента
                  времени и диагноз пересчитаются сразу.
                </p>
                <button
                  type="button"
                  className="btn accent"
                  data-open-tray
                  onClick={() => setTrayOpen(true)}
                >
                  ＋ Добавить первого моба
                </button>
              </div>
            ) : (
              state.rows.map((row, i) => {
                const m = model.monsterById.get(row.id)
                if (!m) return null
                const res = sim.rows[i]
                const eff = res?.eff ?? effectiveSpot(m, playerLvl)
                const rc = ROW_COLORS[i % ROW_COLORS.length]
                const respMax = rangeMaxFor(row, 'resp')
                const killMax = rangeMaxFor(row, 'kill')
                const est = m.respSec == null && row.est
                const xpKill = res?.xpPerKill ?? eff.xp * groupXpMult * overhitMult
                const revKill = res?.revPerKill ?? spotRevPerEff(eff, revMode)
                const respTitle = est
                  ? 'Респаун не указан в данных — используется оценка 30 с. Измените значение вручную.'
                  : m.resp || ''
                const rowChest = monsterMetricChest(m, revKey)
                return (
                  <article
                    key={`${row.id}:${i}`}
                    className="sc-ch"
                    data-row={i}
                    data-id={m.id}
                    style={{ '--rc': rc } as CSSProperties}
                  >
                    <div className="sc-ch-head">
                      <span className="sc-ch-idx">{String(i + 1).padStart(2, '0')}</span>
                      <Icon icon={m.icon} name={m.name} cls="ico small" />
                      <div className="sc-ch-id">
                        <b>
                          <span>{m.name}</span>
                          {penaltyBadge(eff, m, playerLvl)}
                        </b>
                        <small>
                          ур. {m.lvl} · {m.race} · {fmt(xpKill)} XP · {fmt(revKill)} выручки за
                          убийство
                          <ChestMark mark={rowChest} />
                        </small>
                      </div>
                      <div className="sc-ch-res">
                        <div>
                          <span>убийств/ч</span>
                          <b data-out="kills">{fmtMath(res?.killsPerHour ?? 0, 1)}</b>
                        </div>
                        <div className="r-xp">
                          <span>XP/ч</span>
                          <b data-out="xp">{fmtCompact(res?.xpPerHour ?? 0)}</b>
                        </div>
                        <div className="r-rev">
                          <span>выручка/ч</span>
                          <b data-out="rev">
                            {fmtCompact(res?.revPerHour ?? 0)}
                            <ChestMark mark={rowChest} />
                          </b>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="sc-ch-x"
                        data-del={i}
                        aria-label={`Убрать канал ${m.name}`}
                        title="Убрать канал"
                        onClick={() => removeRow(i)}
                      >
                        ×
                      </button>
                    </div>

                    <div className="sc-ch-controls">
                      <div className="sc-ctl">
                        <span className="sc-ctl-cap">Точек спавна</span>
                        <div className="sc-count">
                          <button
                            type="button"
                            data-step="-1"
                            data-row={i}
                            aria-label="Меньше точек"
                            disabled={row.count <= 1}
                            onClick={() => stepCount(i, -1)}
                          >
                            −
                          </button>
                          <NumField
                            field="count"
                            rowIndex={i}
                            value={row.count}
                            min={1}
                            max={99}
                            parseMode="int"
                            onCommit={(v) => setCount(i, v)}
                            ariaLabel={`Количество точек: ${m.name}`}
                          />
                          <button
                            type="button"
                            data-step="1"
                            data-row={i}
                            aria-label="Больше точек"
                            disabled={row.count >= 99}
                            onClick={() => stepCount(i, 1)}
                          >
                            +
                          </button>
                        </div>
                      </div>

                      <div className="sc-ctl">
                        <span className="sc-ctl-cap">
                          <span>Респаун</span>
                          <output data-out="respLabel">{fmtSec(row.resp)}</output>
                        </span>
                        <div className="sc-slider">
                          <input
                            type="range"
                            className="range"
                            data-range="resp"
                            data-row={i}
                            min={1}
                            max={respMax}
                            step={1}
                            value={row.resp}
                            style={{ '--pct': `${pctFor(row.resp, 1, respMax).toFixed(1)}%` } as CSSProperties}
                            aria-label={`Респаун, секунд: ${m.name}`}
                            onChange={(e) => setResp(i, Number(e.target.value))}
                          />
                          <label className={`sc-num${est ? ' est' : ''}`} title={respTitle}>
                            <NumField
                              field="resp"
                              rowIndex={i}
                              value={row.resp}
                              min={1}
                              max={7200}
                              parseMode="int"
                              onCommit={(v) => setResp(i, v)}
                              ariaLabel={`Респаун, секунд: ${m.name}`}
                            />
                            <span>с</span>
                          </label>
                        </div>
                      </div>

                      <div className="sc-ctl">
                        <span className="sc-ctl-cap">
                          <span>Убийство</span>
                          <output data-out="killLabel">{killLabel(row.kill)}</output>
                        </span>
                        <div className="sc-slider">
                          <input
                            type="range"
                            className="range"
                            data-range="kill"
                            data-row={i}
                            min={1}
                            max={killMax}
                            step={0.5}
                            value={row.kill}
                            style={{ '--pct': `${pctFor(row.kill, 1, killMax).toFixed(1)}%` } as CSSProperties}
                            aria-label={`Время убийства, секунд: ${m.name}`}
                            onChange={(e) => setKill(i, Number(e.target.value), true)}
                          />
                          <label className="sc-num">
                            <NumField
                              field="kill"
                              rowIndex={i}
                              value={row.kill}
                              min={1}
                              max={300}
                              step={0.5}
                              parseMode="decimal"
                              onCommit={(v) => setKill(i, v, false)}
                              ariaLabel={`Время убийства, секунд: ${m.name}`}
                            />
                            <span>с</span>
                          </label>
                        </div>
                      </div>
                    </div>
                  </article>
                )
              })
            )}
          </div>
        </section>

        <aside className="sc-side" aria-label="Диагноз и вклад каналов">
          <div className="sc-diag">
            <div className="sc-diag-head">
              <div>
                <span className="eyebrow">Диагноз симуляции</span>
                <h2>Что ограничивает темп</h2>
              </div>
              <span className={`sc-verdict ${verdict.cls}`}>{verdict.label}</span>
            </div>
            <div className="sc-gauge-wrap">
              <div className="sc-gauge">
                <div className="sc-gauge-big">
                  <b>{fmtMath(sim.busyPct, 1)}%</b>
                  <span>времени игрок в бою</span>
                </div>
                <div
                  className="sc-gauge-bar"
                  role="img"
                  aria-label={`Бой ${fmtMath(busy, 1)} процента, ожидание ${fmtMath(wait, 1)} процента`}
                >
                  <i className="fight" style={{ width: `${busy}%` }} />
                  <i className="wait" style={{ width: `${wait}%` }} />
                </div>
                <div className="sc-gauge-legend">
                  <span>
                    <i className="fight-key" /> бой <b>{fmtMath(sim.busyPct, 1)}%</b>
                  </span>
                  <span>
                    <i className="wait-key" /> ожидание <b>{fmtMath(sim.waitPct, 1)}%</b>
                  </span>
                </div>
                <div className="sc-facts">
                  <div>
                    <span>Средний такт</span>
                    <b>{cycle > 0 ? `${fmtMath(cycle, 1)} с` : '—'}</b>
                  </div>
                  <div>
                    <span>Простой на моба</span>
                    <b>{sim.killsPerHour > 0 ? `${fmtMath(waitPerKill, 1)} с` : '—'}</b>
                  </div>
                  <div>
                    <span>Мобов в споте</span>
                    <b>
                      {mobs} {plural(mobs, 'моб', 'моба', 'мобов')}
                    </b>
                  </div>
                  <div>
                    <span>Выручка за убийство</span>
                    <b>
                      {fmtCompact(sim.revPerKill)}
                      <ChestMark mark={revChest} />
                    </b>
                  </div>
                </div>
              </div>
              <div className="sc-callout">
                <span>Что сделать</span>
                <p>{verdict.callout}</p>
              </div>
            </div>

            <div className="sc-diag-col">
              <div className="sc-share sc-share-wrap" data-rev={revMode}>
                <div className="sc-share-cap">
                  <span>Вклад</span>
                  <span>опыт · выручка</span>
                </div>
                {sim.rows.length ? (
                  sim.rows.map((r, i) => {
                    const rc = ROW_COLORS[i % ROW_COLORS.length]
                    const xpPct = r.xpShare * 100
                    const revPct = r.revShare * 100
                    const rowChest = monsterMetricChest(r.monster, revKey)
                    return (
                      <div
                        key={`${r.id}:${i}`}
                        className="sc-srow"
                        data-row={i}
                        style={{ '--rc': rc } as CSSProperties}
                      >
                        <span className="sc-srow-dot" />
                        <div className="sc-srow-main">
                          <div className="sc-srow-name">
                            <span>{r.monster.name}</span>
                            <em>×{r.count}</em>
                          </div>
                          <div className="sc-srow-line xp">
                            <span className="sc-srow-k">опыт</span>
                            <div className="sc-srow-bar">
                              <i
                                data-out="xp-bar"
                                style={{ width: `${xpPct.toFixed(1)}%` }}
                              />
                            </div>
                            <span className="sc-srow-p" data-out="xp-share">
                              {Math.round(xpPct)}%
                            </span>
                            <b className="sc-srow-num" data-out="xp-val">
                              {fmtCompact(r.xpPerHour)}
                            </b>
                          </div>
                          <div className="sc-srow-line rev">
                            <span className="sc-srow-k">выручка</span>
                            <div className="sc-srow-bar">
                              <i
                                data-out="rev-bar"
                                style={{ width: `${revPct.toFixed(1)}%` }}
                              />
                            </div>
                            <span className="sc-srow-p" data-out="rev-share">
                              {Math.round(revPct)}%
                            </span>
                            <b className="sc-srow-num" data-out="rev-val">
                              {fmtCompact(r.revPerHour)}
                              <ChestMark mark={rowChest} />
                            </b>
                          </div>
                        </div>
                      </div>
                    )
                  })
                ) : (
                  <div className="sc-share-empty">
                    Добавьте мобов на пульт — здесь появится вклад каждого канала в общий опыт и
                    выручку.
                  </div>
                )}
              </div>

              <div className="sc-cov" aria-label="Покрытие ценами рынка">
                <div className="sc-cov-cap">
                  <span>Покрытие ценами рынка</span>
                  <span>дроп · спойл</span>
                </div>
                {state.rows.length ? (
                  state.rows.map((row, i) => {
                    const m = model.monsterById.get(row.id)
                    if (!m) return null
                    const rc = ROW_COLORS[i % ROW_COLORS.length]
                    const covPct = m.lootN ? clamp(m.cov * 100, 0, 100) : 0
                    const covTitle = m.lootN
                      ? `${m.pricedN} из ${m.lootN} позиций дропа и спойла покрыты ценой продажи (не архив) или выбранным сундучком · авто ¼ NPC не учитывается · непокрытые учтены как 0`
                      : 'в данных у монстра нет дропа и спойла'
                    return (
                      <div
                        key={`cov:${row.id}:${i}`}
                        className="sc-covrow"
                        data-row={i}
                        data-id={m.id}
                        style={{ '--rc': rc } as CSSProperties}
                      >
                        <span className="sc-srow-dot" />
                        <div className="sc-cov-main">
                          <div className="sc-cov-top">
                            <span className="sc-cov-name">{m.name}</span>
                            <b data-out="cov">{m.lootN ? pct(m.cov, 0) : '—'}</b>
                          </div>
                          <div
                            className="meter drop"
                            role="img"
                            aria-label={`Покрытие ценами рынка: ${m.lootN ? pct(m.cov, 0) : 'нет данных'}`}
                          >
                            <i data-out="cov-bar" style={{ width: `${covPct.toFixed(1)}%` }} />
                          </div>
                          <small data-out="cov-text">{covTitle}</small>
                        </div>
                      </div>
                    )
                  })
                ) : (
                  <div className="sc-cov-empty">
                    Добавьте мобов на пульт — здесь появится покрытие ценами рынка для каждого
                    выбранного монстра.
                  </div>
                )}
              </div>
            </div>

            <div className="sc-diag-foot">
              <span>
                горизонт <b>{horizonH} ч</b>
              </span>
              <span title="Оверхит: доля мобов с +25% опыта; средний множитель опыта 1 + 0,25 × доля">
                оверхит <b>{overhitPct}%</b> → ×{fmtMath(overhitMult, 3)} XP
              </span>
              <span>
                цены рынка <b>{priceDate}</b> · без цены — ¼ NPC (авто, в покрытие не входит)
              </span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}
