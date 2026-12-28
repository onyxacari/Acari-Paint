import { say, scheme, trouble } from './manner.ts'
import { sprite } from './sprites.ts'
import { openToy } from './toys.ts'
import { away, front, picture, win, windowMenu } from './desk.ts'
import { apps } from './apps.ts'
import { ago, copy, count, fill, h, modal, toast } from './dom.ts'
import { cue } from './feel.ts'
import { faces, filed, filing, look, nameOf, pictureCount, purge } from './cabinet.ts'
import { type Cell, type Item, OLDER, layOut, refOf, shift } from './filing.ts'
import { type Item as Line, dropMenu, openHome } from './menubar.ts'
import { shelf } from './art/shelf.ts'
import { notepad, player } from './minis.ts'
import { games } from './games.ts'
import { ideas, timer } from './muse.ts'
import { openDisplay, setPicture } from './display.ts'
import { FILE, go } from './router.ts'
import { prettyCode } from '../../shared/constants.ts'
import { shareOrigin } from './link.ts'
import { u } from './unit.ts'

const CELL = { w: 76, h: 64 }
export interface Ground { ground: HTMLElement; add(w: HTMLElement): void; remove(w: HTMLElement): void }

const holds = (id: string) => { const l = filing.items(id); return { l, rooms: l.filter(i => i.kind === 'room' || i.kind === 'drawing').length, pics: l.filter(i => i.kind === 'art').length } }
const inside = (id: string) => { const { rooms, pics } = holds(id); return [rooms && count(rooms, 'room'), pics && count(pics, 'picture')].filter(Boolean).join(', ') || 'Empty' }
/** What an icon's label says when you rest on it. */
function about(i: Item) {
  if (i.kind === 'folder') { const { l } = holds(i.id); return l.length ? `${inside(i.id)}: ${l.slice(0, 3).map(nameOf).join(', ')}${l.length > 3 ? '...' : ''}` : 'Empty folder' }
  if (i.kind === 'art') { const f = faces.get(i.id); return f ? `${f.w}x${f.h}, changed ${ago(f.at)}` : 'Picture' }
  if (i.kind === 'room') return `${i.name ? `Room ${prettyCode(i.ref)}, opened` : 'Room, opened'} ${ago(i.at)}`
  if (i.kind === 'drawing') return `Drawing, opened ${ago(i.at)}`
  if (i.ref === 'paint') return pictureCount() ? `Paint, ${count(pictureCount(), 'picture')}` : 'Paint'
  if (i.ref === 'rooms') { const n = filing.items('desk').concat(filing.items(OLDER)).filter(x => x.kind === 'room').length; return n ? `Private Rooms, ${count(n, 'recent room')}` : 'Private Rooms' }
  if (i.ref === 'bin') { const n = filing.items('bin').length; return n ? `Recycle Bin, ${count(n, 'item')}` : 'Recycle Bin, empty' }
  if (i.ref === 'ideas' || i.ref === 'timer' || i.ref === 'games' || i.ref === 'amp' || i.ref === 'notes' || i.ref === 'help') return { ideas: 'Idea Machine, for when you don’t know what to draw', timer: 'Timed sketching from your own photos', games: 'Solitaire, Minesweeper, Snake and more', amp: 'Drip Amp, the music player', notes: 'Notepad, kept in this browser', help: 'Help, keys and privacy' }[i.ref]
  if (i.ref === 'toy') return `${scheme().toy.name}, only in this color scheme`
  if (i.ref === 'daily') return 'Today’s prompt, and the wall'
  return 'The Plaza'
}
const toyFace = () => { const e = h('span', { class: 'art own', 'aria-hidden': 'true' }); e.innerHTML = sprite(scheme().art); return e }
function icon(i: Item) {
  const face = faces.get(i.id)
  const pic = i.ref === 'toy' && i.kind === 'app' ? toyFace() : i.kind === 'app' ? picture(({ paint: 'paint', rooms: 'phones', plaza: 'globe', daily: 'daily', ideas: 'ideas', timer: 'timer', games: 'games', amp: 'amp', notes: 'notes', help: 'help', bin: filing.items('bin').length ? 'full' : 'trash' } as const)[i.ref as 'paint'])
    : i.kind === 'art' ? h('span', { class: 'art photo', 'aria-hidden': 'true' }, face?.dots && h('img', { src: face.dots, alt: '', draggable: 'false' }))
    : i.kind === 'folder' ? picture('folder') : h('span', { class: 'art', 'aria-hidden': 'true' }, picture(FILE && i.kind === 'room' ? 'phones' : 'folder'), face?.url && h('img', { class: 'peek', src: face.url, alt: '', draggable: 'false' }))
  const n = i.kind === 'folder' ? filing.items(i.id).length : 0
  const drop = i.kind === 'folder' && filing.where(i.id) === 'desk' && i.id !== OLDER ? i.id : i.id === 'app:bin' ? 'bin' : undefined
  return h('button', { type: 'button', class: 'shortcut', title: about(i), 'data-id': i.id, 'data-drop': drop, 'aria-pressed': 'false' }, h('span', { class: 'pic' }, pic, n > 0 && h('i', { class: 'badge' }, n)), h('span', { class: 'label' }, nameOf(i)))
}

