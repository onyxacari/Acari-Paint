import { count as counted, download, fill, h, modal, store, toast } from '../dom.ts'
import { desktop, win } from '../desk.ts'
import { cue, hiss } from '../feel.ts'
import { hold as shapePointer } from '../pointers.ts'
import type { Command } from '../menu.ts'
import { dropMenu, menubar } from '../menubar.ts'
import { type View, go } from '../router.ts'
import { taskBar } from '../daily.ts'
import { sparked } from '../muse.ts'
import { type Brush, plain, sprays } from '../../../shared/art/brushes.ts'
import { ColorBox, hex } from './color.ts'
import { BLENDS, type Box, Doc, type Layer, type RGB, T, newLayer } from '../../../shared/art/doc.ts'
import { type Dials, FILTERS, type Filter, filtered, flood, guess, lift, outline, over, soften, turned } from './edit.ts'
import { apps } from '../apps.ts'
import { pinArt } from '../icons.ts'
import { openHome } from '../menubar.ts'
import { wallpaper } from './gallery.ts'
import { PICTURES, encode, isBrushes, isLayered, openLayered, report, sorry } from './bring.ts'
import { ora } from './foreign.ts'
import { gif, psd } from './files.ts'
import { type Reel, filmBox } from '../film.ts'
import { type Light, type Form, beneath, freshLight, inflate, lit, under } from '../../../shared/art/light.ts'
import { type Line, anchors, cut, distance, drawn, lineAt, lineId, lineable, moved, moved as movedLine, pulled, relined, smoother } from '../../../shared/art/lines.ts'
import { floater } from './float.ts'
import { references } from './refs.ts'
import { sign } from './icons.ts'
import { zip } from './zip.ts'
import { type Grip, act, brushOf, brushShelf, check, dial, paints, pickOne } from './library.ts'
import { type Stamp, canvasOf, fitted, stampShelf } from '../stamps.ts'
import { type Art, type GuideKind, shelf } from './shelf.ts'
import { type Spot, Stage } from './stage.ts'
import { Stroke, type Symmetry, type Turn, turns } from '../../../shared/art/stroke.ts'

type Tool = 'brush' | 'smudge' | 'eraser' | 'move' | 'lasso' | 'select' | 'oval' | 'wand' | 'fill' | 'gradient' | 'text' | 'pick' | 'hand' | 'lines' | 'stamp'
const TOOLS: [Tool, string, string, string][] = [
  ['brush', 'brush', 'Brush', 'B'], ['smudge', 'smudge', 'Smudge', 'S'], ['eraser', 'eraser', 'Eraser', 'E'], ['fill', 'fill', 'Fill', 'G'],
  ['move', 'move', 'Move and resize', 'V'], ['lasso', 'lasso', 'Freehand selection', 'L'], ['select', 'select', 'Box selection', 'M'], ['oval', 'oval', 'Oval selection', 'O'],
  ['wand', 'wand', 'Magic wand', 'W'], ['gradient', 'gradient', 'Gradient', 'D'], ['text', 'text', 'Text', 'T'], ['stamp', 'stamp', 'Stamp', 'P'], ['pick', 'pick', 'Pick a color', 'I'], ['hand', 'hand', 'Move the canvas', 'H'], ['lines', 'lines', 'Edit lines', 'A'],
]
const read = <V>(k: string, or: V): V => { try { return { ...or, ...JSON.parse(store.get(k) ?? '{}') as V } } catch { return or } }

export function studio(id: string): View {
  const desk = desktop('atelier')
  let end = () => {}, gone = false, commands = (): Command[] => [], picture = (): HTMLCanvasElement | null => null, free = () => {}
  desk.show(win({ title: 'Paint', cls: 'dialog busy', pic: 'paint', fixed: true, close: () => go('/') }, h('p', { role: 'status' }, 'Opening the picture...'), h('div', { class: 'blocks', 'aria-hidden': 'true' }, h('i'))))
  void (async () => {
    // One tab at a time, so two copies never save over each other.
    // The wait covers a picture that was closed a moment ago and is still saving.
    const mineToOpen = !navigator.locks || await new Promise<boolean>(ok => { navigator.locks.request(`wet-paint-art-${id}`, { signal: AbortSignal.timeout(4000) }, () => { ok(true); return new Promise<void>(r => { free = r; if (gone) r() }) }).catch(() => ok(false)) })
    if (!mineToOpen) { if (!gone) { toast('That picture is already open in another tab.'); go('/', true) } return }
    const got = await shelf.load(id).catch(() => null)
    if (gone) return free()
    if (!got) { free(); apps.drop(`/art/${id}`); toast('That picture isn’t on this device.'); return go('/', true) }
    const s = open(desk, got.art, got.doc)
    end = s.destroy; commands = s.commands; picture = s.picture
  })()
  return { el: desk.el, title: 'Paint · Acari Paint', commands: () => commands(), picture: () => picture(), destroy() { gone = true; void Promise.resolve(end()).finally(free) } }
}

