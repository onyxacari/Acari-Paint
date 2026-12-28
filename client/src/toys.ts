import { closeMini, mini, refit, win } from './desk.ts'
import { type Child, fill, h, store } from './dom.ts'
import { calm, cue, senses, speaker } from './feel.ts'
import { lights, message, stickers } from './layer.ts'
import { scheme, wearing } from './manner.ts'
import type { Scheme } from './schemes.ts'
import { type Sprite, SPRITES, sprite } from './sprites.ts'

/** Each color scheme brings one little program of its own. These are the kinds there are. */
interface Part { body: Child[]; end?: () => void }
type Of<K extends Scheme['toy']['is']> = Extract<Scheme['toy'], { is: K }>
const btn = (t: string, run: () => void, main = false) => h('button', { type: 'button', class: main ? 'btn main' : 'btn', onclick: run }, t)
const pic = (s: Sprite, cls = '') => { const e = h('span', { class: `sprite ${cls}`, 'aria-hidden': 'true' }); e.innerHTML = sprite(s); return e }
const saved = <T>(key: string, otherwise: T): T => { try { return JSON.parse(store.get(`${key}.${wearing()}`) ?? 'null') as T ?? otherwise } catch { return otherwise } }
const save = (key: string, v: unknown) => store.set(`${key}.${wearing()}`, JSON.stringify(v))
/** The scheme's real colors, for drawing on a canvas. */
const paint = () => { const c = getComputedStyle(document.documentElement); return { a: c.getPropertyValue('--accent').trim(), b: c.getPropertyValue('--a2').trim(), c: c.getPropertyValue('--a3').trim(), k: '#000', w: '#fff' } as Record<string, string> }
const stampOn = (x: CanvasRenderingContext2D, s: Sprite, X: number, Y: number, ink: Record<string, string>, flip = false, wide = 1) => SPRITES[s].split('/').forEach((row, y) => [...row].forEach((ch, i) => { if (ch === '.') return; x.fillStyle = ink[ch]; const at = (flip ? 8 - i : i) - 4.5; x.fillRect(Math.round(X + 4.5 + at * wide), Math.round(Y + y), Math.max(1, Math.ceil(wide)), 1) }))

/** One note. Nothing plays when sounds are off. */
function note(f: number, at: number, len: number, wave: OscillatorType, gain: number, to = f) {
  if (!senses.sound) return
  try {
    const { audio, out } = speaker(), t = audio.currentTime + at, o = audio.createOscillator(), g = audio.createGain()
    o.type = wave; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + len)
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + len)
    o.connect(g).connect(out); o.start(t); o.stop(t + len + 0.02)
  } catch { /* no sound on this device */ }
}
let fuzz: AudioBuffer | null = null
function hush(at: number, len: number, hz: number, gain: number) {
  if (!senses.sound) return
  try {
    const { audio, out } = speaker(), t = audio.currentTime + at
    if (!fuzz) { fuzz = audio.createBuffer(1, audio.sampleRate, audio.sampleRate); const d = fuzz.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1 }
    const n = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain()
    n.buffer = fuzz; n.loop = true; f.type = 'bandpass'; f.frequency.value = hz; f.Q.value = 0.8
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len)
    n.connect(f).connect(g).connect(out); n.start(t); n.stop(t + len + 0.02)
  } catch { /* no sound on this device */ }
}

