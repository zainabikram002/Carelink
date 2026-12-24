import { expect, test, vi } from 'vitest'
import { scanGateway } from '../supabase/functions/a-evidence-scan/scan'

const token = 'service-token-that-is-at-least-thirty-two-characters'
const workerToken = 'worker-token-that-is-at-least-thirty-two-characters'
const endpoint = 'https://scanner.example.invalid/scan'
const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x01])
function request(bytes = pdf) {
  return new Request('https://edge.invalid/a-evidence-scan', { method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/pdf', 'content-length': String(bytes.length) },
    body: bytes })
}

function config(limitBytes = async () => 10 * 1024 * 1024) {
  return { enabled: true, token, workerToken, endpoint, limitBytes }
}

test('accepts only an HTTPS scanner clean verdict bound to the exact uploaded bytes', async () => {
  let scannedDigest = ''
  const send = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    scannedDigest = Buffer.from(await crypto.subtle.digest('SHA-256', init?.body as ArrayBuffer)).toString('hex')
    return Response.json({ clean: true, sha256: scannedDigest })
  })
  const response = await scanGateway(config(), send)(request())
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ clean: true, sha256: scannedDigest })
  expect(send).toHaveBeenCalledOnce()
  expect(String(send.mock.calls[0]?.[0])).toBe(endpoint)
})

test.each([
  ['scanner rejects evidence', async () => Response.json({ clean: false, sha256: '' })],
  ['scanner returns a digest for different bytes', async () => Response.json({ clean: true, sha256: '0'.repeat(64) })],
  ['scanner is unavailable', async () => { throw new Error('offline') }],
  ['scanner returns an unavailable status', async () => new Response(null, { status: 503 })],
  ['scanner returns an unexpected content type', async () => new Response('{}', { status: 200, headers: { 'content-type': 'text/plain' } })],
])('%s fails closed', async (_name, reply) => {
  const send = vi.fn(reply)
  const response = await scanGateway(config(), send)(request())
  expect([422, 503]).toContain(response.status)
  expect(await response.text()).toBe('')
})

test('does not contact an unapproved or invalid scanner endpoint', async () => {
  const send = vi.fn()
  const response = await scanGateway({ ...config(), endpoint: 'http://scanner.invalid/scan' }, send)(request())
  expect(response.status).toBe(422)
  expect(send).not.toHaveBeenCalled()
})

test('fails closed when configured evidence size policy is unavailable or too small', async () => {
  const send = vi.fn()
  const unavailable = await scanGateway(config(async () => { throw new Error('policy unavailable') }), send)(request())
  const tooSmall = await scanGateway(config(async () => 1), send)(request())
  expect(unavailable.status).toBe(503)
  expect(tooSmall.status).toBe(422)
  expect(send).not.toHaveBeenCalled()
})
