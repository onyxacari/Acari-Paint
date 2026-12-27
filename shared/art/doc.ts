import type { Line } from './lines.ts'
import type { Light } from './light.ts'

/** A picture made of layers. Each layer is a sparse set of square tiles, so blank areas cost nothing and undo can keep the old ones. */
export const T = 128
export type Tile = Uint8ClampedArray<ArrayBuffer>
export type RGB = [number, number, number]
export interface Box { x0: number; y0: number; x1: number; y1: number }

export const BLENDS = ['normal', 'multiply', 'darken', 'burn', 'linear burn', 'screen', 'lighten', 'dodge', 'add', 'overlay', 'soft light', 'hard light', 'vivid light', 'difference', 'exclusion', 'subtract', 'divide', 'hue', 'saturation', 'color', 'luminosity'] as const
export type Blend = typeof BLENDS[number]

export interface Layer {
  id: number
  name: string
  on: boolean
  opacity: number
  blend: Blend
  /** Shows only where the layer below it has paint. */
  clip: boolean
  /** Paint can change colour here but not spread. */
  alpha: boolean
  lock: boolean
  tiles: Map<number, Tile>
  /** On a line layer, the strokes themselves. The tiles are only a drawing of them. */
  lines?: readonly Line[]
  /** On a light layer, where the lamp is and how it shines. The tiles are worked out from the layers below. */
  light?: Light
}
export interface Step { name: string; bytes: number; undo(): void; redo(): void }
/** How a layer should look right now, for onion skins and playback. */
export interface Look { opacity: number; tint?: RGB }

export const keyOf = (tx: number, ty: number) => ty * 256 + tx
export const blank = () => new Uint8ClampedArray(T * T * 4) as Tile
export const joined = (a: Box | null, b: Box): Box => a ? { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) } : { ...b }

const lum = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b
/** Blend formulas for one channel, b below and s on top, 0 to 1. */
const CHANNEL: Partial<Record<Blend, (b: number, s: number) => number>> = {
  multiply: (b, s) => b * s,
  darken: (b, s) => b < s ? b : s,
  burn: (b, s) => b >= 1 ? 1 : s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s),
  'linear burn': (b, s) => Math.max(0, b + s - 1),
  screen: (b, s) => b + s - b * s,
  lighten: (b, s) => b > s ? b : s,
  dodge: (b, s) => b <= 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s)),
  add: (b, s) => Math.min(1, b + s),
  overlay: (b, s) => b < 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s),
  'soft light': (b, s) => s <= 0.5 ? b - (1 - 2 * s) * b * (1 - b) : b + (2 * s - 1) * ((b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b)) - b),
  'hard light': (b, s) => s < 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s),
  'vivid light': (b, s) => s < 0.5 ? (s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / (2 * s))) : (s >= 1 ? 1 : Math.min(1, b / (2 * (1 - s)))),
  difference: (b, s) => Math.abs(b - s),
  exclusion: (b, s) => b + s - 2 * b * s,
  subtract: (b, s) => Math.max(0, b - s),
  divide: (b, s) => s <= 0 ? 1 : Math.min(1, b / s),
}
const out3 = new Float64Array(3)
function withLum(r: number, g: number, b: number, l: number) {
  const d = l - lum(r, g, b)
  r += d; g += d; b += d
  const L = lum(r, g, b), n = Math.min(r, g, b), x = Math.max(r, g, b)
  if (n < 0) { const k = L / (L - n); r = L + (r - L) * k; g = L + (g - L) * k; b = L + (b - L) * k }
  if (x > 1) { const k = (1 - L) / (x - L); r = L + (r - L) * k; g = L + (g - L) * k; b = L + (b - L) * k }
  out3[0] = r; out3[1] = g; out3[2] = b
}
function withSat(r: number, g: number, b: number, s: number) {
  const n = Math.min(r, g, b), d = Math.max(r, g, b) - n
  if (d <= 0) out3[0] = out3[1] = out3[2] = 0
  else { out3[0] = ((r - n) * s) / d; out3[1] = ((g - n) * s) / d; out3[2] = ((b - n) * s) / d }
}
function whole(mode: Blend, br: number, bg: number, bb: number, r: number, g: number, b: number) {
  const sat = (x: number, y: number, z: number) => Math.max(x, y, z) - Math.min(x, y, z), l = lum(br, bg, bb)
  if (mode === 'hue') { withSat(r, g, b, sat(br, bg, bb)); withLum(out3[0], out3[1], out3[2], l) }
  else if (mode === 'saturation') { withSat(br, bg, bb, sat(r, g, b)); withLum(out3[0], out3[1], out3[2], l) }
  else if (mode === 'color') withLum(r, g, b, l)
  else withLum(br, bg, bb, lum(r, g, b))
}

