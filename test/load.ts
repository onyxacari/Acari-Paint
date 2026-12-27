// Load check: npm run load. Starts its own server with throwaway data, so it never touches yours.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Reader } from '../shared/bytes.ts'
import { C, S, frame } from '../shared/protocol.ts'
import { type Client, connect, newRoom } from './util.ts'

const PAINTERS = 200, PIXELS_PER_S = 1000, ROOMS = 20, PER_ROOM = 4, SECONDS = 12, PORT = 3977
const dir = mkdtempSync(join(tmpdir(), 'wp-load-'))
const server = spawn(process.execPath, ['server/index.ts'], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, PLAZA_COOLDOWN_MS: '1', PLAZA_PER_IP: '100000', TRUST_PROXY: '1', REDIS_URL: '', DATABASE_URL: '' }, stdio: ['ignore', 'pipe', 'inherit'],
})
await new Promise<void>((ok, no) => { server.stdout.once('data', () => ok()); server.once('exit', no) })

const pixelMs: number[] = [], strokeMs: number[] = []
const sentAt = new Map<number, number>()
const clients: Client[] = []
const pct = (a: number[], p: number) => a.sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))]?.toFixed(0)
try {
  for (let i = 0; i < PAINTERS; i += 25) clients.push(...await Promise.all(Array.from({ length: 25 }, () => connect(PORT))))
  for (const c of clients) c.send(frame(C.JOIN_PLAZA).done())
  await Promise.all(clients.map(c => c.until(() => c.of(S.PLACED).length, 'plaza', 20000)))
  const eye = clients[0]
  let seen = 0, refused = 0
  for (const c of clients) {
    c.frames = []
    c.ws.removeAllListeners('message')
    c.ws.on('message', (d: Buffer) => { if (d[0] === S.PLACED && !d[1]) refused++ })
  }
  eye.ws.on('message', (d: Buffer) => {
    if (d[0] !== S.PIXELS) return
    const r = new Reader(new Uint8Array(d).subarray(1)), now = performance.now()
    while (r.left) { const k = r.u16() + r.u16() * 2048; r.u8(); const t = sentAt.get(k); if (t) { pixelMs.push(now - t); seen++ } }
  })

  const rooms = await Promise.all(Array.from({ length: ROOMS }, () => newRoom(PORT)))
  const drawers: Client[] = []
  for (const code of rooms) {
    const crew = await Promise.all(Array.from({ length: PER_ROOM }, () => connect(PORT)))
    await Promise.all(crew.map((c, i) => c.join(code, `p${i}`)))
    drawers.push(...crew)
    // The second person in each room times what the first one draws.
    const stamps: number[] = []
    Object.assign(crew[0], { stamps })
    crew[1].ws.on('message', (d: Buffer) => { if (d[0] === S.POINTS && d.readUInt16LE(1) === crew[0].id) strokeMs.push(performance.now() - stamps.shift()!) })
  }

  let sent = 0, points = 0, n = 0
  const began = performance.now()
  drawers.forEach(c => c.send(frame(C.BEGIN).u32(1).u8(5).u8(10).u8(0).zigzag(100).zigzag(100).done()))
  while (performance.now() - began < SECONDS * 1000) {
    const due = ((performance.now() - began) / 1000) * PIXELS_PER_S
    for (; sent < due; sent++) {
      const x = sent % 2048, y = Math.floor(sent / 2048) + 5
      sentAt.set(x + y * 2048, performance.now())
      clients[sent % PAINTERS].pixel(x, y, 1 + (sent % 31))
    }
    if (((performance.now() - began) / 33) > n) {
      n++
      for (const c of drawers) {
        ;(c as unknown as { stamps?: number[] }).stamps?.push(performance.now())
        const w = frame(C.POINTS).u32(1).varint(4)
        for (let i = 0; i < 4; i++) w.zigzag((n % 40 < 20 ? 1 : -1) * 4).zigzag(i - 2)
        c.send(w.done())
        points++
      }
    }
    await new Promise(r => setTimeout(r, 4))
  }
  for (let i = 0; i < 50 && seen + refused < sent; i++) await new Promise(r => setTimeout(r, 100))
  const dropped = [...clients, ...drawers].filter(c => c.closed).length
  console.log(`Pixels:  ${sent} sent (${Math.round(sent / SECONDS)}/s), ${refused} refused by the cooldown, ${seen} seen by one of ${PAINTERS} viewers. Delay p50 ${pct(pixelMs, 0.5)} ms, p95 ${pct(pixelMs, 0.95)} ms, p99 ${pct(pixelMs, 0.99)} ms`)
  console.log(`Strokes: ${points} updates (${Math.round(points / SECONDS)}/s) across ${ROOMS} rooms of ${PER_ROOM}. Delay p50 ${pct(strokeMs, 0.5)} ms, p95 ${pct(strokeMs, 0.95)} ms, p99 ${pct(strokeMs, 0.99)} ms`)
  console.log(`Dropped connections: ${dropped}`)
  if (seen + refused !== sent || dropped) process.exitCode = 1
} finally {
  for (const c of clients) c.ws.terminate()
  server.kill()
  await new Promise(r => server.once('exit', r))
  rmSync(dir, { recursive: true, force: true })
}
process.exit()
