import { guard } from './guard.mjs'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'

const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')
const localToken = process.env.CARELINK_SCAN_WORKER_TOKEN
delete process.env.CARELINK_SCAN_WORKER_TOKEN
async function probe(token, send, options = {}) {
  const server = guard(token, send)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const method = options.method ?? 'POST'
    return await fetch('http://127.0.0.1:' + server.address().port + (options.path ?? '/scan'), {
      method, headers: { authorization: 'Bearer ' + (options.key ?? token),
        'content-type': options.mime ?? 'image/png' },
      body: method === 'POST' ? image : undefined
    })
  } finally { server.close() }
}
for (const [label, options, status] of [
  ['wrong token', {key:'invalid'},403], ['wrong method',{method:'GET'},404],
  ['wrong path',{path:'/scan?other'},404], ['wrong MIME',{mime:'text/plain'},400],
]) test(label, async () => {
  let sent = false
  const response = await probe(randomUUID(), () => { sent = true }, options)
  assert.equal(response.status, status)
  assert.equal(sent, false)
})
test('mismatched receipt rejected', async () => {
  const response = await probe(randomUUID(), async () => Response.json({clean:true, sha256:'incorrect'}))
  assert.equal(response.status,422)
})
test('worker offline fails closed',async () => {
  assert.equal((await probe(randomUUID(),async()=>{throw Error('offline')})).status,503)
})
test('actual authenticated Windows scanner returns exact digest', {skip: !localToken}, async () => {
  const response = await probe(localToken,fetch)
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),{clean:true,sha256:createHash('sha256').update(image).digest('hex')})
})
