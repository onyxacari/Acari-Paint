import { oops, say, quip } from './manner.ts'
import { chatlog } from './chatlog.ts'
import { closeMini, mini, refit, win } from './desk.ts'
import { download, fill, h, store, toast } from './dom.ts'
import { calm, cue, senses } from './feel.ts'
import { LEVELS, type Level, Mines } from './mines.ts'
import { type Item, dropMenu } from './menubar.ts'
import { music, TRACKS } from './tune.ts'

/** A one-button menu for a small window. */
export function menuButton(name: string, items: () => Item[]) {
  const b: HTMLButtonElement = h('button', { type: 'button', role: 'menuitem', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => dropMenu(b, items()) }, h('u', null, name[0]), name.slice(1))
  return h('nav', { class: 'menubar', role: 'menubar', 'aria-label': `${name} menu` }, b)
}

// ---- Minesweeper
export function minesweeper() {
  mini('mines', () => {
    let level = (store.get('mines') ?? 'Beginner') as Level, m!: Mines, cells: HTMLButtonElement[] = [], began = 0, spent = 0, tick = 0
    if (!(level in LEVELS)) level = 'Beginner'
    const field = h('div', { class: 'field', role: 'grid', 'aria-label': 'Minefield' }), left = h('output', { class: 'led', 'aria-label': 'Mines left' }), time = h('output', { class: 'led', 'aria-label': 'Seconds' })
    const face = h('button', { type: 'button', class: 'btn smiley', 'aria-label': 'New game', title: 'New game', onclick: () => deal() })
    const led = (n: number) => n < 0 ? `-${String(-n).padStart(2, '0')}` : String(Math.min(999, n)).padStart(3, '0')
    const best = (l: Level) => Number(store.get(`mines-${l}`)) || 0
    const secs = (n: number) => `${n} ${n === 1 ? 'second' : 'seconds'}`
    const count = () => { spent = Math.floor((Date.now() - began) / 1000); time.textContent = led(spent) }
    function deal() {
      const [w, H, n] = LEVELS[level]
      clearInterval(tick)
      m = new Mines(w, H, n)
      spent = 0
      cells = [...m.mine.keys()].map(i => h('button', { type: 'button', tabindex: i ? '-1' : '0', 'data-i': i }))
      field.style.gridTemplateColumns = `repeat(${w}, var(--cell))`
      field.style.setProperty('--w', String(w))
      fill(field, cells)
      time.textContent = led(0)
      paint()
    }
    function paint() {
      const lost = m.state === 'lost'
      cells.forEach((b, i) => {
        const open = m.shown[i], bomb = lost && m.mine[i] && !m.flag[i], wrong = lost && m.flag[i] && !m.mine[i]
        b.className = open ? `o n${m.near[i]}` : bomb ? `o bomb${i === m.hit ? ' hit' : ''}` : wrong ? 'o bomb wrong' : m.flag[i] ? 'flagged' : ''
        b.textContent = open && m.near[i] ? String(m.near[i]) : ''
        b.setAttribute('aria-label', `Row ${Math.floor(i / m.w) + 1}, column ${i % m.w + 1}: ${open ? m.near[i] || 'clear' : bomb ? 'mine' : m.flag[i] ? 'flag' : 'covered'}`)
      })
      left.textContent = led(m.left)
      face.dataset.mood = m.state
    }
    function after(was: Mines['state']) {
      if (was === 'ready' && m.state !== 'ready') { began = Date.now(); tick = window.setInterval(() => { if (!field.isConnected) return clearInterval(tick); count() }, 1000) }
      if (m.over && was !== m.state) {
        clearInterval(tick); count()
        cue(m.state === 'won' ? 'win' : 'no')
        const t = Math.max(1, spent)
        if (m.state === 'won') { const record = !best(level) || t < best(level); if (record) store.set(`mines-${level}`, String(t)); toast(`${quip('mines')} ${level}, ${secs(t)}. ${record ? quip('best') : `Your best is ${secs(best(level))}.`}`) }
      }
      paint()
    }
    const at = (e: Event) => { const b = (e.target as Element).closest<HTMLElement>('[data-i]'); return b ? Number(b.dataset.i) : -1 }
    const flag = (i: number) => { if (i < 0 || m.over) return; m.mark(i); cue('tap'); paint() }
    let hold = 0, held = false, flagging = false
    const flags: HTMLButtonElement = h('button', { type: 'button', class: 'btn flags', 'aria-pressed': 'false', onclick: () => { flagging = !flagging; flags.setAttribute('aria-pressed', String(flagging)) } }, 'Tap to Flag')
    field.addEventListener('click', e => { const i = at(e); if (held) { held = false; return } if (flagging) return flag(i); if (i >= 0) { const was = m.state; m.open(i); after(was) } })
    field.addEventListener('contextmenu', e => { e.preventDefault(); if ((e as PointerEvent).pointerType !== 'touch') flag(at(e)) })
    // On a touch screen, holding a square flags it.
    field.addEventListener('pointerdown', e => { held = false; clearTimeout(hold); if (e.pointerType === 'mouse') { if (!e.button) face.dataset.mood = m.over ? m.state : 'wow'; return } const i = at(e); hold = window.setTimeout(() => { held = true; flag(i) }, 320) })
    for (const t of ['pointerup', 'pointercancel', 'pointerleave'] as const) field.addEventListener(t, () => { clearTimeout(hold); face.dataset.mood = m.state })
    field.addEventListener('keydown', e => {
      const i = at(e), step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -m.w, ArrowDown: m.w }[e.key]
      if (step) { e.preventDefault(); const to = i + step; if (to >= 0 && to < cells.length && !(Math.abs(step) === 1 && Math.floor(to / m.w) !== Math.floor(i / m.w))) { cells[i].tabIndex = -1; cells[to].tabIndex = 0; cells[to].focus() } }
      else if (e.key.toLowerCase() === 'f') { e.preventDefault(); flag(i) }
    })
    const w: HTMLElement = win({ title: 'Minesweeper', cls: 'mines', pic: 'mine', close: () => { clearInterval(tick); closeMini('mines') },
      menu: menuButton('Game', () => [{ name: 'New', run: deal }, null, ...(Object.keys(LEVELS) as Level[]).map(l => ({ name: best(l) ? `${l}, best ${best(l)}s` : l, on: l === level, run: () => { level = l; store.set('mines', l); deal(); refit(w) } }))]) },
      h('div', { class: 'scores' }, left, face, time), h('div', { class: 'plot' }, field), flags)
    deal()
    return w
  })
}

