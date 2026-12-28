import { h } from '../dom.ts'
import { calm } from '../feel.ts'
import { type Doc, T, blank } from '../../../shared/art/doc.ts'

export interface Spot { x: number; y: number; p: number; t: number; e: PointerEvent }
export interface Hands {
  /** Returns false to leave the pointer alone. */
  down(s: Spot): boolean | void
  move(s: Spot[]): void
  up(s: Spot): void
  /** A second finger arrived: whatever was being drawn wasn't meant. */
  cancel(): void
  hover(s: Spot | null): void
  taps(fingers: number): void
  overlay(c: CanvasRenderingContext2D): void
  frame(): void
}
/** The canvas on screen: panning, zooming, turning, and telling pens, fingers and mice apart. */
export class Stage {
  readonly el: HTMLElement
  /** The finished picture at full size. */
  readonly sheet: HTMLCanvasElement
  doc: Doc
  cam = { x: 0, y: 0, z: 1, r: 0, flip: false }
  /** Set while the hand tool or the space bar is held. */
  pan = false
  private hands: Hands
  private view = h('canvas', { class: 'paper' })
  private top = h('canvas', { class: 'over' })
  private sc: CanvasRenderingContext2D
  private img = new ImageData(blank(), T, T)
  private raf = 0
  private moved = true
  /** The part of the picture that changed since the screen last caught up. */
  private stale: { x0: number; y0: number; x1: number; y1: number } | null = null
  private fingers = new Map<number, { x: number; y: number }>()
  private active = -1
  private pinch: { d: number; a: number; x: number; y: number; cam: Stage['cam'] } | null = null
  private tap = { n: 0, t: 0, far: false }
  private drag: { id: number; x: number; y: number; cx: number; cy: number } | null = null
  private last = { p: 0.6, x: 0, y: 0, t: 0 }
  /** Once a pen has been used, fingers only move the canvas. */
  pen = false
  private watch: ResizeObserver
  private touched = false
  private chase: { to: number; at: { x: number; y: number }; t: number } | null = null

