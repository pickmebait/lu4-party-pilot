/*
 * «Просчитать спот» (вариант C «Секундомер»): чистая логика симуляции
 * респауна, ленты времени и форматирования. Перенесено из
 * design-mockups/spot-calc/engine.js на модель FarmModel из lib/farm.ts.
 */
import {
  effectiveSpot,
  fmt,
  type EffectiveSpot,
  type FarmModel,
  type FarmMonsterModel,
  type FarmZone,
} from './farm'

export interface SpotRow {
  id: number
  count: number
  resp: number
  kill: number
  /** Респаун не указан в данных, стоит оценка 30 с (снимается ручной правкой). */
  est: boolean
}

export type SpotRevMode = 'drop' | 'spoil' | 'both'

export interface SpotState {
  zoneId: string
  playerLvl: number
  rows: SpotRow[]
  /** Горизонт симуляции в часах: 1–24 (ползунок в параметрах расчёта). */
  horizonH: number
  /** Что входит в выручку: дроп, спойл или всё вместе. */
  revMode: SpotRevMode
  /** Размер группы: 1 — Соло, 2–9 — число игроков. */
  group: number
  /** Премиум-аккаунт: опыт ×1,5. */
  premium: boolean
  /** Доля оверхиченных мобов, % (0–100): каждому +25% опыта. */
  overhitPct: number
}

export const SPOT_REV_MODES: { key: SpotRevMode; label: string; hint: string }[] = [
  { key: 'drop', label: 'Дроп', hint: 'Adena и дроп предметов с монстров' },
  { key: 'spoil', label: 'Спойл', hint: 'Только предметы, добытые спойлом' },
  { key: 'both', label: 'Дроп + спойл', hint: 'Adena, дроп и спойл вместе' },
]

export const SPOT_GROUP_MAX = 9
/** Бонус опыта группы: 1 — Соло, 2–9 — игроков (таблица «Опыт в группе»). */
export const SPOT_GROUP_BONUS: Record<number, number> = {
  1: 1,
  2: 1.1,
  3: 1.25,
  4: 1.4,
  5: 1.5,
  6: 1.8,
  7: 2.1,
  8: 2.4,
  9: 2.7,
}
export const SPOT_PREMIUM_MULT = 1.5
export const SPOT_OVERHIT_MAX = 100
/** Бонус опыта за оверхиченного моба: +25%. */
export const SPOT_OVERHIT_BONUS = 0.25

/** Окна ленты времени: 5, 10 и 20 минут. */
export const SPOT_WINDOWS: { sec: number; label: string; tickN: number }[] = [
  { sec: 300, label: '5 мин', tickN: 5 },
  { sec: 600, label: '10 мин', tickN: 5 },
  { sec: 1200, label: '20 мин', tickN: 4 },
]
export const SPOT_DEFAULT_WINDOW_SEC = 300

export function spotGroupBonus(group: number): number {
  const g = clamp(Math.round(Number(group) || 1), 1, SPOT_GROUP_MAX)
  return SPOT_GROUP_BONUS[g] ?? 1
}

/**
 * Средний множитель опыта от оверхита: pct% убийств — оверхиченные мобы
 * с +25% опыта, остальные дают базовый опыт.
 * 1 + 0,25 × pct / 100 (при 100% — ×1,25).
 */
export function spotOverhitMult(overhitPct: number): number {
  const p = clamp(Number(overhitPct) || 0, 0, SPOT_OVERHIT_MAX)
  return 1 + SPOT_OVERHIT_BONUS * (p / 100)
}

/**
 * Множитель опыта игрока: общий бонус группы делится поровну на всех
 * участников, затем применяется премиум ×1,5 и оверхит (если задан).
 */
export function spotXpMult(group: number, premium: boolean, overhitPct = 0): number {
  const g = clamp(Math.round(Number(group) || 1), 1, SPOT_GROUP_MAX)
  return (
    (spotGroupBonus(g) / g) *
    (premium ? SPOT_PREMIUM_MULT : 1) *
    spotOverhitMult(overhitPct)
  )
}

/** Выручка за убийство под выбранный состав: дроп (с Adena), спойл или всё. */
export function spotRevPerEff(eff: EffectiveSpot, mode: SpotRevMode): number {
  if (mode === 'drop') return eff.drop
  if (mode === 'spoil') return eff.spoil
  return eff.total
}

