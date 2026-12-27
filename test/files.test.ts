import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deflateSync } from 'node:zlib'
import { BRUSHES } from '../shared/art/brushes.ts'
import { BLENDS, Doc, newLayer } from '../shared/art/doc.ts'
import { Reader, Writer } from '../shared/bytes.ts'
import { readBrush, roomBrush, writeBrush } from '../shared/art/wire.ts'
import { picBytes } from '../shared/art/stroke.ts'
import { Bytes, psd } from '../client/src/art/files.ts'
import { type Decode, ora, readOra, readPsd, toDoc } from '../client/src/art/foreign.ts'
import { colorsIn, studied } from '../client/src/art/look.ts'
import { abr, plist, readAbr, readBrushes, readGbr, readMyb } from '../client/src/art/tips.ts'
import { unzip, zip } from '../client/src/art/zip.ts'

// Stands in for PNG, which only a browser can read.
const encode = async (px: Uint8ClampedArray, w: number, h: number) => { const o = new Uint8Array(4 + px.length); o.set([w >> 8, w & 255, h >> 8, h & 255]); o.set(px, 4); return o }
const decode: Decode = async b => ({ w: b[0] * 256 + b[1], h: b[2] * 256 + b[3], px: new Uint8ClampedArray(b.slice(4)) })
const none = () => { throw new Error('should not shrink') }
function picture() {
  const d = new Doc(200, 150), px = (w: number, h: number, f: (x: number, y: number) => number[]) => { const o = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o.set(f(x, y), (y * w + x) * 4); return o }
  d.layers = BLENDS.map((b, i) => newLayer(`Layer ${b} é`, { blend: b, opacity: (i + 5) / 30, on: i !== 3, clip: i === 5, tiles: d.tilesFrom(px(60, 50, (x, y) => [x * 4, y * 5, i * 12, (x + y) % 7 ? 255 : 90]), 60, 50, i * 6, i * 4) }))
  d.paper = [250, 240, 220]
  return d
}

test('a layered picture survives going to Photoshop and back', async () => {
  const d = picture(), o = await readPsd(psd(d)), e = toDoc(o, none)
  assert.deepEqual(o.notes, [])
  assert.deepEqual(e.paper, d.paper)
  assert.deepEqual(e.layers.map(l => [l.name, l.blend, l.on, l.clip, Math.round(l.opacity * 255)]), d.layers.map(l => [l.name, l.blend, l.on, l.clip, Math.round(l.opacity * 255)]))
  d.layers.forEach((l, i) => assert.deepEqual(e.read(e.layers[i]), d.read(l), l.name))
})

test('a layered picture survives going to OpenRaster and back', async () => {
  const d = picture()
  d.layers[5].clip = false
  const f = await ora(d, encode), e = toDoc(await readOra(f, decode), none)
  assert.deepEqual([...unzip(f).keys()][0], 'mimetype')
  assert.deepEqual(e.paper, d.paper)
  assert.deepEqual(e.layers.map(l => l.blend), d.layers.map(l => l.blend))
  d.layers.forEach((l, i) => { assert.deepEqual(e.read(e.layers[i]), d.read(l), l.name); assert.equal(e.layers[i].on, l.on) })
})

