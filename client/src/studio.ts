import { actionClock } from '../../shared/constants.ts'
import { Reader } from '../../shared/bytes.ts'
import { type Drawn, type Op, type Undo, copyOp, drawn, points, readOp, readPoints, readStrokeHead, writeOp, writePoints, writeStrokeHead } from '../../shared/ops.ts'
import { C, S, frame } from '../../shared/protocol.ts'
import { Sheet } from '../../shared/sheet.ts'

/** One thing you did that the server hasn't confirmed. `sent` means it may have arrived. */
export interface Waiting { cid: number; op: Op | Undo; surface: string; sent: boolean }

export interface Wire {
  /** False if the connection is down. */
  send(f: Uint8Array): boolean
  inflate(b: Uint8Array): Promise<Uint8Array>
  /** Keeps unconfirmed work through a reload. */
  keep(w: Waiting[]): void
  allowed(): boolean
}

const BATCH = 100, BATCH_BYTES = 30000, PAUSE = 700
const isRoom = (surface: string) => surface.startsWith('room:')

/**
 * Your side of a shared drawing, online or not. Everything you do shows at once, is numbered, and waits
 * here until the server confirms it. After a dropped connection the server says the last number it handled;
 * the rest is sent again. The server's order then settles any overlap, so everyone ends with one picture.
 */
export class Studio {
  readonly sheet = new Sheet()
  me = 0
  surface = ''
  loaded = false
  waiting: Waiting[] = []
  onchange: () => void = () => {}
  /** Called after a snapshot replaced the sheet, so a stroke still under the pen can be put back. */
  onload: () => void = () => {}
  private wire: Wire
  private last = 0
  private acked = 0
  /** The highest number sent on this connection. The server treats anything lower that arrives later as a resend. */
  private high = 0
  /** Counts snapshots. A stroke begun under an earlier one is sent whole, not finished piecemeal. */
  private visit = 0
  private live = { cid: 0, visit: -1 }
  private online = false
  private line = 0
  private done: { cid: number; op: Op }[] = []
  private undone: Op[] = []
  private asked = 0
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(wire: Wire) { this.wire = wire }

  key(cid: number) { return Sheet.key(this.me, cid) }
  next() { return this.last = Math.max(this.last + 1, actionClock()) }
  get canUndo() { return this.done.length > 0 || this.online }
  get canRedo() { return this.undone.length > 0 }

  /** Starts from a copy saved on this device, before or without a connection. */
  open(surface: string, data: Uint8Array | null, waiting: Waiting[]) {
    this.waiting = waiting
    for (const w of waiting) this.last = Math.max(this.last, w.cid)
    if (!data) return
    this.surface = surface
    this.sheet.load(data, new Reader(new Uint8Array([0, 0])))
    this.loaded = true
    this.replay()
  }
  down() { this.online = false; this.line++; clearTimeout(this.timer); this.timer = undefined }
  close() { this.down(); this.onchange = this.onload = () => {} }

  // ---- What you do
  begin(cid: number, s: Drawn) {
    // While older work is still queued, a new stroke waits its turn instead of overtaking it.
    const clear = this.online && !this.waiting.some(w => !w.sent && w.surface === this.surface)
    this.live = { cid, visit: clear && this.wire.send(writeStrokeHead(frame(C.BEGIN).u32(cid), s).done()) ? this.visit : -1 }
  }
  points(cid: number, s: Drawn, from: number) {
    if (this.streaming(cid)) this.wire.send(writePoints(frame(C.POINTS).u32(cid), s, from).done())
  }
  private streaming(cid: number) { return this.online && this.live.cid === cid && this.live.visit === this.visit }
  end(cid: number, s: Drawn) {
    // The server already refused it, or ended it with the round.
    if (cid <= this.acked && this.live.visit === this.visit) return
    const w: Waiting = { cid, op: s, surface: this.surface, sent: this.streaming(cid) }
    this.remember(w, s)
    if (w.sent) { this.high = Math.max(this.high, cid); this.wire.send(frame(C.END).u32(cid).done()) }
    else this.flush()
  }
  /** Fills, clears, and strokes that come from somewhere other than the pen. */
  add(op: Op, redo = false) {
    const cid = this.next()
    this.sheet.expect(this.key(cid), op)
    this.remember({ cid, op, surface: this.surface, sent: false }, op, redo)
    this.flush()
  }
  private remember(w: Waiting, op: Op, redo = false) {
    this.done.push({ cid: w.cid, op })
    if (!redo) this.undone = []
    this.push(w)
  }
  private push(w: Waiting) { this.waiting.push(w); this.saved() }
  private saved() { this.wire.keep(this.waiting); this.onchange() }

  /** False when there is nothing to undo. */
  undo(): boolean {
    const last = this.done.pop()
    if (!last) {
      // From before this visit: only the server knows which was yours.
      if (!this.online) return false
      this.asked++
      this.push({ cid: this.next(), op: { kind: 'undo', target: 0 }, surface: this.surface, sent: false })
      this.flush()
      return true
    }
    this.undone.push(last.op)
    const at = this.waiting.findIndex(w => w.cid === last.cid && !w.sent)
    if (at >= 0) {
      // It never left this device, so nobody else needs to know.
      this.waiting.splice(at, 1)
      this.sheet.drop(this.key(last.cid))
      this.saved()
      return true
    }
    this.sheet.hide(this.key(last.cid))
    this.push({ cid: this.next(), op: { kind: 'undo', target: last.cid }, surface: this.surface, sent: false })
    this.flush()
    return true
  }
  redo(): boolean {
    const op = this.undone.pop()
    if (op) this.add(copyOp(op), true)
    return !!op
  }

