import { describe, expect, it } from 'vitest'
import type { AccessActivity, MedicalRecord } from '../../src/contract/types'
import { createPatientRecordsPdf, patientActivityCsv, patientRecordsCsv, patientRecordsJson, patientRecordsSha256 } from '../../src/areas/patient/record-export'

const record: MedicalRecord = {
  id: 'record-1', patientId: 'patient-1', recordType: 'lab', recordSource: 'lab_submitted',
  reviewStatus: null, visibility: 'private', eventDate: '2026-12-18', title: 'CBC, "complete"', provider: 'City Lab',
  status: 'active', payload: { summary: 'Hb 13.2', note: 'Patient-owned export' }, authorUserId: 'author-1',
  orgType: 'laboratory', orgId: 'lab-1', episodeId: null, bodyRegion: null, currentVersion: 1,
  createdAt: '2026-12-18T08:00:00.000Z',
}
const activity: AccessActivity = {
  id: 'activity-1', doctor: 'Dr. Amina', organization: 'City General', type: 'appointment',
  startedAt: '2026-12-18T08:00:00.000Z', endedAt: '2026-12-18T08:30:00.000Z', openedCount: 2,
}

describe('patient medical record export', () => {
  it('exports the patient-owned timeline details, including private records, as escaped CSV', () => {
    const csv = patientRecordsCsv([record])

    expect(csv).toContain('"Record ID","Date","Type","Title","Provider","Source","Visibility","Review status","Record details"')
    expect(csv).toContain('"private"')
    expect(csv).toContain('"CBC, ""complete"""')
    expect(csv).toContain('"{""summary"":""Hb 13.2"",""note"":""Patient-owned export""}"')
  })

  it('neutralizes spreadsheet formula cells while preserving the source value', () => {
    const csv = patientRecordsCsv([{ ...record, title: '=HYPERLINK("https://bad.invalid")' }])

    expect(csv).toContain(`"'=HYPERLINK(""https://bad.invalid"")"`)
  })

  it('exports the complete patient-owned record objects as JSON', () => {
    const value = JSON.parse(patientRecordsJson([record])) as { format: string; records: MedicalRecord[] }

    expect(value.format).toBe('carelink.patient-records.v1')
    expect(value.records).toEqual([record])
  })

  it('computes a stable SHA-256 digest for the exported record data', async () => {
    const digest = await patientRecordsSha256([record])

    expect(digest).toMatch(/^[0-9a-f]{64}$/)
    expect(await patientRecordsSha256([record])).toBe(digest)
  })

  it('exports the patient access activity fields as CSV', () => {
    const csv = patientActivityCsv([activity])

    expect(csv).toContain('"Activity ID","Doctor","Organization","Access type","Started at","Ended at","Audited record-detail reads"')
    expect(csv).toContain('"activity-1","Dr. Amina","City General","appointment"')
    expect(csv).toContain('"2"')
  })

  it('creates a valid PDF for patient records', async () => {
    const pdf = await createPatientRecordsPdf([record], '2026-12-19')
    const bytes = new Uint8Array(pdf.output('arraybuffer'))

    expect(new TextDecoder().decode(bytes.slice(0, 8))).toContain('%PDF-')
    expect(pdf.getNumberOfPages()).toBe(1)
    expect(pdf.output()).toContain('SHA-256 \\(patient record data\\):')
  })

  it('adds pages when the exported record list exceeds one page', async () => {
    const records = Array.from({ length: 90 }, (_, index) => ({
      ...record,
      id: `record-${index}`,
      title: `Laboratory record ${index}`,
      payload: { summary: 'A patient-owned result with enough detail to exercise PDF pagination. '.repeat(3) },
    }))
    const pdf = await createPatientRecordsPdf(records, '2026-12-19')

    expect(pdf.getNumberOfPages()).toBeGreaterThan(1)
    expect(new TextDecoder().decode(new Uint8Array(pdf.output('arraybuffer')).slice(0, 8))).toContain('%PDF-')
    expect(pdf.output()).toContain('SHA-256 \\(patient record data\\):')
  })
})