// ---- The music player
export function player() {
  mini('amp', () => {
    const screen = h('canvas', { width: 76, height: 18, 'aria-hidden': 'true' }), clock = h('span', { class: 'at' }), name = h('span', { class: 'song' }), data = new Uint8Array(64), peaks = new Float32Array(19)
    const press = (label: string, cls: string, run: () => void) => h('button', { type: 'button', class: `btn ${cls}`, 'aria-label': label, title: label, onclick: run }, h('i'))
    const go = press('Play', 'go', () => { if (!senses.sound) { senses.sound = true; toast(say('sound')) } music.on = true; music.check() })
    const list = h('ol', { class: 'tracks' }), loud = h('input', { type: 'range', min: '0', max: '100', value: String(senses.volume), 'aria-label': 'Volume', oninput: () => { senses.volume = +loud.value } }), tone = h('input', { type: 'range', min: '0', max: '100', value: String(music.tone), 'aria-label': 'Tone', oninput: () => { music.tone = +tone.value } })
    const dust = h('input', { type: 'checkbox', checked: music.crackle, onchange: () => { music.crackle = dust.checked } })
    const start = (i: number) => { music.pick(i); go.click() }
    function paint() {
      name.textContent = `${music.track + 1}. ${TRACKS[music.track].name}  ·  ${TRACKS[music.track].bpm} bpm`
      go.setAttribute('aria-pressed', String(music.on))
      fill(list, TRACKS.map((t, i) => h('li', null, h('button', { type: 'button', 'aria-pressed': String(i === music.track), onclick: () => start(i) }, `${i + 1}. ${t.name}`))))
    }
    function draw() {
      const x = screen.getContext('2d')!, t = Math.floor(music.time)
      clock.textContent = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
      music.levels(data)
      x.fillStyle = '#000'; x.fillRect(0, 0, 76, 18)
      for (let i = 0; i < 19; i++) {
        const v = Math.round(data[1 + Math.floor((i / 19) ** 1.5 * 40)] / 255 * 18)
        for (let y = 0; y < v; y++) { x.fillStyle = y > 13 ? '#f33' : y > 8 ? '#fd3' : '#2c2'; if (y % 2 === 0) x.fillRect(i * 4, 17 - y, 3, 1) }
        peaks[i] = Math.max(v, peaks[i] - 0.5)
        if (peaks[i] > 1) { x.fillStyle = '#bcc'; x.fillRect(i * 4, 17 - Math.round(peaks[i]), 3, 1) }
      }
    }
    const run = window.setInterval(() => { if (w.isConnected && !w.classList.contains('min')) draw() }, calm() ? 500 : 60)
    addEventListener('wp-music', paint)
    const w = win({ title: 'Drip Amp', cls: 'amp', pic: 'note', close: () => { clearInterval(run); removeEventListener('wp-music', paint); music.stop(); closeMini('amp') } },
      h('div', { class: 'lcd' }, h('div', null, clock, screen), h('div', { class: 'ticker' }, name)),
      h('div', { class: 'keys' }, press('Previous', 'prev', () => start(music.track - 1)), go, press('Pause', 'pause', () => { music.on = false }), press('Stop', 'stop', () => { music.stop(); draw() }), press('Next', 'next', () => start(music.track + 1))),
      h('label', { class: 'dial' }, 'Volume', loud), h('label', { class: 'dial' }, 'Tone', tone), h('label', { class: 'row tick' }, dust, 'Vinyl crackle'), list)
    paint(); draw()
    return w
  })
}

