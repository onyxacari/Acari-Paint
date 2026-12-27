import { type Brush, plain } from '../../../shared/art/brushes.ts'
import { Doc } from '../../../shared/art/doc.ts'
import { Stroke, picText } from '../../../shared/art/stroke.ts'
import { Bytes, pack } from './files.ts'
import { type Decode, Read, Refused, budget, pngSize, unpackRow } from './foreign.ts'
import { unzip } from './zip.ts'

/** Brushes from other programs. Shapes come over exactly; how they behave is matched as closely as these brushes allow. */
export interface Found { brushes: Brush[]; notes: string[] }
const clamp = (v: number, lo: number, hi: number, or: number) => Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : or
const TIP = 96, GRAIN = 128
/** Tips in one file, and the pixels in all of them. */
const MOST = 2000, TIPS = 2e8, WIDEST = 5000

/** Fits a gray picture into a square, shrinking it if need be. 255 is full paint. */
export function square(px: ArrayLike<number>, w: number, h: number, most = TIP, stretch = false) {
  const side = Math.max(w, h), n = Math.max(1, Math.min(most, side)), out = new Uint8Array(1 + n * n), kx = stretch ? w / n : side / n, ky = stretch ? h / n : side / n, ox = stretch ? 0 : (w - side) / 2, oy = stretch ? 0 : (h - side) / 2
  if (side > 20000) throw new RangeError('bad tip')
  out[0] = n
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const x0 = Math.floor(x * kx + ox), y0 = Math.floor(y * ky + oy), x1 = Math.max(x0 + 1, Math.ceil((x + 1) * kx + ox)), y1 = Math.max(y0 + 1, Math.ceil((y + 1) * ky + oy))
    let s = 0
    // Outside the picture there's nothing to add up, and a long thin tip is mostly outside.
    for (let Y = Math.max(0, y0); Y < Math.min(h, y1); Y++) for (let X = Math.max(0, x0); X < Math.min(w, x1); X++) s += px[Y * w + X]
    out[1 + y * n + x] = s / ((x1 - x0) * (y1 - y0))
  }
  return picText(out)
}
let made = 0
const id = () => `in-${Date.now().toString(36)}-${made++}`
const brush = (set: string, name: string, b: Partial<Brush>): Brush => ({ ...plain, smooth: 0.2, ...b, id: id(), set, name: (name.trim() || 'Brush').slice(0, 40), size: Math.round(clamp(b.size ?? 40, 1, 500, 40)) })

