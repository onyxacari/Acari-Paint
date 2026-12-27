import type { Redis } from 'ioredis'
import { PLAZA_SIZE } from '../shared/constants.ts'

export interface Limits { cooldownMs: number; perIp: number }
export type Placement = { ok: true; seq: number } | { ok: false; wait: number }
export type OnPixel = (seq: number, offset: number, color: number, mine: boolean) => void
/** Someone's pointer: its id, the number their name is made from, and where it is. */
export type Pointed = [id: number, name: number, x: number, y: number]
export type OnPoint = (l: Pointed[]) => void
/** A rollback write. It lands only if the pixel still shows `expect`, so newer painting is never overwritten. */
export interface Restore { offset: number; expect: number; color: number }
export interface Grid { data: Uint8Array; seq: number }

/** The live plaza grid plus everyone's cooldowns. `place` must be atomic: check the cooldown, write, number, announce. */
export interface HotStore {
  start(saved: Grid, onPixel: OnPixel, onPoint?: OnPoint): Promise<Grid>
  /** Tells the other servers where people here are pointing. Losing one doesn't matter. */
  point?(l: Pointed[]): void
  place(user: string, ip: string, offset: number, color: number): Promise<Placement>
  /** Applies restores as one step. Returns each one's sequence number, or 0 if it was skipped. */
  restore(cells: Restore[]): Promise<number[]>
  wait(user: string): Promise<number>
  close(): Promise<void>
}

/** Single-process store. Node runs `place` to completion, so it is atomic by construction. */
export class MemoryHot implements HotStore {
  private until = new Map<string, number>()
  private ips = new Map<string, { n: number; until: number }>()
  private seq = 0
  private grid = new Uint8Array()
  private onPixel: OnPixel = () => {}
  private sweep: NodeJS.Timeout
  private limits: Limits
  constructor(limits: Limits) {
    this.limits = limits
    this.sweep = setInterval(() => {
      const now = Date.now()
      for (const [k, v] of this.until) if (v <= now) this.until.delete(k)
      for (const [k, v] of this.ips) if (v.until <= now) this.ips.delete(k)
    }, 30000)
    // The single-file copy runs this in a browser, where timers are plain numbers.
    this.sweep.unref?.()
  }
  async start(saved: Grid, onPixel: OnPixel) {
    this.seq = saved.seq
    this.grid = saved.data.slice()
    this.onPixel = onPixel
    return saved
  }
  async place(user: string, ip: string, offset: number, color: number): Promise<Placement> {
    const now = Date.now()
    const wait = (this.until.get(user) ?? 0) - now
    if (wait > 0) return { ok: false, wait }
    let bucket = this.ips.get(ip)
    if (!bucket || bucket.until <= now) this.ips.set(ip, bucket = { n: 0, until: now + this.limits.cooldownMs })
    if (bucket.n >= this.limits.perIp) return { ok: false, wait: bucket.until - now }
    bucket.n++
    this.until.set(user, now + this.limits.cooldownMs)
    return { ok: true, seq: this.write(offset, color) }
  }
  private write(offset: number, color: number) {
    this.grid[offset] = color
    this.onPixel(++this.seq, offset, color, true)
    return this.seq
  }
  async restore(cells: Restore[]) { return cells.map(c => (this.grid[c.offset] === c.expect ? this.write(c.offset, c.color) : 0)) }
  async wait(user: string) { return Math.max(0, (this.until.get(user) ?? 0) - Date.now()) }
  async close() { clearInterval(this.sweep) }
}

const GRID = 'plaza:grid', SEQ = 'plaza:seq', CHANNEL = 'plaza:pixels', POINTERS = 'plaza:pointers'

