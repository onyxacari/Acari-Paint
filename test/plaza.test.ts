import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { inflateRawSync } from 'node:zlib'
import { PLAZA_SIZE } from '../shared/constants.ts'
import { Reader } from '../shared/bytes.ts'
import { C, S, frame } from '../shared/protocol.ts'
import { SqliteStore } from '../server/log.ts'
import { type Client, app, connect } from './util.ts'
import { storeContract } from './contract.ts'

async function plaza(port: number, opt = {}) {
  const c = await connect(port, opt)
  c.send(frame(C.JOIN_PLAZA).done())
  await c.until(() => c.of(S.PLACED).length, 'plaza')
  return c
}
/** The grid as this client would show it. */
function gridOf(c: Client) {
  let grid = new Uint8Array()
  for (const f of c.frames) {
    if (f[0] === S.PLAZA) grid = new Uint8Array(inflateRawSync(f.subarray(1)))
    if (f[0] === S.PIXELS) { const r = new Reader(f.subarray(1)); while (r.left) { const o = r.u16() + r.u16() * PLAZA_SIZE; grid[o] = r.u8() } }
  }
  return grid
}
const results = (c: Client) => c.of(S.PLACED).slice(1).map(f => { const r = new Reader(f.subarray(1)); return { ok: r.u8(), wait: r.u32() } })

test('pixels reach everyone, cooldowns hold per person, and late joiners see the picture', async () => {
  const a = await app({ cooldownMs: 2500 })
  try {
    const [x, y] = await Promise.all([plaza(a.port), plaza(a.port)])
    x.pixel(5, 6, 7); x.pixel(6, 6, 8)
    y.pixel(2047, 2047, 9)
    await x.until(() => results(x).length === 2)
    assert.deepEqual(results(x).map(r => r.ok), [1, 0])
    assert.ok(results(x)[1].wait > 0 && results(x)[1].wait <= 2500)
    await y.until(() => gridOf(y)[6 * PLAZA_SIZE + 5] === 7)
    await x.until(() => gridOf(x)[PLAZA_SIZE * PLAZA_SIZE - 1] === 9)
    // Reconnecting with the same cookie does not reset the cooldown.
    const again = await plaza(a.port, { cookie: x.cookie })
    again.pixel(9, 9, 9)
    await again.until(() => results(again).length)
    assert.equal(results(again)[0].ok, 0)
    assert.equal(gridOf(again)[6 * PLAZA_SIZE + 5], 7)
    assert.equal(gridOf(again)[6 * PLAZA_SIZE + 6], 0)
    await new Promise(r => setTimeout(r, results(again)[0].wait + 30))
    again.pixel(9, 9, 9)
    await again.until(() => results(again).length === 2)
    assert.equal(results(again)[1].ok, 1)
  } finally { await a.close() }
})

test('a forged cookie, a foreign origin or a bad frame gets nowhere', async () => {
  const a = await app()
  try {
    const c = await plaza(a.port, { cookie: 'wp_sid=abc.def' })
    c.pixel(4000, 1, 1)
    await c.until(() => c.closed)
    assert.equal(c.closed, 1008)
    const { default: WebSocket } = await import('ws')
    const evil = new WebSocket(`ws://localhost:${a.port}/ws`, { origin: 'https://evil.example' })
    assert.match(await new Promise<string>(ok => evil.on('error', e => ok(e.message))), /403/)
  } finally { await a.close() }
})

test('the plaza survives a restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wp-'))
  try {
    let a = await app({ store: new SqliteStore(dir) })
    const c = await plaza(a.port)
    c.pixel(100, 200, 12)
    await c.until(() => results(c).length)
    await a.close()
    a = await app({ store: new SqliteStore(dir) })
    const d = await plaza(a.port)
    assert.equal(gridOf(d)[200 * PLAZA_SIZE + 100], 12)
    await a.close()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('replays rebuild any moment (SQLite)', () => storeContract(new SqliteStore(':memory:')))
