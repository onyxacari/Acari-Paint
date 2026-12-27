import { h, modal, toast } from '../dom.ts'
import { chime } from '../feel.ts'
import type { Doc } from '../../../shared/art/doc.ts'
import { type Decode, HEAVY, Refused, budget, pngSize, readOra, readPreview, readPsd, toDoc } from './foreign.ts'
import { readBrushes } from './tips.ts'

export const PICTURES = 'image/*,.psd,.psb,.ora,.kra,.procreate', BRUSH_FILES = '.abr,.brush,.brushset,.gbr,.gih,.myb,.bundle,.zip,.png'
const LAYERED = /\.(psd|psb|ora|kra|procreate)$/i, TIPS = /\.(abr|brush|brushset|gbr|gih|myb|bundle)$/i
export const isLayered = (name: string) => LAYERED.test(name)
export const isBrushes = (name: string) => TIPS.test(name)

const surface = (w: number, H: number) => { const c = h('canvas', { width: w, height: H }); return { c, x: c.getContext('2d', { willReadFrequently: true })! } }
export const decode: Decode = async png => {
  const size = pngSize(png)
  if (size) budget()(...size)
  const b = await createImageBitmap(new Blob([png as Uint8Array<ArrayBuffer>]), { premultiplyAlpha: 'none' }), { x } = surface(b.width, b.height)
  x.drawImage(b, 0, 0)
  const out = { w: b.width, h: b.height, px: x.getImageData(0, 0, b.width, b.height).data }
  b.close()
  return out
}
export async function encode(px: Uint8ClampedArray, w: number, H: number, most = 0) {
  let { c, x } = surface(w, H)
  x.putImageData(new ImageData(px as Uint8ClampedArray<ArrayBuffer>, w, H), 0, 0)
  if (most && Math.max(w, H) > most) { const k = most / Math.max(w, H), s = surface(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(H * k))); s.x.imageSmoothingQuality = 'high'; s.x.drawImage(c, 0, 0, s.c.width, s.c.height); c = s.c; x = s.x }
  const b = await new Promise<Blob | null>(ok => c.toBlob(ok, 'image/png'))
  if (!b) throw new Error('no picture')
  return new Uint8Array(await b.arrayBuffer())
}
const shrink = (px: Uint8ClampedArray, w: number, H: number, W: number, Q: number) => { const a = surface(w, H), b = surface(W, Q); a.x.putImageData(new ImageData(px as Uint8ClampedArray<ArrayBuffer>, w, H), 0, 0); b.x.imageSmoothingQuality = 'high'; b.x.drawImage(a.c, 0, 0, W, Q); return b.x.getImageData(0, 0, W, Q).data }

/** Opens another program's layered file. */
export async function openLayered(f: File): Promise<{ doc: Doc; notes: string[] }> {
  if (f.size > 1e9) throw new Refused(HEAVY)
  const b = new Uint8Array(await f.arrayBuffer()), ext = f.name.split('.').pop()!.toLowerCase()
  const o = ext === 'ora' ? await readOra(b, decode) : ext === 'kra' || ext === 'procreate' ? await readPreview(b, decode, ext) : await readPsd(b)
  return { doc: toDoc(o, shrink), notes: o.notes }
}
export const sorry = (e: unknown) => { chime('oops'); toast(e instanceof Refused ? e.message : 'That file is damaged, or in a form this can’t read.') }
/** Says plainly what didn't survive the trip. */
export function report(title: string, notes: string[]) {
  if (!notes.length) return
  const d = modal(title, 'small', h('p', null, 'It opened, with some differences:'), h('ul', { class: 'notes' }, notes.map(n => h('li', null, n))), h('div', { class: 'row ends' }, h('button', { type: 'button', class: 'btn main', onclick: () => d.close() }, 'OK')))
}
export async function bringBrushes(f: File) {
  if (f.size > 5e8) throw new Refused('That brush file is too big to open here.')
  const got = await readBrushes(f.name, new Uint8Array(await f.arrayBuffer()), decode)
  return got
}
