import { scheme } from './manner.ts'
import { prettyCode } from '../../shared/constants.ts'
import { Raster, seen } from '../../shared/raster.ts'
import { apps } from './apps.ts'
import { h, store } from './dom.ts'
import { Filing, type Item, kindOf, refOf } from './filing.ts'
import { copyOf, drawings, forget, recents } from './local.ts'
import { FILE } from './router.ts'
import { type Art, shelf } from './art/shelf.ts'

/** What's on this browser's desktop. */
export const filing = new Filing(() => [...recents.all().map(r => ({ id: `room:${r.code}`, at: r.at })), ...(FILE ? drawings.all().map(r => ({ id: `drawing:${r.code}`, at: r.at })) : [])]).read(store.get('desk'))
/** Call after any change, to save it and redraw every open folder. */
export function filed() { store.set('desk', filing.write()); dispatchEvent(new Event('wp-desk')) }
addEventListener('storage', e => { if (e.key === 'wp.desk' || e.key === 'wp.rooms') { filing.read(store.get('desk')); dispatchEvent(new Event('wp-desk')) } })

/** A room's own name if it was given one, or its code. */
export const roomName = (code: string, solo = false) => filing.get(`${solo ? 'drawing' : 'room'}:${code}`)?.name ?? prettyCode(code)

// ---- Small pictures for icons
export interface Face { name: string; url: string; dots?: string; w: number; h: number; at: number }
export const faces = new Map<string, Face>()
let looking: Promise<void> | null = null
const roomFace = async (id: string) => {
  const c = await copyOf(refOf(id)).catch(() => null)
  if (!c?.data.length || faces.get(id)?.at === c.at) return
  const n = c.data.length, area = [3, 1].map(k => n / k).find(a => a === 1200 * 900)
  if (!area) return
  const r = new Raster(1200, 900).read(c.data), t = h('canvas', { width: 48, height: 36 }), x = t.getContext('2d')!, im = x.createImageData(48, 36), k = 25
  for (let y = 0; y < 36; y++) for (let i = 0; i < 48; i++) {
    // The darkest dot in each patch, so thin lines still show.
    let v = 0, most = -1
    for (let b = 0; b < k; b += 3) for (let a = 0; a < k; a += 3) { const p = r.data[(y * k + b) * 1200 + i * k + a], s = (p & 255) + (p >> 8 & 255) + (p >> 16 & 255); if (s > most) { most = s; v = p } }
    im.data.set([...seen(v), 255], (y * 48 + i) * 4)
  }
  x.putImageData(im, 0, 0)
  faces.set(id, { name: '', url: t.toDataURL(), w: 1200, h: 900, at: c.at })
}
/** Fetches pictures for these, then says so. */
export function look(items: Item[]) {
  return looking ??= (async () => {
    const all = await shelf.all().catch(() => null)
    if (all) {
      const live = new Set(all.map(a => `art:${a.id}`))
      for (const a of all) await face(a)
      let gone = false
      for (const i of items) if (i.kind === 'art' && !live.has(i.id)) { filing.drop(i.id); gone = true }
      if (gone) store.set('desk', filing.write())
    }
    for (const i of items) if (i.kind === 'room') await roomFace(i.id)
  })().finally(() => { looking = null })
}
async function face(a: Art) {
  const id = `art:${a.id}`, old = faces.get(id)
  if (old?.at === a.at && old.name === a.name) return
  if (old?.url) URL.revokeObjectURL(old.url)
  let dots = ''
  const b = a.thumb && await createImageBitmap(a.thumb).catch(() => null)
  if (b) {
    const k = 28 / Math.max(b.width, b.height), c = h('canvas', { width: Math.max(1, Math.round(b.width * k)), height: Math.max(1, Math.round(b.height * k)) }), x = c.getContext('2d')!
    x.imageSmoothingQuality = 'high'
    x.drawImage(b, 0, 0, c.width, c.height)
    dots = c.toDataURL()
  }
  faces.set(id, { name: a.name, dots, url: a.thumb ? URL.createObjectURL(a.thumb) : '', w: a.w, h: a.h, at: a.at })
}
export const pictureCount = () => [...faces.keys()].filter(id => kindOf(id) === 'art' && !filing.get(id)?.whole).length
export function nameOf(i: Item) {
  if (i.kind === 'app') return ({ toy: scheme().toy.name, paint: 'Paint', rooms: 'Rooms', plaza: 'Plaza', daily: 'Daily', bin: 'Recycle Bin', ideas: 'Ideas', timer: 'Sketch Timer', games: 'Games', amp: 'Drip Amp', notes: 'Notepad', help: 'Help' } as Record<string, string>)[i.ref]
  if (i.kind === 'art') return faces.get(i.id)?.name ?? i.name ?? 'Picture'
  return i.name ?? (i.kind === 'folder' ? 'New Folder' : prettyCode(i.ref))
}

/** Deletes things in the bin for good. */
export async function purge(ids: string[]) {
  for (const i of filing.purge(ids)) {
    if (i.kind === 'room') { recents.remove(i.ref); apps.drop(`/r/${i.ref}`); await forget(i.ref) }
    else if (i.kind === 'drawing') { drawings.remove(i.ref); apps.drop(`/d/${i.ref}`) }
    else if (i.kind === 'art' && i.whole) { apps.drop(`/art/${i.ref}`); await shelf.remove(i.ref).catch(() => {}); faces.delete(i.id) }
  }
  filed()
  dispatchEvent(new Event('wp-art'))
}
