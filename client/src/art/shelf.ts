import { Doc, type Layer, type RGB, T, type Tile, claimId } from '../../../shared/art/doc.ts'

export type GuideKind = 'off' | 'grid' | 'iso' | 'persp'
export interface Guide { kind: GuideKind; step: number; snap: boolean; points: { x: number; y: number }[] }
export interface Film { on: boolean; fps: number; onion: number; hold: boolean }
export interface Art {
  id: string
  name: string
  w: number
  h: number
  made: number
  at: number
  thumb: Blob | null
  layers: Omit<Layer, 'tiles'>[]
  active: number
  paper: RGB
  paperOn: boolean
  guide: Guide
  film: Film
  /** Time-lapse pictures kept, and how many steps go by between them. */
  frames: number
  every: number
  strokes: number
}
export const freshArt = (w: number, h: number, name = 'Untitled'): Art => ({
  id: crypto.getRandomValues(new Uint32Array(2)).reduce((s, n) => s + n.toString(36), ''), name, w, h, made: Date.now(), at: Date.now(), thumb: null, layers: [], active: 0,
  paper: [255, 255, 255], paperOn: true, guide: { kind: 'off', step: 100, snap: true, points: [] }, film: { on: false, fps: 8, onion: 2, hold: true }, frames: 0, every: 1, strokes: 0,
})

/** Pictures live in the browser's own database, on this device. */
let db: Promise<IDBDatabase> | null = null
const open = () => db ??= new Promise((ok, no) => {
  const r = indexedDB.open('wet-paint-art', 1)
  r.onupgradeneeded = () => { r.result.createObjectStore('art', { keyPath: 'id' }); r.result.createObjectStore('paint'); r.result.createObjectStore('lapse') }
  r.onsuccess = () => ok(r.result)
  r.onerror = () => { db = null; no(r.error) }
})
const done = <V>(r: IDBRequest<V>) => new Promise<V>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
const range = (id: string) => IDBKeyRange.bound([id], [id, []])
async function squeeze(b: Uint8Array<ArrayBuffer>, how: 'in' | 'out') { return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(how === 'in' ? new CompressionStream('gzip') : new DecompressionStream('gzip'))).arrayBuffer()) }

