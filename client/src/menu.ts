import { said } from './said.ts'
import type { Part } from './patter.ts'
import { booting } from './boot.ts'
import { trail } from './layer.ts'
import { oops, say, trouble, quip } from './manner.ts'
import { CODE_ALPHABET, normaliseCode, prettyCode } from '../../shared/constants.ts'
import { download, fill, h, modal, store, toast, working } from './dom.ts'
import { desktop, win } from './desk.ts'
import { type Mood, drip } from './drip.ts'
import { clack, cue, desktopSounds, hissing, senses, typing } from './feel.ts'
import { pointers } from './pointers.ts'
import { together } from './crowd.ts'
import { pet } from './pet.ts'
import { relearn } from './hints.ts'
import { roomName } from './cabinet.ts'
import { openDisplay } from './display.ts'
import { customSize } from './art/gallery.ts'
import { api, serverCommand } from './link.ts'
import { drawings, recents } from './local.ts'
import { menubar } from './menubar.ts'
import { games } from './games.ts'
import { ideas, timer } from './muse.ts'
import { FILE, go, here as address } from './router.ts'
import { currentTheme, isDark, matching, openPicker, screenPicker, setDark, wear } from './theme.ts'

/** `menu` is where it sits in the menu bar; File unless it says otherwise. */
export interface Command { name: string; run: () => void; keys?: string; when?: () => boolean; menu?: 'File' | 'Edit' | 'View' | 'Image' | 'Colors' | 'Layer' | 'Select' | 'Filter'; /** Ticked, for things that are on or off. */ on?: () => boolean }
/** What the current screen offers, set by main.ts as screens change. */
let here: () => Command[] = () => [], canvas: () => HTMLCanvasElement | null = () => null
export function screen(commands: () => Command[], picture: () => HTMLCanvasElement | null) { here = commands; canvas = picture }
export const offered = () => here()
const local = () => here().filter(c => c.when?.() ?? true)

const mac = /Mac|iP/.test(navigator.platform)
export const keyName = (k: string) => mac ? k.replace('Ctrl+', '⌘').replace('Shift+', '⇧') : k

const pages: Command[] = [
  { name: 'Go to the Plaza', run: () => go('/plaza') },
  { name: 'See the daily prompt', run: () => go('/daily') },
  { name: 'Start a new canvas', run: () => customSize() },
  { name: 'Give me an idea', run: () => ideas() },
  { name: 'Sketch from photos against the clock', run: () => timer() },
  { name: 'Open the games', run: () => games() },
  { name: 'Start a room', run: () => go('/new') },
  { name: 'Go to the desktop', run: () => go('/') },
  { name: 'Change the color scheme', run: () => openPicker() },
  { name: 'Change the wallpaper', run: () => openDisplay() },
  { name: 'Switch light or dark', run: () => setDark(!isDark()) },
  { name: 'Settings', run: () => openMenu() },
  { name: 'Join a room', run: () => joinRoom() },
  ...serverCommand,
]
const help: Command[] = [
  { name: 'Report a problem', run: () => report() },
  { name: 'Download my data', run: () => exportData() },
  { name: 'About Acari Paint', run: () => go('/about') },
]

/** Ctrl+K: every action, room and style in one box. */
export function search() {
  if (document.querySelector('.search')) return
  document.querySelectorAll('dialog').forEach(d => d.close())
  let on = 0, found: Command[] = []
  const input = h('input', { type: 'text', placeholder: 'Type a command, a room or a color scheme', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'found', 'aria-label': 'Search actions, rooms and styles', autocomplete: 'off', spellcheck: 'false' })
  const list = h('ul', { id: 'found', role: 'listbox' })
  const d = modal('Find', 'search', input, list)
  const choose = (c?: Command) => { if (c) { d.close(); c.run() } }
  const show = () => {
    const q = input.value.trim().toLowerCase(), code = normaliseCode(q.split('/').pop() ?? '')
    const words = q.split(/\s+/)
    const every = [...local(), ...pages, ...help, ...(FILE ? drawings.all().map(r => ({ name: `Drawing ${roomName(r.code, true)}`, run: () => go(`/d/${r.code}`) })) : []), ...recents.all().map(r => ({ name: `Room ${roomName(r.code)}`, run: () => go(`/r/${r.code}`) }))]
    found = [
      ...(code ? [{ name: `Join room ${prettyCode(code)}`, run: () => go(`/r/${code}`) }] : []),
      ...every.filter(c => words.every(w => c.name.toLowerCase().includes(w))),
      ...(q ? matching(q).slice(0, 8).map(t => ({ name: `Color scheme: ${t.name}`, run: () => wear(t) })) : []),
    ]
    on = 0
    fill(list, found.length ? found.map((c, i) => h('li', { role: 'option', id: `f${i}`, onclick: () => choose(c), onpointermove: () => mark(i) }, h('span', null, c.name), 'keys' in c && c.keys && h('kbd', null, keyName(c.keys as string))))
      : h('li', { class: 'none' }, drip('lost', 70), h('p', null, 'No matches. Try “undo” or “dark”.')))
    mark(0)
  }
  const mark = (i: number) => {
    on = i
    ;[...list.children].forEach((x, k) => x.setAttribute('aria-selected', String(k === i)))
    input.setAttribute('aria-activedescendant', `f${i}`)
  }
  input.addEventListener('input', show)
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!found.length) return
      mark((on + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length)
      list.children[on].scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter') { e.preventDefault(); choose(found[on]) }
  })
  show()
  input.focus()
}

