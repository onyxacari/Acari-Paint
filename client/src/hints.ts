import { h, store } from './dom.ts'

export type Skill = 'draw' | 'color' | 'tool' | 'undo' | 'zoom' | 'share' | 'place' | 'play' | 'search' | 'inspect'
export interface Hint { skill: Skill; text: string; at: () => Element | null | undefined; when?: () => boolean }

const read = () => { try { return new Set(JSON.parse(store.get('learned') ?? '[]') as Skill[]) } catch { return new Set<Skill>() } }
const learned = read()
const arrived = Date.now()
let quick = 0, showing: { skill: Skill; end: () => void } | null = null

/** Call when someone does a thing. Nobody is ever told about something they've already done. */
export function learn(skill: Skill) {
  if (showing?.skill === skill) showing.end()
  if (learned.has(skill)) return
  learned.add(skill)
  store.set('learned', JSON.stringify([...learned]))
  // Three things found alone in the first half minute: this person doesn't need us.
  if (Date.now() - arrived < 30000 && ++quick >= 3) store.set('hints', 'off')
}
export const relearn = () => { learned.clear(); store.set('learned', '[]'); store.set('hints', 'on') }

/**
 * Watches how someone is getting on and offers one hint at a time, for whatever they haven't tried yet.
 * Busy people see nothing. Someone hovering around without pressing gets help sooner than someone away.
 */
export function coach(hints: Hint[]) {
  let acted = Date.now(), wandering = 0, ignored = 0
  const act = () => { acted = Date.now(); wandering = 0 }
  const move = (e: PointerEvent) => { if (!e.buttons) wandering += Math.hypot(e.movementX, e.movementY) }
  addEventListener('pointerdown', act, true)
  addEventListener('keydown', act, true)
  addEventListener('pointermove', move, { passive: true })
  const timer = setInterval(() => {
    if (showing || store.get('hints') === 'off' || document.hidden || document.querySelector('dialog[open]')) return
    const idle = Date.now() - acted
    if (idle < (wandering > 1500 ? 3000 : 6000)) return
    const next = hints.find(x => !learned.has(x.skill) && (x.when?.() ?? true) && x.at()?.getClientRects().length)
    if (next) show(next)
  }, 700)
  function show(x: Hint) {
    const target = x.at()!.getBoundingClientRect()
    const box = h('div', { class: 'hint', role: 'status' }, h('p', null, x.text), h('button', { type: 'button', class: 'btn', onclick: () => {
      end()
      learn(x.skill)
      // Twice waved away means stop asking.
      if (++ignored >= 2) store.set('hints', 'off')
    } }, 'Got it'))
    document.body.append(box)
    const b = box.getBoundingClientRect(), mid = target.x + target.width / 2, big = target.height > innerHeight * 0.4
    const under = big ? false : target.y < innerHeight / 2
    // On something as big as the canvas, sit low, clear of the tools.
    const floor = Math.min(target.bottom, document.querySelector('.colors')?.getBoundingClientRect().top ?? Infinity)
    const left = Math.max(10, Math.min(innerWidth - b.width - 10, mid - b.width / 2))
    box.style.left = `${left}px`
    box.style.top = `${big ? floor - b.height - 12 : under ? target.bottom + 12 : target.y - b.height - 12}px`
    box.classList.add(big ? 'plain' : under ? 'under' : 'over')
    box.style.setProperty('--x', `${Math.max(18, Math.min(b.width - 18, mid - left))}px`)
    // A finished hint goes by itself; it isn't worth making anyone close it.
    const late = setTimeout(() => { end(); if (++ignored >= 3) store.set('hints', 'off') }, 14000)
    addEventListener('resize', end)
    function end() { removeEventListener('resize', end); clearTimeout(late); box.remove(); if (showing?.end === end) showing = null; acted = Date.now() }
    showing = { skill: x.skill, end }
  }
  return () => {
    clearInterval(timer)
    showing?.end()
    removeEventListener('pointerdown', act, true)
    removeEventListener('keydown', act, true)
    removeEventListener('pointermove', move)
  }
}
