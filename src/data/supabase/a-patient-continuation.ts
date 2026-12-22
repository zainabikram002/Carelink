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
}

const receipt = z.object({
  patientId: z.string().uuid(),
  carelinkId: z.string().regex(/^CL-[A-Z0-9-]{4,64}$/),
}).strict()
const denial = z.object({ code: z.enum([
  'VALIDATION_FAILED', 'UNAUTHENTICATED', 'REGISTRATION_NOT_CONFIRMED', 'ADULT_ENROLLMENT_REQUIRED',
  'CONSENT_POLICY_UNAVAILABLE', 'CONSENT_POLICY_CHANGED', 'RATE_LIMITED', 'IDEMPOTENCY_CONFLICT',
  'REGISTRATION_UNAVAILABLE',
]) })
const unavailable = { code: 'REGISTRATION_UNAVAILABLE' } as const

// B owns the form and stable request UUID. Never cache identity or retry automatically.
// This copy is from the local B continuation commit. Reconcile it with A's
// authoritative e9488ba adapter when that ref is available.
export function patientContinuation(client: GetClient, site: Site) {
  return async (requestId: string, input: AdultPatientEnrollment):
    Promise<z.infer<typeof receipt> | z.infer<typeof denial>> => {
    if (site !== 'portal') return unavailable
    if (!z.string().uuid().safeParse(requestId).success) return { code: 'VALIDATION_FAILED' }
    try {
      const supabase = client()
      const auth = await supabase.auth.getUser()
      const user = auth.data.user
      if (auth.error || !user) return { code: 'UNAUTHENTICATED' }
      if (user.is_anonymous || !user.email_confirmed_at || !user.phone_confirmed_at ||
          !user.email || user.phone !== input.phone) return { code: 'REGISTRATION_NOT_CONFIRMED' }
      const { fullName, dateOfBirth, gender, identityType, identityNumber, phone, address,
        emergencyContact: { name, relation, phone: contactPhone }, consents: { terms, privacy, emergency } } = input
      const { data, error } = await supabase.functions.invoke('a-patient-enrollment', {
        method: 'POST',
        headers: { 'Idempotency-Key': requestId },
        body: { fullName, dateOfBirth, gender, identityType, identityNumber, phone, address,
          emergencyContact: { name, relation, phone: contactPhone }, consents: { terms, privacy, emergency } },
      })
      if (error) {
        const payload = error.context instanceof Response ? await error.context.json() : data
        return denial.safeParse(payload).data ?? unavailable
      }
      return receipt.safeParse(data).data ?? unavailable
    } catch {
      return unavailable
    }
  }
}
