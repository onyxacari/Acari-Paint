import type { Brush, Grain } from './brushes.ts'
import { PI, atan2, cos, hypot, sin } from './exact.ts'
import { blendPaint, jar, squeeze, stir, stirred } from './pigment.ts'
import { BAYER, cellOf } from './retro.ts'
import { type Box, type Doc, type Layer, type RGB, T, type Tile, blank, joined, keyOf } from './doc.ts'

// ---- Textures, made once from numbers that never change
const G = 256
function rng(seed: number) { let s = seed | 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296 } }
/** Smooth noise that repeats at its edges. */
function noise(cells: number, seed: number) {
  const r = rng(seed), g = Float32Array.from({ length: cells * cells }, r), out = new Float32Array(G * G), step = G / cells
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
    const X = x / step, Y = y / step, i = X | 0, j = Y | 0, u = X - i, v = Y - j, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v), i1 = (i + 1) % cells, j1 = (j + 1) % cells
    out[y * G + x] = (g[j * cells + i] * (1 - s) + g[j * cells + i1] * s) * (1 - t) + (g[j1 * cells + i] * (1 - s) + g[j1 * cells + i1] * s) * t
  }
  return out
}
/** Spreads values evenly from 0 to 1, so every texture has the same strength. */
function level(a: Float32Array) {
  const sorted = Float32Array.from(a).sort(), n = a.length, bins = new Float32Array(1025), lo = sorted[0], hi = sorted[n - 1] - lo || 1
  for (let i = 0, at = 0; i <= 1024; i++) { while (at < n && sorted[at] - lo <= (i / 1024) * hi) at++; bins[i] = at / n }
  return a.map(v => bins[((v - lo) / hi) * 1024 | 0])
}
const sum = (...l: [Float32Array, number][]) => { const o = new Float32Array(G * G); for (const [a, k] of l) for (let i = 0; i < o.length; i++) o[i] += a[i] * k; return o }
type Woven = Exclude<Grain, 'none' | 'picture' | 'dither'> | 'cloud'
const made: Partial<Record<Woven, Float32Array>> = {}
export function grain(name: Woven) {
  return made[name] ??= level(name === 'paper' ? sum([noise(128, 11), 1], [noise(64, 12), 0.6], [noise(256, 13), 0.5])
    : name === 'rough' ? sum([noise(64, 21), 1], [noise(32, 22), 0.5], [noise(128, 23), 0.8], [noise(256, 24), 0.4])
    : name === 'canvas' ? sum([noise(128, 31), 0.5]).map((v, i) => { const x = i % G, y = i / G | 0, a = sin((x * PI) / 4), b = sin((y * PI) / 4); return v + ((x >> 3) + (y >> 3) & 1 ? a * a : b * b) })
    : name === 'speckle' ? sum([noise(128, 41), 1], [noise(256, 42), 1])
    : name === 'hatch' ? sum([noise(64, 51), 0.35]).map((v, i) => { const x = i % G, y = i / G | 0; return v + Math.abs(((x + y) % 16) / 8 - 1) })
    : sum([noise(4, 61), 1], [noise(8, 62), 0.7], [noise(16, 63), 0.45], [noise(64, 64), 0.2]))
}
const bristles = (() => { const r = rng(77), a = Float32Array.from({ length: 256 }, r); return a.map((v, i) => 0.6 * v + 0.25 * a[(i + 1) & 255] + 0.15 * a[(i + 2) & 255]) })()