export type SpotBottleneck = 'respawn' | 'kill' | 'mixed' | 'none'

export interface SpotRowSim {
  id: number
  monster: FarmMonsterModel
  count: number
  resp: number
  kill: number
  est: boolean
  eff: EffectiveSpot
  killsPerHour: number
  spawnCap: number
  capPct: number
  xpPerKill: number
  revPerKill: number
  xpPerHour: number
  revPerHour: number
  xpShare: number
  revShare: number
  killShare: number
}

export interface SpotSim {
  rows: SpotRowSim[]
  killsPerHour: number
  xpPerHour: number
  revPerHour: number
  xpPerKill: number
  revPerKill: number
  /** Итоговый множитель опыта: бонус группы / размер группы × премиум × оверхит. */
  xpMult: number
  /** Доля оверхиченных мобов, % (0–100). */
  overhitPct: number
  /** Множитель опыта от оверхита: 1 + 0,25 × overhitPct / 100. */
  overhitMult: number
  busyPct: number
  waitPct: number
  bottleneck: SpotBottleneck
  horizon: number
  totalMobs: number
}

export interface SpotSimOptions {
  revMode?: SpotRevMode
  group?: number
  premium?: boolean
  overhitPct?: number
}

export interface SpotTimelineEvent {
  type: 'kill' | 'wait'
  start: number
  end: number
  seconds: number
  /** Индекс канала для события убийства. */
  row?: number
  monster?: FarmMonsterModel
  kill?: number
  partial?: boolean
}

export interface SpotTimeline {
  events: SpotTimelineEvent[]
  busyPct: number
  seconds: number
}

export interface SpotZoneInfo {
  zone: FarmZone | undefined
  list: FarmMonsterModel[]
  knownResp: number
  lvlMin: number
  lvlMax: number
}

export const SPOT_HORIZON_MIN_H = 1
export const SPOT_HORIZON_MAX_H = 24
export const SPOT_DEFAULT_HORIZON_H = SPOT_HORIZON_MAX_H
export const SPOT_HORIZON = SPOT_HORIZON_MAX_H * 3600
export const SPOT_DEFAULT_ZONE = 'blazing-swamp'
export const SPOT_DEFAULT_KILL = 6
export const SPOT_ESTIMATED_RESP = 30

export const ROW_COLORS = [
  '#59c8ea',
  '#f0d264',
  '#9be36e',
  '#b18cff',
  '#ff9d6c',
  '#6fe0c4',
  '#ff8585',
  '#7aa7ff',
  '#e58bd1',
  '#c5d96a',
]

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

const trim = (x: number, digits: number): string =>
  x
    .toFixed(digits)
    .replace(/\.0+$|(\.\d*[1-9])0+$/, '$1')
    .replace('.', ',')

export function fmtMath(v: number | null | undefined, digits = 1): string {
  if (v == null || !Number.isFinite(Number(v))) return '—'
  const n = Number(v)
  if (Math.abs(n) >= 100) return fmt(n)
  return trim(n, digits)
}

export function fmtSec(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(Number(sec))) return '—'
  const s = Math.max(0, Math.round(Number(sec)))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const rest = s % 60
  const parts: string[] = []
  if (h) parts.push(`${h} ч`)
  if (m) parts.push(`${m} мин`)
  if (rest || !parts.length) parts.push(`${rest} с`)
  return parts.join(' ')
}

export function fmtTick(sec: number, total: number): string {
  const s = Math.round(sec)
  if (s === 0) return '0'
  if (total <= 60 && s < 60) return `${s} с`
  if (total > 60 && total <= 180) {
    if (s < 60) return `${s} с`
    const m = Math.floor(s / 60)
    const r = s % 60
    return r ? `${m}:${String(r).padStart(2, '0')}` : `${m} мин`
  }
  if (s < 60) return `${s} с`
  const m = Math.floor(s / 60)
  const r = s % 60
  if (r === 0) return `${m} мин`
  return `${m}:${String(r).padStart(2, '0')}`
}

function sortedZoneMonsters(model: FarmModel, zoneId: string): FarmMonsterModel[] {
  return (model.zoneMonsters.get(zoneId) ?? [])
    .slice()
    .sort((a, b) => a.lvl - b.lvl || a.name.localeCompare(b.name, 'en'))
}

