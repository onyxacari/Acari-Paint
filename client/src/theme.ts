import themes from './themes.json'
import { h, modal, store, toast } from './dom.ts'
import { plain, scheme, setScheme } from './manner.ts'
import { spriteUrl } from './sprites.ts'
import { schemeOf } from './schemes.ts'
import { type Wall, hang, paintWall } from './wall.ts'
import { shelf } from './art/shelf.ts'

type Mode = 'light' | 'dark'
type Theme = (typeof themes)[number]
const DEFAULT = 'standard'
let current = themes.find(t => t.id === store.get('skin')) ?? themes.find(t => t.id === DEFAULT)!
setScheme(current.id)
let mode = (store.get('shade') as Mode | null) ?? (current.native as Mode)

const listeners = new Set<() => void>()
export const onTheme = (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn) }

/** A title bar's fade in flat bands, as a screen with few colors had to show it. */
const bands = (a: string, b: string, n = 24) => Array.from({ length: n }, (_, i) => `color-mix(in srgb, ${b} ${Math.round(i / (n - 1) * 100)}%, ${a}) ${(i / n * 100).toFixed(2)}% ${((i + 1) / n * 100).toFixed(2)}%`).join(', ')
function vars(t: Theme, m: Mode) {
  const c = t.modes[m]
  return {
    '--card': c.card, '--paper': c.paper, '--ink': c.ink, '--ink2': c.ink2, '--on-paper': c.onPaper, '--accent': c.accent, '--on-accent': c.onAccent, '--title2': c.title2, '--bands': bands(c.accent, c.title2),
    '--a2': c.a2, '--a3': c.a3, /* "only": browsers with a dark mode of their own mustn't paint over ours. */ 'color-scheme': `only ${m}`,
  }
}
const apply = (el: HTMLElement, t: Theme, m: Mode) => { for (const [k, v] of Object.entries(vars(t, m))) el.style.setProperty(k, v) }

/** Color schemes that change the shape of the windows too. */
const LOOKS: Record<string, string> = { 'mac-os-8': 'mac' }
// ---- A glass screen in front of everything. It's never in anything you save.
export const SCREENS: [string, string][] = [['off', 'Flat'], ['lines', 'Scanlines'], ['crt', 'CRT']]
export const glass = {
  get now() { const v = store.get('crt'); return SCREENS.some(s => s[0] === v) ? v! : 'off' },
  set now(v: string) { store.set('crt', v); applyTheme() },
}
/** The looks people reach for most, and the glass, one press from anywhere. */
export function lookMenu() {
  const worn = (id: string, m: Mode) => current.id === id && mode === m, wear = (id: string, m: Mode) => () => { pick(themes.find(t => t.id === id)!); if (mode !== m) setDark(m === 'dark') }
  return [{ name: 'Windows 95 Gray', on: worn('windows-95', 'light'), run: wear('windows-95', 'light') }, { name: 'Dark', on: worn('standard', 'dark'), run: wear('standard', 'dark') }, { name: 'Windows 98', on: worn('standard', 'light'), run: wear('standard', 'light') }, { name: 'Mac OS 8', on: worn('mac-os-8', 'light'), run: wear('mac-os-8', 'light') }, null,
    ...SCREENS.map(([k, n]) => ({ name: k === 'off' ? 'Flat Screen' : n, on: glass.now === k, run: () => { glass.now = k } })), null, { name: 'More Color Schemes...', run: openPicker }]
}
export function screenPicker() {
  const box = h('div', { class: 'choices' }, SCREENS.map(([k, n]) => h('button', { type: 'button', 'aria-pressed': String(k === glass.now), onclick: (e: Event) => { glass.now = k; box.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))) } }, n)))
  return h('fieldset', { class: 'screens' }, h('legend', null, 'Screen'), box)
}
export function applyTheme() {
  document.documentElement.dataset.look = LOOKS[current.id] ?? ''
  document.documentElement.dataset.crt = glass.now
  apply(document.documentElement, current, mode)
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', current.modes[mode].card)
  document.documentElement.dataset.mode = mode
  document.documentElement.dataset.voice = scheme().voice
  document.documentElement.toggleAttribute('data-plain', plain())
  document.documentElement.style.setProperty('--art', spriteUrl(scheme().art, hues().ink))
  // On a dark window, black parts have to be gray to show.
  document.documentElement.style.setProperty('--mark', spriteUrl(scheme().art, hues().ink, 0, hues().dark ? '#9a94a3' : '#000'))
  document.documentElement.style.setProperty('--arts', spriteUrl(scheme().art, hues().ink, 1))
  const image = paper.now.kind === 'picture' && paper.image, wall = wallNow(image || paper.now.kind !== 'picture' ? paper.now : { kind: 'scheme', fit: 'tile' })
  document.documentElement.dataset.wall = image ? 'picture' : wall.kind
  hang(image ? { image, fit: paper.now.fit, back: wallNow({ kind: 'none', fit: 'tile' }) } : wall)
  listeners.forEach(f => f())
}
// ---- Wallpaper: the color scheme's own, one of the patterns, or a picture
export type Fit = 'tile' | 'center' | 'fill'
export interface Paper { kind: string; fit: Fit }
/** The patterns, whatever the color scheme. Each borrows its colors from the scheme it was drawn for. */
export const papers: [string, string][] = [['wet', 'Wet Paint'], ['meadow', 'Hills'], ['clouds', 'Clouds'], ['liquid', 'Liquid'], ['ridges', 'Mountains'], ['grid', 'Grid'], ['hearts', 'Hearts'], ['grain', 'Sand']]
/** The scheme's own wallpaper, with its little picture printed over it. */
function printed(t: Theme, m: Mode): Wall { const w = t.modes[m].wall as Wall, s = schemeOf(t.id), c = t.modes[m]; return s.lay === 'none' ? w : { ...w, art: s.art, lay: s.lay, ink: [c.accent, c.a2, c.a3] } }
export function wallNow(p: Paper): Wall {
  const own = printed(current, mode)
  if (p.kind === 'none') return { kind: 'plain', stops: [own.stops[0]] }
  return (own.kind !== p.kind && themes.find(t => t.modes[mode].wall.kind === p.kind)?.modes[mode].wall as Wall) || own
}
const readPaper = (): Paper => { try { const p = JSON.parse(store.get('paper') ?? '{}') as Partial<Paper>; return { kind: p.kind ?? 'scheme', fit: p.fit ?? 'tile' } } catch { return { kind: 'scheme', fit: 'tile' } } }
let chosen = readPaper(), last = chosen, lastBlob: Blob | null = null, blob: Blob | null = null
export const paper = {
  image: null as ImageBitmap | null,
  get now() { return chosen },
  set now(p: Paper) { last = chosen; lastBlob = blob; chosen = p; store.set('paper', JSON.stringify(p)); applyTheme() },
  /** Puts up a picture and keeps it for next time. */
  async hang(b: Blob, fit: Fit) {
    const image = await createImageBitmap(b), was = blob
    await shelf.keep('@desk', 'wall', b)
    paper.image = image; blob = b
    paper.now = { kind: 'picture', fit }
    lastBlob = was
  },
  /** Goes back to the wallpaper before this one. */
  back() { const p = last; if (p.kind === 'picture' && lastBlob && lastBlob !== blob) void paper.hang(lastBlob, p.fit); else paper.now = p },
  async load() {
    const got = (await shelf.kept('@desk').catch(() => [])).find(([k]) => k === 'wall')?.[1]
    if (!(got instanceof Blob)) return
    try { paper.image = await createImageBitmap(got); blob = got; if (chosen.kind === 'picture') applyTheme() } catch { /* not a picture any more */ }
  },
}
/** The colors being worn, for the games to draw with. */
export const hues = () => { const c = current.modes[mode]; return { ink: [c.accent, c.a2, c.a3], paper: c.paper, dark: mode === 'dark' } }
export const currentTheme = () => current.name
export const isDark = () => mode === 'dark'
export function setDark(on: boolean) { mode = on ? 'dark' : 'light'; store.set('shade', mode); applyTheme() }
export const matching = (q: string) => themes.filter(t => `${t.name} ${t.group}`.toLowerCase().includes(q.toLowerCase()))
export { pick as wear }
function pick(t: Theme) {
  current = t
  setScheme(t.id)
  mode = t.native as Mode
  store.set('skin', t.id)
  store.set('shade', mode)
  applyTheme()
}

