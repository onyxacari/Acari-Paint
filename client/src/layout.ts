/** Where windows go, worked out in plain numbers so it can be tested without a screen. */
export interface Slot { x: number; y: number; w: number; h: number }

const cuts = (from: number, size: number, n: number) => Array.from({ length: n + 1 }, (_, i) => from + Math.round(size * i / n))
/**
 * Shares the desktop out so nothing overlaps and nothing is left over. The first window is the main one.
 * `left` is kept clear for icons, and `side` is the least width the windows beside the main one need.
 */
export function tiles(n: number, W: number, H: number, left = 0, side = 0): Slot[] {
  const A = W - left
  if (n < 1) return []
  if (n === 1) return [{ x: left, y: 0, w: A, h: H }]
  if (n <= 4) {
    if (A >= H * 1.1 && A - side >= side) {
      const w = Math.min(A - side, Math.round(A * 0.64)), ys = cuts(0, H, n - 1)
      return [{ x: left, y: 0, w, h: H }, ...ys.slice(1).map((y, i) => ({ x: left + w, y: ys[i], w: A - w, h: y - ys[i] }))]
    }
    const h = Math.round(H * 0.6), xs = cuts(left, A, n - 1)
    return [{ x: left, y: 0, w: A, h }, ...xs.slice(1).map((x, i) => ({ x: xs[i], y: h, w: x - xs[i], h: H - h }))]
  }
  const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt(n * A / H / 1.2)))), rows = Math.ceil(n / cols), ys = cuts(0, H, rows)
  return Array.from({ length: n }, (_, i) => {
    const r = Math.floor(i / cols), xs = cuts(left, A, r === rows - 1 ? n - r * cols : cols), c = i % cols
    return { x: xs[c], y: ys[r], w: xs[c + 1] - xs[c], h: ys[r + 1] - ys[r] }
  })
}
/** Each window a step down and right of the last, so every title bar can be reached. */
export function cascade(n: number, W: number, H: number, step: number, left = 0): Slot[] {
  const A = W - left, w = Math.round(A * 0.68), h = Math.round(H * 0.72), fits = Math.max(1, Math.min(Math.floor((H - h) / step), Math.floor((A - w) / step)) + 1)
  return Array.from({ length: n }, (_, i) => ({ x: left + (i % fits) * step, y: (i % fits) * step, w, h }))
}
/** Pulls a moving window onto the edges of the desktop and of its neighbours, or else onto a grid. */
export function snapped(b: Slot, near: Slot[], W: number, H: number, reach: number, grid: number): { x: number; y: number } {
  const pull = (at: number, size: number, lines: number[]) => {
    let best = reach + 1, to = Math.round(at / grid) * grid
    for (const l of lines) for (const v of [l, l - size]) { const d = Math.abs(v - at); if (d < best) { best = d; to = v } }
    return to
  }
  const beside = (a: number, as: number, c: number, cs: number) => a < c + cs + reach && c < a + as + reach
  return {
    x: pull(b.x, b.w, [0, W, ...near.filter(o => beside(b.y, b.h, o.y, o.h)).flatMap(o => [o.x, o.x + o.w])]),
    y: pull(b.y, b.h, [0, H, ...near.filter(o => beside(b.x, b.w, o.x, o.w)).flatMap(o => [o.y, o.y + o.h])]),
  }
}
/** Brings a window back inside a desktop that has changed size, shrinking it only if it has to. */
export function inside(b: Slot, W: number, H: number): Slot {
  const w = Math.min(b.w, W), h = Math.min(b.h, H)
  return { x: Math.max(0, Math.min(W - w, b.x)), y: Math.max(0, Math.min(H - h, b.y)), w, h }
}
