import { PALETTE } from '../../shared/constants.ts'
import { Spring, calm } from './feel.ts'
import type { Rect } from '../../shared/raster.ts'
import { u } from './unit.ts'

const TILE = 256
/** The Plaza has a palette number for each pixel, and a drawing has its color (see Raster). */
export type Pixels = Uint8Array | Uint32Array
interface Cam { x: number; y: number; scale: number }
/** Palette as little-endian RGBA words, so a tile converts with one lookup per pixel. */
const RGBA = Uint32Array.from(PALETTE, c => {
  const n = parseInt(c.slice(1), 16)
  return (0xff000000 | (n & 255) << 16 | (n & 0xff00) | n >> 16) >>> 0
})

interface Tile { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; dirty: Rect | null }
/** A sheet of paper lying in a grey tray, the way Paint shows one. `sizable` lets its edges be dragged. */
export interface Page { w: number; h: number; sizable: boolean }
/** Whether Shift is down, for straight lines, squares and circles. */
export const held = { shift: false }
export interface Hooks {
  /** `second` is the right mouse button, which paints with the background colour. */
  start?(x: number, y: number, second: boolean, pressure: number, pen: boolean): void
  move?(points: [x: number, y: number, pressure: number][]): void
  end?(): void
  /** A second finger landed: what started as a stroke was really a pinch. */
  cancel?(): void
  tap?(x: number, y: number, type: string): void
  hover?(x: number, y: number, on: boolean): void
  overlay?(ctx: CanvasRenderingContext2D, board: Board): void
  /** The paper was given a new size. */
  resized?(p: Page): void
}

/**
 * The one renderer behind the plaza, rooms, party rounds and replays. It shows an indexed raster of any size:
 * only tiles in view are drawn, only changed parts of them are converted, and nothing runs while nothing changes.
 */
export class Board {
  readonly el = document.createElement('canvas')
  private ctx = this.el.getContext('2d', { alpha: true })!
  private data: Pixels
  readonly w: number
  readonly h: number
  private cols: number
  private tiles: (Tile | null)[]
  private image = new ImageData(TILE, TILE)
  private words = new Uint32Array(this.image.data.buffer)
  private raf = 0
  private dpr = 1
  private size = { w: 0, h: 0 }
  private moved = false
  private resizer: ResizeObserver
  private table = RGBA.slice()
  private pointers = new Map<number, { x: number; y: number }>()
  private gesture: 'draw' | 'pan' | 'tap' | 'size' | null = null
  private grip: [number, number] | null = null
  readonly page: Page | null
  private down = { x: 0, y: 0 }
  private space = false
  /** The last moments of a drag, to tell how fast it was going when it let go. */
  private trail: { t: number; x: number; y: number }[] = []
  /** A flick still rolling, or a planned move from one view to another. */
  private roll: { x: Spring; y: Spring } | null = null
  private trip: { from: Cam; to: Cam; s: Spring } | null = null
  /** A wheel's zoom on its way: the scale it's going to, and the spot that stays under the pointer. */
  private chase: { to: number; cx: number; cy: number; wx: number; wy: number } | null = null
  private clock = 0
  hooks: Hooks
  /** draw: dragging paints. pan: dragging moves the view and a click is a tap. off: ignore input. */
  tool: 'draw' | 'pan' | 'off' = 'pan'
  /** World to CSS pixels: screen = world * scale + offset. */
  cam = { x: 0, y: 0, scale: 1 }
  maxScale = 40
  frames = 0

  constructor(data: Pixels, w: number, h: number, hooks: Hooks = {}, opt: { page?: Page } = {}) {
    this.data = data
    this.w = w
    this.h = h
    this.hooks = hooks
    this.cols = Math.ceil(w / TILE)
    this.tiles = new Array(this.cols * Math.ceil(h / TILE)).fill(null)
    this.page = opt.page ?? null
    this.el.className = 'board'
    this.el.tabIndex = 0
    this.resizer = new ResizeObserver(() => this.resize())
    this.resizer.observe(this.el)
    const on = (t: string, f: (e: never) => void) => this.el.addEventListener(t, f as EventListener, { passive: false })
    on('pointerdown', this.onDown); on('pointermove', this.onMove); on('pointerup', this.onUp); on('pointercancel', this.onUp)
    on('pointerleave', () => this.hooks.hover?.(0, 0, false))
    on('wheel', this.onWheel)
    on('contextmenu', (e: Event) => e.preventDefault())
    addEventListener('keydown', this.onKey)
    addEventListener('keyup', this.onKey)
    addEventListener('blur', this.idle)
  }
  destroy() {
    cancelAnimationFrame(this.raf)
    this.resizer.disconnect()
    removeEventListener('keydown', this.onKey)
    removeEventListener('keyup', this.onKey)
    removeEventListener('blur', this.idle)
  }

