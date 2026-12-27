/** The rules of the desktop games, with nothing about how they look. */
type Dice = () => number
const shuffled = <V>(l: V[], random: Dice) => { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]] } return l }

// ---- Solitaire
/** 0 to 51: thirteen each of spades, hearts, clubs, diamonds, ace first. */
export type Card = number
export const rank = (c: Card) => c % 13, suit = (c: Card) => Math.floor(c / 13), red = (c: Card) => suit(c) % 2 === 1
export type Pile = 'waste' | `home${number}` | `row${number}`
interface Table { stock: Card[]; waste: Card[]; homes: Card[][]; rows: { down: Card[]; up: Card[] }[] }
export class Solitaire {
  t: Table
  moves = 0
  readonly draw: 1 | 3
  private past: string[] = []
  constructor(draw: 1 | 3 = 1, random: Dice = Math.random) {
    this.draw = draw
    const deck = shuffled(Array.from({ length: 52 }, (_, i) => i), random)
    const rows = Array.from({ length: 7 }, (_, i) => ({ down: deck.splice(0, i), up: deck.splice(0, 1) }))
    this.t = { stock: deck, waste: [], homes: [[], [], [], []], rows }
  }
  get won() { return this.t.homes.every(h => h.length === 13) }
  private keep() { this.past.push(JSON.stringify(this.t)); if (this.past.length > 300) this.past.shift(); this.moves++ }
  get canUndo() { return this.past.length > 0 && !this.won }
  undo() { const p = this.canUndo && this.past.pop(); if (p) { this.t = JSON.parse(p) as Table; this.moves++ } return !!p }
  /** Turns over the next cards, or the whole pile once it has run out. */
  deal() {
    const { stock, waste } = this.t
    if (!stock.length && !waste.length) return false
    this.keep()
    if (stock.length) for (let i = 0; i < this.draw && stock.length; i++) waste.push(stock.pop()!)
    else this.t.stock = waste.splice(0).reverse()
    return true
  }
  private pile(p: Pile) { return p === 'waste' ? this.t.waste : p.startsWith('home') ? this.t.homes[+p.slice(4)] : this.t.rows[+p.slice(3)].up }
  /** The cards that would come along, taking `n` from the top. */
  lift(from: Pile, n = 1): Card[] { const l = this.pile(from); return n < 1 || n > l.length || (n > 1 && !from.startsWith('row')) ? [] : l.slice(-n) }
  fits(cards: Card[], to: Pile) {
    if (!cards.length || to === 'waste') return false
    const c = cards[0], l = this.pile(to), top = l.at(-1)
    if (to.startsWith('home')) return cards.length === 1 && (top === undefined ? rank(c) === 0 : suit(top) === suit(c) && rank(c) === rank(top) + 1)
    return top === undefined ? rank(c) === 12 && !this.t.rows[+to.slice(3)].down.length : red(top) !== red(c) && rank(c) === rank(top) - 1
  }
  move(from: Pile, n: number, to: Pile) {
    if (from === to || !this.fits(this.lift(from, n), to)) return false
    this.keep()
    this.pile(to).push(...this.pile(from).splice(-n))
    if (from.startsWith('row')) { const r = this.t.rows[+from.slice(3)]; if (!r.up.length && r.down.length) r.up.push(r.down.pop()!) }
    return true
  }
  /** Where a tapped card would like to go: home if it can, then a row with cards, then an empty one. */
  best(from: Pile, n: number): Pile | null {
    const cards = this.lift(from, n), homes = [0, 1, 2, 3].map(i => `home${i}` as Pile), rows = [0, 1, 2, 3, 4, 5, 6].map(i => `row${i}` as Pile)
    if (!from.startsWith('home')) { const h = homes.find(p => this.fits(cards, p)); if (h) return h }
    const full = rows.filter(p => p !== from && this.pile(p).length)
    // Sliding a king from one empty column to another gets nobody anywhere.
    const idle = from.startsWith('row') && !this.t.rows[+from.slice(3)].down.length && n === this.pile(from).length
    return full.find(p => this.fits(cards, p)) ?? (idle ? null : rows.find(p => p !== from && !this.pile(p).length && this.fits(cards, p)) ?? null)
  }
  /** Nothing is face down any more, so the rest is only busywork. */
  get easy() { return !this.won && !this.t.stock.length && this.t.waste.length < 2 && this.t.rows.every(r => !r.down.length) }
  /** Sends one card home. False when none can go. */
  finish() {
    for (const from of ['waste', ...this.t.rows.map((_, i) => `row${i}`)] as Pile[]) for (let i = 0; i < 4; i++) if (this.move(from, 1, `home${i}`)) return true
    return false
  }
}

