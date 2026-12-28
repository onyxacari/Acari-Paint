import { plain, quip, scheme, trouble } from './manner.ts'
import { currentTheme, hues, onTheme } from './theme.ts'
import { said as spoken } from './said.ts'
import { type Sprite, stampOn } from './sprites.ts'
import { shelf } from './art/shelf.ts'
import { away, closeMini, mini, picture, refit, win } from './desk.ts'
import { count, fill, h, store, toast } from './dom.ts'
import { calm, cue } from './feel.ts'
import { menuButton, minesweeper } from './minis.ts'
import { type Pile, type RGB, Slide, Snake, Solitaire, type Turn, closeness, critique, fromHsv, rank, red, suit } from './play.ts'
import { pix } from './pix.ts'
import { room, u } from './unit.ts'

const best = (k: string) => Number(store.get(`best-${k}`)) || 0
/** Retro pixels, whatever size they are right now. */
const px = (n: number) => `${n / 100}rem`
/** How wide a game can be on a phone, in retro pixels. Short screens count too. */
const across = () => Math.floor(Math.min(innerWidth / u - 24, innerHeight / u - 190))
const led = (n: number) => String(Math.min(999, n)).padStart(3, '0')

// ---- Solitaire
const SUITS = ['...x...\n..xxx..\n.xxxxx.\nxxxxxxx\nxxxxxxx\n...x...\n..xxx..', '.......\n.xx.xx.\nxxxxxxx\nxxxxxxx\n.xxxxx.\n..xxx..\n...x...', '..xxx..\n..xxx..\nxxxxxxx\nxxxxxxx\nxx.x.xx\n...x...\n..xxx..', '...x...\n..xxx..\n.xxxxx.\nxxxxxxx\n.xxxxx.\n..xxx..\n...x...'].map(s => pix(s, {}))
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'], NAMES = ['spades', 'hearts', 'clubs', 'diamonds'], WORDS = ['Ace', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King']
const pip = (s: number) => { const i = h('i', { class: 'pip', 'aria-hidden': 'true' }); i.innerHTML = SUITS[s]; return i }
export function solitaire() {
  mini('cards', () => {
    const wide = room() !== 'slim', gap = wide ? 7 : 3, cw = wide ? 44 : Math.max(32, Math.min(56, Math.floor((across() - 8 * gap) / 7))), ch = Math.round(cw * (wide ? 60 / 44 : 1.36)), W = 7 * cw + 8 * gap, H = wide ? 330 : Math.min(400, Math.max(270, Math.floor(innerHeight / u - 330)))
    let g!: Solitaire, began = 0, over = false, run = 0
    const board = h('div', { class: 'baize', style: `width:${px(W)};height:${px(H)};--cw:${px(cw)};--ch:${px(ch)}` }), said = h('span', { class: 'say' })
    const colX = (i: number) => gap + i * (cw + gap), rowY = ch + gap * 3
    function deal() { cancelAnimationFrame(run); g = new Solitaire(store.get('cards') === '3' ? 3 : 1); began = 0; over = false; paint() }
    const place = (el: HTMLElement, x: number, y: number) => { el.style.left = px(x); el.style.top = px(y); return el }
    function face(c: number, pile: Pile, n: number, x: number, y: number) {
      const el = h('button', { type: 'button', class: `pcard${red(c) ? ' red' : ''}`, 'data-pile': pile, 'data-n': n, 'data-c': c, 'aria-label': `${WORDS[rank(c)]} of ${NAMES[suit(c)]}` }, h('span', null, RANKS[rank(c)], pip(suit(c))), h('b', null, rank(c) > 9 ? RANKS[rank(c)] : pip(suit(c))))
      return place(el, x, y)
    }
    const slot = (pile: Pile | 'stock', x: number, y: number, label: string, ...kids: Node[]) => place(h('div', { class: 'slot', 'data-pile': pile, 'aria-label': label }, ...kids), x, y)
    function paint() {
      const had = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.baize [data-c], .baize .deck'), focus = had && board.contains(had) ? had.dataset.c ?? 'deck' : ''
      const t = g.t, kids: HTMLElement[] = []
      kids.push(place(h('button', { type: 'button', class: `pcard deck${t.stock.length ? ' back' : ' out'}`, 'aria-label': t.stock.length ? `Turn over a card, ${t.stock.length} left` : t.waste.length ? 'Go through the pile again' : 'The pile is empty' }), colX(0), gap))
      const showing = Math.min(g.draw, t.waste.length)
      for (let i = 0; i < showing; i++) { const el = face(t.waste[t.waste.length - showing + i], 'waste', 1, colX(1) + i * (wide ? 14 : 10), gap); if (i < showing - 1) { el.removeAttribute('data-pile'); el.tabIndex = -1 } kids.push(el) }
      t.homes.forEach((l, i) => { kids.push(slot(`home${i}`, colX(3 + i), gap, 'Home', h('span', null, 'A'))); if (l.length) kids.push(face(l.at(-1)!, `home${i}`, 1, colX(3 + i), gap)) })
      t.rows.forEach((r, i) => {
        kids.push(slot(`row${i}`, colX(i), rowY, 'Empty column'))
        r.down.forEach((_, k) => kids.push(place(h('div', { class: 'pcard back', 'data-pile': `row${i}` }), colX(i), rowY + k * 5)))
        const y = rowY + r.down.length * 5, fan = Math.min(wide ? 17 : 15, (H - 4 - ch - y) / Math.max(1, r.up.length - 1))
        r.up.forEach((c, k) => kids.push(face(c, `row${i}`, r.up.length - k, colX(i), Math.floor(y + k * fan))))
      })
      if (g.easy) kids.push(h('button', { type: 'button', class: 'btn main easy', onclick: finish }, 'Finish It'))
      fill(board, kids)
      if (focus) (focus === 'deck' ? board.querySelector<HTMLElement>('.deck') : board.querySelector<HTMLElement>(`[data-c="${focus}"]`))?.focus()
      said.textContent = g.won ? quip('cards') : `${g.moves} ${g.moves === 1 ? 'move' : 'moves'}`
    }
    function did(ok: boolean) {
      if (!ok) { cue('no'); return }
      began ||= Date.now()
      cue('place'); paint()
      if (g.won && !over) won()
    }
    function finish() { const step = () => { if (!w.isConnected || !g.finish()) return; paint(); cue('place'); if (g.won) won(); else setTimeout(step, 70) }; step() }
    function won() {
      over = true; cue('win')
      const s = Math.max(1, Math.round((Date.now() - began) / 1000)), old = best('cards'), top = !old || s < old
      if (top) store.set('best-cards', String(s))
      const say = (n: number) => n < 60 ? `${n} seconds` : `${Math.floor(n / 60)} min ${n % 60} s`
      toast(`${quip('cards')} ${count(g.moves, 'move')}, ${say(s)}. ${top ? quip('best') : `Your best is ${say(old)}.`}`)
      if (!calm()) bounce()
    }
    /** What everyone remembers. */
    function bounce() {
      const c = h('canvas', { width: W, height: H, class: 'bounce', 'aria-hidden': 'true' }), x = c.getContext('2d')!, own = !plain(); board.append(c)
      let k = 0, at = { x: 0, y: 0, vx: 0, vy: 0, c: 0 }
      const send = () => { const i = k % 4; at = { x: colX(3 + i), y: gap, vx: (Math.random() * 3 + 1.2) * (Math.random() < 0.7 ? -1 : 1), vy: -Math.random() * 3, c: i * 13 + 12 - Math.floor(k / 4) }; k++ }
      send()
      const frame = () => {
        if (!c.isConnected) return
        for (let n = 0; n < 2; n++) {
          at.x += at.vx; at.y += at.vy; at.vy += 0.35
          if (at.y > H - ch) { at.y = H - ch; at.vy *= -0.82 }
          const X = Math.round(at.x), Y = Math.round(at.y)
          x.fillStyle = '#000'; x.fillRect(X, Y, cw, ch); x.fillStyle = '#fff'; x.fillRect(X + 1, Y + 1, cw - 2, ch - 2); x.fillStyle = red(at.c) ? '#d00000' : '#000'; x.font = '12px W95FA'; x.fillText(RANKS[rank(at.c)], X + 4, Y + 13); if (own) stampOn(x, scheme().art, hues().ink, X + Math.floor(cw / 2) - 9, Y + Math.floor(ch / 2) - 7, 2); else x.fillRect(X + cw / 2 - 4, Y + ch / 2 - 4, 8, 8)
          if (at.x < -cw || at.x > W) { if (k >= 52) return; send() }
        }
        run = requestAnimationFrame(frame)
      }
      run = requestAnimationFrame(frame)
    }

    // Tap a card and it goes where it can. Or drag it.
    let drag: { pile: Pile; n: number; x: number; y: number; els: HTMLElement[]; on: boolean } | null = null, dragged = false
    board.addEventListener('pointerdown', e => {
      const el = (e.target as Element).closest<HTMLElement>('.pcard[data-c][data-pile]')
      dragged = false
      if (!el || e.button || g.won) return
      const pile = el.dataset.pile as Pile, n = +el.dataset.n!
      drag = { pile, n, x: e.clientX, y: e.clientY, on: false, els: [...board.querySelectorAll<HTMLElement>(`.pcard[data-c][data-pile="${pile}"]`)].filter(c => +c.dataset.n! <= n) }
    })
    board.addEventListener('pointermove', e => {
      if (!drag) return
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y
      if (!drag.on) { if (Math.hypot(dx, dy) < 5 * u) return; drag.on = dragged = true; board.setPointerCapture(e.pointerId); drag.els.forEach(c => c.classList.add('held')) }
      drag.els.forEach(c => { c.style.transform = `translate(${dx}px, ${dy}px)` })
    })
    const drop = (e: PointerEvent) => {
      const d = drag
      drag = null
      if (!d?.on) return
      const a = d.els[0].getBoundingClientRect(), over = new Map<string, number>()
      for (const c of board.querySelectorAll<HTMLElement>('[data-pile]')) { if (d.els.includes(c)) continue; const b = c.getBoundingClientRect(), area = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)); if (area) over.set(c.dataset.pile!, Math.max(area, over.get(c.dataset.pile!) ?? 0)) }
      const cards = g.lift(d.pile, d.n), to = e.type === 'pointerup' && [...over].sort((p, q) => q[1] - p[1]).map(o => o[0]).find(p => p !== d.pile && p !== 'waste' && g.fits(cards, p as Pile)) as Pile | undefined
      if (to) did(g.move(d.pile, d.n, to)); else paint()
    }
    board.addEventListener('pointerup', drop); board.addEventListener('pointercancel', drop)
    board.addEventListener('click', e => {
      if (dragged) { dragged = false; return }
      const el = (e.target as Element).closest<HTMLElement>('button.pcard')
      if (!el || g.won) return
      if (el.classList.contains('deck')) return did(g.deal())
      if (!el.dataset.pile) return
      const pile = el.dataset.pile as Pile, n = +el.dataset.n!, to = g.best(pile, n)
      did(!!to && g.move(pile, n, to))
    })
    const back = () => { if (g.undo()) { cue('undo'); paint() } else cue('no') }
    const w: HTMLElement = win({ title: 'Solitaire', cls: 'cards', pic: 'cards', close: () => { cancelAnimationFrame(run); closeMini('cards') },
      menu: menuButton('Game', () => [{ name: 'Deal', run: deal }, { name: 'Undo', keys: 'Ctrl+Z', off: !g.canUndo, run: back }, null, ...([1, 3] as const).map(n => ({ name: n === 1 ? 'Draw One' : 'Draw Three', on: g.draw === n, run: () => { store.set('cards', String(n)); deal() } }))]), status: h('div', { class: 'statusbar' }, said) }, board)
    w.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopPropagation(); back() } })
    deal()
    return w
  })
}

