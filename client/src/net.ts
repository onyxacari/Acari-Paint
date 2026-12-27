import { CLOSE } from '../../shared/protocol.ts'
import { h } from './dom.ts'
import { checkLink, socket, unreachable } from './link.ts'
import { FILE } from './router.ts'

/** Reasons not to try again. */
const FINAL = new Set<number>(Object.values(CLOSE))

/** A slim bar across the top while the connection is down. Nothing is covered and nothing stops working. */
let bar: HTMLElement | null = null
function say(text: string, back = false) {
  bar ??= document.body.appendChild(h('div', { class: 'offline', role: 'status', 'aria-live': 'polite' }))
  bar.textContent = text
  bar.classList.toggle('back', back)
  bar.classList.toggle('on', !!text)
}

/** One socket that keeps itself alive. Frames are handled one at a time, in order, even when handling one is async. */
export class Conn {
  private ws: WebSocket | null = null
  private queue: Uint8Array[] = []
  private busy = false
  private tries = 0
  private timer = 0
  private stopped = false
  private shown = false
  private hide = 0
  private attempt = 0
  private solo: boolean
  private hello: () => Uint8Array
  private onFrame: (f: Uint8Array) => void | Promise<void>
  private onEnd: (code: number) => void
  onDown: () => void = () => {}
  /** What still works offline, added to the bar. */
  meanwhile = ''

  constructor(hello: () => Uint8Array, onFrame: (f: Uint8Array) => void | Promise<void>, onEnd: (code: number) => void = () => {}, solo = false) {
    this.solo = solo
    this.hello = hello
    this.onFrame = onFrame
    this.onEnd = onEnd
    void this.open()
    addEventListener('online', this.wake)
    if (!FILE) addEventListener('offline', this.cut)
    document.addEventListener('visibilitychange', this.wake)
  }
  private wake = () => { if (!document.hidden && !this.ws && !this.stopped) { this.tries = 0; void this.open() } }

  /** Drops a connection that has gone quiet, instead of waiting minutes for the network to admit it. */
  cut = () => { const ws = this.ws; if (ws && !this.stopped) { ws.onclose = null; ws.close(); this.lost(0) } }
  private warn() {
    clearTimeout(this.hide)
    this.shown = true
    say([FILE ? `${unreachable()} Trying again...` : 'You’re offline. Reconnecting...', this.meanwhile].filter(Boolean).join(' '))
  }

  private async open() {
    clearTimeout(this.timer)
    const attempt = ++this.attempt
    const ws = await socket(this.solo).catch(() => null)
    if (this.stopped || attempt !== this.attempt) return ws?.close()
    if (!ws) return this.lost(0)
    this.ws = ws
    ws.binaryType = 'arraybuffer'
    ws.onopen = () => {
      if (this.shown) { this.shown = false; say('You’re back online.', true); this.hide = window.setTimeout(() => say(''), 1800) }
      ws.send(this.hello() as Uint8Array<ArrayBuffer>)
    }
    ws.onmessage = e => {
      if (this.ws !== ws) return
      this.tries = 0; this.queue.push(new Uint8Array(e.data)); void this.drain() }
    ws.onclose = e => {
      if (this.ws === ws) this.lost(e.code)
    }
  }
  private lost(code: number) {
    if (!this.solo) void checkLink()
    this.ws = null
    this.queue = []
    if (this.stopped) return
    this.onDown()
    if (FINAL.has(code)) { this.close(); return this.onEnd(code) }
    // A blip mends itself before anyone needs to hear about it.
    if (this.tries > 0 || !navigator.onLine) this.warn()
    this.timer = window.setTimeout(() => void this.open(), Math.min(8000, 300 * 2 ** this.tries++) * (0.7 + Math.random() * 0.6))
  }
  private async drain() {
    if (this.busy) return
    this.busy = true
    try {
      while (this.queue.length) {
        const r = this.onFrame(this.queue.shift()!)
        if (r) await r
      }
    } finally { this.busy = false }
  }
  get up() { return this.ws?.readyState === WebSocket.OPEN }
  send(f: Uint8Array) { if (this.up) this.ws!.send(f as Uint8Array<ArrayBuffer>); return this.up }
  close() {
    this.stopped = true
    clearTimeout(this.timer)
    if (this.shown) say('')
    removeEventListener('online', this.wake)
    removeEventListener('offline', this.cut)
    document.removeEventListener('visibilitychange', this.wake)
    this.ws?.close()
    this.ws = null
  }
}
