/** The few parts of Node the server code uses, for running it inside the page (see server.ts next to this). */
class Bytes extends Uint8Array {
  override toString() { return btoa(String.fromCharCode(...this)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '') }
}
export const randomBytes = (n: number) => crypto.getRandomValues(new Bytes(n))
export const randomInt = (n: number) => Math.floor(Math.random() * n)
const through = (s: ReadableWritablePair) => async (b: Uint8Array) => new Uint8Array(await new Response(new Blob([b as Uint8Array<ArrayBuffer>]).stream().pipeThrough(s)).arrayBuffer())
export const deflateRaw = (b: Uint8Array) => through(new CompressionStream('deflate-raw'))(b)
export const inflateRaw = (b: Uint8Array) => through(new DecompressionStream('deflate-raw'))(b)
export const gzip = (b: Uint8Array) => through(new CompressionStream('gzip'))(b)
/** These are promises already. */
export const promisify = <T>(f: T) => f
// Named by the database files, never reached here.
export const mkdirSync = () => {}
export const join = (...p: string[]) => p.join('/')
export class DatabaseSync {}