// ---- Photoshop
type Value = number | string | boolean | null | Value[] | { [k: string]: Value }
/** Photoshop's own way of writing down settings. */
function settings(r: Read, deep = 0): { [k: string]: Value } {
  if (deep > 12) throw new RangeError('too deep')
  const key = () => { const n = r.u32(); if (n > 300) throw new RangeError('bad key'); return r.text(n || 4) }
  const value = (): Value => {
    const t = r.text(4)
    switch (t) {
      case 'Objc': case 'GlbO': return settings(r, deep + 1)
      case 'VlLs': { const n = r.u32(); if (n > 20000) throw new RangeError('long list'); return Array.from({ length: n }, value) }
      case 'doub': return r.f64()
      case 'UntF': r.take(4); return r.f64()
      case 'TEXT': return r.wide()
      case 'enum': key(); return key()
      case 'long': return r.i32()
      case 'comp': r.take(8); return null
      case 'bool': return r.u8() > 0
      case 'type': case 'GlbC': r.wide(); return key()
      case 'alis': case 'tdta': case 'Pth ': r.take(r.u32()); return null
      case 'UnFl': r.take(4); r.take(r.u32() * 8); return null
      default: throw new RangeError(`unknown ${t}`)
    }
  }
  r.wide(); key()
  const n = r.u32(), out: { [k: string]: Value } = {}
  if (n > 5000) throw new RangeError('bad settings')
  for (let i = 0; i < n; i++) { const k = key(); out[k] = value() }
  return out
}
function pixels(r: Read, end: number, spend: (w: number, h: number) => void, small?: boolean) {
  if (small) r.take(8)
  const y0 = r.i32(), x0 = r.i32(), y1 = r.i32(), x1 = r.i32(), depth = r.u16(), how = r.u8(), w = x1 - x0, h = y1 - y0
  if (w < 1 || h < 1 || w > WIDEST || h > WIDEST || (depth !== 8 && depth !== 16)) throw new RangeError('bad tip')
  spend(w, h)
  const wide = w * depth / 8, raw = new Uint8Array(wide * h)
  if (how) { const sizes = Array.from({ length: h }, () => r.u16()); sizes.forEach((n, y) => unpackRow(r.take(n), raw.subarray(y * wide, (y + 1) * wide))) }
  else raw.set(r.take(Math.min(raw.length, end - r.at)))
  return { w, h, px: depth === 16 ? Uint8Array.from({ length: w * h }, (_, i) => raw[i * 2]) : raw }
}
export function readAbr(b: Uint8Array, set: string): Found {
  const r = new Read(b), version = r.u16(), out: Brush[] = [], notes = new Set<string>(), spend = budget(TIPS)
  if (version === 1 || version === 2) {
    for (let n = r.u16(); n > 0 && r.left > 6; n--) {
      const type = r.u16(), end = r.u32() + r.at
      try {
        r.take(4)
        const spacing = r.u16() / 100
        if (type === 1) { const size = r.u16(), round = r.u16() / 100, angle = r.i16(), hard = r.u16() / 100; out.push(brush(set, `Round ${size}`, { size, spacing: clamp(spacing, 0.02, 4, 0.25), round: clamp(round, 0.05, 1, 1), angle: ((-angle % 180) + 180) % 180, hard: clamp(hard, 0, 1, 1), build: true, pFlow: 0.3 })) }
        else if (type === 2) { const name = version === 2 ? r.wide() : ''; r.u8(); const p = pixels(r, end, spend, true); out.push(brush(set, name || `Brush ${out.length + 1}`, { tip: 'picture', tipPic: square(p.px, p.w, p.h), size: Math.max(p.w, p.h), spacing: clamp(spacing, 0.02, 4, 0.25), build: true, pFlow: 0.3 })) }
      } catch { notes.add('Some brushes in that file were damaged and were skipped.') }
      r.at = Math.min(b.length, end)
    }
  } else if (version === 6 || version === 7 || version === 9 || version === 10) {
    const minor = r.u16(), tips = new Map<string, { w: number; h: number; px: Uint8Array }>()
    let presets: Value[] = []
    while (r.left >= 12) {
      if (r.text(4) !== '8BIM') break
      const kind = r.text(4), len = r.u32(), end = r.at + len, block = new Read(b.subarray(r.at, Math.min(b.length, end)))
      if (kind === 'samp') while (block.left > 60) {
        const n = block.u32(), stop = block.at + n + (4 - n % 4) % 4, from = block.at
        try { const key = block.text(block.u8()); block.at = from + (minor === 1 ? 47 : 301); tips.set(key.replace(/\0/g, ''), pixels(block, from + n, spend)) } catch { notes.add('Some brushes in that file were damaged and were skipped.') }
        block.at = Math.min(block.b.length, stop)
      }
      else if (kind === 'desc') try { block.u32(); const l = settings(block).Brsh; if (Array.isArray(l)) presets = l } catch { notes.add('The settings in that file couldn’t be read, so the brushes have plain ones.') }
      else if (kind === 'patt' && len > 8) notes.add('Textures saved inside the file were left out.')
      r.at = Math.min(b.length, end + (4 - len % 4) % 4)
    }
    const used = new Set<string>(), obj = (v: Value | undefined) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as { [k: string]: Value }, num = (v: Value | undefined, or: number) => typeof v === 'number' && Number.isFinite(v) ? v : or
    for (const p of presets.map(obj)) {
      const s = obj(p.Brsh), key = String(s.sampledData ?? ''), tip = tips.get(key), size = num(s.Dmtr, 30), scatter = p.useScatter ? num(obj(p.scatterDynamics).jitter, 0) / 100 : 0, by = (v: Value | undefined) => num(obj(v).bVTy, 0), dyn = p.useTipDynamics === true
      if (!tip && !('Hrdn' in s)) continue
      if (tip) used.add(key)
      if (p.useDualBrush) notes.add('Dual brushes came over as single ones.')
      out.push(brush(set, String(p['Nm  '] ?? s['Nm  '] ?? '').replace(/^\$\$\$.*=/, ''), {
        ...(tip ? { tip: 'picture', tipPic: square(tip.px, tip.w, tip.h) } : { hard: clamp(num(s.Hrdn, 100) / 100, 0, 1, 1) }), size, spacing: clamp(num(s.Spcg, 25) / 100, 0.02, 4, 0.25), round: clamp(num(s.Rndn, 100) / 100, 0.05, 1, 1), angle: ((-num(s.Angl, 0) % 360) + 360) % 360,
        pSize: dyn && by(p.szVr) === 2 ? 1 - clamp(num(p.minimumDiameter, 0) / 100, 0, 1, 0) : 0, jSize: dyn ? clamp(num(obj(p.szVr).jitter, 0) / 100, 0, 1, 0) : 0, jAngle: dyn ? clamp(num(obj(p.angleDynamics).jitter, 0) / 100, 0, 1, 0) : 0, follow: dyn && [6, 7].includes(by(p.angleDynamics)),
        scatter: clamp(scatter * 2, 0, 3, 0), build: true, pFlow: p.usePaintDynamics && (by(p.opVr) === 2 || by(p.prVr) === 2) ? 0.9 : 0,
      }))
    }
    for (const [k, t] of tips) if (!used.has(k)) out.push(brush(set, `Brush ${out.length + 1}`, { tip: 'picture', tipPic: square(t.px, t.w, t.h), size: Math.max(t.w, t.h), spacing: 0.15, build: true, pFlow: 0.3 }))
  } else throw new Refused('That brush file is from a version of Photoshop this can’t read.')
  return { brushes: out, notes: [...notes] }
}
/** Writes brushes as a file Photoshop and most other painting programs can load. Only shape, size, spacing and name fit in it. */
export function abr(list: Brush[]): Uint8Array<ArrayBuffer> {
  const f = new Bytes().u16(2, list.length)
  for (const b of list) {
    const size = Math.max(4, Math.min(300, Math.round(b.size))), n = Math.ceil(size * 1.5) + 4, d = new Doc(n, n), s = new Stroke(d, d.layer, { ...b, kind: 'paint', count: 1, scatter: 0, pFlow: 0, pSize: 0, flow: 1, taper: 0, bleed: 0, glaze: 0, edge: 0, follow: false, jSize: 0, jAngle: 0, jHue: 0, jLight: 0 }, { size, opacity: 1, rgb: [0, 0, 0], seed: 3 })
    s.add(n / 2, n / 2, 1); s.finish(); s.commit()
    const box = d.bounds(d.layer) ?? { x0: 0, y0: 0, x1: 1, y1: 1 }, w = box.x1 - box.x0, h = box.y1 - box.y0, px = d.read(d.layer, box), rows = Array.from({ length: h }, (_, y) => pack(Uint8Array.from({ length: w }, (_, x) => px[(y * w + x) * 4 + 3])))
    const o = new Bytes().u32(0).u16(Math.max(1, Math.round(b.spacing * 100)), ).u32(b.name.length + 1).u16(...[...b.name].map(c => c.charCodeAt(0)), 0).u8(1).u16(0, 0, h, w).u32(0, 0, h, w).u16(8).u8(1).u16(...rows.map(r => r.length))
    for (const r of rows) o.raw(r)
    f.u16(2).sized(o)
  }
  return f.done()
}

