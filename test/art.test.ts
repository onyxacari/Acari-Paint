import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BRUSHES } from '../shared/art/brushes.ts'
import { BLENDS, Doc, type RGB, keyOf, newLayer } from '../shared/art/doc.ts'
import { FILTERS, filtered, flood, guess, lift, over, turned } from '../client/src/art/edit.ts'
import { gif, lzw, pack, psd } from '../client/src/art/files.ts'
import { Stroke, turns } from '../shared/art/stroke.ts'
import { type Line, anchors, cut, distance, drawn, lineAt, lineId, moved, pulled, relined } from '../shared/art/lines.ts'
import { freshLight, inflate, lit } from '../shared/art/light.ts'
import { blendPaint } from '../shared/art/pigment.ts'

const draw = (d: Doc, id: string, pts: [number, number][], over = {}) => {
  const b = BRUSHES.find(x => x.id === id)!, s = new Stroke(d, d.layer, b, { size: 30, opacity: 1, rgb: [200, 40, 30] as RGB, seed: 4, taper: true, ...over })
  for (const [x, y] of pts) s.add(x, y, 0.8)
  s.finish()
  for (let i = 0; i < 6 && s.seep(); i++);
  s.commit()
}
const LINE: [number, number][] = Array.from({ length: 12 }, (_, i) => [20 + i * 22, 100 + Math.sin(i) * 30])
const at = (d: Doc, x: number, y: number) => [...d.flat().subarray((y * d.w + x) * 4, (y * d.w + x) * 4 + 4)]

test('every brush leaves a mark, and undo and redo put back exactly what was there', () => {
  for (const b of BRUSHES) {
    const d = new Doc(300, 200)
    draw(d, 'round-brush', [[30, 60], [150, 140], [270, 60]], { rgb: [30, 90, 200] })
    const before = d.flat()
    draw(d, b.id, LINE, { size: Math.min(60, b.size) })
    const after = d.flat()
    assert.notDeepEqual(after, before, `${b.name} should change the picture`)
    d.undo()
    assert.deepEqual(d.flat(), before, `${b.name} should undo`)
    d.redo()
    assert.deepEqual(d.flat(), after, `${b.name} should redo`)
    // The shared stroke buffer must come back clean, or the next stroke would carry old paint.
    const e = new Doc(300, 200)
    draw(e, 'technical-pen', [[5, 5], [6, 6]], { size: 2 })
    assert.equal(at(e, 150, 110)[0], 255, `${b.name} left paint in the buffer`)
  }
})

test('selections, locks, clipping and the eraser all hold paint back', () => {
  const d = new Doc(300, 200)
  d.sel = new Uint8Array(300 * 200).map((_, i) => i % 300 < 150 ? 255 : 0)
  draw(d, 'studio-pen', [[20, 100], [280, 100]], { size: 60, taper: false })
  assert.equal(d.read(d.layer)[(100 * 300 + 100) * 4 + 3], 255)
  assert.equal(d.read(d.layer)[(100 * 300 + 200) * 4 + 3], 0)
  d.sel = null
  d.layer.alpha = true
  const shape = d.read(d.layer).filter((_, i) => i % 4 === 3)
  for (const id of ['marker', 'oil', 'smudge', 'push']) draw(d, id, LINE, { rgb: [0, 200, 0] })
  assert.deepEqual(d.read(d.layer).filter((_, i) => i % 4 === 3), shape, 'a transparency lock keeps the outline')
  d.layer.alpha = false
  d.add(newLayer('Shade', { clip: true }))
  draw(d, 'studio-pen', [[20, 100], [280, 100]], { size: 60, taper: false, rgb: [0, 0, 255] })
  assert.equal(at(d, 100, 100)[2], 255)
  assert.deepEqual(at(d, 220, 100), [255, 255, 255, 255], 'clipped paint stays inside the layer below')
  d.at = 0
  draw(d, 'studio-pen', [[60, 100], [120, 100]], { size: 60, taper: false, erase: true })
  assert.deepEqual(at(d, 90, 100), [255, 255, 255, 255])
})

