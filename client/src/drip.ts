import { calm, Spring } from './feel.ts'
import { h } from './dom.ts'
import { pix } from './pix.ts'

export type Mood = 'happy' | 'waiting' | 'asleep' | 'lost' | 'wow'

const BODY = `
  .......kk.......
  .......kk.......
  ......khak......
  ......khak......
  .....khaaak.....
  .....khaaak.....
  ....khaaaask....
  ...khaaaaaask...
  ..khhaaaaaaask..
  .khhaaaaaaaaask.
  .khaaaaaaaaaask.
  .kaaaaaaaaaaask.
  .kaaaaaaaaaaask.
  .kaaaaaaaaaaask.
  ..kaaaaaaaaask..
  ...kssssssssk...
  ....kkkkkkkk....`
const r = (x: number, y: number, w: number, t: number, c: string) => `<rect x="${x}" y="${y}" width="${w}" height="${t}" fill="${c}"/>`
const K = '#17131f'
const MOUTH: Record<Mood, string> = {
  happy: r(6, 13, 1, 1, K) + r(7, 14, 2, 1, K) + r(9, 13, 1, 1, K), waiting: r(7, 14, 2, 1, K), asleep: r(7, 13, 2, 1, K),
  lost: r(6, 14, 1, 1, K) + r(7, 13, 2, 1, K) + r(9, 14, 1, 1, K), wow: r(7, 13, 2, 2, K),
}
const all = new Set<{ el: HTMLElement; look: (x: number, y: number) => void }>()
addEventListener('pointermove', e => {
  for (const d of all) { if (d.el.isConnected) d.look(e.clientX, e.clientY); else all.delete(d) }
}, { passive: true })

/** The house mascot: a sixteen-pixel drop of paint whose eyes follow you. */
export function drip(mood: Mood = 'happy', size = 110) {
  const eyes = mood === 'asleep' ? r(4, 11, 3, 1, K) + r(9, 11, 3, 1, K)
    : `<g class="eyes">${r(4, 9, 3, 3, '#fff')}${r(9, 9, 3, 3, '#fff')}<g class="pupils">${r(5, 10, 1, mood === 'wow' ? 2 : 1, K)}${r(10, 10, 1, mood === 'wow' ? 2 : 1, K)}</g></g>`
  const el = h('span', { class: `drip ${mood}`, 'aria-hidden': 'true', style: `--s:${(Math.max(1, Math.round(size / 40)) * 16) / 100}rem` })
  el.innerHTML = pix(BODY, { k: K, a: 'var(--drip, #ff5f9e)', h: 'color-mix(in srgb, var(--drip, #ff5f9e), #fff 60%)', s: 'color-mix(in srgb, var(--drip, #ff5f9e), #000 30%)' }, eyes + MOUTH[mood])
  const pupils = el.querySelector('.pupils'), svg = el.querySelector('svg')!
  if (pupils) all.add({ el, look(px, py) {
    const b = el.getBoundingClientRect(), dx = px - b.x - b.width / 2, dy = py - b.y - b.height * 0.6
    // Whole pixels only: it's a sprite.
    const step = (v: number) => Math.abs(v) < b.width * 0.35 ? 0 : Math.sign(v)
    pupils.setAttribute('transform', `translate(${step(dx)} ${step(dy)})`)
  } })
  el.addEventListener('pointerdown', () => {
    if (calm()) return
    const s = new Spring(1, 420, 0.7)
    s.v = -7
    let last = performance.now()
    const tick = (now: number) => {
      const k = s.step((now - last) / 1000)
      last = now
      svg.style.transform = `scale(${2 - k}, ${k})`
      if (!s.resting(0.002)) requestAnimationFrame(tick)
      else svg.style.transform = ''
    }
    requestAnimationFrame(tick)
  })
  return el
}
