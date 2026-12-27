import { promisify } from 'node:util'
import { deflateRaw, gzip, inflateRaw } from 'node:zlib'
export const zip = promisify<Uint8Array, Buffer>(deflateRaw)
export const unzip = promisify<Uint8Array, Buffer>(inflateRaw)
export const gz = promisify<Uint8Array, Buffer>(gzip)