test('blending is right for known colours and never leaves the range', () => {
  const d = new Doc(8, 8), px = (c: RGB, a = 255) => new Uint8ClampedArray(8 * 8 * 4).map((_, i) => i % 4 === 3 ? a : c[i % 4])
  d.layers = [newLayer('a', { tiles: d.tilesFrom(px([200, 100, 50]), 8, 8) }), newLayer('b', { tiles: d.tilesFrom(px([100, 200, 250], 128), 8, 8) })]
  for (const b of BLENDS) { d.layers[1].blend = b; for (const v of at(d, 3, 3)) assert.ok(v >= 0 && v <= 255, b) }
  d.layers[1] = newLayer('b', { tiles: d.tilesFrom(px([128, 128, 128]), 8, 8), blend: 'multiply' })
  assert.deepEqual(at(d, 1, 1), [100, 50, 25, 255])
  d.layers[1].blend = 'screen'
  assert.deepEqual(at(d, 1, 1), [228, 178, 153, 255])
  const seen = d.flat()
  d.merge(0, 1)
  assert.deepEqual(d.flat(), seen, 'merging looks the same')
  d.undo()
  assert.equal(d.layers.length, 2)
})

test('mirrors and kaleidoscopes draw the same thing on every side', () => {
  const d = new Doc(256, 256)
  draw(d, 'technical-pen', [[60, 30], [100, 70], [70, 110]], { turns: turns('radial', 128, 128), size: 8 })
  const a = d.read(d.layer), dark = (x: number, y: number) => a[(y * 256 + x) * 4 + 3]
  let off = 0
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) if (Math.abs(dark(x, y) - dark(255 - x, y)) > 40 || Math.abs(dark(x, y) - dark(x, 255 - y)) > 40) off++
  assert.ok(off < 20, `${off} pixels differ`)
})

test('fills stop at lines, lifting and laying back changes nothing, and turning four times comes home', () => {
  const w = 60, h = 40, px = new Uint8ClampedArray(w * h * 4).fill(255)
  for (let y = 0; y < h; y++) for (let z = 0; z < 3; z++) px[(y * w + 30) * 4 + z] = 0
  const m = flood(px, w, h, 5, 5, 20, 0)
  assert.equal(m.reduce((n, v) => n + (v ? 1 : 0), 0), 30 * h)
  const d = new Doc(300, 200)
  draw(d, 'oil', LINE)
  d.sel = new Uint8Array(300 * 200).map((_, i) => i % 300 < 130 ? 255 : 0)
  const seen = d.read(d.layer), { up, rest } = lift(d, d.layer)
  assert.deepEqual(d.read({ ...d.layer, tiles: over(up, rest) }).filter((_, i) => i % 4 === 3), seen.filter((_, i) => i % 4 === 3))
  let t = { px: px.slice(), w, h }
  for (let i = 0; i < 4; i++) t = turned(t.px, t.w, t.h, 'right')
  assert.deepEqual(t.px, px)
})

test('filters at rest do nothing, and keep to the selection', () => {
  const d = new Doc(300, 200)
  draw(d, 'hard-airbrush', LINE)
  const seen = d.read(d.layer)
  for (const f of FILTERS.slice(0, 3)) {
    const px = d.read({ ...d.layer, tiles: filtered(d, d.layer, f, Object.fromEntries(f.dials.map(x => [x[0], 0]))) })
    assert.ok(px.every((v, i) => Math.abs(v - seen[i]) <= 1), f.name)
  }
  d.sel = new Uint8Array(300 * 200)
  for (const f of FILTERS) assert.deepEqual(d.read({ ...d.layer, tiles: filtered(d, d.layer, f, Object.fromEntries([...f.dials.map(x => [x[0], x[4] || 20]), ...(f.picks ?? []).map(p => [p[0], p[3]])])) }).filter((_, i) => i % 4 === 3), seen.filter((_, i) => i % 4 === 3), f.name)
})

