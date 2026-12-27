import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inflateRawSync } from 'node:zlib'
import { Reader } from '../shared/bytes.ts'
import type { Stroke } from '../shared/ops.ts'
import { C, S, packed } from '../shared/protocol.ts'
import { ink } from '../shared/raster.ts'
import { SqliteStore } from '../server/log.ts'
import { type Waiting, Studio } from '../client/src/studio.ts'
import { type Client, sameBytes, app, connect, newRoom } from './util.ts'

const pause = (ms: number) => new Promise(r => setTimeout(r, ms))
/** The browser's own sync engine, with a connection that can be cut at any moment. */
class Person {
  c: Client | null = null
  cookie = ''
  kept = '[]'
  studio = this.fresh()
  private queue = Promise.resolve()
  port: number
  code: string
  name: string
  constructor(port: number, code: string, name: string) { this.port = port; this.code = code; this.name = name }
  private fresh() {
    return new Studio({
      send: f => { if (this.c?.ws.readyState !== 1) return false; this.c.send(f); return true },
      inflate: async b => new Uint8Array(inflateRawSync(b)),
      keep: w => { this.kept = JSON.stringify(w) },
      allowed: () => true,
    })
  }
  async up() {
    const c = this.c = await connect(this.port, { cookie: this.cookie, ip: '10.9.9.9' })
    this.cookie = c.cookie
    c.ws.on('message', (d: Buffer) => {
      const f = new Uint8Array(d)
      this.queue = this.queue.then(async () => {
        if (this.c !== c) return
        if (f[0] === S.WELCOME) this.studio.me = c.id
        else await this.studio.receive(f)
      })
    })
    c.send(packed(C.JOIN_ROOM, { code: this.code, name: this.name, tab: this.name }))
    await c.until(() => c.of(S.SURFACE).length, `${this.name} to join`)
    // The page lets nobody draw until it has a picture. Later visits may draw while the new one loads.
    while (!this.studio.surface) await pause(5)
  }
  /** Cuts the line without a goodbye, as a tunnel would. Frames already on their way are lost. */
  cut() { this.c?.ws.terminate(); this.c = null; this.studio.down() }
  /** Closes the browser and opens it again, keeping only what was saved. */
  restart() {
    this.cut()
    this.studio.close()
    this.studio = this.fresh()
    this.studio.open('', null, JSON.parse(this.kept) as Waiting[])
  }
  line(color: number, x: number, y: number, n = 6, end = true) {
    const s: Stroke = { kind: 'stroke', color, size: 12, shape: 0, pts: [x, y], ms: 0 }, cid = this.studio.next()
    this.studio.sheet.begin(this.studio.key(cid), s)
    this.studio.begin(cid, s)
    for (let i = 1; i < n; i++) {
      s.pts.push(x + i * 25, y + i * 13)
      this.studio.sheet.extend(this.studio.key(cid), i)
      this.studio.points(cid, s, i)
    }
    const finish = () => { this.studio.sheet.finish(this.studio.key(cid)); this.studio.end(cid, s) }
    if (end) finish()
    return finish
  }
}
const settled = async (people: Person[]) => {
  const t = Date.now()
  while (people.some(p => p.studio.waiting.length)) { assert.ok(Date.now() - t < 9000, 'work never confirmed'); await pause(30) }
  await pause(250)
}
const agree = (a: Person, b: Person, what: string) => assert.ok(sameBytes(a.studio.sheet.view.data, b.studio.sheet.view.data), what)

