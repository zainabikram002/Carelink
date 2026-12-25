import { expect, test, vi } from 'vitest'
import type { Api } from '../src/contract/api'
import type { Session } from '../src/contract/types'
import { pendingD } from '../src/data/pending'
import { verifiedDoctorDirectory } from '../src/areas/doctor/backend/verified-profile-port'

const id = (n: number) => '38000000-0000-4000-8000-' + String(n).padStart(12, '0')
const userId = id(1), doctorId = id(2), hospitalId = id(3)
const actor = { userId, role: 'doctor' as const, accountStatus: 'active' as const, ctxType: null, ctxId: null }
const now = Date.parse('2026-12-22T01:00:00Z')
const goodSession: Session = { active: actor, roles: ['doctor'], expiresAt: new Date(now + 60_000).toISOString() }
const snapshot = {
  userId, doctorId, profile: {
    fullName: 'Fictional doctor', email: 'doctor@carelink.invalid', registrationNumber: 'TEST-ONLY',
    phone: null, qualification: null, specialty: null, yearsExperience: null,
    licenceStatus: 'approved', accountActive: true,
    requests: [
      { id: id(4), kind: 'affiliation', status: 'approved', locationName: 'Approved hospital', workplaceId: hospitalId },
      { id: id(5), kind: 'clinic', status: 'pending', locationName: 'Pending clinic' },
    ],
  },
  locations: [{ id: hospitalId, type: 'hospital', name: 'Approved hospital' }],
  hospitals: [{ id: hospitalId, name: 'Approved hospital' }, { id: id(6), name: 'Other verified hospital' }],
}
function fixture(data: unknown = snapshot) {
  const getSession = vi.fn<() => Promise<Session | null>>().mockResolvedValue(goodSession)
  const submitAffiliationRequest = vi.fn().mockResolvedValue({ id: id(7), status: 'pending' })
  const api = { auth: { getSession }, affiliations: { ...pendingD.affiliations, submitAffiliationRequest } } as unknown as Pick<Api, 'auth' | 'affiliations'>
  const rpc = vi.fn().mockResolvedValue({ data, error: null })
  return { rpc, getSession, submitAffiliationRequest, load: () => verifiedDoctorDirectory(api, rpc, actor, () => now) }
}
test('uses only authenticated self projection and existing D actions; pending clinic is not a workplace', async () => {
  const f = fixture()
  const result = await f.load()
  expect(f.rpc).toHaveBeenCalledExactlyOnceWith('c_get_my_doctor_workspace')
  expect(result.doctor.id).toBe(doctorId)
  expect(result.clinicRegistered).toBe(true)
  expect(result.locations).toEqual(snapshot.locations)
  expect(await result.profile.getProfile()).toEqual(snapshot.profile)
  expect(await result.profile.listHospitals()).toEqual(snapshot.hospitals)
  await result.profile.submitAffiliation(id(6), ' General ')
  expect(f.submitAffiliationRequest).toHaveBeenCalledWith(id(6), { department: 'General' })
})
test('a pending licence and absence of professional details are not fabricated approval', async () => {
  const result = await fixture({ ...snapshot,
    profile: { ...snapshot.profile, licenceStatus: 'pending' }, locations: [] }).load()
  expect(result.locations).toEqual([])
  expect((await result.profile.getProfile()).yearsExperience).toBeNull()
})
test.each([
  { ...snapshot, userId: id(9) },
  { ...snapshot, profile: { ...snapshot.profile, licenceStatus: 'pending' } },
  { ...snapshot, profile: { ...snapshot.profile, accountActive: false } },
  { ...snapshot, locations: [{ ...snapshot.locations[0], id: id(9) }] },
  { ...snapshot, locations: [...snapshot.locations, ...snapshot.locations] },
  { ...snapshot, profile: { ...snapshot.profile, licencePath: 'secret' } },
].map(data => ({ data })))('rejects wrong identity, inconsistent approval or unexpected data', async ({ data }) => {
  await expect(fixture(data).load()).rejects.toMatchObject({ code: 'FORBIDDEN' })
})
test('role, expiry and context are checked before any call', async () => {
  const f = fixture()
  for (const invalid of [
    null,
    { ...goodSession, expiresAt: new Date(now).toISOString() },
    { ...goodSession, active: { ...actor, role: 'patient' as const } },
    { ...goodSession, active: { ...actor, ctxType: 'hospital' as const, ctxId: hospitalId } },
  ]) {
    f.getSession.mockResolvedValueOnce(invalid)
    await expect(f.load()).rejects.toMatchObject({ code: 'FORBIDDEN' })
  }
  expect(f.rpc).not.toHaveBeenCalled()
})
test('stale response and stale profile mutation after a workplace change fail closed', async () => {
  const f = fixture()
  f.getSession.mockResolvedValueOnce(goodSession).mockResolvedValueOnce(null)
  await expect(f.load()).rejects.toMatchObject({ code: 'FORBIDDEN' })
  const result = await f.load()
  f.getSession.mockResolvedValue({ ...goodSession, active: { ...actor, ctxType: 'hospital', ctxId: hospitalId } })
  await expect(result.profile.getProfile()).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await expect(result.profile.submitAffiliation(id(6), 'General')).rejects.toMatchObject({ code: 'FORBIDDEN' })
  expect(f.submitAffiliationRequest).not.toHaveBeenCalled()
})
test('RPC denial does not fall back to mock identity or workplace', async () => {
  const f = fixture()
  f.rpc.mockResolvedValueOnce({ data: snapshot, error: { message: 'FORBIDDEN' } })
  await expect(f.load()).rejects.toMatchObject({ code: 'FORBIDDEN' })
})
