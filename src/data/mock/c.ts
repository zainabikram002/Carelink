import type { ModuleA, ModuleC } from '../../contract/api'
import { ApiError } from '../../contract/errors'
import { createBookingNotificationDemo, type DoctorNotificationPort } from '../../areas/doctor/notifications'
import { createBookingMock } from '../../areas/booking/mock'
import { createMockBookingBackend } from '../../areas/booking/backend/mock-adapter'
import type { BookingBackend } from '../../areas/booking/backend/rpc'
import type { Actor, Provider, Slot } from '../../areas/booking/contracts'
import type { Fields } from '../../contract/types'
import { createFixtures } from './fixtures'
import { AdapterPendingError, pendingC } from '../pending'

/** A must inject the SAME authenticated workspace's auth, once per workspace.
 * No global actor, no independent demo sign-in, no live fallback. */
export function createMockCWorkspace(auth?: ModuleA['auth'], clock = () => new Date()) {
  const f = createFixtures()
  const providers: Provider[] = []
  for (const a of f.affiliations) {
    const doctor = f.doctors.find(d => d.id === a.doctorId)
    const hospital = f.hospitals.find(h => h.id === a.hospitalId)
    if (!doctor || !hospital) continue
    providers.push({ doctorId: doctor.id, name: doctor.name, specialty: doctor.id === f.samira.id ? 'Orthopaedics' : 'Not specified',
      location: { kind: 'hospital', id: hospital.id, name: hospital.name },
      approved: doctor.licence === 'approved' && a.status === 'approved',
      active: hospital.status === 'approved' && f.accounts.some(a => a.userId === doctor.userId && a.role === 'doctor' && a.status === 'active') })
  }
  providers.push({ doctorId: f.samira.id, name: f.samira.name, specialty: 'Orthopaedics',
    location: { kind: 'clinic', id: f.clinic.id, name: f.clinic.name },
    approved: f.samira.licence === 'approved' && f.clinic.status === 'approved',
    active: f.accounts.some(a => a.userId === f.samira.userId && a.role === 'doctor' && a.status === 'active') })
  const store = createBookingMock({ providers, slots: f.slots.map(s => ({
    id: s.id, doctorId: s.doctorId, locationId: s.ctx.id, startsAt: s.startsAt, endsAt: s.endsAt,
  })) }, clock)
  async function actor(): Promise<Actor> {
    const session = await auth?.getSession()
    if (!session || !Number.isFinite(Date.parse(session.expiresAt)) || Date.parse(session.expiresAt) <= clock().getTime()) throw new ApiError('UNAUTHENTICATED')
    const a = session.active
    if (a.accountStatus !== 'active') throw new ApiError('ACCOUNT_SUSPENDED')
    if (a.role === 'patient') {
      const patient = f.patients.find(p => p.userId === a.userId)
      if (patient) return { role: 'patient', patientId: patient.id }
    }
    if (a.role === 'doctor' && a.ctxId) {
      const doctor = f.doctors.find(d => d.userId === a.userId)
      const ctx = a.ctxId
      if (doctor && providers.some(p => p.doctorId === doctor.id && p.location.id === ctx &&
        p.location.kind === a.ctxType && p.approved && p.active)) return { role: 'doctor', doctorId: doctor.id, locationId: ctx, approved: true }
    }
    if (a.role === 'hospital_admin' && a.ctxType === 'hospital' &&
      f.accounts.some(x => x.userId === a.userId && x.role === 'hospital_admin' && x.ctxId === a.ctxId && x.status === 'active') &&
      f.hospitals.some(h => h.id === a.ctxId && h.status === 'approved')) return { role: 'hospital_admin', hospitalId: a.ctxId }
    throw new ApiError('FORBIDDEN')
  }
  async function bound() { return createMockBookingBackend(store, await actor()) }
  const booking: BookingBackend & { doctorNotifications: DoctorNotificationPort } = {
    doctorNotifications: createBookingNotificationDemo(() => store.snapshot().events, actor, clock),
    searchProviders: async filters => (await bound()).searchProviders(filters),
    listSlots: async (d,l) => (await bound()).listSlots(d,l),
    listAppointments: async () => (await bound()).listAppointments(),
    bookAppointment: async (...args) => (await bound()).bookAppointment(...args),
    rescheduleAppointment: async () => { await actor(); throw new AdapterPendingError() },
    cancelAppointment: async (...args) => (await bound()).cancelAppointment(...args),
    setAppointmentOutcome: async (...args) => (await bound()).setAppointmentOutcome(...args),
    upsertAvailability: async (...args) => (await bound()).upsertAvailability(...args),
    manageHospitalSlots: async (...args) => (await bound()).manageHospitalSlots(...args),
  }
  function slot(p: Fields, deleting: boolean): Slot {
    const ctx = p.ctx
    const locationId = ctx && typeof ctx === 'object' && !Array.isArray(ctx) ? ctx.id : p.locationId
    if (typeof locationId !== 'string' || typeof p.doctorId !== 'string' ||
      (p.locationId !== undefined && p.locationId !== locationId) ||
      (p.id !== undefined && typeof p.id !== 'string')) throw new ApiError('VALIDATION_FAILED')
    if (!deleting && (typeof p.startsAt !== 'string' || typeof p.endsAt !== 'string')) throw new ApiError('VALIDATION_FAILED')
    if (deleting && typeof p.id !== 'string') throw new ApiError('VALIDATION_FAILED')
    return { id: typeof p.id === 'string' ? p.id : crypto.randomUUID(), doctorId: p.doctorId, locationId,
      startsAt: typeof p.startsAt === 'string' ? p.startsAt : '', endsAt: typeof p.endsAt === 'string' ? p.endsAt : '' }
  }
  async function protectedPending(): Promise<never> {
    await actor()
    throw new AdapterPendingError()
  }
  const api: ModuleC = {
    doctor: { ...pendingC.doctor, startHandover: protectedPending },
    clinical: {
      checkPrescriptionSafety: protectedPending, createPrescription: protectedPending,
      stopPrescription: protectedPending, getActiveMedications: protectedPending,
      createReportReview: protectedPending, createEpisode: protectedPending,
      addRecordToEpisode: protectedPending, respondCorrectionRequest: protectedPending,
    },
    booking: {
      ...pendingC.booking,
      rescheduleAppointment: protectedPending,
      async searchProviders(filters) {
        const rows = await booking.searchProviders({ ...(filters.name ? { query: filters.name } : {}),
          ...(filters.specialisation ? { specialty: filters.specialisation } : {}) })
        const contains = (value: string, q?: string) => !q?.trim() || value.toLowerCase().includes(q.trim().toLowerCase())
        return rows.filter(p => contains(p.name, filters.name) &&
          (!filters.location?.trim() || p.location.id === filters.location.trim() || contains(p.location.name, filters.location)))
          .map(p => ({ id: p.doctorId, fullName: p.name, specialisation: p.specialty, workplace: { type: p.location.kind, id: p.location.id } }))
      },
      async bookAppointment(...args) {
        const { id, slotId, patientId, status } = await booking.bookAppointment(...args)
        return { id, slotId, patientId, status }
      },
      async cancelAppointment(...args) { await booking.cancelAppointment(...args) },
      async setAppointmentOutcome(...args) { await booking.setAppointmentOutcome(...args) },
      async upsertAvailability(payload) {
        const b = await bound()
        if (payload.op !== undefined && payload.op !== 'delete' && payload.op !== 'upsert') throw new ApiError('VALIDATION_FAILED')
        const result = await b.upsertAvailability(slot(payload, payload.op === 'delete'), payload.op === 'delete' ? 'delete' : 'upsert')
        return { id: result.id }
      },
      async manageHospitalSlots(op, payload) {
        const b = await bound()
        await b.manageHospitalSlots(op, slot(payload, op === 'delete'))
      },
    },
  }
  return { api, booking }
}

export function mockC(auth?: ModuleA['auth']): ModuleC { return createMockCWorkspace(auth).api }
