import { MAX_NAME } from '../../shared/constants.ts'
import { DAILY_BYTES, DAILY_SIDE, DAY, type Entry, type Wall } from '../../shared/daily.ts'
import { Doc } from '../../shared/art/doc.ts'
import { freshArt, shelf } from './art/shelf.ts'
import { ago, count, fill, h, modal, store, toast, working } from './dom.ts'
import { desktop, win } from './desk.ts'
import { drip } from './drip.ts'
import { cue } from './feel.ts'
import { api, server, unreachable } from './link.ts'
import { menubar } from './menubar.ts'
import { FILE, type View, go } from './router.ts'

const date = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }), short = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })
/** One picture. A hidden one is only for its maker, and the single-file copy has to say who's asking. */
function image(day: number, e: Entry, alt: string, lazy = false) {
  const path = `/api/daily/${day}/${e.id}.jpg`, asks = FILE && e.held, img = h('img', { src: asks ? undefined : `${FILE ? server() : ''}${path}`, alt, loading: lazy ? 'lazy' : undefined, draggable: 'false' })
  // The copy the browser kept was fetched without saying who, so it can't be used here.
  if (asks) void api(path, { cache: 'no-store' }).then(r => r.blob()).then(b => { img.onload = () => URL.revokeObjectURL(img.src); img.src = URL.createObjectURL(b) }, () => {})
  return img
}
async function fetchWall(day?: number): Promise<Wall | null> {
  const r = await api(day === undefined ? '/api/daily' : `/api/daily/${day}`)
  if (r.status === 404) return null
  if (!r.ok) throw new Error(String(r.status))
  return await r.json() as Wall
}
/** Asks for a change. Says why if it can't be done. */
async function act(b: object): Promise<string> {
  try {
    const r = await api('/api/daily', { method: 'POST', body: JSON.stringify(b) })
    return r.ok ? '' : (await r.json() as { why?: string }).why ?? 'That didn’t work. Try again in a moment.'
  } catch { return FILE ? unreachable() : 'The server can’t be reached right now. Your picture is safe in your gallery.' }
}

// ---- Drawing for it
interface Task { id: string; day: number; prompt: string; rule: string }
const task = (): Task | null => { try { const t = JSON.parse(store.get('daily-art') ?? 'null') as Task | null; return t && typeof t.id === 'string' ? t : null } catch { return null } }
/** Opens today's canvas, or makes it. */
async function drawIt(w: Wall) {
  const t = task()
  if (t?.day === w.day && (await shelf.all().catch(() => [])).some(a => a.id === t.id)) return go(`/art/${t.id}`)
  const art = freshArt(1200, 1200, w.prompt)
  try { await shelf.save(art, new Doc(art.w, art.h)) } catch { return void toast('This browser won’t store pictures here. Private windows sometimes block it.') }
  store.set('daily-art', JSON.stringify({ id: art.id, day: w.day, prompt: w.prompt, rule: w.rule } satisfies Task))
  go(`/art/${art.id}`)
}
const drawButton = (w: Wall, cls = 'btn main') => { const b: HTMLButtonElement = h('button', { type: 'button', class: cls, onclick: () => void working(b, () => drawIt(w)) }, task()?.day === w.day ? 'Keep Drawing' : 'Draw It'); return b }

