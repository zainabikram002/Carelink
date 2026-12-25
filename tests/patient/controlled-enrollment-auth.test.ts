import { describe, expect, it, vi } from 'vitest'
import { controlledPatientEnrollment } from '../../src/data/supabase/controlled-patient-enrollment'
import { recoverySessionFromFragment, signupSessionFromFragment } from '../../src/data/controlled-recovery-url'
import type { AdultPatientEnrollment } from '../../src/data/supabase/a-patient-continuation'
import type { GetClient } from '../../src/data/supabase/client'

const id = '39000000-0000-4000-8000-000000000001'
const patientId = '39000000-0000-4000-8000-000000000002'
const phone = '+923000000071'
const signupFragment = '#access_token=synthetic-access&refresh_token=synthetic-refresh&type=signup'
const recoveryFragment = '#access_token=synthetic-access&refresh_token=synthetic-refresh&type=recovery'
const receipt = { patientId, carelinkId: 'CL-ABCD-2345' }
const input: AdultPatientEnrollment = {
  fullName: 'Fictional Adult', dateOfBirth: '1990-01-01', gender: 'female', identityType: 'passport',
  identityNumber: 'DEMO001', phone, address: 'Synthetic address',
  emergencyContact: { name: 'Fictional contact', relation: 'Sibling', phone: '+923000000072' },
  consents: { terms: true, privacy: true, emergency: true },
  consentVersions: { terms: 'demo-terms-v2', privacy: 'demo-privacy-v3', emergency: 'demo-emergency-v1' },
}

function fixture() {
  let currentUser: Record<string, unknown> = {
    id, email: 'fictional@example.invalid', email_confirmed_at: null,
    phone: null, phone_confirmed_at: null, is_anonymous: false,
  }
  const auth = {
    signUp: vi.fn(async () => ({ data: { user: currentUser, session: null }, error: null })),
    resetPasswordForEmail: vi.fn(async () => ({ error: null })),
    setSession: vi.fn(async () => {
      currentUser = { ...currentUser, email_confirmed_at: '2026-12-24T00:00:00Z' }
      return { error: null }
    }),
    getUser: vi.fn(async () => ({ data: { user: currentUser }, error: null })),
    updateUser: vi.fn(async (update: Record<string, unknown>) => {
      currentUser = { ...currentUser, ...update }
      return { data: { user: currentUser }, error: null }
    }),
    verifyOtp: vi.fn(async ({ phone: verifiedPhone }: { phone: string }) => {
      currentUser = { ...currentUser, phone: verifiedPhone, phone_confirmed_at: '2026-12-24T00:01:00Z' }
      return { error: null }
    }),
    signInWithPassword: vi.fn(async () => ({ error: null })),
    signOut: vi.fn(async () => ({ error: null })),
  }
  const invoke = vi.fn(async () => ({ data: receipt, error: null }))
  const client = (() => ({ auth, functions: { invoke } })) as unknown as GetClient
  return { auth, invoke, enrollment: controlledPatientEnrollment(client) }
}

