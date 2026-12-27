import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AWAY_MS, CHOOSE_MS, Game, type GamePlayer, SCORE_MS } from '../server/game.ts'
import { WORDS, isClose, isCorrect } from '../server/words.ts'

function table(n: number) {
  let now = 0
  let timers: { at: number; fn: () => void }[] = []
  const players: GamePlayer[] = Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `P${i + 1}`, score: 0, online: true, guessed: false, gain: 0 }))
  const said: { text: string; to?: number }[] = [], secrets: [number, unknown][] = []
  const game = new Game({
    players: () => players, now: () => now, random: () => 0.3,
    after(ms, fn) { const t = { at: now + ms, fn }; timers.push(t); return () => { timers = timers.filter(x => x !== t) } },
    changed() {}, secret: (id, s) => secrets.push([id, s]), say: (text, _k, to) => said.push({ text, to }),
    newDrawing() {}, finishDrawing() {}, backToRoom() {}, deal() {}, collect: () => new Map(), keep() {},
  })
  const run = (ms: number) => {
    const end = now + ms
    for (;;) {
      const t = timers.filter(x => x.at <= end).sort((a, b) => a.at - b.at)[0]
      if (!t) break
      timers = timers.filter(x => x !== t); now = t.at; t.fn()
    }
    now = end
  }
  return { game, players, run, said, secrets }
}

test('a full game: everyone draws once per round, then the podium', () => {
  const { game, players, run } = table(3)
  game.configure({ rounds: 2, seconds: 60, pack: 'little' })
  game.start()
  const artists: number[] = []
  while (game.phase !== 'final') {
    assert.equal(game.phase, 'choosing')
    artists.push(game.drawer)
    game.choose(game.drawer, 1)
    assert.equal(game.phase, 'drawing')
    for (const p of players) if (p.id !== game.drawer) assert.equal(game.guess(p.id, game.word), true)
    assert.equal(game.phase, 'scoring')
    run(SCORE_MS)
  }
  assert.deepEqual(artists, [1, 2, 3, 1, 2, 3])
  assert.ok(players.every(p => p.score > 0))
  game.lobby()
  assert.equal(game.phase, 'lobby')
})

test('faster guesses score more, and the artist earns the average', () => {
  const { game, players, run } = table(3)
  game.start(); game.choose(1, 0)
  game.guess(2, game.word)
  run(40000)
  game.guess(3, game.word)
  assert.equal(players[1].gain, 500)
  assert.equal(players[2].gain, 300)
  assert.equal(players[0].gain, 400)
})

test('the artist and people who already guessed cannot guess, and nobody else can pick the word', () => {
  const { game, players } = table(3)
  game.start()
  game.choose(2, 0)
  assert.equal(game.phase, 'choosing')
  game.choose(1, 0)
  assert.equal(game.guess(1, game.word), false)
  game.guess(2, game.word); game.guess(2, game.word)
  assert.equal(players[1].score, 500)
  assert.ok(game.knows(2) && !game.knows(3))
})

test('timers pick a word, reveal hints and end the round', () => {
  const { game, run } = table(2)
  game.start()
  run(CHOOSE_MS)
  assert.equal(game.phase, 'drawing')
  assert.ok(!/\p{L}/u.test(game.mask))
  run(79000)
  assert.ok(/\p{L}/u.test(game.mask))
  assert.ok(game.mask.includes('_'))
  run(1000)
  assert.equal(game.phase, 'scoring')
  assert.equal(game.mask, game.word)
})

test('an artist who drops out ends the round, unless they come back in time', () => {
  const { game, players, run } = table(3)
  game.start(); game.choose(1, 0)
  players[0].online = false; game.playerLeft(1)
  run(AWAY_MS - 1000); players[0].online = true; run(2000)
  assert.equal(game.phase, 'drawing')
  players[0].online = false; game.playerLeft(1); run(AWAY_MS)
  assert.equal(game.phase, 'scoring')
  players[1].online = false
  run(SCORE_MS)
  assert.equal(game.phase, 'final')
})

test('guess matching forgives case, accents and spacing, and spots near misses', () => {
  assert.ok(isCorrect('is it an Ice-Cream?', 'ice cream') && isCorrect('icecream', 'ice cream') && isCorrect('deja vu', 'déjà vu'))
  assert.ok(!isCorrect('catalogue', 'cat') && !isCorrect('', 'cat'))
  assert.ok(isClose('pengiun', 'penguin') && isClose('pengun', 'penguin') && isClose('penguins', 'penguin'))
  assert.ok(!isClose('penguin', 'penguin') && !isClose('pelican', 'penguin') && !isClose('cot', 'cat'))
})

test('word packs are clean', () => {
  for (const [pack, words] of Object.entries(WORDS)) {
    assert.ok(words.length >= 60, `${pack} has only ${words.length}`)
    assert.equal(new Set(words).size, words.length)
    assert.ok(words.every(w => w && w === w.trim()))
  }
  assert.ok(WORDS.little.includes('ice cream') && !WORDS.little.includes('cream'))
  assert.ok(WORDS.tricky.includes('elephant in the room') && !WORDS.tricky.includes('the'))
})