function toggle(label: string, note: string, on: boolean, set: (on: boolean) => void | Promise<void>) {
  const box = h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: async () => { await set(box.checked) } })
  return h('label', { class: 'switch' }, h('span', null, label, note && h('small', null, note)), box)
}

export function openMenu() {
  const d = modal('Settings', 'small menu',
    h('button', { type: 'button', class: 'btn style', onclick: () => { d.close(); openPicker() } }, `Color scheme: ${currentTheme()}...`),
    toggle('Dark mode', '', isDark(), setDark),
    toggle('Sounds', 'Clicks for tools and buttons, and chimes', senses.sound, on => { senses.sound = on; cue('correct') }),
    toggle('Tool pointers', 'The mouse takes the shape of the tool', pointers.on, on => { pointers.on = on }),
    toggle('Live pointers', 'See where others point, and let them see you', together.on, on => { together.on = on }),
    toggle('Desktop sounds', 'Windows opening and closing, errors, and the last seconds of a clock', desktopSounds.get(), on => { desktopSounds.set(on); if (on) cue('open') }),
    toggle('Spray can hiss', 'While you hold an airbrush down', hissing.get(), on => { hissing.set(on) }),
    toggle('Keyboard clicks', 'A mechanical clack for every key', typing.get(), on => { typing.set(on); if (on) clack() }),
    toggle('Boot screen', 'The computer starting up, each time you open the desktop', booting.on, on => { booting.on = on }),
    toggle('Mouse trail', 'The color scheme’s own shapes fall behind the mouse on the desktop', trail.on, on => { trail.on = on }),
    toggle('Desktop pet', 'Drip walks along your windows', pet.on, on => { pet.on = on }),
    screenPicker(),
    senses.canBuzz && toggle('Vibration', 'A light tap with each sound', senses.buzz, on => { senses.buzz = on; cue('lock') }),
    'DeviceMotionEvent' in window && matchMedia('(pointer: coarse)').matches && toggle('Shake to report a problem', '', store.get('shake') === 'on', async on => { if (on && !(await allowShake())) { toast('Your phone said no to motion access.'); on = false } store.set('shake', on ? 'on' : 'off'); listen() }),
    h('ul', { class: 'acts' }, [
      { name: 'Search everything', run: search, keys: 'Ctrl+K' },
      { name: 'Show me the hints again', run: () => { relearn(); toast(say('hints')) } },
      ...help,
    ].map(c => h('li', null, h('button', { type: 'button', onclick: () => { d.close(); c.run() } }, h('span', null, c.name), 'keys' in c && h('kbd', null, keyName(c.keys!)))))))
}