describe('public patient signup authentication', () => {
  it('accepts only native signup confirmation callbacks and keeps recovery separate', () => {
    expect(signupSessionFromFragment(signupFragment)).toEqual({ access_token: 'synthetic-access', refresh_token: 'synthetic-refresh' })
    expect(signupSessionFromFragment(recoveryFragment)).toBeNull()
    expect(recoverySessionFromFragment(signupFragment)).toBeNull()
    expect(recoverySessionFromFragment(recoveryFragment)).toEqual({ access_token: 'synthetic-access', refresh_token: 'synthetic-refresh' })
  })

  it('creates an Auth identity with email confirmation required and no CareLink enrollment call', async () => {
    const { auth, invoke, enrollment } = fixture()
    await expect(enrollment.signUp('Fictional@Example.invalid', 'A-unique-fixture-password', 'https://portal.example'))
      .resolves.toEqual({ confirmationRequired: true })
    expect(auth.signUp).toHaveBeenCalledExactlyOnceWith({
      email: 'fictional@example.invalid', password: 'A-unique-fixture-password',
      options: { emailRedirectTo: 'https://portal.example/signup/patient' },
    })
    expect(await enrollment.getIdentity()).toBeNull()
    expect(invoke).not.toHaveBeenCalled()
  })

  it('rejects projects where Supabase email confirmation is disabled', async () => {
    const { auth, enrollment } = fixture()
    auth.signUp.mockResolvedValueOnce({ data: { user: {} as never, session: {} as never }, error: null })
    await expect(enrollment.signUp('fictional@example.invalid', 'A-unique-fixture-password', 'https://portal.example')).rejects.toThrow(/Email confirmation/)
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('requires confirmed email, then confirmed phone OTP before calling transactional enrollment', async () => {
    const { auth, invoke, enrollment } = fixture()
    await enrollment.signUp('fictional@example.invalid', 'A-unique-fixture-password', 'https://portal.example')
    expect(await enrollment.enroll(patientId, input)).toEqual({ code: 'REGISTRATION_NOT_CONFIRMED' })
    await enrollment.resumeEmailConfirmation(signupFragment)
    expect(await enrollment.getIdentity()).toBeNull()
    await enrollment.requestPhoneChange(phone)
    expect(auth.updateUser).toHaveBeenCalledWith({ phone })
    expect(await enrollment.getIdentity()).toBeNull()
    await enrollment.verifyPhoneChange(phone, '123456')
    expect(auth.verifyOtp).toHaveBeenCalledWith({ phone, token: '123456', type: 'phone_change' })
    expect(await enrollment.getIdentity()).toBe(id)
    expect(await enrollment.enroll(patientId, input)).toEqual(receipt)
    expect(invoke).toHaveBeenCalledExactlyOnceWith('a-patient-enrollment', {
      method: 'POST', headers: { 'Idempotency-Key': patientId }, body: input,
    })
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('rejects invalid phone/code, email-unconfirmed callbacks, and OTP errors without enrollment', async () => {
    const { auth, invoke, enrollment } = fixture()
    await expect(enrollment.requestPhoneChange('123')).rejects.toThrow()
    await expect(enrollment.resumeEmailConfirmation('#type=signup&access_token=x')).rejects.toThrow()
    await enrollment.resumeEmailConfirmation(signupFragment)
    await expect(enrollment.verifyPhoneChange(phone, 'abc')).rejects.toThrow()
    auth.verifyOtp.mockResolvedValueOnce({ error: new Error('invalid or expired') } as never)
    await expect(enrollment.verifyPhoneChange(phone, '123456')).rejects.toThrow()
    expect(invoke).not.toHaveBeenCalled()
  })

  it('sends password recovery without revealing account existence and accepts only recovery tokens', async () => {
    const { auth, enrollment } = fixture()
    await enrollment.requestRecovery('fictional@example.invalid', 'https://portal.example')
    expect(auth.resetPasswordForEmail).toHaveBeenCalledExactlyOnceWith('fictional@example.invalid', {
      redirectTo: 'https://portal.example/signup/patient',
    })
    await expect(enrollment.resumeRecovery(signupFragment)).rejects.toThrow()
    await enrollment.resumeRecovery(recoveryFragment)
    await enrollment.setPassword('A-new-fixture-password')
    expect(auth.updateUser).toHaveBeenCalledWith({ password: 'A-new-fixture-password' })
  })
})

it('refuses an account replacement between verification and the final enrollment call', async () => {
  const { auth, enrollment, invoke } = fixture()
  await enrollment.resumeEmailConfirmation(signupFragment)
  await enrollment.requestPhoneChange(phone)
  await enrollment.verifyPhoneChange(phone, '123456')
  const confirmed = await auth.getUser()
  auth.getUser.mockResolvedValueOnce(confirmed).mockResolvedValueOnce({
    data: { user: { ...confirmed.data.user, id: patientId } }, error: null,
  })
  expect(await enrollment.enroll(patientId, input)).toEqual({ code: 'REGISTRATION_NOT_CONFIRMED' })
  expect(invoke).not.toHaveBeenCalled()
})
