import { describe, expect, it, vi } from 'vitest'
import { createMockApi } from '../../src/data/mock'
import { createSupabaseApi } from '../../src/data/supabase'
import { createModuleBMock, mockB, getModuleBMock, type ModuleBMock } from '../../src/data/mock/b'
import { createFixtures } from '../../src/data/mock/fixtures'
import { patientNotificationTarget } from '../../src/areas/patient/service'

function mockBForTests(): ModuleBMock {
  mockB()
  const api = getModuleBMock()
  if (!api) throw new Error('B mock helpers were not initialized')
  return api
}

describe('Module B patient mock', () => {
  it('keeps B-only mock helpers outside the shared API object', () => {
    expect(Object.keys(createMockApi())).toEqual(Object.keys(createSupabaseApi('portal')))
    expect(createMockApi().patient).not.toHaveProperty('listConsentHistory')
    expect(createMockApi()).not.toHaveProperty('inbox')
  })

  it('exports only the approved ModuleB methods from createModuleBMock', () => {
    const api = createModuleBMock()
    expect(Object.keys(api)).toEqual(['patient', 'records', 'lab'])
    expect(api.patient).not.toHaveProperty('listConsentHistory')
    expect(api.records).not.toHaveProperty('listAttachments')
    expect(api.lab).not.toHaveProperty('listIncoming')
    expect(api).not.toHaveProperty('inbox')
  })

  it('denies unauthenticated shared access while keeping the B preview adapter functional', async () => {
    const shared = createMockApi()
    await expect(shared.patient.getProfile()).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })

    const bMock = mockBForTests()
    await expect(bMock.patient.getProfile()).resolves.toMatchObject({ carelinkId: 'CL-DEMO-0042' })
  })

  it('keeps pending lab submissions outside the patient timeline', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-18T12:00:00.000Z'))
    try {
      const api = mockBForTests()
      const timeline = await api.records.listTimeline({}, 1)
      const pending = await api.lab.listIncoming()

      expect(timeline.items.some(item => pending.some(report => report.id === item.id))).toBe(false)
      expect(pending.filter(report => report.status === 'pending_patient')).toHaveLength(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it('supports the B-owned timeline filter fields and returns fixture choices', async () => {
    const api = mockBForTests()
    const choices = await api.timelineFilterOptions.list()
    const labId = choices.labs[0]!.id
    const hospitalId = choices.hospitals[0]!.id

    const byLab = await api.records.listTimeline({ labId }, 1)
    const byHospital = await api.records.listTimeline({ hospitalId }, 1)
    const byRegion = await api.records.listTimeline({ bodyRegion: 'Knee' }, 1)
    const byDoctor = await api.records.listTimeline({ doctorId: choices.doctors[0]!.id }, 1)
    const byTypeAndDate = await api.records.listTimeline({ type:'lab', from:'2026-12-01', to:'2026-12-31' }, 1)

    expect(choices.episodes).toEqual([])
    expect(byLab.items.length).toBeGreaterThan(0)
    expect(byHospital.items.every(item => item.recordSource === 'hospital_verified')).toBe(true)
    expect(byRegion.items.map(item => item.title)).toEqual(['Knee X-ray'])
    expect(byDoctor.items.every(item => item.recordSource !== 'patient_uploaded')).toBe(true)
    expect(byTypeAndDate.items.every(item => item.recordType === 'lab' && item.eventDate >= '2026-12-01' && item.eventDate <= '2026-12-31')).toBe(true)
  })

  it('paginates the patient timeline at 25 records', async () => {
    const api = mockBForTests()
    const fixtures = createFixtures()
    const patientId = fixtures.amina.id
    let linkedRecordId = ''
    for (let index = 0; index < 26; index++) {
      const created = await api.records.createMedicalRecord(patientId, 'consultation', {
        title: `Mock visit ${index}`, eventDate: index === 25 ? '2020-01-01' : `2026-12-${String(19 - (index % 18)).padStart(2, '0')}`,
      }, { type: 'hospital', id: fixtures.city.id })
      if (index === 25) linkedRecordId = created.id
    }

    const first = await api.records.listTimeline({}, 1)
    const second = await api.records.listTimeline({}, 2)

    expect(first.items).toHaveLength(25)
    expect(second.items.length).toBeGreaterThan(0)
    expect(first.total).toBe(38)
    expect(new Set([...first.items, ...second.items].map(item => item.id)).size).toBe(first.total)
    expect(first.items.some(item => item.id === linkedRecordId)).toBe(false)
    expect((await api.records.getRecord(linkedRecordId)).id).toBe(linkedRecordId)
    expect(patientNotificationTarget({ id:'n3', title:'Record ready', body:'Open it', entityType:'medical_record',
      entityId:linkedRecordId, createdAt:'2026-12-19T00:00:00Z', readAt:null })).toBe(`/app/patient/records#${linkedRecordId}`)
  })

  it('accepts a report once and creates one private timeline record', async () => {
    const api = mockBForTests()
    const report = (await api.lab.listIncoming())[0]!

    await api.lab.decideLabSubmission(report.id, 'accept')
    await api.lab.decideLabSubmission(report.id, 'accept')

    const timeline = await api.records.listTimeline({}, 1)
    expect(timeline.items.filter(item => item.id === report.id)).toHaveLength(1)
    expect((await api.records.getRecord(report.id)).visibility).toBe('private_until_shared')
    const attachments = await api.records.listAttachments(report.id)
    expect(attachments).toEqual([])
  })

  it('declines a report without adding it to the timeline', async () => {
    const api = mockBForTests()
    const report = (await api.lab.listIncoming())[0]!

    await api.lab.decideLabSubmission(report.id, 'decline', 'Incorrect patient')

    expect((await api.records.listTimeline({}, 1)).items.some(item => item.id === report.id)).toBe(false)
    await expect(api.lab.decideLabSubmission(report.id, 'accept')).rejects.toMatchObject({ code: 'SUBMISSION_ALREADY_DECIDED' })
  })

  it('updates patient record sharing visibility', async () => {
    const api = mockBForTests()
    const timeline = await api.records.listTimeline({}, 1)
    const record = timeline.items[0]!

    await api.records.setRecordVisibility(record.id, 'shared')

    expect((await api.records.getRecord(record.id)).visibility).toBe('shared')
  })

  it('lists actual attachment IDs and returns an empty list for records without files', async () => {
    const api = mockBForTests()
    const record = (await api.records.listTimeline({}, 1)).items.find(item => item.recordSource !== 'patient_uploaded')!
    expect(await api.records.listAttachments(record.id)).toEqual([])
    await expect(api.records.getSignedFileUrl(record.id)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })

    const uploaded = await api.records.uploadExternal({
      title: 'Patient supplied report', labName: 'External provider', testName: 'CBC',
      testDate: '2026-12-19', description: 'Fictional report',
      file: new File(['%PDF-1.7 report bytes'], 'patient-report.pdf', { type: 'application/pdf' }),
    })
    const attachments = await api.records.listAttachments(uploaded.id)
    expect(attachments).toHaveLength(1)
    expect(attachments[0]!.id).not.toBe(uploaded.id)
    expect(attachments[0]).toMatchObject({ mimeType: 'application/pdf', fileBytes: 21 })
    const signed = await api.records.getSignedFileUrl(attachments[0]!.id)
    await expect(fetch(signed.url).then(response => response.text())).resolves.toBe('%PDF-1.7 report bytes')
    URL.revokeObjectURL(signed.url)
    await expect(api.records.getSignedFileUrl(uploaded.id)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
  })

  it('requires a reason for correction and quarantine, then hides quarantined records', async () => {
    const api = mockBForTests()
    const record = (await api.records.listTimeline({}, 1)).items[0]!

    await expect(api.records.submitCorrectionRequest(record.id, { reason: '  ' }))
      .rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
    await expect(api.records.quarantineRecord(record.id, '  '))
      .rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
    await expect(api.records.quarantineRecord(record.id, 'x'))
      .rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
    const firstRequest = await api.records.submitCorrectionRequest(record.id, { reason: 'Incorrect date' })
    await expect(api.records.submitCorrectionRequest(record.id, { reason: 'Another explanation' }))
      .resolves.toEqual(firstRequest)

    await api.records.quarantineRecord(record.id, 'Wrong patient record')
    expect((await api.records.listTimeline({}, 1)).items.some(item => item.id === record.id)).toBe(false)
    await expect(api.records.getRecord(record.id)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
  })

  it('registers a fictional patient and returns a CareLink ID', async () => {
    const api = mockBForTests()
    const result = await api.patient.registerPatient({
      fullName: 'Demo Patient', dateOfBirth: '2000-02-02', gender: 'female',
      identityType: 'cnic', identityNumber: '12345-1234567-1', phone: '+92 300 555 0101',
      email: 'demo@carelink.invalid', password: 'demo-password-123', address: 'Demo address',
      emergencyContact: { name: 'Demo Contact', relation: 'Parent', phone: '+92 300 555 0102' },
      consents: { terms: true, privacy: true, emergency: true },
    })

    expect(result.carelinkId).toMatch(/^CL-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/)
    expect((await api.patient.getProfile()).fullName).toBe('Demo Patient')
    expect(await api.patient.getHealthProfile()).toMatchObject({
      emergencyContact: { name: 'Demo Contact', relation: 'Parent', phone: '+92 300 555 0102' },
    })
  })

  it('registers a minor with fictional guardian contact details only', async () => {
    const api = mockBForTests()
    const result = await api.patient.registerMinor({
      fullName: 'Demo Minor', dateOfBirth: '2015-02-02', gender: 'female',
      identityType: 'b_form', identityNumber: 'B-FORM-DEMO-15', phone: '+92 300 555 0101',
      email: 'minor@carelink.invalid', password: 'demo-password-123', address: 'Demo address',
      emergencyContact: { name: 'Emergency Contact', relation: 'Aunt', phone: '+92 300 555 0103' },
      consents: { terms: true, privacy: true, emergency: true },
      guardian: { name: 'Demo Guardian', relation: 'Parent', phone: '+92 300 555 0102' },
    })

    expect(result.id).not.toBe(createFixtures().amina.id)
    expect(result.carelinkId).toMatch(/^CL-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/)
    expect(await api.patient.getGuardianContact(result.id)).toEqual({
      name: 'Demo Guardian', relation: 'Parent', phone: '+92 300 555 0102',
    })
    expect(await api.patient.getHealthProfile()).toMatchObject({
      emergencyContact: { name: 'Emergency Contact', relation: 'Aunt', phone: '+92 300 555 0103' },
    })
  })

  it('keeps an external report private when it enters the timeline', async () => {
    const api = mockBForTests()
    const result = await api.records.uploadExternal({
      title: 'Patient supplied report', labName: 'External provider', testName: 'Blood test',
      testDate: '2026-12-19', description: 'Fictional',
      file: new File([Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d])], 'patient.pdf'),
    })

    expect((await api.records.getRecord(result.id)).visibility).toBe('private_until_shared')
  })

  it('updates the emergency profile and unread notifications', async () => {
    const api = mockBForTests()
    const health = await api.patient.getHealthProfile()
    health.emergencyContact = { name: 'Demo Contact', relation: 'Parent', phone: '+92 300 555 0000' }
    health.pregnant = true
    health.devices = ['Cardiac device']
    health.chronicConditions = ['Seasonal rhinitis', 'Asthma']
    await api.patient.upsertEmergencyProfile(health)
    expect(await api.patient.getHealthProfile()).toMatchObject({
      emergencyContact: { name: 'Demo Contact' }, pregnant: true,
      devices: ['Cardiac device'], chronicConditions: ['Seasonal rhinitis', 'Asthma'],
    })

    const inbox = api.inbox
    const notifications = await inbox.list()
    await inbox.markRead(notifications[0]!.id)
    await inbox.markAllRead()
    expect((await inbox.list()).every(item => item.readAt !== null)).toBe(true)
  })

  it('issues opaque mock health-card tokens and permits revocation', async () => {
    const api = mockBForTests()
    const profile = await api.patient.getProfile()
    const token = await api.patientHealthCard.issueToken(profile.id)

    expect(token.token).toMatch(/^mock_/)
    expect(token.token).not.toContain(profile.carelinkId)
    await api.patientHealthCard.revokeToken(token.tokenId)
    const replacement = await api.patientHealthCard.issueToken(profile.id)
    expect(replacement.tokenId).not.toBe(token.tokenId)
  })

  it('keeps version and timestamp with mock consent history', async () => {
    const api = mockBForTests()
    const history = await api.patient.listConsentHistory()
    expect(history.map(item => item.consentType).sort()).toEqual(['emergency', 'privacy', 'terms'])
    expect(history.every(item => item.policyVersion === 'demo-v1' && Number.isFinite(Date.parse(item.grantedAt)))).toBe(true)
    const notifications = await api.inbox.list()
    const activityItems = await api.patient.getAccessActivity()
    expect(notifications.filter(item => item.entityType === 'patient_activity').every(item => activityItems.some(activity => activity.id === item.entityId))).toBe(true)
  })

  it('deep-links report and activity notifications to their owning patient screens', () => {
    expect(patientNotificationTarget({ id:'n1', title:'New report', body:'Review it', entityType:'lab_submission',
      entityId:'00000000-0000-4000-8000-000000000001', createdAt:'2026-12-19T00:00:00Z', readAt:null }))
      .toBe('/app/patient/incoming#00000000-0000-4000-8000-000000000001')
    expect(patientNotificationTarget({ id:'n2', title:'Accessed', body:'Activity', entityType:'patient_activity',
      entityId:'00000000-0000-4000-8000-000000000002', createdAt:'2026-12-19T00:00:00Z', readAt:null }))
      .toBe('/app/patient/activity#00000000-0000-4000-8000-000000000002')
  })
})
