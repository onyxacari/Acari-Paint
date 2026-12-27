import { PALETTE } from '../../shared/constants.ts'
import { AWAY } from '../../shared/protocol.ts'
import type { Board } from './board.ts'
import { store } from './dom.ts'
import { calm } from './feel.ts'
import { u } from './unit.ts'

export const colorOf = (id: number) => PALETTE[[6, 18, 12, 26, 8, 15, 23, 20, 29, 16, 7, 21, 11, 27, 14, 5][id % 16]]
/** Whether you see where others are pointing, and they see you. It's always both or neither. */
export const together = { get on() { return store.get('cursors') !== 'off' }, set on(v: boolean) { store.set('cursors', v ? 'on' : 'off'); dispatchEvent(new Event('wp-cursors')) } }

const EDGE = new Path2D('M0 0h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h-5v2h1v2h1v2h-1v1h-2v-1h-1v-2h-1v-2h-1v1h-1v1h-1v1h-1z')
const FACE = new Path2D('M1 2h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h-4v3h1v2h1v2h-1v-1h-1v-2h-1v-2h-2v1h-1v1h-1z')
/** Other people's pointers, gliding between the places we're told about. Places travel as eighths of a pixel. */
export class Crowd {
  private all = new Map<number, { x: number; y: number; tx: number; ty: number; name: string }>()
  private last = 0
  private told = ''
  private want = ''
  private timer = 0
  private say: (x: number, y: number) => void
  private w: number
  private h: number
  private gap: number
  /** `say` sends our own place, at most once every `gap` ms. */
  constructor(w: number, h: number, gap: number, say: (x: number, y: number) => void) { this.w = w; this.h = h; this.gap = gap; this.say = say }
  has(id: number) { return together.on && this.all.has(id) }
  get size() { return this.all.size }
  put(id: number, x: number, y: number, name = '') {
    if (x === AWAY) { this.all.delete(id); return }
    const p = this.all.get(id)
    if (p) { p.tx = x / 8; p.ty = y / 8; if (name) p.name = name } else this.all.set(id, { x: x / 8, y: y / 8, tx: x / 8, ty: y / 8, name })
  }
  clear() { this.all.clear() }
  /** Where our own pointer is. `on` is false once it leaves the picture. */
  here(x: number, y: number, on: boolean) {
    const at = on && together.on && x >= 0 && y >= 0 && x < this.w && y < this.h
    this.want = at ? `${Math.floor(x * 8)},${Math.floor(y * 8)}` : `${AWAY},${AWAY}`
    this.timer ||= window.setTimeout(this.tell, this.gap)
  }
  private tell = () => {
    this.timer = 0
    if (this.want === this.told) return
    this.told = this.want
    const [x, y] = this.want.split(',').map(Number)
    this.say(x, y)
  }
  /** After reconnecting nobody knows where we are. */
  forgotten() { this.told = `${AWAY},${AWAY}`; this.clear() }
  draw(ctx: CanvasRenderingContext2D, b: Board, nameOf: (id: number) => string | null) {
    if (!together.on || !this.all.size) return
    const now = performance.now(), k = calm() ? 1 : 1 - Math.exp(-Math.min(64, now - this.last) / 45)
    this.last = now
    let moving = false
    ctx.save()
    ctx.font = `${12 * u}px W95FA, Tahoma, sans-serif`
    for (const [id, p] of this.all) {
      p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k
      if ((Math.abs(p.tx - p.x) + Math.abs(p.ty - p.y)) * b.cam.scale > 0.5) moving = true; else { p.x = p.tx; p.y = p.ty }
      const name = p.name || nameOf(id), at = b.toScreen(p.x, p.y), x = Math.round(at[0] / u) * u, y = Math.round(at[1] / u) * u
      if (!name || x < -20 * u || y < -20 * u || x > b.view.w || y > b.view.h) continue
      const w = Math.ceil(ctx.measureText(name).width / u) * u
      ctx.save()
      ctx.translate(x, y); ctx.scale(u, u)
      ctx.fillStyle = '#000'; ctx.fill(EDGE)
      ctx.fillStyle = colorOf(id); ctx.fill(FACE)
      ctx.restore()
      ctx.fillStyle = '#000'; ctx.fillRect(x + 11 * u, y + 13 * u, w + 10 * u, 17 * u)
      ctx.fillStyle = colorOf(id); ctx.fillRect(x + 12 * u, y + 14 * u, w + 8 * u, 15 * u)
      ctx.fillStyle = '#fff'; ctx.fillText(name, x + 16 * u, y + 25.5 * u)
    }
    ctx.restore()
    if (moving) b.draw()
  }
  stop() { clearTimeout(this.timer) }
}
