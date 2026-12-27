import assert from 'node:assert/strict'
import { test } from 'node:test'
import { framing } from '../client/src/art/frame.ts'

const sheet = (w: number, h: number, ink: (x: number, y: number) => boolean) => { const p = new Uint8ClampedArray(w * h * 4).fill(255); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ink(x, y)) p.set([20, 20, 60, 255], (y * w + x) * 4); return p }

test('a small drawing in a corner is centered, closer up, in the same shape', () => {
  const f = framing(sheet(200, 100, (x, y) => x >= 150 && x < 190 && y >= 10 && y < 30), 200, 100)!
  assert.equal(f.x + f.w / 2, 170)
  assert.equal(f.y + f.h / 2, 20)
  assert.equal(f.w / f.h, 2)
  assert.ok(f.w < 200 && f.w >= 110)
  assert.deepEqual(f.paper, [255, 255, 255])
})
test('everything drawn stays in the frame, with a margin', () => {
  const f = framing(sheet(100, 100, (x, y) => (x === 12 || x === 99) && y > 5 && y < 80), 100, 100)!
  assert.ok(f.x < 12 - 3 && f.x + f.w > 100 + 3 && f.y < 6 && f.y + f.h > 80)
  assert.ok(f.faint)
})
test('blank pictures and ones that fill the page are left as they are', () => {
  assert.equal(framing(sheet(50, 50, () => false), 50, 50), null)
  assert.equal(framing(sheet(50, 50, (x, y) => x + y > 40), 50, 50), null)
})
test('see-through counts as paper', () => {
  const p = new Uint8ClampedArray(40 * 40 * 4)
  p.set([0, 0, 0, 255], (20 * 40 + 20) * 4)
  assert.equal(framing(p, 40, 40)!.paper[0], 255)
})
