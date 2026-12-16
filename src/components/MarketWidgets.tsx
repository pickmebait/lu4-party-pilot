/*
 * Мелкие визуальные детали видов «Аналитика» и «Возможности».
 *
 * Иконки, грейды, чипы и графики повторяют мокапы, но живут внутри React:
 * никаких innerHTML и глобальных обработчиков. Стили скоупятся под .an-view,
 * поэтому короткие имена .ico, .grade и .chip не задевают остальное приложение.
 */

import { useEffect, useId, useState, type ReactNode } from 'react'
import { assetUrl, type MarketItem } from '@/lib/market'

type IconSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl'

export function MarketIcon({
  item,
  icon,
  name,
  size = 'md',
}: {
  item?: MarketItem | null
  icon?: string | null
  name?: string
  size?: IconSize
}) {
  const src = assetUrl(icon ?? item?.icon ?? '')
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [src])
  const className = size === 'md' ? 'ico' : `ico ${size}`
  const initial = (name ?? item?.name ?? '?').trim().charAt(0).toUpperCase() || '?'

  if (!src || failed) {
    return (
      <span className={`${className} ico-fallback`} aria-hidden="true">
        {initial}
      </span>
    )
  }

  return (
    <img
      className={className}
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  )
}

export function GradeTag({ grade }: { grade: string }) {
  const value = (grade || 'NG').toUpperCase()
  return <span className={`grade g-${value.toLowerCase()}`}>{value}</span>
}

export function Chip({
  children,
  tone,
}: {
  children: ReactNode
  tone?: 'craft' | 'recipe' | 'gold' | 'blue' | 'dim'
}) {
  return <span className={`chip${tone ? ` ${tone}` : ''}`}>{children}</span>
}

function actionTone(action: string): string {
  if (/Крафтить|Переработать|Купить и продать|Закупить/.test(action)) return 'good'
  if (/Купить|Продать/.test(action)) return 'bad'
  if (/Ждать|Наблюдать|Держать|Подождать/.test(action)) return 'wait'
  return 'neutral'
}

export function ActionChip({ action }: { action: string }) {
  return <span className={`action-chip ${actionTone(action)}`}>{action}</span>
}

export function Liquidity({ value }: { value: number }) {
  return (
    <span className="liq" title={`Ликвидность ${value} из 5`}>
      {Array.from({ length: 5 }, (_, index) => (
        <i key={index} className={index < value ? 'on' : ''} />
      ))}
    </span>
  )
}

export function Risk({ score, label }: { score: number; label: string }) {
  return (
    <span className={`risk risk-${score}`} title={`Риск: ${label}`}>
      <i />
      {label}
    </span>
  )
}

// ------------------------------------------------------------------ графики

export type ChartValues = (number | null)[]

export interface ChartSeries {
  key?: string
  color: string
  values: ChartValues
  opacity?: number
}

export function Sparkline({
  values,
  color,
  width = 100,
  height = 28,
  fill = true,
}: {
  values: number[]
  color: string
  width?: number
  height?: number
  fill?: boolean
}) {
  const rawId = useId()
  const id = `sp-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`
  const rows = values.filter((value) => Number.isFinite(value))
  if (rows.length < 2) return null
  const min = Math.min(...rows)
  const max = Math.max(...rows)
  const span = max - min || 1
  const step = width / Math.max(1, values.length - 1)
  const points = values.map((value, index) => [
    index * step,
    height - 3 - ((value - min) / span) * (height - 6),
  ])
  const path = points
    .map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`)
    .join(' ')
  return (
    <svg
      className="spark"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity=".22" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {fill && (
        <path
          d={`${path} L${width},${height} L0,${height} Z`}
          fill={`url(#${id})`}
        />
      )}
      <path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  )
}

const trimAxis = (text: string): string => text.replace(/([.,]\d*?)0+$/, '$1').replace(/[.,]$/, '')

