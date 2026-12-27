import { type Child, fill, h } from './dom.ts'
import { cue, senses } from './feel.ts'
import { month } from './filing.ts'
import { music } from './tune.ts'

let open: { from: HTMLElement; close(focus?: boolean): void } | null = null
/** A little panel above something on the taskbar. Pressing it again, pressing elsewhere or Escape puts it away. */
function pop(from: HTMLElement, cls: string, label: string, ...kids: Child[]) {
  const same = open?.from === from
  open?.close()
  if (same) return null
  const box = document.body.appendChild(h('div', { class: `popover ${cls}`, role: 'dialog', 'aria-label': label }, ...kids)), a = from.getBoundingClientRect(), b = box.getBoundingClientRect()
  box.style.left = `${Math.max(2, Math.min(innerWidth - b.width - 2, a.x + a.width / 2 - b.width / 2))}px`
  if (a.y < innerHeight / 2) box.style.top = `${a.bottom + 4}px`; else box.style.bottom = `${innerHeight - a.y + 4}px`
  from.setAttribute('aria-expanded', 'true')
  const outside = (e: Event) => { if (!box.contains(e.target as Node) && !from.contains(e.target as Node)) close() }
  const keys = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true) } else if (box.contains(document.activeElement)) e.stopPropagation() }
  const shut = () => close()
  function close(focus = false) {
    box.remove()
    from.setAttribute('aria-expanded', 'false')
    removeEventListener('pointerdown', outside, true); removeEventListener('keydown', keys); removeEventListener('popstate', shut); removeEventListener('resize', shut)
    open = null
    if (focus) from.focus()
  }
  addEventListener('pointerdown', outside, true); addEventListener('popstate', shut); addEventListener('resize', shut)
  document.body.addEventListener('keydown', keys)
  open = { from, close: f => { document.body.removeEventListener('keydown', keys); close(f) } }
  return box
}

export function volume(from: HTMLElement, changed: () => void) {
  const slide = h('input', { type: 'range', min: '0', max: '100', step: '1', value: String(senses.volume), 'aria-label': 'Volume', 'aria-orientation': 'vertical', oninput: () => { senses.volume = +slide.value; if (!senses.sound && +slide.value) { senses.sound = true; mute.checked = false; music.check(); changed() } }, onchange: () => cue('redo') })
  const mute = h('input', { type: 'checkbox', checked: !senses.sound, onchange: () => { senses.sound = !mute.checked; music.check(); changed(); if (!mute.checked) cue('redo') } })
  const tune = h('input', { type: 'checkbox', checked: music.on, onchange: () => { if (tune.checked && !senses.sound) { senses.sound = true; mute.checked = false; changed() } music.on = tune.checked } })
  const box = pop(from, 'volume', 'Volume', h('p', null, 'Volume'), h('div', { class: 'slot' }, h('i', { class: 'wedge', 'aria-hidden': 'true' }), slide), h('label', { class: 'row' }, mute, 'Mute'), h('label', { class: 'row' }, tune, 'Music'))
  if (box) slide.focus({ preventScroll: true })
}

const title = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }), full = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' }), letter = new Intl.DateTimeFormat(undefined, { weekday: 'narrow' }), time = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' })
/** The day this person's weeks start on, 0 for Sunday. */
function firstDay() {
  try { const l = new Intl.Locale(navigator.language) as Intl.Locale & { getWeekInfo?(): { firstDay: number }; weekInfo?: { firstDay: number } }; return (l.getWeekInfo?.() ?? l.weekInfo)!.firstDay % 7 } catch { return 0 }
}
export function calendar(from: HTMLElement) {
  const now = new Date(), first = firstDay()
  let y = now.getFullYear(), m = now.getMonth()
  const head = h('b', { 'aria-live': 'polite' }), days = h('div', { class: 'days' }), clock = h('span', { class: 'said' })
  const turn = (d: number) => { const t = new Date(y, m + d, 1); y = t.getFullYear(); m = t.getMonth(); show() }
  const arrow = (d: -1 | 1) => h('button', { type: 'button', class: 'btn', 'aria-label': d < 0 ? 'Month before' : 'Month after', onclick: () => turn(d) }, h('i', { class: `tri ${d < 0 ? 'back' : 'on'}` }))
  function show() {
    const t = new Date()
    head.textContent = title.format(new Date(y, m, 1))
    // 2023 began on a Sunday.
    fill(days, Array.from({ length: 7 }, (_, i) => h('i', { class: 'wd', 'aria-hidden': 'true' }, letter.format(new Date(2023, 0, 1 + (i + first) % 7)))), month(y, m, first).map(d => { const today = d === t.getDate() && m === t.getMonth() && y === t.getFullYear(); return h('span', d ? { class: today ? 'today' : '', 'aria-label': full.format(new Date(y, m, d)), 'aria-current': today ? 'date' : undefined } : null, d || '') }))
  }
  show()
  const box = pop(from, 'calendar', 'Calendar', h('div', { class: 'months' }, arrow(-1), head, arrow(1)), days, h('div', { class: 'row foot' }, clock, h('button', { type: 'button', class: 'btn', onclick: () => { const t = new Date(); y = t.getFullYear(); m = t.getMonth(); show() } }, 'Today')))
  if (!box) return
  const tick = () => { clock.textContent = time.format(new Date()); if (box.isConnected) setTimeout(tick, 1005 - Date.now() % 1000) }
  tick()
  box.addEventListener('wheel', e => { e.preventDefault(); if (Math.abs(e.deltaY) > 3) turn(e.deltaY > 0 ? 1 : -1) }, { passive: false })
  box.querySelector<HTMLElement>('.foot .btn')!.focus({ preventScroll: true })
}
