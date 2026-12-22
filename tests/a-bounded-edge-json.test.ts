import { expect, test, vi } from 'vitest'
import { readBoundedJson } from '../supabase/functions/a-shared/bounded-json'
import { emergencyOpen } from '../supabase/functions/a-emergency-open/open'
import { doctorEvidenceViewer } from '../supabase/functions/a-doctor-evidence/viewer'

const encoder = new TextEncoder()
function streamedRequest(origin: string, chunks: Uint8Array[], headers: Record<string, string> = {}) {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      controller.close()
    },
  })
  return new Request('https://edge.invalid', {
    method: 'POST', headers: { origin, authorization: 'Bearer synthetic', 'content-type': 'application/json', ...headers },
    body, duplex: 'half',
  } as RequestInit & { duplex: 'half' })
}

test('bounded JSON counts encoded bytes, accepts split valid UTF-8, rejects malformed data', async () => {
  const raw = encoder.encode('{"message":"é"}')
  expect(await readBoundedJson(streamedRequest('https://portal.invalid', [raw.subarray(0, 13), raw.subarray(13)]), raw.length))
    .toEqual({ ok: true, value: { message: 'é' } })
  expect(await readBoundedJson(streamedRequest('https://portal.invalid', [raw]), raw.length - 1))
    .toEqual({ ok: false, status: 413 })
  expect(await readBoundedJson(streamedRequest('https://portal.invalid', [new Uint8Array([255])]), 12))
    .toEqual({ ok: false, status: 400 })
})

test('emergency route rejects oversized streamed or invalid-media requests before forwarding JWT', async () => {
  const portal = 'https://portal.invalid'
  const send = vi.fn<typeof fetch>()
  const handler = emergencyOpen('https://supabase.invalid', 'synthetic-public', portal, send)
  const chunk = encoder.encode('x'.repeat(4096))
  expect((await handler(streamedRequest(portal, [chunk, chunk, chunk], { 'content-length': '1' }))).status).toBe(413)
  expect((await handler(streamedRequest(portal, [chunk], { 'content-type': 'text/plain' }))).status).toBe(415)
  expect(send).not.toHaveBeenCalled()
})

test('evidence viewer rejects oversized bodies before authentication or signing', async () => {
  const admin = 'https://admin.invalid'
  const authenticate = vi.fn(async () => true)
  const resolvePath = vi.fn(async () => 'synthetic')
  const sign = vi.fn(async () => 'https://storage.invalid/signed')
  const confirmPath = vi.fn(async () => true)
  const handler = doctorEvidenceViewer({ admin, enabled: true }, { authenticate, resolvePath, sign, confirmPath })
  const chunk = encoder.encode('x'.repeat(1025))
  expect((await handler(streamedRequest(admin, [chunk, chunk]))).status).toBe(413)
  expect((await handler(streamedRequest(admin, [chunk], { 'content-length': '2049' }))).status).toBe(413)
  expect(authenticate).not.toHaveBeenCalled()
  expect(resolvePath).not.toHaveBeenCalled()
  expect(sign).not.toHaveBeenCalled()
  expect(confirmPath).not.toHaveBeenCalled()
})