// ---- GIMP
export function readGbr(b: Uint8Array, set: string, r = new Read(b)): Brush {
  const from = r.at, head = r.u32(), version = r.u32(), w = r.u32(), h = r.u32(), deep = r.u32()
  if (version < 1 || version > 3 || head < 20 || w < 1 || h < 1 || w > WIDEST || h > WIDEST || (deep !== 1 && deep !== 4)) throw new Refused('That GIMP brush can’t be read.')
  let spacing = 20
  if (version > 1) { if (r.text(4) !== 'GIMP') throw new Refused('That GIMP brush can’t be read.'); spacing = r.u32() }
  const name = new TextDecoder().decode(r.take(from + head - r.at)).replace(/\0.*$/s, ''), raw = r.take(w * h * deep), px = deep === 1 ? raw : Uint8Array.from({ length: w * h }, (_, i) => raw[i * 4 + 3] * (1 - (raw[i * 4] + raw[i * 4 + 1] + raw[i * 4 + 2]) / 1100))
  return brush(set, name, { tip: 'picture', tipPic: square(px, w, h), size: Math.max(w, h), spacing: clamp(spacing / 100, 0.02, 4, 0.2), build: true, pFlow: 0.3 })
}
function readGih(b: Uint8Array, set: string): Found {
  const a = b.indexOf(10), z = b.indexOf(10, a + 1), name = new TextDecoder().decode(b.subarray(0, a)), r = new Read(b), many = parseInt(new TextDecoder().decode(b.subarray(a + 1, z))) || 1, out: Brush[] = []
  r.at = z + 1
  for (let i = 0; i < Math.min(many, 40) && r.left > 28; i++) { const x = readGbr(b, set, r); x.name = many > 1 ? `${name} ${i + 1}`.slice(0, 40) : name; out.push(x) }
  return { brushes: out, notes: many > 1 ? ['That brush changes shape as it goes. Each shape came over as a brush of its own.'] : [] }
}