  setData(data: Pixels) { this.data = data; this.touch({ x0: 0, y0: 0, x1: this.w, y1: this.h }) }
  /** Marks world pixels as changed. */
  touch = (r: Rect) => {
    for (let ty = Math.max(0, Math.floor(r.y0 / TILE)); ty * TILE < Math.min(this.h, r.y1); ty++) {
      for (let tx = Math.max(0, Math.floor(r.x0 / TILE)); tx * TILE < Math.min(this.w, r.x1); tx++) {
        const t = this.tiles[ty * this.cols + tx]
        if (!t) continue
        const x0 = Math.max(0, r.x0 - tx * TILE), y0 = Math.max(0, r.y0 - ty * TILE), x1 = Math.min(TILE, r.x1 - tx * TILE), y1 = Math.min(TILE, r.y1 - ty * TILE)
        const d = t.dirty
        t.dirty = d ? { x0: Math.min(d.x0, x0), y0: Math.min(d.y0, y0), x1: Math.max(d.x1, x1), y1: Math.max(d.y1, y1) } : { x0, y0, x1, y1 }
      }
    }
    this.draw()
  }
  touchPixel(offset: number) {
    const x = offset % this.w, y = Math.floor(offset / this.w)
    this.touch({ x0: x, y0: y, x1: x + 1, y1: y + 1 })
  }
  draw() { this.raf ||= requestAnimationFrame(this.render) }

  private upload(t: Tile, tx: number, ty: number) {
    const d = t.dirty!
    const x1 = Math.min(d.x1, this.w - tx * TILE), y1 = Math.min(d.y1, this.h - ty * TILE)
    for (let y = d.y0; y < y1; y++) {
      const from = (ty * TILE + y) * this.w + tx * TILE, to = y * TILE
      if (this.data instanceof Uint32Array) for (let x = d.x0; x < x1; x++) this.words[to + x] = ~this.data[from + x] | 0xff000000
      else for (let x = d.x0; x < x1; x++) this.words[to + x] = this.table[this.data[from + x]]
    }
    if (x1 > d.x0 && y1 > d.y0) t.ctx.putImageData(this.image, 0, 0, d.x0, d.y0, x1 - d.x0, y1 - d.y0)
    t.dirty = null
  }

