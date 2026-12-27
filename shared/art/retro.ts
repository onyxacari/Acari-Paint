import type { RGB } from './doc.ts'

/** The order pixels switch on in as a tone gets stronger, eight by eight, as 0 to 1. Half of them makes a checkerboard. */
export const BAYER = (() => {
  let m = [0]
  for (let n = 1; n < 8; n *= 2) { const o = m; m = Array.from({ length: n * n * 4 }, (_, i) => { const x = i % (n * 2), y = Math.floor(i / (n * 2)); return o[(y % n) * n + x % n] * 4 + [0, 2, 3, 1][(y >= n ? 2 : 0) + (x >= n ? 1 : 0)] }) }
  return Float32Array.from(m, v => (v + 0.5) / 64)
})()
/** Dither blocks are 1, 2, 4 or 8 pixels wide, so they never straddle a tile. */
export const cellOf = (size: number) => size < 1.5 ? 1 : size < 3 ? 2 : size < 6 ? 4 : 8

const hex = (s: string) => s.split(' ').map(c => { const n = parseInt(c, 16); return [n >> 16, n >> 8 & 255, n & 255] as RGB })
/** Palettes of machines and moods past, as text for the color panel. */
export const RETRO: Record<string, string> = {
  '1-Bit': '000000 ffffff',
  'Game Boy': '0f380f 306230 8bac0f 9bbc0f',
  CGA: '000000 0000aa 00aa00 00aaaa aa0000 aa00aa aa5500 aaaaaa 555555 5555ff 55ff55 55ffff ff5555 ff55ff ffff55 ffffff',
  Vaporwave: '1a0b2e 2d1b69 5b2a86 7b4fd0 b967ff ff71ce ff9de2 ffc8f4 01cdfe 05ffa1 8affd2 fffb96 ffb86b ff6b9d 241734 f9f1ff',
}
/** What the palette filter offers. CGA's best-known look used only four colors at a time. */
export const FILTER_PALETTES: [string, RGB[]][] = [...Object.entries(RETRO).map(([n, s]) => [n, hex(s)] as [string, RGB[]]), ['CGA, four colors', hex('000000 55ffff ff55ff ffffff')]]

const nearest = (list: RGB[], r: number, g: number, b: number) => {
  let best = Infinity, at = 0
  for (let i = 0; i < list.length; i++) { const p = list[i], d = (p[0] - r) ** 2 * 0.3 + (p[1] - g) ** 2 * 0.59 + (p[2] - b) ** 2 * 0.11; if (d < best) { best = d; at = i } }
  return at
}
/** Redraws a picture in a handful of colors on a coarser grid, mixing the ones between by dithering. `amount` is 0 to 1. */
export function dither(px: Uint8ClampedArray, w: number, h: number, list: RGB[], cell: number, amount: number) {
  // Fewer colors sit further apart, so they need a wider spread to blend.
  const wide = 255 / Math.max(1, Math.cbrt(list.length) * 1.1) * amount, mono = list.length < 5
  for (let by = 0; by * cell < h; by++) for (let bx = 0; bx * cell < w; bx++) {
    let r = 0, g = 0, b = 0, a = 0, n = 0
    const x1 = Math.min(w, (bx + 1) * cell), y1 = Math.min(h, (by + 1) * cell)
    for (let y = by * cell; y < y1; y++) for (let x = bx * cell, i = (y * w + x) * 4; x < x1; x++, i += 4) { const k = px[i + 3]; r += px[i] * k; g += px[i + 1] * k; b += px[i + 2] * k; a += k; n++ }
    const t = BAYER[(by & 7) * 8 + (bx & 7)], solid = a / n / 255 > (amount ? t : 0.5)
    if (a) { r /= a; g /= a; b /= a }
    if (mono) { const v = 0.3 * r + 0.59 * g + 0.11 * b; r = g = b = v }
    const d = (t - 0.5) * wide, c = solid ? mono ? list[shade(list, r + d)] : list[nearest(list, r + d, g + d, b + d)] : null
    for (let y = by * cell; y < y1; y++) for (let x = bx * cell, i = (y * w + x) * 4; x < x1; x++, i += 4) { if (c) { px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255 } else px[i + 3] = 0 }
  }
}
/** Small palettes are used as a ladder from dark to light, whatever hue they are. */
function shade(list: RGB[], v: number) {
  const light = list.map((p, i) => ({ i, l: 0.3 * p[0] + 0.59 * p[1] + 0.11 * p[2] })).sort((a, b) => a.l - b.l)
  return light[Math.max(0, Math.min(list.length - 1, Math.round(v / 255 * (list.length - 1))))].i
}

