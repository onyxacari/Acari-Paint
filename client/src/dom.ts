import { chime, flickable } from './feel.ts'
import { scheme } from './manner.ts'
import { sprite } from './sprites.ts'
import { MARKS, SMALL, TOOLS } from './pix.ts'

export type Child = Node | string | number | null | undefined | false | Child[]
type Props = Record<string, unknown>

/** Creates an element. Text always goes in as text nodes, so names and chat can never inject markup. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props | null = null, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener)
    else if (k === 'class') el.className = String(v)
    else if (k === 'style') el.style.cssText = String(v)
    else if (k in el && k !== 'list' && typeof v !== 'string') (el as unknown as Props)[k] = v
    else el.setAttribute(k, v === true ? '' : String(v))
  }
  add(el, kids)
  return el
}
function add(el: Node, kids: Child[]) {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue
    if (Array.isArray(k)) add(el, k)
    else el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)))
  }
}
export const fill = (el: HTMLElement, ...kids: Child[]) => { el.replaceChildren(); add(el, kids); return el }

/** Every icon in the app is sixteen by sixteen. */
export function icon(name: string) {
  const s = h('span', { class: 'icon', 'aria-hidden': 'true' })
  s.innerHTML = TOOLS[name] ?? SMALL[name] ?? ''
  return s
}
export function iconButton(name: string, label: string, onclick: () => void, cls = '') {
  return h('button', { type: 'button', class: `ib ${cls}`, 'aria-label': label, title: label, onclick }, icon(name))
}

/** A small button on a title bar. */
export function ctl(mark: keyof typeof MARKS, label: string, onclick: () => void) {
  const b = h('button', { type: 'button', class: `ctl ${mark}`, 'aria-label': label, title: label, onclick })
  b.innerHTML = MARKS[mark]
  return b
}

let toaster: HTMLElement | null = null
/** Says something briefly, with an optional button. Returns a function that removes it early. */
export function toast(text: string, act?: [string, () => void]) {
  toaster ??= document.body.appendChild(h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }))
  const s = scheme(), face = h('span', { class: 'sprite', 'aria-hidden': 'true' })
  face.innerHTML = sprite(s.art)
  const gone = () => t.remove()
  const t = toaster.appendChild(h('div', { class: 'toast' }, h('div', { class: 'bar' }, h('span', { class: 't' }, face, s.pop), ctl('close', 'Close', () => gone())),
    h('div', { class: 'says' }, h('p', null, text), act && h('button', { type: 'button', class: 'btn', onclick: () => { gone(); act[1]() } }, act[0]))))
  setTimeout(gone, act ? 7000 : 4500 + text.length * 20)
  return gone
}

export function modal(label: string, cls: string, ...kids: Child[]) {
  const d: HTMLDialogElement = h('dialog', { class: `modal ${cls}`, 'aria-label': label },
    h('header', { class: 'bar' }, h('span', { class: 't' }, label), ctl('close', 'Close', () => d.close())),
    h('div', { class: 'in' }, ...kids))
  d.addEventListener('close', () => { d.remove(); chime('shut') })
  d.addEventListener('click', e => { if (e.target === d) d.close() })
  document.body.appendChild(d)
  flickable(d)
  d.showModal()
  chime('open')
  return d
}

/** Runs something once, however many times the button is pressed, and shows that it's busy. */
export async function working(b: HTMLButtonElement, fn: () => Promise<void>) {
  if (b.disabled) return
  b.disabled = true
  b.classList.add('busy')
  try { await fn() } finally { b.disabled = false; b.classList.remove('busy') }
}

const rel = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' }), day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
/** "just now", "5 min. ago", "yesterday", and a plain date once that stops helping. */
export function ago(t: number) {
  const s = (Date.now() - t) / 1000
  if (s < 45) return 'just now'
  if (s < 3600) return rel.format(-Math.max(1, Math.round(s / 60)), 'minute')
  if (s < 86400) return rel.format(-Math.round(s / 3600), 'hour')
  if (s < 604800) return rel.format(-Math.round(s / 86400), 'day')
  return day.format(t)
}
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

export function download(b: Blob, name: string) {
  const a = h('a', { href: URL.createObjectURL(b), download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}

export async function copy(text: string) {
  try { await navigator.clipboard.writeText(text) } catch {
    // Clipboard access needs a secure page. On plain http, fall back to the old way.
    const t = document.body.appendChild(h('textarea', { style: 'position:fixed;opacity:0' }))
    t.value = text
    t.select()
    document.execCommand('copy')
    t.remove()
  }
}

export const store = {
  get(k: string) { try { return localStorage.getItem(`wp.${k}`) } catch { return null } },
  set(k: string, v: string) { try { localStorage.setItem(`wp.${k}`, v) } catch { /* private mode */ } },
}

export async function inflate(b: Uint8Array): Promise<Uint8Array> {
  const s = new Blob([b as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(s).arrayBuffer())
}
