import { describe, expect, it, vi } from 'vitest'
import type { HealthProfile, MedicalRecord, PatientProfile } from '../../src/contract/types'
import type { LabSubmissionDetail } from '../../src/data/b-mock'
import { createPatientAccountPdf, patientAccountExportJson, type PatientAccountExport } from '../../src/areas/patient/account-export'
import { exportPatientAccountData } from '../../src/areas/patient/service'
import { api, demo } from '../../src/data'

const profile: PatientProfile = {
  id: 'patient-1', carelinkId: 'CL-DEMO-0042', fullName: 'Amina Yusuf', dateOfBirth: '1998-05-14',
  phone: '+923001234567', email: 'amina@example.test', address: '12 Demo Road',
}
const healthProfile: HealthProfile = {
  bloodGroup: 'O-negative', allergies: [{ name: 'Penicillin', severity: 'severe', reaction: 'Anaphylaxis' }],
  chronicConditions: ['Asthma'], medications: [{ name: 'Rescue inhaler', source: 'patient', details: 'As needed' }],
  devices: [], organDonor: false, emergencyContact: { name: 'Sam Yusuf', relation: 'Sibling', phone: '+923001234568' },
}
const report: LabSubmissionDetail = {
  id: 'submission-1', patientId: profile.id, carelinkId: profile.carelinkId, title: 'CBC', testName: 'CBC',
  type: 'lab', testDate: '2026-12-18', labName: 'City Lab', notes: '', fileName: '',
  status: 'pending_patient', submittedAt: '2026-12-18T08:00:00.000Z', decidedAt: null,
}
const record: MedicalRecord = {
  id: 'record-1', patientId: profile.id, recordType: 'lab', recordSource: 'lab_submitted', reviewStatus: null,
  visibility: 'private', eventDate: '2026-12-18', title: 'CBC', provider: 'City Lab', status: 'active',
  payload: { summary: 'Normal range' }, authorUserId: 'lab-user-1', orgType: 'laboratory', orgId: 'lab-1',
  episodeId: null, bodyRegion: null, currentVersion: 1, createdAt: '2026-12-18T08:00:00.000Z',
}
const accountData: PatientAccountExport = {
  format: 'carelink.patient-account.v1', exportedAt: '2026-12-19T10:00:00.000Z',
  scope: ['patient profile', 'health profile', 'pending laboratory report metadata', 'active medical records'],
  profile, healthProfile, pendingLabReports: [report], medicalRecords: [record],
  attachmentsByRecord: { 'record-1': [{ id: 'attachment-1', mimeType: 'application/pdf', fileBytes: 42 }] },
}

describe('patient account-data export', () => {
  it('rejects account export while signed out', async () => {
    await expect(exportPatientAccountData()).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
  })

  it('collects available B-owned profile, health, inbox, records and attachment metadata through patient services', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-18T12:00:00.000Z'))
    try {
      const { email, password } = demo!.credentials('patient')
      await api.auth.signIn(email, password, 'patient')
      const data = await exportPatientAccountData().finally(() => api.auth.signOut())

      expect(data.profile.carelinkId).toBe('CL-DEMO-0042')
      expect(data.healthProfile.bloodGroup).toBe('O-negative')
      expect(data.pendingLabReports.every(item => item.status === 'pending_patient')).toBe(true)
      expect(data.medicalRecords.length).toBeGreaterThan(0)
      expect(Object.keys(data.attachmentsByRecord)).toHaveLength(data.medicalRecords.length)
      expect(data.scope).toContain('record attachment metadata')
    } finally {
      vi.useRealTimers()
    }
  })

  it('includes all available B-owned profile, health, pending-report and record data in JSON', () => {
    const json = JSON.parse(patientAccountExportJson(accountData)) as PatientAccountExport

    expect(json.format).toBe('carelink.patient-account.v1')
    expect(json.profile).toEqual(profile)
    expect(json.healthProfile).toEqual(healthProfile)
    expect(json.pendingLabReports).toEqual([report])
    expect(json.medicalRecords).toEqual([record])
    expect(json.attachmentsByRecord['record-1']).toEqual(accountData.attachmentsByRecord['record-1'])
    expect(json.scope).toContain('pending laboratory report metadata')
  })

  it('creates a multi-page PDF with a complete-export hash footer', async () => {
    const manyRecords = Array.from({ length: 80 }, (_, index) => ({
      ...record,
      id: `record-${index}`,
      title: `Patient-owned record ${index}`,
      payload: { details: 'A detailed patient report value. '.repeat(12) },
    }))
    const pdf = await createPatientAccountPdf({ ...accountData, medicalRecords: manyRecords })
    const bytes = new Uint8Array(pdf.output('arraybuffer'))

    expect(new TextDecoder().decode(bytes.slice(0, 8))).toContain('%PDF-')
    expect(pdf.getNumberOfPages()).toBeGreaterThan(1)
    expect(pdf.output()).toContain('SHA-256')
    expect(pdf.output()).toContain('attachment-1')
    expect(pdf.output()).toContain(`Page ${pdf.getNumberOfPages()} of ${pdf.getNumberOfPages()}`)
  })
})
