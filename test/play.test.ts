import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type Card, Slide, Snake, Solitaire, closeness, critique, fromHsv, rank, seenAs, suit } from '../client/src/play.ts'
import { REELS, type Scheme, SCHEMES, blot, dice, palette, spin, toRgb } from '../client/src/ideas.ts'

const all = (s: Solitaire) => [...s.t.stock, ...s.t.waste, ...s.t.homes.flat(), ...s.t.rows.flatMap(r => [...r.down, ...r.up])].sort((a, b) => a - b)
const card = (s: number, r: number): Card => s * 13 + r - 1

test('solitaire deals a proper table, and no card is ever lost', () => {
  const deck = Array.from({ length: 52 }, (_, i) => i)
  for (let seed = 1; seed < 60; seed++) {
    const s = new Solitaire(seed % 2 ? 1 : 3, dice(seed)), r = dice(seed + 999)
    assert.deepEqual(s.t.rows.map(x => x.down.length), [0, 1, 2, 3, 4, 5, 6]); assert.equal(s.t.stock.length, 24)
    for (let k = 0; k < 400 && !s.won; k++) {
      const piles = ['waste', 'row0', 'row1', 'row2', 'row3', 'row4', 'row5', 'row6', 'home0'] as const, from = piles[Math.floor(r() * piles.length)], n = 1 + Math.floor(r() * 4), to = s.best(from, n)
      if (r() < 0.1) s.undo(); else if (to) assert.ok(s.move(from, n, to)); else s.deal()
      assert.deepEqual(all(s), deck)
      for (const row of s.t.rows) { assert.ok(row.up.length || !row.down.length); row.up.forEach((c, i) => { if (i) assert.ok(rank(row.up[i - 1]) === rank(c) + 1 && suit(row.up[i - 1]) % 2 !== suit(c) % 2) }) }
      for (const h of s.t.homes) h.forEach((c, i) => assert.ok(rank(c) === i && suit(c) === suit(h[0])))
    }
  }
})
test('solitaire turns down moves that aren’t allowed', () => {
  const s = new Solitaire(1, dice(3)), row = (...up: Card[]) => ({ down: [] as Card[], up })
  s.t = { stock: [], waste: [card(0, 5)], homes: [[], [], [], []], rows: [row(card(1, 6)), row(card(2, 6)), row(card(0, 13), card(1, 12)), row(), row(card(1, 1)), row(card(3, 7)), row()] }
  assert.equal(s.move('waste', 1, 'row1'), false, 'black on black')
  assert.equal(s.move('waste', 1, 'row3'), false, 'only a king goes in a space')
  assert.equal(s.move('waste', 1, 'home0'), false, 'homes start with an ace')
  assert.equal(s.move('row2', 5, 'row3'), false)
  assert.equal(s.best('row2', 2), null, 'a king that heads its row stays')
  assert.equal(s.move('row4', 1, 'home2'), true)
  assert.equal(s.move('waste', 1, 'row0'), true)
  assert.equal(s.move('row0', 2, 'row5'), false, 'red six on red seven')
  assert.equal(s.undo(), true); assert.equal(s.t.waste.length, 1)
})
test('solitaire sends everything home once it’s only busywork', () => {
  const s = new Solitaire(1, dice(1)), rows = [0, 1, 2, 3].map(k => ({ down: [] as Card[], up: Array.from({ length: 13 }, (_, i) => card(i % 2 ? (k + 1) % 4 : k, 13 - i)) }))
  s.t = { stock: [], waste: [], homes: [[], [], [], []], rows: [...rows, { down: [], up: [] }, { down: [], up: [] }, { down: [], up: [] }] }
  assert.ok(s.easy); let n = 0
  while (s.finish()) n++
  assert.equal(n, 52); assert.ok(s.won); assert.ok(!s.canUndo)
})
test('the deck goes round, three at a time or one', () => {
  for (const d of [1, 3] as const) { const s = new Solitaire(d, dice(8)), first = s.t.stock.slice(); for (let i = 0; i < 24 / d; i++) s.deal(); assert.equal(s.t.stock.length, 0); s.deal(); assert.deepEqual(s.t.stock, first) }
})

