// Draws the PNG app icons: Drip, pixel by pixel. Usage: npm run icons
import { readFileSync, writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'

const BACK = [0, 128, 128]
/** The same sprite as client/public/icon.svg, read from it so the two can't drift apart. */
const cells = new Map()
for (const [, x, y, w, h, f] of readFileSync(new URL('../client/public/icon.svg', import.meta.url), 'utf8').matchAll(/<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" fill="#(\w{6})"/g))
  for (let j = 0; j < +h; j++) for (let i = 0; i < +w; i++) cells.set(`${+x + i},${+y + j}`, [0, 2, 4].map(k => parseInt(f.slice(k, k + 2), 16)))
const colour = (x, y) => cells.get(`${Math.floor(x * 24 - 4)},${Math.floor(y * 24 - 3.5)}`) ?? BACK
function png(size) {
  const row = size * 3 + 1, raw = Buffer.alloc(row * size), SUB = 4
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sum = [0, 0, 0]
    for (let i = 0; i < SUB * SUB; i++) colour((x + (i % SUB + 0.5) / SUB) / size, (y + (Math.floor(i / SUB) + 0.5) / SUB) / size).forEach((v, k) => { sum[k] += v })
    sum.forEach((v, k) => { raw[y * row + 1 + x * 3 + k] = Math.round(v / SUB / SUB) })
  }
  const chunk = (type, data) => { const b = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(b.length + 8); out.writeUInt32BE(data.length); b.copy(out, 4); out.writeUInt32BE(crc32(b), b.length + 4); return out }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(size); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}
for (const s of [180, 192, 512]) writeFileSync(new URL(`../client/public/icon-${s}.png`, import.meta.url), png(s))
