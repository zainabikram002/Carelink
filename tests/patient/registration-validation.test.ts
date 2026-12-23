import { describe, expect, it } from 'vitest'
import {
  assertGuardianRegistrationAvailable, enrollmentRequestIdAfterPayloadChange, GuardianRegistrationUnavailableError, isControlledPatientEnrollmentUser, isMinorOn, patientRegistrationFailureMessage, resetPatientConsentsAfterStalePolicy, validatePatientRegistration,
} from '../../src/areas/patient/registration-validation'

const validInput = {
  fullName: 'Amina Yusuf',
  dateOfBirth: '2010-06-15',
  gender: 'female',
  identityType: 'b_form',
  identityNumber: 'B1',
  phone: '+923001234567',
  email: 'amina@example.test',
  password: 'long-demo-password',
  address: '12 Demo Road',
  emergencyName: 'Sam Yusuf',
  emergencyRelation: 'Parent',
  emergencyPhone: '+923001234568',
  guardianName: 'Sam Yusuf',
  guardianRelation: 'Parent',
  guardianPhone: '+923001234568',
  terms: true,
  privacy: true,
  emergencyConsent: true,
}

describe('patient registration validation', () => {
  it('keeps guardian registration mock-only until the approved live guardian interface exists', () => {
    expect(() => assertGuardianRegistrationAvailable('mock', true)).not.toThrow()
    expect(() => assertGuardianRegistrationAvailable('supabase', false)).not.toThrow()
    expect(() => assertGuardianRegistrationAvailable('supabase', true)).toThrow(GuardianRegistrationUnavailableError)
    expect(() => assertGuardianRegistrationAvailable('supabase', true)).toThrow(/No account was created/)
  })

  it('accepts today and past birth dates but rejects future and impossible dates', () => {
    expect(validatePatientRegistration({ ...validInput, dateOfBirth: '2026-12-19' }, '2026-12-19').success).toBe(true)
    expect(validatePatientRegistration({ ...validInput, dateOfBirth: '2000-02-29', identityType: 'cnic' }, '2026-12-19').success).toBe(true)
    expect(validatePatientRegistration({ ...validInput, dateOfBirth: '2026-12-20' }, '2026-12-19')).toMatchObject({ success: false })
    expect(validatePatientRegistration({ ...validInput, dateOfBirth: '2001-02-29' }, '2026-12-19')).toMatchObject({ success: false })
  })

  it('applies the adult boundary on the 18th birthday', () => {
    expect(isMinorOn('2008-06-16', '2026-06-15')).toBe(true)
    expect(isMinorOn('2008-06-15', '2026-06-15')).toBe(false)
    expect(validatePatientRegistration({ ...validInput, dateOfBirth: '2008-06-15', identityType: 'cnic' }, '2026-06-15').success).toBe(true)
    expect(validatePatientRegistration({ ...validInput, dateOfBirth: '2008-06-15', identityType: 'b_form' }, '2026-06-15'))
      .toMatchObject({ success: false, errors: ['B-Form registration is only for a minor.'] })
  })

  it('requires a B-Form and guardian details for a minor', () => {
    expect(validatePatientRegistration({ ...validInput, guardianName: '' }, '2026-12-19'))
      .toMatchObject({ success: false, errors: [expect.stringContaining('minor needs a B-Form')] })
    expect(validatePatientRegistration(validInput, '2026-12-19').success).toBe(true)
    expect(validatePatientRegistration({ ...validInput, identityType: 'cnic' }, '2026-12-19'))
      .toMatchObject({ success: false, errors: [expect.stringContaining('minor needs a B-Form')] })
  })

  it('requires the listed registration fields and consents without inventing an identity format', () => {
    expect(validatePatientRegistration({ ...validInput, fullName: ' ', identityNumber: '' }, '2026-12-19'))
      .toMatchObject({ success: false })
    const overseasPatient = validatePatientRegistration({
      ...validInput, dateOfBirth: '1990-01-01', identityType: 'passport', identityNumber: 'P1',
      guardianName: '', guardianRelation: '', guardianPhone: '',
    }, '2026-12-19')
    expect(overseasPatient.success).toBe(true)
    expect(validatePatientRegistration({ ...validInput, privacy: false }, '2026-12-19')).toMatchObject({ success: false })
  })

  it('validates adult continuation fields without collecting a second email or password', () => {
    const confirmedAuthInput = {
      ...validInput, dateOfBirth: '1990-01-01', identityType: 'cnic', guardianName: '', guardianRelation: '', guardianPhone: '',
      email: undefined, password: undefined,
    }
    expect(validatePatientRegistration(confirmedAuthInput, '2026-12-19', false).success).toBe(true)
    expect(validatePatientRegistration({ ...confirmedAuthInput, emergencyConsent: false }, '2026-12-19', false).success)
      .toBe(false)
  })

  it('requires the confirmed patient and emergency phones in canonical E.164 form', () => {
    expect(validatePatientRegistration({ ...validInput, dateOfBirth: '1990-01-01', identityType: 'cnic', phone: '03001234567' }, '2026-12-19').success)
      .toBe(false)
    expect(validatePatientRegistration({ ...validInput, dateOfBirth: '1990-01-01', identityType: 'cnic', emergencyPhone: '03009876543' }, '2026-12-19').success)
      .toBe(false)
  })

  it('keeps exact retries on the same request UUID and clears it when payload changes', () => {
    const requestId = '00000000-0000-4000-8000-000000000099'
    const first = { name: 'Fictional Patient', consent: true }
    expect(enrollmentRequestIdAfterPayloadChange(requestId, first, { ...first })).toBe(requestId)
    expect(enrollmentRequestIdAfterPayloadChange(requestId, first, { ...first, name: 'Updated Patient' })).toBeNull()
    expect(enrollmentRequestIdAfterPayloadChange(null, first, first)).toBeNull()
  })

  it('admits only the exact configured confirmed fictional Auth UUID', () => {
    const allowed = '00000000-0000-4000-8000-000400000001'
    expect(isControlledPatientEnrollmentUser(allowed, allowed)).toBe(true)
    expect(isControlledPatientEnrollmentUser('', allowed)).toBe(false)
    expect(isControlledPatientEnrollmentUser(allowed, '00000000-0000-4000-8000-000400000002')).toBe(false)
    expect(isControlledPatientEnrollmentUser(allowed, null)).toBe(false)
    expect(isControlledPatientEnrollmentUser('amina@example.test', allowed)).toBe(false)
  })

  it('clears each consent after stale policy rejection while preserving registration fields', () => {
    const accepted = { ...validInput, dateOfBirth: '1990-01-01', identityType: 'cnic' as const,
      terms: true as const, privacy: true as const, emergencyConsent: true as const }
    const reset = resetPatientConsentsAfterStalePolicy(accepted)
    expect(reset).toMatchObject({ fullName: accepted.fullName, identityNumber: accepted.identityNumber,
      terms: false, privacy: false, emergencyConsent: false })
    expect(enrollmentRequestIdAfterPayloadChange('00000000-0000-4000-8000-000000000099', accepted, reset)).toBeNull()
  })

  it('shows the PRD duplicate message and recovery direction without exposing other backend errors', () => {
    expect(patientRegistrationFailureMessage(new Error('B register_patient failed: An account with this identity already exists')))
      .toBe('An account with this identity already exists. Sign in or recover access.')
    expect(patientRegistrationFailureMessage(new Error('database detail or stack trace')))
      .toBe('We could not complete registration. Try again.')
  })
})
