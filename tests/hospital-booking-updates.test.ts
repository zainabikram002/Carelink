import { expect, test, vi } from 'vitest'
import { createHospitalBookingUpdates } from '../src/areas/booking/backend/hospital-updates'
import { pendingA } from '../src/data/pending'
import type { Session } from '../src/contract/types'

const id = (n: number) => '39000000-0000-4000-8000-' + String(n).padStart(12, '0')
function fixture() {
  const session: Session = { active: { role: 'hospital_admin', accountStatus: 'active',
    userId: id(1), ctxType: 'hospital', ctxId: id(2) }, roles: ['hospital_admin'], expiresAt: '2030-01-01T00:00:00Z' }
  const getSession = vi.fn<() => Promise<Session | null>>().mockResolvedValue(session)
  const page = { hospitalId: id(2), hasMore: false, updates: [{ id: id(3), type: 'booked',
    createdAt: '2026-12-22T12:00:00Z', read: false, patientId: 'must-not-be-returned', purpose: 'secret' }] }
  const rpc = vi.fn().mockResolvedValue({ data: page, error: null })
  return { session, getSession, page, rpc,
    api: createHospitalBookingUpdates({ ...pendingA.auth, getSession }, rpc, id(1), id(2), () => 0) }
}
test('hospital update transport allowlists metadata and never sends a caller-selected hospital', async () => {
  const { api, rpc } = fixture()
  expect(await api.list()).toEqual({ hospitalId: id(2), hasMore: false, updates: [
    { id: id(3), type: 'booked', createdAt: '2026-12-22T12:00:00.000Z', read: false },
  ] })
  expect(rpc).toHaveBeenCalledWith('c_list_hospital_booking_updates', { p_before: null })
  await api.list(id(3))
  expect(rpc).toHaveBeenLastCalledWith('c_list_hospital_booking_updates', { p_before: id(3) })
  rpc.mockResolvedValue({ data: true, error: null })
  await api.markRead(id(3))
  expect(rpc).toHaveBeenLastCalledWith('c_mark_hospital_booking_update_read', { p_id: id(3) })
})
test('rejects late responses after hospital replacement and incomplete auth', async () => {
  const f = fixture()
  const replacement: Session = { ...f.session, active: { role: 'hospital_admin', accountStatus: 'active',
    userId: id(1), ctxType: 'hospital', ctxId: id(4) } }
  f.getSession.mockResolvedValueOnce(f.session).mockResolvedValueOnce(replacement)
  await expect(f.api.list()).rejects.toMatchObject({ code: 'FORBIDDEN' })
  f.getSession.mockResolvedValue(null)
  await expect(f.api.markRead(id(3))).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
  expect(f.rpc).toHaveBeenCalledTimes(1)
})
test('fails closed on scope, response, errors and id validation', async () => {
  const f = fixture()
  await expect(f.api.list('opaque-but-invalid')).rejects.toMatchObject({ code: 'FORBIDDEN' })
  expect(f.rpc).not.toHaveBeenCalled()
  for (const page of [
    { ...f.page, hospitalId: id(4) },
    { ...f.page, hasMore: true },
    { ...f.page, updates: [{ ...f.page.updates[0], type: 'private_record' }] },
    { ...f.page, updates: [f.page.updates[0], f.page.updates[0]] },
  ]) {
    f.rpc.mockResolvedValueOnce({ data: page, error: null })
    await expect(f.api.list()).rejects.toMatchObject({ code: 'FORBIDDEN' })
  }
  f.rpc.mockResolvedValueOnce({ data: null, error: { message: 'FORBIDDEN' } })
  await expect(f.api.markRead(id(3))).rejects.toMatchObject({ code: 'FORBIDDEN' })
})
