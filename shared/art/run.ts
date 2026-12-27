import type { BrushStroke } from '../ops.ts'
import type { Raster, Rect } from '../raster.ts'
import { rgbOf } from '../constants.ts'
import { Doc, T, type Tile, blank, joined, keyOf, newLayer } from './doc.ts'
import { type Pad, Stroke, type Symmetry, turns } from './stroke.ts'

export const MIRRORS: Symmetry[] = ['off', 'vertical', 'horizontal', 'four', 'radial']

/** Reads parts of a flat sheet as layer tiles, only where a brush goes. */
class Window extends Map<number, Tile> {
  private from: Raster
  constructor(from: Raster) { super(); this.from = from }
  override get(k: number) {
    let t = super.get(k)
    if (t) return t
    t = blank()
    const { w, h, data } = this.from, X = (k & 255) * T, Y = (k >> 8) * T
    for (let y = 0; y < T && Y + y < h; y++) for (let x = 0, i = (Y + y) * w + X, j = y * T * 4; x < T && X + x < w; x++, i++, j += 4) { const v = ~data[i]; t[j] = v & 255; t[j + 1] = v >> 8 & 255; t[j + 2] = v >> 16 & 255; t[j + 3] = 255 }
    super.set(k, t)
    return t
  }
}
/** Stands in for a layered picture, and puts whatever the brush changes straight back on the sheet. */
class Page extends Doc {
  fresh: Rect | null = null
  private to: Raster
  constructor(to: Raster) { super(to.w, to.h); this.to = to; this.layers = [newLayer('', { tiles: new Window(to) })] }
  override touch(x0 = 0, y0 = 0, x1 = this.w, y1 = this.h) {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(this.w, x1); y1 = Math.min(this.h, y1)
    if (x0 >= x1 || y0 >= y1 || !this.to) return
    this.fresh = joined(this.fresh, { x0, y0, x1, y1 })
    const { w, data } = this.to, { tiles } = this.layers[0]
    for (let ty = y0 / T | 0; ty * T < y1; ty++) for (let tx = x0 / T | 0; tx * T < x1; tx++) {
      const k = keyOf(tx, ty)
      if (!tiles.has(k)) continue
      const t = tiles.get(k)!, X = tx * T, Y = ty * T, a = Math.max(x0, X), b = Math.min(x1, X + T)
      for (let y = Math.max(y0, Y); y < Math.min(y1, Y + T); y++) for (let x = a, i = y * w + a, j = ((y - Y) * T + a - X) * 4; x < b; x++, i++, j += 4) data[i] = ~(t[j] | t[j + 1] << 8 | t[j + 2] << 16) & 0xffffff
    }
  }
}
/** Workspaces are big, so they're handed back and used again. */
const pads: Pad[] = []

/** How far a stroke's paint can land from its points. */
const reach = (s: BrushStroke) => { const b = s.brush, r = s.size / 2; return Math.ceil(r * (b.tip === 'picture' ? 1.42 : 1) + r * b.scatter + (b.bleed ? b.bleed * 12 + 2 : 0)) + (b.grain === 'dither' ? 11 : 3) }
export function brushBounds(s: BrushStroke, from = 0, to = s.pts.length / 3): Rect {
  if (s.mirror) return { x0: 0, y0: 0, x1: 1e6, y1: 1e6 }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (let i = from; i < to; i++) { const x = s.pts[i * 3] / 8, y = s.pts[i * 3 + 1] / 8; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
  const m = reach(s)
  return { x0: Math.floor(x0) - m, y0: Math.floor(y0) - m, x1: Math.ceil(x1) + m, y1: Math.ceil(y1) + m }
}
/** A rough count of pixels visited, to keep any one stroke from holding everybody up. */
export function work(s: BrushStroke, from = 0) {
  const b = s.brush, d = s.size + 3, many = [1, 2, 2, 4, 16][s.mirror]
  let long = 0
  for (let i = Math.max(3, from * 3); i < s.pts.length; i += 3) { const x = (s.pts[i] - s.pts[i - 3]) / 8, y = (s.pts[i + 1] - s.pts[i - 2]) / 8; long += Math.sqrt(x * x + y * y) }
  const gap = Math.max(0.5, s.size * b.spacing * (1 - b.pSize * 0.5) * (1 - b.jSize * 0.4)), dabs = long / gap + (from ? 0 : 1)
  const each = (b.pixel ? 1 : b.count > 1 ? b.count * (d * d * 0.03 + 20) : d * d * (b.kind === 'paint' || b.round > 0.6 ? 1 : 0.8)) * (b.kind === 'paint' ? b.taper ? 1.6 : 1 : b.pigment ? 3 : 2) * (1 - b.pSize * 0.4)
  return dabs * each * many + (b.bleed ? (long + d) * d * 6 * many : 0)
}

/** One brush stroke being drawn on a sheet, a few points at a time or all at once. Either way gives the same pixels. */
export class BrushRun {
  private s: BrushStroke
  private page: Page
  private stroke: Stroke
  private pad: Pad
  private at = 0
  constructor(out: Raster, s: BrushStroke) {
    this.s = s
    const n = out.w * out.h, i = pads.findIndex(p => p.wet.length === n)
    this.pad = i < 0 ? { wet: new Float32Array(n), dye: new Uint8ClampedArray(n * 3) } : pads.splice(i, 1)[0]
    this.page = new Page(out)
    this.stroke = new Stroke(this.page, this.page.layers[0], s.brush, { size: s.size, opacity: s.opacity / 255, rgb: rgbOf(s.color), seed: s.seed, taper: s.taper, turns: turns(MIRRORS[s.mirror], out.w / 2, out.h / 2), pad: this.pad })
  }
  private took() { const r = this.page.fresh; this.page.fresh = null; return r }
  extend(to = this.s.pts.length / 3) {
    const { pts, brush } = this.s, ghost = this.stroke.ghost
    for (; this.at < to; this.at++) {
      const i = this.at * 3
      this.stroke.add(pts[i] / 8, pts[i + 1] / 8, pts[i + 2] / 255)
      // Wet paint creeps by the point rather than by the clock, so a slow device gets the same puddle.
      if (brush.bleed && !ghost && this.at % 4 === 3) this.stroke.seep()
    }
    this.stroke.flush()
    return this.took()
  }
  finish() {
    if (!this.at && this.s.taper && this.s.brush.taper && this.s.brush.kind === 'paint') this.stroke.ghost = true
    this.extend()
    this.stroke.finish()
    for (let i = 0; i < 12 && this.stroke.seep(); i++);
    this.stroke.release()
    pads.push(this.pad)
    return this.took()
  }
  /** Stops half way and leaves what's drawn. */
  drop() { this.stroke.abandon(); pads.push(this.pad) }
}
export function runBrush(out: Raster, s: BrushStroke) { return new BrushRun(out, s).finish() }
