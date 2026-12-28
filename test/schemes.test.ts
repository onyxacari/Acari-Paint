import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { SCHEMES } from '../client/src/schemes.ts'
import { SPRITES } from '../client/src/sprites.ts'
import { PARTS_OF, PATTER, type Part } from '../client/src/patter.ts'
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
test('every voice has a full set of lines for the games, rooms and Help', () => {
  assert.deepEqual(Object.keys(PATTER).sort(), Object.keys(VOICES).sort())
  for (const [v, l] of Object.entries(PATTER)) {
    assert.equal(l.length, PARTS_OF.length, v)
    const of = (k: Part) => l[PARTS_OF.indexOf(k)]
    for (const k of PARTS_OF) assert.equal(of(k).includes('{x}'), k === 'got' || k === 'wins' || k === 'vote', `${v} ${k}`)
    // Another sentence comes right after these.
    for (const k of ['cards', 'mines', 'splat', 'pause', 'puzzle', 'enter', 'back', 'alone'] as const) assert.match(of(k), /[.!?()*/♪☆♥]$/, `${v} ${k}: ${of(k)}`)
    assert.equal(of('jokes').split('|').length >= 5, true, v)
    assert.match(of('pick'), /word/i, v)
  }
})
