import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { PgStore } from '../server/log.ts'
import { storeContract } from './contract.ts'

/** PGlite is real Postgres compiled to WebAssembly, so this runs the production SQL without a server. */
test('replays rebuild any moment (Postgres)', async () => {
  const db = new PGlite()
  await storeContract(await PgStore.open({ query: (s, p) => db.query(s, p) as never, end: () => db.close() }))
})
