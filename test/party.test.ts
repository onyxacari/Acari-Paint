import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inflateRawSync } from 'node:zlib'
import { AWAY_MS, Game, type GamePlayer, SCORE_MS } from '../server/game.ts'
import { PASS_MS, VOTE_MS, WRITE_MS } from '../server/party.ts'
import { type Mode, type Secret, type Task, C, S, packed } from '../shared/protocol.ts'
import { DrawingReplay } from '../shared/replay.ts'
import { app, connect, newRoom } from './util.ts'

function table(n: number, mode: Mode, rounds = 1) {
  let now = 0, timers: { at: number; fn: () => void }[] = [], made = 0, dealt: number[] = []
  const players: GamePlayer[] = Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `P${i + 1}`, score: 0, online: true, guessed: false, gain: 0 }))
  const tasks = new Map<number, Task>(), blank = new Set<number>()
  const game = new Game({
    players: () => players, now: () => now, random: () => 0.3,
    after(ms, fn) { const t = { at: now + ms, fn }; timers.push(t); return () => { timers = timers.filter(x => x !== t) } },
    changed() {}, secret: (id, s: Secret) => { if (s.task) tasks.set(id, s.task) }, say() {}, newDrawing() {}, finishDrawing() {}, backToRoom() {}, keep() {},
    deal(ids) { dealt = ids }, collect: () => new Map(dealt.filter(i => !blank.has(i)).map(i => [i, `d${++made}by${i}`])),
  })
  game.configure({ mode, rounds, seconds: 60, pack: 'little' })
  const run = (ms: number) => { const end = now + ms; for (;;) { const t = timers.filter(x => x.at <= end).sort((a, b) => a.at - b.at)[0]; if (!t) break; timers = timers.filter(x => x !== t); now = t.at; t.fn() } now = end }
  return { game, players, run, tasks, blank }
}

test('telephone: every book visits everyone once, and nobody gets their own page back', () => {
  for (const n of [3, 4, 5]) {
    const { game, players, run, tasks } = table(n, 'phone')
    game.start()
    for (let step = 0; step < n; step++) {
      assert.equal(game.phase, step % 2 ? 'sketch' : 'writing')
      for (const p of players) {
        const t = tasks.get(p.id)!
        if (step % 2) assert.deepEqual(t, { kind: 'draw', text: `${step - 1}-${(p.id - 2 + n) % n + 1}` })
        else { assert.equal(t.kind, 'write'); if (!step) assert.ok(!('prev' in t)); else assert.match((t as { prev: string }).prev, new RegExp(`by${(p.id - 2 + n) % n + 1}$`)) }
      }
      for (const p of players) { assert.equal(game.phase, step % 2 ? 'sketch' : 'writing'); game.party.done(p.id, true, `${step}-${p.id}`) }
      if (step < n - 1) { assert.equal(game.phase, 'pass'); run(PASS_MS) }
    }
    assert.equal(game.phase, 'final')
    assert.equal(game.party.books.length, n)
    for (const b of game.party.books) { assert.equal(b.pages.length, n); assert.equal(new Set(b.pages.map(p => p.by)).size, n); b.pages.forEach((p, i) => assert.equal(p.text === undefined, i % 2 === 1)) }
    game.lobby()
    assert.equal(game.phase, 'lobby'); assert.equal(game.party.books.length, 0)
  }
})
test('telephone needs three people, and time running out fills the gaps', () => {
  const two = table(2, 'phone'); two.game.start(); assert.equal(two.game.phase, 'lobby')
  const { game, run, blank, tasks } = table(3, 'phone')
  game.start()
  game.party.done(1, true, '')
  run(WRITE_MS + PASS_MS)
  assert.ok((tasks.get(1) as { text: string }).text.length > 1)
  blank.add(2)
  run(60000 + PASS_MS)
  assert.equal((tasks.get(3) as { prev: string }).prev, '')
  run(WRITE_MS)
  assert.equal(game.phase, 'final')
})
test('exquisite corpse: three parts, each seeing only the one before', () => {
  for (const n of [2, 3, 5]) {
    const { game, players, run, tasks } = table(n, 'corpse')
    game.start()
    for (let part = 0; part < 3; part++) {
      for (const p of players) { const t = tasks.get(p.id) as Extract<Task, { kind: 'draw' }>; assert.equal(t.part, part); assert.equal(!!t.prev, part > 0); assert.ok(game.party.mayDraw(p.id)) }
      game.party.done(1, true, ''); assert.ok(!game.party.mayDraw(1)); game.party.done(1, false, ''); assert.ok(game.party.mayDraw(1))
      run(60000); if (part < 2) { assert.ok(!game.party.mayDraw(1)); run(PASS_MS) }
    }
    assert.equal(game.phase, 'final')
    for (const b of game.party.books) { assert.equal(b.pages.length, 3); assert.notEqual(b.pages[0].by, b.pages[1].by) }
  }
})
test('battles: names stay hidden until votes are in, and nobody votes for themselves', () => {
  const { game, players, run } = table(3, 'battle', 2)
  game.start()
  const word = game.mask
  assert.ok(word)
  run(60000)
  assert.equal(game.phase, 'vote')
  assert.ok(game.party.shown.every(e => e.artist === undefined && e.votes === undefined))
  const by = (id: number) => game.party.entries.find(e => e.by === id)!.id
  game.party.vote(1, by(1)); assert.equal(players[0].guessed, false)
  game.party.vote(1, by(3)); game.party.vote(1, by(2)); game.party.vote(2, by(1)); game.party.vote(3, by(2))
  assert.equal(game.phase, 'scoring')
  assert.deepEqual(players.map(p => p.score), [100, 200, 0])
  assert.deepEqual(game.party.shown[0], { id: by(2), artist: 'P2', votes: 2 })
  run(SCORE_MS)
  assert.equal(game.phase, 'sketch'); assert.equal(game.round, 2); assert.notEqual(game.mask, word)
  run(60000 + VOTE_MS + SCORE_MS)
  assert.equal(game.phase, 'final')
  const two = table(2, 'battle'); two.game.start(); two.run(60000)
  assert.equal(two.game.phase, 'scoring', 'two people have nobody to vote for')
})
test('someone who leaves for good is not waited for, and a game with one person left ends', () => {
  const { game, players, run } = table(4, 'corpse')
  game.start()
  for (const id of [1, 2, 3]) game.party.done(id, true, '')
  players[3].online = false; game.playerLeft(4)
  run(AWAY_MS - 1); assert.equal(game.phase, 'sketch')
  run(1); assert.equal(game.phase, 'pass')
  run(PASS_MS); assert.equal(game.phase, 'sketch')
  players[1].online = players[2].online = false
  run(60000 + PASS_MS)
  assert.equal(game.phase, 'final')
})