// ---- MyPaint
export function readMyb(text: string, set: string, name: string): Found {
  type Setting = { base_value: number; inputs?: Record<string, [number, number][]> }
  let s: Record<string, Setting>
  try { s = (JSON.parse(text) as { settings: Record<string, Setting> }).settings } catch { throw new Refused('That MyPaint brush is in the old format, which can’t be read.') }
  if (!s) throw new Refused('That MyPaint brush can’t be read.')
  const v = (k: string, or = 0) => s[k]?.base_value ?? or, press = (k: string) => { const l = s[k]?.inputs?.pressure; return l?.length ? Math.abs(l[l.length - 1][1] - l[0][1]) : 0 }, smudge = v('smudge')
  return { notes: ['MyPaint brushes are matched by their main settings, so they’ll feel similar and not the same.'], brushes: [brush(set, name, {
    kind: smudge > 0.9 ? 'smudge' : smudge > 0.15 ? 'mix' : 'paint', pigment: smudge > 0.15, mix: clamp(smudge, 0, 0.95, 0), size: Math.exp(clamp(v('radius_logarithmic', 2), -2, 6, 2)) * 2, hard: clamp(v('hardness', 0.8), 0, 1, 0.8), opacity: clamp(v('opaque', 1), 0.05, 1, 1), flow: 0.6, build: true,
    spacing: clamp(0.5 / Math.max(0.2, v('dabs_per_actual_radius', 2) + v('dabs_per_basic_radius')), 0.03, 2, 0.1), round: clamp(1 / Math.max(1, v('elliptical_dab_ratio', 1)), 0.08, 1, 1), angle: clamp(v('elliptical_dab_angle', 90), 0, 180, 0), scatter: clamp(v('offset_by_random'), 0, 3, 0), jSize: clamp(v('radius_by_random'), 0, 1, 0), jHue: clamp(v('change_color_h'), 0, 0.5, 0),
    smooth: clamp(v('slow_tracking') / 8, 0, 0.9, 0.2), pSize: clamp(press('radius_logarithmic') / 1.5, 0, 1, 0), pFlow: clamp(press('opaque_multiply') || press('opaque'), 0, 1, 0),
  })] }
}

