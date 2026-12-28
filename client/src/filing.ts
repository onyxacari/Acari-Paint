/** Where everything on the desktop is kept. No screen in here, so it can be tested on its own. */
export type Kind = 'app' | 'room' | 'drawing' | 'art' | 'folder'
export type Cell = [column: number, row: number]
export type Order = 'type' | 'name' | 'date'
export interface Entry {
  id: string
  /** A name the person chose. */
  name?: string
  cell?: Cell
  /** 'desk', 'bin' or a folder's id. Rooms without one are put away automatically. */
  in?: string
  /** For things in the bin: where to put them back. 'off' was never on the desktop. */
  from?: string
  at?: number
  /** In the bin as the picture itself, not only its icon. */
  whole?: boolean
}
export interface Known { id: string; at: number }
export interface Item { id: string; kind: Kind; ref: string; name?: string; cell?: Cell; at: number; whole?: boolean }

export const APPS = ['app:paint', 'app:rooms', 'app:plaza', 'app:daily', 'app:bin']
/** Programs that come after everything of yours, so your own things keep the first column. */
export const EXTRAS = ['app:toy', 'app:ideas', 'app:timer', 'app:games', 'app:amp', 'app:notes', 'app:help']
/** Rooms past the newest few go here by themselves. */
export const OLDER = 'folder:older'
const LOOSE = 4
export const kindOf = (id: string) => id.slice(0, id.indexOf(':')) as Kind
export const refOf = (id: string) => id.slice(id.indexOf(':') + 1)

export class Filing {
  order: Order = 'type'
  private list = new Map<string, Entry>()
  /** Rooms and drawings this browser remembers, newest first. */
  private known: () => Known[]
  constructor(known: () => Known[]) { this.known = known }

  read(text: string | null) {
    this.list.clear()
    try {
      const d = JSON.parse(text ?? '{}') as { order?: Order; items?: Entry[] }
      this.order = d.order === 'name' || d.order === 'date' ? d.order : 'type'
      for (const e of d.items ?? []) if (typeof e?.id === 'string') this.list.set(e.id, e)
    } catch { /* start afresh */ }
    return this
  }
  write() { return JSON.stringify({ order: this.order, items: [...this.list.values()] }) }
  get(id: string) { return this.list.get(id) }
  private put(id: string, change: Partial<Entry>) { const e: Entry = { ...this.list.get(id), ...change, id }; for (const k of Object.keys(e) as (keyof Entry)[]) if (e[k] === undefined) delete e[k]; this.list.set(id, e) }

  /** Which place each thing is in right now. */
  private places() {
    const out = new Map<string, string>(), seen = this.known(), auto: string[] = []
    for (const id of [...APPS, ...EXTRAS]) out.set(id, 'desk')
    for (const e of this.list.values()) if (kindOf(e.id) === 'folder') out.set(e.id, e.in === 'bin' ? 'bin' : 'desk')
    const settle = (id: string, at: number) => {
      const e = this.list.get(id), box = e?.in?.startsWith('folder:') ? this.list.get(e.in) : undefined
      if (e?.in === 'desk') return 'desk'
      // Going back into a room you threw away takes it out of the bin.
      if (e?.in === 'bin') return at > (e.at ?? 0) ? '' : 'bin'
      if (e?.in === OLDER) return ''
      if (box) return box.in === 'bin' && at > (box.at ?? 0) ? '' : e!.in!
      return ''
    }
    for (const k of [...seen].sort((a, b) => b.at - a.at)) { const p = settle(k.id, k.at); if (p) out.set(k.id, p); else auto.push(k.id) }
    auto.forEach((id, i) => out.set(id, i < LOOSE ? 'desk' : OLDER))
    if (auto.length > LOOSE) out.set(OLDER, 'desk')
    else if (![...out.values()].includes(OLDER)) out.delete(OLDER)
    for (const e of this.list.values()) if (kindOf(e.id) === 'art') out.set(e.id, e.in === 'bin' ? 'bin' : settle(e.id, 0) || 'desk')
    return out
  }
  where(id: string) { return this.places().get(id) }
  items(where: string): Item[] {
    const at = new Map(this.known().map(k => [k.id, k.at])), kinds: Kind[] = ['app', 'folder', 'art', 'drawing', 'room']
    const l = [...this.places()].filter(([, p]) => p === where).map(([id]): Item => { const e = this.list.get(id); return { id, kind: kindOf(id), ref: refOf(id), name: e?.name ?? (id === OLDER ? 'Older Rooms' : undefined), cell: where === 'desk' ? e?.cell : undefined, at: where === 'bin' ? e?.at ?? 0 : at.get(id) ?? e?.at ?? 0, whole: e?.whole } })
    const by = (a: Item, b: Item) => (this.order === 'name' ? 0 : this.order === 'type' ? kinds.indexOf(a.kind) - kinds.indexOf(b.kind) : b.at - a.at) || (this.order === 'type' ? b.at - a.at : 0) || (a.name ?? a.ref).localeCompare(b.name ?? b.ref, undefined, { numeric: true })
    const rank = (i: Item) => EXTRAS.indexOf(i.id)
    return l.sort((a, b) => rank(a) - rank(b) || (a.kind === 'app' || b.kind === 'app' ? (a.kind === 'app' ? APPS.indexOf(a.id) : 9) - (b.kind === 'app' ? APPS.indexOf(b.id) : 9) : by(a, b)))
  }

