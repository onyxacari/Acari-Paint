import { h, store } from './dom.ts'
import { calm } from './feel.ts'
import { plain, scheme, wearing } from './manner.ts'
import { type Sprite, SPRITES, sprite } from './sprites.ts'

/** What a color scheme puts on the desktop itself: stickers, candlelight, party lights and away messages. It lies over the wallpaper and under every window. */
/** Goes under the icons, so they stay readable by candlelight. */
export const light = h('div', { class: 'light', 'aria-hidden': 'true' })
const stuck = h('div', { class: 'stuck' }), away = h('p', { class: 'awaymsg', hidden: true })
export const layer = h('div', { class: 'layer' }, away, stuck)

type Stick = [Sprite, number, number]
const key = () => `stick.${wearing()}`
const read = (): Stick[] => { try { return (JSON.parse(store.get(key()) ?? '[]') as Stick[]).filter(s => s[0] in SPRITES && Number.isFinite(s[1]) && Number.isFinite(s[2])).slice(0, 60) } catch { return [] } }
let sticks: Stick[] = []
const keep = () => store.set(key(), JSON.stringify(sticks))
const at = (n: number) => `${(Math.max(0, Math.min(1, n)) * 100).toFixed(2)}%`
function show() {
  stuck.replaceChildren(...sticks.map(s => {
    const b = h('button', { type: 'button', class: 'sticker', 'aria-label': `Sticker: ${s[0]}. Press Delete to peel it off.`, title: 'Drag to move. Right-click to peel off.', style: `left:${at(s[1])};top:${at(s[2])}` })
    b.innerHTML = sprite(s[0])
    const peel = () => { sticks = sticks.filter(x => x !== s); keep(); show() }
    b.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); peel() })
    b.addEventListener('keydown', e => { if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); peel() } })
    b.addEventListener('pointerdown', e => {
      e.stopPropagation()
      if (e.button) return
      const box = layer.getBoundingClientRect(), dx = e.clientX - box.x - s[1] * box.width, dy = e.clientY - box.y - s[2] * box.height
      const move = (m: PointerEvent) => { s[1] = Math.max(0, Math.min(1, (m.clientX - box.x - dx) / box.width)); s[2] = Math.max(0, Math.min(1, (m.clientY - box.y - dy) / box.height)); b.style.left = at(s[1]); b.style.top = at(s[2]) }
      const done = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', done); removeEventListener('pointercancel', done); keep() }
      addEventListener('pointermove', move); addEventListener('pointerup', done); addEventListener('pointercancel', done)
    })
    return b
  }))
}
export const stickers = {
  get count() { return sticks.length },
  /** Goes somewhere in the open part of the desktop, clear of the icons. */
  add(s: Sprite) { if (sticks.length >= 60) return false; sticks = [...sticks, [s, 0.25 + Math.random() * 0.6, 0.08 + Math.random() * 0.75]]; keep(); show(); return true },
  peel() { sticks = []; keep(); show() },
}
export const lights = {
  set(kind: '' | 'candle' | 'party') {
    light.dataset.kind = kind
    light.replaceChildren(...(kind === 'party' ? Array.from({ length: 18 }, (_, i) => h('i', { style: `--n:${i};left:${i * 37 % 100}%;top:${i * 53 % 100}%;background:var(--${['accent', 'a2', 'a3'][i % 3]})` })) : []))
  },
}
export const message = {
  get now() { return store.get(`away.${wearing()}`) ?? '' },
  set now(t: string) { store.set(`away.${wearing()}`, t.slice(0, 120)); note() },
}
function note() { const t = scheme().toy.is === 'away' ? message.now : ''; away.hidden = !t; away.textContent = t }

/** After the color scheme changes, and once at the start. */
let shown = ''
export function dress() {
  if (shown === wearing()) return
  shown = wearing()
  sticks = scheme().toy.is === 'stickers' ? read() : []
  show(); note(); lights.set('')
}

// ---- A trail behind the mouse, on the desktop only
export const trail = { get on() { return store.get('trail') !== 'off' }, set on(v: boolean) { store.set('trail', v ? 'on' : 'off') } }
export function follow() {
  let x = 0, y = 0
  addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || Math.hypot(e.clientX - x, e.clientY - y) < 34) return
    x = e.clientX; y = e.clientY
    if (plain() || !trail.on || calm() || e.buttons || !(e.target as Element).closest?.('.screen.home .icons')) return
    const t = h('i', { class: 'trail', 'aria-hidden': 'true', style: `left:${x + 6}px;top:${y + 10}px` })
    t.innerHTML = sprite(scheme().art)
    t.addEventListener('animationend', () => t.remove())
    document.body.append(t)
  }, { passive: true })
}
