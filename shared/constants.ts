/**
 * The Plaza is one byte per pixel: an index into this palette. 0 is always blank paper. Rooms use it for older drawings
 * and for the boxes of ready-made colors, and can hold any color besides.
 * The first 32 were the original set and stay for drawings made with them. The rest are Paint's own.
 */
export const PALETTE = [
  '#ffffff', '#d9dce0', '#9aa1a9', '#5b626b', '#1d1b22',
  '#7a1021', '#d22b35', '#f4622c', '#fb9d1f', '#ffd23f', '#fff1a8',
  '#1f5b3a', '#2f9e57', '#8bd450', '#0f6e6e', '#21a8a0', '#8fe3d6',
  '#1f3c88', '#2f7de1', '#6cc5f5', '#4a35b0', '#8d7cf0', '#bcc8ff',
  '#7a2590', '#b75bd1', '#e6b3f5', '#d81e78', '#ff5c9a', '#ffb3c7',
  '#5a3522', '#a86a3a', '#f0b98d',
  '#000000', '#808080', '#800000', '#808000', '#008000', '#008080', '#000080', '#800080', '#808040', '#004040', '#0080ff', '#004080', '#4000ff', '#804000',
  '#c0c0c0', '#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ffff80', '#00ff80', '#80ffff', '#8080ff', '#ff0080', '#ff8040',
] as const

export const COLOR_NAMES = [
  'White', 'Light grey', 'Grey', 'Dark grey', 'Black',
  'Maroon', 'Red', 'Orange red', 'Orange', 'Yellow', 'Pale yellow',
  'Dark green', 'Green', 'Lime', 'Dark teal', 'Teal', 'Mint',
  'Navy', 'Blue', 'Sky', 'Indigo', 'Periwinkle', 'Pale blue',
  'Purple', 'Violet', 'Lilac', 'Magenta', 'Pink', 'Light pink',
  'Dark brown', 'Brown', 'Peach',
  'Black', 'Dark grey', 'Maroon', 'Olive', 'Green', 'Teal', 'Navy', 'Purple', 'Khaki', 'Dark teal', 'Azure', 'Steel blue', 'Violet', 'Brown',
  'Light grey', 'Red', 'Yellow', 'Lime', 'Aqua', 'Blue', 'Fuchsia', 'Pale yellow', 'Spring green', 'Pale aqua', 'Periwinkle', 'Rose', 'Coral',
] as const

/** The 28 colours in the colour box, in Paint's order: dark row, then bright row, which starts with white. */
export const COLOR_BOX = [32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 0, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58] as const
export const INK = { black: 32, grey: 33, maroon: 34, green: 36, navy: 38, brown: 45, silver: 46, red: 47, yellow: 48, blue: 51 } as const

/** Color numbers from here up are red, green and blue rather than a place in the palette. */
export const ANY = 0x1000000
export const colorOf = (r: number, g: number, b: number) => ANY + r * 65536 + g * 256 + b
/** The same, but a palette color is known by its place there. */
export const nameColor = (r: number, g: number, b: number) => { const i = INKS.indexOf(r << 16 | g << 8 | b); return i < 0 ? colorOf(r, g, b) : i }
export const okColor = (c: number) => c >= 0 && (c < PALETTE.length || (c >= ANY && c < ANY * 2))
export const hexOf = (c: number) => c < ANY ? PALETTE[c] : `#${(c - ANY).toString(16).padStart(6, '0')}`
const INKS = PALETTE.map(c => parseInt(c.slice(1), 16))
export const rgbOf = (c: number): [number, number, number] => { const n = c < ANY ? INKS[c] : c - ANY; return [n >> 16 & 255, n >> 8 & 255, n & 255] }

export const PLAZA_SIZE = 2048
export const ROOM_W = 1200
export const ROOM_H = 900
export const PIXEL_BLOCK = 12

export const MAX_PLAYERS = 16
export const MAX_NAME = 20
export const MAX_CHAT = 120
export const MAX_BRUSH = 120
export const MAX_STROKE_POINTS = 3000
/** Undoable operations kept per room. Older ones are baked into the base raster. */
export const MAX_OPS = 300
export const COMPACT_TO = 200
/** The same limit in work, because one watercolor wash can take as long to redraw as a hundred lines. */
export const MAX_WORK = 60e6
/** The most one stroke may take. A longer one carries on as a new stroke. */
export const STROKE_WORK = 9e6

/** Replays of the plaza are split into segments of this many placements, each starting from a checkpoint. */
export const SEGMENT = 20000

/**
 * Everyone numbers their own drawing actions, always upwards, so the server can tell a resend from something new.
 * Counting from the clock keeps numbers rising even if a browser forgets where it was.
 */
export const actionClock = () => Math.floor((Date.now() - 1.7e12) / 100)

export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const CODE_LENGTH = 8
/** Accepts a code typed with any spacing, case or dashes. */
export function normaliseCode(raw: string): string | null {
  const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
  return code.length === CODE_LENGTH && [...code].every(c => CODE_ALPHABET.includes(c)) ? code : null
}
export const prettyCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`