/** A box for a room code. People paste the whole link as often as the code. */
export function joinForm() {
  const code = h('input', { type: 'text', name: 'code', placeholder: 'Enter code...', 'aria-label': 'Room code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: '60' })
  const form = h('form', { class: 'join', onsubmit: (e: Event) => {
    e.preventDefault()
    const c = normaliseCode(code.value.split('/').pop() ?? '')
    if (c) { form.querySelector('button')!.disabled = true; go(`/r/${c}`) }
    else { toast(trouble('code')); code.focus() }
  } }, code, h('button', { type: 'submit', class: 'btn' }, 'Join'))
  codeField(code, c => go(`/r/${c}`))
  return form
}
export function joinRoom() {
  const form = joinForm()
  modal('Join a room', 'small', h('div', { class: 'stack' }, h('p', null, 'Enter a room code or paste an invite link.'), form))
  form.querySelector('input')!.focus()
}

// ---- Your data, and telling us when something breaks
export function exportData() {
  const mine: Record<string, unknown> = {}
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('wp.')) { const v = localStorage.getItem(k)!; try { mine[k.slice(3)] = JSON.parse(v) } catch { mine[k.slice(3)] = v } } } catch { /* private mode */ }
  download(new Blob([JSON.stringify({ app: 'Acari Paint', saved: new Date().toISOString(), ...mine }, null, 2)], { type: 'application/json' }), 'acari-paint-my-data.json')
  toast('Saved everything this browser remembers about you.')
}

export function report() {
  if (document.querySelector('.report')) return
  const pic = canvas()
  let shot = ''
  if (pic) {
    const c = h('canvas', { width: 480, height: Math.round((480 * pic.height) / pic.width) })
    c.getContext('2d')!.drawImage(pic, 0, 0, c.width, c.height)
    shot = c.toDataURL('image/webp', 0.7)
  }
  const text = h('textarea', { rows: '4', maxlength: '1500', required: true, 'aria-label': 'What went wrong?', placeholder: 'e.g. The brush stopped halfway across' })
  const send = h('button', { type: 'submit', class: 'btn main' }, 'Send report')
  const attach = h('input', { type: 'checkbox' })
  const d = modal('Report a problem', 'small report', h('form', { class: 'stack', onsubmit: (e: Event) => {
    e.preventDefault()
    void working(send, async () => {
      const r = await api('/api/feedback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: text.value, page: address().split('/')[1] || 'home', browser: navigator.userAgent, size: `${innerWidth}×${innerHeight}`, shot: attach.checked ? shot : '' }) }).catch(() => null)
      if (!r?.ok) { toast(r?.status === 429 ? 'That’s a lot of reports. Give it a minute.' : oops('The message was not sent. It is still in the box, so you can try again.')); return }
      d.close()
      toast('Got it. Thanks for telling us.')
    })
  } }, h('p', null, 'What went wrong?'), text,
  shot && h('label', { class: 'row tick' }, attach, h('img', { src: shot, alt: 'The canvas as it looks now', width: 96 }), 'Include this picture'),
  h('p', { class: 'muted' }, 'This sends your message, your browser version and your window size.'), send))
  text.focus()
}
async function allowShake() {
  const m = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> }
  try { return !m.requestPermission || (await m.requestPermission()) === 'granted' } catch { return false }
}
let shakes: number[] = [], hearing = false
function listen() {
  const on = store.get('shake') === 'on'
  if (on === hearing) return
  hearing = on
  if (on) addEventListener('devicemotion', shaken)
  else removeEventListener('devicemotion', shaken)
}
function shaken(e: DeviceMotionEvent) {
  const a = e.accelerationIncludingGravity
  if (!a || Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0) < 26) return
  const now = Date.now()
  if (now - (shakes.at(-1) ?? 0) < 120) return
  shakes = [...shakes.filter(t => now - t < 1200), now]
  if (shakes.length >= 4) { shakes = []; report() }
}