function open(desk: ReturnType<typeof desktop>, art: Art, first: Doc) {
  let doc = first
  let tool: Tool = 'brush', back: Tool | null = null
  const grips: Record<'brush' | 'smudge' | 'eraser', Grip> = {
    brush: read('art-brush', { id: '6b-pencil', size: 22, opacity: 0.95 }), smudge: read('art-smudge', { id: 'soft-blend', size: 80, opacity: 1 }), eraser: read('art-eraser', { id: 'studio-pen', size: 40, opacity: 1 }),
  }
  const set = read('art-set', { symmetry: 'off' as Symmetry, smooth: 0, tolerance: 32, all: true, feather: 0, radial: false, snap: true, pigment: true })
  const keepSet = () => store.set('art-set', JSON.stringify(set))
  const which = () => tool === 'smudge' || tool === 'eraser' ? tool : 'brush'
  const grip = () => grips[which()]
  const brush = () => brushOf(grip().id)
  const color = new ColorBox(() => { if (tool === 'lines') { if (editable()) change('Line color', l => ({ ...l, rgb: color.rgb })); return } if (tool === 'eraser' || tool === 'smudge') choose('brush') })

  // ---- Drawing
  let stroke: Stroke | null = null, seeping = 0, beat = 0
  let steady = { x: 0, y: 0, p: 0 }, hold = 0, held: { kind: string; pts: { x: number; y: number }[] } | null = null, start: Spot | null = null, ruler: { x: number; y: number } | null = null, still = { x: 0, y: 0 }
  let hover: { x: number; y: number } | null = null
  let sketch: { x: number; y: number }[] = [], how: 'new' | 'add' | 'take' = 'new'
  let float: Float | null = null
  let ants: number[] = [], editing = false, vp = -1
  const film = art.film
  let frame = 0, playing = 0

  function usable(l = doc.layer, lines = false) {
    if (l.lock) { say(`${l.name} is locked.`); cue('no'); return false }
    if (!l.on) { say(`${l.name} is hidden.`); cue('no'); return false }
    if (l.light) { say('This layer is worked out for you. Drag the lamp to move the light, or pick another layer to paint.'); cue('no'); return false }
    if (l.lines && !lines) { say('This layer holds editable lines. Choose Layer, Turn into Pixels to do that to it.'); cue('no'); return false }
    return true
  }
  /** Watercolour keeps moving after the brush lifts. Anything else that happens dries it first. */
  function dry() {
    if (!stroke || !seeping) return
    stroke.commit()
    stroke = null
    seeping = 0
    after()
  }
  const down = (s: Spot): boolean | void => {
    dry()
    if (playing) stop()
    if (editing) { const v = near(s); if (v >= 0) vp = v; else if (art.guide.points.length < 3) { art.guide.points.push({ x: s.x, y: s.y }); vp = art.guide.points.length - 1 } stage.ask(); return }
    if (doc.layer.light && tool !== 'hand' && tool !== 'pick' && s.e.button === 0 && !s.e.altKey) { lamp = true; shine({ x: s.x, y: s.y }, true); return }
    if (tool === 'lines' && !s.e.altKey) return hold2(s)
    const t: Tool = s.e.altKey && ['brush', 'eraser', 'fill', 'gradient'].includes(tool) || (s.e.button === 2 && tool === 'brush') ? 'pick' : tool
    back = t !== tool ? t : null
    start = s
    if (t === 'pick') { pick(s); return }
    if (t === 'move') { if (!float && !lifted()) return false; float!.grab(s); return }
    if (t === 'text') { type(s); return false }
    if (t === 'stamp') { press(s); return false }
    if (t === 'fill') { pour(s); return false }
    if (t === 'wand') { wand(s); return false }
    if (t === 'lasso' || t === 'select' || t === 'oval') { how = s.e.shiftKey ? 'add' : s.e.altKey ? 'take' : mode; sketch = [s]; return }
    if (t === 'gradient') { if (!usable()) return false; sketch = [s, s]; return }
    if (s.e.button > 0 && s.e.button !== 5) return false
    if (!usable(doc.layer, true)) return false
    const b = brush(), g = grip(), size = g.size
    if (doc.layer.lines && t !== 'eraser' && !lineable(b)) { say(`${b.name} works paint that’s already down, so it needs an ordinary layer.`); cue('no'); return false }
    stroke = new Stroke(doc, doc.layer, b, { size, opacity: g.opacity, rgb: color.rgb, erase: t === 'eraser' || s.e.button === 5, turns: turns(set.symmetry, doc.w / 2, doc.h / 2), taper: s.e.pointerType !== 'pen', pigment: set.pigment, seed: 1 + Math.floor(Math.random() * 1e9) })
    if (t === 'brush') color.used()
    if (t !== 'eraser' && sprays(b)) hiss()
    steady = { x: s.x, y: s.y, p: s.p }
    ruler = null; held = null; still = { x: s.x, y: s.y }
    stroke.add(s.x, s.y, s.p)
    wait()
    stage.ask()
  }
  const move = (l: Spot[]) => {
    const s = l[l.length - 1]
    hover = s
    if (vp >= 0) { art.guide.points[vp] = { x: s.x, y: s.y }; stage.ask(); return }
    if (lamp) { shine({ x: s.x, y: s.y }, true); return }
    if (tug) { drag2(s); return }
    if (back === 'pick' || (tool === 'pick' && start)) { pick(s); return }
    if (tool === 'move') { float?.drag(s); return }
    if (sketch.length && !stroke) {
      if (tool === 'lasso') for (const p of l) sketch.push(p)
      else sketch[1] = s
      stage.ask()
      return
    }
    if (!stroke || seeping) return
    if (held) { if (held.kind === 'line') { held.pts[1] = snapLine(held.pts[0], s, s.e.shiftKey); lay() } return }
    const b = brush(), k = 1 - Math.min(0.96, Math.max(b.smooth, set.smooth / 100) * 0.94)
    for (const p of l) {
      const q = follow(p)
      steady.x += (q.x - steady.x) * k; steady.y += (q.y - steady.y) * k; steady.p += (p.p - steady.p) * 0.6
      stroke.add(steady.x, steady.y, steady.p)
    }
    if (Math.hypot(s.x - still.x, s.y - still.y) * stage.scale > 5) { still = { x: s.x, y: s.y }; wait() }
    stage.ask()
  }
  /** Holding still at the end of a stroke turns it into a clean shape. */
  function wait() {
    clearTimeout(hold)
    if (!set.snap || which() === 'smudge' || brush().kind !== 'paint') return
    hold = window.setTimeout(() => {
      if (!stroke || held || seeping) return
      const g = guess(stroke.path.map(p => ({ x: p.x, y: p.y })))
      if (!g) return
      held = g
      say(g.kind === 'line' ? 'Straight line. Drag to aim it, Shift for even angles.' : g.kind === 'ellipse' ? 'Smoothed into an oval.' : 'Straightened the corners.')
      cue('lock')
      lay()
    }, 550)
  }
  function lay() {
    if (!stroke || !held) return
    const p = held.kind === 'line' ? held.pts : held.pts
    stroke.redraw(p.map(q => ({ ...q, p: 0.7 })), true)
    stage.ask()
  }
  const snapLine = (a: { x: number; y: number }, s: { x: number; y: number }, even: boolean) => {
    if (!even) return { x: s.x, y: s.y }
    const d = Math.hypot(s.x - a.x, s.y - a.y), t = Math.round(Math.atan2(s.y - a.y, s.x - a.x) / (Math.PI / 12)) * (Math.PI / 12)
    return { x: a.x + Math.cos(t) * d, y: a.y + Math.sin(t) * d }
  }
  /** Keeps a stroke on the nearest guide line. */
  function follow(p: Spot) {
    const g = art.guide
    if (g.kind === 'off' || !g.snap || !start) return p
    const dx = p.x - start.x, dy = p.y - start.y, d = Math.hypot(dx, dy)
    if (!ruler) {
      if (d * stage.scale < 9) return { x: start.x, y: start.y }
      const ways = g.kind === 'grid' ? [[1, 0], [0, 1]] : g.kind === 'iso' ? [[0, 1], [0.866, 0.5], [0.866, -0.5]]
        : [...g.points.map(v => { const l = Math.hypot(v.x - start!.x, v.y - start!.y) || 1; return [(v.x - start!.x) / l, (v.y - start!.y) / l] }), ...(g.points.length < 3 ? [[0, 1]] : []), ...(g.points.length < 2 ? [[1, 0]] : [])]
      const best = ways.reduce((a, b) => Math.abs(b[0] * dx + b[1] * dy) > Math.abs(a[0] * dx + a[1] * dy) ? b : a)
      ruler = { x: best[0], y: best[1] }
    }
    const t = dx * ruler.x + dy * ruler.y
    return { x: start.x + ruler.x * t, y: start.y + ruler.y * t }
  }
  const up = (s: Spot) => {
    clearTimeout(hold)
    if (vp >= 0) { vp = -1; saveSoon(); return }
    if (lamp) { lamp = false; shine({}, false); return }
    if (tug) { tug = null; keepLines('Edit line'); return }
    if (back === 'pick' || tool === 'pick') { back = null; start = null; return }
    if (tool === 'move') { float?.drop(); return }
    if (sketch.length && !stroke) {
      const p = sketch
      sketch = []
      if (tool === 'gradient') gradient(p[0], { x: s.x, y: s.y }); else choosePart(p)
      return
    }
    if (!stroke || seeping) return
    if (!held) stroke.add(...(() => { const q = follow(s); return [q.x, q.y, steady.p] as const })())
    if (doc.layer.lines) { inked(!!held); start = null; return }
    stroke.finish(!!held)
    start = null
    if (stroke.brush.bleed && !stroke.o.erase) { seeping = 70; stage.ask(); return }
    stroke.commit()
    stroke = null
    after()
  }
  const cancel = () => { clearTimeout(hold); if (stroke && !seeping) { stroke.cancel(); stroke = null } sketch = []; start = null; back = null; vp = -1; lamp = false; if (tug) { tug = null; dropLines() } float?.drop(); stage.ask() }
  const tick = () => {
    if (!stroke) return
    if (stroke.brush.bleed && !stroke.o.erase) {
      // Every other frame is plenty for paint to creep, and leaves time to draw.
      const more = (beat ^= 1) ? stroke.seep() : true
      stroke.flush()
      if (seeping && (--seeping <= 0 || !more)) return dry()
      requestAnimationFrame(() => stage.ask())
    } else stroke.flush()
  }
  // ---- Lines that stay editable
  /** Which line is chosen, and what the layer held before the change in hand. */
  let picked = 0, every = false, before: { l: Layer; lines: readonly Line[]; tiles: Layer['tiles'] } | null = null, tug: { i: number; x: number; y: number; line: Line; all: number[] } | null = null, waiting: Line[] | null = null, redraw = 0
  const chosen = () => doc.layer.lines?.find(l => l.id === picked) ?? null
  const editable = () => !!doc.layer.lines && !doc.layer.lock && doc.layer.on && (every ? doc.layer.lines.length > 0 : !!chosen())
  /** The stroke just drawn becomes a line, or an eraser cuts through the lines it crossed. */
  function inked(tidy: boolean) {
    const s = stroke!, l = doc.layer, path = s.path.map(p => ({ x: p.x, y: p.y, p: p.p })), { o, brush: b } = s
    s.cancel()
    stroke = null
    if (!path.length) return
    const lines = o.erase ? cut(l.lines!, path, o.size / 2) : [...l.lines!, { id: lineId(), brush: b, size: o.size, opacity: o.opacity, rgb: [...o.rgb] as RGB, seed: o.seed!, taper: !!o.taper, tidy, pigment: o.pigment !== false, turns: o.turns!, pts: path.flatMap(p => [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100, Math.round(p.p * 1000) / 1000]) }]
    if (o.erase && lines.length === l.lines!.length && lines.every((x, i) => x === l.lines![i])) { stage.ask(); return }
    doc.setLines(o.erase ? 'Erase' : b.name, l, lines, relined(doc, l, lines))
    after()
  }
  function showLines(lines: Line[]) {
    const l = doc.layer
    before ??= { l, lines: l.lines!, tiles: l.tiles }
    waiting = lines
    redraw ||= requestAnimationFrame(layLines)
  }
  function layLines() {
    cancelAnimationFrame(redraw)
    redraw = 0
    if (!waiting || !before) return
    const { l } = before, was = l.tiles, tiles = relined(doc, l, waiting)
    l.lines = waiting; l.tiles = tiles; waiting = null
    for (const k of new Set([...was.keys(), ...tiles.keys()])) if (was.get(k) !== tiles.get(k)) doc.touchTile(k)
    stage.ask()
  }
  function keepLines(name: string) {
    layLines()
    if (!before) return
    const { l, lines, tiles } = before, now = { lines: l.lines!, tiles: l.tiles }
    before = null
    l.lines = lines; l.tiles = tiles
    if (now.lines === lines) return
    doc.setLines(name, l, now.lines, now.tiles)
    options()
    after()
  }
  function dropLines() {
    cancelAnimationFrame(redraw)
    redraw = 0; waiting = null
    if (!before) return
    const { l } = before
    doc.touchLayer(l); l.lines = before.lines; l.tiles = before.tiles; doc.touchLayer(l)
    before = null
    stage.ask()
  }
  /** Changes the chosen line, or all of them. While a dial is moving nothing goes in the undo list. */
  function change(name: string, f: (l: Line) => Line | null, moving = false) {
    if (!editable()) return
    const from = before?.lines ?? doc.layer.lines!
    showLines(from.flatMap(l => every || l.id === picked ? f(l) ?? [] : l))
    if (!moving) keepLines(name)
  }
  const hold2 = (s: Spot): boolean => {
    const l = doc.layer
    if (!l.lines) { say('Lines can only be edited on a line layer. Choose Layer, New Line Layer.'); cue('no'); return false }
    if (!usable(l, true)) return false
    const reach = (s.e.pointerType === 'touch' ? 22 : 10) * (devicePixelRatio || 1) / stage.scale, now = chosen()
    if (now) {
      const all = anchors(now, Math.max(2, 5 / stage.scale))
      let i = -1, d = reach
      all.forEach((a, n) => { const v = Math.hypot(now.pts[a * 3] - s.x, now.pts[a * 3 + 1] - s.y); if (v < d) { d = v; i = n } })
      if (i >= 0 || distance(now, s.x, s.y).d < now.size / 2 + reach) { tug = { i, x: s.x, y: s.y, line: now, all }; return true }
    }
    const hit = lineAt(l.lines, s.x, s.y, reach)
    picked = hit?.id ?? 0
    if (hit) tug = { i: -1, x: s.x, y: s.y, line: hit, all: [] }
    options(); stage.ask()
    return !!hit
  }
  function drag2(s: Spot) {
    const t = tug!, dx = s.x - t.x, dy = s.y - t.y
    if (!before && Math.hypot(dx, dy) * stage.scale < 3) return
    const to = t.i < 0 ? moved(t.line, [1, 0, 0, 1, dx, dy]) : pulled(t.line, t.all, t.i, dx, dy)
    showLines((before?.lines ?? doc.layer.lines!).map(l => l.id === t.line.id ? to : l))
  }

  // ---- Light: a layer that shades whatever is under it, and does so again when that changes
  let lamp = false, lampPanel: ReturnType<typeof floater> | null = null, dimming = 0, wasLight: Light | null = null
  const forms = new Map<number, { sig: string; form: Form }>(), lightDone = new Map<number, string>()
  const lightSig = (l: Layer) => `${beneath(doc, l)}|${JSON.stringify(l.light)}`
  function formOf(l: Layer) {
    const sig = beneath(doc, l), old = forms.get(l.id)
    if (old?.sig === sig) return old.form
    const form = inflate(doc.flat(false, under(doc, l)), doc.w, doc.h, l.light!.parts)
    forms.set(l.id, { sig, form })
    return form
  }
  function light(l: Layer, quick = false) {
    const t = lit(formOf(l), l.light!, quick)
    doc.touchLayer(l); l.tiles = t; doc.touchLayer(l)
    if (!quick) { lightDone.set(l.id, lightSig(l)); doc.unsaved.add(l.id) }
    stage.ask()
  }
  function relight(now = false) {
    clearTimeout(dimming)
    const stale = doc.layers.filter(l => l.light && l.on && lightDone.get(l.id) !== lightSig(l))
    if (!stale.length) return
    const run = () => { for (const l of stale) if (doc.layers.includes(l) && l.light) light(l); layers(); refs.changed(); saveSoon() }
    if (now) run(); else dimming = window.setTimeout(() => { if (stroke) relight(); else run() }, 90)
  }
  /** Moves the lamp or turns one of its dials. */
  let shining = 0
  function shine(v: Partial<Light>, moving: boolean) {
    const l = doc.layer
    if (!l.light) return
    wasLight ??= l.light
    l.light = { ...l.light, ...v }
    if (moving) { shining ||= requestAnimationFrame(() => { shining = 0; if (l.light) light(l, true) }); return }
    cancelAnimationFrame(shining); shining = 0
    const now = l.light
    l.light = wasLight
    wasLight = null
    if (JSON.stringify(now) === JSON.stringify(l.light)) { light(l); return }
    doc.arrange('Light', () => { l.light = now })
    light(l)
    after()
  }
  function lampBox() {
    const l = doc.layer.light
    if (!l) { lampPanel?.close(); lampPanel = null; return }
    if (lampPanel) return
    const d = (n: string, k: 'z' | 'puff' | 'round' | 'strength' | 'gloss' | 'cast' | 'soft', max = 100) => { const x = dial(n, 0, max, Math.round(l[k] * 100), v => shine({ [k]: Math.max(k === 'z' ? 0.03 : 0, v / 100) }, true), v => `${v}%`); x.querySelector('input')!.addEventListener('change', () => shine({}, false)); return x }
    const tint = (n: string, k: 'warm' | 'cool') => h('button', { type: 'button', class: 'btn', title: `Set this to the front color`, onclick: (e: Event) => { shine({ [k]: color.rgb }, false); (e.currentTarget as HTMLElement).querySelector('i')!.style.background = hex(color.rgb) } }, h('i', { class: 'chip', style: `background:${hex(l[k])}` }), n)
    lampPanel = floater('lamp', 'Light', { x: 14, y: 14, w: 216 }, () => { lampPanel?.close(); lampPanel = null }, d('Lamp height', 'z', 150), d('Swell', 'puff', 200), d('Roundness', 'round'), d('Strength', 'strength'), d('Shine', 'gloss'), d('Shadow', 'cast'), d('Blur', 'soft'),
      check('Shape each color on its own', l.parts, v => shine({ parts: v }, false)), h('div', { class: 'row tight' }, tint('Light Color', 'warm'), tint('Shadow Color', 'cool')))
    floor.append(lampPanel.el)
  }
  function newLight() {
    settle()
    const l = newLayer('Light', { blend: 'hard light', light: freshLight(doc.w, doc.h) })
    doc.add(l)
    light(l)
    after()
    say('Drag anywhere on the canvas to move the lamp. It keeps up as you paint on the layers below.')
  }

  function pick(s: { x: number; y: number }) {
    const x = Math.floor(s.x), y = Math.floor(s.y)
    if (x < 0 || y < 0 || x >= doc.w || y >= doc.h) return
    stage.settle()
    const p = stage.sheet.getContext('2d')!.getImageData(x, y, 1, 1).data
    if (p[3]) color.set([p[0], p[1], p[2]], true)
    hover = s
    stage.ask()
  }
  const inside = (s: { x: number; y: number }) => s.x >= 0 && s.y >= 0 && s.x < doc.w && s.y < doc.h
  const source = () => set.all ? doc.flat() : doc.read(doc.layer)
  function pour(s: { x: number; y: number }) {
    if (!inside(s) || !usable()) return
    const m = flood(source(), doc.w, doc.h, Math.floor(s.x), Math.floor(s.y), set.tolerance * 2.2)
    pourMask(i => m[i] / 255, 'Fill')
  }
  function pourMask(f: (i: number, x: number, y: number) => number, name: string, erase = false) {
    const k = new Stroke(doc, doc.layer, plain, { size: 1, opacity: erase ? 1 : grips.brush.opacity > 0.9 ? 1 : grips.brush.opacity, rgb: color.rgb, erase })
    k.pour(f)
    k.commit(name)
    if (!erase) color.used()
    after()
  }
  function gradient(a: { x: number; y: number }, b: { x: number; y: number }) {
    const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy
    if (l < 9) return
    const r = Math.sqrt(l), ease = (t: number) => { const v = Math.max(0, Math.min(1, t)); return v * v * (3 - 2 * v) }
    pourMask((_, x, y) => 1 - ease(set.radial ? Math.hypot(x - a.x, y - a.y) / r : ((x - a.x) * dx + (y - a.y) * dy) / l), 'Gradient')
  }

  // ---- Selections
  let mode: 'new' | 'add' | 'take' = 'new'
  function select(m: Uint8Array | null, name = 'Select') {
    const was = doc.sel
    if (m && !m.some(v => v)) m = null
    if (!m && !was) return
    const put = (v: Uint8Array | null) => () => { doc.sel = v; ants = v ? outline(v, doc.w, doc.h) : []; stage.ask() }
    put(m)()
    doc.push({ name, bytes: doc.w * doc.h, undo: put(was), redo: put(m) })
  }
  function join(m: Uint8Array) {
    if (set.feather) m = soften(m, doc.w, doc.h, set.feather)
    const o = doc.sel
    if (how === 'new' || !o) { select(how === 'take' ? null : m); return }
    select(m.map((v, i) => how === 'add' ? Math.max(v, o[i]) : Math.min(255 - v, o[i])))
  }
  function choosePart(p: { x: number; y: number }[]) {
    const c = h('canvas', { width: doc.w, height: doc.h }), x = c.getContext('2d')!, a = p[0], b = p[p.length - 1]
    if (p.length < 2 || Math.hypot(b.x - a.x, b.y - a.y) * stage.scale < 3 && tool !== 'lasso') { if (how === 'new') select(null, 'Deselect'); return }
    x.beginPath()
    if (tool === 'select') x.rect(Math.round(Math.min(a.x, b.x)), Math.round(Math.min(a.y, b.y)), Math.round(Math.abs(b.x - a.x)), Math.round(Math.abs(b.y - a.y)))
    else if (tool === 'oval') x.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, 7)
    else p.forEach(q => x.lineTo(q.x, q.y))
    x.fill()
    const d = x.getImageData(0, 0, doc.w, doc.h).data, m = new Uint8Array(doc.w * doc.h)
    for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3]
    join(m)
  }
  function wand(s: Spot) {
    if (!inside(s)) return
    how = s.e.shiftKey ? 'add' : s.e.altKey ? 'take' : mode
    join(flood(source(), doc.w, doc.h, Math.floor(s.x), Math.floor(s.y), set.tolerance * 2.2, 0))
  }

  // ---- Moving, resizing and turning
  type Handle = 'body' | 'turn' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e'
  class Float {
    /** On a line layer, the lines being moved. */
    lines: Set<Line> | null = null
    layer = doc.layer
    was = new Map(doc.layer.tiles)
    box: Box
    pic: HTMLCanvasElement
    rest: Layer['tiles']
    cx: number; cy: number; sx = 1; sy = 1; r = 0
    private at: { h: Handle; x: number; y: number; cx: number; cy: number; sx: number; sy: number; r: number } | null = null
    private late = 0
    constructor(up: Layer['tiles'], rest: Layer['tiles'], box: Box) {
      this.rest = rest; this.box = box
      const w = box.x1 - box.x0, H = box.y1 - box.y0
      this.pic = h('canvas', { width: w, height: H })
      this.pic.getContext('2d')!.putImageData(new ImageData(doc.read({ ...this.layer, tiles: up }, box), w, H), 0, 0)
      this.cx = box.x0 + w / 2; this.cy = box.y0 + H / 2
    }
    corners() {
      const w = this.pic.width / 2 * this.sx, H = this.pic.height / 2 * this.sy, c = Math.cos(this.r), s = Math.sin(this.r), p = (x: number, y: number) => ({ x: this.cx + x * c - y * s, y: this.cy + x * s + y * c }), far = 26 / stage.scale * (H < 0 ? -1 : 1)
      return { nw: p(-w, -H), n: p(0, -H), ne: p(w, -H), e: p(w, 0), se: p(w, H), s: p(0, H), sw: p(-w, H), w: p(-w, 0), turn: p(0, -H - far) }
    }
    grab(s: Spot) {
      const reach = (s.e.pointerType === 'touch' ? 26 : 13) * (devicePixelRatio || 1) / stage.scale
      let best: Handle = 'body', d = reach
      for (const [k, p] of Object.entries(this.corners())) { const v = Math.hypot(p.x - s.x, p.y - s.y); if (v < d) { d = v; best = k as Handle } }
      this.at = { h: best, x: s.x, y: s.y, cx: this.cx, cy: this.cy, sx: this.sx, sy: this.sy, r: this.r }
    }
    drag(s: Spot) {
      const a = this.at
      if (!a) return
      const dx = s.x - a.x, dy = s.y - a.y, c = Math.cos(a.r), n = Math.sin(a.r), w = this.pic.width, H = this.pic.height
      if (a.h === 'body') { this.cx = a.cx + dx; this.cy = a.cy + dy; if (s.e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) this.cy = a.cy; else this.cx = a.cx } }
      else if (a.h === 'turn') { this.r = Math.atan2(s.y - a.cy, s.x - a.cx) + Math.PI / 2; const q = Math.PI / 12, near = Math.round(this.r / q) * q; if (s.e.shiftKey || Math.abs(this.r - Math.round(this.r / (q * 6)) * q * 6) < 0.05) this.r = near }
      else {
        // The opposite side stays where it is.
        const u = dx * c + dy * n, v = dy * c - dx * n, X = a.h.includes('e') ? 1 : a.h.includes('w') ? -1 : 0, Y = a.h.includes('s') ? 1 : a.h.startsWith('n') ? -1 : 0
        let kx = X ? a.sx + X * u / w : a.sx, ky = Y ? a.sy + Y * v / H : a.sy
        if (X && Y && !s.e.shiftKey) { const k = Math.abs(kx / a.sx) > Math.abs(ky / a.sy) ? kx / a.sx : ky / a.sy; kx = a.sx * k; ky = a.sy * k }
        this.sx = Math.abs(kx * w) < 1 ? 1 / w : kx; this.sy = Math.abs(ky * H) < 1 ? 1 / H : ky
        const mx = X * (this.sx - a.sx) * w / 2, my = Y * (this.sy - a.sy) * H / 2
        this.cx = a.cx + mx * c - my * n; this.cy = a.cy + mx * n + my * c
      }
      this.show()
    }
    drop() { this.at = null }
    show() { this.late ||= requestAnimationFrame(() => { this.late = 0; if (float === this) { this.place(); stage.ask() } }) }
    place() {
      const c = h('canvas', { width: doc.w, height: doc.h }), x = c.getContext('2d', { willReadFrequently: true })!, q = this.corners(), l = [q.nw, q.ne, q.se, q.sw]
      x.imageSmoothingQuality = 'high'
      // Whole steps with no turning keep every pixel exactly as it was.
      const plainMove = this.sx === 1 && this.sy === 1 && this.r === 0
      x.translate(plainMove ? Math.round(this.cx - this.pic.width / 2) + this.pic.width / 2 : this.cx, plainMove ? Math.round(this.cy - this.pic.height / 2) + this.pic.height / 2 : this.cy)
      x.rotate(this.r); x.scale(this.sx, this.sy)
      x.drawImage(this.pic, -this.pic.width / 2, -this.pic.height / 2)
      const x0 = Math.max(0, Math.floor(Math.min(...l.map(p => p.x))) - 1), y0 = Math.max(0, Math.floor(Math.min(...l.map(p => p.y))) - 1), x1 = Math.min(doc.w, Math.ceil(Math.max(...l.map(p => p.x))) + 1), y1 = Math.min(doc.h, Math.ceil(Math.max(...l.map(p => p.y))) + 1)
      const up = x1 > x0 && y1 > y0 ? doc.tilesFrom(x.getImageData(x0, y0, x1 - x0, y1 - y0).data, x1 - x0, y1 - y0, x0, y0) : new Map() as Layer['tiles']
      doc.touchLayer(this.layer)
      this.layer.tiles = this.rest.size ? over(up, this.rest) : up
      doc.touchLayer(this.layer)
    }
    finish(keep: boolean) {
      cancelAnimationFrame(this.late)
      const moved = this.sx !== 1 || this.sy !== 1 || this.r !== 0 || Math.round(this.cx - this.pic.width / 2) !== this.box.x0 || Math.round(this.cy - this.pic.height / 2) !== this.box.y0
      if (keep && moved) this.place()
      const now = this.layer.tiles
      doc.touchLayer(this.layer)
      this.layer.tiles = this.was
      doc.touchLayer(this.layer)
      float = null
      if (keep && moved && this.lines) {
        const c = Math.cos(this.r), s = Math.sin(this.r), bx = (this.box.x0 + this.box.x1) / 2, by = (this.box.y0 + this.box.y1) / 2, m: Turn = [c * this.sx, s * this.sx, -s * this.sy, c * this.sy, 0, 0]
        m[4] = this.cx - m[0] * bx - m[2] * by; m[5] = this.cy - m[1] * bx - m[3] * by
        const lines = this.layer.lines!.map(l => this.lines!.has(l) ? movedLine(l, m) : l)
        doc.setLines('Move', this.layer, lines, relined(doc, this.layer, lines))
        if (doc.sel) select(null, 'Deselect')
      } else if (keep && moved) { doc.setTiles('Move', this.layer, now); if (doc.sel) select(null, 'Deselect') }
      options()
      after()
    }
    flip(how: 'h' | 'v') { if (how === 'h') this.sx = -this.sx; else this.sy = -this.sy; this.show() }
  }
  const onLine = (l: Line) => { for (let i = 0; i < l.pts.length; i += 3) { const x = l.pts[i] | 0, y = l.pts[i + 1] | 0; if (x >= 0 && y >= 0 && x < doc.w && y < doc.h && doc.sel![y * doc.w + x] > 127) return true } return false }
  function lifted() {
    if (!usable(doc.layer, true)) return false
    const l = doc.layer, some = l.lines && new Set(l.lines.filter(x => !doc.sel || onLine(x))), all = { x0: 0, y0: 0, x1: doc.w, y1: doc.h }
    const { up, rest } = some ? { up: drawn(doc.w, doc.h, new Map(), l.lines!.filter(x => some.has(x)), all), rest: drawn(doc.w, doc.h, new Map(), l.lines!.filter(x => !some.has(x)), all) } : lift(doc, l), box = doc.bounds({ ...doc.layer, tiles: up })
    if (!box) { say(doc.sel ? 'Nothing on this layer is selected.' : 'This layer is empty.'); return false }
    float = new Float(up, rest, box)
    if (some) float.lines = some
    options()
    stage.ask()
    return true
  }
  /** Finishes whatever is half done, so the next thing starts clean. */
  function settle(keep = true) { dry(); if (stroke) cancel(); keepLines('Edit line'); float?.finish(keep); relight(true) }

  // ---- Bringing things in
  function addPicture(pic: CanvasImageSource, w: number, H: number, name: string) {
    settle()
    const k = Math.min(1, doc.w / w, doc.h / H), W = Math.max(1, Math.round(w * k)), Q = Math.max(1, Math.round(H * k)), c = h('canvas', { width: W, height: Q }), x = c.getContext('2d')!
    x.imageSmoothingQuality = 'high'
    x.drawImage(pic, 0, 0, W, Q)
    doc.add(newLayer(name, { tiles: doc.tilesFrom(x.getImageData(0, 0, W, Q).data, W, Q, Math.round((doc.w - W) / 2), Math.round((doc.h - Q) / 2)) }))
    after()
    choose('move')
    lifted()
  }
  async function addFile(f: Blob, name = 'Picture') {
    if (f instanceof File && isBrushes(f.name)) { sheet('brushes'); return library.take(f) }
    if (f instanceof File && isLayered(f.name)) {
      // Its layers join this picture as a group of new ones, on top.
      try {
        const got = await openLayered(f), d = got.doc, k = Math.min(1, doc.w / d.w, doc.h / d.h), dx = Math.round((doc.w - d.w * k) / 2), dy = Math.round((doc.h - d.h * k) / 2)
        settle()
        const more = d.layers.map(l => {
          const px = d.read(l)
          if (k === 1) return newLayer(l.name, { ...l, id: undefined, tiles: doc.tilesFrom(px, d.w, d.h, dx, dy) } as Partial<Layer>)
          const a = h('canvas', { width: d.w, height: d.h }), W = Math.max(1, Math.round(d.w * k)), H = Math.max(1, Math.round(d.h * k)), b = h('canvas', { width: W, height: H }), x = b.getContext('2d')!
          a.getContext('2d')!.putImageData(new ImageData(px, d.w, d.h), 0, 0)
          x.imageSmoothingQuality = 'high'
          x.drawImage(a, 0, 0, W, H)
          return newLayer(l.name, { ...l, id: undefined, tiles: doc.tilesFrom(x.getImageData(0, 0, W, H).data, W, H, dx, dy) } as Partial<Layer>)
        })
        doc.arrange('Add layers', () => { doc.layers.splice(doc.at + 1, 0, ...more); doc.at += more.length })
        for (const l of more) doc.unsaved.add(l.id)
        after()
        report(f.name, got.notes)
      } catch (e) { sorry(e) }
      return
    }
    try { const b = await createImageBitmap(f); addPicture(b, b.width, b.height, name.replace(/\.\w+$/, '').slice(0, 40) || 'Picture'); b.close() } catch { toast('That file isn’t a picture this browser can open.') }
  }
  const browse = () => { const i = h('input', { type: 'file', accept: PICTURES }); i.onchange = () => { const f = i.files?.[0]; if (f) void addFile(f, f.name) }; i.click() }
  function type(s: Spot) {
    const text = h('textarea', { rows: '3', 'aria-label': 'Text', required: true }), size = h('input', { type: 'range', min: '12', max: String(Math.round(doc.h / 2)), value: String(Math.round(doc.h / 12)), 'aria-label': 'Text size' })
    let font = 'Georgia, serif'
    const fonts: [string, string][] = [['Serif', 'Georgia, serif'], ['Sans', 'Arial, sans-serif'], ['Brush', '"Segoe Script", "Brush Script MT", cursive'], ['Heavy', 'Impact, "Arial Black", sans-serif'], ['Retro', 'W95FA, monospace']]
    const row = h('div', { class: 'choices' }, fonts.map(([n, f], i) => h('button', { type: 'button', 'aria-pressed': String(!i), style: `font-family:${f.replaceAll('"', '\'')}`, onclick: (e: Event) => { font = f; row.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))) } }, n)))
    const d = modal('Text', 'small', h('form', { class: 'stack', onsubmit: (e: Event) => {
      e.preventDefault()
      const lines = text.value.split('\n'), px = +size.value, c = h('canvas'), x = c.getContext('2d')!
      x.font = `${px}px ${font}`
      c.width = Math.ceil(Math.max(...lines.map(l => x.measureText(l).width)) + px * 0.6); c.height = Math.ceil(lines.length * px * 1.25 + px * 0.4)
      x.font = `${px}px ${font}`; x.fillStyle = hex(color.rgb); x.textBaseline = 'top'
      lines.forEach((l, i) => x.fillText(l, px * 0.3, px * 0.2 + i * px * 1.25))
      d.close()
      if (!text.value.trim()) return
      const w = c.width, H = c.height
      settle()
      doc.add(newLayer(text.value.trim().slice(0, 24), { tiles: doc.tilesFrom(x.getImageData(0, 0, w, H).data, w, H, Math.round(s.x), Math.round(s.y)) }))
      after(); choose('move'); lifted()
    } }, text, row, h('label', { class: 'dial' }, h('span', null, 'Size'), size), h('div', { class: 'row ends' }, h('button', { type: 'submit', class: 'btn main' }, 'Add'), h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel'))))
    text.focus()
  }

  // ---- Stamps
  let seal: Stamp | null = null, sealSize = 200, sealPic: HTMLCanvasElement | null = null
  const sealBox = (s: { x: number; y: number }) => { const f = fitted(seal!, sealSize); return { x: Math.round(s.x - f.w / 2), y: Math.round(s.y - f.h / 2), ...f } }
  /** Small pixel drawings stay sharp when they grow. */
  const sharp = () => seal!.w < 60 && sealSize > Math.max(seal!.w, seal!.h)
  function press(s: { x: number; y: number }) {
    if (!seal) { sheet('stamps'); return say('Choose a stamp first.') }
    if (!usable()) return
    const b = sealBox(s), x0 = Math.max(0, b.x), y0 = Math.max(0, b.y), x1 = Math.min(doc.w, b.x + b.w), y1 = Math.min(doc.h, b.y + b.h)
    if (x1 <= x0 || y1 <= y0) return
    const c = h('canvas', { width: x1 - x0, height: y1 - y0 }), x = c.getContext('2d', { willReadFrequently: true })!
    x.imageSmoothingEnabled = !sharp(); x.imageSmoothingQuality = 'high'
    x.drawImage(sealPic!, b.x - x0, b.y - y0, b.w, b.h)
    doc.setTiles('Stamp', doc.layer, over(doc.tilesFrom(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height, x0, y0), doc.layer.tiles))
    after(); cue('place')
  }
  const seals = stampShelf({ now: () => seal, use(s) { seal = s; sealPic = canvasOf(s.px, s.w, s.h); if (tool !== 'stamp') choose('stamp'); else options(); stage.ask() }, hint: 'Uses the selection, or everything on this layer.',
    take() { settle(); const l = doc.layer, { up } = lift(doc, l), b = doc.bounds({ ...l, tiles: up }); return b && { px: doc.read({ ...l, tiles: up }, b), w: b.x1 - b.x0, h: b.y1 - b.y0 } } })

  // ---- The view
  const near = (s: { x: number; y: number }) => art.guide.points.findIndex(v => Math.hypot(v.x - s.x, v.y - s.y) * stage.scale < 22)
  function guides(c: CanvasRenderingContext2D) {
    const g = art.guide
    if (g.kind === 'off') return
    c.save()
    stage.aim(c)
    c.beginPath(); c.rect(0, 0, doc.w, doc.h)
    if (g.kind !== 'persp') c.clip()
    c.beginPath()
    if (g.kind === 'grid') { for (let x = g.step; x < doc.w; x += g.step) { c.moveTo(x, 0); c.lineTo(x, doc.h) } for (let y = g.step; y < doc.h; y += g.step) { c.moveTo(0, y); c.lineTo(doc.w, y) } }
    else if (g.kind === 'iso') {
      const s = g.step, k = 0.57735
      for (let x = 0; x < doc.w; x += s * 0.866) { c.moveTo(x, 0); c.lineTo(x, doc.h) }
      for (let y = -doc.w * k; y < doc.h + doc.w * k; y += s) { c.moveTo(0, y); c.lineTo(doc.w, y + doc.w * k); c.moveTo(0, y); c.lineTo(doc.w, y - doc.w * k) }
    } else for (const p of g.points) { const R = (doc.w + doc.h) * 1.5; for (let i = 0; i < 48; i++) { const a = (i / 48) * 6.28318; c.moveTo(p.x, p.y); c.lineTo(p.x + Math.cos(a) * R, p.y + Math.sin(a) * R) } }
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.strokeStyle = 'rgba(0,120,215,.38)'; c.lineWidth = 1
    c.stroke()
    if (g.kind === 'persp') for (const p of g.points) { const v = stage.toView(p.x, p.y); c.beginPath(); c.arc(v.x, v.y, 8, 0, 7); c.fillStyle = '#fff'; c.fill(); c.lineWidth = 3; c.strokeStyle = '#0078d7'; c.stroke() }
    c.restore()
  }
  function overlay(c: CanvasRenderingContext2D) {
    guides(c)
    const dpr = devicePixelRatio || 1, path = (p: { x: number; y: number }[], shut = false) => { c.beginPath(); p.forEach(q => { const v = stage.toView(q.x, q.y); c.lineTo(v.x, v.y) }); if (shut) c.closePath() }
    const two = (dash = 0) => { c.lineWidth = dpr; c.setLineDash([]); c.strokeStyle = '#fff'; c.stroke(); c.strokeStyle = '#000'; if (dash) { c.setLineDash([4 * dpr, 4 * dpr]); c.lineDashOffset = -(performance.now() / 60) % (8 * dpr) } c.stroke(); c.setLineDash([]) }
    if (set.symmetry !== 'off') {
      const { w, h: H } = doc, X = w / 2, Y = H / 2, l: { x: number; y: number }[][] = []
      if (set.symmetry !== 'horizontal') l.push([{ x: X, y: 0 }, { x: X, y: H }])
      if (set.symmetry !== 'vertical') l.push([{ x: 0, y: Y }, { x: w, y: Y }])
      if (set.symmetry === 'radial') { const r = Math.min(X, Y); l.push([{ x: X - r, y: Y - r }, { x: X + r, y: Y + r }], [{ x: X + r, y: Y - r }, { x: X - r, y: Y + r }]) }
      c.strokeStyle = 'rgba(216,30,120,.7)'; c.lineWidth = dpr
      for (const p of l) { path(p); c.stroke() }
    }
    if (ants.length && !float) {
      c.beginPath()
      for (let i = 0; i < ants.length; i += 4) { const a = stage.toView(ants[i], ants[i + 1]), b = stage.toView(ants[i + 2], ants[i + 3]); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y) }
      two(1)
      setTimeout(() => { if (doc.sel) stage.ask() }, 110)
    }
    if (sketch.length > 1) {
      const [a, b] = [sketch[0], sketch[sketch.length - 1]]
      if (tool === 'select') path([a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }], true)
      else if (tool === 'oval') path(Array.from({ length: 60 }, (_, i) => ({ x: (a.x + b.x) / 2 + Math.cos(i / 60 * 6.283) * (b.x - a.x) / 2, y: (a.y + b.y) / 2 + Math.sin(i / 60 * 6.283) * (b.y - a.y) / 2 })), true)
      else path(sketch)
      two(1)
    }
    if (float) {
      const q = float.corners()
      path([q.nw, q.ne, q.se, q.sw], true); two()
      path([q.n, q.turn]); two()
      for (const [k, p] of Object.entries(q)) { const v = stage.toView(p.x, p.y), r = 4.5 * dpr; c.beginPath(); if (k === 'turn') c.arc(v.x, v.y, r * 1.2, 0, 7); else c.rect(v.x - r, v.y - r, r * 2, r * 2); c.fillStyle = '#fff'; c.fill(); c.strokeStyle = '#000'; c.lineWidth = dpr; c.stroke() }
    }
    if (doc.layer.light) {
      const v = stage.toView(doc.layer.light.x, doc.layer.light.y)
      c.beginPath(); c.arc(v.x, v.y, 7 * dpr, 0, 7); c.fillStyle = '#ffe860'; c.fill()
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; c.moveTo(v.x + Math.cos(a) * 10 * dpr, v.y + Math.sin(a) * 10 * dpr); c.lineTo(v.x + Math.cos(a) * 15 * dpr, v.y + Math.sin(a) * 15 * dpr) }
      c.lineWidth = 3 * dpr; c.strokeStyle = '#000'; c.stroke(); c.lineWidth = dpr; c.strokeStyle = '#ffe860'; c.stroke()
    }
    const line = tool === 'lines' ? chosen() : null
    if (line) {
      const at = (i: number) => stage.toView(line.pts[i * 3], line.pts[i * 3 + 1])
      c.beginPath(); for (let i = 0; i < line.pts.length / 3; i++) { const v = at(i); c.lineTo(v.x, v.y) }
      c.lineWidth = 3 * dpr; c.strokeStyle = '#fff'; c.stroke(); c.lineWidth = dpr; c.strokeStyle = '#0078d7'; c.stroke()
      for (const a of tug?.all.length ? tug.all : anchors(line, Math.max(2, 5 / stage.scale))) { const v = at(Math.min(a, line.pts.length / 3 - 1)), r = 4 * dpr; c.beginPath(); c.rect(v.x - r, v.y - r, r * 2, r * 2); c.fillStyle = '#fff'; c.fill(); c.strokeStyle = '#0078d7'; c.stroke() }
    }
    if (!hover) return
    if (tool === 'stamp' && seal && !back) { const b = sealBox(hover); c.save(); stage.aim(c); c.globalAlpha = 0.6; c.imageSmoothingEnabled = !sharp(); c.drawImage(sealPic!, b.x, b.y, b.w, b.h); c.restore(); return }
    const v = stage.toView(hover.x, hover.y)
    if ((back === 'pick' || tool === 'pick') && start) { c.beginPath(); c.arc(v.x, v.y, 30 * dpr, 0, 7); c.lineWidth = 12 * dpr; c.strokeStyle = hex(color.rgb); c.stroke(); for (const r of [24, 36]) { c.beginPath(); c.arc(v.x, v.y, r * dpr, 0, 7); c.lineWidth = dpr; c.strokeStyle = r === 24 ? '#fff' : '#000'; c.stroke() } return }
    if (!doc.layer.light && (tool === 'brush' || tool === 'smudge' || tool === 'eraser')) {
      const b = brush(), r = Math.max(2 * dpr, grip().size / 2 * stage.scale)
      c.beginPath()
      if (b.pixel) c.rect(v.x - r, v.y - r, r * 2, r * 2)
      else c.ellipse(v.x, v.y, r, r * (b.follow ? 1 : Math.max(0.08, b.round)), stage.cam.r + b.angle * Math.PI / 180, 0, 7)
      c.lineWidth = dpr; c.strokeStyle = 'rgba(255,255,255,.9)'; c.stroke()
      c.lineWidth = dpr * 0.6; c.strokeStyle = 'rgba(0,0,0,.9)'; c.stroke()
    }
  }
  const stage = new Stage(doc, { down, move, up, cancel, overlay, frame: tick, hover(s) { hover = s; stage.ask() }, taps(n) { if (n === 2) undo(); else if (n === 3) redo() } })
  const undo = () => { settle(); const n = doc.undo(); say(n ? `Undid: ${n}` : 'Nothing to undo.'); cue(n ? 'undo' : 'no'); after(false) }
  const redo = () => { settle(); const n = doc.redo(); say(n ? `Redid: ${n}` : 'Nothing to redo.'); cue(n ? 'redo' : 'no'); after(false) }

  // ---- Saving, and keeping a time-lapse
  let timer = 0, saving: Promise<void> = Promise.resolve(), closed = false, lapse: Promise<void> = Promise.resolve()
  const saveSoon = (ms = 1500) => { if (closed) return; clearTimeout(timer); timer = window.setTimeout(() => void save(), ms) }
  function save(): Promise<void> {
    clearTimeout(timer)
    if (stroke || float) { if (!closed) saveSoon(); return saving }
    return saving = saving.then(async () => {
      stage.settle()
      art.thumb = await small(480, 'image/webp', 0.85)
      await shelf.save(art, doc)
      saved.textContent = 'Saved'
    }).catch(() => { saved.textContent = 'Not saved'; toast('This picture couldn’t be saved. The device may be out of space. Use File, Save As to keep a copy.') })
  }
  function small(max: number, kind: string, q: number) {
    const k = Math.min(1, max / Math.max(doc.w, doc.h)), c = h('canvas', { width: Math.max(1, Math.round(doc.w * k)), height: Math.max(1, Math.round(doc.h * k)) }), x = c.getContext('2d')!
    if (kind === 'image/jpeg') { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height) }
    x.imageSmoothingQuality = 'high'
    x.drawImage(stage.sheet, 0, 0, c.width, c.height)
    return new Promise<Blob | null>(ok => c.toBlob(ok, kind, q))
  }
  function record() {
    if (++art.strokes % art.every || doc.look) return
    lapse = lapse.then(async () => {
      stage.settle()
      const b = await small(960, 'image/jpeg', 0.82)
      if (!b) return
      await shelf.film(art.id, art.frames++, b)
      if (art.frames >= 480) { art.frames = await shelf.thin(art.id); art.every *= 2 }
    }).catch(() => {})
  }
  /** After any finished change. */
  function after(mark = true) { stage.ask(); layers(); if (mark) record(); else if (doc.sel) ants = outline(doc.sel, doc.w, doc.h); saved.textContent = 'Saving...'; saveSoon(); relight(); refs.changed(); if (tool === 'lines') options() }

  // ---- Panels
  const status = h('span', { class: 'say' }, 'Hold still at the end of a stroke to straighten it.'), saved = h('span', { class: 'saved' }, 'Saved'), dims = h('span', { class: 'size' })
  const say = (t: string) => { status.textContent = t }
  const strip = h('div', { class: 'strip', role: 'toolbar', 'aria-label': 'Tools' }, TOOLS.map(([k, i, n, key]) => h('button', { type: 'button', class: 'tool', 'data-t': k, 'aria-label': n, title: `${n} (${key})`, onclick: () => { choose(k); if (k === 'move' && !float) lifted() } }, sign(i))), h('button', { type: 'button', class: 'tool', 'aria-label': 'Undo', title: 'Undo (Ctrl+Z)', onclick: undo }, sign('undo')), h('button', { type: 'button', class: 'tool', 'aria-label': 'Redo', title: 'Redo (Ctrl+Shift+Z)', onclick: redo }, sign('redo')))
  const top = h('div', { class: 'options-bar' })
  function choose(t: Tool) {
    if (t !== tool && float) float.finish(true)
    if (t !== tool) dry()
    const was = tool
    tool = t
    stage.pan = t === 'hand'
    if (t !== was) cue('tool')
    shapePointer(stage.el, t)
    strip.querySelectorAll<HTMLElement>('[data-t]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.t === t)))
    options()
    brushes()
    if (t === 'stamp' && dock.dataset.open !== 'stamps') sheet('stamps')
    stage.ask()
  }
  const SYM: [Symmetry, string][] = [['off', 'No mirror'], ['vertical', 'Mirror left and right'], ['horizontal', 'Mirror top and bottom'], ['four', 'Mirror four ways'], ['radial', 'Kaleidoscope']]
  const keepGrip = () => store.set(`art-${which()}`, JSON.stringify(grip()))
  function options() {
    if (float) return void fill(top, act('Done', () => float?.finish(true), true), act('Cancel', () => float?.finish(false)), act('Flip Across', () => float?.flip('h')), act('Flip Over', () => float?.flip('v')))
    if (tool === 'lines') {
      if (!doc.layer.lines) return void fill(top, h('span', { class: 'note-line' }, 'Strokes on a line layer can be changed after you draw them.'), act('New Line Layer', newLines, true))
      const l = every ? doc.layer.lines[0] : chosen(), all = check('Every line', every, v => { every = v; options(); stage.ask() })
      if (!l) return void fill(top, h('span', { class: 'note-line' }, doc.layer.lines.length ? 'Click a line to bend it, thicken it or give it another brush.' : 'Draw something with a brush first.'), all)
      const live = (d: HTMLElement, name: string) => { d.querySelector('input')!.addEventListener('change', () => keepLines(name)); return d }
      return void fill(top, h('button', { type: 'button', class: 'btn using', title: 'Choose another brush for this line', onclick: () => sheet('brushes') }, l.brush.name), live(dial('Thickness', 1, 300, Math.round(l.size), v => change('Thickness', x => ({ ...x, size: v }), true), v => `${v}`, 2.2), 'Thickness'), live(dial('Opacity', 1, 100, Math.round(l.opacity * 100), v => change('Opacity', x => ({ ...x, opacity: v / 100 }), true), v => `${v}%`), 'Opacity'),
        act('Smooth', () => change('Smooth line', smoother)), act('Delete', () => change('Delete line', () => null)), all)
    }
    if (tool === 'brush' || tool === 'smudge' || tool === 'eraser') {
      const g = grip(), b = brush()
      fill(top, h('button', { type: 'button', class: 'btn using', title: 'Choose a brush', onclick: () => sheet('brushes') }, b.name),
        dial('Size', 1, Math.max(500, b.size), g.size, v => { g.size = v; keepGrip(); stage.ask() }, v => `${v}`, 2.2),
        dial('Opacity', 1, 100, Math.round(g.opacity * 100), v => { g.opacity = v / 100; keepGrip() }, v => `${v}%`),
        dial('Steady', 0, 100, set.smooth, v => { set.smooth = v; keepSet() }, v => `${v}%`),
        pickOne('Mirror', set.symmetry, SYM, v => { set.symmetry = v as Symmetry; keepSet(); stage.ask() }))
    } else if (tool === 'fill' || tool === 'wand') fill(top, dial('Tolerance', 0, 100, set.tolerance, v => { set.tolerance = v; keepSet() }, v => `${v}%`), check('Look at every layer', set.all, v => { set.all = v; keepSet() }), tool === 'wand' && modes())
    else if (tool === 'lasso' || tool === 'select' || tool === 'oval') fill(top, modes(), dial('Soft edge', 0, 60, set.feather, v => { set.feather = v; keepSet() }), act('Deselect', () => select(null, 'Deselect')))
    else if (tool === 'stamp') fill(top, dial('Size', 8, Math.max(doc.w, doc.h), Math.min(sealSize, Math.max(doc.w, doc.h)), v => { sealSize = v; stage.ask() }, v => `${v}`, 2), act('Make a Stamp', () => void seals.make()), h('span', { class: 'note-line' }, seal ? 'Click the canvas to stamp.' : 'Choose a stamp from the panel.'))
    else if (tool === 'gradient') fill(top, check('Round', set.radial, v => { set.radial = v; keepSet() }), h('span', { class: 'note-line' }, 'Drag from solid color to clear.'))
    else fill(top, h('span', { class: 'note-line' }, tool === 'move' ? 'Click the canvas to pick up this layer.' : tool === 'text' ? 'Click where the text should go.' : tool === 'pick' ? 'Drag over the canvas to pick a color.' : 'Drag to move the canvas. Scroll to zoom.'))
  }
  const modes = () => { const r = h('div', { class: 'choices modes' }, ([['new', 'New'], ['add', 'Add'], ['take', 'Subtract']] as const).map(([v, n]) => h('button', { type: 'button', 'aria-pressed': String(mode === v), onclick: () => { mode = v; options() } }, n))); return r }

  // Brushes
  const library = brushShelf({ grip, use, stay: () => which() === 'brush' })
  const brushes = () => library.show()
  function use(b: Brush) {
    if (tool === 'lines' && doc.layer.lines) { if (!lineable(b)) say(`${b.name} works paint that’s already down, so it can’t draw a line.`); else if (editable()) change('Swap brush', l => ({ ...l, brush: b })); else say('Click a line first, then choose its brush.'); return }
    if (tool !== 'brush' && tool !== 'smudge' && tool !== 'eraser') choose('brush')
    const moves = !paints(b)
    if (tool === 'brush' && moves) choose('smudge')
    else if (tool === 'smudge' && !moves) choose('brush')
    Object.assign(grip(), { id: b.id, size: b.size, opacity: b.opacity })
    keepGrip(); options(); brushes(); stage.ask()
  }

  // Layers
  const stack = h('ul', { class: 'layers', role: 'listbox', 'aria-label': 'Layers' }), mixer = h('div', { class: 'mixer' }), thumbs = new Map<number, { c: HTMLCanvasElement; sig: string }>()
  const sig = (l: Layer) => { let n = l.tiles.size, i = 0; for (const [k, t] of l.tiles) { n = (n * 31 + k * 7 + (t[(i * 997 % (T * T)) * 4 + 3] ?? 0)) | 0; i++ } return `${n}:${versions.get(l.id) ?? 0}` }
  const versions = new Map<number, number>()
  function thumb(l: Layer) {
    const old = thumbs.get(l.id), s = sig(l)
    if (old?.sig === s) return old.c
    const W = 34, H = Math.max(8, Math.min(34, Math.round(W * doc.h / doc.w))), c = old?.c ?? h('canvas', { width: W, height: H }), out = new ImageData(W, H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const X = Math.floor((x + 0.5) / W * doc.w), Y = Math.floor((y + 0.5) / H * doc.h), t = l.tiles.get((Y / T | 0) * 256 + (X / T | 0))
      if (t) { const i = ((Y % T) * T + X % T) * 4; out.data.set(t.subarray(i, i + 4), (y * W + x) * 4) }
    }
    c.width = W; c.height = H
    c.getContext('2d')!.putImageData(out, 0, 0)
    thumbs.set(l.id, { c, sig: s })
    return c
  }
  let dragged = -1
  function layers() {
    for (const id of [doc.layer.id, ...doc.unsaved]) versions.set(id, (versions.get(id) ?? 0) + 1)
    dims.textContent = `${doc.w}x${doc.h}`
    lampBox()
    const l = doc.layer
    fill(mixer, pickOne('Blend mode', l.blend, BLENDS.map(b => [b, b[0].toUpperCase() + b.slice(1)]), v => { doc.arrange('Blend mode', () => { doc.layer.blend = v as Layer['blend'] }); after() }),
      (() => { let was: number | null = null; const d = dial('Opacity', 0, 100, Math.round(l.opacity * 100), v => { was ??= l.opacity; l.opacity = v / 100; doc.touchLayer(l); stage.ask() }, v => `${v}%`); d.querySelector('input')!.addEventListener('change', () => { if (was === null) return; const now = l.opacity; l.opacity = was; doc.arrange('Opacity', () => { l.opacity = now }); after() }); return d })())
    fill(stack, [...doc.layers].map((l, i) => ({ l, i })).reverse().map(({ l, i }) => {
      const row: HTMLElement = h('li', { role: 'option', 'aria-selected': String(i === doc.at), tabindex: i === doc.at ? '0' : '-1', draggable: true, class: `${l.clip ? 'clip' : ''}${l.on ? '' : ' off'}`, onclick: () => { if (doc.at !== i) { settle(); doc.at = i; frame = Math.max(0, i - low()); layers(); looks(); saveSoon() } },
        ondblclick: () => rename(l), oncontextmenu: (e: Event) => { e.preventDefault(); if (doc.at !== i) { settle(); doc.at = i; layers() } layerMenu(stack.querySelector<HTMLElement>('[aria-selected=true]')!) },
        ondragstart: () => { dragged = i }, ondragover: (e: DragEvent) => { if (dragged >= 0) { e.preventDefault(); row.classList.add('into') } }, ondragleave: () => row.classList.remove('into'), ondragend: () => { dragged = -1 }, ondrop: (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); if (dragged >= 0) { settle(); doc.move(dragged, i); dragged = -1; after() } } },
      h('button', { type: 'button', class: 'ib tiny', 'aria-label': l.on ? `Hide ${l.name}` : `Show ${l.name}`, title: l.on ? 'Hide' : 'Show', onclick: (e: Event) => { e.stopPropagation(); settle(); doc.arrange(l.on ? 'Hide layer' : 'Show layer', () => { l.on = !l.on }); after() } }, sign(l.on ? 'eye' : 'noeye')),
      h('span', { class: 'mini' }, thumb(l)), h('span', { class: 'who' }, l.name, h('small', null, [l.lines && 'lines', l.light && 'light', l.blend !== 'normal' && !l.light && l.blend, l.opacity < 1 && `${Math.round(l.opacity * 100)}%`, l.alpha && 'alpha lock', l.lock && 'locked'].filter(Boolean).join(', '))))
      return row
    }))
    if (film.on) reel()
  }
  stack.addEventListener('keydown', e => { const d = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0; if (!d) return; e.preventDefault(); e.stopPropagation(); doc.at = Math.max(0, Math.min(doc.layers.length - 1, doc.at + d)); layers(); stack.querySelector<HTMLElement>('[aria-selected=true]')?.focus() })
  function rename(l: Layer) {
    const i = h('input', { type: 'text', value: l.name, maxlength: '40', 'aria-label': 'Layer name' })
    const d = modal('Rename layer', 'small', h('form', { class: 'stack', onsubmit: (e: Event) => { e.preventDefault(); const n = i.value.trim(); d.close(); if (n) { doc.arrange('Rename layer', () => { l.name = n }); after(false) } } }, i, h('div', { class: 'row ends' }, h('button', { type: 'submit', class: 'btn main' }, 'OK'))))
    i.select()
  }
  const flag = (k: 'clip' | 'alpha' | 'lock', name: string) => { settle(); doc.arrange(name, () => { doc.layer[k] = !doc.layer[k] }); after() }
  function newLines() { settle(); doc.add(newLayer('Lines', { lines: [] })); after(); choose('brush'); say('Every stroke on this layer stays editable. Use Edit Lines (A) to change one.') }
  function toPixels() { settle(); doc.arrange('Turn into pixels', () => { const l = doc.layer; l.lines = undefined; l.light = undefined }); lampBox(); after() }
  function clear() {
    const L = doc.layer
    if (tool === 'lines' && chosen()) return change('Delete line', () => null)
    if (!usable(L, true)) return
    settle()
    if (L.lines) { const keep = doc.sel ? L.lines.filter(x => !onLine(x)) : []; doc.setLines('Clear', L, keep, relined(doc, L, keep)); after(); return }
    const l = doc.layer; doc.setTiles('Clear', l, doc.sel ? lift(doc, l).rest : new Map()); after() }
  function filled() { if (!usable()) return; settle(); pourMask(() => 1, 'Fill layer') }
  function mergeDown() { settle(); if (doc.at > 0) { doc.merge(doc.at - 1, doc.at); after() } else say('There’s no layer below this one.') }
  const layerCommands = (): Command[] => [
    { name: 'New Layer', menu: 'Layer', keys: 'Ctrl+Shift+N', run: () => { settle(); doc.add(); after() } },
    { name: 'New Line Layer', menu: 'Layer', run: newLines },
    { name: 'New Light Layer', menu: 'Layer', run: newLight },
    { name: 'Turn into Pixels', menu: 'Layer', when: () => !!(doc.layer.lines || doc.layer.light), run: toPixels },
    { name: 'Duplicate Layer', menu: 'Layer', keys: 'Ctrl+J', run: () => { settle(); doc.copyLayer(); after() } },
    { name: 'Rename...', menu: 'Layer', run: () => rename(doc.layer) },
    { name: 'Clip to Layer Below', menu: 'Layer', on: () => doc.layer.clip, when: () => doc.at > 0, run: () => flag('clip', 'Clip layer') },
    { name: 'Lock Transparency', menu: 'Layer', on: () => doc.layer.alpha, run: () => flag('alpha', 'Lock transparency') },
    { name: 'Lock Layer', menu: 'Layer', on: () => doc.layer.lock, run: () => flag('lock', 'Lock layer') },
    { name: 'Fill with Color', menu: 'Layer', keys: 'Alt+Backspace', run: filled },
    { name: 'Clear', menu: 'Layer', keys: 'Delete', run: clear },
    { name: 'Merge Down', menu: 'Layer', keys: 'Ctrl+E', when: () => doc.at > 0, run: mergeDown },
    { name: 'Flatten Picture', menu: 'Layer', when: () => doc.layers.length > 1, run: () => { settle(); doc.merge(0, doc.layers.length - 1, 'Flatten'); after() } },
    { name: 'Delete Layer', menu: 'Layer', when: () => doc.layers.length > 1, run: () => { settle(); doc.remove(); after() } },
  ]
  const layerMenu = (at: HTMLElement) => dropMenu(at, layerCommands().map(c => ({ name: c.name, keys: c.keys, on: c.on?.(), off: c.when && !c.when(), run: c.run })))
  const foot = h('div', { class: 'row tight feet' }, ([['plus', 'New layer', () => layerCommands()[0].run()], ['stack', 'Duplicate layer', () => layerCommands().find(c => c.name === 'Duplicate Layer')!.run()], ['up', 'Move layer up', () => { settle(); if (doc.at < doc.layers.length - 1) { doc.move(doc.at, doc.at + 1); after() } }], ['bin', 'Delete layer', () => { settle(); doc.remove(); after() }]] as const).map(([i, n, f]) => h('button', { type: 'button', class: 'ib', 'aria-label': n, title: n, onclick: f }, i === 'plus' ? h('b', { class: 'plus' }, '+') : sign(i))), h('button', { type: 'button', class: 'btn', 'aria-haspopup': 'menu', onclick: (e: Event) => layerMenu(e.currentTarget as HTMLElement) }, 'More'))

  // The dock: colour or brushes above, layers below. On a phone each opens over the canvas.
  const tabs = h('div', { class: 'tabs', role: 'tablist' }), pane = h('div', { class: 'pane' }), layerPane = h('section', { class: 'layerpane', 'aria-label': 'Layers' }, h('div', { class: 'tabs' }, h('span', { class: 'tab', 'aria-selected': 'true' }, 'Layers')), mixer, stack, foot), dock = h('aside', { class: 'dock2' }, h('section', { class: 'upper' }, tabs, pane), layerPane)
  function sheet(which: 'color' | 'brushes' | 'stamps' | 'layers', toggle = false) {
    const slim = document.documentElement.dataset.w === 'slim'
    if (slim && toggle && dock.dataset.open === which) { delete dock.dataset.open; return }
    dock.dataset.open = which
    if (which !== 'layers') {
      fill(tabs, ([['color', 'Color'], ['brushes', 'Brushes'], ['stamps', 'Stamps']] as const).map(([k, n]) => h('button', { type: 'button', role: 'tab', class: 'tab', 'aria-selected': String(k === which), onclick: () => sheet(k) }, n)))
      fill(pane, which === 'color' ? color.el : which === 'stamps' ? seals.el : library.el)
      if (which === 'stamps') { void seals.show(); if (tool !== 'stamp') choose('stamp') }
      if (which === 'brushes') library.reveal()
    }
  }
  const jump = h('div', { class: 'jump' }, ([['brushes', 'Brushes'], ['color', 'Color'], ['layers', 'Layers']] as const).map(([k, n]) => h('button', { type: 'button', class: 'btn', onclick: () => sheet(k, true) }, n)))

  // ---- Filters
  function filter(f: Filter) {
    if (!usable()) return
    settle()
    const l = doc.layer, was = new Map(l.tiles), v: Dials = Object.fromEntries([...f.dials.map(d => [d[0], d[4]]), ...(f.picks ?? []).map(p => [p[0], p[3]])])
    let late = 0
    const put = (t: Layer['tiles']) => { doc.touchLayer(l); l.tiles = t; doc.touchLayer(l); stage.ask() }
    const show = () => { clearTimeout(late); late = window.setTimeout(() => { l.tiles = was; put(filtered(doc, l, f, v)) }, 30) }
    const finish = (keep: boolean) => { clearTimeout(late); l.tiles = was; if (keep) { const t = filtered(doc, l, f, v); put(was); doc.setTiles(f.name, l, t); after() } else put(was) }
    if (!f.dials.length) return finish(true)
    let kept = false
    const d = modal(f.name, 'small aside', h('form', { class: 'stack', onsubmit: (e: Event) => { e.preventDefault(); kept = true; d.close() } }, f.picks?.map(([k, n, names, s]) => h('div', { class: 'row pickrow' }, h('span', null, n), pickOne(n, String(s), names.map((x, i) => [String(i), x]), x => { v[k] = +x; show() }))), f.dials.map(([k, n, a, b, s]) => dial(n, a, b, s, x => { v[k] = x; show() })), h('div', { class: 'row ends' }, h('button', { type: 'submit', class: 'btn main' }, 'OK'), h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel'))))
    d.addEventListener('close', () => finish(kept))
    show()
  }

  // ---- Size and shape of the whole picture. These start a fresh undo list, because every tile moves.
  function rebuild(w: number, H: number, m: Turn, each: (l: Layer) => Layer['tiles'] | null, make?: (d: Doc) => void) {
    settle()
    const d = new Doc(w, H), old = doc
    d.layers = old.layers.map(l => ({ ...l }))
    d.at = old.at; d.paper = old.paper; d.paperOn = old.paperOn
    make?.(d)
    old.layers.forEach((l, i) => {
      const n = d.layers[i]
      doc = d
      d.unsaved.add(l.id)
      // Lines and lamps are moved as they are and drawn afresh, so they stay sharp.
      if (l.lines) { n.lines = l.lines.map(x => movedLine(x, m)); n.tiles = drawn(w, H, new Map(), n.lines, { x0: 0, y0: 0, x1: w, y1: H }); return }
      if (l.light) n.light = { ...l.light, x: m[0] * l.light.x + m[2] * l.light.y + m[4], y: m[1] * l.light.x + m[3] * l.light.y + m[5] }
      n.tiles = each(l) ?? new Map()
    })
    doc = d
    forms.clear()
    ants = []
    thumbs.clear()
    stage.use(d)
    looks()
    after()
  }
  const sizeWarn = 'This can’t be undone.'
  const turnAll = (how: 'h' | 'v' | 'left' | 'right') => { const old = doc, side = how === 'left' || how === 'right'; rebuild(side ? old.h : old.w, side ? old.w : old.h, ({ h: [-1, 0, 0, 1, old.w, 0], v: [1, 0, 0, -1, 0, old.h], left: [0, -1, 1, 0, 0, old.w], right: [0, 1, -1, 0, old.h, 0] } as Record<string, Turn>)[how], l => { const t = turned(old.read(l), old.w, old.h, how); return doc.tilesFrom(t.px, t.w, t.h) }) }
  function crop() {
    if (!doc.sel) return say('Select an area first.')
    let x0 = doc.w, y0 = doc.h, x1 = 0, y1 = 0
    const old = doc
    for (let y = 0, i = 0; y < doc.h; y++) for (let x = 0; x < doc.w; x++, i++) if (doc.sel[i] > 127) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1) }
    if (x1 > x0) rebuild(x1 - x0, y1 - y0, [1, 0, 0, 1, -x0, -y0], l => doc.tilesFrom(old.read(l, { x0, y0, x1, y1 }), x1 - x0, y1 - y0))
  }
  function resize() {
    const w = h('input', { type: 'text', value: String(doc.w), inputmode: 'numeric', 'aria-label': 'Width' }), H = h('input', { type: 'text', value: String(doc.h), inputmode: 'numeric', 'aria-label': 'Height' })
    let stretch = true
    w.oninput = () => { if (stretch && +w.value) H.value = String(Math.round(+w.value * doc.h / doc.w)) }
    H.oninput = () => { if (stretch && +H.value) w.value = String(Math.round(+H.value * doc.w / doc.h)) }
    const d = modal('Canvas size', 'small', h('form', { class: 'stack', onsubmit: (e: Event) => {
      e.preventDefault()
      const W = Math.round(+w.value), Q = Math.round(+H.value), old = doc
      if (!(W >= 16 && Q >= 16 && W <= 4096 && Q <= 4096)) { toast('Each side can be 16 to 4096 pixels.'); return }
      d.close()
      if (W === old.w && Q === old.h) return
      if (!stretch) return rebuild(W, Q, [1, 0, 0, 1, Math.round((W - old.w) / 2), Math.round((Q - old.h) / 2)], l => doc.tilesFrom(old.read(l), old.w, old.h, Math.round((W - old.w) / 2), Math.round((Q - old.h) / 2)))
      rebuild(W, Q, [W / old.w, 0, 0, Q / old.h, 0, 0], l => { const a = h('canvas', { width: old.w, height: old.h }), b = h('canvas', { width: W, height: Q }), x = b.getContext('2d')!; a.getContext('2d')!.putImageData(new ImageData(old.read(l), old.w, old.h), 0, 0); x.imageSmoothingQuality = 'high'; x.drawImage(a, 0, 0, W, Q); return doc.tilesFrom(x.getImageData(0, 0, W, Q).data, W, Q) })
    } }, h('div', { class: 'row' }, w, 'by', H), check('Stretch the picture to fit', true, v => { stretch = v }), h('p', { class: 'muted' }, sizeWarn), h('div', { class: 'row ends' }, h('button', { type: 'submit', class: 'btn main' }, 'OK'), h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel'))))
    w.select()
  }

  // ---- Animation: each layer is a frame
  const strip2 = h('div', { class: 'film', hidden: true })
  const low = () => film.hold && doc.layers.length > 1 ? 1 : 0
  const count = () => doc.layers.length - low()
  function looks() {
    if (!film.on) { if (doc.look) { doc.look = null; doc.touch(); stage.ask() } return }
    const n = low(), now = playing ? frame : doc.at - n
    doc.look = (l, i) => {
      if (i < n) return { opacity: l.opacity }
      const d = i - n - now
      if (!d || (now < 0 && i === n)) return { opacity: l.opacity }
      if (playing || !film.onion || Math.abs(d) > film.onion) return null
      return { opacity: 0.34 / Math.abs(d), tint: (d < 0 ? [225, 60, 60] : [50, 120, 225]) as RGB }
    }
    doc.touch()
    stage.ask()
  }
  function reel() {
    const n = low()
    fill(strip2, act(playing ? 'Stop' : 'Play', () => playing ? stop() : play(), true), dial('Speed', 1, 24, film.fps, v => { film.fps = Math.round(v); if (playing) play(); saveSoon() }, v => `${v} fps`), dial('Onion skins', 0, 4, film.onion, v => { film.onion = Math.round(v); looks(); saveSoon() }),
      act('Copy Frame', () => { settle(); stop(); doc.copyLayer(); after(); looks() }), act('Delete Frame', () => { if (count() < 2) return say('An animation needs at least one frame.'); settle(); stop(); doc.remove(); after(); looks() }), check('Keep the bottom layer still', film.hold, v => { film.hold = v; looks(); reel(); saveSoon() }),
      h('div', { class: 'cells' }, doc.layers.slice(n).map((l, i) => { const src = thumb(l), c = h('canvas', { width: src.width, height: src.height }); c.getContext('2d')!.drawImage(src, 0, 0); return h('button', { type: 'button', 'aria-label': `Frame ${i + 1}`, 'aria-pressed': String(i + n === doc.at), onclick: () => { settle(); stop(); doc.at = i + n; layers(); looks() } }, c, String(i + 1)) }), h('button', { type: 'button', class: 'more', onclick: () => { settle(); stop(); doc.add(newLayer(doc.nextName())); after(); looks() } }, 'Add frame')))
    strip2.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  function play() { settle(); clearInterval(playing); frame = 0; playing = window.setInterval(() => { frame = (frame + 1) % count(); looks() }, 1000 / film.fps); looks(); reel() }
  function stop() { if (!playing) return; clearInterval(playing); playing = 0; looks(); reel() }
  function animate() { stop(); film.on = !film.on; strip2.hidden = !film.on; if (film.on) { if (!count() || doc.layers.length < 2) { doc.add(newLayer(doc.nextName())); after() } reel(); say('Each layer is a frame. Comma and period step through them.') } looks(); saveSoon() }

  // ---- Out into the world
  const file = (ext: string) => `${art.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'untitled'}.${ext}`
  /** The finished picture, without onion skins. */
  function finished() { settle(); const l = doc.look; doc.look = null; const px = doc.flat(); doc.look = l; return px }
  /** Without the paper, so whatever isn't painted is see-through. */
  function unpapered() { const was = doc.paperOn; doc.paperOn = false; try { return finished() } finally { doc.paperOn = was } }
  async function saveLayers() {
    settle()
    say('Saving the layers...')
    const wide = String(doc.layers.length).length, files: [string, Uint8Array][] = []
    try {
      for (const [i, l] of doc.layers.entries()) files.push([`${String(i + 1).padStart(wide, '0')} ${l.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'Layer'}.png`, await encode(doc.read(l), doc.w, doc.h)])
      download(new Blob([zip(files)], { type: 'application/zip' }), file('zip'))
      say(`Saved ${counted(doc.layers.length, 'layer')} as see-through PNG${doc.layers.length > 1 ? 's, numbered from the bottom' : ''}.`)
    } catch { toast('That didn’t save. Try a smaller canvas.') }
  }
  function saveAs(kind: 'png' | 'jpg', clear = false) {
    const c = h('canvas', { width: doc.w, height: doc.h }), x = c.getContext('2d')!
    x.putImageData(new ImageData(clear ? unpapered() : finished(), doc.w, doc.h), 0, 0)
    if (kind === 'jpg') { x.globalCompositeOperation = 'destination-over'; x.fillStyle = '#fff'; x.fillRect(0, 0, doc.w, doc.h) }
    c.toBlob(b => b ? download(b, file(kind)) : toast('That didn’t save. Try a smaller canvas.'), kind === 'png' ? 'image/png' : 'image/jpeg', 0.94)
  }
  function saveGif() {
    settle(); stop()
    say('Making the GIF...')
    setTimeout(() => {
      const k = Math.min(1, 720 / Math.max(doc.w, doc.h)), w = Math.round(doc.w * k), H = Math.round(doc.h * k), n = low(), a = h('canvas', { width: doc.w, height: doc.h }), b = h('canvas', { width: w, height: H }), x = b.getContext('2d', { willReadFrequently: true })!
      x.imageSmoothingQuality = 'high'
      const frames = doc.layers.slice(n).map(l => { a.getContext('2d')!.putImageData(new ImageData(doc.flat(doc.paperOn, [...doc.layers.slice(0, n), l].filter(v => v.on)), doc.w, doc.h), 0, 0); x.clearRect(0, 0, w, H); x.drawImage(a, 0, 0, w, H); return x.getImageData(0, 0, w, H).data })
      download(new Blob([gif(frames, w, H, film.fps)], { type: 'image/gif' }), file('gif'))
      say('Saved the GIF.')
    }, 30)
  }
  /** The animation, as it plays. */
  function flipbook(): Reel {
    settle(); stop()
    const n = low(), pics = doc.layers.slice(n).map(l => { const c = h('canvas', { width: doc.w, height: doc.h }); c.getContext('2d')!.putImageData(new ImageData(doc.flat(doc.paperOn, [...doc.layers.slice(0, n), l].filter(v => v.on)), doc.w, doc.h), 0, 0); return c })
    return { name: art.name, w: doc.w, h: doc.h, crisp: doc.w < 200, loop: { seconds: pics.length / film.fps, fps: film.fps }, at: t => pics[Math.min(pics.length - 1, Math.floor(t * pics.length + 1e-6))] }
  }
  async function watch() {
    settle()
    await lapse
    const all = await shelf.frames(art.id).catch(() => [])
    if (all.length < 2) return say('Paint a little more first, then come back to watch it.')
    const k = Math.min(1, 960 / Math.max(doc.w, doc.h)), c = h('canvas', { width: Math.round(doc.w * k) & ~1, height: Math.round(doc.h * k) & ~1 }), x = c.getContext('2d')!, ms = Math.max(33, Math.min(160, 15000 / all.length)), bar = h('input', { type: 'range', min: '0', max: String(all.length - 1), value: '0', 'aria-label': 'Position' })
    let i = 0, run = 0, busy = false, shut = false
    const show = async (n: number) => { const b = await createImageBitmap(all[n]); if (!shut) { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); const z = Math.min(c.width / b.width, c.height / b.height); x.drawImage(b, (c.width - b.width * z) / 2, (c.height - b.height * z) / 2, b.width * z, b.height * z) } b.close(); bar.value = String(n) }
    const roll = (ended: () => void) => { clearInterval(run); run = window.setInterval(() => { if (busy) return; if (i >= all.length) { clearInterval(run); ended(); return } busy = true; void show(i++).finally(() => { busy = false }) }, ms) }
    bar.oninput = () => { clearInterval(run); i = +bar.value; void show(i) }
    const reel = (): Reel => { let was: ImageBitmap | null = null; return { name: art.name, w: c.width, h: c.height, async at(t) { const b = await createImageBitmap(all[Math.round(t * (all.length - 1))]); was?.close(); return was = b } } }
    const video = act('Save...', () => { clearInterval(run); filmBox(reel, art.name) })
    const d = modal('Time-lapse', 'watch lapse', c, h('div', { class: 'row' }, act('Play', () => { if (i >= all.length) i = 0; roll(() => {}) }), bar, video))
    d.addEventListener('close', () => { shut = true; clearInterval(run) })
    roll(() => {})
  }
  function guideTo(k: GuideKind) {
    const g = art.guide
    g.kind = g.kind === k ? 'off' : k
    if (g.kind === 'persp' && !g.points.length) g.points = [{ x: doc.w * 0.1, y: doc.h * 0.42 }, { x: doc.w * 0.9, y: doc.h * 0.42 }]
    editing = false
    stage.ask(); saveSoon()
  }
  async function copyOut(cut: boolean) {
    settle()
    const l = doc.layer, { up } = lift(doc, l), b = doc.bounds({ ...l, tiles: up })
    if (!b) return say('There’s nothing here to copy.')
    const c = h('canvas', { width: b.x1 - b.x0, height: b.y1 - b.y0 })
    c.getContext('2d')!.putImageData(new ImageData(doc.read({ ...l, tiles: up }, b), c.width, c.height), 0, 0)
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Promise<Blob>((ok, no) => c.toBlob(v => v ? ok(v) : no(new Error()), 'image/png')) })]); say(cut ? 'Cut.' : 'Copied.') } catch { say('The browser didn’t allow copying.'); return }
    if (cut) clear()
  }
  const bare = () => { desk.el.classList.toggle('bare'); if (desk.el.classList.contains('bare')) toast('Press Tab to bring the panels back.', ['Show panels', () => desk.el.classList.remove('bare')]) }
  const turnView = (d: number) => stage.turn(stage.cam.r + d * Math.PI / 12)
  const commands = (): Command[] => [
    { name: 'Gallery', run: () => openHome('/#paint') },
    { name: 'Rename Picture...', run: () => { const i = h('input', { type: 'text', value: art.name, maxlength: '60', 'aria-label': 'Picture name' }), d = modal('Rename picture', 'small', h('form', { class: 'stack', onsubmit: (e: Event) => { e.preventDefault(); art.name = i.value.trim() || 'Untitled'; name(); d.close(); void save() } }, i, h('div', { class: 'row ends' }, h('button', { type: 'submit', class: 'btn main' }, 'OK')))); i.select() } },
    { name: 'Add a Photo or File...', run: browse },
    { name: 'Save As PNG', keys: 'Ctrl+S', run: () => saveAs('png') }, { name: 'Save As JPEG', run: () => saveAs('jpg') },
    { name: 'Save As PNG Without Paper', run: () => saveAs('png', true) }, { name: 'Save Each Layer As PNG', run: () => void saveLayers() },
    { name: 'Save to Desktop', run: () => { settle(); void save().then(() => { const had = pinArt(art.id); dispatchEvent(new Event('wp-art')); say(had ? 'Saved. Its icon is already on the desktop.' : 'Saved to the desktop.'); toast(had ? 'Saved. Its icon is already on the desktop.' : 'Saved to the desktop.') }) } },
    ...wallpaper(() => { const c = h('canvas', { width: doc.w, height: doc.h }); c.getContext('2d')!.putImageData(new ImageData(finished(), doc.w, doc.h), 0, 0); return c }),
    { name: 'Save As Photoshop File', run: () => { finished(); const l = doc.look; doc.look = null; download(new Blob([psd(doc)], { type: 'image/vnd.adobe.photoshop' }), file('psd')); doc.look = l } },
    { name: 'Save As OpenRaster File', run: () => { finished(); say('Making the file...'); void ora(doc, encode).then(b => { download(new Blob([b], { type: 'image/openraster' }), file('ora')); say('Saved the OpenRaster file.') }, () => toast('That didn’t save. Try a smaller canvas.')) } },
    { name: 'Save As Animated GIF', when: () => film.on && count() > 1, run: saveGif },
    { name: 'Save Animation As Video...', when: () => film.on && count() > 1, run: () => filmBox(flipbook, art.name, true) },
    { name: 'Time-Lapse', run: () => void watch() },
    { name: 'Undo', menu: 'Edit', keys: 'Ctrl+Z', when: () => doc.canUndo, run: undo }, { name: 'Redo', menu: 'Edit', keys: 'Ctrl+Shift+Z', when: () => doc.canRedo, run: redo },
    { name: 'Cut', menu: 'Edit', keys: 'Ctrl+X', run: () => void copyOut(true) }, { name: 'Copy', menu: 'Edit', keys: 'Ctrl+C', run: () => void copyOut(false) },
    { name: 'Save as Stamp', menu: 'Edit', run: () => void seals.make() },
    { name: 'Move and Resize', menu: 'Edit', keys: 'Ctrl+T', run: () => { choose('move'); if (!float) lifted() } },
    { name: 'Real Paint Mixing', menu: 'Edit', on: () => set.pigment, run: () => { set.pigment = !set.pigment; keepSet(); say(set.pigment ? 'Painting and Blending brushes mix like real paint: blue and yellow make green.' : 'Colors mix like light on a screen: blue and yellow make gray.') } },
    { name: 'Hold to Straighten', menu: 'Edit', on: () => set.snap, run: () => { set.snap = !set.snap; keepSet() } },
    { name: 'Hide Panels', menu: 'View', keys: 'Tab', on: () => desk.el.classList.contains('bare'), run: bare },
    { name: 'New Reference Window...', menu: 'View', run: openRef }, { name: 'Watch My Canvas', menu: 'View', run: () => { refs.open() } },
    { name: 'Fit on Screen', menu: 'View', keys: 'Ctrl+0', run: () => { stage.cam.r = 0; stage.fit() } }, { name: 'Actual Size', menu: 'View', keys: 'Ctrl+1', run: () => stage.zoom(1 / stage.cam.z) },
    { name: 'Turn Left', menu: 'View', keys: '4', run: () => turnView(-1) }, { name: 'Turn Right', menu: 'View', keys: '6', run: () => turnView(1) }, { name: 'Flip View', menu: 'View', keys: 'F', on: () => stage.cam.flip, run: () => stage.flip() },
    { name: 'Grid', menu: 'View', on: () => art.guide.kind === 'grid', run: () => guideTo('grid') }, { name: 'Isometric Grid', menu: 'View', on: () => art.guide.kind === 'iso', run: () => guideTo('iso') }, { name: 'Perspective', menu: 'View', on: () => art.guide.kind === 'persp', run: () => guideTo('persp') },
    { name: 'Move Vanishing Points', menu: 'View', when: () => art.guide.kind === 'persp', on: () => editing, run: () => { editing = !editing; say(editing ? 'Drag a point, or click to add a third. Choose this again when you’re done.' : 'Vanishing points set.') } },
    { name: 'Draw Along Guides', menu: 'View', when: () => art.guide.kind !== 'off', on: () => art.guide.snap, run: () => { art.guide.snap = !art.guide.snap; saveSoon() } },
    { name: 'Animation', menu: 'View', on: () => film.on, run: animate },
    { name: 'Canvas Size...', menu: 'Image', run: resize }, { name: 'Crop to Selection', menu: 'Image', when: () => !!doc.sel, run: () => confirmed('Crop the picture?', 'Crop', crop) },
    { name: 'Flip Across', menu: 'Image', run: () => turnAll('h') }, { name: 'Flip Over', menu: 'Image', run: () => turnAll('v') }, { name: 'Rotate Left', menu: 'Image', run: () => turnAll('left') }, { name: 'Rotate Right', menu: 'Image', run: () => turnAll('right') },
    { name: 'Paper Color from Front Color', menu: 'Image', run: () => { settle(); doc.arrange('Paper color', () => { doc.paper = color.rgb; doc.paperOn = true }); after() } },
    { name: 'Transparent Paper', menu: 'Image', on: () => !doc.paperOn, run: () => { settle(); doc.arrange('Paper', () => { doc.paperOn = !doc.paperOn }); after() } },
    ...layerCommands(),
    { name: 'Everything', menu: 'Select', keys: 'Ctrl+A', run: () => { settle(); select(new Uint8Array(doc.w * doc.h).fill(255)) } }, { name: 'Nothing', menu: 'Select', keys: 'Ctrl+D', when: () => !!doc.sel, run: () => { settle(); select(null, 'Deselect') } },
    { name: 'The Opposite', menu: 'Select', keys: 'Ctrl+Shift+I', when: () => !!doc.sel, run: () => { settle(); select(doc.sel!.map(v => 255 - v), 'Invert selection') } },
    { name: 'What’s on This Layer', menu: 'Select', run: () => { settle(); const px = doc.read(doc.layer), m = new Uint8Array(doc.w * doc.h); for (let i = 0; i < m.length; i++) m[i] = px[i * 4 + 3]; select(m) } },
    { name: 'Soften Edge', menu: 'Select', when: () => !!doc.sel, run: () => { settle(); select(soften(doc.sel!, doc.w, doc.h, 8), 'Soften selection') } },
    ...FILTERS.map(f => ({ name: f.dials.length ? `${f.name}...` : f.name, menu: 'Filter' as const, run: () => filter(f) })),
    { name: 'Swap Colors', menu: 'Colors', keys: 'X', run: () => color.swap() },
  ]
  function confirmed(q: string, yes: string, f: () => void) { const d = modal(q, 'small', h('p', null, sizeWarn), h('div', { class: 'row ends', style: 'margin-top:12px' }, act(yes, () => { d.close(); f() }, true), act('Cancel', () => d.close()))) }

  // ---- Keys
  let space = false
  const nudgeSize = (k: number) => { const g = grip(); g.size = Math.max(1, Math.min(500, k > 0 ? Math.max(g.size + 1, Math.round(g.size * 1.15)) : Math.min(g.size - 1, Math.round(g.size / 1.15)))); keepGrip(); options(); stage.ask() }
  const keys = (e: KeyboardEvent) => {
    if (document.querySelector('dialog[open], .drop') || (e.target as Element).closest?.('input:not([type=range], [type=checkbox]), textarea')) return
    const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey
    const done = (f: () => void) => { e.preventDefault(); f() }
    const by = (n: string) => done(() => { const x = commands().find(v => v.name === n); if (!x?.when || x.when()) x?.run() })
    if (c) {
      if (k === 'z') return done(e.shiftKey ? redo : undo)
      if (k === 'y') return done(redo)
      const map: Record<string, string> = { s: 'Save As PNG', t: 'Move and Resize', j: 'Duplicate Layer', e: 'Merge Down', a: 'Everything', d: 'Nothing', c: 'Copy', x: 'Cut', 0: 'Fit on Screen', 1: 'Actual Size', ...(e.shiftKey ? { i: 'The Opposite', n: 'New Layer' } : {}) }
      if (map[k]) by(map[k])
      else if (k === '=' || k === '+') done(() => stage.zoom(1.25)); else if (k === '-') done(() => stage.zoom(0.8))
      return
    }
    if (e.altKey) { if (k === 'backspace') done(filled); return }
    if (k === 'tab' && (document.activeElement === stage.el || document.activeElement === document.body || desk.el.classList.contains('bare'))) return done(bare)
    if (float) { if (k === 'enter') return done(() => float!.finish(true)); if (k === 'escape') return done(() => float!.finish(false)); const d = ({ arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] } as Record<string, number[]>)[k]; if (d) return done(() => { const n = e.shiftKey ? 10 : 1; float!.cx += d[0] * n; float!.cy += d[1] * n; float!.show() }) }
    if (k === ' ' && ((e.target as Element).tagName !== 'BUTTON' || stage.el.matches(':hover'))) return done(() => { if (!space) { space = true; stage.pan = true; stage.el.classList.add('hand') } })
    if (tool === 'stamp' && (k === '[' || k === ']')) return done(() => { sealSize = Math.max(8, Math.min(Math.max(doc.w, doc.h), Math.round(sealSize * (k === ']' ? 1.15 : 0.87)))); options(); stage.ask() })
    if (film.on && (k === ',' || k === '.')) return done(() => { settle(); stop(); const n = low(), c = count(); doc.at = n + ((Math.max(0, doc.at - n) + (k === '.' ? 1 : -1) + c) % c); layers(); looks() })
    if (k === '[') return done(() => nudgeSize(-1)); if (k === ']') return done(() => nudgeSize(1))
    if (k === 'x') return done(() => color.swap()); if (k === 'f') return done(() => stage.flip())
    if (k === '4') return done(() => turnView(-1)); if (k === '6') return done(() => turnView(1)); if (k === '5') return done(() => stage.turn(0))
    if (k === 'delete' || k === 'backspace') return done(clear)
    if (k === 'escape' && picked && tool === 'lines') return done(() => { picked = 0; options(); stage.ask() })
    if (k === 'escape' && doc.sel) return done(() => select(null, 'Deselect'))
    const t = TOOLS.find(x => x[3].toLowerCase() === k)
    if (t && !e.shiftKey) done(() => { choose(t[0]); if (t[0] === 'move' && !float) lifted() })
  }
  const lift2 = (e: KeyboardEvent) => { if (e.key === ' ' && space) { space = false; stage.pan = tool === 'hand'; stage.el.classList.remove('hand') } }
  const paste = (e: ClipboardEvent) => { const f = [...e.clipboardData?.files ?? []].find(x => x.type.startsWith('image/')); if (f && !document.querySelector('dialog[open]')) { e.preventDefault(); const w = refs.under(); if (w) void w.put(f); else void addFile(f, 'Pasted') } }
  const dropIn = (e: DragEvent) => { e.preventDefault(); const f = e.dataTransfer?.files[0]; if (f) void addFile(f, f.name) }
  const overIt = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault() }
  const hide = () => { if (document.hidden) { dry(); void save() } }
  addEventListener('keydown', keys); addEventListener('keyup', lift2); addEventListener('paste', paste); document.addEventListener('visibilitychange', hide)
  desk.el.addEventListener('drop', dropIn); desk.el.addEventListener('dragover', overIt)

  const floor = h('div', { class: 'floor' }, stage.el)
  const refs = references({ floor, id: art.id, canvas: () => { stage.settle(); return stage.sheet }, pick: c => color.set(c), palette: l => { color.bring(l); sheet('color'); say('The reference’s colors are in the palette.') } })
  const openRef = () => { const i = h('input', { type: 'file', accept: 'image/*' }); i.onchange = () => { const f = i.files?.[0]; if (f) refs.open(f) }; i.click() }
  const main = win({ title: `${art.name} - Paint`, cls: 'atelier-win', pic: 'paint', big: true, app: `/art/${art.id}`, close: () => go('/'), menu: menubar('File', 'Edit', 'Image', 'Layer', 'Select', 'Filter', 'View', 'Colors', 'Help'), status: h('div', { class: 'statusbar' }, status, saved, dims) }, top, strip, floor, dock, jump, strip2)
  const name = () => { main.querySelector('.bar .name')!.textContent = `${art.name} - Paint`; main.setAttribute('aria-label', `${art.name} - Paint`); main.dispatchEvent(new Event('window')); document.title = `${art.name} · Acari Paint` }
  // Only a canvas started from the daily prompt has this.
  const task = taskBar(art.id, () => { const c = h('canvas', { width: doc.w, height: doc.h }); c.getContext('2d')!.putImageData(new ImageData(finished(), doc.w, doc.h), 0, 0); return c })
  if (task) main.querySelector('.in')!.before(task)
  desk.show(main)
  name()
  const renamed = (e: Event) => { const d = (e as CustomEvent<{ id: string; name: string }>).detail; if (d.id === art.id && d.name) { art.name = d.name; name() } }
  addEventListener('wp-named', renamed)
  sheet('color')
  if (document.documentElement.dataset.w === 'slim') delete dock.dataset.open
  choose('brush')
  strip2.hidden = !film.on
  // Colors from the Idea Machine, for this picture or sent over while it's open.
  const colored = (e: Event) => { e.preventDefault(); color.bring((e as CustomEvent<RGB[]>).detail); sheet('color'); say('Those colors are in the palette now.') }
  addEventListener('wp-colors', colored)
  void sparked(art, el => { if (!closed) main.querySelector('.in')!.before(el) }, l => { if (!closed) color.bring(l) })
  for (const l of doc.layers) if (l.light) lightDone.set(l.id, lightSig(l))
  layers()
  looks()
  return {
    commands, picture: () => { stage.settle(); return stage.sheet },
    async destroy() {
      stop(); settle(); refs.close(); lampPanel?.close()
      const last = save()
      closed = true
      clearTimeout(timer); library.close(); seals.close(); clearTimeout(hold)
      removeEventListener('wp-colors', colored); removeEventListener('wp-named', renamed); removeEventListener('keydown', keys); removeEventListener('keyup', lift2); removeEventListener('paste', paste); document.removeEventListener('visibilitychange', hide)
      stage.destroy()
      await lapse
      await last
      await shelf.patch(art.id, { frames: art.frames, every: art.every, strokes: art.strokes }).catch(() => {})
      dispatchEvent(new Event('wp-art'))
    },
  }
}
