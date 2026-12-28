import { h } from './dom.ts'
import type { Lay } from './schemes.ts'
import { type Sprite, SPRITES } from './sprites.ts'

export interface Wall { kind: string; stops: string[]; /** A little picture printed over it, and its three colors. */ art?: Sprite; lay?: Lay; ink?: string[] }
const PX = 3
/** The classic 8 by 8 dither pattern, as thresholds from 0 to 1. */
const BAYER = (() => {
  let m = [[0]]
  for (let n = 1; n < 8; n *= 2) m = Array.from({ length: n * 2 }, (_, y) => Array.from({ length: n * 2 }, (_, x) => 4 * m[y % n][x % n] + [[0, 2], [3, 1]][y < n ? 0 : 1][x < n ? 0 : 1]))
  return m.map(r => r.map(v => (v + 0.5) / 64))
})()
const rgb = (c: string) => { const n = parseInt(c.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255] }
const pack = ([r, g, b]: number[]) => (255 << 24) | (Math.round(b) << 16) | (Math.round(g) << 8) | Math.round(r)
const hash = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s) }
function noise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), f = (t: number) => t * t * (3 - 2 * t), u = f(x - i), v = f(y - j)
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v
}
const fog = (x: number, y: number) => noise(x, y) * 0.55 + noise(x * 2.1, y * 2.1) * 0.28 + noise(x * 4.3, y * 4.3) * 0.17
const HEART = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...']

/** The house wallpaper: paint running down from the top, and what has pooled along the bottom. Flat colors and black lines, like the icons. */
function wet(out: Uint32Array, W: number, H: number, s: number[]) {
  // Everything is measured against a usual screen, so the little preview shows the same picture.
  const z = Math.max(0.3, Math.min(1.6, H / 300)), g = new Uint8Array(W * H), set = (x: number, y: number, c: number) => { if (x >= 0 && y >= 0 && x < W && y < H) g[y * W + x] = c }
  /** A shape in one paint, shiny on its left and dark on its right. Whatever is already there gets a black line where they meet. */
  const shape = (x0: number, y0: number, x1: number, y1: number, paint: number, inside: (x: number, y: number) => boolean) => {
    const at = (x: number, y: number) => x >= x0 - 2 && x <= x1 + 2 && inside(x, y)
    for (let y = Math.floor(y0) - 1; y <= y1 + 1; y++) for (let x = Math.floor(x0) - 1; x <= x1 + 1; x++) {
      if (!at(x, y)) { if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) set(x, y, 10); continue }
      const t = Math.max(1, Math.round(2 * z)), edge = !at(x + t, y) || !at(x, y + t)
      set(x, y, edge ? paint + 1 : !at(x - t, y) && at(x - 1, y) && z > 0.5 ? paint + 2 : paint)
    }
  }
  // Drops hang from the top edge, clear of the first column of icons.
  let x = 44 * z, n = 0
  while (x < W + 20 * z) {
    const w = (7 + hash(n, 3) * 7) * z, long = (hash(n, 9) ** 1.7 * 92 + 9) * z, paint = 1, r = Math.round(w / 2), cx = Math.round(x + r), bulb = Math.round(r * (long > 40 * z ? 1.25 : 1)) + 0.4
    shape(cx - bulb, 0, cx + bulb, long + bulb, paint, (X, Y) => Y < 0 || (Y <= long && Math.abs(X - cx) <= r * (long > 40 * z ? 0.72 + 0.28 * Math.max(0, 1 - Y / (12 * z)) : 1)) || (Y <= long + bulb && (X - cx) ** 2 + (Y - long) ** 2 <= bulb ** 2))
    x += w + (hash(n, 5) * 9 + 1) * z; n++
  }
  // A strip along the very top ties them together.
  const lip = (X: number) => (6 + Math.sin(X / (9 * z)) * 1.6) * z
  for (let X = Math.floor(44 * z); X < W; X++) for (let Y = 0; Y < lip(X); Y++) set(X, Y, 1)
  for (let X = Math.floor(44 * z); X < W; X++) for (let Y = 1; Y < 12 * z && Y < H; Y++) if (g[Y * W + X] === 0 && g[(Y - 1) * W + X] === 1) { set(X, Y, 10); break }
  // Pools, the furthest first.
  const pool = (paint: number, high: number, wave: number, lean: number, off: number) => { const top = (X: number) => H - (high + Math.sin(X / (wave * z) + off) * 7 + Math.sin(X / (wave * z * 0.43) + off * 2) * 3 + X / W * lean) * z
    for (let X = 0; X < W; X++) { const t = Math.round(top(X)); for (let Y = Math.max(0, t); Y < H; Y++) set(X, Y, Y === t || Math.round(top(X - 1)) > Y || Math.round(top(X + 1)) > Y ? 10 : Y < t + 4 * z ? paint + 2 : paint) } }
  pool(7, 34, 46, 38, 0.4); pool(4, 20, 38, 24, 2.1); pool(1, 7, 52, 12, 4)
  // Splashes that got away.
  for (const [u, v, r, paint] of [[0.9, 0.52, 6, 4], [0.925, 0.565, 2.5, 4], [0.965, 0.4, 3.5, 7], [0.1, 0.8, 4, 7], [0.13, 0.76, 2, 7], [0.72, 0.62, 3, 1], [0.5, 0.45, 5, 4], [0.53, 0.42, 2, 4], [0.3, 0.6, 4, 1], [0.33, 0.63, 2, 1]]) { const cx = Math.round(u * W), cy = Math.round(v * H), R = Math.round(r * z) + 0.4; shape(cx - R, cy - R, cx + R, cy + R, paint, (X, Y) => (X - cx) ** 2 + (Y - cy) ** 2 <= R * R) }
  for (let i = 0; i < out.length; i++) out[i] = s[g[i]]
}

