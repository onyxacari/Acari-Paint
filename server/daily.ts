import { randomBytes } from 'node:crypto'
import { MAX_NAME } from '../shared/constants.ts'
import { type Checked, DAILY_BYTES, DAILY_SIDE, DAY, type Entry, GRACE, type Wall } from '../shared/daily.ts'
import type { LogWriter } from './log.ts'
import { promptFor } from './prompts.ts'

/** Pictures on one wall, reports it takes to hide one, and how many can come from one address in a day. */
const MOST = 500, ENOUGH = 3, PER_IP = 12
type Note = { do: 'add'; id: string; by: string } | { do: 'gone'; id: string; barred?: true } | { do: 'report'; id: string; by: string } | { do: 'keep'; id: string }
interface Kept { id: string; by: string; ts: number; name: string | null; reports: Set<string>; fine: boolean }
interface Day { at: number; list: Map<string, Kept>; barred: Set<string> }

const clean = (s: unknown) => (typeof s === 'string' ? s : '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME)
const id = () => randomBytes(9).toString('base64url')
const hidden = (e: Kept) => !e.fine && e.reports.size >= ENOUGH

/** A JPEG's width and height, or null if it isn't one. A tiny file can claim to be enormous, so this is checked before anybody opens it. */
export function jpegSize(b: Uint8Array): [number, number] | null {
  if (b.length < 20 || b[0] !== 0xff || b[1] !== 0xd8 || b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) return null
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null
    const mark = b[i + 1]
    if (mark >= 0xc0 && mark <= 0xcf && mark !== 0xc4 && mark !== 0xc8 && mark !== 0xcc) return [b[i + 7] << 8 | b[i + 8], b[i + 5] << 8 | b[i + 6]]
    if (mark === 0xda) return null
    i += 2 + (b[i + 2] << 8 | b[i + 3])
  }
  return null
}

/**
 * One prompt a day and a wall for what people made of it. Who did what is in the log, one stream a day, so any number of
 * servers agree. The log can't forget, so names and pictures are kept beside it, where taking one down really erases it.
 */
export class Daily {
  private log: LogWriter
  private now: () => number
  private walls = new Map<number, Day>()
  private days: number[] = []
  private daysAt = 0
  private busy: Promise<unknown> = Promise.resolve()
  /** Hand-ins and reports by address, for today only and only in memory. */
  private seen = { day: 0, adds: new Map<string, number>(), told: new Set<string>() }
  constructor(log: LogWriter, now: () => number = Date.now) { this.log = log; this.now = now }
  private today() { return Math.floor(this.now() / DAY) }
  private open(day: number) { const t = this.now(); return day === this.today() || (day === this.today() - 1 && t % DAY < GRACE) }

  // ---- Reading
  private async read(day: number): Promise<Day> {
    const stream = `daily:${day}`, d = this.walls.get(day) ?? { at: 0, list: new Map(), barred: new Set() }
    // Only the last few walls anyone looked at stay in memory.
    this.walls.delete(day); this.walls.set(day, d)
    for (const old of this.walls.keys()) { if (this.walls.size <= 12) break; this.walls.delete(old) }
    const { last } = await this.log.store.range(stream)
    if (last > d.at) for (const e of await this.log.store.read(stream, d.at, last)) if (e.seq > d.at) { d.at = e.seq; this.apply(d, JSON.parse(Buffer.from(e.data).toString()) as Note, Number(e.ts)) }
    for (const e of d.list.values()) if (e.name === null) e.name = Buffer.from((await this.log.store.checkpointBefore(`daily-name:${e.id}`, 1))?.data ?? []).toString()
    return d
  }
  private apply(d: Day, n: Note, ts: number) {
    if (n.do === 'add') {
      if (d.barred.has(n.by)) return
      for (const [k, e] of d.list) if (e.by === n.by) d.list.delete(k)
      d.list.set(n.id, { id: n.id, by: n.by, ts, name: null, reports: new Set(), fine: false })
      return
    }
    const e = d.list.get(n.id)
    if (!e) return
    if (n.do === 'gone') { d.list.delete(n.id); if (n.barred) d.barred.add(e.by) }
    else if (n.do === 'report') e.reports.add(n.by)
    else e.fine = true
  }
  private async walled() {
    const { last } = await this.log.store.range('daily-days')
    if (last > this.daysAt) {
      for (const e of await this.log.store.read('daily-days', this.daysAt, last)) this.days.push(Number(Buffer.from(e.data).toString()))
      this.daysAt = last
      this.days = [...new Set(this.days)].sort((a, b) => b - a)
    }
    return this.days
  }
  /** A day's wall as one person sees it. Null for days that haven't come yet. */
  async wall(who: string, day = this.today()): Promise<Wall | null> {
    const today = this.today()
    if (day > today || day < 0) return null
    const d = await this.read(day), entries: Entry[] = []
    for (const e of d.list.values()) {
      const mine = !!who && e.by === who
      if (hidden(e) && !mine) continue
      entries.push({ id: e.id, name: e.name ?? '', ts: e.ts, ...(mine && { mine }), ...(hidden(e) && { held: true as const }) })
    }
    return { day, today, ...promptFor(day), left: (today + 1) * DAY - this.now(), open: this.open(day), entries: entries.reverse(), days: (await this.walled()).slice(0, 60) }
  }
  /** The picture itself. Hidden ones are only for whoever made them, and moderators. */
  async picture(who: string | null, day: number, which: string): Promise<Uint8Array | null> {
    const e = day <= this.today() && (await this.read(day)).list.get(which)
    if (!e || (who !== null && hidden(e) && e.by !== who)) return null
    const got = await this.log.store.checkpointBefore(`daily-pic:${which}`, 1)
    return got?.data.length ? got.data : null
  }

