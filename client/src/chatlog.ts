/** What's been said in the room you're in, for Notepad. It's only in memory: closing the page forgets it. */
export const chatlog = {
  code: '',
  lines: [] as string[],
  /** Says something in the room. Null when you're not in one. */
  send: null as ((text: string) => void) | null,
  open(code: string, send: (text: string) => void) { if (code !== this.code) this.lines = []; this.code = code; this.send = send; tell() },
  add(name: string, text: string) {
    const t = new Date(), at = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`
    this.lines.push(name ? `[${at}] ${name}: ${text}` : `[${at}] * ${text}`)
    if (this.lines.length > 2000) this.lines.splice(0, 500)
    tell()
  },
  close() { this.send = null; tell() },
}
const tell = () => dispatchEvent(new Event('wp-chat'))
