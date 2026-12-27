import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LEVELS, Mines } from '../client/src/mines.ts'

/** The same numbers every time. */
const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }

test('the first click never hits a mine, and always opens some ground', () => {
  for (const [w, h, n] of Object.values(LEVELS)) for (let s = 1; s < 40; s++) {
    const m = new Mines(w, h, n, dice(s)), at = (s * 37) % (w * h)
    m.open(at)
    assert.equal(m.state, 'play')
    assert.equal(m.mine.reduce((a, b) => a + b, 0), n)
    assert.equal(m.near[at], 0)
    assert.ok(m.shown.reduce((a, b) => a + b, 0) > 3)
  }
})
test('opening everything safe wins, and flags the rest', () => {
  const m = new Mines(9, 9, 10, dice(5))
  m.open(40)
  for (let i = 0; i < 81; i++) if (!m.mine[i] && !m.shown[i]) m.open(i)
  assert.equal(m.state, 'won')
  assert.equal(m.left, 0)
})
test('a mine ends the game, and nothing can be opened after', () => {
  const m = new Mines(9, 9, 10, dice(6))
  m.open(0)
  const bomb = m.mine.indexOf(1), before = m.shown.slice()
  m.open(bomb)
  assert.equal(m.state, 'lost')
  assert.equal(m.hit, bomb)
  m.open(80)
  assert.deepEqual(m.shown, before)
})
test('a flag protects a square, and a satisfied number opens its neighbors', () => {
  const m = new Mines(9, 9, 10, dice(7))
  m.open(40)
  const n = [...m.shown.keys()].find(i => m.shown[i] && m.near[i] && m.around(i).some(j => !m.shown[j] && !m.mine[j]))!
  const bombs = m.around(n).filter(j => m.mine[j])
  for (const b of bombs) m.mark(b)
  m.open(bombs[0])
  assert.equal(m.state, 'play')
  m.open(n)
  assert.ok(m.around(n).every(j => m.shown[j] || m.flag[j]))
  assert.notEqual(m.state, 'lost')
})
