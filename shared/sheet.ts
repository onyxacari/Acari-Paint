import { ROOM_H, ROOM_W } from './constants.ts'
import { Reader } from './bytes.ts'
import { type Drawn, type Op, drawn, points, readOp } from './ops.ts'
import { type Rect, Raster, applyOp, areaOf, drawStroke, intersect, union } from './raster.ts'
import { BrushRun } from './art/run.ts'

/** Undo remembers what changed in squares this wide, and no more than this many numbers of them. */
const CELL = 60, COLS = ROOM_W / CELL, KEEP = 16e6
type Patch = [cell: number, was: Uint32Array][]
/** Something the server hasn't placed yet. `gone` means its owner has already undone it. */
interface Pending {
  op: Op
  done: boolean
  gone?: boolean
  /** The brush in mid-stroke. */
  run?: BrushRun
  /** Nothing else has been drawn since it began, so what's on view is already the final picture. */
  alone?: boolean
  behind?: number
}
/** `gone` means undone here, but not yet confirmed. The entry stays so counts match the server's. */
interface Settled { id: number; op: Op; key: number; gone?: boolean; was?: Patch }

/**
 * A client's copy of a shared drawing. `settled` holds only operations in the server's order.
 * `view` is what people see: settled plus whatever is still on its way. When an operation settles its
 * area is recomposed, so what you drew locally ends up exactly where the server ordered it.
 */
export class Sheet {
  settled = new Raster(ROOM_W, ROOM_H)
  view = new Raster(ROOM_W, ROOM_H)
  ops: Settled[] = []
  live = new Map<number, Pending>()
  /** The picture before `ops`. What has been baked in since it was last needed waits in `owed`. */
  private base = new Raster(ROOM_W, ROOM_H)
  private owed: Op[] = []
  private kept = 0
  dirty: (r: Rect) => void = () => {}

  /** One number for "operation cid by player pid". */
  static key = (pid: number, cid: number) => pid * 2 ** 32 + cid
  static pid = (key: number) => Math.floor(key / 2 ** 32)

  load(base: Uint8Array | null, rest: Reader) {
    if (base) this.base.read(base)
    else this.base.data.fill(0)
    for (const l of this.live.values()) l.run?.drop()
    this.ops = []
    this.owed = []
    this.kept = 0
    this.live.clear()
    this.settled.data.set(this.base.data)
    for (let n = rest.varint(); n > 0; n--) this.push({ id: rest.u32(), op: readOp(rest) as Op, key: -1 })
    for (let n = rest.varint(); n > 0; n--) {
      const key = Sheet.key(rest.u16(), rest.u32())
      this.live.set(key, { op: readOp(rest) as Drawn, done: false })
    }
    this.compose(this.view.full())
  }

  private area(op: Op) { return areaOf(op, this.view.full()) }
  /** Squares inside `r` that differ from `was`, a copy of that part from before. */
  private changed(r: Rect, was: Uint32Array): Patch {
    const out: Patch = [], { data } = this.settled, w = r.x1 - r.x0
    for (let cy = Math.floor(r.y0 / CELL); cy * CELL < r.y1; cy++) for (let cx = Math.floor(r.x0 / CELL); cx * CELL < r.x1; cx++) {
      const x0 = Math.max(r.x0, cx * CELL), x1 = Math.min(r.x1, (cx + 1) * CELL), y0 = Math.max(r.y0, cy * CELL), y1 = Math.min(r.y1, (cy + 1) * CELL)
      let same = true
      for (let y = y0; y < y1 && same; y++) for (let i = y * ROOM_W + x0, e = i + x1 - x0, j = (y - r.y0) * w + x0 - r.x0; i < e; i++, j++) if (data[i] !== was[j]) { same = false; break }
      if (same) continue
      const old = new Uint32Array(CELL * CELL)
      for (let y = 0; y < CELL; y++) { const i = (cy * CELL + y) * ROOM_W + cx * CELL; old.set(data.subarray(i, i + CELL), y * CELL) }
      for (let y = y0; y < y1; y++) { const j = (y - r.y0) * w - r.x0; old.set(was.subarray(j + x0, j + x1), (y - cy * CELL) * CELL + x0 - cx * CELL) }
      out.push([cy * COLS + cx, old])
    }
    return out
  }
  /** Does something to the settled picture and notes down how to take it back. */
  private track(o: Settled, r: Rect, change: () => void) {
    const w = r.x1 - r.x0, was = new Uint32Array(w * (r.y1 - r.y0))
    for (let y = r.y0; y < r.y1; y++) was.set(this.settled.data.subarray(y * ROOM_W + r.x0, y * ROOM_W + r.x1), (y - r.y0) * w)
    change()
    o.was = this.changed(r, was)
    this.kept += o.was.length * CELL * CELL
    for (let i = 0; this.kept > KEEP && i < this.ops.length; i++) this.forget(this.ops[i])
  }
  private forget(o: Settled) { if (o.was) { this.kept -= o.was.length * CELL * CELL; delete o.was } }
  private push(o: Settled) {
    if (!o.gone) this.track(o, this.area(o.op), () => applyOp(this.settled, o.op))
    this.ops.push(o)
  }
  /** Marks everything else under way as no longer alone on the sheet. */
  private stir(except?: Pending) { for (const l of this.live.values()) if (l !== except) l.alone = false }

