import { expect, test } from 'vitest'
import { createFixtures } from '../data/mock/fixtures'
import { createMockAuth } from '../data/mock/auth'
import { createMockCWorkspace } from '../data/mock/c'
import { createHospitalSchedule } from '../areas/booking/backend/hospital'

test('one booking wins, only its own hospital can see masked metadata and cancel with a reason', async () => {
  const f = createFixtures()
  const portal = createMockAuth('portal').auth
  const admin = createMockAuth('admin').auth
  let active = portal
  const { booking } = createMockCWorkspace(
    { ...portal, getSession: () => active.getSession() },
    () => new Date(f.now),
  )
  await portal.signIn('amina@carelink.invalid', f.mockPassword, 'patient')
  const slot = (await booking.listSlots(f.samira.id, f.city.id))[0]!
  const reserve = () => booking.bookAppointment(slot.id, f.amina.id, 'Consultation', 'Private symptom')
  const outcomes = await Promise.allSettled([reserve(), reserve()])
  expect(outcomes.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  expect(outcomes.find((r) => r.status === 'rejected')).toMatchObject({ reason: { code: 'SLOT_TAKEN' } })
  const id = (await booking.listAppointments())[0]!.id
  active = admin
  async function login(n: number) {
    const session = await admin.signIn('hospital' + n + '@carelink.invalid', f.mockPassword, 'hospital_admin')
    return createHospitalSchedule(admin, booking, session.active.userId, session.active.ctxId!)
  }
  const city = await login(1)
  expect(await city.listAppointments()).toEqual([
    {
      id,
      slotId: slot.id,
      doctorId: f.samira.id,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
      status: 'booked',
      patientLabel: 'Masked',
    },
  ])
  await expect(city.manageSlot('delete', slot)).rejects.toMatchObject({ code: 'INVALID_TRANSITION' })
  await expect(city.cancel(id, '   ')).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
  await admin.signOut()
  const central = await login(2)
  expect(await central.listAppointments()).toEqual([])
  await expect(city.cancel(id, 'Changed hospital')).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await expect(central.manageSlot('edit', slot)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await expect(central.cancel(id, 'Other hospital')).rejects.toThrow()
  await admin.signOut()
  const current = await login(1)
  expect(await current.cancel(id, 'Office closed')).toEqual({ id, status: 'cancelled' })
  expect((await current.listAppointments())[0]?.status).toBe('cancelled')
  await current.manageSlot('delete', slot)
  expect(await current.listSlots(f.samira.id)).not.toContainEqual(slot)
})