// ---- Procreate
/** Apple's binary settings file. */
export function plist(b: Uint8Array): unknown {
  if (new TextDecoder().decode(b.subarray(0, 6)) !== 'bplist') throw new RangeError('not a plist')
  const v = new DataView(b.buffer, b.byteOffset, b.length), t = b.length - 32, width = b[t + 6], ref = b[t + 7], count = v.getUint32(t + 12), top = v.getUint32(t + 20), table = v.getUint32(t + 28), seen = new Map<number, unknown>()
  const int = (at: number, n: number) => { let x = 0; for (let i = 0; i < n; i++) x = x * 256 + b[at + i]; return x }
  const get = (i: number, deep = 0): unknown => {
    if (!(i >= 0 && i < count) || deep > 60) throw new RangeError('bad plist')
    if (seen.has(i)) return seen.get(i)
    let at = int(table + i * width, width)
    const m = b[at++], kind = m >> 4
    let n = m & 15
    if (n === 15 && kind > 3) { const k = 1 << (b[at++] & 15); n = int(at, k); at += k }
    // Every item takes at least a byte, so a list can't be longer than the file.
    if (!(n <= b.length)) throw new RangeError('bad plist')
    let out: unknown = null
    if (m === 8 || m === 9) out = m === 9
    else if (kind === 1) out = int(at, 1 << n)
    else if (kind === 2) out = n === 2 ? v.getFloat32(at) : v.getFloat64(at)
    else if (kind === 4) out = b.subarray(at, at + n)
    else if (kind === 5) out = new TextDecoder().decode(b.subarray(at, at + n))
    else if (kind === 6) { let s = ''; for (let k = 0; k < n; k++) s += String.fromCharCode(v.getUint16(at + k * 2)); out = s }
    else if (kind === 8) out = { uid: int(at, n + 1) }
    else if (kind === 10) { const l: unknown[] = []; seen.set(i, l); for (let k = 0; k < n; k++) l.push(get(int(at + k * ref, ref), deep + 1)); return l }
    else if (kind === 13) { const o: Record<string, unknown> = {}; seen.set(i, o); for (let k = 0; k < n; k++) o[String(get(int(at + k * ref, ref), deep + 1))] = get(int(at + (n + k) * ref, ref), deep + 1); return o }
    seen.set(i, out)
    return out
  }
  return get(top)
}
const gray = (p: { w: number; h: number; px: Uint8ClampedArray }, f: (l: number, a: number) => number) => Uint8Array.from({ length: p.w * p.h }, (_, i) => f(0.3 * p.px[i * 4] + 0.59 * p.px[i * 4 + 1] + 0.11 * p.px[i * 4 + 2], p.px[i * 4 + 3] / 255))
async function readProcreate(b: Uint8Array, set: string, decode: Decode): Promise<Found> {
  const z = unzip(b), out: Brush[] = [], notes = ['Procreate brushes keep their shape and texture. How they respond is matched as closely as it can be.']
  for (const [path, file] of z) {
    if (!/(^|\/)Brush\.archive$/.test(path)) continue
    const dir = path.slice(0, -13)
    try {
      const all = (plist(await file()) as { $objects: unknown[] }).$objects, s = all.find(o => !!o && typeof o === 'object' && ('plotSpacing' in o || 'maxSize' in o)) as Record<string, unknown> | undefined
      if (!s) throw new RangeError('no settings')
      const n = (k: string, or: number) => typeof s[k] === 'number' ? s[k] as number : or, named = s.name && typeof s.name === 'object' && 'uid' in s.name ? all[(s.name as { uid: number }).uid] : s.name, shape = z.get(`${dir}Shape.png`), grain = z.get(`${dir}Grain.png`), b2: Partial<Brush> = {}
      if (shape) { const p = await decode(await shape()), inv = s.shapeInverted === true; b2.tip = 'picture'; b2.tipPic = square(gray(p, (l, a) => (inv ? 255 - l : l) * a), p.w, p.h) }
      if (grain) { const p = await decode(await grain()), inv = s.textureInverted === true; b2.grain = 'picture'; b2.grainPic = square(gray(p, l => inv ? l : 255 - l), p.w, p.h, GRAIN, true); b2.depth = clamp(n('grainDepth', 0.7), 0.1, 1, 0.7) * 0.8; b2.grainSize = clamp(n('textureScale', 0.5) * 2, 0.5, 4, 1) }
      out.push(brush(set, String(named ?? 'Procreate brush'), { ...b2, size: clamp(n('maxSize', 0.3) * 120, 2, 400, 40), spacing: clamp(n('plotSpacing', 0.05) * 1.2, 0.03, 2, 0.08), scatter: clamp(n('plotJitter', 0) * 1.5, 0, 3, 0), jAngle: clamp(n('shapeScatter', 0), 0, 1, 0), follow: Math.abs(n('shapeRotation', 0)) > 0.5, round: clamp(1 - n('shapeRoundness', 0), 0.1, 1, 1), smooth: clamp(n('plotSmoothing', 0.2), 0, 0.9, 0.2), pSize: clamp(Math.abs(n('dynamicsPressureSize', 0)), 0, 1, 0), pFlow: clamp(Math.abs(n('dynamicsPressureOpacity', 0.3)), 0, 1, 0.3), taper: clamp(n('taperSize', 0), 0, 1, 0), build: true, flow: 0.7, hard: 0.9 }))
    } catch { notes.push('Some brushes in that file couldn’t be read and were skipped.') }
  }
  return { brushes: out, notes: [...new Set(notes)] }
}

