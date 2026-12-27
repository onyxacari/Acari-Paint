import { COLOR_NAMES, INK, PALETTE, PLAZA_SIZE } from '../../shared/constants.ts'
import { Reader } from '../../shared/bytes.ts'
import { nickname } from '../../shared/names.ts'
import { Crowd, together } from './crowd.ts'
import { C, S, frame } from '../../shared/protocol.ts'
import { Board } from './board.ts'
import { count, h, toast, iconButton, inflate, store } from './dom.ts'
import { desktop, win } from './desk.ts'
import { cue } from './feel.ts'
import { coach, learn } from './hints.ts'
import type { Command } from './menu.ts'
import { claim, drawClaims, groupBox, known, refresh, showing } from './groups.ts'
import { MAX_CLAIM_SIDE } from '../../shared/groups.ts'
import { Conn } from './net.ts'
import { menubar } from './menubar.ts'
import { colorBox } from './pen.ts'
import { FILE, type View, go } from './router.ts'
import { tray } from './tray.ts'

const lifted = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
export function plaza(solo = false): View {
  let grid: Uint8Array = new Uint8Array(PLAZA_SIZE * PLAZA_SIZE)
  const name = solo ? 'My Plaza' : 'The Plaza'
  let color: number = INK.blue, ready = false, seen = false, until = 0, total = 5000, sending = false
  // A link can point at a spot. Otherwise you come back to where you left off.
  const at = /^#(\d+),(\d+)$/.exec((!FILE && location.hash) || `#${store.get('spot') ?? ''}`)
  /** A pixel the server hasn't answered for. It's sent again if the line drops first. */
  let owed: { x: number; y: number; c: number } | null = null
  const inside = (v: number) => Math.max(0, Math.min(PLAZA_SIZE - 1, v))
  let cell = { x: at ? inside(+at[1]) : PLAZA_SIZE / 2, y: at ? inside(+at[2]) : PLAZA_SIZE / 2 }

  /** Marking an area for a group: the corner the drag began at, and the box so far. */
  let corner: [number, number] | null = null, area: { x0: number; y0: number; x1: number; y1: number } | null = null
  function stretch(x: number, y: number) {
    const [a, b] = corner!, far = (v: number, from: number) => Math.max(from - MAX_CLAIM_SIDE + 1, Math.min(from + MAX_CLAIM_SIDE - 1, inside(Math.floor(v)))), X = far(x, a), Y = far(y, b)
    area = { x0: Math.min(a, X), y0: Math.min(b, Y), x1: Math.max(a, X), y1: Math.max(b, Y) }
    board.draw()
  }
  function marking(on: boolean) {
    area = null
    board.tool = on ? 'draw' : 'pan'
    group.textContent = on ? 'Cancel' : 'Groups...'
    if (on) toast('Drag a box over the part to look after.')
    board.draw()
  }
  const group = h('button', { type: 'button', class: 'btn', title: 'Look after part of the Plaza together', onclick: () => { if (board.tool === 'draw') marking(false); else groupBox(() => marking(true)) } }, 'Groups...')
  const board: Board = new Board(grid, PLAZA_SIZE, PLAZA_SIZE, {
    tap(x, y, type) {
      x = Math.floor(x); y = Math.floor(y)
      if (x < 0 || y < 0 || x >= PLAZA_SIZE || y >= PLAZA_SIZE) return
      cell = { x, y }
      // From far out a click can't aim at one pixel, so it brings you closer instead.
      if (board.cam.scale < 5) board.look(x + 0.5, y + 0.5, 14)
      else if (type !== 'touch') place()
      learn('zoom')
      moved()
    },
    hover(x, y, on) {
      crowd.here(x, y, on)
      if (!on || x < 0 || y < 0 || x >= PLAZA_SIZE || y >= PLAZA_SIZE) return
      cell = { x: Math.floor(x), y: Math.floor(y) }
      moved()
    },
    start(x, y) { corner = [inside(Math.floor(x)), inside(Math.floor(y))]; stretch(x, y) },
    move(l) { if (corner) { const q = l[l.length - 1]; stretch(q[0], q[1]) } },
    end() { corner = null; const a = area; marking(false); if (a && a.x1 > a.x0 && a.y1 > a.y0) void claim(a) },
    cancel() { marking(false) },
    overlay(ctx, b) {
      const s = b.cam.scale
      if (!solo) drawClaims(ctx, b)
      if (area) {
        const [x, y] = b.toScreen(area.x0, area.y0), [r, t] = b.toScreen(area.x1 + 1, area.y1 + 1)
        for (const [w, c] of [[5, '#fff'], [2, '#000']] as const) { ctx.lineWidth = w; ctx.strokeStyle = c; ctx.strokeRect(x, y, r - x, t - y) }
        return
      }
      if (s >= 10) {
        const [x0, y0] = b.toWorld(0, 0).map(v => inside(Math.floor(v))), [x1, y1] = b.toWorld(b.view.w, b.view.h).map(v => Math.min(PLAZA_SIZE, Math.ceil(v)))
        ctx.beginPath()
        for (let x = x0; x <= x1; x++) { const [a, t] = b.toScreen(x, y0), [, u] = b.toScreen(x, y1); ctx.moveTo(a, t); ctx.lineTo(a, u) }
        for (let y = y0; y <= y1; y++) { const [l, a] = b.toScreen(x0, y), [r] = b.toScreen(x1, y); ctx.moveTo(l, a); ctx.lineTo(r, a) }
        ctx.strokeStyle = 'rgba(60,60,80,.13)'
        ctx.lineWidth = 1
        ctx.stroke()
      }
      board.el.classList.toggle('aim', s >= 5)
      crowd.draw(ctx, b, () => null)
      if (s < 3) return
      const [x, y] = b.toScreen(cell.x, cell.y)
      if (Date.now() >= until) { ctx.fillStyle = PALETTE[color]; ctx.fillRect(x, y, s, s) }
      ctx.lineWidth = 4
      ctx.strokeStyle = '#fff'
      ctx.strokeRect(x - 1, y - 1, s + 2, s + 2)
      ctx.lineWidth = 2
      ctx.strokeStyle = '#1d1b22'
      ctx.strokeRect(x - 1, y - 1, s + 2, s + 2)
    },
  })
  const crowd = new Crowd(PLAZA_SIZE, PLAZA_SIZE, 90, (x, y) => { if (!solo) conn.send(frame(C.AT).u16(x).u16(y).done()) })
  let me = 0
  board.el.setAttribute('aria-label', 'The Plaza. Use arrow keys to move and Enter to place a pixel.')

  const conn = new Conn(() => frame(C.JOIN_PLAZA).done(), async f => {
    const r = new Reader(f.subarray(1))
    if (f[0] === S.PLAZA) {
      grid = await inflate(r.rest())
      board.setData(grid)
      ready = seen = true
      sending = false
      const o = owed
      owed = null
      if (o && grid[o.y * PLAZA_SIZE + o.x] !== o.c) { set(o.x, o.y, o.c); owed = o }
      status()
    } else if (f[0] === S.PIXELS) {
      while (r.left) set(r.u16(), r.u16(), r.u8())
    } else if (f[0] === S.YOU) {
      me = r.u32()
      online.title = `To everyone else you’re ${nickname(r.u16())}`
      crowd.forgotten()
    } else if (f[0] === S.CROWD) {
      while (r.left) { const id = r.u32(), n = r.u16(), x = r.u16(), y = r.u16(); if (id !== me) crowd.put(id, x, y, nickname(n)) }
      board.draw()
    } else if (f[0] === S.ONLINE) {
      const n = r.u32()
      online.textContent = n === 1 ? 'Just you' : `${count(n, 'person', 'people')} here`
    } else if (f[0] === S.PLACED) {
      const result = r.u8(), wait = r.u32(), x = r.u16(), y = r.u16(), c = r.u8()
      sending = false
      until = Date.now() + wait
      if (result === 1) total = wait
      else if (result === 0) { set(x, y, c); cue('no') }
      else if (result === 3) { set(x, y, c); cue('no'); until = 0; toast(`A moderator has stopped you from painting here${wait > 2e9 ? '' : ` until ${lifted.format(Date.now() + wait)}`}.`) }
      if (result === 2 && owed) {
        // Reconnected with a pixel still in hand: send it once the wait allows.
        const o = owed
        clearTimeout(later)
        later = window.setTimeout(() => { if (owed === o && conn.send(frame(C.PIXEL).u16(o.x).u16(o.y).u8(o.c).done())) sending = true }, wait + 50)
      } else if (result !== 2) owed = null
      status()
    }
  }, undefined, solo)
  let later = 0
  conn.meanwhile = 'You can still place one pixel. It’ll go up when you’re back.'
  conn.onDown = () => { ready = false; status() }

  function set(x: number, y: number, c: number) {
    grid[y * PLAZA_SIZE + x] = c
    board.touchPixel(y * PLAZA_SIZE + x)
  }
  const loaded = () => seen
  function place() {
    if (!loaded() || owed || sending || Date.now() < until) { cue('no'); button.classList.remove('nudge'); void button.offsetWidth; button.classList.add('nudge'); return }
    if (grid[cell.y * PLAZA_SIZE + cell.x] === color) return
    owed = { ...cell, c: color }
    sending = conn.send(frame(C.PIXEL).u16(cell.x).u16(cell.y).u8(color).done())
    cue('place')
    learn('place')
    // Shown at once. If the server says no, its reply carries the true colour and we put that back.
    set(cell.x, cell.y, color)
    status()
  }

  const online = h('span', null, 'Connecting')
  const text = h('span')
  const button = h('button', { type: 'button', class: 'btn main place', onclick: place }, h('i'), text)
  const box = colorBox(color, 0, c => { color = c; box.show(c, 0); status(); board.draw() })
  const spot = h('output', { class: 'spot' })
  let tick = 0
  function status() {
    clearTimeout(tick)
    const left = until - Date.now()
    button.style.setProperty('--p', left > 0 ? String(1 - left / Math.max(total, left)) : '1')
    text.textContent = !seen ? 'Unrolling the canvas...' : owed && !ready ? 'Waiting for signal' : left > 0 ? `Next pixel in ${Math.ceil(left / 1000)}` : `Place ${COLOR_NAMES[color].toLowerCase()}`
    button.setAttribute('aria-disabled', String(!seen || !!(owed && !ready) || left > 0))
    if (left > 0) tick = window.setTimeout(status, 100)
    else board.draw()
  }
  let hashTimer = 0
  function moved() {
    spot.textContent = `${cell.x}, ${cell.y}`
    board.draw()
    clearTimeout(hashTimer)
    hashTimer = window.setTimeout(() => { if (!FILE) history.replaceState(null, '', `#${cell.x},${cell.y}`); store.set('spot', `${cell.x},${cell.y}`) }, 400)
  }
  const keys = (e: KeyboardEvent) => {
    if (document.activeElement !== board.el) return
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (d) {
      e.preventDefault()
      cell = { x: inside(cell.x + d[0]), y: inside(cell.y + d[1]) }
      const [x, y] = board.toScreen(cell.x, cell.y)
      if (x < 40 || y < 80 || x > board.view.w - 40 || y > board.view.h - 180) board.look(cell.x, cell.y)
      moved()
    } else if (e.key === 'Enter') place()
    else if (e.key === '+' || e.key === '=') board.zoom(1.4, undefined, undefined, true)
    else if (e.key === '-') board.zoom(1 / 1.4, undefined, undefined, true)
  }
  addEventListener('keydown', keys)

  const zoom = h('div', { class: 'row tight' }, iconButton('minus', 'Zoom out', () => board.zoom(1 / 1.6, undefined, undefined, true), 'solid'), iconButton('plus', 'Zoom in', () => board.zoom(1.6, undefined, undefined, true), 'solid'), iconButton('whole', 'See the whole Plaza', () => board.reset(true), 'solid'))
  const desk = desktop('plain'), el = desk.el
  desk.show(win({ title: name, cls: 'full', pic: 'globe', big: true, app: solo ? '/plaza/mine' : '/plaza', menu: menubar('File', 'View', 'Colors', 'Help'), status: h('div', { class: 'statusbar' }, h('span', { class: 'say' }, solo ? 'Place one pixel at a time. This Plaza is only on this computer.' : 'Everyone online places one pixel at a time.'), spot, online), close: () => go('/') },
    tray(board), h('div', { class: 'dock' }, box.el, button, !solo && group, zoom)))
  board.onresize = () => { board.onresize = () => {}; board.look(cell.x + 0.5, cell.y + 0.5, 14, false) }
  moved()
  status()
  const redraw = () => board.draw(), look = (e: Event) => { const [x, y] = (e as CustomEvent<[number, number]>).detail; cell = { x, y }; board.look(x + 0.5, y + 0.5, 14); moved() }
  addEventListener('wp-groups', redraw)
  addEventListener('wp-look', look)
  const news = solo ? 0 : window.setInterval(() => { if (!document.hidden) refresh().catch(() => {}) }, 30000)
  if (!solo) refresh().catch(() => {})
  const hush = coach([
    { skill: 'place', text: 'Pick a color and a spot, then place your pixel. Everyone sees it.', at: () => button, when: () => ready },
    { skill: 'zoom', text: 'Drag to move around. Pinch or scroll to zoom.', at: () => board.el, when: () => ready },
  ])
  const commands = (): Command[] => [
    { name: 'Zoom In', menu: 'View', run: () => board.zoom(1.6, undefined, undefined, true) },
    { name: 'Zoom Out', menu: 'View', run: () => board.zoom(1 / 1.6, undefined, undefined, true) },
    { name: 'Whole Plaza', menu: 'View', run: () => board.reset(true) },
    ...(solo ? [] : [{ name: 'Moderate...', run: () => go('/plaza/moderate') }]),
    { name: 'Time-Lapse', menu: 'View', run: () => go(solo ? '/plaza/mine/replay' : '/plaza/replay') },
    { name: 'Save a Region as Video or GIF...', run: () => { store.set('film-region', 'yes'); go(solo ? '/plaza/mine/replay' : '/plaza/replay') } },
    ...(solo ? [] : [{ name: 'Groups...', menu: 'View' as const, run: () => groupBox(() => marking(true)) }, { name: showing() ? 'Hide Group Areas' : 'Show Group Areas', menu: 'View' as const, when: () => known.groups.length > 0, run: () => { store.set('territory', showing() ? 'off' : 'on'); board.draw() } }]),
    ...(solo ? [] : [{ name: 'Show Pointers', menu: 'View' as const, on: () => together.on, run: () => { together.on = !together.on; crowd.here(-1, -1, false); board.draw() } }]),
    { name: 'Go to the Middle', menu: 'View', run: () => board.look(PLAZA_SIZE / 2, PLAZA_SIZE / 2, 8) },
  ]
  return { el, title: `${name} · Acari Paint`, commands, picture: () => board.el, destroy() { crowd.stop(); hush(); clearInterval(news); removeEventListener('wp-groups', redraw); removeEventListener('wp-look', look); clearTimeout(later); clearTimeout(tick); clearTimeout(hashTimer); removeEventListener('keydown', keys); conn.close(); board.destroy() } }
}
