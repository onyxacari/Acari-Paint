import type { Book, Entry, Task } from '../shared/protocol.ts'
import { type Game, SCORE_MS } from './game.ts'
import { WORDS } from './words.ts'

export const WRITE_MS = 45000, PASS_MS = 2500, VOTE_MS = 30000, MOST_PAGES = 8
/** How many people each game needs. */
export const NEEDS = { guess: 2, phone: 3, corpse: 2, battle: 2 } as const

/**
 * The games where everyone draws at once, each on their own sheet.
 * Phone and corpse pass books round the table: writing/sketch -> pass -> ... -> final.
 * A battle gives everyone the same thing to draw: sketch -> vote -> scoring -> ... -> final.
 */
export class Party {
  books: Book[] = []
  entries: (Entry & { by: number; votes: number })[] = []
  /** Who is playing, in the order books are passed. Fixed when the game starts. */
  private table: number[] = []
  private step = 0
  private texts = new Map<number, string>()
  private votes = new Map<number, string>()
  private seen = new Set<string>()
  private g: Game
  constructor(g: Game) { this.g = g }

  private get mode() { return this.g.settings.mode }
  private get steps() { return this.mode === 'corpse' ? 3 : Math.min(MOST_PAGES, this.table.length) }
  /** The book this player is holding. */
  private book(id: number) { const n = this.table.length; return this.books[((this.table.indexOf(id) - this.step) % n + n) % n] }
  private playing() { return this.g.online().filter(p => this.table.includes(p.id)) }

  start() {
    this.table = this.g.online().map(p => p.id)
    this.step = 0
    this.entries = []
    this.books = this.mode === 'battle' ? [] : this.table.map(() => ({ pages: [] }))
    this.begin()
  }

  private begin() {
    const { g } = this
    this.texts.clear()
    for (const p of g.host.players()) { p.guessed = false; p.gain = 0 }
    if (this.playing().length < 2) return this.finish()
    if (this.mode === 'phone' && this.step % 2 === 0) {
      g.enter('writing', WRITE_MS, () => this.end())
    } else {
      if (this.mode === 'battle') g.word = this.prompt()
      g.enter('sketch', g.settings.seconds * 1000, () => this.end())
      g.host.deal(this.table)
    }
    g.host.changed()
    for (const p of this.playing()) this.resend(p.id)
  }
  private prompt() {
    const all = WORDS[this.g.settings.pack]
    let pool = all.filter(w => !this.seen.has(w))
    if (!pool.length) { this.seen.clear(); pool = all }
    const w = pool[Math.floor(this.g.host.random() * pool.length)]
    this.seen.add(w)
    return w
  }

  task(id: number): Task | null {
    const { phase } = this.g
    if (!this.table.includes(id)) return null
    if (phase === 'vote') return { kind: 'vote', mine: this.entries.find(e => e.by === id)?.id ?? '' }
    if (phase !== 'sketch' && phase !== 'writing') return null
    if (this.mode === 'battle') return { kind: 'draw', text: this.g.word }
    const last = this.book(id).pages.at(-1)
    if (phase === 'writing') return last ? { kind: 'write', prev: last.id! } : { kind: 'write' }
    return this.mode === 'corpse' ? last ? { kind: 'draw', part: this.step, prev: last.id! } : { kind: 'draw', part: this.step } : { kind: 'draw', text: last?.text }
  }
  resend(id: number) { const task = this.task(id); if (task) this.g.host.secret(id, { task }) }
  mayDraw(id: number) { return this.g.phase === 'sketch' && this.table.includes(id) && !this.g.player(id)?.guessed }

  /** Someone says they're finished, or that they aren't after all. */
  done(id: number, on: boolean, text: string) {
    const { g } = this, p = g.player(id)
    if (!p || !this.table.includes(id) || (g.phase !== 'sketch' && g.phase !== 'writing')) return
    if (g.phase === 'writing' && on) { if (!text) return; this.texts.set(id, text) }
    p.guessed = on
    if (this.playing().every(q => q.guessed)) this.end()
    else g.host.changed()
  }

  private end() {
    const { g } = this
    if (this.mode === 'battle') return this.judge()
    const drawn = g.phase === 'sketch' ? g.host.collect() : null
    for (const id of this.table) {
      const by = g.player(id)?.name ?? 'Someone'
      this.book(id).pages.push(drawn ? { by, id: drawn.get(id) ?? '' } : { by, text: this.texts.get(id) ?? this.prompt() })
    }
    this.step++
    if (this.step >= this.steps) return this.finish()
    // A moment with nothing to draw on, so a last stroke in flight can't land on somebody else's sheet.
    g.enter('pass', PASS_MS, () => this.begin())
    for (const p of g.host.players()) p.guessed = false
    g.host.changed()
  }

  private judge() {
    const { g } = this, drawn = g.host.collect()
    this.votes.clear()
    this.entries = this.table.flatMap(by => { const id = drawn.get(by); return id ? [{ id, by, votes: 0 }] : [] })
    for (let i = this.entries.length - 1; i > 0; i--) { const j = Math.floor(g.host.random() * (i + 1)); [this.entries[i], this.entries[j]] = [this.entries[j], this.entries[i]] }
    for (const e of this.entries) g.host.keep({ id: e.id, word: g.word, artist: g.player(e.by)?.name ?? 'Someone' })
    for (const p of g.host.players()) p.guessed = false
    // With two people there is nothing to choose between: nobody may vote for themselves.
    if (this.entries.length < 2 || g.online().length < 3) return this.score()
    g.enter('vote', VOTE_MS, () => this.score())
    g.host.changed()
    for (const p of g.online()) this.resend(p.id)
  }
  vote(id: number, entry: string) {
    const { g } = this, p = g.player(id), e = this.entries.find(v => v.id === entry)
    if (g.phase !== 'vote' || !p || !e || e.by === id) return
    this.votes.set(id, entry)
    p.guessed = true
    if (g.online().every(q => q.guessed)) this.score()
    else g.host.changed()
  }
  private score() {
    const { g } = this
    for (const v of this.votes.values()) this.entries.find(e => e.id === v)!.votes++
    for (const e of this.entries) { const p = g.player(e.by); if (p) { p.gain = e.votes * 100; p.score += p.gain } }
    for (const p of g.host.players()) p.guessed = false
    this.entries.sort((a, b) => b.votes - a.votes)
    g.enter('scoring', SCORE_MS, () => {
      if (g.round >= g.settings.rounds) return this.finish()
      g.round++
      this.entries = []
      this.begin()
    })
    g.host.changed()
  }
  private finish() {
    this.g.word = ''
    this.g.enter('final', 0)
    for (const p of this.g.host.players()) p.guessed = false
    this.g.host.changed()
  }

  /** What everyone may see of the pictures being judged. Who drew them comes out with the result. */
  get shown(): Entry[] {
    const { phase } = this.g
    return phase === 'vote' ? this.entries.map(e => ({ id: e.id })) : phase === 'scoring' ? this.entries.map(e => ({ id: e.id, artist: this.g.player(e.by)?.name ?? 'Someone', votes: e.votes })) : []
  }
  /** After someone has been gone a while: don't wait for them. */
  left() {
    const { phase } = this.g
    if (phase !== 'sketch' && phase !== 'writing' && phase !== 'vote') return
    if (phase === 'vote') { if (this.g.online().every(q => q.guessed)) this.score(); return }
    if (this.playing().every(q => q.guessed)) this.end()
  }
}
