import { type ChatInfo, type Mode, type Phase, type RoomInfo, MODES, type Secret, type Settings, PACKS, ROUND_CHOICES, SECOND_CHOICES } from '../shared/protocol.ts'
import { Party } from './party.ts'
import { WORDS, isClose, isCorrect } from './words.ts'

export interface GamePlayer { id: number; name: string; score: number; online: boolean; guessed: boolean; gain: number }

/** What the game needs from its room. Tests supply a fake with a manual clock. */
export interface GameHost {
  players(): GamePlayer[]
  now(): number
  after(ms: number, fn: () => void): () => void
  random(): number
  changed(): void
  secret(player: number, s: Secret): void
  say(text: string, kind: ChatInfo['kind'], to?: number): void
  /** A blank sheet for the next artist. */
  newDrawing(): void
  finishDrawing(word: string, artist: string): void
  backToRoom(): void
  /** A blank sheet each, for the games where everyone draws at once. */
  deal(players: number[]): void
  /** Takes those sheets back, and says where each drawing was kept. Blank ones are left out. */
  collect(): Map<number, string>
  /** Puts a drawing in the gallery. */
  keep(d: RoomInfo['gallery'][number]): void
}

export const CHOOSE_MS = 15000
export const SCORE_MS = 7000
export const AWAY_MS = 8000

/** Lobby -> Choosing -> Drawing -> Scoring -> (next artist, or Final) -> Lobby */
export class Game {
  phase: Phase = 'lobby'
  settings: Settings = { mode: 'guess', rounds: 2, seconds: 80, pack: 'everyone' }
  round = 0
  drawer = 0
  word = ''
  endsAt = 0
  total = 0
  private choices: string[] = []
  private shown = new Set<number>()
  private drawn = new Set<number>()
  private used = new Set<string>()
  private timers: (() => void)[] = []
  readonly host: GameHost
  readonly party: Party
  constructor(host: GameHost) { this.host = host; this.party = new Party(this) }

  online() { return this.host.players().filter(p => p.online) }
  player(id: number) { return this.host.players().find(p => p.id === id) }
  enter(phase: Phase, ms: number, then?: () => void) {
    this.stopTimers()
    this.phase = phase
    this.total = ms
    this.endsAt = ms ? this.host.now() + ms : 0
    if (then) this.timers.push(this.host.after(ms, then))
  }
  stopTimers() { this.timers.forEach(t => t()); this.timers = [] }
  get left() { return this.endsAt ? Math.max(0, this.endsAt - this.host.now()) : 0 }

  configure(s: Omit<Settings, 'mode'> & { mode?: Mode }) {
    if (this.phase !== 'lobby') return
    if (!ROUND_CHOICES.includes(s?.rounds) || !SECOND_CHOICES.includes(s?.seconds) || !Object.hasOwn(PACKS, s?.pack)) return
    const mode = s.mode ?? 'guess'
    if (!Object.hasOwn(MODES, mode)) return
    this.settings = { mode, rounds: s.rounds, seconds: s.seconds, pack: s.pack }
    this.host.changed()
  }

  start() {
    if ((this.phase !== 'lobby' && this.phase !== 'final') || this.online().length < MODES[this.settings.mode].needs) return
    for (const p of this.host.players()) { p.score = 0; p.gain = 0; p.guessed = false }
    this.round = 1
    this.drawn.clear()
    this.drawer = 0
    this.party.books = []
    this.party.entries = []
    if (this.settings.mode === 'guess') return this.next()
    // A blank sheet for whoever is only watching.
    this.host.newDrawing()
    this.party.start()
  }

  private next() {
    if (this.online().length < 2) return this.finish()
    let artist = this.online().find(p => !this.drawn.has(p.id))
    if (!artist) {
      if (this.round >= this.settings.rounds) return this.finish()
      this.round++
      this.drawn.clear()
      artist = this.online()[0]
    }
    this.drawn.add(artist.id)
    this.drawer = artist.id
    this.word = ''
    this.shown.clear()
    for (const p of this.host.players()) { p.guessed = false; p.gain = 0 }
    this.choices = this.pick()
    this.enter('choosing', CHOOSE_MS, () => this.choose(this.drawer, 0))
    this.host.newDrawing()
    this.host.changed()
    this.host.secret(this.drawer, { choices: this.choices })
  }

  private pick() {
    const all = WORDS[this.settings.pack]
    let pool = all.filter(w => !this.used.has(w))
    if (pool.length < 3) { this.used.clear(); pool = [...all] }
    const out: string[] = []
    while (out.length < 3) out.push(pool.splice(Math.floor(this.host.random() * pool.length), 1)[0])
    return out
  }