  constructor(doc: Doc, hands: Hands) {
    this.doc = doc; this.hands = hands
    this.sheet = h('canvas', { width: doc.w, height: doc.h })
    this.sc = this.sheet.getContext('2d')!
    this.el = h('div', { class: 'easelview', tabindex: '0', role: 'application', 'aria-label': 'Canvas' }, this.view, this.top)
    this.watch = new ResizeObserver(() => { const first = !this.view.width || !this.touched; this.size(); if (first) this.fit(); this.draw() })
    this.watch.observe(this.el)
    this.el.addEventListener('pointerdown', this.down)
    this.el.addEventListener('pointermove', this.move)
    this.el.addEventListener('pointerup', this.up)
    this.el.addEventListener('pointercancel', this.up)
    this.el.addEventListener('pointerleave', () => { if (this.active < 0) this.hands.hover(null) })
    this.el.addEventListener('wheel', this.wheel, { passive: false })
    this.el.addEventListener('contextmenu', e => e.preventDefault())
    doc.touch()
  }
  private size() {
    const d = devicePixelRatio || 1, b = this.el.getBoundingClientRect()
    for (const c of [this.view, this.top]) { c.width = Math.max(1, Math.round(b.width * d)); c.height = Math.max(1, Math.round(b.height * d)) }
  }
  /** Swaps in a picture of another size. */
  use(doc: Doc) { this.doc = doc; this.sheet.width = doc.w; this.sheet.height = doc.h; doc.touch(); this.fit() }
  fit() {
    this.chase = null
    const w = this.view.width, h = this.view.height, c = Math.abs(Math.cos(this.cam.r)), s = Math.abs(Math.sin(this.cam.r)), W = this.doc.w * c + this.doc.h * s, H = this.doc.w * s + this.doc.h * c
    this.cam = { x: this.doc.w / 2, y: this.doc.h / 2, z: Math.min(w / W, h / H) * 0.95, r: this.cam.r, flip: this.cam.flip }
    this.touched = false
    this.draw()
  }
  /** Screen pixels for each canvas pixel. */
  get scale() { return this.cam.z }
  zoom(k: number, at?: { x: number; y: number }) {
    const to = Math.max(0.03, Math.min(40, this.cam.z * k)), c = at ?? { x: this.view.width / 2, y: this.view.height / 2 }, before = this.toDoc(c.x, c.y)
    this.cam.z = to
    const now = this.toDoc(c.x, c.y)
    this.cam.x += before.x - now.x; this.cam.y += before.y - now.y
    this.touched = true
    this.draw()
  }
  /** Zooms by a wheel notch. Notches add up, and the view catches up within a few frames. */
  private notch(k: number, at: { x: number; y: number }) {
    if (calm()) return this.zoom(k, at)
    this.chase = { to: Math.max(0.03, Math.min(40, (this.chase?.to ?? this.cam.z) * k)), at, t: this.chase?.t ?? performance.now() - 16 }
    this.draw()
  }
  private glide() {
    const c = this.chase
    if (!c) return
    const now = performance.now(), left = c.to / this.cam.z, done = Math.abs(left - 1) < 0.002
    if (done) this.chase = null
    this.zoom(done ? left : left ** (1 - Math.exp(-Math.min(0.05, (now - c.t) / 1000) * 26)), c.at)
    c.t = now
  }
  turn(a: number) { this.cam.r = a; this.touched = true; this.draw() }
  flip() { this.cam.flip = !this.cam.flip; this.draw() }
  toDoc(x: number, y: number) {
    let dx = (x - this.view.width / 2) / this.cam.z
    const dy = (y - this.view.height / 2) / this.cam.z, c = Math.cos(-this.cam.r), s = Math.sin(-this.cam.r)
    if (this.cam.flip) dx = -dx
    return { x: this.cam.x + dx * c - dy * s, y: this.cam.y + dx * s + dy * c }
  }
  toView(x: number, y: number) {
    const dx = x - this.cam.x, dy = y - this.cam.y, c = Math.cos(this.cam.r), s = Math.sin(this.cam.r), X = (dx * c - dy * s) * this.cam.z
    return { x: this.view.width / 2 + (this.cam.flip ? -X : X), y: this.view.height / 2 + (dx * s + dy * c) * this.cam.z }
  }
  /** Points a drawing context at canvas coordinates. */
  aim(c: CanvasRenderingContext2D) {
    const o = this.toView(0, 0), a = this.toView(1, 0), b = this.toView(0, 1)
    c.setTransform(a.x - o.x, a.y - o.y, b.x - o.x, b.y - o.y, o.x, o.y)
  }
  private local(e: { clientX: number; clientY: number }) { const b = this.el.getBoundingClientRect(), d = this.view.width / (b.width || 1); return { x: (e.clientX - b.x) * d, y: (e.clientY - b.y) * d } }
  private spot(e: PointerEvent): Spot {
    const v = this.local(e), at = this.toDoc(v.x, v.y)
    let p = e.pressure
    if (e.pointerType !== 'pen') {
      // A mouse has no pressure, so a quick stroke counts as a light one.
      const dt = Math.max(1, e.timeStamp - this.last.t), speed = Math.hypot(e.clientX - this.last.x, e.clientY - this.last.y) / dt
      if (e.type === 'pointerdown') this.last.p = 0.65
      else this.last.p += (Math.max(0.35, Math.min(1, 1 - speed * 0.2)) - this.last.p) * 0.18
      Object.assign(this.last, { x: e.clientX, y: e.clientY, t: e.timeStamp })
      p = this.last.p
    }
    return { ...at, p, t: e.timeStamp, e }
  }
  private down = (e: PointerEvent) => {
    this.chase = null
    this.el.focus({ preventScroll: true })
    if (e.pointerType === 'pen') {
      this.pen = true
      // The palm often lands first. Whatever it began is taken back, and it stays out of the way.
      if (this.active >= 0) { this.hands.cancel(); this.active = -1 }
      this.fingers.clear(); this.pinch = this.drag = null; this.tap.far = true
    }
    if (e.pointerType === 'touch') {
      if (this.pen && this.active >= 0) return
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (this.fingers.size === 1) this.tap = { n: 1, t: e.timeStamp, far: false }
      this.tap.n = Math.max(this.tap.n, this.fingers.size)
      if (this.fingers.size === 2) {
        if (this.active >= 0) { this.hands.cancel(); this.active = -1 }
        this.drag = null
        this.grip()
      }
      if (this.fingers.size > 1) return
    }
    this.el.setPointerCapture(e.pointerId)
    if (this.pan || e.button === 1 || (e.pointerType === 'touch' && this.pen)) { this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, cx: this.cam.x, cy: this.cam.y }; this.el.classList.add('grab'); return }
    if (this.active >= 0) return
    if (this.hands.down(this.spot(e)) !== false) this.active = e.pointerId
  }
  private grip() {
    const [a, b] = [...this.fingers.values()], m = this.local({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }), at = this.toDoc(m.x, m.y)
    this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, a: Math.atan2(b.y - a.y, b.x - a.x), x: at.x, y: at.y, cam: { ...this.cam } }
  }
  private move = (e: PointerEvent) => {
    const f = this.fingers.get(e.pointerId)
    if (f) { if (Math.hypot(e.clientX - f.x, e.clientY - f.y) > 0) { if (this.fingers.size > 1 && Math.hypot(e.clientX - f.x, e.clientY - f.y) > 9) this.tap.far = true } if (!this.pinch || this.tap.far) { f.x = e.clientX; f.y = e.clientY } }
    if (this.pinch && this.fingers.size >= 2) {
      if (!this.tap.far) return
      const [a, b] = [...this.fingers.values()], g = this.pinch, m = this.local({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 })
      let r = g.cam.r + (Math.atan2(b.y - a.y, b.x - a.x) - g.a) * (this.cam.flip ? -1 : 1)
      // Settles level when it's nearly level.
      const near = Math.round(r / (Math.PI / 2)) * (Math.PI / 2)
      if (Math.abs(r - near) < 0.07) r = near
      this.cam.r = r
      this.cam.z = Math.max(0.03, Math.min(40, g.cam.z * Math.hypot(a.x - b.x, a.y - b.y) / g.d))
      const now = this.toDoc(m.x, m.y)
      this.cam.x += g.x - now.x; this.cam.y += g.y - now.y
      this.touched = true
      return this.draw()
    }
    if (this.drag && e.pointerId === this.drag.id) {
      const o = this.local({ clientX: this.drag.x, clientY: this.drag.y }), n = this.local(e), a = this.toDoc(o.x, o.y), b = this.toDoc(n.x, n.y)
      this.cam.x = this.drag.cx + a.x - b.x; this.cam.y = this.drag.cy + a.y - b.y
      this.touched = true
      return this.draw()
    }
    if (this.active === e.pointerId) {
      const all = e.getCoalescedEvents?.() ?? []
      this.hands.move((all.length ? all : [e]).map(x => this.spot(x)))
    } else if (this.active < 0 && e.pointerType !== 'touch') this.hands.hover(this.spot(e))
  }
  private up = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      this.fingers.delete(e.pointerId)
      if (this.pinch && this.fingers.size < 2) this.pinch = null
      if (!this.fingers.size && this.tap.n > 1 && !this.tap.far && e.timeStamp - this.tap.t < 350) this.hands.taps(this.tap.n)
    }
    if (this.drag?.id === e.pointerId) { this.drag = null; this.el.classList.remove('grab') }
    if (this.active === e.pointerId) { this.active = -1; if (e.type === 'pointercancel') this.hands.cancel(); else this.hands.up(this.spot(e)) }
  }
  private wheel = (e: WheelEvent) => {
    e.preventDefault()
    if (e.shiftKey || (Math.abs(e.deltaX) > 0 && !e.ctrlKey)) {
      const a = this.toDoc(0, 0), b = this.toDoc(e.deltaX || e.deltaY, e.shiftKey ? 0 : e.deltaY)
      this.cam.x += b.x - a.x; this.cam.y += b.y - a.y
      this.touched = true
      return this.draw()
    }
    // A pinch on a trackpad is followed exactly; a wheel's steps are smoothed.
    if (e.ctrlKey && Math.abs(e.deltaY) < 50) return this.zoom(Math.exp(-e.deltaY * 0.01), this.local(e))
    this.notch(Math.exp(-Math.max(-300, Math.min(300, e.deltaY * (e.deltaMode ? 33 : 1))) * 0.0018), this.local(e))
  }
  /** Asks for a new frame. Any number of calls make one. */
  draw() { this.moved = true; this.ask() }
  ask() { this.raf ||= requestAnimationFrame(() => { this.raf = 0; this.paint() }) }
  /** Brings the full-size picture up to date. */
  settle() {
    const d = this.doc
    if (!d.dirty.size) return false
    for (const [k, b] of d.dirty) {
      const X = (k & 255) * T, Y = (k >> 8) * T, s = this.stale
      d.mix(k, this.img.data, b)
      this.sc.putImageData(this.img, X, Y, b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0)
      // Saving calls this too, and the screen still has to catch up afterwards.
      this.stale = s ? { x0: Math.min(s.x0, X + b.x0), y0: Math.min(s.y0, Y + b.y0), x1: Math.max(s.x1, X + b.x1), y1: Math.max(s.y1, Y + b.y1) } : { x0: X + b.x0, y0: Y + b.y0, x1: X + b.x1, y1: Y + b.y1 }
    }
    d.dirty.clear()
    return true
  }
  private paint() {
    this.glide()
    this.hands.frame()
    this.settle()
    const c = this.view.getContext('2d')!, { w, h: H } = this.doc, s = this.stale
    if (s || this.moved) {
      c.save()
      c.setTransform(1, 0, 0, 1, 0, 0)
      if (!this.moved) {
        // Only the paint changed, so only that part is drawn again. Whole screen pixels, or the edge would show.
        const l = [this.toView(s!.x0, s!.y0), this.toView(s!.x1, s!.y0), this.toView(s!.x0, s!.y1), this.toView(s!.x1, s!.y1)], X = l.map(p => p.x), Y = l.map(p => p.y), pad = 2 + Math.ceil(this.cam.z)
        const x = Math.floor(Math.min(...X)) - pad, y = Math.floor(Math.min(...Y)) - pad
        c.beginPath()
        c.rect(x, y, Math.ceil(Math.max(...X)) + pad - x, Math.ceil(Math.max(...Y)) + pad - y)
        c.clip()
      }
      this.moved = false
      this.stale = null
      c.clearRect(0, 0, this.view.width, this.view.height)
      this.aim(c)
      if (!this.doc.paperOn) { c.fillStyle = check(c, this.cam.z); c.fillRect(0, 0, w, H) }
      c.imageSmoothingEnabled = this.cam.z < 3
      c.imageSmoothingQuality = 'medium'
      c.drawImage(this.sheet, 0, 0)
      c.restore()
    }
    const o = this.top.getContext('2d')!
    o.setTransform(1, 0, 0, 1, 0, 0)
    o.clearRect(0, 0, this.top.width, this.top.height)
    this.hands.overlay(o)
  }
  destroy() { cancelAnimationFrame(this.raf); this.watch.disconnect() }
}
function check(c: CanvasRenderingContext2D, z: number) {
  const t = h('canvas', { width: 16, height: 16 }), x = t.getContext('2d')!
  x.fillStyle = '#fff'; x.fillRect(0, 0, 16, 16); x.fillStyle = '#ccc'; x.fillRect(0, 0, 8, 8); x.fillRect(8, 8, 8, 8)
  const p = c.createPattern(t, 'repeat')!
  p.setTransform(new DOMMatrix().scale(1 / z))
  return p
}
