import type { RGB } from './doc.ts'

/**
 * Mixes colours the way paint does (Kubelka-Munk theory). Light averages: blue and yellow light make grey.
 * Paint absorbs: each pigment takes some wavelengths away, and the only light that blue and yellow paint
 * both leave alone is green.
 *
 * Every colour is turned into how much it reflects in eight bands from violet to red. Absorption over
 * scattering, K/S = (1-R)^2 / 2R, is what adds up when pigments are stirred together, so that is what gets
 * averaged before turning the mixture back into a colour. Only + - * / and square roots, so every device agrees.
 */
const N = 8
/** One colour ready for mixing: eight K/S values, three leftovers the eight bands can't hold, and its tinting strength. */
export type Mix = Float64Array
export const jar = (): Mix => new Float64Array(N + 4)
export function squeeze(m: Mix, red: number, green: number, blue: number): Mix {
  const r = red * red / 65025, g = green * green / 65025, b = blue * blue / 65025, w = Math.min(r, g, b)
  let x = r - w, y = g - w, z = b - w
  const c = Math.min(y, z); y -= c; z -= c
  const p = Math.min(x, z); x -= p; z -= p
  const q = Math.min(x, y); x -= q; y -= q
  // The six pigments and the eye's three curves, band by band. Written out because this runs for every pixel of every
  // dab, and a loop over tables takes about twice as long.
  const w98 = w * 0.98
  let er = r, eg = g, eb = b, v = 0
  v = w98 + c * 0.7684 + p * 0.8201 + q * 0.02 + x * 0.0305 + y * 0.02 + z * 0.78; if (v < 0.02) v = 0.02
  er -= v * 0.03433; eg -= v * -0.02949; eb -= v * 0.23022; m[0] = (1 - v) * (1 - v) / (2 * v)
  v = w98 + c * 0.9677 + p * 0.98 + q * 0.02 + x * 0.0255 + y * 0.03 + z * 0.97; if (v < 0.02) v = 0.02
  er -= v * 0.03331; eg -= v * -0.05251; eb -= v * 0.7219; m[1] = (1 - v) * (1 - v) / (2 * v)
  v = w98 + c * 0.98 + p * 0.3079 + q * 0.22 + x * 0.012 + y * 0.4 + z * 0.42; if (v < 0.02) v = 0.02
  er -= v * -0.16664; eg -= v * 0.13552; eb -= v * 0.17555; m[2] = (1 - v) * (1 - v) / (2 * v)
  v = w98 + c * 0.98 + p * 0.0322 + q * 0.97 + x * 0.012 + y * 0.96 + z * 0.21; if (v < 0.02) v = 0.02
  er -= v * -0.32352; eg -= v * 0.48285; eb -= v * -0.03608; m[3] = (1 - v) * (1 - v) / (2 * v)
  v = w98 + c * 0.6322 + p * 0.0439 + q * 0.98 + x * 0.0243 + y * 0.75 + z * 0.04; if (v < 0.02) v = 0.02
  er -= v * 0.13507; eg -= v * 0.42475; eb -= v * -0.05929; m[4] = (1 - v) * (1 - v) / (2 * v)
  v = w98 + c * 0.2886 + p * 0.6817 + q * 0.97 + x * 0.6151 + y * 0.25 + z * 0.03; if (v < 0.02) v = 0.02
  er -= v * 0.72001; eg -= v * 0.0823; eb -= v * -0.02617; m[5] = (1 - v) * (1 - v) / (2 * v)
  v = w98 + c * 0.1257 + p * 0.9142 + q * 0.96 + x * 0.9684 + y * 0.1 + z * 0.04; if (v < 0.02) v = 0.02
  er -= v * 0.47744; eg -= v * -0.0344; eb -= v * -0.00545; m[6] = (1 - v) * (1 - v) / (2 * v)
  v = w98 + c * 0.0563 + p * 0.9635 + q * 0.97 + x * 0.9737 + y * 0.06 + z * 0.05; if (v < 0.02) v = 0.02
  er -= v * 0.09; eg -= v * -0.00902; eb -= v * -0.00068; m[7] = (1 - v) * (1 - v) / (2 * v)
  m[N] = er; m[N + 1] = eg; m[N + 2] = eb
  m[N + 3] = Math.sqrt(0.02 + 0.3 * r + 0.59 * g + 0.11 * b)
  return m
}
/** The colour of `a` with a share `k` of `b` stirred in, left in `stirred`. */
export const stirred = new Float64Array(3)
export function stir(a: Mix, b: Mix, k: number) {
  // Dark pigments are strong, so without this a drop of black would swallow everything.
  const wa = (1 - k) * a[N + 3], wb = k * b[N + 3], t = wb / (wa + wb), s = 1 - t
  let r = a[N] * s + b[N] * t, g = a[N + 1] * s + b[N + 1] * t, bl = a[N + 2] * s + b[N + 2] * t
  let o = 0, v = 0
  o = a[0] * s + b[0] * t; v = 1 + o - Math.sqrt(o * o + 2 * o); r += v * 0.03433; g += v * -0.02949; bl += v * 0.23022
  o = a[1] * s + b[1] * t; v = 1 + o - Math.sqrt(o * o + 2 * o); r += v * 0.03331; g += v * -0.05251; bl += v * 0.7219
  o = a[2] * s + b[2] * t; v = 1 + o - Math.sqrt(o * o + 2 * o); r += v * -0.16664; g += v * 0.13552; bl += v * 0.17555
  o = a[3] * s + b[3] * t; v = 1 + o - Math.sqrt(o * o + 2 * o); r += v * -0.32352; g += v * 0.48285; bl += v * -0.03608
  o = a[4] * s + b[4] * t; v = 1 + o - Math.sqrt(o * o + 2 * o); r += v * 0.13507; g += v * 0.42475; bl += v * -0.05929
  o = a[5] * s + b[5] * t; v = 1 + o - Math.sqrt(o * o + 2 * o); r += v * 0.72001; g += v * 0.0823; bl += v * -0.02617
  o = a[6] * s + b[6] * t; v = 1 + o - Math.sqrt(o * o + 2 * o); r += v * 0.47744; g += v * -0.0344; bl += v * -0.00545
  o = a[7] * s + b[7] * t; v = 1 + o - Math.sqrt(o * o + 2 * o); r += v * 0.09; g += v * -0.00902; bl += v * -0.00068
  stirred[0] = r <= 0 ? 0 : r >= 1 ? 255 : Math.sqrt(r) * 255
  stirred[1] = g <= 0 ? 0 : g >= 1 ? 255 : Math.sqrt(g) * 255
  stirred[2] = bl <= 0 ? 0 : bl >= 1 ? 255 : Math.sqrt(bl) * 255
}
const one = jar(), two = jar()
export function blendPaint(a: RGB, b: RGB, k: number): RGB {
  if (k <= 0) return a
  if (k >= 1) return b
  stir(squeeze(one, a[0], a[1], a[2]), squeeze(two, b[0], b[1], b[2]), k)
  return [stirred[0], stirred[1], stirred[2]]
}
