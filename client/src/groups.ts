import { say } from './manner.ts'
import { COLOR_NAMES, PALETTE, prettyCode } from '../../shared/constants.ts'
import { type Alert, type Area, type GroupInfo, type GroupList, GROUP_COLORS, MAX_CLAIMS, MAX_CLAIM_SIDE, MAX_GROUP_NAME } from '../../shared/groups.ts'
import type { Board } from './board.ts'
import { copy, count, fill, h, modal, store, toast } from './dom.ts'
import { cue } from './feel.ts'
import { api } from './link.ts'
import { FILE, go, here } from './router.ts'
import { u } from './unit.ts'

export let known: GroupList = { groups: [], mine: null }
const changed = () => dispatchEvent(new Event('wp-groups'))
const mine = () => known.groups.find(g => g.id === known.mine?.id)

export async function refresh() {
  const r = await api('/api/groups')
  if (!r.ok) throw new Error(String(r.status))
  known = await r.json() as GroupList
  if (known.mine) { if (store.get('group') !== known.mine.id) { store.set('group', known.mine.id); store.set('group-seen', String(known.mine.seq)) } watchOver() }
  else store.set('group', '')
  changed()
}
/** Asks for a change. Says why if it can't be done. */
async function act(b: object): Promise<string> {
  try {
    const r = await api('/api/groups', { method: 'POST', body: JSON.stringify(b) }), a = await r.json() as { why?: string }
    if (!r.ok) return a.why ?? 'That didn’t work. Try again in a moment.'
    await refresh()
    return ''
  } catch { return 'The server can’t be reached right now.' }
}

// ---- Alerts, on whatever screen you're on
let timer = 0
const EVERY = 20000
export function watchOver() {
  if (timer || !store.get('group')) return
  timer = window.setInterval(() => void check(), EVERY)
}
export const mayNotify = () => store.get('group-notify') === 'on' && 'Notification' in window && Notification.permission === 'granted'
async function check() {
  if (!store.get('group')) { clearInterval(timer); timer = 0; return }
  try {
    const r = await api(`/api/groups/alerts/${Number(store.get('group-seen')) || 0}`)
    if (r.status === 404) { store.set('group', ''); return }
    if (!r.ok) return
    const { seq, alerts } = await r.json() as { seq: number; alerts: Alert[] }
    // Another tab may have shown these already.
    if (seq <= Number(store.get('group-seen'))) return
    store.set('group-seen', String(seq))
    if (alerts.length) tell(alerts)
  } catch { /* offline: next time */ }
}
/** Goes to a spot on the Plaza from anywhere. */
export function visit(x: number, y: number) {
  store.set('spot', `${x},${y}`)
  if (here() === '/plaza') dispatchEvent(new CustomEvent('wp-look', { detail: [x, y] }))
  else go('/plaza')
}
export function summary(l: Alert[]) {
  const n = l.reduce((a, b) => a + b.n, 0), over = l.reduce((a, b) => a + b.over, 0)
  return over ? `Someone painted over ${count(over, 'pixel')} in your area.` : `Someone added ${count(n, 'pixel')} to your area.`
}
function tell(l: Alert[]) {
  const last = [...l].reverse().find(a => a.over) ?? l[l.length - 1], text = summary(l), name = store.get('group-name') || 'The Plaza'
  // Said when you can see it, not to an empty chair.
  const say = () => { if (document.hidden) return; document.removeEventListener('visibilitychange', say); toast(text, ['Show me', () => visit(last.x, last.y)]) }
  document.addEventListener('visibilitychange', say)
  say()
  cue('close')
  if (!mayNotify() || (!document.hidden && document.hasFocus())) return
  const o = { body: text, tag: 'wp-territory', icon: FILE ? undefined : '/icon-192.png', data: { x: last.x, y: last.y } }
  try { const n = new Notification(name, o); n.onclick = () => { focus(); n.close(); visit(last.x, last.y) } }
  // Phones only allow it through the service worker.
  catch { void navigator.serviceWorker?.ready.then(r => r.showNotification(name, o)).catch(() => {}) }
}
navigator.serviceWorker?.addEventListener('message', e => { const d = e.data as { look?: { x: number; y: number } }; if (d?.look) visit(d.look.x, d.look.y) })

// ---- On the Plaza
export const showing = () => store.get('territory') !== 'off'
export function drawClaims(ctx: CanvasRenderingContext2D, b: Board) {
  if (!showing()) return
  ctx.save()
  ctx.font = `${12 * u}px W95FA, Tahoma, sans-serif`
  ctx.lineWidth = 2 * u
  for (const g of known.groups) for (const c of g.claims) {
    const [x, y] = b.toScreen(c.x0, c.y0), [r, t] = b.toScreen(c.x1 + 1, c.y1 + 1)
    if (r < 0 || t < 0 || x > b.view.w || y > b.view.h) continue
    ctx.strokeStyle = PALETTE[g.color]
    ctx.setLineDash(g.id === known.mine?.id ? [] : [6 * u, 3 * u])
    ctx.strokeRect(x - u, y - u, r - x + 2 * u, t - y + 2 * u)
    const w = ctx.measureText(g.name).width
    if (r - x < 40 * u) continue
    ctx.fillStyle = PALETTE[g.color]
    ctx.fillRect(x - 2 * u, y - 17 * u, w + 8 * u, 16 * u)
    ctx.fillStyle = [48, 9, 8, 15].includes(g.color) ? '#000' : '#fff'
    ctx.fillText(g.name, x + 2 * u, y - 5 * u)
  }
  ctx.restore()
}
/** Tries to take an area. */
export async function claim(a: Area) {
  const why = await act({ do: 'claim', ...a })
  toast(why || 'This area is yours to look after. You’ll hear if anyone else paints here.')
  cue(why ? 'no' : 'place')
}

