import type { Brush } from './brushes.ts'
import { hypot } from './exact.ts'
import { type Box, Doc, type Layer, type RGB, T, type Tile, joined, keyOf, newLayer } from './doc.ts'
import { Stroke, type Turn } from './stroke.ts'

/** A stroke kept as a path. What's on the layer is only ever a drawing of it, so anything about it can change later. Never edited in place. */
export interface Line {
  id: number
  brush: Brush
  size: number
  opacity: number
  rgb: RGB
  seed: number
  taper: boolean
  /** Corners stay sharp, for shapes that were snapped straight. */
  tidy: boolean
  pigment: boolean
  turns: Turn[]
  /** x, y and pressure for each point. */
  pts: number[]
}
export interface P { x: number; y: number }
/** Brushes that push paint around have nothing to push on a line layer. */
export const lineable = (b: Brush) => b.kind === 'paint'
let ids = 1
export const lineId = () => Date.now() * 1000 + ids++ % 1000

export function lineBox(l: Line): Box {
  const m = Math.ceil(l.size / 2 * (1.42 + l.brush.scatter) + l.brush.bleed * 12) + 3
  let b: Box | null = null
  for (const t of l.turns) for (let i = 0; i < l.pts.length; i += 3) { const x = t[0] * l.pts[i] + t[2] * l.pts[i + 1] + t[4], y = t[1] * l.pts[i] + t[3] * l.pts[i + 1] + t[5]; b = joined(b, { x0: Math.floor(x) - m, y0: Math.floor(y) - m, x1: Math.ceil(x) + m, y1: Math.ceil(y) + m }) }
  return b ?? { x0: 0, y0: 0, x1: 0, y1: 0 }
}
const meets = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

function draw(doc: Doc, layer: Layer, l: Line, clip: Box) {
  const s = new Stroke(doc, layer, l.brush, { size: l.size, opacity: l.opacity, rgb: l.rgb, seed: l.seed, taper: l.taper, turns: l.turns, pigment: l.pigment, clip })
  const at = (i: number) => ({ x: l.pts[i], y: l.pts[i + 1], p: l.pts[i + 2] })
  if (l.tidy) s.redraw(Array.from({ length: l.pts.length / 3 }, (_, i) => at(i * 3)), true)
  else {
    s.ghost = l.taper && l.brush.taper > 0 && l.pts.length > 3
    for (let i = 0; i < l.pts.length; i += 3) s.add(l.pts[i], l.pts[i + 1], l.pts[i + 2])
  }
  s.finish(l.tidy)
  if (l.brush.bleed) for (let i = 0; i < 24 && s.seep(); i++);
  s.release()
}
/** Draws lines afresh inside a box, and returns the layer's tiles with that part replaced. */
export function drawn(w: number, h: number, tiles: Map<number, Tile>, lines: readonly Line[], area: Box): Map<number, Tile> {
  let r = { x0: Math.max(0, area.x0), y0: Math.max(0, area.y0), x1: Math.min(w, area.x1), y1: Math.min(h, area.y1) }
  if (r.x0 >= r.x1 || r.y0 >= r.y1) return new Map(tiles)
  const boxes = lines.map(lineBox)
  // Wet paint spreads by looking at its neighbours, so it can only be drawn whole.
  for (let grew = true; grew;) {
    grew = false
    lines.forEach((l, i) => {
      const b = boxes[i]
      if (l.brush.bleed && meets(b, r) && (Math.max(0, b.x0) < r.x0 || Math.max(0, b.y0) < r.y0 || Math.min(w, b.x1) > r.x1 || Math.min(h, b.y1) > r.y1)) { r = { x0: Math.max(0, Math.min(r.x0, b.x0)), y0: Math.max(0, Math.min(r.y0, b.y0)), x1: Math.min(w, Math.max(r.x1, b.x1)), y1: Math.min(h, Math.max(r.y1, b.y1)) }; grew = true }
    })
  }
  const out = new Map(tiles)
  for (let ty = r.y0 / T | 0; ty * T < r.y1; ty++) for (let tx = r.x0 / T | 0; tx * T < r.x1; tx++) {
    const k = keyOf(tx, ty), was = tiles.get(k), X = tx * T, Y = ty * T
    if (!was) continue
    const x0 = Math.max(0, r.x0 - X), x1 = Math.min(T, r.x1 - X)
    if (!x0 && x1 === Math.min(T, w - X) && r.y0 <= Y && r.y1 >= Math.min(h, Y + T)) { out.delete(k); continue }
    const t = new Uint8ClampedArray(was) as Tile
    for (let y = Math.max(0, r.y0 - Y); y < Math.min(T, r.y1 - Y); y++) t.fill(0, (y * T + x0) * 4, (y * T + x1) * 4)
    out.set(k, t)
  }
  const page = new Doc(w, h), layer = newLayer('', { tiles: out })
  lines.forEach((l, i) => { if (meets(boxes[i], r)) draw(page, layer, l, r) })
  for (const [k, t] of out) if (t !== tiles.get(k)) { let any = false; for (let i = 3; i < t.length; i += 4) if (t[i]) { any = true; break } if (!any) out.delete(k) }
  return out
}
/** Swaps a layer's lines for others, drawing again only where they differ. */
export function relined(doc: Doc, l: Layer, lines: readonly Line[]) {
  const was = new Set(l.lines), now = new Set(lines)
  let area: Box | null = null
  for (const x of was) if (!now.has(x)) area = joined(area, lineBox(x))
  for (const x of now) if (!was.has(x)) area = joined(area, lineBox(x))
  return area ? drawn(doc.w, doc.h, l.tiles, lines, area) : new Map(l.tiles)
}

