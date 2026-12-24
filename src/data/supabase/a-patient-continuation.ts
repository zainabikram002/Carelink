import { z } from 'zod'
import type { Site } from '../../contract/enums'
import type { GetClient } from './client'

export type AdultPatientEnrollment = {
  fullName: string
  dateOfBirth: string
  gender: 'female' | 'male' | 'other' | 'prefer_not_to_say'
  identityType: 'cnic' | 'passport'
  identityNumber: string
  phone: string
  address: string
  emergencyContact: { name: string; relation: string; phone: string }
  consents: { terms: true; privacy: true; emergency: true }
  consentVersions: { terms: string; privacy: string; emergency: string }
}

// This is a UI admission check for the single fictional account. The Edge
// function still authenticates and verifies the confirmed Auth identity.
export function patientEnrollmentIdentity(client: GetClient, site: Site, emailOnlyUserId?: string) {
  return async (): Promise<string | null> => {
    if (site !== 'portal') return null
    try {
      const { data, error } = await client().auth.getUser()
      const user = data.user
      const scopedEmailOnly = Boolean(emailOnlyUserId && user?.id.toLowerCase() === emailOnlyUserId.toLowerCase())
      if (error || !user || user.is_anonymous || !user.email || !user.email_confirmed_at || (!user.phone && !scopedEmailOnly) ||
          (!user.phone_confirmed_at && !scopedEmailOnly)) return null
      return user.id
    } catch { return null }
  }
}

const receipt = z.object({
  patientId: z.string().uuid(),
  carelinkId: z.string().regex(/^CL-[A-Z0-9-]{4,64}$/),
}).strict()
const denial = z.object({ code: z.enum([
  'VALIDATION_FAILED','UNAUTHENTICATED','REGISTRATION_NOT_CONFIRMED','ADULT_ENROLLMENT_REQUIRED',
  'CONSENT_POLICY_UNAVAILABLE','CONSENT_POLICY_CHANGED','RATE_LIMITED','IDEMPOTENCY_CONFLICT',
  'REGISTRATION_UNAVAILABLE',
]) })
const unavailable = { code: 'REGISTRATION_UNAVAILABLE' } as const
const consentVersionsSchema = z.object({
  terms: z.string().min(1).max(64),
  privacy: z.string().min(1).max(64),
  emergency: z.string().min(1).max(64),
}).strict()

// B owns the form and stable request UUID. Never cache identity or retry automatically.
export function patientContinuation(client: GetClient, site: Site, allowedUserId?: string) {
  return async (requestId: string, input: AdultPatientEnrollment):
    Promise<z.infer<typeof receipt> | z.infer<typeof denial>> => {
    if (site !== 'portal') return unavailable
    if (!z.string().uuid().safeParse(requestId).success) return { code: 'VALIDATION_FAILED' }
    try {
      const supabase = client()
      const auth = await supabase.auth.getUser()
      const user = auth.data.user
      if (auth.error || !user) return { code: 'UNAUTHENTICATED' }
      const scopedEmailOnly = user.id.toLowerCase() === (allowedUserId ?? '').toLowerCase()
      if (user.is_anonymous || !user.email_confirmed_at || (!user.phone_confirmed_at && !scopedEmailOnly) ||
          !user.email || (user.phone_confirmed_at ? user.phone !== input.phone : Boolean(user.phone && user.phone !== input.phone)))
        return { code: 'REGISTRATION_NOT_CONFIRMED' }
      if (!z.string().uuid().safeParse(allowedUserId).success ||
          user.id.toLowerCase() !== allowedUserId!.toLowerCase()) return unavailable
      const consentVersions = consentVersionsSchema.safeParse(input.consentVersions)
      if (!consentVersions.success) return { code: 'VALIDATION_FAILED' }
      const { fullName,dateOfBirth,gender,identityType,identityNumber,phone,address,
        emergencyContact: { name,relation,phone: contactPhone },consents: { terms,privacy,emergency } } = input
      const { data,error } = await supabase.functions.invoke('a-patient-enrollment', {
        method: 'POST', headers: { 'Idempotency-Key': requestId },
        body: { fullName,dateOfBirth,gender,identityType,identityNumber,phone,address,
          emergencyContact: { name,relation,phone: contactPhone },consents: { terms,privacy,emergency },
          consentVersions: consentVersions.data },
      })
      if (error) {
        const payload = error.context instanceof Response ? await error.context.json() : data
        return denial.safeParse(payload).data ?? unavailable
      }
      return receipt.safeParse(data).data ?? unavailable
    } catch { return unavailable }
  }
}
