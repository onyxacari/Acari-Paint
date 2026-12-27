import WebSocket from 'ws'
import { Reader, Writer } from '../shared/bytes.ts'
import { type Op, type Undo, writeOp } from '../shared/ops.ts'
import { type ChatInfo, type RoomInfo, type Secret, C, S, frame, packed, unpacked } from '../shared/protocol.ts'
import { MemoryHot } from '../server/hot.ts'
import { type EventStore, LogWriter, SqliteStore } from '../server/log.ts'
import { startApp } from '../server/app.ts'

export async function app(over: Partial<Parameters<typeof startApp>[0]> & { store?: EventStore } = {}) {
  const cooldownMs = over.cooldownMs ?? 300
  return startApp({
    port: 0, secret: 'test', log: new LogWriter(over.store ?? new SqliteStore(':memory:')),
    hot: new MemoryHot({ cooldownMs, perIp: 1000 }), instance: 'testtest', cooldownMs, trustProxy: true, ...over,
  })
}

let ipn = 1
export class Client {
  ws: WebSocket
  frames: Uint8Array[] = []
  room: RoomInfo | null = null
  chats: ChatInfo[] = []
  secret: Secret = {}
  id = 0
  closed = 0
  cookie: string
  private waiters: (() => void)[] = []
  constructor(port: number, opt: { cookie?: string; ip?: string } = {}) {
    this.cookie = opt.cookie ?? ''
    this.ws = new WebSocket(`ws://localhost:${port}/ws`, {
      headers: { 'x-forwarded-for': opt.ip ?? `10.0.${ipn >> 8}.${ipn++ & 255}`, ...(this.cookie && { cookie: this.cookie }) },
    })
    this.ws.on('upgrade', res => { this.cookie ||= String(res.headers['set-cookie']).split(';')[0] })
    this.ws.on('error', () => {})
    this.ws.on('close', code => { this.closed = code; this.wake() })
    this.ws.on('message', (d: Buffer) => {
      const f = new Uint8Array(d)
      const r = new Reader(f.subarray(1))
      if (f[0] === S.ROOM) this.room = unpacked(r) as RoomInfo
      else if (f[0] === S.CHAT) this.chats.push(unpacked(r) as ChatInfo)
      else if (f[0] === S.SECRET) this.secret = unpacked(r) as Secret
      else if (f[0] === S.WELCOME) this.id = (unpacked(r) as { id: number }).id
      this.frames.push(f)
      this.wake()
    })
  }
  private wake() { for (const w of this.waiters.splice(0)) w() }
  open() { return new Promise<this>((ok, no) => { this.ws.once('open', () => ok(this)); this.ws.once('error', no) }) }
  send(f: Uint8Array) { this.ws.send(f) }
  async until<T>(get: () => T, what = String(get), ms = 4000): Promise<NonNullable<T>> {
    const end = Date.now() + ms
    for (;;) {
      const v = get()
      if (v) return v as NonNullable<T>
      if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`)
      await new Promise<void>(ok => { this.waiters.push(ok); setTimeout(ok, 100) })
    }
  }
  of(op: number) { return this.frames.filter(f => f[0] === op) }
  async join(code: string, name: string, tab = 'a') {
    this.send(packed(C.JOIN_ROOM, { code, name, tab }))
    await this.until(() => this.of(S.SURFACE).length && this.room, `${name} to join`)
    return this
  }
  pixel(x: number, y: number, c: number) { this.send(frame(C.PIXEL).u16(x).u16(y).u8(c).done()) }
  stroke(cid: number, color: number, pts: [number, number][], size = 10) {
    this.send(frame(C.BEGIN).u32(cid).u8(color).u8(size).u8(0).zigzag(pts[0][0]).zigzag(pts[0][1]).done())
    const w: Writer = frame(C.POINTS).u32(cid).varint(pts.length - 1)
    for (let i = 1; i < pts.length; i++) w.zigzag(pts[i][0] - pts[i - 1][0]).zigzag(pts[i][1] - pts[i - 1][1])
    this.send(w.done())
    this.send(frame(C.END).u32(cid).done())
  }
  op(cid: number, op: Op | Undo) { this.send(writeOp(frame(C.OP).u32(cid), op).done()) }
  private said = 0
  say(text: string) { this.send(packed(C.CHAT, { n: ++this.said, text })) }
  close() { this.ws.close() }
}
export const connect = (port: number, opt = {}) => new Client(port, opt).open()
export const newRoom = async (port: number) =>
  ((await (await fetch(`http://localhost:${port}/api/rooms`, { method: 'POST' })).json()) as { code: string }).code

/** Whether two pictures are the same to the last bit. */
export const sameBytes = (a: Uint8Array | Uint32Array, b: Uint8Array | Uint32Array) => Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.byteLength), Buffer.from(b.buffer, b.byteOffset, b.byteLength)) === 0
