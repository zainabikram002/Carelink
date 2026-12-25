import type { ModuleC } from '../../contract/api'
import { ApiError, errorMessages, type ErrorCode } from '../../contract/errors'
import type { Fields } from '../../contract/types'
import type { SupabaseAdapter } from './client'
import type { RpcTransport } from '../../areas/booking/backend/rpc'
import { createBookingBackend } from '../../areas/booking/backend/rpc'
import { pendingC } from '../pending'

function rejected(): never {
  throw new Error('The operation could not be confirmed. Refresh before retrying.')
}
function row(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return rejected()
  return value as Record<string, unknown>
}
function str(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return rejected()
  return value
}
function entity(value: unknown) { return { id: str(row(value).id) } }
function list<T>(value: unknown, parse: (value: unknown) => T): T[] {
  if (!Array.isArray(value)) return rejected()
  return value.map(parse)
}

// C's transport uses only the signed-in client. It never retries mutations,
// transmits an actor or service credential, or treats an RPC failure as success.
export function createSharedC(rpc: RpcTransport): ModuleC {
  async function call(name: string, args: Record<string, unknown>) {
    let response: Awaited<ReturnType<RpcTransport>>
    try { response = await rpc(name, args) } catch { return rejected() }
    if (response.error) {
      const message = response.error.message
      if (message === 'OVERRIDE_REQUIRED') throw new ApiError('SAFETY_OVERRIDE_REQUIRED')
      if (message === 'DEMO_ONLY') throw new ApiError('FORBIDDEN')
      if (message && Object.hasOwn(errorMessages, message)) throw new ApiError(message as ErrorCode)
      return rejected()
    }
    return response.data
  }
  const booking = createBookingBackend(async (name, args) => ({ data: await call(name, args ?? {}), error: null }))
  const includes = (value: string, query?: string) => !query?.trim() || value.toLowerCase().includes(query.trim().toLowerCase())
  function slotPayload(payload: Fields) {
    // Explicit allowlist: never forward actor or identity-claim fields.
    const ctx = payload.ctx
    let locationId = payload.locationId
    if (ctx !== undefined) {
      const workplace = row(ctx)
      if (workplace.type !== 'hospital' && workplace.type !== 'clinic') throw new ApiError('VALIDATION_FAILED')
      if (locationId !== undefined && locationId !== workplace.id) throw new ApiError('VALIDATION_FAILED')
      locationId = str(workplace.id)
    }
    const { id, doctorId, startsAt, endsAt, op } = payload
    if (typeof doctorId !== 'string' || typeof locationId !== 'string' ||
      (id !== undefined && typeof id !== 'string') ||
      (op !== undefined && op !== 'upsert' && op !== 'delete')) throw new ApiError('VALIDATION_FAILED')
    return { doctorId, locationId, ...(id === undefined ? {} : { id }),
      ...(startsAt === undefined ? {} : { startsAt }), ...(endsAt === undefined ? {} : { endsAt }),
      ...(op === undefined ? {} : { op }) }
  }
  const api: ModuleC = {
    // Registration requires A's trusted enrollment service. P1/P2 stay off.
    doctor: { ...pendingC.doctor },
    booking: {
      ...pendingC.booking,
      async searchProviders(filters) {
        const providers = await booking.searchProviders({
          ...(filters.name?.trim() ? { query: filters.name.trim() } : {}),
          ...(filters.specialisation?.trim() ? { specialty: filters.specialisation.trim() } : {}),
        })
        return providers.filter(p => p.approved && p.active && includes(p.name, filters.name) &&
          (!filters.location?.trim() || p.location.id === filters.location.trim() || includes(p.location.name, filters.location)))
          .map(p => ({ id: p.doctorId, fullName: p.name, specialisation: p.specialty,
            workplace: { type: p.location.kind, id: p.location.id } }))
      },
      async bookAppointment(slotId, patientId, visitType, purpose) {
        const a = await booking.bookAppointment(slotId, patientId, visitType, purpose)
        if (a.slotId !== slotId || a.patientId !== patientId || a.status !== 'booked') return rejected()
        return { id: a.id, slotId: a.slotId, patientId: a.patientId, status: a.status }
      },
      async cancelAppointment(id, reason) {
        const a = await booking.cancelAppointment(id, reason)
        if (a.id !== id || a.status !== 'cancelled') return rejected()
      },
      async setAppointmentOutcome(id, outcome) {
        const a = await booking.setAppointmentOutcome(id, outcome)
        if (a.id !== id || a.status !== outcome) return rejected()
      },
      async upsertAvailability(payload) {
        const response = row(await call('upsert_availability', { payload: slotPayload(payload) }))
        if (payload.id && response.id !== payload.id) return rejected()
        return entity(response)
      },
      async manageHospitalSlots(op, payload) {
        const response = row(await call('manage_hospital_slots', { op, payload: slotPayload(payload) }))
        if (payload.id && response.id !== payload.id) return rejected()
        entity(response)
      },
    },
    clinical: {
      ...pendingC.clinical,
      async checkPrescriptionSafety(patient_id, drug, dose) {
        return list(await call('check_prescription_safety', { patient_id, drug, dose }), value => {
          const w = row(value)
          if (w.severity !== 'warning' && w.severity !== 'severe') return rejected()
          return { severity: w.severity, message: str(w.message) }
        })
      },
      async createPrescription(patient_id, payload, overrideReason) {
        const result = row(await call('create_prescription', { patient_id, payload, override_reason: overrideReason?.trim() || null }))
        if (result.status !== 'active') return rejected()
        return entity(result)
      },
      async stopPrescription(id, reason) {
        const result = row(await call('stop_prescription', { id, reason }))
        if (result.id !== id || result.status !== 'stopped') return rejected()
      },
      async getActiveMedications(patient_id) {
        return list(await call('get_active_medications', { patient_id }), value => {
          const m = row(value)
          if (m.status !== 'active') return rejected()
          return { name: str(m.drug), source: 'doctor' as const,
            details: [m.strength, m.dose, m.route, m.frequency].map(str).join(' · ') }
        })
      },
      createReportReview: async (record_id, remarks) => entity(await call('create_report_review', { record_id, remarks })),
    },
  }
  // Preserve the foundation adapter shape and key order.
  return { doctor: api.doctor, clinical: api.clinical, booking: api.booking }
}

export const supabaseC: SupabaseAdapter<ModuleC> = getClient =>
  createSharedC((name, args) => getClient().rpc(name, args))

const chartMethods = new Set([
  'c_get_my_doctor_workspace', 'c_get_patient_chart', 'c_get_record_detail', 'check_prescription_safety',
  'create_prescription', 'get_active_medications', 'stop_prescription', 'create_report_review',
])

export function clinicalTransport(getClient: Parameters<SupabaseAdapter<ModuleC>>[0]): RpcTransport {
  return (name, args) => {
    if (!chartMethods.has(name)) throw new ApiError('FORBIDDEN')
    return getClient().rpc(name, args ?? {})
  }
}
