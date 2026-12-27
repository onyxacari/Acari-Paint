import { h } from './dom.ts'

/** Little yellow labels, for anything with a title. The browser's own take over a second to appear and ignore the keyboard. */
export function tips() {
  let box: HTMLElement | null = null, on: HTMLElement | null = null, timer = 0, last = 0
  const hide = () => {
    clearTimeout(timer)
    if (box) { box.remove(); box = null; last = Date.now() }
    if (on) { if (on.dataset.tip && !on.title) on.title = on.dataset.tip; delete on.dataset.tip; on = null }
  }
  const show = () => {
    if (!on?.isConnected) return hide()
    box = document.body.appendChild(h('div', { class: 'tip', 'aria-hidden': 'true' }, on.dataset.tip))
    // A dialog sits above the whole page, so its labels have to live inside it.
    on.closest('dialog')?.append(box)
    const a = on.getBoundingClientRect(), b = box.getBoundingClientRect(), under = a.bottom + 6 + b.height < innerHeight
    box.style.left = `${Math.max(4, Math.min(innerWidth - b.width - 4, a.x + a.width / 2 - b.width / 2))}px`
    box.style.top = `${under ? a.bottom + 6 : a.y - b.height - 6}px`
  }
  const over = (t: EventTarget | null, now: boolean) => {
    const el = (t as Element | null)?.closest?.<HTMLElement>('[title], [data-tip]') ?? null
    if (el === on) return
    hide()
    if (!el?.title) return
    on = el
    el.dataset.tip = el.title
    // Taken off while ours is up, so the browser doesn't show a second one.
    el.title = ''
    // Once one has shown, its neighbours follow at once.
    timer = window.setTimeout(show, now || Date.now() - last < 400 ? 0 : 350)
  }
  document.addEventListener('pointerover', e => { if (e.pointerType !== 'touch') over(e.target, false) })
  document.addEventListener('focusin', e => { if ((e.target as Element).matches(':focus-visible')) over(e.target, true) })
  document.addEventListener('focusout', hide)
  document.addEventListener('pointerdown', hide, true)
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hide() })
  document.documentElement.addEventListener('pointerleave', hide)
}
