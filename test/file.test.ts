import assert from 'node:assert/strict'
import { test } from 'node:test'
import WebSocket from 'ws'
import { app, connect } from './util.ts'

/** A page opened from disk: its origin is "null" and it has no cookies. */
const page = { origin: 'null' }

test('a page opened from disk gets its own pass, owns the rooms it makes, and can connect', async () => {
  const a = await app(), at = `http://localhost:${a.port}`
  try {
    const session = async (old = '') => (await (await fetch(`${at}/api/session`, { method: 'POST', headers: { ...page, 'x-wp-session': old } })).json() as { token: string }).token
    const token = await session()
    assert.equal(await session(token), token, 'a good pass is kept')
    assert.notEqual(await session(token.slice(0, -2) + 'xx'), token, 'a forged one is replaced')

    const made = await fetch(`${at}/api/rooms`, { method: 'POST', headers: { ...page, 'x-wp-session': token } })
    assert.equal(made.headers.get('access-control-allow-origin'), 'null')
    assert.equal(made.headers.get('access-control-allow-credentials'), null)
    assert.equal(made.headers.get('set-cookie'), null)
    const code = (await made.json() as { code: string }).code

    // Someone else gets in first, and still isn't the owner.
    const bo = await (await connect(a.port)).join(code, 'Bo')
    const ws = new WebSocket(`ws://localhost:${a.port}/ws`, [`wp.${token}`], { headers: page })
    await new Promise((ok, no) => { ws.once('open', ok); ws.once('error', no) })
    const { C, packed } = await import('../shared/protocol.ts')
    ws.send(packed(C.JOIN_ROOM, { code, name: 'Ann', tab: 'a' }))
    await bo.until(() => bo.room!.players.length === 2)
    await bo.until(() => bo.room!.owner === bo.room!.players.find(p => p.name === 'Ann')!.id)
    ws.close()
    bo.close()
  } finally { await a.close() }
})

test('pages from disk are refused without a pass, and a cookie does not count', async () => {
  const a = await app()
  try {
    const { cookie } = await connect(a.port)
    const refused = (protocols: string[], headers: object) => new Promise<boolean>(ok => {
      const ws = new WebSocket(`ws://localhost:${a.port}/ws`, protocols, { headers: { ...headers } })
      ws.on('open', () => { ws.close(); ok(false) })
      ws.on('error', () => ok(true))
    })
    assert.equal(await refused([], page), true)
    assert.equal(await refused([], { ...page, cookie }), true)
    assert.equal(await refused(['wp.made.up'], page), true)
    assert.equal(await refused([], { origin: 'https://elsewhere.example', cookie }), true)
    const plain = await fetch(`http://localhost:${a.port}/api/session`, { method: 'POST' })
    assert.equal(plain.status, 403, 'websites use the cookie, which scripts can’t read')
  } finally { await a.close() }
})

test('a website on the list can use the server like a page from disk; others are turned away', async () => {
  const a = await app({ origins: ['https://paint.example'] })
  try {
    const at = `http://localhost:${a.port}`, site = { origin: 'https://paint.example' }
    const made = await fetch(`${at}/api/session`, { method: 'POST', headers: site })
    assert.equal(made.headers.get('access-control-allow-origin'), 'https://paint.example')
    const { token } = await made.json() as { token: string }
    const other = await fetch(`${at}/api/health`, { headers: { origin: 'https://elsewhere.example' } })
    assert.equal(other.headers.get('access-control-allow-origin'), null)
    const opens = (origin: string, pass: string[]) => new Promise<boolean>(ok => { const w = new WebSocket(`ws://localhost:${a.port}/ws`, pass, { origin }); w.on('open', () => { w.close(); ok(true) }); w.on('error', () => ok(false)) })
    assert.equal(await opens('https://paint.example', [`wp.${token}`]), true)
    assert.equal(await opens('https://paint.example', []), false, 'no pass')
    assert.equal(await opens('https://elsewhere.example', [`wp.${token}`]), false, 'not on the list')
  } finally { await a.close() }
})
