import { randomBytes } from 'node:crypto'
import { PLAZA_SIZE } from '../shared/constants.ts'
import type { Restore } from './hot.ts'
import type { LogEvent, LogWriter } from './log.ts'
import { type Plaza, decodePixel } from './plaza.ts'
import { unzip } from './zip.ts'

const STREAM = 'plaza', ACTIONS = 'moderation', PAGE = 20000
const MOD = 'mod:'

/** What to take back: one painter's pixels, everything in a box, or one painter within a box. */
export interface Scope {
  painter?: string
  /** Inclusive corners. */
  box?: { x0: number; y0: number; x1: number; y1: number }
}
/** Covers placements after `from`, up to and including `upto`. */
export interface Cover extends Scope { from: number; upto: number }
interface Action extends Cover {
  id: string
  ts: number
  changed: number
  undone: boolean
  /** The Plaza's sequence number once this last took full effect. Infinity while it hasn't. */
  settled: number
}
type Entry = { do: 'hide'; id: string; cover: Cover } | { do: 'show'; id: string } | { do: 'done'; id: string; at: number; changed: number }

const covers = (c: Cover, e: LogEvent, x: number, y: number) =>
  e.seq > c.from && e.seq <= c.upto && (!c.painter || e.actor === c.painter) &&
  (!c.box || (x >= c.box.x0 && x <= c.box.x1 && y >= c.box.y0 && y <= c.box.y1))

/**
 * The Plaza always shows, for each pixel, the latest placement that no active rollback covers.
 * Rollbacks are records in their own log stream, so overlapping ones never bring each other's
 * pixels back, and undoing one is exact. The pixels they repaint are ordinary events by "mod:ID",
 * which is how everyone's screen and the time-lapse follow along. Nothing is ever erased.
 */
export class Rollback {
  private log: LogWriter
  private plaza: Plaza
  constructor(log: LogWriter, plaza: Plaza) { this.log = log; this.plaza = plaza }

  private async actions(): Promise<Action[]> {
    const all = new Map<string, Action>()
    for (const e of await this.log.store.read(ACTIONS, 0, Number.MAX_SAFE_INTEGER)) {
      const x = JSON.parse(Buffer.from(e.data).toString()) as Entry
      const a = all.get(x.id)
      if (x.do === 'hide') all.set(x.id, { ...x.cover, id: x.id, ts: e.ts, changed: 0, undone: false, settled: Infinity })
      else if (a && x.do === 'show') { a.undone = true; a.settled = Infinity }
      else if (a && x.do === 'done') { a.settled = x.at; if (!a.undone) a.changed = x.changed }
    }
    return [...all.values()]
  }
  /** The store ignores a sequence number that is taken, so check ours went in: another server may be moderating too. */
  private async note(x: Entry) {
    const data = new Uint8Array(Buffer.from(JSON.stringify(x))), mark = randomBytes(6).toString('base64url')
    for (;;) {
      const seq = (await this.log.store.range(ACTIONS)).last + 1
      await this.log.store.append([{ stream: ACTIONS, seq, ts: Date.now(), actor: mark, data }])
      if ((await this.log.store.read(ACTIONS, seq - 1, seq))[0]?.actor === mark) return
    }
  }

  private async *events(after: number, upto: number) {
    for (let at = after; at < upto; at += PAGE) {
      yield await this.log.store.read(STREAM, at, Math.min(upto, at + PAGE))
      // Reading history must not hold up people who are painting.
      await new Promise(r => setImmediate(r))
    }
  }

  /** The last placement before `since`. Times rise with sequence numbers, so a binary search finds it. */
  private async before(since: number) {
    await this.log.flush()
    let lo = 0, hi = this.plaza.seq
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      const [e] = await this.log.store.read(STREAM, mid - 1, mid)
      if (!e || e.ts >= since) hi = mid - 1
      else lo = mid
    }
    return lo
  }

  /** The changes that make the Plaza right again after `target` starts, or stops, being covered. */
  private async plan(target: Cover, actions: Action[], hide: boolean): Promise<Restore[]> {
    await this.log.flush()
    const active = actions.filter(a => !a.undone)
    const hidden: Cover[] = hide ? [...active, target] : active
    // A checkpoint is a sound base only if no rollback has since changed what it should have shown.
    let start = target.from, cp
    for (;;) {
      cp = await this.log.store.checkpointBefore(STREAM, start)
      const seq = cp?.seq ?? 0
      const earlier = Math.min(start, ...actions.filter(a => a.settled > seq).map(a => a.from))
      if (earlier === start) break
      start = earlier
    }
    const should = new Uint8Array(PLAZA_SIZE * PLAZA_SIZE)
    if (cp) should.set(await unzip(cp.data))
    const shows = should.slice()
    const touched = new Set<number>()
    for await (const page of this.events(cp?.seq ?? 0, this.plaza.seq)) {
      for (const e of page) {
        const { x, y, color } = decodePixel(e.data), o = y * PLAZA_SIZE + x
        shows[o] = color
        if (e.actor.startsWith(MOD)) continue
        if (covers(target, e, x, y)) touched.add(o)
        if (!hidden.some(c => covers(c, e, x, y))) should[o] = color
      }
    }
    const out: Restore[] = []
    for (const offset of touched) if (should[offset] !== shows[offset]) out.push({ offset, expect: shows[offset], color: should[offset] })
    return out
  }

  /** `upto` comes from the preview, so anything painted since then is left alone. */
  async cover(scope: Scope, since: number, upto = this.plaza.seq): Promise<Cover> {
    return { ...scope, from: await this.before(since), upto }
  }
  async preview(c: Cover) { return this.plan(c, await this.actions(), true) }

  async apply(c: Cover) {
    const cells = await this.preview(c)
    const id = randomBytes(6).toString('base64url')
    await this.note({ do: 'hide', id, cover: c })
    return { id, changed: await this.settle(id, cells) }
  }
  async undo(id: string) {
    const actions = await this.actions()
    const a = actions.find(x => x.id === id && !x.undone)
    if (!a) return null
    a.undone = true
    a.settled = Infinity
    const cells = await this.plan(a, actions, false)
    await this.note({ do: 'show', id })
    return { id, changed: await this.settle(id, cells) }
  }
  private async settle(id: string, cells: Restore[]) {
    const changed = await this.plaza.restore(cells, MOD + id)
    await this.note({ do: 'done', id, at: this.plaza.seq, changed })
    return changed
  }

  /** The latest rollbacks, newest first. */
  async list() {
    return (await this.actions()).reverse().slice(0, 30).map(({ id, ts, changed, undone, painter, box }) => ({ id, ts, changed, undone, painter, box }))
  }

  /** Whose pixel is showing at a spot, looking past any that were rolled back. */
  async inspect(x: number, y: number) {
    await this.log.flush()
    const active = (await this.actions()).filter(a => !a.undone)
    for (let to = this.plaza.seq; to > 0; to -= PAGE) {
      const events = await this.log.store.read(STREAM, Math.max(0, to - PAGE), to)
      for (let i = events.length - 1; i >= 0; i--) {
        const e = events[i], p = decodePixel(e.data)
        if (p.x === x && p.y === y && !e.actor.startsWith(MOD) && !active.some(a => covers(a, e, x, y))) return { painter: e.actor, ts: e.ts, color: p.color }
      }
      await new Promise(r => setImmediate(r))
    }
    return null
  }
}