  private render = () => {
    this.raf = 0
    this.frames++
    this.glide()
    const { ctx, dpr } = this
    const s = this.cam.scale * dpr, ox = this.cam.x * dpr, oy = this.cam.y * dpr
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, this.el.width, this.el.height)
    // Paper keeps its hard edges at any size. The Plaza from far away would lose whole pixels that way.
    ctx.imageSmoothingEnabled = this.page ? s < 0.34 : s < 1
    ctx.imageSmoothingQuality = 'medium'
    const tx0 = Math.max(0, Math.floor(-ox / s / TILE)), tx1 = Math.min(this.cols, Math.ceil((this.el.width - ox) / s / TILE))
    const ty0 = Math.max(0, Math.floor(-oy / s / TILE)), ty1 = Math.min(Math.ceil(this.h / TILE), Math.ceil((this.el.height - oy) / s / TILE))
    for (let ty = ty0; ty < ty1; ty++) {
      for (let tx = tx0; tx < tx1; tx++) {
        const i = ty * this.cols + tx
        let t = this.tiles[i]
        if (!t) {
          const canvas = document.createElement('canvas')
          canvas.width = canvas.height = TILE
          t = this.tiles[i] = { canvas, ctx: canvas.getContext('2d')!, dirty: { x0: 0, y0: 0, x1: TILE, y1: TILE } }
        }
        if (t.dirty) this.upload(t, tx, ty)
        // Snap edges to whole device pixels, or hairline seams show between tiles.
        const w = Math.min(TILE, this.wide - tx * TILE), h = Math.min(TILE, this.tall - ty * TILE)
        if (w <= 0 || h <= 0) continue
        const x0 = Math.round(tx * TILE * s + ox), y0 = Math.round(ty * TILE * s + oy)
        const x1 = Math.round((tx * TILE + w) * s + ox), y1 = Math.round((ty * TILE + h) * s + oy)
        ctx.drawImage(t.canvas, 0, 0, w, h, x0, y0, x1 - x0, y1 - y0)
      }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.hooks.overlay?.(ctx, this)
    if (this.page) this.grips(ctx)
    this.onview()
  }
  /** Called after every frame, so scroll bars can follow. */
  onview: () => void = () => {}
  private get wide() { return this.page?.w ?? this.w }
  private get tall() { return this.page?.h ?? this.h }
  /** The eight squares around the paper. The three that work are solid; the rest are hollow, as in Paint. */
  private grips(ctx: CanvasRenderingContext2D) {
    const s = this.cam.scale, snap = (v: number) => Math.round(v * this.dpr) / this.dpr
    for (const i of [0, 1, 2]) for (const j of [0, 1, 2]) {
      if (i === 1 && j === 1) continue
      const at = (k: number, from: number, long: number) => snap(k === 0 ? from - 3 * u : k === 1 ? from + long / 2 - u : from + long)
      const x = at(i, this.cam.x, this.wide * s), y = at(j, this.cam.y, this.tall * s), live = this.page!.sizable && i + j >= 3
      ctx.fillStyle = '#000080'
      ctx.fillRect(x, y, 3 * u, 3 * u)
      if (!live) { ctx.fillStyle = '#fff'; ctx.fillRect(x + u, y + u, u, u) }
    }
  }
  private gripAt(x: number, y: number): [number, number] | null {
    if (!this.page?.sizable) return null
    const s = this.cam.scale, r = this.cam.x + this.wide * s, b = this.cam.y + this.tall * s, near = (v: number, at: number) => v > at - 3 * u && v < at + 8 * u
    const e = near(x, r), f = near(y, b)
    if (e && f) return [1, 1]
    if (e && Math.abs(y - (this.cam.y + b) / 2) < 10 * u) return [1, 0]
    return f && Math.abs(x - (this.cam.x + r) / 2) < 10 * u ? [0, 1] : null
  }
  resizePage(w: number, h: number) {
    if (!this.page) return
    this.page.w = Math.round(Math.max(40, Math.min(this.w, w)))
    this.page.h = Math.round(Math.max(40, Math.min(this.h, h)))
    this.clamp()
    this.hooks.resized?.(this.page)
  }

  private resize() {
    const r = this.el.getBoundingClientRect()
    if (!r.width || !r.height) return
    const was = this.size
    this.size = { w: r.width, h: r.height }
    this.dpr = Math.min(3, devicePixelRatio || 1)
    this.el.width = Math.round(r.width * this.dpr)
    this.el.height = Math.round(r.height * this.dpr)
    if (!this.moved) this.reset()
    else { this.cam.x += (r.width - was.w) / 2; this.cam.y += (r.height - was.h) / 2; this.clamp() }
    this.render()
    this.onresize()
  }
  onresize: () => void = () => {}

