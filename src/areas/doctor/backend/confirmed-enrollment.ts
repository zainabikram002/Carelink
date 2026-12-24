import { createConfirmedDoctorRegistration, validConfirmedDoctorIdentity,
  type ConfirmedDoctorIdentity, type EnrollmentService } from './onboarding-port'
import type { HospitalChoice } from '../onboarding'

export type ConfirmedEnrollmentContext = {
  identity: ConfirmedDoctorIdentity
  hospitals: HospitalChoice[]
  consentVersion: string
  emailOnlyEnabled: true
}
export type ConfirmedEnrollmentService = EnrollmentService & {
  getContext(): Promise<ConfirmedEnrollmentContext>
}

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

function checked(context: ConfirmedEnrollmentContext): ConfirmedEnrollmentContext {
  if (!context || !context.identity || !validConfirmedDoctorIdentity(context.identity) ||
      !uuid.test(context.identity.loginId) || typeof context.consentVersion !== 'string' ||
      !context.consentVersion.trim() || context.consentVersion.length > 64 || context.emailOnlyEnabled !== true ||
      !Array.isArray(context.hospitals) || context.hospitals.some(h => !h ||
        typeof h.id !== 'string' || !uuid.test(h.id) || typeof h.name !== 'string' ||
        !h.name.trim() || h.name.length > 150) ||
      new Set(context.hospitals.map(h => h.id)).size !== context.hospitals.length) {
    throw new Error('REGISTRATION_CONTEXT_UNAVAILABLE')
  }
  return {identity:{...context.identity},hospitals:context.hospitals.map(h=>({id:h.id,name:h.name})),
    consentVersion:context.consentVersion,emailOnlyEnabled:true}
}

// A's confirmed bearer, not the ordinary registered-user session, supplies
// identity. This continuation is intentionally not mounted in live signup.
export async function prepareConfirmedDoctorEnrollment(service: ConfirmedEnrollmentService) {
  const snapshot = checked(await service.getContext())
  const register = createConfirmedDoctorRegistration(service,snapshot.identity,async()=>{
    const current = checked(await service.getContext())
    // A must also bind the accepted policy version and hospital to its server
    // transaction. These checks are a defensive client-side continuation.
    if(current.consentVersion!==snapshot.consentVersion ||
      snapshot.hospitals.some(h=>!current.hospitals.some(c=>h.id===c.id&&h.name===c.name))) {
      throw new Error('REGISTRATION_CONTEXT_CHANGED')
    }
    return current.identity
  },snapshot.hospitals)
  return {identity:{...snapshot.identity}, hospitals:snapshot.hospitals.map(h=>({...h})),
    consentVersion:snapshot.consentVersion,emailOnlyEnabled:true,register}
}
