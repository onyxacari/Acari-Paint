import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { test } from 'node:test'
import { fingerprint } from './fingerprint.ts'

/** Everything a room's picture depends on, followed from the files that draw it. */
function reached(...from: string[]) {
  const all = new Set<string>(), todo = from.map(f => resolve(f))
  for (let f = todo.pop(); f; f = todo.pop()) {
    if (all.has(f)) continue
    all.add(f)
    for (const m of readFileSync(f, 'utf8').matchAll(/^import (?!type )[^'\n]*'(\.[^']+)'/gm)) todo.push(resolve(dirname(f), m[1]))
  }
  return [...all]
}
/** Used only before a stroke is sent, or only on pictures nobody shares. */
const FINE = ['this.seed = o.seed ??', 'Math.cbrt(list.length)']

test('nothing that draws a shared picture uses math that browsers round differently', () => {
  const files = reached('shared/raster.ts', 'shared/sheet.ts', 'shared/replay.ts')
  assert.ok(files.length > 10, 'the files were not followed')
  const bad = files.flatMap(f => readFileSync(f, 'utf8').split('\n').map((l, i) => [`${f}:${i + 1}`, l] as const))
    .filter(([, l]) => /Math\.(a?sinh?|a?cosh?|a?tanh?|atan2|exp|expm1|log\w*|pow|hypot|cbrt|random|fround)\b/.test(l) && !/^\s*(\*|\/\/)/.test(l) && !FINE.some(x => l.includes(x)))
  assert.deepEqual(bad, [], 'use shared/art/exact.ts instead')
})

test('every brush still draws exactly what it always has', () => {
  // Rooms are kept as strokes, so a brush that draws differently changes pictures people already made. If that's what
  // you want, or you added a brush, run this test once with UPDATE=1 and commit the file.
  const a = fingerprint(), file = 'test/fingerprint.json'
  if (process.env.UPDATE) writeFileSync(file, `${JSON.stringify(a, null, 1)}\n`)
  assert.deepEqual(a, JSON.parse(readFileSync(file, 'utf8')))
  // A blank or broken picture would match itself too.
  assert.equal(new Set(Object.values(a)).size, Object.keys(a).length)
})