// ---- Snake
/** What there is to eat, by the scheme's picture. */
const EATS: Partial<Record<Sprite, string>> = { heart: 'heart', star: 'star', bow: 'bow', bat: 'bat', skull: 'skull', rose: 'rose', bolt: 'bolt', crown: 'crown', leaf: 'leaf', daisy: 'daisy', tulip: 'tulip', shroom: 'mushroom', snail: 'snail', cherry: 'cherry', mohawk: 'punk', moon: 'moon', sparkle: 'sparkle', fly: 'butterfly', bubble: 'bubble', fish: 'fish', snow: 'snowflake', disc: 'record', anchor: 'anchor', shell: 'shell', shoe: 'shoe', horse: 'horseshoe', book: 'book', cup: 'cup', quill: 'quill', slipper: 'slipper', lips: 'kiss', gem: 'gem', smile: 'smile', ball: 'mirror ball', candle: 'candle', plaid: 'patch', gear: 'gear', tape: 'tape', camera: 'camera', sun: 'sun', cloud: 'cloud', peak: 'mountain', tv: 'TV' }
const CLASSIC = ['#17131f', '#ff5fa2', '#ffd23e', '#2f5fe0', '#1e9e4a', '#f07818', '#8a3fd0'], TURNS: Record<string, Turn> = { arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right', w: 'up', s: 'down', a: 'left', d: 'right' }
export function snake() {
  mini('snake', () => {
    const [W, H, C] = [20, 16, 12], cell = room() === 'slim' ? Math.max(11, Math.min(20, Math.floor(across() / W))) : C, c = h('canvas', { width: W * C, height: H * C, style: `width:${px(W * cell)};height:${px(H * cell)}` }), x = c.getContext('2d')!, score = h('output', { class: 'led', 'aria-label': 'Score' }), top = h('output', { class: 'led', 'aria-label': 'Best' })
    const note = h('p', { class: 'sign' }), pit = h('div', { class: 'pit', tabindex: '0', role: 'application', 'aria-label': 'Snake. Steer with the arrow keys.' }, c, note)
    let g = new Snake(W, H), wait = 0, paused = false
    const speed = () => Math.max(70, 150 - g.score * 2.5)
    function paint() {
      const own = !plain(), { ink, paper, dark } = hues(), PAINTS = own ? ['#000', ink[0], ink[1], ink[2], ink[0], ink[2], ink[1]] : CLASSIC
      x.fillStyle = own ? paper : '#fffdf6'; x.fillRect(0, 0, c.width, c.height)
      x.fillStyle = own ? ink[0] : '#efeadb'; x.globalAlpha = own ? 0.1 : 1; for (let j = 0; j < H; j++) for (let i = j % 2; i < W; i += 2) x.fillRect(i * C, j * C, C, C)
      x.globalAlpha = 1
      const [bx, by, bc] = g.blob
      if (g.state !== 'won' && own) stampOn(x, scheme().art, ink, bx * C + 1, by * C + 1, 1, dark ? '#fff' : '#000')
      else if (g.state !== 'won') { x.fillStyle = '#000'; x.fillRect(bx * C + 3, by * C + 1, 6, 10); x.fillRect(bx * C + 1, by * C + 3, 10, 6); x.fillStyle = PAINTS[bc]; x.fillRect(bx * C + 3, by * C + 2, 6, 8); x.fillRect(bx * C + 2, by * C + 3, 8, 6); x.fillStyle = '#fff'; x.fillRect(bx * C + 3, by * C + 3, 2, 2) }
      for (let i = g.body.length - 1; i >= 0; i--) { const [a, b] = g.body[i]; x.fillStyle = '#000'; x.fillRect(a * C, b * C, C, C); x.fillStyle = PAINTS[i ? g.paint[i - 1] || 1 : 1]; x.fillRect(a * C + 1, b * C + 1, C - 2, C - 2); if (!i) { x.fillStyle = '#fff'; x.fillRect(a * C + 2, b * C + 3, 3, 4); x.fillRect(a * C + 7, b * C + 3, 3, 4); x.fillStyle = '#000'; x.fillRect(a * C + 3, b * C + 4, 1, 2); x.fillRect(a * C + 8, b * C + 4, 1, 2) } }
      score.textContent = led(g.score); top.textContent = led(best('snake'))
      const over = g.state === 'lost' || g.state === 'won'
      note.hidden = g.state === 'play' && !paused
      note.textContent = over ? `${g.state === 'won' ? 'You filled the page!' : quip('splat')} Press Enter or tap to go again.` : paused ? `${quip('pause')} Steer to go on.` : `${plain() ? 'Eat paint.' : `Eat every ${EATS[scheme().art] ?? 'one'} you see.`} Arrow keys, or swipe.`
    }
    function loop() {
      clearTimeout(wait)
      if (g.state !== 'play' || paused) return
      wait = window.setTimeout(() => {
        if (!w.isConnected || w.classList.contains('min') || document.hidden) { paused = true; return paint() }
        if (g.step()) cue('place')
        if (g.state !== 'play') { const n = g.score, record = n > best('snake'); if (record) store.set('best-snake', String(n)); cue(g.state === 'won' || record ? 'win' : 'no'); if (record) toast(`${count(n, 'point')}. ${quip('best')}`) }
        paint(); loop()
      }, speed())
    }
    const steer = (t: Turn) => { const idle = g.state !== 'play' || paused; paused = false; g.turn(t); paint(); if (idle) loop() }
    const again = () => { clearTimeout(wait); g = new Snake(W, H); paused = false; paint(); pit.focus() }
    const over = () => g.state === 'lost' || g.state === 'won'
    pit.addEventListener('keydown', e => { const t = !e.ctrlKey && !e.metaKey && !e.altKey && TURNS[e.key.toLowerCase()]; if (t) { e.preventDefault(); steer(t) } else if (e.key === 'Enter' && over()) { e.preventDefault(); again() } else if (e.key === ' ' && g.state === 'play') { e.preventDefault(); paused = !paused; paint(); loop() } })
    pit.addEventListener('blur', () => { if (g.state === 'play') { paused = true; paint() } })
    let from: { x: number; y: number } | null = null
    pit.addEventListener('pointerdown', e => { if (over()) { again(); return } from = { x: e.clientX, y: e.clientY }; pit.setPointerCapture(e.pointerId) })
    pit.addEventListener('pointermove', e => { if (!from) return; const dx = e.clientX - from.x, dy = e.clientY - from.y; if (Math.max(Math.abs(dx), Math.abs(dy)) < 14 * u) return; steer(Math.abs(dx) > Math.abs(dy) ? dx > 0 ? 'right' : 'left' : dy > 0 ? 'down' : 'up'); from = { x: e.clientX, y: e.clientY } })
    for (const t of ['pointerup', 'pointercancel'] as const) pit.addEventListener(t, () => { from = null })
    const w: HTMLElement = win({ title: 'Snake', cls: 'snake', pic: 'snake', close: () => { off(); clearTimeout(wait); closeMini('snake') } }, h('div', { class: 'scores' }, h('label', null, 'Score', score), h('button', { type: 'button', class: 'btn', onclick: again }, 'New'), h('label', null, 'Best', top)), pit), off = onTheme(paint)
    paint()
    setTimeout(() => pit.focus(), 0)
    return w
  })
}

// ---- The sliding puzzle, cut from one of your own pictures
export function puzzle() {
  mini('puzzle', () => {
    const SIDE = room() === 'slim' ? Math.max(200, Math.min(380, across())) : 240, sizes: [number, string][] = [[3, 'Easy, 3 by 3'], [4, 'Medium, 4 by 4'], [5, 'Hard, 5 by 5']]
    let n = [3, 4, 5].find(v => String(v) === store.get('puzzle')) ?? 3, g = new Slide(n), numbers = store.get('puzzle-numbers') !== 'off', source: { name: string; image: ImageBitmap } | null = null, arts: { name: string; thumb: Blob }[] = [], peek = false
    const board = h('div', { class: 'slide', style: `width:${px(SIDE)};height:${px(SIDE)}` }), said = h('span', { class: 'say' })
    function piece(v: number) {
      const s = SIDE / n, c = h('canvas', { width: s * 2, height: s * 2, 'aria-hidden': 'true' }), x = c.getContext('2d')!
      x.fillStyle = '#fff'; x.fillRect(0, 0, s * 2, s * 2)
      if (!source && !plain()) { const { ink } = hues(), k = SIDE * 2 / 11; x.fillStyle = `color-mix(in srgb, ${ink[0]} 30%, #fff)`; x.fillRect(0, 0, s * 2, s * 2); stampOn(x, scheme().art, ink, k - v % n * s * 2, k - Math.floor(v / n) * s * 2, k, '#000') }
      if (source) { const m = source.image, q = Math.min(m.width, m.height); x.imageSmoothingQuality = 'high'; x.drawImage(m, (m.width - q) / 2 + v % n * q / n, (m.height - q) / 2 + Math.floor(v / n) * q / n, q / n, q / n, 0, 0, s * 2, s * 2) }
      return c
    }
    let cut: HTMLCanvasElement[] = []
    const recut = () => { cut = Array.from({ length: n * n }, (_, v) => piece(v)); paint() }
    function paint() {
      const focus = Number((document.activeElement as HTMLElement | null)?.dataset.v ?? -1), done = g.done || peek
      board.classList.toggle('done', done)
      fill(board, (done ? g.at.map((_, i) => i) : g.at).map((v, i) => v === n * n - 1 && !done ? null : h('button', { type: 'button', 'data-v': v, 'aria-label': `Piece ${v + 1}, row ${Math.floor(i / n) + 1}, column ${i % n + 1}`, style: `width:${100 / n}%;height:${100 / n}%;left:${i % n * 100 / n}%;top:${Math.floor(i / n) * 100 / n}%`, onclick: () => push(i) }, cut[v], numbers && !done && h('span', null, v + 1))))
      if (focus >= 0) board.querySelector<HTMLElement>(`[data-v="${focus}"]`)?.focus()
      const b = best(`puzzle${n}`)
      said.textContent = `${g.moves} ${g.moves === 1 ? 'move' : 'moves'}${b ? `, best ${b}` : ''}`
    }
    function push(i: number) {
      if (peek || g.done) return
      if (!g.push(i)) return cue('no')
      cue('tap'); paint()
      if (g.done) { const b = best(`puzzle${n}`), top = !b || g.moves < b; if (top) store.set(`best-puzzle${n}`, String(g.moves)); cue('win'); toast(`${quip('puzzle')} ${source ? `${source.name}, ${count(g.moves, 'move')}` : count(g.moves, 'move')}.${top ? ` ${quip('best')}` : ''}`); paint() }
    }
    const deal = () => { g = new Slide(n); peek = false; recut() }
    async function use(name: string, b: Blob) { try { const image = await createImageBitmap(b); source?.image.close(); source = { name, image }; if (g.moves && !g.done) recut(); else deal() } catch { toast(trouble('badpic')) } }
    const browse = () => { const i = h('input', { type: 'file', accept: 'image/*' }); i.onchange = () => { const f = i.files?.[0]; if (f) void use(f.name.replace(/\.\w+$/, ''), f) }; i.click() }
    const load = async () => { arts = (await shelf.all().catch(() => [])).flatMap(a => a.thumb ? [{ name: a.name, thumb: a.thumb }] : []) }
    board.addEventListener('keydown', e => { const o = g.gap, t = { ArrowLeft: o % n < n - 1 && o + 1, ArrowRight: o % n > 0 && o - 1, ArrowUp: o + n < n * n && o + n, ArrowDown: o >= n && o - n }[e.key]; if (t === undefined) return; e.preventDefault(); if (t !== false) push(t) })
    const look: HTMLButtonElement = h('button', { type: 'button', class: 'btn', 'aria-pressed': 'false', onclick: () => { peek = !peek; look.setAttribute('aria-pressed', String(peek)); paint() } }, 'Peek')
    const w: HTMLElement = win({ title: 'Picture Puzzle', cls: 'puzzle', pic: 'puzzle', close: () => { off(); source?.image.close(); closeMini('puzzle') },
      menu: menuButton('Game', () => { void load(); return [{ name: 'Mix It Up', run: () => { deal(); look.setAttribute('aria-pressed', 'false') } }, null, ...sizes.map(([v, t]) => ({ name: t, on: v === n, run: () => { n = v; store.set('puzzle', String(v)); deal(); refit(w) } })), null, { name: 'Numbers', on: numbers, run: () => { numbers = !numbers; store.set('puzzle-numbers', numbers ? 'on' : 'off'); paint() } }, { name: 'Picture', sub: [...arts.slice(0, 10).map(a => ({ name: a.name, on: a.name === source?.name, run: () => void use(a.name, a.thumb) })), ...(arts.length ? [null] : []), { name: 'Open a Photo...', run: browse }] }] }) },
      board, h('div', { class: 'row' }, h('span', { class: 'grow' }, said), look, h('button', { type: 'button', class: 'btn', onclick: () => { deal(); look.setAttribute('aria-pressed', 'false') } }, 'Mix'))), off = onTheme(() => { if (!source) recut() })
    recut()
    // Your latest picture, once it's been found.
    void load().then(() => { if (arts[0] && w.isConnected) void use(arts[0].name, arts[0].thumb) })
    return w
  })
}

// ---- Color Match
/** A color a little way from this one, so the answer isn't the same every time. */
const near = (hex: string) => [1, 3, 5].map(i => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * (0.85 + Math.random() * 0.3))))) as RGB
export function match() {
  mini('match', () => {
    const ROUNDS = 5
    let goal: RGB = [0, 0, 0], at = [0, 0, 0], round = 0, total = 0, shown = false
    const mine = (): RGB => fromHsv(at[0], at[1] / 100, at[2] / 100), css = (c: RGB) => `rgb(${c.join()})`
    const left = h('div', { role: 'img', 'aria-label': 'The color to match' }), right = h('div', { role: 'img', 'aria-label': 'Your color' }), pair = h('div', { class: 'pair' }, left, right), line = h('p', { class: 'verdict', role: 'status' }), place = h('span', { class: 'muted' })
    const dials = (['Hue', 'Strength', 'Light'] as const).map((n, i) => { const r = h('input', { type: 'range', min: '0', max: i ? '100' : '359', 'aria-label': n, oninput: () => { at[i] = +r.value; paint() } }); return r })
    const go: HTMLButtonElement = h('button', { type: 'button', class: 'btn main', onclick: () => shown ? next() : check() })
    function paint() { left.style.background = css(goal); right.style.background = css(mine()); pair.classList.toggle('shown', shown); dials.forEach((d, i) => { d.value = String(at[i]); d.disabled = shown }); go.textContent = !shown ? 'Check' : round < ROUNDS ? 'Next' : 'Play Again'; place.textContent = `${round} of ${ROUNDS}` }
    function next() {
      if (round >= ROUNDS) { round = 0; total = 0 }
      round++; shown = false
      // Every other one is a shade of the color scheme being worn.
      const own = !plain() && round % 2 === 1
      goal = own ? near(hues().ink[(round - 1) / 2]) : fromHsv(Math.random() * 360, 0.12 + Math.random() * 0.8, 0.28 + Math.random() * 0.68)
      at = [Math.floor(Math.random() * 360), 50, 60]
      line.textContent = `Mix the right side until it matches the left.${own ? ` This one is a shade from ${currentTheme()}.` : ''}`
      paint()
    }
    function check() {
      const s = closeness(goal, mine()), off = critique(goal, mine())
      shown = true; total += s; cue(s >= 85 ? 'correct' : 'tap')
      line.textContent = `${s} out of 100. ${off.length ? `A bit ${off.join(' and ')}.`.replace(/ too /g, ' too ') : quip('exact')}`
      if (round === ROUNDS) { const avg = Math.round(total / ROUNDS), top = avg > best('match'); if (top) store.set('best-match', String(avg)); line.textContent += ` Average ${avg}${top ? `. ${quip('best')}` : `, best ${best('match')}.`}`; if (top) cue('win') }
      paint()
    }
    const w = win({ title: 'Color Match', cls: 'match', pic: 'match', close: () => closeMini('match') }, pair, h('div', { class: 'huebars' }, dials.map((d, i) => h('label', null, h('span', null, ['Hue', 'Strength', 'Light'][i]), d))), line, h('div', { class: 'row' }, h('span', { class: 'grow' }, place), go))
    next()
    return w
  })
}

// ---- The folder they live in
const GAMES: [Parameters<typeof picture>[0], string, () => void][] = [['cards', 'Solitaire', solitaire], ['mines', 'Minesweeper', minesweeper], ['snake', 'Snake', snake], ['puzzle', 'Picture Puzzle', puzzle], ['match', 'Color Match', match]]
export function games() {
  mini('games', () => {
    const w: HTMLElement = win({ title: 'Games', cls: 'games', pic: 'games', close: () => closeMini('games') }, h('div', { class: 'toybox' }, GAMES.map(([p, n, run]) => h('button', { type: 'button', onclick: () => { if (room() === 'slim') away(w, 'min'); run() } }, picture(p), h('span', null, n)))), h('div', { class: 'statusbar' }, spoken('span', () => quip('shelf'))))
    return w
  })
}
export const gameItems = () => GAMES.map(([, name, run]) => ({ name, run }))