test('rough shapes are recognised, and scribbles are left alone', () => {
  const loop = (n: number, f: (t: number) => [number, number]) => Array.from({ length: n }, (_, i) => { const [x, y] = f(i / (n - 1)); return { x: x + Math.sin(i * 7) * 1.5, y: y + Math.cos(i * 5) * 1.5 } })
  const along = (c: [number, number][]) => (t: number): [number, number] => { const v = Math.min(t * (c.length - 1), c.length - 1.0001), i = v | 0, u = v - i; return [c[i][0] + (c[i + 1][0] - c[i][0]) * u, c[i][1] + (c[i + 1][1] - c[i][1]) * u] }
  assert.equal(guess(loop(40, t => [t * 200, t * 80]))?.kind, 'line')
  assert.equal(guess(loop(60, t => [Math.cos(t * 6.2) * 80, Math.sin(t * 6.2) * 80]))?.kind, 'ellipse')
  assert.equal(guess(loop(60, t => [Math.cos(t * 6.2) * 140, Math.sin(t * 6.2) * 60]))?.kind, 'ellipse')
  assert.equal(guess(loop(80, along([[0, 0], [200, 4], [204, 120], [2, 118], [0, 0]])))?.pts.length, 5)
  assert.equal(guess(loop(80, along([[100, 0], [200, 160], [0, 160], [100, 0]])))?.pts.length, 4)
  assert.equal(guess(loop(60, t => [t * 300, Math.sin(t * 20) * 60])), null)
})

/** Undoes GIF packing, to prove what was written can be read. */
function unlzw(b: Uint8Array) {
  const data: number[] = []
  for (let i = 0; b[i]; i += b[i] + 1) data.push(...b.subarray(i + 1, i + 1 + b[i]))
  const out: number[] = []
  let bit = 0, size = 9, dict: number[][] = [], prev: number[] | null = null
  const reset = () => { dict = Array.from({ length: 258 }, (_, i) => [i]); size = 9; prev = null }
  reset()
  for (;;) {
    let c = 0
    for (let i = 0; i < size; i++, bit++) c |= ((data[bit >> 3] >> (bit & 7)) & 1) << i
    if (c === 256) { reset(); continue }
    if (c === 257) return Uint8Array.from(out)
    const e: number[] = dict[c] ?? [...prev!, prev![0]]
    for (const v of e) out.push(v)
    if (prev && dict.length < 4096) dict.push([...prev, e[0]])
    if (dict.length === 1 << size && size < 12) size++
    prev = e
  }
}
test('Photoshop and GIF files hold the picture', () => {
  const noise = Uint8Array.from({ length: 30000 }, (_, i) => (i * i * 31 + (i >> 5)) & 255)
  assert.deepEqual(unlzw(lzw(noise)), noise)
  assert.deepEqual([...pack(Uint8Array.from([1, 1, 1, 1, 2, 3, 3]))], [253, 1, 2, 2, 3, 3])
  const d = new Doc(300, 200)
  draw(d, 'oil', LINE)
  d.add(newLayer('Über', { blend: 'multiply', opacity: 0.5 }))
  draw(d, 'marker', LINE)
  const b = psd(d), v = new DataView(b.buffer), text = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n))
  assert.equal(text(0, 4), '8BPS')
  assert.deepEqual([v.getUint32(14), v.getUint32(18)], [200, 300])
  assert.equal(v.getInt16(42), 3, 'paper and two layers')
  // Skip past the layers to the finished picture, and unpack its first channel.
  let i = 34 + 4 + v.getUint32(34)
  assert.equal(v.getUint16(i), 1)
  const rows = Array.from({ length: 600 }, (_, y) => v.getUint16(i + 2 + y * 2))
  i += 2 + 1200
  assert.equal(i + rows.reduce((a, n) => a + n, 0), b.length)
  const red: number[] = []
  for (let y = 0; y < 200; y++) for (const end = i + rows[y]; i < end;) { const n = v.getInt8(i++); if (n >= 0) { red.push(...b.subarray(i, i + n + 1)); i += n + 1 } else { for (let k = 0; k <= -n; k++) red.push(b[i]); i++ } }
  assert.deepEqual(red, [...d.flat().filter((_, k) => k % 4 === 0)])
  const g = gif([d.flat(), d.flat()], 300, 200, 12)
  assert.equal(String.fromCharCode(...g.subarray(0, 6)), 'GIF89a')
  assert.equal(g[g.length - 1], 0x3b)
  assert.ok(keyOf(1, 2) === 513)
})

const pen = BRUSHES.find(b => b.id === 'studio-pen')!
const line = (pts: number[], over: Partial<Line> = {}): Line => ({ id: lineId(), brush: pen, size: 18, opacity: 0.8, rgb: [20, 60, 160], seed: 9, taper: true, tidy: false, pigment: true, turns: turns('off', 0, 0), pts, ...over })
const wave = (y: number) => Array.from({ length: 20 }, (_, i) => [30 + i * 13, y + Math.sin(i / 2) * 25, 0.4 + (i % 5) / 10]).flat()

