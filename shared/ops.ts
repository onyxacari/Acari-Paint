import { ANY, MAX_BRUSH, MAX_STROKE_POINTS, PALETTE, ROOM_H, ROOM_W, okColor } from './constants.ts'
import type { Brush } from './art/brushes.ts'
import { readBrush, writeBrush } from './art/wire.ts'
import { type Packed, STAMP_AREA, STAMP_COLORS, STAMP_SIDE } from './art/retro.ts'
import { Reader, Writer } from './bytes.ts'

export interface Stroke {
  kind: 'stroke'
  color: number
  size: number
  /** 0 round brush, 1 grid pixels, 2 airbrush, 3 straight lines from point to point, 4 filled outline, 5 square brush. */
  shape: number
  /** Flat x,y pairs. */
  pts: number[]
  /** How long it took to draw, in ms. Replays use it. */
  ms: number
}
/** A stroke of one of the studio's brushes. Everything that shapes it is in here, so it looks the same for good. */
export interface BrushStroke {
  kind: 'brush'
  color: number
  size: number
  /** 1 to 255. */
  opacity: number
  brush: Brush
  seed: number
  taper: boolean
  /** Which of the mirrors in `MIRRORS`. */
  mirror: number
  /** x, y and pressure for each point: eighths of a pixel, and 0 to 255. */
  pts: number[]
  ms: number
}
/** What a pen draws point by point. */
export type Drawn = Stroke | BrushStroke
export const drawn = (op: { kind: string }): op is Drawn => op.kind === 'stroke' || op.kind === 'brush'
/** Numbers per point. */
export const stride = (op: Drawn) => op.kind === 'brush' ? 3 : 2
export const points = (op: Drawn) => op.pts.length / stride(op)
/** Where the pen was at a point, in pixels. */
export const spot = (op: Drawn, i = points(op) - 1): [number, number] => op.kind === 'brush' ? [op.pts[i * 3] / 8, op.pts[i * 3 + 1] / 8] : [op.pts[i * 2], op.pts[i * 2 + 1]]
export const MAX_SIZE = 400
export interface Fill { kind: 'fill'; color: number; x: number; y: number }
export interface Clear { kind: 'clear' }
/** Cuts out the area inside `pts`, leaves blank paper behind, and puts it down `dx`, `dy` away. */
export interface Move { kind: 'move'; pts: number[]; dx: number; dy: number }
/** One-colour lettering: runs of clear and inked pixels by turns, row after row, each pixel drawn `scale` wide. */
export interface Stamp { kind: 'stamp'; color: number; x: number; y: number; w: number; h: number; scale: number; runs: number[] }
/** A small picture in a few colors, drawn `tw` by `th` pixels. */
export interface Sticker extends Packed { kind: 'sticker'; x: number; y: number; tw: number; th: number }
export type Op = Stroke | BrushStroke | Fill | Clear | Move | Stamp | Sticker
/** Undo and redo reuse an operation, so its points must not be shared. */
export const copyOp = <T extends Op>(op: T): T => 'pts' in op ? { ...op, pts: [...op.pts] } : { ...op }
export const SHAPES = 5
const MAX_LASSO = 600, MAX_RUNS = 6000
export interface Undo { kind: 'undo'; target: number }

/** Coordinates may run off the paper a little, so strokes can enter and leave at the edges. */
const okCoord = (v: number) => v >= -2000 && v <= 6000
/** Palette colors take one byte. Any other is 255 and then red, green and blue. 254 marks a brush. */
const putColor = (w: Writer, c: number) => c < ANY ? w.u8(c) : w.u8(255).u8(c - ANY >> 16 & 255).u8(c >> 8 & 255).u8(c & 255)
const getColor = (r: Reader, first = r.u8()) => first === 255 ? ANY + r.u8() * 65536 + r.u8() * 256 + r.u8() : first < PALETTE.length ? first : -1

export function readStrokeHead(r: Reader): Drawn {
  const first = r.u8()
  if (first === 254) {
    const color = getColor(r), size = r.varint(), opacity = r.u8(), flags = r.u8(), seed = r.u32(), brush = readBrush(r), x = r.zigzag(), y = r.zigzag(), p = r.u8()
    if (!okColor(color) || size < 1 || size > MAX_SIZE || !opacity || (flags >> 1) > 4 || !seed || !okCoord(x / 8) || !okCoord(y / 8)) throw new RangeError('bad brush')
    return { kind: 'brush', color, size, opacity, brush, seed, taper: !!(flags & 1), mirror: flags >> 1, pts: [x, y, p], ms: 0 }
  }
  const color = getColor(r, first), size = r.u8(), shape = r.u8(), x = r.zigzag(), y = r.zigzag()
  if (!okColor(color) || size < 1 || size > MAX_BRUSH || shape > SHAPES || !okCoord(x) || !okCoord(y)) throw new RangeError('bad stroke')
  return { kind: 'stroke', color, size, shape, pts: [x, y], ms: 0 }
}
export function writeStrokeHead(w: Writer, s: Drawn) {
  if (s.kind === 'brush') return writeBrush(putColor(w.u8(254), s.color).varint(s.size).u8(s.opacity).u8((s.taper ? 1 : 0) | s.mirror << 1).u32(s.seed), s.brush).zigzag(s.pts[0]).zigzag(s.pts[1]).u8(s.pts[2])
  return putColor(w, s.color).u8(s.size).u8(s.shape).zigzag(s.pts[0]).zigzag(s.pts[1])
}
/** Points are stored as steps from the previous point, so most cost two bytes. */
export function readPoints(r: Reader, s: Drawn) {
  const n = r.varint(), k = stride(s), unit = k === 3 ? 8 : 1
  if (points(s) + n > MAX_STROKE_POINTS) throw new RangeError('stroke too long')
  const add: number[] = []
  let x = s.pts[s.pts.length - k], y = s.pts[s.pts.length - k + 1]
  for (let i = 0; i < n; i++) {
    x += r.zigzag(); y += r.zigzag()
    if (!okCoord(x / unit) || !okCoord(y / unit)) throw new RangeError('bad point')
    add.push(x, y)
    if (k === 3) add.push(r.u8())
  }
  for (const v of add) s.pts.push(v)
}
export function writePoints(w: Writer, s: Drawn, from: number) {
  const n = points(s), k = stride(s)
  w.varint(n - from)
  for (let i = from * k; i < s.pts.length; i += k) { w.zigzag(s.pts[i] - s.pts[i - k]).zigzag(s.pts[i + 1] - s.pts[i + 1 - k]); if (k === 3) w.u8(s.pts[i + 2]) }
  return w
}