  private fitScale() {
    const pad = this.page ? 6 * u : 8
    const a = (this.size.w - pad * 2) / this.wide, b = (this.size.h - pad * 2) / this.tall
    return Math.max(0.02, Math.min(a, b))
  }
  reset(smooth = false) {
    this.moved = false
    const scale = this.fitScale()
    this.travel(this.page ? { scale, x: 4 * u, y: 4 * u } : { scale, x: (this.size.w - this.w * scale) / 2, y: (this.size.h - this.h * scale) / 2 }, smooth)
  }
  /** Springs to a view, or jumps there. */
  private travel(to: Cam, smooth: boolean) {
    this.chase = null
    this.roll = this.trip = null
    if (smooth && !calm() && !document.hidden && this.size.w) {
      this.trip = { from: { ...this.cam }, to, s: new Spring(0, 420, 0.08) }
      this.trip.s.to = 1
      this.clock = performance.now()
    } else this.cam = to
    this.draw()
  }
  /** Moves the camera on by one frame. */
  private glide() {
    if (!this.trip && !this.roll && !this.chase) return
    const now = performance.now(), dt = (now - this.clock) / 1000
    this.clock = now
    if (this.chase) {
      const c = this.chase, left = c.to / this.cam.scale, done = Math.abs(left - 1) < 0.002, scale = done ? c.to : this.cam.scale * left ** (1 - Math.exp(-Math.min(0.05, dt) * 26))
      this.cam = this.held({ scale, x: c.cx - c.wx * scale, y: c.cy - c.wy * scale })
      if (done) { this.chase = null; return }
    } else if (this.trip) {
      const { from, to, s } = this.trip, p = s.step(dt)
      if (s.resting()) { this.cam = to; this.trip = null; return }
      const scale = from.scale * (to.scale / from.scale) ** p
      // Between two scales one point on screen stays put, and the offset follows the scale in a straight line.
      const k = Math.abs(to.scale / from.scale - 1) > 0.001 ? (scale - from.scale) / (to.scale - from.scale) : p
      this.cam = { scale, x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k }
    } else if (this.roll) {
      const r = this.roll, edge = this.limits()
      let still = true
      for (const a of ['x', 'y'] as const) {
        const s = r[a], [lo, hi] = edge[a]
        if (s.x < lo || s.x > hi) { s.to = Math.max(lo, Math.min(hi, s.x)); s.step(dt) }
        else { s.x += s.v * dt; s.v *= Math.exp(-4.2 * dt) }
        this.cam[a] = s.x
        if (Math.abs(s.v) > 12 || s.x < lo - 0.5 || s.x > hi + 0.5) still = false
      }
      if (still) { this.roll = null; this.clamp(); return }
    }
    this.draw()
  }
  private fling() {
    const last = this.trail.at(-1), first = this.trail.find(p => last && last.t - p.t < 90)
    const dt = last && first ? (last.t - first.t) / 1000 : 0
    // A drag that paused before letting go isn't a flick.
    const go = dt > 0.008 && performance.now() - last!.t < 60 && !calm()
    this.roll = { x: new Spring(this.cam.x, 380, 0.15), y: new Spring(this.cam.y, 380, 0.15) }
    this.roll.x.v = go ? (last!.x - first!.x) / dt : 0
    this.roll.y.v = go ? (last!.y - first!.y) / dt : 0
    this.clock = performance.now()
    if (calm()) { this.roll = null; this.clamp() } else this.draw()
  }
  /** Centres a world point. */
  look(x: number, y: number, scale = this.trip?.to.scale ?? this.cam.scale, smooth = true) {
    this.moved = true
    this.travel(this.held({ scale, x: this.size.w / 2 - x * scale, y: this.size.h / 2 - y * scale }), smooth)
  }
  /** Zooms about a point. Buttons glide there; wheels and fingers are followed exactly. */
  zoom(factor: number, cx = this.size.w / 2, cy = this.size.h / 2, smooth = false) {
    const cam = (smooth && this.trip?.to) || this.cam
    const scale = Math.min(this.maxScale, Math.max(this.fitScale() * 0.8, cam.scale * factor))
    const k = scale / cam.scale
    this.moved = true
    this.travel(this.held({ scale, x: cx - (cx - cam.x) * k, y: cy - (cy - cam.y) * k }), smooth)
  }
  /** Zooms by a wheel notch. Notches add up, and the view catches up within a few frames. */
  private notch(factor: number, cx: number, cy: number) {
    if (calm() || document.hidden) return this.zoom(factor, cx, cy)
    const to = Math.min(this.maxScale, Math.max(this.fitScale() * 0.8, (this.chase?.to ?? this.cam.scale) * factor)), [wx, wy] = this.toWorld(cx, cy)
    if (!this.chase) this.clock = performance.now() - 16
    this.roll = this.trip = null
    this.moved = true
    this.chase = { to, cx, cy, wx, wy }
    this.draw()
  }
  /** How far the sheet may go before it would be lost off screen. */
  limits(scale = this.cam.scale): { x: [number, number]; y: [number, number] } {
    if (this.page) {
      const edge = 4 * u, low = (view: number, long: number) => Math.min(edge, view - long * scale - 8 * u)
      return { x: [low(this.size.w, this.wide), edge], y: [low(this.size.h, this.tall), edge] }
    }
    const keep = 60
    return { x: [keep - this.w * scale, this.size.w - keep], y: [keep - this.h * scale, this.size.h - keep] }
  }
  private held(c: Cam): Cam {
    const { x, y } = this.limits(c.scale)
    return { scale: c.scale, x: Math.max(x[0], Math.min(x[1], c.x)), y: Math.max(y[0], Math.min(y[1], c.y)) }
  }
  /** Moves the view along one axis, measured from its start. */
  scroll(axis: 'x' | 'y', to: number) { this.moved = true; this.chase = this.roll = this.trip = null; this.cam[axis] = this.limits()[axis][1] - to; this.clamp() }
  private clamp() { this.cam = this.held(this.cam); this.draw() }
  toWorld(x: number, y: number): [number, number] { return [(x - this.cam.x) / this.cam.scale, (y - this.cam.y) / this.cam.scale] }
  toScreen(x: number, y: number): [number, number] { return [x * this.cam.scale + this.cam.x, y * this.cam.scale + this.cam.y] }
  get view() { return this.size }