test('snake: grows, wears what it ate, and can’t turn back on itself', () => {
  const s = new Snake(10, 10, dice(4))
  s.step(); assert.equal(s.body[0][0], 3, 'waits for the first key')
  s.turn('left'); assert.equal(s.state, 'ready')
  s.turn('right'); s.blob = [4, 5, 3]
  assert.equal(s.step(), true); assert.equal(s.score, 1); assert.deepEqual(s.paint, [0, 0, 3])
  s.turn('up'); s.turn('left'); s.blob = [9, 9, 1]; s.step(); s.step()
  assert.deepEqual(s.body[0], [3, 4], 'two quick turns both count')
  for (let i = 0; i < 9; i++) s.step()
  assert.equal(s.state, 'lost'); const at = s.body[0]; s.turn('up'); s.step(); assert.equal(s.body[0], at)
})
test('snake may follow its own tail, but not bite it', () => {
  const s = new Snake(6, 6, dice(4)); s.blob = [5, 5, 1]; s.turn('up')
  s.body = [[1, 1], [2, 1], [2, 2], [1, 2]]; s.turn('left'); (s as unknown as { next: string[] }).next = ['down']; s.step()
  assert.equal(s.state, 'play')
  s.body = [[1, 1], [2, 1], [2, 2], [1, 2], [0, 2]]; (s as unknown as { next: string[] }).next = ['down']; s.step()
  assert.equal(s.state, 'lost')
})

test('the sliding puzzle starts mixed, can be solved, and slides whole rows', () => {
  for (const n of [3, 4, 5]) for (let seed = 0; seed < 30; seed++) {
    const p = new Slide(n, dice(seed)); assert.ok(!p.done)
    // Solvable: count pairs out of order against the row the gap is in.
    const l = p.at.filter(v => v !== n * n - 1); let inv = 0
    l.forEach((v, i) => { for (const w of l.slice(i + 1)) if (v > w) inv++ })
    assert.equal((inv + (n % 2 ? 0 : n - 1 - Math.floor(p.gap / n))) % 2, 0)
  }
  const p = new Slide(3, dice(2)); p.at = [8, 0, 1, 3, 4, 2, 6, 7, 5]
  assert.equal(p.push(4), false); assert.equal(p.push(2), true)
  assert.deepEqual(p.at, [0, 1, 8, 3, 4, 2, 6, 7, 5]); p.push(8)
  assert.ok(p.done); assert.equal(p.push(0), false)
})

test('color match judges like an eye', () => {
  assert.equal(closeness([200, 40, 40], [200, 40, 40]), 100); assert.equal(closeness([0, 0, 0], [255, 255, 255]), 0)
  assert.ok(closeness([200, 40, 40], [205, 44, 38]) > 90)
  assert.deepEqual(critique([120, 120, 120], [120, 120, 120]), [])
  assert.deepEqual(critique([120, 120, 120], [200, 200, 200]), ['too light'])
  assert.ok(critique([150, 110, 110], [230, 20, 20]).includes('too bright'))
  assert.ok(critique([220, 60, 40], [220, 140, 30]).some(c => c === 'too yellow' || c === 'too orange'))
  assert.ok(critique([70, 45, 12], [78, 98, 156]).includes('too blue'), 'a blue guess for a brown is too blue')
  assert.deepEqual(fromHsv(0, 1, 1), [255, 0, 0]); assert.deepEqual(fromHsv(240, 1, 1), [0, 0, 255]); assert.deepEqual(fromHsv(90, 0, 0.5), [128, 128, 128])
})

test('ideas: held reels stay, the rest always change, and no part repeats', () => {
  for (const r of REELS) { assert.equal(new Set(r.words).size, r.words.length); assert.ok(r.words.length >= 30) }
  let at = spin([-1, -1, -1, -1], [false, false, false, false], dice(1))
  for (let s = 0; s < 300; s++) { const now = spin(at, [true, false, true, false], dice(s)); assert.equal(now[0], at[0]); assert.equal(now[2], at[2]); assert.notEqual(now[1], at[1]); assert.notEqual(now[3], at[3]); assert.ok(now.every((v, i) => REELS[i].words[v])); at = now }
})
test('blots are the same for the same seed, and stay on the page', () => {
  for (const k of ['cloud', 'ink', 'shards'] as const) for (let s = 0; s < 80; s++) { const b = blot(s, k); assert.deepEqual(b, blot(s, k)); assert.ok(b.flat(2).every(v => v >= 0.03 && v <= 0.97)) }
  assert.notDeepEqual(blot(1, 'cloud'), blot(2, 'cloud'))
})
test('palettes always run from dark to light with room between', () => {
  for (const k of Object.keys(SCHEMES) as Scheme[]) for (let s = 0; s < 60; s++) {
    const l = palette(k, dice(s)).map(c => { assert.ok(c.every(v => v >= 0 && v <= 255 && Number.isInteger(v))); return seenAs(c).l })
    l.forEach((v, i) => { if (i) assert.ok(v - l[i - 1] > 0.04, `${k} ${s}`) }); assert.ok(l[4] - l[0] > 0.55)
  }
  assert.deepEqual(toRgb(1, 0, 0), [255, 255, 255])
})
