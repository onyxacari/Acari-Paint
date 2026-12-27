// Draws with every brush in Chrome, Firefox and Safari's engines and compares the results with Node's.
// Needs Playwright, which isn't installed by default: npm i --no-save playwright && npx playwright install chromium firefox webkit
import { build } from 'vite'
import { fingerprint } from '../test/fingerprint.ts'

const { chromium, firefox, webkit } = await import('playwright')
const out = await build({ configFile: false, logLevel: 'error', build: { write: false, target: 'es2022', lib: { entry: 'test/fingerprint.ts', formats: ['iife'], name: 'Paint' } } })
const code = [out].flat()[0].output[0].code, want = fingerprint()
let bad = 0
for (const kind of [chromium, firefox, webkit]) {
  const b = await kind.launch(), page = await b.newPage()
  const got = await page.evaluate(`(() => { ${code}; return Paint.fingerprint() })()`)
  const off = Object.keys(want).filter(k => got[k] !== want[k])
  console.log(`${kind.name()} ${b.version()}: ${off.length ? `DIFFERENT for ${off.join(', ')}` : `all ${Object.keys(want).length} brushes match`}`)
  bad += off.length
  await b.close()
}
process.exit(bad ? 1 : 0)
