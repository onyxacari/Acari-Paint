import { customSize, gallery, importArt } from './art/gallery.ts'
import { apps } from './apps.ts'
import { say, trouble } from './manner.ts'
import { said } from './said.ts'
import { away, desktop, front, square, win } from './desk.ts'
import { h, toast, working } from './dom.ts'
import { api, linked, server, serverBox, serverName, unreachable } from './link.ts'
import { type Command, joinForm } from './menu.ts'
import { FILE, type View, go } from './router.ts'
import { room, u } from './unit.ts'

/** The desktop starts out empty each time the page loads. After that, windows stay the way they were left. */
let fresh = true
/** The window that was in front when the desktop was last left. */
let used = ''
export function home(): View {
  const start: HTMLButtonElement = h('button', { type: 'button', class: 'btn main', onclick: () => void working(start, async () => {
    const res = await api('/api/rooms', { method: 'POST' }).catch(() => null)
    if (res?.ok) return go(`/r/${(await res.json() as { code: string }).code}`)
    toast(res?.status === 429 ? trouble('many') : FILE ? unreachable() : navigator.onLine ? trouble('broke') : trouble('offline'))
  }) }, h('span', { class: 'even' }, 'Open a Room'))

  const works = gallery()
  const link = h('span', { class: 'say' })
  const saySo = () => { link.textContent = !server() ? 'Needs a server' : linked === null ? `Looking for ${serverName()}...` : linked ? `Connected to ${serverName()}` : `No answer from ${serverName()}` }
  saySo()
  const rooms = win({ title: 'Private Rooms', cls: 'rooms', pic: 'phones', app: '/#rooms', status: FILE ? h('div', { class: 'statusbar' }, link, h('button', { type: 'button', class: 'btn', onclick: serverBox }, 'Server...')) : undefined },
    h('div', { class: 'pitch' }, said('h2', () => say('roomsHead')), said('p', () => say('rooms'))),
    h('div', { class: 'enter' }, start, h('p', null, 'Got a code?'), joinForm()),
    !FILE && h('fieldset', { class: 'facts' }, h('legend', null, 'Details'), h('ul', { class: 'plain' }, ['Everyone in the room can draw', 'Drawings are saved automatically', 'Works offline, and syncs later', 'Every room records a time-lapse'].map(f => h('li', null, f)))))
  // Who's there is asked for, never made up.
  let people = -1
  const crowdline = said('p', () => people < 0 ? '' : people ? `${people} painting now` : say('nobody')), count = async () => { const n = await api('/api/plaza/here').then(async r => r.ok ? (await r.json() as { here: number }).here : -1, () => -1); people = n; crowdline.textContent = n < 0 ? '' : n ? `${n} painting now` : say('nobody') }
  void count()
  const recount = setInterval(() => { if (!document.hidden) void count() }, 20000)
  const plaza = win({ title: 'The Plaza', cls: 'world', pic: 'globe', app: '/#plaza' }, square(),
    h('div', null, said('p', () => say('plaza1')), said('p', () => say('plaza2')), crowdline, h('div', { class: 'row wrap' }, h('button', { type: 'button', class: 'btn', onclick: () => go('/plaza') }, FILE ? 'Go' : 'Go to the Wall'), FILE && h('button', { type: 'button', class: 'btn', title: 'A Plaza of your own, kept on this computer', onclick: () => go('/plaza/mine') }, 'My own'))))
  if (fresh) for (const a of apps.all()) if (a.path.startsWith('/#')) apps.drop(a.path)
  fresh = false
  const desk = desktop('home')
  // Windows stay the way they were left. The Plaza's invitation isn't needed once the Plaza itself is open.
  const want = apps.wanted(), all = [works.el, rooms, plaza]
  for (const w of all) {
    const was = apps.get(w.dataset.app!)
    if (w.dataset.app !== want) w.classList.toggle(was ? 'min' : 'gone', !was || !!was.min)
    if (w === plaza && apps.get('/plaza')) w.classList.add('gone')
    const keep = () => { if (w.classList.contains('gone')) apps.drop(w.dataset.app!); else apps.open({ path: w.dataset.app!, title: w.getAttribute('aria-label')!, pic: w.dataset.art!, min: w.classList.contains('min') }) }
    keep()
    w.addEventListener('window', keep)
  }
  desk.show(...all)
  // The small windows lie on top of the big one, and whichever was used last is on top of those.
  if (room() === 'wide') for (const w of [works.el, plaza, rooms, ...all.filter(w => w.dataset.app === used)]) if (!w.matches('.min, .gone')) front(w)
  for (const w of all) w.addEventListener('window', () => { if (w.classList.contains('active')) used = w.dataset.app! })
  const wish = all.find(w => w.dataset.app === want)
  if (wish) front(wish)
  desk.el.prepend(h('h1', { class: 'sr' }, 'Acari Paint'))
  /** On a narrow screen the gallery takes whatever height the rooms window leaves. */
  const free = (w: HTMLElement) => !w.matches('.min, .gone, .big, [data-pinned]'), high = (w: HTMLElement) => free(w) ? w.offsetHeight : 0
  let settled = false
  function tile() {
    const g = desk.ground, wide = room() === 'wide', list = works.el.querySelector<HTMLElement>('.works')!, need = list.offsetHeight ? works.el.offsetHeight - list.offsetHeight + 204 * u : 290 * u, size = (r: number, p: number) => { rooms.dataset.fit = String(r); plaza.dataset.fit = String(p) }
    // Side by side along the bottom when half a screen is all there is, or one on the other on a phone.
    g.style.removeProperty('--under')
    g.toggleAttribute('data-both', free(rooms) && free(plaza))
    // Shorter windows drop what matters least first, so the buttons and the room code are always in view.
    for (const [r, p] of [[0, 0], [1, 0], [1, 1], [2, 1]]) { size(r, p); if (room() === 'mid' || high(rooms) + high(plaza) <= g.clientHeight - (wide ? 76 * u : need)) break }
    // A phone too short for all three keeps the gallery whole and puts the window that was used longest ago on the taskbar.
    const tight = () => g.clientHeight > 0 && free(works.el) && (room() === 'mid' ? Math.max(high(rooms), high(plaza)) : high(rooms) + high(plaza)) > g.clientHeight - need
    if (room() === 'slim' && free(rooms) && free(plaza) && tight()) return away(rooms.classList.contains('active') ? plaza : rooms, 'min', true)
    // Opening one by hand is always allowed, so a single window is only put away as the page opens.
    if (!settled && !wide && free(rooms) && tight() && !want) return away(rooms, 'min', true)
    g.style.setProperty('--need', `${need}px`)
    for (const w of [rooms, plaza]) if (w.dataset.pinned && !w.matches('.min, .gone')) for (let i = 0; i < 3; i++) { w.dataset.fit = String(i); const b = w.querySelector<HTMLElement>(':scope > .in')!; if (b.scrollHeight <= b.clientHeight + 1) break }
    g.style.setProperty('--roof', `${high(rooms)}px`)
    g.style.setProperty('--under', `${wide ? 0 : room() === 'mid' ? Math.max(high(rooms), high(plaza)) : high(rooms) + high(plaza)}px`)
  }
  const watch = new ResizeObserver(tile)
  for (const w of [rooms, plaza, desk.ground, works.el.querySelector<HTMLElement>('.today')!]) watch.observe(w, { box: 'border-box' })
  void document.fonts.ready.then(() => { tile(); settled = true })
  for (const w of [rooms, plaza]) w.addEventListener('window', tile)
  addEventListener('wp-link', saySo)
  const commands = (): Command[] => [{ name: 'New Canvas...', run: customSize }, { name: 'Open a Photo...', run: importArt }]
  return { el: desk.el, title: 'Acari Paint', commands, destroy() { clearInterval(recount); removeEventListener('wp-link', saySo); works.destroy(); watch.disconnect() } }
}
