import { fill, h, modal, toast } from './dom.ts'
import { type Fit, type Paper, currentTheme, onTheme, openPicker, paper, papers, screenPicker, wallNow } from './theme.ts'
import { paintPicture, paintWall } from './wall.ts'
import { u } from './unit.ts'

/** Hangs a picture on the desktop. It's kept small enough to load at once. */
export async function setPicture(from: HTMLCanvasElement | ImageBitmap, fit: Fit) {
  const k = Math.min(1, 1600 / Math.max(from.width, from.height)), c = h('canvas', { width: Math.max(1, Math.round(from.width * k)), height: Math.max(1, Math.round(from.height * k)) }), x = c.getContext('2d')!
  x.imageSmoothingQuality = 'high'
  x.drawImage(from, 0, 0, c.width, c.height)
  const b = await new Promise<Blob | null>(ok => c.toBlob(ok, 'image/webp', 0.92))
  try { if (!b) throw new Error('empty'); await paper.hang(b, fit); toast('That’s your wallpaper now.', ['Undo', () => paper.back()]) } catch { toast('That picture couldn’t be saved as wallpaper. The device may be out of space.') }
}

/** Display Properties: pick a wallpaper and see it on a little monitor first. */
export function openDisplay() {
  if (document.querySelector('.display')) return
  let now: Paper = paper.now, fresh: { blob: Blob; image: ImageBitmap } | null = null
  const screen = h('canvas', { 'aria-hidden': 'true' }), list = h('div', { class: 'papers', role: 'listbox', 'aria-label': 'Wallpaper', tabindex: '0' }), fits = h('div', { class: 'choices', role: 'group', 'aria-label': 'Picture position' })
  const image = () => fresh?.image ?? paper.image
  const rows = (): [Paper['kind'], string][] => [['none', 'None'], ['scheme', `Match ${currentTheme()}`], ...(image() ? [['picture', 'My picture'] as [Paper['kind'], string]] : []), ...papers]
  function show() {
    const W = 152, H = 112
    if (now.kind === 'picture' && image()) paintPicture(screen, image()!, W, H, now.fit, wallNow({ kind: 'none', fit: 'tile' }), W / innerWidth)
    else paintWall(screen, wallNow(now), W, H, 1)
    fill(list, rows().map(([k, n]) => h('div', { role: 'option', 'aria-selected': String(k === now.kind), onclick: () => { now = { ...now, kind: k }; show(); list.focus() } }, n)))
    list.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
    fill(fits, ([['tile', 'Tile'], ['center', 'Center'], ['fill', 'Stretch']] as [Fit, string][]).map(([f, n]) => h('button', { type: 'button', 'aria-pressed': String(now.fit === f), disabled: now.kind !== 'picture', onclick: () => { now = { ...now, fit: f }; show() } }, n)))
  }
  list.addEventListener('keydown', e => {
    const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!d) return
    e.preventDefault()
    const l = rows(), at = l.findIndex(r => r[0] === now.kind)
    now = { ...now, kind: l[Math.max(0, Math.min(l.length - 1, at + d))][0] }
    show()
  })
  const browse = () => { const i = h('input', { type: 'file', accept: 'image/*' }); i.onchange = async () => { const f = i.files?.[0]; if (!f) return; try { const b = await createImageBitmap(f), k = Math.min(1, 1600 / Math.max(b.width, b.height)), c = h('canvas', { width: Math.max(1, Math.round(b.width * k)), height: Math.max(1, Math.round(b.height * k)) }); c.getContext('2d')!.drawImage(b, 0, 0, c.width, c.height); b.close(); const blob = await new Promise<Blob>((ok, no) => c.toBlob(v => v ? ok(v) : no(new Error()), 'image/webp', 0.92)); fresh = { blob, image: await createImageBitmap(blob) }; now = { kind: 'picture', fit: now.fit }; show() } catch { toast('That file isn’t a picture this browser can open.') } }; i.click() }
  const apply = async () => { try { if (fresh && now.kind === 'picture') { await paper.hang(fresh.blob, now.fit); fresh = null } else paper.now = now } catch { toast('That picture couldn’t be saved as wallpaper. The device may be out of space.') } }
  const btn = (t: string, run: () => void, main = false) => h('button', { type: 'button', class: main ? 'btn main' : 'btn', onclick: run }, t)
  const d = modal('Display Properties', 'small display', h('div', { class: 'monitor', style: `--k:${u}` }, screen), h('p', { class: 'bold' }, 'Wallpaper'), h('div', { class: 'row top' }, list, h('div', { class: 'stack side3' }, btn('Picture...', browse), btn('Colors...', openPicker))), h('p', null, 'Picture position'), fits,
    screenPicker(), h('div', { class: 'row ends', style: 'margin-top:12px' }, btn('OK', () => { void apply(); d.close() }, true), btn('Cancel', () => d.close()), btn('Apply', () => void apply())))
  const off = onTheme(show)
  d.addEventListener('close', off)
  show()
}
