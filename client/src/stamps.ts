import { oops, say, trouble } from './manner.ts'
import { type Packed, STAMP_AREA, STAMP_SIDE, cutPaper, inked, packStamp } from '../../shared/art/retro.ts'
import { shelf } from './art/shelf.ts'
import { fill, h, modal, toast } from './dom.ts'
import { dropMenu } from './menubar.ts'

/** A doodle kept for reuse, with everything around it see-through. */
export interface Stamp { key: string; name: string; w: number; h: number; px: Uint8ClampedArray; at: number }
const HOME = '~stamps', LARGEST = 512

// A few to start with, one letter a pixel.
const INK: Record<string, number[]> = { k: [0, 0, 0], r: [224, 40, 60], p: [255, 150, 170], y: [255, 214, 60], o: [235, 140, 30], w: [255, 255, 255], g: [60, 170, 80], b: [70, 130, 230] }
const STARTERS: [string, string][] = [
  ['Heart', '..kkk...kkk..|.krrrk.krrrk.|krpprrkrrrrrk|krprrrrrrrrrk|krrrrrrrrrrrk|krrrrrrrrrrrk|.krrrrrrrrrk.|..krrrrrrrk..|...krrrrrk...|....krrrk....|.....krk.....|......k......'],
  ['Star', '......k......|.....kyk.....|.....kyk.....|....kyyyk....|kkkkkyyykkkkk|kyyyyyyyyyyyk|.kyyyyyyyyyk.|..kyyyyyyyk..|..kyyyyyyyk..|..kyyykyyyk..|.kyyokkkoyyk.|.kyokk.kkoyk.|.kkk.....kkk.'],
  ['Smile', '....kkkkk....|..kkyyyyykk..|.kyyyyyyyyyk.|.kyyyyyyyyyk.|kyyykyyykyyyk|kyyykyyykyyyk|kyyyyyyyyyyyk|kyyyyyyyyyyyk|kyykyyyyykyyk|.kyykkkkkyyk.|.kyyyyyyyyyk.|..kkyyyyykk..|....kkkkk....'],
  ['Flower', '....kkk.....|..kkpppkk...|.kppkpkppk..|.kpppypppk..|kpkpyyypkpk.|kpppyyypppk.|kpkpyyypkpk.|.kpppypppk..|.kppkpkppk..|..kkpppkk...|....kgk.kkk.|.kk.kgkkggk.|kggkkgkggk..|.kggkgkkk...|..kkkgk.....|....kgk.....'],
  ['Arrow', '......kk.....|......krk....|......krrk...|kkkkkkkrrrk..|krrrrrrrrrrk.|krrrrrrrrrrrk|krrrrrrrrrrk.|kkkkkkkrrrk..|......krrk...|......krk....|......kk.....'],
]
const starters = (): Stamp[] => STARTERS.map(([name, art], n) => {
  const rows = art.split('|'), w = rows[0].length, px = new Uint8ClampedArray(w * rows.length * 4)
  rows.forEach((r, y) => { for (let x = 0; x < w; x++) { const c = INK[r[x]]; if (c) px.set([...c, 255], (y * w + x) * 4) } })
  return { key: `starter-${n}`, name, w, h: rows.length, px, at: 0 }
})

let mine: Promise<Stamp[]> | null = null
const load = () => mine ??= shelf.kept(HOME).then(l => l.map(([key, v]) => ({ ...(v as Omit<Stamp, 'key'>), key })).sort((a, b) => b.at - a.at)).catch(() => [])
const changed = () => dispatchEvent(new Event('wp-stamps'))
export const stamps = {
  async all() { return [...await load(), ...starters()] },
  async remove(s: Stamp) { const l = await load(); l.splice(l.indexOf(s), 1); await shelf.keep(HOME, s.key, null).catch(() => {}); changed() },
  async rename(s: Stamp, name: string) { s.name = name; const { key, ...rest } = s; await shelf.keep(HOME, key, rest).catch(() => {}); changed() },
  /** Trims a picture to what's in it and keeps it. `paper` also clears white around the outside. Null if there was nothing there. */
  async add(name: string, px: Uint8ClampedArray, w: number, H: number, paper = false): Promise<Stamp | null> {
    if (paper) cutPaper(px, w, H)
    const b = inked(px, w, H)
    if (!b) return null
    const bw = b.x1 - b.x0, bh = b.y1 - b.y0, k = Math.min(1, LARGEST / Math.max(bw, bh)), a = canvasOf(px, w, H), c = h('canvas', { width: Math.max(1, Math.round(bw * k)), height: Math.max(1, Math.round(bh * k)) }), x = c.getContext('2d', { willReadFrequently: true })!
    x.imageSmoothingQuality = 'high'
    x.drawImage(a, b.x0, b.y0, bw, bh, 0, 0, c.width, c.height)
    const s: Stamp = { key: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, w: c.width, h: c.height, px: x.getImageData(0, 0, c.width, c.height).data, at: Date.now() }, { key, ...rest } = s
    try { await shelf.keep(HOME, key, rest) } catch { toast(oops('There’s no room left to keep that stamp. It works until you close this page.')) }
    ;(await load()).unshift(s)
    changed()
    return s
  },
}
export function canvasOf(px: Uint8ClampedArray, w: number, H: number) {
  const c = h('canvas', { width: w, height: H })
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px), w, H), 0, 0)
  return c
}
const packs = new WeakMap<Stamp, { pack: Packed; pic: HTMLCanvasElement }>()
/** A stamp small enough to send to a room, and what it will look like there. */
export function sendable(s: Stamp) {
  const old = packs.get(s)
  if (old) return old
  const k = Math.min(1, STAMP_SIDE / Math.max(s.w, s.h), Math.sqrt(STAMP_AREA / (s.w * s.h))), w = Math.max(1, Math.floor(s.w * k)), H = Math.max(1, Math.floor(s.h * k)), c = h('canvas', { width: w, height: H }), x = c.getContext('2d', { willReadFrequently: true })!
  x.imageSmoothingQuality = 'high'
  x.drawImage(canvasOf(s.px, s.w, s.h), 0, 0, w, H)
  const d = x.getImageData(0, 0, w, H)
  for (let i = 3; i < d.data.length; i += 4) d.data[i] = d.data[i] > 127 ? 255 : 0
  x.putImageData(d, 0, 0)
  const out = { pack: packStamp(d.data, w, H), pic: c }
  packs.set(s, out)
  return out
}
/** How big a stamp is drawn when its longer side is `size`. */
export const fitted = (s: { w: number; h: number }, size: number) => { const k = size / Math.max(s.w, s.h); return { w: Math.max(1, Math.round(s.w * k)), h: Math.max(1, Math.round(s.h * k)) } }

