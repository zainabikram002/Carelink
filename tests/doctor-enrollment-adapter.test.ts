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
    invoke.mockResolvedValue({ data: { enrollmentId }, error: null })
    await expect(api.stage(input())).resolves.toEqual({ enrollmentId })
    expect(invoke).toHaveBeenCalledOnce()
    const [name, options] = invoke.mock.calls[0] as [string, { body: FormData }]
    expect(name).toBe('a-doctor-enrollment')
    expect(options.body.get('professionalNumber')).toBe('PMDC/1234')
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
