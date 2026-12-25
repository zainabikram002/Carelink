import { describe, expect, it, vi } from 'vitest'
import { createMockWorkspace } from '../src/data/mock'
import { pendingB } from '../src/data/pending'
import { createFixtures } from '../src/data/mock/fixtures'
import { doctorEmergencyActions } from '../src/data/doctor-emergency'
import type { EmergencyDeclaration } from '../src/contract/types'

const f = createFixtures()
async function asDoctor() {
  const { api } = createMockWorkspace('portal')
  await api.auth.signIn('samira@carelink.invalid', f.mockPassword, 'doctor')
  await api.auth.switchRoleContext('doctor', 'hospital', f.city.id)
  const followUp = { expandPrivate: vi.fn(), submitOutcome: vi.fn() }
  const prompt = vi.fn(async (): Promise<string | null> => null)
  return { api, actions: doctorEmergencyActions(api, followUp, prompt), followUp, prompt }
}

describe('cross-module role and emergency boundaries', () => {
  it('binds the B factory to the active session and never exports private helpers', async () => {
    const getProfile = vi.fn(pendingB.patient.getProfile)
    const create = vi.fn(() => ({
      ...pendingB, inbox: {}, patient: { ...pendingB.patient, getProfile, privateHelper: vi.fn() },
    }))
    const { api } = createMockWorkspace('portal', undefined, create)
    expect(create).toHaveBeenCalledTimes(1)
    expect(api).not.toHaveProperty('inbox')
    expect(api.patient).not.toHaveProperty('privateHelper')
    const read = api.patient.getProfile
    await expect(read()).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    expect(getProfile).not.toHaveBeenCalled()
    await api.auth.signIn('amina@carelink.invalid', f.mockPassword, 'patient')
    await expect(read()).rejects.toThrow('foundation preview')
    await api.auth.signOut()
    await expect(read()).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    expect(getProfile).toHaveBeenCalledTimes(1)
  })

  it('rejects unauthenticated, unrelated patient and wrong-workplace calls before the mock', async () => {
    const { api } = createMockWorkspace('portal')
    const read = api.patient.getProfile
    await expect(read()).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    await api.auth.signIn('patient2@carelink.invalid', f.mockPassword, 'patient')
    await expect(read()).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await api.auth.signOut()
    await api.auth.signIn('lab2@carelink.invalid', f.mockPassword, 'lab_staff')
    await expect(api.lab.labVerifyPatient(f.amina.carelinkId, '0042')).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(read()).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await api.auth.signOut()
    await expect(read()).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
  })

  it('does not let a doctor role alone unlock mock records', async () => {
    const { api } = await asDoctor()
    await expect(api.records.getEmergencySummary(f.amina.id)).rejects.toMatchObject({ code: 'NO_ACTIVE_SESSION' })
    await expect(api.records.listDoctorTimeline(f.amina.id, {}, 1)).rejects.toMatchObject({ code: 'NO_ACTIVE_SESSION' })
  })

  it('maps a scan and declaration to the authenticated workplace and minimal C result', async () => {
    const { actions, api } = await asDoctor()
    const ctx = { type: 'hospital' as const, id: f.city.id }
    const open = vi.spyOn(api.access, 'openEmergency').mockResolvedValue({
      id: 'session', ctx, patientId: f.amina.id, doctorUserId: f.samira.userId, scope: 'summary',
      type: 'emergency', expiresAt: f.now,
    })
    vi.spyOn(api.healthCard, 'resolveHealthCardToken').mockResolvedValue({ patientRef: 'opaque-test' })
    expect(await actions.resolveQr('secret-token')).toEqual({ patientRef: 'opaque-test', maskedRef: 'Scan …test' })
    const input = { patientRef: 'opaque-test', category: 'other' as const,
      reason: 'Synthetic emergency test case', acknowledged: true as const }
    await expect(actions.open({ ...input, acknowledged: false } as unknown as EmergencyDeclaration))
      .rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
    expect(open).not.toHaveBeenCalled()
    expect(await actions.open(input)).toEqual({ sessionId: 'session', patientRef: f.amina.id })
    expect(open).toHaveBeenCalledWith({ ...input, ctx })
  })

  it('does not send a private expansion on unknown category or cancelled reauthentication', async () => {
    const { actions, prompt, followUp } = await asDoctor()
    await expect(actions.expandPrivate('s', '*', 'test')).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
    expect(prompt).not.toHaveBeenCalled()
    await expect(actions.expandPrivate('s', 'lab', 'Synthetic private expansion'))
      .rejects.toMatchObject({ code: 'REAUTH_REQUIRED' })
    expect(followUp.expandPrivate).not.toHaveBeenCalled()
  })
})