/**
 * Каталог «Добавить моба» в «Просчитать спот»: без запроса — монстры
 * выбранной локации, с запросом — поиск по всем монстрам справочника.
 */
export function searchSpotMonsters(
  model: FarmModel,
  zoneId: string,
  query: string,
): FarmMonsterModel[] {
  const q = query.trim().toLowerCase()
  if (!q) return sortedZoneMonsters(model, zoneId)
  return model.monsters
    .filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        String(m.id).includes(q) ||
        m.race.toLowerCase().includes(q),
    )
    .sort((a, b) => a.lvl - b.lvl || a.name.localeCompare(b.name, 'en') || a.id - b.id)
}

export function spotZoneInfo(model: FarmModel, zoneId: string): SpotZoneInfo {
  const zone = model.zoneById.get(zoneId)
  const list = model.zoneMonsters.get(zoneId) ?? []
  const lvls = list.map((m) => m.lvl)
  return {
    zone,
    list,
    knownResp: list.filter((m) => m.respSec != null).length,
    lvlMin: lvls.length ? Math.min(...lvls) : zone?.levelMin ?? 1,
    lvlMax: lvls.length ? Math.max(...lvls) : zone?.levelMax ?? 1,
  }
}

export function makeSpotRow(m: FarmMonsterModel): SpotRow {
  return {
    id: m.id,
    count: 1,
    resp: m.respSec ?? SPOT_ESTIMATED_RESP,
    kill: SPOT_DEFAULT_KILL,
    est: m.respSec == null,
  }
}

const BLAZING_DEFAULT: { id: number; count: number; resp: number; kill: number }[] = [
  { id: 5059, count: 2, resp: 50, kill: 6 },
  { id: 21112, count: 2, resp: 40, kill: 5 },
  { id: 5058, count: 1, resp: 40, kill: 6 },
]

/** Демонстрационный состав: для Blazing Swamp — эталонные 3 канала, для остальных — топ-3. */
export function demoRowsForZone(model: FarmModel, zoneId: string): SpotRow[] {
  if (zoneId === SPOT_DEFAULT_ZONE && model.zoneById.has(SPOT_DEFAULT_ZONE)) {
    const out: SpotRow[] = []
    for (const def of BLAZING_DEFAULT) {
      const m = model.monsterById.get(def.id)
      if (!m || m.zone !== zoneId) continue
      out.push({
        id: m.id,
        count: def.count,
        resp: def.resp,
        kill: def.kill,
        est: m.respSec == null,
      })
    }
    if (out.length) return out
  }
  const list = (model.zoneMonsters.get(zoneId) ?? [])
    .slice()
    .sort((a, b) => b.lvl - a.lvl || b.xp - a.xp || a.id - b.id)
    .slice(0, 3)
  return list.map((m, i) => ({
    id: m.id,
    count: i < 2 ? 2 : 1,
    resp: m.respSec ?? SPOT_ESTIMATED_RESP,
    kill: SPOT_DEFAULT_KILL,
    est: m.respSec == null,
  }))
}

export function defaultSpotState(model: FarmModel, playerLvl: number): SpotState {
  const lv = model.data.counts.levels
  const level = clamp(Math.round(Number(playerLvl) || lv.max), lv.min, lv.max)
  const zoneId = model.zoneById.has(SPOT_DEFAULT_ZONE)
    ? SPOT_DEFAULT_ZONE
    : model.data.zones[0]?.id ?? ''
  return {
    zoneId,
    playerLvl: level,
    rows: zoneId ? demoRowsForZone(model, zoneId) : [],
    horizonH: SPOT_DEFAULT_HORIZON_H,
    revMode: 'both',
    group: 1,
    premium: false,
    overhitPct: 0,
  }
}

/* ------------------------------------------------------------------ куча */

