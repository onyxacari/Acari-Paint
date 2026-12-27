import { COMPACT_TO, MAX_OPS, MAX_WORK, ROOM_H, ROOM_W } from '../shared/constants.ts'
import { Raster, applyOp } from '../shared/raster.ts'
import { work } from '../shared/art/run.ts'
import { type Drawn, type Op, type Undo, readOp, writeOp } from '../shared/ops.ts'
import { Reader, Writer } from '../shared/bytes.ts'
import { S, frame } from '../shared/protocol.ts'
import type { LogWriter } from './log.ts'
import { unzip, zip } from './zip.ts'

/** `by` is a seat and `cid` that seat's own number for the action. Together they name it for good. */
interface Entry { id: number; by: string; cid: number; op: Op }
/** How long an operation takes to draw, next to the others. */
const cost = (op: Op) => op.kind === 'brush' ? work(op) : 1e5
const split = (actor: string) => { const at = actor.indexOf('.'); return at < 0 ? { by: actor, cid: 0 } : { by: actor.slice(0, at), cid: Number(actor.slice(at + 1)) } }
export interface Live { pid: number; cid: number; by: string; since: number; stroke: Drawn; work?: number }

/**
 * A shared drawing. The server decides the order of finished operations, and every client applies
 * them in that order, so everyone converges on the same picture however their strokes overlapped.
 */
export class Surface {
  readonly stream: string
  readonly base: Raster
  seq: number
  ops: Entry[] = []
  live = new Map<number, Live>()
  /** The highest action number seen from each seat, read back from the log. */
  tops = new Map<string, number>()
  private log: LogWriter
  private baseSeq: number
  private zippedBase: Promise<Uint8Array> | null = null
  private load = 0
  private due: Op[] = []
  private baking: Promise<void> | null = null

  constructor(stream: string, log: LogWriter, base = new Raster(ROOM_W, ROOM_H), baseSeq = 0) {
    this.stream = stream
    this.log = log
    this.base = base
    this.seq = this.baseSeq = baseSeq
  }

  static async load(stream: string, log: LogWriter) {
    await log.flush()
    const cp = await log.store.checkpointBefore(stream, Number.MAX_SAFE_INTEGER)
    const base = new Raster(ROOM_W, ROOM_H)
    if (cp) base.read(new Uint8Array(await unzip(cp.data)))
    const s = new Surface(stream, log, base, cp?.seq ?? 0)

    for (const e of await log.store.read(stream, s.seq, Number.MAX_SAFE_INTEGER)) {
      const op = readOp(new Reader(e.data))
      const { by, cid } = split(e.actor)
      s.seq = e.seq
      s.tops.set(by, Math.max(cid, s.tops.get(by) ?? 0))
      if (op.kind === 'undo') s.ops = s.ops.filter(o => o.id !== op.target)
      else s.ops.push({ id: e.seq, by, cid, op })
    }
    s.load = s.ops.reduce((n, o) => n + cost(o.op), 0)
    return s
  }

  private record(by: string, cid: number, op: Op | Undo) {
    const seq = ++this.seq
    this.log.add({ stream: this.stream, seq, ts: Date.now(), actor: `${by}.${cid}`, data: writeOp(new Writer(), op).done() })
    return seq
  }
  commit(by: string, cid: number, op: Op) {
    const id = this.record(by, cid, op)
    this.ops.push({ id, by, cid, op })
    this.load += cost(op)
    return id
  }
  /** Undoes one of a seat's own actions, or its latest when `target` is 0. */
  undo(by: string, cid: number, target: number): number | null {
    for (let i = this.ops.length - 1; i >= 0; i--) {
      if (this.ops[i].by !== by || (target && this.ops[i].cid !== target)) continue
      const [gone] = this.ops.splice(i, 1)
      this.load -= cost(gone.op)
      this.record(by, cid, { kind: 'undo', target: gone.id })
      return gone.id
    }
    return null
  }
  /** Takes back everything these authors drew, as far as undo still reaches. */
  undoAll(authors: Set<string>): number[] {
    const gone = this.ops.filter(o => authors.has(o.by))
    this.ops = this.ops.filter(o => !authors.has(o.by))
    this.load = this.ops.reduce((n, o) => n + cost(o.op), 0)
    for (const o of gone) this.record(o.by, 0, { kind: 'undo', target: o.id })
    return gone.map(o => o.id)
  }
  /** Bakes the oldest operations into the base. Returns how many, so clients can do the same. */
  compact(): number {
    let n = this.ops.length > MAX_OPS ? this.ops.length - COMPACT_TO : 0
    // Heavy brushwork is baked sooner, so a newcomer never has long to wait. The latest twenty can always be undone.
    if (this.load > MAX_WORK) for (let left = this.load, i = 0; i < this.ops.length - 20 && left > MAX_WORK * 0.6; i++) { left -= cost(this.ops[i].op); n = Math.max(n, i + 1) }
    if (n) this.bake(n)
    return n
  }
  private bake(n: number) {
    for (const e of this.ops.splice(0, n)) { this.due.push(e.op); this.load -= cost(e.op); this.baseSeq = e.id }
    this.zippedBase = null
    this.baking ??= this.catchUp()
  }
  /** Draws what was baked one piece at a time, so everyone else's messages get through in between. */
  private async catchUp() {
    for (let op = this.due.shift(); op; op = this.due.shift()) { await new Promise(ok => setTimeout(ok, 0)); applyOp(this.base, op) }
    this.baking = null
  }
  private async zipped() {
    while (this.baking) await this.baking
    return this.zippedBase ??= zip(this.base.pack())
  }

  async checkpoint() {
    await this.log.flush()
    if (!this.baseSeq) return
    while (this.baking) await this.baking
    const seq = this.baseSeq
    // Recent actions stay as events, so they can still be undone after a restart.
    await this.log.store.saveCheckpoint(this.stream, { seq, data: await this.zipped() })
  }

  /** Everything a newcomer needs. Written in one go after zipping, so it can't miss an operation. */
  async snapshot(): Promise<Uint8Array> {
    let base: Uint8Array, at: number
    do { at = this.baseSeq; base = at ? await this.zipped() : new Uint8Array() } while (at !== this.baseSeq)
    const name = new TextEncoder().encode(this.stream)
    const w = frame(S.SURFACE).u8(name.length).bytes(name).u32(base.length).bytes(base).varint(this.ops.length)
    for (const e of this.ops) writeOp(w.u32(e.id), e.op)
    w.varint(this.live.size)
    for (const l of this.live.values()) writeOp(w.u16(l.pid).u32(l.cid), l.stroke)
    return w.done()
  }
}
