import assert from 'node:assert/strict'
import { test } from 'node:test'
import RedisMock from 'ioredis-mock'
import { PLAZA_SIZE } from '../shared/constants.ts'
import { C, CLOSE, S, frame, packed } from '../shared/protocol.ts'
import { RedisHot } from '../server/hot.ts'
import { SqliteStore, LogWriter } from '../server/log.ts'
import { startApp } from '../server/app.ts'
import { Reader } from '../shared/bytes.ts'
import { connect, newRoom } from './util.ts'

/** Two servers sharing one Redis and one event log. The Redis here is an in-process stand-in, not a real server. */
test('two servers act as one plaza and one set of rooms', async () => {
  const store = new SqliteStore(':memory:')
  const shut = store.close.bind(store)
  store.close = async () => {}
  const limits = { cooldownMs: 1500, perIp: 100 }
  const server = async (instance: string) => {
    const redis = new RedisMock() as never, sub = new RedisMock() as never
    return startApp({ port: 0, secret: 's', log: new LogWriter(store), hot: new RedisHot(redis, sub, limits, instance), redis, sub, instance, cooldownMs: 1500, trustProxy: true, adminKey: 'cluster-test-key' })
  }
  const [one, two] = [await server('aaaaaaaa'), await server('bbbbbbbb')]
  try {
    const x = await connect(one.port)
    x.send(frame(C.JOIN_PLAZA).done())
    await x.until(() => x.of(S.PLACED).length)
    x.pixel(3, 4, 21)
    await x.until(() => two.plaza.data[4 * PLAZA_SIZE + 3] === 21, 'the pixel to cross servers')
    const y = await connect(two.port, { cookie: x.cookie })
    y.send(frame(C.JOIN_PLAZA).done())
    await y.until(() => y.of(S.PLACED).length)
    x.send(frame(C.AT).u16(24).u16(32).done())
    await y.until(() => y.of(S.CROWD).some(f => { const r = new Reader(f.subarray(1)); r.u32(); r.u16(); return r.u16() === 24 && r.u16() === 32 }), 'a pointer to cross servers')
    y.pixel(8, 8, 2)
    await y.until(() => y.of(S.PLACED).length === 2)
    assert.equal(y.of(S.PLACED)[1][1], 0, 'the cooldown was not shared')

    // A rollback run on one server reaches the shared grid and the other server's visitors.
    const back = await fetch(`http://localhost:${two.port}/api/moderate/rollback`, { method: 'POST', headers: { authorization: 'Bearer cluster-test-key' }, body: JSON.stringify({ box: { x0: 0, y0: 0, x1: 9, y1: 9 }, since: 0 }) })
    assert.equal((await back.json() as { changed: number }).changed, 1)
    await x.until(() => one.plaza.data[4 * PLAZA_SIZE + 3] === 0, 'the rollback to cross servers')

    const code = await newRoom(one.port)
    const ann = await (await connect(one.port)).join(code, 'Ann')
    const bo = await (await connect(two.port)).join(code, 'Bo')
    await ann.until(() => ann.room!.players.length === 2, 'Bo to appear')
    bo.stroke(1, 5, [[10, 10], [200, 200]])
    await ann.until(() => ann.of(S.COMMIT).length, 'a relayed stroke')
    ann.say('hello')
    await bo.until(() => bo.chats.some(c => c.text === 'hello'))
    // Removing and locking work on someone connected through the other server.
    ann.send(packed(C.HOST, { do: 'lock', on: true }))
    await bo.until(() => bo.room!.locked)
    const cy = await connect(two.port)
    cy.send(packed(C.JOIN_ROOM, { code, name: 'Cy', tab: 'a' }))
    assert.equal(await cy.until(() => cy.closed), CLOSE.LOCKED)
    ann.send(packed(C.HOST, { do: 'kick', id: bo.id, erase: true }))
    assert.equal(await bo.until(() => bo.closed), CLOSE.KICKED)
    await ann.until(() => ann.of(S.UNDO).length && ann.room!.players.length === 1, 'Bo to be removed')
  } finally {
    await Promise.all([one.close(), two.close()])
    await shut()
  }
})
