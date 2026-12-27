import { PLAZA_SIZE, SEGMENT, prettyCode } from '../../shared/constants.ts'
import { DrawingReplay, PixelReplay } from '../../shared/replay.ts'
import { Board, picture } from './board.ts'
import { type Reel, filmBox } from './film.ts'
import { ago, count, h, icon, toast, iconButton, inflate, store } from './dom.ts'
import { desktop, win } from './desk.ts'
import { calm as still, keepAwake } from './feel.ts'
import { empty } from './menu.ts'
import { api, unreachable } from './link.ts'
import { menubar } from './menubar.ts'
import { FILE, type View, go } from './router.ts'
import { tray } from './tray.ts'

/** Play button, scrubber and speed. `onseek` gets a position from 0 to `max`. */
function transport(max: number, rate: number, onseek: (v: number) => void, label: (v: number) => string) {
  let at = 0, playing = false, last = 0, raf = 0, speed = 1
  const time = h('output', { class: 'mono' })
  const bar = h('input', { type: 'range', min: '0', max: String(max), step: 'any', 'aria-label': 'Position in the replay' })
  const play = iconButton('play', 'Play', () => run(!playing), 'solid')
  const fast = h('button', { type: 'button', class: 'btn', title: 'Speed', onclick: () => { speed = speed === 4 ? 0.5 : speed * 2; fast.textContent = `${speed}×` } }, '1×')
  const seek = (v: number) => {
    at = Math.max(0, Math.min(max, v))
    bar.value = String(at)
    bar.style.setProperty('--p', `${max ? (at / max) * 100 : 0}%`)
    time.textContent = label(at)
    onseek(at)
  }
  const tick = (now: number) => {
    seek(at + ((now - last) / 1000) * rate * speed)
    last = now
    if (at >= max) run(false)
    else raf = requestAnimationFrame(tick)
  }
  function run(on: boolean) {
    cancelAnimationFrame(raf)
    playing = on
    keepAwake(on)
    play.replaceChildren(icon(on ? 'pause' : 'play'))
    play.setAttribute('aria-label', on ? 'Pause' : 'Play')
    if (!on) return
    if (at >= max) at = 0
    last = performance.now()
    raf = requestAnimationFrame(tick)
  }
  bar.addEventListener('input', () => { run(false); seek(+bar.value) })
  return { el: h('div', { class: 'transport' }, play, bar, time, fast), seek, run, stop: () => { cancelAnimationFrame(raf); keepAwake(false) }, get at() { return at } }
}

const get = async (url: string, solo = false) => {
  const r = await api(url, {}, solo)
  if (!r.ok) throw new Error(String(r.status))
  return new Uint8Array(await r.arrayBuffer())
}

/** What each replay was read from, so it can be filmed from the start while it's being watched. */
const sources = new WeakMap<DrawingReplay, Uint8Array>()
export async function loadDrawing(url: string, solo = false) {
  const b = await get(url, solo), r = await DrawingReplay.parse(b, inflate)
  sources.set(r, b)
  return r
}
async function filmed(rep: DrawingReplay, name: string): Promise<Reel> {
  const r = await DrawingReplay.parse(sources.get(rep)!, inflate), { view } = r
  return { name, w: view.w, h: view.h, at(t) { r.seek(t * r.duration); return picture(view.data, view.w, view.h) } }
}

