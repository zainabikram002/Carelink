import { expect, test, vi } from 'vitest'
import { createHospitalSchedule } from '../src/areas/booking/backend/hospital'
import { pendingA } from '../src/data/pending'
import type { Session } from '../src/contract/types'

function setup() {
  const session: Session = { active: { role: 'hospital_admin', accountStatus: 'active',
    userId: 'admin', ctxType: 'hospital', ctxId: 'h' }, roles: ['hospital_admin'], expiresAt: '2030-01-01T00:00:00Z' }
  const getSession = vi.fn(async () => session)
  const slot = { id: 's', doctorId: 'd', locationId: 'h', startsAt: '2027-01-01T12:00:00Z', endsAt: '2027-01-01T13:00:00Z' }
  const booking = { ...slot, id: 'b', slotId: 's', status: 'booked', patientId: 'secret', purpose: 'secret', visitType: 'secret' }
  const backend = { listSlots: vi.fn().mockResolvedValue([slot]), listAppointments: vi.fn().mockResolvedValue([booking]),
    manageHospitalSlots: vi.fn().mockResolvedValue(slot), cancelAppointment: vi.fn().mockResolvedValue({ ...booking, status: 'cancelled' }) }
  const api = createHospitalSchedule({ ...pendingA.auth, getSession }, backend, 'admin', 'h', () => 0)
  return { api, backend, session, slot, getSession }
}

test('hospital view only exposes scheduling metadata', async () => {
  const { api, backend, slot } = setup()
  expect(await api.listSlots('d')).toEqual([slot])
  expect(backend.listSlots).toHaveBeenCalledWith('d', 'h')
  expect(await api.listAppointments()).toEqual([{ id: 'b', slotId: 's', doctorId: 'd', status: 'booked',
    patientLabel: 'Masked', startsAt: slot.startsAt, endsAt: slot.endsAt }])
  expect(await api.cancel('b', ' closed ')).toEqual({ id: 'b', status: 'cancelled' })
  expect(backend.cancelAppointment).toHaveBeenCalledWith('b', 'closed')
  for (const op of ['create', 'edit', 'delete'] as const) {
    await api.manageSlot(op, Object.assign({}, slot, { actor: 'ignored' }))
    expect(backend.manageHospitalSlots).toHaveBeenCalledWith(op, slot)
  }
})

test('rejects unrelated slots and hospital changes while loading', async () => {
  const { api, backend, slot, session, getSession } = setup()
  await expect(api.manageSlot('edit', { ...slot, locationId: 'other' })).rejects.toMatchObject({ code: 'FORBIDDEN' })
  expect(backend.manageHospitalSlots).not.toHaveBeenCalled()
  await expect(api.listSlots('different')).rejects.toMatchObject({ code: 'FORBIDDEN' })
  getSession.mockResolvedValueOnce(session).mockResolvedValueOnce({ ...session, active: { ...session.active, role: 'hospital_admin', ctxType: 'hospital', ctxId: 'other' } })
  await expect(api.listAppointments()).rejects.toMatchObject({ code: 'FORBIDDEN' })
  session.expiresAt = 'invalid'
  await expect(api.cancel('b', 'closed')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
  expect(backend.cancelAppointment).not.toHaveBeenCalled()
})
