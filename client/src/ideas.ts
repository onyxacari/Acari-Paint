import type { RGB } from './play.ts'
type Dice = () => number
const cut = (t: string) => t.split('|')

/** Four parts that make sense in any mix. */
export const REELS: { name: string; words: string[] }[] = [
  { name: 'Who', words: cut('A retired pirate|A nervous robot|Somebody’s grandmother|A very small dragon|The last lighthouse keeper|A raccoon in a suit|A witch with a cold|Two moths|A knight without a horse|An off-duty clown|A tired moon|A swamp monster|A cat with opinions|A lost astronaut|A mushroom king|Three identical twins|A crab|An old violin player|A ghost who is new at this|A giant|The town baker|A plague doctor|A snake charmer|A paper boat captain|A stone statue|A bee the size of a dog|A bored goddess|An out-of-work scarecrow|A deep-sea diver|A fox in a raincoat|Your younger self|A marching band|A tax inspector|A tortoise with a house on its back|A shy werewolf|A mail carrier') },
  { name: 'Doing', words: cut('feeding pigeons|fixing a radio|waiting for a very late bus|baking something enormous|hiding from the rain|learning to dance|stealing a painting|reading bad news|climbing out of a window|having tea|walking twelve dogs|falling asleep standing up|arguing with a mirror|planting a garden|carrying too many boxes|winning a race|burying treasure|singing to nobody|getting a haircut|lighting a fire|missing somebody|building a boat|eating noodles|playing chess against itself|packing in a hurry|looking for a lost key|selling balloons|chasing a hat|telling a secret|sweeping up stars|painting a fence|trying not to laugh|opening a letter|holding up the roof|writing a song|making a new friend') },
  { name: 'Where', words: cut('on a rooftop at dusk|in a flooded library|at the end of the world|inside a whale|in an empty swimming pool|on a night train|in a greenhouse full of fog|at a gas station at 3 a.m.|under a kitchen table|in a city made of paper|on the back of something huge|at the bottom of a well|in a laundromat|in the middle of a frozen lake|at an abandoned fairground|in a museum after closing|on a very crowded balcony|in the clouds|in a forest of umbrellas|on a tiny island|in an elevator that never stops|behind a waterfall|at a school reunion|in a snow globe|on Mars|in a cluttered workshop|at the edge of a volcano|on stage|in a phone booth|in a corn maze|at the bus depot|in a dollhouse|on a bridge in the wind|in somebody’s dream|at the harbor|in a tent by the sea') },
  { name: 'How', words: cut('lit from below|seen from straight above|as a stained glass window|using only three values|as a book cover|with no outlines|in one continuous line|as an old travel poster|through a keyhole|with a huge empty sky|as a postage stamp|in silhouette|from an ant’s point of view|with one warm light|as a cutaway, showing the inside|in reflections only|as a tarot card|with everything leaning left|as a comic in three panels|using only triangles|as if carved from wood|all in shades of one color|with the background doing the talking|cropped far too close|as a map|in heavy rain|as a children’s book page|with long shadows|as a blueprint|in dots|as a movie poster|only the hands|with the subject very small|in thick, messy strokes|as a sticker|in fog') },
]
export const wordsFrom = (at: number[]) => REELS.map((r, i) => r.words[at[i]])
/** Spins the reels that aren't held. A spun one always lands somewhere new. */
export const spin = (at: number[], held: boolean[], random: Dice = Math.random) => REELS.map((r, i) => {
  if (held[i]) return at[i]
  const n = Math.floor(random() * (r.words.length - (at[i] >= 0 ? 1 : 0)))
  return at[i] >= 0 && n >= at[i] ? n + 1 : n
})

/** The same numbers for the same seed, so a blot can be drawn again at any size. */
export const dice = (seed: number): Dice => () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }
export type BlotKind = 'cloud' | 'ink' | 'shards'
/**
 * A shape that isn't anything yet, as closed loops of points from 0 to 1. Clouds are lumpy, ink blots mirror themselves,
 * and shards are hard-edged.
 */
