// Turns the aesthetics document into client/src/themes.json.
// Usage: npm run themes -- "path/to/reorganized-aesthetics.md"
import { readFileSync, writeFileSync } from 'node:fs'
import { skins } from './skins.mjs'

const src = process.argv[2]
if (!src) { console.error('Usage: npm run themes -- "path/to/reorganized-aesthetics.md"'); process.exit(1) }

// Names shown in the picker. Everything else keeps the document's name.
const LABELS = { 'Art Hoe': 'Sunny Sketchbook', Kinderwhore: 'Riot Grrrl' }
const lin = v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
const lum = h => { const [r, g, b] = rgb(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
const mix = (a, b, t) => { const A = rgb(a), B = rgb(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('') }
/** Pure black and pure white glare on a screen, so both are taken down a touch. */
const soften = h => typeof h !== 'string' ? h : /^#f{6}$/i.test(h) ? '#fdfcf9' : /^#0{6}$/.test(h) ? '#121113' : h
const isHex = v => /^#[0-9a-f]{6}$/i.test(v ?? '')
const hexIn = v => v?.match(/#[0-9a-f]{6}\b/i)?.[0]
/** Nudges a colour towards black or white until it reads on every given background. */
function readable(c, backs, min) {
  const to = lum(backs[0]) > 0.3 ? '#000000' : '#ffffff'
  for (let t = 0; t <= 1; t += 0.05) { const m = mix(c, to, t); if (backs.every(b => contrast(m, b) >= min)) return m }
  return to
}

const themes = []
let t = null, group = '', css = false, section = '', decl = ''
for (const line of readFileSync(src, 'utf8').split(/\r?\n/)) {
  let m
  if ((m = /^## \d+\. (\S+)/.exec(line))) group = m[1].replace('-Core', '')
  if ((m = /^### AESTHETIC NAME: (.+)/.exec(line))) themes.push(t = { name: m[1].trim(), group, vars: {}, alt: null })
  if (!t) continue
  if (line.startsWith('#### ')) section = line
  if (line.startsWith('```')) { css = line.startsWith('```css'); decl = ''; continue }
  if (css) {
    // Only a theme's first token sheet counts. Later copies in the document repeat it.
    if (/:root/.test(line)) t.sheets = (t.sheets ?? 0) + 1
    if (!t.sheets || t.sheets > 1) continue
    decl += ' ' + line.trim()
    if (line.includes(';')) {
      if ((m = /(--[\w-]+):\s*(.+?);/.exec(decl))) t.vars[m[1]] ??= m[2].replace(/\s+/g, ' ')
      decl = ''
    }
    continue
  }
  if ((m = /^- (Root Canvas|Card Surface|Primary Ink|Accents?)\b.*?:\s*(.+)/.exec(line)) && /^#### 1[0-2]\./.test(section)) {
    t.alt ??= {}
    t.alt[m[1]] ??= m[2].match(/#[0-9a-f]{6}\b/gi) ?? []
  }
}

/** Fills in every role the interface needs, whichever names a theme happens to use. */
function roles({ canvas, card, ink, ink2, well, wash, border, accents, bold }) {
  const dark = lum(canvas) < 0.2
  if (contrast(ink, canvas) < 7) ink = readable(ink, [canvas, card], 7)
  card = isHex(card) ? card : mix(canvas, dark ? '#ffffff' : '#ffffff', dark ? 0.06 : 0.6)
  well ??= mix(canvas, ink, 0.08)
  wash ??= mix(canvas, accents[0], 0.1)
  // A few sheets give an ink meant for another surface, so check each pairing.
  if (contrast(ink, wash) < 4.5) wash = mix(canvas, ink, 0.05)
  if (contrast(ink, well) < 4.5) well = mix(canvas, ink, 0.09)
  // The desktop skins outline everything, so a loud accent can lead even where it's close to the page.
  const chosen = bold ? accents[0] : accents.find(c => contrast(c, canvas) >= 1.8) ?? accents[0]
  // Softened black and white leave a sliver of mid-tones that neither reads on, so step the accent just past it.
  const on = c => ['#fdfcf9', ink, '#141216', '#121113'].find(x => contrast(soften(x), soften(c)) >= 4.5)
  let a = chosen
  for (let i = 0.02; !on(a); i += 0.02) a = mix(chosen, '#000000', i)
  accents = [a, ...accents.filter(c => c !== chosen)]
  return {
    dark, canvas, card, well, wash, ink,
    ink2: readable(ink2 ?? mix(ink, canvas, 0.3), [canvas, card, wash], 4.5),
    line: border ?? mix(canvas, ink, 0.18),
    edge: readable(border ?? mix(canvas, ink, 0.3), [canvas, card], 3),
    accent: a,
    onAccent: on(a),
    accentInk: readable(a, [canvas, card, wash], 4.5),
    a2: accents[1] ?? a, a3: accents[2] ?? accents[1] ?? a,
  }
}

const out = themes.map(t => {
  const short = {}
  for (const [k, v] of Object.entries(t.vars)) {
    const m = /(?:^--|-)((?:bg|ink|accent|metal|border|font|radius|ease|shadow|pattern)-[\w-]+)$/.exec(k)
    if (m) short[m[1]] ??= v
  }
  const pick = (...names) => names.map(n => short[n]).find(isHex)
  const bgs = Object.entries(short).filter(([k, v]) => k.startsWith('bg-') && isHex(v) && !/canvas$|recessed/.test(k)).map(([, v]) => v)
  const canvas = pick('bg-canvas') ?? Object.entries(short).find(([k, v]) => k.startsWith('bg-') && isHex(v))?.[1]
  const ink = pick('ink-primary')
  if (!canvas || !ink) throw new Error(`${t.name}: no canvas or ink`)
  const far = c => contrast(ink, c)
  const card = pick('bg-elevated', 'bg-canvas-white') ?? bgs.filter(c => far(c) >= 7).sort((a, b) => (lum(canvas) < 0.2 ? lum(a) - lum(b) : lum(b) - lum(a)))[0] ?? mix(canvas, '#ffffff', 0.06)
  const accents = Object.entries(short).filter(([k, v]) => k.startsWith('accent-') && isHex(v) && !/hover|tint|glow/.test(k)).map(([, v]) => v)
  const metals = Object.entries(short).filter(([k, v]) => k.startsWith('metal-') && isHex(v)).map(([, v]) => v)
  const chroma = h => { const c = rgb(h); return Math.max(...c) - Math.min(...c) }
  // Lead with the named primary accent, unless it would vanish into the page.
  const all = [...accents, ...metals]
  const lead = all.find(a => contrast(a, canvas) >= 2) ?? all[0] ?? ink
  const rest = all.filter(a => a !== lead).sort((a, b) => Math.min(chroma(b), 90) - Math.min(chroma(a), 90))
  const border = hexIn(Object.entries(short).find(([k, v]) => k.startsWith('border-') && hexIn(v))?.[1])
  const day = roles({ canvas, card, ink, ink2: pick('ink-secondary'), well: pick('bg-recessed'), wash: pick('bg-wash', 'bg-blush', 'bg-surface-1') ?? bgs.filter(c => c !== card && far(c) >= 7)[0], border, accents: [lead, ...rest] })
  const alt = t.alt && t.alt['Root Canvas']?.[0]
  const altInk = t.alt?.['Primary Ink']?.[0] ?? (alt && (lum(alt) < 0.2 ? '#f6f3ee' : '#17151a'))
  const altCard = t.alt?.['Card Surface']
  const other = alt
    ? roles({ canvas: alt, card: altCard?.[0] ?? mix(alt, altInk, 0.06), ink: altInk, border: altCard?.[1], accents: (t.alt['Accents'] ?? t.alt['Accent'])?.length ? (t.alt['Accents'] ?? t.alt['Accent']) : [lead, ...rest] })
    // A few themes have no second mode in the document. Swap paper and ink, keep the accents.
    : roles(day.dark
      ? { canvas: mix(ink, '#ffffff', 0.4), card: '#ffffff', ink: canvas, accents: [lead, ...rest] }
      : { canvas: mix(ink, '#000000', 0.35), card: mix(ink, '#ffffff', 0.04), ink: mix(canvas, '#ffffff', 0.2), accents: [lead, ...rest] })
  return {
    id: t.name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    name: LABELS[t.name] ?? t.name, group: t.group,
    modes: day.dark ? { dark: day, light: other } : { light: day, dark: other }, native: day.dark ? 'dark' : 'light',
  }
})

// Every older style gets a wallpaper from its own colours. The desktop skins come with theirs.
for (const t of out) {
  for (const m of Object.values(t.modes)) m.wall = { kind: 'fade', stops: m.dark ? [mix(m.canvas, m.accent, 0.3), m.canvas, mix(m.canvas, m.a2, 0.18)] : [mix(m.canvas, m.accent, 0.42), mix(m.canvas, m.a2, 0.25), mix(m.canvas, m.a3, 0.5)] }
}
out.unshift(...skins.map(s => {
  const mode = ({ accent, wall: [kind, ...stops], face, title2, ...m }) => ({ // Text only ever sits on windows, never on the wallpaper, so the window is the page here.
    ...roles({ ...m, bold: true, canvas: m.card, ink2: mix(m.ink, m.card, 0.24), border: mix(m.card, m.ink, 0.28), accents: accent }), face, title2, wall: { kind, stops } })
  return {
    id: s.name.toLowerCase().replaceAll(' ', '-'), name: s.name, group: 'Desktops',
    modes: { light: mode(s.light), dark: mode(s.dark) }, native: s.native ?? 'light',
  }
}))
// Every skin wears the same windows: a mid-tone face the bevels can show up on, and a lighter page inside it for text and lists.
for (const t of out) for (const [k, m] of Object.entries(t.modes)) {
  const dark = k === 'dark', paper = dark ? mix(m.card, '#000000', 0.45) : lum(m.card) > 0.75 ? m.card : mix(m.card, '#ffffff', 0.7)
  let face = m.face ?? (dark ? mix(m.card, '#ffffff', 0.08) : mix(m.card, m.accent, 0.1))
  if (!m.face && !dark) for (let i = 0; lum(face) > 0.58 && i < 60; i++) face = mix(face, '#000000', 0.02)
  const ink = readable(m.ink, [face], 7)
  t.modes[k] = { dark, card: face, paper, ink, onPaper: readable(ink, [paper], 7), ink2: readable(mix(ink, face, 0.25), [face, paper], 4.5), accent: m.accent, onAccent: m.onAccent, title2: m.title2 ?? mix(m.accent, lum(m.onAccent) > 0.5 ? '#000000' : '#ffffff', 0.3), a2: m.a2, a3: m.a3, wall: m.wall }
}

for (const t of out) for (const m of Object.values(t.modes)) for (const k in m) m[k] = soften(m[k])

let weak = 0
for (const t of out) for (const [k, m] of Object.entries(t.modes)) {
  if ((k === 'dark') !== m.dark) { console.warn(`${t.name}: ${k} mode is not ${k} (${m.card})`); weak++ }
  for (const [a, b, min] of [['ink', 'card', 4.5], ['onPaper', 'paper', 4.5], ['ink2', 'card', 4.5], ['ink2', 'paper', 4.5], ['onAccent', 'accent', 4.45]])
    if (contrast(m[a], m[b]) < min) { console.warn(`${t.name}/${k}: ${a} on ${b} is ${contrast(m[a], m[b]).toFixed(2)}`); weak++ }
}
for (const t of out) for (const m of Object.values(t.modes)) delete m.dark
writeFileSync(new URL('../client/src/themes.json', import.meta.url), JSON.stringify(out, null, 1))
console.log(`${out.length} themes, ${weak} contrast warnings`)
