import { randomBytes } from 'node:crypto'
import { MAX_CHAT, MAX_NAME, MAX_PLAYERS, actionClock } from '../shared/constants.ts'
import type { Reader } from '../shared/bytes.ts'
import { type ChatInfo, type GameCommand, type HostCommand, type RoomInfo, AWAY, C, CLOSE, S, frame, packed, unpacked } from '../shared/protocol.ts'
import { STROKE_WORK } from '../shared/constants.ts'
import { work } from '../shared/art/run.ts'
import { type Op, points, readOp, readPoints, readStrokeHead, writeOp, writePoints, writeStrokeHead } from '../shared/ops.ts'
import { Game, type GamePlayer } from './game.ts'
import type { LogWriter, RoomMeta } from './log.ts'
import type { Peer } from './peer.ts'
import { Sheet } from '../shared/sheet.ts'
import { type Live, Surface } from './surface.ts'

interface Player extends GamePlayer { key: string; actor: string; peer: Peer | null; ready: boolean; leftAt: number; said: number; x: number; y: number; budget: number; at: number }

const FORGET_MS = 20000
/** Action numbers older than this are forgotten. Browsers stop resending long before. */
const REMEMBER = 30 * 864000
/** Drawing actions per second one person can keep up, and how many they may send at once after being offline. */
const OPS_RATE = 150, OPS_BURST = 600
const clean = (s: unknown, max: number) =>
  (typeof s === 'string' ? s : '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, max)

export class Room {
  readonly code: string
  private players: Player[] = []
  private meta: RoomMeta
  private saveMeta: (m: RoomMeta) => Promise<void>
  private saving: Promise<void> = Promise.resolve()
  /** Every seat each person has held here, so removing someone can take all their drawing with them. */
  private seats = new Map<string, Set<string>>()
  /** The latest action handled for each seat. Anything at or below it is a resend. */
  private tops: Map<string, number>
  private free: Surface
  private round: Surface | null = null
  /** The sheets of a game where everyone draws at once, by player. */
  private desks = new Map<number, Surface>()
  private game: Game
  private gallery: RoomInfo['gallery'] = []
  private nextId = 1
  private host = 0
  private sweep: NodeJS.Timeout
  emptySince = Date.now()

  constructor(code: string, log: LogWriter, free: Surface, meta: RoomMeta, saveMeta: (m: RoomMeta) => Promise<void>) {
    this.code = code
    this.meta = meta
    this.saveMeta = saveMeta
    this.free = free
    this.tops = new Map(Object.entries(meta.tops ?? {}))
    for (const [seat, cid] of free.tops) this.handled(seat, cid)
    const blank = () => new Surface(`round:${randomBytes(9).toString('base64url')}`, log)
    this.game = new Game({
      players: () => this.players,
      now: Date.now,
      after: (ms, fn) => { const t = setTimeout(fn, ms); return () => clearTimeout(t) },
      random: Math.random,
      changed: () => this.changed(),
      secret: (id, s) => this.players.find(p => p.id === id)?.peer?.send(packed(S.SECRET, s)),
      say: (text, kind, to) => this.say({ from: 0, name: '', text, kind }, p => !to || p.id === to),
      newDrawing: () => { this.endAll(this.surface); this.round = blank(); this.resurface() },
      deal: ids => { for (const id of ids) this.desks.set(id, blank()); this.resurface() },
      collect: () => {
        const out = new Map<number, string>()
        for (const [id, s] of this.desks) { this.endAll(s); if (s.ops.length) out.set(id, s.stream.slice(6)) }
        this.desks.clear()
        this.resurface()
        return out
      },
      keep: d => { this.gallery = [...this.gallery, d].slice(-48) },
      finishDrawing: (word, artist) => {
        this.endAll(this.surface)
        if (this.round?.seq) this.gallery = [...this.gallery, { id: this.round.stream.slice(6), word, artist }].slice(-24)
      },
      backToRoom: () => { this.round = null; this.gallery = []; this.resurface() },
    })
    this.sweep = setInterval(() => this.forget(), 5000)
  }

  private handled(seat: string, cid: number) { this.tops.set(seat, Math.max(cid, this.tops.get(seat) ?? 0)) }
  private ack(p: Player) { p.peer?.send(frame(S.ACK).u32(this.tops.get(p.key) ?? 0).done()) }
  private get surface() { return this.round ?? this.free }
  private on(p: Player) { return this.desks.get(p.id) ?? this.surface }
  get online() { return this.players.filter(p => p.peer) }
  /** Tells everyone looking at one sheet. */
  private broadcast(f: Uint8Array, s: Surface, except?: Player) {
    for (const p of this.players) if (p.ready && p !== except && this.on(p) === s) p.peer?.send(f)
  }
  private say(c: ChatInfo, to: (p: Player) => boolean = () => true) {
    const f = packed(S.CHAT, c)
    for (const p of this.players) if (to(p)) p.peer?.send(f)
  }

  private changed() {
    const g = this.game
    const info: RoomInfo = {
      code: this.code, host: this.host, owner: this.players.find(p => p.actor === this.meta.owner)?.id ?? 0, locked: this.meta.locked, settings: g.settings, phase: g.phase, left: g.left, total: g.total,
      round: g.round, drawer: g.drawer, mask: g.mask, gallery: this.gallery, books: g.phase === 'final' ? g.party.books : [], entries: g.party.shown,
      players: this.players.map(({ id, name, score, online, guessed, gain }) => ({ id, name, score, online, guessed, gain })),
    }
    const f = packed(S.ROOM, info)
    for (const p of this.players) p.peer?.send(f)
  }

  /** Sends the current sheet. A client hears no drawing until its snapshot is out, so nothing arrives twice or early. */
  private async sendSurface(p: Player) {
    p.ready = false
    const peer = p.peer
    for (;;) {
      const s = this.on(p)
      const f = await s.snapshot()
      if (p.peer !== peer || !peer) return
      if (s !== this.on(p)) continue
      this.ack(p)
      peer.send(f)
      p.ready = true
      return
    }
  }
  private resurface() { for (const p of this.online) void this.sendSurface(p) }

  join(peer: Peer, key: string, rawName: unknown): boolean {
    const { meta } = this, actor = peer.actor
    if (meta.banned.includes(actor)) { peer.close(CLOSE.KICKED, 'removed'); return false }
    if (meta.locked && actor !== meta.owner && !meta.members.includes(actor)) { peer.close(CLOSE.LOCKED, 'locked'); return false }
    let p = this.players.find(q => q.key === key)
    if (!p && this.online.length >= MAX_PLAYERS) {
      peer.close(CLOSE.FULL, 'full')
      return false
    }
    const name = clean(rawName, MAX_NAME) || 'Guest'
    if (p) {
      const old = p.peer
      if (old) { this.dropStrokes(p); old.close(CLOSE.REPLACED, 'replaced') }
      p.name = name
    } else {
      p = { id: this.nextId++, key, actor, name, score: 0, online: true, guessed: false, gain: 0, peer: null, ready: false, leftAt: 0, said: 0, x: AWAY, y: AWAY, budget: OPS_BURST, at: Date.now() }
      this.players.push(p)
    }
    p.peer = peer
    p.online = true
    let seats = this.seats.get(actor)
    if (!seats) this.seats.set(actor, seats = new Set())
    seats.add(key)
    if (!meta.owner) { meta.owner = actor; this.persist() }
    const host = this.players.find(q => q.id === this.host && q.online)
    // The owner takes the chair back on return, so whoever minded it can't turn the room against them.
    if (!host || (actor === meta.owner && host.actor !== actor)) this.host = p.id
    peer.send(packed(S.WELCOME, { id: p.id }))
    void this.sendSurface(p)
    this.changed()
    this.game.resend(p.id)
    return true
  }

  private persist() {
    const old = actionClock() - REMEMBER
    this.meta.tops = Object.fromEntries([...this.tops].filter(([, cid]) => cid > old))
    const copy = structuredClone(this.meta)
    this.saving = this.saving.then(() => this.saveMeta(copy)).catch(e => console.error('Room settings not saved:', e.message))
  }
  private system(text: string) { this.say({ from: 0, name: '', text, kind: 'system' }) }

  private lock(on: boolean) {
    if (on === this.meta.locked) return
    this.meta.locked = on
    this.meta.members = on ? [...new Set(this.players.map(p => p.actor))] : []
    this.persist()
    this.system(on ? 'The room is locked. Nobody new can come in.' : 'The room is unlocked.')
    this.changed()
  }

  /** Removes a person, not just a tab: every seat they hold goes, and they can't come back in this browser. */
  private kick(id: number, erase: boolean) {
    const target = this.players.find(q => q.id === id)
    const host = this.players.find(q => q.id === this.host)
    if (!target || !host) return
    if (target.actor === this.meta.owner || target.actor === host.actor) {
      host.peer?.send(packed(S.CHAT, { from: 0, name: '', kind: 'system', text: target.actor === host.actor ? 'That is you, in another tab.' : 'The person who opened the room can’t be removed.' }))
      return
    }
    const { actor, name } = target
    if (!this.meta.banned.includes(actor)) this.meta.banned.push(actor)
    this.meta.members = this.meta.members.filter(a => a !== actor)
    this.persist()
    const out = this.players.filter(q => q.actor === actor)
    for (const q of out) this.dropStrokes(q)
    this.players = this.players.filter(q => q.actor !== actor)
    for (const q of out) q.peer?.close(CLOSE.KICKED, 'removed')
    if (erase) {
      const authors = this.seats.get(actor)!
      const gone = this.surface.undoAll(authors)
      if (gone.length) { const w = frame(S.UNDO).u16(0); for (const g of gone) w.u32(g); this.broadcast(w.done(), this.surface) }
      if (this.round) this.free.undoAll(authors)
    }
    this.system(`${name} was removed.`)
    for (const q of out) this.game.playerLeft(q.id, 0)
    this.changed()
  }

  leave(peer: Peer) {
    const p = this.players.find(q => q.peer === peer)
    if (!p) return
    this.dropStrokes(p)
    p.peer = null
    p.online = p.ready = false
    p.x = p.y = AWAY
    this.moved.add(p)
    this.mingling ??= setTimeout(() => this.mingle(), 50)
    p.leftAt = Date.now()
    if (p.id === this.host) this.host = this.online[0]?.id ?? this.host
    if (!this.online.length) this.emptySince = Date.now()
    this.game.playerLeft(p.id)
    this.changed()
  }
  private forget() {
    if (this.game.phase !== 'lobby') return
    const keep = this.players.filter(p => p.peer || Date.now() - p.leftAt < FORGET_MS)
    if (keep.length === this.players.length) return
    this.players = keep
    this.changed()
  }

  /** Pointers are shown while people paint together. In a game they could give things away. */
  private moved = new Set<Player>()
  private mingling: NodeJS.Timeout | null = null
  private mingle() {
    const w = frame(S.AT), n = this.moved.size
    for (const p of this.moved) w.u16(p.id).u16(p.x).u16(p.y)
    this.moved.clear()
    this.mingling = null
    if (n && this.game.phase === 'lobby') this.broadcast(w.done(), this.surface)
  }
  private canDraw(p: Player) {
    return this.game.phase === 'lobby' || (this.game.phase === 'drawing' && p.id === this.game.drawer) || (this.desks.has(p.id) && this.game.party.mayDraw(p.id))
  }
  /** An unfinished stroke goes with its connection. Its artist still has it, and sends it whole on return. */
  private dropStrokes(p: Player) {
    const s = this.on(p)
    for (const l of [...s.live.values()]) if (l.pid === p.id) {
      s.live.delete(Sheet.key(l.pid, l.cid))
      this.broadcast(frame(S.DROP).u16(l.pid).u32(l.cid).done(), s, p)
    }
  }
  private endAll(s: Surface) { for (const l of [...s.live.values()]) this.endStroke(l, s) }
  private endStroke(l: Live, s: Surface) {
    if (!s.live.delete(Sheet.key(l.pid, l.cid))) return
    l.stroke.ms = Math.min(60000, Date.now() - l.since)
    const id = s.commit(l.by, l.cid, l.stroke)
    this.broadcast(frame(S.COMMIT).u16(l.pid).u32(l.cid).u32(id).varint(l.stroke.ms).done(), s)
    this.handled(l.by, l.cid)
    const p = this.players.find(q => q.id === l.pid)
    if (p) this.ack(p)
    this.compact(s)
  }
  private compact(s: Surface) {
    const n = s.compact()
    if (n) this.broadcast(frame(S.COMPACT).varint(n).done(), s)
  }

  /** Throws RangeError on malformed input; the caller disconnects the sender. */
  handle(peer: Peer, op: number, r: Reader) {
    const p = this.players.find(q => q.peer === peer)
    if (!p) return
    const s = this.on(p)
    switch (op) {
      case C.BEGIN: {
        const cid = r.u32()
        const stroke = readStrokeHead(r)
        const key = Sheet.key(p.id, cid)
        const mine = [...s.live.values()].filter(l => l.pid === p.id).length
        if (!this.canDraw(p) || !p.ready || cid <= (this.tops.get(p.key) ?? 0) || s.live.has(key) || mine >= 10) {
          // Not handled, so the artist's browser sends it again whole and C.OP decides.
          return peer.send(frame(S.DROP).u16(p.id).u32(cid).done())
        }
        s.live.set(key, { pid: p.id, cid, by: p.key, since: Date.now(), stroke })
        return this.broadcast(writeStrokeHead(frame(S.BEGIN).u16(p.id).u32(cid), stroke).done(), s, p)
      }
      case C.POINTS: {
        const cid = r.u32()
        const l = s.live.get(Sheet.key(p.id, cid))
        if (!l) return
        const from = points(l.stroke)
        readPoints(r, l.stroke)
        if (l.stroke.kind === 'brush' && (l.work = (l.work ?? 0) + work(l.stroke, from)) > STROKE_WORK * 2) throw new RangeError('stroke too heavy')
        return this.broadcast(writePoints(frame(S.POINTS).u16(p.id).u32(cid), l.stroke, from).done(), s, p)
      }
      case C.END: {
        const l = s.live.get(Sheet.key(p.id, r.u32()))
        if (l) this.endStroke(l, s)
        return
      }
      case C.OP: {
        // Whole actions: fills, clears, undos, and anything drawn while the connection was down.
        while (r.left) {
          const cid = r.u32(), op = readOp(r)
          this.spend(p)
          if (op.kind === 'brush' && work(op) > STROKE_WORK * 2) throw new RangeError('stroke too heavy')
          if (cid <= (this.tops.get(p.key) ?? 0)) continue
          this.handled(p.key, cid)
          if (!this.canDraw(p)) continue
          // Typing the answer onto the sheet isn't drawing it.
          if ((op.kind === 'stamp' || op.kind === 'sticker') && this.game.phase !== 'lobby') continue
          if (op.kind === 'undo') {
            const id = s.undo(p.key, cid, op.target)
            if (id !== null) this.broadcast(frame(S.UNDO).u16(p.id).u32(id).done(), s)
          } else this.commit(p, cid, op)
        }
        return this.ack(p)
      }
      case C.AT: {
        p.x = r.u16(); p.y = r.u16()
        this.moved.add(p)
        this.mingling ??= setTimeout(() => this.mingle(), 50)
        return
      }
      case C.CHAT: return this.chat(p, unpacked(r) as { n?: unknown; text?: unknown } | null)
      case C.RENAME: {
        p.name = clean(unpacked(r), MAX_NAME) || p.name
        return this.changed()
      }
      case C.HOST: {
        const cmd = unpacked(r) as HostCommand | null
        if (p.id !== this.host) return
        if (cmd?.do === 'lock') this.lock(!!cmd.on)
        else if (cmd?.do === 'kick') this.kick(Number(cmd.id), !!cmd.erase)
        return
      }
      case C.GAME: {
        const cmd = unpacked(r) as GameCommand | null
        if (cmd?.do === 'done') return this.game.party.done(p.id, !!cmd.on, clean(cmd.text, MAX_CHAT))
        if (cmd?.do === 'vote') return this.game.party.vote(p.id, String(cmd.id))
        if (cmd?.do === 'choose') return this.game.choose(p.id, Number(cmd.index))
        if (p.id !== this.host) return
        if (cmd?.do === 'settings') this.game.configure(cmd.settings)
        else if (cmd?.do === 'start') { this.gallery = []; this.game.start() }
        else if (cmd?.do === 'lobby') this.game.lobby()
      }
    }
  }
  /** Fills are cheap to send but not to paint, so actions have their own limit. */
  private spend(p: Player) {
    const now = Date.now()
    p.budget = Math.min(OPS_BURST, p.budget + ((now - p.at) / 1000) * OPS_RATE) - 1
    p.at = now
    if (p.budget < 0) throw new RangeError('too many actions')
  }
  private commit(p: Player, cid: number, op: Op) {
    const s = this.on(p), id = s.commit(p.key, cid, op)
    this.broadcast(writeOp(frame(S.OP).u16(p.id).u32(cid).u32(id), op).done(), s)
    this.compact(s)
  }

  /** Messages are numbered too, so one resent after a dropout isn't said twice. */
  private chat(p: Player, m: { n?: unknown; text?: unknown } | null) {
    const text = clean(m?.text, MAX_CHAT), n = Number(m?.n) >>> 0
    const seen = () => p.peer?.send(frame(S.SEEN).u32(n).done())
    if (!text || n <= p.said) return seen()
    p.said = n
    if (this.game.guess(p.id, text)) return seen()
    const inside = this.game.knows(p.id)
    this.say({ from: p.id, name: p.name, text, kind: inside ? 'inside' : 'chat' }, q => !inside || this.game.knows(q.id))
    seen()
  }

  /** Saves the drawing and lets go of everyone. */
  async close() {
    clearInterval(this.sweep)
    this.game.stopTimers()
    for (const p of this.online) { this.dropStrokes(p); p.peer!.close(1012, 'restarting') }
    if (this.tops.size) this.persist()
    await this.saving
    await this.free.checkpoint()
  }
}