/** A 16-bit file as other programs write it: squeezed channels, a mask, and a half-hidden group. */
function deep(big: boolean) {
  const len = (b: Bytes, n: number) => big ? b.u32(0, n) : b.u32(n), W = 4, H = 2
  const chan = (v: number[]) => { const raw = Buffer.alloc(W * H * 2); for (let y = 0; y < H; y++) for (let x = 0, was = 0; x < W; x++) { const n = v[y * W + x] * 257; raw.writeUInt16BE((n - was) & 65535, (y * W + x) * 2); was = n } return new Bytes().u16(3).raw(new Uint8Array(deflateSync(raw))) }
  const heads = new Bytes(), data = new Bytes(), tag = (k: string, b: Bytes) => new Bytes().text('8BIM').text(k).sized(b)
  const layer = (name: string, key: string, op: number, chans: [number, Bytes][], extra: Bytes, mask?: Bytes) => {
    const on = chans.length > 0
    heads.u32(0, 0, on ? H : 0, on ? W : 0).u16(chans.length)
    for (const [id, b] of chans) { heads.u16(id & 65535); len(heads, b.size); data.join(b) }
    const e = new Bytes().sized(mask ?? new Bytes()).u32(0).u8(name.length).text(name)
    while ((e.size - 8 - (mask?.size ?? 0)) % 4) e.u8(0)
    heads.text('8BIM').text(key).u8(op, 0, 0, 0).sized(e.join(extra))
  }
  layer('end', 'norm', 255, [], tag('lsct', new Bytes().u32(3)))
  layer('ink', 'mul ', 128, [[-1, chan([255, 255, 255, 255, 0, 255, 255, 255])], [0, chan([10, 20, 30, 40, 50, 60, 70, 80])], [1, chan([1, 2, 3, 4, 5, 6, 7, 8])], [2, chan([200, 100, 0, 100, 200, 0, 0, 9])], [-2, new Bytes().u16(0).u16(65535, 0)]], tag('lfx2', new Bytes().u32(0)), new Bytes().u32(0, 1, 1, 3).u8(255, 0).u16(0))
  layer('group', 'pass', 128, [], tag('lsct', new Bytes().u32(1)))
  const info = new Bytes().u16(3).join(heads).join(data)
  while (info.size % 4) info.u8(0)
  const f = new Bytes().text('8BPS').u16(big ? 2 : 1).raw(new Uint8Array(6)).u16(4).u32(H, W).u16(16, 3).u32(0, 0), all = len(len(new Bytes(), 0).u32(0).text('8BIM').text('Lr16'), info.size).join(info)
  return len(f, all.size).join(all).u16(0).raw(new Uint8Array(W * H * 8)).done()
}
test('Photoshop files with 16 bits, groups and masks open, and say what was left out', async () => {
  for (const big of [false, true]) {
    const o = await readPsd(deep(big)), l = o.layers[0]
    assert.equal(o.layers.length, 1)
    assert.equal(l.name, 'ink')
    assert.equal(l.blend, 'multiply')
    assert.ok(Math.abs(l.opacity - 0.252) < 0.002)
    assert.deepEqual([...l.px.subarray(0, 16)], [10, 1, 200, 255, 20, 2, 100, 255, 30, 3, 0, 0, 40, 4, 100, 255])
    assert.equal(l.px[19], 0)
    assert.equal(o.paper, null)
    assert.ok(o.notes.some(n => n.includes('Layer effects')) && o.notes.some(n => n.includes('Groups')) && o.notes.some(n => n.includes('16')))
  }
})

test('damaged files are turned away, never half read', async () => {
  const good = psd(picture()), f = await ora(picture(), encode)
  for (let i = 0; i < 60; i++) {
    const bad = good.slice(0, 30 + Math.floor(Math.random() * 4000)), odd = good.slice()
    for (let k = 0; k < 6; k++) odd[26 + Math.floor(Math.random() * 3000)] = Math.random() * 256
    await assert.rejects(readPsd(bad))
    await readPsd(odd).catch(() => {})
    await readOra(f.slice(0, Math.floor(Math.random() * f.length)), decode).catch(() => {})
  }
  await assert.rejects(readBrushes('x.abr', new Uint8Array([0, 6, 0, 2, 1]), decode))
  await assert.rejects(readBrushes('x.sut', new Uint8Array(9), decode), /Clip Studio/)
})

test('brushes come in from other programs with their shape, size and spacing', async () => {
  const back = readAbr(abr(BRUSHES.slice(0, 7)), 'Mine').brushes
  assert.deepEqual(back.map(b => b.name), BRUSHES.slice(0, 7).map(b => b.name))
  back.forEach((b, i) => { assert.ok(Math.abs(b.size - BRUSHES[i].size) <= Math.max(4, BRUSHES[i].size * 0.2), `${b.name} ${b.size} ${BRUSHES[i].size}`); assert.ok(Math.max(...picBytes(b.tipPic!).slice(1)) > 100) })

  // The modern kind: shapes in one part of the file, settings in another.
  const word = (s: string) => new Bytes().u32(s.length + 1).u16(...[...s].map(c => c.charCodeAt(0)), 0), key = (s: string) => s.length === 4 ? new Bytes().u32(0).text(s) : new Bytes().u32(s.length).text(s)
  const real = (n: number) => { const b = Buffer.alloc(8); b.writeDoubleBE(n); return new Uint8Array(b) }, obj = (l: [string, Bytes][]) => { const o = word('').join(key('null')).u32(l.length); for (const [k, v] of l) o.join(key(k)).join(v); return o }
  const unit = (u: string, n: number) => new Bytes().text('UntF').text(u).raw(real(n)), text = (s: string) => new Bytes().text('TEXT').join(word(s)), sub = (l: [string, Bytes][]) => new Bytes().text('Objc').join(obj(l)), id = 'a1b2c3d4-0000-1111-2222-333344445555'
  const tip = new Bytes().u8(36).text(id).raw(new Uint8Array(301 - 37)).u32(0, 0, 3, 5).u16(8).u8(0).raw([0, 0, 255, 0, 0, 0, 255, 255, 255, 0, 0, 0, 255, 0, 0]), samp = new Bytes().sized(tip)
  while (samp.size % 4) samp.u8(0)
  const desc = new Bytes().u32(16).join(obj([['Brsh', new Bytes().text('VlLs').u32(1).join(sub([['Nm  ', text('Leafy')], ['Brsh', sub([['Dmtr', unit('#Pxl', 64)], ['Angl', unit('#Ang', 30)], ['Rndn', unit('#Prc', 50)], ['Spcg', unit('#Prc', 40)], ['sampledData', text(id)]])], ['useScatter', new Bytes().text('bool').u8(1)], ['scatterDynamics', sub([['jitter', unit('#Prc', 50)]])]]))]]))
  while (desc.size % 4) desc.u8(0)
  const [b] = readAbr(new Bytes().u16(6, 2).text('8BIMsamp').sized(samp).text('8BIMdesc').sized(desc).done(), 'Nature').brushes
  assert.deepEqual([b.name, b.size, b.spacing, b.round, b.angle, b.scatter, b.set], ['Leafy', 64, 0.4, 0.5, 330, 1, 'Nature'])
  assert.deepEqual([...picBytes(b.tipPic!)].slice(0, 16), [5, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 0])

  const name = new TextEncoder().encode('Dot\0'), gbr = readGbr(new Bytes().u32(28 + name.length, 2, 2, 2, 1).text('GIMP').u32(50).raw(name).raw([255, 0, 0, 255]).done(), 'G')
  assert.deepEqual([gbr.name, gbr.spacing, ...picBytes(gbr.tipPic!)], ['Dot', 0.5, 2, 255, 0, 0, 255])
  assert.equal(readMyb(JSON.stringify({ version: 3, settings: { radius_logarithmic: { base_value: 2 }, smudge: { base_value: 0.5 }, hardness: { base_value: 0.3 } } }), 'M', 'Blend').brushes[0].kind, 'mix')
})

