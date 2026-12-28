import { type Scheme, schemeOf } from './schemes.ts'
import { type Part, partOf } from './patter.ts'
import { type Line, TROUBLE, type Trouble, lineOf } from './voice.ts'

/** The color scheme being worn, for everything that talks, rings or decorates. */
let id = 'standard', now: Scheme = schemeOf(id)
export const wearing = () => id
export const scheme = () => now
export const setScheme = (to: string) => { id = to; now = schemeOf(to) }

export const say = (k: Line, x = '') => lineOf(now.voice, k, x)
/** What the games, the rooms and Help say. */
export const quip = (k: Part, x = '') => partOf(now.voice, k, x)
export const oops = (what: string) => `${say('oops')} ${what}`
export const trouble = (k: Trouble) => `${say('oops')} ${TROUBLE[k]}`

/** The two plain desktops stay as they were in the shops: no patterns, no trail behind the mouse. */
export const plain = () => now.voice === 'win' || now.voice === 'mac'
