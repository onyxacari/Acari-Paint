// Builds the interface font from the dots in font.json, so that every edge falls exactly on a screen pixel.
// The dots are those of W95FA by Alina Sava (SIL Open Font License 1.1), whose own file sets them a fraction off the grid.
// Usage: npm run font
import { readFileSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

// Twelve dots to the size, so 12px gives one pixel a dot. Windows rounds sizes, so it has to be a whole number.
const DOT = 100, EM = 12 * DOT, FAMILY = 'Wet Paint Sans'
const src = JSON.parse(readFileSync(new URL('font.json', import.meta.url), 'utf8'))
const chars = Object.keys(src).map(Number).sort((a, b) => a - b)
const glyphs = [{ adv: 6, x: 0, top: 8, rows: ['.####', '.#..#', '.#..#', '.#..#', '.#..#', '.#..#', '.#..#', '.####'] }, ...chars.map(c => src[c])]
const u8 = v => [v & 255], u16 = v => [v >> 8 & 255, v & 255], u32 = v => [...u16(v >>> 16), ...u16(v & 65535)], str = s => [...Buffer.from(s, 'latin1')], utf16 = s => [...s].flatMap(c => u16(c.charCodeAt(0)))

/** The outlines round a glyph's dots, filled side on the right. Corners that only touch are kept apart. */
function outlines(g) {
  const on = new Set()
  g.rows?.forEach((r, y) => [...r].forEach((c, x) => { if (c === '#') on.add((g.x + x) + ',' + (g.top - y)) }))
  const has = (x, y) => on.has(x + ',' + y), edges = new Map(), put = (a, b) => { const k = a.join(); edges.set(k, [...edges.get(k) ?? [], b]) }
  // A dot at (x, y) covers x to x+1 and y-1 to y.
  for (const k of on) {
    const [x, y] = k.split(',').map(Number)
    if (!has(x, y + 1)) put([x, y], [x + 1, y])
    if (!has(x + 1, y)) put([x + 1, y], [x + 1, y - 1])
    if (!has(x, y - 1)) put([x + 1, y - 1], [x, y - 1])
    if (!has(x - 1, y)) put([x, y - 1], [x, y])
  }
  const loops = []
  while (edges.size) {
    const start = edges.keys().next().value, loop = []
    let at = start.split(',').map(Number), dir = null
    do {
      const k = at.join(), l = edges.get(k)
      // Where two dots meet at a corner, turn right, staying on the same dot.
      const i = l.length > 1 && dir ? l.findIndex(b => b[0] - at[0] === dir[1] && b[1] - at[1] === -dir[0]) : 0, to = l.splice(Math.max(0, i), 1)[0]
      if (!l.length) edges.delete(k)
      const d = [to[0] - at[0], to[1] - at[1]]
      if (!dir || d[0] !== dir[0] || d[1] !== dir[1]) loop.push(at)
      dir = d
      at = to
    } while (at.join() !== start)
    const a = loop.at(-1), b = loop[0], c = loop[1]
    if ((a[0] === b[0] && b[0] === c[0]) || (a[1] === b[1] && b[1] === c[1])) loop.shift()
    loops.push(loop.map(p => [p[0] * DOT, p[1] * DOT]))
  }
  return loops
}
const box = l => { const p = l.flat(); return p.length ? [Math.min(...p.map(v => v[0])), Math.min(...p.map(v => v[1])), Math.max(...p.map(v => v[0])), Math.max(...p.map(v => v[1]))] : [0, 0, 0, 0] }
const glyf = [], loca = [0], boxes = []
let points = 0, contours = 0
for (const g of glyphs) {
  const l = outlines(g), b = box(l)
  boxes.push(b)
  if (l.length) {
    const flat = l.flat()
    points = Math.max(points, flat.length); contours = Math.max(contours, l.length)
    let n = -1
    glyf.push(...u16(l.length), ...b.flatMap(u16), ...l.flatMap(c => u16(n += c.length)), ...u16(0), ...flat.map(() => 1))
    for (const k of [0, 1]) flat.forEach((p, i) => glyf.push(...u16(p[k] - (i ? flat[i - 1][k] : 0))))
    while (glyf.length % 4) glyf.push(0)
  }
  loca.push(glyf.length)
}
// Runs of neighbouring characters, then the end marker every table needs.
const runs = []
chars.forEach((c, i) => { const r = runs.at(-1); if (r && c === r.to + 1) r.to = c; else runs.push({ from: c, to: c, id: i + 1 }) })
runs.push({ from: 65535, to: 65535, id: 0 })
const n = runs.length, pow = 2 ** Math.floor(Math.log2(n)), sub = [...u16(n * 2), ...u16(pow * 2), ...u16(Math.log2(pow)), ...u16((n - pow) * 2), ...runs.flatMap(r => u16(r.to)), ...u16(0), ...runs.flatMap(r => u16(r.from)), ...runs.flatMap(r => u16(r.from === 65535 ? 1 : r.id - r.from)), ...runs.flatMap(() => u16(0))]
const names = [[0, 'Copyright Alina Sava. Regridded for Wet Paint.'], [1, FAMILY], [2, 'Regular'], [3, FAMILY + ' 1'], [4, FAMILY], [5, 'Version 1.000'], [6, 'WetPaintSans'], [13, 'SIL Open Font License 1.1'], [14, 'https://openfontlicense.org']]
let at = 0
const records = names.flatMap(([id, s]) => { const r = [...u16(3), ...u16(1), ...u16(0x409), ...u16(id), ...u16(s.length * 2), ...u16(at)]; at += s.length * 2; return r })
const all = boxes.filter(b => b[2]), wide = Math.max(...glyphs.map(g => g.adv)) * DOT, UP = 10 * DOT, DOWN = 2 * DOT, lo = Math.min(...all.map(b => b[0])), hi = Math.max(...all.map(b => b[2])), bot = Math.min(...all.map(b => b[1])), top = Math.max(...all.map(b => b[3]))
const inked = boxes.flatMap((b, i) => b[3] > b[1] ? [i] : [])
const tables = {
  'OS/2': [...u16(4), ...u16(500), ...u16(400), ...u16(5), ...u16(0), ...u16(650), ...u16(600), ...u16(0), ...u16(75), ...u16(650), ...u16(600), ...u16(0), ...u16(350), ...u16(DOT), ...u16(4 * DOT), ...u16(0), ...new Array(10).fill(0), ...u32(3), ...u32(0), ...u32(0), ...u32(0), ...str('WETP'), ...u16(0x40), ...u16(chars[0]), ...u16(Math.min(65535, chars.at(-1))), ...u16(UP), ...u16(-DOWN), ...u16(0), ...u16(top), ...u16(-bot), ...u32(1), ...u32(0), ...u16(6 * DOT), ...u16(8 * DOT), ...u16(0), ...u16(32), ...u16(1)],
  // Windows smooths ordinary letters whatever a page asks for, but draws color fonts dot for dot. So this is one:
  // each letter is a single layer of itself, in entry 65535, which means whatever color the text has.
  COLR: [...u16(0), ...u16(inked.length), ...u32(14), ...u32(14 + inked.length * 6), ...u16(inked.length), ...inked.flatMap((g, i) => [...u16(g), ...u16(i), ...u16(1)]), ...inked.flatMap(g => [...u16(g), ...u16(65535)])],
  CPAL: [...u16(0), ...u16(1), ...u16(1), ...u16(1), ...u32(14), ...u16(0), 0, 0, 0, 255],
  cmap: [...u16(0), ...u16(1), ...u16(3), ...u16(1), ...u32(12), ...u16(4), ...u16(sub.length + 6), ...u16(0), ...sub],
  // Asks for no smoothing at any size.
  gasp: [...u16(0), ...u16(1), ...u16(65535), ...u16(1)],
  glyf,
  head: [...u32(0x10000), ...u32(0x10000), ...u32(0), ...u32(0x5f0f3cf5), ...u16(3), ...u16(EM), ...u32(0), ...u32(0xdf000000), ...u32(0), ...u32(0xdf000000), ...u16(lo), ...u16(bot), ...u16(hi), ...u16(top), ...u16(0), ...u16(8), ...u16(2), ...u16(1), ...u16(0)],
  hhea: [...u32(0x10000), ...u16(UP), ...u16(-DOWN), ...u16(0), ...u16(wide), ...u16(lo), ...u16(Math.min(...glyphs.map((g, i) => g.adv * DOT - boxes[i][2]))), ...u16(hi), ...u16(1), ...u16(0), ...u16(0), ...new Array(8).fill(0), ...u16(0), ...u16(glyphs.length)],
  hmtx: glyphs.flatMap((g, i) => [...u16(g.adv * DOT), ...u16(boxes[i][0])]),
  loca: loca.flatMap(u32),
  maxp: [...u32(0x10000), ...u16(glyphs.length), ...u16(points), ...u16(contours), ...u16(0), ...u16(0), ...u16(2), ...new Array(16).fill(0)],
  name: [...u16(0), ...u16(names.length), ...u16(6 + names.length * 12), ...records, ...names.flatMap(([, s]) => utf16(s))],
  post: [...u32(0x30000), ...u32(0), ...u16(-2 * DOT), ...u16(DOT), ...u32(0), ...new Array(16).fill(0)],
}
const pad = b => Buffer.concat([b, Buffer.alloc(-b.length & 3)]), sum = b => { let s = 0; for (let i = 0; i < b.length; i += 4) s = (s + b.readUInt32BE(i)) >>> 0; return s }
const tags = Object.keys(tables).sort((a, b) => a < b ? -1 : 1), raw = tags.map(t => Buffer.from(tables[t])), k = 2 ** Math.floor(Math.log2(tags.length))
let off = 12 + tags.length * 16
const dir = Buffer.from([...u32(0x10000), ...u16(tags.length), ...u16(k * 16), ...u16(Math.log2(k)), ...u16(tags.length * 16 - k * 16), ...tags.flatMap((t, i) => { const r = [...str(t), ...u32(sum(pad(raw[i]))), ...u32(off), ...u32(raw[i].length)]; off += pad(raw[i]).length; return r })])
const sums = raw.map(b => sum(pad(b)))
raw[tags.indexOf('head')].writeUInt32BE((0xb1b0afba - sum(Buffer.concat([dir, ...raw.map(pad)]))) >>> 0, 8)
const small = raw.map(b => { const z = deflateSync(b, { level: 9 }); return z.length < b.length ? z : b })
let pos = 44 + tags.length * 20
const entries = tags.flatMap((t, i) => { const e = [...str(t), ...u32(pos), ...u32(small[i].length), ...u32(raw[i].length), ...u32(sums[i])]; pos += pad(small[i]).length; return e })
writeFileSync(new URL('../client/src/font.woff', import.meta.url), Buffer.concat([Buffer.from([...str('wOFF'), ...u32(0x10000), ...u32(pos), ...u16(tags.length), ...u16(0), ...u32(off), ...u16(1), ...u16(0), ...new Array(20).fill(0), ...entries]), ...small.map(pad)]))
console.log(chars.length + ' characters, ' + pos + ' bytes')