function axisFormat(value: number): string {
  const abs = Math.abs(value)
  if (abs >= 1e9) return `${trimAxis((value / 1e9).toFixed(2).replace('.', ','))} млрд`
  if (abs >= 1e6) {
    return `${trimAxis((value / 1e6).toFixed(abs >= 1e8 ? 0 : 1).replace('.', ','))} млн`
  }
  if (abs >= 1e4) return `${trimAxis((value / 1e3).toFixed(0).replace('.', ','))} тыс.`
  if (abs >= 1e3) return `${trimAxis((value / 1e3).toFixed(1).replace('.', ','))} тыс.`
  return `${trimAxis(value.toFixed(abs >= 100 ? 0 : 1).replace('.', ','))}`
}

function clip(values: ChartValues, period: number): ChartValues {
  return values.slice(-Math.min(period, values.length))
}

// ------------------------------------------------------------------- иконки

const svgBase = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
}

export function IconChart() {
  return (
    <svg {...svgBase}>
      <path d="M4 19V5M4 19h16" />
      <path d="m7 15 4-5 3 3 5-7" />
    </svg>
  )
}

export function IconFlask() {
  return (
    <svg {...svgBase}>
      <path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3" />
      <path d="M7 14h10" />
    </svg>
  )
}

export function IconBolt() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 1.5 3.5 9H8l-1 5.5L12.5 7H8l1-5.5Z" />
    </svg>
  )
}

export function IconAnvil() {
  return (
    <svg {...svgBase}>
      <path d="M4 8h11a3 3 0 0 0 3 3h2v2h-4l-2 3v4h-2v-4H8v4H6v-4l-2-3V8Z" />
      <path d="M4 8V6h7v2" />
    </svg>
  )
}

export function IconCoins() {
  return (
    <svg {...svgBase}>
      <ellipse cx="9" cy="7" rx="5" ry="2.5" />
      <path d="M4 7v4c0 1.4 2.2 2.5 5 2.5s5-1.1 5-2.5V7" />
      <ellipse cx="15" cy="14" rx="5" ry="2.5" />
      <path d="M10 14v4c0 1.4 2.2 2.5 5 2.5s5-1.1 5-2.5v-4" />
    </svg>
  )
}

export function IconRefresh() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M13.2 6.2A5.4 5.4 0 1 0 13.5 9" />
      <path d="M13.5 2.8v3.6H9.9" />
    </svg>
  )
}

export function IconArrow() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 8h10M9 4.5 12.5 8 9 11.5" />
    </svg>
  )
}

export function IconSearch() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <circle cx="7" cy="7" r="4.2" />
      <path d="m10.2 10.2 3 3" strokeLinecap="round" />
    </svg>
  )
}

export function IconInfo() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
      <circle cx="8" cy="8" r="6" />
      <path d="M8 7.2v4M8 4.8v.1" />
    </svg>
  )
}

