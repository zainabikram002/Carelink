import { describe, expect, it } from 'vitest'
import { mockB } from '../../src/data/mock/b'

describe('Module B patient mock', () => {
  it('keeps pending lab submissions outside the patient timeline', async () => {
    const api = mockB()
    const timeline = await api.records.listTimeline({}, 1)
    const pending = await api.lab.listIncoming()

    expect(timeline.items.some(item => pending.some(report => report.id === item.id))).toBe(false)
    expect(pending.filter(report => report.status === 'pending_patient')).toHaveLength(3)
  })

  it('accepts a report once and creates one private timeline record', async () => {
    const api = mockB()
    const report = (await api.lab.listIncoming())[0]!

    await api.lab.decideLabSubmission(report.id, 'accept')
    await api.lab.decideLabSubmission(report.id, 'accept')

    const timeline = await api.records.listTimeline({}, 1)
    expect(timeline.items.filter(item => item.id === report.id)).toHaveLength(1)
    expect((await api.records.getRecord(report.id)).visibility).toBe('private_until_shared')
  })

  it('declines a report without adding it to the timeline', async () => {
    const api = mockB()
    const report = (await api.lab.listIncoming())[0]!

    await api.lab.decideLabSubmission(report.id, 'decline', 'Incorrect patient')

    expect((await api.records.listTimeline({}, 1)).items.some(item => item.id === report.id)).toBe(false)
    await expect(api.lab.decideLabSubmission(report.id, 'accept')).rejects.toMatchObject({ code: 'SUBMISSION_ALREADY_DECIDED' })
  })

  it('updates patient record sharing visibility', async () => {
    const api = mockB()
    const timeline = await api.records.listTimeline({}, 1)
    const record = timeline.items[0]!

    await api.records.setRecordVisibility(record.id, 'shared')

    expect((await api.records.getRecord(record.id)).visibility).toBe('shared')
  })

  it('registers a fictional patient and returns a CareLink ID', async () => {
    const api = mockB()
    const result = await api.patient.registerPatient({
      fullName: 'Demo Patient', dateOfBirth: '2000-02-02', gender: 'female',
      identityType: 'cnic', identityNumber: '12345-1234567-1', phone: '+92 300 555 0101',
      email: 'demo@carelink.invalid', password: 'demo-password-123', address: 'Demo address',
      emergencyContact: { name: 'Demo Contact', relation: 'Parent', phone: '+92 300 555 0102' },
      consents: { terms: true, privacy: true, emergency: true },
    })

    expect(result.carelinkId).toMatch(/^CL-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/)
    expect((await api.patient.getProfile()).fullName).toBe('Demo Patient')
  })

  it('keeps an external report private when it enters the timeline', async () => {
    const api = mockB()
    const result = await api.records.uploadExternal({
      title: 'Patient supplied report', labName: 'External provider', testName: 'Blood test',
      testDate: '2026-12-19', description: 'Fictional',
      file: new File([Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d])], 'patient.pdf'),
    })

    expect((await api.records.getRecord(result.id)).visibility).toBe('private_until_shared')
  })

  it('updates the emergency profile and unread notifications', async () => {
    const api = mockB()
    const health = await api.patient.getHealthProfile()
    health.emergencyContact = { name: 'Demo Contact', relation: 'Parent', phone: '+92 300 555 0000' }
    await api.patient.upsertEmergencyProfile(health)
    expect((await api.patient.getHealthProfile()).emergencyContact?.name).toBe('Demo Contact')

    const inbox = api.inbox
    const notifications = await inbox.list()
    await inbox.markRead(notifications[0]!.id)
    await inbox.markAllRead()
    expect((await inbox.list()).every(item => item.readAt !== null)).toBe(true)
  })

  it('issues opaque mock health-card tokens and permits revocation', async () => {
    const api = mockB()
    const profile = await api.patient.getProfile()
    const token = await api.patientHealthCard.issueToken(profile.id)

    expect(token.token).toMatch(/^mock_/)
    expect(token.token).not.toContain(profile.carelinkId)
    await api.patientHealthCard.revokeToken(token.tokenId)
    const replacement = await api.patientHealthCard.issueToken(profile.id)
    expect(replacement.tokenId).not.toBe(token.tokenId)
  })
})