/** A place that shows icons: the desktop itself, or an open folder. */
export function field(where: string, box: HTMLElement, desk: Ground) {
  const on = new Set<string>(), free = where !== 'desk'
  let items: Item[] = [], cells = new Map<string, Cell>(), rows = 1, cols = 1, naming = false, stale = false
  const el = (id: string) => [...box.querySelectorAll<HTMLElement>('.shortcut')].find(x => x.dataset.id === id)
  const mark = () => box.querySelectorAll<HTMLElement>('.shortcut').forEach(b => { b.setAttribute('aria-pressed', String(on.has(b.dataset.id!))) })
  function only(id: string) { on.clear(); on.add(id); mark() }
  function draw() {
    if (naming) { stale = true; return }
    const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.shortcut'), back = focused && box.contains(focused) ? focused.dataset.id! : ''
    items = filing.items(where)
    for (const id of on) if (!items.some(i => i.id === id)) on.delete(id)
    const kids = items.map(icon)
    if (!free) {
      rows = Math.max(1, Math.floor((box.clientHeight - 4 * u) / (CELL.h * u))); cols = Math.max(1, Math.floor(box.clientWidth / (CELL.w * u)))
      cells = layOut(items, rows, cols)
      kids.forEach((k, n) => { const [c, r] = cells.get(items[n].id)!; k.style.left = `${c * CELL.w * u}px`; k.style.top = `${(4 + r * CELL.h) * u}px` })
    }
    fill(box, kids.length || !free ? kids : h('p', { class: 'none' }, where === 'bin' ? 'The Recycle Bin is empty.' : 'This folder is empty. Drag rooms and pictures here.'))
    mark()
    if (back) (el(back) ?? box).focus({ preventScroll: true })
  }
  const chosen = () => items.filter(i => on.has(i.id))

  // ---- What you can do with them
  function open(l = chosen()) {
    if (where === 'bin') { if (l[0]) details(l[0]); return }
    for (const i of l.filter(i => i.kind === 'folder' || i.id === 'app:bin')) openFolder(i.kind === 'folder' ? i.id : 'bin', desk)
    const i = l.find(i => i.kind !== 'folder' && i.id !== 'app:bin')
    if (!i) return
    if (i.kind === 'room') go(`/r/${i.ref}`)
    else if (i.kind === 'drawing') go(`/d/${i.ref}`)
    else if (i.kind === 'art') go(`/art/${i.ref}`)
    else if (i.ref === 'daily') go('/daily')
    else if (i.ref === 'plaza') openHome('/#plaza')
    else if (i.ref === 'toy') openToy()
    else if (i.ref === 'ideas') ideas()
    else if (i.ref === 'timer') timer()
    else if (i.ref === 'games') games()
    else if (i.ref === 'amp') player()
    else if (i.ref === 'notes') notepad()
    else if (i.ref === 'help') go('/about')
    else openHome(i.ref === 'paint' ? '/#paint' : '/#rooms')
  }
  function remove(l = chosen()) {
    if (!l.length) return
    if (where === 'bin') return void forever(l.map(i => i.id))
    const gone = filing.bin(l.map(i => i.id))
    if (!gone.length) { cue('no'); toast(l[0].id === OLDER ? 'Older Rooms fills up by itself, so it can’t be deleted.' : `${nameOf(l[0])} has to stay on the desktop.`); return }
    filed()
    toast(say('trash', gone.length === 1 ? nameOf(l.find(i => i.id === gone[0])!) : count(gone.length, 'item')), ['Undo', () => { filing.restore(gone); filed() }])
  }
  function rename(i = chosen()[0]) {
    if (!i || where === 'bin') return
    if (filing.fixed(i.id)) { cue('no'); toast(`${nameOf(i)} can’t be renamed.`); return }
    const b = el(i.id), label = b?.querySelector<HTMLElement>('.label')
    if (!b || !label) return
    only(i.id)
    naming = true
    const was = nameOf(i), input = h('input', { type: 'text', value: was, maxlength: '40', 'aria-label': 'New name', class: 'naming', style: b.style.cssText })
    // Beside the icon, not in it: a button would swallow the space bar.
    const slot = h('div', { class: 'renamer', style: free ? '' : b.style.cssText }, input)
    input.style.cssText = ''
    if (free) { const p = b.getBoundingClientRect(), q = box.getBoundingClientRect(); slot.style.left = `${p.x - q.x + box.scrollLeft}px`; slot.style.top = `${p.y - q.y + box.scrollTop}px` }
    label.style.visibility = 'hidden'
    box.append(slot)
    input.focus(); input.select()
    let over = false
    const end = (keep: boolean) => {
      if (over) return
      over = true
      naming = false
      const name = input.value.trim()
      slot.remove()
      if (keep && name !== was && (name || i.kind !== 'art')) {
        filing.rename(i.id, name)
        const app = i.kind === 'room' && apps.get(`/r/${i.ref}`)
        if (app) apps.open({ ...app, title: `${name || prettyCode(i.ref)} - Paint` })
        if (i.kind === 'art') { const f = faces.get(i.id); if (f) f.name = name; dispatchEvent(new CustomEvent('wp-named', { detail: { id: i.ref, name } })); void shelf.patch(i.ref, { name }).then(() => dispatchEvent(new Event('wp-art'))) }
        filed()
      } else draw()
      if (stale) { stale = false; draw() }
      el(i.id)?.focus()
    }
    input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); end(e.key === 'Enter') } })
    input.addEventListener('blur', () => end(true))
    slot.addEventListener('pointerdown', e => e.stopPropagation())
  }
  function newFolder(cell?: Cell) { const id = filing.folder(cell); filed(); only(id); rename(items.find(i => i.id === id)) }
  function menuFor(i: Item): Line[] {
    const l = chosen(), many = l.length > 1
    if (where === 'bin') return [{ name: 'Restore', bold: true, run: () => putBack(l.map(x => x.id)) }, null, { name: 'Delete...', keys: 'Del', run: () => remove(l) }, null, { name: 'Properties', run: () => details(i), off: many }]
    const out: Line[] = [{ name: 'Open', bold: true, run: () => open(l) }]
    if (i.id === 'app:bin') return [...out, { name: 'Empty Recycle Bin...', run: emptyBin, off: !filing.items('bin').length }]
    if (i.kind === 'room' && !many) out.push({ name: 'Copy Invite Link', run: () => void shareOrigin().then(o => copy(`${o}/r/${prettyCode(i.ref)}`)).then(() => toast(say('copied'))) })
    if (i.kind === 'art' && !many) out.push({ name: 'Set as Wallpaper', run: () => void wallFrom(i.ref) })
    if (where !== 'desk') out.push({ name: 'Move to Desktop', run: () => { filing.move(l.map(x => x.id), 'desk'); filed() } })
    if (i.kind === 'app') return [...out, null, { name: 'Properties', run: () => details(i), off: many }]
    return [...out, null, { name: 'Delete', keys: 'Del', run: () => remove(l), off: i.id === OLDER && !many }, { name: 'Rename', keys: 'F2', run: () => rename(i), off: many }, null, { name: 'Properties', run: () => details(i), off: many }]
  }
  const all = () => { items.forEach(i => on.add(i.id)); mark() }
  const arrange = (o: 'name' | 'type' | 'date') => () => { filing.arrange(o); filed() }
  const menuHere = (cell?: Cell): Line[] => where === 'desk' ? [{ name: 'Arrange Icons', sub: [{ name: 'by Name', on: filing.order === 'name', run: arrange('name') }, { name: 'by Type', on: filing.order === 'type', run: arrange('type') }, { name: 'by Date', on: filing.order === 'date', run: arrange('date') }] }, { name: 'Windows', sub: windowMenu() }, { name: 'Select All', keys: 'Ctrl+A', run: () => { all(); box.focus() } }, null, { name: 'New Folder', run: () => newFolder(cell) }, null, { name: 'Properties', run: openDisplay }]
    : [{ name: 'Select All', keys: 'Ctrl+A', off: !items.length, run: () => { all(); box.focus() } }, ...(where === 'bin' ? [null, { name: 'Empty Recycle Bin...', off: !items.length, run: emptyBin }] : [])]

  // ---- Mouse
  let press: { x: number; y: number; id: string; ids: string[]; ghost: HTMLElement | null; over: HTMLElement | null } | null = null, band: { x: number; y: number; el: HTMLElement; had: Set<string> } | null = null, touched = false
  const local = (e: { clientX: number; clientY: number }) => { const b = box.getBoundingClientRect(); return { x: e.clientX - b.x + box.scrollLeft, y: e.clientY - b.y + box.scrollTop } }
  const cellAt = (e: { clientX: number; clientY: number }): Cell => { const p = local(e); return [Math.floor(p.x / (CELL.w * u)), Math.max(0, Math.floor(p.y / (CELL.h * u)))] }
  box.addEventListener('pointerdown', e => {
    const b = (e.target as Element).closest<HTMLElement>('.shortcut'), id = b?.dataset.id, many = e.ctrlKey || e.metaKey
    touched = e.pointerType === 'touch'
    if (where === 'desk') for (const w of desk.ground.querySelectorAll('.win.active')) { w.classList.remove('active'); w.dispatchEvent(new Event('window')) }
    if (id) {
      if (e.button === 2) { if (!on.has(id)) only(id); return }
      if (e.button) return
      if (e.shiftKey && on.size) { const l = items.map(i => i.id), a = l.findIndex(i => on.has(i)), z = l.indexOf(id); l.slice(Math.min(a, z), Math.max(a, z) + 1).forEach(i => on.add(i)); mark() }
      else if (many) { if (on.has(id)) on.delete(id); else on.add(id); mark() }
      else if (!on.has(id)) only(id)
      b!.focus()
      if (touched) return
      // A folder window comes to the front on a press, and that shouldn't cover what's being dragged.
      press = { x: e.clientX, y: e.clientY, id, ids: [], ghost: null, over: null }
    } else {
      if (!many) { on.clear(); mark() }
      if (e.button || touched || (e.target !== box && !(e.target as Element).matches('.none'))) return
      const p = local(e)
      if (p.x - box.scrollLeft >= box.clientWidth) return
      box.focus({ preventScroll: true })
      band = { ...p, el: box.appendChild(h('i', { class: 'marquee', 'aria-hidden': 'true' })), had: new Set(on) }
      e.preventDefault()
    }
    addEventListener('pointermove', moved)
    addEventListener('pointerup', done)
    addEventListener('pointercancel', done)
    addEventListener('keydown', stop, true)
  })
  const target = (e: PointerEvent) => document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-drop]') ?? null
  function moved(e: PointerEvent) {
    if (band) {
      const p = local(e), q = { x: Math.max(0, Math.min(box.scrollWidth, p.x)), y: Math.max(0, Math.min(box.scrollHeight, p.y)) }, x0 = Math.min(band.x, q.x), y0 = Math.min(band.y, q.y), x1 = Math.max(band.x, q.x), y1 = Math.max(band.y, q.y)
      Object.assign(band.el.style, { left: `${x0}px`, top: `${y0}px`, width: `${x1 - x0}px`, height: `${y1 - y0}px` })
      on.clear()
      band.had.forEach(id => on.add(id))
      for (const b of box.querySelectorAll<HTMLElement>('.shortcut')) {
        // Only the picture and its name count, not the empty space around them.
        const hit = [...b.children].some(c => { const r = c.getBoundingClientRect(), a = local({ clientX: r.x, clientY: r.y }); return a.x < x1 && a.x + r.width > x0 && a.y < y1 && a.y + r.height > y0 })
        if (hit) { if (band.had.has(b.dataset.id!)) on.delete(b.dataset.id!); else on.add(b.dataset.id!) }
      }
      mark()
      return
    }
    if (!press) return
    if (!press.ghost) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < 5) return
      if (!on.has(press.id)) return
      press.ids = [...on]
      const g = press.ghost = document.body.appendChild(h('div', { class: 'ghost', 'aria-hidden': 'true' }))
      for (const id of press.ids) { const b = el(id); if (!b) continue; const r = b.getBoundingClientRect(), c = b.cloneNode(true) as HTMLElement; c.removeAttribute('data-drop'); c.style.cssText = `position:absolute;left:${r.x}px;top:${r.y}px`; g.append(c) }
    }
    press.ghost.style.translate = `${e.clientX - press.x}px ${e.clientY - press.y}px`
    const t = target(e), over = t && !(t.dataset.id && press.ids.includes(t.dataset.id)) && t.classList.contains('shortcut') ? t : null
    if (over !== press.over) { press.over?.classList.remove('into'); over?.classList.add('into'); press.over = over }
  }
  function done(e: Event | null) {
    removeEventListener('pointermove', moved); removeEventListener('pointerup', done); removeEventListener('pointercancel', done); removeEventListener('keydown', stop, true)
    if (band) { band.el.remove(); band = null; const first = items.find(i => on.has(i.id)); if (first) el(first.id)?.focus({ preventScroll: true }) }
    const p = press
    press = null
    if (!p) return
    p.ghost?.remove(); p.over?.classList.remove('into')
    if (!(e instanceof PointerEvent) || e.type !== 'pointerup') return
    if (!p.ghost) { if (on.size > 1 && on.has(p.id) && !e.ctrlKey && !e.metaKey && !e.shiftKey) only(p.id); return }
    const t = target(e), to = t?.dataset.id && p.ids.includes(t.dataset.id) ? where : t?.dataset.drop
    if (!to) return
    if (to === 'bin') { if (where !== 'bin') remove(items.filter(i => p.ids.includes(i.id))); return }
    if (to !== where) {
      if (where === 'bin') filing.restore(p.ids)
      const at = to === 'desk' ? dropCell(e) : undefined
      filing.move(p.ids, to)
      if (at) for (const id of p.ids) if (filing.where(id) === 'desk') filing.pin(new Map([[id, at]]))
      return filed()
    }
    if (where !== 'desk') return
    const by: Cell = [Math.round((e.clientX - p.x) / (CELL.w * u)), Math.round((e.clientY - p.y) / (CELL.h * u))]
    if (!by[0] && !by[1]) return
    filing.pin(shift(cells, p.ids, by, rows, cols))
    filed()
  }
  const dropCell = (e: PointerEvent): Cell => { const b = desk.ground.getBoundingClientRect(); return [Math.max(0, Math.floor((e.clientX - b.x) / (CELL.w * u))), Math.max(0, Math.floor((e.clientY - b.y) / (CELL.h * u)))] }
  const stop = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null) } }
  // A mouse picks things out first and opens them on the second click. Fingers and screen readers open them straight away.
  box.addEventListener('click', e => {
    const id = (e.target as Element).closest<HTMLElement>('.shortcut')?.dataset.id
    if (id && (touched || e.detail === 0)) { touched = false; only(id); open() }
  })
  box.addEventListener('dblclick', e => { if ((e.target as Element).closest('.shortcut') && !e.ctrlKey && !e.shiftKey) open() })
  box.addEventListener('contextmenu', e => {
    if ((e.target as Element).closest('input')) return
    e.preventDefault()
    const id = (e.target as Element).closest<HTMLElement>('.shortcut')?.dataset.id, i = items.find(x => x.id === id)
    touched = false
    if (i && !on.has(i.id)) only(i.id)
    if (!i) { on.clear(); mark() }
    // The keyboard's menu key has no position of its own.
    const r = e.button === 2 || e.clientX || e.clientY ? null : (i ? el(i.id) : box)?.getBoundingClientRect()
    dropMenu(r ? { x: r.x + 20, y: r.y + 20 } : { x: e.clientX, y: e.clientY }, i ? menuFor(i) : menuHere(where === 'desk' && !r ? cellAt(e) : undefined))
  })

  // ---- Keyboard
  let typed = '', typing = 0
  box.addEventListener('keydown', e => {
    if ((e.target as Element).closest('input')) return
    const c = e.ctrlKey || e.metaKey, stopIt = () => { e.preventDefault(); e.stopPropagation() }, f = (document.activeElement as HTMLElement).dataset.id
    if (e.key === 'Enter') { stopIt(); if (!on.size && f) only(f); open() }
    else if (e.key === ' ' && f) { stopIt(); if (c && on.has(f)) on.delete(f); else on.add(f); mark() }
    else if (e.key === 'F2') { stopIt(); rename() }
    else if (e.key === 'Delete' || (e.key === 'Backspace' && c)) { stopIt(); remove() }
    else if (e.key === 'Escape') { on.clear(); mark() }
    else if (c && e.key.toLowerCase() === 'a') { stopIt(); all() }
    else if (e.key.startsWith('Arrow')) {
      stopIt()
      const l = [...box.querySelectorAll<HTMLElement>('.shortcut')], from = l.find(b => b.dataset.id === f)
      if (!from) { l[0]?.focus(); if (l[0]) only(l[0].dataset.id!); return }
      const a = from.getBoundingClientRect(), side = e.key === 'ArrowLeft' || e.key === 'ArrowRight', sign = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1
      let best: HTMLElement | null = null, near = Infinity
      for (const b of l) { const r = b.getBoundingClientRect(), along = (side ? r.x - a.x : r.y - a.y) * sign, across = Math.abs(side ? r.y - a.y : r.x - a.x), d = along + across * 3; if (along > 4 && d < near) { near = d; best = b } }
      if (best) { best.focus(); if (e.shiftKey) { on.add(best.dataset.id!); mark() } else only(best.dataset.id!) }
    } else if (!c && !e.altKey && e.key.length === 1 && /\S/.test(e.key)) {
      // Typing a name jumps to it.
      stopIt()
      clearTimeout(typing); typing = window.setTimeout(() => { typed = '' }, 700)
      typed += e.key.toLowerCase()
      const i = items.find(x => nameOf(x).toLowerCase().startsWith(typed))
      if (i) { only(i.id); el(i.id)?.focus() }
    }
  })
  const again = () => { if (!box.isConnected && shown) return close(); shown ||= box.isConnected; draw() }
  let shown = false
  const seeArt = () => void look(free ? filing.items(where) : filing.items('desk').flatMap(i => i.kind === 'folder' ? [i, ...filing.items(i.id)] : [i])).then(again)
  addEventListener('wp-desk', again)
  addEventListener('wp-art', seeArt)
  const fits = new ResizeObserver(() => { shown = true; if (!free) draw() })
  fits.observe(box)
  function close() { removeEventListener('wp-desk', again); removeEventListener('wp-art', seeArt); fits.disconnect() }
  box.tabIndex = -1
  box.dataset.drop = where
  draw()
  seeArt()
  return { close, count: () => items.length }
}

