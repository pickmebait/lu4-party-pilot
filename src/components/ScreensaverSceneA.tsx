import { useEffect, useRef, type CSSProperties } from 'react'
import type { NewYearCountdown } from '@/lib/newyear'

const SA_LIGHTS: [number, number, number, string, string][] = [
  // Левая большая ель
  [50, 92, 2.8, '#ffd67a', '-0.4s'],
  [76, 130, 2.5, '#ff8a72', '-1.7s'],
  [40, 182, 2.4, '#9fd8ff', '-2.5s'],
  [100, 236, 2.8, '#ffd67a', '-0.9s'],
  [30, 268, 2.4, '#ff8a72', '-2.1s'],
  // Вторая слева
  [122, 142, 2.4, '#ffd67a', '-1.1s'],
  [140, 172, 2.2, '#9fd8ff', '-2.7s'],
  [108, 196, 2.3, '#ff8a72', '-0.3s'],
  [146, 228, 2.5, '#ffd67a', '-1.9s'],
  [118, 262, 2.3, '#9fd8ff', '-0.8s'],
  // Третья слева
  [184, 176, 2.1, '#ff8a72', '-2.3s'],
  [198, 202, 2.1, '#ffd67a', '-0.6s'],
  [170, 224, 2, '#9fd8ff', '-1.5s'],
  [206, 246, 2.1, '#ffd67a', '-2.9s'],
  // Четвёртая и пятая слева
  [236, 224, 1.9, '#ffd67a', '-0.9s'],
  [246, 246, 1.9, '#9fd8ff', '-2s'],
  [228, 264, 1.9, '#ff8a72', '-1.2s'],
  [286, 242, 1.7, '#ffd67a', '-2.6s'],
  [292, 258, 1.7, '#9fd8ff', '-0.5s'],
  [281, 274, 1.7, '#ff8a72', '-1.8s'],
  // Правая большая ель
  [1382, 92, 2.8, '#ffd67a', '-1.3s'],
  [1360, 132, 2.5, '#ff8a72', '-0.2s'],
  [1404, 180, 2.4, '#9fd8ff', '-2.4s'],
  [1344, 230, 2.8, '#ffd67a', '-1.6s'],
  [1416, 270, 2.4, '#ff8a72', '-0.7s'],
  // Вторая справа
  [1316, 140, 2.4, '#ffd67a', '-2.2s'],
  [1298, 170, 2.2, '#9fd8ff', '-0.4s'],
  [1332, 194, 2.3, '#ff8a72', '-1.5s'],
  [1292, 226, 2.5, '#ffd67a', '-2.8s'],
  [1334, 258, 2.3, '#9fd8ff', '-0.9s'],
  // Третья справа
  [1252, 174, 2.1, '#ff8a72', '-1.1s'],
  [1268, 200, 2.1, '#ffd67a', '-2.5s'],
  [1240, 222, 2, '#9fd8ff', '-0.6s'],
  [1270, 242, 2.1, '#ff8a72', '-1.9s'],
  // Четвёртая и пятая справа
  [1198, 220, 1.9, '#ffd67a', '-2.7s'],
  [1206, 242, 1.9, '#9fd8ff', '-1.4s'],
  [1190, 260, 1.9, '#ff8a72', '-0.3s'],
  [1152, 243, 1.7, '#ffd67a', '-1.7s'],
  [1159, 260, 1.7, '#9fd8ff', '-2.3s'],
  [1146, 276, 1.7, '#ff8a72', '-0.8s'],
  // Дальние ели
  [892, 268, 1.5, '#9fd8ff', '-1.2s'],
  [944, 262, 1.5, '#ffd67a', '-2.1s'],
  [996, 262, 1.5, '#ff8a72', '-0.5s'],
]

interface Star {
  x: number
  y: number
  r: number
  a: number
  ph: number
  sp: number
  c: number[]
  bright: boolean
}

interface Flake {
  x: number
  y: number
  depth: number
  r: number
  vy: number
  alpha: number
  sway: number
  swaySp: number
  ph: number
  halo: boolean
}

interface Meteor {
  x0: number
  y0: number
  angle: number
  speed: number
  dur: number
  t0: number
  len: number
  width: number
}

