import { describe, expect, it } from 'vitest'
import { createMockWorkspace } from '../../src/data/mock'
import { createFixtures } from '../../src/data/mock/fixtures'
import { getModuleBMock } from '../../src/data/mock/b'

function pdf() {
  return new File([Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d])], 'session-report.pdf', { type: 'application/pdf' })
}

describe('B mock through the A session boundary', () => {
  it('denies unauthenticated access and makes the approved lab adapter usable after sign-in', async () => {
    const { api, demo } = createMockWorkspace('portal')
    await expect(api.patient.getProfile()).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })

    const lab = demo.credentials('lab_staff')
    await api.auth.signIn(lab.email, lab.password, 'lab_staff')
    await expect(api.lab.labVerifyPatient('CL-DEMO-0042', '1998-05-14'))
      .resolves.toMatchObject({ maskedName: 'Amina Y.' })
    await expect(api.lab.decideLabSubmission(createFixtures().pendingLabSubmissionIds[0]!, 'accept'))
      .rejects.toMatchObject({ code: 'FORBIDDEN' })

    await api.auth.signOut()
    await expect(api.lab.labVerifyPatient('CL-DEMO-0042', '1998-05-14'))
      .rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
  })

  it('keeps pending files out of the patient timeline, accepts once, and denies another patient', async () => {
    const { api, demo } = createMockWorkspace('portal')
    const lab = demo.credentials('lab_staff')
    await api.auth.signIn(lab.email, lab.password, 'lab_staff')
    await api.lab.labVerifyPatient('CL-DEMO-0042', '1998-05-14')
    const submitted = await api.lab.submit({
      carelinkId: 'CL-DEMO-0042', type: 'lab', testName: 'Session boundary panel',
      testDate: '2026-12-19', file: pdf(),
    })
    const attachment = (await getModuleBMock()?.lab.listIncoming())
      ?.find(item => item.id === submitted.id)?.attachments?.[0]
    expect(attachment).toBeDefined()
    await api.auth.signOut()

    const patient = demo.credentials('patient')
    await api.auth.signIn(patient.email, patient.password, 'patient')
    expect((await api.records.listTimeline({}, 1)).items.some(item => item.id === submitted.id)).toBe(false)
    await api.lab.decideLabSubmission(submitted.id, 'accept')
    await api.lab.decideLabSubmission(submitted.id, 'accept')
    expect((await api.records.listTimeline({}, 1)).items.filter(item => item.id === submitted.id)).toHaveLength(1)
    expect((await api.records.getRecord(submitted.id)).visibility).toBe('private_until_shared')
    const file = await api.records.getSignedFileUrl(attachment!.id)
    expect(file.url).toMatch(/^blob:/)
    URL.revokeObjectURL(file.url)

    await api.auth.signOut()
    await expect(api.records.getSignedFileUrl(attachment!.id)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    const fixtures = createFixtures()
    await api.auth.signIn('patient2@carelink.invalid', fixtures.mockPassword, 'patient')
    await expect(api.patient.getProfile()).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(api.records.getRecord(submitted.id)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(api.records.getSignedFileUrl(attachment!.id)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })
})
