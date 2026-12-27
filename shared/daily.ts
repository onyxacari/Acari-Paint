/** One picture on a day's wall. `mine` and `held` are only ever set for the person who made it. */
export interface Entry { id: string; name: string; ts: number; mine?: true; /** Out of sight until a moderator has looked. */ held?: true }
export interface Wall {
  /** Days since 1970, in UTC, so it's the same day for everybody. */
  day: number; today: number
  /** What to draw, and the catch. */
  prompt: string; rule: string
  /** Milliseconds until the next one. */
  left: number
  /** Whether pictures can still be handed in. */
  open: boolean
  entries: Entry[]
  /** Days with something on the wall, newest first. */
  days: number[]
}
/** What a moderator sees. */
export interface Checked { id: string; day: number; name: string; ts: number; reports: number; hidden: boolean; prompt: string }
export const DAY = 864e5
/** The longest side of a picture on the wall, and the biggest file, in bytes. */
export const DAILY_SIDE = 900, DAILY_BYTES = 420000
/** A day's wall stays open this long after midnight, for anyone who was in the middle of something. */
export const GRACE = 3 * 3600e3
