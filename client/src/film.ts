import { oops } from './manner.ts'
import { gifMaker } from './art/files.ts'
import { download, fill, h, modal, store, toast } from './dom.ts'
import { type Shot, mp4 } from './mp4.ts'

/** Something that can be filmed: any moment of it, from 0 to 1, drawn as a picture `w` by `h`. */
export interface Reel {
  name: string
  w: number
  h: number
  /** Pixel art is enlarged in hard squares, not smoothed. */
  crisp?: boolean
  /** Plays at its own pace, for animations: how long it runs, how often it changes, and no hold at the end. */
  loop?: { seconds: number; fps: number }
  at(t: number): CanvasImageSource | Promise<CanvasImageSource>
}
type Shape = 'own' | 'square' | 'tall'
const SHAPES: [Shape, string][] = [['own', 'As drawn'], ['square', 'Square'], ['tall', 'Tall']], LENGTHS = [5, 10, 20, 30], HOLD = 1.2
class Stopped extends Error {}

/** The frame's size, and where the picture sits in it. Sides are even, which video needs. */
export function frameFor(w: number, h: number, shape: Shape, most: number, crisp = false) {
  const even = (v: number) => Math.max(2, Math.round(v / 2) * 2)
  if (shape === 'own') { let k = most / Math.max(w, h); if (crisp && k > 1) k = Math.floor(k); if (!crisp) k = Math.min(k, 1); const W = even(w * k), H = even(h * k); return { W, H, x: 0, y: 0, w: W, h: H } }
  const W = even(shape === 'square' ? most * 0.84 : most * 9 / 16), H = shape === 'square' ? W : even(most), pad = Math.round(W * 0.05)
  let k = Math.min((W - pad * 2) / w, (H - pad * 2) / h)
  if (crisp && k > 1) k = Math.floor(k)
  const pw = Math.round(w * k), ph = Math.round(h * k)
  return { W, H, x: Math.round((W - pw) / 2), y: Math.round((H - ph) / 2), w: pw, h: ph }
}
/** Lets the page breathe, so progress shows and Cancel works. */
const breathe = () => new Promise<void>(ok => setTimeout(ok))

async function encoder(W: number, H: number, fps: number): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined') return null
  for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42e028', 'avc1.42001f']) {
    const c: VideoEncoderConfig = { codec, width: W, height: H, framerate: fps, bitrate: Math.round(Math.max(3e6, W * H * fps * 0.16)), avc: { format: 'avc' } }
    if ((await VideoEncoder.isConfigSupported(c).catch(() => null))?.supported) return c
  }
  return null
}
type Draw = (i: number) => Promise<void>
/** As fast as the computer can manage, with every frame exactly on time. */
async function encode(c: HTMLCanvasElement, conf: VideoEncoderConfig, frames: number, fps: number, draw: Draw, tell: (t: number) => void) {
  const shots: Shot[] = [], step = 1e6 / fps
  let avcc: Uint8Array | null = null, bad: unknown = null
  const enc = new VideoEncoder({ output(k, meta) { const d = meta?.decoderConfig?.description; if (d) avcc = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0)); const data = new Uint8Array(k.byteLength); k.copyTo(data); shots.push({ data, at: k.timestamp, long: k.duration ?? step, key: k.type === 'key' }) }, error(e) { bad = e } })
  enc.configure(conf)
  try {
    for (let i = 0; i < frames; i++) {
      await draw(i)
      const f = new VideoFrame(c, { timestamp: Math.round(i * step), duration: Math.round(step) })
      enc.encode(f, { keyFrame: i % (fps * 2) === 0 })
      f.close()
      while (enc.encodeQueueSize > 8 && !bad) await new Promise(ok => setTimeout(ok, 4))
      if (bad) throw bad
      if (i % 4 === 0) { tell(i / frames); await breathe() }
    }
    await enc.flush()
    if (bad || !avcc || !shots.length) throw bad ?? new Error('nothing came out')
    return new Blob([mp4(shots, c.width, c.height, avcc)], { type: 'video/mp4' })
  } finally { if (enc.state !== 'closed') enc.close() }
}
/** For browsers without that: plays it once at normal speed and records what's shown. */
async function record(c: HTMLCanvasElement, frames: number, fps: number, draw: Draw, tell: (t: number) => void) {
  const kind = ['video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=vp9', 'video/webm'].find(t => window.MediaRecorder?.isTypeSupported(t))
  if (!kind) throw new Error('no video')
  await draw(0)
  const r = new MediaRecorder(c.captureStream(fps), { mimeType: kind, videoBitsPerSecond: 8e6 }), parts: Blob[] = [], done = new Promise<void>(ok => { r.onstop = () => ok() })
  r.ondataavailable = e => parts.push(e.data)
  r.start()
  const t0 = performance.now()
  try {
    for (;;) { const i = Math.floor((performance.now() - t0) / 1000 * fps); if (i >= frames) break; await draw(i); tell(i / frames); await new Promise(ok => setTimeout(ok, 1000 / fps / 2)) }
  } finally { r.stop() }
  await done
  return new Blob(parts, { type: kind.split(';')[0] })
}
async function moving(c: HTMLCanvasElement, frames: number, fps: number, draw: Draw, tell: (t: number) => void) {
  const x = c.getContext('2d', { willReadFrequently: true })!, grab = () => x.getImageData(0, 0, c.width, c.height).data, few: Uint8ClampedArray[] = []
  // Colors are chosen from a spread of moments, the last one included.
  for (const t of [0.15, 0.4, 0.7, 1]) { await draw(Math.round(t * (frames - 1))); few.push(grab()); await breathe() }
  const g = gifMaker(few, c.width, c.height, fps)
  for (let i = 0; i < frames; i++) { await draw(i); g.add(grab()); if (i % 2 === 0) { tell(i / frames); await breathe() } }
  return new Blob([g.done()], { type: 'image/gif' })
}

