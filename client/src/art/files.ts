import { type Blend, type Doc, type RGB } from '../../../shared/art/doc.ts'

export class Bytes {
  parts: Uint8Array[] = []
  size = 0
  raw(b: Uint8Array | number[]) { const u = b instanceof Uint8Array ? b : Uint8Array.from(b); this.parts.push(u); this.size += u.length; return this }
  u8(...v: number[]) { return this.raw(v) }
  u16(...v: number[]) { return this.raw(v.flatMap(n => [(n >> 8) & 255, n & 255])) }
  u32(...v: number[]) { return this.raw(v.flatMap(n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255])) }
  text(s: string) { return this.raw([...s].map(c => c.charCodeAt(0) & 255)) }
  sized(b: Bytes) { this.u32(b.size); return this.join(b) }
  join(b: Bytes) { for (const p of b.parts) this.raw(p); return this }
  done() { const out = new Uint8Array(this.size); let at = 0; for (const p of this.parts) { out.set(p, at); at += p.length } return out }
}
/** Photoshop's run-length packing for one row. */
export function pack(row: Uint8Array) {
  const out: number[] = [], n = row.length
  for (let i = 0; i < n;) {
    let run = 1
    while (i + run < n && run < 128 && row[i + run] === row[i]) run++
    if (run > 2) { out.push(257 - run, row[i]); i += run; continue }
    const from = i
    while (i < n && i - from < 128 && !(i + 2 < n && row[i] === row[i + 1] && row[i] === row[i + 2])) i++
    out.push(i - from - 1, ...row.subarray(from, i))
  }
  return Uint8Array.from(out)
}
export const PSD: Record<Blend, string> = { normal: 'norm', multiply: 'mul ', darken: 'dark', burn: 'idiv', 'linear burn': 'lbrn', screen: 'scrn', lighten: 'lite', dodge: 'div ', add: 'lddg', overlay: 'over', 'soft light': 'sLit', 'hard light': 'hLit', 'vivid light': 'vLit', difference: 'diff', exclusion: 'smud', subtract: 'fsub', divide: 'fdiv', hue: 'hue ', saturation: 'sat ', color: 'colr', luminosity: 'lum ' }
function plane(px: Uint8ClampedArray, w: number, h: number, c: number) {
  const rows: Uint8Array[] = [], row = new Uint8Array(w)
  for (let y = 0; y < h; y++) { for (let x = 0, i = y * w * 4 + c; x < w; x++, i += 4) row[x] = px[i]; rows.push(pack(row)) }
  return rows
}
/** A layered Photoshop file. Krita, Procreate, Clip Studio and Affinity open it too. */
export function psd(doc: Doc): Uint8Array<ArrayBuffer> {
  const f = new Bytes().text('8BPS').u16(1).raw(new Uint8Array(6)).u16(3).u32(doc.h, doc.w).u16(8, 3).u32(0, 0)
  const heads = new Bytes(), data = new Bytes(), list = doc.layers.map(l => ({ l, b: doc.bounds(l) ?? { x0: 0, y0: 0, x1: 0, y1: 0 }, px: null as Uint8ClampedArray | null }))
  if (doc.paperOn) {
    const px = new Uint8ClampedArray(doc.w * doc.h * 4)
    for (let i = 0; i < px.length; i += 4) { px[i] = doc.paper[0]; px[i + 1] = doc.paper[1]; px[i + 2] = doc.paper[2]; px[i + 3] = 255 }
    list.unshift({ l: { id: 0, name: 'Paper', on: true, opacity: 1, blend: 'normal', clip: false, alpha: false, lock: false, tiles: new Map() }, b: { x0: 0, y0: 0, x1: doc.w, y1: doc.h }, px })
  }
  for (const { l, b, px: own } of list) {
    const w = b.x1 - b.x0, h = b.y1 - b.y0, px = own ?? doc.read(l, b), sizes: number[] = []
    for (const c of [3, 0, 1, 2]) {
      const rows = plane(px, w, h, c), d = new Bytes().u16(1)
      d.raw(rows.flatMap(r => [r.length >> 8, r.length & 255]))
      for (const r of rows) d.raw(r)
      sizes.push(d.size)
      data.join(d)
    }
    heads.u32(b.y0, b.x0, b.y1, b.x1).u16(4)
    ;[65535, 0, 1, 2].forEach((id, i) => heads.u16(id).u32(sizes[i]))
    heads.text('8BIM').text(PSD[l.blend]).u8(Math.round(l.opacity * 255), l.clip ? 1 : 0, (l.alpha ? 1 : 0) | (l.on ? 0 : 2), 0)
    const extra = new Bytes().u32(0, 0), short = l.name.replace(/[^\x20-\x7e]/g, '_').slice(0, 31)
    extra.u8(short.length).text(short)
    while ((extra.size - 8) % 4) extra.u8(0)
    const uni = new Bytes().u32(l.name.length).u16(...[...Array(l.name.length).keys()].map(i => l.name.charCodeAt(i)))
    while (uni.size % 4) uni.u8(0)
    extra.text('8BIMluni').sized(uni)
    heads.sized(extra)
  }
  const info = new Bytes().u16(list.length).join(heads).join(data)
  while (info.size % 4) info.u8(0)
  f.sized(new Bytes().sized(info).u32(0))
  const px = doc.flat(true), rows = [0, 1, 2].flatMap(c => plane(px, doc.w, doc.h, c))
  f.u16(1).raw(rows.flatMap(r => [r.length >> 8, r.length & 255]))
  for (const r of rows) f.raw(r)
  return f.done()
}

