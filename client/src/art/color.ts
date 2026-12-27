import { fill, h, store } from '../dom.ts'
import { RETRO } from '../../../shared/art/retro.ts'
import { pickOne } from './library.ts'
import type { RGB } from '../../../shared/art/doc.ts'

export type HSV = [number, number, number]
export function hsv([r, g, b]: RGB, keep: HSV = [0, 0, 0]): HSV {
  const x = Math.max(r, g, b), n = Math.min(r, g, b), d = x - n
  if (!d) return [keep[0], x ? 0 : keep[1], x / 255]
  const h = x === r ? ((g - b) / d + 6) % 6 : x === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h / 6, d / x, x / 255]
}
export function rgb([h, s, v]: HSV): RGB { const f = (n: number) => { const k = (n + h * 6) % 6; return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255) }; return [f(5), f(3), f(1)] }
export const hex = (c: RGB) => `#${c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`
export const unhex = (s: string): RGB | null => { const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s.trim())?.[1]; if (!m) return null; const f = m.length === 3 ? [...m].map(c => c + c).join('') : m; return [0, 2, 4].map(i => parseInt(f.slice(i, i + 2), 16)) as RGB }

export const PALETTES: Record<string, string> = {
  Everyday: '1b1a1f 4a4a55 8c8c96 c9c9cf ffffff 7a1f1f c8322b ef6a32 f6a823 fbdc5c 2c5e3a 4f9d53 a2cf6e 1d5f73 2f93b8 8fd0e6 2a3480 5561c9 a7a5ee 5f2a78 a553b0 e39ad6 6b3e26 b0774a',
  Skin: '2b1712 45241b 5f3425 7a4630 94593d ad6f4c c4875f d49d76 e2b48f edc9a9 f6dcc4 fdeee0 8a3b34 b85a4c d98272 eea796 6b2f3b a64d5c 3a1f2b 593344 7d5461 a88490 cfb1b3 f0d8d0',
  Landscape: '14213a 24406b 3f6c9c 6fa3c9 a9cde0 e3edea f7d9a8 f2ab6b dc6f4c a34340 20301f 35502b 567739 86a04c b8c26e e2dc9d 3b2c22 5e4632 87694a b0926b d3bd95 6d7278 9aa3a5 ced4d0',
  Night: '05060f 0c1024 161b3d 252c5c 3a3f82 5757a8 7f74c9 ac97e0 d9c4ee f6e8f5 1a0f24 34173f 5c235a 8d3070 c14a7f ec7a8c ffb09a ffdcaa 0b2a33 12505a 1e8082 47b5a4 97dfc0 e1f7df',
  Pastel: 'fbe4e4 f8c8cb f3a7ae fbe3cc f8cfa6 f3b680 fbf4cc f7ea9f efd97a e2f3d6 c5e6b4 a1d291 d3f0ec a9dfd8 7dc8bf d5e6f8 aecff0 84b2e3 e3dcf7 c8bbee a896df f6dbee ecb8da dd92c2',
  ...RETRO,
}
/** The colour wheel: hue round the outside, strength and light in the square. */
export class ColorBox {
  readonly el: HTMLElement
  now: HSV
  back: RGB
  private wheel = h('canvas', { class: 'wheel', width: 300, height: 300, role: 'img', 'aria-label': 'Color wheel' })
  private code = h('input', { type: 'text', 'aria-label': 'Color code', maxlength: '7', spellcheck: 'false' })
  private pair = h('button', { type: 'button', class: 'now', title: 'Swap colors (X)', onclick: () => this.swap() }, h('i'), h('i'))
  private dials: HTMLInputElement[]
  private recent = h('div', { class: 'wells', role: 'group', 'aria-label': 'Recent colors' })
  private wells = h('div', { class: 'wells', role: 'group', 'aria-label': 'Palette' })
  private ring: HTMLCanvasElement | null = null
  private name = store.get('art-palette') ?? 'Everyday'
  private onpick: () => void

