import { type Doc, type Layer, type RGB, T, type Tile, blank, keyOf } from './doc.ts'

export interface Light {
  /** Where the lamp hangs, in canvas pixels, and how high as a share of the picture. */
  x: number; y: number; z: number
  /** How far shapes swell towards you, and whether they're domes (1) or flat with round edges (0). */
  puff: number; round: number
  strength: number; gloss: number
  /** Shadows thrown on the page and on other shapes, and how blurred their edges are. */
  cast: number; soft: number
  warm: RGB; cool: RGB
  /** Swell each patch of color on its own, not the whole outline. */
  parts: boolean
}
export const freshLight = (w: number, h: number): Light => ({ x: w * 0.22, y: h * 0.16, z: 0.45, puff: 0.7, round: 0.8, strength: 0.7, gloss: 0.25, cast: 0.6, soft: 0.4, warm: [255, 240, 205], cool: [44, 38, 96], parts: true })

/** The solid shape guessed from flat paint, on a coarse grid, and the exact outline. */
export interface Form { w: number; h: number; step: number; gw: number; gh: number; mass: Float32Array; high: Float32Array; top: number; mask: Uint8Array }

/** Blows a flat outline up like a balloon: highest in the middle, falling to nothing at the edge. */
export function inflate(px: Uint8ClampedArray, w: number, h: number, parts: boolean, most = 256): Form {
  const step = Math.max(1, Math.max(w, h) / most), gw = Math.max(3, Math.ceil(w / step) + 2), gh = Math.max(3, Math.ceil(h / step) + 2), n = gw * gh
  const mask = new Uint8Array(w * h), mass = new Float32Array(n), tint = new Float32Array(n * 3), seen = new Float32Array(n)
  for (let y = 0, i = 0; y < h; y++) {
    const gy = (y / step | 0) + 1
    for (let x = 0; x < w; x++, i++) {
      const a = px[i * 4 + 3], g = gy * gw + (x / step | 0) + 1
      mask[i] = a; seen[g]++
      if (a) { mass[g] += a / 255; tint[g * 3] += px[i * 4] * a / 255; tint[g * 3 + 1] += px[i * 4 + 1] * a / 255; tint[g * 3 + 2] += px[i * 4 + 2] * a / 255 }
    }
  }
  for (let g = 0; g < n; g++) if (seen[g]) { if (mass[g] > 0) for (let c = 0; c < 3; c++) tint[g * 3 + c] /= mass[g]; mass[g] /= seen[g] }
  // Where one color meets another sharply, the surface dips to a crease between them.
  const inside = new Uint8Array(n)
  for (let g = 0; g < n; g++) inside[g] = mass[g] > 0.5 ? 1 : 0
  if (parts) {
    const jump = (a: number, b: number) => Math.abs(tint[a * 3] - tint[b * 3]) + Math.abs(tint[a * 3 + 1] - tint[b * 3 + 1]) + Math.abs(tint[a * 3 + 2] - tint[b * 3 + 2])
    const crease: number[] = []
    for (let y = 1; y < gh - 1; y++) for (let x = 1; x < gw - 1; x++) { const g = y * gw + x; if (inside[g] && ((inside[g + 1] && jump(g - 1, g + 1) > 110 && inside[g - 1]) || (inside[g + gw] && inside[g - gw] && jump(g - gw, g + gw) > 110))) crease.push(g) }
    for (const g of crease) inside[g] = 2
  }
  const u = new Float32Array(n), k = 1.9
  // A soap film over the outline. Its square root is a true half ball over a circle.
  for (let pass = 0; pass < 140; pass++) for (let odd = 0; odd < 2; odd++) for (let y = 1; y < gh - 1; y++) for (let x = 1 + ((y + odd) & 1), g = y * gw + x; x < gw - 1; x += 2, g += 2) if (inside[g] === 1) u[g] += ((u[g - 1] + u[g + 1] + u[g - gw] + u[g + gw] + 4) / 4 - u[g]) * k
  let top = 0
  const high = new Float32Array(n)
  for (let g = 0; g < n; g++) { high[g] = Math.sqrt(Math.max(0, u[g])); if (high[g] > top) top = high[g] }
  // Creases are shallow, not cut through to the page.
  for (let y = 1; y < gh - 1; y++) for (let x = 1; x < gw - 1; x++) { const g = y * gw + x; if (inside[g] === 2) high[g] = Math.min(high[g - 1] || 9e9, high[g + 1] || 9e9, high[g - gw] || 9e9, high[g + gw] || 9e9) % 9e9 * 0.6 }
  return { w, h, step, gw, gh, mass, high, top, mask }
}

