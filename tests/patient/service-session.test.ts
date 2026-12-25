import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, demo } from '../../src/data'
import { privateBExtras } from '../../src/data/b-mock'
import { createFixtures } from '../../src/data/mock/fixtures'
import { patientService, labService } from '../../src/areas/patient/service'

const fixtures = createFixtures()
const signedOut = { code: 'UNAUTHENTICATED' }
const forbidden = { code: 'FORBIDDEN' }

function login(role: 'lab_staff' | 'patient') {
  const { email, password } = demo!.credentials(role)
  return api.auth.signIn(email, password, role)
}

describe('Module B Portal services', () => {
  afterEach(async () => {
    vi.restoreAllMocks()
    await api.auth.signOut()
  })

  it('rejects protected calls without a session, including private operations', async () => {
    for (const call of [
      patientService.profile, patientService.timeline, patientService.consentHistory,
      patientService.notifications, patientService.incomingReports, patientService.timelineFilterOptions,
      labService.workspace, labService.ownSubmissions, labService.notifications,
      () => patientService.recordAttachments(fixtures.amina.userId),
      () => patientService.issueCardToken(fixtures.amina.userId),
      () => labService.markAllNotificationsRead(),
    ]) await expect(call()).rejects.toMatchObject(signedOut)
  })

  it('allows patient data and the patient inbox but denies laboratory services', async () => {
    await login('patient')
    await expect(patientService.profile()).resolves.toMatchObject({ carelinkId: 'CL-DEMO-0042' })
    await expect(patientService.timeline()).resolves.toHaveProperty('items')
    await expect(patientService.incomingReports()).resolves.toBeInstanceOf(Array)
    await expect(labService.workspace()).rejects.toMatchObject(forbidden)
    await expect(labService.verify('CL-DEMO-0042', 'invalid')).rejects.toMatchObject(forbidden)
  })

  it('limits staff to their workplace and rechecks retained callbacks after logout', async () => {
    await login('lab_staff')
    const retained = privateBExtras().lab.getWorkspace
    await expect(labService.workspace()).resolves.toMatchObject({ name: fixtures.labs[0]!.name })
    await expect(labService.ownSubmissions()).resolves.toBeInstanceOf(Array)
    await expect(patientService.profile()).rejects.toMatchObject(forbidden)
    await expect(patientService.incomingReports()).rejects.toMatchObject(forbidden)
    await api.auth.signOut()
    await expect(retained()).rejects.toMatchObject(signedOut)
    await expect(labService.workspace()).rejects.toMatchObject(signedOut)
    await login('patient')
    await expect(retained()).rejects.toMatchObject(forbidden)
    await api.auth.signOut()
    await expect(patientService.timeline()).rejects.toMatchObject(signedOut)
  })

  it('rejects another lab workplace even with a valid staff login', async () => {
    const other = fixtures.accounts.find(a => a.role === 'lab_staff' && a.ctxId === fixtures.labs[1]!.id)!
    await api.auth.signIn(other.email, fixtures.mockPassword, 'lab_staff')
    await expect(labService.workspace()).rejects.toMatchObject(forbidden)
    await expect(labService.ownSubmissions()).rejects.toMatchObject(forbidden)
  })

  it('rejects inactive and mismatched patient contexts on both surfaces', async () => {
    const session = await login('patient')
    const current = vi.spyOn(api.auth, 'getSession')
    for (const change of [{ accountStatus: 'suspended' as const }, { userId: fixtures.labs[0]!.id }]) {
      current.mockResolvedValue({ ...session, active: { ...session.active, ...change } })
      await expect(patientService.profile()).rejects.toMatchObject(forbidden)
      await expect(patientService.notifications()).rejects.toMatchObject(forbidden)
    }
  })

  it('allows only the patient to quarantine an active record once', async () => {
    const id = fixtures.recordIds[0]!
    const quarantine = () => patientService.quarantineRecord(id, 'Wrong patient record')
    await expect(quarantine()).rejects.toMatchObject(signedOut)
    await login('lab_staff')
    await expect(quarantine()).rejects.toMatchObject(forbidden)
    await api.auth.signOut()
    await login('patient')
    await expect(quarantine()).resolves.toBeUndefined()
    await expect(quarantine()).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
  })

  it('keeps patient registration public without granting a login', async () => {
    await expect(patientService.register({
      fullName: 'Demo Patient', dateOfBirth: '2000-02-02', gender: 'female',
      identityType: 'cnic', identityNumber: '12345-1234567-1', phone: '+92 300 555 0101',
      email: 'demo@carelink.invalid', password: 'demo-password-123', address: 'Demo address',
      emergencyContact: { name: 'Demo Contact', relation: 'Parent', phone: '+92 300 555 0102' },
      consents: { terms: true, privacy: true, emergency: true },
    })).resolves.toHaveProperty('carelinkId')
    await expect(patientService.profile()).rejects.toMatchObject(signedOut)
  })
})