function dial(): Part {
  const log = h('ul', { class: 'log', 'aria-live': 'polite' }), wire = h('div', { class: 'wire', 'aria-hidden': 'true' }, pic('tv'), h('i'), pic('tv'))
  let timers: number[] = [], up = 0, clock = 0
  const say = (t: string) => { log.append(h('li', null, t)); log.scrollTop = log.scrollHeight }
  const stop = () => { timers.forEach(clearTimeout); timers = []; clearInterval(clock); delete wire.dataset.on }
  const go: HTMLButtonElement = btn('Dial', () => {
    if (go.textContent === 'Hang Up') { stop(); go.textContent = 'Dial'; say('Disconnected.'); cue('shut'); return }
    stop(); log.replaceChildren(); go.textContent = 'Hang Up'
    const later = (ms: number, f: () => void) => { timers.push(window.setTimeout(f, ms)) }
    say('Dialing 555-0198...')
    ;[5, 5, 5, 0, 1, 9, 8].forEach((n, i) => later(300 + i * 130, () => { note([941, 697, 697, 697, 770, 770, 770, 852, 852, 852][n], 0, 0.1, 'sine', 0.04); note([1336, 1209, 1336, 1477, 1209, 1336, 1477, 1209, 1336, 1477][n], 0, 0.1, 'sine', 0.04) }))
    later(1700, () => { say('Ringing...'); note(440, 0, 0.7, 'sine', 0.03); note(480, 0, 0.7, 'sine', 0.03) })
    later(2900, () => { say('Shaking hands...'); wire.dataset.on = 'yes'; note(2100, 0, 0.6, 'sine', 0.03); note(1200, 0.65, 0.25, 'square', 0.012, 2400); note(2250, 0.95, 0.3, 'square', 0.012, 980); hush(1.3, 1.5, 1800, 0.05); hush(1.9, 0.9, 3000, 0.04) })
    later(5900, () => { say('Checking your name and password...') })
    later(6900, () => { say('Connected at 28,800 bps.'); cue('join'); up = Date.now(); say('Time online: 0:00'); const last = log.lastElementChild!; clock = window.setInterval(() => { const s = Math.floor((Date.now() - up) / 1000); last.textContent = `Time online: ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }, 1000) })
  }, true)
  return { body: [wire, log, h('div', { class: 'row ends' }, go), h('p', { class: 'muted' }, 'Only for the noise. Your real connection stays as it is.')], end: stop }
}

function defrag(): Part {
  const W = 30, H = 14, c = h('canvas', { width: W * 5, height: H * 6, class: 'pixels' }), x = c.getContext('2d')!, say = h('p', { role: 'status' }), bar = h('i')
  // 0 free, 1 scattered, 2 in order, 3 can't be moved
  let d: number[] = [], timer = 0
  const cell = (i: number, hot = false) => { x.fillStyle = hot ? '#ff0000' : ['#ffffff', '#00ffff', '#0000a8', '#808080'][d[i]]; x.fillRect(i % W * 5, Math.floor(i / W) * 6, 4, 5) }
  const mess = () => { d = Array.from({ length: W * H }, () => Math.random() < 0.02 ? 3 : Math.random() < 0.62 ? 1 : 0); x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height); d.forEach((_, i) => cell(i)); say.textContent = 'Drive C is in a terrible state.'; bar.style.width = '0' }
  const stop = () => { clearInterval(timer); timer = 0; go.textContent = 'Start' }
  function step() {
    const to = d.findIndex(v => v === 0 || v === 1)
    if (to < 0) return done()
    if (d[to] === 1) { d[to] = 2; cell(to, true); setTimeout(() => cell(to), 90) }
    else { let from = -1; for (let i = d.length - 1; i > to; i--) if (d[i] === 1) { from = i; break } if (from < 0) return done(); d[from] = 0; d[to] = 2; cell(from); cell(to, true); setTimeout(() => cell(to), 90); if (Math.random() < 0.3) hush(0, 0.02, 1400, 0.05) }
    const left = d.filter(v => v === 1).length, all = d.filter(v => v === 1 || v === 2).length, p = Math.round((1 - left / all) * 100)
    say.textContent = `Defragmenting Drive C... ${p}% complete`; bar.style.width = `${p}%`
  }
  function done() { stop(); say.textContent = 'Defragmentation of Drive C is complete.'; bar.style.width = '100%'; cue('win') }
  const go: HTMLButtonElement = btn('Start', () => { if (timer) { stop(); return } if (!d.includes(1)) mess(); go.textContent = 'Pause'; timer = window.setInterval(step, 45) }, true)
  mess()
  return { body: [c, h('div', { class: 'meter', 'aria-hidden': 'true' }, bar), say, h('div', { class: 'row ends' }, go), h('p', { class: 'muted' }, 'For watching. None of your real files are touched.')], end: stop }
}

function talk(t: Of<'talk'>): Part {
  const text = h('textarea', { rows: '4', maxlength: '400', 'aria-label': 'Words to read aloud' }, t.say), can = 'speechSynthesis' in window
  const go = btn('Speak', () => { speechSynthesis.cancel(); if (!senses.sound) return; const s = new SpeechSynthesisUtterance(text.value); s.pitch = t.pitch; s.rate = t.rate; s.volume = Math.min(1, senses.volume / 100); speechSynthesis.speak(s) }, true)
  go.disabled = !can
  return { body: [text, h('div', { class: 'row ends' }, btn('Stop', () => { if (can) speechSynthesis.cancel() }), go), !can && h('p', { class: 'muted' }, 'This browser can’t talk.')], end: () => { if (can) speechSynthesis.cancel() } }
}

function sheet(t: Of<'stickers'>): Part {
  const n = h('span', null), count = () => { n.textContent = stickers.count === 1 ? '1 on the desktop' : `${stickers.count} on the desktop` }
  count()
  const grid = h('div', { class: 'sheet' }, t.set.map(s => { const b = h('button', { type: 'button', class: 'btn', 'aria-label': `Stick on: ${s}`, onclick: () => { cue(stickers.add(s) ? 'place' : 'no'); count() } }); b.append(pic(s, 'large')); return b }))
  return { body: [grid, h('p', null, `Press one to stick it on the desktop, then drag it where you want. ${matchMedia('(pointer: coarse)').matches ? 'Hold' : 'Right-click'} to peel it off.`), h('div', { class: 'row ends' }, n, btn('Peel All', () => { stickers.peel(); count(); cue('undo') }))] }
}

function cards(t: Of<'cards'>): Part {
  let i = Math.floor(Math.random() * t.cards.length)
  const text = h('p', { role: 'status' }, t.cards[i])
  return { body: [h('div', { class: 'card' }, pic(scheme().art, 'large'), text), h('div', { class: 'row ends' }, btn(t.again, () => { i = (i + 1) % t.cards.length; text.textContent = t.cards[i]; cue('tool') }, true))] }
}

function beat(t: Of<'beat'>): Part {
  const names = ['Kick', 'Snare', 'Hat', 'Bass'], first = t.steps.split(' ').map(r => [...r].map(c => c === 'x'))
  const kept = saved<boolean[][] | null>('beat', null), on = Array.isArray(kept) && kept.length === 4 && kept.every(r => Array.isArray(r) && r.length === 8) ? kept : first.map(r => [...r])
  const bass = [55, 55, 65.4, 55, 73.4, 55, 82.4, 65.4]
  const hit = [
    () => note(150, 0, 0.16, 'sine', 0.3, 42), () => { hush(0, 0.13, 1900, 0.16); note(190, 0, 0.08, 'triangle', 0.09, 120) }, () => hush(0, 0.035, 8000, 0.09),
    (s: number) => note(bass[s] * 2, 0, 0.17, t.wave, t.wave === 'triangle' || t.wave === 'sine' ? 0.15 : 0.05),
  ]
  let at = -1, timer = 0, bpm = t.bpm
  const pads = on.map((r, y) => r.map((_, s) => { const b = h('button', { type: 'button', class: 'pad', 'aria-label': `${names[y]}, step ${s + 1}`, 'aria-pressed': String(on[y][s]), onclick: () => { on[y][s] = !on[y][s]; b.setAttribute('aria-pressed', String(on[y][s])); if (on[y][s] && !timer) hit[y](s); save('beat', on) } }); return b }))
  const step = () => { at = (at + 1) % 8; pads.forEach((r, y) => r.forEach((b, s) => { b.toggleAttribute('data-now', s === at); if (s === at && on[y][s] && !document.hidden) hit[y](s) })) }
  const stop = () => { clearInterval(timer); timer = 0; at = -1; pads.flat().forEach(b => b.removeAttribute('data-now')); go.textContent = 'Play' }
  const run = () => { clearInterval(timer); timer = window.setInterval(step, 60000 / bpm / 2) }
  const go: HTMLButtonElement = btn('Play', () => { if (timer) return stop(); if (!senses.sound) senses.sound = true; go.textContent = 'Stop'; step(); run() }, true)
  const num = h('output', null, `${bpm} bpm`), speed = h('input', { type: 'range', min: '60', max: '200', value: String(bpm), 'aria-label': 'Speed', oninput: () => { bpm = +speed.value; num.textContent = `${bpm} bpm`; if (timer) run() } })
  const back = () => { first.forEach((r, y) => r.forEach((v, s) => { on[y][s] = v; pads[y][s].setAttribute('aria-pressed', String(v)) })); save('beat', on) }
  return { body: [h('div', { class: 'pads' }, pads.map((r, y) => [h('span', null, names[y]), ...r])), h('label', { class: 'row' }, speed, num), h('div', { class: 'row ends' }, btn('Reset', back), go)], end: stop }
}

const BURN = 600000
function candle(t: Of<'candle'>): Part {
  const c = h('canvas', { width: 60, height: 64, class: 'pixels' }), x = c.getContext('2d')!, left = h('span', { role: 'timer' })
  let spent = 0, lit = 0, timer = 0, beat = 0
  const used = () => Math.min(BURN, spent + (lit ? Date.now() - lit : 0))
  function draw() {
    const ink = paint(), gone = used() / BURN, top = Math.round(18 + gone * 32), f = calm() ? 0 : [0, 1, 0, -1][beat++ % 4]
    x.clearRect(0, 0, 60, 64)
    x.fillStyle = '#000'; x.fillRect(14, 57, 32, 3); x.fillRect(20, 60, 20, 3)
    x.fillStyle = ink.a; x.fillRect(22, top, 16, 57 - top)
    x.fillStyle = 'rgba(255,255,255,.35)'; x.fillRect(24, top, 3, 57 - top)
    x.fillStyle = ink.a; x.fillRect(19, 57 - Math.round(gone * 5), 4, Math.round(gone * 5)); x.fillRect(37, 57 - Math.round(gone * 7), 4, Math.round(gone * 7))
    if (gone < 1) { x.fillStyle = '#000'; x.fillRect(29, top - 4, 2, 4) }
    if (lit) { x.fillStyle = '#ff8a00'; x.fillRect(27 + f, top - 12, 6, 9); x.fillRect(28 + f, top - 15, 4, 3); x.fillStyle = '#ffee66'; x.fillRect(28 + f, top - 9, 4, 5); x.fillRect(29 + f, top - 12, 2, 3) }
    const s = Math.ceil((BURN - used()) / 1000)
    left.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  }
  const out = () => { spent = used(); lit = 0; clearInterval(timer); lights.set(''); go.textContent = 'Light'; draw() }
  const go: HTMLButtonElement = btn('Light', () => {
    if (lit) { hush(0, 0.18, 900, 0.06); return out() }
    if (spent >= BURN) spent = 0
    lit = Date.now(); go.textContent = 'Blow Out'; hush(0, 0.25, 3200, 0.05); lights.set('candle')
    timer = window.setInterval(() => { draw(); if (used() >= BURN) { out(); go.textContent = 'New Candle'; cue('win') } }, 220)
  }, true)
  draw()
  return { body: [h('div', { class: 'wick' }, c), h('p', null, t.note), h('div', { class: 'row ends' }, left, go)], end: () => { clearInterval(timer); lights.set('') } }
}

function tank(t: Of<'tank'>): Part {
  const W = 104, H = 72, c = h('canvas', { width: W, height: H, class: 'pixels tank' }), x = c.getContext('2d')!
  interface Thing { x: number; y: number; v: number; r: number; p: number }
  const make = (y = Math.random() * H): Thing => ({ x: Math.random() * (W - 16) + 8, y, v: 0.2 + Math.random() * 0.5, r: t.kind === 'lava' ? 5 + Math.random() * 8 : 2 + Math.random() * 6, p: Math.random() * 7 })
  let things = Array.from({ length: t.kind === 'fish' ? 5 : t.kind === 'lava' ? 7 : 12 }, () => { const m = make(); if (t.kind === 'fish') { m.y = 8 + Math.random() * (H - 28); if (Math.random() < 0.5) m.v = -m.v } return m }), food: { x: number; y: number }[] = []
  function draw(move = true) {
    const ink = paint()
    x.fillStyle = t.kind === 'fish' ? '#0a4f8f' : '#120a24'; x.fillRect(0, 0, W, H)
    if (t.kind === 'fish') {
      x.fillStyle = '#0d66ad'; for (let i = 0; i < 4; i++) x.fillRect(0, i * 9, W, 5 - i)
      x.fillStyle = '#d9b36a'; x.fillRect(0, H - 6, W, 6)
      x.fillStyle = '#1f8f4d'; for (const X of [12, 16, 80, 84, 88]) for (let i = 0; i < 16 + X % 7; i++) x.fillRect(X + Math.round(Math.sin(i / 3 + things[0].p) * 1.4), H - 6 - i, 2, 1)
      food = food.filter(f => { if (move) f.y += 0.4; x.fillStyle = '#ffcf6b'; x.fillRect(f.x, f.y, 1, 1); return f.y < H - 7 })
      for (const f of things) {
        const near = food[0]
        if (move) { f.p += 0.12; if (near) { f.v = Math.abs(f.v) * Math.sign(near.x - f.x || 1); f.y += Math.sign(near.y - f.y) * 0.5; if (Math.hypot(near.x - f.x, near.y - f.y) < 6) { food.shift(); hush(0, 0.03, 500, 0.05) } } f.x += f.v; f.y += Math.sin(f.p) * 0.1; if (f.x < 5 || f.x > W - 6) { f.v = -f.v; f.x = Math.max(5, Math.min(W - 6, f.x)) } f.y = Math.max(6, Math.min(H - 14, f.y)) }
        stampOn(x, 'fish', f.x - 4, f.y - 4, ink, f.v > 0)
      }
    } else if (t.kind === 'lava') {
      if (move) for (const b of things) { b.p += 0.008; b.y = H / 2 + Math.sin(b.p + b.x) * (H / 2 + 2); b.x += Math.sin(b.p * 1.7) * 0.12 }
      for (let Y = 0; Y < H; Y += 2) for (let X = 0; X < W; X += 2) { let m = Y > H - 7 ? 1 : 0; for (const b of things) m += b.r * b.r / ((X - b.x) ** 2 + (Y - b.y) ** 2 + 1); if (m > 0.9) { x.fillStyle = m > 2.2 ? ink.b : m > 1.3 ? ink.a : ink.c; x.fillRect(X, Y, 2, 2) } }
    } else {
      for (const b of things) {
        if (move) { b.y -= b.v; b.p += 0.05; b.x += Math.sin(b.p) * 0.25; if (b.y < -9) Object.assign(b, make(H + 8)) }
        x.strokeStyle = [ink.a, ink.b, ink.c][Math.floor(b.r) % 3]; x.beginPath(); x.arc(Math.round(b.x), Math.round(b.y), b.r, 0, 7); x.stroke(); x.fillStyle = '#fff'; x.fillRect(Math.round(b.x - b.r / 2), Math.round(b.y - b.r / 2), 1, 1)
      }
    }
  }
  c.addEventListener('pointerdown', e => {
    const r = c.getBoundingClientRect(), X = (e.clientX - r.x) / r.width * W, Y = (e.clientY - r.y) / r.height * H
    if (t.kind === 'fish') food = [...food, ...[-3, 0, 3].map(d => ({ x: X + d, y: Y }))].slice(-12)
    else if (t.kind === 'lava') { for (const b of things) if (Math.hypot(b.x - X, b.y - Y) < 24) b.p += 1.2 } else { const hit = things.find(b => Math.hypot(b.x - X, b.y - Y) < b.r + 3); if (hit) { Object.assign(hit, make(H + 8)); note(900, 0, 0.05, 'sine', 0.08, 1700) } else things = [...things, { ...make(), x: X, y: Y }].slice(-40) }
    draw(false)
  })
  draw(false)
  const timer = setInterval(() => { if (!document.hidden && !calm()) draw() }, 60)
  return { body: [c, h('p', null, { fish: 'Click the water to feed them.', lava: 'Click the wax to give it a poke.', bubbles: 'Click to blow a bubble, or to pop one.' }[t.kind])], end: () => clearInterval(timer) }
}

interface Pot { s: number; t: number; w: number; more: number }
function garden(t: Of<'garden'>): Part {
  const HOUR = 3600000, pots = Array.from({ length: 6 }, (_, i) => saved<(Pot | null)[]>('garden', [])[i] ?? null), bed = h('div', { class: 'bed' }), line = h('p', { role: 'status' }, 'Press a pot to plant a seed. Water it, then come back later.')
  const age = (p: Pot) => (Date.now() - p.t) / HOUR + p.more, stage = (p: Pot) => { const a = age(p); return a < 0.02 ? 0 : a < 4 ? 1 : a < 18 ? 2 : 3 }
  function press(i: number) {
    const p = pots[i]
    if (!p) { pots[i] = { s: Math.floor(Math.random() * t.grows.length), t: Date.now(), w: 0, more: 0 }; line.textContent = 'Planted. It could use some water.'; cue('place') }
    else if (stage(p) === 3) { pots[i] = null; line.textContent = 'Picked! The pot is free again.'; cue('correct') }
    else if (Date.now() - p.w < HOUR) line.textContent = 'The soil is still wet. Come back in an hour.'
    else { p.w = Date.now(); p.more += 3; line.textContent = stage(p) === 3 ? 'It’s in bloom! Press again to pick it.' : 'Watered. That helps.'; hush(0, 0.3, 2600, 0.05) }
    save('garden', pots); show()
  }
  function show() { fill(bed, pots.map((p, i) => { const s = p ? stage(p) : -1, b = h('button', { type: 'button', class: 'pot', 'data-stage': String(s), 'aria-label': p ? `Pot ${i + 1}: ${['a seed', 'a sprout', 'nearly there', 'in bloom'][s]}` : `Pot ${i + 1}: empty`, onclick: () => press(i) }); if (p) b.append(pic(s > 1 ? t.grows[p.s % t.grows.length] : 'leaf')); return b })) }
  show()
  const timer = setInterval(show, 60000)
  return { body: [bed, line], end: () => clearInterval(timer) }
}

/** Old enough to belong to everyone: Tchaikovsky, Beethoven, Petzold and Brahms. Note, then length in eighths. */
const TUNES: Record<Of<'box'>['tune'], [number, [number, number][]]> = {
  swan: [210, [[78, 4], [71, 1], [73, 1], [74, 1], [76, 1], [78, 3], [74, 1], [78, 3], [74, 1], [78, 3], [71, 1], [74, 1], [71, 1], [67, 1], [74, 1], [71, 6]]],
  elise: [190, [[76, 1], [75, 1], [76, 1], [75, 1], [76, 1], [71, 1], [74, 1], [72, 1], [69, 3], [60, 1], [64, 1], [69, 1], [71, 3], [64, 1], [68, 1], [71, 1], [72, 3], [64, 1], [76, 1], [75, 1], [76, 1], [75, 1], [76, 1], [71, 1], [74, 1], [72, 1], [69, 3], [60, 1], [64, 1], [69, 1], [71, 3], [64, 1], [72, 1], [71, 1], [69, 4]]],
  minuet: [210, [[74, 2], [67, 1], [69, 1], [71, 1], [72, 1], [74, 2], [67, 2], [67, 2], [76, 2], [72, 1], [74, 1], [76, 1], [78, 1], [79, 2], [67, 2], [67, 2]]],
  lullaby: [260, [[64, 1], [64, 1], [67, 4], [64, 1], [64, 1], [67, 4], [64, 1], [67, 1], [72, 2], [71, 2], [69, 2], [69, 2], [67, 2], [62, 1], [64, 1], [65, 2], [62, 2], [62, 1], [64, 1], [65, 4]]],
}
function box(t: Of<'box'>): Part {
  const c = h('canvas', { width: 72, height: 60, class: 'pixels' }), x = c.getContext('2d')!, art = scheme().art, line = h('p', { role: 'status' }, 'Wind the key and it plays.')
  let turn = 0, spin = 0, timers: number[] = []
  function draw() {
    const ink = paint(), w = Math.cos(turn)
    x.clearRect(0, 0, 72, 60)
    x.fillStyle = ink.b; x.fillRect(8, 2, 56, 34); x.fillStyle = 'rgba(255,255,255,.55)'; x.fillRect(11, 5, 50, 31)
    x.fillStyle = '#000'; x.fillRect(35, 30, 2, 8)
    // A larger copy of the scheme's picture, turning on its pin.
    const rows = SPRITES[art].split('/'), k = 2.4
    rows.forEach((row, y) => [...row].forEach((ch, i) => { if (ch === '.') return; x.fillStyle = ink[ch]; x.fillRect(Math.round(36 + (i - 4.5) * k * w), Math.round(9 + y * k), Math.max(1, Math.ceil(Math.abs(k * w))), Math.ceil(k)) }))
    x.fillStyle = ink.a; x.fillRect(4, 38, 64, 18); x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(4, 52, 64, 4); x.fillStyle = ink.c; x.fillRect(4, 41, 64, 2); x.fillRect(32, 44, 8, 6)
  }
  const stop = () => { timers.forEach(clearTimeout); timers = []; clearInterval(spin); spin = 0 }
  const go = btn('Wind It Up', () => {
    stop()
    const [ms, tune] = TUNES[t.tune]
    let at = 200
    line.textContent = 'Playing...'
    for (const [n, len] of [...tune, ...tune]) { const f = 440 * 2 ** ((n + 12 - 69) / 12); timers.push(window.setTimeout(() => { note(f, 0, 1.1, 'sine', 0.09); note(f * 3, 0, 0.35, 'sine', 0.018) }, at)); at += len * ms }
    timers.push(window.setTimeout(() => { stop(); line.textContent = 'It has wound down.' }, at + 600))
    if (!calm()) spin = window.setInterval(() => { turn += 0.1; draw() }, 60)
  }, true)
  draw()
  return { body: [h('div', { class: 'wick' }, c), line, h('div', { class: 'row ends' }, btn('Close the Lid', () => { stop(); line.textContent = 'Quiet again.' }), go)], end: stop }
}

function awayBox(t: Of<'away'>): Part {
  const text = h('input', { type: 'text', maxlength: '120', value: message.now || t.lines[0], 'aria-label': 'Your message' }), list = h('ul', { class: 'lines-of' }, t.lines.map(l => h('li', null, h('button', { type: 'button', onclick: () => { text.value = l } }, l)))), line = h('p', { class: 'muted', role: 'status' }, 'It shows on your own desktop. Nobody else sees it.')
  return { body: [list, text, line, h('div', { class: 'row ends' }, btn('I’m Back', () => { message.now = ''; line.textContent = 'Message taken down.'; cue('open') }), btn('Go Away', () => { message.now = text.value.trim(); line.textContent = 'It’s up on your desktop.'; cue('shut') }, true))] }
}

function ball(): Part {
  const c = pic('ball', 'huge'), go: HTMLButtonElement = btn('Lights On', () => { const on = go.textContent === 'Lights On'; lights.set(on ? 'party' : ''); go.textContent = on ? 'Lights Off' : 'Lights On'; c.toggleAttribute('data-on', on); cue('lock') }, true)
  return { body: [h('div', { class: 'wick' }, c), h('p', null, 'Turns slowly, and lights up the whole desktop.'), h('div', { class: 'row ends' }, go)], end: () => lights.set('') }
}

/** How many times this browser has started the desktop. */
export const visits = { get now() { return Number(store.get('visits') ?? 0) || 0 }, add() { store.set('visits', String(this.now + 1)) } }
interface Entry { who: string; what: string; at: number }
function page(): Part {
  const book = h('ul', { class: 'guests' }), who = h('input', { type: 'text', maxlength: '24', placeholder: 'Name', 'aria-label': 'Name' }), what = h('input', { type: 'text', maxlength: '120', placeholder: 'Message', 'aria-label': 'Message' })
  const read = () => saved<Entry[]>('guests', []), show = () => { const l = read(); fill(book, l.length ? l.map(e => h('li', null, h('b', null, e.who), ` ${new Date(e.at).toLocaleDateString()}`, h('p', null, e.what))) : h('li', null, 'No one has signed yet. Hand somebody the mouse.')) }
  show()
  const sign = h('form', { class: 'stack', onsubmit: (e: Event) => { e.preventDefault(); if (!what.value.trim()) { what.focus(); return } save('guests', [{ who: who.value.trim() || 'Anonymous', what: what.value.trim(), at: Date.now() }, ...read()].slice(0, 50)); what.value = ''; show(); cue('correct') } }, who, what, h('div', { class: 'row ends' }, h('button', { type: 'submit', class: 'btn main' }, 'Sign')))
  return { body: [h('p', { class: 'hits' }, 'Visits: ', h('span', { class: 'led', 'aria-label': String(visits.now) }, String(visits.now).padStart(6, '0'))), book, sign, h('p', { class: 'muted' }, 'Kept on this computer, for whoever sits down at it.')] }
}

let end: (() => void) | undefined
const shut = () => { end?.(); end = undefined; closeMini('toy') }
/** Puts away the last scheme's program. It has no business in this one. */
export const closeToy = shut
export function openToy() {
  mini('toy', () => {
    const t = scheme().toy, p = t.is === 'dial' ? dial() : t.is === 'defrag' ? defrag() : t.is === 'talk' ? talk(t) : t.is === 'stickers' ? sheet(t) : t.is === 'cards' ? cards(t) : t.is === 'beat' ? beat(t) : t.is === 'candle' ? candle(t) : t.is === 'tank' ? tank(t) : t.is === 'garden' ? garden(t) : t.is === 'box' ? box(t) : t.is === 'away' ? awayBox(t) : t.is === 'ball' ? ball() : page()
    end = p.end
    const w = win({ title: t.name, cls: `toy toy-${t.is}`, pic: 'drop', close: shut }, h('div', { class: 'toybody' }, p.body))
    const face = w.querySelector<HTMLElement>('.bar .art')
    if (face) face.innerHTML = sprite(scheme().art)
    requestAnimationFrame(() => refit(w))
    return w
  })
}