// ---- About
const MAKER = (import.meta.env.VITE_MAKER_EMAIL as string | undefined)?.trim()
const NEWS: [string, string[]][] = [
  ['Games, rooms and Help dress up too', ['Solitaire, Snake, Minesweeper and Picture Puzzle use your color scheme’s own colors and picture. Color Match mixes in a few of its shades.', 'Rooms, party games and Help talk the way your color scheme does.', 'Fixed oversized buttons in Notepad’s chat and the wrong background on game cards in rooms.']],
  ['Color schemes with a life of their own', ['Every scheme starts up and says hello in its own way. Most have new wallpaper and a mouse trail, and messages and sounds change to match.', 'Each one also brings a small program you won’t find in the others, like a candle, a drum machine, an aquarium or a sticker sheet. Its icon is on the desktop.', 'The computer starts up first, and the desktop opens with no windows in the way. Settings can turn off the boot screen and the mouse trail.']],
  ['Better on phones', ['Paint that mixes, like oil and gouache, keeps up with your hand better on slow phones.', 'Hold a finger on an icon, a title bar or a layer for its menu. iPhones and iPads too.', 'Minesweeper has bigger squares under a finger, and a Tap to Flag button.']],
  ['Pens, sounds and saving', ['Rest your hand on the screen. Once you’ve used a pen, fingers only move the page.', 'Windows open, close and complain out loud. Settings has a switch.', 'Save a picture without its paper, or every layer as its own PNG.']],
  ['Ideas and games', ['Idea Machine: spin up something odd to draw, find shapes in a blot, or get a set of colors. Hold the parts you like.', 'Sketch Timer: draw from your own photos, from 30 seconds to 10 minutes each.', 'Solitaire, Snake, a puzzle cut from your own pictures, and Color Match, which trains your eye.']],
  ['A busier desktop', ['Windows 98 has its own wet paint wallpaper. For the flat one, right-click the desktop, choose Properties, and pick None.', 'Games, Drip Amp, Notepad and Help have icons.']],
  ['Daily prompt', ['One thing to draw each day, with a catch. Hand yours in and see everybody else’s.', 'Older walls stay up, and you can take your own picture down whenever you like.']],
  ['Live pointers', ['See everyone’s pointer in rooms and the Plaza as they move.', 'The mouse takes the shape of the tool you’re holding.', 'The wheel zooms everywhere, smoothly. Hold Space and drag to move around.', 'Hang windows side by side, go dark or change the screen from the buttons by the clock.']],
  ['Windows', ['Drag them, stack them, stretch any edge. They stay where you leave them.', 'Snap to Edges, under Windows in the menu, makes them line up.']],
  ['Games, groups and gadgets', ['Rooms can play Telephone, Exquisite Corpse and 60-second doodle battles as well as Draw & Guess.', 'Save a time-lapse of a picture, a room or part of the Plaza as a video or GIF.', 'Start a group in the Plaza, mark your area and hear when someone paints over it.', 'Dithering brushes, retro palettes, stamps, and a frame timeline.', 'Minesweeper, a music player, Notepad and a desktop pet, under Start, Programs.', 'Windows 95 and Mac OS 8 color schemes, scanlines, and more sounds, in Settings.', 'Windows can tile themselves and snap to each other.']],
  ['A proper desktop', ['Select icons with a box, drag them into folders, and right-click nearly anything.', 'Name your rooms: click one and press F2. Deleted rooms and pictures wait in the Recycle Bin.', 'The taskbar shows everything you have open, on every screen.', 'Save a drawing to the desktop or hang it as wallpaper, from the File menu.', 'Click the clock for a calendar, or the speaker for volume and music.']],
  ['Lines, light and references', ['Private rooms have every brush and any color', 'Paint mixes like paint: blue and yellow make green. Turn it off under Edit, Real Paint Mixing', 'Line layers keep every stroke editable. Bend it, thicken it or give it another brush', 'Light layers shade your picture and cast shadows. Drag the lamp to move the light', 'Reference windows show a photo in grayscale or flat values, and pull out its colors', 'Opens Photoshop and OpenRaster files, and brushes from Photoshop, Procreate, GIMP, Krita and MyPaint']],
  ['The studio', ['Paint is now a full studio, with layers, 21 blend modes and 46 brushes you can edit', 'Watercolor that spreads, oil that picks up color, and tools to smudge, push and swirl', 'Selections, resizing, filters, text, mirrors and perspective guides', 'Animation with onion skins, and a time-lapse of every picture', 'Saves as PNG, JPEG, Photoshop or animated GIF']],
  ['Windows 98', ['Paint has all sixteen tools, Paint’s 28 colors, a foreground and background color, scroll bars, and a canvas you can resize.', 'Windows can be moved, resized, minimized and maximized, and each has its own menus.', 'Text and icons are drawn on whole screen pixels, so they stay sharp.']],
  ['Offline drawing', ['Rooms keep working without a connection and sync when you’re back.', 'Redo, and undo that survives a reload.', 'Search with Ctrl+K, optional sounds, and an installable app.']],
  ['Moderation', ['Hosts can lock a room and remove people.', 'Vandalism in the Plaza can be rolled back.']],
  ['First release', ['The Plaza, private rooms, Draw & Guess, and time-lapses.']],
]
export function about(): HTMLElement {
  let taps = 0
  const face = h('button', { type: 'button', class: 'face', 'aria-label': 'Drip, a drop of paint' }, drip('happy', 150)), line = h('p', { class: 'joke', 'aria-live': 'polite' })
  face.addEventListener('click', () => {
    const JOKES = [...quip('jokes').split('|'), 'You found me. That’s all there is. Go and draw something.']
    if (taps >= JOKES.length) taps = 0
    line.textContent = JOKES[taps]
    taps++
    face.style.setProperty('--drip', `oklch(.68 .17 ${(taps * 67) % 360})`)
    cue(taps === JOKES.length ? 'win' : 'place')
    face.replaceChildren(drip(taps === JOKES.length ? 'wow' : 'happy', 150))
  })
  const keys = [['Ctrl+K', 'Search everything'], ['Enter', 'Desktop: open the selected icons'], ['F2', 'Desktop: rename'], ['Del', 'Desktop: move to the Recycle Bin'], ['Ctrl+A', 'Desktop: select every icon'], ['Alt', 'Hold while dragging a window to move it freely'], ['P', 'Paint: stamps'], ['K', 'Rooms: stamps'], [', .', 'Animation: frame before, frame after'], ['F', 'Minesweeper: flag'], ['Space', 'Hold and drag to move the picture'], ['Shift', 'With the wheel, slides sideways'], ['Ctrl+Z', 'Undo'], ['Ctrl+Shift+Z', 'Redo'], ['Alt+F', 'Open the File menu, and so on'], ['B S E G', 'Paint: brush, smudge, eraser, fill'], ['V L M W', 'Paint: move, freehand, box and wand'], ['A', 'Paint: edit lines'], ['4 5 6', 'Paint: turn the canvas'], ['Tab', 'Paint: hide the panels'], ['P B E F', 'Rooms: pencil, brush, eraser, fill'], ['N', 'Rooms: the studio’s brushes'], ['X', 'Swap the two colors'], ['[ ]', 'Smaller or bigger brush'], ['Shift', 'Straight lines, squares and circles'], ['Del', 'Clear the selection'], ['Space', 'Hold and drag to move around'], ['Ctrl+Enter', 'Start the game, or send a report'], ['Esc', 'Close whatever is open']] as const
  const hands = matchMedia('(pointer: coarse)').matches
  const topic = (name: string, lead: Part | '', ...kids: (Node | false | undefined)[]) => h('section', null, h('h2', null, name), lead && said('p', () => quip(lead)), ...kids)
  const desk = desktop('help')
  desk.show(win({ title: 'Acari Paint Help', cls: 'book', pic: 'book', menu: menubar('File', 'Colors', 'Help'), close: () => go('/') }, h('div', { class: 'essay' },
    h('section', { class: 'hello' }, h('div', { class: 'row' }, face, h('div', null, h('h1', null, 'Acari Paint'), said('p', () => quip('help')), h('p', null, FILE ? 'Your own pictures work without the internet. Rooms, chat, games and the Plaza connect to a server, which you can choose under File, Server.' : 'Draw on your own, use a private room, play a game, or add pixels to the Plaza.'), line))),
    hands && topic('With your fingers', '', h('ul', { class: 'plain' }, ['Hold a finger on an icon, a window’s title or a layer for its menu.', 'Two fingers move, zoom and turn the canvas.', 'In Minesweeper, hold a square to flag it, or turn on Tap to Flag.'].map(t => h('li', null, t)))),
    topic('Privacy', 'privacy', h('ul', { class: 'plain' }, [
        'Pictures in your gallery never leave this device. This browser keeps them, so clearing its site data deletes them. To keep one for good, use File, Save As.',
        ...(FILE ? [
        'Everything below is about rooms and the shared Plaza, which run on the server you choose.',
    ] : []), 
        'There are no accounts, ads or trackers, and no third-party code.',
        FILE ? 'A random number is kept in this browser and sent to the server. It saves your seat in a room and stops people skipping the Plaza’s wait. It isn’t linked to your name.' :
        'One cookie holds a random number. It saves your seat in a room and stops people skipping the Plaza’s wait. It isn’t linked to your name.',
        'Drawings and Plaza pixels are kept on the server, tagged with a scrambled version of that number, so time-lapses and undo work.',
        'If you start or join a Plaza group, its name, its areas and a scrambled version of your number are kept on the server, along with where and when its areas were painted over.',
        'If you hand a picture in to the daily wall, everyone can see it, with the name you signed. The server keeps it with a scrambled version of your number until you take it down, which erases it.',
        'While you’re in a room, the others see your pointer with your name. In the Plaza your pointer has a made-up name. Pointers are never saved, and you can turn them off in Settings.',
        'The server doesn’t save chat. Only the people in the room at the time can see it. Anyone there can save a copy from Notepad.',
        'What you write in Notepad stays in this browser. Photos you open in Sketch Timer or Picture Puzzle are never sent or saved.',
        'Your name, style, settings, recent rooms and a copy of each room’s drawing live in this browser, and clearing its site data removes them. People in a room with you see your name.',
        'If you report a problem, that report is saved. The picture goes along only if you tick the box.',
        'Anyone with a room’s link can come in until the host locks it. The Plaza is public.',
    ].map(t => h('li', null, t))), h('button', { type: 'button', class: 'btn', onclick: exportData }, 'Download my data')),
    topic('Keys', 'keys', h('dl', { class: 'keys' }, keys.map(([k, t]) => [h('dt', null, h('kbd', null, keyName(k))), h('dd', null, t)]))),
    topic('What’s new', 'news', ...NEWS.map(([t, l]) => h('div', { class: 'news' }, h('h3', null, t), h('ul', { class: 'plain' }, l.map(x => h('li', null, x)))))),
    h('div', { class: 'row wrap' }, MAKER && h('a', { class: 'btn', href: `mailto:${MAKER}?subject=Hello%20from%20Wet%20Paint` }, 'Say hi to the maker'), h('button', { type: 'button', class: 'btn', onclick: report }, 'Report a problem')))))
  return desk.el
}
export function aboutBox() {
  const d = modal('About Acari Paint', 'small', h('div', { class: 'row version' }, drip('happy', 60), h('div', null, h('p', null, 'Acari Paint'), h('p', null, 'A paint program for the Web.'), h('p', null, 'The W95FA typeface is by Alina Sava, under the SIL Open Font License.'))),
    h('div', { class: 'row ends' }, h('button', { type: 'button', class: 'btn main', onclick: () => d.close() }, 'OK')))
}

