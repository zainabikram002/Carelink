import { describe, expect, it, vi } from 'vitest'
import type { GetClient } from '../src/data/supabase/client'
import { supabaseDoctorEnrollment } from '../src/data/supabase/a-enrollment'
import type { DoctorEvidenceInput } from '../src/data/supabase/a-enrollment'
import type { EnrollmentService } from '../src/areas/doctor/backend/onboarding-port'

const enrollmentId = '00000000-0000-4000-8000-000000000002'

function fixture(site: 'portal' | 'admin' = 'portal') {
  const invoke = vi.fn()
  const client = (() => ({ functions: { invoke } })) as unknown as GetClient
  return { api: supabaseDoctorEnrollment(client, site), invoke }
}

function input(): DoctorEvidenceInput {
  return {
    registrationNumber: 'PMDC/1234', fullName: 'Dr Fictional',
    qualification: 'MBBS', specialty: 'General Medicine', yearsExperience: 4,
    workplace: 'independent', verificationConsent: true,
    documents: {
      photo: new File(['photo'], 'doctor.png', { type: 'image/png' }),
      licence: new File(['licence'], 'licence.pdf', { type: 'application/pdf' }),
      degree: new File(['degree'], 'degree.pdf', { type: 'application/pdf' }),
    },
  }
}