/** The line above a canvas that was started from the prompt. Null for every other picture. */
export function taskBar(id: string, picture: () => HTMLCanvasElement) {
  const t = task()
  return t?.id === id ? h('div', { class: 'taskline' }, h('span', null, h('b', null, t.prompt), ` ${t.rule}`), h('button', { type: 'button', class: 'btn', onclick: () => void handIn(t, picture()) }, 'Hand In...')) : null
}
/** The picture on white paper, small enough for the wall. Null if there's nothing on it. */
async function forWall(from: HTMLCanvasElement): Promise<string | null> {
  const k = Math.min(1, DAILY_SIDE / Math.max(from.width, from.height)), c = h('canvas', { width: Math.max(1, Math.round(from.width * k)), height: Math.max(1, Math.round(from.height * k)) }), x = c.getContext('2d', { willReadFrequently: true })!
  x.fillStyle = '#fff'
  x.fillRect(0, 0, c.width, c.height)
  x.imageSmoothingQuality = 'high'
  x.drawImage(from, 0, 0, c.width, c.height)
  const px = new Uint32Array(x.getImageData(0, 0, c.width, c.height).data.buffer)
  if (px.every(v => v === px[0])) return null
  for (const q of [0.92, 0.8, 0.6, 0.4]) { const url = c.toDataURL('image/jpeg', q); if (url.length * 0.75 < DAILY_BYTES) return url }
  return null
}
async function handIn(t: Task, from: HTMLCanvasElement) {
  const pic = await forWall(from)
  if (!pic) { cue('no'); return void toast('It’s still blank. Draw something first.') }
  const name = h('input', { type: 'text', value: store.get('name') ?? '', maxlength: String(MAX_NAME), placeholder: 'Someone', 'aria-label': 'Name on the wall', autocomplete: 'nickname' })
  const problem = h('p', { class: 'wrong', role: 'alert', hidden: true }), ok: HTMLButtonElement = h('button', { type: 'submit', class: 'btn main' }, 'Hand It In')
  const d = modal('Hand It In', 'small handin', h('form', { class: 'stack', onsubmit: (e: Event) => { e.preventDefault(); void working(ok, async () => {
    const why = await act({ do: 'add', day: t.day, pic, name: name.value })
    problem.hidden = !why
    problem.textContent = why
    if (why) return cue('no')
    if (name.value.trim()) store.set('name', name.value.trim())
    d.close()
    cue('win')
    toast('It’s on the wall.')
    go(`/daily/${t.day}`)
  }) } }, h('img', { src: pic, alt: 'Your picture' }), h('label', { class: 'stack' }, 'Sign it', name), h('p', { class: 'muted' }, 'Everyone can see the wall. You get one picture a day: handing in another swaps it, and you can take it down whenever you like.'), problem,
  h('div', { class: 'row ends' }, ok, h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel'))))
  name.focus()
}

// ---- The line in the gallery
/** Today's prompt, in one line. It stays out of sight until the server has answered. */
export function todayLine() {
  const el = h('div', { class: 'today', hidden: true })
  void fetchWall().then(w => {
    if (!w) return
    fill(el, h('span', null, h('b', null, 'Today: '), w.prompt), h('button', { type: 'button', class: 'btn', onclick: () => go('/daily') }, w.entries.length ? `See the Wall (${w.entries.length})` : 'Take a Look'))
    el.hidden = false
  }, () => {})
  return el
}

// ---- The wall
const until = (ms: number) => { const m = Math.max(1, Math.ceil(ms / 60000)); return m < 60 ? count(m, 'minute') : m < 600 ? `${Math.floor(m / 60)} h ${m % 60} min` : count(Math.round(m / 60), 'hour') }
export function daily(day?: number): View {
  const desk = desktop('dailies'), body = h('div', { class: 'daily' })
  let gone = false, wall: Wall | null = null, due = 0, turn = 0
  const left = h('small', { class: 'muted' })
  const clock = setInterval(() => { if (!wall || wall.day !== wall.today) return; if (Date.now() >= due) { due = Infinity; void load() } else left.textContent = `Next prompt in ${until(due - Date.now())}` }, 20000)
  async function load() {
    const mine = ++turn
    try { wall = await fetchWall(day) } catch { if (!gone && mine === turn) sorry(FILE ? unreachable() : 'The wall can’t be reached right now.'); return }
    if (gone || mine !== turn) return
    if (!wall) return sorry('Nobody knows that one yet. Come back when it’s time.')
    due = Date.now() + wall.left
    paint(wall)
  }
  const sorry = (text: string) => { fill(body, h('div', { class: 'empty' }, drip('lost', 110), h('p', null, text), h('div', { class: 'row wrap' }, h('button', { type: 'button', class: 'btn main', onclick: () => { if (day === undefined) void load(); else go('/daily') } }, day === undefined ? 'Try Again' : 'Today’s Prompt')))) }
  function paint(w: Wall) {
    const now = w.day === w.today, at = w.days.indexOf(w.day), mine = w.entries.find(e => e.mine)
    // Today has a place in the row even before anyone has drawn.
    const older = at < 0 ? w.days.find(d => d < w.day) : w.days[at + 1], newer = [...w.days].reverse().find(d => d > w.day) ?? (now ? undefined : w.today)
    left.textContent = now ? `Next prompt in ${until(w.left)}` : w.open ? 'Closing soon' : 'This one has closed'
    const step = (name: string, to: number | undefined) => h('button', { type: 'button', class: 'btn', disabled: to === undefined, title: to === undefined ? undefined : short.format(to * DAY), onclick: () => go(to === w.today ? '/daily' : `/daily/${to}`) }, name)
    fill(body, h('header', { class: 'prompt' }, h('div', { class: 'leaf', 'aria-hidden': 'true' }, h('span', null, short.format(w.day * DAY).replace(/[\d\s.,]+/g, '')), h('b', null, new Date(w.day * DAY).getUTCDate())),
        h('div', null, h('p', { class: 'muted' }, now ? 'Today’s prompt' : date.format(w.day * DAY)), h('h2', null, w.prompt), h('p', null, w.rule), left),
        h('div', { class: 'row wrap' }, w.open && drawButton(w), step('Older', older), step('Newer', newer))),
      mine?.held && h('p', { class: 'wrong', role: 'status' }, 'Some people reported your picture, so only you can see it until a moderator has looked.'),
      w.entries.length ? h('ul', { class: 'hung' }, w.entries.map(e => h('li', { class: e.mine ? 'mine' : undefined }, h('button', { type: 'button', onclick: () => look(w, e) }, image(w.day, e, `${w.prompt}, by ${e.name}`, true), h('span', null, e.mine ? `${e.name} (you)` : e.name)))))
        : h('div', { class: 'empty' }, drip(now ? 'waiting' : 'asleep', 110), h('p', null, now ? 'Bare wall. Somebody has to go first.' : 'Nobody drew this one.')))
    said.textContent = count(w.entries.length, 'picture')
  }
  function look(w: Wall, e: Entry) {
    const problem = h('p', { class: 'wrong', role: 'alert', hidden: true })
    const ask = (b: object, done: string) => async () => { const why = await act({ ...b, day: w.day, id: e.id }); problem.hidden = !why; problem.textContent = why; if (why) return; d.close(); toast(done); void load() }
    const down: HTMLButtonElement = h('button', { type: 'button', class: 'btn', onclick: () => {
      // The first press asks, the second does it.
      if (!down.dataset.sure) { down.dataset.sure = 'yes'; down.textContent = e.mine ? 'Take It Down for Good?' : 'Report It to a Moderator?'; return }
      void working(down, e.mine ? ask({ do: 'remove' }, 'It’s down, and erased from the server.') : ask({ do: 'report' }, 'Thanks. A moderator will look at it.'))
    } }, e.mine ? 'Take Down' : 'Report')
    const d = modal(`${e.name} - ${w.prompt}`, 'framed', image(w.day, e, `${w.prompt}, by ${e.name}`), problem, h('div', { class: 'row' }, h('span', { class: 'grow' }, `By ${e.name}, ${ago(e.ts)}`), down, h('button', { type: 'button', class: 'btn main', onclick: () => d.close() }, 'Close')))
  }
  const said = h('span', { class: 'say' })
  fill(body, h('p', { class: 'note', role: 'status' }, 'Fetching the wall...'))
  desk.show(win({ title: 'Daily Prompt', cls: 'wallwin', pic: 'daily', app: '/daily', menu: menubar('File', 'View', 'Colors', 'Help'), status: h('div', { class: 'statusbar' }, said), close: () => go('/') }, body))
  void load()
  return { el: desk.el, title: 'Daily Prompt · Acari Paint', commands: () => [{ name: 'Refresh the Wall', menu: 'View', run: () => void load() }], destroy() { gone = true; clearInterval(clock) } }
}
