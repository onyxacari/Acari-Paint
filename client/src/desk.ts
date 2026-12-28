import { layer, light } from './layer.ts'
import { plain, scheme } from './manner.ts'
import { sprite } from './sprites.ts'
import { type Child, ctl, fill, h, store } from './dom.ts'
import { type Slot, cascade, inside, snapped, tiles } from './layout.ts'
import { calm, chime, senses } from './feel.ts'
import { type Item as Line, dropMenu, startMenu } from './menubar.ts'
import { apps } from './apps.ts'
import { field } from './icons.ts'
import { calendar, volume } from './pops.ts'
import { ART, BIG } from './pix.ts'
import { checkLink, linked, server, serverName } from './link.ts'
import { FILE, go, here } from './router.ts'
import { isDark, lookMenu, onTheme, setDark } from './theme.ts'
import { room, u } from './unit.ts'

let top = 3
const svg = (cls: string, html: string) => { const s = h('span', { class: cls, 'aria-hidden': 'true' }); s.innerHTML = html; return s }
export const picture = (name: keyof typeof BIG) => svg('art', BIG[name])
export const art = (name: keyof typeof ART) => svg('art', ART[name])
export const bar = (title: Child, ...acts: Child[]) => h('header', { class: 'bar' }, h('span', { class: 't' }, title), ...acts)

/** Turns wherever the stylesheet put a window into a position of its own, so it can be moved or sized. */
function pin(el: HTMLElement) {
  if (el.dataset.pinned) return
  const b = el.getBoundingClientRect(), d = el.parentElement!.getBoundingClientRect()
  el.dataset.pinned = 'yes'
  Object.assign(el.style, { left: `${b.x - d.x}px`, top: `${b.y - d.y}px`, width: `${b.width}px`, height: `${b.height}px`, right: 'auto', bottom: 'auto' })
}
function unpin(el: HTMLElement) { delete el.dataset.pinned; delete el.dataset.tiled; delete el.dataset.zone; for (const k of ['left', 'top', 'width', 'height', 'right', 'bottom'] as const) el.style[k] = '' }
/** Whether this window can be dragged about at all: not when it fills the screen, or on a phone. */
const loose = (el: HTMLElement) => room() !== 'slim' && (!el.dataset.mini || el.dataset.mini === 'notes' || el.dataset.mini === 'timer') && !el.classList.contains('big')

