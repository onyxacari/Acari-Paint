import { h } from './dom.ts'

const lines = new WeakMap<Element, () => string>()
/** Words on the page that change along with the color scheme. */
export function said(tag: 'span' | 'p' | 'h2' | 'b', line: () => string) {
  const el = h(tag, { class: 'said' }, line())
  lines.set(el, line)
  return el
}
export function resay() { for (const el of document.querySelectorAll('.said')) { const t = lines.get(el)?.(); if (t !== undefined && el.textContent !== t) el.textContent = t } }
