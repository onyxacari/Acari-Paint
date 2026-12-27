import type { Board } from './board.ts'
import { h } from './dom.ts'
import { u } from './unit.ts'

/** A board in a sunken tray, with Windows scroll bars along two sides that move the board's own view. */
export function tray(board: Board, ...over: Node[]) {
  const bars = (['y', 'x'] as const).map(axis => {
    const thumb = h('i', { class: 'thumb' }), track = h('div', { class: 'track' }, thumb)
    const side = axis === 'x' ? 'w' : 'h', now = () => { const [lo, hi] = board.limits()[axis]; return { max: Math.max(0, hi - lo), at: hi - board.cam[axis], view: board.view[side] } }
    const by = (d: number) => board.scroll(axis, now().at + d)
    const arrow = (dir: -1 | 1) => {
      const name = axis === 'x' ? (dir < 0 ? 'left' : 'right') : dir < 0 ? 'up' : 'down'
      const b = h('button', { type: 'button', tabindex: '-1', class: `arrow ${name}`, 'aria-label': `Scroll ${name}` })
      let timer = 0
      const stop = () => { clearInterval(timer); clearTimeout(timer) }
      b.addEventListener('pointerdown', () => { by(dir * 40 * u); timer = window.setTimeout(() => { timer = window.setInterval(() => by(dir * 20 * u), 50) }, 300) })
      b.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') by(dir * 40 * u) })
      for (const t of ['pointerup', 'pointerleave', 'pointercancel'] as const) b.addEventListener(t, stop)
      return b
    }
    let from: { p: number; at: number } | null = null
    const point = (e: PointerEvent) => axis === 'x' ? e.clientX : e.clientY
    track.addEventListener('pointerdown', e => {
      const n = now()
      if (n.max < 1) return
      const t = thumb.getBoundingClientRect(), start = axis === 'x' ? t.left : t.top, end = axis === 'x' ? t.right : t.bottom
      if (point(e) < start || point(e) > end) return by((point(e) < start ? -1 : 1) * n.view * 0.9)
      from = { p: point(e), at: n.at }
      track.setPointerCapture(e.pointerId)
    })
    track.addEventListener('pointermove', e => {
      if (!from) return
      const n = now(), long = track.getBoundingClientRect()[axis === 'x' ? 'width' : 'height']
      board.scroll(axis, from.at + ((point(e) - from.p) / long) * (n.max + n.view))
    })
    for (const t of ['pointerup', 'pointercancel'] as const) track.addEventListener(t, () => { from = null })
    const el = h('div', { class: `scroll ${axis}`, 'aria-hidden': 'true' }, arrow(-1), track, arrow(1))
    return { el, paint() {
      const n = now(), all = n.max + n.view
      el.classList.toggle('idle', n.max < 1)
      thumb.style.setProperty('--at', `${Math.max(0, Math.min(1, n.at / all)) * 100}%`)
      thumb.style.setProperty('--long', `${(n.view / all) * 100}%`)
    } }
  })
  board.onview = () => bars.forEach(b => b.paint())
  return h('div', { class: 'tray' }, h('div', { class: 'well' }, board.el, ...over), bars[0].el, bars[1].el, h('i', { class: 'corner' }))
}
