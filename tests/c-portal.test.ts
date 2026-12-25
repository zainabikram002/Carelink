import { afterEach, expect, test, vi } from 'vitest'
import { api, demo } from '../src/data'
import { AdapterPendingError } from '../src/data/pending'
import { clinicalTransport } from '../src/data/supabase/c'
import { hospitalSchedule, patientIdentity, practiceDirectory } from '../src/data/c-portal'
import { createFixtures } from '../src/data/mock/fixtures'

const f = createFixtures()
afterEach(async () => { await api.auth.signOut() })

test('profile reads are scoped to the signed-in doctor and rejected after sign-out', async () => {
  const { email, password } = demo!.credentials('doctor')
  await api.auth.signIn(email, password, 'doctor')
  await expect(practiceDirectory(f.amina.userId)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  const directory = await practiceDirectory(f.samira.userId)
  expect(directory?.locations.map(l => l.id)).toEqual([f.city.id, f.central.id, f.clinic.id])
  await expect(patientIdentity(f.amina.userId)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await expect(hospitalSchedule()).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await api.auth.signOut()
  await expect(directory!.profile.getProfile()).rejects.toMatchObject({ code: 'FORBIDDEN' })
})

test('patient booking takes its identity from the authenticated workspace', async () => {
  const { email, password } = demo!.credentials('patient')
  await api.auth.signIn(email, password, 'patient')
  await expect(patientIdentity(f.amina.userId)).resolves.toBe(f.amina.id)
  await expect(patientIdentity(f.samira.userId)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  const failure = new AdapterPendingError()
  const profile = vi.spyOn(api.patient, 'getProfile').mockRejectedValueOnce(failure)
  try {
    await expect(patientIdentity(f.amina.userId)).rejects.toBe(failure)
  } finally {
    profile.mockRestore()
  }
  await api.auth.signOut()
  await expect(patientIdentity(f.amina.userId)).rejects.toMatchObject({ code: 'FORBIDDEN' })
})

test('clinical transport excludes grant issuance, private helpers and P1 methods', () => {
  const client = vi.fn((): never => { throw new Error('Client must stay unused') })
  const send = clinicalTransport(client)
  for (const name of ['register_doctor', 'a_stage_doctor_enrollment', 'c_doctor_shared_details',
    'c_prepare_medical_summary', 'c_clinical_context', 'manage_hospital_slots']) {
    expect(() => send(name)).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }))
  }
  expect(client).not.toHaveBeenCalled()
})