  /** Things that can't be renamed, thrown away or put in a folder. */
  fixed(id: string) { return kindOf(id) === 'app' }
  rename(id: string, name: string) { if (!this.fixed(id)) this.put(id, { name: name.trim().slice(0, 40) || undefined, ...(kindOf(id) !== 'folder' && this.where(id) === 'desk' ? { in: 'desk' } : {}) }) }
  folder(cell?: Cell) {
    const used = new Set(this.items('desk').map(i => i.name))
    let name = 'New Folder', n = 1
    while (used.has(name)) name = `New Folder (${++n})`
    const id = `folder:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
    this.put(id, { name, cell, at: Date.now() })
    return id
  }
  /** Puts things on the desktop or in a folder. Folders stay on the desktop. */
  move(ids: string[], to: string) {
    let n = 0
    for (const id of ids) {
      if (this.fixed(id) || id === to || id === OLDER || (kindOf(id) === 'folder' && to !== 'desk') || this.where(id) === to) continue
      this.put(id, { in: to === OLDER && kindOf(id) === 'art' ? 'desk' : to, cell: undefined, from: undefined, whole: undefined })
      n++
    }
    return n
  }
  /** Puts something on the desktop, wherever it was before. */
  show(id: string) { if (this.where(id) !== 'desk') { this.list.delete(id); this.put(id, { in: 'desk', at: Date.now() }) } }
  bin(ids: string[], whole = false) {
    const gone: string[] = []
    for (const id of ids) {
      const was = this.where(id)
      if (this.fixed(id) || id === OLDER || (was === 'bin' && !whole)) continue
      const e = this.list.get(id)
      this.put(id, { in: 'bin', from: was === 'bin' ? e?.from : was ? e?.in ?? was : 'off', at: Date.now(), cell: undefined, whole: whole || undefined })
      gone.push(id)
    }
    return gone
  }
  restore(ids: string[]) {
    for (const id of ids) {
      const e = this.list.get(id)
      if (e?.in !== 'bin') continue
      if (e.from === 'off') { this.list.delete(id); continue }
      const box = e.from?.startsWith('folder:') && e.from !== OLDER ? this.list.get(e.from) : undefined
      this.put(id, { in: box && box.in !== 'bin' ? e.from : 'desk', from: undefined, whole: undefined })
    }
  }
  /** Forgets things in the bin for good, and says what they were so the real ones can be deleted. */
  purge(ids: string[]): Item[] {
    const bin = this.items('bin').filter(i => ids.includes(i.id)), out = bin.flatMap(i => i.kind === 'folder' ? [i, ...this.items(i.id)] : [i])
    for (const i of out) this.list.delete(i.id)
    return out
  }
  drop(id: string) { this.list.delete(id) }
  /** Lines everything up again from the top left. */
  arrange(order: Order) { this.order = order; for (const e of this.list.values()) delete e.cell }
  /** Remembers exactly where the icons are, so moving one doesn't shuffle the rest. */
  pin(cells: Map<string, Cell>) { for (const [id, cell] of cells) this.put(id, { cell }) }
}

/** Gives each icon a square: its own if it has one, or the next free one down the columns. */
export function layOut(items: Item[], rows: number, cols: number): Map<string, Cell> {
  const out = new Map<string, Cell>(), taken = new Set<string>()
  for (const i of items) if (i.cell && i.cell[0] < cols && i.cell[1] < rows && !taken.has(i.cell.join())) { out.set(i.id, i.cell); taken.add(i.cell.join()) }
  let n = 0
  for (const i of items) if (!out.has(i.id)) { while (taken.has(`${Math.floor(n / rows)},${n % rows}`)) n++; const c: Cell = [Math.floor(n / rows), n % rows]; out.set(i.id, c); taken.add(c.join()) }
  return out
}
/** Moves some icons by the same amount, each to the nearest free square. */
export function shift(cells: Map<string, Cell>, ids: string[], by: Cell, rows: number, cols: number) {
  const out = new Map(cells), taken = new Set([...cells].filter(([id]) => !ids.includes(id)).map(([, c]) => c.join()))
  for (const id of ids) {
    const was = cells.get(id)
    if (!was) continue
    const want: Cell = [Math.max(0, Math.min(cols - 1, was[0] + by[0])), Math.max(0, Math.min(rows - 1, was[1] + by[1]))]
    let best = was, near = Infinity
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) { const d = (c - want[0]) ** 2 + (r - want[1]) ** 2; if (d < near && !taken.has(`${c},${r}`)) { near = d; best = [c, r] } }
    out.set(id, best); taken.add(best.join())
  }
  return out
}

/** The days a calendar page shows: whole weeks, with zeros for days outside the month. `first` is the day weeks start on, 0 for Sunday. */
export function month(year: number, m: number, first: number) {
  const lead = (new Date(year, m, 1).getDay() - first + 7) % 7, days = new Date(year, m + 1, 0).getDate()
  return Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, i) => i >= lead && i < lead + days ? i - lead + 1 : 0)
}