export interface StampHost {
  now(): Stamp | null
  use(s: Stamp): void
  /** What would become a stamp if asked now: the selection, or the picture. */
  take(): { px: Uint8ClampedArray; w: number; h: number; paper?: boolean } | null
  hint: string
}
/** The stamps in a grid, with ways to make more. */
export function stampShelf(o: StampHost) {
  const list = h('div', { class: 'stamplist', role: 'group', 'aria-label': 'Stamps' })
  let turn = 0
  async function show() {
    const mine = ++turn, l = await stamps.all()
    if (mine !== turn) return
    fill(list, l.map(s => {
      const c = canvasOf(s.px, s.w, s.h), own = !!s.at
      if (s.w < 60) c.classList.add('crisp')
      const menu = (at: HTMLElement | { x: number; y: number }) => dropMenu(at, [{ name: 'Rename...', off: !own, run: () => rename(s) }, { name: 'Delete', off: !own, run: () => { void stamps.remove(s); toast(`Deleted ${s.name}.`, ['Undo', () => void stamps.add(s.name, s.px, s.w, s.h)]) } }])
      return h('button', { type: 'button', title: s.name, 'aria-label': s.name, 'aria-pressed': String(o.now()?.key === s.key), onclick: () => { o.use(s); void show() }, oncontextmenu: (e: MouseEvent) => { e.preventDefault(); menu({ x: e.clientX, y: e.clientY }) }, onkeydown: (e: KeyboardEvent) => { if (e.key === 'Delete' && own) { e.stopPropagation(); void stamps.remove(s) } } }, c)
    }))
  }
  async function make() {
    const t = o.take()
    const s = t && await stamps.add('My stamp', t.px, t.w, t.h, t.paper)
    if (!s) return void toast(oops('There’s nothing there to make a stamp from. Draw something first.'))
    o.use(s)
    toast(say('stamp'), ['Rename', () => rename(s)])
  }
  const load = () => { const i = h('input', { type: 'file', accept: 'image/*' }); i.onchange = async () => { const f = i.files?.[0]; if (!f) return; try { const b = await createImageBitmap(f), c = h('canvas', { width: b.width, height: b.height }), x = c.getContext('2d')!; x.drawImage(b, 0, 0); const s = await stamps.add(f.name.replace(/\.\w+$/, '').slice(0, 30), x.getImageData(0, 0, c.width, c.height).data, c.width, c.height); if (s) o.use(s) } catch { toast(trouble('badpic')) } }; i.click() }
  const again = () => void show()
  addEventListener('wp-stamps', again)
  return { el: h('div', { class: 'stampane' }, h('div', { class: 'row tight' }, h('button', { type: 'button', class: 'btn', title: o.hint, onclick: () => void make() }, 'Make a stamp'), h('button', { type: 'button', class: 'btn', onclick: load }, 'Open...')), list, h('p', { class: 'muted' }, o.hint)), show, make, close() { removeEventListener('wp-stamps', again) } }
}
function rename(s: Stamp) {
  const i = h('input', { type: 'text', value: s.name, maxlength: '30', 'aria-label': 'Stamp name' })
  const d = modal('Rename stamp', 'small', h('form', { class: 'stack', onsubmit: (e: Event) => { e.preventDefault(); d.close(); void stamps.rename(s, i.value.trim() || 'Stamp') } }, i, h('div', { class: 'row ends' }, h('button', { type: 'submit', class: 'btn main' }, 'OK'))))
  i.select()
}
