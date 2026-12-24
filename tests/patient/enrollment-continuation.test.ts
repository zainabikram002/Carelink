import { describe, expect, it, vi } from 'vitest'
import type { GetClient } from '../../src/data/supabase/client'
import { patientContinuation, patientEnrollmentIdentity, type AdultPatientEnrollment } from '../../src/data/supabase/a-patient-continuation'

const requestId = '39000000-0000-4000-8000-000000000001'
const result = { patientId: '39000000-0000-4000-8000-000000000002', carelinkId: 'CL-ABCD-2345' }
const input: AdultPatientEnrollment = {
  fullName: 'Fictional Adult', dateOfBirth: '1990-01-01', gender: 'female',
  identityType: 'cnic', identityNumber: '1234512345671', phone: '+923000000071',
  address: 'Synthetic address', emergencyContact: { name: 'Fictional Contact', relation: 'Sibling', phone: '+923000000072' },
  consents: { terms: true, privacy: true, emergency: true },
  consentVersions: { terms: 'demo-terms-v2', privacy: 'demo-privacy-v3', emergency: 'demo-emergency-v1' },
}

function fixture(site: 'portal' | 'admin' = 'portal') {
  const user = { id: '00000000-0000-4000-8000-000400000001', email: 'fixture@carelink.invalid', phone: input.phone,
    email_confirmed_at: '2026-12-22', phone_confirmed_at: '2026-12-22' }
  const getUser = vi.fn().mockResolvedValue({ data: { user }, error: null })
  const invoke = vi.fn().mockResolvedValue({ data: result, error: null })
  const client = (() => ({ auth: { getUser }, functions: { invoke } })) as unknown as GetClient
  return { call: patientContinuation(client, site, user.id), user, getUser, invoke }
}

describe('Patient enrollment continuation', () => {
  it('forwards the identical request UUID on explicit retries and only the approved fields', async () => {
    const { call, invoke } = fixture()
    const extra = { ...input, password: 'not-sent', email: 'not-sent', ownerId: 'not-sent' }
    expect(await call(requestId, extra)).toEqual(result)
    expect(await call(requestId, extra)).toEqual(result)
    expect(invoke).toHaveBeenCalledTimes(2)
    for (const [name, options] of invoke.mock.calls) {
      expect(name).toBe('a-patient-enrollment')
      expect(options).toEqual({ method: 'POST', headers: { 'Idempotency-Key': requestId }, body: input })
    }
  })
  it('allows the configured email-only identity through to the Edge while rejecting an unconfirmed email and mismatched phone', async () => {
    const emailOnly = fixture()
    emailOnly.getUser.mockResolvedValueOnce({ data: { user: { ...emailOnly.user, phone: null, phone_confirmed_at: null } }, error: null })
    expect(await emailOnly.call(requestId, input)).toEqual(result)
    expect(emailOnly.invoke).toHaveBeenCalledExactlyOnceWith('a-patient-enrollment', {
      method: 'POST', headers: { 'Idempotency-Key': requestId }, body: input,
    })

    const { call, getUser, invoke, user } = fixture()
    getUser.mockResolvedValueOnce({ data: { user: { ...user, email_confirmed_at: null, phone_confirmed_at: null } }, error: null })
    expect(await call(requestId, input)).toEqual({ code: 'REGISTRATION_NOT_CONFIRMED' })
    expect(await call(requestId, { ...input, phone: '+923000000099' })).toEqual({ code: 'REGISTRATION_NOT_CONFIRMED' })
    expect(invoke).not.toHaveBeenCalled()
  })
  it('does not send any enrollment request from Admin or with an invalid request ID', async () => {
    const admin = fixture('admin')
    expect(await admin.call(requestId, input)).toEqual({ code: 'REGISTRATION_UNAVAILABLE' })
    expect(admin.getUser).not.toHaveBeenCalled()
    const portal = fixture()
    expect(await portal.call('invalid', input)).toEqual({ code: 'VALIDATION_FAILED' })
    expect(portal.invoke).not.toHaveBeenCalled()
  })
  it('rejects malformed responses and preserves known conflict responses', async () => {
    const { call, invoke } = fixture()
    invoke.mockResolvedValueOnce({ data: { patientId: result.patientId }, error: null })
    expect(await call(requestId, input)).toEqual({ code: 'REGISTRATION_UNAVAILABLE' })
    invoke.mockResolvedValueOnce({ error: { context: new Response(JSON.stringify({ code: 'IDEMPOTENCY_CONFLICT' })) } })
    expect(await call(requestId, input)).toEqual({ code: 'IDEMPOTENCY_CONFLICT' })
  })
  it('returns only a confirmed Portal Auth identity for restricted UI admission', async () => {
    const portal = fixture()
    expect(await patientEnrollmentIdentity((() => ({ auth: { getUser: portal.getUser } })) as unknown as GetClient, 'portal')())
      .toBe(portal.user.id)
    portal.getUser.mockResolvedValueOnce({ data: { user: { ...portal.user, phone_confirmed_at: null } }, error: null })
    expect(await patientEnrollmentIdentity((() => ({ auth: { getUser: portal.getUser } })) as unknown as GetClient, 'portal')())
      .toBeNull()
    expect(await patientEnrollmentIdentity((() => ({ auth: { getUser: portal.getUser } })) as unknown as GetClient, 'admin')())
      .toBeNull()
  })
  it('keeps the continuation restricted to the configured fictional Auth UUID', async () => {
    const allowed = fixture()
    expect(await allowed.call(requestId, input)).toEqual(result)
    const denied = fixture()
    const restricted = patientContinuation((() => ({ auth: { getUser: denied.getUser }, functions: { invoke: denied.invoke } })) as unknown as GetClient,
      'portal', '00000000-0000-4000-8000-000400000099')
    expect(await restricted(requestId, input)).toEqual({ code: 'REGISTRATION_UNAVAILABLE' })
    expect(denied.invoke).not.toHaveBeenCalled()
    const unconfigured = patientContinuation((() => ({ auth: { getUser: denied.getUser }, functions: { invoke: denied.invoke } })) as unknown as GetClient,
      'portal')
    expect(await unconfigured(requestId, input)).toEqual({ code: 'REGISTRATION_UNAVAILABLE' })
  })
})