/** Films something from start to finish. */
export async function shoot(reel: Reel, o: { gif: boolean; seconds: number; shape: Shape }, c: HTMLCanvasElement, tell: (t: number) => void = () => {}, stopped: () => boolean = () => false) {
  const f = frameFor(reel.w, reel.h, o.shape, o.gif ? 480 : 1280, reel.crisp), fps = reel.loop ? o.gif ? reel.loop.fps : 30 : o.gif ? Math.max(6, Math.min(15, Math.floor(180 / o.seconds))) : 30
  c.width = f.W; c.height = f.H
  const x = c.getContext('2d', { willReadFrequently: o.gif })!, seconds = reel.loop ? o.gif ? reel.loop.seconds : Math.max(reel.loop.seconds, Math.ceil(4 / reel.loop.seconds) * reel.loop.seconds) : o.seconds, moves = Math.max(1, Math.round(seconds * fps)), frames = reel.loop ? moves : moves + Math.round(HOLD * fps)
  const draw: Draw = async i => {
    if (stopped()) throw new Stopped()
    const pic = await reel.at(reel.loop ? i / fps / reel.loop.seconds % 1 : Math.min(1, i / (moves - 1 || 1)))
    x.fillStyle = o.shape === 'own' ? '#fff' : '#008080'
    x.fillRect(0, 0, f.W, f.H)
    if (o.shape !== 'own') { x.fillStyle = '#000'; x.fillRect(f.x - 2, f.y - 2, f.w + 4, f.h + 4); x.fillStyle = '#fff'; x.fillRect(f.x, f.y, f.w, f.h) }
    x.imageSmoothingEnabled = !(reel.crisp && f.w >= reel.w); x.imageSmoothingQuality = 'high'
    x.drawImage(pic, f.x, f.y, f.w, f.h)
  }
  if (o.gif) return moving(c, frames, fps, draw, tell)
  const conf = await encoder(f.W, f.H, fps)
  if (conf) try { return await encode(c, conf, frames, fps, draw, tell) } catch (e) { if (e instanceof Stopped) throw e }
  return record(c, frames, fps, draw, tell)
}

