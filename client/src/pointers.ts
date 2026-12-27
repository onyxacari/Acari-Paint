import { artOf } from './art/icons.ts'
import { store } from './dom.ts'
import { u } from './unit.ts'

/** The mouse pointer takes the shape of the tool in hand, drawn from the toolbox's own pictures. */
type Dot = [x: number, y: number]
const FIST = '................|................|................|................|....kk.kk.kk....|...kwwkwwkwwkk..|...kwwkwwkwwkwk.|..kkwwwwwwwwkwk.|.kwkwwwwwwwwwwk.|.kwwwwwwwwwwwwk.|..kwwwwwwwwwwwk.|...kwwwwwwwwwk..|....kwwwwwwwwk..|....kwwwwwwwk...|....kkkkkkkkk...|................'
const CROSS = '.......k........|.......k........|.......k........|.......k........|.......k........|................|................|kkkkk..k..kkkkk.|................|................|.......k........|.......k........|.......k........|.......k........|.......k........|................'
const BEAM = '................|....kkk.kkk.....|.......k........|.......k........|.......k........|.......k........|.......k........|.......k........|.......k........|.......k........|.......k........|.......k........|....kkk.kkk.....|................|................|................'
/** Where each one points. The rest point from their lowest corner, as a pencil does. */
const TIPS: Record<string, Dot> = { cross: [7, 7], beam: [7, 7], hand: [7, 8], fist: [7, 9], zoom: [6, 5], move: [7, 7], wand: [2, 3], smudge: [6, 1], stamp: [7, 14], spray: [2, 3], lines: [4, 12] }
const SAME: Record<string, string> = { select: 'cross', lasso: 'cross', oval: 'cross', gradient: 'cross', line: 'cross', curve: 'cross', rect: 'cross', polygon: 'cross', ellipse: 'cross', rounded: 'cross', text: 'beam' }

function shape(name: string) {
  const art = name === 'fist' ? artOf(FIST) : name === 'cross' ? artOf(CROSS) : name === 'beam' ? artOf(BEAM) : artOf(name)
  const boxes = [...art.matchAll(/<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" fill="([^"]+)"\/>/g)].map(m => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4], c: m[5] }))
  if (!boxes.length) return null
  // Paint runs out of the bucket on the right, so that's where it lands.
  const from = name === 'fill' ? boxes.filter(b => b.c === '#00f' || b.c === '#0000c8') : boxes, low = Math.max(...(from.length ? from : boxes).map(b => b.y)), tip: Dot = TIPS[name] ?? [Math.min(...(from.length ? from : boxes).filter(b => b.y === low).map(b => b.x)), low]
  // A white rim keeps it visible on any color.
  const rim = boxes.map(b => `<rect x="${b.x - 1}" y="${b.y - 1}" width="${b.w + 2}" height="${b.h + 2}" fill="#fff"/>`).join(''), body = boxes.map(b => `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="${b.c}"/>`).join(''), size = Math.min(32, Math.round(18 * u * 100) / 100), k = size / 18
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="-1 -1 18 18" shape-rendering="crispEdges">${rim}${body}</svg>`)}") ${Math.floor((tip[0] + 1.5) * k)} ${Math.floor((tip[1] + 1.5) * k)}`
}
const made = new Map<string, string>()
const spare: Record<string, string> = { hand: 'grab', fist: 'grabbing', beam: 'text' }
export function pointer(tool: string) {
  const name = SAME[tool] ?? tool, key = `${name}@${u}`
  let css = made.get(key)
  if (!css) { const s = shape(name); made.set(key, css = `${s ? `${s}, ` : ''}${spare[name] ?? 'crosshair'}`) }
  return css
}
export const pointers = { get on() { return store.get('pointers') !== 'off' }, set on(v: boolean) { store.set('pointers', v ? 'on' : 'off'); refresh(); dispatchEvent(new Event('wp-pointers')) } }
/** Gives a canvas the pointer for a tool. */
export function hold(el: HTMLElement, tool: string) {
  el.dataset.held = tool
  if (pointers.on) el.style.setProperty('--tool', pointer(tool)); else el.style.removeProperty('--tool')
}
export function refresh() {
  const root = document.documentElement.style
  for (const [v, n] of [['--palm', 'hand'], ['--fist', 'fist'], ['--cross', 'cross']]) if (pointers.on) root.setProperty(v, pointer(n)); else root.removeProperty(v)
  document.querySelectorAll<HTMLElement>('[data-held]').forEach(e => hold(e, e.dataset.held!))
}
refresh()
addEventListener('resize', refresh)
