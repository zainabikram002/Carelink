import { jsPDF } from 'jspdf'
import type { AccessActivity, MedicalRecord } from '../../contract/types'

const columns = ['Record ID', 'Date', 'Type', 'Title', 'Provider', 'Source', 'Visibility', 'Review status', 'Record details']

function csvCell(value: unknown): string {
  const text = value == null ? '' : typeof value === 'string' ? value : JSON.stringify(value)
  const spreadsheetSafe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return `"${spreadsheetSafe.replaceAll('"', '""')}"`
}

export function patientRecordsCsv(records: readonly MedicalRecord[]): string {
  const rows = records.map(record => [record.id, record.eventDate, record.recordType, record.title, record.provider,
    record.recordSource, record.visibility, record.reviewStatus ?? '', record.payload])
  return [columns, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n')
}

export function patientRecordsJson(records: readonly MedicalRecord[]): string {
  return JSON.stringify({
    format: 'carelink.patient-records.v1',
    exportedAt: new Date().toISOString(),
    records,
  }, null, 2)
}

export async function patientRecordsSha256(records: readonly MedicalRecord[]): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('SHA-256 is unavailable in this browser context.')
  const content = new TextEncoder().encode(JSON.stringify(records))
  const digest = await globalThis.crypto.subtle.digest('SHA-256', content)
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

export function patientActivityCsv(items: readonly AccessActivity[]): string {
  const header = ['Activity ID', 'Doctor', 'Organization', 'Access type', 'Started at', 'Ended at', 'Audited record-detail reads']
  const rows = items.map(item => [item.id, item.doctor, item.organization, item.type, item.startedAt, item.endedAt ?? '', item.openedCount])
  return [header, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n')
}

export function downloadPatientActivityCsv(items: readonly AccessActivity[], date: string) {
  const blob = new Blob([`\uFEFF${patientActivityCsv(items)}`], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `carelink-activity-${date}.csv`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadPatientRecordsCsv(records: readonly MedicalRecord[], date: string) {
  const blob = new Blob([`\uFEFF${patientRecordsCsv(records)}`], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `carelink-medical-records-${date}.csv`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function createPatientRecordsPdf(records: readonly MedicalRecord[], date: string): Promise<jsPDF> {
  const recordsHash = await patientRecordsSha256(records)
  const pdf = new jsPDF()
  const left = 16
  const width = 178
  let y = 18
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(16)
  pdf.text('CareLink medical records export', left, y)
  y += 9
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(9)
  pdf.text(`Created ${date} · ${records.length} patient-owned record(s)`, left, y)
  y += 10
  for (const record of records) {
    const detail = JSON.stringify(record.payload)
    const lines = pdf.splitTextToSize(`${record.eventDate} · ${record.recordType.toUpperCase()} · ${record.visibility.toUpperCase()}\n${record.title}\nProvider: ${record.provider}\nSource: ${record.recordSource}${record.reviewStatus ? ` · ${record.reviewStatus}` : ''}\nDetails: ${detail}`, width)
    const blockHeight = lines.length * 4.5 + 7
    if (y + blockHeight > 282) { pdf.addPage(); y = 18 }
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(9)
    pdf.text(lines, left, y)
    y += blockHeight
    pdf.setDrawColor(213, 225, 235)
    pdf.line(left, y - 2, left + width, y - 2)
  }
  const pageCount = pdf.getNumberOfPages()
  for (let page = 1; page <= pageCount; page++) {
    pdf.setPage(page)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(7)
    pdf.setTextColor(100, 116, 139)
    pdf.text(`SHA-256 (patient record data): ${recordsHash}`, left, 287)
    pdf.text(`Page ${page} of ${pageCount}`, left + width, 287, { align: 'right' })
  }
  return pdf
}

export async function downloadPatientRecordsPdf(records: readonly MedicalRecord[], date: string) {
  const pdf = await createPatientRecordsPdf(records, date)
  pdf.save(`carelink-medical-records-${date}.pdf`)
}

export function downloadPatientRecordsJson(records: readonly MedicalRecord[], date: string) {
  const blob = new Blob([patientRecordsJson(records)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `carelink-medical-records-${date}.json`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