// ---- Snake
export type Turn = 'up' | 'down' | 'left' | 'right'
const STEP: Record<Turn, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }
export class Snake {
  readonly w: number
  readonly h: number
  /** Head first. */
  body: [number, number][]
  /** The paint on each piece after the head, in the order it was eaten. */
  paint: number[] = []
  blob: [number, number, number] = [0, 0, 0]
  state: 'ready' | 'play' | 'lost' | 'won' = 'ready'
  private facing: Turn = 'right'
  private next: Turn[] = []
  private random: Dice
  constructor(w: number, h: number, random: Dice = Math.random) {
    this.w = w; this.h = h; this.random = random
    const x = Math.floor(w / 3), y = Math.floor(h / 2)
    this.body = [[x, y], [x - 1, y], [x - 2, y]]
    this.paint = [0, 0]
    this.drop()
  }
  get score() { return this.body.length - 3 }
  private drop() {
    const taken = new Set(this.body.map(b => b.join())), free: [number, number][] = []
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (!taken.has(`${x},${y}`)) free.push([x, y])
    if (!free.length) { this.state = 'won'; return }
    const [x, y] = free[Math.floor(this.random() * free.length)]
    this.blob = [x, y, 1 + Math.floor(this.random() * 6)]
  }
  /** Two quick turns both count, one after the other. Turning straight back doesn't. */
  turn(t: Turn) {
    if (this.state === 'lost' || this.state === 'won') return
    const last = this.next.at(-1) ?? this.facing, [a, b] = STEP[last], [c, d] = STEP[t]
    if (a + c === 0 && b + d === 0) return
    if (t !== last && this.next.length < 3) this.next.push(t)
    this.state = 'play'
  }
  /** One step. True if something was eaten. */
  step() {
    if (this.state !== 'play') return false
    this.facing = this.next.shift() ?? this.facing
    const [dx, dy] = STEP[this.facing], [x, y] = [this.body[0][0] + dx, this.body[0][1] + dy], eats = x === this.blob[0] && y === this.blob[1]
    // The tip of the tail moves out of the way in time, unless it's growing.
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || this.body.slice(0, eats ? undefined : -1).some(b => b[0] === x && b[1] === y)) { this.state = 'lost'; return false }
    this.body.unshift([x, y])
    if (!eats) { this.body.pop(); return false }
    this.paint.push(this.blob[2])
    this.drop()
    return true
  }
}

// ---- The sliding puzzle
export class Slide {
  readonly n: number
  /** Which piece is in each place. The last piece is the gap. */
  at: number[]
  moves = 0
  constructor(n: number, random: Dice = Math.random) {
    this.n = n
    this.at = Array.from({ length: n * n }, (_, i) => i)
    // Mixed by sliding, so it can always be put back.
    for (let k = 0, last = -1; k < n * n * 30 || this.done; k++) { const g = this.gap, l = this.near(g).filter(i => i !== last), i = l[Math.floor(random() * l.length)]; this.swap(i, g); last = g }
  }
  get gap() { return this.at.indexOf(this.n * this.n - 1) }
  get done() { return this.at.every((v, i) => v === i) }
  private near(i: number) { const n = this.n, x = i % n; return [x > 0 && i - 1, x < n - 1 && i + 1, i >= n && i - n, i < n * (n - 1) && i + n].filter((v): v is number => v !== false) }
  private swap(a: number, b: number) { [this.at[a], this.at[b]] = [this.at[b], this.at[a]] }
  /** Slides a piece, and any between it and the gap. */
  push(i: number) {
    const n = this.n, g = this.gap
    if (this.done || i === g || (i % n !== g % n && Math.floor(i / n) !== Math.floor(g / n))) return false
    const step = i % n === g % n ? (i > g ? n : -n) : i > g ? 1 : -1
    for (let k = g; k !== i; k += step) this.swap(k, k + step)
    this.moves++
    return true
  }
}

// ---- Mixing a colour by eye
export type RGB = [number, number, number]
export function fromHsv(h: number, s: number, v: number): RGB {
  const f = (n: number) => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))) }
  return [f(5), f(3), f(1)]
}
/** Lightness, colorfulness and hue the way eyes judge them (OKLCH). */
export function seenAs([r, g, b]: RGB): { l: number; c: number; h: number; a: number; b: number } {
  const f = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }, [R, G, B] = [f(r), f(g), f(b)]
  const L = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B), M = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B), S = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)
  const l = 0.2104542553 * L + 0.793617785 * M - 0.0040720468 * S, a = 1.9779984951 * L - 2.428592205 * M + 0.4505937099 * S, bb = 0.0259040371 * L + 0.7827717662 * M - 0.808675766 * S
  return { l, c: Math.hypot(a, bb), h: (Math.atan2(bb, a) * 180 / Math.PI + 360) % 360, a, b: bb }
}
/** 100 for a match nobody could tell apart, down to 0 for nowhere near. */
export function closeness(x: RGB, y: RGB) { const p = seenAs(x), q = seenAs(y), d = Math.hypot(p.l - q.l, p.a - q.a, p.b - q.b); return Math.round(100 * Math.max(0, 1 - Math.max(0, d - 0.01) / 0.3)) }
/** What was off about a guess, the way a teacher would say it. */
export function critique(goal: RGB, guess: RGB) {
  const g = seenAs(goal), m = seenAs(guess), out: [number, string][] = []
  if (Math.abs(m.l - g.l) > 0.025) out.push([Math.abs(m.l - g.l), m.l > g.l ? 'too light' : 'too dark'])
  if (Math.abs(m.c - g.c) > 0.02) out.push([Math.abs(m.c - g.c) * 1.4, m.c > g.c ? 'too bright' : 'too gray'])
  const turn = ((m.h - g.h + 540) % 360) - 180, far = 2 * Math.sqrt(m.c * g.c) * Math.abs(Math.sin(turn * Math.PI / 360))
  // Near misses say which way they lean. Anything further off is just called what it is.
  const lean = Math.abs(turn) > 55 ? m.h : g.h + Math.sign(turn) * Math.max(35, Math.abs(turn))
  if (far > 0.02) { const names: [number, string][] = [[5, 'pink'], [30, 'red'], [60, 'orange'], [105, 'yellow'], [145, 'green'], [195, 'teal'], [255, 'blue'], [305, 'purple'], [345, 'pink']]; out.push([far, `too ${names.reduce((p, n) => { const d = (v: number) => Math.abs(((v - lean + 900) % 360) - 180); return d(n[0]) < d(p[0]) ? n : p })[1]}`]) }
  return out.sort((a, b) => b[0] - a[0]).slice(0, 2).map(o => o[1])
}
