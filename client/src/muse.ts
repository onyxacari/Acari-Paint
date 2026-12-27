import { Doc, newLayer } from '../../shared/art/doc.ts'
import { type Art, freshArt, shelf } from './art/shelf.ts'
import { closeMini, mini, refit, win } from './desk.ts'
import { copy, count, fill, h, store, toast, working } from './dom.ts'
import { chime, cue } from './feel.ts'
import { type BlotKind, PACES, REELS, SCHEMES, type Scheme, blot, palette, spin, wordsFrom } from './ideas.ts'
import { type RGB, seenAs } from './play.ts'
import { go } from './router.ts'
import { room } from './unit.ts'

/** What a canvas was started from. It stays with the picture, on this device. */
interface Spark { text?: string; colors?: RGB[] }
const hex = (c: RGB) => `#${c.map(v => v.toString(16).padStart(2, '0')).join('')}`

/** Starts a canvas with an idea already on it. */
async function begin(name: string, spark: Spark, make?: (doc: Doc) => void, w = 1600, H = 1200) {
  const art = freshArt(w, H, name.slice(0, 60)), doc = new Doc(w, H)
  make?.(doc)
  for (const l of doc.layers) doc.unsaved.add(l.id)
  try { await shelf.save(art, doc); await shelf.keep(art.id, 'idea', spark) } catch { return void toast('This browser won’t store pictures here. Private windows sometimes block it.') }
  if (room() === 'slim') closeMini('ideas')
  go(`/art/${art.id}`)
}
/** Puts back what a canvas was started from: a line of words above it, and its colors in the palette. */
export async function sparked(art: Art, bar: (el: HTMLElement) => void, colors: (l: RGB[]) => void) {
  const got = (await shelf.kept(art.id).catch(() => [])).find(([k]) => k === 'idea')?.[1] as Spark | undefined
  if (!got) return
  if (got.colors) colors(got.colors)
  if (!got.text) return
  const el: HTMLElement = h('div', { class: 'taskline' }, h('span', { title: got.text }, got.text), h('button', { type: 'button', class: 'btn', onclick: () => { el.remove(); void shelf.keep(art.id, 'idea', got.colors ? { colors: got.colors } : null).catch(() => {}) } }, 'Hide'))
  bar(el)
}

