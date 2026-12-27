import { PALETTE, PLAZA_SIZE, SEGMENT } from '../shared/constants.ts'
import { Reader, Writer } from '../shared/bytes.ts'
import { AWAY, S, frame } from '../shared/protocol.ts'
import type { HotStore, Restore } from './hot.ts'
import type { LogWriter } from './log.ts'
import type { Peer } from './peer.ts'
import { unzip, zip } from './zip.ts'

const BATCH_MS = 100
const STREAM = 'plaza'
/** Pointers sent to one person at a time. In a bigger crowd they see the ones nearest to them. */
const CROWD = 40, IDLE_MS = 60000
interface Spot { id: number; name: number; x: number; y: number; at: number }

export class Plaza {
  readonly data = new Uint8Array(PLAZA_SIZE * PLAZA_SIZE)
  seq = 0
  private peers = new Set<Peer>()
  private pending = new Writer(256)
  private pendingCount = 0
  private snapshot: { seq: number; frame: Promise<Uint8Array> } | null = null
  private timers: NodeJS.Timeout[] = []
  private lastOnline = -1
  /** Offsets and colours of the latest placements, as flat seq, offset, colour triples. */
  private recent: number[] = []
  /** Where everyone here is pointing, and those on other servers. Names are made up afresh each time a server starts. */
  private mine = new Map<Peer, Spot>()
  private spots = new Map<number, Spot>()
  private moved = new Set<number>()
  /** How many people are in the Plaza right now, through this server. */
  get here() { return this.peers.size }
  private salt = Math.floor(Math.random() * 1e6)
  private hot: HotStore
  private log: LogWriter
  private cooldownMs: number
  private painted: (who: string, x: number, y: number, was: number, now: number) => void
  /** How long someone is still stopped from painting, in ms. */
  private barred: (p: Peer) => number
  constructor(hot: HotStore, log: LogWriter, cooldownMs: number, painted: Plaza['painted'] = () => {}, barred: Plaza['barred'] = () => 0) { this.painted = painted; this.barred = barred; this.hot = hot; this.log = log; this.cooldownMs = cooldownMs }

  async start() {
    const store = this.log.store
    const { last } = await store.range(STREAM)
    const cp = await store.checkpointBefore(STREAM, last)
    const data = new Uint8Array(this.data.length)
    if (cp) data.set(await unzip(cp.data))
    for (const e of await store.read(STREAM, cp?.seq ?? 0, last)) {
      const p = decodePixel(e.data)
      data[p.y * PLAZA_SIZE + p.x] = p.color
    }
    const grid = await this.hot.start({ data, seq: last }, (...a) => this.applied(...a), l => { for (const [id, name, x, y] of l) this.point({ id, name, x, y, at: Date.now() }) })
    this.data.set(grid.data)
    this.seq = Math.max(this.seq, grid.seq)
    this.timers.push(setInterval(() => { this.flush(); this.mingle() }, BATCH_MS), setInterval(() => { this.announce(); this.tidy() }, 2000))
  }
  stop() { this.timers.forEach(clearInterval) }

  async join(peer: Peer) {
    const wait = await this.hot.wait(peer.uid)
    // A rollback can write thousands of pixels while a snapshot is being zipped. Don't hand out one that far behind.
    let snap = await this.currentSnapshot()
    while (snap.seq + 3000 <= this.seq) snap = await this.currentSnapshot()
    if (peer.closed) return
    // The cached snapshot may trail the live grid; replaying the gap is safe because placements are idempotent.
    peer.send(snap.frame)
    if (snap.seq < this.seq) peer.send(this.since(snap.seq))
    this.peers.add(peer)
    let name = this.salt
    for (const c of peer.actor) name = (name * 31 + c.charCodeAt(0)) % 65521
    const me: Spot = { id: 1 + Math.floor(Math.random() * 4e9), name, x: AWAY, y: AWAY, at: 0 }
    this.mine.set(peer, me)
    peer.send(frame(S.YOU).u32(me.id).u16(name).done())
    const here = [...this.spots.values()].slice(-CROWD)
    if (here.length) peer.send(crowd(here))
    peer.send(new Writer().u8(S.PLACED).u8(2).u32(wait).u16(0).u16(0).u8(0).done())
    this.announce()
  }
  leave(peer: Peer) {
    this.peers.delete(peer)
    const me = this.mine.get(peer)
    this.mine.delete(peer)
    if (me && me.x !== AWAY) this.point({ ...me, x: AWAY, y: AWAY })
  }

