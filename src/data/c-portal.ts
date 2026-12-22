import { api, bookingRpc, data, mockBooking, site } from './index'
import { createHospitalSchedule } from '../areas/booking/backend/hospital'
import { createHospitalBookingUpdates } from '../areas/booking/backend/hospital-updates'
import { createBookingBackend } from '../areas/booking/backend/rpc'
import { hasClinicRegistration } from '../areas/doctor/onboarding'
import { ApiError } from '../contract/errors'
import type { Workplace } from '../contract/types'

export const appointments = data.mode === 'mock' ? mockBooking :
  bookingRpc ? createBookingBackend(bookingRpc) : undefined

// D can mount this without passing patient details or accepting a client-selected hospital.
export async function hospitalSchedule() {
  const actor = (await api.auth.getSession())?.active
  if (!actor) throw new ApiError('UNAUTHENTICATED')
  if (!appointments || actor.role !== 'hospital_admin' || actor.accountStatus !== 'active' ||
      actor.ctxType !== 'hospital' || !actor.ctxId) throw new ApiError('FORBIDDEN')
  return createHospitalSchedule(api.auth, appointments, actor.userId, actor.ctxId)
}

// Live scoped feed is a separate, additive C service. D may connect it after
// A/D approve the delivery contract and review the staged migration.
export async function hospitalBookingUpdates() {
  const actor = (await api.auth.getSession())?.active
  if (!actor) throw new ApiError('UNAUTHENTICATED')
  if (site !== 'admin' || data.mode !== 'supabase' || !bookingRpc ||
      actor.role !== 'hospital_admin' || actor.accountStatus !== 'active' ||
      actor.ctxType !== 'hospital' || !actor.ctxId) throw new ApiError('FORBIDDEN')
  return createHospitalBookingUpdates(api.auth, bookingRpc, actor.userId, actor.ctxId)
}

export async function patientIdentity(userId: string) {
  const before = (await api.auth.getSession())?.active
  if (before?.role !== 'patient' || before.userId !== userId || before.accountStatus !== 'active') throw new ApiError('FORBIDDEN')
  const { id } = await api.patient.getProfile()
  const after = (await api.auth.getSession())?.active
  if (!id || after?.role !== 'patient' || after.userId !== userId || after.accountStatus !== 'active') throw new ApiError('FORBIDDEN')
  return id
}

export type Practice = Workplace & { name: string }
export async function practiceDirectory(userId: string) {
  const active = (await api.auth.getSession())?.active
  if (active?.role !== 'doctor' || active.userId !== userId || active.accountStatus !== 'active') throw new ApiError('FORBIDDEN')
  if (!import.meta.env.DEV || data.mode !== 'mock') return null
  const { createFixtures } = await import('./mock/fixtures')
  const f = createFixtures()
  const doctor = f.doctors.find(d => d.userId === userId)
  if (!doctor) throw new ApiError('FORBIDDEN')
  const locations: Practice[] = []
  if (doctor.licence === 'approved') {
    for (const h of f.hospitals) {
      if (h.status === 'approved' && f.affiliations.some(a =>
        a.doctorId === doctor.id && a.hospitalId === h.id && a.status === 'approved')) {
        locations.push({ id: h.id, name: h.name, type: 'hospital' })
      }
    }
    if (f.clinic.doctorId === doctor.id && f.clinic.status === 'approved') {
      locations.push({ id: f.clinic.id, name: f.clinic.name, type: 'clinic' })
    }
  }
  const { demoProfile } = await import('./mock/c-profile')
  const profile = demoProfile(userId)
  const summary = await profile.getProfile()
  return { doctor, locations, profile, clinicRegistered: hasClinicRegistration(summary.requests), requests: summary.requests }
}

export async function demoHospitals() {
  if (!import.meta.env.DEV || data.mode !== 'mock') throw new ApiError('FORBIDDEN')
  const { createFixtures } = await import('./mock/fixtures')
  return createFixtures().hospitals.filter(h => h.status === 'approved').map(({ id, name }) => ({ id, name }))
}
