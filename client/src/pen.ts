import { seen } from '../../shared/raster.ts'
import { COLOR_BOX, COLOR_NAMES, INK, MAX_STROKE_POINTS, PALETTE, ROOM_H, ROOM_W, STROKE_WORK, hexOf, nameColor, rgbOf } from '../../shared/constants.ts'
import { type BrushStroke, type Drawn, type Op, type Stroke, points } from '../../shared/ops.ts'
import { MIRRORS, work } from '../../shared/art/run.ts'
import { roomBrush } from '../../shared/art/wire.ts'
import type { Brush } from '../../shared/art/brushes.ts'
import { ColorBox } from './art/color.ts'
import { type Grip, brushOf, brushShelf, dial, pickOne } from './art/library.ts'
import { Sheet } from '../../shared/sheet.ts'
import { type Board, held } from './board.ts'
import { fill, h, icon, modal, store, toast } from './dom.ts'
import { cue, hiss } from './feel.ts'
import { type Stamp, fitted, sendable, stampShelf } from './stamps.ts'
import { hold, pointers } from './pointers.ts'
import { sprays } from '../../shared/art/brushes.ts'
import { learn } from './hints.ts'
import type { Command } from './menu.ts'
import { u } from './unit.ts'

type Tool = 'lasso' | 'select' | 'eraser' | 'fill' | 'pick' | 'zoom' | 'pencil' | 'brush' | 'spray' | 'text' | 'line' | 'curve' | 'rect' | 'polygon' | 'ellipse' | 'rounded' | 'paint' | 'stamp'
type P = [number, number]
/** Name, shortcut, and what the status bar says about it. In Paint's own order, two to a row. */
const TOOLS: [Tool, string, string, string][] = [
  ['lasso', 'Free-Form Select', 'q', 'Selects a free-form part of the picture to move.'],
  ['select', 'Select', 's', 'Selects a rectangular part of the picture to move.'],
  ['eraser', 'Eraser', 'e', 'Erases a portion of the picture, using the selected eraser shape.'],
  ['fill', 'Fill With Color', 'f', 'Fills an area with the current drawing color.'],
  ['pick', 'Pick Color', 'i', 'Picks up a color from the picture for drawing.'],
  ['zoom', 'Magnifier', 'm', 'Changes the magnification.'],
  ['pencil', 'Pencil', 'p', 'Draws a free-form line one pixel wide.'],
  ['brush', 'Brush', 'b', 'Draws using a brush with the selected shape and size.'],
  ['spray', 'Airbrush', 'a', 'Draws using an airbrush of the selected size.'],
  ['text', 'Text', 't', 'Inserts text into the picture.'],
  ['line', 'Line', 'l', 'Draws a straight line with the selected line width.'],
  ['curve', 'Curve', 'c', 'Draws a curved line with the selected line width.'],
  ['rect', 'Rectangle', 'r', 'Draws a rectangle with the selected fill style.'],
  ['polygon', 'Polygon', 'g', 'Draws a polygon with the selected fill style.'],
  ['ellipse', 'Ellipse', 'o', 'Draws an ellipse with the selected fill style.'],
  ['rounded', 'Rounded Rectangle', 'u', 'Draws a rounded rectangle with the selected fill style.'],
]
const PAINT = 'Paints with the brush chosen in the panel. Everyone in the room sees the same stroke.'
const FREE = new Set<Tool>(['paint', 'pencil', 'brush', 'spray', 'eraser'])
const BRUSHES: [number, number][] = [[6, 0], [14, 0], [30, 0], [64, 0], [6, 5], [14, 5], [30, 5], [64, 5]]
const ERASERS = [16, 30, 48, 80], SPRAYS = [40, 70, 110], LINES = [3, 6, 10, 16, 24], LETTERS = [3, 5, 8], ZOOMS = [1, 2, 4, 8]
const FILLS = ['Outline only', 'Outline and fill', 'Fill only']

/** Paint's 28 colours in two rows, with the two in use shown beside them. Left click sets the front one, right click the back. */
export function colorBox(front: number, back: number, onpick: (c: number, second: boolean) => void) {
  const now = h('span', { class: 'now', title: 'Foreground and background color' }, h('i'), h('i'))
  const list = h('div', { class: 'palette', role: 'group', 'aria-label': 'Colors' }, COLOR_BOX.map(c =>
    h('button', { type: 'button', class: 'swatch', 'aria-label': COLOR_NAMES[c], title: COLOR_NAMES[c], 'data-c': c, style: `--c:${PALETTE[c]}`, onclick: () => onpick(c, false), oncontextmenu: (e: Event) => { e.preventDefault(); onpick(c, true) } })))
  list.addEventListener('keydown', e => {
    const all = [...list.children] as HTMLElement[], step = { ArrowRight: 1, ArrowDown: 14, ArrowLeft: -1, ArrowUp: -14 }[e.key]
    if (!step) return
    e.preventDefault()
    e.stopPropagation()
    all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length].focus()
  })
  const show = (f: number, b: number) => {
    now.style.cssText = `--f:${hexOf(f)};--b:${hexOf(b)}`
    list.querySelectorAll<HTMLElement>('.swatch').forEach(s => { s.setAttribute('aria-pressed', String(+s.dataset.c! === f)); s.tabIndex = +s.dataset.c! === f ? 0 : -1 })
    if (!list.querySelector('[tabindex="0"]')) (list.firstChild as HTMLElement).tabIndex = 0
  }
  show(front, back)
  return { el: h('div', { class: 'colors' }, now, list), show }
}

/** Where a pen's work goes: over the wire in a room, straight to the sheet on the home page. */
export interface Ink {
  allowed(): boolean
  me(): number
  /** The number for the next action. */
  next(): number
  begin(cid: number, s: Drawn): void
  points(cid: number, s: Drawn, from: number): void
  end(cid: number, s: Drawn): void
  /** Anything that arrives all at once: a shape, a fill, a move, lettering. */
  add(op: Op): void
  /** Both say whether there was anything to do. */
  undo(): boolean
  redo(): boolean
  /** False while typing would give the game away. */
  mayType?(): boolean
}

