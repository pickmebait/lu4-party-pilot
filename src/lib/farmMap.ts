/*
 * Карта спавнов для раздела «Фарм»: панорама, зум, точки по уровням,
 * тепловые кластеры и пины. Перенесено из мокапа варианта C
 * (design-mockups/farm-common.js, класс FarmMap).
 */
import {
  CANVAS_TONES,
  esc,
  levelColor,
  type FarmCluster,
  type FarmHighlight,
  type FarmPoint,
} from './farm'

/**
 * Потолок непрозрачности слоя свечения. Кластеры рисуются в отдельный слой
 * обычным source-over (наложения цветов не выгорают в белый), а на карту слой
 * кладётся с этой непрозрачностью — суммарное перекрытие карты ограничено.
 */
const GLOW_MAX_ALPHA = 0.56

/** Масштаб карты: открываем на 300%, дальше — от 100% до 700%. */
const ZOOM_MIN = 1
const ZOOM_DEFAULT = 3
const ZOOM_MAX = 7

/**
 * Запас, на который карту можно утащить за её край.
 *
 * Боковые панели «Фарма» — плавающие оверлеи шириной до 356px (+12px отступ):
 * с открытой панелью край карты под ней иначе не рассмотреть. Запас не зависит
 * от того, открыты ли панели, поэтому карта не перекадрируется при их
 * появлении и скрытии. По горизонтали он дорастает до ширины панели, по
 * вертикали — меньше: сверху и снизу карту закрывают только тонкие плашки.
 */
const PAN_OVERSCROLL_X_MAX = 440
const PAN_OVERSCROLL_X_RATIO = 0.34
const PAN_OVERSCROLL_Y_MAX = 220

/** Круглая иконка-свойство рядом с пином (например, Reagent Cache). */
export interface FarmMapPinBadge {
  /** Путь к иконке из public (icons-mw/...). */
  icon: string
  title: string
}

export interface FarmMapPin {
  x: number
  y: number
  tone?: string
  /** Цвет пина по легенде (если не задан — берётся из tone в CSS). */
  color?: string
  /** Форма пина: круг для монстров, шестиугольник для локации. */
  shape?: 'circle' | 'hex'
  /** Крупный пин (локация). */
  big?: boolean
  label?: string
  sub?: string
  /** Готовая HTML-подсказка (например, с ценой); важнее sub, если задана. */
  subHtml?: string
  /** Круглая иконка свойства рядом с пином (Reagent Carrier → Reagent Cache). */
  badge?: FarmMapPinBadge
  active?: boolean
  /** id монстра: все метки одного монстра группируются и подсвечиваются вместе. */
  monsterId?: number
  /** id локации для пина локации. */
  zoneId?: string
  /** Точки спавна (проценты карты), которые пин не должен перекрывать. */
  avoid?: ReadonlyArray<readonly [number, number]>
  onClick?: () => void
}

export interface FarmMapOptions {
  mapUrl: string
  allPoints: FarmPoint[]
  pointsByMon: Map<number, FarmPoint[]>
  onPickMonster?: (id: number, x: number, y: number) => void
  onPickBackground?: () => void
  maxZoom?: number
}

export interface FarmMapViewport {
  left: number
  right: number
  width: number
  height: number
  cx: number
  cy: number
}

type FitPoint = { x: number; y: number } | [number, number]

