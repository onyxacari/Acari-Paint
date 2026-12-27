/** Growable binary writer. All integers are little-endian. */
export class Writer {
  private buf: Uint8Array
  private view: DataView
  len = 0
  constructor(size = 64) {
    this.buf = new Uint8Array(size)
    this.view = new DataView(this.buf.buffer)
  }
  private need(n: number) {
    if (this.len + n <= this.buf.length) return
    const next = new Uint8Array(Math.max(this.buf.length * 2, this.len + n))
    next.set(this.buf.subarray(0, this.len))
    this.buf = next
    this.view = new DataView(next.buffer)
  }
  u8(v: number) { this.need(1); this.buf[this.len++] = v; return this }
  u16(v: number) { this.need(2); this.view.setUint16(this.len, v, true); this.len += 2; return this }
  u32(v: number) { this.need(4); this.view.setUint32(this.len, v, true); this.len += 4; return this }
  f64(v: number) { this.need(8); this.view.setFloat64(this.len, v, true); this.len += 8; return this }
  varint(v: number) {
    while (v > 127) { this.u8((v & 127) | 128); v = Math.floor(v / 128) }
    return this.u8(v)
  }
  /** Signed varint: small magnitudes stay one byte. */
  zigzag(v: number) { return this.varint(v < 0 ? -v * 2 - 1 : v * 2) }
  bytes(b: Uint8Array) { this.need(b.length); this.buf.set(b, this.len); this.len += b.length; return this }
  done() { return this.buf.slice(0, this.len) as Uint8Array<ArrayBuffer> }
}

/** Bounds-checked reader: reading past the end throws, so malformed frames can never be half-applied. */
export class Reader {
  private view: DataView
  pos = 0
  readonly buf: Uint8Array
  constructor(buf: Uint8Array) {
    this.buf = buf
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  }
  get left() { return this.buf.length - this.pos }
  u8() { const v = this.view.getUint8(this.pos); this.pos += 1; return v }
  u16() { const v = this.view.getUint16(this.pos, true); this.pos += 2; return v }
  u32() { const v = this.view.getUint32(this.pos, true); this.pos += 4; return v }
  f64() { const v = this.view.getFloat64(this.pos, true); this.pos += 8; return v }
  varint() {
    let out = 0, mul = 1
    for (let i = 0; i < 7; i++) {
      const b = this.u8()
      out += (b & 127) * mul
      if (b < 128) return out
      mul *= 128
    }
    throw new RangeError('varint too long')
  }
  zigzag() { const v = this.varint(); return v % 2 ? -(v + 1) / 2 : v / 2 }
  bytes(n: number) {
    if (n > this.left) throw new RangeError('short read')
    const b = this.buf.subarray(this.pos, this.pos + n)
    this.pos += n
    return b
  }
  rest() { return this.bytes(this.left) }
}
