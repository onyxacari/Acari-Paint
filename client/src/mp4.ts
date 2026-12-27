/** The least an MP4 needs: one video track of H.264, with its index first so it can start playing at once. */
export interface Shot { data: Uint8Array; /** When it's shown, and for how long, in microseconds. */ at: number; long: number; key: boolean }

const text = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0))
const u8 = (...n: number[]) => Uint8Array.from(n)
const u16 = (...n: number[]) => Uint8Array.from(n.flatMap(v => [v >> 8 & 255, v & 255]))
const u32 = (...n: number[]) => { const b = new Uint8Array(n.length * 4), v = new DataView(b.buffer); n.forEach((x, i) => v.setUint32(i * 4, x < 0 ? x + 2 ** 32 : x)); return b }
function join(...l: Uint8Array[]) { const out = new Uint8Array(l.reduce((n, b) => n + b.length, 0)); let at = 0; for (const b of l) { out.set(b, at); at += b.length } return out }
const box = (name: string, ...kids: Uint8Array[]) => { const b = join(...kids); return join(u32(b.length + 8), text(name), b) }
const full = (name: string, version: number, flags: number, ...kids: Uint8Array[]) => box(name, u32(version * 2 ** 24 + flags), ...kids)
/** Says the same number many times in one go. */
const runs = (l: number[]) => { const out: number[] = []; for (const v of l) if (out.length && out[out.length - 1] === v) out[out.length - 2]++; else out.push(1, v); return out }

/** `shots` are in the order the encoder made them. `avcc` is what it said about how to read them. */
export function mp4(shots: Shot[], w: number, h: number, avcc: Uint8Array): Uint8Array<ArrayBuffer> {
  // Ninety thousand ticks a second divides evenly into every usual frame rate.
  const tick = (us: number) => Math.round(us * 0.09), order = [...shots].sort((a, b) => a.at - b.at), first = order[0].at
  // Frames are handed over at a steady pace, in the order they were made, whatever order they're shown in.
  const starts = order.map(s => tick(s.at - first)), end = tick(order[order.length - 1].at + order[order.length - 1].long - first), long = starts.map((s, i) => (starts[i + 1] ?? end) - s)
  const late = shots.map((s, i) => tick(s.at - first) - starts[i]), least = Math.min(...late), ms = Math.round(end / 90)
  const matrix = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000)
  const entry = box('avc1', new Uint8Array(6), u16(1), new Uint8Array(16), u16(w, h), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 0xffff), box('avcC', avcc))
  const keys = shots.flatMap((s, i) => s.key ? [i + 1] : [])
  const build = (offset: number) => {
    const d = runs(long), c = runs(late)
    const table = box('stbl', full('stsd', 0, 0, u32(1), entry), full('stts', 0, 0, u32(d.length / 2, ...d)), ...(late.some(v => v) ? [full('ctts', 1, 0, u32(c.length / 2, ...c))] : []),
      full('stss', 0, 0, u32(keys.length, ...keys)), full('stsc', 0, 0, u32(1, 1, shots.length, 1)), full('stsz', 0, 0, u32(0, shots.length, ...shots.map(s => s.data.length))), full('stco', 0, 0, u32(1, offset)))
    return box('moov', full('mvhd', 0, 0, u32(0, 0, 1000, ms, 0x10000), u16(0x100, 0), u32(0, 0), matrix, new Uint8Array(24), u32(2)),
      box('trak', full('tkhd', 0, 3, u32(0, 0, 1, 0, ms, 0, 0), u16(0, 0, 0, 0), matrix, u32(w * 65536, h * 65536)),
        ...(least < 0 ? [box('edts', full('elst', 0, 0, u32(1, ms, 0), u16(1, 0)))] : []),
        box('mdia', full('mdhd', 0, 0, u32(0, 0, 90000, end), u16(0x55c4, 0)), full('hdlr', 0, 0, u32(0), text('vide'), new Uint8Array(12), text('Video\0')),
          box('minf', full('vmhd', 0, 1, new Uint8Array(8)), box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))), table))))
  }
  const head = box('ftyp', text('isom'), u32(0x200), text('isomiso2avc1mp41')), at = head.length + build(0).length + 8, size = shots.reduce((n, s) => n + s.data.length, 0)
  return join(head, build(at), u32(size + 8), text('mdat'), ...shots.map(s => s.data), u8()) as Uint8Array<ArrayBuffer>
}
