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
const C = [0.7684, 0.9677, 0.98, 0.98, 0.6322, 0.2886, 0.1257, 0.0563], M = [0.8201, 0.98, 0.3079, 0.0322, 0.0439, 0.6817, 0.9142, 0.9635], Y = [0.02, 0.02, 0.22, 0.97, 0.98, 0.97, 0.96, 0.97]
const R = [0.0305, 0.0255, 0.012, 0.012, 0.0243, 0.6151, 0.9684, 0.9737], G = [0.02, 0.03, 0.4, 0.96, 0.75, 0.25, 0.1, 0.06], B = [0.78, 0.97, 0.42, 0.21, 0.04, 0.03, 0.04, 0.05]
/** How the eye turns the eight bands into red, green and blue, under daylight. */
const EYE = [
  [0.03433, 0.03331, -0.16664, -0.32352, 0.13507, 0.72001, 0.47744, 0.09],
  [-0.02949, -0.05251, 0.13552, 0.48285, 0.42475, 0.0823, -0.0344, -0.00902],
  [0.23022, 0.7219, 0.17555, -0.03608, -0.05929, -0.02617, -0.00545, -0.00068],
]
/** One colour ready for mixing: eight K/S values, three leftovers the eight bands can't hold, and its tinting strength. */
export type Mix = Float64Array
export const jar = (): Mix => new Float64Array(N + 4)
export function squeeze(m: Mix, red: number, green: number, blue: number): Mix {
  const r = red * red / 65025, g = green * green / 65025, b = blue * blue / 65025, w = Math.min(r, g, b)
  let x = r - w, y = g - w, z = b - w
  const c = Math.min(y, z); y -= c; z -= c
  const p = Math.min(x, z); x -= p; z -= p
  const q = Math.min(x, y); x -= q; y -= q
  let er = r, eg = g, eb = b
  for (let i = 0; i < N; i++) {
    let v = w * 0.98 + c * C[i] + p * M[i] + q * Y[i] + x * R[i] + y * G[i] + z * B[i]
    if (v < 0.02) v = 0.02
    er -= v * EYE[0][i]; eg -= v * EYE[1][i]; eb -= v * EYE[2][i]
    m[i] = (1 - v) * (1 - v) / (2 * v)
  }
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
  for (let i = 0; i < N; i++) {
    const q = a[i] * s + b[i] * t, v = 1 + q - Math.sqrt(q * q + 2 * q)
    r += v * EYE[0][i]; g += v * EYE[1][i]; bl += v * EYE[2][i]
  }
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
