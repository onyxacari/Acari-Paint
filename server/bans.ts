import { createHmac, randomBytes } from 'node:crypto'
import type { LogWriter } from './log.ts'

const STREAM = 'bans', KNOWN = 20000
export interface Ban { id: string; painter: string; ts: number; /** When it ends, or 0 for never. */ until: number; /** Whether their internet connection is blocked too. */ near: boolean; place?: string }
type Entry = { do: 'ban'; ban: Ban } | { do: 'place'; id: string; place: string } | { do: 'lift'; id: string }

/**
 * People moderators have stopped from painting. Like groups, every change is a record in the log, so any number of
 * servers agree. Addresses are only ever written down scrambled, and only for someone whose connection was blocked.
 */
export class Bans {
  private log: LogWriter
  private secret: string
  private all = new Map<string, Ban>()
  /** Where recent painters painted from, forgotten when the server stops. */
  private known = new Map<string, string>()
  private at = 0
  private timer: NodeJS.Timeout
  /** `alone` is for a single server, which has nobody else's news to read. */
  constructor(log: LogWriter, secret: string, everyMs = 5000, alone = false) {
    this.log = log
    this.secret = secret
    this.timer = setInterval(() => { if (!alone || this.owing().length) void this.catchUp().catch(e => console.error('Bans:', e.message)) }, everyMs)
  }
  stop() { clearInterval(this.timer) }
  private scramble(ip: string) { return createHmac('sha256', this.secret).update(`place:${ip}`).digest('base64url').slice(0, 16) }

  /** Reads what's new, including what other servers wrote. */
  async catchUp() {
    const { last } = await this.log.store.range(STREAM)
    if (last > this.at) for (const e of await this.log.store.read(STREAM, this.at, last)) if (e.seq > this.at) {
      this.at = e.seq
      const n = JSON.parse(Buffer.from(e.data).toString()) as Entry
      if (n.do === 'ban') this.all.set(n.ban.id, n.ban)
      else if (n.do === 'lift') this.all.delete(n.id)
      else { const b = this.all.get(n.id); if (b) b.place ??= n.place }
    }
    // The moderator may be on another server than the painter. Whichever server knows the address fills it in.
    for (const b of this.owing()) { b.place = this.known.get(b.painter)!; await this.append({ do: 'place', id: b.id, place: b.place }) }
  }
  /** Bans still missing an address this server knows. */
  private owing() { return this.live().filter(b => b.near && !b.place && this.known.has(b.painter)) }
  private live() { const now = Date.now(); return [...this.all.values()].filter(b => !b.until || b.until > now) }
  /** The store ignores a sequence number that is taken, so check ours went in. */
  private async append(x: Entry) {
    const data = new Uint8Array(Buffer.from(JSON.stringify(x))), mark = randomBytes(6).toString('base64url')
    for (;;) {
      const seq = (await this.log.store.range(STREAM)).last + 1
      await this.log.store.append([{ stream: STREAM, seq, ts: Date.now(), actor: mark, data }])
      if ((await this.log.store.read(STREAM, seq - 1, seq))[0]?.actor === mark) return
    }
  }

  /** How long until this person may paint again, in ms: 0 if they may now, Infinity if never. */
  left(painter: string, ip: string) {
    const place = this.scramble(ip), now = Date.now()
    this.known.delete(painter)
    this.known.set(painter, place)
    if (this.known.size > KNOWN) this.known.delete(this.known.keys().next().value!)
    let most = 0
    for (const b of this.all.values()) if (b.painter === painter || b.place === place) most = Math.max(most, b.until ? b.until - now : Infinity)
    return most
  }
  /** `ms` is how long for, or 0 for good. */
  async add(painter: string, ms: number, near: boolean) {
    await this.catchUp()
    // A new ban replaces the old one, so there's one to lift.
    for (const b of this.live()) if (b.painter === painter) await this.append({ do: 'lift', id: b.id })
    const now = Date.now()
    await this.append({ do: 'ban', ban: { id: randomBytes(6).toString('base64url'), painter, ts: now, until: ms ? now + ms : 0, near } })
    await this.catchUp()
  }
  async lift(id: string) { await this.catchUp(); if (!this.all.has(id)) return false; await this.append({ do: 'lift', id }); await this.catchUp(); return true }
  async list() { await this.catchUp(); return this.live().map(({ place, ...b }) => ({ ...b, near: !!place })).sort((a, b) => b.ts - a.ts) }
}