  // ---- Changing. One thing at a time.
  private one<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.busy.catch(() => {}).then(fn)
    this.busy = run
    return run
  }
  /** The store ignores a sequence number that is taken, so check ours went in. */
  private async append(stream: string, text: string) {
    const data = new Uint8Array(Buffer.from(text)), mark = id()
    for (;;) {
      const seq = (await this.log.store.range(stream)).last + 1
      await this.log.store.append([{ stream, seq, ts: this.now(), actor: mark, data }])
      if ((await this.log.store.read(stream, seq - 1, seq))[0]?.actor === mark) return
    }
  }
  private note(day: number, n: Note) { return this.append(`daily:${day}`, JSON.stringify(n)) }
  private async keep(which: string, pic: Uint8Array, name: string) {
    await this.log.store.saveCheckpoint(`daily-pic:${which}`, { seq: 1, data: pic })
    await this.log.store.saveCheckpoint(`daily-name:${which}`, { seq: 1, data: new Uint8Array(Buffer.from(name)) })
  }
  private erase(which: string) { return this.keep(which, new Uint8Array(), '') }

  /** Does what a visitor asked. Returns why not, or '' when it's done. */
  act(who: string, ip: string, b: Record<string, unknown>): Promise<string> { return this.one(() => this.change(who, ip, b)) }
  private async change(who: string, ip: string, b: Record<string, unknown>): Promise<string> {
    const day = Number(b.day), today = this.today()
    if (!Number.isInteger(day) || day < 0 || day > today) return 'That day isn’t on the calendar.'
    if (this.seen.day !== today) this.seen = { day: today, adds: new Map(), told: new Set() }
    const d = await this.read(day)
    if (b.do === 'add') {
      if (!this.open(day)) return 'That prompt has closed. Your picture is still in your gallery, and there’s a new prompt today.'
      const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+=*)$/.exec(typeof b.pic === 'string' ? b.pic : ''), pic = m ? new Uint8Array(Buffer.from(m[1], 'base64')) : null, size = pic && jpegSize(pic)
      if (!pic || !size) return 'That isn’t a picture.'
      if (pic.length > DAILY_BYTES || size.some(v => v < 1 || v > DAILY_SIDE)) return 'That picture is too big for the wall.'
      if (d.barred.has(who)) return 'A moderator took your picture down, so you can’t hand in another for this prompt.'
      const old = [...d.list.values()].find(e => e.by === who), n = this.seen.adds.get(ip) ?? 0
      if (n >= PER_IP) return 'That’s a lot of pictures from one place today. Try again tomorrow.'
      if (!old && d.list.size >= MOST) return 'Today’s wall is full.'
      const mine = id()
      await this.keep(mine, pic, clean(b.name) || 'Someone')
      await this.note(day, { do: 'add', id: mine, by: who })
      if (old) await this.erase(old.id)
      if (!(await this.walled()).includes(day)) await this.append('daily-days', String(day))
      this.seen.adds.set(ip, n + 1)
      return ''
    }
    const e = d.list.get(String(b.id))
    if (!e) return 'That picture isn’t on the wall any more.'
    if (b.do === 'remove') {
      if (e.by !== who) return 'That one isn’t yours.'
      await this.note(day, { do: 'gone', id: e.id })
      await this.erase(e.id)
      return ''
    }
    if (b.do === 'report') {
      if (e.by === who) return 'That one’s yours. You can take it down yourself.'
      // Clearing cookies makes a new person, so one address counts once for each picture.
      if (e.reports.has(who) || this.seen.told.has(`${ip}/${e.id}`)) return ''
      this.seen.told.add(`${ip}/${e.id}`)
      await this.note(day, { do: 'report', id: e.id, by: who })
      return ''
    }
    return 'That didn’t make sense.'
  }

  // ---- Moderators
  /** Reported pictures from the last two weeks, then the newest from today and yesterday. */
  async check(): Promise<Checked[]> {
    const today = this.today(), told: Checked[] = [], rest: Checked[] = []
    for (const day of (await this.walled()).filter(v => v > today - 14)) for (const e of (await this.read(day)).list.values()) {
      const c = { id: e.id, day, name: e.name ?? '', ts: e.ts, reports: e.fine ? 0 : e.reports.size, hidden: hidden(e), prompt: promptFor(day).prompt }
      if (c.reports) told.push(c); else if (day >= today - 1) rest.push(c)
    }
    return [...told.sort((a, b) => b.reports - a.reports || b.ts - a.ts).slice(0, 100), ...rest.sort((a, b) => b.ts - a.ts).slice(0, 60)]
  }
  /** Takes a picture down for good, or says it's fine and stops counting reports. */
  decide(day: number, which: string, fine: boolean): Promise<boolean> {
    return this.one(async () => {
      if (!Number.isInteger(day) || !(await this.read(day)).list.has(which)) return false
      await this.note(day, fine ? { do: 'keep', id: which } : { do: 'gone', id: which, barred: true })
      if (!fine) await this.erase(which)
      return true
    })
  }
}
