import { PLAZA_SIZE, ROOM_H, ROOM_W } from './constants.ts'
import { Reader } from './bytes.ts'
import { type Op, type Undo, drawn, points, readOp } from './ops.ts'
import { type Rect, Raster, applyOp, areaOf, drawStroke } from './raster.ts'
import { BrushRun } from './art/run.ts'

function header(r: Reader) {
  const base = r.bytes(r.u32())
  return { base, before: r.u32(), count: r.u32() }
}

/** One segment of plaza history. Each step remembers the colour it replaced, so playing backwards is as cheap as forwards. */
export class PixelReplay {
  readonly grid: Uint8Array
  readonly offsets: Uint32Array
  readonly colors: Uint8Array
  readonly times: Float64Array
  private prev: Uint8Array
  at = 0
  dirty: (offset: number) => void = () => {}

  static async parse(body: Uint8Array, inflate: (b: Uint8Array) => Promise<Uint8Array>) {
    const r = new Reader(body)
    const h = header(r)
    return new PixelReplay(h.base.length ? await inflate(h.base) : new Uint8Array(PLAZA_SIZE * PLAZA_SIZE), h.before, h.count, r)
  }
  private constructor(grid: Uint8Array, before: number, count: number, r: Reader) {
    this.grid = grid
    const n = count - before
    this.offsets = new Uint32Array(n)
    this.colors = new Uint8Array(n)
    this.prev = new Uint8Array(n)
    this.times = new Float64Array(n)
    let ts = 0
    for (let i = -before; i < n; i++) {
      r.u32()
      ts = ts ? ts + r.zigzag() : r.f64()
      const o = r.u16() + r.u16() * PLAZA_SIZE, c = r.u8()
      if (i < 0) grid[o] = c
      else { this.offsets[i] = o; this.colors[i] = c; this.times[i] = ts }
    }
  }
  get length() { return this.offsets.length }
  seek(to: number) {
    to = Math.max(0, Math.min(this.length, to))
    while (this.at < to) {
      const o = this.offsets[this.at]
      this.prev[this.at] = this.grid[o]
      this.grid[o] = this.colors[this.at++]
      this.dirty(o)
    }
    while (this.at > to) {
      const o = this.offsets[--this.at]
      this.grid[o] = this.prev[this.at]
      this.dirty(o)
    }
  }
}

const KEY_EVERY = 50, GAP = 250

/** Replays a room or a party round, stroke by stroke, with long pauses cut short. */
export class DrawingReplay {
  readonly events: { seq: number; op: Op | Undo; start: number; end: number }[] = []
  readonly duration: number
  readonly view = new Raster(ROOM_W, ROOM_H)
  private state = new Raster(ROOM_W, ROOM_H)
  private at = 0
  private partial: Rect | null = null
  private keys: { at: number; data: Uint32Array }[] = []
  /** The stroke being shown half drawn. */
  private run: { at: number; n: number; brush: BrushRun } | null = null
  dirty: (r: Rect) => void = () => {}

  static async parse(body: Uint8Array, inflate: (b: Uint8Array) => Promise<Uint8Array>) {
    const r = new Reader(body)
    const h = header(r)
    return new DrawingReplay(h.base.length ? await inflate(h.base) : null, h.count, r)
  }
  private constructor(base: Uint8Array | null, count: number, r: Reader) {
    let t = 0, ts = 0
    for (let i = 0; i < count; i++) {
      const seq = r.u32()
      ts = ts ? ts + r.zigzag() : r.f64()
      const op = readOp(r)
      const start = t + (i ? GAP : 0)
      t = start + (drawn(op) ? Math.max(60, Math.min(4000, op.ms)) : 60)
      this.events.push({ seq, op, start, end: t })
    }
    this.duration = t
    if (base) this.state.read(base)
    this.keys.push({ at: 0, data: this.state.data.slice() })
    this.view.data.set(this.state.data)
  }

  /** Moves `state` to just after the first `to` events. */
  private step(to: number) {
    const seqAt = (i: number) => (i ? this.events[i - 1].seq : 0)
    // A starting point works only if no undo between it and `to` reaches back past it.
    const reaches = (from: number) => {
      for (let i = from; i < to; i++) {
        const op = this.events[i].op
        if (op.kind === 'undo' && op.target <= seqAt(from)) return true
      }
      return false
    }
    if (to < this.at || reaches(this.at)) {
      let k = this.keys.length - 1
      while (k > 0 && (this.keys[k].at > to || reaches(this.keys[k].at))) k--
      this.state.data.set(this.keys[k].data)
      this.at = this.keys[k].at
      this.view.data.set(this.state.data)
      this.dirty(this.view.full())
    }
    const undone = new Set<number>()
    for (let i = this.at; i < to; i++) { const op = this.events[i].op; if (op.kind === 'undo') undone.add(op.target) }
    // Keyframes must match the true state at their position, so save one only when nothing later in this jump is undone.
    for (; this.at < to; this.at++) {
      const { op, seq } = this.events[this.at]
      if (op.kind !== 'undo' && !undone.has(seq)) {
        const r = applyOp(this.state, op)
        if (r) { this.view.copyRect(this.state, r); this.dirty(r) }
      }
    }
    if (to - this.keys[this.keys.length - 1].at >= KEY_EVERY) this.keys.push({ at: to, data: this.state.data.slice() })
    // Each is over four megabytes, so a long drawing keeps them further apart.
    if (this.keys.length > 24) this.keys = this.keys.filter((_, i) => i % 2 === 0)
  }

  seek(t: number) {
    let lo = 0, hi = this.events.length
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.events[m].end <= t) lo = m + 1; else hi = m }
    const e = this.events[lo], op = e?.op, n = op && drawn(op) && t > e.start ? Math.max(1, Math.ceil(points(op) * (t - e.start) / (e.end - e.start))) : 0
    // Playing on through the same brush stroke only needs the new points.
    if (this.run && this.run.at === lo && n >= this.run.n) {
      const r = this.run.brush.extend(n)
      this.run.n = n
      if (r) this.dirty(r)
      return
    }
    this.run?.brush.drop()
    this.run = null
    if (this.partial) { this.view.copyRect(this.state, this.partial); this.dirty(this.partial); this.partial = null }
    if (lo !== this.at) this.step(lo)
    if (!n || !op || !drawn(op)) return
    this.partial = areaOf(op, this.view.full())
    if (op.kind === 'stroke') drawStroke(this.view, op, this.view.full(), 0, n, false)
    else { this.run = { at: lo, n, brush: new BrushRun(this.view, op) }; this.run.brush.extend(n) }
    this.dirty(this.partial)
  }
}
