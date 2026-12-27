import { type Checkpoint, type EventStore, type LogEvent, type RoomMeta, openRoom } from '../../../server/log.ts'

/** The event log in this browser's own storage. If storage is blocked it still works, but only until the page closes. */
export class BrowserStore implements EventStore {
  private db: IDBDatabase | null
  private streams = new Map<string, Promise<LogEvent[]>>()
  private marks = new Map<string, Promise<Checkpoint[]>>()
  private metas = new Map<string, RoomMeta>()
  private constructor(db: IDBDatabase | null) { this.db = db }
  static open() {
    return new Promise<BrowserStore>(ok => {
      try {
        const q = indexedDB.open('wet-paint-file', 1)
        q.onupgradeneeded = () => { for (const s of ['events', 'marks']) q.result.createObjectStore(s, { keyPath: ['stream', 'seq'] }); q.result.createObjectStore('rooms') }
        q.onsuccess = () => ok(new BrowserStore(q.result))
        q.onerror = () => ok(new BrowserStore(null))
      } catch { ok(new BrowserStore(null)) }
    })
  }
  get kept() { return !!this.db }
  private get<T>(store: string, fn: (s: IDBObjectStore) => IDBRequest) {
    return new Promise<T | undefined>((ok, no) => {
      if (!this.db) return ok(undefined)
      const q = fn(this.db.transaction(store).objectStore(store))
      q.onsuccess = () => ok(q.result as T)
      q.onerror = () => no(q.error)
    })
  }
  private put(store: string, fn: (s: IDBObjectStore) => void) {
    return new Promise<void>((ok, no) => {
      if (!this.db) return ok()
      const t = this.db.transaction(store, 'readwrite')
      fn(t.objectStore(store))
      t.oncomplete = () => ok()
      t.onerror = t.onabort = () => no(t.error)
    })
  }
  private all<T>(cache: Map<string, Promise<T[]>>, store: string, stream: string) {
    let l = cache.get(stream)
    if (!l) cache.set(stream, l = this.get<T[]>(store, s => s.getAll(IDBKeyRange.bound([stream, 0], [stream, Infinity]))).then(r => r ?? []))
    return l
  }
  private events(stream: string) { return this.all(this.streams, 'events', stream) }
  private cps(stream: string) { return this.all(this.marks, 'marks', stream) }

  async append(events: LogEvent[]) {
    // Loaded before anything is written, so nothing is counted twice.
    const lists = await Promise.all(events.map(e => this.events(e.stream)))
    await this.put('events', s => events.forEach(e => s.put(e)))
    events.forEach((e, i) => lists[i].push(e))
  }
  async read(stream: string, after: number, upto: number) { return (await this.events(stream)).filter(e => e.seq > after && e.seq <= upto) }
  async range(stream: string) {
    const l = await this.events(stream)
    return { last: l.at(-1)?.seq ?? 0, firstTs: l[0]?.ts ?? 0, lastTs: l.at(-1)?.ts ?? 0 }
  }
  async saveCheckpoint(stream: string, cp: Checkpoint) {
    const l = await this.cps(stream), at = l.findIndex(c => c.seq >= cp.seq)
    await this.put('marks', s => s.put({ stream, ...cp }))
    l.splice(at < 0 ? l.length : at, l[at]?.seq === cp.seq ? 1 : 0, cp)
  }
  async checkpointBefore(stream: string, upto: number) { return (await this.cps(stream)).findLast(c => c.seq <= upto) ?? null }
  async checkpointAfter(stream: string, from: number) { return (await this.cps(stream)).find(c => c.seq >= from) ?? null }
  async createRoom(code: string) {
    if (await this.roomExists(code)) return false
    await this.saveRoomMeta(code, openRoom())
    return true
  }
  private async meta(code: string) { return this.metas.get(code) ?? await this.get<RoomMeta>('rooms', s => s.get(code)) }
  async roomExists(code: string) { return !!await this.meta(code) }
  async roomMeta(code: string) { return await this.meta(code) ?? openRoom() }
  async saveRoomMeta(code: string, meta: RoomMeta) { this.metas.set(code, meta); await this.put('rooms', s => s.put(structuredClone(meta), code)) }
  async close() { this.db?.close() }
}
