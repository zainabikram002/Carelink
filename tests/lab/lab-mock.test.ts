import { describe, expect, it } from 'vitest'
import { mockB, getModuleBMock, type LabSubmissionDetail, type ModuleBMock } from '../../src/data/mock/b'
import { validateReportFile } from '../../src/data/mock/report-file'
import { isDuplicateReport, isPreviouslyDeclinedReport } from '../../src/areas/lab/report-workflow'
import { filterLaboratoryNotifications } from '../../src/areas/patient/service'

function pdfFile(name = 'report.pdf', size = 6) {
  const bytes = new Uint8Array(size)
  bytes.set([0x25, 0x50, 0x44, 0x46, 0x2d])
  return new File([bytes], name, { type: 'application/pdf' })
}

function mockBForTests(): ModuleBMock {
  mockB()
  const api = getModuleBMock()
  if (!api) throw new Error('B mock helpers were not initialized')
  return api
}

async function submitDemoReport(api: ModuleBMock) {
  const profile = await api.patient.getProfile()
  await api.lab.labVerifyPatient(profile.carelinkId, '1998-05-14')
  return api.lab.submit({
    carelinkId: profile.carelinkId, type: 'lab', testName: 'Mock chemistry panel',
    testDate: '2026-12-19', file: pdfFile(), notes: 'Fictional test report',
  })
}

function historyItem(submittedAt: string, overrides: Partial<LabSubmissionDetail> = {}) {
  return {
    id: '00000000-0000-4000-8000-000000000001', status: 'accepted' as const, submittedAt,
    patientId: '00000000-0000-4000-8000-000000000002', carelinkId: 'CL-DEMO-0042',
    title: 'Chemistry panel', testName: 'Chemistry panel', type: 'lab' as const, testDate: '2026-12-19',
    labName: 'City General Laboratory', notes: '', fileName: 'report.pdf', decidedAt: submittedAt,
    ...overrides,
  }
}

