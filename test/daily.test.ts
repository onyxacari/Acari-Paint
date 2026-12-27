import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type Checked, DAY, GRACE, type Wall } from '../shared/daily.ts'
import { Daily, jpegSize } from '../server/daily.ts'
import { LogWriter, SqliteStore } from '../server/log.ts'
import { CATCHES, PROMPTS, promptFor } from '../server/prompts.ts'
import { app, connect } from './util.ts'

/** Just enough of a JPEG: a frame header that gives a size, and nothing behind it. */
const jpeg = (w: number, h: number, extra = 0) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 17, 0]), Buffer.alloc(extra), Buffer.from([0xff, 0xd9])])
const url = (b: Buffer) => `data:image/jpeg;base64,${b.toString('base64')}`
const pic = url(jpeg(300, 200))

test('every prompt gets its turn before any comes back', () => {
  const all = Array.from({ length: PROMPTS * CATCHES }, (_, i) => promptFor(20000 + i))
  assert.equal(new Set(all.slice(0, PROMPTS).map(p => p.prompt)).size, PROMPTS)
  assert.equal(new Set(all.map(p => p.prompt + p.rule)).size, PROMPTS * CATCHES)
  assert.ok(all.every(p => p.prompt && p.rule))
})

test('only real pictures of a sensible size', () => {
  assert.deepEqual(jpegSize(jpeg(300, 200)), [300, 200])
  for (const b of [Buffer.alloc(0), Buffer.from('<svg onload=alert(1)>aaaaaaaaaaaaaa'), jpeg(3, 3).subarray(0, 21), Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(40, 0xff)])]) assert.equal(jpegSize(b), null)
})

test('one picture each, swapped, taken down for good, and closed after midnight', async () => {
  const log = new LogWriter(new SqliteStore(':memory:')), t0 = 20500 * DAY
  let now = t0 + 1000
  const d = new Daily(log, () => now), add = (who: string, more = {}) => d.act(who, `ip-${who}`, { do: 'add', day: 20500, pic, name: who, ...more })
  try {
    assert.equal((await d.wall('ann'))!.entries.length, 0)
    assert.equal(await d.wall('ann', 20501), null, 'nobody can read ahead')
    assert.match(await add('ann', { day: 20501 }), /calendar/)
    for (const bad of ['', 'data:image/svg+xml;base64,AAAA', `${pic}"><script>`, 7]) assert.match(await add('ann', { pic: bad }), /isn’t a picture/)
    assert.match(await add('ann', { pic: url(jpeg(9000, 9000)) }), /too big/)
    assert.match(await add('ann', { pic: url(jpeg(10, 10, 430000)) }), /too big/)
    assert.equal(await add('ann', { name: ' A\u202enn  B ' }), '')
    const first = (await d.wall('ann'))!.entries[0]
    assert.equal(first.name, 'Ann B')
    assert.equal(await add('ann', { name: '' }), '')
    assert.equal(await add('bo'), '')
    const seen = (await d.wall('bo'))!
    assert.deepEqual(seen.entries.map(e => [e.name, !!e.mine]), [['bo', true], ['Someone', false]])
    assert.ok(!JSON.stringify(seen).includes('ann'), 'who made it stays on the server')
    assert.equal(await d.picture('bo', 20500, first.id), null)
    assert.equal((await log.store.checkpointBefore(`daily-pic:${first.id}`, 1))!.data.length, 0, 'the swapped one is erased')
    const ann = seen.entries[1].id
    assert.ok((await d.picture('bo', 20500, ann))!.length)
    assert.match(await d.act('bo', 'x', { do: 'remove', day: 20500, id: ann }), /isn’t yours/)
    // Another server, or this one after a restart, sees the same.
    assert.deepEqual(await new Daily(log, () => now).wall('bo'), await d.wall('bo'))
    assert.equal(await d.act('ann', 'x', { do: 'remove', day: 20500, id: ann }), '')
    assert.equal((await log.store.checkpointBefore(`daily-pic:${ann}`, 1))!.data.length, 0)
    assert.equal((await log.store.checkpointBefore(`daily-name:${ann}`, 1))!.data.length, 0)
    now = t0 + DAY + GRACE - 1
    assert.equal(await add('cy'), '', 'late ones still count for a while')
    now = t0 + DAY + GRACE
    assert.match(await add('di'), /closed/)
    assert.equal((await d.wall('di', 20500))!.open, false)
    assert.deepEqual((await d.wall('di'))!.days, [20500])
    const mine = (await d.wall('cy', 20500))!.entries.find(e => e.mine)!
    assert.equal(await d.act('cy', 'x', { do: 'remove', day: 20500, id: mine.id }), '', 'old ones can still come down')
  } finally { await log.store.close() }
})