/** Keeps enough of the title bar on the desktop to grab, and its top edge always. */
function keepIn(el: HTMLElement) {
  const d = el.parentElement!
  el.style.left = `${Math.max(60 * u - el.offsetWidth, Math.min(d.clientWidth - 60 * u, el.offsetLeft))}px`
  el.style.top = `${Math.max(0, Math.min(d.clientHeight - 20 * u, el.offsetTop))}px`
}
const slotOf = (el: HTMLElement): Slot => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight })
const put = (el: HTMLElement, b: Slot) => Object.assign(el.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px`, right: 'auto', bottom: 'auto' })
const ZONES: Record<string, (W: number, H: number) => Slot> = (() => {
  const half = (l: number, t: number, tall: boolean) => (W: number, H: number) => { const w = Math.round(W / 2), h = Math.round(H / 2); return { x: l ? w : 0, y: t ? h : 0, w: l ? W - w : w, h: tall ? H : t ? H - h : h } }
  return { left: half(0, 0, true), right: half(1, 0, true), nw: half(0, 0, false), ne: half(1, 0, false), sw: half(0, 1, false), se: half(1, 1, false) }
})()
/** Where each kind of window was last left, in retro pixels, so it's there next time. */
const spots = (): Record<string, [number, number, number, number]> => { try { return JSON.parse(store.get('spots') ?? '{}') } catch { return {} } }
function remember(el: HTMLElement) {
  if (room() !== 'wide' || !el.dataset.snaps || el.dataset.tiled || el.dataset.zone || el.classList.contains('big')) return
  const s = slotOf(el)
  store.set('spots', JSON.stringify({ ...spots(), [el.classList[1]]: [s.x, s.y, s.w, s.h].map(v => Math.round(v / u)) }))
}
function recall(el: HTMLElement) {
  const s = room() === 'wide' && el.dataset.snaps && !el.classList.contains('big') ? spots()[el.classList[1]] : null
  if (!Array.isArray(s) || s.length !== 4 || !s.every(Number.isFinite)) return
  const [x, y, w, t] = s.map(v => v * u)
  el.dataset.pinned = 'yes'
  put(el, { x, y, w, h: t })
}
const others = (el: HTMLElement) => [...el.parentElement!.querySelectorAll<HTMLElement>(':scope > .win:not(.min, .gone, .big)')].filter(w => w !== el)
/** The size a window was before it was snapped to half the screen. */
const before = new WeakMap<HTMLElement, { w: number; h: number }>()
/** The screen's edges ask for a half, its corners for a quarter, and the top for all of it. */
function edgeAt(e: PointerEvent) {
  const l = e.clientX <= 2, r = e.clientX >= innerWidth - 3, m = Math.min(90 * u, innerHeight / 5)
  if (l || r) return e.clientY < m ? l ? 'nw' : 'ne' : e.clientY > innerHeight - m ? l ? 'sw' : 'se' : l ? 'left' : 'right'
  return e.clientY <= 2 ? 'top' : ''
}
function movable(el: HTMLElement, handle: HTMLElement, grow: () => void) {
  let from: { id: number; x: number; y: number; l: number; t: number; held: boolean } | null = null, zone = '', box: HTMLElement | null = null
  handle.addEventListener('pointerdown', e => {
    if (e.button || room() === 'slim' || (e.target as Element).closest('button')) return
    if (from) return
    from = { id: e.pointerId, x: e.clientX, y: e.clientY, l: 0, t: 0, held: false }
    handle.setPointerCapture(e.pointerId)
  })
  handle.addEventListener('pointermove', e => {
    // A second finger, or a palm, has no say in where the window goes.
    if (!from || e.pointerId !== from.id) return
    const d = el.parentElement!
    if (!from.held) {
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < (e.pointerType === 'touch' ? 8 : 4)) return
      from.held = true
      // Dragging a maximized or snapped window by its bar shrinks it back under the pointer.
      const was = el.getBoundingClientRect(), share = (from.x - was.x) / was.width, small = before.get(el)
      const big = el.classList.contains('big')
      if (big) grow()
      pin(el)
      delete el.dataset.zone
      if (small) { el.style.width = `${small.w}px`; el.style.height = `${small.h}px`; before.delete(el) }
      if (big || small) {
        // One that fills the desktop even when restored gets a size worth moving.
        if (el.offsetWidth >= d.clientWidth - 4 * u) { el.style.width = `${Math.round(d.clientWidth * 0.7)}px`; el.style.height = `${Math.round(d.clientHeight * 0.75)}px` }
        const o = d.getBoundingClientRect()
        el.style.left = `${from.x - o.x - share * el.offsetWidth}px`; el.style.top = `${from.y - o.y - 9 * u}px`
      }
      delete el.dataset.tiled
      from.l = el.offsetLeft; from.t = el.offsetTop
    }
    // Never quite off the desktop, and always on whole pixels.
    el.style.left = `${from.l + Math.round((e.clientX - from.x) / u) * u}px`
    el.style.top = `${from.t + Math.round((e.clientY - from.y) / u) * u}px`
    // Holding Alt moves it freely.
    if (windows.grid && !e.altKey) { const b = snapped({ x: parseFloat(el.style.left), y: parseFloat(el.style.top), w: el.offsetWidth, h: el.offsetHeight }, others(el).map(slotOf), d.clientWidth, d.clientHeight, 8 * u, 8 * u); el.style.left = `${b.x}px`; el.style.top = `${b.y}px` }
    keepIn(el)
    const at = !el.dataset.snaps || !windows.grid ? '' : edgeAt(e)
    if (at !== zone) { zone = at; box?.remove(); box = at ? d.appendChild(h('i', { class: `snap ${at}`, 'aria-hidden': 'true' })) : null }
  })
  const end = (e: Event) => {
    if (!from || (e as PointerEvent).pointerId !== from.id) return
    const moved = from.held
    from = null
    box?.remove(); box = null
    const at = zone, d = el.parentElement
    zone = ''
    if (moved && d && windows.auto) { const m = e as PointerEvent, o = d.getBoundingClientRect(); return swap(el, m.clientX - o.x, m.clientY - o.y) }
    if (moved && d && !at) remember(el)
    if (!at || e.type !== 'pointerup' || !d) return
    if (at === 'top') return grow()
    before.set(el, { w: el.offsetWidth, h: el.offsetHeight })
    el.dataset.zone = at
    put(el, ZONES[at](d.clientWidth, d.clientHeight))
  }
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) handle.addEventListener(t, end)
}
/** Every edge and corner of the frame can be dragged, and the corner has a grip to say so. */
function sizable(el: HTMLElement, grip: HTMLElement) {
  let from: { id: number; x: number; y: number; l: number; t: number; w: number; h: number; dx: number; dy: number } | null = null
  const edge = (e: PointerEvent): [number, number] => {
    if (e.target === grip) return [1, 1]
    if (e.target !== el) return [0, 0]
    const b = el.getBoundingClientRect(), touch = e.pointerType === 'touch', m = (touch ? 26 : 14) * u, near = (v: number, a: number, z: number) => v - a < 5 * u ? -1 : z - v < 5 * u ? 1 : 0
    let dx = near(e.clientX, b.left, b.right), dy = near(e.clientY, b.top, b.bottom)
    if (dy && !dx) dx = e.clientX - b.left < m ? -1 : b.right - e.clientX < m ? 1 : 0
    if (dx && !dy) dy = e.clientY - b.top < m ? -1 : b.bottom - e.clientY < m ? 1 : 0
    return [dx, dy]
  }
  el.addEventListener('pointermove', e => {
    if (!from) { const [x, y] = loose(el) ? edge(e) : [0, 0]; el.dataset.edge = !x && !y ? '' : !y ? 'ew' : !x ? 'ns' : x === y ? 'nwse' : 'nesw'; return }
    if (e.pointerId !== from.id) return
    const min = { w: 180 * u, h: el.classList.contains('shelf') ? Math.min(el.parentElement!.clientHeight, 290 * u) : 90 * u }, by = (v: number) => Math.round(v / u) * u
    let w = Math.max(min.w, from.w + by(e.clientX - from.x) * from.dx), t = Math.max(min.h, from.h + by(e.clientY - from.y) * from.dy)
    if (windows.grid && !e.altKey) {
      const d = el.parentElement!, l = others(el).map(slotOf), reach = 8 * u, near = (v: number, lines: number[]) => { const g = lines.reduce((a, b) => Math.abs(b - v) < Math.abs(a - v) ? b : a); return Math.abs(g - v) <= reach ? g : v }
      if (from.dx > 0) w = Math.max(min.w, near(from.l + w, [d.clientWidth, ...l.flatMap(o => [o.x, o.x + o.w])]) - from.l)
      else if (from.dx < 0) w = Math.max(min.w, from.l + from.w - near(from.l + from.w - w, [0, ...l.flatMap(o => [o.x, o.x + o.w])]))
      if (from.dy > 0) t = Math.max(min.h, near(from.t + t, [d.clientHeight, ...l.flatMap(o => [o.y, o.y + o.h])]) - from.t)
      else if (from.dy < 0) t = Math.max(min.h, from.t + from.h - near(from.t + from.h - t, [0, ...l.flatMap(o => [o.y, o.y + o.h])]))
    }
    if (from.dx) { el.style.width = `${w}px`; if (from.dx < 0) el.style.left = `${from.l + from.w - w}px` }
    if (from.dy) { el.style.height = `${t}px`; if (from.dy < 0) el.style.top = `${Math.max(0, from.t + from.h - t)}px` }
  })
  el.addEventListener('pointerdown', e => {
    const [dx, dy] = e.button || from || !loose(el) ? [0, 0] : edge(e)
    if (!dx && !dy) return
    e.preventDefault()
    pin(el)
    from = { id: e.pointerId, x: e.clientX, y: e.clientY, l: el.offsetLeft, t: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight, dx, dy }
    el.setPointerCapture(e.pointerId)
  })
  for (const t of ['pointerup', 'pointercancel'] as const) el.addEventListener(t, e => { if (e.pointerId === from?.id) { from = null; before.delete(el); delete el.dataset.zone; delete el.dataset.tiled; keepIn(el); remember(el) } })
}

export interface Win { title: string; cls: string; pic: keyof typeof ART; menu?: HTMLElement; status?: HTMLElement; /** Fills the desktop to begin with. */ big?: boolean; /** A dialog: no minimize, maximize or sizing. */ fixed?: boolean; close?: () => void; /** Its address, which keeps a button on the taskbar while you're elsewhere. */ app?: string }
/** A window on the desktop. `min` puts it away on the taskbar, `gone` closes it until its icon is opened. */
export function win({ title, cls, pic, menu, status, big, fixed, close, app }: Win, ...kids: Child[]) {
  const max = h('span', { class: 'swap' }), grip = h('i', { class: 'grip', 'aria-hidden': 'true' })
  const paintMax = () => { const on = el.classList.contains('big'); fill(max, ctl(on ? 'restore' : 'max', on ? 'Restore' : 'Maximize', grow)) }
  const grow = () => { if (el.dataset.mini) return; chime(el.classList.toggle('big') ? 'grow' : 'shrink'); paintMax(); front(el) }
  const b = bar([art(pic), h('span', { class: 'name' }, title)], !fixed && ctl('min', 'Minimize', () => away(el, 'min')), !fixed && max, ctl('close', 'Close', () => { if (app && !app.startsWith('/#')) apps.drop(app); if (close) close(); else away(el, 'gone') }))
  const el: HTMLElement = h('section', { class: `win ${cls}${big ? ' big' : ''}`, 'aria-label': title, 'data-art': pic, 'data-app': app, 'data-snaps': fixed ? undefined : 'yes' }, b, menu, h('div', { class: 'in' }, ...kids), status, !fixed && grip)
  if (status) status.classList.add('gripped')
  paintMax()
  if (!fixed) { b.addEventListener('dblclick', e => { if (room() !== 'slim' && !(e.target as Element).closest('button')) grow() }); sizable(el, grip) }
  el.addEventListener('pointerdown', () => front(el))
  el.addEventListener('focusin', () => front(el))
  movable(el, b, grow)
  b.addEventListener('contextmenu', e => { e.preventDefault(); if (!(e.target as Element).closest('button')) dropMenu({ x: e.clientX, y: e.clientY }, sysMenu(el)) })
  return el
}
/** A new name for a window that's already open, on its title bar and on the taskbar. */
export function retitle(w: HTMLElement, name: string) { w.querySelector('.bar .name')!.textContent = name; w.setAttribute('aria-label', name); changed(w) }
const changed = (el: Element) => el.dispatchEvent(new Event('window'))
/** Opens a window if it was put away, and brings it to the front. */
export function front(el: HTMLElement) {
  if (el.classList.contains('active')) return
  for (const w of el.parentElement?.querySelectorAll('.win.active') ?? []) { w.classList.remove('active'); changed(w) }
  if (el.matches('.min, .gone')) chime(el.classList.contains('min') ? 'grow' : 'open')
  el.classList.remove('min', 'gone')
  el.classList.add('active')
  // The little programs float over whatever you're doing.
  el.style.zIndex = String(++top + (el.dataset.mini ? 1e6 : 0))
  changed(el)
}
/** Restore, Minimize, Maximize, Close: the menu behind a title bar or a taskbar button. */
function sysMenu(w: HTMLElement): Line[] {
  const put = w.classList.contains('min'), big = w.classList.contains('big'), press = (c: string) => () => w.querySelector<HTMLElement>(`:scope > .bar .ctl${c}`)?.click(), fixed = !w.dataset.snaps && !w.dataset.mini
  return [{ name: 'Restore', off: !put && !big, run: () => { if (put) front(w); else press('.restore')() } }, { name: 'Minimize', off: put || fixed, run: press('.min') }, { name: 'Maximize', off: big || fixed || !!w.dataset.mini || room() === 'slim', run: () => { front(w); press('.max')() } }, null, { name: 'Close', bold: true, run: press('.close') }]
}
/** `quiet` is for when the desktop does it by itself. */
export function away(el: HTMLElement, how: 'min' | 'gone', quiet = false) {
  if (!quiet) chime(how === 'min' ? 'shrink' : 'shut')
  el.classList.remove('active')
  el.classList.add(how)
  changed(el)
  // The next window down becomes the active one.
  const rest = [...el.parentElement!.querySelectorAll<HTMLElement>('.win:not(.min, .gone)')].sort((a, b) => +b.style.zIndex - +a.style.zIndex)
  if (rest[0]) front(rest[0])
}

// ---- Arranging every window at once
/** The order windows were last tiled in, so moving one onto another can trade their places. */
let order: HTMLElement[] = []
const ground = () => document.querySelector<HTMLElement>('.screen > .desktop')
const open = (d: HTMLElement) => [...d.querySelectorAll<HTMLElement>(':scope > .win:not(.min, .gone)')].filter(w => w.dataset.snaps)
/** Icons on the desktop's left edge stay in reach. */
const clear = (d: HTMLElement) => d.closest('.home') ? 78 * u : 0
function arrange(how: 'tile' | 'cascade', quiet = false) {
  const d = ground()
  if (!d || room() === 'slim') return
  const l = open(d).filter(w => { if (!w.classList.contains('big')) return true; if (quiet) return false; w.querySelector<HTMLElement>(':scope > .bar .ctl.restore')?.click(); return true })
  if (!l.length) return
  const rank = (w: HTMLElement) => { const i = order.indexOf(w); return i < 0 ? 1e3 + (w.matches('.atelier-win, .easel, .full, .studio, .shelf') ? 0 : 1) : i }
  l.sort((a, b) => rank(a) - rank(b))
  order = l
  const W = d.clientWidth, H = d.clientHeight, at = how === 'tile' ? tiles(l.length, W, H, clear(d), 252 * u) : cascade(l.length, W, H, 24 * u, clear(d))
  l.forEach((w, i) => { before.delete(w); delete w.dataset.zone; w.dataset.pinned = 'yes'; w.dataset.tiled = how; put(w, at[i]); if (how === 'cascade') { w.style.zIndex = String(++top) } })
  if (how === 'cascade') front(l[l.length - 1])
}
let later = 0
const again = () => { if (!windows.auto) return; cancelAnimationFrame(later); later = requestAnimationFrame(() => arrange('tile', true)) }
/** In a tiled desktop, dropping a window on another trades their places. */
function swap(el: HTMLElement, x: number, y: number) {
  const o = others(el).find(w => { const b = slotOf(w); return x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h }), a = order.indexOf(el), b = o ? order.indexOf(o) : -1
  if (a >= 0 && b >= 0) [order[a], order[b]] = [order[b], order[a]]
  arrange('tile', true)
}
const tiled = () => !!ground()?.querySelector(':scope > .win[data-tiled=tile]:not(.min, .gone)')
let hidden: HTMLElement[] = []
export const windows = {
  tile: () => arrange('tile'),
  cascade: () => arrange('cascade'),
  /** Puts everything away, or brings back what was put away. */
  peek() {
    const d = ground(), l = d ? [...d.querySelectorAll<HTMLElement>('.win:not(.min, .gone)')].sort((a, b) => +a.style.zIndex - +b.style.zIndex) : []
    if (l.length) { hidden = l; for (const w of l) { w.classList.remove('active'); w.classList.add('min'); changed(w) } } else { for (const w of hidden) if (w.isConnected) front(w); hidden = [] }
  },
  /** Back to where each window was before tiling. */
  untile() { const d = ground(); if (d) for (const w of d.querySelectorAll<HTMLElement>('.win:not([data-mini])')) { before.delete(w); unpin(w); recall(w); if (w.dataset.pinned && !w.matches('.min, .gone')) keepIn(w); changed(w) } },
  /** Back to where each window starts out. */
  reset() { store.set('spots', '{}'); this.auto = false },
  get auto() { return store.get('autotile') === 'on' },
  set auto(on: boolean) { store.set('autotile', on ? 'on' : 'off'); if (on) arrange('tile'); else this.untile() },
  get grid() { return store.get('snap') === 'on' },
  set grid(on: boolean) { store.set('snap', on ? 'on' : 'off') },
}
export function windowMenu(): Line[] {
  const d = ground(), n = d ? open(d).length : 0, phone = room() === 'slim'
  return [{ name: 'Tile Windows', off: !n || phone, run: windows.tile }, { name: 'Cascade Windows', off: !n || phone, run: windows.cascade }, { name: 'Put Windows Back', off: phone, run: () => windows.reset() }, null,
    { name: 'Tile Automatically', on: windows.auto, off: phone, run: () => { windows.auto = !windows.auto } }, { name: 'Snap to Edges', on: windows.grid, off: phone, run: () => { windows.grid = !windows.grid } }, null, { name: n ? 'Show Desktop' : 'Show Windows', run: windows.peek }]
}

const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }), day = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' })
/** The two little lights by the clock: sound, and whether there's a connection. */
function tray() {
  const sound = h('button', { type: 'button', class: 'lamp', 'aria-haspopup': 'dialog', onclick: () => volume(sound, paint) }), wire = h('span', { class: 'lamp', role: 'img' })
  const paint = () => {
    sound.innerHTML = ART[senses.sound ? 'speaker' : 'hush']
    sound.title = senses.sound ? 'Volume' : 'Volume (muted)'
    sound.setAttribute('aria-label', sound.title)
    const on = FILE ? !!linked : navigator.onLine
    wire.innerHTML = ART[on ? 'online' : 'offline']
    wire.title = !FILE ? on ? 'Connected' : 'Offline' : !server() ? 'Not connected to a server' : on ? `Connected to ${serverName()}` : `No answer from ${serverName()}`
    wire.setAttribute('aria-label', wire.title)
  }
  const lamp = (cls: string, run: (b: HTMLElement) => void) => { const b: HTMLButtonElement = h('button', { type: 'button', class: `lamp ${cls}`, onclick: () => run(b) }); return b }
  const name = (b: HTMLElement, pic: keyof typeof ART, title: string) => { b.innerHTML = ART[pic]; b.title = title; b.setAttribute('aria-label', title) }
  // Pressing it again puts the windows back where they were.
  const tile = lamp('extra', () => { if (tiled()) windows.auto = false; else windows.tile() }), shade = lamp('', () => setDark(!isDark())), look = lamp('extra', b => dropMenu(b, lookMenu()))
  name(tile, 'tiles', 'Tile Windows'); name(look, 'screen', 'Look of the screen')
  look.setAttribute('aria-haspopup', 'menu')
  const dusk = () => name(shade, isDark() ? 'sun' : 'moon', isDark() ? 'Light windows' : 'Dark windows')
  dusk()
  const unhear = onTheme(() => { if (shade.isConnected || !shade.dataset.up) dusk(); else unhear() })
  requestAnimationFrame(() => { shade.dataset.up = 'yes' })
  paint()
  const watch = () => { if (wire.isConnected) paint(); else { removeEventListener('online', watch); removeEventListener('offline', watch); removeEventListener('wp-link', watch) } }
  addEventListener('online', watch)
  addEventListener('offline', watch)
  addEventListener('wp-link', watch)
  void checkLink()
  const clock: HTMLElement = h('button', { type: 'button', class: 'time', 'aria-haspopup': 'dialog', onclick: () => calendar(clock) })
  const tick = (first = false) => { const d = new Date(); clock.textContent = time.format(d); clock.title = day.format(d); if (first || clock.isConnected) setTimeout(tick, 60100 - (Date.now() % 60000)) }
  tick(true)
  return h('div', { class: 'notify' }, tile, look, shade, sound, wire, clock)
}
/** The strip along the bottom: Start, a button for each open window, and the tray. */
function taskbar(tasks: HTMLElement) {
  const start = h('button', { type: 'button', class: 'btn start', 'aria-haspopup': 'menu', onclick: () => dropMenu(start, startMenu(), 'Acari Paint') }, h('b', null, 'Menu'))
  const face = () => { const a = art('drop'); if (!plain()) { a.classList.add('own'); a.innerHTML = sprite(scheme().art) } start.querySelector('.art')?.remove(); start.prepend(a) }, off = onTheme(() => { if (start.isConnected || !start.dataset.up) face(); else off() })
  face()
  requestAnimationFrame(() => { start.dataset.up = 'yes' })
  return h('footer', { class: 'taskbar', oncontextmenu: (e: MouseEvent) => { if (e.defaultPrevented) return; e.preventDefault(); dropMenu({ x: e.clientX, y: e.clientY }, windowMenu()) } }, start, tasks, tray())
}
function task(w: HTMLElement) {
  const name = h('span'), pic = art(w.dataset.art as keyof typeof ART), b = h('button', { type: 'button', class: 'btn task', onclick: () => w.classList.contains('active') ? away(w, 'min') : front(w), oncontextmenu: (e: MouseEvent) => { e.preventDefault(); dropMenu(b, sysMenu(w)) } }, pic, name)
  if (w.dataset.mini === 'toy') pic.innerHTML = sprite(scheme().art)
  const paint = () => { const t = w.getAttribute('aria-label')!; if (name.textContent !== t) { name.textContent = t; b.title = t } b.hidden = w.classList.contains('gone'); b.setAttribute('aria-pressed', String(w.classList.contains('active'))) }
  w.addEventListener('window', paint)
  paint()
  return b
}

/** A button for something that's open but not on this screen. */
function elsewhere(a: { path: string; title: string; pic: string }) {
  const b: HTMLButtonElement = h('button', { type: 'button', class: 'btn task', title: a.title, 'aria-pressed': 'false', onclick: () => back(a.path), oncontextmenu: (e: MouseEvent) => { e.preventDefault(); dropMenu(b, [{ name: 'Open', bold: true, run: () => back(a.path) }, null, { name: 'Close', run: () => apps.drop(a.path) }]) } }, art(a.pic as keyof typeof ART), h('span', null, a.title))
  return b
}
function back(path: string) { if (path.startsWith('/#')) { apps.want(path); go('/') } else go(path) }

// ---- Little programs, which stay open from one screen to the next
const minis = new Map<string, HTMLElement>()
let stage: { ground: HTMLElement; add(w: HTMLElement): void; remove(w: HTMLElement): void } | null = null
/** Opens one, or brings it forward if it's already open. */
export function mini(id: string, make: () => HTMLElement) {
  const old = minis.get(id)
  if (old) { old.classList.remove('active'); return front(old) }
  if (!stage) return
  const w = make(), n = minis.size, d = stage.ground
  w.classList.add('gadget')
  w.dataset.mini = id
  w.dataset.pinned = 'yes'
  delete w.dataset.snaps
  // What's typed here isn't meant for the canvas behind.
  w.addEventListener('keydown', e => { if (!e.ctrlKey && !e.metaKey && !e.altKey) e.stopPropagation() })
  minis.set(id, w)
  chime('open')
  stage.add(w)
  // Beside the others while there's room, then overlapping by a title bar.
  const rest = [...minis.values()].filter(o => o !== w && !o.classList.contains('min')), edge = Math.min(d.clientWidth - 12 * u, ...rest.map(o => o.offsetLeft - 6 * u)), fits = edge - w.offsetWidth >= 4 * u
  Object.assign(w.style, { left: `${fits ? edge - w.offsetWidth : Math.max(4 * u, d.clientWidth - w.offsetWidth - (12 + n * 24) * u)}px`, top: `${Math.max(0, Math.min(d.clientHeight - w.offsetHeight - 8 * u, (40 + (fits ? 0 : n * 24)) * u))}px` })
}
/** After a little program changes size: back inside the desktop. */
export function refit(w: HTMLElement) { const d = w.parentElement; if (d && w.dataset.pinned) { w.style.left = `${Math.max(0, Math.min(w.offsetLeft, d.clientWidth - w.offsetWidth - 4 * u))}px`; w.style.top = `${Math.max(0, Math.min(w.offsetTop, d.clientHeight - w.offsetHeight - 4 * u))}px` } }
export function closeMini(id: string) { const w = minis.get(id); minis.delete(id); if (w) chime('shut'); if (w) stage?.remove(w) }

/** After the desktop changes size: tiles are laid again, halves stay halves, and the rest are kept inside. */
function settle(w: HTMLElement, d: HTMLElement) {
  if (!w.dataset.pinned) return
  if (w.dataset.mini) return keepIn(w)
  if (room() === 'slim') { before.delete(w); unpin(w); return }
  if (w.dataset.tiled) { cancelAnimationFrame(later); later = requestAnimationFrame(() => arrange(w.dataset.tiled as 'tile' | 'cascade', true)); return }
  const W = d.clientWidth, H = d.clientHeight
  if (w.dataset.zone) put(w, ZONES[w.dataset.zone](W, H)); else if (W && !w.matches('.min, .gone')) put(w, inside(slotOf(w), W, H))
}
/** The whole screen: icons, windows, and the taskbar. Every page is one of these. */
export function desktop(cls: string) {
  const col = h('nav', { class: 'icons', 'aria-label': 'Desktop' }), tasks = h('div', { class: 'tasks' }), ground = h('div', { class: 'desktop' }, col), el = h('main', { class: `screen ${cls}` }, ground, taskbar(tasks))
  const mine = new Map<HTMLElement, HTMLElement>()
  /** Buttons stay in the order things were opened. This screen's other windows follow the one they belong to. */
  function line() {
    const wins = [...mine.keys()], own = (p: string) => wins.find(w => w.dataset.app === p), out: HTMLElement[] = [], rest = wins.filter(w => !w.dataset.app || !apps.get(w.dataset.app))
    const main = here() === '/' ? undefined : wins.find(w => w.dataset.app)
    for (const a of apps.all()) { const w = own(a.path); if (a.path === '/#plaza' && apps.get('/plaza')) continue; if (!w) out.push(elsewhere(a)); else { out.push(mine.get(w)!); if (w === main) out.push(...rest.splice(0).map(r => mine.get(r)!)) } }
    fill(tasks, out, rest.map(r => mine.get(r)!))
  }
  const note = (w: HTMLElement) => { const path = w.dataset.app; if (path && !path.startsWith('/#')) apps.open({ path, title: w.getAttribute('aria-label')!, pic: w.dataset.art! }) }
  const watch = () => { if (el.isConnected) line(); else if (el.dataset.shown && el.dataset.up) { removeEventListener('wp-apps', watch); icons.close() } }
  addEventListener('wp-apps', watch)
  addEventListener('resize', function again() { if (el.isConnected) el.querySelectorAll<HTMLElement>('.win').forEach(w => settle(w, ground)); else if (el.dataset.shown) removeEventListener('resize', again) })
  addEventListener('resize', function more() { if (el.isConnected) again(); else if (el.dataset.shown) removeEventListener('resize', more) })
  requestAnimationFrame(() => { el.dataset.up = 'yes' })
  const desk = { el, ground, /** Puts these on the desktop in place of whatever was there. The first is on top. */ show(...kids: HTMLElement[]) {
    const open = [...ground.querySelectorAll<HTMLElement>('.drawer')]
    ground.replaceChildren(light, col, layer, ...open, ...kids, ...minis.values())
    stage = desk
    el.dataset.shown = 'yes'
    const wins = kids.filter(k => k.classList.contains('win'))
    mine.clear()
    for (const w of [...wins, ...open]) { mine.set(w, task(w)); w.addEventListener('window', () => { note(w); again() }) }
    wins.forEach(note)
    for (const w of wins) { recall(w); requestAnimationFrame(() => { if (w.isConnected && w.dataset.pinned && !w.matches('.min, .gone')) keepIn(w) }) }
    for (const w of minis.values()) { mine.set(w, task(w)); w.addEventListener('window', again); requestAnimationFrame(() => { if (w.isConnected && !w.classList.contains('min')) keepIn(w) }) }
    line()
    const first = wins.find(w => !w.matches('.min, .gone'))
    if (first) { first.classList.remove('active'); front(first) }
    again()
  }, /** Opens another window over what's there. */ add(w: HTMLElement) { ground.append(w); mine.set(w, task(w)); w.addEventListener('window', again); line(); front(w) }, remove(w: HTMLElement) { w.remove(); mine.delete(w); line(); again() } }
  const icons = field('desk', col, desk)
  return desk
}

/** The Plaza seen from the back of the crowd: somebody's always painting the wall. */
export function square() {
  const c = h('canvas', { width: 64, height: 64 }), el = h('span', { class: 'square', 'aria-hidden': 'true' }, c), x = c.getContext('2d')!, r = (X: number, Y: number, w: number, t: number, f: string) => { x.fillStyle = f; x.fillRect(X, Y, w, t) }
  const wall = ['..RR.RR...', '.RRRRRRR.Y', '.RRRRRRRYY', '..RRRRR..Y', 'B..RRR....', 'BB..R...GG', 'BBB....GGG'], ink: Record<string, string> = { R: '#ff5f9e', Y: '#ffff00', B: '#0000ff', G: '#008000' }
  const spots = wall.flatMap((l, y) => [...l].flatMap((k, i) => k === '.' ? [] : [[i, y, ink[k]] as const])), many = spots.length
  // Laid down in a scattered order, as strangers would.
  const order = spots.map((_, i) => spots[i * 17 % many])
  const crowd = Array.from({ length: 15 }, (_, i) => ({ x: (i * 23 + 3) % 58 + 1, y: 41 + Math.floor(i / 5) * 6, top: ['#ff0000', '#0000ff', '#008000', '#ffff00', '#800080', '#ffffff', '#008080'][i % 7], hair: ['#000000', '#800000', '#808000', '#404040'][i % 4], skin: ['#ffd9a8', '#c68642', '#8d5524'][i % 3], beat: i * 5 % 7 }))
  const draw = (t: number) => {
    r(0, 0, 64, 64, '#008080'); r(0, 38, 64, 26, '#808080')
    for (let y = 38; y < 64; y += 2) for (let i = y % 4 / 2; i < 64; i += 8) r(i * 2 % 64, y, 1, 1, '#c0c0c0')
    for (const [X, w, top, f] of [[0, 9, 12, '#800000'], [55, 9, 8, '#808000'], [9, 6, 18, '#000080'], [49, 6, 16, '#800080']] as const) { r(X, top, w, 38 - top, f); for (let Y = top + 3; Y < 34; Y += 5) for (let i = X + 1; i < X + w - 1; i += 3) r(i, Y, 2, 2, (i + Y + (t >> 4)) % 5 ? '#ffff80' : '#404040') }
    r(10, 4, 44, 32, '#000'); r(11, 5, 42, 30, '#fff'); r(14, 36, 2, 4, '#000'); r(48, 36, 2, 4, '#000')
    const n = Math.min(many, t % (many + 24))
    for (let i = 0; i < n; i++) r(12 + order[i][0] * 4, 6 + order[i][1] * 4, 4, 4, order[i][2])
    for (const p of crowd) {
      const y = p.y - ((t + p.beat) % 7 ? 0 : 1)
      r(p.x, y, 4, 2, p.hair); r(p.x, y + 2, 4, 1, p.skin); r(p.x - 1, y + 3, 6, 4, p.top); r(p.x, y + 7, 1, 3, '#000'); r(p.x + 3, y + 7, 1, 3, '#000')
      if ((t + p.beat * 3) % 31 < 3) { r(p.x + 5, y - 2, 1, 5, p.skin); r(p.x + 5, y - 4, 1, 2, '#ff5f9e') }
    }
  }
  let t = many
  draw(t)
  const beat = setInterval(() => { if (!el.isConnected && t > many + 8) return clearInterval(beat); t++; if (!calm() && !document.hidden) draw(t) }, 260)
  return el
}