/** Reads any kind of brush file it knows, going by what's inside as well as the name. */
export async function readBrushes(file: string, b: Uint8Array, decode: Decode): Promise<Found> {
  const ext = /\.(\w+)$/.exec(file)?.[1].toLowerCase() ?? '', name = file.replace(/\.\w+$/, '').slice(0, 30) || 'Imported'
  const png = async (d: Uint8Array, as: string, set: string) => { const s = pngSize(d); if (s && Math.max(...s) > 20000) throw new RangeError('bad tip'); const p = await decode(d), clear = p.px.some((v, i) => i % 4 === 3 && v < 250); return brush(set, as, { tip: 'picture', tipPic: square(gray(p, (l, a) => clear ? a * 255 : 255 - l), p.w, p.h), size: Math.max(p.w, p.h), spacing: 0.15, build: true, pFlow: 0.3 }) }
  let out: Found
  if (b.length > 4e8) throw new Refused('That brush file is too big to open here.')
  if (ext === 'abr') out = readAbr(b, name)
  else if (ext === 'gbr') out = { brushes: [readGbr(b, name)], notes: [] }
  else if (ext === 'gih') out = readGih(b, name)
  else if (ext === 'myb') out = readMyb(new TextDecoder().decode(b), 'MyPaint', name)
  else if (ext === 'brush' || ext === 'brushset') out = await readProcreate(b, ext === 'brush' ? 'Procreate' : name, decode)
  else if (ext === 'bundle' || ext === 'zip') {
    out = { brushes: [], notes: [] }
    for (const [path, f] of unzip(b)) {
      const e = /\.(gbr|gih|abr|myb|png)$/i.exec(path)?.[1].toLowerCase(), as = path.split('/').pop()!.replace(/\.\w+$/, '')
      if (out.brushes.length >= MOST) { out.notes.push(`Only the first ${MOST} brushes were brought over.`); break }
      if (!e || (e === 'png' && !/^brushes\//.test(path))) continue
      try { const d = await f(); if (e === 'png') out.brushes.push(await png(d, as, name)); else { const x = await readBrushes(path.split('/').pop()!, d, decode); x.brushes.forEach(q => { q.set = name }); out.brushes.push(...x.brushes); out.notes.push(...x.notes) } } catch { out.notes.push('Some brushes in that file couldn’t be read and were skipped.') }
    }
    if (ext === 'bundle') out.notes.push('Krita’s presets were left out. Its brush tips came over.')
    out.notes = [...new Set(out.notes)]
  } else if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp') out = { brushes: [await png(b, name, 'Picture Tips')], notes: [] }
  else if (ext === 'sut') throw new Refused('Clip Studio brushes are in a private format. Export the tip as a PNG and import that.')
  else throw new Refused('That isn’t a brush file this can read. It takes ABR, Procreate, GIMP, MyPaint and Krita bundle files, or a PNG.')
  if (!out.brushes.length) throw new Refused('There were no brushes in that file.')
  return out
}