test('two servers at once keep one picture each and lose none', async () => {
  const log = new LogWriter(new SqliteStore(':memory:')), now = () => 20500 * DAY + 5, a = new Daily(log, now), b = new Daily(log, now)
  try {
    const who = Array.from({ length: 12 }, (_, i) => `p${i}`)
    const got = await Promise.all([...who.map((w, i) => (i % 2 ? a : b).act(w, w, { do: 'add', day: 20500, pic, name: w })), a.act('twin', 'q', { do: 'add', day: 20500, pic, name: 'twin' }), b.act('twin', 'r', { do: 'add', day: 20500, pic, name: 'twin' })])
    assert.ok(got.every(g => g === ''))
    const [x, y] = [await a.wall('z'), await b.wall('z')]
    assert.equal(x!.entries.length, 13)
    assert.deepEqual(x, y)
  } finally { await log.store.close() }
})

test('reports hide a picture, and a moderator has the last word', async () => {
  const log = new LogWriter(new SqliteStore(':memory:')), now = () => 20500 * DAY + 5, d = new Daily(log, now)
  try {
    const add = (who: string) => d.act(who, who, { do: 'add', day: 20500, pic, name: who })
    await add('ann'); await add('bo')
    const id = async (n: string) => (await d.wall(n))!.entries.find(e => e.mine)!.id, ann = await id('ann'), bo = await id('bo')
    const tell = (who: string, ip: string, what = ann) => d.act(who, ip, { do: 'report', day: 20500, id: what })
    assert.match(await tell('ann', 'a'), /yours/)
    // The same person, or the same address with new cookies, counts once.
    for (const [w, ip] of [['x1', '1'], ['x1', '2'], ['x2', '1'], ['x3', '1']]) assert.equal(await tell(w, ip), '')
    assert.equal((await d.check())[0].reports, 1)
    await tell('y', '3'); await tell('z', '4')
    assert.deepEqual((await d.wall('bo'))!.entries.map(e => e.id), [bo])
    assert.equal((await d.wall('ann'))!.entries.find(e => e.mine)!.held, true)
    assert.equal(await d.picture('bo', 20500, ann), null)
    assert.ok(await d.picture('ann', 20500, ann)); assert.ok(await d.picture(null, 20500, ann))
    assert.equal(await d.decide(20500, ann, true), true)
    await tell('w', '5')
    assert.equal((await d.wall('bo'))!.entries.length, 2, 'once it’s fine, it stays')
    assert.equal(await d.decide(20500, bo, false), true)
    assert.equal(await d.picture(null, 20500, bo), null)
    assert.match(await add('bo'), /moderator/)
    assert.equal(await d.decide(20500, 'nope', false), false)
  } finally { await log.store.close() }
})

test('over the web: a seat to hand in, a key to moderate, and pictures served as pictures only', async () => {
  let now = 20500 * DAY + 5
  const key = 'k'.repeat(20), a = await app({ adminKey: key, now: () => now })
  try {
    const at = `http://localhost:${a.port}`, post = (b: object, cookie = '') => fetch(`${at}/api/daily`, { method: 'POST', body: JSON.stringify(b), headers: { cookie } })
    const mod = (action: string, b: object, k = key) => fetch(`${at}/api/moderate/${action}`, { method: 'POST', body: JSON.stringify(b), headers: { authorization: `Bearer ${k}` } })
    assert.equal((await post({ do: 'add', day: 20500, pic })).status, 403)
    const seat = await connect(a.port), { cookie } = seat
    seat.close()
    assert.match(cookie, /=/)
    assert.equal((await post({ do: 'add', day: 20500, pic: 'x' }, cookie)).status, 409)
    assert.equal((await post({ do: 'add', day: 20500, pic, name: '<b>Al</b>' }, cookie)).status, 200)
    const w = await (await fetch(`${at}/api/daily`)).json() as Wall
    assert.deepEqual([w.day, w.entries.length, w.entries[0].name, w.entries[0].mine], [20500, 1, '<b>Al</b>', undefined])
    const r = await fetch(`${at}/api/daily/20500/${w.entries[0].id}.jpg`)
    assert.equal(r.headers.get('content-type'), 'image/jpeg'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff')
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), jpeg(300, 200))
    assert.equal((await fetch(`${at}/api/daily/20501`)).status, 404)
    assert.equal((await fetch(`${at}/api/daily/20500/AAAAAAAAAAAA.jpg`)).status, 404)
    assert.equal((await mod('daily', { day: 20500, id: w.entries[0].id, fine: false }, 'wrong')).status, 401)
    assert.equal((await mod('picture', { day: 20500, id: w.entries[0].id }, 'wrong')).status, 401)
    const list = await (await mod('list', {})).json() as { daily: Checked[] }
    assert.equal(list.daily[0].name, '<b>Al</b>')
    assert.match((await (await mod('picture', { day: 20500, id: w.entries[0].id })).json() as { pic: string }).pic, /^data:image\/jpeg/)
    assert.equal((await mod('daily', { day: 20500, id: w.entries[0].id, fine: false })).status, 200)
    now += DAY
    const next = await (await fetch(`${at}/api/daily`)).json() as Wall
    assert.equal(next.day, 20501); assert.notEqual(next.prompt, w.prompt); assert.deepEqual(next.days, [20500])
  } finally { await a.close() }
})
