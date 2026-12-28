import { drip } from './drip.ts'
import { h, store } from './dom.ts'
import { calm, cue } from './feel.ts'
import { FILE } from './router.ts'
import { say, scheme } from './manner.ts'
import { sprite } from './sprites.ts'
import { currentTheme } from './theme.ts'
import { BRUSHES } from '../../shared/art/brushes.ts'

export const booting = { get on() { return store.get('boot') !== 'off' }, set on(v: boolean) { store.set('boot', v ? 'on' : 'off') } }

/** The computer starts up: the black screen that counts things, then the picture with the bar. Any key or click skips it. */
export function boot(): Promise<void> {
  if (!booting.on) return Promise.resolve()
  return new Promise(ok => {
    const s = scheme(), mac = s.voice === 'mac', timers: number[] = [], later = (ms: number, f: () => void) => { timers.push(window.setTimeout(f, ms)) }
    const face = h('span', { class: 'bootart', 'aria-hidden': 'true' }), line = h('p', { class: 'bootline' }, say('load')), post = h('pre', { class: 'post' })
    if (s.voice === 'win' || mac) face.append(drip('happy', 150)); else face.innerHTML = sprite(s.art)
    const splash = h('div', { class: 'splash' }, face, h('p', { class: 'bootname' }, mac ? 'Welcome to Acari Paint' : ['Acari', h('b', null, 'Paint')]), h('p', { class: 'boottag' }, mac ? '' : s.tag), h('div', { class: 'bootbar' }, h('i')), line)
    const el = document.body.appendChild(h('div', { class: `boot${mac ? ' mac' : ''}`, role: 'status', 'aria-label': 'Acari Paint is starting' }, post, splash, h('p', { class: 'skip' }, 'Press any key to skip')))
    let over = false
    const end = (skipped = false) => {
      if (over) return
      over = true
      timers.forEach(clearTimeout)
      removeEventListener('keydown', key, true)
      el.remove()
      if (skipped) cue('join')
      ok()
    }
    const key = (e: KeyboardEvent) => { if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return; e.preventDefault(); e.stopPropagation(); end(true) }
    addEventListener('keydown', key, true)
    el.addEventListener('click', () => end(true))
    const pictures = () => { el.dataset.at = 'splash'; later(900, () => { line.textContent = s.boot[0] }); later(1800, () => { line.textContent = s.boot[1] }); later(2900, () => end()) }
    if (mac || calm()) return pictures()
    const rows = ['Acari Modular BIOS v4.51PG', `Copyright (C) 1984-98, Acari Paint`, '', `Display adapter ... ${innerWidth}x${innerHeight}`, `Brushes ........... ${BRUSHES.length} found`, `Color scheme ...... ${currentTheme()}`, `Network ........... ${FILE && !navigator.onLine ? 'none' : navigator.onLine ? 'OK' : 'not responding'}`, '', 'Starting Acari Paint...']
    rows.forEach((r, i) => later(120 + i * 110, () => { post.textContent += `${r}\n` }))
    later(1500, pictures)
  })
}
