import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { SCHEMES } from '../client/src/schemes.ts'
import { SPRITES } from '../client/src/sprites.ts'
import { VOICES, lineOf } from '../client/src/voice.ts'

const themes = JSON.parse(readFileSync(new URL('../client/src/themes.json', import.meta.url), 'utf8')) as { id: string }[]

test('every color scheme has its own words and its own program', () => {
  assert.deepEqual(themes.map(t => t.id).sort(), Object.keys(SCHEMES).sort())
  const all = Object.values(SCHEMES)
  for (const [what, of] of [['hello', all.map(s => s.hello)], ['tag', all.map(s => s.tag)], ['program', all.map(s => s.toy.name)]] as const) assert.equal(new Set(of).size, all.length, `two schemes share a ${what}`)
})
test('every voice keeps the facts', () => {
  for (const v of Object.keys(VOICES) as (keyof typeof VOICES)[]) {
    assert.match(lineOf(v, 'trash', 'Boat'), /Boat/, v)
    assert.match(lineOf(v, 'timeup', '3 sketches'), /3 sketches/, v)
    assert.match(lineOf(v, 'rooms'), /16/, v)
    assert.match(lineOf(v, 'rooms'), /link/i, v)
    assert.match(lineOf(v, 'bare'), /size/, v)
  }
})
test('little pictures are nine by nine', () => {
  for (const [k, s] of Object.entries(SPRITES)) { const r = s.split('/'); assert.equal(r.length, 9, k); for (const l of r) assert.match(l, /^[abckw.]{9}$/, k) }
})
test('drum patterns have four rows of eight', () => {
  for (const s of Object.values(SCHEMES)) if (s.toy.is === 'beat') assert.match(s.toy.steps, /^([x.]{8} ){3}[x.]{8}$/, s.toy.name)
})