const poly = (pts: P[]) => pts.flatMap(([x, y]) => [Math.round(x), Math.round(y)])
const clampTo = (v: number) => Math.max(-1900, Math.min(5900, v))
const clampAt = (v: number) => Math.max(-1900, Math.min(5900, Math.round(v)))

export class Pen {
  tool: Tool = 'brush'
  front: number = INK.black
  back = 0
  private brush = 1
  private erase = 1
  private puff = 1
  private wide = 1
  private style = 0
  private letter = 1
  private last: Tool = 'brush'
  readonly kit: HTMLElement
  readonly colors: HTMLElement
  /** The line along the bottom of the window: what the tool does, and where it is. */
  readonly status = h('div', { class: 'statusbar' }, h('span', { class: 'say' }), h('span', { class: 'spot' }), h('span', { class: 'size' }))
  private options = h('div', { class: 'options' })
  private showColors: (f: number, b: number) => void
  private sheet: Sheet
  private ink: Ink
  private board!: Board
  private cid = 0
  private stroke: Drawn | null = null
  /** The studio's brushes and every color, in a panel of their own. */
  readonly panel: HTMLElement
  private grip: Grip = { id: 'round-brush', size: 30, opacity: 1 }
  private mirror = 0
  private steady = { x: 0, y: 0, p: 0 }
  /** How much work the stroke so far will be to redraw, and how many it has already been split into. */
  private heavy = 0
  private parts = 1
  private mixer: ColorBox
  private library: ReturnType<typeof brushShelf>
  private dials = h('div', { class: 'dials' })
  private seal: Stamp | null = null
  private sealSize = 160
  private seals = stampShelf({ now: () => this.seal, use: s => { this.seal = s; this.set({ tool: 'stamp' }); this.board?.draw() }, hint: 'Uses the selection, or the whole picture. White paper around it is left out.', take: () => this.cutOut() })
  private tabs = h('div', { class: 'tabs', role: 'tablist' })
  private pane = h('div', { class: 'pane' })
  private sent = 0
  private since = 0
  private timer = 0
  private cursor: { x: number; y: number } | null = null
  /** How many operations each thing you did took, so one undo takes back a filled shape whole. */
  private acts: number[] = []
  private undid: number[] = []
  private previewed = 0
  /** A shape being dragged out: where it began, and the colours swapped for the right button. */
  private drag: { a: P; b: P; second: boolean } | null = null
  /** A curve or polygon that takes more than one drag. */
  private path: { pts: P[]; second: boolean; step: number } | null = null
  private chosen: P[] | null = null
  private carrying: P | null = null
  private typing: { box: HTMLInputElement; x: number; y: number; done: (keep: boolean) => void } | null = null

  constructor(sheet: Sheet, ink: Ink) {
    this.sheet = sheet
    this.ink = ink
    const box = colorBox(this.front, this.back, (c, second) => { this.set(second ? { back: c } : { front: c }); learn('color') })
    this.showColors = box.show
    this.colors = box.el
    try { Object.assign(this.grip, JSON.parse(store.get('room-brush') ?? '{}')) } catch { /* the usual one, then */ }
    this.mixer = new ColorBox(() => { const c = nameColor(...this.mixer.rgb); if (c !== this.front) this.set({ front: c }) })
    this.library = brushShelf({ grip: () => this.grip, use: b => this.hold(b), stay: () => true })
    this.panel = h('aside', { class: 'painter', 'aria-label': 'Brushes and colors', hidden: true }, h('div', { class: 'row tight' }, this.tabs, h('button', { type: 'button', class: 'ib tiny', 'aria-label': 'Close the panel', title: 'Close', onclick: () => this.unfold(null) }, '×')), this.pane)
    box.el.append(h('button', { type: 'button', class: 'btn more', title: 'Mix any color', onclick: () => this.unfold(this.panel.hidden || !this.pane.contains(this.mixer.el) ? 'color' : null) }, 'More...'))
    this.kit = h('div', { class: 'kit' }, h('div', { class: 'toolbox', role: 'group', 'aria-label': 'Tools' }, TOOLS.map(([t, name, key]) =>
      h('button', { type: 'button', class: 'tool', 'data-tool': t, 'aria-label': name, title: `${name} (${key.toUpperCase()})`, onclick: () => this.set({ tool: t }) }, icon(t)))),
      h('button', { type: 'button', class: 'btn paints', 'data-tool': 'paint', title: 'All the studio’s brushes (N)', onclick: () => { const again = this.tool === 'paint' && !this.panel.hidden; this.set({ tool: 'paint' }); this.unfold(again ? null : 'brushes') } }, 'Brushes'),
      h('button', { type: 'button', class: 'btn paints', 'data-tool': 'stamp', title: 'Your own doodles, ready to drop in (K)', onclick: () => { const again = this.tool === 'stamp' && !this.panel.hidden; this.set({ tool: 'stamp' }); if (this.tool === 'stamp') this.unfold(again ? null : 'stamps') } }, 'Stamps'), this.options)
    this.set({})
  }
  /** Gives the pen the board it draws on. */
  use(board: Board) {
    this.board = board
    board.tool = 'draw'
    this.size()
  }
  /** Opens the panel on brushes or colors, or closes it. */
  private unfold(which: 'brushes' | 'color' | 'stamps' | null) {
    this.panel.hidden = !which
    if (!which) return
    fill(this.tabs, ([['brushes', 'Brushes'], ['color', 'Color'], ['stamps', 'Stamps']] as const).map(([k, n]) => h('button', { type: 'button', role: 'tab', class: 'tab', 'aria-selected': String(k === which), onclick: () => this.unfold(k) }, n)))
    if (which === 'color') { fill(this.pane, this.mixer.el); this.mixer.set(rgbOf(this.front), true); return }
    if (which === 'stamps') {
      const longest = 600
      fill(this.pane, h('div', { class: 'dials' }, dial('Size', 12, longest, this.sealSize, v => { this.sealSize = v; this.board?.draw() }, v => `${v}`, 1.6)), this.seals.el)
      void this.seals.show()
      return
    }
    fill(this.pane, this.dials, this.library.el)
    this.knobs()
    this.library.show()
    this.library.reveal()
  }
  private knobs() {
    const g = this.grip, keep = () => { store.set('room-brush', JSON.stringify(g)); this.board?.draw() }
    fill(this.dials, dial('Size', 1, 300, Math.min(300, g.size), v => { g.size = v; keep() }, v => `${v}`, 2.2), dial('Opacity', 1, 100, Math.round(g.opacity * 100), v => { g.opacity = v / 100; keep() }, v => `${v}%`),
      pickOne('Mirror', String(this.mirror), ['No mirror', 'Mirror left and right', 'Mirror top and bottom', 'Mirror four ways', 'Kaleidoscope'].map((n, i) => [String(i), n]), v => { this.mirror = +v; this.board.draw() }))
  }
  private hold(b: Brush) {
    Object.assign(this.grip, { id: b.id, size: Math.min(300, b.size), opacity: b.opacity })
    store.set('room-brush', JSON.stringify(this.grip))
    this.set({ tool: 'paint' })
    this.knobs(); this.library.show()
  }
  close() { this.library.close(); this.seals.close() }
  /** The selected part of the room's picture, or all of it. */
  private cutOut() {
    const v = this.sheet.view, p = this.chosen, xs = p?.map(q => q[0]) ?? [0, v.w], ys = p?.map(q => q[1]) ?? [0, v.h]
    const x0 = Math.max(0, Math.min(...xs)), y0 = Math.max(0, Math.min(...ys)), w = Math.min(v.w, Math.max(...xs)) - x0, t = Math.min(v.h, Math.max(...ys)) - y0
    if (w < 1 || t < 1) return null
    const px = new Uint8ClampedArray(w * t * 4)
    for (let y = 0, i = 0; y < t; y++) for (let x = 0; x < w; x++, i += 4) { if (p && p.length > 4 && !this.holds([x + x0, y + y0])) continue; const c = ~v.data[(y + y0) * v.w + x + x0]; px[i] = c & 255; px[i + 1] = c >> 8 & 255; px[i + 2] = c >> 16 & 255; px[i + 3] = 255 }
    return { px, w, h: t, paper: true }
  }
  /** Puts the tools away while somebody else is drawing. */
  off(on: boolean) { this.panel.classList.toggle('off', on); this.kit.classList.toggle('off', on); this.colors.classList.toggle('off', on); if (on) { this.settle(); this.chosen = null } }

