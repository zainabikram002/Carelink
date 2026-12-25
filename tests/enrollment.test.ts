import { expect, test, vi } from 'vitest'
import { completeEnrollment } from '../supabase/functions/a-doctor-enrollment/complete'

const config = { url: 'https://db.invalid', portal: 'https://portal.invalid', enabled: true, emailOnlyEnabled: true,
  publicKey: 'fictional-public', serviceKey: 'fictional-private' }
const id = '00000000-0000-4000-8000-000000000001'
const payload = { enrollmentId: '00000000-0000-4000-8000-000000000002', yearsExperience: 3,
  workplace: 'independent', verificationConsent: true, qualification: 'Test', specialty: 'Test' }
function request(body: unknown, origin = config.portal) {
  return new Request(config.url, { method: 'POST', body: JSON.stringify(body),
    headers: { origin, authorization: 'Bearer h.'+btoa(JSON.stringify({session_id:id}))+'.s', 'content-type': 'application/json' } })
}

test('rejects admin origin, disabled service, sensitive fields and forged approval before dispatch', async () => {
  const send = vi.fn()
  const handler = completeEnrollment(config, send)
  expect((await handler(request(payload, 'https://admin.invalid'))).status).toBe(403)
  expect((await completeEnrollment({ ...config, enabled: false }, send)(request(payload))).status).toBe(403)
  for (const field of ['owner_id', 'password', 'licenceStatus', 'documents', 'degreePath']) {
    expect((await handler(request({ ...payload, [field]: 'invalid' }))).status).toBe(400)
  }
  expect(send).not.toHaveBeenCalled()
})

test('confirmed email alone determines the owner and only pending receipts leave the service', async () => {
  const send = vi.fn().mockResolvedValueOnce(Response.json({ id, email_confirmed_at: '2026-01-01', phone: null, phone_confirmed_at:null }))
    .mockResolvedValueOnce(Response.json({ licenceStatus: 'pending', affiliationStatus: 'not_requested', extra: 'private' }))
  const result = await completeEnrollment(config, send)(request(payload))
  expect(await result.json()).toEqual({ licenceStatus: 'pending', affiliationStatus: 'not_requested' })
  expect(send.mock.calls[0]?.[1].headers.authorization).toBe('Bearer h.'+btoa(JSON.stringify({session_id:id}))+'.s')
  expect(JSON.parse(send.mock.calls[1]?.[1].body)).toEqual({ owner_id: id, payload, p_login:id })
})

test('unverified identities and nonpending receipts fail closed', async () => {
  const send = vi.fn().mockResolvedValueOnce(Response.json({ id }))
    .mockResolvedValueOnce(Response.json({ id, email_confirmed_at: '2026-01-01', phone: null, phone_confirmed_at:null }))
    .mockResolvedValueOnce(Response.json({ licenceStatus: 'approved' }))
  const handler = completeEnrollment(config, send)
  expect((await handler(request(payload))).status).toBe(403)
  expect((await handler(request(payload))).status).toBe(409)
  expect(send).toHaveBeenCalledTimes(3)
})
