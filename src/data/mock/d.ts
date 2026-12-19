import type { ModuleA, ModuleD } from '../../contract/api'
import type { Site } from '../../contract/enums'
import { ApiError } from '../../contract/errors'
import type { DActor } from '../d-types'
import { pendingD } from '../pending'
import { adminMetadata, dMock, doctorRequest, reviewClinic } from './dashboards'

// Only A's current session can select a doctor, admin or hospital.
export function mockD(auth: ModuleA['auth'], site: Site): ModuleD {
  async function actor(role: 'doctor' | 'hospital_admin' | 'main_admin'): Promise<DActor> {
    const a = (await auth.getSession())?.active
    if (!a) throw new ApiError('UNAUTHENTICATED')
    if (a.accountStatus !== 'active' || a.role !== role ||
        site !== (role === 'doctor' ? 'portal' : 'admin')) throw new ApiError('FORBIDDEN')
    return {userId:a.userId, role, hospitalId: a.role==='hospital_admin' ? a.ctxId : undefined}
  }
  const doctor = async () => (await actor('doctor')).userId
  return {
    affiliations: {
      submitAffiliationRequest: async (hospital,info) => doctorRequest(await doctor(),'submit',hospital,info),
      acceptHospitalInvite: async id => doctorRequest(await doctor(),'accept',id),
      respondAffiliationInfo: async (id,info) => doctorRequest(await doctor(),'respond',id,info),
      withdrawRequest: async (kind,id) => doctorRequest(await doctor(),kind==='clinic'?'withdrawClinic':'withdraw',id),
      submitClinicApplication: async payload => doctorRequest(await doctor(),'apply','',payload),
      async reviewClinicApplication(id,decision,note) {
        return reviewClinic(await actor('main_admin'),id,decision,note)
      },
      async inviteDoctor(hospital,email) {
        const admin=await actor('hospital_admin')
        if(admin.hospitalId!==hospital) throw new ApiError('FORBIDDEN')
        const {id,status}=await dMock.inviteDoctor(admin,email)
        return {id,status}
      },
      async reviewAffiliation(id,decision,note) {
        const {status}=await dMock.reviewAffiliation(await actor('hospital_admin'),id,decision,note)
        return {id,status}
      },
    },
    admin: site==='portal' ? {...pendingD.admin} : {
      ...pendingD.admin,
      getHospitalStats: async () => ({...await dMock.getHospitalStats(await actor('hospital_admin'))}),
      getPlatformStats: async () => ({...await dMock.getPlatformStats(await actor('main_admin'))}),
      getEmergencyFeed: async () => adminMetadata(await actor('main_admin')).then(m=>m.events),
      listActivity: async () => adminMetadata(await actor('main_admin')).then(m=>m.activity),
    },
  }
}
