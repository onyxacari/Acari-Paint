/** Minesweeper's rules, with nothing about how it looks. */
export const LEVELS = { Beginner: [9, 9, 10], Intermediate: [16, 16, 40], Expert: [30, 16, 99] } as const
export type Level = keyof typeof LEVELS

export class Mines {
  state: 'ready' | 'play' | 'won' | 'lost' = 'ready'
  readonly mine: Uint8Array
  readonly shown: Uint8Array
  readonly flag: Uint8Array
  readonly near: Uint8Array
  /** The one that went off. */
  hit = -1
  readonly w: number
  readonly h: number
  readonly n: number
  private random: () => number
  constructor(w: number, h: number, n: number, random: () => number = Math.random) {
    this.w = w; this.h = h; this.n = n; this.random = random
    const c = w * h
    this.mine = new Uint8Array(c); this.shown = new Uint8Array(c); this.flag = new Uint8Array(c); this.near = new Uint8Array(c)
  }
  around(i: number) {
    const x = i % this.w, y = Math.floor(i / this.w), out: number[] = []
    for (let b = Math.max(0, y - 1); b <= Math.min(this.h - 1, y + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(this.w - 1, x + 1); a++) if (a !== x || b !== y) out.push(b * this.w + a)
    return out
  }
  get left() { return this.n - this.flag.reduce((a, b) => a + b, 0) }
  /** Mines are laid after the first click, never on it or right beside it if there's room. */
  private lay(first: number) {
    const near = new Set([first, ...this.around(first)]), all = [...this.mine.keys()]
    let free = all.filter(i => !near.has(i))
    if (free.length < this.n) free = all.filter(i => i !== first)
    for (let k = 0; k < this.n; k++) this.mine[free.splice(Math.floor(this.random() * free.length), 1)[0]] = 1
    for (const i of all) this.near[i] = this.around(i).filter(j => this.mine[j]).length
    this.state = 'play'
  }
  get over() { return this.state === 'won' || this.state === 'lost' }
  open(i: number) {
    if (this.over || this.flag[i]) return
    if (this.state === 'ready') this.lay(i)
    if (this.shown[i]) return this.chord(i)
    this.reveal(i)
  }
  private reveal(i: number) {
    const todo = [i]
    while (todo.length) {
      const j = todo.pop()!
      if (this.shown[j] || this.flag[j]) continue
      if (this.mine[j]) { this.state = 'lost'; this.hit = j; return }
      this.shown[j] = 1
      if (!this.near[j]) todo.push(...this.around(j))
    }
    if (this.shown.reduce((a, b) => a + b, 0) === this.w * this.h - this.n) { this.state = 'won'; this.mine.forEach((m, j) => { this.flag[j] = m }) }
  }
  /** Clicking a number with that many flags round it opens the rest. */
  private chord(i: number) {
    const l = this.around(i)
    if (this.near[i] && l.filter(j => this.flag[j]).length === this.near[i]) for (const j of l) if (!this.over && !this.flag[j] && !this.shown[j]) this.reveal(j)
  }
  mark(i: number) { if (!this.over && !this.shown[i]) this.flag[i] ^= 1 }
}
