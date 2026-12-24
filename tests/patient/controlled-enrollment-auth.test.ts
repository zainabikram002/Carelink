import { describe, expect, it, vi } from 'vitest'
import { controlledPatientEnrollment } from '../../src/data/supabase/controlled-patient-enrollment'
import { recoverySessionFromFragment } from '../../src/data/controlled-recovery-url'
import type { AdultPatientEnrollment } from '../../src/data/supabase/a-patient-continuation'
import type { GetClient } from '../../src/data/supabase/client'

const allowed = '39000000-0000-4000-8000-000000000001'
const other = '39000000-0000-4000-8000-000000000002'
const user = { id: allowed, email: 'fictional@example.invalid', email_confirmed_at: '2026-12-24', phone: null, phone_confirmed_at: null, is_anonymous: false }
const fragment = '#access_token=synthetic-access&refresh_token=synthetic-refresh&type=recovery'
const receipt = { patientId: other, carelinkId: 'CL-ABCD-2345' }
const input: AdultPatientEnrollment = {
  fullName: 'Fictional Adult', dateOfBirth: '1990-01-01', gender: 'female', identityType: 'passport',
  identityNumber: 'DEMO001', phone: '+923000000071', address: 'Synthetic address',
  emergencyContact: { name: 'Fictional contact', relation: 'Sibling', phone: '+923000000072' },
  consents: { terms: true, privacy: true, emergency: true },
  consentVersions: { terms: 'demo-terms-v2', privacy: 'demo-privacy-v3', emergency: 'demo-emergency-v1' },
}
function fixture(id = allowed) {
  const auth = {
    resetPasswordForEmail: vi.fn(async () => ({ error: null })),
    setSession: vi.fn(async () => ({ error: null })),
    getUser: vi.fn(async () => ({ data: { user }, error: null })),
    updateUser: vi.fn(async () => ({ error: null })),
    signInWithPassword: vi.fn(async () => ({ error: null })),
    signOut: vi.fn(async () => ({ error: null })),
  }
  const invoke = vi.fn(async () => ({ data: receipt, error: null }))
  const client = (() => ({ auth, functions: { invoke } })) as unknown as GetClient
  return { auth, invoke, enrollment: controlledPatientEnrollment(client, id) }
}

