import type { LogWriter } from './log.ts'

const STREAM = 'feedback', MOST = 500
const cut = (v: unknown, n: number) => (typeof v === 'string' ? v : '').slice(0, n)

/** Problem reports from visitors, kept in the log and shown on the moderation page. */
export class Feedback {
  private log: LogWriter
  constructor(log: LogWriter) { this.log = log }

  /** False if the report isn't usable or the box is full. Everything in it is a stranger's text: shown, never trusted. */
  async add(raw: string): Promise<boolean> {
    let b: Record<string, unknown>
    try { b = Object(JSON.parse(raw)) } catch { return false }
    const text = cut(b.text, 1500).trim(), shot = cut(b.shot, 180000)
    if (!text || (shot && !/^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(shot))) return false
    const data = new Uint8Array(Buffer.from(JSON.stringify({ text, page: cut(b.page, 20), browser: cut(b.browser, 250), size: cut(b.size, 20), shot })))
    for (;;) {
      const seq = (await this.log.store.range(STREAM)).last + 1
      if (seq > MOST) return false
      const mark = Math.random().toString(36).slice(2)
      await this.log.store.append([{ stream: STREAM, seq, ts: Date.now(), actor: mark, data }])
      // Two at once can pick the same number, and the store keeps only the first.
      if ((await this.log.store.read(STREAM, seq - 1, seq))[0]?.actor === mark) return true
    }
  }
  async list() {
    const { last } = await this.log.store.range(STREAM)
    return (await this.log.store.read(STREAM, Math.max(0, last - 30), last)).reverse().map(e => ({ ts: e.ts, ...JSON.parse(Buffer.from(e.data).toString()) as object }))
  }
}
