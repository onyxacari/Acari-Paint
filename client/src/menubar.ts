import { say, scheme } from './manner.ts'
import { openToy } from './toys.ts'
import { h, toast } from './dom.ts'
import { relearn } from './hints.ts'
import { customSize, newAnimation } from './art/gallery.ts'
import { drawings, recents } from './local.ts'
import { type Command, aboutBox, joinRoom, keyName, offered, openMenu, report, search } from './menu.ts'
import { apps } from './apps.ts'
import { roomName } from './cabinet.ts'
import { front, windowMenu } from './desk.ts'
import { notepad, player } from './minis.ts'
import { gameItems } from './games.ts'
import { ideas, timer } from './muse.ts'
import { pet } from './pet.ts'
import { openDisplay } from './display.ts'
import { serverCommand } from './link.ts'
import { FILE, go, here } from './router.ts'
import { isDark, openPicker, setDark } from './theme.ts'

/** One line of a menu. `null` draws a rule between groups. */
export type Item = { name: string; run?: () => void; keys?: string; on?: boolean; off?: boolean; /** What a double-click would do. */ bold?: boolean; sub?: Item[] } | null

let open: { from: HTMLElement | null; box: HTMLElement; close: (focus?: boolean) => void } | null = null
/** Opens a menu under a button, or above it when there's no room below. Give it a point instead for a right-click menu. */
export function dropMenu(at: HTMLElement | { x: number; y: number }, items: Item[], banner = '') {
  const from = at instanceof HTMLElement ? at : null, was = document.activeElement as HTMLElement | null
  const same = from && open?.from === from
  open?.close()
  if (same) return
  let sub: { box: HTMLElement; row: HTMLElement } | null = null, wait = 0
  const build = (items: Item[], name: string, deep: boolean): HTMLElement => h('ul', { role: 'menu', 'aria-label': name }, items.map(i => i
    ? h('li', { role: 'none' }, h('button', { type: 'button', role: i.on === undefined ? 'menuitem' : 'menuitemcheckbox', 'aria-checked': i.on === undefined ? undefined : String(i.on), 'aria-disabled': i.off ? 'true' : undefined, tabindex: '-1', 'aria-haspopup': i.sub ? 'menu' : undefined, class: i.bold ? 'bold' : undefined,
      onpointerenter: (e: PointerEvent) => { if (deep || e.pointerType !== 'mouse') return; const b = e.currentTarget as HTMLElement; clearTimeout(wait); wait = window.setTimeout(() => { if (i.sub) unfold(b, i.sub, false); else if (sub?.row !== b) fold() }, 180) },
      onclick: (e: Event) => { if (i.off) return; if (i.sub) return unfold(e.currentTarget as HTMLElement, i.sub, true); close(); i.run?.() } }, h('span', null, i.name), i.keys && h('span', { class: 'keys' }, keyName(i.keys)), i.sub && h('i', { class: 'more', 'aria-hidden': 'true' })))
    : h('li', { role: 'separator' })))
  function fold(focus = false) { if (!sub) return; sub.box.remove(); sub.row.setAttribute('aria-expanded', 'false'); if (focus) sub.row.focus(); sub = null }
  function unfold(row: HTMLElement, items: Item[], focus: boolean) {
    if (sub?.row !== row) {
      fold()
      sub = { row, box: document.body.appendChild(h('div', { class: 'drop' }, build(items, row.textContent ?? '', true))) }
      const a = row.getBoundingClientRect(), b = sub.box.getBoundingClientRect(), right = a.right - 3 + b.width < innerWidth
      sub.box.style.maxHeight = `${innerHeight - 4}px`
      sub.box.style.left = `${Math.max(2, right ? a.right - 3 : a.left + 3 - b.width)}px`
      sub.box.style.top = `${Math.max(2, Math.min(a.top - 3, innerHeight - b.height - 2))}px`
      row.setAttribute('aria-expanded', 'true')
    }
    if (focus) sub.box.querySelector('button')?.focus()
  }
  const list = build(items, from?.textContent ?? 'Menu', false)
  const box = document.body.appendChild(h('div', { class: 'drop' }, banner && h('b', { class: 'side', 'aria-hidden': 'true' }, banner), list))
  const a = from ? from.getBoundingClientRect() : new DOMRect((at as { x: number }).x, (at as { y: number }).y, 0, 0), b = box.getBoundingClientRect()
  box.style.left = `${Math.max(2, Math.min(a.x, innerWidth - b.width - 2))}px`
  if (a.bottom + b.height > innerHeight && a.y > innerHeight / 2) { box.style.bottom = `${innerHeight - a.y}px`; box.style.maxHeight = `${a.y - 4}px` }
  else { box.style.top = `${a.bottom}px`; box.style.maxHeight = `${innerHeight - a.bottom - 4}px` }
  // A long menu scrolls, and its scroll bar needs room of its own.
  if (box.scrollHeight > box.clientHeight + 1) box.style.width = `${b.width + box.offsetWidth - box.clientWidth}px`
  from?.setAttribute('aria-expanded', 'true')
  const outside = (e: Event) => { if (!box.contains(e.target as Node) && !from?.contains(e.target as Node) && !sub?.box.contains(e.target as Node)) close() }
  const keys = (e: KeyboardEvent) => {
    const inSub = !!sub?.box.contains(document.activeElement), rows = [...(inSub ? sub!.box : list).querySelectorAll('button')], at = rows.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') rows[(at + (e.key === 'ArrowDown' ? 1 : at < 0 ? 0 : -1) + rows.length) % rows.length].focus()
    else if (inSub && (e.key === 'ArrowLeft' || e.key === 'Escape')) fold(true)
    else if (e.key === 'ArrowRight' && !inSub && rows[at]?.matches('[aria-haspopup]')) rows[at].click()
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && from) {
      const all = [...from.parentElement!.querySelectorAll<HTMLElement>('[aria-haspopup]')], next = all[(all.indexOf(from) + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length]
      if (next !== from) { next.focus(); next.click() }
    } else if (e.key === 'Escape') close(true)
    else if (e.key === 'Tab') { close(); return }
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  function close(focus = false) {
    clearTimeout(wait)
    fold()
    box.remove()
    from?.setAttribute('aria-expanded', 'false')
    removeEventListener('pointerdown', outside, true)
    removeEventListener('keydown', keys, true)
    removeEventListener('resize', shut)
    open = null
    if (focus) (from ?? was)?.focus()
  }
  const shut = () => close()
  addEventListener('pointerdown', outside, true)
  addEventListener('keydown', keys, true)
  addEventListener('resize', shut)
  open = { from, box, close }
  if (!from) list.querySelector('button')?.focus()
}

/** Brings one of the desktop's own windows to the front, going back to the desktop if need be. */
export function openHome(path: string) {
  const w = document.querySelector<HTMLElement>(`.win[data-app="${path}"]`)
  if (w) return front(w)
  apps.want(path)
  go('/')
}
/** Closes whatever fills the screen and goes back to the desktop. */
export function leave() { const w = document.querySelector<HTMLElement>('.win[data-app]'); if (w && here() !== '/') apps.drop(w.dataset.app!); go('/') }
const line = (c: Command): Item => ({ name: c.name, run: c.run, keys: c.keys, on: c.on?.(), off: c.when && !c.when() })
/** What this screen adds to a menu, with a rule after it. */
const extra = (menu: string) => { const l = offered().filter(c => (c.menu ?? 'File') === menu).map(line); return l.length ? [...l, null] : [] }

type Name = 'File' | 'Edit' | 'View' | 'Image' | 'Layer' | 'Select' | 'Filter' | 'Colors' | 'Help'
const MENUS: Record<Name, () => Item[]> = {
  File: () => [...extra('File'), ...(here() === '/' ? [] : [{ name: 'New Canvas...', run: customSize }]), { name: 'New Room', run: () => go('/new') }, { name: 'Join Room...', run: joinRoom }, { name: 'The Plaza', run: () => go('/plaza'), off: here() === '/plaza' }, { name: 'Daily Prompt', run: () => go('/daily'), off: here() === '/daily' }, ...serverCommand.map(line), null, { name: 'Exit', run: leave, off: here() === '/' }],
  Edit: () => extra('Edit').slice(0, -1),
  View: () => [...extra('View'), { name: 'Search...', keys: 'Ctrl+K', run: search }],
  Image: () => extra('Image').slice(0, -1),
  Layer: () => extra('Layer').slice(0, -1),
  Select: () => extra('Select').slice(0, -1),
  Filter: () => extra('Filter').slice(0, -1),
  Colors: () => [...extra('Colors'), { name: 'Dark Windows', on: isDark(), run: () => setDark(!isDark()) }, { name: 'Color Scheme...', run: openPicker }],
  Help: () => [{ name: 'Help Topics', run: () => go('/about') }, { name: 'Show Hints Again', run: () => { relearn(); toast(say('hints')) } }, { name: 'Report a Problem...', run: report }, null, { name: 'About Acari Paint', run: aboutBox }],
}
export const startMenu = (): Item[] => [
  { name: 'Paint', run: () => openHome('/#paint') }, { name: 'New Canvas...', run: customSize }, { name: 'New Animation', run: () => void newAnimation() }, { name: 'New Room', run: () => go('/new') }, { name: 'Join Room...', run: joinRoom }, { name: 'The Plaza', run: () => go('/plaza') }, { name: 'Daily Prompt', run: () => go('/daily') }, null,
  ...(FILE ? drawings.all().slice(0, 4).map(r => ({ name: `Drawing ${roomName(r.code, true)}`, run: () => go(`/d/${r.code}`) })) : []),
  ...recents.all().slice(0, 4).map(r => ({ name: `Room ${roomName(r.code)}`, run: () => go(`/r/${r.code}`) })), ...(recents.all().length || (FILE && drawings.all().length) ? [null] : []),
  { name: scheme().toy.name, run: openToy }, { name: 'Programs', sub: [{ name: 'Idea Machine', run: ideas }, { name: 'Sketch Timer', run: timer }, null, ...gameItems(), null, { name: 'Drip Amp', run: player }, { name: 'Notepad', run: () => notepad() }, null, { name: 'Desktop Pet', on: pet.on, run: () => { pet.on = !pet.on } }] }, { name: 'Windows', sub: windowMenu() }, { name: 'Color Scheme...', run: openPicker }, { name: 'Display...', run: openDisplay }, { name: 'Settings...', run: openMenu }, { name: 'Find...', keys: 'Ctrl+K', run: search }, { name: 'Help', run: () => go('/about') },
]

/** A window's own menu bar. Alt and the underlined letter opens a menu. */
export function menubar(...names: Name[]) {
  const all = names.map((name, i) => {
    const b: HTMLButtonElement = h('button', { type: 'button', role: 'menuitem', 'aria-label': name, 'aria-haspopup': 'menu', 'aria-expanded': 'false', tabindex: i ? '-1' : '0', onclick: () => dropMenu(b, MENUS[name]()) }, h('u', null, name[0]), name.slice(1))
    // Once one menu is open, sliding along the bar opens the others.
    b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse' && open?.from && open.from !== b && b.parentElement!.contains(open.from)) dropMenu(b, MENUS[name]()) })
    return b
  })
  const el = h('nav', { class: 'menubar', role: 'menubar', 'aria-label': 'Menu' }, all)
  const alt = (e: KeyboardEvent) => {
    if (!el.isConnected) { if (shown) removeEventListener('keydown', alt); return }
    shown = true
    const b = e.altKey && !e.ctrlKey && all.find(x => x.textContent![0].toLowerCase() === e.key.toLowerCase())
    if (b && !document.querySelector('dialog[open]')) { e.preventDefault(); b.focus(); b.click() }
  }
  let shown = false
  addEventListener('keydown', alt)
  el.addEventListener('keydown', e => {
    if (open) return
    const at = all.indexOf(document.activeElement as HTMLButtonElement), step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (at < 0 || (!step && e.key !== 'ArrowDown')) return
    e.preventDefault()
    e.stopPropagation()
    if (step) all[(at + step + all.length) % all.length].focus()
    else all[at].click()
  })
  return el
}
