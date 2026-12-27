const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
const crc = (b: Uint8Array) => { let c = 0xffffffff; for (const v of b) c = CRC[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
/** No single file inside another is ever this big when it's honest, and neither is everything together. */
const ONE = 3e8, ALL = 1e9
export async function unpress(b: Uint8Array, how: 'deflate' | 'deflate-raw', most = 1 << 30) {
  const r = new Blob([b as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream(how)).getReader(), parts: Uint8Array[] = []
  let n = 0
  for (;;) { const { done, value } = await r.read(); if (done) break; n += value.length; if (n > most) { void r.cancel(); throw new RangeError('too big') } parts.push(value) }
  const out = new Uint8Array(n)
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}
/** The files in a zip, each opened only when asked for. */
export function unzip(b: Uint8Array): Map<string, () => Promise<Uint8Array>> {
  const v = new DataView(b.buffer, b.byteOffset, b.length), out = new Map<string, () => Promise<Uint8Array>>()
  let end = b.length - 22
  while (end >= 0 && end > b.length - 66000 && v.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0 || v.getUint32(end, true) !== 0x06054b50) throw new Error('not a zip')
  let at = v.getUint32(end + 16, true), spent = 0
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    if (v.getUint32(at, true) !== 0x02014b50) break
    const how = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), full = v.getUint32(at + 24, true), name = v.getUint16(at + 28, true), from = v.getUint32(at + 42, true)
    out.set(new TextDecoder().decode(b.subarray(at + 46, at + 46 + name)), async () => {
      const s = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true), d = b.subarray(s, s + size)
      // A small file can claim to hold a huge one, or hold the same one a thousand times.
      if ((spent += how ? full : d.length) > ALL || full > ONE) throw new RangeError('too big')
      if (!how) return d
      if (how !== 8) throw new Error('unknown packing')
      return unpress(d, 'deflate-raw', full + 1)
    })
    at += 46 + name + v.getUint16(at + 30, true) + v.getUint16(at + 32, true)
  }
  return out
}
/** A zip with nothing squeezed, which is fine for pictures that already are. */
export function zip(files: [string, Uint8Array][]): Uint8Array<ArrayBuffer> {
  const names = files.map(([n]) => new TextEncoder().encode(n)), size = files.reduce((s, [, d], i) => s + 76 + names[i].length * 2 + d.length, 22), out = new Uint8Array(size), v = new DataView(out.buffer), starts: number[] = []
  let at = 0
  const head = (i: number, o: number) => { const d = files[i][1]; v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 8, 0x21, true); v.setUint32(o + 10, crc(d), true); v.setUint32(o + 14, d.length, true); v.setUint32(o + 18, d.length, true); v.setUint16(o + 22, names[i].length, true) }
  files.forEach(([, d], i) => { starts.push(at); v.setUint32(at, 0x04034b50, true); head(i, at + 4); out.set(names[i], at + 30); out.set(d, at + 30 + names[i].length); at += 30 + names[i].length + d.length })
  const dir = at
  files.forEach((_, i) => { v.setUint32(at, 0x02014b50, true); v.setUint16(at + 4, 20, true); head(i, at + 6); v.setUint32(at + 42, starts[i], true); out.set(names[i], at + 46); at += 46 + names[i].length })
  v.setUint32(at, 0x06054b50, true); v.setUint16(at + 8, files.length, true); v.setUint16(at + 10, files.length, true); v.setUint32(at + 12, at - dir, true); v.setUint32(at + 16, dir, true)
  return out
}