  /** Sends what hasn't been sent, a batch at a time so a long time offline doesn't flood the server. */
  flush() {
    if (this.timer || !this.online || !this.wire.allowed()) return
    const due = this.waiting.filter(w => !w.sent && w.surface === this.surface)
    if (!due.length) return
    const f = frame(C.OP)
    let n = 0
    for (const w of due) {
      if (n === BATCH || f.len > BATCH_BYTES) break
      if (w.cid <= this.high) this.renumber(w)
      this.high = w.cid
      writeOp(f.u32(w.cid), w.op)
      w.sent = true
      n++
    }
    // Saved as sent first: after a crash, "it may have arrived" is safe and "it never left" is not.
    this.saved()
    this.wire.send(f.done())
    if (n < due.length) this.timer = setTimeout(() => { this.timer = undefined; this.flush() }, PAUSE)
  }
  /** Work held back during a game can be older than what was drawn in it. Give it a number the server will accept. */
  private renumber(w: Waiting) {
    const was = w.cid, cid = w.cid = this.next()
    this.sheet.rename(this.key(was), this.key(cid))
    for (const d of this.done) if (d.cid === was) d.cid = cid
    for (const o of this.waiting) if (o.op.kind === 'undo' && o.op.target === was) o.op.target = cid
  }

  // ---- What the server says
  /** Returns false for frames that aren't about drawing. */
  async receive(f: Uint8Array): Promise<boolean> {
    const r = new Reader(f.subarray(1)), { sheet } = this
    switch (f[0]) {
      case S.ACK: this.ack(r.u32()); return true
      case S.SURFACE: {
        const surface = new TextDecoder().decode(r.bytes(r.u8())), base = r.bytes(r.u32())
        const line = this.line
        const data = base.length ? await this.wire.inflate(base) : null
        // The connection this came from has gone.
        if (line !== this.line) return true
        if (surface !== this.surface) { this.done = []; this.undone = [] }
        this.surface = surface
        sheet.load(data, r)
        this.visit++
        this.loaded = this.online = true
        this.high = this.acked
        // A finished round is gone, and so is anything meant for it. Room work waits for the room to return.
        this.waiting = this.waiting.filter(w => w.surface === surface || isRoom(w.surface))
        for (const w of this.waiting) w.sent = false
        this.asked = this.waiting.filter(w => w.op.kind === 'undo' && !w.op.target).length
        this.replay()
        this.saved()
        this.flush()
        return true
      }
      case S.BEGIN: { const k = Sheet.key(r.u16(), r.u32()); sheet.begin(k, readStrokeHead(r)); return true }
      case S.POINTS: {
        const k = Sheet.key(r.u16(), r.u32()), op = sheet.live.get(k)?.op
        if (!op || !drawn(op)) return true
        const from = points(op)
        readPoints(r, op)
        sheet.extend(k, from)
        return true
      }
      case S.COMMIT: sheet.settle(Sheet.key(r.u16(), r.u32()), r.u32(), r.varint()); return true
      case S.OP: {
        const k = Sheet.key(r.u16(), r.u32()), id = r.u32(), op = readOp(r) as Op
        if (sheet.live.has(k)) sheet.settle(k, id)
        else sheet.add(id, op, k)
        return true
      }
      case S.UNDO: {
        const by = r.u16(), ids: number[] = []
        while (r.left) ids.push(r.u32())
        const op = sheet.ops.find(o => o.id === ids[0])
        if (by === this.me && this.asked && op && !op.gone) { this.asked--; this.undone.push(op.op) }
        sheet.undo(ids)
        this.onchange()
        return true
      }
      case S.COMPACT: sheet.compact(r.varint()); return true
      case S.DROP: {
        const pid = r.u16(), cid = r.u32()
        if (pid !== this.me) { sheet.drop(Sheet.key(pid, cid)); return true }
        // The server wasn't ready for this stroke. Send it whole once it's finished.
        if (this.live.cid === cid) this.live.visit = -1
        const w = this.waiting.find(x => x.cid === cid)
        if (w) { w.sent = false; this.flush() }
        return true
      }
    }
    return false
  }
  private ack(top: number) {
    this.acked = Math.max(this.acked, top)
    this.last = Math.max(this.last, top)
    const over = this.waiting.filter(w => w.sent && w.cid <= top)
    if (!over.length) return
    this.waiting = this.waiting.filter(w => !over.includes(w))
    // Anything confirmed but still pending on the sheet was turned down.
    for (const w of over) if (w.op.kind !== 'undo') this.sheet.drop(this.key(w.cid))
    this.saved()
  }
  /** Puts unconfirmed work back on top of a fresh sheet. */
  private replay() {
    for (const w of this.waiting) {
      if (w.surface !== this.surface) continue
      if (w.op.kind !== 'undo') this.sheet.expect(this.key(w.cid), w.op)
      else if (w.op.target) this.sheet.hide(this.key(w.op.target))
    }
    this.onload()
  }
}