  private compose(area: Rect | null) {
    const full = this.view.full(), waiting = [...this.live.values()].filter(l => !l.gone)
    let r = area && intersect(area, full)
    if (!r) return
    this.stir()
    // A waiting fill or clear depends on the whole sheet, so its area can't be redone in isolation. A brush has to be redone whole.
    if (waiting.some(l => !drawn(l.op))) r = full
    for (let grew = true; grew;) {
      grew = false
      for (const l of waiting) {
        if (l.op.kind !== 'brush') continue
        const b = this.area(l.op)
        if (intersect(b, r) && (b.x0 < r.x0 || b.y0 < r.y0 || b.x1 > r.x1 || b.y1 > r.y1)) { r = union(r, b)!; grew = true }
      }
    }
    this.view.copyRect(this.settled, r)
    for (const l of waiting) {
      if (l.op.kind === 'stroke') drawStroke(this.view, l.op, r, 0, points(l.op), l.done)
      else if (l.op.kind !== 'brush') applyOp(this.view, l.op)
      else if (intersect(this.area(l.op), r)) {
        l.run?.drop()
        l.run = new BrushRun(this.view, l.op)
        if (l.done) { l.run.finish(); l.run = undefined } else l.run.extend()
      }
    }
    this.dirty(r)
  }

  begin(key: number, op: Drawn) {
    this.live.get(key)?.run?.drop()
    const l: Pending = { op, done: false, alone: !this.live.size }
    this.live.set(key, l)
    if (op.kind === 'brush') l.run = new BrushRun(this.view, op)
    this.extend(key, 0)
  }
  /** Draws the points added since index `from`. */
  extend(key: number, from: number) {
    const l = this.live.get(key)
    if (!l || l.gone || !drawn(l.op)) return
    this.stir(l)
    if (l.op.kind === 'stroke') { const r = drawStroke(this.view, l.op, this.view.full(), from, points(l.op), false); if (r) this.dirty(r); return }
    // When two people paint over each other the picture is only close until one of them finishes. Tidy it now and then.
    if (!l.alone && (l.behind = (l.behind ?? 0) + 1) > 14) { l.behind = 0; this.compose(this.area(l.op)); return }
    const r = l.run?.extend()
    if (r) this.dirty(r)
  }
  finish(key: number) {
    const l = this.live.get(key)
    if (!l || l.done || !drawn(l.op)) return
    l.done = true
    if (l.gone) return
    this.stir(l)
    const n = points(l.op), r = l.op.kind === 'stroke' ? drawStroke(this.view, l.op, this.view.full(), n, n, true) : l.run?.finish()
    l.run = undefined
    if (r) this.dirty(r)
  }
  /** Shows a finished operation before the server has placed it. */
  expect(key: number, op: Op) {
    const l: Pending = { op, done: true, alone: !this.live.size }
    this.live.set(key, l)
    this.stir(l)
    const r = applyOp(this.view, op)
    if (r) this.dirty(r)
  }
  drop(key: number) {
    const l = this.live.get(key)
    if (!l) return
    this.live.delete(key)
    l.run?.drop()
    this.compose(this.area(l.op))
  }
  settle(key: number, id: number, ms?: number) {
    const l = this.live.get(key)
    if (!l) return
    if (!l.done) this.finish(key)
    this.live.delete(key)
    if (drawn(l.op) && ms !== undefined) l.op.ms = ms
    const o: Settled = { id, op: l.op, key, gone: l.gone }, r = this.area(l.op)
    if (l.alone && !l.gone && !this.live.size) {
      this.track(o, r, () => this.settled.copyRect(this.view, r))
      this.ops.push(o)
      return
    }
    this.push(o)
    this.compose(r)
  }
  add(id: number, op: Op, key = -1) { this.push({ id, op, key }); this.compose(this.area(op)) }

