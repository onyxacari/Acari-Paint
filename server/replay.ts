import { SEGMENT } from '../shared/constants.ts'
import { Writer } from '../shared/bytes.ts'
import type { LogWriter } from './log.ts'

const ROOM_REPLAY_EVENTS = 5000

/** Segment i covers placements i*SEGMENT+1 .. (i+1)*SEGMENT and starts from the checkpoint before them. */
export async function plazaSegment(log: LogWriter, index: number): Promise<Uint8Array | null> {
  const start = index * SEGMENT
  await log.flush()
  let after = 0, base: Uint8Array = new Uint8Array()
  if (start) {
    const cp = await log.store.checkpointBefore('plaza', start)
    if (cp) { after = cp.seq; base = cp.data }
  }
  // Normally the checkpoint sits exactly at `start`. If one was lost, the extra events fill the gap.
  return pack(base, await log.store.read('plaza', after, start + SEGMENT), start)
}

export async function drawingReplay(log: LogWriter, stream: string): Promise<Uint8Array | null> {
  await log.flush()
  const { last } = await log.store.range(stream)
  if (!last) return null
  let after = 0, base: Uint8Array = new Uint8Array()
  if (last > ROOM_REPLAY_EVENTS) {
    const cp = await log.store.checkpointAfter(stream, last - ROOM_REPLAY_EVENTS)
    if (cp) { after = cp.seq; base = cp.data }
  }
  return pack(base, await log.store.read(stream, after, last), after)
}

/** base length, deflated base, events before the visible start, event count, then seq + time + data for each. */
function pack(base: Uint8Array, events: { seq: number; ts: number; data: Uint8Array }[], start: number) {
  const w = new Writer(1 << 16).u32(base.length).bytes(base).u32(events.filter(e => e.seq <= start).length).u32(events.length)
  let ts = 0
  for (const e of events) {
    w.u32(e.seq)
    if (!ts) w.f64(ts = e.ts)
    else { w.zigzag(e.ts - ts); ts = e.ts }
    w.bytes(e.data)
  }
  return w.done()
}