test('changing one line and drawing again only there matches drawing the whole layer', () => {
  const d = new Doc(320, 240), all = { x0: 0, y0: 0, x1: 320, y1: 240 }, l = newLayer('Lines', { lines: [] })
  d.layers = [l]
  const a = line(wave(60)), b = line(wave(90), { brush: BRUSHES.find(x => x.id === 'charcoal')!, size: 40 }), c = line(wave(120), { turns: turns('vertical', 160, 120), rgb: [200, 30, 30] }), w = line(wave(170), { brush: BRUSHES.find(x => x.id === 'wet-wash')!, size: 40 })
  const put = (n: string, to: Line[]) => d.setLines(n, l, to, relined(d, l, to))
  const same = (n: string) => assert.deepEqual(d.flat(), (() => { const f = new Doc(320, 240); f.layers = [newLayer('', { tiles: drawn(320, 240, new Map(), l.lines!, all) })]; return f.flat() })(), n)
  put('draw', [a, b, c, w]); same('drawn')
  const first = d.flat()
  put('thicker', [a, { ...b, size: 55 }, c, w]); same('thicker')
  put('swap', [a, { ...b, brush: pen }, c, { ...w, brush: pen }]); same('another brush')
  const bend = anchors(a, 3)
  assert.ok(bend.length > 4)
  put('bend', [pulled(a, bend, 2, 0, 40), b, c, w]); same('bent')
  put('cut', cut(l.lines!, [{ x: 150, y: 0 }, { x: 150, y: 239 }], 10)); same('cut')
  assert.ok(l.lines!.length >= 7)
  while (l.lines!.length !== 4 || l.lines![1] !== b || l.lines![0] !== a) d.undo()
  assert.deepEqual(d.flat(), first)
  assert.equal(lineAt(l.lines!, 30 + 13, 60 + Math.sin(0.5) * 25, 6), a)
  const m = moved(c, [2, 0, 0, 2, 10, 20])
  assert.equal(m.size, 36)
  assert.ok(distance(m, m.pts[3], m.pts[4]).d < 1e-9)
  // The reflection grows and shifts along with the line.
  const t = c.turns[1], u = m.turns[1], q = [t[0] * c.pts[3] + t[4], c.pts[4]]
  assert.ok(Math.abs(u[0] * m.pts[3] + u[2] * m.pts[4] + u[4] - (q[0] * 2 + 10)) < 1e-6)
})

test('a lamp lights the side it is on, and the shadow falls on the other', () => {
  const w = 240, h = 200, px = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (Math.hypot(x - 120, y - 100) < 50) px.set([120, 120, 200, 255], (y * w + x) * 4)
  const f = inflate(px, w, h, true)
  // A flat circle becomes half a ball.
  assert.ok(Math.abs(f.high[101 * f.gw + 121] - 50) < 4, String(f.high[101 * f.gw + 121]))
  const look = (x: number) => { const t = lit(f, { ...freshLight(w, h), x, y: 100, z: 0.3 }); return (X: number, Y: number) => { const q = t.get(keyOf(X >> 7, Y >> 7)); return q ? [...q.subarray(((Y & 127) * 128 + (X & 127)) * 4, ((Y & 127) * 128 + (X & 127)) * 4 + 4)] : [0, 0, 0, 0] } }
  const left = look(0), right = look(239)
  assert.ok(left(80, 100)[1] > left(160, 100)[1] + 40)
  assert.ok(right(160, 100)[1] > right(80, 100)[1] + 40)
  assert.ok(left(178, 100)[3] > 40 && left(62, 100)[3] < 10)
  assert.ok(right(62, 100)[3] > 40 && right(178, 100)[3] < 10)
})

test('blue and yellow make green, and every color mixed with itself stays put', () => {
  const [r, g, b] = blendPaint([0, 0, 255], [255, 255, 0], 0.5)
  assert.ok(g > r * 2 && g > b * 1.3, `${r},${g},${b}`)
  for (const c of [[0, 0, 0], [255, 255, 255], [12, 200, 90], [250, 20, 130]] as RGB[]) blendPaint(c, c, 0.4).forEach((v, i) => assert.ok(Math.abs(v - c[i]) < 1.5, `${c}`))
})
