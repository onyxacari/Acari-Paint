import { PALETTE, PLAZA_SIZE } from '../../shared/constants.ts'
import { Reader } from '../../shared/bytes.ts'
import { C, S, frame } from '../../shared/protocol.ts'
import { Board } from './board.ts'
import { ago, count, fill, h, inflate, modal, toast } from './dom.ts'
import { desktop, win } from './desk.ts'
import type { GroupInfo } from '../../shared/groups.ts'
import type { Checked } from '../../shared/daily.ts'
import { api } from './link.ts'
import { Conn } from './net.ts'
import { menubar } from './menubar.ts'
import { type View, go } from './router.ts'
import { tray } from './tray.ts'

interface Box { x0: number; y0: number; x1: number; y1: number }
interface Found { painter: string; ts: number; color: number }
interface Past { id: string; ts: number; changed: number; undone: boolean; painter?: string; box?: Box }
interface Preview { count: number; upto: number; cells: [number, number][] }

const TIMES: [string, number][] = [['10 min', 600e3], ['1 hour', 3600e3], ['1 day', 864e5], ['1 week', 6048e5], ['All', Infinity]]
const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const pixels = (n: number) => count(n, 'pixel')
interface Ban { id: string; painter: string; ts: number; until: number; near: boolean }
const TERMS: [string, number][] = [['1 day', 864e5], ['1 week', 6048e5], ['For good', 0]]
interface Note { ts: number; text: string; page: string; browser: string; size: string; shot: string }
const size = (b: Box) => `${b.x1 - b.x0 + 1}x${b.y1 - b.y0 + 1}`

/** The key lasts until the tab closes. */
const saved = {
  get() { try { return sessionStorage.getItem('wp.admin') ?? '' } catch { return '' } },
  set(v: string) { try { sessionStorage.setItem('wp.admin', v) } catch { /* private mode */ } },
}

