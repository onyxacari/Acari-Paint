import type { Move, Op, Stamp, Sticker, Stroke } from './ops.ts'
import { PIXEL_BLOCK, rgbOf } from './constants.ts'
import { unpackRuns } from './art/retro.ts'
import { brushBounds, runBrush } from './art/run.ts'

/**
 * The drawing engine's pixel core, shared by server, client and replays.
 *
 * It only uses +, -, *, / and Math.sqrt, which IEEE 754 defines exactly, so the same operations
 * give byte-identical rasters on every machine. That is what lets us send strokes instead of pixels.
 */
export interface Rect { x0: number; y0: number; x1: number; y1: number }

export class Raster {
  readonly w: number
  readonly h: number
  /** One number per pixel, 0xBBGGRR with every bit flipped, so blank white paper is 0. */
  data: Uint32Array
  constructor(w: number, h: number, data?: Uint32Array) {
    this.w = w
    this.h = h
    this.data = data ?? new Uint32Array(w * h)
  }
  /** For saving and sending: reds, then greens, then blues, each as the step from the pixel before, which zips well. */
  pack() {
    const n = this.data.length, out = new Uint8Array(n * 3)
    for (let c = 0, at = 0; c < 3; c++) for (let i = 0, was = 0; i < n; i++) { const v = this.data[i] >> c * 8 & 255; out[at++] = v - was; was = v }
    return out
  }
  /** Reads what `pack` wrote, or a drawing from before rooms had every color, when a pixel was one byte. */
  read(b: Uint8Array) {
    const { data } = this, n = data.length
    if (b.length === n) { const inks = Uint32Array.from({ length: 256 }, (_, i) => i < 59 ? ink(i) : 0); for (let i = 0; i < n; i++) data[i] = inks[b[i]] }
    else if (b.length === n * 3) { data.fill(0); for (let c = 0, at = 0; c < 3; c++) for (let i = 0, v = 0; i < n; i++) { v = v + b[at++] & 255; data[i] |= v << c * 8 } }
    else throw new RangeError('bad picture')
    return this
  }
  full(): Rect { return { x0: 0, y0: 0, x1: this.w, y1: this.h } }
  copyRect(from: Raster, r: Rect) {
    for (let y = r.y0; y < r.y1; y++) {
      const o = y * this.w
      this.data.set(from.data.subarray(o + r.x0, o + r.x1), o + r.x0)
    }
  }
}

/** The pixel value for a color number. */
export const ink = (c: number) => { const [r, g, b] = rgbOf(c); return ~(r | g << 8 | b << 16) & 0xffffff }
export const seen = (v: number): [number, number, number] => [~v & 255, ~v >> 8 & 255, ~v >> 16 & 255]

export const intersect = (a: Rect, b: Rect): Rect | null => {
  const r = { x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) }
  return r.x0 < r.x1 && r.y0 < r.y1 ? r : null
}
export const union = (a: Rect | null, b: Rect | null): Rect | null =>
  !a ? b : !b ? a : { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }

/** Fills every pixel whose centre lies within `r` of the segment a-b. */
function capsule(out: Raster, ax: number, ay: number, bx: number, by: number, r: number, color: number, clip: Rect) {
  const dx = bx - ax, dy = by - ay
  const len = Math.sqrt(dx * dx + dy * dy)
  const nx = len ? (-dy / len) * r : 0, ny = len ? (dx / len) * r : 0
  const px = [ax + nx, bx + nx, bx - nx, ax - nx]
  const py = [ay + ny, by + ny, by - ny, ay - ny]
  const y0 = Math.max(clip.y0, Math.floor(Math.min(ay, by) - r))
  const y1 = Math.min(clip.y1, Math.ceil(Math.max(ay, by) + r) + 1)
  for (let y = y0; y < y1; y++) {
    const cy = y + 0.5
    let lo = Infinity, hi = -Infinity
    const da = r * r - (cy - ay) * (cy - ay)
    if (da >= 0) { const s = Math.sqrt(da); lo = ax - s; hi = ax + s }
    const db = r * r - (cy - by) * (cy - by)
    if (db >= 0) { const s = Math.sqrt(db); lo = Math.min(lo, bx - s); hi = Math.max(hi, bx + s) }
    if (len) {
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) & 3
        const ya = py[i], yb = py[j]
        if ((ya <= cy && yb > cy) || (yb <= cy && ya > cy)) {
          const x = px[i] + ((cy - ya) / (yb - ya)) * (px[j] - px[i])
          lo = Math.min(lo, x); hi = Math.max(hi, x)
        }
      }
    }
    if (lo > hi) continue
    const x0 = Math.max(clip.x0, Math.ceil(lo - 0.5)), x1 = Math.min(clip.x1, Math.floor(hi - 0.5) + 1)
    if (x0 < x1) out.data.fill(color, y * out.w + x0, y * out.w + x1)
  }
}