/** How each grid point is lit: 0 for full shade, 0.5 for the paint as it is, 1 for full light. `ground` is the shadow falling on the page. */
export function shade(f: Form, l: Light) {
  const { gw, gh, step } = f, n = gw * gh, H = new Float32Array(n), cap = Math.max(1, f.top * (0.12 + l.round * l.round * 2)), lift = f.top ? Math.max(1.2, f.top * 0.07) : 0
  for (let g = 0; g < n; g++) if (f.mass[g] > 0.5) H[g] = cap * (1 - Math.exp(-f.high[g] / cap)) * l.puff
  const lx = l.x / step + 1, ly = l.y / step + 1, lz = Math.max(2, l.z * Math.max(gw, gh)), body = new Float32Array(n), shine = new Float32Array(n), ground = new Float32Array(n)
  const solid = (g: number) => f.mass[g] > 0.5
  const blocked = (x: number, y: number, from: number, skip: number) => {
    const dx = lx - x, dy = ly - y, far = Math.sqrt(dx * dx + dy * dy) || 1, up = (lz - from) / far, run = Math.min(far, (f.top * l.puff + lift) / Math.max(0.05, up) + 2), hop = Math.max(1, run / 40)
    let most = 0
    for (let d = skip; d < run; d += hop) {
      const X = Math.round(x + dx / far * d), Y = Math.round(y + dy / far * d)
      if (X < 0 || Y < 0 || X >= gw || Y >= gh) break
      const g = Y * gw + X
      if (!solid(g)) continue
      const over = H[g] + lift - from - up * d, v = over / (0.6 + d * (0.03 + l.soft * 0.5))
      if (v > most) { most = v; if (most >= 1) return 1 }
    }
    return most
  }
  for (let y = 1; y < gh - 1; y++) for (let x = 1; x < gw - 1; x++) {
    const g = y * gw + x
    if (l.cast > 0) ground[g] = blocked(x, y, 0, 0.5)
    if (!solid(g)) continue
    // Beyond the rim, carry the slope on rather than drop off a cliff.
    const at = (o: number, back: number) => solid(o) ? H[o] : solid(back) ? H[g] * 2 - H[back] : H[g]
    const nx = (at(g - 1, g + 1) - at(g + 1, g - 1)) / 2, ny = (at(g - gw, g + gw) - at(g + gw, g - gw)) / 2, nl = Math.sqrt(nx * nx + ny * ny + 1)
    const dx = lx - x, dy = ly - y, dz = lz - H[g], dl = Math.sqrt(dx * dx + dy * dy + dz * dz), flat = dz / dl, face = Math.max(0, (nx * dx + ny * dy + dz) / (nl * dl))
    let v = 0.5 + (face > flat ? (face - flat) / Math.max(0.15, 1 - flat) * 0.42 : (face - flat) / Math.max(0.15, flat) * 0.5) * l.strength
    if (l.cast > 0 && face > 0) { const b = blocked(x, y, H[g] + lift, 2.5 + f.top * 0.05); v = Math.min(v, v + (0.5 - l.cast * 0.36 - v) * b) }
    body[g] = v
    const hx = dx / dl, hy = dy / dl, hz = dz / dl + 1, hl = Math.sqrt(hx * hx + hy * hy + hz * hz)
    shine[g] = Math.pow(Math.max(0, (nx * hx + ny * hy + hz) / (nl * hl)), 38) * l.gloss * (l.puff ? 1 : 0)
  }
  // The grid is coarse, so soften its steps out of the shadow's edge.
  for (let pass = 0; pass < 2; pass++) for (const d of [1, gw]) { const was = ground.slice(); for (let g = gw; g < n - gw; g++) ground[g] = (was[g - d] + 2 * was[g] + was[g + d]) / 4 }
  // The outline has more detail than the grid, so spread the edge values out under it.
  for (let pass = 0; pass < 2; pass++) for (const a of [body, shine]) {
    const was = a.slice()
    for (let y = 1; y < gh - 1; y++) for (let x = 1; x < gw - 1; x++) { const g = y * gw + x; if (body === a ? was[g] : body[g] && solid(g)) continue; let s = 0, c = 0; for (const o of [g - 1, g + 1, g - gw, g + gw]) if (was[o]) { s += was[o]; c++ } if (c) a[g] = s / c }
  }
  for (let g = 0; g < n; g++) if (!body[g]) body[g] = 0.5
  return { body, shine, ground }
}

