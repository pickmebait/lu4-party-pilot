import { useEffect, useMemo, useRef, type CSSProperties } from 'react'
import { APP_NAME } from '@/lib/brand'
import type { NewYearCountdown } from '@/lib/newyear'

const TAU = Math.PI * 2
const BOKEH_COLORS = ['255, 214, 140', '255, 176, 104', '242, 108, 92', '255, 240, 214', '255, 196, 120']

type BokehStyle = CSSProperties & {
  '--op': string
  '--dur': string
  '--del': string
  '--amp': string
  '--sc': string
}

function createBokeh(): BokehStyle[] {
  const rand = (a: number, b: number) => a + Math.random() * (b - a)
  const out: BokehStyle[] = []
  for (let i = 0; i < 34; i++) {
    const zone = Math.random()
    let x: number
    let y: number
    if (zone < 0.4) {
      x = rand(-2, 30)
      y = rand(2, 52)
    } else if (zone < 0.8) {
      x = rand(70, 100)
      y = rand(2, 52)
    } else {
      const left = Math.random() < 0.5
      x = left ? rand(-1, 11) : rand(89, 100)
      y = rand(40, 88)
    }
    const size = rand(7, 44)
    const color = BOKEH_COLORS[(Math.random() * BOKEH_COLORS.length) | 0]
    out.push({
      left: `${x.toFixed(2)}%`,
      top: `${y.toFixed(2)}%`,
      width: `${size.toFixed(1)}px`,
      height: `${size.toFixed(1)}px`,
      marginLeft: `${(-size / 2).toFixed(1)}px`,
      marginTop: `${(-size / 2).toFixed(1)}px`,
      background: `radial-gradient(circle at 38% 36%, rgba(${color}, .95) 0%, rgba(${color}, .45) 48%, rgba(${color}, 0) 72%)`,
      filter: `blur(${rand(1.5, 5.5).toFixed(1)}px)`,
      '--op': rand(0.18, 0.5).toFixed(2),
      '--dur': `${rand(7, 13).toFixed(1)}s`,
      '--del': `${(-rand(0, 10)).toFixed(1)}s`,
      '--amp': `${rand(6, 16).toFixed(0)}px`,
      '--sc': rand(1.03, 1.1).toFixed(2),
    })
  }
  return out
}

type Bulb = [number, number, number, string, string]

const BULBS_LEFT: Bulb[] = [
  [6.4, 23.2, 4.3, '#ffd98a', '-0.2s'],
  [26.1, 37.5, 4.8, '#ff9e63', '-1.1s'],
  [53.3, 53.6, 5, '#f0655a', '-2s'],
  [81.4, 66.5, 4.6, '#ffe9b8', '-0.5s'],
  [110.6, 76.1, 4.9, '#ffd98a', '-1.6s'],
  [140.8, 82.3, 4.5, '#ff9e63', '-2.5s'],
  [180, 85.5, 5.1, '#f0655a', '-0.8s'],
  [220.8, 83.5, 4.6, '#ffe9b8', '-1.9s'],
  [254.6, 78.2, 4.9, '#ffd98a', '-2.7s'],
  [289.4, 69.6, 4.5, '#ff9e63', '-0.4s'],
  [325.2, 57.7, 5, '#f0655a', '-1.4s'],
  [362.1, 42.5, 4.6, '#ffe9b8', '-2.2s'],
  [390.4, 28.9, 4.2, '#ffd98a', '-0.9s'],
]

const BULBS_RIGHT: Bulb[] = [
  [6.4, 23.2, 4.3, '#ffe9b8', '-1.3s'],
  [26.1, 37.5, 4.8, '#f0655a', '-0.6s'],
  [53.3, 53.6, 5, '#ffd98a', '-2.4s'],
  [81.4, 66.5, 4.6, '#ff9e63', '-1.7s'],
  [110.6, 76.1, 4.9, '#ffe9b8', '-0.3s'],
  [140.8, 82.3, 4.5, '#f0655a', '-2.8s'],
  [180, 85.5, 5.1, '#ffd98a', '-1s'],
  [220.8, 83.5, 4.6, '#ff9e63', '-2.1s'],
  [254.6, 78.2, 4.9, '#ffe9b8', '-1.5s'],
  [289.4, 69.6, 4.5, '#ffd98a', '-0.7s'],
  [325.2, 57.7, 5, '#f0655a', '-2.6s'],
  [362.1, 42.5, 4.6, '#ffe9b8', '-1.2s'],
  [390.4, 28.9, 4.2, '#ffd98a', '-0.1s'],
]

