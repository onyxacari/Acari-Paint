/**
 * Drawings of your own, in the single-file copy, never leave the computer. The real server code runs here, inside the
 * page. It answers the same requests and sockets as server/app.ts, for one person, and keeps its log in the browser.
 */
import { SEGMENT, normaliseCode } from '../../../shared/constants.ts'
import { Reader } from '../../../shared/bytes.ts'
import { C, CLOSE, unpacked } from '../../../shared/protocol.ts'
import { MemoryHot } from '../../../server/hot.ts'
import { LogWriter } from '../../../server/log.ts'
import type { Peer } from '../../../server/peer.ts'
import { Plaza } from '../../../server/plaza.ts'
import { drawingReplay, plazaSegment } from '../../../server/replay.ts'
import { Rooms, type Seat } from '../../../server/rooms.ts'
import { h, modal, toast } from '../dom.ts'
import { setInside } from '../link.ts'
import { BrowserStore } from './store.ts'

const ME = 'me'
/** Two tabs would write over each other, so only one may be open. A reload gets a moment for the old page to let go. */
const alone = () => !navigator.locks ? Promise.resolve(true) : new Promise<boolean>(ok => {
  navigator.locks.request('wet-paint-file', { signal: AbortSignal.timeout(2000) }, () => { ok(true); return new Promise(() => {}) }).catch((e: Error) => ok(e.name !== 'TimeoutError' && e.name !== 'AbortError'))
})
async function begin() {
  if (!await alone()) {
    modal('Acari Paint', 'small', h('div', { class: 'stack' }, h('p', null, 'Your drawings are already open in another tab. Close that one first, so the two don’t save over each other.'), h('div', { class: 'row ends' }, h('button', { type: 'button', class: 'btn main', onclick: () => location.reload() }, 'Try again'))))
    return new Promise<never>(() => {})
  }
  const store = await BrowserStore.open()
  if (!store.kept) toast('This browser is blocking storage, so drawings won’t be kept. Use File, Save As.')
  const log = new LogWriter(store), plaza = new Plaza(new MemoryHot({ cooldownMs: 0, perIp: Infinity }), log, 0)
  await plaza.start()
  addEventListener('pagehide', () => void log.flush().catch(() => {}))
  return { log, plaza, rooms: new Rooms(log, null, null, 'here') }
}
/** Nothing starts until the first drawing is opened, so several tabs can be in rooms at once. */
let begun: ReturnType<typeof begin> | null = null
const boot = () => begun ??= begin()

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const binary = (b: Uint8Array | null) => b ? new Response(b as Uint8Array<ArrayBuffer>) : json({}, 404)
async function api(path: string): Promise<Response> {
  const { log, plaza, rooms } = await boot()
  if (path === 'rooms') return json({ code: await rooms.create(ME) }, 201)
  if (path === 'replay/plaza') { await log.flush(); const r = await log.store.range('plaza'); return json({ total: r.last, firstTs: r.firstTs, lastTs: r.lastTs }) }
  const [, kind, id] = path.split('/')
  if (kind === 'plaza') return binary(+id * SEGMENT > plaza.seq ? null : await plazaSegment(log, +id))
  if (kind === 'room') return binary(await drawingReplay(log, `room:${normaliseCode(id)}`))
  return json({}, 404)
}
class LocalSocket {
  readyState = 0
  binaryType = 'arraybuffer'
  onopen: (() => void) | null = null
  onmessage: ((e: { data: ArrayBuffer }) => void) | null = null
  onclose: ((e: { code: number }) => void) | null = null
  private seat: Seat | null = null
  private turn: Promise<void> = Promise.resolve()
  private joined = false
  private peer: Peer
  constructor() {
    const self = this
    this.peer = {
      uid: ME, actor: ME, ip: ME,
      get closed() { return self.readyState === 3 },
      send: f => { const data = f.slice().buffer as ArrayBuffer; queueMicrotask(() => { if (this.readyState === 1) this.onmessage?.({ data }) }) },
      close: (code = 1000) => this.close(code),
    }
    // Like a real socket, never opens before whoever asked for it has had a chance to listen.
    void boot().then(() => setTimeout(() => { if (this.readyState) return; this.readyState = 1; this.onopen?.() }))
  }
  send(f: Uint8Array) {
    const data = f.slice()
    this.turn = this.turn.then(() => this.receive(data)).catch(e => { console.error(e); this.close(1011) })
  }
  private async receive(data: Uint8Array) {
    if (this.seat) return this.seat.frame(data)
    const { plaza, rooms } = await boot(), r = new Reader(data.subarray(1))
    if (data[0] === C.JOIN_PLAZA && !this.joined) { this.joined = true; return plaza.join(this.peer) }
    if (data[0] === C.PIXEL && this.joined) return plaza.handlePixel(this.peer, r)
    if (data[0] !== C.JOIN_ROOM || this.joined) return
    this.joined = true
    const m = unpacked(r) as { code?: string; name?: string } | null, code = normaliseCode(m?.code ?? '')
    // Always the same seat, so undo still reaches yesterday's strokes.
    this.seat = code ? await rooms.join(this.peer, code, ME, m?.name ?? '') : null
    if (!this.seat) this.close(CLOSE.MISSING)
    else if (this.peer.closed) this.seat.leave()
  }
  close(code = 1000) {
    if (this.readyState === 3) return
    this.readyState = 3
    void this.turn.then(async () => { this.seat?.leave(); (await boot()).plaza.leave(this.peer) })
    queueMicrotask(() => this.onclose?.({ code }))
  }
}
setInside({ api, socket: () => new LocalSocket() as unknown as WebSocket })
