import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PLAZA_SIZE } from '../shared/constants.ts'
import { MemoryHot } from '../server/hot.ts'
import { LogWriter, SqliteStore } from '../server/log.ts'
import { Plaza } from '../server/plaza.ts'
import { type Cover, Rollback } from '../server/rollback.ts'
import { zip } from '../server/zip.ts'
import { Reader } from '../shared/bytes.ts'
import { C, frame } from '../shared/protocol.ts'
import { app, connect } from './util.ts'

const KEY = 'a-test-moderator-key'

async function setup() {
  const log = new LogWriter(new SqliteStore(':memory:'))
  const plaza = new Plaza(new MemoryHot({ cooldownMs: 0, perIp: 1e9 }), log, 0)
  await plaza.start()
  const mod = new Rollback(log, plaza)
  const paint = async (who: string, x: number, y: number, c: number) => {
    await plaza.handlePixel({ uid: who, actor: who, ip: who, closed: false, send() {}, close() {} }, new Reader(frame(C.PIXEL).u16(x).u16(y).u8(c).done().subarray(1)))
    return plaza.seq
  }
  const at = (x: number, y: number) => plaza.data[y * PLAZA_SIZE + x]
  const all = (over: Partial<Cover>): Cover => ({ from: 0, upto: plaza.seq, ...over })
  return { log, plaza, mod, paint, at, all, end: async () => { plaza.stop(); await log.flush(); await log.store.close() } }
}

test('rolling back two vandals in either order never brings one of them back', async () => {
  for (const order of [['A', 'B'], ['B', 'A']]) {
    const t = await setup()
    await t.paint('good', 1, 1, 9)
    await t.paint('A', 1, 1, 5); await t.paint('B', 1, 1, 6)
    await t.paint('A', 2, 1, 5); await t.paint('good', 2, 1, 7)
    const ids = []
    for (const painter of order) ids.push((await t.mod.apply(t.all({ painter }))).id)
    assert.equal(t.at(1, 1), 9)
    assert.equal(t.at(2, 1), 7, 'work painted over the vandal was lost')
    assert.equal((await t.mod.inspect(1, 1))!.painter, 'good')
    for (const id of ids) await t.mod.undo(id)
    assert.equal(t.at(1, 1), 6)
    assert.equal(await t.mod.undo(ids[0]), null)
    await t.end()
  }
})

test('random painting, rollbacks, undos and checkpoints always match a full recount', async () => {
  let seed = 7
  const rnd = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n }
  for (let run = 0; run < 12; run++) {
    const t = await setup(), W = 5, people = ['A', 'B', 'C', 'D']
    const placed: { seq: number; who: string; x: number; y: number; c: number }[] = []
    const live = new Map<string, Cover>()
    for (let step = 0; step < 60; step++) {
      const k = rnd(10)
      if (k < 6) for (let i = 0; i < 6; i++) {
        const who = people[rnd(4)], x = rnd(W), y = rnd(W), c = rnd(6)
        placed.push({ seq: await t.paint(who, x, y, c), who, x, y, c })
      } else if (k < 8) {
        const x0 = rnd(W), y0 = rnd(W), from = rnd(t.plaza.seq + 1)
        const c: Cover = { from, upto: from + rnd(t.plaza.seq - from + 1), ...(rnd(2) ? { painter: people[rnd(4)] } : { box: { x0, y0, x1: x0 + rnd(W), y1: y0 + rnd(W) } }) }
        live.set((await t.mod.apply(c)).id, c)
      } else if (k === 8 && live.size) {
        const id = [...live.keys()][rnd(live.size)]
        live.delete(id)
        await t.mod.undo(id)
      } else if (t.plaza.seq) {
        await t.log.flush()
        await t.log.store.saveCheckpoint('plaza', { seq: t.plaza.seq, data: await zip(t.plaza.data.slice()) })
      }
      for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
        const want = placed.findLast(p => p.x === x && p.y === y && ![...live.values()].some(c => p.seq > c.from && p.seq <= c.upto && (!c.painter || c.painter === p.who) && (!c.box || (x >= c.box.x0 && x <= c.box.x1 && y >= c.box.y0 && y <= c.box.y1))))
        assert.equal(t.at(x, y), want?.c ?? 0, `run ${run} step ${step} at ${x},${y}`)
      }
    }
    await t.end()
  }
})

test('paint that lands after the preview, or during the rollback, is kept', async () => {
  const t = await setup()
  for (let i = 0; i < 1200; i++) await t.paint('A', i, 0, 5)
  const c = t.all({ painter: 'A' })
  await t.paint('A', 5, 9, 5)
  const run = t.mod.apply(c)
  while (t.at(0, 0) === 5) await new Promise(r => setTimeout(r, 2))
  await t.paint('good', 1199, 0, 8)
  assert.equal((await run).changed, 1199)
  assert.equal(t.at(1199, 0), 8)
  assert.equal(t.at(5, 9), 5)
  await t.end()
})

test('the moderation address needs the key, checks its input and works end to end', async () => {
  const a = await app({ adminKey: KEY, cooldownMs: 0 }), off = await app()
  const post = async (action: string, body: object = {}, key = KEY, port = a.port) => {
    const r = await fetch(`http://localhost:${port}/api/moderate/${action}`, { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: JSON.stringify(body) })
    const out: Record<string, any> = await r.json() as object
    out.status = r.status
    return out
  }
  try {
    assert.equal((await post('check', {}, 'wrong')).status, 401)
    assert.equal((await post('check', {}, KEY, off.port)).status, 404)
    for (const b of [{}, { since: 0 }, { since: 0, box: { x0: 5, y0: 0, x1: 1, y1: 0 } }, { since: 0, box: { x0: 0, y0: 0, x1: 9999, y1: 0 } }, { since: 0, painter: 'mod:abc' }, { painter: 'x'.repeat(16) }]) assert.equal((await post('rollback', b)).status, 400)
    const c = await connect(a.port)
    c.send(frame(C.JOIN_PLAZA).done())
    c.pixel(3, 3, 4); c.pixel(4, 3, 4)
    await c.until(() => a.plaza.seq === 2)
    const { found } = await post('inspect', { x: 3, y: 3 })
    const ask = { painter: found.painter, since: Date.now() - 60000 }
    const p = await post('preview', ask)
    assert.deepEqual([p.count, p.upto, p.cells.length], [2, 2, 2])
    assert.equal(a.plaza.data[3 * PLAZA_SIZE + 3], 4, 'a preview changed the Plaza')
    assert.equal((await post('rollback', { ...ask, since: Date.now() + 1000 })).changed, 0)
    const done = await post('rollback', { ...ask, upto: p.upto })
    assert.equal(done.changed, 2)
    assert.equal(a.plaza.data[3 * PLAZA_SIZE + 3], 0)
    assert.equal((await post('list')).past[0].changed, 2)
    assert.equal((await post('undo', { id: done.id })).changed, 2)
    assert.equal(a.plaza.data[3 * PLAZA_SIZE + 3], 4)
    assert.equal((await post('list')).past[0].undone, true)
    assert.equal((await fetch(`http://localhost:${a.port}/api/replay/plaza/0`)).status, 200)
  } finally { await a.close(); await off.close() }
})