/** Путь к иконке из public с учётом base Vite (в тестах без Vite — './'). */
function assetSrc(path: string): string {
  if (!path) return ''
  if (/^(https?:)?\/\//.test(path) || path.startsWith('/') || path.startsWith('data:')) return path
  const env = (import.meta as unknown as { env?: { BASE_URL?: string } }).env
  return `${env?.BASE_URL ?? './'}${path}`
}

export class FarmMap {
  readonly root: HTMLElement
  readonly view: HTMLElement
  readonly world: HTMLElement
  readonly canvas: HTMLCanvasElement
  readonly pinsEl: HTMLElement
  zoom = ZOOM_DEFAULT
  minZoom = ZOOM_MIN
  maxZoom: number
  tx = 0
  ty = 0
  vw = 0
  vh = 0
  base = 0

  private ctx: CanvasRenderingContext2D
  private zoomEl: HTMLElement
  private toolsEl: HTMLElement
  private opts: FarmMapOptions
  private drawW = 0
  private drawH = 0
  private allPoints: FarmPoint[]
  private baseBatches: Array<[string, FarmPoint[]]> = []
  private clusters: FarmCluster[] | null = null
  private highlights: FarmHighlight[] | null = null
  private glowCanvas: HTMLCanvasElement | null = null
  private glowCtx: CanvasRenderingContext2D | null = null
  private baseCanvas: HTMLCanvasElement | null = null
  private baseCtx: CanvasRenderingContext2D | null = null
  private pulseRaf = 0
  private pulseStart = 0
  private pulsePhase = 0
  private pinKey = ''
  private pinLayoutKey = ''
  private pinLayoutW = 0
  private pinPositions: Array<{ x: number; y: number; hidden?: boolean }> = []
  private pins: FarmMapPin[] = []
  private resizeObserver: ResizeObserver | null = null
  private drag: {
    id: number
    sx: number
    sy: number
    tx: number
    ty: number
    moved: number
  } | null = null

  constructor(root: HTMLElement, options: FarmMapOptions) {
    this.root = root
    this.opts = options
    this.maxZoom = options.maxZoom || ZOOM_MAX
    this.allPoints = options.allPoints

    root.classList.add('fmap')
    root.innerHTML = `
      <div class="fmap-view" aria-label="Карта спавнов">
        <div class="fmap-world">
          <img class="fmap-img" src="${esc(options.mapUrl)}" alt="" draggable="false">
        </div>
        <canvas class="fmap-dots"></canvas>
        <div class="fmap-pins"></div>
      </div>
      <div class="fmap-tools" role="group" aria-label="Масштаб карты">
        <button type="button" data-act="out" title="Уменьшить" aria-label="Уменьшить">−</button>
        <span data-zoom>300%</span>
        <button type="button" data-act="in" title="Увеличить" aria-label="Увеличить">+</button>
        <span class="sep"></span>
        <button type="button" data-act="reset" title="Сбросить масштаб" aria-label="Сбросить масштаб" style="font-size:11px">⌂</button>
      </div>`

    this.view = root.querySelector<HTMLElement>('.fmap-view')!
    this.world = root.querySelector<HTMLElement>('.fmap-world')!
    this.canvas = root.querySelector<HTMLCanvasElement>('.fmap-dots')!
    this.pinsEl = root.querySelector<HTMLElement>('.fmap-pins')!
    this.zoomEl = root.querySelector<HTMLElement>('[data-zoom]')!
    this.toolsEl = root.querySelector<HTMLElement>('.fmap-tools')!
    const ctx = this.canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D недоступен')
    this.ctx = ctx

    this.rebuildBatches()
    this.bindEvents()
    this.measure(true)

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.measure(false))
      this.resizeObserver.observe(this.view)
    }
  }

  destroy() {
    this.resizeObserver?.disconnect()
    this.resizeObserver = null
    if (this.pulseRaf && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.pulseRaf)
    }
    this.pulseRaf = 0
    this.view.removeEventListener('pointerdown', this.handleDown)
    this.view.removeEventListener('pointermove', this.handleMove)
    this.view.removeEventListener('pointerup', this.handleUp)
    this.view.removeEventListener('pointercancel', this.handleCancel)
    this.view.removeEventListener('wheel', this.handleWheel)
    this.view.removeEventListener('dblclick', this.handleDblClick)
    this.toolsEl.removeEventListener('click', this.handleToolsClick)
    this.root.classList.remove('fmap', 'dragging')
    this.root.replaceChildren()
  }

  private bindEvents() {
    this.view.addEventListener('pointerdown', this.handleDown)
    this.view.addEventListener('pointermove', this.handleMove)
    this.view.addEventListener('pointerup', this.handleUp)
    this.view.addEventListener('pointercancel', this.handleCancel)
    this.view.addEventListener('wheel', this.handleWheel, { passive: false })
    this.view.addEventListener('dblclick', this.handleDblClick)
    this.toolsEl.addEventListener('click', this.handleToolsClick)
  }

  private handleToolsClick = (event: Event) => {
    const target = event.target as Element | null
    const btn = target?.closest<HTMLButtonElement>('button[data-act]')
    if (!btn) return
    event.stopPropagation()
    const act = btn.dataset.act
    if (act === 'in') this.zoomBy(1.5)
    else if (act === 'out') this.zoomBy(1 / 1.5)
    else this.reset()
  }

  private handleDown = (event: PointerEvent) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    if ((event.target as Element | null)?.closest('.fmap-pin')) return
    this.drag = {
      id: event.pointerId,
      sx: event.clientX,
      sy: event.clientY,
      tx: this.tx,
      ty: this.ty,
      moved: 0,
    }
    try {
      this.view.setPointerCapture(event.pointerId)
    } catch {
      /* указатель мог уже отпуститься */
    }
  }

  private handleMove = (event: PointerEvent) => {
    const drag = this.drag
    if (!drag || drag.id !== event.pointerId) return
    const dx = event.clientX - drag.sx
    const dy = event.clientY - drag.sy
    drag.moved = Math.max(drag.moved, Math.hypot(dx, dy))
    if (drag.moved > 4) {
      this.root.classList.add('dragging')
      this.tx = drag.tx + dx
      this.ty = drag.ty + dy
      this.clamp()
      this.apply()
    }
  }

  private handleUp = (event: PointerEvent) => {
    const drag = this.drag
    if (!drag || drag.id !== event.pointerId) return
    const wasDrag = drag.moved > 5
    this.drag = null
    this.root.classList.remove('dragging')
    if (!wasDrag) this.handleClick()
  }

  private handleCancel = () => {
    this.drag = null
    this.root.classList.remove('dragging')
  }

  private handleWheel = (event: WheelEvent) => {
    event.preventDefault()
    const rect = this.view.getBoundingClientRect()
    const factor = Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.035 : 0.0014))
    this.setZoom(this.zoom * factor, event.clientX - rect.left, event.clientY - rect.top)
  }

  private handleDblClick = (event: MouseEvent) => {
    if ((event.target as Element | null)?.closest('.fmap-pin')) return
    const rect = this.view.getBoundingClientRect()
    if (this.zoom > 3.6) this.reset()
    else {
      this.setZoom(
        Math.min(this.maxZoom, this.zoom * 2),
        event.clientX - rect.left,
        event.clientY - rect.top,
      )
    }
  }

  measure(initial: boolean) {
    const rect = this.view.getBoundingClientRect()
    const vw = Math.max(1, rect.width)
    const vh = Math.max(1, rect.height)
    const oldBase = this.base
    let centerX = 50
    let centerY = 50
    if (!initial && oldBase) {
      centerX = ((this.vw / 2 - this.tx) / (oldBase * this.zoom)) * 100
      centerY = ((this.vh / 2 - this.ty) / (oldBase * this.zoom)) * 100
    }
    this.vw = vw
    this.vh = vh
    // contain: квадратная карта целиком видна при 100%, по краям — тёмное поле.
    this.base = Math.min(vw, vh)
    if (initial || !oldBase) {
      this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, ZOOM_DEFAULT))
      const vp = this.visibleArea()
      this.tx = vp.cx - (this.base * this.zoom) / 2
      this.ty = vp.height * 0.54 - (this.base * this.zoom) / 2
      this.clamp()
      this.apply()
      return
    }
    if (this.zoom <= 1.001) this.zoom = 1
    this.tx = vw / 2 - (centerX / 100) * this.base * this.zoom
    this.ty = vh / 2 - (centerY / 100) * this.base * this.zoom
    this.clamp()
    this.apply()
  }

  /** Насколько можно утащить карту за левый или правый край, CSS-пиксели. */
  private overscrollX(): number {
    return Math.min(PAN_OVERSCROLL_X_MAX, Math.max(96, this.vw * PAN_OVERSCROLL_X_RATIO))
  }

  /** Насколько можно утащить карту за верхний или нижний край, CSS-пиксели. */
  private overscrollY(): number {
    return Math.min(PAN_OVERSCROLL_Y_MAX, Math.max(72, this.vh * 0.22))
  }

  clamp() {
    if (this.zoom <= 1.001) this.zoom = 1
    const w = this.base * this.zoom
    const h = this.base * this.zoom
    const vp = this.visibleArea()
    const visL = vp.left
    const visR = vp.left + vp.width
    const padX = this.overscrollX()
    const padY = this.overscrollY()
    if (w <= vp.width + 0.5) {
      const center = visL + (vp.width - w) / 2
      this.tx = Math.min(center + padX, Math.max(center - padX, this.tx))
    } else {
      this.tx = Math.min(visL + padX, Math.max(visR - w - padX, this.tx))
    }
    if (h <= this.vh + 0.5) {
      const center = (this.vh - h) / 2
      this.ty = Math.min(center + padY, Math.max(center - padY, this.ty))
    } else {
      this.ty = Math.min(padY, Math.max(this.vh - h - padY, this.ty))
    }
  }

  apply() {
    /*
     * Масштабируем саму карту размером, а не transform: scale. Иначе браузер
     * растягивает уже растеризованную картинку и на 300–500% всё мыло
     * (в «Рейдах» по той же причине ширина холста задаётся в процентах).
     * Слой точек рисуется в координатах экрана и не зависит от масштаба;
     * маркеры — отдельный слой фиксированного размера над точками.
     */
    const size = this.base * this.zoom
    this.world.style.width = `${size}px`
    this.world.style.height = `${size}px`
    this.world.style.transform = `translate(${this.tx}px, ${this.ty}px)`
    this.pinsEl.style.width = `${size}px`
    this.pinsEl.style.height = `${size}px`
    this.pinsEl.style.transform = `translate(${this.tx}px, ${this.ty}px)`
    this.zoomEl.textContent = `${Math.round(this.zoom * 100)}%`
    const outBtn = this.toolsEl.querySelector<HTMLButtonElement>('[data-act="out"]')
    const inBtn = this.toolsEl.querySelector<HTMLButtonElement>('[data-act="in"]')
    if (outBtn) outBtn.disabled = this.zoom <= 1.001
    if (inBtn) inBtn.disabled = this.zoom >= this.maxZoom - 0.001
    this.root.classList.toggle('low-zoom', this.zoom <= 1.5)
    this.syncCanvas()
    this.layoutPins()
    this.draw()
  }

  /** Размер буфера точек под экран (CSS-пиксели × DPR), чтобы точки не мылились. */
  private syncCanvas() {
    const vw = Math.max(1, this.vw)
    const vh = Math.max(1, this.vh)
    const dpr = typeof window === 'undefined' ? 1 : Math.max(1, window.devicePixelRatio || 1)
    const scale = Math.max(
      0.5,
      Math.min(dpr, 4096 / Math.max(vw, vh), Math.sqrt(12_000_000 / (vw * vh))),
    )
    const W = Math.max(1, Math.round(vw * scale))
    const H = Math.max(1, Math.round(vh * scale))
    if (W === this.drawW && H === this.drawH) return
    this.drawW = W
    this.drawH = H
    this.canvas.width = W
    this.canvas.height = H
  }

  zoomBy(factor: number) {
    // Зум относительно центра видимой области.
    return this.setZoom(this.zoom * factor, this.vw / 2, this.vh / 2)
  }

  setZoom(next: number, anchorX = this.vw / 2, anchorY = this.vh / 2) {
    const z = Math.min(this.maxZoom, Math.max(this.minZoom, next))
    if (Math.abs(z - this.zoom) < 0.0001) return
    if (z <= 1.001) {
      this.zoom = 1
      this.tx = (this.vw - this.base) / 2
      this.ty = (this.vh - this.base) / 2
    } else {
      const ax = anchorX == null ? this.vw / 2 : anchorX
      const ay = anchorY == null ? this.vh / 2 : anchorY
      const worldX = (ax - this.tx) / this.zoom
      const worldY = (ay - this.ty) / this.zoom
      this.zoom = z
      this.tx = ax - worldX * z
      this.ty = ay - worldY * z
      this.clamp()
    }
    this.apply()
  }

  focus(x: number, y: number, zoom = ZOOM_DEFAULT, centerX?: number, centerY?: number) {
    const z = Math.min(this.maxZoom, Math.max(this.minZoom, zoom))
    this.zoom = z
    if (z <= 1.001) {
      this.tx = (this.vw - this.base) / 2
      this.ty = (this.vh - this.base) / 2
    } else {
      const cx = centerX == null ? this.vw / 2 : centerX
      const cy = centerY == null ? this.vh / 2 : centerY
      this.tx = cx - (x / 100) * this.base * z
      this.ty = cy - (y / 100) * this.base * z
    }
    this.clamp()
    this.apply()
  }

  reset() {
    this.zoom = 1
    this.tx = (this.vw - this.base) / 2
    this.ty = (this.vh - this.base) / 2
    this.apply()
  }

  /**
   * Рабочая область карты.
   *
   * Камера и ограничения перетаскивания считаются от всего поля карты и не
   * зависят от того, открыты ли боковые панели: панели — плавающие
   * оверлеи, а их появление и скрытие не должно сдвигать или перекадрировать
   * карту. Центр экрана карты — всегда геометрический центр поля. Чтобы края
   * карты можно было рассмотреть из-под панелей, clamp() разрешает утащить
   * её за край на постоянный запас в обе стороны, независимо от панелей.
   */
  visibleArea(): FarmMapViewport {
    return { left: 0, right: 0, width: this.vw, height: this.vh, cx: this.vw / 2, cy: this.vh / 2 }
  }

  /** Центрирует карту на выбранном наборе точек, сохраняя текущий масштаб. */
  centerOn(points: ReadonlyArray<FitPoint> | null | undefined) {
    if (!points || !points.length) return
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const p of points) {
      const x = Array.isArray(p) ? p[0] : p.x
      const y = Array.isArray(p) ? p[1] : p.y
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
    const vp = this.visibleArea()
    this.focus((minX + maxX) / 2, (minY + maxY) / 2, this.zoom, vp.cx, vp.height * 0.54)
  }

  /*
   * Маленькие точки спавна на холсте — не кликабельные: выбор идёт только по
   * пинам. Клик по фону карты оставлен как «клик мимо».
   */
  private handleClick() {
    this.opts.onPickBackground?.()
  }

  // Клики по маленьким точкам спавна отключены — выбор идёт только по пинам.
  setPickScope(_ids: number[] | null) {}

  /** Новые точки (например, после пересчёта модели по ценам пати). */
  setPoints(allPoints: FarmPoint[], _pointsByMon: Map<number, FarmPoint[]>) {
    this.allPoints = allPoints
    this.rebuildBatches()
    this.draw()
  }

  private rebuildBatches() {
    const batches = new Map<string, FarmPoint[]>()
    for (const p of this.allPoints) {
      const color = levelColor(p.lvl)
      let list = batches.get(color)
      if (!list) {
        list = []
        batches.set(color, list)
      }
      list.push(p)
    }
    this.baseBatches = [...batches]
  }

  /** Атомарно: и кластеры, и подсветка за один перерис. */
  setLayers(clusters: FarmCluster[] | null, highlights: FarmHighlight[] | null) {
    const nextClusters = clusters && clusters.length ? clusters : null
    const nextHighlights = highlights && highlights.length ? highlights : null
    const hadHighlights = Boolean(this.highlights && this.highlights.length)
    this.clusters = nextClusters
    this.highlights = nextHighlights
    if (!nextHighlights) {
      this.stopPulse()
    } else if (!hadHighlights) {
      this.pulsePhase = 0
      this.pulseStart =
        typeof performance !== 'undefined' ? performance.now() : Date.now()
    }
    this.draw()
    this.syncPulse()
  }

  setPins(pins: FarmMapPin[]) {
    this.pins = pins || []
    this.pinKey = this.pins
      .map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.shape || 'c'},${p.big ? 1 : 0}`)
      .join(';')
    this.pinsEl.innerHTML = this.pins
      .map(
        (pin, index) => `
      <button type="button" class="fmap-pin tone-${esc(pin.tone || 'gold')}${pin.shape === 'hex' ? ' pin-zone' : ''}${pin.big ? ' pin-big' : ''}${pin.active ? ' active' : ''}" data-pin="${index}" data-shape="${pin.shape === 'hex' ? 'hex' : 'circle'}"${
        pin.monsterId != null ? ` data-monster-id="${pin.monsterId}"` : ''
      }${pin.zoneId ? ` data-zone-id="${esc(pin.zoneId)}"` : ''}${
        pin.active ? ' aria-pressed="true"' : ' aria-pressed="false"'
      } style="left:${pin.x}%;top:${pin.y}%${pin.color ? `;--pin:${esc(pin.color)}` : ''}" aria-label="${esc(pin.label || '')}${pin.sub ? ` — ${esc(pin.sub)}` : ''}${pin.badge ? ` · ${esc(pin.badge.title)}` : ''}">${
        pin.badge
          ? `<span class="fmap-pin-badge" aria-hidden="true"><img src="${esc(assetSrc(pin.badge.icon))}" alt="" draggable="false"></span>`
          : ''
      }
        <span class="fmap-pin-tip">${pin.label ? `<b>${esc(pin.label)}</b>` : ''}${pin.subHtml != null ? `<small>${pin.subHtml}</small>` : pin.sub ? `<small>${esc(pin.sub)}</small>` : ''}${pin.badge ? `<small class="fmap-pin-reagent">${esc(pin.badge.title)}</small>` : ''}</span>
      </button>`,
      )
      .join('')
    this.pinsEl.querySelectorAll<HTMLButtonElement>('.fmap-pin').forEach((el) => {
      el.addEventListener('pointerdown', (event) => event.stopPropagation())
      el.addEventListener('click', (event) => {
        event.stopPropagation()
        const pin = this.pins[Number(el.dataset.pin)]
        if (pin && pin.onClick) pin.onClick()
      })
    })
    this.layoutPins(true)
  }

  private applyPinPositions() {
    const buttons = this.pinsEl.querySelectorAll<HTMLButtonElement>('.fmap-pin')
    buttons.forEach((el, index) => {
      const pos = this.pinPositions[index]
      if (!pos) return
      if (pos.hidden) {
        el.hidden = true
        return
      }
      el.hidden = false
      el.style.left = `${pos.x}px`
      el.style.top = `${pos.y}px`
    })
  }

  /**
   * Раскладывает пины без наложений и без перекрытия своих точек спавна.
   * Позиции считаются в пикселях мира при текущем масштабе: размер пина на
   * экране постоянный, поэтому при зуме раскладка пересчитывается.
   *
   * Пин не уносится далеко от своего места спавна: если в радиусе MAX_SHIFT
   * свободного места нет (очень плотный кадр на низком зуме или на телефоне),
   * пин скрывается до увеличения — иначе карта превращается в сплошную стену
   * пинов. В DOM запись остаётся, при увеличении пин появляется.
   */
  private layoutPins(force = false) {
    if (!this.pins.length) {
      this.pinPositions = []
      this.pinLayoutKey = this.pinKey
      this.pinLayoutW = this.base * this.zoom
      return
    }
    const W = Math.max(1, this.base * this.zoom)
    const same =
      !force &&
      Math.abs(this.pinLayoutW - W) < 0.01 &&
      this.pinLayoutKey === this.pinKey &&
      this.pinPositions.length === this.pins.length
    if (same) return
    const sameList =
      Math.abs(this.pinLayoutW - W) < 0.01 &&
      this.pinLayoutKey === this.pinKey &&
      this.pinPositions.length === this.pins.length
    if (sameList) {
      this.applyPinPositions()
      return
    }
    this.pinLayoutW = W
    this.pinLayoutKey = this.pinKey
    this.pinPositions = this.computePinPositions(W)
    this.applyPinPositions()
  }

  private computePinPositions(
    W: number,
  ): Array<{ x: number; y: number; hidden?: boolean }> {
    const MAX_SHIFT = Math.min(155, Math.max(60, W * 0.09))
    const pins = this.pins
    const out: Array<{ x: number; y: number; hidden?: boolean }> = new Array(pins.length)
    const placed: Array<{ x: number; y: number; hw: number; hh: number }> = []
    const grid = new Map<number, number[]>()
    const cell = 30
    const cellKey = (gx: number, gy: number) => gx * 4096 + gy
    const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi))
    const sizeOf = (p: FarmMapPin) =>
      p.big || p.shape === 'hex' ? { hw: 12, hh: 14 } : { hw: 8, hh: 8 }
    // Крупные/зонные пины ставим первыми, чтобы им хватало места.
    const order = pins
      .map((p, i) => ({ p, i }))
      .sort((a, b) => {
        const ap = a.p.shape === 'hex' || a.p.big ? 0 : 1
        const bp = b.p.shape === 'hex' || b.p.big ? 0 : 1
        return ap - bp || a.i - b.i
      })

    for (const { p, i } of order) {
      const { hw, hh } = sizeOf(p)
      const ax = (p.x / 100) * W
      const ay = (p.y / 100) * W
      const offsetY = p.big || p.shape === 'hex' ? -22 : -17
      const desiredX = clamp(ax, hw + 1, W - hw - 1)
      const desiredY = clamp(ay + offsetY, hh + 1, W - hh - 1)
      const avoid = p.avoid && p.avoid.length
        ? p.avoid.map(([px, py]) => [(px / 100) * W, (py / 100) * W] as [number, number])
        : null
      const dotMargin = 3

      const free = (cx: number, cy: number) => {
        if (cx < hw + 1 || cy < hh + 1 || cx > W - hw - 1 || cy > W - hh - 1) return false
        if (avoid) {
          for (let k = 0; k < avoid.length; k += 1) {
            if (
              Math.abs(cx - avoid[k][0]) < hw + dotMargin &&
              Math.abs(cy - avoid[k][1]) < hh + dotMargin
            ) {
              return false
            }
          }
        }
        const gx = Math.floor(cx / cell)
        const gy = Math.floor(cy / cell)
        for (let dx = -2; dx <= 2; dx += 1) {
          for (let dy = -2; dy <= 2; dy += 1) {
            const list = grid.get(cellKey(gx + dx, gy + dy))
            if (!list) continue
            for (const idx of list) {
              const q = placed[idx]
              if (
                Math.abs(cx - q.x) < hw + q.hw + 2.5 &&
                Math.abs(cy - q.y) < hh + q.hh + 2.5
              ) {
                return false
              }
            }
          }
        }
        return true
      }

      let pos: { x: number; y: number } | null = null
      if (free(desiredX, desiredY)) {
        pos = { x: desiredX, y: desiredY }
      } else {
        const start = (i * 2.399963229728653) % (Math.PI * 2)
        for (let radius = 9; radius <= MAX_SHIFT && !pos; radius += 9) {
          const steps = Math.max(8, Math.min(32, Math.round((2 * Math.PI * radius) / 14)))
          for (let s = 0; s < steps; s += 1) {
            const ang = start + (s * Math.PI * 2) / steps
            const cx = desiredX + Math.cos(ang) * radius
            const cy = desiredY + Math.sin(ang) * radius
            if (free(cx, cy)) {
              pos = { x: cx, y: cy }
              break
            }
          }
        }
      }
      if (!pos) {
        if (p.shape === 'hex' || p.big) {
          // Пины локаций не прячем даже в плотном кадре: они всегда видны,
          // пока не скрыты легендой или фильтрами.
          pos = { x: desiredX, y: desiredY }
        } else {
          out[i] = { x: 0, y: 0, hidden: true }
          continue
        }
      }
      out[i] = pos
      const gx = Math.floor(pos.x / cell)
      const gy = Math.floor(pos.y / cell)
      const key = cellKey(gx, gy)
      let list = grid.get(key)
      if (!list) {
        list = []
        grid.set(key, list)
      }
      list.push(placed.length)
      placed.push({ x: pos.x, y: pos.y, hw, hh })
    }
    return out
  }

  private ensureBase(W: number, H: number): CanvasRenderingContext2D | null {
    if (!this.baseCanvas) {
      this.baseCanvas = document.createElement('canvas')
      this.baseCtx = this.baseCanvas.getContext('2d')
    }
    if (!this.baseCtx) return null
    if (this.baseCanvas.width !== W) this.baseCanvas.width = W
    if (this.baseCanvas.height !== H) this.baseCanvas.height = H
    return this.baseCtx
  }

  private stopPulse() {
    if (this.pulseRaf && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.pulseRaf)
    }
    this.pulseRaf = 0
    this.pulseStart = 0
    this.pulsePhase = 0
  }

  private syncPulse() {
    const active = Boolean(this.highlights && this.highlights.length)
    if (!active) {
      if (this.pulseRaf || this.pulseStart) this.stopPulse()
      return
    }
    if (this.pulseRaf || typeof requestAnimationFrame === 'undefined') return
    if (!this.pulseStart) this.pulseStart = performance.now()
    const tick = (now: number) => {
      this.pulseRaf = 0
      if (!this.highlights || !this.highlights.length) return
      this.pulsePhase = ((now - this.pulseStart) / 1000) % 120
      this.renderPulse()
      this.pulseRaf = requestAnimationFrame(tick)
    }
    this.pulseRaf = requestAnimationFrame(tick)
  }

  private renderPulse() {
    const ctx = this.ctx
    const W = this.canvas.width
    const H = this.canvas.height
    if (!W || !H) return
    if (!this.baseCanvas) {
      this.draw()
      return
    }
    ctx.clearRect(0, 0, W, H)
    ctx.drawImage(this.baseCanvas, 0, 0)
    this.renderHighlights(ctx, this.pulsePhase)
  }

  private renderHighlights(ctx: CanvasRenderingContext2D, phase: number) {
    const W = this.canvas.width
    const H = this.canvas.height
    if (!W || !H || !this.highlights || !this.highlights.length) return
    const vw = Math.max(1, this.vw)
    const unit = W / vw
    const scale = Math.max(1, this.base * this.zoom)
    const tx = this.tx
    const ty = this.ty
    const rHi = Math.max(1.9, (this.base * 3.8) / 2000) * unit
    const rHiDim = Math.max(1.1, (this.base * 2.2) / 2000) * unit
    const pad = 12
    const minX = ((-pad - tx) / scale) * 100
    const maxX = ((vw + pad - tx) / scale) * 100
    const minY = ((-pad - ty) / scale) * 100
    const maxY = ((this.vh + pad - ty) / scale) * 100
    const inView = (p: { x: number; y: number }) =>
      p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY
    const px = (p: { x: number; y: number }) => (tx + (p.x / 100) * scale) * unit
    const py = (p: { x: number; y: number }) => (ty + (p.y / 100) * scale) * unit

    // Плавная волна: выбранные точки спавна «дышат» радиусом и свечением.
    const wave = 0.5 - 0.5 * Math.cos((phase * Math.PI * 2) / 1.4)
    const buckets = new Map<string, FarmHighlight[]>()
    for (const p of this.highlights) {
      const key = `${p.tone || 'gold'}|${p.color || ''}`
      let list = buckets.get(key)
      if (!list) {
        list = []
        buckets.set(key, list)
      }
      list.push(p)
    }
    for (const [, list] of buckets) {
      const tone = list[0].tone || 'gold'
      const color = list[0].color || CANVAS_TONES[tone] || '#f0d264'
      const dim = tone === 'dim'
      if (!dim) {
        // Пульсирующая точка: белый кружок внутри, вокруг — цветное кольцо,
        // свечение и расходящаяся волна цвета самой метки.
        const ringR = rHi * (1.55 + 1.8 * wave)
        ctx.save()
        ctx.strokeStyle = color
        ctx.shadowColor = color
        ctx.shadowBlur = (4 + 7 * wave) * unit
        ctx.globalAlpha = 0.82 - 0.52 * wave
        ctx.lineWidth = Math.max(1, (1.1 + 0.25 * wave) * unit)
        ctx.beginPath()
        for (const p of list) {
          if (!inView(p)) continue
          const x = px(p)
          const y = py(p)
          ctx.moveTo(x + ringR, y)
          ctx.arc(x, y, ringR, 0, Math.PI * 2)
        }
        ctx.stroke()
        ctx.restore()

        const outerR = rHi * (1.12 + 0.45 * wave)
        ctx.save()
        ctx.fillStyle = color
        ctx.shadowColor = color
        ctx.shadowBlur = (5 + 6 * wave) * unit
        ctx.globalAlpha = 0.92
        ctx.beginPath()
        for (const p of list) {
          if (!inView(p)) continue
          const x = px(p)
          const y = py(p)
          ctx.moveTo(x + outerR, y)
          ctx.arc(x, y, outerR, 0, Math.PI * 2)
        }
        ctx.fill()
        ctx.restore()

        const coreR = Math.max(1.45 * unit, rHi * 0.78)
        ctx.save()
        ctx.fillStyle = '#ffffff'
        ctx.globalAlpha = 0.98
        ctx.beginPath()
        for (const p of list) {
          if (!inView(p)) continue
          const x = px(p)
          const y = py(p)
          ctx.moveTo(x + coreR, y)
          ctx.arc(x, y, coreR, 0, Math.PI * 2)
        }
        ctx.fill()
        ctx.restore()
        continue
      }

      const radius = rHiDim
      ctx.save()
      ctx.fillStyle = color
      ctx.shadowColor = color
      ctx.shadowBlur = 0
      ctx.globalAlpha = 0.3
      ctx.beginPath()
      for (const p of list) {
        if (!inView(p)) continue
        const x = px(p)
        const y = py(p)
        ctx.moveTo(x + radius, y)
        ctx.arc(x, y, radius, 0, Math.PI * 2)
      }
      ctx.fill()
      ctx.restore()
    }
  }

  private ensureGlow(W: number, H: number): CanvasRenderingContext2D | null {
    if (!this.glowCanvas) {
      this.glowCanvas = document.createElement('canvas')
      this.glowCtx = this.glowCanvas.getContext('2d')
    }
    if (!this.glowCtx) return null
    if (this.glowCanvas.width !== W) this.glowCanvas.width = W
    if (this.glowCanvas.height !== H) this.glowCanvas.height = H
    return this.glowCtx
  }

  draw() {
    const ctx = this.ctx
    const W = this.canvas.width
    const H = this.canvas.height
    if (!W || !H) return
    const base = this.ensureBase(W, H)
    const baseCanvas = this.baseCanvas
    if (!base || !baseCanvas) return
    const bctx = base
    const vw = Math.max(1, this.vw)
    const unit = W / vw // пикселей буфера на CSS-пиксель экрана
    const scale = Math.max(1, this.base * this.zoom) // размер мира в CSS-пикселях
    const tx = this.tx
    const ty = this.ty
    const hasHl = Boolean(this.highlights && this.highlights.length)
    const hasClusters = Boolean(this.clusters && this.clusters.length)
    // Постоянные радиусы на экране (CSS-пиксели), как у маркеров карты.
    const rBase = Math.max(1, (this.base * 2.3) / 2000) * unit
    const rDim = Math.max(0.7, (this.base * 1.7) / 2000) * unit
    // Видимая часть мира в процентах: точки за экраном не рисуем.
    const pad = 12
    const minX = ((-pad - tx) / scale) * 100
    const maxX = ((vw + pad - tx) / scale) * 100
    const minY = ((-pad - ty) / scale) * 100
    const maxY = ((this.vh + pad - ty) / scale) * 100
    const inView = (p: { x: number; y: number }) =>
      p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY
    const px = (p: { x: number; y: number }) => (tx + (p.x / 100) * scale) * unit
    const py = (p: { x: number; y: number }) => (ty + (p.y / 100) * scale) * unit

    bctx.clearRect(0, 0, W, H)

    const drawBase = () => {
      bctx.globalAlpha = 0.62
      for (const [color, list] of this.baseBatches) {
        bctx.fillStyle = color
        bctx.beginPath()
        for (const p of list) {
          if (!inView(p)) continue
          const x = px(p)
          const y = py(p)
          bctx.moveTo(x + rBase, y)
          bctx.arc(x, y, rBase, 0, Math.PI * 2)
        }
        bctx.fill()
      }
      bctx.globalAlpha = 1
    }

    if (!hasHl && !hasClusters) {
      drawBase()
      ctx.clearRect(0, 0, W, H)
      ctx.drawImage(baseCanvas, 0, 0)
      return
    }

    // Приглушённый фоновый слой всех точек.
    bctx.fillStyle = '#8b96ad'
    bctx.globalAlpha = 0.16
    bctx.beginPath()
    for (const p of this.allPoints) {
      if (!inView(p)) continue
      const x = px(p)
      const y = py(p)
      bctx.moveTo(x + rDim, y)
      bctx.arc(x, y, rDim, 0, Math.PI * 2)
    }
    bctx.fill()
    bctx.globalAlpha = 1

    // Тепловые пятна кластеров: отдельный слой, обычное наложение без 'lighter'.
    if (this.clusters) {
      const gctx = this.ensureGlow(W, H)
      const glowCanvas = this.glowCanvas
      if (gctx && glowCanvas) {
        gctx.clearRect(0, 0, W, H)
        gctx.save()
        gctx.globalCompositeOperation = 'source-over'
        // Слабые пятна внизу, сильные — сверху, чтобы цвет центра читался.
        const ordered = [...this.clusters].sort(
          (a, b) => (a.intensity ?? 0.5) - (b.intensity ?? 0.5),
        )
        for (const c of ordered) {
          const color = c.color || CANVAS_TONES[c.tone || ''] || '#f0d264'
          const hex = color.replace('#', '')
          const int = parseInt(
            hex.length === 3
              ? hex
                  .split('')
                  .map((ch) => ch + ch)
                  .join('')
              : hex,
            16,
          )
          const r = (int >> 16) & 255
          const g = (int >> 8) & 255
          const b = int & 255
          const cx = (tx + (c.x / 100) * scale) * unit
          const cy = (ty + (c.y / 100) * scale) * unit
          const radCss = Math.max(0.003, c.r || 0.04) * scale
          const rad = radCss * unit
          if (cx + rad < 0 || cx - rad > W || cy + rad < 0 || cy - rad > H) continue
          const intensity = c.intensity == null ? 0.5 : Math.max(0, Math.min(1, c.intensity))
          // Цвет не осветляем: наложения того же цвета просто плотнее,
          // а разные цвета смешиваются в свой оттенок, не в белый.
          const alpha = 0.46 + 0.42 * intensity
          const grad = gctx.createRadialGradient(cx, cy, 0, cx, cy, rad)
          grad.addColorStop(0, `rgba(${r},${g},${b},${alpha})`)
          grad.addColorStop(0.24, `rgba(${r},${g},${b},${alpha * 0.8})`)
          grad.addColorStop(0.55, `rgba(${r},${g},${b},${alpha * 0.32})`)
          grad.addColorStop(0.82, `rgba(${r},${g},${b},${alpha * 0.08})`)
          grad.addColorStop(1, `rgba(${r},${g},${b},0)`)
          gctx.fillStyle = grad
          gctx.beginPath()
          gctx.arc(cx, cy, rad, 0, Math.PI * 2)
          gctx.fill()
        }
        gctx.restore()
        bctx.save()
        bctx.globalAlpha = GLOW_MAX_ALPHA
        bctx.drawImage(glowCanvas, 0, 0)
        bctx.restore()
      }
    }

    ctx.clearRect(0, 0, W, H)
    ctx.drawImage(baseCanvas, 0, 0)
    if (hasHl) this.renderHighlights(ctx, this.pulsePhase)
  }
}
