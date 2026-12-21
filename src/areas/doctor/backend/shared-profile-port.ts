import type { ModuleD } from '../../../contract/api'
import type { DoctorProfilePort } from './onboarding-port'

export function createSharedDoctorProfilePort(api: ModuleD['affiliations'], reads: Pick<DoctorProfilePort, 'getProfile' | 'listHospitals'>): DoctorProfilePort {
  async function confirm(result: Promise<{ id: string }>) {
    if (!(await result)?.id) throw new Error('The request could not be confirmed. Refresh before retrying.')
  }
  return {
    ...reads,
    submitAffiliation: (hospitalId, department) => confirm(api.submitAffiliationRequest(hospitalId, { department: department.trim() })),
    respondAffiliation: (id, message) => confirm(api.respondAffiliationInfo(id, { message: message.trim() })),
    withdraw: (kind, id) => confirm(api.withdrawRequest(kind, id)),
    acceptInvite: id => confirm(api.acceptHospitalInvite(id)),
    submitClinic: payload => confirm(api.submitClinicApplication({ name: payload.name.trim(), address: payload.address.trim(), phone: payload.phone.trim() })),
  }
}
