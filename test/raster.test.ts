import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Reader, Writer } from '../shared/bytes.ts'
import { type BrushStroke, type Op, type Stroke, readOp, writeOp } from '../shared/ops.ts'
import { Raster, applyOp, drawStroke, floodFill, ink } from '../shared/raster.ts'
import { Sheet } from '../shared/sheet.ts'
import { BRUSHES } from '../shared/art/brushes.ts'
import { BrushRun, work } from '../shared/art/run.ts'
import { colorOf } from '../shared/constants.ts'
import { sameBytes } from './util.ts'

let seed = 7
const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
/** What a brush looks like once it has been through the wire. */
const sent = <T extends Op>(op: T) => readOp(new Reader(writeOp(new Writer(), op).done())) as T
export function randomBrush(at = rnd(BRUSHES.length), n = 3 + rnd(12)): BrushStroke {
  const b = BRUSHES[at]
  let x = rnd(9600), y = rnd(7200)
  const pts = [x, y, rnd(256)]
  for (let i = 0; i < n; i++) { x += rnd(401) - 200; y += rnd(401) - 200; pts.push(x, y, rnd(256)) }
  return sent({ kind: 'brush', color: rnd(3) ? colorOf(rnd(256), rnd(256), rnd(256)) : rnd(59), size: 1 + rnd(Math.min(70, b.size)), opacity: 1 + rnd(255), brush: b, seed: 1 + rnd(1e9), taper: !rnd(2), mirror: rnd(9) ? 0 : rnd(5), pts, ms: rnd(900) })
}
export function randomOp(): Op {
  const k = rnd(15)
  if (k > 11) return randomBrush()
  if (k === 0) return { kind: 'fill', color: rnd(2) ? rnd(32) : colorOf(rnd(256), rnd(256), rnd(256)), x: rnd(1200), y: rnd(900) }
  if (k === 1) { const x = rnd(1000), y = rnd(700); return { kind: 'move', pts: [x, y, x + rnd(200), y + 9, x + 90, y + rnd(200)], dx: rnd(900) - 450, dy: rnd(900) - 450 } }
  if (k === 2) return { kind: 'stamp', color: rnd(59), x: rnd(1300) - 60, y: rnd(1000) - 60, w: 40, h: 12, scale: 1 + rnd(6), runs: [5, 30, 61, 100, 9, 200] }
  let x = rnd(1200), y = rnd(900)
  const pts = [x, y]
  for (let i = rnd(40); i > 0; i--) { x += rnd(61) - 30; y += rnd(61) - 30; pts.push(x, y) }
  return { kind: 'stroke', color: rnd(59), size: 1 + rnd(60), shape: rnd(6), pts, ms: rnd(900) }
}

test('operations survive encoding, including negative coordinates', () => {
  for (let i = 0; i < 200; i++) {
    const op = randomOp()
    assert.deepEqual(readOp(new Reader(writeOp(new Writer(), op).done())), op)
  }
  const edge: Stroke = { kind: 'stroke', color: 1, size: 5, shape: 0, pts: [-50, -3, 1300, 950], ms: 70000 }
  assert.deepEqual(readOp(new Reader(writeOp(new Writer(), edge).done())), edge)
})

test('malformed operations throw instead of drawing', () => {
  for (const bytes of [[], [9], [0, 99, 5, 0, 0, 0], [0, 1, 0, 0, 0, 0], [0, 1, 5, 0, 0], [1, 99, 0, 0, 0, 0], [0, 1, 5, 6, 0, 0, 0, 0], [4, 0, 0, 2, 0, 0, 0, 0], [5, 1, 1, 0, 0, 2, 2, 1, 9], [5, 1, 0, 0, 0, 2, 2, 0]])
    assert.throws(() => readOp(new Reader(new Uint8Array(bytes))), RangeError)
})

test('drawing a stroke in pieces, or clipped, matches drawing it whole', () => {
  for (let i = 0; i < 60; i++) {
    const s = { ...(randomOp() as Stroke) }
    if (s.kind !== 'stroke') continue
    const whole = new Raster(1200, 900), bits = new Raster(1200, 900), clipped = new Raster(1200, 900)
    drawStroke(whole, s, whole.full())
    const n = s.pts.length / 2
    for (let f = 0; f < n; f += 3) drawStroke(bits, s, bits.full(), f, Math.min(n, f + 3), false)
    drawStroke(bits, s, bits.full(), n, n, true)
    assert.ok(sameBytes(whole.data, bits.data), `pieces differ on stroke ${i}`)
    for (const [x, y] of [[0, 0], [600, 0], [0, 450], [600, 450]]) drawStroke(clipped, s, { x0: x, y0: y, x1: x + 600, y1: y + 450 })
    assert.ok(sameBytes(whole.data, clipped.data), `clipping differs on stroke ${i}`)
  }
})

