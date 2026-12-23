import { createServer } from 'node:http'
import { createHash, timingSafeEqual } from 'node:crypto'
import { pathToFileURL } from 'node:url'

const limit = 10 * 1024 * 1024
const types = new Set(['application/pdf', 'image/png', 'image/jpeg'])
const hash = value => createHash('sha256').update(value).digest()

// Front the existing loopback worker. No filenames, URLs or caller-selected upstreams.
export function guard(token, send = fetch) {
  if (!token || token.trim() !== token || token.length < 32) throw Error('Missing scanner credential')
  const expected = hash('Bearer ' + token)
  let busy = false
  let next = 0
  const server = createServer({ maxHeaderSize: 8192, headersTimeout: 4000,
    requestTimeout: 6000, connectionsCheckingInterval: 1000 }, async (req, res) => {
    const reply = (status, body = '') => {
      if (res.destroyed || res.writableEnded) return
      res.writeHead(status, { 'Cache-Control': 'no-store', Connection: 'close',
        'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' })
      res.end(body)
    }
    if (req.method !== 'POST' || req.url !== '/scan') return reply(404)
    if (req.headersDistinct.authorization?.length !== 1 ||
        !timingSafeEqual(expected, hash(req.headers.authorization ?? ''))) return reply(403)
    const size = Number(req.headers['content-length'])
    const mime = req.headers['content-type']
    if (!types.has(mime) || req.headersDistinct['content-type']?.length !== 1 ||
        req.headers['content-encoding'] !== undefined || req.headers['transfer-encoding'] !== undefined ||
        !Number.isSafeInteger(size) || size < 1 || size > limit) return reply(400)
    if (busy || Date.now() < next) return reply(503)
    busy = true
    next = Date.now() + 200
    const stop = new AbortController()
    const timer = setTimeout(() => { stop.abort(); req.destroy() }, 14000)
    res.on('close', () => stop.abort())
    try {
      const bytes = Buffer.alloc(size)
      let offset = 0
      for await (const chunk of req) {
        if (offset + chunk.length > size) return reply(400)
        offset += chunk.copy(bytes, offset)
      }
      if (offset !== size || !req.complete) return reply(400)
      const digest = hash(bytes).toString('hex')
      const response = await send('http://127.0.0.1:8765/scan', {
        method: 'POST', redirect: 'error', signal: stop.signal, cache: 'no-store',
        headers: { authorization: 'Bearer ' + token, 'content-type': mime },
        body: bytes
      })
      if (response.status !== 200 ||
          !response.headers.get('content-type')?.startsWith('application/json')) return reply(503)
      const verdict = await response.json()
      if (verdict.clean !== true || verdict.sha256 !== digest) return reply(422)
      reply(200, JSON.stringify({ clean: true, sha256: digest }))
    } catch {
      reply(503)
    } finally {
      clearTimeout(timer)
      busy = false
    }
  })
  server.maxConnections = 12
  server.maxRequestsPerSocket = 1
  server.on('checkContinue', (_req, res) => res.writeHead(417, { Connection: 'close' }).end())
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = guard(process.env.CARELINK_SCAN_WORKER_TOKEN)
  delete process.env.CARELINK_SCAN_WORKER_TOKEN
  server.listen(8766, '127.0.0.1')
}