  /** Somebody moved their pointer. Only the latest place counts, sent with the next batch. */
  handleAt(peer: Peer, r: Reader) {
    const x = r.u16(), y = r.u16(), me = this.mine.get(peer)
    if (x !== AWAY && (x >= PLAZA_SIZE * 8 || y >= PLAZA_SIZE * 8)) throw new RangeError('bad place')
    if (!me) return
    me.x = x; me.y = x === AWAY ? AWAY : y; me.at = Date.now()
    this.point(me)
  }
  private point(s: Spot) {
    if (s.x === AWAY) this.spots.delete(s.id); else this.spots.set(s.id, s)
    this.moved.add(s.id)
  }
  private mingle() {
    if (!this.moved.size) return
    const l = [...this.moved].map(id => this.spots.get(id) ?? { id, name: 0, x: AWAY, y: AWAY, at: 0 }), here = new Set([...this.mine.values()].map(s => s.id))
    this.moved.clear()
    const ours = l.filter(s => here.has(s.id) || s.x === AWAY)
    if (ours.length) this.hot.point?.(ours.map(s => [s.id, s.name, s.x, s.y]))
    if (l.length <= CROWD) { const f = crowd(l); for (const p of this.peers) p.send(f); return }
    const gone = l.filter(s => s.x === AWAY).slice(0, 400), on = l.filter(s => s.x !== AWAY)
    for (const p of this.peers) {
      const me = this.mine.get(p), x = me && me.x !== AWAY ? me.x : PLAZA_SIZE * 4, y = me && me.x !== AWAY ? me.y : PLAZA_SIZE * 4
      p.send(crowd([...gone, ...on.map(s => [Math.abs(s.x - x) + Math.abs(s.y - y), s] as const).sort((a, b) => a[0] - b[0]).slice(0, CROWD).map(s => s[1])]))
    }
  }
  /** A pointer nobody has touched for a while is put away. */
  private tidy() { const old = Date.now() - IDLE_MS; for (const s of [...this.spots.values()]) if (s.at < old) this.point({ ...s, x: AWAY, y: AWAY }) }

  async handlePixel(peer: Peer, r: Reader) {
    const x = r.u16(), y = r.u16(), color = r.u8()
    if (x >= PLAZA_SIZE || y >= PLAZA_SIZE || color >= PALETTE.length) throw new RangeError('bad pixel')
    const offset = y * PLAZA_SIZE + x, stopped = this.barred(peer)
    if (stopped) return peer.send(new Writer().u8(S.PLACED).u8(3).u32(Math.min(4294967295, stopped)).u16(x).u16(y).u8(this.data[offset]).done())
    const was = this.data[offset], res = await this.hot.place(peer.uid, peer.ip, offset, color)
    if (res.ok) {
      this.record(res.seq, peer.actor, x, y, color)
      this.painted(peer.actor, x, y, was, color)
      peer.send(new Writer().u8(S.PLACED).u8(1).u32(this.cooldownMs).u16(x).u16(y).u8(color).done())
    } else {
      peer.send(new Writer().u8(S.PLACED).u8(0).u32(res.wait).u16(x).u16(y).u8(this.data[offset]).done())
    }
  }

  /** Writes a rollback through the same path as any other pixel, so everyone sees it and history keeps it. */
  async restore(cells: Restore[], actor: string) {
    let done = 0
    for (let i = 0; i < cells.length; i += 500) {
      const part = cells.slice(i, i + 500)
      const seqs = await this.hot.restore(part)
      seqs.forEach((seq, k) => {
        if (!seq) return
        done++
        this.record(seq, actor, part[k].offset % PLAZA_SIZE, Math.floor(part[k].offset / PLAZA_SIZE), part[k].color)
      })
      // Paced so sockets, other painters and snapshots for newcomers all keep up.
      await new Promise(r => setTimeout(r, 20))
    }
    await this.log.flush()
    return done
  }

  private record(seq: number, actor: string, x: number, y: number, color: number) {
    this.log.add({ stream: STREAM, seq, ts: Date.now(), actor, data: encodePixel(x, y, color) })
  }

  /** Called for every accepted placement on any server, in sequence order. */
  private applied(seq: number, offset: number, color: number, mine: boolean) {
    this.data[offset] = color
    this.seq = seq
    this.pending.u16(offset % PLAZA_SIZE).u16(Math.floor(offset / PLAZA_SIZE)).u8(color)
    this.recent.push(seq, offset, color)
    if (this.recent.length > 30000) this.recent.splice(0, 15000)
    this.pendingCount++
    if (mine && seq % SEGMENT === 0) {
      const copy = this.data.slice()
      void zip(copy).then(d => this.log.store.saveCheckpoint(STREAM, { seq, data: d })).catch(e => console.error('Checkpoint failed:', e.message))
    }
  }

  private flush() {
    if (!this.pendingCount) return
    const f = frame(S.PIXELS).bytes(this.pending.done()).done()
    this.pending = new Writer(256)
    this.pendingCount = 0
    for (const p of this.peers) p.send(f)
  }

  private async currentSnapshot() {
    const usable = this.snapshot && this.snapshot.seq + 3000 > this.seq
    if (!usable) {
      const seq = this.seq
      this.snapshot = { seq, frame: zip(this.data.slice()).then(z => frame(S.PLAZA).bytes(z).done()) }
    }
    const s = this.snapshot!
    return { seq: s.seq, frame: await s.frame }
  }
  private since(seq: number) {
    const w = frame(S.PIXELS)
    for (let i = 0; i < this.recent.length; i += 3) {
      if (this.recent[i] <= seq) continue
      const o = this.recent[i + 1]
      w.u16(o % PLAZA_SIZE).u16(Math.floor(o / PLAZA_SIZE)).u8(this.recent[i + 2])
    }
    return w.done()
  }
  private announce() {
    const n = this.peers.size
    if (n === this.lastOnline) return
    this.lastOnline = n
    const f = frame(S.ONLINE).u32(n).done()
    for (const p of this.peers) p.send(f)
  }
}

const crowd = (l: Spot[]) => { const w = frame(S.CROWD); for (const s of l) w.u32(s.id).u16(s.name).u16(s.x).u16(s.y); return w.done() }
export const encodePixel = (x: number, y: number, color: number) => new Writer(5).u16(x).u16(y).u8(color).done()
export const decodePixel = (b: Uint8Array) => { const r = new Reader(b); return { x: r.u16(), y: r.u16(), color: r.u8() } }
