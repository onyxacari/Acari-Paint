import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deflateRawSync } from 'node:zlib'
import { BRUSHES } from '../shared/art/brushes.ts'
import { Doc, newLayer } from '../shared/art/doc.ts'
import { Bytes, psd } from '../client/src/art/files.ts'
import { type Decode, budget, ora, pngSize, readOra, readPsd } from '../client/src/art/foreign.ts'
import { abr, plist, readAbr, readBrushes, readGbr } from '../client/src/art/tips.ts'
import { unzip, zip } from '../client/src/art/zip.ts'

const decode: Decode = async () => ({ w: 1, h: 1, px: new Uint8ClampedArray(4) })
const text = (s: string) => new TextEncoder().encode(s)
/** Must fail, without first making room for what the file claims to hold. */
async function refused(what: string, fn: () => unknown) {
  const before = process.memoryUsage().arrayBuffers, t = performance.now()
  await assert.rejects(async () => { await fn() }, Error, what)
  assert.ok(performance.now() - t < 3000, `${what} took too long`)
  assert.ok(process.memoryUsage().arrayBuffers - before < 7e8, `${what} used too much memory`)
}
function png(w: number, h: number) {
  const b = new Uint8Array(40)
  b.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82])
  new DataView(b.buffer).setUint32(16, w); new DataView(b.buffer).setUint32(20, h)
  return b
}
/** A Photoshop file of layers that claim to be huge and hold nothing. */
function hollow(layers: number, w: number, h: number, channels = 1) {
  const heads = new Bytes().u16(layers), data = new Bytes()
  for (let i = 0; i < layers; i++) {
    heads.u32(0, 0, h, w).u16(channels)
    for (let c = 0; c < channels; c++) { heads.u16(c).u32(1); data.u8(0) }
    heads.text('8BIM').text('norm').u8(255, 0, 0, 0).sized(new Bytes().u32(0, 0).u8(0, 0, 0, 0))
  }
  const info = heads.join(data)
  return new Bytes().text('8BPS').u16(1).u8(0, 0, 0, 0, 0, 0).u16(3).u32(100, 100).u16(8, 3).u32(0, 0).sized(new Bytes().sized(info)).done()
}

test('Photoshop files that ask for too much are turned away', async () => {
  await refused('many hollow layers', () => readPsd(hollow(500, 9000, 9000)))
  await refused('one endless layer', () => readPsd(hollow(1, 4e9, 4e9)))
  await refused('more layers than any program allows', () => readPsd(hollow(9000, 1, 1)))
  await refused('a thousand channels', () => readPsd(hollow(1, 10, 10, 1000)))
  await refused('an unknown version', () => { const b = psd(new Doc(20, 20)); b[5] = 9; return readPsd(b) })
  await refused('no channels', () => { const b = psd(new Doc(20, 20)); b[13] = 0; return readPsd(b) })
})

test('pictures inside archives are measured before they are opened', async () => {
  assert.deepEqual(pngSize(png(640, 480)), [640, 480])
  assert.equal(pngSize(text('not a picture, but long enough to be mistaken')), null)
  assert.throws(() => budget()(60000, 60000))
  const stack = (rows: string) => text(`<image w="10" h="10"><stack>${rows}</stack></image>`)
  let opened = 0
  const count: Decode = async b => { opened++; return decode(b) }
  await refused('a picture 60,000 wide', () => readOra(zip([['stack.xml', stack('<layer src="a.png"/>')], ['a.png', png(60000, 60000)]]), count))
  assert.equal(opened, 0)
  await refused('one picture used for a thousand layers', () => readOra(zip([['stack.xml', stack('<layer src="a.png"/>'.repeat(1000))], ['a.png', png(9000, 9000)]]), decode))
  await refused('markup made to be slow', () => readOra(zip([['stack.xml', text('<layer a="'.repeat(300000))]]), decode))
})

test('a small zip can’t unpack into a huge one', async () => {
  const body = new Uint8Array(deflateRawSync(new Uint8Array(1e6))), b = zip([['a', body]]), v = new DataView(b.buffer), dir = v.getUint32(b.length - 6, true)
  v.setUint16(dir + 10, 8, true)
  v.setUint32(dir + 24, 1e6, true)
  assert.equal((await unzip(b).get('a')!()).length, 1e6)
  v.setUint32(dir + 24, 5000, true)
  await refused('more inside than it says', () => unzip(b).get('a')!())
  v.setUint32(dir + 24, 4e9, true)
  await refused('four gigabytes', () => unzip(b).get('a')!())
  v.setUint32(dir + 24, 2e8, true)
  const f = unzip(b).get('a')!
  await refused('the same one over and over', async () => { for (let i = 0; i < 20; i++) await f() })
})

test('brush files that ask for too much are turned away', async () => {
  await refused('a brush 2 billion wide', () => readGbr(new Bytes().u32(28, 2, 2e9, 2e9, 1).text('GIMP').u32(10).done(), 'x'))
  // A list that says it's longer than the file, inside Apple's settings format.
  const p = new Uint8Array(60)
  p.set(text('bplist00')); p.set([0xaf, 0x13, 0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff], 8); p[20] = 8
  p[28 + 6] = 1; p[28 + 7] = 1; p[28 + 15] = 1; p[28 + 31] = 20
  await refused('an endless list', () => plist(p))
  const tip = (n: number) => new Bytes().u32(0).u16(25).u32(1).u16(0).u8(1).u16(0, 0, 0, 0).u32(0, 0, n, n).u16(8).u8(0), many = new Bytes().u16(2, 300)
  for (let i = 0; i < 300; i++) many.u16(2).sized(tip(5000))
  const got = await readBrushes('x.abr', many.done(), decode)
  assert.ok(got.brushes.length < 10, 'hollow tips were all unpacked')
})

test('files with random damage never hang or take down the reader', async () => {
  let seed = 5
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const d = new Doc(60, 50), px = new Uint8ClampedArray(60 * 50 * 4).map((_, i) => i * 7)
  d.layers = [newLayer('One', { tiles: d.tilesFrom(px, 60, 50, 0, 0) }), newLayer('Two', { tiles: d.tilesFrom(px, 60, 50, 9, 9) })]
  const encode = async () => png(60, 50)
  const kinds: [string, Uint8Array, (b: Uint8Array) => unknown][] = [['psd', psd(d), readPsd], ['ora', await ora(d, encode), b => readOra(b, decode)], ['abr', abr(BRUSHES.slice(0, 4)), b => readAbr(b, 'x')]]
  for (const [name, good, read] of kinds) {
    await read(good)
    let slowest = 0
    for (let i = 0; i < 250; i++) {
      const b = good.slice(0, rnd(4) ? good.length : 1 + rnd(good.length))
      // Mostly near the front, where the sizes are.
      for (let k = 1 + rnd(6); k > 0; k--) b[rnd(rnd(3) ? Math.min(b.length, 400) : b.length)] = [0, 255, 127, 128, rnd(256)][rnd(5)]
      const t = performance.now()
      try { await read(b) } catch (e) { assert.ok(e instanceof Error) }
      slowest = Math.max(slowest, performance.now() - t)
    }
    assert.ok(slowest < 3000, `${name} took ${Math.round(slowest)} ms`)
  }
})