interface Part {
  r: number
  bed: number
  x: number
  y: number
  vx: number
  vy: number
  settled: boolean
  ph: number
}

function Garland({ side, bulbs }: { side: 'l' | 'r'; bulbs: Bulb[] }) {
  return (
    <svg
      className={`sb-garland sb-garland-${side}`}
      viewBox="0 0 400 160"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M0 18 Q160 150 400 24" fill="none" stroke="rgba(255,196,120,.1)" strokeWidth="6" />
      <path
        d="M0 18 Q160 150 400 24"
        fill="none"
        stroke="#170b09"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      {bulbs.map(([cx, cy, r, color, del], i) => (
        <circle
          key={i}
          className="sb-bulb"
          cx={cx}
          cy={cy}
          r={r}
          fill="currentColor"
          style={{ color, '--del': del } as CSSProperties}
        />
      ))}
    </svg>
  )
}

/**
 * Сцена B · «Снежный шар».
 *
 * Canvas: снег внутри шара — падает, ложится на снежный склон, при
 * «встряхивании» (каждые ~7–9 с) поднимается вихрем и снова оседает.
 * CSS: покачивание шара на подставке, боке-гирлянды, блики стекла.
 * При prefers-reduced-motion — статичный кадр без анимаций и встряхиваний.
 */