/** Runs inside Redis as one step, so no two servers can interleave on a pixel or a cooldown. */
const PLACE = `
local wait = redis.call('PTTL', KEYS[1])
if wait > 0 then return {0, wait} end
local n = redis.call('INCR', KEYS[2])
if n == 1 then redis.call('PEXPIRE', KEYS[2], ARGV[3]) end
if n > tonumber(ARGV[4]) then
  local ipwait = redis.call('PTTL', KEYS[2])
  return {0, ipwait}
end
redis.call('SET', KEYS[1], '1', 'PX', ARGV[3])
redis.call('SETRANGE', KEYS[3], ARGV[1], string.char(tonumber(ARGV[2])))
local seq = redis.call('INCR', KEYS[4])
redis.call('PUBLISH', KEYS[5], seq .. ',' .. ARGV[1] .. ',' .. ARGV[2] .. ',' .. ARGV[5])
return {1, seq}`

const RESTORE = `
local out = {}
for i = 2, #ARGV, 3 do
  local at, now = tonumber(ARGV[i]), 0
  local raw = redis.call('GETRANGE', KEYS[1], at, at)
  if #raw == 1 then now = string.byte(raw) end
  if now == tonumber(ARGV[i + 1]) then
    redis.call('SETRANGE', KEYS[1], at, string.char(tonumber(ARGV[i + 2])))
    local seq = redis.call('INCR', KEYS[2])
    redis.call('PUBLISH', KEYS[3], seq .. ',' .. ARGV[i] .. ',' .. ARGV[i + 2] .. ',' .. ARGV[1])
    out[#out + 1] = seq
  else
    out[#out + 1] = 0
  end
end
return out`

export class RedisHot implements HotStore {
  private redis: Redis
  private sub: Redis
  private limits: Limits
  private instance: string
  constructor(redis: Redis, sub: Redis, limits: Limits, instance: string) {
    this.redis = redis; this.sub = sub; this.limits = limits; this.instance = instance
  }
  point(l: Pointed[]) { this.redis.publish(POINTERS, JSON.stringify([this.instance, l])).catch(() => {}) }
  async start(saved: Grid, onPixel: OnPixel, onPoint: OnPoint = () => {}) {
    // Listen first and hold what arrives, so nothing placed while the grid loads is missed.
    let held: string[] | null = []
    const apply = (msg: string) => {
      const [seq, off, color, from] = msg.split(',')
      onPixel(+seq, +off, +color, from === this.instance)
    }
    this.sub.on('message', (ch: string, msg: string) => {
      if (ch === POINTERS) { const [from, l] = JSON.parse(msg) as [string, Pointed[]]; if (from !== this.instance) onPoint(l); return }
      if (ch !== CHANNEL) return
      if (held) held.push(msg)
      else apply(msg)
    })
    await this.sub.subscribe(CHANNEL, POINTERS)
    // Redis can come back empty or older than the event log. The log wins.
    const have = await this.redis.get(SEQ)
    if (have === null || +have < saved.seq) {
      await this.redis.multi().set(GRID, Buffer.from(saved.data)).set(SEQ, String(saved.seq)).exec()
    }
    const res = await this.redis.multi().getBuffer(GRID).get(SEQ).exec()
    const data = new Uint8Array(PLAZA_SIZE * PLAZA_SIZE)
    const raw = res![0][1] as Buffer | null
    if (raw) data.set(raw.subarray(0, data.length))
    const grid = { data, seq: Number(res![1][1] ?? 0) }
    const waiting = held
    held = null
    queueMicrotask(() => { for (const m of waiting) if (+m.split(',')[0] > grid.seq) apply(m) })
    return grid
  }
  async place(user: string, ip: string, offset: number, color: number): Promise<Placement> {
    const [ok, n] = await this.redis.eval(PLACE, 5, `plaza:cd:${user}`, `plaza:ip:${ip}`, GRID, SEQ, CHANNEL,
      offset, color, this.limits.cooldownMs, this.limits.perIp, this.instance) as [number, number]
    return ok ? { ok: true, seq: n } : { ok: false, wait: Math.max(1, n) }
  }
  async restore(cells: Restore[]) {
    return await this.redis.eval(RESTORE, 3, GRID, SEQ, CHANNEL, this.instance, ...cells.flatMap(c => [c.offset, c.expect, c.color])) as number[]
  }
  async wait(user: string) { return Math.max(0, await this.redis.pttl(`plaza:cd:${user}`)) }
  async close() {}
}