// ---- The Idea Machine
type Tab = 'words' | 'blots' | 'colors'
const BLOTS: [BlotKind, string][] = [['cloud', 'Cloud'], ['ink', 'Ink'], ['shards', 'Shards']]
export function ideas() {
  mini('ideas', () => {
    let tab = (['words', 'blots', 'colors'] as Tab[]).find(t => t === store.get('ideas-tab')) ?? 'words'
    let at = spin(REELS.map(() => -1), REELS.map(() => false)), seed = Math.floor(Math.random() * 1e9), turn = 0, kind: BlotKind = 'cloud', scheme: Scheme = 'neighbors', colors = palette(scheme)
    const held = REELS.map(() => false), kept = colors.map(() => false)
    const tabs = h('div', { class: 'tabs', role: 'tablist' }), body = h('div', { class: 'spark' })
    const text = () => { const [a, b, c, d] = wordsFrom(at); return `${a} ${b} ${c}, ${d}` }
    const btn = (n: string, run: () => void, main = false) => h('button', { type: 'button', class: main ? 'btn main' : 'btn', onclick: run }, n)
    const draw = (run: () => Promise<void>) => { const b: HTMLButtonElement = h('button', { type: 'button', class: 'btn', onclick: () => void working(b, run) }, 'Draw It'); return b }
    const choices = <K extends string>(name: string, l: [K, string][], now: K, set: (k: K) => void) => h('div', { class: 'choices', role: 'group', 'aria-label': name }, l.map(([k, n]) => h('button', { type: 'button', 'aria-pressed': String(k === now), onclick: () => { set(k); paint() } }, n)))
    /** The blot as it's turned now. */
    function shape(c: HTMLCanvasElement, ink: string) {
      const x = c.getContext('2d')!, k = Math.min(c.width, c.height)
      x.save(); x.translate(c.width / 2, c.height / 2); x.rotate(turn * Math.PI / 2); x.scale(k, k); x.translate(-0.5, -0.5); x.fillStyle = ink
      for (const l of blot(seed, kind)) { x.beginPath(); l.forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b)); x.closePath(); x.fill() }
      x.restore()
    }
    function again() {
      cue('tool')
      if (tab === 'words') at = spin(at, held)
      else if (tab === 'blots') seed = Math.floor(Math.random() * 1e9)
      else { const now = palette(scheme); colors = colors.map((c, i) => kept[i] ? c : now[i]) }
      paint()
      body.querySelector<HTMLElement>('.btn.main')?.focus()
    }
    function paint() {
      fill(tabs, ([['words', 'Words'], ['blots', 'Blots'], ['colors', 'Colors']] as [Tab, string][]).map(([k, n]) => h('button', { type: 'button', role: 'tab', class: 'tab', 'aria-selected': String(k === tab), onclick: () => { tab = k; store.set('ideas-tab', k); paint(); refit(w) } }, n)))
      if (tab === 'words') fill(body, h('div', { class: 'reels', 'aria-live': 'polite' }, wordsFrom(at).map((t, i) => h('button', { type: 'button', class: 'reel', 'aria-pressed': String(held[i]), title: held[i] ? 'Let it spin' : 'Hold it', onclick: () => { held[i] = !held[i]; cue('tap'); paint() } }, h('span', null, t), h('small', null, held[i] ? 'Held' : '')))),
        h('p', { class: 'muted' }, 'Press a line to hold it.'),
        h('div', { class: 'row' }, btn('Spin', again, true), draw(() => begin(wordsFrom(at)[0], { text: text() })), btn('Copy', () => void copy(text()).then(() => toast('Copied.')))))
      else if (tab === 'blots') {
        const c = h('canvas', { class: 'blot', width: 440, height: 440, role: 'img', 'aria-label': 'A random shape' }), x = c.getContext('2d')!
        x.fillStyle = '#fff'; x.fillRect(0, 0, 440, 440); shape(c, '#3a3a44')
        fill(body, choices('Kind of blot', BLOTS, kind, k => { kind = k }), c, h('p', { class: 'muted' }, 'What is it? Turn it until you see something.'),
          h('div', { class: 'row' }, btn('New Blot', again, true), btn('Turn', () => { turn = (turn + 1) % 4; paint() }), draw(() => begin('Blot', { text: 'Find something in the blot, then draw over it.' }, doc => {
            const p = h('canvas', { width: doc.w, height: doc.h }); shape(p, '#b9bcc8')
            doc.layers = [newLayer('Blot', { tiles: doc.tilesFrom(p.getContext('2d')!.getImageData(0, 0, doc.w, doc.h).data, doc.w, doc.h) }), newLayer('Layer 2')]; doc.at = 1
          }, 1400, 1400))))
      } else fill(body, h('select', { 'aria-label': 'Kind of palette', onchange: (e: Event) => { scheme = (e.target as HTMLSelectElement).value as Scheme; again() } }, Object.entries(SCHEMES).map(([k, n]) => h('option', { value: k, selected: k === scheme }, n))),
        h('div', { class: 'chips' }, colors.map((c, i) => h('button', { type: 'button', 'aria-pressed': String(kept[i]), 'aria-label': `${hex(c)}${kept[i] ? ', held' : ''}`, title: kept[i] ? 'Let it change' : 'Hold it', style: `background:${hex(c)};color:${seenAs(c).l > 0.6 ? '#000' : '#fff'}`, onclick: () => { kept[i] = !kept[i]; cue('tap'); paint() } }, h('span', null, hex(c)), h('span', null, kept[i] ? 'Held' : '')))),
        h('div', { class: 'values', 'aria-hidden': 'true' }, colors.map(c => { const v = Math.round((seenAs(c).l * 1.0) ** 1.18 * 255); return h('i', { style: `background:rgb(${v},${v},${v})` }) })), h('p', { class: 'muted' }, 'The gray strip shows how light each one is.'),
        h('div', { class: 'row' }, btn('New Colors', again, true), draw(() => begin('Untitled', { colors })), btn('Use Here', () => { if (dispatchEvent(new CustomEvent('wp-colors', { detail: colors, cancelable: true }))) toast('Open a picture in Paint first, or press Draw It.') })))
    }
    const w: HTMLElement = win({ title: 'Idea Machine', cls: 'ideas', pic: 'ideas', close: () => closeMini('ideas') }, tabs, body)
    paint()
    return w
  })
}

