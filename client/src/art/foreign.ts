import { BLENDS, type Blend, Doc, type RGB, newLayer } from '../../../shared/art/doc.ts'
import { PSD } from './files.ts'
import { unpress, unzip, zip } from './zip.ts'

/** A picture from another program, before it becomes one of ours. Bottom layer first. */
export interface Opened { w: number; h: number; layers: Sheet[]; paper: RGB | null; /** What couldn't be brought over, in plain words. */ notes: string[] }
export interface Sheet { name: string; on: boolean; opacity: number; blend: Blend; clip: boolean; alpha: boolean; x: number; y: number; w: number; h: number; px: Uint8ClampedArray }
export type Decode = (png: Uint8Array) => Promise<{ w: number; h: number; px: Uint8ClampedArray }>
export class Refused extends Error {}
const MAX = 30000 * 3000
/** All the layers of one file together, in pixels, and how many there may be. Each pixel takes four bytes once it's open. */
const TOTAL = 4e8, LAYERS = 2000
export const HEAVY = 'There’s more in that file than a browser can hold. Join some of its layers together first, then try again.'
/** Keeps count of the pixels a file asks for, before making room for them. A few bytes can ask for a lot. */
export function budget(most = TOTAL) { return (w: number, h: number) => { const n = w * h; if (!(n >= 0) || n > MAX) throw new RangeError('bad size'); if ((most -= n) < 0) throw new Refused(HEAVY) } }
/** The size a PNG says it is, read before anything unpacks it. */
export function pngSize(b: Uint8Array): [number, number] | null {
  if (b.length < 33 || ![137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => b[i] === v) || String.fromCharCode(...b.subarray(12, 16)) !== 'IHDR') return null
  const v = new DataView(b.buffer, b.byteOffset, b.length)
  return [v.getUint32(16), v.getUint32(20)]
}

/** Reads numbers from a file, largest digit first, and complains rather than running off the end. */
export class Read {
  at = 0
  b: Uint8Array
  private v: DataView
  constructor(b: Uint8Array) { this.b = b; this.v = new DataView(b.buffer, b.byteOffset, b.length) }
  private go(n: number) { const at = this.at; if (n < 0 || at + n > this.b.length) throw new RangeError('file ends early'); this.at += n; return at }
  u8() { return this.b[this.go(1)] }
  u16() { return this.v.getUint16(this.go(2)) }
  i16() { return this.v.getInt16(this.go(2)) }
  u32() { return this.v.getUint32(this.go(4)) }
  i32() { return this.v.getInt32(this.go(4)) }
  f64() { return this.v.getFloat64(this.go(8)) }
  size(big: boolean) { return big ? this.u32() * 2 ** 32 + this.u32() : this.u32() }
  take(n: number) { const at = this.go(n); return this.b.subarray(at, at + n) }
  text(n: number) { return String.fromCharCode(...this.take(n)) }
  wide() { const n = this.u32(); if (n > 5000) throw new RangeError('long name'); let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(this.u16()); return s.replace(/\0+$/, '') }
  get left() { return this.b.length - this.at }
}
/** Undoes Photoshop's run-length packing for one row. */
export function unpackRow(b: Uint8Array, out: Uint8Array) {
  for (let i = 0, o = 0; i < b.length && o < out.length;) {
    const n = b[i++]
    if (n < 128) { const c = Math.min(n + 1, out.length - o, b.length - i); out.set(b.subarray(i, i + c), o); i += n + 1; o += n + 1 }
    else if (n > 128) { out.fill(b[i++], o, Math.min(out.length, o + 257 - n)); o += 257 - n }
  }
}
/** One channel as plain bytes, whatever way it was stored. */
async function channel(b: Uint8Array, w: number, h: number, depth: number, big: boolean) {
  const r = new Read(b), wide = w * depth / 8, out = new Uint8Array(w * h)
  if (!w || !h || b.length < 2) return out
  const how = r.u16()
  let raw: Uint8Array
  if (how === 1) {
    const sizes = Array.from({ length: h }, () => big ? r.u32() : r.u16())
    raw = new Uint8Array(wide * h)
    sizes.forEach((n, y) => unpackRow(r.take(n), raw.subarray(y * wide, (y + 1) * wide)))
  } else if (how === 0) raw = r.take(wide * h)
  else if (how === 2 || how === 3) {
    raw = await unpress(b.subarray(2), 'deflate', wide * h + 64)
    if (raw.length < wide * h) throw new RangeError('short channel')
    if (how === 3) for (let y = 0; y < h; y++) {
      const row = raw.subarray(y * wide, (y + 1) * wide)
      if (depth === 8) for (let x = 1; x < w; x++) row[x] += row[x - 1]
      else for (let x = 2; x < wide; x += 2) { const v = (row[x] << 8 | row[x + 1]) + (row[x - 2] << 8 | row[x - 1]); row[x] = v >> 8 & 255; row[x + 1] = v & 255 }
    }
  } else throw new Refused('A layer in that file is packed in a way this can’t read.')
  for (let i = 0; i < out.length; i++) out[i] = depth === 16 ? raw[i * 2] : raw[i]
  return out
}
const LONG = new Set(['LMsk', 'Lr16', 'Lr32', 'Layr', 'Mt16', 'Mt32', 'Mtrn', 'Alph', 'FMsk', 'lnk2', 'FEid', 'FXid', 'PxSD'])
const FROM = new Map(Object.entries(PSD).map(([k, v]) => [v, k as Blend]))
const NEAR: Record<string, Blend> = { pass: 'normal', diss: 'normal', lLit: 'vivid light', pLit: 'hard light', hMix: 'hard light', dkCl: 'darken', lgCl: 'lighten' }
const MODES: Record<number, string> = { 0: 'black-and-white', 2: 'indexed', 7: 'multichannel', 8: 'duotone', 9: 'Lab' }
const EFFECTS: Record<string, string> = { TySh: 'Text was turned into pixels.', SoLd: 'Smart objects were turned into pixels.', PlLd: 'Smart objects were turned into pixels.', SoLE: 'Smart objects were turned into pixels.', lfx2: 'Layer effects such as drop shadows and outlines were left out.', lrFX: 'Layer effects such as drop shadows and outlines were left out.' }
const ADJUST = new Set(['levl', 'curv', 'brit', 'blnc', 'hue2', 'selc', 'mixr', 'grdm', 'phfl', 'expA', 'vibA', 'blwh', 'clrL', 'nvrt', 'post', 'thrs', 'CgEd'])

