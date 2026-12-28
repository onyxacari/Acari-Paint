import { oops, quip } from './manner.ts'
import { ROOM_H, ROOM_W } from '../../shared/constants.ts'
import type { Book, Entry, Page, RoomInfo, Task } from '../../shared/protocol.ts'
import { bar } from './desk.ts'
import { picture } from './board.ts'
import { download, fill, h, modal, toast } from './dom.ts'
import { drawingPlayer, loadDrawing } from './replay.ts'
import { toDesktop } from './art/gallery.ts'

/** How much of the last person's drawing shows at the top of the next sheet. */
export const PEEK = 40
export const PARTS = ['the head', 'the body', 'the legs']

/** A finished drawing, by its replay id. Blank sheets come back blank. */
const pictures = new Map<string, Promise<HTMLCanvasElement>>()
export function drawing(id: string) {
  if (!id) return Promise.resolve(h('canvas', { width: ROOM_W, height: ROOM_H }))
  let p = pictures.get(id)
  if (!p) {
    pictures.set(id, p = loadDrawing(`/api/replay/round/${id}`).then(r => { r.seek(r.duration); return picture(r.view.data, r.view.w, r.view.h) }))
    p.catch(() => pictures.delete(id))
    if (pictures.size > 24) pictures.delete(pictures.keys().next().value!)
  }
  return p
}
export function thumb(id: string, w = 300, H = 225) {
  const c = h('canvas', { width: w, height: H, class: 'loading', role: 'img', 'aria-label': id ? 'A drawing' : 'A blank sheet' })
  drawing(id).then(p => { const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, w, H); x.imageSmoothingQuality = 'high'; x.drawImage(p, 0, 0, w, H); c.classList.remove('loading') }, () => {})
  return c
}
export async function watch(d: { id: string; word: string; artist: string }) {
  try {
    const p = drawingPlayer(await loadDrawing(`/api/replay/round/${d.id}`), `${d.word} by ${d.artist}`)
    const m = modal(`${d.word} by ${d.artist}`, 'watch', h('div', { class: 'sheetwrap' }, p.board.el), p.bar)
    m.addEventListener('close', p.destroy)
  } catch { toast(oops('That replay could not be loaded.')) }
}
/** Three sheets joined into one figure. Each overlaps the last by the strip its artist could see. */
async function figure(b: Book) {
  const l = await Promise.all(b.pages.map(p => drawing(p.id ?? ''))), c = h('canvas', { width: ROOM_W, height: ROOM_H * l.length - PEEK * (l.length - 1), role: 'img', 'aria-label': 'The finished character' }), x = c.getContext('2d')!
  x.fillStyle = '#fff'
  x.fillRect(0, 0, c.width, c.height)
  x.globalCompositeOperation = 'multiply'
  l.forEach((p, i) => x.drawImage(p, 0, i * (ROOM_H - PEEK)))
  return c
}

/** The finished books, one at a time. */
export function album(g: RoomInfo) {
  const corpse = g.settings.mode === 'corpse', body = h('div', { class: 'album' }), title = h('span', { class: 'mono' })
  let at = 0
  const page = (p: Page, i: number, b: Book) => p.text !== undefined
    ? h('li', { class: 'said' }, h('span', null, `${p.by} ${i ? 'saw' : 'wrote'}`), h('b', null, p.text))
    : h('li', null, h('span', null, `${p.by} drew`), p.id ? h('button', { type: 'button', class: 'print', title: 'Watch it being drawn', onclick: () => void watch({ id: p.id!, word: b.pages[i - 1]?.text ?? 'Drawing', artist: p.by }) }, thumb(p.id)) : h('i', null, 'Nothing'))
  async function show() {
    const b = g.books[at], turn = at
    title.textContent = `${at + 1} of ${g.books.length}`
    if (!corpse) { fill(body, h('ol', { class: 'book' }, b.pages.map((p, i) => page(p, i, b)))); body.scrollTop = 0; return }
    fill(body, h('p', { class: 'muted' }, 'Unfolding...'))
    try {
      const c = await figure(b)
      if (turn !== at) return
      const file = () => new Promise<File>(ok => c.toBlob(v => ok(new File([v!], `Character ${at + 1}.png`, { type: 'image/png' })), 'image/png'))
      c.className = 'figure'
      fill(body, c, h('div', { class: 'stack' }, h('ul', { class: 'gains' }, b.pages.map((p, i) => h('li', null, ['Head', 'Body', 'Legs'][i], h('b', null, p.by)))),
        h('button', { type: 'button', class: 'btn', onclick: async () => { const f = await file(); download(f, f.name) } }, 'Save As...'), h('button', { type: 'button', class: 'btn', onclick: async () => toDesktop(await file()) }, 'Save to Desktop')))
    } catch { fill(body, h('p', null, 'That one could not be loaded.')) }
  }
  const turn = (by: number) => { at = (at + by + g.books.length) % g.books.length; void show() }
  if (g.books.length) void show()
  return [body, g.books.length > 1 && h('div', { class: 'row turner' }, h('button', { type: 'button', class: 'btn', onclick: () => turn(-1) }, 'Back'), title, h('button', { type: 'button', class: 'btn', onclick: () => turn(1) }, 'Next'))]
}

/** Something to write: a first idea, or what the last drawing seems to be. */
export function writing(task: Extract<Task, { kind: 'write' }>, done: (text: string) => void) {
  const i = h('input', { type: 'text', maxlength: '80', autocomplete: 'off', 'aria-label': task.prev === undefined ? 'Something to draw' : 'What is it?', placeholder: task.prev === undefined ? 'A cat driving a bus' : '' })
  setTimeout(() => i.focus())
  return h('form', { class: 'card pop writing', onsubmit: (e: Event) => { e.preventDefault(); if (i.value.trim()) done(i.value.trim()); else i.focus() } }, bar('Telephone'),
    task.prev === undefined ? h('h2', null, 'Write something for someone to draw') : [h('h2', null, 'What is this?'), task.prev ? thumb(task.prev, 480, 360) : h('p', null, 'They ran out of time and left it blank. Make something up.')],
    i, h('button', { type: 'submit', class: 'btn main' }, 'Done'))
}
export function ballot(entries: Entry[], mine: string, word: string, vote: (id: string) => void) {
  const list = h('div', { class: 'gallery' }, entries.map(e => h('button', { type: 'button', class: 'print', disabled: e.id === mine, 'aria-pressed': 'false', onclick: (ev: Event) => { vote(e.id); list.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === ev.currentTarget))) } }, thumb(e.id), h('span', null, e.id === mine ? 'Yours' : 'Vote'))))
  return h('div', { class: 'card pop final' }, bar('Doodle Battle'), h('h2', null, quip('vote', word)), list)
}
export function results(g: RoomInfo) {
  const best = g.entries[0]?.votes ?? 0, won = g.entries.filter(e => e.votes === best), voted = best > 0
  return h('div', { class: 'card pop final' }, bar('Doodle Battle'), h('h2', { class: 'big' }, !g.entries.length ? 'Nobody drew anything' : !voted ? 'Time’s up' : won.length > 1 ? quip('tie') : quip('wins', won[0].artist)),
    h('div', { class: 'gallery' }, g.entries.map(e => h('div', { class: `print ${voted && e.votes === best ? 'won' : ''}` }, thumb(e.id), h('span', null, h('b', null, e.artist), voted && ` ${e.votes} ${e.votes === 1 ? 'vote' : 'votes'}`)))))
}