async function packLayer(l: Layer) {
  const n = l.tiles.size, size = T * T * 4, out = new Uint8Array(4 + n * 4 + n * size), v = new DataView(out.buffer)
  v.setUint32(0, n)
  let i = 0
  for (const [k, t] of l.tiles) { v.setUint32(4 + i * 4, k); out.set(t, 4 + n * 4 + i * size); i++ }
  return squeeze(out, 'in')
}
async function unpackLayer(b: Uint8Array<ArrayBuffer> | undefined) {
  const tiles = new Map<number, Tile>()
  if (!b) return tiles
  const a = await squeeze(b, 'out'), v = new DataView(a.buffer), n = v.getUint32(0), size = T * T * 4
  for (let i = 0; i < n; i++) tiles.set(v.getUint32(4 + i * 4), new Uint8ClampedArray(a.slice(4 + n * 4 + i * size, 4 + n * 4 + (i + 1) * size).buffer))
  return tiles
}
export const shelf = {
  async all() { return (await done((await open()).transaction('art').objectStore('art').getAll() as IDBRequest<Art[]>)).sort((a, b) => b.at - a.at) },
  async load(id: string): Promise<{ art: Art; doc: Doc } | null> {
    const d = await open(), art = await done(d.transaction('art').objectStore('art').get(id) as IDBRequest<Art | undefined>)
    if (!art) return null
    const doc = new Doc(art.w, art.h)
    if (art.layers.length) {
      const packed = await Promise.all(art.layers.map(l => done(d.transaction('paint').objectStore('paint').get([id, l.id]) as IDBRequest<Uint8Array<ArrayBuffer> | undefined>)))
      doc.layers = []
      for (let i = 0; i < art.layers.length; i++) { claimId(art.layers[i].id); doc.layers.push({ ...art.layers[i], tiles: await unpackLayer(packed[i]) }) }
    }
    doc.at = Math.min(art.active, doc.layers.length - 1)
    doc.paper = art.paper; doc.paperOn = art.paperOn
    return { art, doc }
  },
  /** Saves the picture. Only layers that changed are written again. */
  async save(art: Art, doc: Doc) {
    const ids = [...doc.unsaved], live = new Set(doc.layers.map(l => l.id)), packs: [number, Uint8Array][] = []
    doc.unsaved.clear()
    Object.assign(art, { w: doc.w, h: doc.h, layers: doc.layers.map(({ tiles: _, ...l }) => l), active: doc.at, paper: doc.paper, paperOn: doc.paperOn, at: Date.now() })
    const record = structuredClone(art)
    try {
      for (const id of ids) { const l = doc.layers.find(x => x.id === id); if (l) packs.push([id, await packLayer({ ...l, tiles: new Map(l.tiles) })]) }
      const tx = (await open()).transaction(['art', 'paint'], 'readwrite'), paint = tx.objectStore('paint')
      for (const [id, b] of packs) paint.put(b, [art.id, id])
      tx.objectStore('art').put(record)
      const keys = paint.getAllKeys(range(art.id))
      keys.onsuccess = () => { for (const k of keys.result) if (typeof (k as [string, number | string])[1] === 'number' && !live.has((k as [string, number])[1])) paint.delete(k) }
      await new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => no(tx.error) })
    } catch (e) { ids.forEach(i => doc.unsaved.add(i)); throw e }
  },
  /** Things kept beside a picture that aren't layers, such as its reference windows. Null forgets one. */
  async keep(id: string, name: string, v: unknown) { const s = (await open()).transaction('paint', 'readwrite').objectStore('paint'); await (v === null ? done(s.delete([id, name])) : done(s.put(v, [id, name]))) },
  async kept(id: string): Promise<[string, unknown][]> {
    const s = (await open()).transaction('paint').objectStore('paint'), keys = (await done(s.getAllKeys(range(id)))) as unknown as [string, number | string][], out: [string, unknown][] = []
    for (const k of keys) if (typeof k[1] === 'string') out.push([k[1], await done((await open()).transaction('paint').objectStore('paint').get(k))])
    return out
  },
  async patch(id: string, change: Partial<Art>) {
    const s = (await open()).transaction('art', 'readwrite').objectStore('art'), a = await done(s.get(id) as IDBRequest<Art | undefined>)
    if (a) await done(s.put({ ...a, ...change }))
  },
  async copy(id: string) {
    const got = await this.load(id)
    if (!got) return
    const art = { ...got.art, id: freshArt(1, 1).id, name: `${got.art.name} copy`, made: Date.now(), frames: 0, every: 1 }
    got.doc.layers.forEach(l => got.doc.unsaved.add(l.id))
    await this.save(art, got.doc)
  },
  async remove(id: string) {
    const tx = (await open()).transaction(['art', 'paint', 'lapse'], 'readwrite')
    tx.objectStore('art').delete(id); tx.objectStore('paint').delete(range(id)); tx.objectStore('lapse').delete(range(id))
    await new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => no(tx.error) })
  },
  async film(id: string, n: number, b: Blob) { await done((await open()).transaction('lapse', 'readwrite').objectStore('lapse').put(b, [id, n])) },
  async frames(id: string) { return done((await open()).transaction('lapse').objectStore('lapse').getAll(range(id)) as IDBRequest<Blob[]>) },
  /** Drops every other time-lapse picture, so long paintings don't fill the disk. */
  async thin(id: string) {
    const s = (await open()).transaction('lapse', 'readwrite').objectStore('lapse'), all = await done(s.getAll(range(id)) as IDBRequest<Blob[]>), half = all.filter((_, i) => i % 2 === 0)
    s.delete(range(id))
    half.forEach((b, i) => s.put(b, [id, i]))
    return half.length
  },
}
