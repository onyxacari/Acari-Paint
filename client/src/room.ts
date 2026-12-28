import { MAX_CHAT, MAX_NAME, actionClock, prettyCode } from '../../shared/constants.ts'
import { Reader } from '../../shared/bytes.ts'
import { type ChatInfo, type GameCommand, type HostCommand, type RoomInfo, type Secret, C, CLOSE, MODES, PACKS, ROUND_CHOICES, S, SECOND_CHOICES, frame, packed, unpacked } from '../../shared/protocol.ts'
import { drawn, spot } from '../../shared/ops.ts'
import { Sheet } from '../../shared/sheet.ts'
import { ADJ, ANIMAL } from '../../shared/names.ts'
import { Crowd, colorOf, together } from './crowd.ts'

import { Board, picture } from './board.ts'
import { copy, count, download, fill, h, icon, iconButton, inflate, modal, store, toast } from './dom.ts'
import { chatlog } from './chatlog.ts'
import { bar, desktop, retitle, win } from './desk.ts'
import { quip } from './manner.ts'
import { onTheme } from './theme.ts'
import { said as spoken } from './said.ts'
import { drip } from './drip.ts'
import { chime, cue, keepAwake } from './feel.ts'
import { coach, learn } from './hints.ts'
import { roomName } from './cabinet.ts'
import { toDesktop, wallpaper } from './art/gallery.ts'
import { apps } from './apps.ts'
import { type Copy, copyOf, forget, keepCopy, keepUnsent, drawings, recents, seat, unsent } from './local.ts'
import { type Command, wait } from './menu.ts'
import { shareOrigin, unreachable } from './link.ts'
import { menubar } from './menubar.ts'
import { Conn } from './net.ts'
import { Pen } from './pen.ts'
import { PARTS, PEEK, album, ballot, drawing, results, thumb, watch, writing } from './party.ts'
import { FILE, type View, go } from './router.ts'
import { type Waiting, Studio } from './studio.ts'
import { tray } from './tray.ts'
import { u } from './unit.ts'

const any = (l: string[]) => l[Math.floor(Math.random() * l.length)]
const quote = (s: string) => `“${s}”`

/** Why the server ended the visit: heading, explanation, and whether trying again could help. */
const ENDS: Record<number, [string, string, boolean]> = {
  [CLOSE.MISSING]: ['No room with that code', 'Check the code, or ask for the link again.', false],
  [CLOSE.FULL]: ['This room is full', 'Sixteen people is the limit. Try again when someone leaves.', true],
  [CLOSE.REPLACED]: ['Open in another tab', 'You joined this room again somewhere else, so this tab let go.', true],
  [CLOSE.LOCKED]: ['This room is locked', 'Ask someone inside to unlock it, then try again.', true],
  [CLOSE.KICKED]: ['You were removed', 'The host removed you from this room. You can still start a room of your own.', false],
}