function block(out: Raster, x: number, y: number, size: number, color: number, clip: Rect) {
  const bx = Math.floor(x / size) * size, by = Math.floor(y / size) * size
  const x0 = Math.max(clip.x0, bx), x1 = Math.min(clip.x1, bx + size)
  if (x0 >= x1) return
  for (let yy = Math.max(clip.y0, by); yy < Math.min(clip.y1, by + size); yy++) out.data.fill(color, yy * out.w + x0, yy * out.w + x1)
}

function rect(out: Raster, x: number, y: number, w: number, h: number, color: number, clip: Rect) {
  const x0 = Math.max(clip.x0, x), x1 = Math.min(clip.x1, x + w)
  if (x0 >= x1) return
  for (let yy = Math.max(clip.y0, y); yy < Math.min(clip.y1, y + h); yy++) out.data.fill(color, yy * out.w + x0, yy * out.w + x1)
}
/** A square nib of half-width `r` dragged from a to b, worked out a row at a time so long strokes stay cheap. */
function nib(out: Raster, ax: number, ay: number, bx: number, by: number, r: number, color: number, clip: Rect) {
  const dx = bx - ax, dy = by - ay
  for (let y = Math.max(clip.y0, Math.floor(Math.min(ay, by) - r)); y < Math.min(clip.y1, Math.ceil(Math.max(ay, by) + r) + 1); y++) {
    const cy = y + 0.5
    let t0 = 0, t1 = 1
    if (dy) {
      const a = (cy - r - ay) / dy, b = (cy + r - ay) / dy
      t0 = Math.max(0, Math.min(a, b)); t1 = Math.min(1, Math.max(a, b))
    } else if (cy < ay - r || cy > ay + r) continue
    if (t0 > t1) continue
    const p = ax + dx * t0, q = ax + dx * t1
    const x0 = Math.max(clip.x0, Math.ceil(Math.min(p, q) - r - 0.5)), x1 = Math.min(clip.x1, Math.ceil(Math.max(p, q) + r - 0.5))
    if (x0 < x1) out.data.fill(color, y * out.w + x0, y * out.w + x1)
  }
}
/** The same scatter for the same point on every machine: whole-number arithmetic only. */
function spray(out: Raster, x: number, y: number, i: number, size: number, color: number, clip: Rect) {
  const r = size / 2, dots = 6 + Math.floor(size / 6)
  let s = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(x + 4096, 0x85ebca6b) ^ Math.imul(y + 4096, 0xc2b2ae35)
  for (let k = 0; k < dots; k++) {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5
    const dx = (s & 0xffff) % (size + 1) - Math.floor(r), dy = (s >>> 16) % (size + 1) - Math.floor(r)
    if (dx * dx + dy * dy <= r * r) rect(out, x + dx, y + dy, 2, 2, color, clip)
  }
}
/** Calls back with each run of pixels whose centres are inside the outline. */
function inside(p: number[], clip: Rect, run: (y: number, x0: number, x1: number) => void) {
  const n = p.length / 2
  let top = Infinity, low = -Infinity
  for (let i = 0; i < n; i++) { top = Math.min(top, p[i * 2 + 1]); low = Math.max(low, p[i * 2 + 1]) }
  for (let y = Math.max(clip.y0, Math.floor(top)); y < Math.min(clip.y1, Math.ceil(low)); y++) {
    const cy = y + 0.5, xs: number[] = []
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ya = p[i * 2 + 1], yb = p[j * 2 + 1]
      if ((ya <= cy && yb > cy) || (yb <= cy && ya > cy)) xs.push(p[i * 2] + ((cy - ya) / (yb - ya)) * (p[j * 2] - p[i * 2]))
    }
    xs.sort((a, b) => a - b)
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const x0 = Math.max(clip.x0, Math.ceil(xs[i] - 0.5)), x1 = Math.min(clip.x1, Math.ceil(xs[i + 1] - 0.5))
      if (x0 < x1) run(y, x0, x1)
    }
  }
}
function move(out: Raster, op: Move) {
  const cut: [number, number, Uint32Array][] = []
  inside(op.pts, out.full(), (y, x0, x1) => { const o = y * out.w; cut.push([y, x0, out.data.slice(o + x0, o + x1)]); out.data.fill(0, o + x0, o + x1) })
  for (const [y, x, row] of cut) {
    const ty = y + op.dy, from = Math.max(0, -(x + op.dx)), to = Math.min(row.length, out.w - x - op.dx)
    if (ty >= 0 && ty < out.h && from < to) out.data.set(row.subarray(from, to), ty * out.w + x + op.dx + from)
  }
  return out.full()
}
function stamp(out: Raster, op: Stamp) {
  const color = ink(op.color)
  const box = intersect({ x0: op.x, y0: op.y, x1: op.x + op.w * op.scale, y1: op.y + op.h * op.scale }, out.full())
  let at = 0
  if (box) op.runs.forEach((n, i) => {
    if (i & 1) for (let left = n, p = at; left > 0;) {
      const x = p % op.w, k = Math.min(left, op.w - x)
      rect(out, op.x + x * op.scale, op.y + Math.floor(p / op.w) * op.scale, k * op.scale, op.scale, color, box)
      left -= k; p += k
    }
    at += n
  })
  return box
}