// ---- Timed sketching from photos
export function timer() {
  mini('timer', () => {
    let pics: { url: string; name: string }[] = [], order: number[] = [], steps: number[] = [], n = -1, left = 0, last = 0, paused = false, running = false, tick = 0, flip = false, gray = false, pace = PACES.some(p => p[0] === store.get('timer')) ? store.get('timer')! : '60', drawn = 0
    const body = h('div', { class: 'easel2' })
    const clock = (s: number) => { const t = Math.ceil(s); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}` }
    const mix = (k: number) => { const l = Array.from({ length: k }, (_, i) => i); for (let i = k - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]] } return l }
    /** Photos are only ever opened here. They aren't kept or sent anywhere. */
    function take(files: File[]) {
      const l = files.filter(f => f.type.startsWith('image/'))
      if (!l.length) { if (files.length) toast('Those aren’t pictures.'); return }
      pics.push(...l.map(f => ({ url: URL.createObjectURL(f), name: f.name })))
      if (!running) setup()
      else toast(`Added ${count(l.length, 'photo')} for next time.`)
    }
    const browse = () => { const i = h('input', { type: 'file', accept: 'image/*', multiple: true }); i.onchange = () => take([...i.files ?? []]); i.click() }
    const empty = () => { pics.forEach(p => URL.revokeObjectURL(p.url)); pics = [] }
    function setup() {
      running = false
      clearInterval(tick)
      fill(body, h('div', { class: 'setup' }, h('p', null, 'Draw from your own reference photos against the clock. Quick ones loosen you up. Longer ones teach you to look.'),
        h('div', { class: 'row wrap' }, h('button', { type: 'button', class: pics.length ? 'btn' : 'btn main', onclick: browse }, pics.length ? 'Add More...' : 'Choose Photos...'), pics.length > 0 && h('span', null, `${count(pics.length, 'photo')} ready`), pics.length > 0 && h('button', { type: 'button', class: 'btn', onclick: () => { empty(); setup() } }, 'Clear')),
        h('label', { class: 'row' }, 'Each one for', h('select', { onchange: (e: Event) => { pace = (e.target as HTMLSelectElement).value; store.set('timer', pace) } }, PACES.map(([k, t]) => h('option', { value: k, selected: k === pace }, t)))),
        h('p', { class: 'muted' }, 'Photos stay on this device.'), pics.length > 0 && h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn main', onclick: start }, 'Start'))))
    }
    function start() {
      const p = PACES.find(x => x[0] === pace)![2]
      steps = p.length > 1 ? [...p] : pics.map(() => p[0])
      order = mix(pics.length); while (order.length < steps.length) order.push(...mix(pics.length))
      running = true; paused = false; drawn = 0; n = -1
      build(); next(1)
      clearInterval(tick); last = performance.now()
      tick = window.setInterval(() => {
        const now = performance.now(), gone = (now - last) / 1000
        last = now
        if (paused || !running) return
        const was = Math.ceil(left)
        left -= gone
        if (Math.ceil(left) < was && left > 0 && left <= 3) chime('tick')
        if (left <= 0) { drawn++; cue('turn'); next(1) } else show()
      }, 200)
    }
    const img = h('img', { alt: '', draggable: 'false' }), time = h('b', { class: 'led' }), place = h('span', { class: 'muted' }), bar = h('i'), stop = h('button', { type: 'button', class: 'btn', onclick: () => { paused = !paused; show() } })
    img.addEventListener('error', () => { if (!running) return; toast(`${pics[order[n]].name} couldn’t be opened.`); steps.splice(n, 1); order.splice(n, 1); n--; next(1) })
    function build() {
      const tog = (t: string, get: () => boolean, set: (v: boolean) => void) => { const b: HTMLButtonElement = h('button', { type: 'button', class: 'btn', 'aria-pressed': String(get()), onclick: () => { set(!get()); b.setAttribute('aria-pressed', String(get())); show() } }, t); return b }
      fill(body, h('div', { class: 'pose' }, img), h('div', { class: 'sand', 'aria-hidden': 'true' }, bar), h('div', { class: 'row wrap' }, time, place, h('span', { class: 'grow' }), stop, h('button', { type: 'button', class: 'btn', onclick: () => next(-1), title: 'The one before' }, 'Back'), h('button', { type: 'button', class: 'btn', onclick: () => next(1) }, 'Skip')),
        h('div', { class: 'row wrap' }, tog('Flip', () => flip, v => { flip = v }), tog('Gray', () => gray, v => { gray = v }), h('span', { class: 'grow' }), h('button', { type: 'button', class: 'btn', onclick: end }, 'Stop')))
    }
    function next(d: number) {
      n = Math.max(0, n + d)
      if (n >= steps.length) return end()
      left = steps[n]
      img.src = pics[order[n]].url
      show()
    }
    function show() {
      time.textContent = clock(Math.max(0, left)); place.textContent = `${n + 1} of ${steps.length}`; bar.style.width = `${Math.max(0, left / steps[n] * 100)}%`
      stop.textContent = paused ? 'Go On' : 'Pause'
      img.className = `${flip ? 'flip ' : ''}${gray ? 'gray' : ''}`
    }
    function end() {
      const did = drawn
      setup()
      if (did) { cue('win'); toast(`Time’s up. That’s ${count(did, 'sketch', 'sketches')}.`) } else if (!steps.length) toast('None of those photos could be opened.')
    }
    body.addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); e.stopPropagation() } })
    body.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); take([...e.dataTransfer?.files ?? []]) })
    const w = win({ title: 'Sketch Timer', cls: 'timer', pic: 'timer', close: () => { running = false; clearInterval(tick); empty(); closeMini('timer') } }, body)
    setup()
    return w
  })
}
