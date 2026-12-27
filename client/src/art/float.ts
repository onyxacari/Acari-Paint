import { type Child, ctl, h, store } from '../dom.ts'

/** A small window that stays above the canvas, for things you want in view while you paint. */
export function floater(name: string, title: string, box: { x: number; y: number; w: number; h?: number }, onclose: () => void, ...kids: Child[]) {
  let at = box
  try { at = { ...box, ...JSON.parse(store.get(`float-${name}`) ?? '{}') } } catch { /* where it usually goes */ }
  const bar = h('div', { class: 'bar' }, h('span', { class: 't' }, h('span', { class: 'name' }, title)), h('span', { class: 'ctls' }, ctl('close', `Close ${title}`, () => onclose())))
  const body = h('div', { class: 'body' }, kids), el = h('section', { class: 'floater', 'aria-label': title }, bar, body)
  const place = () => {
    const p = el.parentElement?.getBoundingClientRect()
    if (p?.width) { at.x = Math.max(40 - at.w, Math.min(p.width - 40, at.x)); at.y = Math.max(0, Math.min(p.height - 24, at.y)) }
    el.style.left = `${at.x}px`; el.style.top = `${at.y}px`; el.style.width = `min(${at.w}px, 100%)`
    if (at.h) el.style.height = `min(${at.h}px, 100%)`
  }
  // The first time, sit wholly inside, however narrow the screen.
  const settle = () => { const p = el.parentElement?.clientWidth; if (p && !store.get(`float-${name}`)) at.x = Math.max(0, Math.min(at.x, p - at.w - 8)); place() }
  let from: { x: number; y: number; X: number; Y: number } | null = null
  bar.addEventListener('pointerdown', e => { if ((e.target as Element).closest('button')) return; bar.setPointerCapture(e.pointerId); from = { x: e.clientX, y: e.clientY, X: at.x, Y: at.y }; el.parentElement?.append(el) })
  bar.addEventListener('pointermove', e => { if (from) { at.x = from.X + e.clientX - from.x; at.y = from.Y + e.clientY - from.y; place() } })
  const keep = () => store.set(`float-${name}`, JSON.stringify(at))
  for (const t of ['pointerup', 'pointercancel'] as const) bar.addEventListener(t, () => { if (from) { from = null; keep() } })
  const sizes = new ResizeObserver(() => { if (!el.isConnected || !el.offsetWidth || !at.h) return; const p = el.parentElement!; if (el.offsetWidth >= p.clientWidth || el.offsetHeight >= p.clientHeight) return; at.w = el.offsetWidth; at.h = el.offsetHeight; keep() })
  sizes.observe(el)
  requestAnimationFrame(settle)
  return { el, body, title(t: string) { bar.querySelector('.name')!.textContent = t }, close() { sizes.disconnect(); el.remove() } }
}