let ids = 1
const MIXING = new Float32Array(T * T * 4)
export const newLayer = (name: string, over: Partial<Layer> = {}): Layer => ({ id: 0, name, on: true, opacity: 1, blend: 'normal', clip: false, alpha: false, lock: false, tiles: new Map(), ...over, ...(over.id ? {} : { id: ids++ }) })
export const claimId = (id: number) => { ids = Math.max(ids, id + 1) }

export class Doc {
  w: number
  h: number
  cols: number
  rows: number
  /** Bottom first. */
  layers: Layer[] = []
  at = 0
  paper: RGB = [255, 255, 255]
  paperOn = true
  /** 0 to 255 for each pixel, or null when everything can be painted. */
  sel: Uint8Array | null = null
  /** Parts of the picture that need drawing again, by tile. */
  dirty = new Map<number, Box>()
  /** Layers whose paint changed since the last save. */
  unsaved = new Set<number>()
  look: ((l: Layer, i: number) => Look | null) | null = null
  onchange: () => void = () => {}
  private past: Step[] = []
  private future: Step[] = []

  constructor(w: number, h: number) {
    this.w = w; this.h = h
    this.cols = Math.ceil(w / T); this.rows = Math.ceil(h / T)
    this.layers = [newLayer('Layer 1')]
  }
  get layer() { return this.layers[this.at] }

  touch(x0 = 0, y0 = 0, x1 = this.w, y1 = this.h) {
    x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(this.w, Math.ceil(x1)); y1 = Math.min(this.h, Math.ceil(y1))
    if (x0 >= x1 || y0 >= y1) return
    for (let ty = y0 / T | 0; ty * T < y1; ty++) for (let tx = x0 / T | 0; tx * T < x1; tx++) {
      const X = tx * T, Y = ty * T, k = keyOf(tx, ty)
      this.dirty.set(k, joined(this.dirty.get(k) ?? null, { x0: Math.max(0, x0 - X), y0: Math.max(0, y0 - Y), x1: Math.min(T, x1 - X), y1: Math.min(T, y1 - Y) }))
    }
  }
  touchTile(k: number) { const x = (k & 255) * T, y = (k >> 8) * T; this.touch(x, y, x + T, y + T) }
  touchLayer(l: Layer) { for (const k of l.tiles.keys()) this.touchTile(k) }

