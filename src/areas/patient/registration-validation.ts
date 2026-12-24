import { z } from 'zod'
import { localDateInputValue, validateDateOfBirth } from './validation'

export function isMinorOn(date: string, today = localDateInputValue()): boolean {
  const dob = new Date(`${date}T00:00:00Z`)
  const current = new Date(`${today}T00:00:00Z`)
  let age = current.getUTCFullYear() - dob.getUTCFullYear()
  if (current.getUTCMonth() < dob.getUTCMonth() ||
      (current.getUTCMonth() === dob.getUTCMonth() && current.getUTCDate() < dob.getUTCDate())) age--
  return age < 18
}

export function patientRegistrationSchema(today = localDateInputValue(), requireCredentials = true) {
  return z.object({
    fullName: z.string().trim().min(2, 'Enter your full name.'),
    dateOfBirth: z.iso.date('Enter a valid date of birth.')
      .refine(date => !validateDateOfBirth(date, today), 'Date of birth cannot be in the future.'),
    gender: z.string().min(1, 'Choose a gender option.'),
    identityType: z.enum(['cnic', 'b_form', 'passport']),
    identityNumber: z.string().trim().min(1, 'Enter your identity number.'),
    phone: z.string().trim().regex(/^\+[1-9]\d{7,14}$/, 'Enter a phone number in E.164 format. An unverified number will not enable phone-based features.'),
    email: requireCredentials ? z.email('Enter a valid email address.') : z.string().default(''),
    password: requireCredentials ? z.string().min(10, 'Password must contain at least 10 characters.') : z.string().default(''),
    address: z.string().trim().min(4, 'Enter your address.'),
    emergencyName: z.string().trim().min(2, 'Enter an emergency contact name.'),
    emergencyRelation: z.string().trim().min(2, 'Enter the relationship.'),
    emergencyPhone: z.string().trim().regex(/^\+[1-9]\d{7,14}$/, 'Enter the emergency contact phone in E.164 format.'),
    guardianName: z.string().trim(),
    guardianRelation: z.string().trim(),
    guardianPhone: z.string().trim(),
    terms: z.literal(true),
    privacy: z.literal(true),
    emergencyConsent: z.literal(true),
  })
}

export type PatientRegistrationValues = z.infer<ReturnType<typeof patientRegistrationSchema>>

export function enrollmentRequestIdAfterPayloadChange<T>(requestId: string | null, previous: T, next: T): string | null {
  return requestId && JSON.stringify(previous) !== JSON.stringify(next) ? null : requestId
}

export function isControlledPatientEnrollmentUser(allowedUserId: string | undefined, authenticatedUserId: string | null): boolean {
  const allowed = z.uuid().safeParse(allowedUserId?.trim())
  const authenticated = z.uuid().safeParse(authenticatedUserId)
  return allowed.success && authenticated.success && allowed.data.toLowerCase() === authenticated.data.toLowerCase()
}

export function resetPatientConsentsAfterStalePolicy(values: PatientRegistrationValues): PatientRegistrationValues {
  return {
    ...values,
    terms: false as unknown as true,
    privacy: false as unknown as true,
    emergencyConsent: false as unknown as true,
  }
}

export type PatientRegistrationValidation =
  | { success: true; data: PatientRegistrationValues }
  | { success: false; errors: string[] }

export class GuardianRegistrationUnavailableError extends Error {
  constructor() {
    super('Live minor registration is unavailable until the shared signup service can verify and link a guardian account. No account was created.')
    this.name = 'GuardianRegistrationUnavailableError'
  }
}

export function assertGuardianRegistrationAvailable(mode: 'mock' | 'supabase', hasGuardian: boolean): void {
  if (hasGuardian && mode !== 'mock') throw new GuardianRegistrationUnavailableError()
}

/** Show the PRD-defined duplicate response without exposing arbitrary backend errors. */
export function patientRegistrationFailureMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : ''
  if (message.includes('An account with this identity already exists')) {
    return 'An account with this identity already exists. Sign in or recover access.'
  }
  return 'We could not complete registration. Try again.'
}

export function validatePatientRegistration(input: unknown, today = localDateInputValue(), requireCredentials = true): PatientRegistrationValidation {
  const parsed = patientRegistrationSchema(today, requireCredentials).safeParse(input)
  if (!parsed.success) return { success: false, errors: parsed.error.issues.map(issue => issue.message) }

  const minor = isMinorOn(parsed.data.dateOfBirth, today)
  if (minor && (!parsed.data.guardianName || !parsed.data.guardianRelation || !parsed.data.guardianPhone ||
      parsed.data.identityType !== 'b_form')) {
    return { success: false, errors: ['A minor needs a B-Form and guardian name, relationship and phone.'] }
  }
  if (!minor && parsed.data.identityType === 'b_form') {
    return { success: false, errors: ['B-Form registration is only for a minor.'] }
  }
  return { success: true, data: parsed.data }
}