class MinHeap<T> {
  private a: T[] = []
  constructor(private readonly cmp: (x: T, y: T) => number) {}
  get size(): number {
    return this.a.length
  }
  push(x: T): void {
    const a = this.a
    a.push(x)
    let i = a.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (this.cmp(a[i], a[p]) >= 0) break
      ;[a[i], a[p]] = [a[p], a[i]]
      i = p
    }
  }
  pop(): T {
    const a = this.a
    const top = a[0]
    const last = a.pop() as T
    if (a.length) {
      a[0] = last
      let i = 0
      for (;;) {
        const l = i * 2 + 1
        const r = l + 1
        let best = i
        if (l < a.length && this.cmp(a[l], a[best]) < 0) best = l
        if (r < a.length && this.cmp(a[r], a[best]) < 0) best = r
        if (best === i) break
        ;[a[i], a[best]] = [a[best], a[i]]
        i = best
      }
    }
    return top
  }
}

interface SimNode {
  readyAt: number
  ri: number
  seq: number
}

interface CleanRow {
  id: number
  monster: FarmMonsterModel
  count: number
  resp: number
  kill: number
  est: boolean
  eff: EffectiveSpot
}

function cleanRows(model: FarmModel, rows: SpotRow[], playerLvl: number): CleanRow[] {
  const out: CleanRow[] = []
  for (const raw of rows) {
    const m = model.monsterById.get(Number(raw.id))
    if (!m) continue
    const count = clamp(Math.round(Number(raw.count) || 0), 0, 99)
    if (count <= 0) continue
    out.push({
      id: m.id,
      monster: m,
      count,
      resp: clamp(Number(raw.resp) || 0, 1, 7200),
      kill: clamp(Number(raw.kill) || 0, 1, 300),
      est: Boolean(raw.est),
      eff: effectiveSpot(m, playerLvl),
    })
  }
  return out
}

const nodeCmp = (a: SimNode, b: SimNode): number => a.readyAt - b.readyAt || a.seq - b.seq

/**
 * Симуляция 1–24 часов: каждый моб — независимая точка спавна со своим таймером.
 * Игрок бьёт готового моба с самым ранним респауном (FCFS), убийство занимает
 * kill секунд; если готовых нет — ждёт. Убийства на границе горизонта не
 * засчитываются, а показатели считаются в расчёте на час горизонта.
 * Выручка зависит от выбранного состава (дроп/спойл/оба), опыт — от размера
 * группы (бонус делится поровну), премиума ×1,5 и оверхита: overhitPct%
 * мобов дают +25% опыта, средний множитель 1 + 0,25 × overhitPct / 100.
 */
