import { randomBytes, randomInt } from 'node:crypto'
import { CODE_ALPHABET, CODE_LENGTH, PLAZA_SIZE, normaliseCode } from '../shared/constants.ts'
import { type Alert, type Area, type GroupInfo, type GroupList, GROUP_COLORS, MAX_CLAIMS, MAX_CLAIM_SIDE, MAX_GROUP_NAME } from '../shared/groups.ts'
import type { LogEvent, LogWriter } from './log.ts'

const STREAM = 'groups', MOST = 1000, SETTLE = 5000
interface Claim extends Area { id: string }
interface Group { id: string; name: string; color: number; code: string; members: string[]; claims: Claim[] }
type Entry =
  | { do: 'make'; id: string; name: string; color: number; code: string; by: string }
  | { do: 'join' | 'leave'; id: string; by: string }
  | { do: 'claim'; id: string; claim: Claim } | { do: 'drop'; id: string; claim: string } | { do: 'end'; id: string }

const clean = (s: unknown) => (typeof s === 'string' ? s : '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, MAX_GROUP_NAME)
const id = () => randomBytes(6).toString('base64url')
const touching = (a: Area, b: Area) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1

/**
 * People who look after parts of the Plaza together. Every change is a record in the log, so any number of servers
 * agree. A claim stops nobody from painting: it says whose work it is, and tells them when somebody else touches it.
 */
export class Groups {
  private log: LogWriter
  private all = new Map<string, Group>()
  /** Which group each person is in. */
  private of = new Map<string, string>()
  private at = 0
  private busy: Promise<unknown> = Promise.resolve()
  /** Outsiders' pixels waiting to be written down as one alert. */
  private due = new Map<string, Alert & { group: string }>()
  private timer: NodeJS.Timeout
  /** `alone` is for a single server, which has nobody else's news to read. */
  constructor(log: LogWriter, settle = SETTLE, alone = false) {
    this.log = log
    this.timer = setInterval(() => void (alone ? Promise.resolve() : this.catchUp()).then(() => this.flush()).catch(e => console.error('Groups:', e.message)), settle)
  }
  async stop() { clearInterval(this.timer); await this.flush().catch(() => {}) }

  /** Reads what's new, including what other servers wrote. */
  async catchUp() {
    const { last } = await this.log.store.range(STREAM)
    if (last > this.at) for (const e of await this.log.store.read(STREAM, this.at, last)) if (e.seq > this.at) { this.at = e.seq; this.apply(JSON.parse(Buffer.from(e.data).toString()) as Entry) }
  }
  private apply(e: Entry) {
    if (e.do === 'make') { this.all.set(e.id, { id: e.id, name: e.name, color: e.color, code: e.code, members: [], claims: [] }); this.enter(e.by, e.id); return }
    const g = this.all.get(e.id)
    if (!g) return
    if (e.do === 'join') this.enter(e.by, e.id)
    else if (e.do === 'leave') this.exit(e.by)
    // Two servers can take overlapping claims at once. The log says who was first.
    else if (e.do === 'claim') { if (g.claims.length < MAX_CLAIMS && !this.taken(e.claim)) g.claims.push(e.claim) }
    else if (e.do === 'drop') g.claims = g.claims.filter(c => c.id !== e.claim)
    else this.end(g)
  }
  private enter(who: string, to: string) { this.exit(who); this.all.get(to)!.members.push(who); this.of.set(who, to) }
  private exit(who: string) {
    const g = this.all.get(this.of.get(who) ?? '')
    this.of.delete(who)
    if (!g) return
    g.members = g.members.filter(m => m !== who)
    if (!g.members.length) this.end(g)
  }
  private end(g: Group) { for (const m of g.members) this.of.delete(m); this.all.delete(g.id) }
  private taken(a: Area) { for (const g of this.all.values()) if (g.claims.some(c => touching(c, a))) return true; return false }

  /** The store ignores a sequence number that is taken, so check ours went in. */
  private async append(stream: string, x: unknown) {
    const data = new Uint8Array(Buffer.from(JSON.stringify(x))), mark = id()
    for (;;) {
      const seq = (await this.log.store.range(stream)).last + 1
      await this.log.store.append([{ stream, seq, ts: Date.now(), actor: mark, data }])
      if ((await this.log.store.read(stream, seq - 1, seq))[0]?.actor === mark) return
    }
  }
  private async note(x: Entry) { await this.append(STREAM, x); await this.catchUp() }

  async list(who: string): Promise<GroupList> {
    await this.catchUp()
    const g = this.all.get(this.of.get(who) ?? '')
    return {
      groups: [...this.all.values()].map(v => ({ id: v.id, name: v.name, color: v.color, members: v.members.length, claims: v.claims }) satisfies GroupInfo),
      mine: g ? { id: g.id, code: g.code, seq: (await this.log.store.range(`alerts:${g.id}`)).last } : null,
    }
  }
  /** Changes one thing at a time. Returns why not, or '' when it's done. */
  act(who: string, b: Record<string, unknown>): Promise<string> {
    const run = this.busy.catch(() => {}).then(async () => { await this.catchUp(); return this.change(who, b) })
    this.busy = run
    return run
  }
  private async change(who: string, b: Record<string, unknown>): Promise<string> {
    const g = this.all.get(this.of.get(who) ?? '')
    if (b.do === 'make') {
      const name = clean(b.name), color = Number(b.color)
      if (!name || !GROUP_COLORS.includes(color)) return 'Give the group a name and a color.'
      if (g) return 'You’re already in a group. Leave that one first.'
      if (this.all.size >= MOST) return 'There’s no room for more groups.'
      if ([...this.all.values()].some(v => v.name.toLowerCase() === name.toLowerCase())) return 'There’s already a group with that name.'
      await this.note({ do: 'make', id: id(), name, color, by: who, code: Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('') })
      return ''
    }
    if (b.do === 'join') {
      const code = normaliseCode(String(b.code)), to = code && [...this.all.values()].find(v => v.code === code)
      if (!to) return 'No group has that code.'
      if (g) return g === to ? '' : 'You’re already in a group. Leave that one first.'
      if (to.members.length >= 200) return 'That group is full.'
      await this.note({ do: 'join', id: to.id, by: who })
      return ''
    }
    if (!g) return 'You’re not in a group.'
    if (b.do === 'leave') { await this.note({ do: 'leave', id: g.id, by: who }); return '' }
    if (b.do === 'drop') { await this.note({ do: 'drop', id: g.id, claim: String(b.claim) }); return '' }
    if (b.do === 'claim') {
      const a = { x0: Number(b.x0), y0: Number(b.y0), x1: Number(b.x1), y1: Number(b.y1) }
      if (Object.values(a).some(v => !Number.isInteger(v) || v < 0 || v >= PLAZA_SIZE) || a.x0 > a.x1 || a.y0 > a.y1) return 'That isn’t a place on the Plaza.'
      if (a.x1 - a.x0 >= MAX_CLAIM_SIDE || a.y1 - a.y0 >= MAX_CLAIM_SIDE) return `An area can be at most ${MAX_CLAIM_SIDE} pixels each way.`
      if (g.claims.length >= MAX_CLAIMS) return `A group can look after ${MAX_CLAIMS} areas. Give one up first.`
      if (this.taken(a)) return 'That overlaps an area someone already looks after.'
      await this.note({ do: 'claim', id: g.id, claim: { id: id(), ...a } })
      return ''
    }
    return 'That didn’t make sense.'
  }
  /** For moderators. */
  async disband(which: string) { await this.catchUp(); if (!this.all.has(which)) return false; await this.note({ do: 'end', id: which }); return true }

  /** Called for every accepted pixel. */
  painted(who: string, x: number, y: number, was: number, now: number) {
    if (was === now) return
    for (const g of this.all.values()) for (const c of g.claims) if (x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1) {
      if (g.members.includes(who)) return
      const d = this.due.get(c.id)
      if (d) { d.n++; if (was) { d.over++; d.x = x; d.y = y } }
      else this.due.set(c.id, { group: g.id, n: 1, over: was ? 1 : 0, x, y })
      return
    }
  }
  private async flush() {
    const l = [...this.due.values()]
    this.due.clear()
    for (const { group, ...a } of l) await this.append(`alerts:${group}`, a)
  }
  /** What happened in this person's group's areas after `after`. Null if they aren't in one. */
  async alerts(who: string, after: number): Promise<{ seq: number; alerts: Alert[] } | null> {
    const g = this.of.get(who)
    if (!g) return null
    const stream = `alerts:${g}`, { last } = await this.log.store.range(stream), l: LogEvent[] = after < last ? await this.log.store.read(stream, Math.max(after, last - 50), last) : []
    return { seq: last, alerts: l.map(e => JSON.parse(Buffer.from(e.data).toString()) as Alert) }
  }
}
