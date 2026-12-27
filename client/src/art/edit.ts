import { type Box, type Doc, type Layer, T, blank, keyOf } from '../../../shared/art/doc.ts'
import { FILTER_PALETTES, dither } from '../../../shared/art/retro.ts'

/** Finds the connected area of similar colour around a point. 255 inside, 0 outside, with soft edges tucked under line art. */
export function flood(px: Uint8ClampedArray, w: number, h: number, sx: number, sy: number, tolerance: number, grow = 1, everywhere = false) {
  const out = new Uint8Array(w * h), s = (sy * w + sx) * 4, r = px[s], g = px[s + 1], b = px[s + 2], a = px[s + 3], lim = tolerance * tolerance * 4
  const like = (i: number) => { const j = i * 4, A = px[j + 3], d = A - a; if (!A && !a) return true; const x = px[j] - r, y = px[j + 1] - g, z = px[j + 2] - b; return x * x + y * y + z * z + d * d <= lim }
  if (everywhere) { for (let i = 0; i < out.length; i++) if (like(i)) out[i] = 255 }
  else {
    const stack = [sy * w + sx]
    while (stack.length) {
      let i = stack.pop()!
      if (out[i]) continue
      const y = i / w | 0, lo = y * w, hi = lo + w - 1
      while (i > lo && !out[i - 1] && like(i - 1)) i--
      let up = false, down = false
      for (; i <= hi && !out[i] && like(i); i++) {
        out[i] = 255
        if (y > 0) { const o = !out[i - w] && like(i - w); if (o && !up) stack.push(i - w); up = o }
        if (y < h - 1) { const o = !out[i + w] && like(i + w); if (o && !down) stack.push(i + w); down = o }
      }
    }
  }
  for (let n = 0; n < grow; n++) {
    const was = out.slice()
    for (let y = 0; y < h; y++) for (let x = 0, i = y * w; x < w; x++, i++) if (!was[i] && ((x && was[i - 1] === 255) || (x < w - 1 && was[i + 1] === 255) || (y && was[i - w] === 255) || (y < h - 1 && was[i + w] === 255))) out[i] = n === grow - 1 && n ? 128 : 255
  }
  return out
}
/** Softens a mask by averaging it three times, which is close to a true blur. */
export function soften(mask: Uint8Array, w: number, h: number, radius: number) {
  const f = Float32Array.from(mask)
  for (let i = 0; i < 3; i++) box(f, w, h, 1, radius / 1.7)
  return Uint8Array.from(f)
}
function box(f: Float32Array, w: number, h: number, ch: number, radius: number) {
  const r = Math.max(0, Math.round(radius))
  if (!r) return
  const pass = (n: number, m: number, step: number, line: number) => {
    const tmp = new Float32Array(n), k = 1 / (2 * r + 1)
    for (let j = 0; j < m; j++) for (let c = 0; c < ch; c++) {
      const at = j * line + c
      let sum = f[at] * (r + 1)
      for (let i = 1; i <= r; i++) sum += f[at + Math.min(n - 1, i) * step]
      for (let i = 0; i < n; i++) { tmp[i] = sum * k; sum += f[at + Math.min(n - 1, i + r + 1) * step] - f[at + Math.max(0, i - r) * step] }
      for (let i = 0; i < n; i++) f[at + i * step] = tmp[i]
    }
  }
  pass(w, h, ch, w * ch)
  pass(h, w, w * ch, ch)
}

