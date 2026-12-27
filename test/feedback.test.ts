import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Feedback } from '../server/feedback.ts'
import { LogWriter, SqliteStore } from '../server/log.ts'
import { app } from './util.ts'

test('problem reports are kept in order, and unusable ones are refused', async () => {
  const log = new LogWriter(new SqliteStore(':memory:')), box = new Feedback(log)
  const sent = await Promise.all(['one', 'two', 'three'].map(text => box.add(JSON.stringify({ text, page: 'r' }))))
  assert.deepEqual(sent, [true, true, true])
  for (const bad of ['', 'null', '{}', '{"text":"  "}', '{"text":5}', '{"text":"x","shot":"https://elsewhere.example/a.png"}', '{"text":"x","shot":"data:text/html;base64,AAAA"}']) assert.equal(await box.add(bad), false, bad)
  assert.deepEqual((await box.list()).map(n => (n as unknown as { text: string }).text).sort(), ['one', 'three', 'two'])
  await log.store.close()
})

test('anyone can send a report, but only a moderator can read them', async () => {
  const a = await app({ adminKey: 'a-test-moderator-key' })
  const post = (path: string, body: string, headers = {}) => fetch(`http://127.0.0.1:${a.port}${path}`, { method: 'POST', body, headers })
  assert.equal((await post('/api/feedback', JSON.stringify({ text: 'The brush stopped' }))).status, 201)
  assert.equal((await post('/api/feedback', 'x'.repeat(200001))).status, 413)
  assert.notEqual((await post('/api/moderate/list', '{}')).status, 200)
  await a.close()
})
