import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inflateRawSync } from 'node:zlib'
import { Reader } from '../shared/bytes.ts'
import { DrawingReplay } from '../shared/replay.ts'
import { C, S, packed } from '../shared/protocol.ts'
import { SqliteStore } from '../server/log.ts'
import { type Op, type Stroke, readOp, readPoints, readStrokeHead } from '../shared/ops.ts'
import { Sheet } from '../shared/sheet.ts'
import { type Client, app, connect, newRoom, sameBytes } from './util.ts'

const inflate = async (b: Uint8Array) => new Uint8Array(inflateRawSync(b))
/** Rebuilds what this client's screen shows from the frames it received. */
function sheetOf(c: Client) {
  const s = new Sheet()
  for (const f of c.frames) {
    const r = new Reader(f.subarray(1))
    if (f[0] === S.SURFACE) { r.bytes(r.u8()); const b = r.bytes(r.u32()); s.load(b.length ? inflateRawSync(b) : null, r) }
    else if (f[0] === S.BEGIN) { const k = Sheet.key(r.u16(), r.u32()); s.begin(k, readStrokeHead(r)) }
    else if (f[0] === S.POINTS) { const k = Sheet.key(r.u16(), r.u32()), l = s.live.get(k)!.op as Stroke, n = l.pts.length / 2; readPoints(r, l); s.extend(k, n) }
    else if (f[0] === S.COMMIT) s.settle(Sheet.key(r.u16(), r.u32()), r.u32(), r.varint())
    else if (f[0] === S.OP) { r.u16(); r.u32(); s.add(r.u32(), readOp(r) as Op) }
    else if (f[0] === S.UNDO) { r.u16(); const ids = []; while (r.left) ids.push(r.u32()); s.undo(ids) }
    else if (f[0] === S.COMPACT) s.compact(r.varint())
  }
  return s
}
const painted = (s: Sheet) => s.view.data.reduce((n, v) => n + (v ? 1 : 0), 0)
const same = (a: Sheet, b: Sheet, what: string) => assert.ok(sameBytes(a.view.data, b.view.data), what)

test('free drawing: strokes, fills, undo, compaction, late joiners, reload and replay', async () => {
  const store = new SqliteStore(':memory:')
  const a = await app({ store })
  try {
    const code = await newRoom(a.port)
    const [ann, bo] = await Promise.all([connect(a.port), connect(a.port)])
    await ann.join(code, 'Ann'); await bo.join(code.toLowerCase(), 'Bo')
    // Two people share the work, because one would trip the server's flood limit.
    const cy = await (await connect(a.port)).join(code, 'Cy')
    for (let i = 0; i < 330; i++) {
      ;(i % 2 ? ann : cy).stroke(i + 1, 1 + (i % 31), [[10 + i * 3, 20], [30 + i * 3, 400], [i, 880]], 14)
      if (i % 40 === 0) await new Promise(r => setTimeout(r, 150))
    }
    await bo.until(() => bo.of(S.COMMIT).length === 330, 'all strokes')
    ann.op(1000, { kind: 'fill', color: 6, x: 1190, y: 5 })
    ann.op(1001, { kind: 'undo', target: 1000 })
    await bo.until(() => bo.of(S.UNDO).length, 'undo')
    assert.ok(bo.of(S.COMPACT).length)
    const eve = await connect(a.port)
    await eve.join(code, 'Eve')
    const [b, e] = [sheetOf(bo), sheetOf(eve)]
    same(b, e, 'a late joiner sees a different picture')
    assert.ok(painted(b) > 10000)
    // Undo is personal: Bo has drawn nothing, so nothing happens.
    bo.op(1, { kind: 'undo', target: 0 })
    bo.stroke(2, 5, [[500, 500], [600, 600]])
    bo.op(3, { kind: 'undo', target: 0 })
    await eve.until(() => eve.of(S.UNDO).length === 1)
    same(sheetOf(eve), b, 'undo did not restore the picture')

    const res = await fetch(`http://localhost:${a.port}/api/replay/room/${code}`)
    const rep = await DrawingReplay.parse(new Uint8Array(await res.arrayBuffer()), inflate)
    for (const t of [0.3, 1, 0.1, 0.77, 1]) rep.seek(rep.duration * t)
    assert.ok(sameBytes(rep.view.data, b.view.data), 'replay ends on a different picture')
  } finally { await a.close() }
})