export function room(code: string, solo = false): View {
  const ROOM = solo ? 'Drawing' : 'Room', shelf = solo ? drawings : recents
  let commands: () => Command[] = () => [], shot: () => HTMLCanvasElement | null = () => null
  // Asked for early, so it's there when someone clicks.
  if (!solo) void shareOrigin()
  const link = async () => `${await shareOrigin()}/r/${prettyCode(code)}`
  const desk = desktop(solo ? 'room solo' : 'room'), el = desk.el
  let stop: () => void = () => {}
  const known = store.get('name') || (solo && 'Me')
  let gone = false
  async function begin(name: string) {
    desk.show(wait(solo ? 'Opening the drawing...' : 'Opening the room...'))
    const tab = await seat(code)
    const [saved, waiting] = await Promise.all([copyOf(code), unsent(code, tab)])
    if (gone) return
    stop = enter(name, tab, saved, waiting)
  }
  if (known) void begin(known)
  else {
    const guess = `${any(ADJ)} ${any(ANIMAL)}`
    const input = h('input', { type: 'text', maxlength: String(MAX_NAME), placeholder: `e.g. ${guess}`, 'aria-label': 'Your name', autocomplete: 'nickname' })
    desk.show(win({ title: `Join Room ${prettyCode(code)}`, cls: 'dialog', pic: 'phones', fixed: true, close: () => go('/') }, h('form', { class: 'stack', onsubmit: (e: Event) => {
      e.preventDefault()
      const name = input.value.trim() || guess
      store.set('name', name)
      void begin(name)
    } }, h('label', { class: 'stack' }, 'Your name. Everyone in the room sees it.', input), h('div', { class: 'row ends' }, h('button', { type: 'submit', class: 'btn main' }, 'Join'), h('button', { type: 'button', class: 'btn', onclick: () => go('/') }, 'Cancel')))))
    requestAnimationFrame(() => input.focus())
  }

  function enter(firstName: string, tab: string, saved: Copy | null, waiting: Waiting[]): () => void {
    let name = firstName, me = saved?.me ?? 0, meNext = me, info: RoomInfo | null = null, secret: Secret = {}, deadline = 0, warned = 0, stage = ''
    const studio: Studio = new Studio({
      send: f => conn?.send(f) ?? false, inflate, allowed: () => canDraw(),
      keep: w => { quiet ||= w.some(x => x.sent) ? Date.now() : 0; if (!w.some(x => x.sent)) quiet = 0; keepUnsent(code, tab, w) },
    })
    /** When the oldest unconfirmed work went out. */
    let quiet = 0
    const sheet = studio.sheet
    const canDraw = () => studio.loaded && !!info && (info.phase === 'lobby' || (info.phase === 'drawing' && info.drawer === me) || (info.phase === 'sketch' && secret.task?.kind === 'draw' && !finished()))
    const finished = () => !!info?.players.find(p => p.id === me)?.guessed
    const nameOf = (id: number) => info?.players.find(p => p.id === id)?.name ?? 'Someone'
    const offline = () => { toast(FILE ? unreachable() : 'You’re offline, so that has to wait.'); cue('no') }
    const command = (c: GameCommand) => {
      if (!conn.send(packed(C.GAME, c))) return offline()
      // Show the choice now. The server's answer follows and has the last word.
      if (c.do === 'settings' && info) { info = { ...info, settings: c.settings }; paint() }
    }
    const rule = (c: HostCommand) => {
      if (!conn.send(packed(C.HOST, c))) return offline()
      if (c.do === 'lock' && info) { info = { ...info, locked: c.on }; cue('lock'); paint() }
    }

    const pen = new Pen(sheet, {
      allowed: canDraw,
      me: () => studio.me,
      next: () => studio.next(),
      begin: (cid, st) => studio.begin(cid, st),
      points: (cid, st, from) => studio.points(cid, st, from),
      end: (cid, st) => studio.end(cid, st),
      add: op => studio.add(op),
      undo: () => studio.undo(),
      redo: () => studio.redo(),
      mayType: () => !info || info.phase === 'lobby',
    })
    studio.onload = () => pen.resume()
    const crowd = new Crowd(sheet.view.w, sheet.view.h, 50, (x, y) => { if (!solo) conn.send(frame(C.AT).u16(x).u16(y).done()) }), hands = pen.hooks()
    const board = new Board(sheet.view.data, sheet.view.w, sheet.view.h, {
      ...hands,
      hover(x, y, on) { hands.hover!(x, y, on); crowd.here(x, y, on && info?.phase === 'lobby') },
      overlay(ctx, b) {
        ctx.font = `${12 * u}px W95FA, Tahoma, sans-serif`
        for (const [key, l] of sheet.live) {
          const id = Sheet.pid(key)
          if (id === studio.me || !drawn(l.op) || !id || crowd.has(id)) continue
          const [x, y] = b.toScreen(...spot(l.op))
          const text = nameOf(id), w = ctx.measureText(text).width
          ctx.fillStyle = colorOf(id)
          ctx.fillRect(x + 8 * u, y + 6 * u, w + 8 * u, 16 * u)
          ctx.fillStyle = '#fff'
          ctx.fillText(text, x + 12 * u, y + 18 * u)
        }
        folds(ctx, b)
        pen.outline(ctx, b)
        if (info?.phase === 'lobby') crowd.draw(ctx, b, id => id !== studio.me && info!.players.some(p => p.id === id && p.online) ? nameOf(id) : null)
      },
    }, { page: { w: sheet.view.w, h: sheet.view.h, sizable: false } })
    pen.use(board)
    /** The strip of the last person's sheet that shows on this one. */
    let strip: { id: string; pic: HTMLCanvasElement | null } | null = null
    function folds(ctx: CanvasRenderingContext2D, b: Board) {
      const t = secret.task
      if (info?.phase !== 'sketch' || t?.kind !== 'draw' || t.part === undefined) return
      const [x0, y0] = b.toScreen(0, 0), [x1, y1] = b.toScreen(sheet.view.w, sheet.view.h), k = b.cam.scale
      if (t.prev && strip?.id !== t.prev) { const s = strip = { id: t.prev, pic: null as HTMLCanvasElement | null }; drawing(t.prev).then(p => { s.pic = p; board.draw() }, () => {}) }
      ctx.save()
      if (t.prev && strip?.pic) { ctx.globalCompositeOperation = 'multiply'; ctx.drawImage(strip.pic, 0, sheet.view.h - PEEK, sheet.view.w, PEEK, x0, y0, x1 - x0, PEEK * k); ctx.globalCompositeOperation = 'source-over' }
      ctx.setLineDash([6 * u, 4 * u])
      ctx.lineWidth = u
      ctx.strokeStyle = '#808080'
      ctx.beginPath()
      if (t.part) { ctx.moveTo(x0, y0 + PEEK * k); ctx.lineTo(x1, y0 + PEEK * k) }
      if (t.part < 2) { ctx.moveTo(x0, y1 - PEEK * k); ctx.lineTo(x1, y1 - PEEK * k) }
      ctx.stroke()
      ctx.restore()
    }
    board.el.setAttribute('aria-label', 'Shared drawing')
    board.maxScale = 12
    sheet.dirty = board.touch

    studio.me = me
    if (waiting.length || saved) studio.open(saved?.surface ?? '', saved?.data ?? null, waiting)
    // Until the server answers, the room looks the way this device last saw it.
    if (saved) info = { ...saved.info, phase: 'lobby', drawer: 0, players: saved.info.players.map(p => ({ ...p, online: p.id === me })) }

    let conn!: Conn
    const connect = () => new Conn(() => packed(C.JOIN_ROOM, { code, name, tab }), async f => {
      if (f[0] === S.SURFACE) { me = studio.me = meNext; crowd.forgotten() }
      if (await studio.receive(f)) {
        if (f[0] !== S.SURFACE) return
        for (const m of said) conn.send(packed(C.CHAT, { n: m.n, text: m.text }))
        paint()
        return
      }
      const r = new Reader(f.subarray(1))
      switch (f[0]) {
        case S.WELCOME: meNext = (unpacked(r) as { id: number }).id; shelf.add(code); break
        case S.SEEN: { const n = r.u32(); said = said.filter(m => m.n > n || (m.li.remove(), false)); break }
        case S.ROOM: {
          const next = unpacked(r) as RoomInfo
          if (next.phase !== info?.phase || next.drawer !== info?.drawer || next.round !== info?.round) {
            // The word choices can only ever belong to the turn they arrived in.
            if (next.phase !== 'drawing' && next.phase !== 'scoring') secret = {}
            if (next.phase === 'choosing') log({ from: 0, name: '', kind: 'system', text: `Round ${next.round} of ${next.settings.rounds}. ${next.players.find(p => p.id === next.drawer)?.name} is up.` })
          }
          if (info && next.players.length > info.players.length && studio.loaded) cue('join')
          if ((next.phase === 'sketch' || next.phase === 'vote') && info?.phase !== next.phase) cue('turn')
          if (next.phase === 'final' && info?.phase !== 'final') cue('win')
          info = next
          if (next.phase !== 'lobby') learn('play')
          if (next.players.length > 1) learn('share')
          keepAwake(next.phase !== 'lobby')
          studio.flush()
          deadline = next.left ? performance.now() + next.left : 0
          paint()
          break
        }
        case S.AT: while (r.left) { const id = r.u16(), x = r.u16(), y = r.u16(); if (id !== me) crowd.put(id, x, y) } board.draw(); break
        case S.SECRET: secret = unpacked(r) as Secret; paint(); break
        case S.CHAT: { const c = unpacked(r) as ChatInfo; if (c.kind === 'correct') cue('correct'); if (c.kind === 'close') cue('close'); log(c) }
      }
    }, end => {
      const [head, text, again] = ENDS[end] ?? ENDS[CLOSE.MISSING]
      document.querySelectorAll('dialog').forEach(d => d.close())
      if (end === CLOSE.KICKED || end === CLOSE.MISSING) { shelf.remove(code); void forget(code, tab) }
      if (end === CLOSE.MISSING) cue('no')
      apps.drop(`/r/${code}`)
      desk.show(win({ title: `Room ${prettyCode(code)}`, cls: 'dialog', pic: 'phones', fixed: true, close: () => go('/') }, h('div', { class: 'empty' }, drip(end === CLOSE.LOCKED || end === CLOSE.FULL ? 'waiting' : 'lost', 90), h('h1', null, head), h('p', null, text),
        h('div', { class: 'row wrap' }, again && h('button', { type: 'button', class: 'btn main', onclick: () => location.reload() }, 'Try again'), h('button', { type: 'button', class: again ? 'btn' : 'btn main', onclick: () => go('/') }, 'Back to desktop')))))
    }, solo)
    // ---- Page
    let said: { n: number; text: string; li: HTMLElement }[] = [], lastSaid = 0
    const wordbar = h('div', { class: 'wordbar' })
    const people = h('ul', { class: 'people' })
    const cover = h('div', { class: 'cover', hidden: true })
    const lines = h('ol', { class: 'lines', 'aria-live': 'polite', 'aria-label': 'Messages' })
    const say = h('input', { type: 'text', maxlength: String(MAX_CHAT), autocomplete: 'off', enterkeyhint: 'send', 'aria-label': 'Message' })
    const talk = h('form', { class: 'talk', onsubmit: (e: Event) => {
      e.preventDefault()
      const text = say.value.trim()
      if (!text) return
      say.value = ''
      speak(text)
    } }, say, h('button', { type: 'submit', class: 'btn' }, 'Send'))
    function speak(text: string) {
      // Shown at once, a little faded, until the server has it. If the line is down it goes when it's back.
      const n = lastSaid = Math.max(lastSaid + 1, actionClock()), li = log({ from: me, name, text, kind: 'chat' }, true)
      li.classList.add('sending')
      said.push({ n, text, li })
      conn.send(packed(C.CHAT, { n, text }))
    }
    const invite = async () => {
      learn('share')
      if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: 'Draw with me', url: await link() }) } catch { /* closed */ } return }
      await copy(await link())
      share.replaceChildren(icon('check'), h('span', null, 'Copied'))
      clearTimeout(copied)
      copied = window.setTimeout(label, 2000)
    }
    let copied = 0
    const share = h('button', { type: 'button', class: 'btn share', 'aria-label': `Room ${prettyCode(code)}. Copy the invite link`, title: 'Copy the link to this room', onclick: invite })
    const label = () => { share.replaceChildren(icon('link'), h('span', { class: 'mono' }, prettyCode(code))) }
    label()
    const lock = iconButton('lock-open', 'Lock the room', () => rule({ do: 'lock', on: !info?.locked }), 'lock')
    const shut = h('span', { class: 'icon', role: 'img', 'aria-label': 'This room is locked', title: 'This room is locked' }, icon('lock'))
    const play = h('button', { type: 'button', class: 'btn main play', 'aria-label': 'Play a game', onclick: setup }, h('span', null, 'Play', h('span', { class: 'long' }, ' a Game')))
    const easel = win({ title: `${roomName(code, solo)} - Paint`, cls: 'easel', pic: 'paint', app: `/${solo ? 'd' : 'r'}/${code}`, menu: menubar('File', 'Edit', 'View', 'Image', 'Colors', 'Help'), status: pen.status, close: () => go('/') }, wordbar, pen.kit, tray(board, cover), pen.panel, pen.colors)
    const folk = win({ title: quip('folk'), cls: 'folk', pic: 'people' }, h('div', { class: 'invite' }, share, lock, shut), people, play)
    const gab = win({ title: quip('chat'), cls: 'gab', pic: 'chat' }, lines, talk)
    if (solo) desk.show(easel)
    else desk.show(easel, folk, gab)

    if (!solo) chatlog.open(prettyCode(code), text => speak(text))
    /** `waiting` is a line of ours the server hasn't sent back yet. */
    function log(c: ChatInfo, waiting = false) {
      if (!solo && !waiting) chatlog.add(c.name, c.text)
      if (c.kind === 'correct') { const who = /^(.+) got it!$/.exec(c.text)?.[1]; if (who) c = { ...c, text: quip('got', who) } }
      const stick = lines.scrollHeight - lines.scrollTop - lines.clientHeight < 60
      const li = h('li', { class: `m-${c.kind}` }, c.name && h('b', { style: `--who:${colorOf(c.from)}` }, c.name), ' ', c.text)
      lines.append(li)
      while (lines.childElementCount > 200) lines.firstChild!.remove()
      if (stick) lines.scrollTop = lines.scrollHeight
      return li
    }

    function rename() {
      const input = h('input', { type: 'text', value: name, maxlength: String(MAX_NAME), 'aria-label': 'Your name' })
      const d = modal('Your name', 'small', h('form', { class: 'stack', onsubmit: (e: Event) => {
        e.preventDefault()
        if (input.value.trim()) { name = input.value.trim(); store.set('name', name); conn.send(packed(C.RENAME, name)); if (info) info = { ...info, players: info.players.map(p => p.id === me ? { ...p, name } : p) }; paint() }
        d.close()
      } }, h('p', null, 'Everyone in the room sees this.'), input, h('button', { type: 'submit', class: 'btn main' }, 'Save name')))
      input.select()
    }

    function remove(p: RoomInfo['players'][number]) {
      const erase = h('input', { type: 'checkbox' })
      const d = modal('Are you sure?', 'small', h('form', { class: 'stack', onsubmit: (e: Event) => {
        e.preventDefault()
        rule({ do: 'kick', id: p.id, erase: erase.checked })
        d.close()
      } }, h('h2', null, `Remove ${p.name}?`),
      h('p', null, info?.locked ? 'They leave now and can’t come back.' : 'They leave now and can’t come back in this browser. Lock the room too if you think they’ll try another way in.'),
      h('label', { class: 'row tick' }, erase, 'Also erase their recent drawing'),
      h('div', { class: 'row wrap' }, h('button', { type: 'submit', class: 'btn danger' }, `Remove ${p.name}`), h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel'))))
    }

    let setupBody: HTMLElement | null = null
    function setup() {
      setupBody = h('div', { class: 'stack' })
      const d = modal('Play a Game', 'small', spoken('p', () => quip('start')), setupBody)
      d.addEventListener('close', () => { setupBody = null })
      paintSetup()
    }
    function paintSetup() {
      if (!setupBody || !info) return
      if (info.phase !== 'lobby') { setupBody.closest('dialog')!.close(); return }
      const host = info.host === me, s = info.settings, n = info.players.filter(p => p.online).length
      const row = (label: string, options: [string, string][], value: string, set: (v: string) => void) =>
        h('fieldset', { disabled: !host }, h('legend', null, label), h('div', { class: 'choices' }, options.map(([v, t]) =>
          h('button', { type: 'button', 'aria-pressed': String(v === value), onclick: () => set(v) }, t))))
      const mode = s.mode ?? 'guess', { needs, about } = MODES[mode]
      const change = (p: object) => command({ do: 'settings', settings: { ...s, ...p } })
      fill(setupBody,
        row('Game', Object.entries(MODES).map(([k, m]) => [k, m.name]), mode, v => change({ mode: v, seconds: v === 'guess' ? 80 : v === 'battle' ? 60 : 120 })),
        h('p', { class: 'about' }, about),
        (mode === 'guess' || mode === 'battle') && row('Rounds', ROUND_CHOICES.map(r => [String(r), String(r)]), String(s.rounds), v => change({ rounds: +v })),
        row('Seconds to draw', SECOND_CHOICES.map(r => [String(r), String(r)]), String(s.seconds), v => change({ seconds: +v })),
        mode !== 'corpse' && mode !== 'phone' && row('Words', Object.entries(PACKS), s.pack, v => change({ pack: v })),
        host
          ? h('button', { type: 'button', class: 'btn main', disabled: n < needs, onclick: () => command({ do: 'start' }) }, n < needs ? `Needs ${needs - n} more ${needs - n === 1 ? 'player' : 'players'}` : `Start with ${count(n, 'player')}`)
          : h('p', { class: 'muted' }, `${nameOf(info.host)} is the host and starts the game.`))
    }

    let clock = 0, pictured = 0, stale = false
    studio.onchange = () => { stale = true }
    let counted = 0
    function paintClock() {
      const t = wordbar.querySelector<HTMLElement>('.clock')
      if (!t || !deadline) return
      const left = Math.max(0, deadline - performance.now()), secs = Math.ceil(left / 1000)
      // The last five seconds can be heard, once each.
      if (secs !== counted) { if (secs > 0 && secs <= 5 && secs < counted && (info?.phase === 'drawing' || info?.phase === 'sketch' || info?.phase === 'writing')) chime('tick'); counted = secs }
      t.textContent = String(secs)
      t.classList.toggle('soon', left < 10000 && (info?.phase === 'drawing' || info?.phase === 'sketch' || info?.phase === 'writing'))
      t.style.setProperty('--p', String(left / (info?.total || 1)))
    }

    function paint() {
      if (!info) return
      const g = info, drawing = canDraw(), playing = g.phase !== 'lobby'
      board.tool = drawing ? 'draw' : 'pan'
      board.el.classList.toggle('idle', !drawing)
      pen.off(playing && !drawing && !(g.phase === 'drawing' && g.drawer === me))
      el.dataset.phase = g.phase
      play.hidden = playing

      const host = g.host === me
      lock.hidden = !host
      shut.hidden = host || !g.locked
      const label = g.locked ? 'Unlock the room' : 'Lock the room'
      lock.setAttribute('aria-label', label)
      lock.title = label
      lock.setAttribute('aria-pressed', String(g.locked))
      lock.replaceChildren(icon(g.locked ? 'lock' : 'lock-open'))

      const mode = g.settings.mode ?? 'guess', scored = mode === 'guess' || mode === 'battle', task = secret.task
      const ranked = playing && scored ? [...g.players].sort((a, b) => b.score - a.score) : g.players
      fill(people, ranked.map(p => h('li', { class: `${p.online ? '' : 'away'} ${p.guessed ? 'got' : ''}` },
        h('i', { class: 'dot', style: `--who:${colorOf(p.id)}` }, p.id === g.drawer && g.drawer && playing ? icon('pencil') : p.guessed ? icon('check') : p.name[0]?.toUpperCase()),
        h('span', { class: 'who' }, p.name, p.id === g.host && h('span', { class: 'crown', title: 'Host' }, icon('crown'))),
        p.id === me && !playing ? iconButton('pencil', 'Change your name', rename, 'tiny') : playing && scored && h('span', { class: 'score mono' }, p.score),
        host && p.id !== me && p.id !== g.owner && iconButton('user-x', `Remove ${p.name}`, () => remove(p), 'tiny'))))

      if (g.players.length === 1 && !playing) people.append(h('li', { class: 'alone' }, drip('waiting', 64), h('p', null, `${quip('alone')} Click the room code to copy an invite link.`)))

      const word = secret.word ?? g.mask
      const letters = (w: string) => h('div', { class: 'letters', role: 'img', 'aria-label': w.includes('_') ? `${[...w].filter(c => c !== ' ').length} letters` : w }, w.split(' ').map(x => h('span', null, [...x].map(c => h('i', { class: c === '_' ? 'blank' : '' }, c === '_' ? ' ' : c)))))
      fill(wordbar, g.phase === 'drawing' && [h('span', { class: 'clock mono' }), letters(word), !secret.word && h('span', { class: 'muted mono' }, word.split(' ').map(x => x.length).join(' + '))],
        g.phase === 'choosing' && [h('span', { class: 'clock mono' }), h('span', null, g.drawer === me ? 'Pick a word' : `${nameOf(g.drawer)} is picking a word`)],
        g.phase === 'scoring' && mode === 'guess' && letters(g.mask),
        (g.phase === 'writing' || g.phase === 'vote') && [h('span', { class: 'clock mono' }), h('span', null, g.phase === 'vote' ? 'Time to vote' : 'Time to write')],
        g.phase === 'sketch' && [h('span', { class: 'clock mono' }), task?.kind === 'draw' ? [h('span', { class: 'prompt' }, 'Draw ', h('b', null, task.part !== undefined ? PARTS[task.part] : task.text)),
          h('button', { type: 'button', class: finished() ? 'btn' : 'btn main', onclick: () => { pen.finish(); studio.flush(); command({ do: 'done', on: !finished() }) } }, finished() ? 'Keep drawing' : 'Done')] : h('span', null, 'Everyone is drawing')])
      paintClock()

      say.placeholder = g.phase === 'drawing' && g.drawer !== me && !secret.word ? 'Type your guess' : quip('speak')
      paintSetup()
      paintCover(g)
      board.draw()
      // Seeing the turn come round is easy to miss when you are typing.
      if (g.phase === 'choosing' && g.drawer === me && warned !== g.round) { warned = g.round; say.blur(); cue('turn') }
      const up = g.phase === 'choosing' && g.drawer === me
      document.title = up ? 'Your turn to draw!' : `${ROOM} ${prettyCode(code)} · Acari Paint`
      const app = navigator as Navigator & { setAppBadge?: () => Promise<void>; clearAppBadge?: () => Promise<void> }
      void (up && document.hidden ? app.setAppBadge?.() : app.clearAppBadge?.())?.catch(() => {})
    }

    function paintCover(g: RoomInfo) {
      const key = g.phase === 'choosing' ? `c${g.drawer}${g.round}${secret.choices?.join()}` : g.phase === 'scoring' ? `s${g.round}${g.drawer}${g.settings.mode}` : g.phase === 'final' ? `f${g.host === me}` : g.phase === 'sketch' ? secret.task ? '' : 'watching' : g.phase === 'writing' ? secret.task && !finished() ? `w${JSON.stringify(secret.task)}` : `w${g.players.filter(p => p.online && !p.guessed).length}` : g.phase === 'vote' ? `v${secret.task?.kind}${g.round}` : g.phase === 'pass' ? 'pass' : ''
      cover.hidden = !key
      if (key === stage) return
      stage = key
      const name = MODES[g.settings.mode ?? 'guess'].name, note = (head: string, text: string) => fill(cover, h('div', { class: 'card pop' }, bar(name), h('h2', null, head), h('p', null, text)))
      if (g.phase === 'sketch') note(quip('drawing'), 'You’ll be in the next game.')
      else if (g.phase === 'pass') note('Pass it on', quip('pass'))
      else if (g.phase === 'writing') {
        const left = g.players.filter(p => p.online && !p.guessed).length
        if (secret.task?.kind === 'write' && !finished()) fill(cover, writing(secret.task, text => command({ do: 'done', on: true, text })))
        else note(`Waiting for ${count(left, 'person', 'people')}`, quip('writing'))
      } else if (g.phase === 'vote') fill(cover, ballot(g.entries, secret.task?.kind === 'vote' ? secret.task.mine : '', g.mask, id => command({ do: 'vote', id })))
      else if (g.phase === 'scoring' && g.settings.mode === 'battle') fill(cover, results(g))
      else if (g.phase === 'choosing') {
        fill(cover, secret.choices
          ? h('div', { class: 'card pop' }, bar('Draw & Guess'), h('h2', null, quip('pick')), h('div', { class: 'words' }, secret.choices.map((w, i) => h('button', { type: 'button', class: 'btn main', onclick: () => command({ do: 'choose', index: i }) }, w))))
          : h('div', { class: 'card pop' }, bar('Draw & Guess'), h('h2', null, `${nameOf(g.drawer)} is picking a word`), h('p', null, quip('ready'))))
      } else if (g.phase === 'scoring') {
        const gains = g.players.filter(p => p.gain).sort((a, b) => b.gain - a.gain)
        fill(cover, h('div', { class: 'card pop' }, bar('Round over'), h('p', { class: 'muted' }, 'The word was'), h('h2', { class: 'big' }, g.mask),
          gains.length ? h('ul', { class: 'gains' }, gains.map(p => h('li', null, p.name, h('b', { class: 'mono' }, `+${p.gain}`)))) : h('p', null, quip('missed'))))
      } else if (g.phase === 'final') podium(g)
      else cover.replaceChildren()
    }

    function podium(g: RoomInfo) {
      const next = g.host === me
        ? h('div', { class: 'row wrap' }, h('button', { type: 'button', class: 'btn main', onclick: () => command({ do: 'start' }) }, 'Play again'), h('button', { type: 'button', class: 'btn', onclick: () => command({ do: 'lobby' }) }, 'Back to free drawing'))
        : h('p', { class: 'muted' }, `${nameOf(g.host)} can start another game.`)
      if (g.settings.mode === 'phone' || g.settings.mode === 'corpse') return fill(cover, h('div', { class: 'card pop final wide' }, bar(MODES[g.settings.mode].name), album(g), next))
      const rank = [...g.players].sort((a, b) => b.score - a.score)
      const top = rank.filter(p => p.score === rank[0].score)
      const shelf = h('div', { class: 'gallery' })
      for (const d of g.gallery) {
        shelf.append(h('button', { type: 'button', class: 'print', title: `Watch ${quote(d.word)} being drawn`, onclick: () => watch(d) }, thumb(d.id), h('span', null, h('b', null, d.word), ` by ${d.artist}`)))
      }
      fill(cover, h('div', { class: 'card pop final' }, bar('Final scores'),
        h('h2', { class: 'big' }, !rank[0].score ? quip('zero') : top.length > 1 ? quip('tie') : quip('wins', rank[0].name)),
        h('ol', { class: 'gains' }, rank.map(p => h('li', null, p.name, h('b', { class: 'mono' }, p.score)))),
        g.gallery.length > 0 && [h('p', { class: 'muted' }, 'Tap a drawing to watch it again.'), shelf],
        next))
    }

    conn = connect()
    conn.meanwhile = 'Keep drawing. It’ll catch up when you’re back.'
    conn.onDown = () => studio.down()
    clock = window.setInterval(() => {
      paintClock()
      // Sent, but not a word back: the connection is dead even if the browser hasn't noticed.
      if (quiet && Date.now() - quiet > 9000) { quiet = 0; conn.cut() }
      // Keep a copy for next time, a few seconds after things settle.
      if (studio.surface.startsWith('room:') && info && studio.loaded && (stale || seen !== sheet.ops.at(-1)?.id) && Date.now() - pictured > 4000 && !document.hidden) {
        pictured = Date.now(); stale = false; seen = sheet.ops.at(-1)?.id
        void keepCopy(code, { surface: studio.surface, data: sheet.settled.pack(), info, me, at: Date.now() })
      }
    }, 200)
    let seen: number | undefined
    const keys = (e: KeyboardEvent) => pen.key(e)
    addEventListener('keydown', keys)
    const save = () => picture(sheet.view.data, sheet.view.w, sheet.view.h)
    const file = () => new Promise<Blob>(ok => save().toBlob(b => ok(b!), 'image/png'))
    shot = save
    const free = () => info?.phase === 'lobby', host = () => info?.host === me
    commands = () => [
      ...(solo ? [] : [{ name: 'Copy Invite Link', run: () => void invite() }]),
      { name: 'Save As...', run: async () => { download(await file(), `acari-paint-${prettyCode(code)}.png`) } },
      { name: 'Save to Desktop', run: async () => { await toDesktop(new File([await file()], `${roomName(code, solo)}.png`, { type: 'image/png' })) } },
      ...wallpaper(save),
      { name: 'Share Picture...', when: () => !!navigator.canShare?.({ files: [new File([], 'x.png', { type: 'image/png' })] }), run: async () => { try { await navigator.share({ files: [new File([await file()], 'acari-paint.png', { type: 'image/png' })] }) } catch { /* closed */ } } },
      ...(solo ? [] : [{ name: 'Play a Game...', run: setup, when: free }]),
      { name: 'Time-Lapse', menu: 'View', run: () => go(`/${solo ? 'd' : 'r'}/${prettyCode(code)}/replay`), when: free },
      ...(solo ? [] : [
        { name: info?.locked ? 'Unlock Room' : 'Lock Room', run: () => rule({ do: 'lock', on: !info?.locked }), when: host },
        { name: 'Change My Name...', run: rename },
        { name: 'Show Pointers', menu: 'View' as const, on: () => together.on, run: () => { together.on = !together.on; crowd.here(-1, -1, false); board.draw() } },
      ]),
      ...pen.commands(),
    ]
    const hush = coach([
      { skill: 'draw', text: 'Drag anywhere on the canvas to draw.', at: () => board.el, when: canDraw },
      { skill: 'share', text: 'Click the room code to copy an invite link.', at: () => share, when: () => !solo && free() && info?.players.length === 1 },
      { skill: 'undo', text: 'Edit, Undo takes back your own last stroke. Ctrl+Z does too.', at: () => easel.querySelector('.menubar button:nth-child(2)'), when: canDraw },
      { skill: 'tool', text: 'Click Brushes for pencils, oils, watercolor and every other brush in the studio.', at: () => pen.kit, when: canDraw },
      { skill: 'play', text: 'With two or more people you can play drawing games.', at: () => play, when: () => free() && (info?.players.length ?? 0) > 1 },
    ])
    log({ from: 0, name: '', kind: 'system', text: waiting.length ? `${quip('back')} ${count(waiting.length, 'thing')} you did offline will be sent as soon as you’re connected.` : solo ? quip('enter') : `${quip('enter')} Share the code at the top to bring people here.` })
    paint()
    const restyle = onTheme(() => { retitle(folk, quip('folk')); retitle(gab, quip('chat')); paint() })
    return () => { restyle(); crowd.stop(); clearInterval(clock); if (!solo) chatlog.close(); hush(); keepAwake(false); pen.finish(); pen.close(); studio.close(); removeEventListener('keydown', keys); conn.close(); board.destroy() }
  }

  return { el, title: `${ROOM} ${prettyCode(code)} · Acari Paint`, commands: () => commands(), picture: () => shot(), destroy: () => { gone = true; stop() } }
}
