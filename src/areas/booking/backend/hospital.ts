import type { ModuleA } from '../../../contract/api'
import { ApiError } from '../../../contract/errors'
import type { Slot } from '../contracts'
import type { BookingBackend } from './rpc'

type ScheduleBackend = Pick<BookingBackend, 'listSlots' | 'listAppointments' | 'manageHospitalSlots' | 'cancelAppointment'>

function deny(): never { throw new ApiError('FORBIDDEN') }

// Keep patient and clinical data out of the administrative view, even for mocks.
export function createHospitalSchedule(auth: ModuleA['auth'], backend: ScheduleBackend,
  adminId: string, hospitalId: string, clock = Date.now) {
  async function check() {
    const session = await auth.getSession()
    if (!session || !(Date.parse(session.expiresAt) > clock())) throw new ApiError('UNAUTHENTICATED')
    const actor = session.active
    if (!adminId || !hospitalId || actor.userId !== adminId || actor.role !== 'hospital_admin' ||
      actor.accountStatus !== 'active' || actor.ctxType !== 'hospital' || actor.ctxId !== hospitalId) deny()
  }
  async function scoped<T>(work: () => Promise<T>) {
    await check()
    const result = await work()
    await check()
    return result
  }
  function slot(row: Slot, doctorId: string) {
    if (!row.id || !doctorId || row.doctorId !== doctorId || row.locationId !== hospitalId ||
      !(Date.parse(row.endsAt) > Date.parse(row.startsAt))) deny()
    return { id: row.id, doctorId, locationId: hospitalId, startsAt: row.startsAt, endsAt: row.endsAt }
  }
  return {
    listSlots: (doctorId: string) => scoped(async () =>
      (await backend.listSlots(doctorId, hospitalId)).map(row => slot(row, doctorId))),
    listAppointments: () => scoped(async () => (await backend.listAppointments()).map(row => {
      if (!row.id || !row.slotId || !row.doctorId || row.locationId !== hospitalId ||
        !(Date.parse(row.endsAt) > Date.parse(row.startsAt))) deny()
      return { id: row.id, slotId: row.slotId, doctorId: row.doctorId, status: row.status,
        startsAt: row.startsAt, endsAt: row.endsAt, patientLabel: 'Masked' }
    })),
    manageSlot: (op: 'create' | 'edit' | 'delete', input: Slot) => scoped(async () => {
      const clean = slot(input, input.doctorId)
      const result = slot(await backend.manageHospitalSlots(op, clean), clean.doctorId)
      if (result.id !== clean.id) deny()
      return result
    }),
    cancel: (id: string, reason: string) => scoped(async () => {
      if (!id || !reason.trim() || reason.trim().length > 1000) throw new ApiError('VALIDATION_FAILED')
      const result = await backend.cancelAppointment(id, reason.trim())
      if (result.id !== id || result.locationId !== hospitalId || result.status !== 'cancelled') deny()
      return { id, status: result.status }
    }),
  }
}