// ---- Stamps small enough to send
export const STAMP_SIDE = 128, STAMP_AREA = 12288, STAMP_COLORS = 63
/** A picture in at most 63 colors, as runs of [color number, how many]. Number 0 is clear. */
export interface Packed { w: number; h: number; colors: number[]; runs: number[] }
/** Splits the busiest group of colors in half until there are enough groups. */
function groups(seen: Map<number, number>, most: number): RGB[] {
  type G = { list: [number, number, number, number][] }
  const g: G[] = [{ list: [...seen].map(([c, n]) => [c >> 16, c >> 8 & 255, c & 255, n]) }]
  const span = (l: G['list'], k: number) => { let a = 255, b = 0; for (const v of l) { a = Math.min(a, v[k]); b = Math.max(b, v[k]) } return b - a }
  while (g.length < most) {
    let at = -1, way = 0, top = 0
    g.forEach((x, i) => { if (x.list.length > 1) for (const k of [0, 1, 2]) { const s = span(x.list, k); if (s > top) { top = s; at = i; way = k } } })
    if (at < 0) break
    const l = g[at].list.sort((a, b) => a[way] - b[way]), half = l.reduce((n, v) => n + v[3], 0) / 2
    let n = 0, cut = 0
    while (cut < l.length - 1 && n < half) n += l[cut++][3]
    g.splice(at, 1, { list: l.slice(0, Math.max(1, cut)) }, { list: l.slice(Math.max(1, cut)) })
  }
  return g.map(({ list }) => { let r = 0, gr = 0, b = 0, n = 0; for (const v of list) { r += v[0] * v[3]; gr += v[1] * v[3]; b += v[2] * v[3]; n += v[3] } return [Math.round(r / n), Math.round(gr / n), Math.round(b / n)] })
}
export function packStamp(px: Uint8ClampedArray, w: number, h: number): Packed {
  if (w > STAMP_SIDE || h > STAMP_SIDE || w * h > STAMP_AREA) throw new RangeError('stamp too big')
  const seen = new Map<number, number>()
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 127) { const c = px[i] << 16 | px[i + 1] << 8 | px[i + 2]; seen.set(c, (seen.get(c) ?? 0) + 1) }
  const list = seen.size <= STAMP_COLORS ? [...seen.keys()].map(c => [c >> 16, c >> 8 & 255, c & 255] as RGB) : groups(seen, STAMP_COLORS), known = new Map<number, number>(), runs: number[] = []
  for (let i = 0; i < px.length; i += 4) {
    let at = 0
    if (px[i + 3] > 127) { const c = px[i] << 16 | px[i + 1] << 8 | px[i + 2]; at = known.get(c) ?? 0; if (!at) known.set(c, at = nearest(list, px[i], px[i + 1], px[i + 2]) + 1) }
    if (runs.length && runs[runs.length - 2] === at) runs[runs.length - 1]++; else runs.push(at, 1)
  }
  return { w, h, colors: list.map(c => c[0] << 16 | c[1] << 8 | c[2]), runs }
}
/** Each pixel's color number, row after row. */
export function unpackRuns(p: Packed) {
  const out = new Uint8Array(p.w * p.h)
  for (let i = 0, at = 0; i < p.runs.length; i += 2) { out.fill(p.runs[i], at, at + p.runs[i + 1]); at += p.runs[i + 1] }
  return out
}
/** Clears the paper around a doodle: white that can be reached from the edge without crossing a line. */
export function cutPaper(px: Uint8ClampedArray, w: number, h: number) {
  const white = (i: number) => px[i * 4 + 3] && px[i * 4] > 250 && px[i * 4 + 1] > 250 && px[i * 4 + 2] > 250, todo: number[] = []
  const see = (i: number) => { if (white(i)) { px[i * 4 + 3] = 0; todo.push(i) } }
  for (let x = 0; x < w; x++) { see(x); see((h - 1) * w + x) }
  for (let y = 0; y < h; y++) { see(y * w); see(y * w + w - 1) }
  while (todo.length) { const i = todo.pop()!, x = i % w; if (x) see(i - 1); if (x < w - 1) see(i + 1); if (i >= w) see(i - w); if (i < (h - 1) * w) see(i + w) }
}
/** The part of a picture that has anything in it. */
export function inked(px: Uint8ClampedArray, w: number, h: number) {
  let x0 = w, y0 = h, x1 = 0, y1 = 0
  for (let y = 0, i = 3; y < h; y++) for (let x = 0; x < w; x++, i += 4) if (px[i] > 8) { if (x < x0) x0 = x; if (x >= x1) x1 = x + 1; if (y < y0) y0 = y; y1 = y + 1 }
  return x1 > x0 ? { x0, y0, x1, y1 } : null
}
