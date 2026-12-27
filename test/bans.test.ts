import assert from 'node:assert/strict'
import { test } from 'node:test'
import { placeOf } from '../server/app.ts'
import { Bans } from '../server/bans.ts'
import { LogWriter, SqliteStore } from '../server/log.ts'
import { Reader } from '../shared/bytes.ts'
import { S } from '../shared/protocol.ts'
import { app, connect } from './util.ts'

const KEY = 'a-test-moderator-key'
type Mod = { found?: { painter: string }; bans?: { id: string; near: boolean }[] }

test('a moderator can stop a painter, and their connection, and let them back in', async () => {
  const a = await app({ adminKey: KEY, cooldownMs: 0 }), S1 = `http://localhost:${a.port}`
  const mod = async (action: string, body: object = {}) => { const r = await fetch(`${S1}/api/moderate/${action}`, { method: 'POST', headers: { authorization: `Bearer ${KEY}` }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() as Mod } }
  const join = async (ip: string, cookie?: string) => { const c = await connect(a.port, { ip, cookie }); c.send(new Uint8Array([1])); await c.until(() => c.of(S.PLAZA).length, 'the Plaza'); return c }
  /** Tries to paint, and says how the server answered. */
  const paint = async (c: Awaited<ReturnType<typeof join>>, x: number) => { const n = c.of(S.PLACED).length; c.pixel(x, 5, 9); await c.until(() => c.of(S.PLACED).length > n, 'an answer'); return new Reader(c.of(S.PLACED).at(-1)!.subarray(1)).u8() }
  const bad = await join('9.9.9.9'), good = await join('8.8.8.8')
  assert.equal(await paint(bad, 1), 1)
  assert.equal(await paint(good, 2), 1)
  const { painter } = (await mod('inspect', { x: 1, y: 5 })).body.found!
  assert.equal((await mod('ban', { painter: 'nope', ms: 0 })).status, 400)
  assert.equal((await mod('ban', { painter, ms: -5 })).status, 400)
  assert.equal((await mod('ban', { painter, ms: 60000, near: true })).status, 200)
  assert.equal(await paint(bad, 3), 3)
  // The refused pixel really didn't land, and clearing cookies doesn't help.
  assert.equal(a.plaza.data[5 * 2048 + 3], 0)
  const again = await join('9.9.9.9')
  assert.equal(await paint(again, 3), 3)
  assert.equal(await paint(good, 4), 1)
  const post = await fetch(`${S1}/api/groups`, { method: 'POST', headers: { cookie: bad.cookie }, body: '{"do":"leave"}' })
  assert.equal(post.status, 403)
  const { bans } = (await mod('list')).body
  assert.deepEqual(bans!.map(b => b.near), [true])
  assert.ok(!JSON.stringify(bans).includes('9.9.9.9'))
  assert.equal((await mod('lift', { id: bans![0].id })).status, 200)
  assert.equal(await paint(bad, 3), 1)
  for (const c of [bad, good, again]) c.close()
  await a.close()
})

test('bans run out, survive a restart, and find the address on another server', async () => {
  const log = new LogWriter(new SqliteStore(':memory:')), here = new Bans(log, 's', 1e6), there = new Bans(log, 's', 1e6)
  assert.equal(there.left('painter-a', '1.1.1.1'), 0)
  await here.add('painter-a', 0, true)
  await there.catchUp()
  await here.catchUp()
  assert.equal(here.left('someone-new', '1.1.1.1'), Infinity)
  await here.add('painter-b', 40, false)
  assert.ok(here.left('painter-b', '2.2.2.2') > 0)
  await new Promise(ok => setTimeout(ok, 60))
  assert.ok(here.left('painter-b', '2.2.2.2') <= 0)
  const later = new Bans(log, 's', 1e6)
  await later.catchUp()
  assert.equal(later.left('painter-a', '3.3.3.3'), Infinity)
  for (const b of [here, there, later]) b.stop()
  await log.store.close()
})

test('one address can only hold so many connections, and gets them back', async () => {
  const a = await app({ socketsPerIp: 2 }), at = { ip: '7.7.7.7' }
  const one = await connect(a.port, at), two = await connect(a.port, at)
  await assert.rejects(connect(a.port, at))
  await connect(a.port, { ip: '7.7.7.8' }).then(c => c.close())
  one.close()
  for (let i = 0; ; i++) try { (await connect(a.port, at)).close(); break } catch (e) { if (i > 40) throw e; await new Promise(ok => setTimeout(ok, 25)) }
  two.close()
  await a.close()
})

test('the visitor address comes from the header the host uses', async () => {
  const a = await app({ ipHeader: 'fly-client-ip' })
  // On Fly the last forwarded address is the app's own. If that were used, everyone would share one limit.
  const ask = (ip: string) => fetch(`http://localhost:${a.port}/api/rooms`, { method: 'POST', headers: { 'fly-client-ip': ip, 'x-forwarded-for': `${ip}, 5.5.5.5` } }).then(r => r.status)
  const all = await Promise.all(Array.from({ length: 60 }, () => ask('1.2.3.4')))
  assert.ok(all.includes(429))
  assert.equal(await ask('1.2.3.5'), 201)
  await a.close()
})

test('addresses are grouped by household', () => {
  assert.equal(placeOf('::ffff:1.2.3.4'), '1.2.3.4')
  assert.equal(placeOf('2001:0db8:1:2:aaaa:bbbb:cccc:dddd'), placeOf('2001:db8:1:2::9'))
  assert.notEqual(placeOf('2001:db8:1:2::9'), placeOf('2001:db8:1:3::9'))
  assert.equal(placeOf('::1'), '0:0:0:0')
})
