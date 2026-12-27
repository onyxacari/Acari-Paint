import { BRUSHES } from '../shared/art/brushes.ts'
import { roomBrush } from '../shared/art/wire.ts'
import { Reader, Writer } from '../shared/bytes.ts'
import { type Op, readOp, writeOp } from '../shared/ops.ts'
import { Raster, applyOp } from '../shared/raster.ts'

/** FNV-1a, so it runs the same in any browser without help. */
function hash(px: Uint32Array) {
  let n = 0x811c9dc5
  for (let i = 0; i < px.length; i++) n = Math.imul(n ^ px[i], 0x01000193)
  return (n >>> 0).toString(16).padStart(8, '0')
}
/**
 * Paints with every brush a room can carry and boils each picture down to a number. Any browser that gets a different
 * number would show people a different picture. `npm run engines` compares Chrome, Firefox and Safari's engines.
 */
export function fingerprint(): Record<string, string> {
  let seed = 11
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n, out: Record<string, string> = {}
  // Through the wire and back, the way it reaches everyone else.
  const sent = (op: Op) => readOp(new Reader(writeOp(new Writer(), op).done())) as Op
  for (const b of BRUSHES) {
    const r = new Raster(200, 160)
    for (let i = 0; i < 25; i++) applyOp(r, { kind: 'stroke', color: rnd(32), size: 20 + rnd(40), shape: rnd(6), pts: [rnd(200), rnd(160), rnd(200), rnd(160), rnd(200), rnd(160)], ms: 0 })
    for (let mirror = 0; mirror < 2; mirror++) {
      let x = 300 + rnd(1000), y = 300 + rnd(700)
      const pts = [x, y, rnd(256)]
      for (let i = 0; i < 6; i++) { x += rnd(401) - 200; y += rnd(401) - 200; pts.push(x, y, rnd(256)) }
      applyOp(r, sent({ kind: 'brush', color: 0x1000000 + rnd(0xffffff), size: Math.min(24, b.size), opacity: 60 + rnd(190), brush: roomBrush(b), seed: 1 + rnd(1e9), taper: !mirror, mirror: mirror * 4, pts, ms: 0 }))
    }
    out[`${b.set}: ${b.name}`] = hash(r.data as unknown as Uint32Array)
  }
  return out
}
