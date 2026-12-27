/**
 * Browsers may round Math.sin and friends differently in the last digit. These use only + - * / and square roots,
 * which every machine works out identically, so one brush stroke gives the same pixels everywhere.
 */
export const PI = 3.141592653589793
export const hypot = (x: number, y: number) => Math.sqrt(x * x + y * y)
const HALF = PI / 2
const s0 = (x: number) => { const q = x * x; return x * (1 - q / 6 * (1 - q / 20 * (1 - q / 42 * (1 - q / 72 * (1 - q / 110))))) }
const c0 = (x: number) => { const q = x * x; return 1 - q / 2 * (1 - q / 12 * (1 - q / 30 * (1 - q / 56 * (1 - q / 90 * (1 - q / 132))))) }
export function sin(x: number) {
  const k = Math.floor(x / HALF + 0.5), r = x - k * HALF, n = ((k % 4) + 4) % 4
  return n === 0 ? s0(r) : n === 1 ? c0(r) : n === 2 ? -s0(r) : -c0(r)
}
export const cos = (x: number) => sin(x + HALF)
function atan(t: number): number {
  if (t < 0) return -atan(-t)
  if (t > 1) return HALF - atan(1 / t)
  // Halving the angle twice leaves a short, quick series.
  let k = 1
  for (let i = 0; i < 2; i++) { t = t / (1 + Math.sqrt(1 + t * t)); k *= 2 }
  const q = t * t
  return k * t * (1 - q * (1 / 3 - q * (1 / 5 - q * (1 / 7 - q * (1 / 9 - q * (1 / 11 - q / 13))))))
}
export function atan2(y: number, x: number) {
  if (!x) return y > 0 ? HALF : y < 0 ? -HALF : 0
  const a = atan(y / x)
  return x > 0 ? a : y < 0 ? a - PI : a + PI
}
