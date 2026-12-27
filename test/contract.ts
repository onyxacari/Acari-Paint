import assert from 'node:assert/strict'
import { inflateRawSync } from 'node:zlib'
import { PLAZA_SIZE } from '../shared/constants.ts'
import { PixelReplay } from '../shared/replay.ts'
import type { EventStore } from '../server/log.ts'
import { encodePixel } from '../server/plaza.ts'
import { zip } from '../server/zip.ts'
import { app } from './util.ts'

const inflate = async (b: Uint8Array) => new Uint8Array(inflateRawSync(b))
/** What every event store must get right, checked end to end through a running server. */
export async function storeContract(store: EventStore) {
  // 45,000 placements: three replay segments, the last one partial, with the checkpoint for the third one lost.
  const truth = new Uint8Array(PLAZA_SIZE * PLAZA_SIZE)
  const at: Record<number, Uint8Array> = {}
  const events = []
  for (let seq = 1; seq <= 45000; seq++) {
    const x = (seq * 31) % 300, y = (seq * 17) % 200, c = seq % 32
    truth[y * PLAZA_SIZE + x] = c
    events.push({ stream: 'plaza', seq, ts: 1.7e12 + seq * 50, actor: 'x', data: encodePixel(x, y, c) })
    if (seq === 20000) await store.saveCheckpoint('plaza', { seq, data: await zip(truth) })
    if ([12345, 20000, 40000, 43210].includes(seq)) at[seq] = truth.slice()
  }
  await store.append(events)
  await store.append(events.slice(0, 5))
  assert.equal(await store.createRoom('AAAA'), true)
  assert.equal(await store.createRoom('AAAA'), false)
  assert.equal(await store.roomExists('AAAA'), true)
  assert.deepEqual(await store.roomMeta('AAAA'), { owner: '', locked: false, members: [], banned: [] })
  for (const locked of [true, false]) await store.saveRoomMeta('AAAA', { owner: 'o', locked, members: ['m'], banned: ['b'] })
  assert.deepEqual(await store.roomMeta('AAAA'), { owner: 'o', locked: false, members: ['m'], banned: ['b'] })
  assert.equal(await store.roomExists('BBBB'), false)
  assert.equal((await store.checkpointAfter('plaza', 5))?.seq, 20000)
  assert.equal(await store.checkpointBefore('plaza', 19999), null)

  const a = await app({ store })
  try {
    assert.ok(Buffer.compare(a.plaza.data, truth) === 0, 'loaded grid differs')
    const get = async (i: number) => PixelReplay.parse(new Uint8Array(await (await fetch(`http://localhost:${a.port}/api/replay/plaza/${i}`)).arrayBuffer()), inflate)
    const [s0, s1, s2] = await Promise.all([get(0), get(1), get(2)])
    assert.deepEqual([s0.length, s1.length, s2.length], [20000, 20000, 5000])
    assert.ok(Buffer.compare(s1.grid, at[20000]) === 0, 'segment 1 start')
    assert.ok(Buffer.compare(s2.grid, at[40000]) === 0, 'segment 2 start')
    s2.seek(5000); s2.seek(3210)
    assert.ok(Buffer.compare(s2.grid, at[43210]) === 0, 'seek back')
    s0.seek(15000); s0.seek(0); s0.seek(12345)
    assert.ok(Buffer.compare(s0.grid, at[12345]) === 0, 'seek mid')
    assert.equal(s0.times[9], 1.7e12 + 500)
  } finally { await a.close() }
}
