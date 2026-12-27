import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Alert, GroupList } from '../shared/groups.ts'
import { C, S, frame } from '../shared/protocol.ts'
import { Groups } from '../server/groups.ts'
import { LogWriter, SqliteStore } from '../server/log.ts'
import { app, connect } from './util.ts'

test('groups: one each, codes to join, limits on areas, and nothing overlaps', async () => {
  const log = new LogWriter(new SqliteStore(':memory:')), g = new Groups(log, 1e6)
  try {
    assert.match(await g.act('ann', { do: 'make', name: '  ', color: 47 }), /name/)
    assert.match(await g.act('ann', { do: 'make', name: 'Frogs', color: 3 }), /color/)
    assert.equal(await g.act('ann', { do: 'make', name: 'Fro\u202egs ', color: 47 }), '')
    assert.match(await g.act('cy', { do: 'make', name: 'frogs', color: 47 }), /already a group/)
    const { mine, groups } = await g.list('ann')
    assert.equal(groups[0].name, 'Frogs')
    assert.equal((await g.list('bo')).mine, null, 'codes are for members only')
    assert.ok(!JSON.stringify(await g.list('bo')).includes(mine!.code))
    assert.match(await g.act('bo', { do: 'join', code: 'ABCDEFGH' }), /No group/)
    assert.equal(await g.act('bo', { do: 'join', code: mine!.code.toLowerCase() }), '')
    assert.equal(await g.act('bo', { do: 'claim', x0: 10, y0: 10, x1: 137, y1: 20 }), '')
    assert.match(await g.act('bo', { do: 'claim', x0: 200, y0: 10, x1: 328, y1: 20 }), /at most 128/)
    assert.match(await g.act('bo', { do: 'claim', x0: 137, y0: 20, x1: 140, y1: 30 }), /overlaps/)
    for (const b of [{ x0: -1, y0: 0, x1: 2, y1: 2 }, { x0: 5, y0: 0, x1: 2, y1: 2 }, { x0: 1.5, y0: 0, x1: 2, y1: 2 }, { x0: 2047, y0: 0, x1: 2048, y1: 2 }]) assert.match(await g.act('bo', { do: 'claim', ...b }), /isn’t a place/)
    for (let i = 0; i < 4; i++) assert.equal(await g.act('ann', { do: 'claim', x0: i * 10, y0: 500, x1: i * 10 + 5, y1: 505 }), '')
    assert.match(await g.act('ann', { do: 'claim', x0: 900, y0: 900, x1: 905, y1: 905 }), /5 areas/)
    assert.match(await g.act('cy', { do: 'claim', x0: 900, y0: 900, x1: 905, y1: 905 }), /not in a group/)
    // Another server, or this one after a restart, sees the same.
    const again = new Groups(log, 1e6)
    assert.deepEqual((await again.list('bo')).groups, (await g.list('bo')).groups)
    await again.stop()
    await g.act('ann', { do: 'leave' })
    assert.equal((await g.list('bo')).groups[0].members, 1)
    await g.act('bo', { do: 'leave' })
    assert.equal((await g.list('bo')).groups.length, 0, 'an empty group is gone')
  } finally { await g.stop(); await log.store.close() }
})

test('outsiders’ pixels raise an alert that waits for people who were away, and members’ own don’t', async () => {
  const a = await app({ cooldownMs: 0, groupsMs: 60, adminKey: 'k'.repeat(20) })
  try {
    const at = `http://localhost:${a.port}`, join = async () => { const c = await connect(a.port); c.send(frame(C.JOIN_PLAZA).done()); await c.until(() => c.of(S.PLACED).length); return c }
    const [ann, bo] = [await join(), await join()]
    const get = async (who: { cookie: string }, path: string) => { const r = await fetch(at + path, { headers: { cookie: who.cookie } }); return { status: r.status, body: await r.json() as unknown } }
    const post = (who: { cookie: string }, b: object) => fetch(`${at}/api/groups`, { method: 'POST', body: JSON.stringify(b), headers: { cookie: who.cookie } })
    assert.equal((await fetch(`${at}/api/groups`, { method: 'POST', body: '{}' })).status, 403)
    assert.equal((await get(ann, '/api/groups/alerts/0')).status, 404)
    assert.equal((await post(ann, { do: 'make', name: 'Frogs', color: 47 })).status, 200)
    assert.equal((await post(ann, { do: 'claim', x0: 100, y0: 100, x1: 110, y1: 110 })).status, 200)
    ann.pixel(100, 100, 6); await bo.until(() => bo.of(S.PIXELS).length)
    bo.pixel(99, 100, 6); bo.pixel(100, 100, 6); bo.pixel(100, 100, 8); bo.pixel(110, 110, 8)
    let got: { seq: number; alerts: Alert[] } = { seq: 0, alerts: [] }
    for (let i = 0; i < 60 && got.alerts.reduce((n, x) => n + x.n, 0) < 2; i++) { await new Promise(r => setTimeout(r, 50)); got = (await get(ann, '/api/groups/alerts/0')).body as typeof got }
    assert.equal(got.alerts.reduce((n, x) => n + x.n, 0), 2)
    assert.equal(got.alerts.reduce((n, x) => n + x.over, 0), 1)
    assert.deepEqual([got.alerts.find(x => x.over)!.x, got.alerts.find(x => x.over)!.y], [100, 100])
    assert.deepEqual((await get(ann, `/api/groups/alerts/${got.seq}`)).body, { seq: got.seq, alerts: [] })
    assert.equal((await get(bo, '/api/groups/alerts/0')).status, 404, 'alerts are for members')
    const { groups } = (await get(bo, '/api/groups')).body as GroupList
    const end = (key: string) => fetch(`${at}/api/moderate/disband`, { method: 'POST', body: JSON.stringify({ id: groups[0].id }), headers: { authorization: `Bearer ${key}` } })
    assert.equal((await end('wrong')).status, 401); assert.equal((await end('k'.repeat(20))).status, 200)
    assert.equal(((await get(ann, '/api/groups')).body as GroupList).groups.length, 0)
  } finally { await a.close() }
})