export function moderate(): View {
  const place = desktop('plain'), el = place.el
  let key = saved.get(), stop = () => {}, gone = false

  async function ask<T>(action: string, body: object = {}): Promise<T> {
    const r = await api(`/api/moderate/${action}`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    if (!r.ok) throw new Error(String(r.status))
    return await r.json() as T
  }

  function login(problem = '') {
    const input = h('input', { type: 'password', autocomplete: 'off', 'aria-label': 'Moderator key', required: true })
    place.show(win({ title: 'Moderate the Plaza', cls: 'dialog', pic: 'globe', fixed: true, close: () => go('/plaza') }, h('form', { class: 'stack', onsubmit: (e: Event) => {
      e.preventDefault()
      key = input.value.trim()
      void enter()
    } }, h('p', null, 'Enter the moderator key. The server prints where to find it when it starts.'), input,
    problem && h('p', { role: 'alert' }, h('b', null, problem)),
    h('div', { class: 'row ends' }, h('button', { type: 'submit', class: 'btn main' }, 'OK'), h('button', { type: 'button', class: 'btn', onclick: () => go('/plaza') }, 'Cancel')))))
    input.focus()
  }
  async function enter() {
    try {
      await ask('check')
      if (gone) return
      saved.set(key)
      stop = desk()
    } catch (e) {
      const m = (e as Error).message
      if (!gone) login(m === '401' ? 'That key is not right.' : m === '404' ? 'Moderation is turned off on this server.' : m === '429' ? 'Too many tries. Wait a minute.' : 'The server could not be reached. Try again.')
    }
  }

  function desk() {
    let grid: Uint8Array = new Uint8Array(PLAZA_SIZE * PLAZA_SIZE)
    let mode: 'painter' | 'area' = 'painter', span = 1
    let found: Found | null = null, spot = '', box: Box | null = null, from: [number, number] | null = null
    let preview: Preview | null = null, busy = false, past: Past[] = [], turn = 0
    const inside = (v: number) => Math.max(0, Math.min(PLAZA_SIZE - 1, Math.floor(v)))
    const corner = (x: number, y: number) => { const [a, b] = from!; box = { x0: Math.min(a, inside(x)), y0: Math.min(b, inside(y)), x1: Math.max(a, inside(x)), y1: Math.max(b, inside(y)) } }

    const board = new Board(grid, PLAZA_SIZE, PLAZA_SIZE, {
      async tap(x, y) {
        if (x < 0 || y < 0 || x >= PLAZA_SIZE || y >= PLAZA_SIZE || busy) return
        if (board.cam.scale < 5) return board.look(x, y, 14)
        const mine = ++turn
        reset()
        try {
          const r = await ask<{ found: Found | null }>('inspect', { x: Math.floor(x), y: Math.floor(y) })
          if (mine !== turn) return
          found = r.found
          spot = `${Math.floor(x)}, ${Math.floor(y)}`
          paint()
        } catch { toast('Could not look that pixel up. Try again.') }
      },
      start(x, y) { if (busy) return; reset(); from = [inside(x), inside(y)]; corner(x, y); board.draw() },
      move(pts) { if (from) { corner(pts.at(-1)![0], pts.at(-1)![1]); board.draw() } },
      end() { from = null; paint() },
      cancel() { from = null; box = null; paint() },
      overlay(ctx, b) {
        if (preview) {
          const s = Math.max(b.cam.scale, 1.5)
          for (const [o, c] of preview.cells) {
            const [x, y] = b.toScreen(o % PLAZA_SIZE, Math.floor(o / PLAZA_SIZE))
            if (x < -s || y < -s || x > b.view.w || y > b.view.h) continue
            ctx.fillStyle = PALETTE[c]
            ctx.fillRect(x, y, s, s)
            if (s < 6) continue
            ctx.strokeStyle = '#d6006c'
            ctx.lineWidth = 1.5
            ctx.strokeRect(x + 1, y + 1, s - 2, s - 2)
          }
        }
        if (!box) return
        const [x, y] = b.toScreen(box.x0, box.y0), [r, t] = b.toScreen(box.x1 + 1, box.y1 + 1)
        ctx.lineWidth = 5
        ctx.strokeStyle = '#fff'
        ctx.strokeRect(x, y, r - x, t - y)
        ctx.lineWidth = 2
        ctx.strokeStyle = '#1d1b22'
        ctx.strokeRect(x, y, r - x, t - y)
      },
    })
    board.el.setAttribute('aria-label', 'The Plaza, for moderators')

    const conn = new Conn(() => frame(C.JOIN_PLAZA).done(), async f => {
      const r = new Reader(f.subarray(1))
      if (f[0] === S.PLAZA) { grid = await inflate(r.rest()); board.setData(grid) }
      else if (f[0] === S.PIXELS) while (r.left) { const o = r.u16() + r.u16() * PLAZA_SIZE; grid[o] = r.u8(); board.touchPixel(o) }
    })

    const body = h('div', { class: 'stack' }), history = h('ul', { class: 'past' }), notes = h('ul', { class: 'past' })
    const crews = h('ul', { class: 'past' }), teams = h('section', { hidden: true }, h('h2', null, 'Groups'), crews)
    const hung = h('ul', { class: 'past' }), wall = h('section', { hidden: true }, h('h2', null, 'Daily wall'), hung)
    const stopped = h('ul', { class: 'past' }), barred = h('section', { hidden: true }, h('h2', null, 'Stopped from painting'), stopped)
    const mail = h('section', { hidden: true }, h('h2', null, 'Problems people reported'), notes)
    function reset() { found = null; spot = ''; box = null; preview = null; paint() }
    const scope = () => ({ ...(mode === 'painter' ? { painter: found!.painter } : { box }), since: Math.max(0, Date.now() - TIMES[span][1]) })

    async function work(fn: () => Promise<void>, problem: string) {
      if (busy) return
      busy = true
      paint()
      try { await fn() } catch { toast(problem) }
      busy = false
      if (!gone) paint()
    }
    const look = () => work(async () => { asked = scope(); preview = await ask<Preview>('preview', asked) }, 'The preview did not load. Try again.')
    let asked: object = {}, term = 0, near = true
    const ban = () => work(async () => { await ask('ban', { painter: found!.painter, ms: TERMS[term][1], near }); toast('They can’t paint any more. What they already painted is still up.'); await refresh() }, 'That didn’t go through. Try again.')
    const lift = (id: string) => work(async () => { await ask('lift', { id }); toast('They can paint again.'); await refresh() }, 'That didn’t go through. Try again.')
    const apply = () => work(async () => {
      const r = await ask<{ changed: number }>('rollback', { ...asked, upto: preview!.upto })
      toast(`Rolled back ${pixels(r.changed)}.`)
      found = null; box = null; preview = null
      await refresh()
    }, 'The rollback may not have finished. Preview again to check.')
    const undo = (id: string) => work(async () => {
      const r = await ask<{ changed: number }>('undo', { id })
      toast(`Undone. ${pixels(r.changed)} put back.`)
      await refresh()
    }, 'That could not be undone. Try again.')
    const end = (g: GroupInfo) => {
      const d = modal('Remove group', 'small', h('p', null, `Remove “${g.name}” and all its areas? Its pixels stay. This can’t be undone.`), h('div', { class: 'row ends' }, h('button', { type: 'button', class: 'btn danger', onclick: () => { d.close(); void work(async () => { await ask('disband', { id: g.id }); toast(`${g.name} was removed.`); await refresh() }, 'That group could not be removed. Try again.') } }, 'Remove'), h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel')))
    }
    const judge = (c: Checked, fine: boolean) => work(async () => { await ask('daily', { day: c.day, id: c.id, fine }); toast(fine ? 'It stays up.' : 'Taken down and erased.'); await refresh() }, 'That didn’t go through. Try again.')
    /** Pictures are fetched one at a time, as they're opened. Hidden ones can only be seen from here. */
    const showPic = (c: Checked, into: HTMLElement) => { if (into.childElementCount) return; void ask<{ pic: string }>('picture', { day: c.day, id: c.id }).then(r => { fill(into, h('img', { src: r.pic, alt: `${c.prompt}, by ${c.name}` })) }, () => { into.textContent = 'That picture is gone.' }) }
    const hungRow = (c: Checked) => { const pic = h('div'); return h('li', null, h('details', { open: c.reports > 0, ontoggle: () => showPic(c, pic) }, h('summary', null, c.name, h('small', { class: 'muted' }, `${c.prompt} · ${ago(c.ts)}${c.reports ? ` · ${count(c.reports, 'report')}${c.hidden ? ', hidden' : ''}` : ''}`)), pic, h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn danger', onclick: () => judge(c, false) }, 'Take Down'), c.reports > 0 && h('button', { type: 'button', class: 'btn', onclick: () => judge(c, true) }, 'It’s Fine')))) }
    async function refresh() {
      const r = await ask<{ past: Past[]; notes: Note[]; groups: GroupInfo[]; daily: Checked[]; bans: Ban[] }>('list')
      const until = (b: Ban) => b.until ? `until ${when.format(b.until)}` : 'for good'
      fill(stopped, r.bans.map(b => h('li', null, h('span', null, `Painter ${b.painter.slice(0, 6)}`, h('small', { class: 'muted' }, `${until(b)}${b.near ? ', and their connection' : ''}`)), h('button', { type: 'button', class: 'btn', onclick: () => lift(b.id) }, 'Let Back In'))))
      barred.hidden = !r.bans.length
      past = r.past
      fill(hung, r.daily.map(hungRow))
      wall.hidden = !r.daily.length
      fill(notes, r.notes.map(n => h('li', null, h('details', null, h('summary', null, n.text.slice(0, 90), h('small', { class: 'muted', title: when.format(n.ts) }, `${ago(n.ts)} · ${n.page}`)), h('p', null, n.text), n.shot && h('img', { src: n.shot, alt: 'Picture sent with this report' }), h('small', { class: 'muted' }, `${n.size} · ${n.browser}`)))))
      mail.hidden = !r.notes.length
      fill(crews, r.groups.map(g => h('li', null, h('span', null, h('i', { class: 'chip', style: `background:${PALETTE[g.color]}` }), ` ${g.name}`, h('small', { class: 'muted' }, `${count(g.members, 'person', 'people')}, ${count(g.claims.length, 'area')}`)), h('button', { type: 'button', class: 'btn', disabled: busy, onclick: () => end(g) }, 'Remove'))))
      teams.hidden = !r.groups.length
    }

    const choice = (label: string, options: string[], on: number, set: (i: number) => void) =>
      h('fieldset', { disabled: busy }, h('legend', null, label), h('div', { class: 'choices' }, options.map((t, i) => h('button', { type: 'button', 'aria-pressed': String(i === on), onclick: () => set(i) }, t))))

    function paint() {
      board.tool = mode === 'area' ? 'draw' : 'pan'
      board.draw()
      const ready = mode === 'painter' ? !!found : !!box
      fill(body,
        choice('Take back', ['One painter', 'An area'], mode === 'painter' ? 0 : 1, i => { turn++; mode = i ? 'area' : 'painter'; reset() }),
        h('p', { 'aria-live': 'polite' }, mode === 'painter'
          ? found ? [h('i', { class: 'chip', style: `background:${PALETTE[found.color]}` }), `The pixel at ${spot} was placed ${ago(found.ts)}. This takes back everything that painter placed, anywhere.`]
            : spot ? `Nobody's pixel is showing at ${spot}. Tap another one.` : 'Tap a pixel to choose whoever painted it.'
          : box ? `${size(box)} pixels, everyone's work inside it.` : 'Drag a box. Scroll to zoom, or hold Space to move around.'),
        choice('Painted in the last', TIMES.map(t => t[0]), span, i => { span = i; preview = null; paint() }),
        preview && h('p', { 'aria-live': 'polite' }, !preview.count ? 'Nothing would change.' : [h('b', null, `${pixels(preview.count)} would change.`), ' The canvas shows how it would look.', preview.count > preview.cells.length && ` Only the first ${preview.cells.length.toLocaleString()} are drawn.`]),
        preview?.count
          ? h('div', { class: 'row wrap' }, h('button', { type: 'button', class: 'btn danger', disabled: busy, onclick: apply }, busy ? 'Working' : `Roll back ${pixels(preview.count)}`), h('button', { type: 'button', class: 'btn', disabled: busy, onclick: () => { preview = null; paint() } }, 'Cancel'))
          : h('button', { type: 'button', class: 'btn main', disabled: !ready || busy, onclick: look }, busy ? 'Working' : 'Preview'),
        mode === 'painter' && found && [choice('Stop them painting', TERMS.map(t => t[0]), term, i => { term = i; paint() }),
          h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: near, onchange: (e: Event) => { near = (e.target as HTMLInputElement).checked } }), 'Block their internet connection too'),
          near && h('small', { class: 'muted' }, 'Anyone sharing that connection is stopped as well.'),
          h('button', { type: 'button', class: 'btn danger', disabled: busy, onclick: ban }, 'Stop Them')])
      fill(history, past.map(p => h('li', null, h('span', null, h('b', null, pixels(p.changed)), p.box ? ` in ${size(p.box)}` : ' by one painter', h('small', { class: 'muted', title: when.format(p.ts) }, ago(p.ts))),
        p.undone ? h('span', { class: 'muted' }, 'Undone') : h('button', { type: 'button', class: 'btn', disabled: busy, onclick: () => undo(p.id) }, 'Undo'))))
      recent.hidden = !past.length
    }
    const recent = h('section', null, h('h2', null, 'Past rollbacks'), history)
    place.show(win({ title: 'Moderate the Plaza', cls: 'full staff', pic: 'globe', big: true, menu: menubar('File', 'Colors', 'Help'), close: () => go('/plaza') }, h('aside', { class: 'stack' }, body, recent, barred, wall, teams, mail), tray(board)))
    paint()
    void refresh().then(paint, () => {})
    return () => { conn.close(); board.destroy() }
  }

  if (key) void enter()
  else requestAnimationFrame(() => login())
  return { el, title: 'Moderate the Plaza · Acari Paint', destroy() { gone = true; stop() } }
}