/** Pictures brought in as brush tips and textures travel as text: one byte of size, then that many squared of strength. */
const pics = new Map<string, { n: number; px: Float32Array }[]>(), weaves = new Map<string, Float32Array>()
export const picBytes = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))
export const picText = (b: Uint8Array) => { let t = ''; for (const v of b) t += String.fromCharCode(v); return btoa(t) }
/** The tip at full size, then half, a quarter and so on, so a small dab of a big picture stays smooth. */
function tipPic(s: string) {
  let l = pics.get(s)
  if (l) return l
  const b = picBytes(s)
  let n = b[0], px = Float32Array.from(b.subarray(1, 1 + n * n), v => v / 255)
  l = [{ n, px }]
  while (n > 3) {
    const m = n >> 1, half = new Float32Array(m * m)
    for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) half[y * m + x] = (px[y * 2 * n + x * 2] + px[y * 2 * n + x * 2 + 1] + px[(y * 2 + 1) * n + x * 2] + px[(y * 2 + 1) * n + x * 2 + 1]) / 4
    l.push({ n: m, px: half }); n = m; px = half
  }
  if (pics.size > 60) pics.clear()
  pics.set(s, l)
  return l
}
function weave(b: Brush) {
  if (b.grain !== 'picture') return grain(b.grain as Woven)
  if (!b.grainPic) return grain('paper')
  let w = weaves.get(b.grainPic)
  if (w) return w
  const d = picBytes(b.grainPic), n = d[0], a = new Float32Array(G * G), at = (x: number, y: number) => d[1 + (y % n) * n + x % n] / 255
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { const X = x * n / G, Y = y * n / G, i = X | 0, j = Y | 0, u = X - i, v = Y - j; a[y * G + x] = (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v }
  if (weaves.size > 30) weaves.clear()
  weaves.set(b.grainPic, w = level(a))
  return w
}
export function shift([r, g, b]: RGB, hue: number, light: number): RGB {
  if (hue) {
    const c = cos(hue * 6.2832), s = sin(hue * 6.2832), k = (1 - c) / 3, q = Math.sqrt(1 / 3) * s;
    [r, g, b] = [r * (c + k) + g * (k - q) + b * (k + q), r * (k + q) + g * (c + k) + b * (k - q), r * (k - q) + g * (k + q) + b * (c + k)]
  }
  const l = light * 255, clip = (v: number) => Math.max(0, Math.min(255, v + l))
  return [clip(r), clip(g), clip(b)]
}

/** A mirror or a turn: x' = ax + cy + e, y' = bx + dy + f. */
export type Turn = [number, number, number, number, number, number]
export type Symmetry = 'off' | 'vertical' | 'horizontal' | 'four' | 'radial'
export function turns(kind: Symmetry, cx: number, cy: number): Turn[] {
  const id: Turn = [1, 0, 0, 1, 0, 0], v: Turn = [-1, 0, 0, 1, 2 * cx, 0], hz: Turn = [1, 0, 0, -1, 0, 2 * cy]
  if (kind === 'vertical') return [id, v]
  if (kind === 'horizontal') return [id, hz]
  if (kind === 'four') return [id, v, hz, [-1, 0, 0, -1, 2 * cx, 2 * cy]]
  if (kind === 'radial') return Array.from({ length: 16 }, (_, i) => {
    const a = (i >> 1) * PI / 4, c = cos(a), s = sin(a), m = i & 1 ? -1 : 1
    return [c * m, s * m, -s, c, cx - c * m * cx + s * cy, cy - s * m * cx - c * cy]
  })
  return [id]
}

/** One buffer for all strokes: how much paint each pixel has from the stroke in hand. */
let wet = new Float32Array(0), dye = new Uint8ClampedArray(0)
/** What lies under one dab. Kept between dabs, because asking for new memory each time is slow. */
let below = new Float32Array(0), rows = new Float32Array(0)
const field = (n: number) => { if (wet.length < n) wet = new Float32Array(n); return wet }

export interface Paint { size: number; opacity: number; rgb: RGB; erase?: boolean; turns?: Turn[]; seed?: number; /** Ends taper, for a mouse or finger. */ taper?: boolean
  /** Paint lands only in here. The rest of the stroke is worked out but not drawn. */ clip?: Box
  /** Its own workspace, for strokes that are drawn at the same time as others. */ pad?: Pad
  /** False mixes colours as light, whatever the brush says. */ pigment?: boolean }
export interface Pad { wet: Float32Array; dye: Uint8ClampedArray }
interface Pt { x: number; y: number; p: number; d: number }

const reach = new Int32Array(2)
export class Stroke {
  readonly doc: Doc
  readonly layer: Layer
  readonly brush: Brush
  readonly o: Paint
  readonly before = new Map<number, Tile | undefined>()
  private a: Float32Array
  private tone: Uint8ClampedArray
  private real: boolean
  private pots = [jar(), jar()]
  private fit = new Float64Array(10)
  private box: Box | null = null
  private fresh: Box | null = null
  private wetness: { box: Box; left: number }[] = []
  private pts: Pt[] = []
  private gap = 0
  private long = 0
  private total = Infinity
  private dir = 0
  private turnedTo = false
  /** A snapped shape is one even width all the way round. */
  private tidy = false
  private laid = 0
  /** Only measuring: a tapered stroke has to know its length before it can be painted. */
  ghost = false
  private rand: () => number
  private seed: number
  private tinted: boolean
  private turns: Turn[]
  private carry: { rgb: RGB | null; patch: Float32Array | null; n: number; x: number; y: number }[]
  private direct: boolean
  /** The width of a dither block, or 0 for ordinary paint. */
  private cell: number

  constructor(doc: Doc, layer: Layer, brush: Brush, o: Paint) {
    this.doc = doc; this.layer = layer; this.brush = brush; this.o = o
    this.a = o.pad?.wet ?? field(doc.w * doc.h)
    this.real = !!brush.pigment && o.pigment !== false && !o.erase
    this.seed = o.seed ?? 1 + Math.floor(Math.random() * 1e9)
    this.rand = rng(this.seed)
    // An eraser never picks paint up.
    this.direct = brush.kind !== 'paint' && !(o.erase && brush.kind === 'mix')
    this.cell = brush.grain === 'dither' && !this.direct ? cellOf(brush.grainSize) : 0
    this.tinted = !this.direct && !o.erase && (brush.jHue > 0 || brush.jLight > 0)
    if (this.tinted && !o.pad && dye.length < doc.w * doc.h * 3) dye = new Uint8ClampedArray(doc.w * doc.h * 3)
    this.tone = o.pad?.dye ?? dye
    this.turns = o.turns ?? [[1, 0, 0, 1, 0, 0]]
    this.carry = this.turns.map(() => ({ rgb: null, patch: null, n: 0, x: 0, y: 0 }))
  }

  /** Adds a point. Strokes run through the middles of the lines between points, which rounds every corner. */
  add(x: number, y: number, p: number) {
    const l = this.pts[this.pts.length - 1]
    if (l && hypot(x - l.x, y - l.y) < 0.3) { l.p = Math.max(l.p, p); return }
    this.pts.push({ x, y, p, d: l ? l.d + hypot(x - l.x, y - l.y) : 0 })
    this.walk(this.pts.length - 1)
  }
  private walk(i: number) {
    const P = this.pts, c = P[i], b = P[i - 1], a = P[i - 2]
    if (!b) return
    const from = a ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, p: (a.p + b.p) / 2 } : b, to = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2, p: (b.p + c.p) / 2 }
    this.curve(from, b, to)
  }
  private curve(a: { x: number; y: number; p: number }, b: { x: number; y: number; p: number }, c: { x: number; y: number; p: number }) {
    const len = hypot(b.x - a.x, b.y - a.y) + hypot(c.x - b.x, c.y - b.y), n = Math.max(1, Math.ceil(len / 3))
    let x = a.x, y = a.y, p = a.p
    for (let i = 1; i <= n; i++) {
      const t = i / n, q = 1 - t, nx = a.x * q * q + 2 * b.x * q * t + c.x * t * t, ny = a.y * q * q + 2 * b.y * q * t + c.y * t * t, np = a.p * q * q + 2 * b.p * q * t + c.p * t * t
      this.line(x, y, p, nx, ny, np)
      x = nx; y = ny; p = np
    }
  }
  private line(x: number, y: number, p: number, X: number, Y: number, P: number) {
    const d = hypot(X - x, Y - y)
    if (!d) return
    const want = atan2(Y - y, X - x)
    if (!this.turnedTo) { this.dir = want; this.turnedTo = true }
    let turn = want - this.dir
    turn -= Math.round(turn / 6.283185307) * 6.283185307
    this.dir += turn * Math.min(1, d / Math.max(2, this.o.size * 0.25))
    let at = this.gap
    while (at <= d) {
      const t = at / d, q = p + (P - p) * t, r = this.dab(x + (X - x) * t, y + (Y - y) * t, q, this.long + at)
      at += Math.max(this.brush.pixel ? 0.5 : 0.4, r * 2 * this.brush.spacing)
    }
    this.gap = at - d
    this.long += d
  }
  /** Places one dab, and its reflections. Returns its radius. */
  private dab(x: number, y: number, p: number, along: number) {
    const b = this.brush, R = this.rand
    let ends = 1
    if (b.taper && this.o.taper && !this.tidy) {
      const reach = Math.min(this.o.size * 5, 140, this.total < Infinity ? this.total * 0.4 : 1e9) * b.taper || 1
      ends = Math.min(1, along / reach, (this.total - along) / reach)
      ends = Math.max(0.04, sin(Math.max(0, ends) * 1.5708))
    }
    const press = 1 - b.pSize + b.pSize * p, base = (this.o.size / 2) * press * (b.pSize || b.taper ? ends : 1), strength = 1 - b.pFlow + b.pFlow * p
    if (!this.ghost) for (let n = 0; n < b.count; n++) {
      const small = b.count > 1 ? 0.16 : 1, r = Math.max(0.2, base * small * (1 - b.jSize * R()))
      let dx = 0, dy = 0
      if (b.scatter) { const a = R() * 6.2832, k = Math.sqrt(R()) * b.scatter * base; dx = cos(a) * k; dy = sin(a) * k }
      const ang = b.angle * PI / 180 + (b.follow ? this.dir + PI / 2 : 0) + (b.jAngle ? (R() - 0.5) * 6.2832 * b.jAngle : 0)
      const rgb = this.tinted ? shift(this.o.rgb, (R() - 0.5) * 2 * b.jHue, (R() - 0.5) * 2 * b.jLight) : this.o.rgb
      this.turns.forEach((m, i) => {
        const X = m[0] * (x + dx) + m[2] * (y + dy) + m[4], Y = m[1] * (x + dx) + m[3] * (y + dy) + m[5]
        const c = cos(ang), s = sin(ang), a = atan2(m[1] * c + m[3] * s, m[0] * c + m[2] * s)
        if (this.direct) this.work(i, X, Y, r, a, strength)
        else this.stamp(X, Y, r, a, strength, rgb)
      })
    }
    this.laid++
    return base
  }

  /**
   * The stretch of one row a dab can reach, a little generously, as [first, last) in `reach`. A flat brush at an angle
   * covers a thin slice of its square, so most of the square needn't be looked at.
   */
  private span(x0: number, x1: number, x: number, dy: number, r: number, c: number, s: number) {
    reach[0] = x0; reach[1] = x1
    const b = this.brush
    if (b.pixel) return
    const long = r + 1, thin = r * b.round + 1
    let lo = x0 - x, hi = x1 - x
    if (c > 1e-3 || c < -1e-3) { const m = -dy * s / c, k = Math.abs(long / c); lo = Math.max(lo, m - k); hi = Math.min(hi, m + k) }
    if (s > 1e-3 || s < -1e-3) { const m = dy * c / s, k = Math.abs(thin / s); lo = Math.max(lo, m - k); hi = Math.min(hi, m + k) }
    reach[0] = Math.max(x0, Math.floor(x + lo) - 2); reach[1] = Math.min(x1, Math.ceil(x + hi) + 2)
  }
  /** Readies `oval` for a dab of this radius. False when the tip isn't a plain oval. */
  private fitOval(r: number) {
    const b = this.brush
    if (b.pixel || (b.tip !== 'round' && b.tip !== 'bristle')) return false
    const f = this.fit, rr = r * b.round
    f[0] = 1 + 1 / r; f[1] = 1 + 1 / rr; f[2] = rr; f[3] = Math.max(1, r * (1 - b.hard)); f[4] = Math.max(1, rr * (1 - b.hard)); f[5] = 1 + 0.5 / r; f[6] = 1 + 0.5 / rr
    f[7] = b.round < 1 ? 1 : 0; f[8] = b.tip === 'round' ? 0 : b.follow ? 1 : 2; f[9] = b.round < 0.99 ? 1 : 0.5
    return true
  }
  /** The same sums as `cover`, for the round and bristle tips nearly every brush uses. Several times quicker. */
  private oval(dx: number, dyc: number, dys: number, r: number, c: number, s: number, p: number): number {
    const f = this.fit, rr = f[2], u = (dx * c + dys) / r, v = (dyc - dx * s) / rr
    if (u > f[0] || u < -f[0] || v > f[1] || v < -f[1]) return 0
    const d = Math.sqrt(u * u + v * v), across = f[7] === 1 && (v < 0 ? -v : v) > (u < 0 ? -u : u), small = across ? rr : r, rim = across ? f[4] : f[3]
    if (d > (across ? f[6] : f[5])) return 0
    let a = ((1 - d) * small + 0.5) / rim
    if (a >= 1) a = 1
    else if (a <= 0) return 0
    else if (rim > 1.5) a = a * a * (3 - 2 * a)
    if (small < 0.5) a *= small * 2
    if (f[8]) {
      const h = (bristlesAt(f[8] === 1 ? (u + 1) * 55 : (v * f[9] + 1) * 55) - 0.22 + p * 0.25) * 3.2
      if (h <= 0) return 0
      if (h < 1) a *= h
    }
    return a
  }
  /** How much of a dab covers one pixel. */
  private cover(dx: number, dy: number, r: number, c: number, s: number, ox: number, oy: number, p: number): number {
    const b = this.brush, u = (dx * c + dy * s) / r, v = (dy * c - dx * s) / (r * b.round), far = 1 + 1 / r, thin = 1 + 1 / (r * b.round)
    if (!b.pixel && (u > far || u < -far || v > thin || v < -thin)) return 0
    if (b.pixel) return Math.abs(dx) <= r && Math.abs(dy) <= r ? 1 : 0
    if (b.tip === 'picture') {
      if (u <= -1 || u >= 1 || v <= -1 || v >= 1 || !b.tipPic) return 0
      const l = tipPic(b.tipPic)
      let i = 0
      while (i < l.length - 1 && l[i].n > r * 3) i++
      const { n, px } = l[i], X = (u + 1) / 2 * n - 0.5, Y = (v + 1) / 2 * n - 0.5, x0 = Math.floor(X), y0 = Math.floor(Y), fx = X - x0, fy = Y - y0
      const at = (x: number, y: number) => x < 0 || y < 0 || x >= n || y >= n ? 0 : px[y * n + x]
      return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy
    }
    let d: number
    switch (b.tip) {
      case 'square': d = Math.max(Math.abs(u), Math.abs(v)); break
      case 'leaf': d = Math.abs(v) / Math.max(0.001, (1 - u * u) * 0.55) ; if (Math.abs(u) >= 1) return 0; break
      case 'blade': d = Math.abs(v - (1 - u) * (1 - u) * 1.2) / Math.max(0.001, (1 - u) * 0.5); if (Math.abs(u) >= 1) return 0; break
      case 'star': d = Math.abs(u * v) * 14 + (u * u + v * v); break
      default: d = Math.sqrt(u * u + v * v)
    }
    const small = b.round < 1 && b.tip !== 'leaf' ? r * (Math.abs(v) > Math.abs(u) ? b.round : 1) : b.tip === 'leaf' ? r * b.round * 0.5 : r
    if (d > 1 + 0.5 / small) return 0
    const rim = Math.max(1, small * (1 - b.hard))
    let a = ((1 - d) * small + 0.5) / rim
    if (a >= 1) a = 1
    else if (a <= 0) return 0
    else if (rim > 1.5) a = a * a * (3 - 2 * a)
    if (small < 0.5) a *= small * 2
    if (b.tip === 'bristle') { const t = (v * (b.round < 0.99 ? 1 : 0.5) + 1) * 55; const h = bristlesAt(b.follow ? (u + 1) * 55 : t); a *= Math.max(0, Math.min(1, (h - 0.22 + p * 0.25) * 3.2)) }
    else if (b.tip === 'grit') { const g = grain('speckle')[((dy + oy | 0) & 255) * 256 + ((dx + ox | 0) & 255)]; a *= g > 0.45 ? 1 : 0.15 }
    else if (b.tip === 'cloud') { const g = grain('cloud')[(((v * 60 + oy) | 0) & 255) * 256 + (((u * 60 + ox) | 0) & 255)]; a *= Math.max(0, Math.min(1, (g - 0.35) * 2.6)) }
    return a
  }
  /** Adds a dab to the paint waiting in this stroke. */
  private stamp(x: number, y: number, r: number, ang: number, p: number, rgb: RGB) {
    const b = this.brush, { w, h } = this.doc
    if (b.pixel) { const odd = Math.max(1, Math.round(r * 2)) & 1; x = odd ? Math.floor(x) + 0.5 : Math.round(x); y = odd ? Math.floor(y) + 0.5 : Math.round(y); r = Math.max(1, Math.round(r * 2)) / 2 - 0.01 }
    const m = (b.tip === 'picture' ? r * 1.415 : r) + 1.5
    let x0 = Math.max(0, Math.floor(x - m)), y0 = Math.max(0, Math.floor(y - m)), x1 = Math.min(w, Math.ceil(x + m)), y1 = Math.min(h, Math.ceil(y + m))
    if (x0 >= x1 || y0 >= y1) return
    const A = this.a, tone = this.tone, z = this.o.clip, c = cos(ang), s = sin(ang), ox = b.tip === 'cloud' || b.tip === 'grit' ? this.rand() * 256 : 0, oy = ox ? this.rand() * 256 : 0
    const tex = b.grain === 'none' || b.grain === 'dither' || !b.depth ? null : weave(b), gs = 1 / b.grainSize, depth = b.depth, gain = 1 / (1 - depth * 0.78), flow = b.build ? b.flow * p : p, tint = this.tinted
    if (z) { x0 = Math.max(x0, z.x0); y0 = Math.max(y0, z.y0); x1 = Math.min(x1, z.x1); y1 = Math.min(y1, z.y1); if (x0 >= x1 || y0 >= y1) return }
    // Most tips are plain ovals. Working those out here, not one call per pixel, is several times quicker.
    const oval = (b.tip === 'round' || b.tip === 'bristle') && !b.pixel, hair = b.tip === 'bristle', cu = c / r, su = s / r, cv = c / (r * b.round), sv = s / (r * b.round), wide = r, slim = r * b.round, wideRim = Math.max(1, wide * (1 - b.hard)), slimRim = Math.max(1, slim * (1 - b.hard)), edge = 1 + 0.5 / Math.min(wide, slim), edge2 = edge * edge
    const wideIn = Math.max(0, 1 - (wideRim - 0.5) / wide), slimIn = Math.max(0, 1 - (slimRim - 0.5) / slim), core = b.round === 1 ? wideIn * wideIn : Math.min(wideIn, slimIn) * Math.min(wideIn, slimIn), solid = wide >= 0.5 && slim >= 0.5
    for (let Y = y0; Y < y1; Y++) for (let X = x0, i = Y * w + x0, dy = Y + 0.5 - y; X < x1; X++, i++) {
      let a = 1
      if (oval) {
        const dx = X + 0.5 - x, u = dx * cu + dy * su, v = dy * cv - dx * sv, d2 = u * u + v * v
        if (d2 > edge2) continue
        if (d2 > core || !solid) {
          const across = b.round < 1 && (v < 0 ? -v : v) > (u < 0 ? -u : u), small = across ? slim : wide, rim = across ? slimRim : wideRim
          a = ((1 - Math.sqrt(d2)) * small + 0.5) / rim
          if (a <= 0) continue
          if (a > 1) a = 1
          else if (rim > 1.5) a = a * a * (3 - 2 * a)
          if (small < 0.5) a *= small * 2
        }
        if (hair) {
          const h = (bristlesAt(b.follow ? (u + 1) * 55 : (v * (b.round < 0.99 ? 1 : 0.5) + 1) * 55) - 0.22 + p * 0.25) * 3.2
          if (h <= 0) continue
          if (h < 1) a *= h
        }
      } else a = this.cover(X + 0.5 - x, dy, r, c, s, ox, oy, p)
      if (a <= 0) continue
      if (tex) { a = (a * (0.35 + 0.65 * p) - tex[((Y * gs | 0) & 255) * 256 + ((X * gs | 0) & 255)] * depth * 0.9 + 0.1) * gain; if (a <= 0) continue; if (a > 1) a = 1 }
      a *= flow
      const was = A[i]
      if (b.build) A[i] = was + (1 - was) * a
      else if (a > was) A[i] = a
      if (tint) { const k = was > 0 ? a : 1, j = i * 3; tone[j] += (rgb[0] - tone[j]) * k; tone[j + 1] += (rgb[1] - tone[j + 1]) * k; tone[j + 2] += (rgb[2] - tone[j + 2]) * k }
    }
    const box = { x0, y0, x1, y1 }
    this.box = joined(this.box, box)
    this.fresh = joined(this.fresh, box)
    if (b.bleed) this.wetness.push({ box, left: Math.round(10 + b.bleed * 22) })
  }

  /** A tile of the layer that this stroke may write to. The old one is kept for undo. */
  private open(k: number): Tile {
    const now = this.layer.tiles.get(k)
    if (this.before.has(k) && now) return now
    if (!this.before.has(k)) this.before.set(k, now)
    const t = now ? new Uint8ClampedArray(now) as Tile : blank()
    this.layer.tiles.set(k, t)
    return t
  }
  /** Brushes that move paint already on the canvas work on it straight away. */
  private work(n: number, x: number, y: number, r: number, ang: number, p: number) {
    const b = this.brush, { w, h, sel } = this.doc, L = this.layer
    const m = (b.tip === 'picture' ? r * 1.415 : r) + 1.5, x0 = Math.max(0, Math.floor(x - m)), y0 = Math.max(0, Math.floor(y - m)), x1 = Math.min(w, Math.ceil(x + m)), y1 = Math.min(h, Math.ceil(y + m)), held = this.carry[n]
    if (x0 >= x1 || y0 >= y1) { held.x = x; held.y = y; return }
    this.fresh = joined(this.fresh, { x0, y0, x1, y1 })
    const W = x1 - x0, H = y1 - y0, c = cos(ang), s = sin(ang), noisy = this.rand
    if (b.kind === 'mix') {
      // What the brush is touching, sampled here and there.
      let sr = 0, sg = 0, sb = 0, sa = 0, sn = 0
      const step = Math.max(1, r / 4 | 0)
      for (let Y = y0; Y < y1; Y += step) for (let X = x0; X < x1; X += step) {
        const t = L.tiles.get(keyOf(X / T | 0, Y / T | 0)); sn++
        if (t) { const i = (Y % T * T + X % T) * 4, a = t[i + 3]; sr += t[i] * a; sg += t[i + 1] * a; sb += t[i + 2] * a; sa += a }
      }
      held.rgb ??= this.o.rgb
      if (sa > 0) held.rgb = blendPaint(held.rgb, [sr / sa, sg / sa, sb / sa], Math.min(1, sa / (sn * 255)) * b.mix * 0.35)
      held.rgb = blendPaint(held.rgb, this.o.rgb, (1 - b.mix) * 0.12)
      const [cr, cg, cb] = held.rgb, streak = b.jLight * 255 * 6, tex = b.grain === 'none' || b.grain === 'dither' ? null : weave(b), flow = b.flow * p * this.o.opacity, [under, load] = this.pots, real = this.real
      if (real) squeeze(load, cr, cg, cb)
      const oval = this.fitOval(r), alpha = L.alpha
      for (let ty = y0 / T | 0; ty * T < y1; ty++) for (let tx = x0 / T | 0; tx * T < x1; tx++) {
        const t = this.open(keyOf(tx, ty)), X0 = tx * T, Y0 = ty * T
        for (let Y = Math.max(y0, Y0), Ye = Math.min(y1, Y0 + T); Y < Ye; Y++) {
          const dy = Y + 0.5 - y, dys = dy * s, dyc = dy * c
          this.span(Math.max(x0, X0), Math.min(x1, X0 + T), x, dy, r, c, s)
          for (let X = reach[0], Xe = reach[1]; X < Xe; X++) {
            const dx = X + 0.5 - x
            let a = oval ? this.oval(dx, dyc, dys, r, c, s, p) : this.cover(dx, dy, r, c, s, 0, 0, p)
            if (a <= 0) continue
            if (tex) a = Math.max(0, Math.min(1, (a - tex[(Y & 255) * 256 + (X & 255)] * b.depth * 0.9) / (1 - b.depth * 0.78)))
            a *= flow
            if (sel) a *= sel[Y * w + X] / 255
            const i = ((Y - Y0) * T + X - X0) * 4, oa = t[i + 3] / 255
            if (alpha) { if (!oa) continue } else if (a < 0.004) continue
            const hair = (bristlesAt(((dx * c + dys) / r + 1) * 55) - 0.5) * streak, na = alpha ? oa : a + oa * (1 - a), k = alpha ? a : a / na, d = noisy() - 0.5
            const ur = t[i], ug = t[i + 1], ub = t[i + 2], gap = (cr > ur ? cr - ur : ur - cr) + (cg > ug ? cg - ug : ug - cg) + (cb > ub ? cb - ub : ub - cb)
            if (real && oa && k < 0.98 && gap > 12) {
              stir(squeeze(under, ur, ug, ub), load, k)
              const lift = hair * k + d
              t[i] = stirred[0] + lift; t[i + 1] = stirred[1] + lift; t[i + 2] = stirred[2] + lift
            } else { t[i] = ur + (cr + hair - ur) * k + d; t[i + 1] = ug + (cg + hair - ug) * k + d; t[i + 2] = ub + (cb + hair - ub) * k + d }
            if (!alpha) t[i + 3] = na * 255 + (na < 0.99 ? d : 0)
          }
        }
      }
      return
    }
    // The rest need a copy of what's under the brush, with colour weighted by how solid it is.
    if (below.length < W * H * 4) below = new Float32Array(W * H * 4)
    const src = below.fill(0, 0, W * H * 4)
    for (let ty = y0 / T | 0; ty * T < y1; ty++) for (let tx = x0 / T | 0; tx * T < x1; tx++) {
      const t = L.tiles.get(keyOf(tx, ty)), X0 = tx * T, Y0 = ty * T, xa = Math.max(x0, X0), xb = Math.min(x1, X0 + T)
      if (t) for (let Y = Math.max(y0, Y0); Y < Math.min(y1, Y0 + T); Y++) for (let X = xa, i = ((Y - Y0) * T + xa - X0) * 4, j = ((Y - y0) * W + xa - x0) * 4; X < xb; X++, i += 4, j += 4) { const a = t[i + 3] / 255; src[j] = t[i] * a; src[j + 1] = t[i + 1] * a; src[j + 2] = t[i + 2] * a; src[j + 3] = a }
    }
    let lastK = -1, lastT: Tile | undefined, ready = false
    const put = (X: number, Y: number, r: number, g: number, bl: number, a: number) => {
      const k = (Y >> 7) * 256 + (X >> 7), i = ((Y & 127) * T + (X & 127)) * 4
      if (k !== lastK) { lastK = k; lastT = L.tiles.get(k); ready = false }
      if (a < 0.002 && !(lastT && lastT[i + 3])) return
      if (!ready) { lastT = this.open(k); ready = true }
      const t = lastT!, d = noisy() - 0.5
      if (L.alpha) { if (!t[i + 3]) return } else t[i + 3] = a * 255 + (a > 0.01 && a < 0.99 ? d : 0)
      if (a > 0.002) { t[i] = r / a + d; t[i + 1] = g / a + d; t[i + 2] = bl / a + d }
    }
    if (b.kind === 'smudge') {
      const N = Math.ceil(this.o.size) + 6, half = N >> 1, cx = Math.floor(x), cy = Math.floor(y), first = !held.patch
      if (!held.patch) { held.patch = new Float32Array(N * N * 4); held.n = N }
      const patch = held.patch, [under, load] = this.pots, real = this.real, oval = this.fitOval(r), force = this.o.opacity
      for (let Y = y0, j = 0; Y < y1; Y++) {
        const dy = Y + 0.5 - y, dyc = dy * c, dys = dy * s
        this.span(x0, x1, x, dy, r, c, s)
        const from = reach[0], to = reach[1]
        for (let X = x0; X < x1; X++, j += 4) {
          const u = X - cx + half, v = Y - cy + half
          if (u < 0 || v < 0 || u >= N || v >= N) continue
          const q = (v * N + u) * 4
          if (first) { for (let z = 0; z < 4; z++) patch[q + z] = src[j + z]; continue }
          // Outside the dab the brush just takes on what's there.
          if (X < from || X >= to) { patch[q] = src[j]; patch[q + 1] = src[j + 1]; patch[q + 2] = src[j + 2]; patch[q + 3] = src[j + 3]; continue }
          let a = (oval ? this.oval(X + 0.5 - x, dyc, dys, r, c, s, p) : this.cover(X + 0.5 - x, dy, r, c, s, 0, 0, p)) * b.flow * p * force
          if (sel) a *= sel[Y * w + X] / 255
          const s0 = src[j], s1 = src[j + 1], s2 = src[j + 2], p0 = patch[q], p1 = patch[q + 1], p2 = patch[q + 2]
          const sa = src[j + 3], pa = patch[q + 3], na = sa + (pa - sa) * a
          let nr = s0 + (p0 - s0) * a, ng = s1 + (p1 - s1) * a, nb = s2 + (p2 - s2) * a
          if (real && a > 0.02 && a < 0.98 && sa > 0.02 && pa > 0.02) {
            const r0 = s0 / sa, g0 = s1 / sa, b0 = s2 / sa, r1 = p0 / pa, g1 = p1 / pa, b1 = p2 / pa, dr = r1 - r0, dg = g1 - g0, db = b1 - b0
            if (dr * dr + dg * dg + db * db > 120) { stir(squeeze(under, r0, g0, b0), squeeze(load, r1, g1, b1), pa * a / na); nr = stirred[0] * na; ng = stirred[1] * na; nb = stirred[2] * na }
          }
          if (a > 0.003) put(X, Y, nr, ng, nb, na)
          patch[q] = nr; patch[q + 1] = ng; patch[q + 2] = nb; patch[q + 3] = na
        }
      }
      return
    }
    const mx = x - held.x, my = y - held.y, started = held.n
    held.x = x; held.y = y; held.n = 1
    if (!started) return
    for (let Y = y0; Y < y1; Y++) for (let X = x0; X < x1; X++) {
      const dx = X + 0.5 - x, dy = Y + 0.5 - y, d2 = (dx * dx + dy * dy) / (r * r)
      if (d2 >= 1) continue
      let f = (1 - d2) * (1 - d2) * b.flow * p * this.o.opacity
      if (sel) f *= sel[Y * w + X] / 255
      if (f < 0.002) continue
      let fx = X, fy = Y
      if (b.kind === 'push') { fx -= mx * f; fy -= my * f }
      else if (b.kind === 'twirl') { const a = f * 0.22, C = cos(a), S = sin(a); fx = x + dx * C - dy * S - 0.5; fy = y + dx * S + dy * C - 0.5 }
      else { const k = 1 + f * (b.kind === 'pinch' ? 0.12 : -0.12); fx = x + dx * k - 0.5; fy = y + dy * k - 0.5 }
      const gx = Math.max(0, Math.min(W - 1.001, fx - x0)), gy = Math.max(0, Math.min(H - 1.001, fy - y0)), ix = gx | 0, iy = gy | 0, u = gx - ix, v = gy - iy
      const i = (iy * W + ix) * 4, i2 = ix + 1 < W ? i + 4 : i, i3 = iy + 1 < H ? i + W * 4 : i, i4 = i3 + i2 - i, a = (1 - u) * (1 - v), bb = u * (1 - v), cc = (1 - u) * v, dd = u * v
      const g = (z: number) => src[i + z] * a + src[i2 + z] * bb + src[i3 + z] * cc + src[i4 + z] * dd
      put(X, Y, g(0), g(1), g(2), g(3))
    }
  }

  /** Lets wet paint creep outwards for one moment, following the paper. True while there's more to come. */
  seep() {
    if (!this.wetness.length) return false
    const { w, h } = this.doc, A = this.a, tex = grain('rough'), k = this.brush.bleed * 0.24
    let z: Box | null = null
    for (const d of this.wetness) { d.left--; z = joined(z, d.box) }
    const more = Math.ceil(this.brush.bleed * 12)
    this.wetness = this.wetness.filter(d => d.left > 0)
    const b = { x0: Math.max(1, z!.x0 - more), y0: Math.max(1, z!.y0 - more), x1: Math.min(w - 1, z!.x1 + more), y1: Math.min(h - 1, z!.y1 + more) }
    if (b.x0 >= b.x1 || b.y0 >= b.y1) return this.wetness.length > 0
    const wide = b.x1 - b.x0
    if (rows.length < wide * 2) rows = new Float32Array(wide * 2)
    let up = rows.subarray(0, wide), row = rows.subarray(wide, wide * 2)
    up.set(A.subarray((b.y0 - 1) * w + b.x0, (b.y0 - 1) * w + b.x1))
    for (let y = b.y0; y < b.y1; y++) {
      row.set(A.subarray(y * w + b.x0, y * w + b.x1))
      let left = A[y * w + b.x0 - 1]
      for (let x = b.x0, i = y * w + x, j = 0; x < b.x1; x++, i++, j++) {
        const now = row[j], around = up[j] + A[i + w] + left + A[i + 1]
        left = now
        if (around + now < 0.004) continue
        const g = tex[(y & 255) * 256 + (x & 255)]
        // Dry paper soaks paint up only where its fibres allow.
        const d = around * 0.25 - now
        A[i] = now + d * k * (d > 0 ? (now < 0.02 ? (g > 0.55 ? 1.6 : 0.05) : 1) : 0.75)
      }
      const t = up; up = row; row = t
    }
    this.box = joined(this.box, b)
    this.fresh = joined(this.fresh, b)
    return this.wetness.length > 0
  }

  /** Puts the stroke so far onto its layer. */
  flush() {
    let f = this.fresh
    if (!f) return
    this.fresh = null
    const c = this.cell
    if (c) f = { x0: Math.floor(f.x0 / c) * c, y0: Math.floor(f.y0 / c) * c, x1: Math.min(this.doc.w, Math.ceil(f.x1 / c) * c), y1: Math.min(this.doc.h, Math.ceil(f.y1 / c) * c) }
    if (!this.direct) this.compose(f)
    this.doc.touch(f.x0, f.y0, f.x1, f.y1)
  }
  private compose(f: Box) {
    const { w, sel } = this.doc, A = this.a, L = this.layer, b = this.brush, erase = !!this.o.erase, op = this.o.opacity, [R, Gr, B] = this.o.rgb, edge = b.edge, glaze = erase ? 0 : b.glaze, tint = this.tinted, tone = this.tone, cell = this.cell, half = cell >> 1, H = this.doc.h, [under, load] = this.pots, real = this.real && !glaze
    if (real) squeeze(load, R, Gr, B)
    for (let ty = f.y0 / T | 0; ty * T < f.y1; ty++) for (let tx = f.x0 / T | 0; tx * T < f.x1; tx++) {
      const k = keyOf(tx, ty), X0 = tx * T, Y0 = ty * T, xa = Math.max(f.x0, X0), xb = Math.min(f.x1, X0 + T), ya = Math.max(f.y0, Y0), yb = Math.min(f.y1, Y0 + T)
      if (!this.before.has(k)) {
        let any = false
        for (let y = ya; y < yb && !any; y++) for (let i = y * w + xa, e = y * w + xb; i < e; i++) if (A[i] > 0) { any = true; break }
        if (!any) continue
      }
      const t = this.open(k), old = this.before.get(k)
      for (let y = ya; y < yb; y++) for (let x = xa, i = y * w + xa, j = ((y - Y0) * T + xa - X0) * 4; x < xb; x++, i++, j += 4) {
        let a = A[i]
        const oa = old ? old[j + 3] / 255 : 0
        if (cell) {
          // A block is all paint or none. Stronger paint fills more of the pattern.
          const X = x / cell | 0, Y = y / cell | 0, m = Math.min(H - 1, Y * cell + half) * w + Math.min(w - 1, X * cell + half)
          a = A[m] * op > BAYER[(Y & 7) * 8 + (X & 7)] && (!sel || sel[i] > 127) ? 1 : 0
        } else if (a > 0) {
          // Pigment gathers at the rim of a puddle and thins out in the middle.
          if (edge) a *= 1 - edge + edge * (0.42 + 2.3 * a * (1 - a))
          a *= op
          if (sel) a *= sel[i] / 255
        }
        if (a <= 0.001 || (L.alpha && !oa)) { if (old) { t[j] = old[j]; t[j + 1] = old[j + 1]; t[j + 2] = old[j + 2]; t[j + 3] = old[j + 3] } else t[j + 3] = 0; continue }
        if (erase) { t[j] = old ? old[j] : 0; t[j + 1] = old ? old[j + 1] : 0; t[j + 2] = old ? old[j + 2] : 0; t[j + 3] = L.alpha ? oa * 255 : oa * (1 - a) * 255; continue }
        let r = R, g = Gr, bl = B
        if (tint) { r = tone[i * 3]; g = tone[i * 3 + 1]; bl = tone[i * 3 + 2] }
        if (!oa) { t[j] = r; t[j + 1] = g; t[j + 2] = bl; t[j + 3] = a * 255; continue }
        const q = old!
        if (glaze) { const z = glaze * oa / 255; r += r * (q[j] - 255) * z; g += g * (q[j + 1] - 255) * z; bl += bl * (q[j + 2] - 255) * z }
        const na = L.alpha ? oa : a + oa * (1 - a), m = L.alpha ? a : a / na
        if (real && m < 0.98) {
          const dr = r - q[j], dg = g - q[j + 1], db = bl - q[j + 2]
          if (dr * dr + dg * dg + db * db > 60) {
            if (tint) squeeze(load, r, g, bl)
            stir(squeeze(under, q[j], q[j + 1], q[j + 2]), load, m)
            t[j] = stirred[0]; t[j + 1] = stirred[1]; t[j + 2] = stirred[2]; t[j + 3] = na * 255
            continue
          }
        }
        t[j] = q[j] + (r - q[j]) * m; t[j + 1] = q[j + 1] + (g - q[j + 1]) * m; t[j + 2] = q[j + 2] + (bl - q[j + 2]) * m; t[j + 3] = na * 255
      }
    }
  }
  /** Takes the paint back off, ready to be laid again along the same or another path. */
  private lift() {
    for (const [k, t] of this.before) { if (t) this.layer.tiles.set(k, t); else this.layer.tiles.delete(k); this.doc.touchTile(k) }
    this.before.clear()
    this.dry()
    this.gap = this.long = this.laid = 0
    this.turnedTo = false
    this.total = Infinity
    this.rand = rng(this.seed)
    this.carry = this.turns.map(() => ({ rgb: null, patch: null, n: 0, x: 0, y: 0 }))
  }
  private dry() {
    const b = this.box
    if (b) for (let y = b.y0; y < b.y1; y++) this.a.fill(0, y * this.doc.w + b.x0, y * this.doc.w + b.x1)
    this.box = this.fresh = null
    this.wetness = []
  }
  /** Draws the stroke again along these points, for a shape snapped straight. */
  redraw(pts: { x: number; y: number; p: number }[], tidy = false) {
    this.lift()
    this.tidy = tidy
    this.pts = []
    if (tidy) {
      // Corners stay sharp, so each side is walked as its own straight line.
      pts.forEach((p, i) => { if (i) { const o = pts[i - 1]; this.line(o.x, o.y, o.p, p.x, p.y, p.p) } })
      this.pts = pts.map(p => ({ ...p, d: 0 }))
    } else for (const p of pts) this.add(p.x, p.y, p.p)
  }
  get path() { return this.pts }
  /** Reaches the last point, and thins the end if the brush does that. */
  finish(tidy = false) {
    const P = this.pts, l = P[P.length - 1]
    if (!l) return
    if (!tidy) {
      if (P.length > 1) { const o = P[P.length - 2]; this.line((o.x + l.x) / 2, (o.y + l.y) / 2, (o.p + l.p) / 2, l.x, l.y, l.p) }
      if (this.brush.taper && this.o.taper && !this.direct && this.long > 4 && this.laid * this.o.size * this.o.size * this.turns.length < 9e7) {
        const total = this.long, pts = P.slice()
        this.ghost = false
        this.lift()
        this.total = total
        for (let i = 1; i < pts.length; i++) this.walk(i)
        const o = pts[pts.length - 2]
        this.line((o.x + l.x) / 2, (o.y + l.y) / 2, (o.p + l.p) / 2, l.x, l.y, l.p)
      }
    }
    if (this.ghost) {
      // Too short or too big to taper after all.
      this.ghost = false
      this.lift()
      for (let i = 1; i < P.length; i++) this.walk(i)
      if (P.length > 1) { const o = P[P.length - 2]; this.line((o.x + l.x) / 2, (o.y + l.y) / 2, (o.p + l.p) / 2, l.x, l.y, l.p) }
    }
    if (!this.laid) { const was = this.total; this.total = Infinity; const o = this.o.taper; this.o.taper = false; this.dab(l.x, l.y, l.p, 0); this.o.taper = o; this.total = was }
    this.flush()
  }
  /** Ends the stroke without a place in the undo list. Returns the tiles it replaced. */
  release() { this.flush(); this.dry(); return this.before }
  /** Makes it permanent. */
  commit(name = this.o.erase ? 'Erase' : this.brush.name) {
    this.flush()
    this.dry()
    for (const k of this.before.keys()) { const t = this.layer.tiles.get(k); if (t && !this.before.get(k) && empty(t)) this.layer.tiles.delete(k) }
    this.doc.swapped(name, this.layer, this.before)
  }
  cancel() { this.lift() }
  /** Lets go of the workspace and leaves the picture as it stands. */
  abandon() { this.dry() }
  /** Lays a ready-made shape: anything from 0 to 1 for each pixel. */
  pour(mask: (i: number, x: number, y: number) => number, b: Box = { x0: 0, y0: 0, x1: this.doc.w, y1: this.doc.h }) {
    for (let y = b.y0; y < b.y1; y++) for (let x = b.x0, i = y * this.doc.w + x; x < b.x1; x++, i++) this.a[i] = mask(i, x, y)
    this.box = joined(this.box, b)
    this.fresh = joined(this.fresh, b)
  }
}
const bristlesAt = (t: number) => { const i = t >= 0 ? t | 0 : Math.floor(t), f = t - i; return bristles[i & 255] * (1 - f) + bristles[(i + 1) & 255] * f }
const empty = (t: Tile) => { for (let i = 3; i < t.length; i += 4) if (t[i]) return false; return true }