/** Picks the best 255 colours for some pixels by splitting the busiest group in two, over and over. */
function palette(frames: Uint8ClampedArray[]): RGB[] {
  const seen = new Map<number, number>()
  for (const px of frames) for (let i = 0; i < px.length; i += 4 * 3) if (px[i + 3] > 127) { const k = (px[i] >> 3) << 10 | (px[i + 1] >> 3) << 5 | px[i + 2] >> 3; seen.set(k, (seen.get(k) ?? 0) + 1) }
  type Item = { c: RGB; n: number }
  const all: Item[] = [...seen].map(([k, n]) => ({ c: [(k >> 10) * 8.226, (k >> 5 & 31) * 8.226, (k & 31) * 8.226], n }))
  const spread = (l: Item[]) => { let best = 0, ch = 0; for (let z = 0; z < 3; z++) { const v = l.map(i => i.c[z]), d = v.reduce((a, b) => Math.max(a, b), 0) - v.reduce((a, b) => Math.min(a, b), 255); if (d > best) { best = d; ch = z } } return { best, ch, n: l.reduce((a, i) => a + i.n, 0) } }
  const boxes = [{ l: all, s: spread(all) }]
  while (boxes.length < 255) {
    boxes.sort((a, b) => b.s.best * Math.sqrt(b.s.n) - a.s.best * Math.sqrt(a.s.n))
    const { l, s } = boxes[0]
    if (l.length < 2 || !s.best) break
    l.sort((a, b) => a.c[s.ch] - b.c[s.ch])
    let at = 0, n = 0
    while (n < s.n / 2 && at < l.length - 1) n += l[at++].n
    at = Math.max(1, at)
    boxes.splice(0, 1, { l: l.slice(0, at), s: spread(l.slice(0, at)) }, { l: l.slice(at), s: spread(l.slice(at)) })
  }
  return boxes.filter(b => b.l.length).map(({ l, s }) => [0, 1, 2].map(z => Math.round(l.reduce((a, i) => a + i.c[z] * i.n, 0) / s.n)) as RGB)
}
/** Packs palette numbers the way GIF wants them. */
export function lzw(px: Uint8Array): Uint8Array {
  const out: number[] = [], block: number[] = []
  let bits = 0, held = 0, size = 9, next = 258, dict = new Map<number, number>()
  const byte = (b: number) => { block.push(b); if (block.length === 255) { out.push(255, ...block); block.length = 0 } }
  const emit = (c: number) => { held |= c << bits; bits += size; while (bits >= 8) { byte(held & 255); held >>>= 8; bits -= 8 } }
  emit(256)
  let at = px[0]
  for (let i = 1; i < px.length; i++) {
    const k = at << 8 | px[i], c = dict.get(k)
    if (c !== undefined) { at = c; continue }
    emit(at)
    if (next < 4096) { dict.set(k, next); if (next === 1 << size && size < 12) size++; next++ }
    else { emit(256); dict = new Map(); size = 9; next = 258 }
    at = px[i]
  }
  emit(at)
  emit(257)
  if (bits) byte(held & 255)
  if (block.length) out.push(block.length, ...block)
  out.push(0)
  return Uint8Array.from(out)
}
/** An animated GIF that loops. Colours are dithered so soft shading survives. */
export function gif(frames: Uint8ClampedArray[], w: number, h: number, fps: number): Uint8Array<ArrayBuffer> {
  const g = gifMaker(frames, w, h, fps, true)
  for (const px of frames) g.add(px)
  return g.done()
}
/** Makes a GIF a frame at a time. `sample` is what the colors are chosen from. Unless frames are see-through, each keeps only what changed. */
export function gifMaker(sample: Uint8ClampedArray[], w: number, h: number, fps: number, clears = false) {
  const frames = sample
  const pal = palette(frames), f = new Bytes().text('GIF89a').raw([w & 255, w >> 8, h & 255, h >> 8, 0xf7, 0, 0]), near = new Int16Array(32768).fill(-1)
  for (let i = 0; i < 256; i++) f.raw(i < pal.length ? pal[i] : [0, 0, 0])
  f.raw([0x21, 0xff, 11]).text('NETSCAPE2.0').raw([3, 1, 0, 0, 0])
  const find = (r: number, g: number, b: number) => {
    const k = (r >> 3) << 10 | (g >> 3) << 5 | b >> 3
    if (near[k] >= 0) return near[k]
    let best = 1e9, at = 0
    pal.forEach((p, i) => { const d = (p[0] - r) ** 2 * 0.3 + (p[1] - g) ** 2 * 0.59 + (p[2] - b) ** 2 * 0.11; if (d < best) { best = d; at = i } })
    return near[k] = at
  }
  const clip = (v: number) => v < 0 ? 0 : v > 255 ? 255 : v, wait = Math.max(2, Math.round(100 / fps)), BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
  let last: Uint8Array | null = null
  return { add(px: Uint8ClampedArray) {
    const idx = new Uint8Array(w * h)
    let clear = false
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      const j = i * 4
      if (px[j + 3] < 128) { idx[i] = 255; clear = true; continue }
      const n = (BAYER[(y & 3) * 4 + (x & 3)] - 7.5) * 0.9
      idx[i] = find(clip(px[j] + n), clip(px[j + 1] + n), clip(px[j + 2] + n))
    }
    const now = clears ? null : idx.slice()
    if (last) for (let i = 0; i < idx.length; i++) if (idx[i] === last[i]) { idx[i] = 255; clear = true }
    last = now
    f.raw([0x21, 0xf9, 4, (clears ? 8 : 4) | (clear ? 1 : 0), wait & 255, wait >> 8, 255, 0, 0x2c, 0, 0, 0, 0, w & 255, w >> 8, h & 255, h >> 8, 0, 8]).raw(lzw(idx))
  }, done: () => f.u8(0x3b).done() }
}