export function groupBox(pick: () => void) {
  const body = h('div', { class: 'stack' }), d = modal('Groups', 'groups', body)
  let said = ''
  const run = async (b: object) => { said = await act(b); if (said) cue('no'); paint() }
  function paint() {
    const g = mine(), problem = said && h('p', { class: 'wrong', role: 'alert' }, said)
    if (g) { store.set('group-name', g.name); fill(body, problem, inside(g)) }
    else fill(body, problem, outside())
  }
  function outside() {
    let color = GROUP_COLORS[Math.floor(Math.random() * GROUP_COLORS.length)]
    const name = h('input', { type: 'text', maxlength: String(MAX_GROUP_NAME), required: true, 'aria-label': 'Group name' }), code = h('input', { type: 'text', maxlength: '12', autocomplete: 'off', required: true, 'aria-label': 'Group code', placeholder: 'ABCD-EFGH' })
    const inks = h('div', { class: 'inks', role: 'group', 'aria-label': 'Color' }, GROUP_COLORS.map(c => h('button', { type: 'button', style: `background:${PALETTE[c]}`, title: COLOR_NAMES[c], 'aria-label': COLOR_NAMES[c], 'aria-pressed': String(c === color), onclick: (e: Event) => { color = c; inks.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))) } })))
    const form = (label: string, ok: string, go: () => void, ...kids: (HTMLElement | string)[]) => h('fieldset', null, h('legend', null, label), h('form', { class: 'stack', onsubmit: (e: Event) => { e.preventDefault(); go() } }, ...kids, h('div', { class: 'row ends' }, h('button', { type: 'submit', class: 'btn' }, ok))))
    return [h('p', null, 'A group marks out areas of the Plaza and hears when anyone else paints there. Marking an area doesn’t lock it: the Plaza stays open to everyone.'),
      form('Start a group', 'Start', () => void run({ do: 'make', name: name.value, color }), name, inks), form('Join a group', 'Join', () => void run({ do: 'join', code: code.value }), code), others()]
  }
  const others = () => { const l = known.groups.filter(g => g.id !== known.mine?.id); return l.length > 0 && h('fieldset', null, h('legend', null, 'Groups on the Plaza'), h('ul', { class: 'grouplist' }, l.slice(0, 60).map(g => h('li', null, chip(g), h('span', null, g.name), h('small', { class: 'muted' }, count(g.members, 'person', 'people')), g.claims[0] && h('button', { type: 'button', class: 'btn', onclick: () => { d.close(); visit(g.claims[0].x0, g.claims[0].y0) } }, 'Visit'))))) }
  const chip = (g: GroupInfo) => h('i', { class: 'chip', style: `background:${PALETTE[g.color]}` })
  function inside(g: GroupInfo) {
    const code = prettyCode(known.mine!.code), can = 'Notification' in window
    const notify = h('input', { type: 'checkbox', checked: mayNotify(), disabled: !can, onchange: async () => {
      if (!notify.checked) return store.set('group-notify', 'off')
      const ok = Notification.permission === 'granted' || await Notification.requestPermission() === 'granted'
      store.set('group-notify', ok ? 'on' : 'off')
      notify.checked = ok
      if (!ok) { said = 'Your browser is blocking notifications for this page. You can allow them in its site settings.'; paint() }
    } })
    return [h('div', { class: 'row' }, chip(g), h('h2', null, g.name), h('span', { class: 'muted' }, count(g.members, 'person', 'people'))),
      h('div', { class: 'row' }, h('span', null, 'Code to join: ', h('b', { class: 'mono' }, code)), h('button', { type: 'button', class: 'btn', onclick: async () => { await copy(code); toast(`${say('copied')} Anyone with the code can join.`) } }, 'Copy')),
      h('fieldset', null, h('legend', null, 'Your areas'), g.claims.length ? h('ul', { class: 'grouplist' }, g.claims.map(c => h('li', null, h('span', { class: 'mono' }, `${c.x0}, ${c.y0}`), h('small', { class: 'muted' }, `${c.x1 - c.x0 + 1}x${c.y1 - c.y0 + 1}`), h('button', { type: 'button', class: 'btn', onclick: () => { d.close(); visit(Math.round((c.x0 + c.x1) / 2), Math.round((c.y0 + c.y1) / 2)) } }, 'Go'), h('button', { type: 'button', class: 'btn', onclick: () => void run({ do: 'drop', claim: c.id }) }, 'Give up')))) : h('p', { class: 'muted' }, 'None yet.'),
        h('div', { class: 'row ends' }, h('button', { type: 'button', class: 'btn main', disabled: g.claims.length >= MAX_CLAIMS, title: `Up to ${MAX_CLAIMS} areas, ${MAX_CLAIM_SIDE} pixels each way`, onclick: () => { d.close(); pick() } }, 'Mark an area...'))),
      h('label', { class: 'row tick' }, notify, 'Notify me when someone else paints there'),
      h('p', { class: 'muted' }, can ? 'Works while Acari Paint is open somewhere, even in a background tab. Anything that happens while it’s closed is waiting when you come back.' : 'This browser can’t show notifications. You’ll see a message here instead.'),
      others(), h('div', { class: 'row ends' }, h('button', { type: 'button', class: 'btn', onclick: () => void run({ do: 'leave' }) }, 'Leave group'))]
  }
  addEventListener('wp-groups', paint)
  d.addEventListener('close', () => removeEventListener('wp-groups', paint))
  paint()
  refresh().catch(() => { said = 'The server can’t be reached right now.'; paint() })
}
/** Looks once at the start for anything missed, then keeps watch. */
export function minding() { if (store.get('group')) { setTimeout(() => void check(), 2500); watchOver() } }