/** Reads a layered Photoshop file. */
export async function readPsd(b: Uint8Array): Promise<Opened> {
  const r = new Read(b)
  if (r.text(4) !== '8BPS') throw new Refused('That isn’t a Photoshop file.')
  const version = r.u16(), big = version === 2
  if (version !== 1 && !big) throw new Refused('That isn’t a Photoshop file this can read.')
  r.take(6)
  const spend = budget(), chans = r.u16(), h = r.u32(), w = r.u32(), depth = r.u16(), mode = r.u16(), notes = new Set<string>()
  if (depth !== 8 && depth !== 16) throw new Refused(`That file has ${depth} bits per color. Save it as 8 or 16 first.`)
  if (![1, 3, 4].includes(mode)) throw new Refused(`That file’s colors are ${MODES[mode] ?? 'unusual'}. Convert it to RGB first.`)
  if (chans < 1 || chans > 56) throw new RangeError('bad channels')
  if (!w || !h || w * h > MAX) throw new Refused('That picture is too large to open here.')
  if (mode === 4) notes.add('CMYK colors were converted, so they may look a little different.')
  if (depth === 16) notes.add('Colors were reduced from 16 to 8 bits.')
  r.take(r.u32()); r.take(r.u32())
  const all = r.size(big), end = r.at + all
  let layers: Sheet[] = []
  const paint = (planes: Map<number, Uint8Array>, n: number) => {
    const px = new Uint8ClampedArray(n * 4), at = (c: number) => planes.get(c), a = at(-1), R = at(0), G = at(1), B = at(2), K = at(3)
    for (let i = 0; i < n; i++) {
      if (mode === 4) { const k = (K?.[i] ?? 255) / 255; px[i * 4] = (R?.[i] ?? 255) * k; px[i * 4 + 1] = (G?.[i] ?? 255) * k; px[i * 4 + 2] = (B?.[i] ?? 255) * k }
      else { px[i * 4] = R?.[i] ?? 0; px[i * 4 + 1] = mode === 1 ? px[i * 4] : G?.[i] ?? 0; px[i * 4 + 2] = mode === 1 ? px[i * 4] : B?.[i] ?? 0 }
      px[i * 4 + 3] = a ? a[i] : 255
    }
    return px
  }
  async function read(q: Read) {
    const count = Math.abs(q.i16())
    if (count > LAYERS) throw new Refused(HEAVY)
    interface Head { x0: number; y0: number; x1: number; y1: number; ch: [number, number][]; key: string; opacity: number; clip: boolean; alpha: boolean; on: boolean; name: string; section: number; mask: { x0: number; y0: number; x1: number; y1: number; out: number; off: boolean } | null; filled: number }
    const heads: Head[] = []
    for (let i = 0; i < count; i++) {
      if (!q.left) throw new RangeError('file ends early')
      const y0 = q.i32(), x0 = q.i32(), y1 = q.i32(), x1 = q.i32(), many = q.u16()
      if (many > 56) throw new RangeError('bad layer')
      const ch = Array.from({ length: many }, () => [q.i16(), q.size(big)] as [number, number])
      if (x1 < x0 || y1 < y0 || (x1 - x0) * (y1 - y0) > MAX) throw new RangeError('bad layer')
      q.take(4)
      const key = q.text(4), opacity = q.u8() / 255, clip = q.u8() > 0, flags = q.u8()
      q.u8()
      const more = q.u32(), stop = q.at + more, head: Head = { x0, y0, x1, y1, ch, key, opacity, clip, alpha: !!(flags & 1), on: !(flags & 2), name: '', section: 0, mask: null, filled: 1 }
      const m = q.u32(), mEnd = q.at + m
      if (m >= 18) { const my0 = q.i32(), mx0 = q.i32(), my1 = q.i32(), mx1 = q.i32(), out = q.u8(), f = q.u8(); head.mask = { x0: mx0, y0: my0, x1: mx1, y1: my1, out, off: !!(f & 2) } }
      q.at = mEnd
      q.take(q.u32())
      const n = q.u8()
      head.name = new TextDecoder('windows-1252').decode(q.take(n))
      q.take((4 - (n + 1) % 4) % 4)
      while (q.at + 12 <= stop) {
        const s = q.text(4), k = q.text(4)
        if (s !== '8BIM' && s !== '8B64') break
        const len = q.size(big && LONG.has(k)), to = q.at + len
        if (k === 'luni') head.name = q.wide()
        else if (k === 'lsct') head.section = q.u32()
        else if (k === 'iOpa') head.filled = q.u8() / 255
        else if (EFFECTS[k]) notes.add(EFFECTS[k])
        else if (ADJUST.has(k)) notes.add('Adjustment layers were left out.')
        else if (k === 'vmsk' || k === 'vsms') notes.add('Vector masks were left out.')
        q.at = Math.min(stop, to + (len & 1))
      }
      q.at = stop
      heads.push(head)
    }
    // Everything is added up before any of it is unpacked.
    for (const g of heads) if (!g.section) { spend(g.x1 - g.x0, g.y1 - g.y0); if (g.mask) spend((g.mask.x1 - g.mask.x0) / 4, g.mask.y1 - g.mask.y0) }
    // A group's own settings come after everything inside it, so work out what each layer sits in first.
    const groups: { on: boolean; opacity: number }[] = [], within: { on: boolean; opacity: number }[] = []
    for (let i = heads.length - 1; i >= 0; i--) {
      const g = heads[i]
      if (g.section === 1 || g.section === 2) {
        const up = groups[groups.length - 1]
        groups.push({ on: g.on && (up?.on ?? true), opacity: g.opacity * (up?.opacity ?? 1) })
        notes.add('Groups were opened out into plain layers.')
        if (g.key !== 'pass' && g.key !== 'norm') notes.add(`The group “${g.name}” had a blend mode, which was left out.`)
        if (g.mask && !g.mask.off) notes.add(`The mask on the group “${g.name}” was left out.`)
      } else if (g.section === 3) groups.pop()
      within[i] = groups[groups.length - 1] ?? { on: true, opacity: 1 }
    }
    for (const [i, g] of heads.entries()) {
      const lw = g.x1 - g.x0, lh = g.y1 - g.y0, planes = new Map<number, Uint8Array>()
      let mask: Uint8Array | null = null
      for (const [id, len] of g.ch) {
        const d = q.take(len)
        if (g.section) continue
        if (id === -2 && g.mask) mask = await channel(d, g.mask.x1 - g.mask.x0, g.mask.y1 - g.mask.y0, depth, big)
        else if (id >= -1) planes.set(id, await channel(d, lw, lh, depth, big))
      }
      if (g.section || !lw || !lh) { if (!g.section && g.name) layers.push(sheet(g, within[i], new Uint8ClampedArray(0), 0, 0)); continue }
      const px = paint(planes, lw * lh), m = g.mask
      if (m && mask && !m.off) for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) { const X = x + g.x0, Y = y + g.y0, v = X >= m.x0 && X < m.x1 && Y >= m.y0 && Y < m.y1 ? mask[(Y - m.y0) * (m.x1 - m.x0) + X - m.x0] : m.out; px[(y * lw + x) * 4 + 3] *= v / 255 }
      layers.push(sheet(g, within[i], px, lw, lh))
    }
    function sheet(g: Head, up: { on: boolean; opacity: number }, px: Uint8ClampedArray, lw: number, lh: number): Sheet {
      const blend = FROM.get(g.key) ?? NEAR[g.key] ?? 'normal'
      if (!FROM.has(g.key) && g.key !== 'pass') notes.add('A blend mode that isn’t available here was swapped for the nearest one.')
      return { name: g.name || 'Layer', on: g.on && up.on, opacity: g.opacity * g.filled * up.opacity, blend, clip: g.clip, alpha: g.alpha, x: g.x0, y: g.y0, w: lw, h: lh, px }
    }
  }
  if (all) {
    const n = r.size(big), stop = r.at + n
    if (n > 2) await read(new Read(r.take(n)))
    r.at = stop
    if (r.at + 4 <= end) r.take(r.u32())
    // Files with 16 bits keep their layers somewhere else.
    while (r.at + 12 <= end) {
      const s = r.text(4), k = r.text(4)
      if (s !== '8BIM' && s !== '8B64') break
      const len = r.size(big && LONG.has(k)), to = r.at + len
      if ((k === 'Lr16' || k === 'Layr') && !layers.length) await read(new Read(r.take(len)))
      r.at = to + (4 - len % 4) % 4
    }
  }
  r.at = end
  if (!layers.length) {
    // No layers inside: use the finished picture.
    // Only the colors themselves. Spare channels aren't part of the picture.
    const how = r.u16(), use = Math.min(chans, mode === 1 ? 1 : mode === 4 ? 4 : 3), planes = new Map<number, Uint8Array>(), wide = w * depth / 8, sizes = how === 1 ? Array.from({ length: h * chans }, () => big ? r.u32() : r.u16()) : null
    for (let c = 0; c < use; c++) {
      const raw = new Uint8Array(wide * h)
      if (sizes) for (let y = 0; y < h; y++) unpackRow(r.take(sizes[c * h + y]), raw.subarray(y * wide, (y + 1) * wide)); else raw.set(r.take(wide * h))
      planes.set(c, depth === 16 ? Uint8Array.from({ length: w * h }, (_, i) => raw[i * 2]) : raw)
    }
    layers = [{ name: 'Background', on: true, opacity: 1, blend: 'normal', clip: false, alpha: false, x: 0, y: 0, w, h, px: paint(planes, w * h) }]
  }
  return { w, h, layers, ...paperOf(layers, w, h), notes: [...notes] }
}
/** Our own files keep the paper as a layer named for it. */
function paperOf(layers: Sheet[], w: number, h: number): { paper: RGB | null } {
  const p = layers[0]
  if (p?.name !== 'Paper' || p.x || p.y || p.w !== w || p.h !== h || !p.on || p.opacity < 1) return { paper: null }
  for (let i = 0; i < p.px.length; i++) if (p.px[i] !== p.px[i & 3] || p.px[3] !== 255) return { paper: null }
  layers.shift()
  return { paper: [p.px[0], p.px[1], p.px[2]] }
}

