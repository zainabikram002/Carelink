import { describe, expect, test, vi } from 'vitest'
import { createScopedAppointmentNotifications } from '../src/areas/doctor/backend/scoped-notifications'
import type { Api } from '../src/contract/api'
import type { Session } from '../src/contract/types'
import type { AppointmentWithTime } from '../src/areas/booking/backend/rpc'
import type { DoctorNotification } from '../src/areas/doctor/notifications'
import { createMockWorkspace } from '../src/data/mock'
import { createFixtures } from '../src/data/mock/fixtures'

const now = Date.parse('2030-01-01T00:00:00Z')
const workplace = { type: 'hospital', id: 'city' } as const
const session: Session = { active: { role: 'doctor', userId: 'doctor-user', accountStatus: 'active', ctxType: 'hospital', ctxId: 'city' },
  roles: ['doctor'], expiresAt: '2030-01-01T01:00:00Z' }
const visit: AppointmentWithTime = { id: 'visit', locationId: 'city', doctorId: 'doctor', patientId: 'patient', slotId: 'slot',
  purpose: 'Private purpose', visitType: 'Review', status: 'cancelled', startsAt: '2030-01-02T00:00:00Z', endsAt: '2030-01-02T01:00:00Z' }
const row: DoctorNotification = { id: 'notice', entityType: 'appointment', entityId: 'visit', title: 'Appointment updated',
  body: 'Check appointments for details.', createdAt: '2030-01-01T00:00:00Z', readAt: null }

function setup() {
  let active: Session | null = session
  const auth = { getSession: vi.fn(async () => active) } as unknown as Api['auth']
  const booking = { listAppointments: vi.fn(async () => [visit]) }
  const upstream = { list: vi.fn(async () => [row, {...row, id:'other', entityId:'other-workplace'}, {...row, id:'profile', entityType:'profile'}]),
    markNotificationRead: vi.fn<(id: string) => Promise<void>>(async () => {}), markAllNotificationsRead: vi.fn(async () => {}) }
  const port = createScopedAppointmentNotifications(auth, booking, upstream, 'doctor-user', workplace, () => now)
  return { port, booking, upstream, change: (s: Session | null) => {active = s} }
}

describe('workplace appointment inbox', () => {
  test('only recognized appointment notifications are shown, including cancelled history', async () => {
    const {port} = setup()
    expect(await port.list()).toEqual([row])
  })
  test('read-all never invokes the account-wide mutation and excludes other workplaces', async () => {
    const {port,upstream} = setup()
    await expect(port.markNotificationRead('other')).rejects.toMatchObject({code:'FORBIDDEN'})
    await expect(port.markNotificationRead('profile')).rejects.toMatchObject({code:'FORBIDDEN'})
    await port.markAllNotificationsRead()
    expect(upstream.markAllNotificationsRead).not.toHaveBeenCalled()
    expect(upstream.markNotificationRead.mock.calls).toEqual([['notice']])
  })
  test('changed or expired session fails before appointment or inbox read', async () => {
    const {port,booking,upstream,change} = setup()
    change({...session, expiresAt:'2029-12-31T23:59:59Z'})
    await expect(port.list()).rejects.toMatchObject({code:'UNAUTHENTICATED'})
    change({...session,active:{role:'doctor',userId:'doctor-user',accountStatus:'active',ctxType:'hospital',ctxId:'central'}})
    await expect(port.list()).rejects.toMatchObject({code:'FORBIDDEN'})
    change({...session,active:{role:'doctor',userId:'doctor-user',accountStatus:'suspended',ctxType:'hospital',ctxId:'city'}})
    await expect(port.list()).rejects.toMatchObject({code:'FORBIDDEN'})
    expect(booking.listAppointments).not.toHaveBeenCalled()
    expect(upstream.list).not.toHaveBeenCalled()
  })
  test('unexpected appointment workplace fails closed before inbox read', async () => {
    const {port,booking,upstream} = setup()
    booking.listAppointments.mockResolvedValue([{...visit,locationId:'central'}])
    await expect(port.list()).rejects.toMatchObject({code:'FORBIDDEN'})
    expect(upstream.list).not.toHaveBeenCalled()
  })
  test('late response after logout is discarded and mutation never begins', async () => {
    const {port,upstream,change} = setup()
    upstream.list.mockImplementation(async () => {change(null);return [row]})
    await expect(port.markNotificationRead(row.id)).rejects.toMatchObject({code:'UNAUTHENTICATED'})
    expect(upstream.markNotificationRead).not.toHaveBeenCalled()
  })
  test('malformed inbox response is not silently rendered as an empty list', async () => {
    const {port,upstream} = setup()
    upstream.list.mockResolvedValue([{...row,createdAt:'not-a-date'}])
    await expect(port.list()).rejects.toThrow('Notifications unavailable')
  })
  test('patient booking and cancellation reach the same demo doctor inbox; read state and workplace stay scoped', async () => {
    vi.useFakeTimers({toFake:['Date']})
    vi.setSystemTime(new Date('2026-12-18T05:00:00Z'))
    try {
      const {api,demo,booking} = createMockWorkspace('portal')
      if (!booking) throw Error('Missing C booking mock')
      const f = createFixtures()
      const patient = demo.credentials('patient')
      await api.auth.signIn(patient.email,patient.password,'patient')
      const slots = await booking.listSlots(f.samira.id,f.city.id)
      const slot = slots.find(s=>Date.parse(s.startsAt)-Date.now()>=2*3600000)
      if (!slot) throw Error('No eligible cancellation test slot')
      const booked = await booking.bookAppointment(slot.id,f.amina.id,'Review','Fictional private purpose')
      await booking.cancelAppointment(booked.id,'Fictional change of plans')
      const doctor = demo.credentials('doctor')
      await api.auth.signOut()
      await api.auth.signIn(doctor.email,doctor.password,'doctor')
      await api.auth.switchRoleContext('doctor','hospital',f.city.id)
      const inbox = createScopedAppointmentNotifications(api.auth,booking,booking.doctorNotifications,f.samira.userId,{type:'hospital',id:f.city.id})
      expect((await inbox.list()).map(n=>n.title)).toEqual(['Appointment cancelled','New appointment'])
      expect(JSON.stringify(await inbox.list())).not.toContain('Fictional')
      await inbox.markAllNotificationsRead()
      expect((await inbox.list()).every(n=>n.readAt!==null)).toBe(true)
      await api.auth.switchRoleContext('doctor','hospital',f.central.id)
      await expect(inbox.list()).rejects.toMatchObject({code:'FORBIDDEN'})
      await api.auth.signOut()
      await expect(inbox.markAllNotificationsRead()).rejects.toMatchObject({code:'UNAUTHENTICATED'})
    } finally { vi.useRealTimers() }
  })
})