  set(p: Partial<{ tool: Tool; front: number; back: number }>) {
    if (p.tool && p.tool !== this.tool) {
      if ((p.tool === 'text' || p.tool === 'stamp') && !(this.ink.mayType?.() ?? true)) { toast(p.tool === 'text' ? 'No typing on the canvas during a game.' : 'No stamps during a game. Draw it!'); return }
      this.settle()
      this.chosen = null
      if (this.tool !== 'pick' && this.tool !== 'zoom') this.last = this.tool
      learn('tool')
      cue('tool')
    }
    Object.assign(this, p)
    this.showColors(this.front, this.back)
    if (p.front !== undefined && !this.panel.hidden) this.mixer.set(rgbOf(this.front), true)
    this.kit.querySelectorAll<HTMLElement>('[data-tool]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tool === this.tool)))
    this.status.firstElementChild!.textContent = TOOLS.find(t => t[0] === this.tool)?.[3] ?? (this.tool === 'stamp' ? 'Click to stamp. Everyone in the room sees it.' : PAINT)
    this.offer()
    if (this.board) { this.board.el.classList.toggle('pen', FREE.has(this.tool)); hold(this.board.el, this.tool === 'paint' ? 'brush' : this.tool); this.board.draw() }
  }
  /** Fills the box under the tools with whatever the current tool lets you choose. */
  private offer() {
    const list = (kind: string, names: string[], at: number, look: (i: number) => Node, pick: (i: number) => void) =>
      fill(this.options, h('div', { class: `opts ${kind}`, role: 'group', 'aria-label': 'Tool options' }, names.map((n, i) =>
        h('button', { type: 'button', 'aria-label': n, title: n, 'aria-pressed': String(i === at), onclick: () => { pick(i); this.offer(); this.board?.draw() } }, look(i)))))
    const dot = (d: number, round = false) => h('i', { class: round ? 'round' : '', style: `--d:${d}` })
    const bar = (i: number) => h('i', { class: 'rule', style: `--d:${i + 1}` })
    switch (this.tool) {
      case 'brush': return list('dots', BRUSHES.map(([s, k]) => `${k ? 'Square' : 'Round'} brush, ${s}`), this.brush, i => dot([2, 4, 7, 10][i % 4], i < 4), i => { this.brush = i })
      case 'eraser': return list('dots', ERASERS.map(s => `Eraser, ${s}`), this.erase, i => dot(4 + i * 2), i => { this.erase = i })
      case 'spray': return list('puffs', SPRAYS.map(s => `Airbrush, ${s}`), this.puff, i => h('i', { class: 'puff', style: `--d:${9 + i * 5}` }), i => { this.puff = i })
      case 'line': case 'curve': return list('rules', LINES.map(s => `Line, ${s}`), this.wide, bar, i => { this.wide = i })
      case 'rect': case 'polygon': case 'ellipse': case 'rounded': return list('fills', FILLS, this.style, i => h('i', { class: `fill f${i}` }), i => { this.style = i })
      case 'text': return list('letters', LETTERS.map((_, i) => ['Small', 'Medium', 'Large'][i]), this.letter, i => h('span', null, ['Small', 'Medium', 'Large'][i]), i => { this.letter = i })
      case 'zoom': return list('letters', ZOOMS.map(z => `${z}x`), -1, i => h('span', null, `${ZOOMS[i]}x`), i => { this.magnify(ZOOMS[i]) })
      default: fill(this.options)
    }
  }
  private magnify(z: number) {
    const b = this.board, [x, y] = b.toWorld(b.view.w / 2, b.view.h / 2)
    b.reset()
    if (z > 1) b.look(x, y, b.cam.scale * z, false)
  }
  key(e: KeyboardEvent) {
    if (!this.ink.allowed() || (e.target as HTMLElement).closest?.('input, textarea, select, dialog, .drop')) return
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey
    if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return }
    if (mod && k === 'y') { e.preventDefault(); this.redo(); return }
    if (mod && k === 'a') { e.preventDefault(); this.all(); return }
    if (mod || e.altKey) return
    if (k === 'delete' || k === 'backspace') { if (this.chosen) { e.preventDefault(); this.wipe() } return }
    if (k === 'escape') { this.drop(); return }
    if (k === 'x') { this.swap(); return }
    const t = TOOLS.find(x => x[2] === k)
    if (t) this.set({ tool: t[0] })
    if (k === 'k') { this.set({ tool: 'stamp' }); this.unfold('stamps'); return }
    if (k === 'n') { this.set({ tool: 'paint' }); this.unfold('brushes'); return }
    const step = k === ']' ? 1 : k === '[' ? -1 : 0
    if (!step) return
    const next = (at: number, n: number) => Math.max(0, Math.min(n - 1, at + step))
    if (this.tool === 'paint') { this.grip.size = Math.max(1, Math.min(300, step > 0 ? Math.max(this.grip.size + 1, Math.round(this.grip.size * 1.15)) : Math.min(this.grip.size - 1, Math.round(this.grip.size / 1.15)))); this.knobs() }
    else if (this.tool === 'brush') this.brush = Math.floor(this.brush / 4) * 4 + next(this.brush % 4, 4)
    else if (this.tool === 'eraser') this.erase = next(this.erase, 4)
    else if (this.tool === 'spray') this.puff = next(this.puff, 3)
    else this.wide = next(this.wide, 5)
    this.offer()
    this.board.draw()
  }

