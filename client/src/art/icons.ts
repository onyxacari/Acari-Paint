import { h } from '../dom.ts'
import { TOOLS, pix } from '../pix.ts'

const INK = { k: '#000', w: '#fff', g: '#808080', s: '#c0c0c0', y: '#ffe08a', b: '#0000c8', r: '#d00000', c: '#6cc5f5' }
const ART: Record<string, string> = {
  smudge: '................|......kk........|.....kyyk.......|.....kyyk.......|.....kyyk.......|.....kyykkk.....|.....kyyyyykk...|..kk.kyyyyyyyk..|.kyykkyyyyyyyk..|.kyyyyyyyyyyyk..|..kyyyyyyyyyyk..|...kyyyyyyyyk...|....kyyyyyyyk...|....kkkkkkkkk...',
  move: '.......k........|......kkk.......|.....kkkkk......|.......k........|..k....k....k...|.kk....k....kk..|kkkkkkkkkkkkkkk.|.kk....k....kk..|..k....k....k...|.......k........|.....kkkkk......|......kkk.......|.......k........',
  wand: '..r.............|..r....r........|rr.rr............|..r...kk........|..r..kwwk..r....|......kwkk......|......kkkk......|........kkk.....|.........kkk....|..........kkk...|...........kkk..|............kk..',
  gradient: '................|.kkkkkkkkkkkkkk.|.kkkkgkgsgswswk.|.kkkgkgkgsgswsk.|.kkkkgkgsgswswk.|.kkkgkgkgsgswsk.|.kkkkgkgsgswswk.|.kkkgkgkgsgswsk.|.kkkkgkgsgswswk.|.kkkgkgkgsgswsk.|.kkkkkkkkkkkkkk.',
  lines: '................|............kkk.|............kwk.|...........kkkk.|..........k.....|.........k......|......kkk.......|.....k..........|....k...........|...k............|.kkk............|.kwk............|.kkk............',
  hand: '.......kk.......|...kk.kwwkk.....|..kwwkkwwkwk....|..kwwkkwwkwwk...|...kwwkwwkwwk.k.|...kwwkwwkwwkwk.|.kk.kwwwwwwwkwk.|kwwkkwwwwwwwwwk.|kwwwkwwwwwwwwk..|.kwwwwwwwwwwwk..|..kwwwwwwwwwwk..|...kwwwwwwwwk...|....kwwwwwwk....|....kkkkkkkk....',
  eye: '................|................|................|.....kkkkkk.....|...kkwwwwwwkk...|..kwwwkkkkwwwk..|.kwwwkkcckkwwwk.|.kwwwkkkkkkwwwk.|..kwwwkkkkwwwk..|...kkwwwwwwkk...|.....kkkkkk.....',
  noeye: '................|................|................|................|................|..gg........gg..|....gggggggg....|....g..gg..g....|...g...gg...g...',
  oval: '................|.....kk.kk.k....|...kk.......k...|..k...........k.|................|.k............k.|.k............k.|................|..k...........k.|...k........k...|.....kk.kk.k....',
  stack: '................|......kkkk......|....kkwwwwkk....|..kkwwwwwwwwkk..|.kwwwwwwwwwwwwk.|..kkwwwwwwwwkk..|.kk.kkwwwwkk.kk.|kwwkk.kkkk.kkwwk|.kkwwkk..kkwwkk.|..kkkwwkkwwkkk..|kwwkkkkwwkkkkwwk|.kkwwkkkkkkwwkk.|...kkwwwwwwkk...|.....kkwwkk.....|.......kk.......',
  up: '................|................|.......k........|......kkk.......|.....kkkkk......|....kkkkkkk.....|...kkkkkkkkk....|......kkk.......|......kkk.......|......kkk.......|......kkk.......',
  bin: '................|......kkk.......|...kkkkkkkkk....|................|....kkkkkkk.....|....k.k.k.k.....|....k.k.k.k.....|....k.k.k.k.....|....k.k.k.k.....|....k.k.k.k.....|....kkkkkkk.....',
  undo: '................|.....k..........|....kk..........|...kkkkkkk......|..kkkkkkkkkk....|...kkkkkkkkkk...|....kk....kkk...|.....k.....kk...|...........kk...|..........kkk...|......kkkkkk....|......kkkkk.....',
  redo: '................|..........k.....|..........kk....|......kkkkkkk...|....kkkkkkkkkk..|...kkkkkkkkkk...|...kkk....kk....|...kk.....k.....|...kk...........|...kkk..........|....kkkkkk......|.....kkkkk......',
  stamp: '................|.....kkkk.......|....kyyyyk......|....kyyyyk......|....kyyyyk......|.....kyyk.......|.....kyyk.......|.....kyyk.......|...kkyyyykk.....|..kyyyyyyyyk....|..kyyyyyyyyk....|..kkkkkkkkkk....|................|..kkkkkkkkkk....',
  text: TOOLS.text,
}
/** A picture by name, or from rows of letters split by bars. */
export const artOf = (name: string) => { const a = name.includes('|') ? name : ART[name] ?? TOOLS[name] ?? ''; return !a || a.startsWith('<') ? a : pix(a.replaceAll('|', '\n'), INK) }
export function sign(name: string) {
  const s = h('span', { class: 'icon', 'aria-hidden': 'true' })
  s.innerHTML = artOf(name)
  return s
}