const stickerBox = (op: Sticker): Rect => ({ x0: op.x, y0: op.y, x1: op.x + op.tw, y1: op.y + op.th })
function sticker(out: Raster, op: Sticker) {
  const box = intersect(stickerBox(op), out.full())
  if (!box) return null
  const px = unpackRuns(op), inks = op.colors.map(c => ~(c >> 16 | c & 0xff00 | (c & 255) << 16) & 0xffffff)
  for (let y = box.y0; y < box.y1; y++) {
    const row = Math.floor((y - op.y) * op.h / op.th) * op.w
    for (let x = box.x0, i = y * out.w + x; x < box.x1; x++, i++) { const c = px[row + Math.floor((x - op.x) * op.w / op.tw)]; if (c) out.data[i] = inks[c - 1] }
  }
  return box
}

export function strokeBounds(s: Stroke, from = 0, to = s.pts.length / 2): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (let i = Math.max(0, from); i < to; i++) {
    const x = s.pts[i * 2], y = s.pts[i * 2 + 1]
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  const m = Math.ceil(Math.max(s.size / 2, s.shape === 1 ? PIXEL_BLOCK : 0)) + (s.shape ? 3 : 1)
  return { x0: Math.floor(x0 - m), y0: Math.floor(y0 - m), x1: Math.ceil(x1 + m), y1: Math.ceil(y1 + m) }
}

/**
 * Draws points [from, to) of a stroke, joining on to what earlier calls drew.
 * Raw input points are only samples, so the brush follows quadratic curves through their midpoints.
 * `end` adds the last half-segment up to the final point.
 */