/** Draws a wallpaper in fat pixels with a handful of colours, the way old screens had to. */
export function paintWall(c: HTMLCanvasElement, wall: Wall, w: number, h: number, px = PX) {
  c.width = Math.max(1, Math.ceil(w / px))
  c.height = Math.max(1, Math.ceil(h / px))
  const ctx = c.getContext('2d')!, img = ctx.createImageData(c.width, c.height), out = new Uint32Array(img.data.buffer), W = c.width, H = c.height
  // A few in-between shades, so the dither has short steps to work with.
  const ramp = (stops: string[], n: number) => Array.from({ length: n }, (_, i) => { const p = (i / (n - 1)) * (stops.length - 1), a = rgb(stops[Math.floor(p)]), b = rgb(stops[Math.min(stops.length - 1, Math.floor(p) + 1)]); return pack(a.map((v, k) => v + (b[k] - v) * (p % 1))) })
  if (wall.kind === 'wet') { wet(out, c.width, c.height, wall.stops.map(v => pack(rgb(v)))); return ctx.putImageData(img, 0, 0) }
  const s = wall.stops, main = ramp(wall.kind === 'meadow' ? s.slice(0, 2) : s, 7), at = Math.min(W, H)
  const pick = (r: number[], v: number, x: number, y: number) => { const p = Math.max(0, Math.min(0.9999, v)) * (r.length - 1), i = Math.floor(p); return r[p - i > BAYER[y & 7][x & 7] ? i + 1 : i] }
  const cloud = wall.kind === 'meadow' ? ramp([s[1], '#ffffff'], 4) : [], far = wall.kind === 'meadow' ? ramp([s[2], s[3]], 5) : [], near = wall.kind === 'meadow' ? ramp([s[3], s[4]], 5) : []
  const solid = s.map(v => pack(rgb(v)))
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v = y / H
    let c = 0
    if (wall.kind === 'meadow') {
      const h1 = 0.62 + Math.sin(u * 5 + 0.6) * 0.055 + Math.sin(u * 11) * 0.012, h2 = 0.78 - Math.sin(u * 3.4 + 0.3) * 0.09
      if (v > h2) c = pick(near, (v - h2) * 3 + noise(x / 5, y / 2) * 0.35, x, y)
      else if (v > h1) c = pick(far, (v - h1) * 4 + noise(x / 8, y / 3) * 0.3, x, y)
      else { const f = fog(x / at * 4, y / at * 8) - 0.44 - Math.abs(v - 0.32) * 0.35; c = f > 0 ? pick(cloud, f * 7, x, y) : pick(main, v * 1.5, x, y) }
    } else if (wall.kind === 'clouds') c = pick(main, v * 0.45 + fog(x / at * 3, y / at * 5) * 0.9 - 0.15, x, y)
    else if (wall.kind === 'liquid') {
      // Light bent through folds: bands that swell and pinch.
      const w = fog(x / at * 2, y / at * 1.3) * 5, t = Math.sin(u * 13 + w * 2.4 + v * 2)
      c = pick(main, 0.18 + fog(x / at * 3, v * 2) * 0.35 + Math.max(0, t - 0.72) * 3.2, x, y)
    } else if (wall.kind === 'ridges') {
      const ridge = (k: number, base: number, high: number) => base - high * Math.abs(((u * k + k * 0.37) % 1) * 2 - 1) - noise(x / 14, k) * 0.03
      const [a, b] = [ridge(3, 0.34, 0.16), ridge(2, 0.62, 0.24)]
      c = v > b ? pick(main, 0.62 + (v - b) * 0.7, x, y) : v > a ? pick(main, 0.36 + (v - a) * 0.6, x, y) : pick(main, v * 0.8, x, y)
      if (v < a && hash(x, y) > 0.9985) c = solid.at(-1)!
    } else if (wall.kind === 'grid') {
      const hz = 0.55
      c = pick(main.slice(0, 5), v < hz ? (v / hz) ** 5 * 0.9 : 0.75 - (v - hz) * 1.2, x, y)
      if (v > hz) {
        const z = 1 / (v - hz + 0.012), lx = Math.abs((((u - 0.5) * z * 1.6) % 1 + 1) % 1 - 0.5), lz = (z * 1.1) % 1
        if (lx > 0.5 - z * 0.0042 || lz < z * 0.012) c = solid.at(-1)!
      } else if (hash(x, y) > 0.998) c = solid.at(-1)!
    } else if (wall.kind === 'hearts') {
      const ty = y % 18, row = Math.floor(y / 18), tx = (x + (row % 2) * 11) % 22
      c = solid[HEART[ty - 5]?.[tx - 7] === '#' ? 2 : x % 44 === 0 && y % 4 < 2 ? 1 : 0]
    } else if (wall.kind === 'grain') c = pick([solid[0], solid[1]], hash(x, y) * 0.55, x, y)
    else c = pick(main, v * 0.82 + u * 0.18, x, y)
    out[y * W + x] = c
  }
  if (wall.art && wall.lay && wall.ink) print(out, W, H, wall.art, wall.lay, wall.ink)
  ctx.putImageData(img, 0, 0)
}
/** Prints the scheme's picture on the paper: scattered, in rows, checked, striped, or once and very large. It's kept faint, so icons still read. */
function print(out: Uint32Array, W: number, H: number, art: Sprite, lay: Lay, ink: string[]) {
  const rows = SPRITES[art].split('/'), pots: Record<string, number[]> = { a: rgb(ink[0]), b: rgb(ink[1]), c: rgb(ink[2]), k: [0, 0, 0], w: [255, 255, 255] }
  const mix = (x: number, y: number, c: number[], k: number) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const i = y * W + x, v = out[i], r = v & 255, g = (v >> 8) & 255, b = (v >> 16) & 255; out[i] = (255 << 24) | (Math.round(b + (c[2] - b) * k) << 16) | (Math.round(g + (c[1] - g) * k) << 8) | Math.round(r + (c[0] - r) * k) }
  const stamp = (X: number, Y: number, z: number, k: number) => rows.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') for (let j = 0; j < z; j++) for (let i = 0; i < z; i++) mix(X + x * z + i, Y + y * z + j, pots[ch], k) }))
  if (lay === 'big') { const z = Math.max(3, Math.floor(Math.min(W, H) / 13)); stamp(Math.round((W - 9 * z) / 2), Math.round((H - 9 * z) / 2), z, 0.26) }
  else if (lay === 'toss') { for (let y = 0; y * 25 < H + 25; y++) for (let x = 0; x * 28 < W + 28; x++) if (hash(x + 3, y + 7) > 0.3) stamp(x * 28 + Math.floor(hash(x, y) * 17) - 8, y * 25 + Math.floor(hash(y, x + 9) * 14) - 7, hash(x + 1, y) > 0.88 ? 2 : 1, 0.4) }
  else if (lay === 'brick') { for (let y = 0; y * 17 < H; y++) for (let x = -1; x * 26 < W; x++) stamp(x * 26 + (y % 2) * 13 + 4, y * 17 + 4, 1, 0.36) }
  else if (lay === 'check') { for (let y = 0; y * 15 < H; y++) for (let x = 0; x * 15 < W; x++) if ((x + y) % 2) { for (let j = 0; j < 15; j++) for (let i = 0; i < 15; i++) mix(x * 15 + i, y * 15 + j, pots.a, 0.16) } else stamp(x * 15 + 3, y * 15 + 3, 1, 0.45) }
  else if (lay === 'stripe') { for (let x = 0; x * 17 < W; x++) if (x % 2) { for (let y = 0; y < H; y++) for (let i = 0; i < 17; i++) mix(x * 17 + i, y, pots.a, i === 0 || i === 16 ? 0.4 : 0.18) } else for (let y = 0; y * 19 < H; y++) stamp(x * 17 + 4, y * 19 + (x % 4 ? 12 : 3), 1, 0.45) }
}

