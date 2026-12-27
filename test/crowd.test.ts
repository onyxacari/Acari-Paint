import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Reader } from '../shared/bytes.ts'
import { AWAY, C, S, frame, packed } from '../shared/protocol.ts'
import { type Client, app, connect, newRoom } from './util.ts'

const at = (c: Client, x: number, y: number) => c.send(frame(C.AT).u16(x).u16(y).done())
/** Where one client would draw the others. */
function crowd(c: Client) {
  const out = new Map<number, { name: number; x: number; y: number }>()
  for (const f of c.of(S.CROWD)) { const r = new Reader(f.subarray(1)); while (r.left) { const id = r.u32(), name = r.u16(), x = r.u16(), y = r.u16(); if (x === AWAY) out.delete(id); else out.set(id, { name, x, y }) } }
  return out
}
const you = (c: Client) => { const r = new Reader(c.of(S.YOU)[0].subarray(1)); return { id: r.u32(), name: r.u16() } }
async function plaza(port: number) {
  const c = await connect(port)
  c.send(frame(C.JOIN_PLAZA).done())
  await c.until(() => c.of(S.PLACED).length, 'plaza')
  return c
}

test('Plaza pointers reach others under a made-up name, and go when their owner does', async () => {
  const a = await app()
  try {
    const [x, y] = [await plaza(a.port), await plaza(a.port)]
    at(x, 100, 200); at(x, 104, 208)
    await y.until(() => crowd(y).get(you(x).id)?.x === 104)
    assert.deepEqual(crowd(y).get(you(x).id), { name: you(x).name, x: 104, y: 208 })
    const late = await plaza(a.port)
    await late.until(() => crowd(late).size === 1)
    at(x, AWAY, AWAY)
    await y.until(() => !crowd(y).size)
    at(x, 50, 50)
    await y.until(() => crowd(y).size === 1)
    x.close()
    await y.until(() => !crowd(y).size)
  } finally { await a.close() }
})
test('room pointers carry the player, and stop during a game', async () => {
  const a = await app()
  try {
    const code = await newRoom(a.port), ann = await (await connect(a.port)).join(code, 'Ann'), bo = await (await connect(a.port)).join(code, 'Bo')
    const seen = () => bo.of(S.AT).map(f => { const r = new Reader(f.subarray(1)); return [r.u16(), r.u16(), r.u16()] })
    at(ann, 80, 160)
    await bo.until(() => seen().length)
    assert.deepEqual(seen()[0].slice(1), [80, 160])
    ann.send(packed(C.GAME, { do: 'start' }))
    await bo.until(() => bo.room?.phase === 'choosing')
    const n = seen().length
    at(ann, 800, 160)
    await new Promise(r => setTimeout(r, 200))
    assert.equal(seen().length, n)
  } finally { await a.close() }
})
test('a place outside the Plaza ends the connection', async () => {
  const a = await app()
  try {
    const x = await plaza(a.port)
    at(x, 60000, 5)
    await x.until(() => x.closed === 1008)
  } finally { await a.close() }
})