  constructor(onpick: () => void) {
    this.onpick = onpick
    const was = unhex(store.get('art-color') ?? '') ?? [32, 60, 140]
    this.now = hsv(was)
    this.back = [255, 255, 255]
    this.dials = ['Hue', 'Saturation', 'Brightness'].map((n, i) => h('input', { type: 'range', min: '0', max: i ? '100' : '360', 'aria-label': n, title: n, oninput: () => { this.now = this.dials.map((d, j) => +d.value / (j ? 100 : 360)) as HSV; if (this.now[0] >= 1) this.now[0] = 0.9999; this.paint() }, onchange: () => this.done() }))
    let part: 'ring' | 'square' | null = null
    const at = (e: PointerEvent, first = false) => {
      const b = this.wheel.getBoundingClientRect(), x = (e.clientX - b.x) / b.width * 2 - 1, y = (e.clientY - b.y) / b.height * 2 - 1, q = 0.52
      if (first) part = Math.hypot(x, y) > 0.76 ? 'ring' : 'square'
      if (part === 'ring') this.now[0] = ((Math.atan2(y, x) / 6.283185307) + 1) % 1
      else if (part) { this.now[1] = Math.max(0, Math.min(1, (x + q) / (2 * q))); this.now[2] = Math.max(0, Math.min(1, 1 - (y + q) / (2 * q))) }
      this.paint()
    }
    this.wheel.addEventListener('pointerdown', e => { this.wheel.setPointerCapture(e.pointerId); at(e, true) })
    this.wheel.addEventListener('pointermove', e => { if (part) at(e) })
    for (const t of ['pointerup', 'pointercancel'] as const) this.wheel.addEventListener(t, () => { if (part) { part = null; this.done() } })
    this.code.addEventListener('change', () => { const c = unhex(this.code.value); if (c) this.set(c); else this.paint() })
    const names = h('div', { class: 'palettes' }, pickOne('Palette', this.name, Object.keys(PALETTES).map(n => [n, n]), n => { this.name = n; store.set('art-palette', n); this.palette() }))
    this.el = h('div', { class: 'colorbox' }, h('div', { class: 'pick' }, this.wheel, h('div', { class: 'mixers' }, h('div', { class: 'row' }, this.pair, this.code), this.dials, this.recent)), this.wells, names)
    this.palette()
    this.paint()
  }
  get rgb() { return rgb(this.now) }
  set(c: RGB, quiet = false) { this.now = hsv(c, this.now); this.paint(); if (!quiet) this.done() }
  swap() { const c = this.rgb; this.now = hsv(this.back, this.now); this.back = c; this.paint(); this.onpick() }
  private done() { store.set('art-color', hex(this.rgb)); this.onpick() }
  private well = (c: string) => h('button', { type: 'button', class: 'swatch', style: `--c:#${c}`, title: `#${c}`, 'aria-label': `#${c}`, onclick: () => this.set(unhex(c)!) })
  /** Shows a set of colors from somewhere else in the palette. */
  bring(l: RGB[]) { this.wells.style.setProperty('--n', '12'); fill(this.wells, l.map(c => this.well(hex(c).slice(1)))) }
  private palette() { const l = (PALETTES[this.name] ?? PALETTES.Everyday).split(' '); this.wells.style.setProperty('--n', String(l.length < 12 ? l.length : l.length === 16 ? 8 : 12)); fill(this.wells, l.map(this.well)) }
  /** Call when a colour is actually used, so it's kept among the recent ones. */
  used() {
    const c = hex(this.rgb).slice(1), old = (store.get('art-recent') ?? '').split(' ').filter(Boolean)
    if (old[0] === c) return
    store.set('art-recent', [c, ...old.filter(x => x !== c)].slice(0, 8).join(' '))
    this.recents()
  }
  private recents() { fill(this.recent, (store.get('art-recent') ?? '').split(' ').filter(Boolean).map(this.well)) }
  paint() {
    const c = this.wheel.getContext('2d')!, R = 150, [hue, s, v] = this.now
    if (!this.ring) {
      this.ring = h('canvas', { width: 300, height: 300 })
      const x = this.ring.getContext('2d')!, g = x.createConicGradient(0, R, R)
      for (let i = 0; i <= 12; i++) g.addColorStop(i / 12, `hsl(${i * 30} 100% 50%)`)
      x.fillStyle = g
      x.beginPath(); x.arc(R, R, 149, 0, 7); x.arc(R, R, 118, 0, 7, true); x.fill()
      this.recents()
    }
    c.clearRect(0, 0, 300, 300)
    c.drawImage(this.ring, 0, 0)
    const q = 78, a = c.createLinearGradient(R - q, 0, R + q, 0), b = c.createLinearGradient(0, R - q, 0, R + q)
    a.addColorStop(0, '#fff'); a.addColorStop(1, `hsl(${hue * 360} 100% 50%)`); b.addColorStop(0, 'transparent'); b.addColorStop(1, '#000')
    c.fillStyle = a; c.fillRect(R - q, R - q, q * 2, q * 2); c.fillStyle = b; c.fillRect(R - q, R - q, q * 2, q * 2)
    const dot = (x: number, y: number) => { c.lineWidth = 5; c.strokeStyle = '#000'; c.beginPath(); c.arc(x, y, 10, 0, 7); c.stroke(); c.lineWidth = 3; c.strokeStyle = '#fff'; c.stroke() }
    dot(R + Math.cos(hue * 6.283185) * 133, R + Math.sin(hue * 6.283185) * 133)
    dot(R - q + s * q * 2, R + q - v * q * 2)
    this.pair.style.cssText = `--f:${hex(this.rgb)};--b:${hex(this.back)}`
    if (document.activeElement !== this.code) this.code.value = hex(this.rgb)
    this.dials.forEach((d, i) => { d.value = String(Math.round(this.now[i] * (i ? 100 : 360))) })
  }
}
