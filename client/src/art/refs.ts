import { trouble } from '../manner.ts'
import { fill, h, toast } from '../dom.ts'
import type { RGB } from '../../../shared/art/doc.ts'
import { hex } from './color.ts'
import { floater } from './float.ts'
import { act, check, dial, pickOne } from './library.ts'
import { type Mode, type Study, colorsIn, studied } from './look.ts'
import { shelf } from './shelf.ts'

interface Kept { pic: Blob | null; study: Study; flip: boolean; live: boolean }
export interface RefHost {
  floor: HTMLElement
  id: string
  /** The painting itself, for a window that watches it. */
  canvas(): HTMLCanvasElement
  pick(c: RGB): void
  palette(l: RGB[]): void
}
const MODES: [Mode, string][] = [['color', 'Full color'], ['gray', 'Grayscale'], ['poster', 'Posterize'], ['values', 'Values only']]

/** Windows that hold pictures to look at while you paint. */
export function references(o: RefHost) {
  const open = new Map<number, { key(): string; refresh(): void; put(f: Blob): Promise<void>; el: HTMLElement; close(): void }>()
  let next = 1, over = false

  function add(n: number, k: Kept) {
    next = Math.max(next, n + 1)
    const view = h('canvas', { class: 'refview', tabindex: '0', role: 'img', 'aria-label': 'Reference picture. Click to pick a color.' }), wells = h('div', { class: 'wells', role: 'group', 'aria-label': 'Colors in view' }), more = h('div', { class: 'refdials' })
    let raw: ImageData | null = null, shown: HTMLCanvasElement | null = null, cam = { x: 0, y: 0, z: 0 }, late = 0, colors: RGB[] = [], swatching = 0, dead = false
    const store = () => { late = 0; void shelf.keep(o.id, `ref${n}`, k).catch(() => {}) }, keep = () => { clearTimeout(late); late = window.setTimeout(store, 500) }
    function take(src: CanvasImageSource, w: number, H: number) {
      const s = Math.min(1, 1100 / Math.max(w, H)), c = h('canvas', { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(H * s)) }), x = c.getContext('2d', { willReadFrequently: true })!
      x.imageSmoothingQuality = 'high'
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height)
      x.drawImage(src, 0, 0, c.width, c.height)
      raw = x.getImageData(0, 0, c.width, c.height)
    }
    function work() {
      if (!raw) return
      const plain = k.study.mode === 'color' && !k.study.even && !k.study.blur, px = plain ? raw.data : studied(raw.data, raw.width, raw.height, k.study), was = shown
      shown = h('canvas', { width: raw.width, height: raw.height })
      shown.getContext('2d')!.putImageData(new ImageData(px as Uint8ClampedArray<ArrayBuffer>, raw.width, raw.height), 0, 0)
      if (!was || was.width !== shown.width || was.height !== shown.height) cam.z = 0
      draw()
    }
    let soon = 0
    const later = () => { clearTimeout(soon); soon = window.setTimeout(work, 60); keep() }
    function draw() {
      const d = devicePixelRatio || 1, W = Math.max(1, Math.round(view.clientWidth * d)), H = Math.max(1, Math.round(view.clientHeight * d)), x = view.getContext('2d')!
      if (view.width !== W || view.height !== H) { view.width = W; view.height = H }
      x.fillStyle = '#6f6f73'; x.fillRect(0, 0, W, H)
      if (!shown) return
      if (!cam.z) { cam = { z: Math.min(W / shown.width, H / shown.height), x: shown.width / 2, y: shown.height / 2 } }
      x.setTransform(k.flip ? -cam.z : cam.z, 0, 0, cam.z, W / 2 + (k.flip ? cam.x : -cam.x) * cam.z, H / 2 - cam.y * cam.z)
      x.imageSmoothingEnabled = cam.z < 3
      x.drawImage(shown, 0, 0)
      x.setTransform(1, 0, 0, 1, 0, 0)
      clearTimeout(swatching)
      swatching = window.setTimeout(swatches, 140)
    }
    const spot = (e: { clientX: number; clientY: number }) => { const b = view.getBoundingClientRect(), d = view.width / b.width, X = (e.clientX - b.x) * d - view.width / 2, Y = (e.clientY - b.y) * d - view.height / 2; return { x: cam.x + (k.flip ? -X : X) / cam.z, y: cam.y + Y / cam.z } }
    /** The palette follows whatever part of the picture is in the window. */
    function swatches() {
      if (!shown || dead) return
      const w = view.width / cam.z / 2, H = view.height / cam.z / 2, x0 = Math.max(0, Math.floor(cam.x - w)), y0 = Math.max(0, Math.floor(cam.y - H)), x1 = Math.min(shown.width, Math.ceil(cam.x + w)), y1 = Math.min(shown.height, Math.ceil(cam.y + H))
      if (x1 <= x0 || y1 <= y0) return
      colors = colorsIn(shown.getContext('2d')!.getImageData(x0, y0, x1 - x0, y1 - y0).data, 10)
      fill(wells, colors.map(c => h('button', { type: 'button', class: 'swatch', style: `--c:${hex(c)}`, title: hex(c), 'aria-label': hex(c), onclick: () => o.pick(c) })))
    }
    const fingers = new Map<number, { x: number; y: number }>()
    let went = 0
    view.addEventListener('pointerdown', e => { view.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (fingers.size === 1) went = 0 })
    view.addEventListener('pointermove', e => {
      const was = fingers.get(e.pointerId)
      if (!was) return
      const d = devicePixelRatio || 1, other = [...fingers].find(([i]) => i !== e.pointerId)?.[1], dx = e.clientX - was.x, dy = e.clientY - was.y
      went += Math.abs(dx) + Math.abs(dy)
      if (went < 5) return
      if (other) cam.z *= Math.hypot(e.clientX - other.x, e.clientY - other.y) / Math.max(1, Math.hypot(was.x - other.x, was.y - other.y))
      const s = d / cam.z / (other ? 2 : 1)
      cam.x -= (k.flip ? -dx : dx) * s; cam.y -= dy * s
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      draw()
    })
    for (const t of ['pointerup', 'pointercancel'] as const) view.addEventListener(t, e => {
      if (!fingers.delete(e.pointerId) || went >= 5 || t === 'pointercancel' || !shown) return
      const p = spot(e), x = Math.floor(p.x), y = Math.floor(p.y)
      if (x < 0 || y < 0 || x >= shown.width || y >= shown.height) return
      const c = shown.getContext('2d')!.getImageData(x, y, 1, 1).data
      o.pick([c[0], c[1], c[2]])
    })
    view.addEventListener('wheel', e => { e.preventDefault(); const a = spot(e); cam.z = Math.max(0.05, Math.min(30, cam.z * Math.exp(-e.deltaY * 0.0015))); const b = spot(e); cam.x += a.x - b.x; cam.y += a.y - b.y; draw() }, { passive: false })
    const put = async (f: Blob) => {
      try { const b = await createImageBitmap(f); if (dead) return b.close(); take(b, b.width, b.height); b.close(); k.live = false; k.pic = f; bars(); work(); keep() } catch { toast(trouble('badpic')) }
    }
    const browse = () => { const i = h('input', { type: 'file', accept: 'image/*' }); i.onchange = () => { const f = i.files?.[0]; if (f) void put(f) }; i.click() }
    function bars() {
      const s = k.study
      fill(more, h('div', { class: 'row tight' }, pickOne('How to show it', s.mode, MODES, v => { s.mode = v as Mode; bars(); later() }), h('button', { type: 'button', class: 'btn', onclick: browse }, 'Open...'), act('Flip', () => { k.flip = !k.flip; draw(); keep() }), act('Fit', () => { cam.z = 0; draw() })),
        (s.mode === 'poster' || s.mode === 'values') && dial('Levels', 2, 12, s.levels, v => { s.levels = Math.round(v); later() }, v => String(Math.round(v))),
        dial('Even light', 0, 100, s.even, v => { s.even = v; later() }, v => `${v}%`), dial('Blur', 0, 40, s.blur, v => { s.blur = v; later() }),
        h('div', { class: 'row tight' }, check('Watch my canvas', k.live, v => { k.live = v; if (v) { refresh() } else if (k.pic) void put(k.pic); keep() }), act('Use These Colors', () => { if (colors.length) o.palette(colors) })))
      w.title(k.live ? 'My Canvas' : 'Reference')
    }
    function refresh() { if (!k.live) return; const c = o.canvas(); take(c, c.width, c.height); work() }
    const w = floater('ref', 'Reference', { x: 244 + n % 5 * 26, y: 14 + n % 5 * 26, w: 270, h: 360 }, () => { api.close(); open.delete(n); void shelf.keep(o.id, `ref${n}`, null).catch(() => {}) }, view, wells, more)
    const seen = new ResizeObserver(() => draw())
    seen.observe(view)
    w.el.addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); e.stopPropagation() } })
    w.el.addEventListener('drop', e => { const f = e.dataTransfer?.files[0]; if (f) { e.preventDefault(); e.stopPropagation(); void put(f) } })
    const api = { key: () => (k.live ? 'live' : 'still'), refresh, put, el: w.el, close() { dead = true; if (late) { clearTimeout(late); store() } clearTimeout(soon); clearTimeout(swatching); seen.disconnect(); w.close() } }
    open.set(n, api)
    o.floor.append(w.el)
    bars()
    if (k.live) refresh()
    else if (k.pic) void put(k.pic)
    return api
  }
  const fresh = (over: Partial<Kept> = {}): Kept => ({ pic: null, study: { mode: 'color', levels: 5, even: 0, blur: 0 }, flip: false, live: false, ...over })
  void shelf.kept(o.id).then(l => { if (!over) for (const [key, v] of l) { const n = +/^ref(\d+)$/.exec(key)?.[1]! || 0; if (n && !open.has(n)) add(n, v as Kept) } }).catch(() => {})
  let wait = 0
  return {
    /** A new window. With no picture it opens watching the canvas, ready to be given one. */
    open(pic?: Blob) { const n = next, k = fresh(pic ? { pic } : { live: true }); add(n, k); void shelf.keep(o.id, `ref${n}`, k).catch(() => {}) },
    get any() { return open.size > 0 },
    /** The window under the pointer, if it should have a pasted picture. */
    under: () => [...open.values()].find(w => w.el.matches(':hover') || w.el.contains(document.activeElement)),
    changed() { clearTimeout(wait); wait = window.setTimeout(() => { for (const w of open.values()) w.refresh() }, 250) },
    close() { over = true; clearTimeout(wait); for (const w of open.values()) w.close(); open.clear() },
  }
}