/** Draws someone's own picture as wallpaper. `scale` shrinks everything, for a preview. */
export function paintPicture(c: HTMLCanvasElement, img: ImageBitmap, w: number, h: number, fit: 'tile' | 'center' | 'fill', back: Wall, scale = 1) {
  const d = scale < 1 ? 1 : devicePixelRatio || 1
  c.width = Math.max(1, Math.round(w * d)); c.height = Math.max(1, Math.round(h * d))
  const x = c.getContext('2d')!
  x.fillStyle = back.stops[0]; x.fillRect(0, 0, c.width, c.height)
  x.imageSmoothingQuality = 'high'
  const most = (n: number) => Math.min(1, n * scale * d / Math.max(img.width, img.height)), put = (k: number, X: number, Y: number) => x.drawImage(img, Math.round(X), Math.round(Y), Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k)))
  if (fit === 'fill') { const k = Math.max(c.width / img.width, c.height / img.height); put(k, (c.width - img.width * k) / 2, (c.height - img.height * k) / 2) }
  else if (fit === 'center') { const k = Math.min(1 * scale * d, c.width / img.width, c.height / img.height); put(k, (c.width - img.width * k) / 2, (c.height - img.height * k) / 2) }
  else { const k = most(280), W = Math.max(4, Math.round(img.width * k)), H = Math.max(4, Math.round(img.height * k)); for (let Y = 0; Y < c.height; Y += H) for (let X = 0; X < c.width; X += W) x.drawImage(img, X, Y, W, H) }
}

export interface Picture { image: ImageBitmap; fit: 'tile' | 'center' | 'fill'; back: Wall }
let canvas: HTMLCanvasElement | null = null, now: Wall | Picture | null = null, timer = 0
export function hang(wall: Wall | Picture) {
  now = wall
  if (!canvas) {
    canvas = document.body.insertBefore(h('canvas', { id: 'wall', 'aria-hidden': 'true' }), document.body.firstChild)
    addEventListener('resize', () => { clearTimeout(timer); timer = window.setTimeout(() => now && hang(now), 120) })
  }
  if ('image' in wall) paintPicture(canvas, wall.image, innerWidth, innerHeight, wall.fit, wall.back)
  else paintWall(canvas, wall, innerWidth, innerHeight)
}