export type Dials = Record<string, number>
export interface Filter { name: string; dials: [key: string, label: string, min: number, max: number, start: number][]; /** Lists to pick from. The dial holds the place in the list. */ picks?: [key: string, label: string, names: string[], start: number][]; /** How far a pixel can reach. */ reach?: (d: Dials) => number; run(px: Uint8ClampedArray, w: number, h: number, d: Dials): void }
const each = (px: Uint8ClampedArray, f: (i: number) => void) => { for (let i = 0; i < px.length; i += 4) if (px[i + 3]) f(i) }
function blurred(px: Uint8ClampedArray, w: number, h: number, r: number) {
  const f = new Float32Array(px.length)
  for (let i = 0; i < px.length; i += 4) { const a = px[i + 3] / 255; f[i] = px[i] * a; f[i + 1] = px[i + 1] * a; f[i + 2] = px[i + 2] * a; f[i + 3] = px[i + 3] }
  for (let n = 0; n < 3; n++) box(f, w, h, 4, r / 1.7)
  return f
}
export const FILTERS: Filter[] = [
  { name: 'Hue, Saturation, Brightness', dials: [['h', 'Hue', -180, 180, 0], ['s', 'Saturation', -100, 100, 0], ['b', 'Brightness', -100, 100, 0]], run(px, _w, _h, d) {
    const a = d.h * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), k = (1 - c) / 3, q = Math.sqrt(1 / 3) * s, sat = 1 + d.s / 100, l = d.b * 2.55
    each(px, i => {
      const r = px[i], g = px[i + 1], b = px[i + 2]
      const R = r * (c + k) + g * (k - q) + b * (k + q), G = r * (k + q) + g * (c + k) + b * (k - q), B = r * (k - q) + g * (k + q) + b * (c + k), y = 0.3 * R + 0.59 * G + 0.11 * B
      const lit = (v: number) => l < 0 ? v * (1 + l / 255) : v + (255 - v) * (l / 255)
      px[i] = lit(y + (R - y) * sat); px[i + 1] = lit(y + (G - y) * sat); px[i + 2] = lit(y + (B - y) * sat)
    })
  } },
  { name: 'Brightness and Contrast', dials: [['b', 'Brightness', -100, 100, 0], ['c', 'Contrast', -100, 100, 0], ['m', 'Midtones', -100, 100, 0]], run(px, _w, _h, d) {
    const c = d.c >= 0 ? 1 + d.c / 33 : 1 + d.c / 100, g = 2 ** (-d.m / 60), map = Uint8ClampedArray.from({ length: 256 }, (_, v) => 255 * Math.pow(Math.max(0, Math.min(1, (v / 255 - 0.5) * c + 0.5 + d.b / 200)), g))
    each(px, i => { px[i] = map[px[i]]; px[i + 1] = map[px[i + 1]]; px[i + 2] = map[px[i + 2]] })
  } },
  { name: 'Color Balance', dials: [['r', 'Cyan to red', -100, 100, 0], ['g', 'Pink to green', -100, 100, 0], ['b', 'Yellow to blue', -100, 100, 0]], run(px, _w, _h, d) {
    each(px, i => { const y = (0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]) / 255, k = 0.25 + 3 * y * (1 - y); px[i] += d.r * 0.7 * k; px[i + 1] += d.g * 0.7 * k; px[i + 2] += d.b * 0.7 * k })
  } },
  { name: 'Blur', dials: [['r', 'Amount', 0, 80, 12]], reach: d => d.r * 2, run(px, w, h, d) {
    const f = blurred(px, w, h, d.r)
    for (let i = 0; i < px.length; i += 4) { const a = f[i + 3] / 255; if (a > 0.002) { px[i] = f[i] / a; px[i + 1] = f[i + 1] / a; px[i + 2] = f[i + 2] / a } px[i + 3] = f[i + 3] }
  } },
  { name: 'Sharpen', dials: [['k', 'Amount', 0, 200, 60], ['r', 'Radius', 1, 20, 2]], run(px, w, h, d) {
    const f = blurred(px, w, h, d.r), k = d.k / 100
    each(px, i => { const a = f[i + 3] / 255 || 1; for (let z = 0; z < 3; z++) px[i + z] += (px[i + z] - f[i + z] / a) * k })
  } },
  { name: 'Noise', dials: [['k', 'Amount', 0, 100, 20]], run(px, _w, _h, d) {
    each(px, i => { const n = (Math.random() + Math.random() - 1) * d.k * 1.4; px[i] += n; px[i + 1] += n; px[i + 2] += n })
  } },
  { name: 'Glow', dials: [['k', 'Amount', 0, 100, 50], ['r', 'Radius', 2, 80, 24]], reach: d => d.r * 2, run(px, w, h, d) {
    const f = blurred(px, w, h, d.r), k = d.k / 100
    for (let i = 0; i < px.length; i += 4) { const a = f[i + 3] / 255; if (a < 0.004) continue; const was = px[i + 3] / 255; for (let z = 0; z < 3; z++) { const v = was ? px[i + z] : f[i + z] / a, g = f[i + z] * k; px[i + z] = 255 - (255 - v) * (255 - g) / 255 } px[i + 3] = Math.max(px[i + 3], f[i + 3] * k) }
  } },
  { name: 'Retro Palette', picks: [['p', 'Palette', FILTER_PALETTES.map(p => p[0]), 1], ['c', 'Pixel size', ['1 pixel', '2 pixels', '4 pixels', '8 pixels'], 1]], dials: [['k', 'Dithering', 0, 100, 80]], run(px, w, h, d) { dither(px, w, h, FILTER_PALETTES[d.p][1], 1 << d.c, d.k / 100) } },
  { name: 'Black and White', dials: [['r', 'Reds', 0, 100, 30], ['g', 'Greens', 0, 100, 59], ['b', 'Blues', 0, 100, 11]], run(px, _w, _h, d) {
    const n = d.r + d.g + d.b || 1
    each(px, i => { px[i] = px[i + 1] = px[i + 2] = (px[i] * d.r + px[i + 1] * d.g + px[i + 2] * d.b) / n })
  } },
  { name: 'Invert Colors', dials: [], run(px) { each(px, i => { px[i] = 255 - px[i]; px[i + 1] = 255 - px[i + 1]; px[i + 2] = 255 - px[i + 2] }) } },
]
/** Runs a filter over a layer and returns the new tiles, keeping to the selection. */
export function filtered(doc: Doc, l: Layer, f: Filter, d: Dials) {
  const b = doc.bounds(l)
  if (!b) return new Map(l.tiles)
  const far = Math.ceil(f.reach?.(d) ?? 0), z: Box = { x0: Math.max(0, b.x0 - far), y0: Math.max(0, b.y0 - far), x1: Math.min(doc.w, b.x1 + far), y1: Math.min(doc.h, b.y1 + far) }
  const px = doc.read(l, z), w = z.x1 - z.x0, h = z.y1 - z.y0, old = doc.sel || l.alpha ? px.slice() : null
  f.run(px, w, h, d)
  if (old) for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const k = doc.sel ? doc.sel[(y + z.y0) * doc.w + x + z.x0] / 255 : 1
    if (l.alpha) px[i + 3] = old[i + 3]
    if (k < 1) crossfade(px, old, i, k)
  }
  return doc.tilesFrom(px, w, h, z.x0, z.y0)
}
function crossfade(px: Uint8ClampedArray, old: Uint8ClampedArray, i: number, k: number) {
  const a = px[i + 3] * k, b = old[i + 3] * (1 - k), n = a + b
  if (n) for (let z = 0; z < 3; z++) px[i + z] = (px[i + z] * a + old[i + z] * b) / n
  px[i + 3] = n
}
/** Splits a layer into what's selected and what's left. */
export function lift(doc: Doc, l: Layer) {
  if (!doc.sel) return { up: new Map(l.tiles), rest: new Map() as Layer['tiles'] }
  const up: Layer['tiles'] = new Map(), rest: Layer['tiles'] = new Map()
  for (const [k, t] of l.tiles) {
    const X = (k & 255) * T, Y = (k >> 8) * T, a = blank(), b = blank()
    a.set(t); b.set(t)
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const i = (y * T + x) * 4 + 3, s = X + x < doc.w && Y + y < doc.h ? doc.sel[(Y + y) * doc.w + X + x] / 255 : 0; a[i] = t[i] * s; b[i] = t[i] * (1 - s) }
    up.set(k, a); rest.set(k, b)
  }
  return { up, rest }
}
/** Lays one set of tiles over another. */
export function over(top: Layer['tiles'], under: Layer['tiles']) {
  const out = new Map(under)
  for (const [k, t] of top) {
    const u = under.get(k)
    if (!u) { out.set(k, t); continue }
    const n = blank()
    for (let i = 0; i < n.length; i += 4) {
      const a = t[i + 3] / 255, b = u[i + 3] / 255 * (1 - a), s = a + b
      if (!s) continue
      for (let z = 0; z < 3; z++) n[i + z] = (t[i + z] * a + u[i + z] * b) / s
      n[i + 3] = s * 255
    }
    out.set(k, n)
  }
  return out
}
/** Turns or mirrors a grid of pixels. */
export function turned(px: Uint8ClampedArray, w: number, h: number, how: 'h' | 'v' | 'left' | 'right') {
  const side = how === 'left' || how === 'right', W = side ? h : w, H = side ? w : h, a = new Uint32Array(px.buffer, px.byteOffset, w * h), out = new Uint32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = how === 'h' ? w - 1 - x : how === 'v' ? x : how === 'left' ? y : h - 1 - y, Y = how === 'h' ? y : how === 'v' ? h - 1 - y : how === 'left' ? w - 1 - x : x
    out[Y * W + X] = a[y * w + x]
  }
  return { px: new Uint8ClampedArray(out.buffer), w: W, h: H }
}
/** The outline of a selection, as short straight runs. */
export function outline(sel: Uint8Array, w: number, h: number) {
  const runs: number[] = [], on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && sel[y * w + x] > 127
  for (let y = 0; y <= h; y++) for (let x = 0, from = -1; x <= w; x++) { const e = x < w && on(x, y) !== on(x, y - 1); if (e && from < 0) from = x; else if (!e && from >= 0) { runs.push(from, y, x, y); from = -1 } }
  for (let x = 0; x <= w; x++) for (let y = 0, from = -1; y <= h; y++) { const e = y < h && on(x, y) !== on(x - 1, y); if (e && from < 0) from = y; else if (!e && from >= 0) { runs.push(x, from, x, y); from = -1 } }
  return runs
}
/** Recognises a line, circle, triangle or box in a rough drawing, and returns it drawn properly. */
export function guess(pts: { x: number; y: number }[]): { kind: 'line' | 'ellipse' | 'polygon'; pts: { x: number; y: number }[] } | null {
  const a = pts[0], z = pts[pts.length - 1]
  let long = 0
  for (let i = 1; i < pts.length; i++) long += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
  if (pts.length < 4 || long < 24) return null
  const off = (p: { x: number; y: number }, s: { x: number; y: number }, e: { x: number; y: number }) => { const dx = e.x - s.x, dy = e.y - s.y, l = Math.hypot(dx, dy); return l ? Math.abs((p.x - s.x) * dy - (p.y - s.y) * dx) / l : Math.hypot(p.x - s.x, p.y - s.y) }
  const straight = Math.hypot(z.x - a.x, z.y - a.y)
  if (straight / long > 0.9 && Math.max(...pts.map(p => off(p, a, z))) < straight * 0.12) return { kind: 'line', pts: [a, z] }
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2
  if (straight > long * 0.22) return null
  // Corners: keep only the points that matter.
  const keep = (s: number, e: number, eps: number): number[] => { let far = 0, at = 0; for (let i = s + 1; i < e; i++) { const d = off(pts[i], pts[s], pts[e]); if (d > far) { far = d; at = i } } return far > eps ? [...keep(s, at, eps), at, ...keep(at, e, eps)] : [] }
  let far = 0, mid = 0
  pts.forEach((p, i) => { const d = Math.hypot(p.x - a.x, p.y - a.y); if (d > far) { far = d; mid = i } })
  const eps = long * 0.035, corners = [0, ...keep(0, mid, eps), mid, ...keep(mid, pts.length - 1, eps)].map(i => pts[i])
  const sharp = corners.filter((p, i) => { const q = corners[(i + corners.length - 1) % corners.length], r = corners[(i + 1) % corners.length]; const t = Math.abs(Math.atan2(p.y - q.y, p.x - q.x) - Math.atan2(r.y - p.y, r.x - p.x)); return Math.min(t, 6.2832 - t) > 0.5 })
  // How well an oval fits, turned to follow the drawing.
  let xx = 0, yy = 0, xy = 0
  for (const p of pts) { xx += (p.x - cx) ** 2; yy += (p.y - cy) ** 2; xy += (p.x - cx) * (p.y - cy) }
  let turn = 0.5 * Math.atan2(2 * xy, xx - yy)
  const c0 = Math.cos(turn), s0 = Math.sin(turn), us = pts.map(p => (p.x - cx) * c0 + (p.y - cy) * s0), vs = pts.map(p => (p.y - cy) * c0 - (p.x - cx) * s0)
  let rx = (Math.max(...us) - Math.min(...us)) / 2, ry = (Math.max(...vs) - Math.min(...vs)) / 2
  const miss = us.reduce((n, u, i) => n + Math.abs(Math.hypot(u / rx, vs[i] / ry) - 1), 0) / us.length
  if ((sharp.length === 3 || sharp.length === 4) && miss > 0.055) {
    if (sharp.length === 4) {
      // Nearly level boxes become level.
      const b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], tol = Math.max(b[2] - b[0], b[3] - b[1]) * 0.14
      if (sharp.every(p => Math.min(Math.abs(p.x - b[0]), Math.abs(p.x - b[2])) < tol && Math.min(Math.abs(p.y - b[1]), Math.abs(p.y - b[3])) < tol)) return { kind: 'polygon', pts: [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]].map(([x, y]) => ({ x, y })) }
    }
    return { kind: 'polygon', pts: [...sharp, sharp[0]] }
  }
  if (miss > 0.16) return null
  if (Math.abs(rx - ry) < Math.max(rx, ry) * 0.16) { rx = ry = (rx + ry) / 2; turn = 0 }
  const C = Math.cos(turn), S = Math.sin(turn), n = Math.max(24, Math.ceil((rx + ry) / 3))
  return { kind: 'ellipse', pts: Array.from({ length: n + 1 }, (_, i) => { const t = (i / n) * 2 * Math.PI, u = Math.cos(t) * rx, v = Math.sin(t) * ry; return { x: cx + u * C - v * S, y: cy + u * S + v * C } }) }
}
export const tileCount = (doc: Doc) => doc.layers.reduce((n, l) => n + l.tiles.size, 0)
export { keyOf }
