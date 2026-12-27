import { drip } from './drip.ts'
import { h, store } from './dom.ts'
import { calm, cue } from './feel.ts'
import { dropMenu } from './menubar.ts'
import { u } from './unit.ts'

/** Drip, out for a walk: along the taskbar and the tops of windows. Pick them up and they fall to whatever is below. */
let el: HTMLElement | null = null, timer = 0
const SIZE = 80, STEP = 66
export const pet = {
  get on() { return store.get('pet') === 'on' },
  set on(v: boolean) { store.set('pet', v ? 'on' : 'off'); if (v) wake(); else sleepAway() },
}
function sleepAway() { clearInterval(timer); el?.remove(); el = null }
export function wake() {
  if (el || !pet.on) return
  let face = drip('happy', SIZE), mood = 'happy', x = innerWidth * 0.3, y = -40 * u, fall = 0, dir = 1, mode: 'walk' | 'sit' | 'nap' | 'held' = 'walk', until = 0, seen = Date.now(), hop = 0, grab = { x: 0, y: 0 }, bob = 0
  const box = el = document.body.appendChild(h('div', { class: 'pet', role: 'button', tabindex: '-1', 'aria-label': 'Drip, your desktop pet', title: 'Drip' }, face))
  const feel = (m: 'happy' | 'asleep' | 'wow' | 'waiting') => { if (m === mood) return; mood = m; const f = drip(m, SIZE); face.replaceWith(f); face = f }
  const w = () => box.offsetWidth || 32 * u, tall = () => box.offsetHeight || 34 * u
  /** Everything that can be stood on: its top edge, and where it starts and ends. */
  function ledges(): [number, number, number][] {
    const bar = document.querySelector('.taskbar')?.getBoundingClientRect(), floor = bar && bar.top > innerHeight / 2 ? bar.top : innerHeight
    const wins = document.querySelector('dialog[open]') ? [] : [...document.querySelectorAll<HTMLElement>('.desktop > .win:not(.min, .gone, .big)')].map(e => e.getBoundingClientRect()).filter(b => b.top > tall()).map(b => [b.top, b.left, b.right] as [number, number, number])
    return [[floor, 0, innerWidth], ...wins]
  }
  const under = (from: number) => ledges().filter(([t, l, r]) => t >= from - 3 * u && x + w() * 0.6 > l && x + w() * 0.4 < r).sort((a, b) => a[0] - b[0])[0] ?? [innerHeight, 0, innerWidth]
  const place = () => { box.style.translate = `${Math.round(x / u) * u}px ${Math.round((y - tall() - hop) / u) * u}px` }
  function tick() {
    if (document.hidden) return
    const now = Date.now()
    if (mode === 'held') return place()
    const [ground, l, r] = under(y)
    if (y < ground - 1) { fall = Math.min(26 * u, fall + 2.2 * u); y = Math.min(ground, y + fall); if (y === ground) { if (fall > 14 * u) { feel('wow'); mode = 'sit'; until = now + 900 } fall = 0 } return place() }
    y = ground
    if (hop > 0) hop = Math.max(0, hop - 3 * u)
    if (now > until) {
      if (now - seen > 60000) { mode = 'nap'; until = now + 5000 }
      else { mode = mode === 'walk' || calm() ? 'sit' : 'walk'; until = now + 1500 + Math.random() * (mode === 'walk' ? 6000 : 4500); if (Math.random() < 0.4) dir = -dir }
    }
    if (mode === 'nap' && now - seen < 2000) { mode = 'sit'; until = now + 1500 }
    feel(mode === 'nap' ? 'asleep' : now < until && mood === 'wow' && mode === 'sit' ? 'wow' : 'happy')
    if (mode === 'walk') {
      x += dir * 1.5 * u
      bob = (bob + 1) % 6
      if (x < Math.max(0, l - w() * 0.3)) { x = Math.max(0, l - w() * 0.3); dir = 1 } else if (x > Math.min(innerWidth, r + w() * 0.3) - w()) { x = Math.min(innerWidth, r + w() * 0.3) - w(); dir = -1 }
    }
    box.dataset.bob = mode === 'walk' && bob < 3 ? 'up' : ''
    place()
  }
  const stir = () => { seen = Date.now(); if (!box.isConnected) { removeEventListener('pointermove', stir); removeEventListener('keydown', stir) } }
  addEventListener('pointermove', stir, { passive: true }); addEventListener('keydown', stir)
  box.addEventListener('pointerdown', e => { if (e.button) return; box.setPointerCapture(e.pointerId); grab = { x: e.clientX - x, y: e.clientY - y }; mode = 'held'; fall = 0; until = e.timeStamp; feel('wow') })
  box.addEventListener('pointermove', e => { if (mode === 'held') { x = Math.max(0, Math.min(innerWidth - w(), e.clientX - grab.x)); y = Math.max(tall(), Math.min(innerHeight, e.clientY - grab.y)); place() } })
  const drop = (e: PointerEvent) => { if (mode !== 'held') return; const quick = e.timeStamp - until < 220; mode = 'sit'; until = Date.now() + 1200; if (quick && !calm()) { hop = 12 * u; cue('place') } }
  box.addEventListener('pointerup', drop); box.addEventListener('pointercancel', drop)
  box.addEventListener('contextmenu', e => { e.preventDefault(); dropMenu({ x: e.clientX, y: e.clientY }, [{ name: mode === 'nap' ? 'Wake Up' : 'Take a Nap', run: () => { if (mode === 'nap') seen = Date.now(); else { mode = 'nap'; seen = 0; until = Date.now() + 20000 } } }, { name: 'Put Drip Away', run: () => { pet.on = false } }]) })
  if (calm()) y = under(0)[0]
  timer = window.setInterval(tick, STEP)
  place()
}