test('a Procreate brush brings its name, shape and texture', async () => {
  const settings = Uint8Array.from(Buffer.from('YnBsaXN0MDDUAQIDBAUGFhlZJGFyY2hpdmVyWCRvYmplY3RzVCR0b3BYJHZlcnNpb25fEA9OU0tleWVkQXJjaGl2ZXKjBwgVVSRudWxs1gkKCwwNDg8QERITFF8QFGR5bmFtaWNzUHJlc3N1cmVTaXplV21heFNpemVUbmFtZVtwbG90U3BhY2luZ11zaGFwZUludmVydGVkXHNoYXBlU2NhdHRlciM/4zMzMzMzMyM/4AAAAAAAAIACIz+5mZmZmZmaCCM/0AAAAAAAAGkASQBuAGsAeQAgAEMAYQBmAOnRFxhUcm9vdIABEgABhqAIERskKTJESE5bcnp/i5mmr7i6w8TN4OPo6gAAAAAAAAEBAAAAAAAAABoAAAAAAAAAAAAAAAAAAADv', 'base64'))
  assert.ok((plist(settings) as { $objects: unknown[] }).$objects.length === 3)
  const px = (v: number[]) => encode(new Uint8ClampedArray(v.flatMap(n => [n, n, n, 255])), 2, 2), file = zip([['Set/One/Brush.archive', settings], ['Set/One/Shape.png', await px([255, 0, 0, 255])], ['Set/One/Grain.png', await px([0, 255, 255, 0])]])
  const { brushes: [b] } = await readBrushes('Pack.brushset', file, decode)
  assert.deepEqual([b.name, b.set, b.size, b.pSize, b.jAngle], ['Inky Café', 'Pack', 60, 0.6, 0.25])
  assert.deepEqual([...picBytes(b.tipPic!)], [2, 255, 0, 0, 255])
  // It can go into a room too, with ordinary paper for its texture.
  const w = new Writer()
  writeBrush(w, roomBrush(b))
  const back = readBrush(new Reader(w.done()))
  assert.equal(back.tipPic, b.tipPic)
  assert.equal(back.grain, 'rough')
})

test('references give up their colors, their values, and an uneven light', () => {
  const w = 120, h = 80, px = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set(x < 60 ? [200, 30, 30, 255] : y < 70 ? [20, 40, 160, 255] : [250, 230, 40, 255], (y * w + x) * 4)
  assert.deepEqual(colorsIn(px, 3).map(String).sort(), ['20,40,160', '200,30,30', '250,230,40'])
  const v = studied(px, w, h, { mode: 'values', levels: 3, even: 0, blur: 0 })
  assert.ok(new Set(v.filter((_, i) => i % 4 === 0)).size <= 3)
  // One gray wall, lit from the left.
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const g = 220 - x * 1.4; px.set([g, g, g, 255], (y * w + x) * 4) }
  const e = studied(px, w, h, { mode: 'color', levels: 5, even: 100, blur: 0 }), at = (a: Uint8ClampedArray, x: number) => a[(40 * w + x) * 4]
  assert.ok(at(px, 5) - at(px, 114) > 140)
  assert.ok(Math.abs(at(e, 5) - at(e, 114)) < 25, `${at(e, 5)} ${at(e, 114)}`)
})