  private local(e: MouseEvent) {
    const r = this.el.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  /** Whether a pen has been used here, and whether it's down now. */
  private pen = false
  private stylus = false
  private hand = { x: 0, y: 0, t: 0, p: 0.65 }
  /** How hard the pen is down. A mouse can't say, so a quick stroke counts as a light one. */
  private press(e: PointerEvent) {
    if (e.pointerType === 'pen') return e.pressure
    const l = this.hand, speed = Math.hypot(e.clientX - l.x, e.clientY - l.y) / Math.max(1, e.timeStamp - l.t)
    const p = e.type === 'pointerdown' ? 0.65 : l.p + (Math.max(0.35, Math.min(1, 1 - speed * 0.2)) - l.p) * 0.18
    this.hand = { x: e.clientX, y: e.clientY, t: e.timeStamp, p }
    return p
  }
  private onDown = (e: PointerEvent) => {
    if (this.tool === 'off') return
    e.preventDefault()
    if (e.pointerType === 'pen') {
      // The palm often lands first. Whatever it began is taken back, and it stays out of the way.
      if (!this.stylus && this.gesture === 'draw') this.hooks.cancel?.()
      if (this.pointers.size) { this.pointers.clear(); this.gesture = null }
      this.pen = this.stylus = true
    } else if (e.pointerType === 'touch' && this.stylus) return
    this.el.focus({ preventScroll: true })
    // Synthetic and already-released pointers can't be captured; drawing works without it.
    try { this.el.setPointerCapture(e.pointerId) } catch { /* fine */ }
    const p = this.local(e)
    held.shift = e.shiftKey
    const grip = this.pointers.size ? null : this.gripAt(p.x, p.y)
    this.pointers.set(e.pointerId, p)
    this.chase = this.roll = this.trip = null
    this.trail = []
    if (this.pointers.size > 1) {
      if (this.gesture === 'draw') this.hooks.cancel?.()
      if (this.gesture === 'size') return
      this.gesture = 'pan'
      return
    }
    this.down = p
    if (e.button === 1 || this.space || this.tool !== 'draw') this.el.classList.add('grab')
    if (grip && !e.button) { this.gesture = 'size'; this.grip = grip }
    else if (e.button === 1 || this.space || (e.button && this.tool !== 'draw')) this.gesture = 'pan'
    // Once there's a pen, fingers move the page and the pen draws.
    else if (this.tool === 'draw' && this.pen && e.pointerType === 'touch') this.gesture = 'pan'
    else if (this.tool === 'draw') { this.gesture = 'draw'; this.hooks.start?.(...this.toWorld(p.x, p.y), e.button === 2, this.press(e), e.pointerType === 'pen') }
    else this.gesture = 'tap'
  }
  private onMove = (e: PointerEvent) => {
    if (this.stylus && e.pointerType === 'touch') return
    const p = this.local(e)
    held.shift = e.shiftKey
    const was = this.pointers.get(e.pointerId), edge = was ? (this.gesture === 'size' ? this.grip : null) : this.gripAt(p.x, p.y)
    this.el.dataset.grip = edge ? edge[0] && edge[1] ? 'nwse' : edge[0] ? 'ew' : 'ns' : ''
    this.hooks.hover?.(...this.toWorld(p.x, p.y), e.pointerType !== 'touch' && !edge)
    if (!was) return
    if (this.gesture === 'size') {
      const [x, y] = this.toWorld(p.x, p.y)
      this.resizePage(this.grip![0] ? x : this.wide, this.grip![1] ? y : this.tall)
      return
    }
    if (this.gesture === 'draw') {
      const all = e.getCoalescedEvents?.() ?? []
      this.hooks.move?.((all.length ? all : [e]).map(q => { const l = this.local(q); return [...this.toWorld(l.x, l.y), this.press(q)] }))
    } else {
      if (this.gesture === 'tap' && Math.abs(p.x - this.down.x) + Math.abs(p.y - this.down.y) > 8) this.gesture = 'pan'
      if (this.gesture === 'pan') this.pan(e.pointerId, was, p)
    }
    this.pointers.set(e.pointerId, p)
  }
  private pan(id: number, was: { x: number; y: number }, p: { x: number; y: number }) {
    const other = [...this.pointers].find(([k]) => k !== id)?.[1]
    if (other) {
      const d0 = Math.hypot(was.x - other.x, was.y - other.y), d1 = Math.hypot(p.x - other.x, p.y - other.y)
      this.cam.x += (p.x - was.x) / 2
      this.cam.y += (p.y - was.y) / 2
      this.zoom(d1 / Math.max(1, d0), (p.x + other.x) / 2, (p.y + other.y) / 2)
    } else {
      this.moved = true
      // Past the edge the sheet drags its feet.
      const { x, y } = this.limits(), stiff = (v: number, [lo, hi]: [number, number]) => v < lo || v > hi ? 0.35 : 1
      this.cam.x += (p.x - was.x) * stiff(this.cam.x, x)
      this.cam.y += (p.y - was.y) * stiff(this.cam.y, y)
      this.trail = [...this.trail.slice(-12), { t: performance.now(), x: p.x, y: p.y }]
      this.draw()
    }
  }
  private onUp = (e: PointerEvent) => {
    if (e.pointerType === 'pen') this.stylus = false
    if (!this.pointers.delete(e.pointerId)) return
    if (this.gesture === 'draw') this.hooks.end?.()
    else if (this.gesture === 'size') { if (!this.moved) this.reset() }
    else if (this.gesture === 'pan') { if (!this.pointers.size) this.fling() }
    else if (this.gesture === 'tap' && e.type === 'pointerup') this.hooks.tap?.(...this.toWorld(this.down.x, this.down.y), e.pointerType)
    this.el.classList.toggle('grab', this.space)
    // After a pinch, lifting one finger keeps panning with the other rather than starting to draw.
    this.gesture = this.pointers.size ? 'pan' : null
  }
  private onWheel = (e: WheelEvent) => {
    if (this.tool === 'off') return
    e.preventDefault()
    const p = this.local(e)
    // Trackpads send small two-axis deltas for scrolling and ctrlKey for pinching. Mouse wheels send big vertical steps.
    const old = Math.abs((e as unknown as { wheelDeltaY?: number }).wheelDeltaY ?? 0), wheel = e.deltaMode !== 0 || (e.deltaX === 0 && (Math.abs(e.deltaY) >= 50 || (old >= 120 && old % 120 === 0)))
    // Shift and the wheel slides sideways, as it does everywhere else.
    if (e.shiftKey && !e.ctrlKey) return this.scroll('x', this.limits().x[1] - this.cam.x + Math.sign(e.deltaY || e.deltaX) * 48 * u)
    if (wheel) return this.notch(Math.exp(-Math.max(-300, Math.min(300, e.deltaY * (e.deltaMode ? 33 : 1))) * 0.002), p.x, p.y)
    if (e.ctrlKey) return this.zoom(Math.exp(-e.deltaY * 0.01), p.x, p.y)
    this.moved = true
    this.chase = this.roll = this.trip = null
    this.cam.x -= e.deltaX
    this.cam.y -= e.deltaY
    this.clamp()
  }
  private onKey = (e: KeyboardEvent) => {
    if (e.code !== 'Space') return
    if (e.type === 'keyup') { if (this.space) { this.space = false; if (this.gesture !== 'pan') this.el.classList.remove('grab') } return }
    // Space means the picture whenever the pointer is over it, even if a button was the last thing pressed.
    const at = e.target as HTMLElement, field = /TEXTAREA|SELECT/.test(at.tagName) || (at instanceof HTMLInputElement && !['range', 'checkbox', 'radio'].includes(at.type))
    if (field || (/INPUT|BUTTON/.test(at.tagName) && !this.el.matches(':hover'))) return
    e.preventDefault()
    this.space = true
    this.el.classList.add('grab')
  }
  private idle = () => { this.space = false; if (!this.gesture) this.el.classList.remove('grab') }
}

/** Paints a raster at full size, for thumbnails and saved pictures. */
export function picture(data: Pixels, w: number, h: number, page: { w: number; h: number } = { w, h }) {
  const c = document.createElement('canvas'), img = new ImageData(w, h), px = new Uint32Array(img.data.buffer)
  c.width = page.w
  c.height = page.h
  for (let i = 0; i < px.length; i++) px[i] = data instanceof Uint32Array ? ~data[i] | 0xff000000 : RGBA[data[i]]
  c.getContext('2d')!.putImageData(img, 0, 0)
  return c
}
