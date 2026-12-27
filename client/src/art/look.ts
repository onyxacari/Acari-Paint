import type { RGB } from '../../../shared/art/doc.ts'

export type Mode = 'color' | 'gray' | 'poster' | 'values'
export interface Study { mode: Mode; levels: number; /** 0 to 100: how far to even out the lighting. */ even: number; blur: number }

const lum = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b
/** Averages over a square, in time that doesn't depend on its size. */
function mean(a: Float32Array, w: number, h: number, r: number) {
  const pass = (src: Float32Array, n: number, m: number, step: number, line: number) => {
    const out = new Float32Array(src.length)
    for (let j = 0; j < m; j++) {
      let s = 0, c = 0
      for (let i = 0; i < Math.min(n, r); i++) { s += src[j * line + i * step]; c++ }
      for (let i = 0; i < n; i++) {
        if (i + r < n) { s += src[j * line + (i + r) * step]; c++ }
        if (i - r - 1 >= 0) { s -= src[j * line + (i - r - 1) * step]; c-- }
        out[j * line + i * step] = s / c
      }
    }
    return out
  }
  return pass(pass(a, w, h, 1, w), h, w, w, 1)
}
/** The broad light falling on a scene, found by smoothing its brightness without smearing over strong edges (a guided filter). */
export function lighting(px: Uint8ClampedArray, w: number, h: number) {
  const n = w * h, l = new Float32Array(n), r = Math.max(2, Math.round(Math.max(w, h) / 14))
  for (let i = 0; i < n; i++) l[i] = Math.log(6 + lum(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]))
  const m = mean(l, w, h, r), sq = mean(l.map(v => v * v), w, h, r), a = new Float32Array(n), b = new Float32Array(n)
  for (let i = 0; i < n; i++) { const v = Math.max(0, sq[i] - m[i] * m[i]); a[i] = v / (v + 0.12); b[i] = m[i] * (1 - a[i]) }
  const A = mean(a, w, h, r), B = mean(b, w, h, r)
  return l.map((v, i) => A[i] * v + B[i])
}
export function studied(from: Uint8ClampedArray, w: number, h: number, s: Study): Uint8ClampedArray<ArrayBuffer> {
  const px = new Uint8ClampedArray(from), n = w * h
  if (s.even) {
    const l = lighting(px, w, h), mid = l.reduce((a, v) => a + v, 0) / n, k = s.even / 100
    for (let i = 0; i < n; i++) { const g = Math.exp((mid - l[i]) * k); for (let c = 0; c < 3; c++) px[i * 4 + c] = (px[i * 4 + c] + 6) * g - 6 }
  }
  const soft = Math.round(s.blur * Math.max(w, h) / 1600) + (s.mode === 'poster' || s.mode === 'values' ? Math.max(1, Math.round(Math.max(w, h) / 420)) : 0)
  if (soft) for (let c = 0; c < 3; c++) { const a = Float32Array.from({ length: n }, (_, i) => px[i * 4 + c]), b = mean(mean(a, w, h, soft), w, h, soft); for (let i = 0; i < n; i++) px[i * 4 + c] = b[i] }
  if (s.mode === 'gray' || s.mode === 'values') for (let i = 0; i < n; i++) {
    let v = lum(px[i * 4], px[i * 4 + 1], px[i * 4 + 2])
    if (s.mode === 'values') v = Math.min(s.levels - 1, Math.floor(v / 256 * s.levels)) / (s.levels - 1) * 255
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = v
  }
  if (s.mode === 'poster') {
    const p = colorsIn(px, s.levels), labs = p.map(lab), known = new Map<number, RGB>()
    for (let i = 0; i < n; i++) {
      const j = i * 4, key = (px[j] >> 3) << 10 | (px[j + 1] >> 3) << 5 | px[j + 2] >> 3
      let c = known.get(key)
      if (!c) { c = p[closest(lab([px[j], px[j + 1], px[j + 2]]), labs)] ?? [0, 0, 0]; known.set(key, c) }
      px[j] = c[0]; px[j + 1] = c[1]; px[j + 2] = c[2]
    }
  }
  return px
}
/** Color as the eye spaces it (Oklab), so "average" and "nearest" mean what they look like. */
export function lab([r, g, b]: RGB): RGB {
  const f = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }, R = f(r), G = f(g), B = f(b)
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B), m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B), s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
const far = (a: RGB, b: RGB) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2
const closest = (c: RGB, l: RGB[]) => { let best = 0, d = Infinity; l.forEach((x, i) => { const v = far(c, x); if (v < d) { d = v; best = i } }); return best }
/** The few colors that sum a picture up, dark to light. */
export function colorsIn(px: Uint8ClampedArray, k = 8): RGB[] {
  const step = Math.max(1, Math.floor(px.length / 4 / 3000)), all: { c: RGB; l: RGB }[] = []
  for (let i = 0; i < px.length / 4; i += step) if (px[i * 4 + 3] > 127) { const c: RGB = [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]]; all.push({ c, l: lab(c) }) }
  if (!all.length) return []
  // Start each group from the color least like the ones already chosen, so small bright accents aren't lost.
  const mid = all.reduce((a, x) => [a[0] + x.l[0] / all.length, a[1] + x.l[1] / all.length, a[2] + x.l[2] / all.length] as RGB, [0, 0, 0] as RGB)
  let heads = [all[closest(mid, all.map(x => x.l))].l]
  const gap = all.map(x => far(x.l, heads[0]))
  while (heads.length < k) { let at = 0; gap.forEach((v, i) => { if (v > gap[at]) at = i }); if (gap[at] < 0.0004) break; heads.push(all[at].l); all.forEach((x, i) => { gap[i] = Math.min(gap[i], far(x.l, all[at].l)) }) }
  let groups: number[][] = []
  for (let n = 0; n < 8; n++) {
    groups = heads.map(() => [0, 0, 0, 0, 0, 0, 0])
    for (const x of all) { const g = groups[closest(x.l, heads)]; for (let c = 0; c < 3; c++) { g[c] += x.l[c]; g[c + 3] += x.c[c] } g[6]++ }
    heads = heads.map((o, i) => groups[i][6] ? [groups[i][0] / groups[i][6], groups[i][1] / groups[i][6], groups[i][2] / groups[i][6]] : o)
  }
  return groups.map((g, i) => ({ g, l: heads[i][0] })).filter(x => x.g[6]).sort((a, b) => a.l - b.l).map(({ g }) => [g[3], g[4], g[5]].map(v => Math.round(v / g[6])) as RGB)
}