/** A page or panel with nothing in it yet, and what to do about that. */
export const empty = (mood: Mood, title: string, text: string, ...acts: (Node | false)[]) =>
  h('div', { class: 'empty' }, drip(mood, 130), h('h2', null, title), h('p', null, text), acts.length > 0 && h('div', { class: 'row wrap' }, ...acts))

/** A small window with an hourglass, while something loads. */
export const wait = (text: string) => win({ title: 'Please wait', cls: 'dialog busy', pic: 'phones', fixed: true, close: () => go('/') }, h('p', { role: 'status' }, text), h('div', { class: 'blocks', 'aria-hidden': 'true' }, h('i')))

/** Tidies a room code as it's typed: capitals, no stray symbols, and the dash in the middle. */
export function codeField(input: HTMLInputElement, full: (code: string) => void) {
  input.addEventListener('input', e => {
    if (/[/:.]/.test(input.value)) {
      // Someone pasted the whole link.
      const c = normaliseCode(input.value.trim().replace(/[?#].*$/, '').split('/').pop() ?? '')
      if (c) { input.value = prettyCode(c); full(c) }
      return
    }
    const left = [...input.value.slice(0, input.selectionStart ?? 99).toUpperCase()].filter(c => CODE_ALPHABET.includes(c)).length
    const code = [...input.value.toUpperCase()].filter(c => CODE_ALPHABET.includes(c)).join('').slice(0, 8)
    input.value = code.length > 4 ? prettyCode(code) : code
    const at = left > 4 ? left + 1 : left
    input.setSelectionRange(at, at)
    if (code.length === 8 && (e as InputEvent).inputType !== 'deleteContentBackward') full(code)
  })
}

export function start() {
  listen()
  addEventListener('keydown', e => {
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); search() }
    if (mod && e.key === 'Enter') (e.target as HTMLElement).closest?.('dialog, form')?.querySelector<HTMLButtonElement>('.btn.main:not(:disabled)')?.click()
  })
  // Pasted text often brings line breaks, odd spaces and invisible characters with it.
  addEventListener('paste', e => {
    const t = e.target
    if (!(t instanceof HTMLInputElement) || t.type !== 'text') return
    const raw = e.clipboardData?.getData('text/plain') ?? '', tidy = raw.replace(/[\p{Cf}\p{Cc}\s]+/gu, ' ').trim()
    if (tidy === raw) return
    e.preventDefault()
    t.setRangeText(tidy.slice(0, t.maxLength > 0 ? Math.max(0, t.maxLength - t.value.length + (t.selectionEnd! - t.selectionStart!)) : undefined), t.selectionStart!, t.selectionEnd!, 'end')
    t.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }))
  })
}