/** Paints light and shadow as tiles for a layer blended with "hard light", where middle gray changes nothing. */
export function lit(f: Form, l: Light, quick = false): Map<number, Tile> {
  const { body, shine, ground } = shade(f, l), { w, h, step, gw } = f, tiles = new Map<number, Tile>(), hop = quick ? 2 : 1, cols = Math.ceil(w / T), rows = Math.ceil(h / T)
  for (let ty = 0; ty < rows; ty++) for (let tx = 0; tx < cols; tx++) {
    const X = tx * T, Y = ty * T
    let t: Tile | null = null
    for (let y = Y; y < Math.min(h, Y + T); y += hop) {
      const gy = Math.max(0, (y + 0.5) / step + 0.5), j = gy | 0, v = gy - j
      for (let x = X; x < Math.min(w, X + T); x += hop) {
        const gx = Math.max(0, (x + 0.5) / step + 0.5), i = gx | 0, u = gx - i, g = j * gw + i, a = (1 - u) * (1 - v), b = u * (1 - v), c = (1 - u) * v, d = u * v, m = f.mask[y * w + x] / 255
        const fall = m < 1 ? Math.min(1, ground[g] * a + ground[g + 1] * b + ground[g + gw] * c + ground[g + gw + 1] * d) * l.cast * 0.75 : 0
        if (!m && fall < 0.004) continue
        const k = m ? body[g] * a + body[g + 1] * b + body[g + gw] * c + body[g + gw + 1] * d : 0.5, s = m ? Math.min(1, shine[g] * a + shine[g + 1] * b + shine[g + gw] * c + shine[g + gw + 1] * d) : 0, to = k > 0.5 ? l.warm : l.cool, z = Math.min(1, Math.abs(k - 0.5) * 2)
        t ??= blank()
        const o = ((y - Y) * T + x - X) * 4, alpha = m + (1 - m) * fall
        for (let q = 0; q < 3; q++) { let on = 128 + (to[q] - 128) * z; on += (255 - on) * s; t[o + q] = (on * m + l.cool[q] * 0.6 * fall * (1 - m)) / alpha }
        t[o + 3] = alpha * 255
        if (hop === 2) for (const e of [4, T * 4, T * 4 + 4]) { t[o + e] = t[o]; t[o + e + 1] = t[o + 1]; t[o + e + 2] = t[o + 2]; t[o + e + 3] = t[o + 3] }
      }
    }
    if (t) tiles.set(keyOf(tx, ty), t)
  }
  return tiles
}

const names = new WeakMap<Tile, number>()
let count = 0
/** Says whether anything under a light layer has changed. Tiles are never edited once finished, so it's enough to know which ones they are. */
export function beneath(doc: Doc, l: Layer) {
  const out: (string | number)[] = [doc.w, doc.h, l.light!.parts ? 1 : 0]
  for (const x of under(doc, l)) { out.push(x.id, x.opacity, x.blend, x.clip ? 1 : 0); for (const [k, t] of x.tiles) { let n = names.get(t); if (!n) names.set(t, n = ++count); out.push(k, n) } }
  return out.join()
}
/** What a light layer shines on: everything below it, or just the layer it's clipped to. */
export function under(doc: Doc, l: Layer): Layer[] {
  const at = doc.layers.indexOf(l), low = doc.layers.slice(0, at)
  if (l.clip) { let b = at - 1; while (b > 0 && doc.layers[b].clip) b--; return low.slice(Math.max(0, b)).filter(x => x.on && !x.light) }
  return low.filter(x => x.on && !x.light)
}
