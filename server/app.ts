import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { type IncomingMessage, type ServerResponse, createServer } from 'node:http'
import { extname, join, normalize, resolve } from 'node:path'
import type { AddressInfo } from 'node:net'
import { networkInterfaces } from 'node:os'
import type { Duplex } from 'node:stream'
import type { Redis } from 'ioredis'
import { type WebSocket, WebSocketServer } from 'ws'
import { PLAZA_SIZE, SEGMENT, normaliseCode } from '../shared/constants.ts'
import { Reader } from '../shared/bytes.ts'
import { C, CLOSE, unpacked } from '../shared/protocol.ts'
import type { HotStore } from './hot.ts'
import type { LogWriter } from './log.ts'
import type { Peer } from './peer.ts'
import { Plaza } from './plaza.ts'
import { drawingReplay, plazaSegment } from './replay.ts'
import { Rollback, type Scope } from './rollback.ts'
import { Bans } from './bans.ts'
import { Feedback } from './feedback.ts'
import { Groups } from './groups.ts'
import { Daily } from './daily.ts'
import { Rooms, type Seat } from './rooms.ts'
import { gz } from './zip.ts'

export interface AppOptions {
  port: number
  secret: string
  log: LogWriter
  hot: HotStore
  redis?: Redis | null
  sub?: Redis | null
  instance: string
  cooldownMs: number
  /** How often news from the Plaza's groups is written down. */
  groupsMs?: number
  /** What time it is, for the daily prompt. */
  now?: () => number
  /** Unlocks Plaza moderation. Without one, those routes don't exist. */
  adminKey?: string
  dist?: string
  /** Trust X-Forwarded-For and X-Forwarded-Proto. Only for servers behind your own proxy. */
  trustProxy?: boolean
  /** The header your proxy puts the visitor's address in, when that isn't the end of X-Forwarded-For. */
  ipHeader?: string
  /** Connections one address may hold open at a time. */
  socketsPerIp?: number
  /** Extra origins allowed to open sockets, beyond the page's own host. */
  origins?: string[]
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.webp': 'image/webp', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
}
const MAX_BUFFERED = 8 << 20
/** Frames for one client are held this long and leave in a single socket write, which is the main cost under load. */
const FLUSH_MS = 33
/** One address per household: phones and laptops change the end of an IPv6 address at will, but not the first half. */
export function placeOf(ip: string) {
  const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)
  if (v4) return v4[1]
  if (!ip.includes(':')) return ip
  const [a, b] = ip.toLowerCase().split('%')[0].split('::'), head = a ? a.split(':') : [], tail = b ? b.split(':') : []
  return [...head, ...(b === undefined ? [] : Array<string>(Math.max(0, 8 - head.length - tail.length)).fill('0')), ...tail].slice(0, 4).map(p => p.replace(/^0+(?=.)/, '')).join(':')
}
const hash = (s: string) => createHash('sha256').update(s).digest('base64url').slice(0, 16)

/** Allows `burst` at once, refilling at `rate` per second. */
class Bucket {
  private n: number
  private at = Date.now()
  private rate: number
  private burst: number
  constructor(rate: number, burst: number) { this.rate = rate; this.burst = this.n = burst }
  take() {
    const now = Date.now()
    this.n = Math.min(this.burst, this.n + ((now - this.at) / 1000) * this.rate)
    this.at = now
    return this.n >= 1 && !!this.n--
  }
  get full() { return this.n + ((Date.now() - this.at) / 1000) * this.rate >= this.burst }
}

