export type Kind = 'paint' | 'mix' | 'smudge' | 'push' | 'twirl' | 'pinch' | 'bloat'
export type Tip = 'round' | 'square' | 'bristle' | 'cloud' | 'leaf' | 'star' | 'blade' | 'grit' | 'picture'
export type Grain = 'none' | 'paper' | 'rough' | 'canvas' | 'speckle' | 'hatch' | 'picture' | 'dither'
export interface Brush {
  id: string
  name: string
  set: string
  kind: Kind
  tip: Tip
  /** Widest it gets, in canvas pixels. */
  size: number
  opacity: number
  /** Paint laid by each dab. */
  flow: number
  /** Gap between dabs, as a share of the width. */
  spacing: number
  hard: number
  round: number
  angle: number
  /** Turns with the direction of the stroke. */
  follow: boolean
  grain: Grain
  depth: number
  grainSize: number
  /** How much pressure changes the width and the strength. */
  pSize: number
  pFlow: number
  /** Dabs pile up. Otherwise one stroke is one even layer. */
  build: boolean
  scatter: number
  count: number
  jSize: number
  jAngle: number
  jHue: number
  jLight: number
  /** Steadies the hand. */
  smooth: number
  /** Thins the ends of a stroke. */
  taper: number
  /** Watercolour: darker rims, and paint that spreads while it's wet. */
  edge: number
  bleed: number
  /** Lets what's underneath show through and darken, like glass or a marker. */
  glaze: number
  /** How much paint the brush picks up from the canvas. */
  mix: number
  /** Hard pixels, no soft edges. */
  pixel: boolean
  /** Colors mix as pigments do: blue over yellow goes green. */
  pigment?: boolean
  /** A tip and a texture brought in from another app. */
  tipPic?: string
  grainPic?: string
}
export const plain: Brush = { id: '', name: '', set: '', kind: 'paint', tip: 'round', size: 20, opacity: 1, flow: 1, spacing: 0.08, hard: 1, round: 1, angle: 0, follow: false, grain: 'none', depth: 0, grainSize: 1, pSize: 0, pFlow: 0, build: false, scatter: 0, count: 1, jSize: 0, jAngle: 0, jHue: 0, jLight: 0, smooth: 0.3, taper: 0, edge: 0, bleed: 0, glaze: 0, mix: 0, pixel: false }

