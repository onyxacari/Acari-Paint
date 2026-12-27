import type { Reader, Writer } from '../bytes.ts'
import { type Brush, type Grain, type Kind, type Tip, plain } from './brushes.ts'
import { picBytes, picText } from './stroke.ts'

const KINDS: Kind[] = ['paint', 'mix', 'smudge', 'push', 'twirl', 'pinch', 'bloat'], TIPS: Tip[] = ['round', 'square', 'bristle', 'cloud', 'leaf', 'star', 'blade', 'grit', 'picture'], GRAINS: Grain[] = ['none', 'paper', 'rough', 'canvas', 'speckle', 'hatch', 'dither']
/** What gets sent about a brush, each with its least and most. Kept to thousandths. New ones may only go on the end. */
const PARTS: [keyof Brush, number, number][] = [['flow', 0.01, 1], ['spacing', 0.01, 4], ['hard', 0, 1], ['round', 0.01, 1], ['angle', 0, 360], ['depth', 0, 1], ['grainSize', 0.25, 8], ['pSize', 0, 1], ['pFlow', 0, 1], ['scatter', 0, 4], ['count', 1, 20], ['jSize', 0, 1], ['jAngle', 0, 1], ['jHue', 0, 1], ['jLight', 0, 1], ['taper', 0, 1], ['edge', 0, 1], ['bleed', 0, 1], ['glaze', 0, 1], ['mix', 0, 1]]
const FLAGS = ['follow', 'build', 'pixel', 'pigment'] as const
/** The widest tip picture a room carries. Every stroke brings its own. */
const TIP = 48

export function writeBrush(w: Writer, b: Brush) {
  w.u8(KINDS.indexOf(b.kind)).u8(TIPS.indexOf(b.tip)).u8(GRAINS.indexOf(b.grain)).u8(FLAGS.reduce((n, f, i) => n | (b[f] ? 1 << i : 0), 0))
  for (const [k, lo, hi] of PARTS) w.varint(Math.round(Math.max(lo, Math.min(hi, b[k] as number)) * 1000))
  if (b.tip === 'picture') w.bytes(picBytes(b.tipPic!))
  return w
}
export function readBrush(r: Reader): Brush {
  const kind = KINDS[r.u8()], tip = TIPS[r.u8()], grain = GRAINS[r.u8()], flags = r.u8()
  if (!kind || !tip || !grain || flags > 15) throw new RangeError('bad brush')
  const b: Brush = { ...plain, kind, tip, grain }
  FLAGS.forEach((f, i) => { b[f] = !!(flags >> i & 1) })
  for (const [k, lo, hi] of PARTS) {
    const v = r.varint() / 1000
    if (v < lo || v > hi || (k === 'count' && v % 1)) throw new RangeError('bad brush')
    ;(b as unknown as Record<string, number>)[k] = v
  }
  if (tip === 'picture') {
    const n = r.u8()
    if (n < 1 || n > TIP) throw new RangeError('bad tip')
    const px = new Uint8Array(1 + n * n)
    px[0] = n
    px.set(r.bytes(n * n), 1)
    b.tipPic = picText(px)
  }
  return b
}
/** A brush as the others in a room will see it: imported textures become paper, and imported tips a little smaller. */
export function roomBrush(b: Brush): Brush {
  const out: Brush = { ...b, grain: b.grain === 'picture' ? 'rough' : b.grain }
  delete out.grainPic
  if (b.tip !== 'picture') delete out.tipPic
  else if (!b.tipPic) out.tip = 'round'
  else {
    const d = picBytes(b.tipPic), n = d[0]
    if (n > TIP) {
      const px = new Uint8Array(1 + TIP * TIP)
      px[0] = TIP
      for (let y = 0; y < TIP; y++) for (let x = 0; x < TIP; x++) {
        let sum = 0, c = 0
        for (let j = Math.floor(y * n / TIP); j < (y + 1) * n / TIP; j++) for (let i = Math.floor(x * n / TIP); i < (x + 1) * n / TIP; i++) { sum += d[1 + j * n + i]; c++ }
        px[1 + y * TIP + x] = sum / c
      }
      out.tipPic = picText(px)
    }
  }
  return out
}