/** A drawing playing back, with controls. Used for rooms and finished party rounds. */
export function drawingPlayer(rep: DrawingReplay, name = 'time-lapse') {
  const board = new Board(rep.view.data, rep.view.w, rep.view.h, {}, { page: { w: rep.view.w, h: rep.view.h, sizable: false } })
  rep.dirty = board.touch
  const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`
  const t = transport(rep.duration, 1000, v => rep.seek(v), v => `${clock(v)} / ${clock(rep.duration)}`)
  if (still()) t.seek(rep.duration)
  else { t.seek(0); t.run(true) }
  t.el.append(saveButton(() => { t.run(false); filmBox(() => filmed(rep, name), name) }))
  return { board, bar: t.el, destroy() { t.stop(); board.destroy() } }
}

const saveButton = (f: () => void) => h('button', { type: 'button', class: 'btn', title: 'Save this as a video or GIF', onclick: f }, 'Save...')

function page(heading: string, back: string, title: string, start: (stage: HTMLElement, foot: HTMLElement) => Promise<() => void>, none: string): View {
  let stop: (() => void) | null = null, gone = false
  const stage = h('div', { class: 'stagefill' }, h('p', { class: 'empty', role: 'status' }, 'Loading the time-lapse...'))
  const foot = h('div', { class: 'dock', hidden: true })
  start(stage, foot).then(s => { if (gone) s(); else stop = s }).catch(e => {
    const why = e instanceof Error ? e.message : ''
    stage.replaceChildren(why === '404' ? empty('asleep', 'Nothing to watch yet', none) : why === '403' ? empty('lost', 'This room is private', 'Only people in it can see its history.')
      : empty('lost', 'This time-lapse didn’t load', FILE ? unreachable() : navigator.onLine ? 'Go back and try again in a moment.' : 'You’re offline. Time-lapses need a connection.'))
  })
  const desk = desktop('plain'), el = desk.el
  desk.show(win({ title: heading, cls: 'full', pic: 'paint', big: true, menu: menubar('File', 'Colors', 'Help'), close: () => go(back) }, stage, foot))
  return { el, title, destroy() { gone = true; stop?.() } }
}

export const roomReplay = (code: string, solo = false) => page('Time-lapse', `/${solo ? 'd' : 'r'}/${prettyCode(code)}`, 'Time-lapse · Acari Paint', async (stage, foot) => {
  const p = drawingPlayer(await loadDrawing(`/api/replay/room/${code}`, solo), `${solo ? 'Drawing' : 'Room'} ${prettyCode(code)}`)
  stage.replaceWith(tray(p.board))
  foot.append(p.bar)
  foot.hidden = false
  return p.destroy
}, solo ? 'Draw something first, then come back to see it happen again.' : 'Draw something in the room, then come back to see it happen again.')

export const plazaReplay = (solo = false) => page('Plaza time-lapse', solo ? '/plaza/mine' : '/plaza', 'Plaza time-lapse · Acari Paint', async (stage, foot) => {
  const meta = await (await api('/api/replay/plaza', {}, solo)).json() as { total: number }
  if (!meta.total) throw new Error('404')
  const cache = new Map<number, Promise<PixelReplay>>()
  const segment = (i: number) => {
    let s = cache.get(i)
    if (!s) {
      s = get(`/api/replay/plaza/${i}`, solo).then(b => PixelReplay.parse(b, inflate))
      s.catch(() => cache.delete(i))
      cache.set(i, s)
      // Each holds a full 4 MB grid, so keep only a few.
      if (cache.size > 4) cache.delete([...cache.keys()].find(k => Math.abs(k - i) > 1) ?? -1)
    }
    return s
  }
  type Area = { x0: number; y0: number; x1: number; y1: number }
  let from: [number, number] | null = null, area: Area | null = null, picking = false
  const cell = (v: number) => Math.max(0, Math.min(PLAZA_SIZE - 1, Math.floor(v)))
  const reach = (x: number, y: number) => { const [a, b] = from!, X = cell(x), Y = cell(y); area = { x0: Math.min(a, X), y0: Math.min(b, Y), x1: Math.max(a, X) + 1, y1: Math.max(b, Y) + 1 } }
  const board = new Board(new Uint8Array(PLAZA_SIZE * PLAZA_SIZE), PLAZA_SIZE, PLAZA_SIZE, {
    start(x, y) { from = [cell(x), cell(y)]; reach(x, y); board.draw() },
    move(l) { if (from) { const q = l[l.length - 1]; reach(q[0], q[1]); board.draw() } },
    end() { from = null; const a = area; if (a && a.x1 - a.x0 > 3 && a.y1 - a.y0 > 3) film(a); else choose(false) },
    cancel() { from = area = null; board.draw() },
    overlay(ctx, b) {
      if (!area) return
      const [x, y] = b.toScreen(area.x0, area.y0), [r, t] = b.toScreen(area.x1, area.y1)
      for (const [w, c] of [[5, '#fff'], [2, '#000']] as const) { ctx.lineWidth = w; ctx.strokeStyle = c; ctx.strokeRect(x, y, r - x, t - y) }
    },
  })
  const pick = saveButton(() => choose(!picking)), whole = h('button', { type: 'button', class: 'btn', hidden: true, onclick: () => film(painted()) }, 'All of it')
  // Asked for from the Plaza's own menu.
  if (store.get('film-region') === 'yes') { store.set('film-region', 'no'); requestAnimationFrame(() => choose(true)) }
  /** Turns dragging from moving the view into choosing the part to film. */
  function choose(on: boolean) {
    picking = on
    if (!on) area = null
    board.tool = on ? 'draw' : 'pan'
    pick.textContent = on ? 'Cancel' : 'Save...'
    whole.hidden = !on
    board.draw()
    if (on) { t.run(false); toast('Drag a box over the part you want to save.') }
  }
  function film(a: Area) {
    choose(false)
    filmBox(() => footage(a), `Plaza ${a.x0}, ${a.y0}`)
  }
  /** Everything that ever happened inside a box, read segment by segment. */
  async function footage(a: Area): Promise<Reel> {
    const w = a.x1 - a.x0, H = a.y1 - a.y0, start = new Uint8Array(w * H), where: number[] = [], color: number[] = []
    for (let i = 0; i * SEGMENT < meta.total; i++) {
      const s = await PixelReplay.parse(await get(`/api/replay/plaza/${i}`, solo), inflate)
      if (!i) for (let y = 0; y < H; y++) start.set(s.grid.subarray((y + a.y0) * PLAZA_SIZE + a.x0, (y + a.y0) * PLAZA_SIZE + a.x1), y * w)
      for (let j = 0; j < s.length; j++) { const o = s.offsets[j], x = o % PLAZA_SIZE, y = Math.floor(o / PLAZA_SIZE); if (x >= a.x0 && x < a.x1 && y >= a.y0 && y < a.y1) { where.push((y - a.y0) * w + x - a.x0); color.push(s.colors[j]) } }
    }
    if (!where.length) throw new Error('empty')
    let now = start.slice(), at = 0
    return { name: 'Plaza', w, h: H, crisp: true, at(t) {
      const to = Math.round(t * where.length)
      if (to < at) { now = start.slice(); at = 0 }
      while (at < to) { now[where[at]] = color[at]; at++ }
      return picture(now, w, H)
    } }
  }
  let shown: PixelReplay | null = null, shownIndex = -1, want = 0, busy = false
  const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  const stamp = h('strong')

  async function catchUp() {
    if (busy) return
    busy = true
    try {
      for (;;) {
        const target = want, i = Math.min(Math.floor(target / SEGMENT), Math.floor((meta.total - 1) / SEGMENT))
        if (i !== shownIndex) {
          const s = await segment(i)
          if (want !== target && Math.floor(want / SEGMENT) !== i) continue
          shown = s
          shownIndex = i
          s.dirty = () => {}
          s.seek(target - i * SEGMENT)
          board.setData(s.grid)
          if ((i + 1) * SEGMENT < meta.total) void segment(i + 1).catch(() => {})
        }
        const to = want - shownIndex * SEGMENT
        if (to >= 0 && to <= SEGMENT) {
          const jump = Math.abs(to - shown!.at) > 1500
          shown!.dirty = jump ? () => {} : o => board.touchPixel(o)
          shown!.seek(to)
          if (jump) board.setData(shown!.grid)
        }
        if (shown!.length) { const t = shown!.times[Math.max(0, Math.min(shown!.length, shown!.at) - 1)]; stamp.textContent = ago(t); stamp.title = when.format(t) }
        if (want === target) break
      }
    } finally { busy = false }
  }
  const t = transport(meta.total, Math.max(20, meta.total / 20), v => { want = Math.round(v); void catchUp().catch(() => {}) }, v => `${Math.round(v).toLocaleString()} / ${count(meta.total, 'pixel')}`)
  stage.replaceWith(tray(board))
  t.el.append(whole, pick)
  foot.append(stamp, t.el)
  foot.hidden = false

  // Frame the part people have painted; most of a young plaza is still blank.
  const first = await segment(0)
  let x0 = PLAZA_SIZE, y0 = PLAZA_SIZE, x1 = 0, y1 = 0
  for (const o of first.offsets) { const x = o % PLAZA_SIZE, y = Math.floor(o / PLAZA_SIZE); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
  /** The part people have painted, with a little room round it. */
  const painted = (): Area => ({ x0: Math.max(0, x0 - 4), y0: Math.max(0, y0 - 4), x1: Math.min(PLAZA_SIZE, x1 + 5), y1: Math.min(PLAZA_SIZE, y1 + 5) })
  board.look((x0 + x1 + 1) / 2, (y0 + y1 + 1) / 2, Math.min(16, (board.view.w || innerWidth) * 0.7 / (x1 - x0 + 1), (board.view.h || innerHeight) * 0.6 / (y1 - y0 + 1)), false)
  if (still()) t.seek(meta.total)
  else { t.seek(0); t.run(true) }
  return () => { t.stop(); board.destroy() }
}, 'Nobody has painted here. Place the first pixel, then come back.')