// ---- Notepad: your own notes, and the chat of the room you're in
export function notepad(chat = false) {
  mini('notes', () => {
    let showing = chat || !!chatlog.send ? 'chat' : 'notes', wrap = true
    const page = h('textarea', { class: 'page', spellcheck: 'false', 'aria-label': 'Notes', value: store.get('notes') ?? '', oninput: () => store.set('notes', page.value) })
    page.value = store.get('notes') ?? ''
    const log = h('textarea', { class: 'page', readonly: true, 'aria-label': 'Room chat' }), say = h('input', { type: 'text', maxlength: '120', autocomplete: 'off', placeholder: 'Say something', 'aria-label': 'Message' })
    const talk = h('form', { class: 'talk', onsubmit: (e: Event) => { e.preventDefault(); const t = say.value.trim(); if (t && chatlog.send) { chatlog.send(t); say.value = '' } } }, say, h('button', { type: 'submit', class: 'btn' }, 'Send'))
    const tabs = h('div', { class: 'tabs', role: 'tablist' }), body = h('div', { class: 'sheet' })
    const tab = (k: string, n: string) => h('button', { type: 'button', role: 'tab', class: 'tab', 'aria-selected': String(k === showing), onclick: () => { showing = k; paint() } }, n)
    function hear() {
      const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 40
      log.value = chatlog.lines.join('\n') || (chatlog.send ? 'Nothing has been said yet.' : 'Join a room to see its chat here.')
      if (stick) log.scrollTop = log.scrollHeight
      talk.hidden = !chatlog.send
    }
    function paint() {
      fill(tabs, tab('notes', 'My notes'), tab('chat', chatlog.code ? `Room ${chatlog.code}` : 'Room chat'))
      if (showing === 'notes') fill(body, page); else { fill(body, log, talk); hear(); log.scrollTop = log.scrollHeight }
      for (const p of [page, log]) p.style.whiteSpace = wrap ? 'pre-wrap' : 'pre'
    }
    const text = () => showing === 'notes' ? page.value : chatlog.lines.join('\r\n')
    const open = () => { const i = h('input', { type: 'file', accept: '.txt,.md,text/plain' }); i.onchange = async () => { const f = i.files?.[0]; if (!f) return; if (f.size > 1e6) return void toast(oops('That file is too long for Notepad.')); const was = page.value; showing = 'notes'; paint(); page.value = await f.text(); store.set('notes', page.value); if (was.trim()) toast(`Opened ${f.name}.`, ['Undo', () => { page.value = was; store.set('notes', was) }]) }; i.click() }
    const clear = () => { const was = page.value; showing = 'notes'; paint(); page.value = ''; store.set('notes', ''); page.focus(); if (was.trim()) toast('Started a new page.', ['Undo', () => { page.value = was; store.set('notes', was) }]) }
    const heard = () => { if (showing === 'chat') hear(); const t = tabs.lastElementChild; if (t && chatlog.code) t.textContent = `Room ${chatlog.code}` }
    addEventListener('wp-chat', heard)
    const w = win({ title: 'Notepad', cls: 'notepad', pic: 'notes', close: () => { removeEventListener('wp-chat', heard); closeMini('notes') },
      menu: menuButton('File', () => [{ name: 'New', run: clear }, { name: 'Open...', run: open }, { name: 'Save As...', off: !text().trim(), run: () => download(new Blob([text()], { type: 'text/plain' }), showing === 'notes' ? 'notes.txt' : `room-${chatlog.code}-chat.txt`) }, null, { name: 'Time/Date', off: showing !== 'notes', run: () => { page.setRangeText(new Date().toLocaleString(), page.selectionStart, page.selectionEnd, 'end'); store.set('notes', page.value); page.focus() } }, { name: 'Word Wrap', on: wrap, run: () => { wrap = !wrap; paint() } }]) }, tabs, body)
    paint()
    return w
  })
}
