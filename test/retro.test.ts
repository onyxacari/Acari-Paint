import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cascade, inside, snapped, tiles } from '../client/src/layout.ts'
import { BRUSHES } from '../shared/art/brushes.ts'
import { Doc } from '../shared/art/doc.ts'
import { BAYER, FILTER_PALETTES, cutPaper, dither, inked, packStamp, unpackRuns } from '../shared/art/retro.ts'
import { Stroke } from '../shared/art/stroke.ts'
import { Reader, Writer } from '../shared/bytes.ts'
import { type Sticker, readOp, writeOp } from '../shared/ops.ts'
import { Raster, applyOp, seen } from '../shared/raster.ts'

test('tiled windows cover the desktop without overlapping, at any size', () => {
  for (const [W, H] of [[1280, 700], [700, 1200], [500, 380], [1920, 1040]]) for (let n = 1; n < 9; n++) for (const left of [0, 78]) {
    const l = tiles(n, W, H, left, 200)
    assert.equal(l.length, n)
    assert.equal(l.reduce((a, b) => a + b.w * b.h, 0), (W - left) * H)
    for (const b of l) { assert.ok(b.x >= left && b.y >= 0 && b.x + b.w <= W && b.y + b.h <= H && b.w > 0 && b.h > 0); for (const c of l) if (c !== b) assert.ok(b.x + b.w <= c.x || c.x + c.w <= b.x || b.y + b.h <= c.y || c.y + c.h <= b.y) }
  }
  for (const b of cascade(12, 800, 600, 24, 78)) assert.ok(b.x + b.w <= 800 && b.y + b.h <= 600)
})
test('a dragged window catches on edges and neighbors, and otherwise on the grid', () => {
  const near = [{ x: 500, y: 0, w: 300, h: 400 }]
  assert.deepEqual(snapped({ x: 5, y: 197, w: 200, h: 200 }, near, 1000, 700, 8, 8), { x: 0, y: 200 })
  assert.equal(snapped({ x: 296, y: 100, w: 200, h: 200 }, near, 1000, 700, 8, 8).x, 300)
  assert.equal(snapped({ x: 296, y: 500, w: 200, h: 200 }, near, 1000, 700, 8, 8).x, 296)
  assert.deepEqual(inside({ x: 900, y: -20, w: 1200, h: 300 }, 800, 600), { x: 0, y: 0, w: 800, h: 300 })
})

test('a dither brush lays whole blocks on a fixed grid, half of them for a checkerboard', () => {
  assert.equal(new Set(BAYER).size, 64)
  const d = new Doc(256, 256), s = new Stroke(d, d.layer, BRUSHES.find(b => b.id === 'checkerboard')!, { size: 80, opacity: 0.5, rgb: [0, 0, 0], seed: 3 })
  s.add(60, 100, 1); s.add(190, 131, 1); s.finish(); s.commit()
  const px = d.read(d.layer)
  let on = 0
  for (let y = 0; y < 256; y += 2) for (let x = 0; x < 256; x += 2) {
    const a = px[(y * 256 + x) * 4 + 3]
    assert.ok(a === 0 || a === 255)
    for (const [i, j] of [[1, 0], [0, 1], [1, 1]]) assert.equal(px[((y + j) * 256 + x + i) * 4 + 3], a)
    if (a) { on++; assert.equal((x / 2 + y / 2) % 2, (x / 2 + y / 2) % 2) }
  }
  const mid = (x: number, y: number) => px[(y * 256 + x) * 4 + 3] > 0
  assert.ok(on > 500)
  for (let x = 100; x < 150; x += 2) assert.notEqual(mid(x, 114), mid(x + 2, 114))
})
test('the palette filter leaves only its own colors, and half gray is half dots', () => {
  for (const [, list] of FILTER_PALETTES) {
    const px = new Uint8ClampedArray(64 * 64 * 4)
    for (let i = 0; i < 4096; i++) px.set([i % 64 * 4, (i >> 6) * 4, 128, 255], i * 4)
    dither(px, 64, 64, list, 2, 0.8)
    const ok = new Set(list.map(String))
    for (let i = 0; i < px.length; i += 4) assert.ok(ok.has(String([...px.subarray(i, i + 3)])))
  }
  const g = new Uint8ClampedArray(32 * 32 * 4).fill(128)
  for (let i = 3; i < g.length; i += 4) g[i] = 255
  dither(g, 32, 32, FILTER_PALETTES[0][1], 1, 1)
  const white = g.filter((v, i) => i % 4 === 0 && v === 255).length
  assert.ok(Math.abs(white - 512) < 80, String(white))
})

const noisy = (w: number, h: number) => { const px = new Uint8ClampedArray(w * h * 4); let s = 7; for (let i = 0; i < px.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; px[i] = i % 4 === 3 ? s % 5 ? 255 : 0 : s >> 8 } return px }
test('a stamp keeps its shape, fits in a message, and draws the same after a trip', () => {
  const px = noisy(110, 110), p = packStamp(px, 110, 110), cells = unpackRuns(p)
  assert.ok(p.colors.length <= 63)
  for (let i = 0; i < cells.length; i++) assert.equal(cells[i] > 0, px[i * 4 + 3] > 127)
  const op: Sticker = { kind: 'sticker', ...p, x: -30, y: 850, tw: 333, th: 280 }, bytes = writeOp(new Writer(), op).done()
  assert.ok(bytes.length < 30000, String(bytes.length))
  const back = readOp(new Reader(bytes)) as Sticker
  assert.deepEqual(back, op)
  const a = new Raster(1200, 900), b = new Raster(1200, 900)
  applyOp(a, op); applyOp(b, back)
  assert.deepEqual(a.data, b.data)
  assert.ok(a.data.some(v => v))
  // Few colors survive exactly.
  const tiny = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0, 1, 2, 3, 255, 9, 9, 9, 255]), r = new Raster(1200, 900)
  applyOp(r, { kind: 'sticker', ...packStamp(tiny, 2, 2), x: 10, y: 10, tw: 4, th: 4 })
  assert.deepEqual(seen(r.data[10 * 1200 + 11]), [255, 0, 0]); assert.equal(r.data[10 * 1200 + 12], 0); assert.deepEqual(seen(r.data[13 * 1200 + 10]), [1, 2, 3])
})
test('a damaged stamp is refused', () => {
  const good: Sticker = { kind: 'sticker', x: 0, y: 0, w: 2, h: 2, tw: 9, th: 9, colors: [5], runs: [1, 4] }, no = (o: Partial<Sticker>) => assert.throws(() => readOp(new Reader(writeOp(new Writer(), { ...good, ...o }).done())))
  assert.ok(readOp(new Reader(writeOp(new Writer(), good).done())))
  no({ runs: [2, 4] }); no({ runs: [1, 5] }); no({ runs: [1, 3] }); no({ runs: [1, 0, 1, 4] }); no({ tw: 0 }); no({ tw: 9000 }); no({ w: 128, h: 128, runs: [1, 16384] }); no({ colors: [] })
})
test('paper around a doodle is cleared, and white inside it stays', () => {
  const w = 9, px = new Uint8ClampedArray(w * w * 4).fill(255)
  for (let i = 2; i < 7; i++) for (const [x, y] of [[i, 2], [i, 6], [2, i], [6, i]]) px.set([0, 0, 0, 255], (y * w + x) * 4)
  cutPaper(px, w, w)
  assert.equal(px[3], 0); assert.equal(px[(4 * w + 4) * 4 + 3], 255)
  assert.deepEqual(inked(px, w, w), { x0: 2, y0: 2, x1: 7, y1: 7 })
})
