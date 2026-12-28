import { oops } from '../manner.ts'
import { download, fill, h, modal, store, toast } from '../dom.ts'
import { dropMenu } from '../menubar.ts'
import { BRUSHES, type Brush, type Grain, type Tip, plain } from '../../../shared/art/brushes.ts'
import { Doc } from '../../../shared/art/doc.ts'
import { Stroke } from '../../../shared/art/stroke.ts'
import { BRUSH_FILES, bringBrushes, report, sorry } from './bring.ts'
import { abr } from './tips.ts'

/** A brush in the hand: which one, how big, and how strong. */
export interface Grip { id: string; size: number; opacity: number }

// ---- Controls the panels share
export const dial = (label: string, min: number, max: number, value: number, on: (v: number) => void, show: (v: number) => string = String, bend = 1) => {
  const out = h('output', null, show(value)), to = (v: number) => Math.pow((v - min) / (max - min), 1 / bend) * 1000
  const i = h('input', { type: 'range', min: '0', max: '1000', value: String(to(value)), 'aria-label': label, oninput: () => { const v = min + (max - min) * Math.pow(+i.value / 1000, bend), r = max - min > 20 ? Math.round(v) : Math.round(v * 100) / 100; out.textContent = show(r); on(r) } })
  return h('label', { class: 'dial' }, h('span', null, label), i, out)
}
export const pickOne = (label: string, now: string, list: [string, string][], on: (v: string) => void) => {
  const b: HTMLButtonElement = h('button', { type: 'button', class: 'btn drop-btn', 'aria-haspopup': 'menu', 'aria-label': label, title: label, onclick: () => dropMenu(b, list.map(([v, n]) => ({ name: n, on: v === now, run: () => { now = v; b.firstChild!.textContent = n; on(v) } }))) }, h('span', null, list.find(l => l[0] === now)?.[1] ?? now), h('i', { class: 'arrow' }))
  return b
}
export const check = (label: string, on: boolean, f: (v: boolean) => void) => h('label', { class: 'row tick' }, h('input', { type: 'checkbox', checked: on, onchange: (e: Event) => f((e.target as HTMLInputElement).checked) }), label)
export const act = (label: string, f: () => void, main = false) => h('button', { type: 'button', class: `btn${main ? ' main' : ''}`, onclick: f }, label)

// ---- Everybody's brushes, and yours
let custom: Brush[] | null = null
const mine = () => { if (!custom) { try { custom = (JSON.parse(store.get('art-brushes') ?? '[]') as Brush[]).map(b => ({ ...plain, ...b })) } catch { custom = [] } } return custom }
function keepMine() {
  const text = JSON.stringify(custom)
  store.set('art-brushes', text)
  if (store.get('art-brushes') !== text) toast(oops('There’s no room left to keep those brushes. They’ll work until you close this page.'))
}
export const allBrushes = () => [...BRUSHES, ...mine()]
export const brushOf = (id: string) => allBrushes().find(b => b.id === id) ?? BRUSHES[0]
export function addBrushes(l: Brush[]) { mine().push(...l); keepMine() }
/** Paints rather than pushing around what's there. */
export const paints = (b: Brush) => b.kind === 'paint' || b.kind === 'mix'

const previews = new Map<string, HTMLCanvasElement>()
/** A sample stroke, drawn by the brush itself. */
export function sample(b: Brush, w = 260, H = 44) {
  const d = new Doc(w, H), s = new Stroke(d, d.layer, paints(b) ? b : { ...b, kind: 'paint' }, { size: Math.min(b.size, H * (b.scatter > 0.5 ? 0.4 : 0.62)), opacity: Math.max(0.5, b.opacity), rgb: [20, 20, 26], taper: true, seed: 5 })
  for (let i = 0; i <= 40; i++) { const t = i / 40; s.add(22 + t * (w - 44), H / 2 + Math.sin(t * 6.28) * H * 0.17, b.pSize || b.pFlow ? 0.2 + 0.75 * Math.sin(t * 3.14) : 0.8) }
  s.finish()
  for (let i = 0; i < 12 && s.seep(); i++);
  s.commit()
  const c = h('canvas', { width: w, height: H, 'aria-hidden': 'true' })
  c.getContext('2d')!.putImageData(new ImageData(d.flat(false), w, H), 0, 0)
  return c
}

