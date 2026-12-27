import { randomInt } from 'node:crypto'
import type { Redis } from 'ioredis'
import { CODE_ALPHABET, CODE_LENGTH } from '../shared/constants.ts'
import { Reader } from '../shared/bytes.ts'
import { type LogWriter, openRoom } from './log.ts'
import type { Peer } from './peer.ts'
import { Room } from './room.ts'
import { Surface } from './surface.ts'

/** What a socket holds after joining a room, whether the room runs here or on another server. */
export interface Seat { frame(data: Uint8Array): void; leave(): void }

const IDLE_MS = 60000
const LEASE_MS = 15000
/** Bridge messages: kind, sender's id, connection number, payload. */
const K = { OPEN: 0, FRAME: 1, LEAVE: 2, SEND: 3, CLOSED: 4 }
const HEAD = 13

/**
 * Each room lives on exactly one server, which holds a Redis lease on it. Sockets that land on a
 * different server are relayed over pub/sub, so room logic never has to think about clustering.
 */
export class Rooms {
  private rooms = new Map<string, Promise<Room | null>>()
  private log: LogWriter
  private redis: Redis | null
  private instance: string
  private timers: NodeJS.Timeout[] = []
  private guests = new Map<string, { peer: Peer; room: Room }>()
  private away = new Map<number, { peer: Peer; owner: string; code: string }>()
  private nextConn = 1
  private closing = false

  constructor(log: LogWriter, redis: Redis | null, sub: Redis | null, instance: string) {
    this.log = log
    this.redis = redis
    this.instance = instance
    this.timers.push(setInterval(() => void this.tidy().catch(e => console.error('Room upkeep failed:', e.message)), 5000))
    if (sub) {
      sub.on('messageBuffer', (ch: Buffer, msg: Buffer) => { if (String(ch) === `inst:${instance}`) void this.relay(msg) })
      void sub.subscribe(`inst:${instance}`)
    }
  }

  /** Whether someone may see this room's history. Joining is checked by the room itself. */
  async mayView(code: string, actor: string) {
    const m = await this.log.store.roomMeta(code)
    return !m.banned.includes(actor) && (!m.locked || m.owner === actor || m.members.includes(actor))
  }

  /** `owner` is empty for a visitor without a session yet; the first person in then becomes the owner. */
  async create(owner: string): Promise<string> {
    for (;;) {
      const code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')
      if (!(await this.log.store.createRoom(code))) continue
      if (owner) await this.log.store.saveRoomMeta(code, { ...openRoom(), owner })
      return code
    }
  }

  private async owner(code: string): Promise<string> {
    if (!this.redis) return this.instance
    if (await this.redis.set(`owner:${code}`, this.instance, 'PX', LEASE_MS, 'NX')) return this.instance
    return (await this.redis.get(`owner:${code}`)) ?? this.owner(code)
  }

  private local(code: string): Promise<Room | null> {
    let r = this.rooms.get(code)
    if (!r) {
      r = (async () => (await this.log.store.roomExists(code))
        ? new Room(code, this.log, await Surface.load(`room:${code}`, this.log), await this.log.store.roomMeta(code), m => this.log.store.saveRoomMeta(code, m))
        : null)()
      this.rooms.set(code, r)
      r.then(room => { if (!room) this.rooms.delete(code) }, () => this.rooms.delete(code))
    }
    return r
  }

  /** Null when there is no such room. */
  async join(peer: Peer, code: string, key: string, name: string): Promise<Seat | null> {
    if (this.closing || !(await this.log.store.roomExists(code))) return null
    const owner = await this.owner(code)
    if (owner === this.instance) {
      const room = await this.local(code)
      if (!room || peer.closed || !room.join(peer, key, name)) return null
      return {
        frame: data => room.handle(peer, data[0], new Reader(data.subarray(1))),
        leave: () => room.leave(peer),
      }
    }
    const conn = this.nextConn++
    this.away.set(conn, { peer, owner, code })
    this.post(owner, K.OPEN, conn, Buffer.from(JSON.stringify({ code, key, name, uid: peer.uid, actor: peer.actor, ip: peer.ip })))
    return {
      frame: data => this.post(owner, K.FRAME, conn, data),
      leave: () => { if (this.away.delete(conn)) this.post(owner, K.LEAVE, conn) },
    }
  }

  private post(to: string, kind: number, conn: number, body: Uint8Array = new Uint8Array()) {
    const b = Buffer.alloc(HEAD + body.length)
    b[0] = kind
    b.write(this.instance, 1, 8, 'latin1')
    b.writeUInt32LE(conn, 9)
    b.set(body, HEAD)
    void this.redis!.publish(`inst:${to}`, b).catch(e => console.error('Bridge publish failed:', e.message))
  }

  private async relay(msg: Buffer) {
    const kind = msg[0], from = msg.toString('latin1', 1, 9), conn = msg.readUInt32LE(9)
    const body = new Uint8Array(msg.subarray(HEAD))
    if (kind === K.SEND) return this.away.get(conn)?.peer.send(body)
    if (kind === K.CLOSED) {
      const a = this.away.get(conn)
      this.away.delete(conn)
      return a?.peer.close(body.length ? Buffer.from(body).readUInt16LE() : 1012)
    }
    const id = `${from}:${conn}`
    if (kind === K.OPEN) {
      const o = JSON.parse(Buffer.from(body).toString())
      let closed = false
      const peer: Peer = {
        uid: o.uid, actor: o.actor, ip: o.ip,
        get closed() { return closed },
        send: f => this.post(from, K.SEND, conn, f),
        close: (code = 1000) => {
          if (closed) return
          closed = true
          const b = Buffer.alloc(2)
          b.writeUInt16LE(code)
          this.post(from, K.CLOSED, conn, b)
          const g = this.guests.get(id)
          this.guests.delete(id)
          g?.room.leave(peer)
        },
      }
      const room = await this.local(o.code)
      if (!room) return peer.close(4004)
      if (room.join(peer, o.key, o.name)) this.guests.set(id, { peer, room })
      return
    }
    const g = this.guests.get(id)
    if (!g) return
    if (kind === K.LEAVE) { this.guests.delete(id); return g.room.leave(g.peer) }
    try {
      g.room.handle(g.peer, body[0], new Reader(body.subarray(1)))
    } catch { g.peer.close(1008) }
  }

  private async tidy() {
    for (const [code, r] of this.rooms) {
      const room = await r.catch(() => null)
      if (!room) continue
      if (!room.online.length && Date.now() - room.emptySince > IDLE_MS) {
        this.rooms.delete(code)
        await room.close()
        await this.release(code)
      } else if (this.redis) {
        const holder = await this.redis.get(`owner:${code}`)
        if (holder === null || holder === this.instance) await this.redis.set(`owner:${code}`, this.instance, 'PX', LEASE_MS)
        else { this.rooms.delete(code); await room.close() }
      }
    }
    // If the server running a room dies, its lease lapses: hang up so the browser reconnects to a new owner.
    for (const [conn, a] of this.away) {
      if ((await this.redis!.get(`owner:${a.code}`)) === a.owner) continue
      this.away.delete(conn)
      a.peer.close(1012)
    }
  }
  private async release(code: string) {
    if (this.redis && (await this.redis.get(`owner:${code}`)) === this.instance) await this.redis.del(`owner:${code}`)
  }

  async close() {
    this.closing = true
    this.timers.forEach(clearInterval)
    await Promise.all([...this.rooms].map(async ([code, r]) => { await (await r.catch(() => null))?.close(); await this.release(code) }))
  }
}
