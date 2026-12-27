import { win } from '../desk.ts'
import { ago, fill, h, modal, store, toast, working } from '../dom.ts'
import { faces, filed, filing } from '../cabinet.ts'
import { apps } from '../apps.ts'
import { setPicture } from '../display.ts'
import { pinArt } from '../icons.ts'
import type { Command } from '../menu.ts'
import { dropMenu, menubar } from '../menubar.ts'
import { go } from '../router.ts'
import { todayLine } from '../daily.ts'
import { Doc, newLayer } from '../../../shared/art/doc.ts'
import { PICTURES, isLayered, openLayered, report, sorry } from './bring.ts'
import { budget, pngSize } from './foreign.ts'
import { framing } from './frame.ts'
import { isExtra, isLake, likeLake, smile } from './sample.ts'
import { type Art, freshArt, shelf } from './shelf.ts'

const SIZES: [string, number, number][] = [['Screen', 1920, 1080], ['Square', 2048, 2048], ['Paper', 1754, 2480], ['Story', 1080, 1920], ['Comic', 1600, 2400]]
export async function newArt(w: number, H: number) {
  const art = freshArt(w, H), doc = new Doc(w, H)
  await shelf.save(art, doc)
  go(`/art/${art.id}`)
}
/** A small canvas with the timeline already open: a background, and a first frame to draw on. */
export async function newAnimation() {
  const art = freshArt(960, 720, 'Animation'), doc = new Doc(art.w, art.h)
  art.film.on = true
  doc.layers = [newLayer('Background'), newLayer('Frame 1')]
  doc.at = 1
  for (const l of doc.layers) doc.unsaved.add(l.id)
  await shelf.save(art, doc).then(() => go(`/art/${art.id}`), failed)
}
const failed = () => toast('This browser won’t store pictures here. Private windows sometimes block it.')
export function customSize() {
  const w = h('input', { type: 'text', inputmode: 'numeric', value: '2000', 'aria-label': 'Width' }), H = h('input', { type: 'text', inputmode: 'numeric', value: '1500', 'aria-label': 'Height' })
  const d = modal('New canvas', 'small', h('form', { class: 'stack', onsubmit: (e: Event) => {
    e.preventDefault()
    const a = Math.round(+w.value), b = Math.round(+H.value)
    if (!(a >= 16 && b >= 16 && a <= 4096 && b <= 4096)) { toast('Each side can be 16 to 4096 pixels.'); return }
    d.close()
    void newArt(a, b).catch(failed)
  } }, h('div', { class: 'row' }, w, 'by', H), h('div', { class: 'row ends' }, h('button', { type: 'submit', class: 'btn main' }, 'Create'), h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel'))))
  w.select()
}
export function importArt() {
  const i = h('input', { type: 'file', accept: PICTURES })
  i.onchange = () => { const f = i.files?.[0]; if (f) void openPicture(f) }
  i.click()
}
export async function openPicture(f: File) { const id = await takePicture(f); if (id) go(`/art/${id}`) }
/** Saves a picture from a room as one of your own, with an icon on the desktop. */
export async function toDesktop(f: File) { const id = await takePicture(f); if (!id) return; pinArt(id); toast('Saved to your desktop and gallery.', ['Open', () => go(`/art/${id}`)]) }
/** The two commands old Paint had. */
export const wallpaper = (pic: () => HTMLCanvasElement): Command[] => [{ name: 'Set as Wallpaper (Tiled)', run: () => void setPicture(pic(), 'tile') }, { name: 'Set as Wallpaper (Centered)', run: () => void setPicture(pic(), 'center') }]
/** Turns a file into a picture in the gallery. */
async function takePicture(f: File): Promise<string | null> {
  if (isLayered(f.name)) {
    try {
      const { doc, notes } = await openLayered(f), art = freshArt(doc.w, doc.h, f.name.replace(/\.\w+$/, '').slice(0, 60)), c = h('canvas', { width: doc.w, height: doc.h }), k = Math.min(1, 480 / Math.max(doc.w, doc.h)), t = h('canvas', { width: Math.max(1, Math.round(doc.w * k)), height: Math.max(1, Math.round(doc.h * k)) }), x = t.getContext('2d')!
      c.getContext('2d')!.putImageData(new ImageData(doc.flat(), doc.w, doc.h), 0, 0)
      x.imageSmoothingQuality = 'high'
      x.drawImage(c, 0, 0, t.width, t.height)
      art.thumb = await new Promise(ok => t.toBlob(ok, 'image/webp', 0.85))
      try { await shelf.save(art, doc) } catch { failed(); return null }
      setTimeout(() => report(f.name, notes))
      return art.id
    } catch (e) { sorry(e) }
    return null
  }
  try {
    const claims = pngSize(new Uint8Array(await f.slice(0, 40).arrayBuffer()))
    if (claims) budget()(...claims)
    const b = await createImageBitmap(f), k = Math.min(1, 4096 / Math.max(b.width, b.height)), w = Math.max(16, Math.round(b.width * k)), H = Math.max(16, Math.round(b.height * k)), c = h('canvas', { width: w, height: H }), x = c.getContext('2d')!
    x.imageSmoothingQuality = 'high'
    x.drawImage(b, 0, 0, w, H)
    const art = freshArt(w, H, f.name.replace(/\.\w+$/, '').slice(0, 60)), doc = new Doc(w, H)
    doc.layers = [newLayer('Photo', { tiles: doc.tilesFrom(x.getImageData(0, 0, w, H).data, w, H) }), newLayer('Layer 2')]
    doc.at = 1
    for (const l of doc.layers) doc.unsaved.add(l.id)
    const t = h('canvas', { width: Math.max(1, Math.round(w * Math.min(1, 480 / Math.max(w, H)))), height: Math.max(1, Math.round(H * Math.min(1, 480 / Math.max(w, H)))) }), y = t.getContext('2d')!
    y.imageSmoothingQuality = 'high'
    y.drawImage(c, 0, 0, t.width, t.height)
    art.thumb = await new Promise(ok => t.toBlob(ok, 'image/webp', 0.85))
    try { await shelf.save(art, doc) } catch { failed(); return null }
    dispatchEvent(new Event('wp-art'))
    return art.id
  } catch { toast('That file isn’t a picture this browser can open.'); return null }
}

/** Set while the first picture is being put in, so it can't be put in twice. */
let painting = false
/** Thumbnails with the drawing in the middle, kept until the picture changes. */
const framed = new Map<string, { at: number; pic: Blob | null }>()
async function thumbOf(a: Art) {
  const old = framed.get(a.id)
  if (old?.at === a.at) return old.pic
  let pic = a.thumb
  const b = a.thumb && await createImageBitmap(a.thumb).catch(() => null)
  if (b) {
    const c = h('canvas', { width: b.width, height: b.height }), x = c.getContext('2d', { willReadFrequently: true })!
    x.drawImage(b, 0, 0)
    const f = framing(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height)
    if (f) {
      const k = c.width / f.w, put = (dx: number, dy: number) => x.drawImage(b, dx - f.x * k, dy - f.y * k, b.width * k, b.height * k)
      x.fillStyle = `rgb(${f.paper})`
      x.fillRect(0, 0, c.width, c.height)
      x.imageSmoothingQuality = 'high'
      x.globalCompositeOperation = f.faint ? 'multiply' : 'source-over'
      // A few thin lines all but vanish at this size, so they're gone over again a hair to each side.
      for (const [dx, dy] of f.faint ? [[-1.5, 0], [1.5, 0], [0, -1.5], [0, 1.5]] : [[0, 0]]) put(dx, dy)
      pic = await new Promise<Blob | null>(ok => c.toBlob(ok, 'image/webp', 0.9)) ?? pic
    }
    b.close()
  }
  framed.set(a.id, { at: a.at, pic })
  return pic
}
/** Everything painted on this device. */
export function gallery() {
  const tally = h('span', { class: 'say' }), list = h('ul', { class: 'works' }), urls: string[] = []
  let gone = false, turns = 0
  // One row at any width: sizes that don't fit are in this menu instead.
  const other: HTMLButtonElement = h('button', { type: 'button', class: 'btn', 'aria-haspopup': 'menu', onclick: () => { const more = SIZES.filter((_, i) => !start.querySelectorAll('.size')[i].getClientRects().length); dropMenu(other, [...more.map(([n, w, H]) => ({ name: `${n} (${w}x${H})`, run: () => void newArt(w, H).catch(failed) })), ...(more.length ? [null] : []), { name: 'Custom Size...', run: customSize }, { name: 'Animation', run: () => void newAnimation() }]) } }, 'Other...')
  const start: HTMLElement = h('div', { class: 'sizes' }, h('span', null, 'New canvas:'), SIZES.map(([n, w, H]) => { const b: HTMLButtonElement = h('button', { type: 'button', class: 'btn size', title: `${w} by ${H} pixels`, onclick: () => void working(b, async () => { await newArt(w, H).catch(failed) }) }, h('i', { style: `width:${Math.round(14 * Math.min(1, w / H)) / 100}rem;height:${Math.round(14 * Math.min(1, H / w)) / 100}rem` }), n); return b }), other, h('i', { class: 'rule' }), h('button', { type: 'button', class: 'btn', onclick: importArt }, 'Open...'))
  async function show() {
    const turn = ++turns
    const every = await shelf.all().catch(() => null)
    const all = every && every.filter(a => !filing.get(`art:${a.id}`)?.whole)
    if (gone) return
    if (!all) { fill(list, h('li', { class: 'none' }, 'This browser won’t store pictures here. Private windows sometimes block it.')); return }
    // Only the smiley comes with the app. Other pictures it once put up are gone for good, wherever they were put. One that's been painted on belongs to its painter, so that goes to the Recycle Bin.
    const had = store.get('art-sample'), only = had === 'only', extra = every!.filter(a => isLake(a) || isExtra(a) || !only && likeLake(a)).filter(a => !only || !a.strokes), smileyDue = had === 'yes' || (!had && !every!.length)
    if (!painting && (!only || extra.length)) {
      painting = true
      try {
        for (const a of extra) {
          if (a.strokes || !(isLake(a) || isExtra(a))) { filing.bin([`art:${a.id}`], true); continue }
          await shelf.remove(a.id)
          filing.drop(`art:${a.id}`); faces.delete(`art:${a.id}`); apps.drop(`/art/${a.id}`)
        }
        if (extra.length) filed()
        if (smileyDue) { const { art, doc } = await smile(); await shelf.save(art, doc) }
        store.set('art-sample', 'only')
      } catch { /* no storage to change, which the gallery says */ }
      return show()
    }
    const pics = await Promise.all(all.map(thumbOf))
    if (gone || turn !== turns) return
    tally.textContent = all.length === 1 ? '1 picture' : `${all.length} pictures`
    urls.splice(0).forEach(u => URL.revokeObjectURL(u))
    fill(list, all.length ? all.map((a, i) => card(a, pics[i])) : h('li', { class: 'none' }, 'Bare walls. Pick a size up there and fix that.'))
  }
  function card(a: Art, pic: Blob | null) {
    const u = pic ? URL.createObjectURL(pic) : ''
    if (u) urls.push(u)
    const more: HTMLButtonElement = h('button', { type: 'button', class: 'ib tiny solid', 'aria-label': `More for ${a.name}`, 'aria-haspopup': 'menu', onclick: () => dropMenu(more, [
      { name: 'Open', run: () => go(`/art/${a.id}`) }, { name: 'Rename...', run: () => rename(a) }, { name: 'Put on Desktop', run: () => toast(pinArt(a.id) ? 'It’s already on the desktop.' : 'It’s on the desktop.') }, { name: 'Duplicate', run: () => void shelf.copy(a.id).then(show, failed) }, null, { name: 'Delete', run: () => remove(a) }]) }, '...')
    return h('li', null, h('button', { type: 'button', class: 'work', onclick: () => go(`/art/${a.id}`) }, h('span', { class: 'print2' }, u ? h('img', { src: u, alt: '', draggable: 'false' }) : h('i', { style: `aspect-ratio:${a.w}/${a.h}` })), h('span', { class: 'who' }, a.name), h('small', null, `${a.w}x${a.h}, ${ago(a.at)}`)), more)
  }
  function rename(a: Art) {
    const i = h('input', { type: 'text', value: a.name, maxlength: '60', 'aria-label': 'Picture name' })
    const d = modal('Rename picture', 'small', h('form', { class: 'stack', onsubmit: (e: Event) => { e.preventDefault(); d.close(); void shelf.patch(a.id, { name: i.value.trim() || 'Untitled' }).then(show, failed) } }, i, h('div', { class: 'row ends' }, h('button', { type: 'submit', class: 'btn main' }, 'OK'))))
    i.select()
  }
  function remove(a: Art) {
    filing.bin([`art:${a.id}`], true)
    filed()
    void show()
    toast(`Moved “${a.name}” to the Recycle Bin.`, ['Undo', () => { filing.restore([`art:${a.id}`]); filed(); void show() }])
  }
  const el = win({ title: 'Paint - Gallery', cls: 'studio shelf', pic: 'paint', app: '/#paint', status: h('div', { class: 'statusbar' }, tally, h('span', { class: 'size' }, 'My Pictures')), menu: menubar('File', 'View', 'Colors', 'Help') }, start, todayLine(), list)
  el.addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault() })
  el.addEventListener('drop', e => { const f = e.dataTransfer?.files[0]; if (f) { e.preventDefault(); void openPicture(f) } })
  const again = () => void show()
  addEventListener('wp-art', again)
  void show()
  return { el, destroy() { gone = true; removeEventListener('wp-art', again); urls.forEach(u => URL.revokeObjectURL(u)) } }
}