describe('A doctor enrollment adapter', () => {
  it('creates an email-confirmation-only Auth identity without a phone field', async () => {
    const signUp = vi.fn().mockResolvedValue({ data: { user: { id: enrollmentId, email_confirmed_at: null }, session: null }, error: null })
    const getSession = vi.fn().mockResolvedValue({ data: { session: null }, error: null })
    const client = (() => ({ auth: { signUp, getSession } })) as unknown as GetClient
    const api = supabaseDoctorEnrollment(client, 'portal')
    await expect(api.signUp('doctor@example.invalid', 'long-password-123', 'https://portal.invalid'))
      .resolves.toEqual({ confirmationRequired: true })
    expect(signUp).toHaveBeenCalledWith({ email: 'doctor@example.invalid', password: 'long-password-123',
      options: { emailRedirectTo: 'https://portal.invalid/signup/doctor' } })
    expect(JSON.stringify(signUp.mock.calls[0])).not.toContain('phone')
  })

  it('refuses account creation with an existing session or when email confirmation is disabled', async () => {
    const signUp = vi.fn().mockResolvedValue({ data: { user: { id: enrollmentId }, session: { access_token: 'synthetic' } }, error: null })
    const signOut = vi.fn().mockResolvedValue({ error: null })
    const getSession = vi.fn().mockResolvedValue({ data: { session: null }, error: null })
    const client = (() => ({ auth: { signUp, signOut, getSession } })) as unknown as GetClient
    const api = supabaseDoctorEnrollment(client, 'portal')
    await expect(api.signUp('doctor@example.invalid', 'long-password-123', 'https://portal.invalid')).rejects.toMatchObject({code:'FORBIDDEN'})
    expect(signOut).toHaveBeenCalledWith({scope:'local'})
    getSession.mockResolvedValueOnce({ data: { session: { access_token: 'existing' } }, error: null })
    signUp.mockClear()
    await expect(api.signUp('doctor@example.invalid', 'long-password-123', 'https://portal.invalid')).rejects.toMatchObject({code:'FORBIDDEN'})
    expect(signUp).not.toHaveBeenCalled()
  })

  it('resumes only a native signup confirmation and requires its email to be confirmed', async () => {
    const setSession = vi.fn().mockResolvedValue({ error: null })
    const getUser = vi.fn().mockResolvedValue({ data: { user: {
      id: enrollmentId, email: 'doctor@example.invalid', email_confirmed_at: '2026-12-25', is_anonymous: false,
    } }, error: null })
    const client = (() => ({ auth: { setSession, getUser } })) as unknown as GetClient
    const api = supabaseDoctorEnrollment(client, 'portal')
    await expect(api.resumeEmailConfirmation('#type=signup&access_token=synthetic-access&refresh_token=synthetic-refresh'))
      .resolves.toEqual({ confirmed: true })
    expect(setSession).toHaveBeenCalledWith({ access_token: 'synthetic-access', refresh_token: 'synthetic-refresh' })
    await expect(api.resumeEmailConfirmation('#type=recovery&access_token=a&refresh_token=b'))
      .rejects.toMatchObject({code:'UNAUTHENTICATED'})
  })

  it('stages multipart evidence through the Portal Edge Function without credentials', async () => {
    const { api, invoke } = fixture()
    const cPort: EnrollmentService = api
    expect(cPort).toBe(api)
    await expect(api.stage(input())).rejects.toMatchObject({code:'FORBIDDEN'})
    invoke.mockResolvedValueOnce({data:{identity:{userId:enrollmentId, loginId:enrollmentId,
      email:'test@carelink.invalid',phone:null,phoneVerified:false},emailOnlyEnabled:true,hospitals:[],consentVersion:'v7'}})
    await api.getContext()
    invoke.mockClear()
    invoke.mockResolvedValue({ data: { enrollmentId }, error: null })
    await expect(api.stage(input())).resolves.toEqual({ enrollmentId })
    expect(invoke).toHaveBeenCalledOnce()
    const [name, options] = invoke.mock.calls[0] as [string, { body: FormData }]
    expect(name).toBe('a-doctor-enrollment')
    expect(options.body.get('professionalNumber')).toBe('PMDC/1234')
    expect(options.body.get('consentVersion')).toBe('v7')
    expect(options.body.get('photo')).toBeInstanceOf(File)
    expect(options.body.get('licence')).toBeInstanceOf(File)
    expect(options.body.get('degree')).toBeInstanceOf(File)
    expect([...options.body.keys()]).not.toContain('password')
    expect([...options.body.keys()]).not.toContain('email')
    expect([...options.body.keys()]).not.toContain('phone')
  })

  it('completes only the staged receipt and returns pending review status', async () => {
    const { api, invoke } = fixture()
    invoke.mockResolvedValue({ data: { licenceStatus: 'pending', affiliationStatus: 'not_requested' }, error: null })
    await expect(api.complete({ enrollmentId, qualification: 'MBBS', specialty: 'General Medicine',
      yearsExperience: 4, verificationConsent: true, workplace: 'independent' }))
      .resolves.toEqual({ licenceStatus: 'pending', affiliationStatus: 'not_requested' })
    const [name, options] = invoke.mock.calls[0] as [string, { body: Record<string, unknown> }]
    expect(name).toBe('a-doctor-enrollment')
    expect(options.body).toMatchObject({ enrollmentId, verificationConsent: true, workplace: 'independent' })
    expect(options.body).not.toHaveProperty('documents')
    expect(options.body).not.toHaveProperty('password')
  })

  it('refuses Admin site enrollment before invoking an Edge Function', async () => {
    const { api, invoke } = fixture('admin')
    await expect(api.stage(input())).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(api.complete({ enrollmentId, qualification: 'MBBS', specialty: 'General Medicine',
      yearsExperience: 4, verificationConsent: true, workplace: 'independent' }))
      .rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect(invoke).not.toHaveBeenCalled()
  })
})

it('continues only a matching confirmed Portal Auth identity without creating a role',async()=>{
  const identity={userId:enrollmentId,loginId:enrollmentId,email:'test@carelink.invalid',phone:null,phoneVerified:false}
  const context={identity,emailOnlyEnabled:true,hospitals:[],consentVersion:'v7'}
  const invoke=vi.fn().mockResolvedValue({data:context})
  const getUser=vi.fn().mockResolvedValue({data:{user:{id:identity.userId,email:identity.email,
    phone:null,email_confirmed_at:'2026-01-01',phone_confirmed_at:null}}})
  const client=(()=>({auth:{getUser},functions:{invoke}})) as unknown as GetClient
  const api=supabaseDoctorEnrollment(client,'portal')
  await expect(api.continueConfirmed()).resolves.toEqual(context)
  invoke.mockResolvedValueOnce({data:{...context,identity:{...identity,userId:'00000000-0000-4000-8000-000000000003'}}})
  await expect(api.continueConfirmed()).rejects.toMatchObject({code:'FORBIDDEN'})
  await expect(api.stage(input())).rejects.toMatchObject({code:'FORBIDDEN'})
  expect(invoke).toHaveBeenCalledTimes(2)
})
