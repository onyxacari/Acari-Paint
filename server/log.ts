import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/** One entry in the append-only event stream. `stream` is "plaza", "room:CODE" or "round:ID". */
export interface LogEvent { stream: string; seq: number; ts: number; actor: string; data: Uint8Array }
export interface Checkpoint { seq: number; data: Uint8Array }

/** Who may enter a room. People are stored as hashed session ids, never names or addresses. */
export interface RoomMeta { owner: string; locked: boolean; members: string[]; banned: string[]; tops?: Record<string, number> }
export const openRoom = (): RoomMeta => ({ owner: '', locked: false, members: [], banned: [] })

export interface EventStore {
  append(events: LogEvent[]): Promise<void>
  /** Events with after < seq <= upto, in order. */
  read(stream: string, after: number, upto: number): Promise<LogEvent[]>
  range(stream: string): Promise<{ last: number; firstTs: number; lastTs: number }>
  saveCheckpoint(stream: string, cp: Checkpoint): Promise<void>
  /** Newest checkpoint at or before `upto`. */
  checkpointBefore(stream: string, upto: number): Promise<Checkpoint | null>
  /** Oldest checkpoint at or after `from`. */
  checkpointAfter(stream: string, from: number): Promise<Checkpoint | null>
  createRoom(code: string): Promise<boolean>
  roomExists(code: string): Promise<boolean>
  roomMeta(code: string): Promise<RoomMeta>
  saveRoomMeta(code: string, meta: RoomMeta): Promise<void>
  close(): Promise<void>
}

const num = (v: unknown) => Number(v ?? 0)
const MAX = Number.MAX_SAFE_INTEGER

