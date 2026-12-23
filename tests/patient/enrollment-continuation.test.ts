import { describe, expect, it, vi } from 'vitest'
import type { GetClient } from '../../src/data/supabase/client'
import { patientContinuation, type AdultPatientEnrollment } from '../../src/data/supabase/a-patient-continuation'
import { patientConsentDocuments, patientConsentVersions } from '../../src/areas/patient/consent-policy'

const requestId = '39000000-0000-4000-8000-000000000001'
const result = { patientId: '39000000-0000-4000-8000-000000000002', carelinkId: 'CL-ABCD-2345' }
const input: AdultPatientEnrollment = {
  fullName: 'Fictional Adult', dateOfBirth: '1990-01-01', gender: 'female',
  identityType: 'cnic', identityNumber: '1234512345671', phone: '+923000000071',
  address: 'Synthetic address', emergencyContact: { name: 'Fictional Contact', relation: 'Sibling', phone: '+923000000072' },
  consents: { terms: true, privacy: true, emergency: true },
  consentVersions: patientConsentVersions,
}

function fixture(site: 'portal' | 'admin' = 'portal') {
  const user = { email: 'fixture@carelink.invalid', phone: input.phone, email_confirmed_at: '2026-12-22', phone_confirmed_at: '2026-12-22' }
  const getUser = vi.fn().mockResolvedValue({ data: { user }, error: null })
  const invoke = vi.fn().mockResolvedValue({ data: result, error: null })
  const client = (() => ({ auth: { getUser }, functions: { invoke } })) as unknown as GetClient
  return { call: patientContinuation(client, site), user, getUser, invoke }
}

describe('Patient enrollment continuation', () => {
  it('binds the displayed versions and returns a stale denial without automatic retry', async () => {
    const { call, invoke } = fixture()
    invoke.mockResolvedValueOnce({ error: { context: Response.json({ code: 'CONSENT_POLICY_CHANGED' }, { status: 409 }) } })
    expect(await call(requestId, input)).toEqual({ code: 'CONSENT_POLICY_CHANGED' })
    expect(invoke).toHaveBeenCalledTimes(1)
    expect(invoke.mock.calls[0]![1].body.consentVersions).toEqual(
      Object.fromEntries(patientConsentDocuments.map(doc => [doc.type, doc.version])))
  })
  it('rejects an incomplete snapshot before Auth or Edge calls', async () => {
    const { call, getUser, invoke } = fixture()
    const consentVersions = { ...patientConsentVersions, privacy: '' }
    expect(await call(requestId, { ...input, consentVersions })).toEqual({ code: 'VALIDATION_FAILED' })
    expect(getUser).not.toHaveBeenCalled()
    expect(invoke).not.toHaveBeenCalled()
  })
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
  it('rejects unconfirmed contacts and mismatched phone before invoking the Edge', async () => {
    const { call, getUser, invoke, user } = fixture()
    getUser.mockResolvedValueOnce({ data: { user: { ...user, phone_confirmed_at: null } }, error: null })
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
})
