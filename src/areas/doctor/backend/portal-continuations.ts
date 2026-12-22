// Concrete A/B/C composition for the reviewed Portal continuation.
// Never import this from the Admin application, and do not mount until A/B
// verify their SQL and Edge gates. No additional Supabase client is created.
import { api, site, doctorEnrollment, emergencyAccess, emergencyReads,
  createDoctorEmergencyActions } from '../../../data'
import { prepareConfirmedDoctorEnrollment } from './confirmed-enrollment'
import { createIntegratedEmergencyPort } from './integrated-emergency-port'

export async function preparePortalDoctorEnrollment() {
  if(site!=='portal'||!doctorEnrollment)throw Error('REGISTRATION_CONTEXT_UNAVAILABLE')
  return prepareConfirmedDoctorEnrollment(doctorEnrollment)
}

export function preparePortalEmergency(userId:string,workplaceId:string,
  requestPassword:()=>Promise<string|null>) {
  if(site!=='portal'||!emergencyAccess||!emergencyReads)throw Error('Emergency access unavailable')
  const emergency=emergencyAccess
  return createIntegratedEmergencyPort({
    auth:api.auth,actions:createDoctorEmergencyActions(requestPassword),state:emergencyAccess.state,
    reads:emergencyReads,userId,workplaceId,
    matchCareLinkId:(id,phone)=>emergency.matchCareLinkId(id,phone),
    recover:(sessionId)=>emergency.recover(sessionId,workplaceId),
  })
}