test('unknown rooms are refused, and a second tab with the same identity takes over', async () => {
  const a = await app()
  try {
    const x = await connect(a.port)
    x.send(packed(C.JOIN_ROOM, { code: 'ABCDEFGH', name: 'x', tab: '1' }))
    await x.until(() => x.closed)
    assert.equal(x.closed, 4004)
    const code = await newRoom(a.port)
    const one = await (await connect(a.port)).join(code, 'One')
    const two = await (await connect(a.port, { cookie: one.cookie })).join(code, 'One')
    await one.until(() => one.closed)
    assert.equal(one.closed, 4001)
    assert.equal(two.room!.players.length, 1)
    const other = await (await connect(a.port, { cookie: one.cookie })).join(code, 'Two', 'b')
    assert.equal(other.room!.players.length, 2)
  } finally { await a.close() }
})

test('party: the word never leaks, only the artist draws, points and gallery work', async () => {
  const a = await app()
  try {
    const code = await newRoom(a.port)
    const ann = await (await connect(a.port)).join(code, 'Ann')
    const bo = await (await connect(a.port)).join(code, 'Bo')
    const cy = await (await connect(a.port)).join(code, 'Cy')
    bo.send(packed(C.GAME, { do: 'start' }))
    ann.stroke(1, 6, [[5, 5], [900, 700]])
    await bo.until(() => bo.of(S.COMMIT).length)
    assert.equal(bo.room!.phase, 'lobby')
    ann.send(packed(C.GAME, { do: 'settings', settings: { rounds: 1, seconds: 45, pack: 'little' } }))
    ann.send(packed(C.GAME, { do: 'start' }))
    await ann.until(() => ann.secret.choices)
    ann.send(packed(C.GAME, { do: 'choose', index: 2 }))
    const word = await ann.until(() => ann.secret.word)
    await bo.until(() => bo.room!.phase === 'drawing')
    const before = bo.of(S.COMMIT).length
    bo.stroke(1, 6, [[5, 5], [50, 50]])
    await bo.until(() => bo.of(S.DROP).length)
    ann.stroke(2, 9, [[100, 100], [300, 300]])
    await bo.until(() => bo.of(S.COMMIT).length === before + 1)
    assert.equal(sheetOf(bo).view.data[5 * 1200 + 5], 0, 'the round did not start on a blank sheet')

    ann.say(word)
    bo.say(`is it ${word.toUpperCase()}`)
    await bo.until(() => bo.secret.word)
    bo.say(`psst it is ${word}`)
    await ann.until(() => ann.chats.some(c => c.kind === 'inside' && c.name === 'Bo'))
    cy.say('no idea')
    await cy.until(() => cy.chats.some(c => c.text === 'no idea'))
    const text = new RegExp(word, 'i')
    assert.ok(!cy.frames.some(f => text.test(Buffer.from(f).toString('latin1'))), 'a guesser was sent the word')
    cy.say(word)
    await cy.until(() => cy.room!.phase === 'scoring')
    assert.equal(cy.room!.mask, word)
    const pts = Object.fromEntries(cy.room!.players.map(p => [p.name, p.score]))
    assert.ok(pts.Bo > 400 && pts.Cy > 400 && pts.Ann > 400, JSON.stringify(pts))
    const g = cy.room!.gallery[0]
    assert.equal(g.artist, 'Ann')
    const res = await fetch(`http://localhost:${a.port}/api/replay/round/${g.id}`)
    const rep = await DrawingReplay.parse(new Uint8Array(await res.arrayBuffer()), inflate)
    rep.seek(rep.duration)
    assert.ok(sameBytes(rep.view.data, sheetOf(cy).view.data))
  } finally { await a.close() }
})