  /** What this program adds to the menus. */
  commands(): Command[] {
    const may = () => this.ink.allowed(), bar = (el: HTMLElement, name: string): Command => ({ name, menu: 'View', on: () => !el.hidden, run: () => { el.hidden = !el.hidden } })
    return [
      { name: 'Undo', menu: 'Edit', keys: 'Ctrl+Z', run: () => this.undo(), when: may },
      { name: 'Redo', menu: 'Edit', keys: 'Ctrl+Y', run: () => this.redo(), when: may },
      { name: 'Clear Selection', menu: 'Edit', keys: 'Del', run: () => this.wipe(), when: () => may() && !!this.chosen },
      { name: 'Select All', menu: 'Edit', keys: 'Ctrl+A', run: () => this.all(), when: may },
      { name: 'Brushes and Colors', menu: 'View', keys: 'N', on: () => !this.panel.hidden, run: () => this.unfold(this.panel.hidden ? 'brushes' : null) }, { name: 'Stamps', menu: 'View', keys: 'K', when: may, run: () => { this.set({ tool: 'stamp' }); this.unfold('stamps') } }, { name: 'Save as Stamp', menu: 'Edit', run: () => void this.seals.make() }, bar(this.kit, 'Tool Box'), bar(this.colors, 'Color Box'), bar(this.status, 'Status Bar'),
      { name: 'Zoom In', menu: 'View', run: () => this.board.zoom(2) },
      { name: 'Zoom Out', menu: 'View', run: () => this.board.zoom(0.5) },
      { name: 'Fit in Window', menu: 'View', run: () => this.board.reset() },
      { name: 'Clear Image', menu: 'Image', run: () => this.clear(), when: may },
      { name: 'Attributes...', menu: 'Image', run: () => this.attributes() },
      { name: 'Swap Colors', menu: 'Colors', keys: 'X', run: () => this.swap() },
    ]
  }
  private swap() { this.set({ front: this.back, back: this.front }) }
  private attributes() {
    const p = this.board.page!, box = (v: number) => h('input', { type: 'text', inputmode: 'numeric', value: String(v), maxlength: '4', disabled: !p.sizable })
    const w = box(p.w), t = box(p.h)
    const d = modal('Attributes', 'small', h('form', { class: 'stack', onsubmit: (e: Event) => { e.preventDefault(); if (p.sizable) { this.board.resizePage(+w.value || p.w, +t.value || p.h); this.board.reset() } d.close() } },
      h('div', { class: 'row' }, h('label', { class: 'row' }, 'Width:', w), h('label', { class: 'row' }, 'Height:', t)),
      h('p', null, p.sizable ? `In pixels, up to ${ROOM_W} by ${ROOM_H}.` : 'Everyone in a room shares one canvas, so its size is fixed.'),
      h('div', { class: 'row ends' }, h('button', { type: 'submit', class: 'btn main' }, 'OK'), p.sizable && h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel'))))
  }

  /** Forgets whatever is in progress. */
  reset() { clearInterval(this.timer); this.stroke = null }
  /** Puts the stroke under the pen back after the sheet beneath it was replaced. */
  resume() { this.acts = []; this.undid = []; this.previewed = 0; if (this.stroke) this.sheet.begin(this.keyOf(), this.stroke) }
  finish() { this.settle(); this.end() }
  /** Commits lettering and half-made shapes, as Paint does when you turn to something else. */
  private settle() {
    this.typing?.done(true)
    if (!this.path) return
    const p = this.path
    this.path = null
    if (this.tool === 'lasso') return
    this.commit(this.tool === 'curve' ? this.bend(p) : p.pts.length > 2 ? this.shape(p.pts, p.second) : [this.outline2(p.pts, p.second)])
  }
  private drop() { this.typing?.done(false); this.path = this.drag = null; this.chosen = this.carrying = null; this.preview([]); this.board.draw() }
  clear() { this.finish(); this.chosen = null; this.commit([{ kind: 'clear' }]); toast('Image cleared.', ['Undo', () => this.undo()]) }
  undo() {
    if (this.path || this.typing) return this.drop()
    this.finish()
    this.chosen = null
    const n = this.acts.pop() ?? 1
    let did = 0
    while (did < n && this.ink.undo()) did++
    if (did) { this.undid.push(did); cue('undo'); learn('undo') } else cue('no')
  }
  redo() {
    this.finish()
    const n = this.undid.pop() ?? 1
    let did = 0
    while (did < n && this.ink.redo()) did++
    if (did) this.acts.push(did)
    cue(did ? 'redo' : 'no')
  }
  private done(n: number) { this.acts.push(n); this.undid = []; learn('draw') }

  // ---- Shapes: shown in place while they're dragged out, sent when they're finished
  private preview(ops: Op[]) {
    const key = (i: number) => Sheet.key(this.ink.me(), i + 1)
    for (let i = this.previewed - 1; i >= 0; i--) this.sheet.drop(key(i))
    ops.forEach((o, i) => this.sheet.expect(key(i), o))
    this.previewed = ops.length
  }
  private commit(ops: Op[]) {
    this.preview([])
    for (const o of ops) this.ink.add(o)
    if (ops.length) { this.done(ops.length); cue('place') }
  }
  private colorsFor(second: boolean) { return second ? [this.back, this.front] : [this.front, this.back] }
  private outline2(pts: P[], second: boolean): Stroke { return { kind: 'stroke', color: this.colorsFor(second)[0], size: LINES[this.wide], shape: 3, pts: poly(pts), ms: 0 } }
  /** A closed shape in the chosen fill style: outline, both, or fill. */
  private shape(pts: P[], second: boolean): Op[] {
    const [f, b] = this.colorsFor(second), ring = this.outline2([...pts, pts[0]], second), inner = (color: number): Stroke => ({ kind: 'stroke', color, size: 1, shape: 4, pts: poly(pts), ms: 0 })
    return this.style === 0 ? [ring] : this.style === 1 ? [inner(b), ring] : [inner(f)]
  }
  private bend({ pts: [a, b, c, d], second }: { pts: P[]; second: boolean }): Op[] {
    const c1 = c ?? a, c2 = d ?? c ?? b, out: P[] = []
    for (let i = 0; i <= 40; i++) { const t = i / 40, v = 1 - t, at = (k: 0 | 1) => v ** 3 * a[k] + 3 * v * v * t * c1[k] + 3 * v * t * t * c2[k] + t ** 3 * b[k]; out.push([at(0), at(1)]) }
    return [this.outline2(out, second)]
  }
  /** The end of a drag, straightened or squared up while Shift is down. */
  private square(a: P, b: P): P {
    if (!held.shift) return b
    const dx = b[0] - a[0], dy = b[1] - a[1]
    if (this.tool === 'line' || this.tool === 'curve' || this.tool === 'polygon') {
      const long = Math.hypot(dx, dy), way = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
      return [a[0] + Math.cos(way) * long, a[1] + Math.sin(way) * long]
    }
    const s = Math.max(Math.abs(dx), Math.abs(dy))
    return [a[0] + s * (Math.sign(dx) || 1), a[1] + s * (Math.sign(dy) || 1)]
  }
  private dragged(): Op[] {
    const { a, second } = this.drag!, b = this.square(a, this.drag!.b), [x0, y0, x1, y1] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]
    if (this.tool === 'line') return [this.outline2([a, b], second)]
    if (this.tool === 'rect') return this.shape([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], second)
    const arc = (cx: number, cy: number, rx: number, ry: number, from: number, to: number, n: number): P[] => Array.from({ length: n + 1 }, (_, i) => { const t = (from + ((to - from) * i) / n) * 2 * Math.PI; return [cx + Math.cos(t) * rx, cy + Math.sin(t) * ry] })
    if (this.tool === 'ellipse') return this.shape(arc((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, 0, 1, 96).slice(0, -1), second)
    const r = Math.min(28, (x1 - x0) / 2, (y1 - y0) / 2)
    return this.shape([...arc(x1 - r, y1 - r, r, r, 0, 0.25, 8), ...arc(x0 + r, y1 - r, r, r, 0.25, 0.5, 8), ...arc(x0 + r, y0 + r, r, r, 0.5, 0.75, 8), ...arc(x1 - r, y0 + r, r, r, 0.75, 1, 8)], second)
  }

  // ---- Selecting and moving
  private holds([x, y]: P) {
    const p = this.chosen
    let hit = false
    if (p) for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) hit = !hit
    return hit
  }
  private all() { const { w, h } = this.board.page!; this.set({ tool: 'select' }); this.chosen = [[0, 0], [w, 0], [w, h], [0, h]]; this.board.draw() }
  private wipe() { const p = this.chosen; this.chosen = null; if (p) this.commit([{ kind: 'stroke', color: 0, size: 1, shape: 4, pts: poly(p), ms: 0 }]) }

  // ---- Lettering
  private type(x: number, y: number, color: number) {
    const scale = LETTERS[this.letter], well = this.board.el.parentElement!
    const box = h('input', { type: 'text', class: 'lettering', maxlength: '60', 'aria-label': 'Text to put on the picture', autocomplete: 'off', spellcheck: 'false' })
    const place = () => {
      const [sx, sy] = this.board.toScreen(x, y), k = scale * this.board.cam.scale
      box.style.cssText = `left:${sx}px;top:${sy}px;font-size:${12.5 * k}px;height:${16 * k}px;width:${Math.max(60, box.value.length + 2) * 7 * k}px;max-width:${Math.max(40, this.board.view.w - sx)}px;color:${hexOf(color)}`
    }
    let over = false
    const done = (keep: boolean) => {
      if (over) return
      over = true
      this.typing = null
      const text = box.value.trim()
      box.remove()
      const op = keep && text ? letter(text, color, x, y, scale) : null
      if (op) this.commit([op])
    }
    box.addEventListener('input', place)
    box.addEventListener('blur', () => done(true))
    box.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); done(e.key === 'Enter') } })
    this.typing = { box, x, y, done }
    well.append(box)
    place()
    // The press that opened it would otherwise take the focus straight back.
    setTimeout(() => box.focus())
  }

  // ---- The pointer
  private start(x: number, y: number, second: boolean, p = 0.65, stylus = false) {
    this.reset()
    if (!this.ink.allowed()) return
    this.steady = { x, y, p }
    x = Math.round(x); y = Math.round(y)
    const { w, h: t } = this.board.page ?? this.sheet.view, on = x >= 0 && y >= 0 && x < w && y < t, at: P = [x, y]
    if (this.typing) return this.typing.done(true)
    if (this.tool === 'text' && !(this.ink.mayType?.() ?? true)) { toast('No typing on the canvas during a game.'); return }
    // Only an unfinished curve or polygon may be continued from off the paper.
    if (!on && !this.path && !FREE.has(this.tool)) { this.chosen = null; this.board.draw(); return }
    const [color] = this.colorsFor(second)
    switch (this.tool) {
      case 'fill': this.commit([{ kind: 'fill', color, x, y }]); return
      case 'pick': { const c = nameColor(...seen(this.sheet.view.data[y * this.sheet.view.w + x])); this.set({ [second ? 'back' : 'front']: c, tool: this.last }); return }
      case 'zoom': this.board.zoom(second ? 0.5 : 2, ...this.board.toScreen(x, y)); learn('zoom'); return
      case 'text': this.type(x, y, color); return
      case 'stamp': {
        if (!(this.ink.mayType?.() ?? true)) { toast('No stamps during a game. Draw it!'); return }
        if (!this.seal) { this.unfold('stamps'); return }
        const { pack } = sendable(this.seal), f = fitted(pack, this.sealSize)
        this.commit([{ kind: 'sticker', ...pack, x: Math.round(x - f.w / 2), y: Math.round(y - f.h / 2), tw: f.w, th: f.h }])
        return
      }
      case 'select': case 'lasso':
        if (this.holds(at)) { this.carrying = at; this.drag = { a: at, b: at, second } }
        else { this.chosen = null; this.drag = { a: at, b: at, second }; if (this.tool === 'lasso') this.path = { pts: [at], second, step: 0 } }
        return
      case 'line': case 'rect': case 'ellipse': case 'rounded': this.drag = { a: at, b: at, second }; return
      case 'curve': case 'polygon':
        this.path ??= { pts: [at], second, step: 0 }
        if (this.path.step) this.move([at])
        return
    }
    if (Math.abs(x) > 1900 && (x < 0 || x > 5900)) return
    this.parts = 1
    if (this.tool === 'paint') return this.wet(color, !stylus)
    this.cid = this.ink.next()
    this.since = Date.now()
    const [size, shape] = this.tool === 'brush' ? BRUSHES[this.brush] : this.tool === 'eraser' ? [ERASERS[this.erase], 5] : this.tool === 'spray' ? [SPRAYS[this.puff], 2] : [3, 0]
    this.stroke = { kind: 'stroke', color: this.tool === 'eraser' ? this.colorsFor(!second)[0] : color, size, shape, pts: [clampAt(x), clampAt(y)], ms: 0 }
    this.go()
  }
  /** Begins a stroke of one of the studio's brushes from where the pen is. */
  private wet(color: number, taper: boolean) {
    const { x, y, p } = this.steady, g = this.grip
    this.cid = this.ink.next()
    this.since = Date.now()
    this.heavy = 0
    this.stroke = { kind: 'brush', color, size: g.size, opacity: Math.max(1, Math.round(g.opacity * 255)), brush: roomBrush(brushOf(g.id)), seed: 1 + Math.floor(Math.random() * 1e9), taper, mirror: this.mirror, pts: [Math.round(clampTo(x) * 8), Math.round(clampTo(y) * 8), Math.round(p * 255)], ms: 0 }
    this.mixer.used()
    this.go()
  }
  private go() {
    const s = this.stroke!
    if (s.kind === 'stroke' ? s.shape === 2 : sprays(brushOf(this.grip.id))) hiss()
    this.sent = 1
    this.sheet.begin(this.keyOf(), s)
    this.ink.begin(this.cid, s)
    // About 30 packets a second: smooth to watch, and kind to mobile radios.
    this.timer = window.setInterval(() => { if (this.stroke?.kind === 'stroke' && this.stroke.shape === 2) this.puffOn(); this.flush() }, 33)
  }
  /** An airbrush keeps spraying while it's held still. */
  private puffOn() {
    const s = this.stroke!, n = s.pts.length
    if (n / 2 > MAX_STROKE_POINTS - 300) return
    s.pts.push(s.pts[n - 2], s.pts[n - 1])
    this.sheet.extend(this.keyOf(), n / 2)
  }
  private keyOf() { return Sheet.key(this.ink.me(), this.cid) }
  private flush() {
    const s = this.stroke
    if (!s || points(s) === this.sent) return
    this.ink.points(this.cid, s, this.sent)
    this.sent = points(s)
  }
  private move(l: (P | [number, number, number])[]) {
    const s = this.stroke, to = l.at(-1)!
    if (!s) return this.pull(l.map(q => [q[0], q[1]]), [Math.round(to[0]), Math.round(to[1])])
    if (s.kind === 'brush') return this.brushOn(s, l)
    const from = s.pts.length / 2
    for (const [px, py] of l) {
      const x = clampAt(px), y = clampAt(py), n = s.pts.length
      if (Math.abs(x - s.pts[n - 2]) + Math.abs(y - s.pts[n - 1]) >= 2) s.pts.push(x, y)
    }
    if (s.pts.length / 2 > from) this.sheet.extend(this.keyOf(), from)
    if (s.pts.length / 2 > MAX_STROKE_POINTS - 300) {
      const [x, y] = s.pts.slice(-2)
      this.end()
      this.start(x, y, false)
    }
  }
  private brushOn(s: BrushStroke, l: (P | [number, number, number])[]) {
    const from = points(s), k = 1 - Math.min(0.96, s.brush.smooth * 0.94), a = this.steady
    for (const [x, y, p = 0.65] of l) {
      a.x += (x - a.x) * k; a.y += (y - a.y) * k; a.p += (p - a.p) * 0.6
      const X = Math.round(clampTo(a.x) * 8), Y = Math.round(clampTo(a.y) * 8), n = s.pts.length
      if (Math.abs(X - s.pts[n - 3]) + Math.abs(Y - s.pts[n - 2]) >= 8) s.pts.push(X, Y, Math.round(Math.max(0, Math.min(1, a.p)) * 255))
    }
    if (points(s) === from) return
    this.sheet.extend(this.keyOf(), from)
    this.heavy += work(s, from)
    // Everyone has to redraw this stroke, so a very long one is passed on in parts.
    if (points(s) > MAX_STROKE_POINTS - 300 || this.heavy > STROKE_WORK) {
      const n = this.parts
      this.end(false)
      this.wet(s.color, s.taper)
      this.parts = n + 1
    }
  }
  /** Dragging with anything but a brush. */
  private pull(points: P[], to: P) {
    to = [clampAt(to[0]), clampAt(to[1])]
    const p = this.path
    if (this.carrying) {
      const [dx, dy] = [to[0] - this.carrying[0], to[1] - this.carrying[1]]
      this.drag!.b = to
      this.preview([{ kind: 'move', pts: poly(this.chosen!), dx, dy }])
    } else if (this.tool === 'lasso' && p) {
      for (const q of points) { const l = p.pts.at(-1)!; if (p.pts.length < 550 && Math.hypot(q[0] - l[0], q[1] - l[1]) > 5) p.pts.push([Math.round(q[0]), Math.round(q[1])]) }
      this.board.draw()
    } else if (this.tool === 'select' && this.drag) { this.drag.b = to; this.board.draw() }
    else if (this.tool === 'curve' && p) {
      if (!p.step) p.pts = [p.pts[0], this.square(p.pts[0], to)]
      else p.pts = [...p.pts.slice(0, 1 + p.step), to]
      this.preview(this.bend(p))
    } else if (this.tool === 'polygon' && p) {
      p.pts = [...p.pts.slice(0, p.step + 1), this.square(p.pts[p.step], to)]
      this.preview([this.outline2(p.pts, p.second)])
    } else if (this.drag) { this.drag.b = to; this.preview(this.dragged()) }
  }
  private release() {
    const d = this.drag, p = this.path
    this.drag = null
    if (this.carrying && d) {
      const [dx, dy] = [d.b[0] - this.carrying[0], d.b[1] - this.carrying[1]]
      this.carrying = null
      if (dx || dy) { this.commit([{ kind: 'move', pts: poly(this.chosen!), dx, dy }]); this.chosen = this.chosen!.map(([x, y]) => [x + dx, y + dy]) }
    } else if (this.tool === 'lasso') { this.path = null; this.chosen = p && p.pts.length > 4 ? p.pts : null }
    else if (this.tool === 'select' && d) {
      const { w, h: t } = this.board.page!, x = [d.a[0], d.b[0]].map(v => Math.max(0, Math.min(w, v))).sort((a, b) => a - b), y = [d.a[1], d.b[1]].map(v => Math.max(0, Math.min(t, v))).sort((a, b) => a - b)
      this.chosen = x[1] - x[0] > 3 && y[1] - y[0] > 3 ? [[x[0], y[0]], [x[1], y[0]], [x[1], y[1]], [x[0], y[1]]] : null
    } else if (this.tool === 'curve' && p) {
      // One drag for the line, then up to two to bend it.
      if (p.pts.length < 2) { this.path = null; return }
      if (++p.step === 3) { this.path = null; this.commit(this.bend(p)) }
    } else if (this.tool === 'polygon' && p) {
      if (p.pts.length === 1) return
      const [a, z] = [p.pts[0], p.pts.at(-1)!], n = p.pts.length, near = 10 / Math.min(1, this.board.cam.scale)
      if (n > 3 && Math.hypot(a[0] - z[0], a[1] - z[1]) < near) { p.pts.pop(); this.path = null; this.commit(this.shape(p.pts, p.second)); return }
      // A second click in the same place closes it too.
      if (n > 3 && Math.hypot(p.pts[n - 2][0] - z[0], p.pts[n - 2][1] - z[1]) < 4) { p.pts.pop(); this.path = null; this.commit(this.shape(p.pts, p.second)); return }
      p.step = n - 1
      if (n > 200) this.settle()
    } else if (d && (d.a[0] !== d.b[0] || d.a[1] !== d.b[1])) { this.drag = d; const ops = this.dragged(); this.drag = null; this.commit(ops) }
    this.board.draw()
  }
  private end(over = true) {
    if (!this.stroke) return
    if (over && this.stroke.kind === 'brush') this.catchUp(this.stroke)
    this.flush()
    const s = this.stroke
    s.ms = Math.min(60000, Date.now() - this.since)
    this.sheet.finish(this.keyOf())
    this.reset()
    this.ink.end(this.cid, s)
    if (over) this.done(this.parts)
  }
  /** Steadying leaves the paint behind the pen, so the last stretch goes down as it lifts. */
  private catchUp(s: BrushStroke) {
    if (!this.cursor || points(s) < 2) return
    const X = Math.round(clampTo(this.cursor.x) * 8), Y = Math.round(clampTo(this.cursor.y) * 8), n = s.pts.length, far = Math.abs(X - s.pts[n - 3]) + Math.abs(Y - s.pts[n - 2])
    if (far < 8 || s.brush.smooth > 0.6) return
    s.pts.push(X, Y, s.pts[n - 1])
    this.sheet.extend(this.keyOf(), n / 3)
  }

  size() { const p = this.board.page; if (p) this.status.lastElementChild!.textContent = `${p.w}x${p.h}` }
  hooks(): Hooks {
    return {
      start: (x, y, second, pressure, pen) => this.start(x, y, second, pressure, pen),
      move: p => this.move(p),
      end: () => { if (this.stroke) this.end(); else this.release() },
      cancel: () => { if (this.stroke) { this.end(); for (let n = this.acts.pop() ?? 0; n > 0; n--) this.ink.undo() } else this.drop() },
      hover: (x, y, on) => { this.cursor = on ? { x, y } : null; const p = this.board.page!; this.status.children[1].textContent = on && x >= 0 && y >= 0 && x < p.w && y < p.h ? `${Math.floor(x)}, ${Math.floor(y)}` : ''; this.board.draw() },
      resized: () => this.size(),
    }
  }
  /** Shows the shape of the brush under a mouse, and the dashed edge of a selection. */
  outline(ctx: CanvasRenderingContext2D, b: Board) {
    const d = this.drag, lasso = this.tool === 'lasso' ? this.path?.pts : null
    const off: P = this.carrying && d ? [d.b[0] - this.carrying[0], d.b[1] - this.carrying[1]] : [0, 0]
    const edge = this.chosen ?? lasso ?? (this.tool === 'select' && d ? [d.a, [d.b[0], d.a[1]], d.b, [d.a[0], d.b[1]]] as P[] : null)
    if (edge) {
      ctx.beginPath()
      for (const [x, y] of edge) ctx.lineTo(...b.toScreen(x + off[0], y + off[1]).map(v => Math.round(v / u) * u + u / 2) as P)
      if (!lasso || this.chosen) ctx.closePath()
      ctx.lineWidth = u
      ctx.strokeStyle = '#fff'
      ctx.stroke()
      ctx.setLineDash([4 * u, 4 * u])
      ctx.strokeStyle = '#000080'
      ctx.stroke()
      ctx.setLineDash([])
    }
    if (this.tool === 'paint' && this.mirror && this.ink.allowed()) {
      const { w, h: t } = b.page!, m = MIRRORS[this.mirror]
      ctx.beginPath()
      if (m !== 'horizontal') { ctx.moveTo(...b.toScreen(w / 2, 0)); ctx.lineTo(...b.toScreen(w / 2, t)) }
      if (m !== 'vertical') { ctx.moveTo(...b.toScreen(0, t / 2)); ctx.lineTo(...b.toScreen(w, t / 2)) }
      ctx.lineWidth = u
      ctx.strokeStyle = 'rgba(216,30,120,.7)'
      ctx.stroke()
    }
    if (this.cursor && this.tool === 'stamp' && this.seal && this.ink.allowed()) {
      const { pic } = sendable(this.seal), f = fitted({ w: pic.width, h: pic.height }, this.sealSize), [x, y] = b.toScreen(this.cursor.x - f.w / 2, this.cursor.y - f.h / 2)
      ctx.save(); ctx.globalAlpha = 0.6; ctx.imageSmoothingEnabled = false; ctx.drawImage(pic, x, y, f.w * b.cam.scale, f.h * b.cam.scale); ctx.restore()
      return
    }
    if (!this.cursor || !this.ink.allowed() || !FREE.has(this.tool)) return
    const [x, y] = b.toScreen(this.cursor.x, this.cursor.y), k = b.cam.scale / 2
    // The pointer itself shows where these two land.
    if (pointers.on && (this.tool === 'pencil' || this.tool === 'spray')) return
    ctx.beginPath()
    if (this.tool === 'pencil' || this.tool === 'spray') for (const [i, j] of [[-7, 0], [3, 0], [0, -7], [0, 3]]) ctx.rect(x + i * u, y + j * u, i ? 5 * u : 0, j ? 5 * u : 0)
    else if (this.tool === 'paint') { const c = brushOf(this.grip.id); ctx.ellipse(x, y, Math.max(2, this.grip.size * k), Math.max(2, this.grip.size * k * (c.follow ? 1 : c.round)), c.angle * Math.PI / 180, 0, 7) }
    else if (this.tool === 'brush' && this.brush < 4) ctx.arc(x, y, Math.max(2, BRUSHES[this.brush][0] * k), 0, Math.PI * 2)
    else { const r = Math.max(2, (this.tool === 'eraser' ? ERASERS[this.erase] : BRUSHES[this.brush][0]) * k); ctx.rect(x - r, y - r, r * 2, r * 2) }
    ctx.lineWidth = 3 * u
    ctx.strokeStyle = '#fff'
    ctx.stroke()
    ctx.lineWidth = u
    ctx.strokeStyle = '#000'
    ctx.stroke()
  }
}