/** Asks how it should be saved, then saves it. */
export function filmBox(open: () => Promise<Reel> | Reel, name: string, loop = false) {
  const o = { gif: store.get('film-kind') === 'gif', seconds: Number(store.get('film-long')) || 10, shape: (store.get('film-shape') ?? 'own') as Shape }
  if (!LENGTHS.includes(o.seconds)) o.seconds = 10
  if (!SHAPES.some(s => s[0] === o.shape)) o.shape = 'own'
  let shut = false, busy = false, reel: Reel | null = null, late = 0
  const c = h('canvas', { width: 320, height: 240, 'aria-label': 'Preview', role: 'img' }), form = h('div', { class: 'stack' }), meter = h('div', { class: 'meter', role: 'progressbar', 'aria-label': 'Progress', 'aria-valuemin': '0', 'aria-valuemax': '100', hidden: true }, h('i')), said = h('p', { role: 'status', class: 'muted' }, 'Getting it ready...')
  const pick = <V>(label: string, l: [V, string][], now: V, set: (v: V) => void) => h('fieldset', { disabled: busy }, h('legend', null, label), h('div', { class: 'choices' }, l.map(([v, n]) => h('button', { type: 'button', 'aria-pressed': String(v === now), onclick: () => { set(v); paint() } }, n))))
  /** The finished picture, in the shape that's chosen. */
  async function preview() {
    if (!reel || busy) return
    const turn = ++late, f = frameFor(reel.w, reel.h, o.shape, 640, reel.crisp), pic = await reel.at(1)
    if (turn !== late || busy || shut) return
    c.width = f.W; c.height = f.H
    const x = c.getContext('2d')!
    x.fillStyle = o.shape === 'own' ? '#fff' : '#008080'; x.fillRect(0, 0, f.W, f.H)
    if (o.shape !== 'own') { x.fillStyle = '#000'; x.fillRect(f.x - 1, f.y - 1, f.w + 2, f.h + 2); x.fillStyle = '#fff'; x.fillRect(f.x, f.y, f.w, f.h) }
    x.imageSmoothingEnabled = !(reel.crisp && f.w >= reel.w); x.drawImage(pic, f.x, f.y, f.w, f.h)
  }
  function paint() {
    fill(form, pick('Save as', [[false, 'Video'], [true, 'GIF']], o.gif, v => { o.gif = v; store.set('film-kind', v ? 'gif' : 'video') }), !loop && pick('Length', LENGTHS.map(n => [n, `${n} sec`]), o.seconds, v => { o.seconds = v; store.set('film-long', String(v)) }), pick('Shape', SHAPES, o.shape, v => { o.shape = v; store.set('film-shape', v) }),
      h('div', { class: 'row ends' }, h('button', { type: 'button', class: 'btn main', disabled: !reel || busy, onclick: () => void save() }, busy ? 'Saving...' : 'Save'), h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel')))
    void preview()
  }
  async function save() {
    busy = true
    meter.hidden = false
    said.textContent = ''
    paint()
    const tell = (t: number) => { const p = Math.round(t * 100); (meter.firstChild as HTMLElement).style.width = `${p}%`; meter.setAttribute('aria-valuenow', String(p)) }
    try {
      const b = await shoot(reel!, o, c, tell, () => shut), ext = b.type.includes('gif') ? 'gif' : b.type.includes('mp4') ? 'mp4' : 'webm'
      tell(1)
      download(b, `${name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'time-lapse'}.${ext}`)
      said.textContent = `Saved. ${b.size > 1e6 ? `${(b.size / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b.size / 1000))} KB`}.${ext === 'webm' ? ' This browser can only make WebM video, not MP4.' : ''}`
    } catch (e) { if (!(e instanceof Stopped)) said.textContent = o.gif ? 'That GIF couldn’t be made. Try a shorter one.' : 'This browser can’t make video. Try a GIF.' }
    busy = false
    meter.hidden = true
    if (!shut) paint()
  }
  const d = modal('Save time-lapse', 'filming', h('div', { class: 'still' }, c), said, meter, form)
  d.addEventListener('close', () => { shut = true })
  paint()
  Promise.resolve().then(open).then(r => { reel = r; said.textContent = ''; if (!shut) paint() }, () => { if (!shut) { d.close(); toast(oops('There’s nothing to save there yet.')) } })
}