  /** Works out one tile of the finished picture. `out` is a whole tile; only `b` is written. */
  mix(k: number, out: Uint8ClampedArray, b: Box = { x0: 0, y0: 0, x1: T, y1: T }, paper = this.paperOn, only?: Layer[]) {
    const acc = MIXING, { x0, y0, x1, y1 } = b
    const [pr, pg, pb] = this.paper
    for (let y = y0; y < y1; y++) for (let i = (y * T + x0) * 4, e = (y * T + x1) * 4; i < e; i += 4) {
      if (paper) { acc[i] = pr; acc[i + 1] = pg; acc[i + 2] = pb; acc[i + 3] = 1 } else acc[i] = acc[i + 1] = acc[i + 2] = acc[i + 3] = 0
    }
    let base: Tile | undefined, baseOpacity = 0
    const list = only ?? this.layers
    for (let n = 0; n < list.length; n++) {
      const l = list[n], look = this.look && !only ? this.look(l, n) : null
      const opacity = this.look && !only ? look?.opacity ?? 0 : l.on ? l.opacity : 0
      if (!l.clip) { base = l.tiles.get(k); baseOpacity = opacity }
      const t = l.tiles.get(k), clip = l.clip && n > 0
      if (!t || opacity <= 0 || (clip && (!base || baseOpacity <= 0))) continue
      const op = opacity / 255 * (clip ? baseOpacity / 255 : 1), tint = look?.tint
      const f = CHANNEL[l.blend], plain = l.blend === 'normal'
      for (let y = y0; y < y1; y++) for (let i = (y * T + x0) * 4, e = (y * T + x1) * 4; i < e; i += 4) {
        const ta = t[i + 3]
        if (!ta) continue
        const a = clip ? ta * op * base![i + 3] : ta * op
        if (a <= 0) continue
        const q = 1 - a, ab = acc[i + 3]
        let r = t[i], g = t[i + 1], bl = t[i + 2]
        if (tint) { const v = 0.35; r = r * v + tint[0] * (1 - v); g = g * v + tint[1] * (1 - v); bl = bl * v + tint[2] * (1 - v) }
        if (!plain && ab > 0) {
          const s = 1 / (255 * ab), br = acc[i] * s, bg = acc[i + 1] * s, bb = acc[i + 2] * s, sr = r / 255, sg = g / 255, sb = bl / 255
          if (f) { r += (f(br, sr) * 255 - r) * ab; g += (f(bg, sg) * 255 - g) * ab; bl += (f(bb, sb) * 255 - bl) * ab }
          else { whole(l.blend, br, bg, bb, sr, sg, sb); r += (out3[0] * 255 - r) * ab; g += (out3[1] * 255 - g) * ab; bl += (out3[2] * 255 - bl) * ab }
        }
        acc[i] = acc[i] * q + r * a; acc[i + 1] = acc[i + 1] * q + g * a; acc[i + 2] = acc[i + 2] * q + bl * a
        acc[i + 3] = a + ab * q
      }
    }
    for (let y = y0; y < y1; y++) for (let i = (y * T + x0) * 4, e = (y * T + x1) * 4; i < e; i += 4) {
      const a = acc[i + 3]
      if (a >= 0.999) { out[i] = acc[i]; out[i + 1] = acc[i + 1]; out[i + 2] = acc[i + 2]; out[i + 3] = 255 }
      else if (a <= 0) out[i] = out[i + 1] = out[i + 2] = out[i + 3] = 0
      else { out[i] = acc[i] / a; out[i + 1] = acc[i + 1] / a; out[i + 2] = acc[i + 2] / a; out[i + 3] = a * 255 }
    }
  }
  /** The whole picture, or just some layers, as plain pixels. */
  flat(paper = this.paperOn, only?: Layer[]) {
    const all = new Uint8ClampedArray(this.w * this.h * 4), t = blank()
    for (let ty = 0; ty < this.rows; ty++) for (let tx = 0; tx < this.cols; tx++) {
      this.mix(keyOf(tx, ty), t, undefined, paper, only)
      const n = Math.min(T, this.w - tx * T) * 4
      for (let y = 0, Y = ty * T; y < T && Y < this.h; y++, Y++) all.set(t.subarray(y * T * 4, y * T * 4 + n), (Y * this.w + tx * T) * 4)
    }
    return all
  }
  /** One layer's own pixels, inside a box. */
  read(l: Layer, b: Box = { x0: 0, y0: 0, x1: this.w, y1: this.h }) {
    const w = b.x1 - b.x0, out = new Uint8ClampedArray(w * (b.y1 - b.y0) * 4)
    for (let y = Math.max(0, b.y0); y < Math.min(this.h, b.y1); y++) for (let x = Math.max(0, b.x0); x < Math.min(this.w, b.x1);) {
      const t = l.tiles.get(keyOf(x / T | 0, y / T | 0)), n = Math.min(T - x % T, b.x1 - x)
      if (t) { const s = (y % T * T + x % T) * 4; out.set(t.subarray(s, s + n * 4), ((y - b.y0) * w + x - b.x0) * 4) }
      x += n
    }
    return out
  }
  /** Turns plain pixels into tiles, leaving out the empty ones. */
  tilesFrom(px: Uint8ClampedArray, w: number, h: number, dx = 0, dy = 0) {
    const tiles = new Map<number, Tile>()
    for (let y = Math.max(0, -dy); y < h && y + dy < this.h; y++) for (let x = Math.max(0, -dx); x < w && x + dx < this.w; x++) {
      const i = (y * w + x) * 4
      if (!px[i + 3]) continue
      const X = x + dx, Y = y + dy, k = keyOf(X / T | 0, Y / T | 0)
      let t = tiles.get(k)
      if (!t) tiles.set(k, t = blank())
      const o = (Y % T * T + X % T) * 4
      t[o] = px[i]; t[o + 1] = px[i + 1]; t[o + 2] = px[i + 2]; t[o + 3] = px[i + 3]
    }
    return tiles
  }
  /** The smallest box holding all of a layer's paint. */
  bounds(l: Layer): Box | null {
    let b: Box | null = null
    for (const [k, t] of l.tiles) {
      const X = (k & 255) * T, Y = (k >> 8) * T
      let x0 = T, y0 = T, x1 = -1, y1 = -1
      for (let y = 0, i = 3; y < T; y++) for (let x = 0; x < T; x++, i += 4) if (t[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y }
      if (x1 >= 0) b = joined(b, { x0: X + x0, y0: Y + y0, x1: X + x1 + 1, y1: Y + y1 + 1 })
    }
    return b && { x0: b.x0, y0: b.y0, x1: Math.min(this.w, b.x1), y1: Math.min(this.h, b.y1) }
  }

  // ---- Undo. Tiles are never changed once a step is finished, so a step only has to remember which ones it swapped.
  push(s: Step) {
    this.past.push(s)
    this.future = []
    let bytes = 0, n = this.past.length
    while (n > 0 && this.past.length - n < 150 && (bytes += this.past[n - 1].bytes) < 220e6) n--
    if (n > 0) this.past.splice(0, Math.min(n, this.past.length - 1))
    this.onchange()
  }
  /** Records that `before` was replaced by what the layer holds now. */
  swapped(name: string, l: Layer, before: Map<number, Tile | undefined>) {
    const after = new Map<number, Tile | undefined>()
    for (const [k, t] of before) { const now = l.tiles.get(k); if (now === t) before.delete(k); else after.set(k, now) }
    if (!after.size) return
    const put = (m: Map<number, Tile | undefined>) => () => { for (const [k, t] of m) { if (t) l.tiles.set(k, t); else l.tiles.delete(k); this.touchTile(k) } this.unsaved.add(l.id) }
    this.unsaved.add(l.id)
    this.push({ name, bytes: before.size * T * T * 4, undo: put(before), redo: put(after) })
  }
  /** Swaps a line layer's lines and their drawing as one step. */
  setLines(name: string, l: Layer, lines: readonly Line[], tiles: Map<number, Tile>) {
    const was = { lines: l.lines, tiles: l.tiles }, put = (v: typeof was) => () => { for (const k of new Set([...l.tiles.keys(), ...v.tiles.keys()])) if (l.tiles.get(k) !== v.tiles.get(k)) this.touchTile(k); l.lines = v.lines; l.tiles = v.tiles; this.unsaved.add(l.id) }
    let bytes = 0
    for (const [k, t] of was.tiles) if (tiles.get(k) !== t) bytes += t.length
    put({ lines, tiles })()
    this.push({ name, bytes, undo: put(was), redo: put({ lines, tiles }) })
  }
  /** Swaps a layer's whole contents as one step. */
  setTiles(name: string, l: Layer, tiles: Map<number, Tile>) {
    const before = new Map<number, Tile | undefined>()
    for (const k of new Set([...l.tiles.keys(), ...tiles.keys()])) before.set(k, l.tiles.get(k))
    for (const k of before.keys()) { const t = tiles.get(k); if (t) l.tiles.set(k, t); else l.tiles.delete(k); this.touchTile(k) }
    this.swapped(name, l, before)
  }
  /** Runs a change to the list of layers, or to one layer's settings, as one step. */
  arrange(name: string, change: () => void) {
    const snap = () => { const list = [...this.layers], set = list.map(l => ({ ...l })), at = this.at, paper = [...this.paper] as RGB, on = this.paperOn; return () => { list.forEach((l, i) => { const { tiles: _, ...rest } = set[i]; Object.assign(l, { lines: undefined, light: undefined }, rest) }); this.layers = [...list]; this.at = at; this.paper = paper; this.paperOn = on; this.touch() } }
    const undo = snap()
    change()
    this.at = Math.max(0, Math.min(this.layers.length - 1, this.at))
    this.touch()
    this.push({ name, bytes: 0, undo, redo: snap() })
  }
  undo() { const s = this.past.pop(); if (!s) return ''; s.undo(); this.future.push(s); this.onchange(); return s.name }
  redo() { const s = this.future.pop(); if (!s) return ''; s.redo(); this.past.push(s); this.onchange(); return s.name }
  get canUndo() { return this.past.length > 0 }
  get canRedo() { return this.future.length > 0 }
  forgetPast() { this.past = []; this.future = [] }

  add(l = newLayer(this.nextName()), at = this.at + 1) { this.arrange('New layer', () => { this.layers.splice(at, 0, l); this.at = at }); this.unsaved.add(l.id); return l }
  nextName() { let n = this.layers.length + 1; while (this.layers.some(l => l.name === `Layer ${n}`)) n++; return `Layer ${n}` }
  remove(i = this.at) { if (this.layers.length > 1) this.arrange('Delete layer', () => { this.layers.splice(i, 1); if (this.at >= i && this.at > 0) this.at-- }) }
  copyLayer() { const l = this.layer; return this.add(newLayer(`${l.name} copy`, { opacity: l.opacity, blend: l.blend, clip: l.clip, alpha: l.alpha, tiles: new Map(l.tiles), lines: l.lines, light: l.light })) }
  move(from: number, to: number) { if (from !== to) this.arrange('Move layer', () => { const [l] = this.layers.splice(from, 1); this.layers.splice(to, 0, l); this.at = to }) }
  /** Joins some neighbouring layers into the lowest one. */
  merge(from: number, to: number, name = 'Merge layers') {
    const list = this.layers.slice(from, to + 1)
    if (list.length < 2) return
    const px = this.flat(false, list), l = newLayer(list[0].name, { tiles: this.tilesFrom(px, this.w, this.h), clip: list[0].clip })
    this.arrange(name, () => { this.layers.splice(from, list.length, l); this.at = from })
    this.unsaved.add(l.id)
  }
}