export class SqliteStore implements EventStore {
  private db: DatabaseSync
  constructor(dir: string | ':memory:') {
    if (dir !== ':memory:') mkdirSync(dir, { recursive: true })
    this.db = new DatabaseSync(dir === ':memory:' ? dir : join(dir, 'wet-paint.db'))
    this.db.exec(`
      PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS events (stream TEXT, seq INTEGER, ts INTEGER, actor TEXT, data BLOB, PRIMARY KEY (stream, seq)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS checkpoints (stream TEXT, seq INTEGER, data BLOB, PRIMARY KEY (stream, seq)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, created INTEGER);
      CREATE TABLE IF NOT EXISTS room_meta (code TEXT PRIMARY KEY, meta TEXT NOT NULL);`)
  }
  async append(events: LogEvent[]) {
    const q = this.db.prepare('INSERT INTO events VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
    this.db.exec('BEGIN')
    try {
      for (const e of events) q.run(e.stream, e.seq, e.ts, e.actor, e.data)
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }
  async read(stream: string, after: number, upto = MAX) {
    return this.db.prepare('SELECT * FROM events WHERE stream = ? AND seq > ? AND seq <= ? ORDER BY seq').all(stream, after, upto) as unknown as LogEvent[]
  }
  async range(stream: string) {
    const q = (dir: string) => this.db.prepare(`SELECT seq, ts FROM events WHERE stream = ? ORDER BY seq ${dir} LIMIT 1`).get(stream)
    const a = q('ASC'), b = q('DESC')
    return { last: num(b?.seq), firstTs: num(a?.ts), lastTs: num(b?.ts) }
  }
  async saveCheckpoint(stream: string, cp: Checkpoint) {
    this.db.prepare('INSERT OR REPLACE INTO checkpoints VALUES (?, ?, ?)').run(stream, cp.seq, cp.data)
  }
  async checkpointBefore(stream: string, upto: number) {
    return (this.db.prepare('SELECT seq, data FROM checkpoints WHERE stream = ? AND seq <= ? ORDER BY seq DESC LIMIT 1').get(stream, upto) ?? null) as Checkpoint | null
  }
  async checkpointAfter(stream: string, from: number) {
    return (this.db.prepare('SELECT seq, data FROM checkpoints WHERE stream = ? AND seq >= ? ORDER BY seq LIMIT 1').get(stream, from) ?? null) as Checkpoint | null
  }
  async createRoom(code: string) {
    return this.db.prepare('INSERT INTO rooms VALUES (?, ?) ON CONFLICT DO NOTHING').run(code, Date.now()).changes === 1
  }
  async roomExists(code: string) { return !!this.db.prepare('SELECT 1 FROM rooms WHERE code = ?').get(code) }
  async roomMeta(code: string) {
    const r = this.db.prepare('SELECT meta FROM room_meta WHERE code = ?').get(code)
    return r ? JSON.parse(String(r.meta)) as RoomMeta : openRoom()
  }
  async saveRoomMeta(code: string, meta: RoomMeta) { this.db.prepare('INSERT OR REPLACE INTO room_meta VALUES (?, ?)').run(code, JSON.stringify(meta)) }
  async close() { this.db.close() }
}

/** The slice of node-postgres we use, so tests can plug in an embedded Postgres. */
export interface PgLike {
  query(sql: string, params?: unknown[]): Promise<{ rows: any[]; rowCount?: number | null }>
  end(): Promise<void>
}

export class PgStore implements EventStore {
  private db: PgLike
  private constructor(db: PgLike) { this.db = db }
  static async open(db: PgLike) {
    for (const sql of [
      'CREATE TABLE IF NOT EXISTS events (stream TEXT NOT NULL, seq BIGINT NOT NULL, ts BIGINT NOT NULL, actor TEXT NOT NULL, data BYTEA NOT NULL, PRIMARY KEY (stream, seq))',
      'CREATE TABLE IF NOT EXISTS checkpoints (stream TEXT NOT NULL, seq BIGINT NOT NULL, data BYTEA NOT NULL, PRIMARY KEY (stream, seq))',
      'CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, created BIGINT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS room_meta (code TEXT PRIMARY KEY, meta TEXT NOT NULL)',
    ]) await db.query(sql)
    return new PgStore(db)
  }
  async append(events: LogEvent[]) {
    for (let i = 0; i < events.length; i += 1000) {
      const part = events.slice(i, i + 1000)
      await this.db.query(
        `INSERT INTO events SELECT * FROM unnest($1::text[], $2::bigint[], $3::bigint[], $4::text[], $5::bytea[]) ON CONFLICT DO NOTHING`,
        [part.map(e => e.stream), part.map(e => e.seq), part.map(e => e.ts), part.map(e => e.actor), part.map(e => Buffer.from(e.data))])
    }
  }
  async read(stream: string, after: number, upto = MAX) {
    const { rows } = await this.db.query('SELECT * FROM events WHERE stream = $1 AND seq > $2 AND seq <= $3 ORDER BY seq', [stream, after, upto])
    return rows.map(r => ({ stream, seq: num(r.seq), ts: num(r.ts), actor: r.actor as string, data: r.data as Uint8Array }))
  }
  async range(stream: string) {
    const q = async (dir: string) => (await this.db.query(`SELECT seq, ts FROM events WHERE stream = $1 ORDER BY seq ${dir} LIMIT 1`, [stream])).rows[0]
    const [a, b] = await Promise.all([q('ASC'), q('DESC')])
    return { last: num(b?.seq), firstTs: num(a?.ts), lastTs: num(b?.ts) }
  }
  async saveCheckpoint(stream: string, cp: Checkpoint) {
    await this.db.query('INSERT INTO checkpoints VALUES ($1, $2, $3) ON CONFLICT (stream, seq) DO UPDATE SET data = excluded.data', [stream, cp.seq, Buffer.from(cp.data)])
  }
  private async cp(sql: string, args: unknown[]): Promise<Checkpoint | null> {
    const r = (await this.db.query(sql, args)).rows[0]
    return r ? { seq: num(r.seq), data: r.data } : null
  }
  checkpointBefore(stream: string, upto: number) {
    return this.cp('SELECT seq, data FROM checkpoints WHERE stream = $1 AND seq <= $2 ORDER BY seq DESC LIMIT 1', [stream, upto])
  }
  checkpointAfter(stream: string, from: number) {
    return this.cp('SELECT seq, data FROM checkpoints WHERE stream = $1 AND seq >= $2 ORDER BY seq LIMIT 1', [stream, from])
  }
  async createRoom(code: string) {
    return (await this.db.query('INSERT INTO rooms VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING code', [code, Date.now()])).rows.length === 1
  }
  async roomExists(code: string) { return (await this.db.query('SELECT 1 FROM rooms WHERE code = $1', [code])).rows.length > 0 }
  async roomMeta(code: string) {
    const r = (await this.db.query('SELECT meta FROM room_meta WHERE code = $1', [code])).rows[0]
    return r ? JSON.parse(r.meta) as RoomMeta : openRoom()
  }
  async saveRoomMeta(code: string, meta: RoomMeta) {
    await this.db.query('INSERT INTO room_meta VALUES ($1, $2) ON CONFLICT (code) DO UPDATE SET meta = excluded.meta', [code, JSON.stringify(meta)])
  }
  async close() { await this.db.end() }
}

/** Queues events and writes them in batches, so drawing never waits for the database. */
export class LogWriter {
  readonly store: EventStore
  private queue: LogEvent[] = []
  private timer: NodeJS.Timeout | null = null
  private writing: Promise<void> = Promise.resolve()
  constructor(store: EventStore) { this.store = store }
  add(e: LogEvent) {
    this.queue.push(e)
    this.timer ??= setTimeout(() => void this.flush().catch(() => {}), 100)
  }
  flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    const run = this.writing.catch(() => {}).then(async () => {
      const batch = this.queue
      if (!batch.length) return
      this.queue = []
      try {
        await this.store.append(batch)
      } catch (err) {
        // Keep the events in order and try again: losing history is worse than a late write.
        this.queue = batch.concat(this.queue)
        this.timer ??= setTimeout(() => void this.flush().catch(() => {}), 2000)
        console.error(`Event log write failed, ${this.queue.length} events waiting:`, (err as Error).message)
        throw err
      }
    })
    this.writing = run
    return run
  }
}