const TAU = Math.PI * 2
const STAR_COLORS = [
  [222, 236, 255],
  [222, 236, 255],
  [206, 226, 255],
  [255, 240, 214],
  [255, 222, 158],
]

/**
 * Сцена A · «Полярная ночь».
 *
 * Canvas: мерцающие звёзды, редкие метеоры (раз в 4–8 с) и трёхслойный
 * параллакс-снегопад. HTML/CSS: созвездие-компас, горизонт с елями и домиком.
 * При prefers-reduced-motion рисуется один статичный кадр без анимации.
 */
export function ScreensaverSceneA({
  active,
  countdown,
}: {
  active: boolean
  countdown: NewYearCountdown
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const skyRef = useRef<HTMLCanvasElement>(null)
  const snowRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!active) return
    const host = hostRef.current
    const sky = skyRef.current
    const snow = snowRef.current
    if (!host || !sky || !snow) return
    const sctx = sky.getContext('2d')
    const nctx = snow.getContext('2d')
    if (!sctx || !nctx) return

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const rand = (a: number, b: number) => a + Math.random() * (b - a)
    const pick = (arr: number[][]) => arr[(Math.random() * arr.length) | 0]

    let W = 0
    let H = 0
    let DPR = 1
    let observedW = 0
    let observedH = 0
    let stars: Star[] = []
    let flares: Star[] = []
    let flakes: Flake[] = []
    let meteor: Meteor | null = null
    let nextMeteorAt = 0
    let raf = 0
    let running = false
    let lastNow = 0

    function seedStars() {
      const count = Math.round(Math.min(230, Math.max(80, (W * H) / 6200)))
      stars = []
      flares = []
      for (let i = 0; i < count; i++) {
        const bright = Math.random() < 0.075
        const s: Star = {
          x: Math.random() * W,
          y: Math.pow(Math.random(), 1.22) * H * 0.86,
          r: bright ? rand(1.35, 1.95) : rand(0.45, 1.25),
          a: bright ? rand(0.75, 1) : rand(0.28, 0.8),
          ph: rand(0, TAU),
          sp: rand(0.0009, 0.0028),
          c: pick(STAR_COLORS),
          bright,
        }
        stars.push(s)
        if (bright && flares.length < 6) flares.push(s)
      }
      // Несколько крупных звёзд с лучами в кадре всегда.
      for (let i = 0; i < 5; i++) {
        const s: Star = {
          x: rand(W * 0.05, W * 0.95),
          y: rand(H * 0.06, H * 0.5),
          r: rand(1.4, 2),
          a: rand(0.8, 1),
          ph: rand(0, TAU),
          sp: rand(0.001, 0.002),
          c: [255, 240, 214],
          bright: true,
        }
        stars.push(s)
        flares.push(s)
      }
    }

    function seedSnow() {
      const count = Math.round(Math.min(200, Math.max(64, (W * H) / 8600)))
      flakes = []
      for (let i = 0; i < count; i++) {
        const depth = Math.pow(Math.random(), 1.25)
        flakes.push({
          x: Math.random() * W,
          y: Math.random() * H,
          depth,
          r: 0.8 + depth * depth * 2.5 + Math.random() * 0.5,
          vy: 24 + depth * 74 + rand(-6, 8),
          alpha: 0.24 + depth * 0.58,
          sway: 5 + depth * 22,
          swaySp: rand(0.0005, 0.0016),
          ph: rand(0, TAU),
          halo: depth > 0.72,
        })
      }
    }

    function drawMeteor(g: CanvasRenderingContext2D, m: Meteor, p: number) {
      const el = (p * m.dur) / 1000
      const dist = m.speed * el
      const c = Math.cos(m.angle)
      const s = Math.sin(m.angle)
      const hx = m.x0 + c * dist
      const hy = m.y0 + s * dist
      const fade = Math.min(1, p / 0.12) * Math.min(1, (1 - p) / 0.35)
      if (fade <= 0) return
      const tx = hx - c * m.len
      const ty = hy - s * m.len

      const grad = g.createLinearGradient(hx, hy, tx, ty)
      grad.addColorStop(0, `rgba(240, 247, 255, ${0.95 * fade})`)
      grad.addColorStop(0.22, `rgba(190, 224, 255, ${0.5 * fade})`)
      grad.addColorStop(1, 'rgba(140, 190, 255, 0)')

      g.save()
      g.strokeStyle = grad
      g.lineWidth = m.width
      g.lineCap = 'round'
      g.beginPath()
      g.moveTo(hx, hy)
      g.lineTo(tx, ty)
      g.stroke()

      const halo = g.createRadialGradient(hx, hy, 0, hx, hy, 11)
      halo.addColorStop(0, `rgba(255, 248, 226, ${0.9 * fade})`)
      halo.addColorStop(0.35, `rgba(200, 230, 255, ${0.35 * fade})`)
      halo.addColorStop(1, 'rgba(180, 220, 255, 0)')
      g.fillStyle = halo
      g.beginPath()
      g.arc(hx, hy, 11, 0, TAU)
      g.fill()
      g.restore()
    }

    function drawSky(now: number, animate: boolean) {
      const g = sctx!
      g.clearRect(0, 0, W, H)

      for (const s of stars) {
        const tw = animate ? 0.64 + 0.36 * Math.sin(now * s.sp + s.ph) : 0.82
        g.fillStyle = `rgba(${s.c[0]}, ${s.c[1]}, ${s.c[2]}, ${(s.a * tw).toFixed(3)})`
        g.beginPath()
        g.arc(s.x, s.y, s.r, 0, TAU)
        g.fill()
      }

      for (const s of flares) {
        const tw = animate ? 0.55 + 0.45 * Math.sin(now * s.sp * 1.3 + s.ph) : 0.8
        const len = s.r * (4.2 + tw * 2.6)
        g.save()
        g.translate(s.x, s.y)
        const grad = g.createLinearGradient(0, 0, len, 0)
        grad.addColorStop(0, `rgba(${s.c[0]}, ${s.c[1]}, ${s.c[2]}, ${(0.55 * tw).toFixed(3)})`)
        grad.addColorStop(1, 'rgba(255, 255, 255, 0)')
        g.strokeStyle = grad
        g.lineWidth = 0.9
        for (let k = 0; k < 4; k++) {
          g.rotate(Math.PI / 2)
          g.beginPath()
          g.moveTo(0, 0)
          g.lineTo(len, 0)
          g.stroke()
        }
        g.restore()
      }

      if (!animate) return

      if (!meteor && now >= nextMeteorAt) {
        const speed = rand(520, 780)
        const dur = rand(720, 1080)
        meteor = {
          x0: W * rand(0.32, 0.9),
          y0: H * rand(0.05, 0.34),
          angle: Math.PI * rand(0.725, 0.79),
          speed,
          dur,
          t0: now,
          len: rand(120, 190) * Math.min(1.15, Math.max(0.7, W / 1200)),
          width: rand(1.4, 2.2),
        }
      }
      if (meteor) {
        const el = now - meteor.t0
        if (el >= meteor.dur) {
          meteor = null
          nextMeteorAt = now + rand(3800, 7600)
        } else {
          drawMeteor(g, meteor, el / meteor.dur)
        }
      }
    }

    function stepSnow(dt: number, now: number) {
      const wind = Math.sin(now * 0.00016) * 24 + Math.sin(now * 0.00007 + 1.7) * 12
      for (const f of flakes) {
        f.y += f.vy * dt
        f.x += (wind * (0.35 + f.depth * 0.9) + Math.sin(now * f.swaySp + f.ph) * f.sway) * dt
        if (f.y > H + 8) {
          f.y = -8
          f.x = Math.random() * (W + 40) - 20
        } else if (f.y < -20) {
          f.y = H + 8
        }
        if (f.x < -12) f.x += W + 24
        else if (f.x > W + 12) f.x -= W + 24
      }
    }

    function drawSnow() {
      const g = nctx!
      g.clearRect(0, 0, W, H)
      for (const f of flakes) {
        if (f.halo) {
          g.fillStyle = `rgba(214, 234, 255, ${(f.alpha * 0.16).toFixed(3)})`
          g.beginPath()
          g.arc(f.x, f.y, f.r * 2.6, 0, TAU)
          g.fill()
        }
        g.fillStyle = `rgba(230, 242, 255, ${f.alpha.toFixed(3)})`
        g.beginPath()
        g.arc(f.x, f.y, f.r, 0, TAU)
        g.fill()
      }
    }

    function renderStatic() {
      if (!W || !H) return
      meteor = null
      drawSky(0, false)
      drawSnow()
    }

    function resize() {
      const w = host!.clientWidth || window.innerWidth
      const h = host!.clientHeight || window.innerHeight
      if (w < 2 || h < 2) return
      if (w === observedW && h === observedH && W === w && H === h) return
      observedW = W = w
      observedH = H = h
      DPR = Math.min(2, window.devicePixelRatio || 1)
      for (const c of [sky!, snow!]) {
        c.width = Math.round(W * DPR)
        c.height = Math.round(H * DPR)
      }
      sctx!.setTransform(DPR, 0, 0, DPR, 0, 0)
      nctx!.setTransform(DPR, 0, 0, DPR, 0, 0)
      seedStars()
      seedSnow()
      meteor = null
      if (!running) renderStatic()
    }

    function frame(now: number) {
      if (!running) return
      let dt = (now - lastNow) / 1000
      if (!(dt > 0) || dt > 0.06) dt = 0.016
      lastNow = now
      drawSky(now, true)
      stepSnow(dt, now)
      drawSnow()
      raf = requestAnimationFrame(frame)
    }

    function start() {
      resize()
      if (running) return
      renderStatic()
      if (mq.matches) return
      running = true
      lastNow = performance.now()
      nextMeteorAt = lastNow + rand(1500, 3400)
      meteor = null
      raf = requestAnimationFrame(frame)
    }

    function stop() {
      running = false
      cancelAnimationFrame(raf)
      raf = 0
      meteor = null
    }

    const onMq = () => {
      if (mq.matches) {
        stop()
        renderStatic()
      } else if (!running) {
        start()
      }
    }

    let ro: ResizeObserver | undefined
    if (window.ResizeObserver) {
      ro = new ResizeObserver(() => resize())
      ro.observe(host!)
    }
    window.addEventListener('resize', resize)
    mq.addEventListener?.('change', onMq)

    start()

    return () => {
      stop()
      ro?.disconnect()
      window.removeEventListener('resize', resize)
      mq.removeEventListener?.('change', onMq)
    }
  }, [active])

  return (
    <div className="scene scene-a" ref={hostRef}>
      <div className="sa-aurora" aria-hidden="true" />
      <canvas className="sa-sky" ref={skyRef} aria-hidden="true" />
      <div className="sa-vignette" aria-hidden="true" />

      <div className="sa-content">
        <div className="sa-compass" aria-hidden="true">
          <svg viewBox="0 0 200 200" focusable="false">
            <defs>
              <radialGradient id="saCrownGrad" cx="50%" cy="50%" r="50%">
                <stop offset="0" stopColor="#ffe6a2" stopOpacity=".4" />
                <stop offset="1" stopColor="#ffe6a2" stopOpacity="0" />
              </radialGradient>
            </defs>
            <circle className="sac-dash" cx="100" cy="100" r="95" />
            <g className="sac-ticks">
              <path
                className="sac-tick"
                d="M100 3 V15 M100 185 V197 M3 100 H15 M185 100 H197 M32 32 L41 41 M159 159 L168 168 M168 32 L159 41 M41 159 L32 168"
              />
            </g>
            <circle className="sac-ring" cx="100" cy="100" r="68" />
            <g className="sac-lines">
              <path className="sac-line" d="M100 18 L114 86 L100 100 L86 86 Z" />
              <path className="sac-line" d="M100 182 L86 114 L100 100 L114 114 Z" />
              <path className="sac-line" d="M18 100 L86 86 L100 100 L86 114 Z" />
              <path className="sac-line" d="M182 100 L114 114 L100 100 L114 86 Z" />
              <path className="sac-fill" d="M100 42 L108 92 L100 100 L92 92 Z" />
            </g>
            <circle className="sac-node" cx="100" cy="100" r="10.4" />
            <circle className="sac-bead" cx="100" cy="100" r="6.8" />
            <circle className="sac-bead-glint" cx="98.1" cy="98.1" r="2.1" />
            <g className="sac-crown">
              <circle className="sac-crown-glow" cx="100" cy="16" r="30" fill="url(#saCrownGrad)" />
              <path
                className="sac-crown-star"
                d="M100 -6 Q104.2 10 122 16 Q104.2 22 100 42 Q95.8 22 78 16 Q95.8 10 100 -6 Z"
              />
              <path
                className="sac-crown-core"
                d="M100 4.4 Q102 12.8 110.8 16 Q102 19.2 100 28.4 Q98 19.2 89.2 16 Q98 12.8 100 4.4 Z"
              />
            </g>
            <g className="sa-compass-sparks">
              <path
                className="sac-spark k1"
                d="M38 27.2 Q39.4 36.6 46.8 38 Q39.4 39.4 38 48.8 Q36.6 39.4 29.2 38 Q36.6 36.6 38 27.2 Z"
              />
              <path
                className="sac-spark k2"
                d="M162 27.2 Q163.4 36.6 170.8 38 Q163.4 39.4 162 48.8 Q160.6 39.4 153.2 38 Q160.6 36.6 162 27.2 Z"
              />
              <path
                className="sac-spark k3"
                d="M162 151.2 Q163.4 160.6 170.8 162 Q163.4 163.4 162 172.8 Q160.6 163.4 153.2 162 Q160.6 160.6 162 151.2 Z"
              />
              <path
                className="sac-spark k4"
                d="M38 151.2 Q39.4 160.6 46.8 162 Q39.4 163.4 38 172.8 Q36.6 163.4 29.2 162 Q36.6 160.6 38 151.2 Z"
              />
            </g>
          </svg>
        </div>

        <p className="sa-kicker">Полярная ночь</p>
        <h1 className="sa-title">С наступающим Новым Годом!</h1>
        <p className="sa-sub">до Нового года осталось</p>

        <div className="sa-count">
          <div className="sa-unit">
            <b>{countdown.days.value}</b>
            <span>{countdown.days.label}</span>
          </div>
          <span className="sa-sep" aria-hidden="true">
            :
          </span>
          <div className="sa-unit">
            <b>{countdown.hours.value}</b>
            <span>{countdown.hours.label}</span>
          </div>
          <span className="sa-sep" aria-hidden="true">
            :
          </span>
          <div className="sa-unit">
            <b>{countdown.minutes.value}</b>
            <span>{countdown.minutes.label}</span>
          </div>
          <span className="sa-sep" aria-hidden="true">
            :
          </span>
          <div className="sa-unit">
            <b>{countdown.seconds.value}</b>
            <span>{countdown.seconds.label}</span>
          </div>
        </div>
      </div>

      <div className="sa-horizon" aria-hidden="true">
        <svg viewBox="0 0 1440 320" preserveAspectRatio="xMidYMax meet" focusable="false">
          <defs>
            <linearGradient id="saRidge1" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#0f223b" />
              <stop offset="1" stopColor="#0a182c" />
            </linearGradient>
            <linearGradient id="saGround" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#0b1a2f" />
              <stop offset="1" stopColor="#060f1d" />
            </linearGradient>
            <linearGradient id="saFore" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#081323" />
              <stop offset="1" stopColor="#040a14" />
            </linearGradient>
            <linearGradient id="saTree" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#183352" />
              <stop offset="1" stopColor="#071222" />
            </linearGradient>
            <linearGradient id="saTreeFar" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#162e4c" />
              <stop offset="1" stopColor="#0b1b30" />
            </linearGradient>
            <radialGradient id="saWinGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0" stopColor="#ffcf7a" stopOpacity=".62" />
              <stop offset="1" stopColor="#ffcf7a" stopOpacity="0" />
            </radialGradient>
            <filter id="saLightGlow" x="-200%" y="-200%" width="500%" height="500%">
              <feGaussianBlur stdDeviation="2.2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <g id="saFir">
              <path d="M0 -100 L17 -64 L8 -64 L27 -28 L14 -28 L36 8 H-36 L-14 -28 L-27 -28 L-8 -64 L-17 -64 Z" />
            </g>
            <g id="saFirFar">
              <path d="M0 -100 L17 -64 L8 -64 L27 -28 L14 -28 L36 8 H-36 L-14 -28 L-27 -28 L-8 -64 L-17 -64 Z" />
            </g>
          </defs>

          {/* Дальние гряды */}
          <path
            d="M0 150 Q180 112 360 140 T720 134 T1080 144 T1440 120 V320 H0 Z"
            fill="url(#saRidge1)"
          />
          <path d="M0 186 Q220 158 460 180 T900 176 T1440 166 V320 H0 Z" fill="#0a172b" />

          {/* Снежное поле */}
          <path d="M0 252 Q320 232 720 244 T1440 240 V320 H0 Z" fill="url(#saGround)" />
          <path
            d="M0 252 Q320 232 720 244 T1440 240"
            fill="none"
            stroke="rgba(110,152,210,.2)"
            strokeWidth="1.2"
          />

          {/* Дальние ели */}
          <g fill="url(#saTreeFar)" opacity=".78">
            <use href="#saFirFar" transform="translate(410 292) scale(0.6)" />
            <use href="#saFirFar" transform="translate(462 288) scale(0.48)" />
            <use href="#saFirFar" transform="translate(512 290) scale(0.38)" />
            <use href="#saFirFar" transform="translate(566 288) scale(0.3)" />
            <use href="#saFirFar" transform="translate(842 288) scale(0.34)" />
            <use href="#saFirFar" transform="translate(892 290) scale(0.46)" />
            <use href="#saFirFar" transform="translate(944 288) scale(0.58)" />
            <use href="#saFirFar" transform="translate(996 286) scale(0.48)" />
          </g>

          {/* Ели слева и справа */}
          <g fill="url(#saTree)">
            <use href="#saFir" transform="translate(58 316) scale(2.75)" />
            <use href="#saFir" transform="translate(122 310) scale(2)" />
            <use href="#saFir" transform="translate(184 306) scale(1.55)" />
            <use href="#saFir" transform="translate(236 308) scale(1.05)" />
            <use href="#saFir" transform="translate(286 306) scale(0.8)" />
            <use href="#saFir" transform="translate(1382 318) scale(2.8)" />
            <use href="#saFir" transform="translate(1316 312) scale(2.05)" />
            <use href="#saFir" transform="translate(1252 308) scale(1.6)" />
            <use href="#saFir" transform="translate(1198 310) scale(1.12)" />
            <use href="#saFir" transform="translate(1152 308) scale(0.82)" />
          </g>

          {/* Домик с тёплым окном */}
          <g>
            <rect x="1087" y="242" width="11" height="22" rx="1" fill="#10233c" />
            <rect x="1044" y="268" width="56" height="32" rx="2" fill="#0c1a2e" />
            <polygon points="1034,270 1072,240 1110,270" fill="#13273f" />
            <path
              d="M1034 270 L1072 240 L1110 270"
              fill="none"
              stroke="rgba(214,232,252,.5)"
              strokeWidth="1.6"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <g className="sa-window" filter="url(#saLightGlow)">
              <rect x="1056" y="277" width="20" height="16" rx="2" fill="#ffd27a" />
              <path d="M1066 277 V293 M1056 285 H1076" fill="none" stroke="#7c4a14" strokeWidth="1.2" />
            </g>
            <rect x="1084" y="280" width="10" height="20" rx="1" fill="#071322" />
          </g>

          {/* Передний сугроб */}
          <path d="M0 292 Q260 276 520 286 T1040 286 T1440 280 V320 H0 Z" fill="url(#saFore)" />
          <path
            d="M0 292 Q260 276 520 286 T1040 286 T1440 280"
            fill="none"
            stroke="rgba(140,180,230,.15)"
            strokeWidth="1.2"
          />

          <ellipse cx="1074" cy="296" rx="48" ry="13" fill="url(#saWinGlow)" opacity=".55" />

          {/* Огоньки на елях */}
          <g className="sa-lights" filter="url(#saLightGlow)">
            {SA_LIGHTS.map(([cx, cy, r, fill, tw], i) => (
              <circle
                key={i}
                className="sa-light"
                cx={cx}
                cy={cy}
                r={r}
                fill={fill}
                style={{ '--tw': tw } as CSSProperties}
              />
            ))}
          </g>
        </svg>
      </div>

      <canvas className="sa-snow" ref={snowRef} aria-hidden="true" />
    </div>
  )
}
