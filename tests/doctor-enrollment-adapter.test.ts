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
    registrationNumber: 'PMDC/1234', fullName: 'Dr Fictional', phone: '+923001234567',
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
  it('stages multipart evidence through the Portal Edge Function without credentials', async () => {
    const { api, invoke } = fixture()
    const cPort: EnrollmentService = api
    expect(cPort).toBe(api)
    await expect(api.stage(input())).rejects.toMatchObject({code:'FORBIDDEN'})
    invoke.mockResolvedValueOnce({data:{identity:{userId:enrollmentId, loginId:enrollmentId,
      email:'test@carelink.invalid',phone:input().phone},hospitals:[],consentVersion:'v7'}})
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
  const identity={userId:enrollmentId,loginId:enrollmentId,email:'test@carelink.invalid',phone:input().phone}
  const context={identity,hospitals:[],consentVersion:'v7'}
  const invoke=vi.fn().mockResolvedValue({data:context})
  const getUser=vi.fn().mockResolvedValue({data:{user:{id:identity.userId,email:identity.email,
    phone:identity.phone,email_confirmed_at:'2026-01-01',phone_confirmed_at:'2026-01-01'}}})
  const client=(()=>({auth:{getUser},functions:{invoke}})) as unknown as GetClient
  const api=supabaseDoctorEnrollment(client,'portal')
  await expect(api.continueConfirmed()).resolves.toEqual(context)
  invoke.mockResolvedValueOnce({data:{...context,identity:{...identity,userId:'00000000-0000-4000-8000-000000000003'}}})
  await expect(api.continueConfirmed()).rejects.toMatchObject({code:'FORBIDDEN'})
  await expect(api.stage(input())).rejects.toMatchObject({code:'FORBIDDEN'})
  expect(invoke).toHaveBeenCalledTimes(2)
})
