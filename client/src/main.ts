import './unit.ts'
import './style.css'
import { normaliseCode } from '../../shared/constants.ts'
import { FILE, type View, go, here } from './router.ts'
import { applyTheme, onTheme, paper } from './theme.ts'
import { h, toast } from './dom.ts'
import { api, server, unreachable } from './link.ts'
import { desktop, win } from './desk.ts'
import { tips } from './tip.ts'
import { clicks } from './feel.ts'
import { pressAndHold } from './press.ts'
import { boot, booting } from './boot.ts'
import { dress, follow } from './layer.ts'
import { scheme, trouble, wearing } from './manner.ts'
import { resay } from './said.ts'
import { closeToy, visits } from './toys.ts'
import { about, empty, screen, start, wait } from './menu.ts'
import { studio } from './art/studio.ts'
import './art/art.css'
import { home } from './home.ts'
import { wake as wakePet } from './pet.ts'
import { minding } from './groups.ts'
import { moderate } from './moderate.ts'
import { plaza } from './plaza.ts'
import { daily } from './daily.ts'
import { room } from './room.ts'
import { plazaReplay, roomReplay } from './replay.ts'

const app = document.getElementById('app')!
let view: View | null = null

function lost(): View {
  const desk = desktop('plain')
  desk.show(win({ title: 'Page not found', cls: 'dialog', pic: 'folder', fixed: true, close: () => go('/') }, empty('lost', 'Page not found', 'Check the address, or go back to the desktop.',
    h('button', { type: 'button', class: 'btn main', onclick: () => go('/') }, 'Back to desktop'), h('button', { type: 'button', class: 'btn', onclick: () => go('/plaza') }, 'Open the Plaza'))))
  return { el: desk.el, title: 'Page not found · Acari Paint', destroy() {} }
}
/** /new, from an app shortcut: opens a fresh room and steps out of the way. */
function fresh(solo = false): View {
  let gone = false
  void api('/api/rooms', { method: 'POST' }, solo).then(r => r.ok ? r.json() as Promise<{ code: string }> : Promise.reject(new Error())).then(r => { if (!gone) go(`/${solo ? 'd' : 'r'}/${r.code}`, true) }, () => { if (!gone) { toast(FILE ? unreachable() : 'Couldn’t open a room just now. Try again in a moment.'); go('/', true) } })
  const desk = desktop('plain')
  desk.show(wait(solo ? 'Opening a new drawing...' : 'Opening a new room...'))
  return { el: desk.el, title: `New ${solo ? 'drawing' : 'room'} · Acari Paint`, destroy() { gone = true } }
}
/** /join, where the share sheet and web+wetpaint: links arrive with a link or code somewhere in the text. */
function arrive(): View {
  const text = [...new URLSearchParams(location.search).values()].join(' ')
  const code = text.split(/[\s/?#:]+/).map(normaliseCode).find(Boolean)
  queueMicrotask(() => { if (!code) toast(trouble('nocode')); go(code ? `/r/${code}` : '/', true) })
  return { el: h('main'), title: 'Acari Paint', destroy() {} }
}
function route(): View {
  const [a, b, c] = here().split('/').filter(Boolean)
  if (!a) return home()
  if (a === 'art' && b) return studio(b)
  if (a === 'about') return { el: about(), title: 'About · Acari Paint', destroy() {} }
  if (a === 'new') return fresh(FILE && b === 'drawing')
  if (a === 'join') return arrive()
  if (a === 'daily' && (!b || /^\d{1,6}$/.test(b))) return daily(b ? Number(b) : undefined)
  if (a === 'plaza' && !b) return plaza()
  if (a === 'plaza' && b === 'replay') return plazaReplay()
  if (FILE && a === 'plaza' && b === 'mine') return c === 'replay' ? plazaReplay(true) : plaza(true)
  if (a === 'plaza' && b === 'moderate') return moderate()
  const solo = FILE && a === 'd', code = (a === 'r' || solo) && b ? normaliseCode(b) : null
  if (code) return c === 'replay' ? roomReplay(code, solo) : room(code, solo)
  return lost()
}
let at = ''
function show() {
  // With no server there's no shared Plaza, so open the one that's always here.
  if (here() === '/plaza' && !server()) { history.replaceState(null, '', '#/plaza/mine'); toast('This Plaza is just yours. The shared one needs a server.') }
  if (at === here()) return
  at = here()
  document.querySelectorAll('dialog').forEach(d => d.close())
  view?.destroy()
  view = route()
  document.title = view.title
  app.replaceChildren(view.el)
  screen(() => view?.commands?.() ?? [], () => view?.picture?.() ?? null)
}
addEventListener('popstate', show)
applyTheme()
dress()
follow()
let worn = wearing()
onTheme(() => {
  resay()
  if (worn === wearing()) return
  worn = wearing()
  closeToy()
  document.querySelectorAll('.toast').forEach(t => t.remove())
  dress()
  dispatchEvent(new Event('wp-desk'))
})
void paper.load()
wakePet()
minding()
clicks()
pressAndHold()
tips()
start()
if (here() === '/') { visits.add(); const said = booting.on; void boot().then(() => { if (said) toast(scheme().hello) }) }
show()
/** A tab left open for days would go on showing an old version. Coming back to it looks for a newer one. */
async function renew() {
  if (document.hidden) return
  const page = await fetch('/', { cache: 'no-cache' }).then(r => r.ok ? r.text() : '', () => ''), now = /\/assets\/index-[\w-]+\.js/.exec(page)?.[0]
  if (!now || [...document.scripts].some(s => s.src.endsWith(now))) return
  if (here() === '/' && !document.querySelector('dialog')) return location.reload()
  toast('There’s a newer Acari Paint.', ['Reload', () => location.reload()])
}
if (import.meta.env.PROD && !FILE) document.addEventListener('visibilitychange', () => void renew())
// The app itself is kept on the device, so it opens with no signal.
if (import.meta.env.PROD && !FILE) void navigator.serviceWorker?.register('/sw.js').catch(() => {})
