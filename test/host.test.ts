import assert from 'node:assert/strict'
import { test } from 'node:test'
import { C, CLOSE, type HostCommand, S, packed } from '../shared/protocol.ts'
import { SqliteStore } from '../server/log.ts'
import { type Client, app, connect, newRoom } from './util.ts'

const rule = (c: Client, cmd: HostCommand) => c.send(packed(C.HOST, cmd))
async function refused(port: number, code: string, opt = {}, tab = 'a') {
  const c = await connect(port, opt)
  c.send(packed(C.JOIN_ROOM, { code, name: 'X', tab }))
  return c.until(() => c.closed)
}

test('only the host can remove people, and removal sticks to the person', async () => {
  const a = await app()
  try {
    const code = await newRoom(a.port)
    const ann = await (await connect(a.port)).join(code, 'Ann')
    const bo = await (await connect(a.port)).join(code, 'Bo')
    const bo2 = await (await connect(a.port, { cookie: bo.cookie })).join(code, 'Bo again', 'b')
    const cy = await (await connect(a.port)).join(code, 'Cy')
    bo.stroke(1, 5, [[10, 10], [200, 200]])
    cy.stroke(1, 6, [[300, 10], [400, 200]])
    bo2.stroke(1, 7, [[10, 300], [200, 400]])
    await ann.until(() => ann.of(S.COMMIT).length === 3)

    rule(bo, { do: 'kick', id: cy.id, erase: false })
    rule(bo, { do: 'lock', on: true })
    bo.say('after')
    await ann.until(() => ann.chats.some(c => c.text === 'after'))
    assert.equal(ann.room!.players.length, 4)
    assert.equal(ann.room!.locked, false)

    rule(ann, { do: 'kick', id: bo.id, erase: true })
    assert.equal(await bo.until(() => bo.closed), CLOSE.KICKED)
    assert.equal(await bo2.until(() => bo2.closed), CLOSE.KICKED)
    await cy.until(() => cy.room!.players.length === 2)
    assert.equal(cy.of(S.UNDO).length, 1)
    assert.equal(cy.of(S.UNDO)[0].length, 1 + 2 + 4 * 2, 'both tabs of drawing should go, and only theirs')
    assert.equal(await refused(a.port, code, { cookie: bo.cookie }, 'new tab'), CLOSE.KICKED)
    const history = (cookie: string) => fetch(`http://localhost:${a.port}/api/replay/room/${code}`, { headers: { cookie } }).then(r => r.status)
    assert.deepEqual(await Promise.all([history(bo.cookie), history(cy.cookie)]), [403, 200])
  } finally { await a.close() }
})

test('a locked room keeps its people and turns others away, even after a restart', async () => {
  const store = new SqliteStore(':memory:'), shut = store.close.bind(store)
  store.close = async () => {}
  let a = await app({ store })
  try {
    const code = await newRoom(a.port)
    const ann = await (await connect(a.port)).join(code, 'Ann')
    const bo = await (await connect(a.port)).join(code, 'Bo')
    const cy = await (await connect(a.port)).join(code, 'Cy')
    rule(ann, { do: 'kick', id: cy.id, erase: false })
    rule(ann, { do: 'lock', on: true })
    await bo.until(() => bo.room!.locked)
    assert.equal(await refused(a.port, code), CLOSE.LOCKED)
    assert.equal((await fetch(`http://localhost:${a.port}/api/replay/room/${code}`)).status, 403)
    await a.close()

    a = await app({ store })
    assert.equal(await refused(a.port, code), CLOSE.LOCKED)
    assert.equal(await refused(a.port, code, { cookie: cy.cookie }), CLOSE.KICKED)
    // Bo minds the chair until Ann, who opened the room, returns. Bo can't remove Ann.
    const bo2 = await (await connect(a.port, { cookie: bo.cookie })).join(code, 'Bo')
    assert.equal(bo2.room!.host, bo2.id)
    const ann2 = await (await connect(a.port, { cookie: ann.cookie })).join(code, 'Ann')
    await bo2.until(() => bo2.room!.host === ann2.id, 'Ann to be host again')
    rule(ann2, { do: 'lock', on: false })
    await bo2.until(() => !bo2.room!.locked)
    await (await connect(a.port)).join(code, 'Dee')
  } finally { await a.close(); await shut() }
})

test('a stand-in host cannot remove the owner', async () => {
  const a = await app()
  try {
    const code = await newRoom(a.port)
    const ann = await (await connect(a.port)).join(code, 'Ann')
    const bo = await (await connect(a.port)).join(code, 'Bo')
    ann.close()
    await bo.until(() => bo.room!.host === bo.id)
    rule(bo, { do: 'kick', id: ann.id, erase: false })
    await bo.until(() => bo.chats.some(c => c.text.includes('can’t be removed')))
    await (await connect(a.port, { cookie: ann.cookie })).join(code, 'Ann')
  } finally { await a.close() }
})

test('removing the artist moves the game on at once', async () => {
  const a = await app()
  try {
    const code = await newRoom(a.port)
    const ann = await (await connect(a.port)).join(code, 'Ann')
    const bo = await (await connect(a.port)).join(code, 'Bo')
    const cy = await (await connect(a.port)).join(code, 'Cy')
    ann.send(packed(C.GAME, { do: 'start' }))
    await ann.until(() => ann.secret.choices)
    ann.send(packed(C.GAME, { do: 'choose', index: 0 }))
    await bo.until(() => bo.room!.phase === 'drawing')
    bo.say(ann.secret.word!); await ann.until(() => ann.room!.players.find(p => p.id === bo.id)!.guessed)
    cy.say(ann.secret.word!)
    await bo.until(() => bo.secret.choices, 'Bo to be up', 9000)
    const t = Date.now()
    rule(ann, { do: 'kick', id: bo.id, erase: false })
    await cy.until(() => cy.room!.drawer === cy.id, 'Cy to be up')
    assert.ok(Date.now() - t < 1500, 'the room waited for someone who is not coming back')
  } finally { await a.close() }
})
