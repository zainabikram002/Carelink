import type { ModuleD } from '../../contract/api'
import type { Request } from '../../contract/types'
import { ApiError } from '../../contract/errors'
import { createSharedDoctorProfilePort } from '../../areas/doctor/backend/shared-profile-port'
import type { WorkplaceRequest } from '../../areas/doctor/onboarding'
import { api } from '../index'
import { createFixtures } from './fixtures'

// A receipt is for display only. A and D remain the authorities for privileges.
const receipts = new Map<string, Map<string, WorkplaceRequest>>()

export function demoProfile(userId: string) {
  const f = createFixtures()
  const doctor = f.doctors.find(d => d.userId === userId)
  const account = f.accounts.find(a => a.role === 'doctor' && a.userId === userId)
  if (!doctor || !account) throw new ApiError('FORBIDDEN')
  const hospitals = f.hospitals.filter(h => h.status === 'approved')
  const rows = receipts.get(userId) ?? new Map<string, WorkplaceRequest>()
  if (!receipts.has(userId)) {
    for (const a of f.affiliations.filter(a => a.doctorId === doctor.id)) {
      const hospital = hospitals.find(h => h.id === a.hospitalId)
      if (hospital) rows.set(a.id, { id: a.id, workplaceId: hospital.id, kind: 'affiliation',
        locationName: hospital.name, status: a.status })
    }
    if (doctor.id === f.clinic.doctorId && f.clinic.status === 'approved') rows.set(f.clinic.id, { id: f.clinic.id, kind: 'clinic',
      workplaceId: f.clinic.id, locationName: f.clinic.name, status: f.clinic.status })
    receipts.set(userId, rows)
  }
  async function check() {
    const actor = (await api.auth.getSession())?.active
    if (!actor || actor.role !== 'doctor' || actor.accountStatus !== 'active' ||
        actor.userId !== userId || !import.meta.env.DEV) throw new ApiError('FORBIDDEN')
  }
  async function submit(call: () => Promise<Request>, entry?: Omit<WorkplaceRequest, 'status' | 'id'>) {
    await check()
    const result = await call()
    await check()
    const item = entry ?? rows.get(result.id)
    if (!item || !result.id) throw new ApiError('FORBIDDEN')
    rows.set(result.id, { ...item, ...result })
    return result
  }
  const d = api.affiliations
  const actions: ModuleD['affiliations'] = {
    ...d,
    submitAffiliationRequest: (id, info) => submit(() => d.submitAffiliationRequest(id, info),
      { kind: 'affiliation', workplaceId: id, locationName: hospitals.find(h => h.id === id)?.name ?? 'Hospital' }),
    submitClinicApplication: info => submit(() => d.submitClinicApplication(info),
      { kind: 'clinic', locationName: String(info.name) }),
    withdrawRequest: (kind, id) => submit(() => d.withdrawRequest(kind, id)),
    acceptHospitalInvite: id => submit(() => d.acceptHospitalInvite(id)),
    respondAffiliationInfo: (id, info) => submit(() => d.respondAffiliationInfo(id, info)),
  }
  return createSharedDoctorProfilePort(actions, {
    async getProfile() {
      await check()
      return { fullName: doctor.name, email: account.email, phone: 'Not supplied',
        qualification: 'Demo qualification', specialty: doctor.id === f.samira.id ? 'Orthopaedics' : 'Not supplied',
        yearsExperience: 0, licenceStatus: doctor.licence, accountActive: true, requests: [...rows.values()] }
    },
    async listHospitals() { await check(); return hospitals.map(({ id, name }) => ({ id, name })) },
  })
}