export function blot(seed: number, kind: BlotKind): [number, number][][] {
  const r = dice(seed), out: [number, number][][] = [], lumps = 4 + Math.floor(r() * 4)
  let x = kind === 'ink' ? 0.4 : 0.5, y = 0.5
  const fit = (v: number) => Math.max(0.04, Math.min(0.96, v))
  for (let i = 0; i < lumps; i++) {
    const size = (0.21 - i * 0.017) * (0.7 + r() * 0.6), sharp = kind === 'shards', n = sharp ? 3 + Math.floor(r() * 4) : 40, a0 = r() * 7, stretch = 0.55 + r() * 0.9, lean = r() * 3.2
    const waves = [2, 3, 5, 7].map(k => [k, r() * 7, (r() - 0.35) * 0.42 / Math.sqrt(k)] as const)
    out.push(Array.from({ length: n }, (_, k) => {
      const a = a0 + (k + (sharp ? r() * 0.7 : 0)) / n * Math.PI * 2, R = size * (sharp ? 0.7 + r() * 0.9 : 1 + waves.reduce((s, [f, p, m]) => s + Math.sin(a * f + p) * m, 0)), px = Math.cos(a) * R * stretch, py = Math.sin(a) * R / stretch
      return [fit(x + px * Math.cos(lean) - py * Math.sin(lean)), fit(y + px * Math.sin(lean) + py * Math.cos(lean))]
    }))
    // The next lump starts on the edge of this one, so they always hold together.
    const a = r() * Math.PI * 2, go = size * 0.8
    x = Math.max(0.24, Math.min(kind === 'ink' ? 0.46 : 0.76, x + Math.cos(a) * go)); y = Math.max(0.22, Math.min(0.78, y + Math.sin(a) * go))
  }
  if (kind === 'ink') out.push(...out.map(l => l.map(([a, b]): [number, number] => [1 - a, b])))
  return out
}

export const SCHEMES = { neighbors: 'Neighbors', opposites: 'Opposites', triad: 'Triad', muted: 'Muted', night: 'Night' } as const
export type Scheme = keyof typeof SCHEMES
/** From lightness, colorfulness and hue (OKLCH) to a colour screens can show, giving up colorfulness first. */
export function toRgb(l: number, c: number, h: number): RGB {
  for (;; c = c < 0.004 ? 0 : c * 0.93) {
    const a = c * Math.cos(h * Math.PI / 180), b = c * Math.sin(h * Math.PI / 180), L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3, M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3, S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
    const lin = [4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S, -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S]
    if (c === 0 || lin.every(v => v >= -0.0005 && v <= 1.0005)) return lin.map(v => { v = Math.max(0, Math.min(1, v)); return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)) }) as RGB
  }
}
/** Five colours from dark to light, so whatever the hues, there's enough contrast to build a picture. */
export function palette(scheme: Scheme, random: Dice = Math.random): RGB[] {
  const h = random() * 360, j = (n: number) => (random() - 0.5) * n, main = Math.floor(random() * 5)
  const hue = (i: number) => h + j(12) + ({ neighbors: (i - 2) * 24, opposites: i % 2 ? 180 : 0, triad: i % 3 * 120, muted: i === main ? 180 : (i - 2) * 14, night: i >= 3 ? 150 + i * 12 : (i - 1) * 22 })[scheme]
  const lights = scheme === 'night' ? [0.17, 0.27, 0.38, 0.62, 0.86] : [0.27, 0.45, 0.62, 0.78, 0.93]
  return lights.map((l, i) => toRgb(l + j(0.05), (scheme === 'muted' ? (i === main ? 0.16 : 0.035) : scheme === 'night' ? (i >= 3 ? 0.14 : 0.07) : 0.13) * (i === 4 ? 0.5 : 1) * (0.8 + random() * 0.4), hue(i)))
}

/** How long to spend on each picture, in seconds. A class warms up first and slows down. */
export const PACES: [string, string, number[]][] = [['30', '30 seconds', [30]], ['60', '1 minute', [60]], ['120', '2 minutes', [120]], ['300', '5 minutes', [300]], ['600', '10 minutes', [600]], ['class', 'Class: 30 s up to 5 min', [...Array<number>(6).fill(30), ...Array<number>(4).fill(60), 120, 120, 300]]]