export interface ShelfHost {
  grip(): Grip
  use(b: Brush): void
  /** False when the current tool belongs to no set, so the list should jump to the brush in hand. */
  stay(): boolean
}
/** The list of brushes: a set at a time, each shown by a stroke it made. */
export function brushShelf(o: ShelfHost) {
  const list = h('div', { class: 'brushlist' }), sets = h('div', { class: 'sets' }), now = () => brushOf(o.grip().id)
  let group = now().set, queue = 0, closed = false
  function rows() {
    clearTimeout(queue)
    const id = now().id, slots: [HTMLElement, Brush][] = []
    fill(list, allBrushes().filter(b => b.set === group).map(b => {
      const pic = h('span', { class: 'swipe' })
      if (previews.has(b.id)) pic.append(copyOf(previews.get(b.id)!)); else slots.push([pic, b])
      return h('button', { type: 'button', 'aria-pressed': String(b.id === id), onclick: () => { group = b.set; o.use(b) } }, h('span', null, b.name), pic)
    }))
    // Samples are painted one at a time so the list opens at once.
    const next = () => { const s = slots.shift(); if (!s || closed) return; const c = sample(s[1]); previews.set(s[1].id, c); s[0].append(copyOf(c)); queue = window.setTimeout(next, 0) }
    queue = window.setTimeout(next, 0)
  }
  /** Brings in brushes from another program, and shows them. */
  async function take(f: File) {
    try {
      const got = await bringBrushes(f)
      addBrushes(got.brushes)
      group = got.brushes[0].set
      o.use(got.brushes[0])
      toast(`Added ${got.brushes.length === 1 ? 'one brush' : `${got.brushes.length} brushes`} to ${group}.`)
      report('Brushes', got.notes)
    } catch (e) { sorry(e) }
  }
  const browse = () => { const i = h('input', { type: 'file', accept: BRUSH_FILES }); i.onchange = () => { const f = i.files?.[0]; if (f) void take(f) }; i.click() }
  function show() {
    const names = [...new Set(allBrushes().map(x => x.set))]
    if (!o.stay() || !names.includes(group)) group = now().set
    fill(sets, pickOne('Brush set', group, names.map(n => [n, n]), v => { group = v; rows() }), h('button', { type: 'button', class: 'btn', title: 'Change how this brush behaves', onclick: () => workshop(now(), o.grip(), b => { group = b.set; o.use(b) }) }, 'Edit...'),
      h('div', { class: 'row tight' }, act('Import...', browse), h('button', { type: 'button', class: 'btn', title: `Save ${group} as a Photoshop brush file`, onclick: () => download(new Blob([abr(allBrushes().filter(b => b.set === group && paints(b)))]), `${group}.abr`) }, 'Export')))
    rows()
  }
  return { el: h('div', { class: 'brushpane' }, sets, list), show, take, reveal() { list.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' }) }, close() { closed = true; clearTimeout(queue) } }
}
const copyOf = (c: HTMLCanvasElement) => { const d = h('canvas', { width: c.width, height: c.height, 'aria-hidden': 'true' }); d.getContext('2d')!.drawImage(c, 0, 0); return d }

/** Change any part of a brush and see it straight away. */
export function workshop(from: Brush, grip: Grip, use: (b: Brush) => void) {
  const b: Brush = { ...from }, own = mine().includes(from), pic = h('div', { class: 'swipe big' })
  let late = 0
  const show = () => { cancelAnimationFrame(late); late = requestAnimationFrame(() => fill(pic, sample(b, 520, 110))) }
  const d100 = (label: string, k: keyof Brush, max = 100, unit = 100) => dial(label, 0, max, Math.round((b[k] as number) * unit), v => { (b as unknown as Record<string, number>)[k] = Math.max(k === 'spacing' || k === 'round' || k === 'flow' ? 0.01 : 0, v / unit); show() }, v => `${v}${unit === 100 ? '%' : ''}`)
  const name = h('input', { type: 'text', value: own ? from.name : `My ${from.name}`, maxlength: '30', 'aria-label': 'Brush name' }), part = (t: string, ...k: HTMLElement[]) => h('fieldset', null, h('legend', null, t), k)
  const tips: [Tip, string][] = [['round', 'Round'], ['square', 'Square'], ['bristle', 'Bristles'], ['cloud', 'Cloud'], ['grit', 'Grit'], ['leaf', 'Leaf'], ['blade', 'Grass blade'], ['star', 'Star']], grains: [Grain, string][] = [['none', 'No texture'], ['paper', 'Paper'], ['rough', 'Rough paper'], ['canvas', 'Canvas'], ['speckle', 'Speckle'], ['hatch', 'Hatching'], ['dither', 'Dithered pixels']]
  if (b.tipPic) tips.push(['picture', 'Its own picture'])
  if (b.grainPic) grains.push(['picture', 'Its own texture'])
  const d = modal('Edit brush', 'workshop', h('form', { class: 'stack', onsubmit: (e: Event) => {
    e.preventDefault()
    b.name = name.value.trim() || 'My Brush'
    if (!own) { b.set = 'My Brushes'; b.id = `my-${Date.now().toString(36)}` }
    b.size = grip.size; b.opacity = grip.opacity
    const l = mine(), i = l.findIndex(x => x.id === b.id)
    if (i >= 0) l[i] = b; else l.push(b)
    keepMine(); previews.delete(b.id); d.close(); use(b)
  } }, pic, h('div', { class: 'parts' },
    part('Tip', pickOne('Tip', b.tip, tips, v => { b.tip = v as Tip; show() }), d100('Hardness', 'hard'), d100('Roundness', 'round'), dial('Angle', 0, 180, b.angle, v => { b.angle = v; show() }, v => `${v}°`), check('Turns with the stroke', b.follow, v => { b.follow = v; show() })),
    part('Texture', pickOne('Texture', b.grain, grains, v => { b.grain = v as Grain; if (v !== 'none' && !b.depth) b.depth = 0.6; show() }), d100('Depth', 'depth'), dial('Scale', 0.5, 4, b.grainSize, v => { b.grainSize = v; show() })),
    part('Paint', d100('Flow', 'flow'), d100('Spacing', 'spacing', 200), check('Builds up', b.build, v => { b.build = v; show() }), d100('Picks up color', 'mix'), check('Mixes like real paint', !!b.pigment, v => { b.pigment = v; show() })),
    part('Water', d100('Dark edges', 'edge'), d100('Spreading', 'bleed'), d100('See-through', 'glaze')),
    part('Pressure', d100('Width', 'pSize'), d100('Strength', 'pFlow'), d100('Tapered ends', 'taper'), d100('Steadying', 'smooth')),
    part('Chance', d100('Scatter', 'scatter', 300), dial('Dabs', 1, 20, b.count, v => { b.count = Math.round(v); show() }), d100('Size', 'jSize'), d100('Angle', 'jAngle'), d100('Hue', 'jHue'), d100('Light', 'jLight'))),
  h('div', { class: 'row' }, name, own && act('Delete', () => { custom = mine().filter(x => x !== from); keepMine(); d.close(); use(BRUSHES[0]) }), h('button', { type: 'submit', class: 'btn main' }, own ? 'Save' : 'Save a copy'))))
  show()
}