test('work done offline arrives once, in order, and undo and redo carry over', async () => {
  const a = await app()
  try {
    const code = await newRoom(a.port), ann = new Person(a.port, code, 'Ann'), bo = new Person(a.port, code, 'Bo')
    await ann.up(); await bo.up()
    ann.line(6, 50, 50)
    await settled([ann])
    ann.cut()
    // In the tunnel: undo something sent earlier, change your mind twice, fill, and draw a lot.
    assert.ok(ann.studio.undo()); assert.ok(ann.studio.redo())
    for (let i = 0; i < 130; i++) ann.line(1 + (i % 30), 10 + i * 7, 300)
    ann.studio.undo(); ann.studio.undo(); ann.studio.redo()
    ann.studio.add({ kind: 'fill', color: 9, x: 1190, y: 890 })
    bo.line(18, 40, 290, 30)
    const before = ann.studio.sheet.view.data.slice()
    assert.ok(ann.studio.waiting.length > 100)
    // The browser is closed and reopened before the signal returns.
    ann.restart()
    await ann.up()
    await settled([ann, bo])
    agree(ann, bo, 'Ann and Bo see different pictures')
    const count = bo.studio.sheet.ops.length
    assert.equal(count, 1 + 129 + 1 + 1, 'something was lost or sent twice')
    assert.ok(before.some(v => v === ink(9)))
    const cy = new Person(a.port, code, 'Cy')
    await cy.up(); await settled([cy])
    agree(cy, bo, 'a newcomer sees a different picture')
    ;[ann, bo, cy].forEach(p => p.cut())
  } finally { await a.close() }
})

test('a stroke cut off half way is finished, not doubled or shortened', async () => {
  const a = await app()
  try {
    const code = await newRoom(a.port), ann = new Person(a.port, code, 'Ann'), bo = new Person(a.port, code, 'Bo')
    await ann.up(); await bo.up()
    const finish = ann.line(6, 50, 50, 20, false)
    await pause(150)
    assert.equal(bo.studio.sheet.live.size, 1)
    ann.cut()
    await pause(200)
    assert.equal(bo.studio.sheet.live.size, 0)
    finish()
    await ann.up()
    await settled([ann, bo])
    assert.equal(bo.studio.sheet.ops.length, 1)
    assert.equal((bo.studio.sheet.ops[0].op as Stroke).pts.length, 40)
    agree(ann, bo, 'pictures differ')
    ;[ann, bo].forEach(p => p.cut())
  } finally { await a.close() }
})

for (const start of [11, 12, 13, 14]) test(`random drawing over a terrible connection, with server restarts, always converges (${start})`, async () => {
  const store = new SqliteStore(':memory:'), shut = store.close.bind(store)
  store.close = async () => {}
  let a = await app({ store }), seed = start
  const rnd = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n }
  try {
    const code = await newRoom(a.port), people = ['Ann', 'Bo', 'Cy'].map(n => new Person(a.port, code, n))
    /** What each person believes they have on the sheet: strokes made, less strokes undone. */
    const net = new Map(people.map(p => [p, 0]))
    for (const p of people) await p.up()
    for (let step = 0; step < 220; step++) {
      const p = people[rnd(3)], k = rnd(20)
      if (k < 9) { p.line(1 + rnd(30), rnd(900), rnd(700), 2 + rnd(8)); net.set(p, net.get(p)! + 1) }
      else if (k < 11) { p.studio.add({ kind: 'fill', color: 1 + rnd(30), x: rnd(1200), y: rnd(900) }); net.set(p, net.get(p)! + 1) }
      else if (k < 14) { if (net.get(p)! > 0 && p.studio.undo()) net.set(p, net.get(p)! - 1) }
      else if (k < 15) { if (p.studio.redo()) net.set(p, net.get(p)! + 1) }
      else if (k < 18) { if (p.c) p.cut(); else await p.up() }
      else if (k === 18) await pause(rnd(40))
      else if (step % 3 === 0) {
        people.forEach(q => q.cut())
        await a.close()
        a = await app({ store })
        for (const q of people) q.port = a.port
      }
    }
    for (const p of people) if (!p.c) await p.up()
    await settled(people)
    agree(people[0], people[1], 'two people differ')
    agree(people[0], people[2], 'two people differ')
    const late = new Person(a.port, code, 'Late')
    await late.up(); await settled([late])
    agree(late, people[0], 'a newcomer differs')
    people.concat(late).forEach(p => p.cut())
    // Count what the log holds: every action once, however often it was resent.
    const seen = new Set<string>()
    for (const e of await store.read(`room:${code}`, 0, 1e9)) { assert.ok(!seen.has(e.actor), `${e.actor} was recorded twice`); seen.add(e.actor) }
    const kinds = (await store.read(`room:${code}`, 0, 1e9)).map(e => new Reader(e.data).u8())
    assert.equal(kinds.filter(x => x !== 3).length - kinds.filter(x => x === 3).length, [...net.values()].reduce((x, y) => x + y), 'actions were lost')
  } finally { await a.close(); await shut() }
})