test('on a real server, everyone draws in private and the finished pictures are right', async () => {
  const a = await app()
  try {
    const code = await newRoom(a.port), [ann, bo] = await Promise.all([connect(a.port), connect(a.port)])
    await ann.join(code, 'Ann'); await bo.join(code, 'Bo')
    ann.stroke(1, 5, [[5, 5], [50, 50]]); await bo.until(() => bo.of(S.COMMIT).length === 1)
    ann.send(packed(C.GAME, { do: 'settings', settings: { mode: 'corpse', rounds: 1, seconds: 60, pack: 'little' } }))
    ann.send(packed(C.GAME, { do: 'start' }))
    let cid = 10
    for (let part = 0; part < 3; part++) {
      await Promise.all([ann, bo].map(c => c.until(() => c.room?.phase === 'sketch' && c.secret.task?.kind === 'draw' && c.secret.task.part === part, `part ${part}`, 6000)))
      await new Promise(r => setTimeout(r, 120))
      const heard = bo.frames.length
      ann.stroke(++cid, 3, [[100, 100 + part * 50], [400, 100 + part * 50]], 9)
      ann.op(++cid, { kind: 'sticker', x: 0, y: 0, w: 1, h: 1, tw: 50, th: 50, colors: [1], runs: [1, 1] })
      await ann.until(() => ann.of(S.COMMIT).length === part + 2, 'my own stroke')
      await new Promise(r => setTimeout(r, 60))
      assert.ok(!bo.frames.slice(heard).some(f => f[0] === S.BEGIN || f[0] === S.COMMIT || f[0] === S.OP), 'someone else’s sheet leaked')
      for (const c of [ann, bo]) c.send(packed(C.GAME, { do: 'done', on: true }))
      if (part < 2) await ann.until(() => ann.room?.phase === 'pass')
    }
    await bo.until(() => bo.room?.phase === 'final')
    const { books } = bo.room!
    assert.deepEqual(books.map(b => b.pages.map(p => p.by)), [['Ann', 'Bo', 'Ann'], ['Bo', 'Ann', 'Bo']])
    assert.deepEqual(books.map(b => b.pages.map(p => !!p.id)), [[true, false, true], [false, true, false]])
    const res = await fetch(`http://localhost:${a.port}/api/replay/round/${books[0].pages[0].id}`), rep = await DrawingReplay.parse(new Uint8Array(await res.arrayBuffer()), async b => new Uint8Array(inflateRawSync(b)))
    rep.seek(rep.duration)
    assert.ok(rep.view.data[100 * 1200 + 200]); assert.equal(rep.view.data[5 * 1200 + 5], 0, 'a stamp got into a game')
    ann.send(packed(C.GAME, { do: 'lobby' }))
    await bo.until(() => bo.room?.phase === 'lobby')
  } finally { await a.close() }
})
