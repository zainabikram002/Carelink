import { describe, expect, it } from 'vitest'
import { mockB } from '../../src/data/mock/b'

function pdfFile(name = 'report.pdf') {
  return new File([Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])], name, { type: 'application/pdf' })
}

describe('Module B laboratory mock', () => {
  it('verifies a patient using the demo CareLink ID and DOB', async () => {
    const api = mockB()
    const profile = await api.patient.getProfile()

    await expect(api.lab.labVerifyPatient(profile.carelinkId, '1998-05-14'))
      .resolves.toMatchObject({ maskedName: 'Amina Y.' })
  })

  it('rejects mismatched identity and rate limits repeated failed lookups', async () => {
    const api = mockB()
    for (let attempt = 0; attempt < 5; attempt++) {
      await expect(api.lab.labVerifyPatient('CL-WRONG', '1990-01-01'))
        .rejects.toMatchObject({ code: 'IDENTITY_MISMATCH' })
    }
    await expect(api.lab.labVerifyPatient('CL-WRONG', '1990-01-01'))
      .rejects.toMatchObject({ code: 'RATE_LIMITED' })
  })

  it('submits a valid report into the pending queue, then allows cancellation', async () => {
    const api = mockB()
    const profile = await api.patient.getProfile()
    await api.lab.labVerifyPatient(profile.carelinkId, '0042')
    const submitted = await api.lab.submit({
      carelinkId: profile.carelinkId, type: 'lab', testName: 'Mock chemistry panel',
      testDate: '2026-12-19', file: pdfFile(), notes: 'Fictional test report',
    })

    expect(submitted.status).toBe('pending_patient')
    expect((await api.lab.listOwnSubmissions()).map(item => item.id)).toContain(submitted.id)
    await api.lab.cancelLabSubmission(submitted.id)
    expect((await api.lab.listOwnSubmissions()).find(item => item.id === submitted.id)?.status).toBe('cancelled')
  })

  it('rejects a file whose extension does not match its signature', async () => {
    const api = mockB()
    const profile = await api.patient.getProfile()

    await expect(api.lab.submit({
      carelinkId: profile.carelinkId, type: 'lab', testName: 'Invalid file',
      testDate: '2026-12-19', file: new File(['not a PDF'], 'report.pdf', { type: 'application/pdf' }),
    })).rejects.toMatchObject({ code: 'FILE_TYPE_NOT_ALLOWED' })
  })

  it('rejects unsupported report file types', async () => {
    const api = mockB()
    const profile = await api.patient.getProfile()

    await expect(api.lab.submit({
      carelinkId: profile.carelinkId, type: 'imaging', testName: 'Unsupported file',
      testDate: '2026-12-19', file: new File(['data'], 'report.txt'),
    })).rejects.toMatchObject({ code: 'FILE_TYPE_NOT_ALLOWED' })
  })

  it('does not expose patient uploads as laboratory-owned submissions', async () => {
    const api = mockB()
    const profile = await api.patient.getProfile()
    await api.records.uploadExternal({
      title: 'Patient supplied report', labName: 'External provider', testName: 'Blood test',
      testDate: '2026-12-19', description: 'Fictional', file: pdfFile('patient.pdf'),
    })

    expect(await api.lab.listOwnSubmissions()).toHaveLength(0)
    expect((await api.lab.listIncoming()).every(item => item.carelinkId === profile.carelinkId)).toBe(true)
  })
})
