import { actionClock } from '../../shared/constants.ts'
import type { RoomInfo } from '../../shared/protocol.ts'
import type { Waiting } from './studio.ts'
import { inflate, store } from './dom.ts'
import { FILE } from './router.ts'

/** A copy of a room kept on this device, so it opens at once and works with no signal. */
export interface Copy { surface: string; data: Uint8Array; info: RoomInfo; me: number; at: number }
/** Unsent work older than this is dropped. The server remembers which actions it has seen for longer. */
const KEEP = 14 * 864000

let db: Promise<IDBDatabase | null> | null = null
const open = () => db ??= new Promise(ok => {
  try {
    const q = indexedDB.open('wet-paint', 1)
    q.onupgradeneeded = () => q.result.createObjectStore('kv')
    q.onsuccess = () => ok(q.result)
    q.onerror = () => ok(null)
  } catch { ok(null) }
})
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T | undefined> {
  const d = await open()
  if (!d) return undefined
  return new Promise(ok => {
    try {
      const q = fn(d.transaction('kv', mode).objectStore('kv'))
      q.onsuccess = () => ok(q.result as T)
      q.onerror = () => ok(undefined)
    } catch { ok(undefined) }
  })
}
const get = <T>(k: string) => run<T>('readonly', s => s.get(k))
const put = (k: string, v: unknown) => run('readwrite', s => s.put(v, k))
const drop = (k: string) => run('readwrite', s => s.delete(k))

const hold = (tab: string): Promise<boolean> => new Promise(ok => {
  // The lock lasts as long as the tab does.
  if (!navigator.locks) return ok(false)
  navigator.locks.request(`wp-seat-${tab}`, { ifAvailable: true }, l => { ok(!!l); return l ? new Promise(() => {}) : undefined }).catch(() => ok(false))
})

/**
 * Which seat this tab takes. It keeps its own through reloads. A new tab takes over the seat of a closed
 * one that still had unsent drawing for this room, so nothing is stranded.
 */
export async function seat(code: string): Promise<string> {
  let tab: string | null = null
  try { tab = sessionStorage.getItem('wp.tab') } catch { /* private mode */ }
  if (tab) { void hold(tab); return tab }
  const keys = await run<IDBValidKey[]>('readonly', s => s.getAllKeys(IDBKeyRange.bound(`out/${code}/`, `out/${code}/\uffff`))) ?? []
  for (const k of keys) {
    const t = String(k).split('/')[2]
    if (await hold(t)) { tab = t; break }
  }
  if (!tab) { tab = Math.random().toString(36).slice(2); void hold(tab) }
  try { sessionStorage.setItem('wp.tab', tab) } catch { /* private mode */ }
  return tab
}
export async function unsent(code: string, tab: string): Promise<Waiting[]> {
  return (await get<Waiting[]>(`out/${code}/${tab}`) ?? []).filter(w => w.cid > actionClock() - KEEP)
}
export const keepUnsent = (code: string, tab: string, w: Waiting[]) => void (w.length ? put(`out/${code}/${tab}`, w) : drop(`out/${code}/${tab}`))

export async function copyOf(code: string): Promise<Copy | null> {
  const c = await get<Copy>(`pic/${code}`)
  return c ? { ...c, data: await inflate(c.data) } : null
}
export async function keepCopy(code: string, c: Copy) {
  const z = new Blob([c.data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  await put(`pic/${code}`, { ...c, data: new Uint8Array(await new Response(z).arrayBuffer()) })
}
export async function forget(code: string, tab?: string) {
  await drop(`pic/${code}`)
  if (tab) await drop(`out/${code}/${tab}`)
}

// ---- Rooms you've been in, and drawings of your own, for the home page
export interface Recent { code: string; at: number }
const shelf = (key: string, max: number) => ({
  all(): Recent[] { try { return JSON.parse(store.get(key) ?? '[]') as Recent[] } catch { return [] } },
  save(l: Recent[]) { store.set(key, JSON.stringify(l.slice(0, max))) },
  add(code: string) { this.save([{ code, at: Date.now() }, ...this.all().filter(r => r.code !== code)]) },
  remove(code: string) { this.save(this.all().filter(r => r.code !== code)) },
})
// The first single-file copy had no rooms and listed its drawings there. Move them over.
if (FILE && store.get('drawings') === null) { store.set('drawings', store.get('rooms') ?? '[]'); store.set('rooms', '[]') }
export const recents = shelf('rooms', 100)
/** Only in the single-file copy. Nothing else remembers these, so keep plenty. */
export const drawings = shelf('drawings', 1000)