export function ScreensaverSceneB({
  active,
  countdown,
}: {
  active: boolean
  countdown: NewYearCountdown
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const globeRef = useRef<HTMLDivElement>(null)
  const joltRef = useRef<HTMLDivElement>(null)
  const bokeh = useMemo(createBokeh, [])

  useEffect(() => {
    if (!active) return
    const canvas = canvasRef.current
    const globe = globeRef.current
    const jolt = joltRef.current
    if (!canvas || !globe || !jolt) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const rand = (a: number, b: number) => a + Math.random() * (b - a)

    let D = 0
    let DPR = 1
    let parts: Part[] = []
    let swirl = 0
    let t = 0
    let raf = 0
    let running = false
    let lastNow = 0
    let shakeTimer = 0
    let joltTimer = 0

    /* Верх снежного склона в долях диаметра шара (совпадает с диорамой). */
    function groundY(x: number) {
      return 0.842 - 0.016 * Math.exp(-Math.pow((x - 0.5) / 0.2, 2))
    }

    function restPart(p: Part) {
      const x = rand(0.17, 0.83)
      p.x = x
      p.y = groundY(x) - p.r * 0.5 - p.bed * 0.6
      p.vx = 0
      p.vy = 0
      p.settled = true
    }

    function floatPart(p: Part) {
      const ang = rand(0, TAU)
      const rad = Math.sqrt(Math.random()) * (0.43 - p.r)
      p.x = 0.5 + Math.cos(ang) * rad
      p.y = 0.5 + Math.sin(ang) * rad * 0.92 - 0.02
      p.vx = rand(-0.02, 0.02)
      p.vy = rand(0.02, 0.06)
      p.settled = false
    }

    function resetParts() {
      if (!D) return
      const count = Math.round(Math.min(150, Math.max(64, D * 0.31)))
      parts = []
      const scale = 0.82 + 0.18 * Math.min(1.2, D / 370)
      for (let i = 0; i < count; i++) {
        const p: Part = {
          r: (rand(0.9, 2.7) * scale) / D,
          bed: Math.random() * 0.03,
          x: 0,
          y: 0,
          vx: 0,
          vy: 0,
          settled: false,
          ph: rand(0, TAU),
        }
        if (Math.random() < 0.64) restPart(p)
        else floatPart(p)
        parts.push(p)
      }
    }

    function step(dt: number) {
      swirl *= Math.exp(-1.22 * dt)
      const grav = 0.94
      for (const p of parts) {
        if (p.settled) {
          if (swirl > 0.6) {
            p.settled = false
            p.vx = (Math.random() - 0.5) * 0.5 + (p.x - 0.5) * 0.6
            p.vy = -(0.18 + Math.random() * 0.36)
          } else {
            continue
          }
        }

        p.vy += grav * dt
        p.vx *= Math.exp(-0.85 * dt)
        p.vy *= Math.exp(-0.28 * dt)

        if (swirl > 0.02) {
          const dx = p.x - 0.5
          const dy = p.y - 0.5
          const s = swirl * 2.4
          p.vx += (-dy * s - dx * 0.7 * swirl) * dt
          p.vy += (dx * s - dy * 0.7 * swirl) * dt
          p.vx += Math.sin(t * 0.004 + p.ph) * swirl * 0.55 * dt
        }

        p.x += p.vx * dt
        p.y += p.vy * dt

        // Не вылетать за стекло.
        const dx = p.x - 0.5
        const dy = p.y - 0.5
        const dist = Math.hypot(dx, dy)
        const lim = 0.487 - p.r
        if (dist > lim) {
          const nx = dx / dist
          const ny = dy / dist
          p.x = 0.5 + nx * lim
          p.y = 0.5 + ny * lim
          const dot = p.vx * nx + p.vy * ny
          if (dot > 0) {
            p.vx -= dot * nx * 1.45
            p.vy -= dot * ny * 1.45
          }
        }

        // Снежный склон.
        const gy = groundY(p.x) - p.r * 0.5 - p.bed * 0.6
        if (p.y >= gy) {
          p.y = gy
          if (p.vy > 0.22 && swirl > 0.25) {
            p.vy = -p.vy * 0.24
            p.vx *= 0.7
          } else if (swirl > 0.6) {
            p.vy = -(0.1 + Math.random() * 0.25)
            p.vx += (Math.random() - 0.5) * 0.25
          } else {
            p.vx = 0
            p.vy = 0
            p.settled = true
          }
        }
      }
    }

    function draw() {
      if (!D) return
      ctx!.clearRect(0, 0, D, D)
      for (const p of parts) {
        const px = p.x * D
        const py = p.y * D
        const r = p.r * D
        if (!p.settled) {
          ctx!.beginPath()
          ctx!.arc(px, py, r * 2.3, 0, TAU)
          ctx!.fillStyle = 'rgba(224, 240, 255, 0.12)'
          ctx!.fill()
        }
        ctx!.beginPath()
        ctx!.arc(px, py, r, 0, TAU)
        ctx!.fillStyle = p.settled ? 'rgba(244, 249, 255, 0.82)' : 'rgba(248, 252, 255, 0.94)'
        ctx!.fill()
      }
    }

    function syncSize() {
      const rect = globe!.getBoundingClientRect()
      const d = Math.round(rect.width)
      if (d < 40 || d === D) return
      D = d
      DPR = Math.min(2, window.devicePixelRatio || 1)
      canvas!.width = Math.round(D * DPR)
      canvas!.height = Math.round(D * DPR)
      ctx!.setTransform(DPR, 0, 0, DPR, 0, 0)
      if (!running) {
        resetParts()
        swirl = 0
        draw()
      }
    }

    function frame(now: number) {
      if (!running) return
      let dt = (now - lastNow) / 1000
      if (!(dt > 0) || dt > 0.05) dt = 0.016
      lastNow = now
      t += dt * 1000
      step(dt)
      draw()
      raf = requestAnimationFrame(frame)
    }

    function doShake() {
      if (mq.matches || !D) return
      swirl = 1.8
      for (const p of parts) {
        p.settled = false
        p.vx = (Math.random() - 0.5) * 0.8 + (p.x - 0.5) * 1.05
        p.vy = -(0.42 + Math.random() * 0.64) + (p.y - 0.5) * 0.22
      }
      jolt!.classList.remove('is-shaking')
      void jolt!.offsetWidth
      jolt!.classList.add('is-shaking')
      window.clearTimeout(joltTimer)
      joltTimer = window.setTimeout(() => jolt!.classList.remove('is-shaking'), 1150)
    }

    function scheduleShake(delay: number) {
      window.clearTimeout(shakeTimer)
      shakeTimer = window.setTimeout(() => {
        shakeTimer = 0
        if (!running) return
        doShake()
        scheduleShake(rand(6800, 9200))
      }, delay)
    }

    function start() {
      syncSize()
      if (!D || running) return
      resetParts()
      swirl = 0
      t = 0
      draw()
      if (mq.matches) return
      running = true
      lastNow = performance.now()
      scheduleShake(rand(1300, 2200))
      raf = requestAnimationFrame(frame)
    }

    function stop() {
      running = false
      cancelAnimationFrame(raf)
      raf = 0
      window.clearTimeout(shakeTimer)
      shakeTimer = 0
      window.clearTimeout(joltTimer)
      joltTimer = 0
      jolt!.classList.remove('is-shaking')
    }

    const onMq = () => {
      if (mq.matches) {
        stop()
        draw()
      } else if (!running) {
        start()
      }
    }

    let ro: ResizeObserver | undefined
    if (window.ResizeObserver) {
      ro = new ResizeObserver(() => syncSize())
      ro.observe(globe)
    }
    window.addEventListener('resize', syncSize)
    mq.addEventListener?.('change', onMq)

    syncSize()
    start()

    return () => {
      stop()
      ro?.disconnect()
      window.removeEventListener('resize', syncSize)
      mq.removeEventListener?.('change', onMq)
    }
  }, [active])

  return (
    <div className="scene scene-b">
      <div className="sb-bg" aria-hidden="true" />
      <div className="sb-bokeh" aria-hidden="true">
        {bokeh.map((style, i) => (
          <i key={i} style={style} />
        ))}
      </div>

      <Garland side="l" bulbs={BULBS_LEFT} />
      <Garland side="r" bulbs={BULBS_RIGHT} />

      <div className="sb-vignette" aria-hidden="true" />

      <div className="sb-content">
        <div className="sb-head">
          <p className="sb-kicker">Снежный шар</p>
          <h1 className="sb-title">С наступающим Новым Годом!</h1>
          <p className="sb-sub">до Нового года осталось</p>
        </div>

        <div className="sb-stage">
          <div className="sb-table-shadow" aria-hidden="true" />
          <div className="sb-swing">
            <div className="sb-jolt" ref={joltRef}>
              {/* Петля, бант и золотой колпачок */}
              <svg className="sb-ornament" viewBox="0 0 120 80" aria-hidden="true" focusable="false">
                <defs>
                  <linearGradient id="sbGold" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#fbe6ad" />
                    <stop offset=".42" stopColor="#d9ab52" />
                    <stop offset="1" stopColor="#8a5c1c" />
                  </linearGradient>
                  <linearGradient id="sbRed" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#f47a6d" />
                    <stop offset="1" stopColor="#a52a24" />
                  </linearGradient>
                </defs>
                <circle cx="60" cy="13" r="8.4" fill="none" stroke="url(#sbGold)" strokeWidth="4" />
                <path
                  d="M40 40 H80 L88 75 H32 Z"
                  fill="url(#sbGold)"
                  stroke="#6b4711"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
                <path
                  d="M45.5 46.5 H74.5"
                  stroke="rgba(255,248,214,.66)"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <path d="M35 68.5 H85" stroke="rgba(96,61,14,.5)" strokeWidth="1.4" />
                <path
                  d="M60 33 C45 20 25 21 23 33 C21 45 42 49 60 33 Z"
                  fill="url(#sbRed)"
                  stroke="#7c1f1a"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
                <path
                  d="M60 33 C75 20 95 21 97 33 C99 45 78 49 60 33 Z"
                  fill="url(#sbRed)"
                  stroke="#7c1f1a"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
                <path
                  d="M39 29 C34 29 30 31 28 34"
                  fill="none"
                  stroke="rgba(255,214,200,.45)"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
                <path
                  d="M81 29 C86 29 90 31 92 34"
                  fill="none"
                  stroke="rgba(255,214,200,.45)"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
                <circle cx="60" cy="33" r="5.6" fill="url(#sbGold)" stroke="#7c1f1a" strokeWidth="1.5" />
              </svg>

              {/* Стеклянный шар с мини-сценой */}
              <div className="sb-globe" ref={globeRef}>
                <div className="sb-sky" aria-hidden="true" />
                <svg className="sb-diorama" viewBox="0 0 200 200" aria-hidden="true" focusable="false">
                  <defs>
                    <linearGradient id="sbSnowGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" stopColor="#eef5fd" />
                      <stop offset=".55" stopColor="#c6d8f0" />
                      <stop offset="1" stopColor="#8ea9cc" />
                    </linearGradient>
                    <linearGradient id="sbHillGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" stopColor="#294a72" />
                      <stop offset="1" stopColor="#12263f" />
                    </linearGradient>
                    <linearGradient id="sbTreeGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" stopColor="#20496a" />
                      <stop offset="1" stopColor="#0a1d31" />
                    </linearGradient>
                    <radialGradient id="sbWinGlow" cx="50%" cy="50%" r="50%">
                      <stop offset="0" stopColor="#ffd27a" stopOpacity=".85" />
                      <stop offset="1" stopColor="#ffd27a" stopOpacity="0" />
                    </radialGradient>
                    <g id="sbFir">
                      <path
                        d="M0 -40 L11 -22 L5.5 -22 L16 -5 L8.5 -5 L20 12 H-20 L-8.5 -5 L-16 -5 L-5.5 -22 L-11 -22 Z"
                        fill="url(#sbTreeGrad)"
                      />
                    </g>
                  </defs>

                  {/* Звёзды в стекле */}
                  <g fill="#e6f1ff">
                    <circle cx="36" cy="56" r=".85" opacity=".7" />
                    <circle cx="58" cy="42" r=".7" opacity=".55" />
                    <circle cx="148" cy="40" r=".85" opacity=".7" />
                    <circle cx="166" cy="62" r=".7" opacity=".55" />
                    <circle cx="74" cy="102" r=".7" opacity=".5" />
                    <circle cx="128" cy="108" r=".8" opacity=".6" />
                    <circle cx="48" cy="118" r=".65" opacity=".45" />
                    <circle cx="152" cy="124" r=".7" opacity=".5" />
                    <circle cx="86" cy="58" r=".65" opacity=".5" />
                    <circle cx="118" cy="46" r=".7" opacity=".55" />
                    <circle cx="170" cy="84" r=".6" opacity=".45" />
                    <circle cx="30" cy="86" r=".6" opacity=".45" />
                  </g>

                  {/* Сияние за компасом */}
                  <circle cx="100" cy="82" r="46" fill="url(#sbWinGlow)" opacity=".22" />

                  {/* Компас (геометрия логотипа, вписан в шар) */}
                  <g className="sb-compass" transform="translate(100 82) scale(0.78)">
                    <circle className="sbc-ring" cx="0" cy="0" r="34" />
                    <path className="sbc-line" d="M0 -41 L7 -7 L0 0 L-7 -7 Z" />
                    <path className="sbc-line" d="M0 41 L-7 7 L0 0 L7 7 Z" />
                    <path className="sbc-line" d="M-41 0 L-7 -7 L0 0 L-7 7 Z" />
                    <path className="sbc-line" d="M41 0 L7 7 L0 0 L7 -7 Z" />
                    <path className="sbc-fill" d="M0 -29 L4 -4 L0 0 L-4 -4 Z" />
                    <circle className="sbc-node" cx="0" cy="0" r="5.2" />
                    <circle className="sbc-bead" cx="0" cy="0" r="3.4" />
                    <circle className="sbc-glint" cx="-0.9" cy="-0.9" r="1.05" />
                    <g className="sbc-crown">
                      <path
                        className="sbc-star"
                        d="M0 -54 Q2.4 -47 10 -43.5 Q2.4 -40 0 -33 Q-2.4 -40 -10 -43.5 Q-2.4 -47 0 -54 Z"
                      />
                      <path
                        className="sbc-star-core"
                        d="M0 -49.5 Q1.2 -45.4 5 -43.5 Q1.2 -41.6 0 -37.5 Q-1.2 -41.6 -5 -43.5 Q-1.2 -45.4 0 -49.5 Z"
                      />
                    </g>
                  </g>

                  {/* Дальние холмы */}
                  <path
                    d="M0 162 Q42 146 96 154 T200 148 V200 H0 Z"
                    fill="url(#sbHillGrad)"
                  />

                  {/* Ели */}
                  <use href="#sbFir" transform="translate(46 162) scale(1.15)" />
                  <use href="#sbFir" transform="translate(67 162) scale(0.86)" />
                  <use href="#sbFir" transform="translate(136 162) scale(0.9)" />
                  <use href="#sbFir" transform="translate(156 162) scale(1.2)" />

                  {/* Домик с тёплым окном */}
                  <rect x="90" y="150" width="21" height="15" rx="1" fill="#1a2c44" />
                  <path d="M86.5 150.5 L100.5 139.5 L114.5 150.5 Z" fill="#c94c40" />
                  <path
                    d="M86.5 150.5 L100.5 139.5 L114.5 150.5"
                    fill="none"
                    stroke="rgba(255,235,220,.45)"
                    strokeWidth="1"
                    strokeLinejoin="round"
                  />
                  <g className="sb-cabin-win">
                    <rect x="97" y="153" width="7" height="7" rx="1" fill="#ffd27a" />
                    <path
                      d="M100.5 153 V160 M97 156.5 H104"
                      stroke="#8a5a24"
                      strokeWidth=".9"
                      fill="none"
                    />
                  </g>

                  {/* Передний снежный склон */}
                  <path
                    d="M0 180 Q46 164 100 164 T200 180 V200 H0 Z"
                    fill="url(#sbSnowGrad)"
                  />
                  <circle cx="100" cy="157" r="16" fill="url(#sbWinGlow)" opacity=".62" />

                  {/* Искры */}
                  <g className="sb-sparkles">
                    <path
                      className="sb-spark s1"
                      d="M38 96 Q38.6 99.4 42 100 Q38.6 100.6 38 104 Q37.4 100.6 34 100 Q37.4 99.4 38 96 Z"
                    />
                    <path
                      className="sb-spark s2"
                      d="M162 102 Q162.6 105.4 166 106 Q162.6 106.6 162 110 Q161.4 106.6 158 106 Q161.4 105.4 162 102 Z"
                    />
                    <path
                      className="sb-spark s3"
                      d="M54 70 Q54.4 72.2 56.6 72.6 Q54.4 73 54 75.2 Q53.6 73 51.4 72.6 Q53.6 72.2 54 70 Z"
                    />
                    <path
                      className="sb-spark s4"
                      d="M146 62 Q146.5 64.6 149 65 Q146.5 65.4 146 68 Q145.5 65.4 143 65 Q145.5 64.6 146 62 Z"
                    />
                  </g>
                </svg>
                <canvas className="sb-snow" ref={canvasRef} aria-hidden="true" />
                <span className="sb-glass-hi" aria-hidden="true" />
                <span className="sb-glass-hi2" aria-hidden="true" />
                <span className="sb-glass-rim" aria-hidden="true" />
              </div>

              {/* Золотая подставка с гравировкой */}
              <div className="sb-base" aria-hidden="true">
                <span className="sb-base-plate">{APP_NAME}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="sb-count">
          <span className="sb-cd">
            <b>{countdown.days.value}</b>
            <i>{countdown.days.label}</i>
          </span>
          <span className="sb-dot" aria-hidden="true">
            ·
          </span>
          <span className="sb-cd">
            <b>{countdown.hours.value}</b>
            <i>{countdown.hours.label}</i>
          </span>
          <span className="sb-dot" aria-hidden="true">
            ·
          </span>
          <span className="sb-cd">
            <b>{countdown.minutes.value}</b>
            <i>{countdown.minutes.label}</i>
          </span>
          <span className="sb-dot" aria-hidden="true">
            ·
          </span>
          <span className="sb-cd">
            <b>{countdown.seconds.value}</b>
            <i>{countdown.seconds.label}</i>
          </span>
        </div>
      </div>
    </div>
  )
}
