// Copied to the isolated A+B test tree by scripts/check-team.mjs.
import { expect, it } from 'vitest'
import { createMockWorkspace } from '../src/data/mock'
import { createFixtures } from '../src/data/mock/fixtures'

it('keeps an uploaded lab report pending until the correct patient accepts it once', async () => {
  const { api, demo } = createMockWorkspace('portal')
  const f = createFixtures()
  const lab = demo.credentials('lab_staff')
  await api.auth.signIn(lab.email, lab.password, 'lab_staff')
  await expect(api.patient.getProfile()).rejects.toMatchObject({ code: 'FORBIDDEN' })
  const match = await api.lab.labVerifyPatient(f.amina.carelinkId, '1998-05-14')
  expect(match.maskedName).toBe('Amina Y.')
  const report = await api.lab.submit({
    carelinkId: f.amina.carelinkId, type: 'lab', testName: 'Synthetic integration',
    testDate: '2026-12-19', file: new File(['%PDF-1'], 'sample.pdf', { type: 'application/pdf' }),
  })
  expect(report.status).toBe('pending_patient')
  await expect(api.lab.decideLabSubmission(report.id, 'accept')).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await api.auth.signOut()
  const patient = demo.credentials('patient')
  await api.auth.signIn(patient.email, patient.password, 'patient')
  expect((await api.patient.getProfile()).id).toBe(f.amina.id)
  const entries = async () => (await api.records.listTimeline({}, 1)).items.filter(r => r.id === report.id)
  expect(await entries()).toHaveLength(0)
  await api.lab.decideLabSubmission(report.id, 'accept')
  await api.lab.decideLabSubmission(report.id, 'accept')
  expect(await entries()).toHaveLength(1)
  expect((await api.records.getRecord(report.id)).visibility).toBe('private_until_shared')
  await api.auth.signOut()
  await expect(api.records.getRecord(report.id)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
})