export async function startApp(o: AppOptions) {
  const groups = new Groups(o.log, o.groupsMs, !o.redis)
  await groups.catchUp()
  const bans = new Bans(o.log, o.secret, undefined, !o.redis)
  await bans.catchUp()
  const plaza = new Plaza(o.hot, o.log, o.cooldownMs, (...a) => groups.painted(...a), p => bans.left(p.actor, p.ip))
  await plaza.start()
  const rollback = new Rollback(o.log, plaza)
  const feedback = new Feedback(o.log)
  const daily = new Daily(o.log, o.now)
  const rooms = new Rooms(o.log, o.redis ?? null, o.sub ?? null, o.instance)
  const dist = o.dist && existsSync(join(o.dist, 'index.html')) ? resolve(o.dist) : null

  // Guessing codes, mass-creating rooms and anything else that writes. Reading has a looser limit of its own.
  const byIp = new Map<string, Bucket>(), reads = new Map<string, Bucket>(), sockets = new Map<string, number>()
  const readable = (ip: string) => {
    let b = reads.get(ip)
    if (!b) reads.set(ip, b = new Bucket(20, 400))
    return b.take()
  }
  const allowed = (ip: string) => {
    let b = byIp.get(ip)
    if (!b) byIp.set(ip, b = new Bucket(1, 40))
    return b.take()
  }
  const sweep = setInterval(() => { for (const m of [byIp, reads]) for (const [k, b] of m) if (b.full) m.delete(k) }, 60000)

  const ipOf = (req: IncomingMessage) =>
    placeOf((o.trustProxy && String(req.headers[o.ipHeader ?? 'x-forwarded-for'] ?? '').split(',').pop()!.trim()) || req.socket.remoteAddress || '?')

  const sign = (id: string) => createHmac('sha256', o.secret).update(id).digest('base64url')
  /**
   * Pages opened from disk (the single-file copy) have the origin "null" and no cookies. They send the same signed id
   * themselves, in a header or as the socket's protocol. Sandboxed frames on other sites are "null" too, so a cookie
   * is never accepted from one. Websites listed in `origins` that carry the single-file copy work the same way.
   */
  const guest = (origin?: string) => !!origin && !!o.origins?.includes(origin)
  const fromFile = (req: IncomingMessage) => req.headers.origin === 'null' || (guest(req.headers.origin) && new URL(req.headers.origin!).host !== req.headers.host)
  function session(req: IncomingMessage): { id: string; fresh?: boolean; cookie?: string } {
    const file = fromFile(req)
    const raw = file ? /^(?:wp\.)?([\w-]+)\.([\w-]+)$/.exec(String(req.headers['x-wp-session'] || req.headers['sec-websocket-protocol'] || ''))
      : /(?:^|;\s*)wp_sid=([\w-]+)\.([\w-]+)/.exec(req.headers.cookie ?? '')
    if (raw) {
      const want = Buffer.from(sign(raw[1])), got = Buffer.from(raw[2])
      if (want.length === got.length && timingSafeEqual(want, got)) return { id: raw[1] }
    }
    const id = randomBytes(16).toString('base64url')
    if (file) return { id, fresh: true }
    const secure = o.trustProxy && req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''
    return { id, fresh: true, cookie: `wp_sid=${id}.${sign(id)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure}` }
  }

  /** Reads a request's text, or null if it's longer than allowed. */
  async function body(req: IncomingMessage, max: number) {
    // Joined before reading as text, so a letter split between two parts stays whole.
    const parts: Buffer[] = []
    let n = 0
    for await (const part of req) { n += part.length; if (n > max) return null; parts.push(part) }
    return Buffer.concat(parts).toString()
  }
  async function moderate(req: IncomingMessage, res: ServerResponse, action: string) {
    if (!o.adminKey) return json(res, 404, { error: 'off' })
    // Hash both sides so the comparison takes the same time whatever was sent.
    const digest = (s: string) => createHash('sha256').update(s).digest()
    const given = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? ''
    if (!timingSafeEqual(digest(given), digest(o.adminKey))) return json(res, allowed(ipOf(req)) ? 401 : 429, { error: 'key' })
    const text = await body(req, 2000)
    if (text === null) return json(res, 413, { error: 'too big' })
    let b: Record<string, unknown>
    try { b = Object(JSON.parse(text || '{}')) } catch { return json(res, 400, { error: 'json' }) }
    const cell = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < PLAZA_SIZE
    const bad = () => json(res, 400, { error: 'bad request' })

    if (action === 'check') return json(res, 200, { ok: true })
    if (action === 'list') return json(res, 200, { past: await rollback.list(), notes: await feedback.list(), groups: (await groups.list('')).groups, daily: await daily.check(), bans: await bans.list() })
    if (action === 'ban') {
      if (typeof b.painter !== 'string' || !/^[\w-]{16}$/.test(b.painter) || !Number.isFinite(b.ms) || (b.ms as number) < 0) return bad()
      await bans.add(b.painter, b.ms as number, b.near === true)
      return json(res, 200, { ok: true })
    }
    if (action === 'lift') return typeof b.id === 'string' && await bans.lift(b.id) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'not found' })
    if (action === 'daily') return typeof b.id === 'string' && await daily.decide(Number(b.day), b.id, b.fine === true) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'not found' })
    if (action === 'picture') {
      const pic = typeof b.id === 'string' && Number.isInteger(b.day) && await daily.picture(null, b.day as number, b.id)
      return pic ? json(res, 200, { pic: `data:image/jpeg;base64,${Buffer.from(pic).toString('base64')}` }) : json(res, 404, { error: 'not found' })
    }
    if (action === 'disband') return typeof b.id === 'string' && await groups.disband(b.id) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'not found' })
    if (action === 'inspect') return cell(b.x) && cell(b.y) ? json(res, 200, { found: await rollback.inspect(b.x, b.y) }) : bad()
    if (action === 'undo') {
      if (typeof b.id !== 'string' || !/^[\w-]{8}$/.test(b.id)) return bad()
      const done = await one(() => rollback.undo(b.id as string))
      return done ? json(res, 200, done) : json(res, 404, { error: 'not found' })
    }
    if (action !== 'preview' && action !== 'rollback') return json(res, 404, { error: 'not found' })
    const box = b.box as Scope['box'] | undefined
    if (box && !(cell(box.x0) && cell(box.y0) && cell(box.x1) && cell(box.y1) && box.x0 <= box.x1 && box.y0 <= box.y1)) return bad()
    if (b.painter !== undefined && !(typeof b.painter === 'string' && /^[\w-]{16}$/.test(b.painter))) return bad()
    if ((!box && !b.painter) || !Number.isFinite(b.since)) return bad()
    const scope: Scope = { box, painter: b.painter as string | undefined }
    const upto = Number.isInteger(b.upto) ? b.upto as number : plaza.seq
    if (action === 'rollback') return json(res, 200, await one(async () => rollback.apply(await rollback.cover(scope, b.since as number, upto))))
    const cells = await one(async () => rollback.preview(await rollback.cover(scope, b.since as number, upto)))
    return json(res, 200, { count: cells.length, upto, cells: cells.slice(0, 50000).map(c => [c.offset, c.color]) })
  }
  /** Moderation jobs read a lot of history, so they queue rather than run side by side. */
  let job: Promise<unknown> = Promise.resolve()
  function one<T>(fn: () => Promise<T>): Promise<T> {
    const run = job.catch(() => {}).then(fn)
    job = run
    return run
  }

  function json(res: ServerResponse, status: number, body: unknown) {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
  }
  async function binary(req: IncomingMessage, res: ServerResponse, body: Uint8Array | null, cache = 'no-store') {
    if (!body) return json(res, 404, { error: 'not found' })
    const zipIt = /\bgzip\b/.test(String(req.headers['accept-encoding']))
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': cache, vary: 'accept-encoding', ...(zipIt && { 'content-encoding': 'gzip' }) })
    res.end(zipIt ? await gz(body) : body)
  }

  /** This computer's address on the local network, for someone using it as localhost who wants to invite a friend. */
  function lanOrigin(req: IncomingMessage) {
    if (o.trustProxy || !/^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(req.headers.host ?? '')) return null
    const found = Object.entries(networkInterfaces()).filter(([name]) => !/vethernet|wsl|virtual|vmware|docker|loopback|tailscale|vpn/i.test(name))
      .flatMap(([, l]) => l ?? []).filter(a => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map(a => a.address)
    const at = found.find(a => a.startsWith('192.168.')) ?? found[0]
    return at ? `http://${at}:${(http.address() as AddressInfo).port}` : null
  }
  /** The visitor's hashed session, or '' if they have none yet. */
  const owner = (req: IncomingMessage) => { const s = session(req); return s.fresh ? '' : hash(s.id) }

  async function api(req: IncomingMessage, res: ServerResponse, path: string) {
    if (path === '/api/health') return json(res, 200, { ok: true })
    if (req.method === 'GET' && !readable(ipOf(req))) return json(res, 429, { error: 'slow down' })
    if (path === '/api/plaza/here') return json(res, 200, { here: plaza.here })
    if (path === '/api/address') return json(res, 200, { origin: lanOrigin(req) })
    if (req.method === 'POST' && path === '/api/session') {
      if (!fromFile(req)) return json(res, 403, { error: 'cookies' })
      if (!allowed(ipOf(req))) return json(res, 429, { error: 'slow down' })
      const { id } = session(req)
      return json(res, 200, { token: `${id}.${sign(id)}` })
    }
    if (req.method === 'POST' && path === '/api/rooms') {
      if (!allowed(ipOf(req))) return json(res, 429, { error: 'slow down' })
      return json(res, 201, { code: await rooms.create(owner(req)) })
    }
    if (req.method === 'POST' && path === '/api/feedback') {
      if (!allowed(ipOf(req))) return json(res, 429, { error: 'slow down' })
      const text = await body(req, 200000)
      if (text === null) return json(res, 413, { error: 'too big' })
      return (await feedback.add(text)) ? json(res, 201, { ok: true }) : json(res, 400, { error: 'bad request' })
    }
    if (path === '/api/groups' && req.method === 'POST') {
      const who = owner(req)
      if (!who) return json(res, 403, { why: 'Reload the page and try again.' })
      if (!allowed(ipOf(req))) return json(res, 429, { why: 'Slow down a little, then try again.' })
      if (bans.left(who, ipOf(req))) return json(res, 403, { why: 'A moderator has stopped you from using the Plaza for now.' })
      const text = await body(req, 1000)
      let b: Record<string, unknown>
      try { b = Object(JSON.parse(text ?? '')) } catch { return json(res, 400, { why: 'That didn’t make sense.' }) }
      const why = await groups.act(who, b)
      return json(res, why ? 409 : 200, why ? { why } : { ok: true })
    }
    if (path === '/api/daily' && req.method === 'POST') {
      const who = owner(req)
      if (!who) return json(res, 403, { why: 'Reload the page and try again.' })
      if (!allowed(ipOf(req))) return json(res, 429, { why: 'Slow down a little, then try again.' })
      if (bans.left(who, ipOf(req))) return json(res, 403, { why: 'A moderator has stopped you from posting for now.' })
      const text = await body(req, 600000)
      if (text === null) return json(res, 413, { why: 'That picture is too big for the wall.' })
      let b: Record<string, unknown>
      try { b = Object(JSON.parse(text)) } catch { return json(res, 400, { why: 'That didn’t make sense.' }) }
      const why = await daily.act(who, ipOf(req), b)
      return json(res, why ? 409 : 200, why ? { why } : { ok: true })
    }
    if (req.method === 'POST' && path.startsWith('/api/moderate/')) return moderate(req, res, path.slice(14))
    if (req.method !== 'GET') return json(res, 405, { error: 'method' })
    if (path === '/api/replay/plaza') {
      await o.log.flush()
      const r = await o.log.store.range('plaza')
      return json(res, 200, { total: r.last, firstTs: r.firstTs, lastTs: r.lastTs })
    }
    const asked = /^\/api\/daily(?:\/(\d{1,6}))?$/.exec(path)
    if (asked) { const w = await daily.wall(owner(req), asked[1] === undefined ? undefined : Number(asked[1])); return w ? json(res, 200, w) : json(res, 404, { error: 'not yet' }) }
    const hung = /^\/api\/daily\/(\d{1,6})\/([\w-]{12})\.jpg$/.exec(path)
    if (hung) {
      const pic = await daily.picture(owner(req), Number(hung[1]), hung[2])
      if (!pic) return json(res, 404, { error: 'not found' })
      // Not kept for long, so one that's taken down is soon gone everywhere.
      return void res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=300', 'content-security-policy': "default-src 'none'" }).end(pic)
    }
    if (path === '/api/groups') return json(res, 200, await groups.list(owner(req)))
    const since = /^\/api\/groups\/alerts\/(\d{1,12})$/.exec(path)
    if (since) { const a = await groups.alerts(owner(req), Number(since[1])); return a ? json(res, 200, a) : json(res, 404, { error: 'no group' }) }
    let m = /^\/api\/replay\/plaza\/(\d{1,6})$/.exec(path)
    if (m) {
      const i = Number(m[1])
      const complete = plaza.seq >= (i + 1) * SEGMENT
      return binary(req, res, i * SEGMENT > plaza.seq ? null : await plazaSegment(o.log, i), complete ? 'public, max-age=31536000, immutable' : 'no-store')
    }
    m = /^\/api\/replay\/round\/([\w-]{12})$/.exec(path)
    if (m) return binary(req, res, await drawingReplay(o.log, `round:${m[1]}`))
    m = /^\/api\/replay\/room\/(\w+)$/.exec(path)
    if (m) {
      if (!allowed(ipOf(req))) return json(res, 429, { error: 'slow down' })
      const code = normaliseCode(m[1])
      if (code && !(await rooms.mayView(code, owner(req)))) return json(res, 403, { error: 'private' })
      return binary(req, res, code ? await drawingReplay(o.log, `room:${code}`) : null)
    }
    return json(res, 404, { error: 'not found' })
  }

  const http = createServer((req, res) => {
    const path = decodeURIComponentSafe(new URL(req.url ?? '/', 'http://x').pathname)
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('referrer-policy', 'same-origin')
    if (path.startsWith('/api/')) {
      if (fromFile(req)) {
        res.setHeader('access-control-allow-origin', req.headers.origin!)
        res.setHeader('vary', 'origin')
        if (req.method === 'OPTIONS') {
          res.setHeader('access-control-allow-private-network', 'true')
          return void res.writeHead(204, { 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type, authorization, x-wp-session', 'access-control-max-age': '600' }).end()
        }
      }
      api(req, res, path).catch(err => {
        console.error(err)
        if (!res.headersSent) json(res, 500, { error: 'server' })
        else res.end()
      })
      return
    }
    if (!dist) return void res.writeHead(404).end('Client not built. Run: npm run build')
    let file = normalize(join(dist, path))
    // Unknown paths are client routes such as /r/ABCD-EFGH, so they all get the app shell.
    if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) {
      if (extname(path)) return void res.writeHead(404).end()
      file = join(dist, 'index.html')
    }
    const html = file.endsWith('.html')
    if (html) {
      const s = session(req)
      if (s.cookie) res.setHeader('set-cookie', s.cookie)
      res.setHeader('content-security-policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws: wss:; frame-ancestors 'none'")
    }
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    })
    createReadStream(file).pipe(res)
  })

  const wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 16, perMessageDeflate: false })
  http.on('upgrade', (req, socket, head) => {
    const origin = req.headers.origin
    let ok = req.url === '/ws'
    // A page from disk must bring its own pass; see session().
    if (fromFile(req)) ok &&= !session(req).fresh
    else if (origin) try { ok &&= new URL(origin).host === req.headers.host } catch { ok = false }
    const ip = ipOf(req), many = sockets.get(ip) ?? 0
    if (!ok || many >= (o.socketsPerIp ?? 60) || !allowed(ip)) return void socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    sockets.set(ip, many + 1)
    socket.once('close', () => { const n = sockets.get(ip)! - 1; if (n) sockets.set(ip, n); else sockets.delete(ip) })
    const s = session(req)
    const add = (h: string[]) => { if (s.cookie) h.push(`Set-Cookie: ${s.cookie}`) }
    wss.once('headers', add)
    wss.handleUpgrade(req, socket, head, ws => connect(ws, socket, s.id, ip))
    wss.off('headers', add)
  })

  const alive = new WeakSet<WebSocket>()
  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) { ws.terminate(); continue }
      alive.delete(ws)
      ws.ping()
    }
  }, 25000)

  const corked = new Set<Duplex>()
  const flush = setInterval(() => {
    for (const socket of corked) socket.uncork()
    corked.clear()
  }, FLUSH_MS)

  function connect(ws: WebSocket, socket: Duplex, uid: string, ip: string) {
    const rate = new Bucket(150, 400)
    const peer: Peer = {
      uid, ip, actor: hash(uid),
      get closed() { return ws.readyState !== ws.OPEN },
      send(f) {
        if (ws.readyState !== ws.OPEN) return
        // A client this far behind would only fall further back. It gets a fresh snapshot on reconnect.
        if (ws.bufferedAmount > MAX_BUFFERED) return ws.terminate()
        if (!corked.has(socket)) { corked.add(socket); socket.cork() }
        ws.send(f)
      },
      close: (code = 1000, reason = '') => ws.close(code, reason),
    }
    let seat: Seat | null = null
    let joined = false
    // Frames are handled strictly in order, including any that arrive while a join is still loading.
    let turn: Promise<void> = Promise.resolve()
    alive.add(ws)
    ws.on('pong', () => alive.add(ws))
    ws.on('error', () => {})
    ws.on('message', (raw: Buffer, isBinary) => {
      alive.add(ws)
      if (!isBinary || !raw.length) return ws.close(1003)
      if (!rate.take()) return ws.close(1008, 'too fast')
      const data = new Uint8Array(raw)
      if (seat && data[0] !== C.PIXEL) {
        try { return seat.frame(data) } catch { return ws.close(1008, 'bad frame') }
      }
      turn = turn.then(() => receive(data)).catch(err => {
        if (!(err instanceof RangeError)) console.error('Frame failed:', err)
        ws.close(err instanceof RangeError ? 1008 : 1011)
      })
    })
    ws.on('close', () => void turn.then(() => { seat?.leave(); plaza.leave(peer) }))

    async function receive(data: Uint8Array) {
      const r = new Reader(data.subarray(1))
      if (seat) return seat.frame(data)
      if (data[0] === C.JOIN_PLAZA && !joined) { joined = true; return plaza.join(peer) }
      if (data[0] === C.PIXEL && joined) return plaza.handlePixel(peer, r)
      if (data[0] === C.AT && joined) return plaza.handleAt(peer, r)
      if (data[0] === C.JOIN_ROOM && !joined) {
        joined = true
        const m = unpacked(r) as { code?: unknown; name?: unknown; tab?: unknown } | null
        const code = typeof m?.code === 'string' ? normaliseCode(m.code) : null
        // The tab id keeps two tabs in one browser apart; the cookie stops anyone claiming someone else's seat.
        const key = hash(`${uid}/${String(m?.tab ?? '').slice(0, 40)}`)
        seat = code ? await rooms.join(peer, code, key, String(m?.name ?? '')) : null
        if (!seat && !peer.closed) ws.close(CLOSE.MISSING, 'no room')
        if (seat && peer.closed) { seat.leave(); seat = null }
      }
    }
  }

  await new Promise<void>((ok, fail) => { http.once('error', fail); http.listen(o.port, ok) })
  return {
    port: (http.address() as AddressInfo).port,
    plaza,
    async close() {
      clearInterval(sweep); clearInterval(beat); plaza.stop(); bans.stop(); await groups.stop()
      await rooms.close()
      for (const ws of wss.clients) ws.close(1012)
      clearInterval(flush)
      for (const socket of corked) socket.uncork()
      setTimeout(() => wss.clients.forEach(ws => ws.terminate()), 500).unref()
      await new Promise<void>(ok => { http.close(() => ok()); http.closeAllConnections() })
      await o.log.flush()
      await o.hot.close()
      await o.log.store.close()
    },
  }
}

function decodeURIComponentSafe(s: string) { try { return decodeURIComponent(s) } catch { return '/' } }
