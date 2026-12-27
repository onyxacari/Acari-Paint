import type { Command } from './menu.ts'
import { h, modal, store } from './dom.ts'
import { FILE } from './router.ts'

/**
 * How the app reaches a server. The website talks to wherever it came from. The single-file copy talks to a server
 * you choose, and to one inside the page (file/server.ts) for drawings that never leave this computer.
 */
export interface Inside { api(path: string): Promise<Response>; socket(): WebSocket }
let inside: Inside | null = null
export const setInside = (i: Inside) => { inside = i }

/** The server's address with no slash at the end, or null if that isn't one. */
export function tidyServer(text: string): string | null {
  const t = text.trim()
  if (!t) return null
  try {
    const u = new URL(/^\w+:\/\//.test(t) ? t : /^(localhost|\d+\.\d+\.\d+\.\d+)(:|\/|$)/.test(t) ? `http://${t}` : `https://${t}`)
    return /^https?:$/.test(u.protocol) && u.host ? u.origin : null
  } catch { return null }
}
const HOME = tidyServer((import.meta.env.VITE_SERVER as string | undefined) ?? '')
/** The single file put on a website. It mustn't go looking for a server on the visitor's own computer. */
export const HOSTED = FILE && location.protocol.startsWith('http')
/** Empty when there's no server to talk to: a hosted copy nobody has pointed at one. */
export const server = () => FILE ? tidyServer(store.get('server') ?? '') ?? HOME ?? (HOSTED ? '' : 'http://localhost:3000') : location.origin
export const serverName = () => server() ? new URL(server()).host : 'a server'

// Pages opened from disk get no cookies, so this copy carries the same signed number itself, one for each server.
let pass: Promise<string> | null = null
const token = () => pass ??= (async () => {
  const at = server(), key = `pass:${at}`
  if (!at) throw new Error('no server')
  const r = await fetch(`${at}/api/session`, { method: 'POST', headers: { 'x-wp-session': store.get(key) ?? '' }, signal: AbortSignal.timeout(8000) })
  if (!r.ok) throw new Error(String(r.status))
  const t = (await r.json() as { token: string }).token
  store.set(key, t)
  return t
})().catch(e => { pass = null; throw e })

export async function api(path: string, init: RequestInit = {}, solo = false): Promise<Response> {
  if (!FILE) return fetch(path, init)
  if (solo) return inside!.api(path.slice(5))
  return fetch(server() + path, { ...init, headers: { ...init.headers as Record<string, string>, 'x-wp-session': await token() } })
}
export async function socket(solo = false): Promise<WebSocket> {
  if (solo) return inside!.socket()
  if (!FILE) return new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`)
  const ws = new WebSocket(`${server().replace(/^http/, 'ws')}/ws`, [`wp.${await token()}`])
  // If the server has forgotten us, the next try asks for a new pass.
  ws.addEventListener('error', () => { pass = null })
  return ws
}

/** Where invite links should point. "localhost" means nothing on a friend's computer, so the server offers its network address. */
let shared: Promise<string> | null = null
export const shareOrigin = () => shared ??= (async () => {
  if (!/^(localhost|127\.|\[::1\])/.test(serverName())) return server()
  try { return ((await (await api('/api/address')).json()) as { origin: string | null }).origin ?? server() } catch { shared = null; return server() }
})()

/** Whether the chosen server answers. Null until the first try. Only the single-file copy needs to ask. */
export let linked: boolean | null = null
export async function checkLink() {
  if (!FILE) return
  const at = server()
  const ok = !!at && await fetch(`${at}/api/health`, { signal: AbortSignal.timeout(4000) }).then(r => r.ok, () => false)
  if (at !== server() || ok === linked) return
  linked = ok
  dispatchEvent(new Event('wp-link'))
}
if (FILE) {
  void checkLink()
  setInterval(() => { if (!document.hidden) void checkLink() }, 10000)
}

export function serverBox() {
  const input = h('input', { type: 'text', value: server(), 'aria-label': 'Server address', autocomplete: 'off', spellcheck: 'false' })
  const note = h('p', { role: 'alert', hidden: true })
  const ok = h('button', { type: 'submit', class: 'btn main' }, 'OK')
  const d = modal('Server', 'small', h('form', { class: 'stack', onsubmit: async (e: Event) => {
    e.preventDefault()
    const at = tidyServer(input.value)
    note.hidden = false
    if (!at) { note.textContent = 'That isn’t an address. Try something like http://localhost:3000.'; return }
    note.textContent = 'Trying...'
    ok.disabled = true
    const fine = await fetch(`${at}/api/health`, { signal: AbortSignal.timeout(5000) }).then(r => r.ok, () => false)
    ok.disabled = false
    if (!fine) { note.textContent = 'No Acari Paint server answered there. Check that it’s running.'; return }
    store.set('server', at)
    pass = shared = null
    linked = null
    d.close()
    void checkLink()
  } }, h('p', null, 'Rooms, chat, games and the Plaza run on this server. Your own drawings don’t need it.'), input, note, h('div', { class: 'row ends' }, ok, h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel'))))
  input.select()
}
export const serverCommand: Command[] = FILE ? [{ name: 'Server...', run: serverBox }] : []
export const unreachable = () => !server() ? 'That needs a server, and this website doesn’t have one yet. Paint, the games and My Own Plaza work without it.' : `Can’t reach the server at ${serverName()}. Start it, or choose another under File, Server.`