const set = (name: string, list: Record<string, Partial<Brush>>): Brush[] => Object.entries(list).map(([n, b]) => ({ ...plain, ...(name === 'Painting' || name === 'Blending' ? { pigment: true } : {}), ...b, name: n, set: name, id: n.toLowerCase().replace(/[^a-z0-9]+/g, '-') }))
export const BRUSHES: Brush[] = [
  ...set('Sketching', {
    'HB Pencil': { size: 7, opacity: 0.9, flow: 0.55, spacing: 0.1, hard: 0.55, grain: 'paper', depth: 0.75, pSize: 0.35, pFlow: 0.85, build: true, taper: 0.6, smooth: 0.15 },
    '6B Pencil': { size: 22, opacity: 0.95, flow: 0.42, spacing: 0.07, hard: 0.35, grain: 'paper', depth: 0.85, pSize: 0.45, pFlow: 0.9, build: true, taper: 0.4, smooth: 0.15 },
    'Side Shader': { size: 70, opacity: 0.8, flow: 0.12, spacing: 0.05, hard: 0.5, round: 0.35, angle: 35, grain: 'paper', depth: 0.95, pFlow: 0.8, build: true, smooth: 0.1 },
    Charcoal: { size: 46, opacity: 0.95, flow: 0.3, spacing: 0.05, tip: 'grit', hard: 0.7, round: 0.55, angle: 30, grain: 'rough', depth: 0.92, pSize: 0.2, pFlow: 0.8, build: true, jAngle: 0.08, smooth: 0.1 },
    'Wax Crayon': { size: 26, opacity: 0.95, flow: 0.7, spacing: 0.08, hard: 0.85, grain: 'rough', depth: 0.8, grainSize: 1.4, pSize: 0.15, pFlow: 0.5, build: true, jLight: 0.03 },
    Pastel: { size: 60, opacity: 0.9, flow: 0.3, spacing: 0.05, tip: 'grit', round: 0.7, grain: 'canvas', depth: 0.75, pFlow: 0.7, build: true, jLight: 0.05 },
  }),
  ...set('Inking', {
    'Studio Pen': { size: 16, pSize: 0.85, taper: 1, smooth: 0.6, spacing: 0.05 },
    'Technical Pen': { size: 6, smooth: 0.5, spacing: 0.06 },
    'Brush Pen': { size: 38, pSize: 1, taper: 1, smooth: 0.55, spacing: 0.035, round: 0.75, angle: 40 },
    'Comic Nib': { size: 12, pSize: 0.95, taper: 1, smooth: 0.7, spacing: 0.04 },
    'Dry Ink': { size: 30, pSize: 0.75, taper: 0.9, smooth: 0.4, spacing: 0.04, grain: 'rough', depth: 0.55, hard: 0.95, pFlow: 0.35 },
    Calligraphy: { size: 34, round: 0.16, angle: 45, smooth: 0.5, spacing: 0.025, tip: 'square' },
    'Pixel Pen': { size: 1, pixel: true, smooth: 0, spacing: 1, tip: 'square' },
  }),
  ...set('Painting', {
    'Round Brush': { size: 48, flow: 0.85, spacing: 0.05, hard: 0.8, pSize: 0.6, pFlow: 0.4, build: true, taper: 0.4 },
    Gouache: { size: 64, tip: 'bristle', kind: 'mix', flow: 0.9, spacing: 0.04, hard: 0.9, round: 0.6, follow: true, pSize: 0.35, pFlow: 0.3, mix: 0.12, jLight: 0.015, smooth: 0.25 },
    Oil: { size: 72, tip: 'bristle', kind: 'mix', flow: 0.8, spacing: 0.035, hard: 0.85, round: 0.5, follow: true, pSize: 0.3, pFlow: 0.4, mix: 0.45, jLight: 0.02, smooth: 0.25 },
    Acrylic: { size: 80, tip: 'bristle', kind: 'mix', flow: 0.95, spacing: 0.035, hard: 0.95, round: 0.28, follow: true, grain: 'canvas', depth: 0.45, pFlow: 0.45, mix: 0.18, smooth: 0.25 },
    'Dry Brush': { size: 90, tip: 'bristle', flow: 0.55, spacing: 0.035, hard: 0.95, round: 0.35, follow: true, grain: 'canvas', depth: 0.8, pFlow: 0.6, build: true, smooth: 0.2 },
    'Flat Brush': { size: 60, tip: 'square', flow: 0.9, spacing: 0.03, hard: 0.92, round: 0.22, follow: true, pFlow: 0.3, build: true, smooth: 0.3 },
    'Palette Knife': { size: 110, tip: 'square', kind: 'mix', flow: 1, spacing: 0.02, hard: 0.97, round: 0.12, angle: 60, mix: 0.7, grain: 'canvas', depth: 0.3, jLight: 0.03 },
  }),
  ...set('Watercolor', {
    'Wet Wash': { size: 130, opacity: 0.8, flow: 0.4, spacing: 0.06, hard: 0.55, grain: 'paper', depth: 0.3, grainSize: 1.6, pSize: 0.4, pFlow: 0.3, build: true, edge: 0.75, bleed: 0.9, glaze: 0.85, smooth: 0.4 },
    'Round Water': { size: 48, opacity: 0.75, flow: 0.45, spacing: 0.05, hard: 0.7, grain: 'paper', depth: 0.3, pSize: 0.8, pFlow: 0.3, build: true, edge: 0.85, bleed: 0.5, glaze: 0.85, taper: 0.6, smooth: 0.4 },
    'Dry Wash': { size: 90, opacity: 0.7, flow: 0.4, spacing: 0.05, tip: 'bristle', hard: 0.8, round: 0.5, follow: true, grain: 'rough', depth: 0.8, pFlow: 0.4, build: true, edge: 0.5, glaze: 0.85 },
    Bloom: { size: 150, opacity: 0.5, flow: 0.25, spacing: 0.3, tip: 'cloud', scatter: 0.35, jSize: 0.5, jAngle: 1, build: true, edge: 0.9, bleed: 1, glaze: 0.8 },
    Splatter: { size: 90, opacity: 0.8, flow: 0.9, spacing: 0.45, count: 5, scatter: 1.4, jSize: 0.95, pSize: 0.4, edge: 0.6, glaze: 0.8, build: true },
  }),
  ...set('Airbrushing', {
    'Soft Airbrush': { size: 180, flow: 0.09, spacing: 0.05, hard: 0, pFlow: 0.8, build: true, smooth: 0.15 },
    'Medium Airbrush': { size: 110, flow: 0.16, spacing: 0.05, hard: 0.45, pFlow: 0.7, build: true, smooth: 0.15 },
    'Hard Airbrush': { size: 70, flow: 0.9, spacing: 0.05, hard: 0.92, pSize: 0.3, pFlow: 0.5, build: true },
    'Spray Can': { size: 120, flow: 0.55, spacing: 0.1, tip: 'round', count: 12, scatter: 0.55, jSize: 0.6, build: true, hard: 0.8, pFlow: 0.5, smooth: 0 },
  }),
  ...set('Markers', {
    Marker: { size: 34, opacity: 0.75, round: 0.6, angle: 50, spacing: 0.04, glaze: 1, hard: 0.95 },
    Highlighter: { size: 44, opacity: 0.45, tip: 'square', round: 0.35, angle: 80, spacing: 0.03, glaze: 1 },
    'Felt Tip': { size: 14, opacity: 0.95, pSize: 0.15, grain: 'paper', depth: 0.25, spacing: 0.05 },
  }),
  ...set('Textures', {
    Stipple: { size: 80, spacing: 0.22, count: 5, scatter: 0.6, jSize: 0.5, hard: 0.95, pFlow: 0.2, smooth: 0 },
    Clouds: { size: 220, flow: 0.12, spacing: 0.12, tip: 'cloud', scatter: 0.3, jSize: 0.5, jAngle: 1, build: true, pFlow: 0.6 },
    Leaves: { size: 46, spacing: 0.6, tip: 'leaf', scatter: 0.9, jSize: 0.5, jAngle: 1, jHue: 0.03, jLight: 0.14, round: 0.7 },
    Grass: { size: 90, spacing: 0.09, tip: 'blade', scatter: 0.12, jSize: 0.55, angle: 90, jAngle: 0.09, jHue: 0.02, jLight: 0.13, round: 0.09 },
    Stars: { size: 34, spacing: 1.1, tip: 'star', scatter: 1.6, jSize: 0.85, jAngle: 0.03, smooth: 0 },
    Grit: { size: 120, flow: 0.4, spacing: 0.12, tip: 'grit', grain: 'speckle', depth: 0.9, jAngle: 1, build: true, pFlow: 0.5 },
    Hatching: { size: 90, spacing: 0.05, grain: 'hatch', depth: 0.98, pFlow: 0.4, hard: 0.8 },
  }),
  ...set('Retro', {
    'Dither Spray': { size: 90, flow: 0.1, spacing: 0.06, hard: 0, grain: 'dither', depth: 1, grainSize: 2, pFlow: 0.7, build: true, smooth: 0.1 },
    'Dither Shade': { size: 130, spacing: 0.04, hard: 0, grain: 'dither', depth: 1, grainSize: 2, smooth: 0.2 },
    Checkerboard: { size: 40, opacity: 0.5, spacing: 0.05, grain: 'dither', depth: 1, grainSize: 2, smooth: 0.1 },
    'Light Dots': { size: 60, opacity: 0.14, spacing: 0.05, grain: 'dither', depth: 1, grainSize: 2, smooth: 0.1 },
    'Chunky Dither': { size: 160, flow: 0.12, spacing: 0.06, hard: 0, grain: 'dither', depth: 1, grainSize: 4, pFlow: 0.7, build: true, smooth: 0.1 },
    'Grid Pen': { size: 10, spacing: 0.1, tip: 'square', grain: 'dither', depth: 1, grainSize: 4, smooth: 0 },
  }),
  ...set('Blending', {
    'Soft Blend': { size: 80, kind: 'smudge', flow: 0.55, spacing: 0.04, hard: 0.15, pFlow: 0.6, smooth: 0.1 },
    Smudge: { size: 50, kind: 'smudge', flow: 0.85, spacing: 0.03, hard: 0.6, pFlow: 0.4, smooth: 0.1 },
    'Bristle Blend': { size: 80, kind: 'smudge', tip: 'bristle', flow: 0.9, spacing: 0.03, hard: 0.85, round: 0.6, follow: true, pFlow: 0.4, smooth: 0.1 },
  }),
  ...set('Liquify', {
    Push: { size: 160, kind: 'push', flow: 0.8, spacing: 0.05, smooth: 0.1, pFlow: 0.4 },
    Twirl: { size: 200, kind: 'twirl', flow: 0.4, spacing: 0.05, smooth: 0.1, pFlow: 0.4 },
    Pinch: { size: 200, kind: 'pinch', flow: 0.35, spacing: 0.05, smooth: 0.1, pFlow: 0.4 },
    Bloat: { size: 200, kind: 'bloat', flow: 0.35, spacing: 0.05, smooth: 0.1, pFlow: 0.4 },
  }),
]

/** Whether a brush works like something in a can. */
export const sprays = (b: { set: string; name: string }) => b.set === 'Airbrushing' || /spray/i.test(b.name)