export function LineChart({
  series,
  labels,
  period = 30,
  height = 280,
  width = 980,
  fillMain = true,
  ariaLabel = 'График',
}: {
  series: ChartSeries[]
  labels: string[]
  period?: number
  height?: number
  width?: number
  fillMain?: boolean
  ariaLabel?: string
}) {
  const rawId = useId()
  const baseId = `chart-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`
  const active = series.filter((row) => row.values.some((value) => value != null))
  if (!active.length) return null

  const clipped = active.map((row) => ({
    ...row,
    values: clip(row.values, period),
  }))
  const count = Math.max(...clipped.map((row) => row.values.length))
  if (count < 2) return null

  const all = clipped.flatMap((row) => row.values.filter((value): value is number => value != null))
  if (!all.length) return null
  let min = Math.min(...all)
  let max = Math.max(...all)
  const pad = (max - min || 2) * 0.08
  min -= pad
  max += pad
  const span = max - min || 1

  const padL = 46
  const padR = 16
  const padT = 14
  const padB = 26
  const plotW = width - padL - padR
  const plotH = height - padT - padB
  const x = (index: number) => padL + (index / Math.max(1, count - 1)) * plotW
  const y = (value: number) => padT + (1 - (value - min) / span) * plotH

  const grid = [0, 1, 2, 3].map((index) => {
    const value = min + (span * index) / 3
    const yy = y(value)
    return (
      <g key={`grid-${index}`}>
        <line
          x1={padL}
          y1={yy}
          x2={width - padR}
          y2={yy}
          stroke="var(--line)"
          strokeWidth="1"
          strokeDasharray={index === 0 ? '0' : '3 5'}
        />
        <text
          x={padL - 8}
          y={yy + 3}
          textAnchor="end"
          fill="var(--muted-dim)"
          fontSize="9"
          fontFamily="Segoe UI, sans-serif"
        >
          {axisFormat(value)}
        </text>
      </g>
    )
  })

  const xLabels: ReactNode[] = []
  const tickCount = 5
  for (let index = 0; index < tickCount; index += 1) {
    const point = Math.round((index / (tickCount - 1)) * (count - 1))
    xLabels.push(
      <text
        key={`label-${index}`}
        x={x(point)}
        y={height - 7}
        textAnchor={index === 0 ? 'start' : index === tickCount - 1 ? 'end' : 'middle'}
        fill="var(--muted-dim)"
        fontSize="9"
        fontFamily="Segoe UI, sans-serif"
      >
        {labels[labels.length - count + point] ?? ''}
      </text>,
    )
  }

  const paths = clipped.map((row, rowIndex) => {
    const segments: string[] = []
    let pen = false
    row.values.forEach((value, index) => {
      if (value == null) {
        pen = false
        return
      }
      segments.push(`${pen ? 'L' : 'M'}${x(index).toFixed(2)},${y(value).toFixed(2)}`)
      pen = true
    })
    const path = segments.join(' ')
    const gradientId = `${baseId}-${rowIndex}`
    const main = rowIndex === 0
    const mainValues = row.values
    const complete = mainValues.every((value) => value != null)
    const area =
      fillMain && main && complete
        ? `M${x(0).toFixed(2)},${y(mainValues[0] as number).toFixed(2)} ${mainValues
            .map((value, index) => `L${x(index).toFixed(2)},${y(value as number).toFixed(2)}`)
            .join(' ')} L${x(count - 1).toFixed(2)},${(padT + plotH).toFixed(2)} L${padL},${(
            padT + plotH
          ).toFixed(2)} Z`
        : null
    let lastIndex = -1
    for (let index = row.values.length - 1; index >= 0; index -= 1) {
      if (row.values[index] != null) {
        lastIndex = index
        break
      }
    }
    const last = lastIndex >= 0 ? (row.values[lastIndex] as number) : null
    return (
      <g key={`row-${row.key ?? rowIndex}`}>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={row.color} stopOpacity=".18" />
            <stop offset="1" stopColor={row.color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {area && <path d={area} fill={`url(#${gradientId})`} />}
        <path
          d={path}
          fill="none"
          stroke={row.color}
          strokeWidth={main ? 1.9 : 1.3}
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
          strokeLinecap="round"
          opacity={row.opacity ?? 1}
        />
        {main && last != null && lastIndex >= 0 && (
          <circle
            cx={x(lastIndex)}
            cy={y(last)}
            r="2.6"
            fill={row.color}
            stroke="var(--panel)"
            strokeWidth="1.5"
          />
        )}
      </g>
    )
  })

  const mainValues = clipped[0]?.values ?? []
  const hover = mainValues.map((value, index) => (
    <rect
      key={`hover-${index}`}
      x={x(index) - plotW / count / 2}
      y={padT}
      width={plotW / count}
      height={plotH}
      fill="transparent"
    >
      <title>
        {labels[labels.length - count + index] ?? ''}
        {value != null ? `: ${axisFormat(value)}` : ''}
      </title>
    </rect>
  ))

  return (
    <svg
      className="an-chart-svg"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={ariaLabel}
    >
      {grid}
      {xLabels}
      {paths}
      {hover}
    </svg>
  )
}