export function simulateSpot(
  model: FarmModel,
  rows: SpotRow[],
  playerLvl: number,
  horizonSec: number = SPOT_HORIZON,
  opts: SpotSimOptions = {},
): SpotSim {
  const horizon = clamp(Math.round(Number(horizonSec) || SPOT_HORIZON), 60, SPOT_HORIZON)
  const revMode: SpotRevMode =
    opts.revMode === 'drop' || opts.revMode === 'spoil' || opts.revMode === 'both'
      ? opts.revMode
      : 'both'
  const overhitPct = clamp(Math.round(Number(opts.overhitPct) || 0), 0, SPOT_OVERHIT_MAX)
  const overhitMult = spotOverhitMult(overhitPct)
  const xpMult = spotXpMult(opts.group ?? 1, Boolean(opts.premium), overhitPct)
  const clean = cleanRows(model, rows, playerLvl)
  if (!clean.length) {
    return {
      rows: [],
      killsPerHour: 0,
      xpPerHour: 0,
      revPerHour: 0,
      xpPerKill: 0,
      revPerKill: 0,
      xpMult,
      overhitPct,
      overhitMult,
      busyPct: 0,
      waitPct: 0,
      bottleneck: 'none',
      horizon,
      totalMobs: 0,
    }
  }

  const heap = new MinHeap<SimNode>(nodeCmp)
  let seq = 0
  for (let ri = 0; ri < clean.length; ri++) {
    for (let k = 0; k < clean[ri].count; k++) heap.push({ readyAt: 0, ri, seq: seq++ })
  }
  const kills = new Array<number>(clean.length).fill(0)
  let t = 0
  let busy = 0
  while (heap.size) {
    const node = heap.pop()
    const start = Math.max(t, node.readyAt)
    if (start >= horizon) break
    const row = clean[node.ri]
    if (start + row.kill > horizon) break
    t = start + row.kill
    busy += row.kill
    kills[node.ri] += 1
    heap.push({ readyAt: start + row.resp, ri: node.ri, seq: seq++ })
  }

  const outRows: SpotRowSim[] = clean.map((r, i) => {
    const killsPerHour = (kills[i] / horizon) * 3600
    const spawnCap = (r.count / r.resp) * 3600
    const xpPerKill = r.eff.xp * xpMult
    const revPerKill = spotRevPerEff(r.eff, revMode)
    return {
      id: r.id,
      monster: r.monster,
      count: r.count,
      resp: r.resp,
      kill: r.kill,
      est: r.est,
      eff: r.eff,
      killsPerHour,
      spawnCap,
      capPct: spawnCap > 0 ? killsPerHour / spawnCap : 0,
      xpPerKill,
      revPerKill,
      xpPerHour: killsPerHour * xpPerKill,
      revPerHour: killsPerHour * revPerKill,
      xpShare: 0,
      revShare: 0,
      killShare: 0,
    }
  })

  let totalKills = 0
  let totalXp = 0
  let totalRev = 0
  let totalMobs = 0
  for (const r of outRows) {
    totalKills += r.killsPerHour
    totalXp += r.xpPerHour
    totalRev += r.revPerHour
    totalMobs += r.count
  }
  for (const r of outRows) {
    r.killShare = totalKills > 0 ? r.killsPerHour / totalKills : 0
    r.xpShare = totalXp > 0 ? r.xpPerHour / totalXp : 0
    r.revShare = totalRev > 0 ? r.revPerHour / totalRev : 0
  }

  const busyPct = clamp((busy / horizon) * 100, 0, 100)
  const waitPct = 100 - busyPct
  let bottleneck: SpotBottleneck = 'mixed'
  if (waitPct >= 12) bottleneck = 'respawn'
  else if (waitPct <= 4) bottleneck = 'kill'

  return {
    rows: outRows,
    killsPerHour: totalKills,
    xpPerHour: totalXp,
    revPerHour: totalRev,
    xpPerKill: totalKills > 0 ? totalXp / totalKills : 0,
    revPerKill: totalKills > 0 ? totalRev / totalKills : 0,
    xpMult,
    overhitPct,
    overhitMult,
    busyPct,
    waitPct,
    bottleneck,
    horizon,
    totalMobs,
  }
}

/** События ленты времени (убийства и паузы ожидания) на отрезке [0, seconds]. */
export function spotTimeline(model: FarmModel, rows: SpotRow[], seconds: number): SpotTimeline {
  const clean = cleanRows(model, rows, 1)
  if (!clean.length) return { events: [], busyPct: 0, seconds }

  const heap = new MinHeap<SimNode>(nodeCmp)
  let seq = 0
  for (let ri = 0; ri < clean.length; ri++) {
    for (let k = 0; k < clean[ri].count; k++) heap.push({ readyAt: 0, ri, seq: seq++ })
  }
  const events: SpotTimelineEvent[] = []
  let t = 0
  let busy = 0
  while (heap.size) {
    const node = heap.pop()
    const start = Math.max(t, node.readyAt)
    if (start >= seconds) break
    const row = clean[node.ri]
    if (start > t + 0.001) {
      events.push({
        type: 'wait',
        start: t,
        end: Math.min(start, seconds),
        seconds: Math.min(start, seconds) - t,
      })
    }
    if (start + row.kill > seconds) {
      const part = seconds - start
      if (part > 0.001) {
        events.push({
          type: 'kill',
          start,
          end: seconds,
          seconds: part,
          row: node.ri,
          monster: row.monster,
          kill: row.kill,
          partial: true,
        })
        busy += part
      }
      break
    }
    events.push({
      type: 'kill',
      start,
      end: start + row.kill,
      seconds: row.kill,
      row: node.ri,
      monster: row.monster,
      kill: row.kill,
    })
    busy += row.kill
    t = start + row.kill
    heap.push({ readyAt: start + row.resp, ri: node.ri, seq: seq++ })
  }

  if (
    t < seconds - 0.001 &&
    !events.some((e) => e.type === 'wait' && e.end >= seconds - 0.001)
  ) {
    const lastEnd = events.length ? events[events.length - 1].end : 0
    if (lastEnd < seconds - 0.001) {
      events.push({ type: 'wait', start: lastEnd, end: seconds, seconds: seconds - lastEnd })
    }
  }
  return { events, busyPct: (busy / seconds) * 100, seconds }
}