// ---- Folders and the bin
export function openFolder(id: string, desk: Ground) {
  const bin = id === 'bin', old = [...desk.ground.querySelectorAll<HTMLElement>('.drawer')].find(w => w.dataset.folder === id)
  if (old) return front(old)
  const list = h('div', { class: 'files', role: 'group' }), said = h('span', { class: 'say' })
  const title = () => bin ? 'Recycle Bin' : nameOf(filing.items('desk').find(i => i.id === id) ?? { id, kind: 'folder', ref: refOf(id), at: 0 })
  const back = h('button', { type: 'button', class: 'btn', onclick: () => putBack(filing.items('bin').map(i => i.id)) }, 'Restore All'), empty = h('button', { type: 'button', class: 'btn', onclick: () => emptyBin() }, 'Empty')
  const n = desk.ground.querySelectorAll('.drawer').length % 6
  const w = win({ title: title(), cls: 'drawer', pic: bin ? 'trash' : 'folder', status: h('div', { class: 'statusbar' }, said, h('span', null, '')), close: () => { away(w, 'gone'); f.close(); removeEventListener('wp-desk', sum); desk.remove(w) } }, bin && h('div', { class: 'row strip3' }, back, empty), list)
  w.dataset.folder = id
  w.style.setProperty('--n', String(n))
  function sum() {
    if (!bin && filing.where(id) !== 'desk') { if (w.isConnected) w.querySelector<HTMLElement>('.ctl.close')!.click(); return }
    const c = filing.items(id).length
    said.textContent = count(c, 'object')
    back.disabled = empty.disabled = !c
    w.setAttribute('aria-label', title()); w.querySelector('.bar .name')!.textContent = title()
    w.dispatchEvent(new Event('window'))
  }
  const f = field(id, list, desk)
  addEventListener('wp-desk', sum)
  desk.add(w)
  sum()
  list.focus()
}
function putBack(ids: string[]) { if (!ids.length) return; filing.restore(ids); filed(); dispatchEvent(new Event('wp-art')); toast(ids.length === 1 ? 'Put it back.' : `Put ${count(ids.length, 'item')} back.`) }
function emptyBin() { void forever(filing.items('bin').map(i => i.id)) }
async function forever(ids: string[]) {
  const l = filing.items('bin').filter(i => ids.includes(i.id))
  if (!l.length) return
  // The question names what's going, so find the names first.
  await look(l).catch(() => {})
  const every = l.flatMap(i => i.kind === 'folder' ? filing.items(i.id) : [i]), pics = l.filter(i => i.whole).length, rooms = every.filter(i => i.kind === 'room').length, own = every.filter(i => i.kind === 'drawing').length, links = every.filter(i => i.kind === 'art' && !i.whole).length
  const d = modal(ids.length === 1 ? 'Delete for good' : 'Empty Recycle Bin', 'small', h('p', null, l.length === 1 ? `Delete “${nameOf(l[0])}” for good?` : `Delete these ${l.length} items for good?`),
    h('ul', { class: 'plain', style: 'margin-top:8px' }, [pics && `${count(pics, 'picture')} will be deleted from this device.`, own && `${count(own, 'drawing')} will be deleted from this list, and you won’t be able to open ${own === 1 ? 'it' : 'them'} again.`, rooms && `This browser will forget ${count(rooms, 'room')}. You can still get back in with the code or link.`, links && `${count(links, 'desktop icon')} will go. The picture${links === 1 ? ' stays' : 's stay'} in your gallery.`].filter(Boolean).map(t => h('li', null, t as string))),
    h('div', { class: 'row ends', style: 'margin-top:12px' }, h('button', { type: 'button', class: 'btn main', onclick: () => { d.close(); void purge(ids).then(() => cue('lock')) } }, 'Delete'), h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel')))
}
const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeStyle: 'short' })
function details(i: Item) {
  const f = faces.get(i.id), type = { app: 'System', room: 'Private room', drawing: 'Drawing', art: 'Picture', folder: 'Folder' }[i.kind]
  const rows: [string, string][] = [['Type', type]]
  if (i.kind === 'room' || i.kind === 'drawing') { rows.push(['Code', prettyCode(i.ref)]); if (filing.where(i.id) !== 'bin') rows.push(['Last opened', day.format(i.at)]) }
  if (i.kind === 'art' && f) rows.push(['Size', `${f.w} by ${f.h} pixels`], ['Changed', day.format(f.at)])
  if (i.kind === 'folder') rows.push(['Contains', inside(i.id)])
  if (i.id === 'app:paint') rows.push(['Contains', count(pictureCount(), 'picture')])
  const d = modal(`${nameOf(i)} Properties`, 'small', f?.url && h('img', { class: 'big-face', src: f.url, alt: '' }), h('dl', { class: 'props' }, rows.map(([k, v]) => [h('dt', null, `${k}:`), h('dd', null, v)])), h('div', { class: 'row ends', style: 'margin-top:12px' }, h('button', { type: 'button', class: 'btn main', onclick: () => d.close() }, 'OK')))
}
async function wallFrom(id: string) {
  const got = await shelf.load(id).catch(() => null)
  if (!got) return toast(trouble('badpic'))
  const { doc } = got, c = h('canvas', { width: doc.w, height: doc.h })
  c.getContext('2d')!.putImageData(new ImageData(doc.flat(), doc.w, doc.h), 0, 0)
  await setPicture(c, 'tile')
}
/** Puts a picture from the gallery on the desktop. */
export function pinArt(id: string) {
  const had = filing.where(`art:${id}`) === 'desk'
  filing.show(`art:${id}`)
  filed()
  dispatchEvent(new Event('wp-art'))
  return had
}