let scrolled = 0
export function openPicker() {
  const list = h('div', { class: 'themes' })
  const find = h('input', { type: 'text', placeholder: 'Find a color scheme, e.g. Punk', 'aria-label': 'Search color schemes', autocomplete: 'off', oninput: () => show() })
  function show() {
    const some = matching(find.value.trim())
    list.replaceChildren()
    let group = '', grid: HTMLElement | null = null
    for (const t of some) {
      if (t.group !== group) {
        group = t.group
        grid = h('div', { class: 'theme-grid' })
        list.append(h('h3', null, group), grid)
      }
      const b = h('button', { type: 'button', class: 'theme', title: t.name, 'aria-pressed': String(t === current), 'data-mode': t.native, onclick: () => {
        pick(t)
        list.querySelectorAll('.theme').forEach(x => x.setAttribute('aria-pressed', String(x === b)))
      } }, h('span', { class: 'mini' }, h('span', { class: 'bar' }, h('span', { class: 't' }, t.name), h('i', { class: 'ctl' })), h('span', { class: 'dots' }, h('i'), h('i'), h('i'), h('u', null, 'OK'))))
      const c = h('canvas', { 'aria-hidden': 'true' })
      b.prepend(c)
      paintWall(c, printed(t, t.native as Mode), 180, 110, 2)
      apply(b, t, t.native as Mode)
      grid!.append(b)
    }
    if (!some.length) list.append(h('p', { class: 'note' }, 'No color scheme by that name. Try “goth” or “grass”.'))
  }
  show()
  const was = current.id
  modal('Color Scheme', 'picker', find, list).addEventListener('close', () => { if (current.id !== was) toast(schemeOf(current.id).hello) })
  // Come back to where you were browsing, or to the style you're wearing.
  if (scrolled) list.scrollTop = scrolled
  else list.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'center' })
  list.addEventListener('scroll', () => { if (!find.value) scrolled = list.scrollTop }, { passive: true })
}