/** How far a point is from a line, and where along it the nearest place is. Looks at its reflections too. */
export function distance(l: Line, x: number, y: number) {
  let best = Infinity, at = 0
  for (const [a, b, c, d, e, f] of l.turns) {
    // Back through the mirror, so the place found is on the line itself.
    const k = a * d - b * c, X = ((x - e) * d - (y - f) * c) / k, Y = ((y - f) * a - (x - e) * b) / k, p = l.pts
    for (let i = 0; i < p.length; i += 3) {
      const j = Math.min(p.length - 3, i + 3), dx = p[j] - p[i], dy = p[j + 1] - p[i + 1], n = dx * dx + dy * dy, t = n ? Math.max(0, Math.min(1, ((X - p[i]) * dx + (Y - p[i + 1]) * dy) / n)) : 0, q = hypot(X - p[i] - dx * t, Y - p[i + 1] - dy * t)
      if (q < best) { best = q; at = i / 3 + t }
    }
  }
  return { d: best, at }
}
/** The topmost line under a point. */
export function lineAt(lines: readonly Line[], x: number, y: number, slack: number) {
  let best: Line | null = null, near = Infinity
  for (let i = lines.length - 1; i >= 0; i--) { const l = lines[i], d = distance(l, x, y).d - l.size / 2; if (d <= 0 && near > 0) return l; if (d < slack && d < near) { near = d; best = l } }
  return best
}
/** The few points that hold a line's shape: its ends and its bends. */
export function anchors(l: Line, slack: number): number[] {
  const p = l.pts, n = p.length / 3, keep = new Set([0, n - 1]), stack: [number, number][] = [[0, n - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    if (b - a < 2) continue
    const dx = p[b * 3] - p[a * 3], dy = p[b * 3 + 1] - p[a * 3 + 1], long = hypot(dx, dy)
    let far = -1, at = a
    for (let i = a + 1; i < b; i++) { const X = p[i * 3] - p[a * 3], Y = p[i * 3 + 1] - p[a * 3 + 1], d = long < 1 ? hypot(X, Y) : Math.abs(X * dy - Y * dx) / long; if (d > far) { far = d; at = i } }
    if (far > slack) { keep.add(at); stack.push([a, at], [at, b]) }
  }
  const out = [...keep].sort((a, b) => a - b)
  // A straight run still needs something in the middle to bend it by.
  if (out.length === 2 && n > 2) out.splice(1, 0, n >> 1)
  return out
}
/** Pulls one anchor, easing off towards the anchors either side of it. */
export function pulled(l: Line, all: number[], i: number, dx: number, dy: number): Line {
  const pts = [...l.pts], c = all[i], lo = all[i - 1] ?? c, hi = all[i + 1] ?? c, along = [0]
  for (let k = 1; k < pts.length / 3; k++) along.push(along[k - 1] + hypot(pts[k * 3] - pts[k * 3 - 3], pts[k * 3 + 1] - pts[k * 3 - 2]))
  for (let k = lo; k <= hi; k++) {
    const side = k < c ? along[c] - along[lo] : along[hi] - along[c], t = side ? 1 - Math.abs(along[k] - along[c]) / side : 1, w = l.tidy ? t : t * t * (3 - 2 * t)
    pts[k * 3] += dx * w; pts[k * 3 + 1] += dy * w
  }
  return { ...l, pts }
}
/** Points no further apart than `gap`, so a line can be bent or cut anywhere. */
export function finer(l: Line, gap = 4): Line {
  const p = l.pts, out = p.slice(0, 3)
  for (let i = 3; i < p.length; i += 3) { const n = Math.max(1, Math.ceil(hypot(p[i] - p[i - 3], p[i + 1] - p[i - 2]) / gap)); for (let k = 1; k <= n; k++) for (let z = 0; z < 3; z++) out.push(p[i - 3 + z] + (p[i + z] - p[i - 3 + z]) * k / n) }
  return { ...l, pts: out }
}
export function smoother(l: Line): Line {
  const f = finer(l, 6), p = f.pts, n = p.length / 3
  let q = p
  for (let k = 0; k < 6; k++) q = q.map((v, i) => i < 3 || i >= (n - 1) * 3 ? v : (q[i - 3] + v * 2 + q[i + 3]) / 4)
  return { ...f, pts: q }
}
/** Moves, turns and stretches: x' = ax + cy + e, y' = bx + dy + f. Reflections move with it. */
export function moved(l: Line, m: Turn): Line {
  const [a, b, c, d, e, f] = m, k = a * d - b * c, back: Turn = [d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k]
  const then = (p: Turn, q: Turn): Turn => [q[0] * p[0] + q[2] * p[1], q[1] * p[0] + q[3] * p[1], q[0] * p[2] + q[2] * p[3], q[1] * p[2] + q[3] * p[3], q[0] * p[4] + q[2] * p[5] + q[4], q[1] * p[4] + q[3] * p[5] + q[5]]
  const pts: number[] = []
  for (let i = 0; i < l.pts.length; i += 3) pts.push(a * l.pts[i] + c * l.pts[i + 1] + e, b * l.pts[i] + d * l.pts[i + 1] + f, l.pts[i + 2])
  return { ...l, pts, size: Math.max(1, Math.min(800, l.size * Math.sqrt(Math.abs(k)))), turns: l.turns.map(t => t[0] === 1 && t[3] === 1 && !t[1] && !t[2] && !t[4] && !t[5] ? t : then(then(back, t), m)) }
}
/** Rubs out whatever part of the lines comes within reach of a path. What's left becomes separate lines. */
export function cut(lines: readonly Line[], path: P[], radius: number): Line[] {
  if (!path.length) return [...lines]
  const out: Line[] = [], x0 = Math.min(...path.map(p => p.x)) - radius, x1 = Math.max(...path.map(p => p.x)) + radius, y0 = Math.min(...path.map(p => p.y)) - radius, y1 = Math.max(...path.map(p => p.y)) + radius
  const rub: Line = { id: 0, size: 0, opacity: 1, rgb: [0, 0, 0], seed: 1, taper: false, tidy: false, pigment: false, brush: lines[0]?.brush, turns: [[1, 0, 0, 1, 0, 0]], pts: path.flatMap(p => [p.x, p.y, 1]) }
  for (const l of lines) {
    if (!meets(lineBox(l), { x0, y0, x1, y1 })) { out.push(l); continue }
    const f = finer(l, 2), left: number[][] = [[]]
    let hit = false
    for (let i = 0; i < f.pts.length; i += 3) {
      const gone = l.turns.some(t => distance(rub, t[0] * f.pts[i] + t[2] * f.pts[i + 1] + t[4], t[1] * f.pts[i] + t[3] * f.pts[i + 1] + t[5]).d < radius)
      if (gone) { hit = true; if (left[left.length - 1].length) left.push([]) } else left[left.length - 1].push(f.pts[i], f.pts[i + 1], f.pts[i + 2])
    }
    if (!hit) out.push(l)
    else for (const pts of left) if (pts.length > 3) out.push({ ...l, id: lineId(), pts, tidy: false, taper: false })
  }
  return out
}
