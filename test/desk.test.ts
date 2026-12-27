import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type Known, Filing, OLDER, layOut, month, shift } from '../client/src/filing.ts'

const setup = (n = 0) => { const known: Known[] = Array.from({ length: n }, (_, i) => ({ id: `room:R${i}`, at: 1000 - i })); return { known, f: new Filing(() => known) } }
const ids = (f: Filing, where: string) => f.items(where).map(i => i.id)

test('older rooms put themselves away, unless you keep them out', () => {
  const { f } = setup(7)
  assert.deepEqual(ids(f, OLDER), ['room:R4', 'room:R5', 'room:R6'])
  f.rename('room:R0', 'Friday crew')
  f.move(['room:R6'], 'desk')
  assert.equal(f.where('room:R6'), 'desk')
  assert.deepEqual(ids(f, OLDER), ['room:R5'])
  assert.deepEqual(f.bin([OLDER, 'app:paint']), [])
})

test('the bin gives things back where they were, and empties for good', () => {
  const { f, known } = setup(3), box = f.folder()
  f.show('art:a'); f.move(['room:R1', 'art:a'], box)
  assert.deepEqual(ids(f, box).sort(), ['art:a', 'room:R1'])
  f.bin(['room:R1']); f.restore(['room:R1'])
  assert.equal(f.where('room:R1'), box)
  f.bin([box])
  assert.deepEqual(ids(f, 'bin'), [box])
  assert.equal(f.where('room:R1'), box)
  assert.deepEqual(f.purge([box]).map(i => i.id).sort(), ['art:a', box, 'room:R1'].sort())
  // A gallery picture that never had an icon goes back to having none.
  f.bin(['art:b'], true); assert.equal(f.items('bin')[0].whole, true); f.restore(['art:b']); assert.equal(f.where('art:b'), undefined)
  // Opening a room again takes it out of the bin.
  f.bin(['room:R2']); assert.equal(f.where('room:R2'), 'bin')
  known[2].at = Date.now() + 5
  assert.equal(f.where('room:R2'), 'desk')
  const again = new Filing(() => known).read(f.write())
  assert.deepEqual(ids(again, 'desk'), ids(f, 'desk'))
  assert.deepEqual(ids(new Filing(() => []).read('{"items":[4,null,{}]'), 'desk').length, 11)
})

test('icons keep their places and never land on each other', () => {
  const { f } = setup(4), cells = layOut(f.items('desk'), 5, 4)
  assert.equal(new Set([...cells.values()].map(String)).size, 15)
  assert.deepEqual(cells.get('app:paint'), [0, 0])
  const moved = shift(cells, ['room:R0', 'room:R1'], [-1, 0], 5, 4)
  assert.equal(new Set([...moved.values()].map(String)).size, 15)
  f.pin(shift(cells, ['app:paint'], [3, 4], 5, 4))
  assert.deepEqual(layOut(f.items('desk'), 5, 4).get('app:paint'), [3, 4])
  // Too small a screen for that spot: it goes somewhere that shows.
  assert.ok(layOut(f.items('desk'), 4, 2).get('app:paint')![0] < 2)
  f.arrange('name')
  assert.deepEqual(layOut(f.items('desk'), 5, 4).get('app:paint'), [0, 0])
})

test('calendar pages hold whole weeks', () => {
  const p = month(2026, 11, 0)
  assert.equal(p.length % 7, 0); assert.equal(p.indexOf(1), 2); assert.equal(Math.max(...p), 31)
  assert.equal(month(2024, 1, 1).filter(Boolean).length, 29)
  assert.equal(month(2024, 1, 1).indexOf(1), 3)
})
