import { describe, expect, it } from 'vitest'
import type { HealthProfile, PatientProfile } from '../../src/contract/types'
import { patientProfileUpdateFields, validateDateOfBirth, validateHealthProfile, validateReportDate } from '../../src/areas/patient/validation'

const base: HealthProfile = {
  bloodGroup: 'Unknown', allergies: [], chronicConditions: [], medications: [], devices: [], organDonor: false,
  emergencyContact: { name: 'Amina Yusuf', relation: 'Sister', phone: '03000000000' },
}

const patientProfile: PatientProfile = {
  id: 'patient-1', carelinkId: 'CL-1', fullName: 'Amina Yusuf', dateOfBirth: '1998-05-14',
  phone: '03000000000', email: 'amina@example.test', address: 'Lahore',
}

describe('Module B form validation', () => {
  it('omits unchanged email from profile updates while preserving other fields', () => {
    expect(patientProfileUpdateFields({ ...patientProfile, fullName: 'Amina Y.' }, patientProfile)).toEqual({
      fullName: 'Amina Y.', phone: patientProfile.phone, address: patientProfile.address,
    })
  })

  it('includes email only when the patient changed it', () => {
    expect(patientProfileUpdateFields({ ...patientProfile, email: 'new@example.test' }, patientProfile)).toEqual({
      fullName: patientProfile.fullName, phone: patientProfile.phone, address: patientProfile.address,
      email: 'new@example.test',
    })
  })

  it('rejects a future or impossible date of birth', () => {
    expect(validateDateOfBirth('2026-12-20', '2026-12-19')).toMatch(/future/)
    expect(validateDateOfBirth('2026-02-30', '2026-12-19')).toMatch(/valid/)
    expect(validateDateOfBirth('1998-05-14', '2026-12-19')).toBeNull()
  })

  it('requires a complete calendar test date without adding a PRD-unsupported future-date rule', () => {
    expect(validateReportDate('')).toMatch(/valid/)
    expect(validateReportDate('2026-02-30')).toMatch(/valid/)
    expect(validateReportDate('2026-12-20')).toBeNull()
  })

  it('allows empty optional health lists but blocks blank entries and required contact fields', () => {
    expect(validateHealthProfile(base)).toEqual([])
    expect(validateHealthProfile({ ...base,
      allergies: [{ name: ' ', severity: 'moderate', reaction: '' }],
      medications: [{ name: '', source: 'patient', details: '' }],
      chronicConditions: [' '], devices: [''],
      emergencyContact: { name: '', relation: '', phone: '' },
    })).toHaveLength(8)
  })

  it('does not require doctor-recorded medication names to be editable', () => {
    expect(validateHealthProfile({ ...base, medications: [{ name: '', source: 'doctor', details: '' }] })).toEqual([])
  })
})
