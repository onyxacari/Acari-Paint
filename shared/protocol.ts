import { decode, encode } from '@msgpack/msgpack'
import { Reader, Writer } from './bytes.ts'

/**
 * Every frame is one opcode byte then a payload. Drawing traffic uses hand-packed integers;
 * the rare control messages use MessagePack.
 */
export const C = {
  JOIN_PLAZA: 1, JOIN_ROOM: 2, PIXEL: 3, BEGIN: 4, POINTS: 5, END: 6, OP: 7, CHAT: 10, GAME: 11, RENAME: 12, HOST: 13, AT: 14,
} as const

export const S = {
  PLAZA: 64, PIXELS: 65, PLACED: 66, ONLINE: 67,
  SURFACE: 70, BEGIN: 71, POINTS: 72, COMMIT: 73, OP: 74, UNDO: 75, COMPACT: 76, DROP: 77, ACK: 78,
  ROOM: 80, CHAT: 81, SECRET: 82, ERROR: 83, WELCOME: 84, SEEN: 85, AT: 86, CROWD: 87, YOU: 88,
} as const
/** Sent in place of a pointer's position once it has left the picture. Positions are eighths of a pixel. */
export const AWAY = 65535

export type Phase = 'lobby' | 'choosing' | 'drawing' | 'scoring' | 'final' | 'writing' | 'sketch' | 'pass' | 'vote'
export type Mode = 'guess' | 'phone' | 'corpse' | 'battle'
/** One page of a passed-round book: something written, or a drawing's replay id. An empty id is a blank sheet. */
export interface Page { by: string; text?: string; id?: string }
export interface Book { pages: Page[] }
export interface Entry { id: string; artist?: string; votes?: number }
/** What one player has to do now. In a corpse, `part` is 0 to 2 from the head down. */
export type Task = { kind: 'write'; prev?: string } | { kind: 'draw'; text?: string; part?: number; prev?: string } | { kind: 'vote'; mine: string }

export interface PlayerInfo { id: number; name: string; score: number; online: boolean; guessed: boolean; gain: number }
export interface Settings { mode: Mode; rounds: number; seconds: number; pack: string }
export interface RoomInfo {
  code: string
  host: number
  /** Whoever opened the room. They get the host's chair back when they return, and can't be removed. */
  owner: number
  locked: boolean
  players: PlayerInfo[]
  settings: Settings
  phase: Phase
  /** ms left in this phase when the message was sent; 0 when untimed. */
  left: number
  total: number
  round: number
  drawer: number
  /** The word as guessers see it, e.g. "_ a _". After the round, the word itself. */
  mask: string
  /** Replay ids of finished rounds. */
  gallery: { id: string; word: string; artist: string }[]
  /** Finished books, once a passing game is over. */
  books: Book[]
  /** Pictures to vote on, or how they did. */
  entries: Entry[]
}
export interface ChatInfo { from: number; name: string; text: string; kind: 'chat' | 'inside' | 'correct' | 'close' | 'system'; n?: number }
export interface Secret { choices?: string[]; word?: string; task?: Task }
export type GameCommand =
  | { do: 'settings'; settings: Settings }
  | { do: 'start' } | { do: 'choose'; index: number } | { do: 'lobby' }
  | { do: 'done'; on: boolean; text?: string } | { do: 'vote'; id: string }

export type HostCommand = { do: 'kick'; id: number; erase: boolean } | { do: 'lock'; on: boolean }

/** Socket close codes that mean "don't come straight back". */
export const CLOSE = { REPLACED: 4001, FULL: 4003, MISSING: 4004, KICKED: 4005, LOCKED: 4006 } as const

export const packed = (op: number, body: unknown) => {
  const b = encode(body)
  const out = new Uint8Array(b.length + 1)
  out[0] = op
  out.set(b, 1)
  return out
}
export const unpacked = (r: Reader): unknown => decode(r.rest())
export const frame = (op: number) => new Writer().u8(op)

export const PACKS: Record<string, string> = { everyone: 'Everyone', little: 'Little kids', tricky: 'Tricky' }
export const MODES: Record<Mode, { name: string; needs: number; about: string }> = {
  guess: { name: 'Draw & Guess', needs: 2, about: 'One person draws a secret word. Everyone else types guesses. Faster guesses score more.' },
  phone: { name: 'Telephone', needs: 3, about: 'Write something. The next person draws it, the one after says what they see, and so on. Then watch it go wrong.' },
  corpse: { name: 'Exquisite Corpse', needs: 2, about: 'One person draws the head, another the body, another the legs. Nobody sees the rest until the end.' },
  battle: { name: 'Doodle Battle', needs: 2, about: 'Everyone draws the same thing against the clock. Then vote for the best. Voting needs three people.' },
}
export const ROUND_CHOICES = [1, 2, 3, 5]
export const SECOND_CHOICES = [30, 45, 60, 80, 120]