export function writeOp(w: Writer, op: Op | Undo) {
  if (drawn(op)) writePoints(writeStrokeHead(w.u8(0), op).varint(op.ms), op, 1)
  else if (op.kind === 'fill') putColor(w.u8(1), op.color).u16(op.x).u16(op.y)
  else if (op.kind === 'clear') w.u8(2)
  else if (op.kind === 'move') { w.u8(4).zigzag(op.dx).zigzag(op.dy).varint(op.pts.length / 2); for (const v of op.pts) w.zigzag(v) }
  else if (op.kind === 'stamp') { putColor(w.u8(5), op.color).u8(op.scale).zigzag(op.x).zigzag(op.y).varint(op.w).varint(op.h).varint(op.runs.length); for (const v of op.runs) w.varint(v) }
  else if (op.kind === 'sticker') {
    w.u8(6).zigzag(op.x).zigzag(op.y).varint(op.tw).varint(op.th).u8(op.w).u8(op.h).u8(op.colors.length)
    for (const c of op.colors) w.u8(c >> 16).u8(c >> 8 & 255).u8(c & 255)
    w.varint(op.runs.length / 2)
    for (const v of op.runs) w.varint(v)
  } else w.u8(3).u32(op.target)
  return w
}
export function readOp(r: Reader): Op | Undo {
  const k = r.u8()
  if (k === 0) {
    const s = readStrokeHead(r)
    s.ms = r.varint()
    readPoints(r, s)
    return s
  }
  if (k === 1) {
    const color = getColor(r), x = r.u16(), y = r.u16()
    if (!okColor(color) || x >= ROOM_W || y >= ROOM_H) throw new RangeError('bad fill')
    return { kind: 'fill', color, x, y }
  }
  if (k === 2) return { kind: 'clear' }
  if (k === 3) return { kind: 'undo', target: r.u32() }
  if (k === 4) {
    const dx = r.zigzag(), dy = r.zigzag(), n = r.varint(), pts: number[] = []
    if (n < 3 || n > MAX_LASSO || !okCoord(dx) || !okCoord(dy)) throw new RangeError('bad move')
    for (let i = 0; i < n * 2; i++) { const v = r.zigzag(); if (!okCoord(v)) throw new RangeError('bad move'); pts.push(v) }
    return { kind: 'move', pts, dx, dy }
  }
  if (k === 5) {
    const color = getColor(r), scale = r.u8(), x = r.zigzag(), y = r.zigzag(), w = r.varint(), h = r.varint(), n = r.varint(), runs: number[] = []
    if (!okColor(color) || scale < 1 || scale > 12 || !okCoord(x) || !okCoord(y) || w < 1 || h < 1 || w > ROOM_W || h > ROOM_H || n > MAX_RUNS) throw new RangeError('bad stamp')
    let left = w * h
    for (let i = 0; i < n; i++) { const v = r.varint(); left -= v; if (left < 0) throw new RangeError('bad stamp'); runs.push(v) }
    return { kind: 'stamp', color, x, y, w, h, scale, runs }
  }
  if (k === 6) {
    const x = r.zigzag(), y = r.zigzag(), tw = r.varint(), th = r.varint(), w = r.u8(), h = r.u8(), n = r.u8(), colors: number[] = [], runs: number[] = []
    if (!okCoord(x) || !okCoord(y) || tw < 1 || th < 1 || tw > ROOM_W || th > ROOM_W || w < 1 || h < 1 || w > STAMP_SIDE || h > STAMP_SIDE || w * h > STAMP_AREA || n < 1 || n > STAMP_COLORS) throw new RangeError('bad sticker')
    for (let i = 0; i < n; i++) colors.push(r.u8() * 65536 + r.u8() * 256 + r.u8())
    let left = w * h
    for (let m = r.varint(); m > 0; m--) { const c = r.varint(), len = r.varint(); left -= len; if (c > n || len < 1 || left < 0) throw new RangeError('bad sticker'); runs.push(c, len) }
    if (left) throw new RangeError('bad sticker')
    return { kind: 'sticker', x, y, tw, th, w, h, colors, runs }
  }
  throw new RangeError('bad op')
}