  choose(by: number, index: number) {
    if (this.phase !== 'choosing' || by !== this.drawer || !this.choices[index]) return
    this.word = this.choices[index]
    this.used.add(this.word)
    const ms = this.settings.seconds * 1000
    this.enter('drawing', ms, () => this.endRound('time'))
    const letters = [...this.word].filter(c => c !== ' ').length
    for (const at of letters > 4 ? [0.5, 0.75] : letters > 2 ? [0.6] : []) this.timers.push(this.host.after(ms * at, () => this.hint()))
    this.host.changed()
    this.host.secret(this.drawer, { word: this.word })
  }

  private hint() {
    const hidden = [...this.word].map((_, i) => i).filter(i => this.word[i] !== ' ' && !this.shown.has(i))
    this.shown.add(hidden[Math.floor(this.host.random() * hidden.length)])
    this.host.changed()
  }

  get mask() {
    if (this.settings.mode === 'battle') return this.phase === 'lobby' || this.phase === 'final' ? '' : this.word
    if (this.phase === 'scoring') return this.word
    if (this.phase !== 'drawing') return ''
    return [...this.word].map((c, i) => (c === ' ' || this.shown.has(i) ? c : '_')).join('')
  }

  /** Who may see the word right now, and so may not talk to those who can't. */
  knows(id: number) { return this.phase === 'drawing' && (id === this.drawer || !!this.player(id)?.guessed) }

  /** Returns true when the message was a guess the room must not repeat. */
  guess(id: number, text: string): boolean {
    const p = this.player(id)
    if (this.phase !== 'drawing' || !p || this.knows(id)) return false
    if (isCorrect(text, this.word)) {
      p.guessed = true
      p.gain = 100 + Math.round((400 * this.left) / this.total)
      p.score += p.gain
      this.host.secret(id, { word: this.word })
      this.host.say(`${p.name} got it!`, 'correct')
      if (this.online().every(q => q.guessed || q.id === this.drawer)) this.endRound('all')
      else this.host.changed()
      return true
    }
    if (isClose(text, this.word)) this.host.say(`“${text}” is very close!`, 'close', id)
    return false
  }

  private endRound(why: 'time' | 'all' | 'left') {
    const artist = this.player(this.drawer)
    const guessers = this.host.players().filter(p => p.id !== this.drawer && (p.online || p.guessed))
    if (artist && guessers.length) {
      artist.gain = Math.round(guessers.reduce((n, p) => n + p.gain, 0) / guessers.length)
      artist.score += artist.gain
    }
    this.host.finishDrawing(this.word, artist?.name ?? 'Someone')
    this.enter('scoring', SCORE_MS, () => this.next())
    this.host.say(why === 'left' ? `The artist left. The word was “${this.word}”.` : `The word was “${this.word}”.`, 'system')
    this.host.changed()
  }

  private finish() {
    this.drawer = 0
    this.enter('final', 0)
    this.host.changed()
  }

  lobby() {
    if (this.phase !== 'final') return
    this.enter('lobby', 0)
    this.round = 0
    this.party.books = []
    this.party.entries = []
    this.host.backToRoom()
    this.host.changed()
  }

  /** A dropped connection often comes straight back, so the round waits a few seconds before moving on. */
  playerLeft(id: number, wait = AWAY_MS) {
    if (this.phase === 'sketch' || this.phase === 'writing' || this.phase === 'vote') { const { phase } = this; this.timers.push(this.host.after(wait, () => { if (this.phase === phase && !this.player(id)?.online) this.party.left() })); return }
    if (this.phase !== 'choosing' && this.phase !== 'drawing') return
    this.timers.push(this.host.after(wait, () => {
      if (this.player(id)?.online) return
      if (this.online().length < 2) return this.phase === 'drawing' ? this.endRound('left') : this.finish()
      if (id === this.drawer) return this.phase === 'drawing' ? this.endRound('left') : this.next()
      if (this.phase === 'drawing' && this.online().every(q => q.guessed || q.id === this.drawer)) this.endRound('all')
    }))
  }
  /** Sends a returning player whatever only they should know. */
  resend(id: number) {
    if (this.settings.mode !== 'guess') this.party.resend(id)
    else if (this.phase === 'choosing' && id === this.drawer) this.host.secret(id, { choices: this.choices })
    else if (this.knows(id)) this.host.secret(id, { word: this.word })
  }
}