  rename(from: number, to: number) {
    const l = this.live.get(from)
    if (l) { this.live.delete(from); this.live.set(to, l) }
    for (const o of this.ops) if (o.key === from) o.key = to
  }
  /** Undoes something at once, ahead of the server agreeing. False if this sheet can't tell which it was. */
  hide(key: number): boolean {
    const l = this.live.get(key)
    if (l) { l.gone = true; l.run?.drop(); l.run = undefined; this.compose(this.area(l.op)); return true }
    const o = this.ops.find(x => x.key === key)
    if (!o) return false
    if (!o.gone) this.unmake(new Set([o]))
    o.gone = true
    return true
  }
  undo(ids: number[]) {
    const gone = new Set(ids), out = new Set(this.ops.filter(o => gone.has(o.id)))
    if (!out.size) return
    this.unmake(out)
    this.ops = this.ops.filter(o => !out.has(o))
  }
  /** Takes some operations off the settled picture. Only later ones that overlap them are drawn again. */
  private unmake(out: Set<Settled>) {
    const back: Settled[] = [], full = this.view.full()
    let r: Rect | null = null
    for (const o of this.ops) {
      if (o.gone || !(out.has(o) || (r && intersect(r, this.area(o.op))))) continue
      back.push(o)
      r = union(r, this.area(o.op))
    }
    if (!r) return
    if (back.every(o => o.was)) {
      for (const o of [...back].reverse()) {
        // Only inside the operation's own area. Someone else's later work may share the square.
        const a = this.area(o.op)
        for (const [c, was] of o.was!) {
          const X = c % COLS * CELL, Y = Math.floor(c / COLS) * CELL, x0 = Math.max(X, a.x0), x1 = Math.min(X + CELL, a.x1)
          for (let y = Math.max(Y, a.y0); y < Math.min(Y + CELL, a.y1); y++) this.settled.data.set(was.subarray((y - Y) * CELL + x0 - X, (y - Y) * CELL + x1 - X), y * ROOM_W + x0)
        }
        this.forget(o)
      }
      for (const o of back) if (!out.has(o)) this.track(o, this.area(o.op), () => applyOp(this.settled, o.op))
    } else { this.again(out); r = full }
    this.compose(r)
  }
  /** Draws the settled picture afresh. Slow, and only for undoing something from long ago. */
  private again(without: Set<Settled>) {
    for (const op of this.owed) applyOp(this.base, op)
    this.owed = []
    this.settled.data.set(this.base.data)
    for (const o of this.ops) { this.forget(o); if (!o.gone && !without.has(o)) this.track(o, this.area(o.op), () => applyOp(this.settled, o.op)) }
  }
  /** Bakes the oldest operations in, as the server just did. It hadn't heard about any still marked gone. */
  compact(n: number) {
    const baked = this.ops.splice(0, n)
    for (const o of baked) { this.forget(o); this.owed.push(o.op) }
    if (baked.some(o => o.gone)) { this.again(new Set()); this.compose(this.view.full()) }
  }
}