export function drawStroke(out: Raster, s: Stroke, clip: Rect, from = 0, to = s.pts.length / 2, end = true): Rect | null {
  const box = intersect(intersect(clip, out.full()) ?? { x0: 0, y0: 0, x1: 0, y1: 0 }, strokeBounds(s, s.shape === 4 ? 0 : from - 2, to))
  if (!box) return null
  const p = s.pts, color = ink(s.color)
  if (s.shape === 1) {
    if (from === 0) block(out, p[0], p[1], PIXEL_BLOCK, color, box)
    for (let i = Math.max(1, from); i < to; i++) {
      const ax = p[i * 2 - 2], ay = p[i * 2 - 1], bx = p[i * 2], by = p[i * 2 + 1]
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) / (PIXEL_BLOCK / 3)))
      for (let k = 1; k <= n; k++) block(out, ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n, PIXEL_BLOCK, color, box)
    }
    return box
  }
  if (s.shape === 2) { for (let i = from; i < to; i++) spray(out, p[i * 2], p[i * 2 + 1], i, s.size, color, box); return box }
  if (s.shape === 4) { if (end) inside(p, box, (y, x0, x1) => out.data.fill(color, y * out.w + x0, y * out.w + x1)); return box }
  if (s.shape === 3 || s.shape === 5) {
    const line = s.shape === 5 ? nib : capsule, w = s.size / 2
    if (from === 0) line(out, p[0], p[1], p[0], p[1], w, color, box)
    for (let i = Math.max(1, from); i < to; i++) line(out, p[i * 2 - 2], p[i * 2 - 1], p[i * 2], p[i * 2 + 1], w, color, box)
    return box
  }
  const r = s.size / 2
  if (from === 0) capsule(out, p[0], p[1], p[0], p[1], r, color, box)
  for (let i = Math.max(1, from); i < to; i++) {
    const mx = (p[i * 2 - 2] + p[i * 2]) / 2, my = (p[i * 2 - 1] + p[i * 2 + 1]) / 2
    if (i === 1) { capsule(out, p[0], p[1], mx, my, r, color, box); continue }
    const cx = p[i * 2 - 2], cy = p[i * 2 - 1]
    const lx = (p[i * 2 - 4] + cx) / 2, ly = (p[i * 2 - 3] + cy) / 2
    const d = Math.abs(cx - lx) + Math.abs(cy - ly) + Math.abs(mx - cx) + Math.abs(my - cy)
    const n = Math.max(1, Math.min(16, Math.ceil(d / 5)))
    let qx = lx, qy = ly
    for (let k = 1; k <= n; k++) {
      const t = k / n, u = 1 - t
      const x = u * u * lx + 2 * u * t * cx + t * t * mx, y = u * u * ly + 2 * u * t * cy + t * t * my
      capsule(out, qx, qy, x, y, r, color, box)
      qx = x; qy = y
    }
  }
  if (end && to >= 2) {
    const i = to - 1
    capsule(out, (p[i * 2 - 2] + p[i * 2]) / 2, (p[i * 2 - 1] + p[i * 2 + 1]) / 2, p[i * 2], p[i * 2 + 1], r, color, box)
  }
  return box
}

/** Scanline flood fill over the connected area of one colour. */
export function floodFill(out: Raster, x: number, y: number, color: number): Rect | null {
  const { w, h, data } = out
  if (x < 0 || y < 0 || x >= w || y >= h) return null
  const target = data[y * w + x]
  if (target === color) return null
  const box = { x0: x, y0: y, x1: x + 1, y1: y + 1 }
  const stack = [y * w + x]
  while (stack.length) {
    const at = stack.pop()!
    if (data[at] !== target) continue
    const row = Math.floor(at / w) * w
    let l = at, r = at + 1
    while (l > row && data[l - 1] === target) l--
    while (r < row + w && data[r] === target) r++
    data.fill(color, l, r)
    const yy = row / w
    if (l - row < box.x0) box.x0 = l - row
    if (r - row > box.x1) box.x1 = r - row
    if (yy < box.y0) box.y0 = yy
    if (yy + 1 > box.y1) box.y1 = yy + 1
    for (const d of [-w, w]) {
      if ((d < 0 && yy === 0) || (d > 0 && yy === h - 1)) continue
      let open = false
      for (let i = l + d; i < r + d; i++) {
        const hit = data[i] === target
        if (hit && !open) stack.push(i)
        open = hit
      }
    }
  }
  return box
}

/** The part of the sheet an operation can touch or look at. */
export const areaOf = (op: Op, all: Rect): Rect => (op.kind === 'stroke' ? intersect(strokeBounds(op), all) : op.kind === 'brush' ? intersect(brushBounds(op), all) : op.kind === 'sticker' ? intersect(stickerBox(op), all) : all) ?? { x0: 0, y0: 0, x1: 0, y1: 0 }

export function applyOp(out: Raster, op: Op): Rect | null {
  if (op.kind === 'brush') return runBrush(out, op)
  if (op.kind === 'stroke') return drawStroke(out, op, out.full())
  if (op.kind === 'fill') return floodFill(out, op.x, op.y, ink(op.color))
  if (op.kind === 'move') return move(out, op)
  if (op.kind === 'stamp') return stamp(out, op)
  if (op.kind === 'sticker') return sticker(out, op)
  out.data.fill(0)
  return out.full()
}