describe('Module B laboratory mock', () => {
  it('keeps the laboratory inbox limited to report-submission notifications', () => {
    const notifications = [
      { id: 'lab-1', title: 'Report accepted', body: '', entityType: 'lab_submission', entityId: 'submission-1', createdAt: '2026-12-19T00:00:00Z', readAt: null },
      { id: 'activity-1', title: 'Access event', body: '', entityType: 'access_session', entityId: 'session-1', createdAt: '2026-12-19T00:00:00Z', readAt: null },
    ]

    expect(filterLaboratoryNotifications(notifications).map(item => item.id)).toEqual(['lab-1'])
  })

  it('verifies a patient using the demo CareLink ID and DOB', async () => {
    const api = mockBForTests()
    const profile = await api.patient.getProfile()

    await expect(api.lab.labVerifyPatient(profile.carelinkId, '1998-05-14'))
      .resolves.toMatchObject({ maskedName: 'Amina Y.' })
  })

  it('supports the PRD last-four alternative in the fictional mock and returns only a masked match', async () => {
    const api = mockBForTests()
    const profile = await api.patient.getProfile()
    const result = await api.lab.labVerifyPatient(profile.carelinkId, '7319')

    expect(result).toEqual({ maskedName: 'Amina Y.', age: 28 })
    expect(result).not.toHaveProperty('identityNumber')
    expect(result).not.toHaveProperty('dateOfBirth')
  })

  it('allows repeated correct verification while returning the same minimal match', async () => {
    const api = mockBForTests()
    const profile = await api.patient.getProfile()
    const first = await api.lab.labVerifyPatient(profile.carelinkId, '1998-05-14')
    const repeated = await api.lab.labVerifyPatient(profile.carelinkId, '1998-05-14')

    expect(repeated).toEqual(first)
    expect(repeated).toEqual({ maskedName: 'Amina Y.', age: 28 })
  })

  it('rejects mismatched identity and rate limits repeated failed lookups', async () => {
    const api = mockBForTests()
    const profile = await api.patient.getProfile()
    for (let attempt = 0; attempt < 5; attempt++) {
      await expect(api.lab.labVerifyPatient(profile.carelinkId, '1990-01-01'))
        .rejects.toMatchObject({ code: 'IDENTITY_MISMATCH' })
    }
    await expect(api.lab.labVerifyPatient(profile.carelinkId, '1998-05-14'))
      .rejects.toMatchObject({ code: 'RATE_LIMITED' })
  })

  it('submits a valid report into the pending queue, then allows cancellation', async () => {
    const api = mockBForTests()
    const submitted = await submitDemoReport(api)
    const pending = (await api.lab.listIncoming()).find(item => item.id === submitted.id)!

    expect(submitted.status).toBe('pending_patient')
    expect(pending.attachments).toHaveLength(1)
    const temporary = await api.records.getSignedFileUrl(pending.attachments![0]!.id)
    expect(temporary.url).toMatch(/^blob:/)
    URL.revokeObjectURL(temporary.url)
    expect((await api.lab.listOwnSubmissions()).map(item => item.id)).toContain(submitted.id)
    await api.lab.cancelLabSubmission(submitted.id)
    expect((await api.lab.listOwnSubmissions()).find(item => item.id === submitted.id)?.status).toBe('cancelled')
    expect(api.lab.getSubmissionFileState(submitted.id)).toBe('purged')
    await expect(api.records.getSignedFileUrl(pending.attachments![0]!.id)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
  })

  it('limits a laboratory to 30 report submissions per hour', async () => {
    const api = mockBForTests()
    const profile = await api.patient.getProfile()
    for (let attempt = 0; attempt < 30; attempt++) {
      await api.lab.submit({
        carelinkId: profile.carelinkId, type: 'lab', testName: `Rate test ${attempt}`,
        testDate: '2026-12-19', file: pdfFile(`rate-${attempt}.pdf`),
      })
    }
    await expect(api.lab.submit({
      carelinkId: profile.carelinkId, type: 'lab', testName: 'Rate test 31',
      testDate: '2026-12-19', file: pdfFile('rate-31.pdf'),
    })).rejects.toMatchObject({ code: 'RATE_LIMITED' })
  })

  it('warns on a matching submission up to 24 hours old, but not after the window', () => {
    const now = Date.parse('2026-12-19T12:00:00.000Z')
    const exactBoundary = historyItem(new Date(now - 24 * 60 * 60_000).toISOString())
    const tooOld = historyItem(new Date(now - 24 * 60 * 60_000 - 1).toISOString())
    const candidate = { carelinkId: ' cl-demo-0042 ', testName: '  CHEMISTRY   PANEL ', testDate: '2026-12-19' }

    expect(isDuplicateReport([exactBoundary], candidate, now)).toBe(true)
    expect(isDuplicateReport([tooOld], candidate, now)).toBe(false)
    expect(isDuplicateReport([historyItem(new Date(now + 1).toISOString())], candidate, now)).toBe(false)
    expect(isPreviouslyDeclinedReport([historyItem('2020-01-01T00:00:00.000Z', { status:'declined' })], candidate)).toBe(true)
  })

  it('blocks the lab from resubmitting a previously declined report', async () => {
    const api = mockBForTests()
    const first = await submitDemoReport(api)
    await api.lab.decideLabSubmission(first.id, 'decline', 'Incorrect report')
    const profile = await api.patient.getProfile()

    await expect(api.lab.submit({
      carelinkId: profile.carelinkId, type: 'lab', testName: 'Mock chemistry panel',
      testDate: '2026-12-19', file: pdfFile('retry.pdf'),
    })).rejects.toMatchObject({ code: 'SUBMISSION_ALREADY_DECIDED' })
  })

  it('moves an accepted file out of quarantine and notifies both parties', async () => {
    const api = mockBForTests()
    const submitted = await submitDemoReport(api)
    const pending = (await api.lab.listIncoming()).find(item => item.id === submitted.id)!
    expect(api.lab.getSubmissionFileState(submitted.id)).toBe('quarantined')
    expect(pending.attachments).toHaveLength(1)

    await api.lab.decideLabSubmission(submitted.id, 'accept')

    expect(api.lab.getSubmissionFileState(submitted.id)).toBe('stored')
    expect(await api.records.listAttachments(submitted.id)).toEqual(pending.attachments)
    const temporary = await api.records.getSignedFileUrl(pending.attachments![0]!.id)
    expect(temporary.url).toMatch(/^blob:/)
    URL.revokeObjectURL(temporary.url)
    expect((await api.inbox.list()).some(item => item.entityId === submitted.id && item.title === 'Report accepted')).toBe(true)
    const laboratoryInbox = await api.lab.listNotifications()
    expect(laboratoryInbox.some(item => item.entityId === submitted.id && item.title === 'Report accepted')).toBe(true)
    const acceptedNotice = laboratoryInbox.find(item => item.entityId === submitted.id && item.title === 'Report accepted')!
    await api.lab.markNotificationRead(acceptedNotice.id)
    await api.lab.markAllNotificationsRead()
    expect((await api.lab.listNotifications()).every(item => item.readAt !== null)).toBe(true)
  })

  it('schedules declined files for purge at 24 hours and purges at the boundary', async () => {
    const api = mockBForTests()
    const submitted = await submitDemoReport(api)
    const report = (await api.lab.listOwnSubmissions()).find(item => item.id === submitted.id)!
    const submittedAt = Date.parse(report.submittedAt)

    await api.lab.decideLabSubmission(submitted.id, 'decline', 'Incorrect report')
    expect(api.lab.getSubmissionFileState(submitted.id)).toBe('scheduled_for_purge')
    const attachment = (await api.lab.listIncoming()).find(item => item.id === submitted.id)?.attachments?.[0]
    expect(attachment).toBeDefined()
    await expect(api.records.getSignedFileUrl(attachment!.id)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
    expect((await api.inbox.list()).some(item => item.entityId === submitted.id && item.title === 'Report declined')).toBe(true)
    expect((await api.lab.listNotifications()).some(item => item.entityId === submitted.id && item.title === 'Report declined')).toBe(true)

    await api.lab.runQuarantineReaper(new Date(submittedAt + 24 * 60 * 60_000 - 1).toISOString())
    expect(api.lab.getSubmissionFileState(submitted.id)).toBe('scheduled_for_purge')
    await api.lab.runQuarantineReaper(new Date(submittedAt + 24 * 60 * 60_000 + 2_000).toISOString())
    expect(api.lab.getSubmissionFileState(submitted.id)).toBe('purged')
  })

  it('expires an undecided report after seven days, purges it, and notifies both parties', async () => {
    const api = mockBForTests()
    const submitted = await submitDemoReport(api)
    const report = (await api.lab.listOwnSubmissions()).find(item => item.id === submitted.id)!
    const expiry = Date.parse(report.submittedAt) + 7 * 24 * 60 * 60_000

    await api.lab.runQuarantineReaper(new Date(expiry).toISOString())

    expect((await api.lab.listOwnSubmissions()).find(item => item.id === submitted.id)?.status).toBe('expired')
    expect(api.lab.getSubmissionFileState(submitted.id)).toBe('purged')
    expect((await api.inbox.list()).some(item => item.entityId === submitted.id && item.title === 'Report expired')).toBe(true)
    expect((await api.lab.listNotifications()).some(item => item.entityId === submitted.id && item.title === 'Report expired')).toBe(true)
  })

  it('rejects a file whose extension does not match its signature', async () => {
    const api = mockBForTests()
    const profile = await api.patient.getProfile()

    await expect(api.lab.submit({
      carelinkId: profile.carelinkId, type: 'lab', testName: 'Invalid file',
      testDate: '2026-12-19', file: new File(['not a PDF'], 'report.pdf', { type: 'application/pdf' }),
    })).rejects.toMatchObject({ code: 'FILE_TYPE_NOT_ALLOWED' })
  })

  it('rejects unsupported report file types', async () => {
    const api = mockBForTests()
    const profile = await api.patient.getProfile()

    await expect(api.lab.submit({
      carelinkId: profile.carelinkId, type: 'imaging', testName: 'Unsupported file',
      testDate: '2026-12-19', file: new File(['data'], 'report.txt'),
    })).rejects.toMatchObject({ code: 'FILE_TYPE_NOT_ALLOWED' })
  })

  it('accepts the exact 10 MB limit and rejects one byte over', async () => {
    await expect(validateReportFile(pdfFile('exact-limit.pdf', 10 * 1024 * 1024))).resolves.toBeUndefined()
    await expect(validateReportFile(pdfFile('over-limit.pdf', 10 * 1024 * 1024 + 1)))
      .rejects.toMatchObject({ code: 'FILE_TOO_LARGE' })
  })

  it.each([
    ['report.pdf', [0x25, 0x50, 0x44, 0x46, 0x2d]],
    ['report.jpg', [0xff, 0xd8, 0xff]],
    ['report.jpeg', [0xff, 0xd8, 0xff]],
    ['report.png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  ])('accepts a matching file signature for %s', async (name, signature) => {
    await expect(validateReportFile(new File([Uint8Array.from(signature)], name))).resolves.toBeUndefined()
  })

  it('does not expose patient uploads as laboratory-owned submissions', async () => {
    const api = mockBForTests()
    const profile = await api.patient.getProfile()
    await api.records.uploadExternal({
      title: 'Patient supplied report', labName: 'External provider', testName: 'Blood test',
      testDate: '2026-12-19', description: 'Fictional', file: pdfFile('patient.pdf'),
    })

    expect(await api.lab.listOwnSubmissions()).toHaveLength(0)
    expect((await api.lab.listIncoming()).every(item => item.carelinkId === profile.carelinkId)).toBe(true)
  })
})