// ---- OpenRaster, which Krita, GIMP, MyPaint and others share
const SVG: Partial<Record<Blend, string>> = { normal: 'svg:src-over', multiply: 'svg:multiply', darken: 'svg:darken', burn: 'svg:color-burn', screen: 'svg:screen', lighten: 'svg:lighten', dodge: 'svg:color-dodge', add: 'svg:plus', overlay: 'svg:overlay', 'soft light': 'svg:soft-light', 'hard light': 'svg:hard-light', difference: 'svg:difference', exclusion: 'svg:exclusion', hue: 'svg:hue', saturation: 'svg:saturation', color: 'svg:color', luminosity: 'svg:luminosity', 'linear burn': 'krita:linear_burn', 'vivid light': 'krita:vivid_light', subtract: 'krita:subtract', divide: 'krita:divide' }
const UNSVG = new Map(Object.entries(SVG).map(([k, v]) => [v, k as Blend]))
const unxml = (s: string) => s.replace(/&(#x?[\da-f]+|\w+);/gi, (all, k: string) => k[0] === '#' ? String.fromCodePoint(Math.min(0x10ffff, k[1] === 'x' ? parseInt(k.slice(2), 16) : +k.slice(1)) || 32) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' } as Record<string, string>)[k] ?? all)
const xml = (s: string) => s.replace(/[<>&"]/g, c => `&#${c.charCodeAt(0)};`).replace(/[\x00-\x1f]/g, ' ')

export async function readOra(b: Uint8Array, decode: Decode): Promise<Opened> {
  const z = unzip(b), stack = z.get('stack.xml')
  if (!stack) throw new Refused('That isn’t an OpenRaster file.')
  const raw = await stack()
  if (raw.length > 4e6) throw new Refused(HEAVY)
  const text = new TextDecoder().decode(raw), spend = budget(), notes = new Set<string>(), layers: Sheet[] = []
  const open: { on: boolean; opacity: number; x: number; y: number }[] = []
  let w = 0, h = 0
  for (const m of text.matchAll(/<(\/?)(image|stack|layer)\b((?:"[^"<]*"|'[^'<]*'|[^<>"'])*?)(\/?)>/g)) {
    const a = Object.fromEntries([...m[3].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(x => [x[1], unxml(x[2] ?? x[3])])), up = open[open.length - 1] ?? { on: true, opacity: 1, x: 0, y: 0 }
    const here = { on: a.visibility !== 'hidden' && up.on, opacity: Math.max(0, Math.min(1, +(a.opacity ?? 1))) * up.opacity, x: (Math.round(+a.x) || 0) + up.x, y: (Math.round(+a.y) || 0) + up.y }
    if (m[2] === 'image') { if (!m[1]) { w = Math.round(+a.w); h = Math.round(+a.h) } }
    else if (m[2] === 'stack') { if (m[1]) open.pop(); else if (!m[4]) { if (open.length) notes.add('Groups were opened out into plain layers.'); open.push(here) } }
    else if (a.src) {
      const f = z.get(a.src)
      if (!f) continue
      if (layers.length >= LAYERS) throw new Refused(HEAVY)
      const png = await f(), size = pngSize(png)
      if (size) spend(...size)
      const p = await decode(png), blend = UNSVG.get(a['composite-op'] ?? 'svg:src-over')
      if (!blend) notes.add('A blend mode that isn’t available here was swapped for normal.')
      layers.unshift({ name: a.name || 'Layer', on: here.on, opacity: here.opacity, blend: blend ?? 'normal', clip: false, alpha: false, x: here.x, y: here.y, w: p.w, h: p.h, px: p.px })
    }
  }
  if (!(w > 0 && h > 0) || !layers.length) throw new Refused('That file has no picture in it.')
  return { w, h, layers, ...paperOf(layers, w, h), notes: [...notes] }
}
/** Writes an OpenRaster file. Clipped layers are trimmed to shape, because the format has no such setting. */
export async function ora(doc: Doc, encode: (px: Uint8ClampedArray, w: number, h: number, most?: number) => Promise<Uint8Array>): Promise<Uint8Array<ArrayBuffer>> {
  const files: [string, Uint8Array][] = [['mimetype', new TextEncoder().encode('image/openraster')]], rows: string[] = []
  let base: Uint8ClampedArray | null = null
  for (const [i, l] of doc.layers.entries()) {
    const px = doc.read(l)
    if (l.clip && base) for (let k = 3; k < px.length; k += 4) px[k] = px[k] * base[k] / 255
    else base = px
    files.push([`data/layer${i}.png`, await encode(px, doc.w, doc.h)])
    rows.unshift(`<layer name="${xml(l.name)}" src="data/layer${i}.png" x="0" y="0" opacity="${l.opacity.toFixed(3)}" visibility="${l.on ? 'visible' : 'hidden'}" composite-op="${SVG[l.blend]}"/>`)
  }
  if (doc.paperOn) {
    const px = new Uint8ClampedArray(doc.w * doc.h * 4)
    for (let i = 0; i < px.length; i += 4) { px[i] = doc.paper[0]; px[i + 1] = doc.paper[1]; px[i + 2] = doc.paper[2]; px[i + 3] = 255 }
    files.push(['data/paper.png', await encode(px, doc.w, doc.h)])
    rows.push('<layer name="Paper" src="data/paper.png" x="0" y="0" opacity="1" visibility="visible" composite-op="svg:src-over"/>')
  }
  const flat = doc.flat()
  files.push(['stack.xml', new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>\n<image version="0.0.3" w="${doc.w}" h="${doc.h}"><stack>${rows.join('')}</stack></image>`)], ['mergedimage.png', await encode(flat, doc.w, doc.h)], ['Thumbnails/thumbnail.png', await encode(flat, doc.w, doc.h, 256)])
  return zip(files)
}
/** Krita and Procreate files: their layers are in private formats, but a finished picture is tucked inside. */
export async function readPreview(b: Uint8Array, decode: Decode, kind: 'kra' | 'procreate'): Promise<Opened> {
  const z = unzip(b), f = z.get(kind === 'kra' ? 'mergedimage.png' : 'QuickLook/Thumbnail.png')
  if (!f) throw new Refused(kind === 'kra' ? 'That Krita file has no finished picture inside. In Krita, use Save As and pick OpenRaster or Photoshop.' : 'That Procreate file has no preview inside. In Procreate, share it as a PSD.')
  const p = await decode(await f())
  return { w: p.w, h: p.h, paper: null, layers: [{ name: 'Picture', on: true, opacity: 1, blend: 'normal', clip: false, alpha: false, x: 0, y: 0, w: p.w, h: p.h, px: p.px }],
    notes: [kind === 'kra' ? 'Only the finished picture came over. To keep the layers, save it from Krita as OpenRaster or Photoshop.' : 'Only the small preview came over, without layers. To bring the real thing, share it from Procreate as a PSD.'] }
}

/** Turns what was read into a picture. `shrink` makes a layer smaller when the whole thing is over the size limit. */
export function toDoc(o: Opened, shrink: (px: Uint8ClampedArray, w: number, h: number, W: number, H: number) => Uint8ClampedArray, most = 4096) {
  const k = Math.min(1, most / Math.max(o.w, o.h)), W = Math.max(16, Math.round(o.w * k)), H = Math.max(16, Math.round(o.h * k)), d = new Doc(W, H)
  if (k < 1) o.notes.push(`It was made smaller, ${W} by ${H}, because ${most} pixels is the most each side can be.`)
  d.layers = o.layers.map(l => {
    const w = k < 1 ? Math.max(1, Math.round(l.w * k)) : l.w, h = k < 1 ? Math.max(1, Math.round(l.h * k)) : l.h, px = k < 1 && l.w && l.h ? shrink(l.px, l.w, l.h, w, h) : l.px
    return newLayer(l.name.slice(0, 60), { on: l.on, opacity: l.opacity, blend: BLENDS.includes(l.blend) ? l.blend : 'normal', clip: l.clip, alpha: l.alpha, tiles: l.w && l.h ? d.tilesFrom(px, w, h, Math.round(l.x * k), Math.round(l.y * k)) : new Map() })
  })
  if (d.layers[0]) d.layers[0].clip = false
  else d.layers = [newLayer('Layer 1')]
  d.at = d.layers.length - 1
  if (o.paper) d.paper = o.paper; else d.paperOn = false
  for (const l of d.layers) d.unsaved.add(l.id)
  return d
}