/** Turns typed text into hard-edged pixels, using the same bitmap-style font as the rest of the program. */
function letter(text: string, color: number, x: number, y: number, scale: number): Op | null {
  const c = document.createElement('canvas')
  c.width = Math.min(Math.floor(ROOM_W), text.length * 14 + 8)
  c.height = 17
  const ctx = c.getContext('2d', { willReadFrequently: true })!, plain = /^[\x20-\x7e]*$/.test(text)
  ctx.font = "12px W95FA, Tahoma, sans-serif"
  let at = 0
  // Plain letters go down one at a time on whole pixels. Joined-up scripts have to be set together.
  if (plain) for (const l of text) { ctx.fillText(l, at, 12); at += Math.round(ctx.measureText(l).width - 0.25) }
  else { ctx.fillText(text, 0, 12); at = Math.ceil(ctx.measureText(text).width) }
  const w = Math.max(1, Math.min(c.width, at + 1)), px = ctx.getImageData(0, 0, w, c.height).data, runs: number[] = []
  let on = false, n = 0
  for (let i = 3; i < px.length; i += 4) { const ink = px[i] > 110; if (ink !== on) { runs.push(n); n = 0; on = ink } n++ }
  if (on) runs.push(n)
  return runs.length > 1 ? { kind: 'stamp', color, x, y, w, h: c.height, scale, runs } : null
}
type Hooks = import('./board.ts').Hooks