test('flood fill stays inside a closed outline', () => {
  const r = new Raster(100, 100)
  for (let i = 20; i <= 80; i++) for (const o of [20 * 100 + i, 80 * 100 + i, i * 100 + 20, i * 100 + 80]) r.data[o] = 4
  floodFill(r, 50, 50, 6)
  assert.equal(r.data.filter(v => v === 6).length, 59 * 59)
  assert.equal(r.data[0], 0)
  assert.equal(floodFill(r, 50, 50, 6), null)
})

test('moving part of a drawing takes it with nothing left behind, and lettering lands where it should', () => {
  const r = new Raster(100, 100)
  r.data[20 * 100 + 20] = 7
  applyOp(r, { kind: 'move', pts: [10, 10, 30, 10, 30, 30, 10, 30], dx: 40, dy: 5 })
  assert.deepEqual([r.data[20 * 100 + 20], r.data[25 * 100 + 60], r.data.filter(Boolean).length], [0, 7, 1])
  applyOp(r, { kind: 'move', pts: [50, 20, 70, 20, 70, 30, 50, 30], dx: 400, dy: 0 })
  assert.equal(r.data.filter(Boolean).length, 0)
  applyOp(r, { kind: 'stamp', color: 3, x: 98, y: 2, w: 3, h: 2, scale: 1, runs: [1, 4] })
  // Runs wrap from row to row, and what falls off the right edge doesn't come back on the left.
  assert.deepEqual([r.data[298], r.data[299], r.data[300], r.data[398], r.data[399]], [0, ink(3), 0, ink(3), ink(3)])
})

test('sheets that saw strokes in different local orders converge, through undo and compaction', () => {
  const mk = () => { const s = new Sheet(); s.load(null, new Reader(new Uint8Array([0, 0]))); return s }
  const a = mk(), b = mk()
  const truth: { id: number; op: Op }[] = []
  const base = new Raster(1200, 900)
  for (let id = 1; id <= 160; id++) {
    const op = randomOp()
    if (op.kind === 'stroke') {
      // `a` saw the whole stroke live; `b` only learns of it part way, with another stroke overlapping.
      a.begin(id, { ...op, pts: op.pts.slice(0, 2) })
      const live = a.live.get(id)!.op as Stroke
      live.pts.push(...op.pts.slice(2))
      a.extend(id, 1); a.finish(id)
      const ghost = randomOp()
      if (ghost.kind === 'stroke') b.begin(9999, ghost)
      b.begin(id, { ...op, pts: [...op.pts] })
      a.settle(id, id); b.settle(id, id)
      b.drop(9999)
    } else { a.add(id, op); b.add(id, op) }
    truth.push({ id, op })
    if (id % 7 === 0) {
      const gone = truth.splice(rnd(truth.length), 1)[0]
      a.undo([gone.id]); b.undo([gone.id])
    }
    if (id === 100) { for (const t of truth.splice(0, 45)) applyOp(base, t.op); a.compact(45); b.compact(45) }
  }
  for (const t of truth) applyOp(base, t.op)
  assert.ok(sameBytes(a.view.data, base.data), 'a differs from server order')
  assert.ok(sameBytes(b.view.data, base.data), 'b differs from server order')
})

test('a brush stroke drawn a point at a time, in any company, is the same to the last pixel', () => {
  const under = new Raster(1200, 900)
  for (let i = 0; i < 6; i++) applyOp(under, randomBrush(i * 5))
  BRUSHES.forEach((b, i) => {
    const op = randomBrush(i), whole = new Raster(1200, 900, under.data.slice()), bits = new Raster(1200, 900, under.data.slice()), other = new BrushRun(new Raster(1200, 900), randomBrush())
    applyOp(whole, op)
    const run = new BrushRun(bits, op)
    for (let n = 1; n <= op.pts.length / 3; n++) { run.extend(n); other.extend(n) }
    run.finish(); other.finish()
    assert.ok(sameBytes(whole.data, bits.data), b.name)
    assert.ok(work(op) > 0)
  })
})

test('undo leaves a neighbor in the same square alone', () => {
  const s = new Sheet(), at = (x: number): Op => ({ kind: 'stroke', color: 3, size: 3, shape: 0, pts: [x, 10], ms: 0 })
  s.add(1, at(10)); s.add(2, at(40)); s.undo([1])
  assert.equal(s.view.data[10 * 1200 + 40], ink(3))
  assert.equal(s.view.data[10 * 1200 + 10], 0)
})

test('undo takes a stroke out from under others, and a packed sheet comes back whole', () => {
  const s = new Sheet(), ops: Op[] = Array.from({ length: 60 }, randomOp), truth = new Raster(1200, 900)
  ops.forEach((op, i) => s.add(i + 1, op))
  const out = [58, 40, 22, 21, 3]
  for (const n of out) s.undo([n + 1])
  ops.forEach((op, i) => { if (!out.includes(i)) applyOp(truth, op) })
  assert.ok(sameBytes(s.view.data, truth.data))
  assert.ok(sameBytes(new Raster(1200, 900).read(truth.pack()).data, truth.data))
  // Rooms from before full color saved one palette number per pixel.
  const old = new Uint8Array(1200 * 900).map((_, i) => i % 59)
  assert.equal(new Raster(1200, 900).read(old).data[7], ink(7))
})