describe('Controlled patient enrollment authentication', () => {
  it('requests native recovery targeting just the existing Portal registration route', async () => {
    const { auth, enrollment } = fixture()
    await enrollment.requestRecovery('fictional@example.invalid', 'https://portal.example')
    expect(auth.resetPasswordForEmail).toHaveBeenCalledExactlyOnceWith('fictional@example.invalid', { redirectTo: 'https://portal.example/signup/patient' })
    expect(auth.setSession).not.toHaveBeenCalled()
    expect(await enrollment.getIdentity()).toBeNull()
  })
  it('does not consume invite, magic link, malformed or missing recovery credentials', async () => {
    expect(recoverySessionFromFragment('#type=invite&access_token=x&refresh_token=y')).toBeNull()
    expect(recoverySessionFromFragment('#type=recovery&access_token=x')).toBeNull()
    const { auth, enrollment } = fixture()
    await expect(enrollment.resumeRecovery('#type=magiclink&access_token=x&refresh_token=y')).rejects.toThrow()
    expect(auth.setSession).not.toHaveBeenCalled()
  })
  it('establishes the exact recovered email-only identity, sets password and enrolls through the existing Edge with cleanup', async () => {
    const { auth, invoke, enrollment } = fixture()
    expect(await enrollment.enroll(other, input)).toEqual({ code: 'REGISTRATION_UNAVAILABLE' })
    await enrollment.resumeRecovery(fragment)
    expect(auth.setSession).toHaveBeenCalledExactlyOnceWith({ access_token: 'synthetic-access', refresh_token: 'synthetic-refresh' })
    expect(await enrollment.getIdentity()).toBeNull()
    await enrollment.setPassword('A-unique-fixture-password')
    expect(auth.updateUser).toHaveBeenCalledExactlyOnceWith({ password: 'A-unique-fixture-password' })
    expect(await enrollment.getIdentity()).toBe(allowed)
    expect(await enrollment.enroll(other, input)).toEqual(receipt)
    expect(invoke).toHaveBeenCalledExactlyOnceWith('a-patient-enrollment', { method: 'POST', headers: { 'Idempotency-Key': other }, body: input })
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(await enrollment.getIdentity()).toBeNull()
    expect(await enrollment.enroll(other, input)).toEqual({ code: 'REGISTRATION_UNAVAILABLE' })
    expect(invoke).toHaveBeenCalledTimes(1)
  })
  it.each([{ id: other }, { email_confirmed_at: null }, { is_anonymous: true }])('rejects ineligible recovered identities: %s', async changes => {
    const { auth, invoke, enrollment } = fixture()
    auth.getUser.mockResolvedValue({ data: { user: { ...user, ...changes } } as never, error: null })
    await expect(enrollment.resumeRecovery(fragment)).rejects.toThrow()
    await expect(enrollment.setPassword('A-unique-fixture-password')).rejects.toThrow()
    expect(auth.updateUser).not.toHaveBeenCalled()
    expect(invoke).not.toHaveBeenCalled()
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })
  it('rejects an expired or invalid native recovery session without updating any password', async () => {
    const { auth, enrollment } = fixture()
    auth.setSession.mockResolvedValueOnce({ error: new Error('expired') } as never)
    await expect(enrollment.resumeRecovery(fragment)).rejects.toThrow()
    await expect(enrollment.setPassword('A-unique-fixture-password')).rejects.toThrow()
    expect(auth.updateUser).not.toHaveBeenCalled()
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })
  it('rejects passwords shorter than the existing 10-character minimum', async () => {
    const { auth, enrollment } = fixture()
    await enrollment.resumeRecovery(fragment)
    await expect(enrollment.setPassword('short')).rejects.toThrow()
    expect(auth.updateUser).not.toHaveBeenCalled()
  })
  it('rejects password changes without verified recovery, even after password sign in', async () => {
    const { auth, enrollment } = fixture()
    await enrollment.signIn(user.email, 'existing-password')
    expect(await enrollment.getIdentity()).toBe(allowed)
    await expect(enrollment.setPassword('A-unique-fixture-password')).rejects.toThrow()
    expect(auth.updateUser).not.toHaveBeenCalled()
  })
  it('rejects a wrong UUID on independent password sign in', async () => {
    const { auth, enrollment } = fixture()
    auth.getUser.mockResolvedValue({ data: { user: { ...user, id: other } }, error: null })
    await expect(enrollment.signIn(user.email, 'existing-password')).rejects.toThrow()
    expect(await enrollment.getIdentity()).toBeNull()
  })
  it('preserves an authenticated session for a retry after a server rejection', async () => {
    const { auth, invoke, enrollment } = fixture()
    await enrollment.signIn(user.email, 'existing-password')
    auth.signOut.mockClear()
    invoke.mockResolvedValueOnce({ data: { code: 'CONSENT_POLICY_CHANGED' }, error: null } as never)
    expect(await enrollment.enroll(other, input)).toEqual({ code: 'REGISTRATION_UNAVAILABLE' })
    expect(await enrollment.getIdentity()).toBe(allowed)
    expect(auth.signOut).not.toHaveBeenCalled()
    await enrollment.close()
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })
  it('cleans up any in-flight Auth operation when the enrollment route exits', async () => {
    const { auth, enrollment } = fixture()
    let resolve!: (value: { error: null }) => void
    auth.signInWithPassword.mockImplementation(() => new Promise(r => { resolve = r }))
    const signedIn = enrollment.signIn(user.email, 'existing-password')
    await vi.waitFor(() => expect(auth.signInWithPassword).toHaveBeenCalled())
    const closed = enrollment.close()
    resolve({ error: null })
    await signedIn
    await closed
    expect(auth.signOut).toHaveBeenLastCalledWith({ scope: 'local' })
    expect(await enrollment.getIdentity()).toBeNull()
  })
  it('fails closed when the approved UUID is absent or malformed', async () => {
    const { auth, enrollment } = fixture('not-a-uuid')
    await expect(enrollment.resumeRecovery(fragment)).rejects.toThrow()
    expect(auth.setSession).not.toHaveBeenCalled()
  })
})
