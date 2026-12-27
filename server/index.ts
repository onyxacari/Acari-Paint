import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { startApp } from './app.ts'
import { type HotStore, MemoryHot, RedisHot } from './hot.ts'
import { type EventStore, LogWriter, PgStore, SqliteStore } from './log.ts'

if (existsSync('.env')) process.loadEnvFile('.env')
const env = process.env
const dataDir = resolve(env.DATA_DIR ?? 'data')
const cooldownMs = Number(env.PLAZA_COOLDOWN_MS ?? 5000)
const limits = { cooldownMs, perIp: Number(env.PLAZA_PER_IP ?? 20) }
const instance = randomBytes(6).toString('base64url')

/** Reads a secret from data/, making it the first time, so it survives restarts. */
function keep(name: string, make: () => string) {
  const file = join(dataDir, name)
  if (!existsSync(file)) { mkdirSync(dataDir, { recursive: true }); writeFileSync(file, make(), { mode: 0o600 }) }
  return readFileSync(file, 'utf8').trim()
}
function sessionSecret() {
  if (env.SESSION_SECRET) return env.SESSION_SECRET
  if (env.REDIS_URL) throw new Error('Set SESSION_SECRET when using Redis, so every server signs cookies the same way.')
  return keep('secret', () => randomBytes(32).toString('hex'))
}
if (env.ADMIN_KEY && env.ADMIN_KEY.length < 16) throw new Error('ADMIN_KEY must be at least 16 characters.')
// Several servers must agree on the key, so with Redis it has to be set by hand or moderation stays off.
const adminKey = env.ADMIN_KEY || (env.REDIS_URL ? undefined : keep('admin-key', () => randomBytes(18).toString('base64url')))

let store: EventStore
if (env.DATABASE_URL) {
  const { default: pg } = await import('pg')
  const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 5, connectionTimeoutMillis: 15000 })
  // Hosted databases hang up on idle connections. The pool opens a new one when it's next needed.
  pool.on('error', e => console.error('Database connection dropped:', e.message))
  store = await PgStore.open(pool)
} else store = new SqliteStore(dataDir)

let hot: HotStore = new MemoryHot(limits)
let redis = null, sub = null
if (env.REDIS_URL) {
  if (!env.DATABASE_URL) throw new Error('Set DATABASE_URL when using Redis: servers sharing Redis must share an event log too.')
  const { Redis } = await import('ioredis')
  redis = new Redis(env.REDIS_URL)
  sub = redis.duplicate()
  hot = new RedisHot(redis, sub, limits, instance)
}

const app = await startApp({
  port: Number(env.PORT ?? 3000), secret: sessionSecret(), log: new LogWriter(store), hot, redis, sub, instance, cooldownMs, adminKey,
  dist: 'dist', trustProxy: env.TRUST_PROXY === '1', ipHeader: env.CLIENT_IP_HEADER?.toLowerCase() || undefined, socketsPerIp: Number(env.SOCKETS_PER_IP || 60), origins: env.ALLOWED_ORIGINS?.split(',').map(s => s.trim()).filter(Boolean),
})
console.log(`Acari Paint is open at http://localhost:${app.port}  (${env.DATABASE_URL ? 'Postgres' : 'SQLite'} log, ${env.REDIS_URL ? 'Redis' : 'in-memory'} plaza)`)
console.log(adminKey ? `Plaza moderation: /plaza/moderate, key in ${env.ADMIN_KEY ? 'ADMIN_KEY' : join(dataDir, 'admin-key')}` : 'Plaza moderation is off. Set ADMIN_KEY to turn it on.')

let stopping = false
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => {
  if (stopping) return
  stopping = true
  app.close().then(() => { redis?.disconnect(); sub?.disconnect(); process.exit(0) }, err => { console.error(err); process.exit(1) })
})
