import { jsPDF } from 'jspdf'
import type { HealthProfile, MedicalRecord, PatientProfile } from '../../contract/types'
import type { LabSubmissionDetail, PatientRecordAttachment } from '../../data/b-mock'

export interface PatientAccountExport {
  format: 'carelink.patient-account.v1'
  exportedAt: string
  scope: string[]
  profile: PatientProfile
  healthProfile: HealthProfile
  pendingLabReports: LabSubmissionDetail[]
  medicalRecords: MedicalRecord[]
  attachmentsByRecord: Record<string, PatientRecordAttachment[]>
}

export function patientAccountExportJson(data: PatientAccountExport): string {
  return JSON.stringify(data, null, 2)
}

async function accountHash(data: PatientAccountExport): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('SHA-256 is unavailable in this browser context.')
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(patientAccountExportJson(data)))
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('')
}

export async function createPatientAccountPdf(data: PatientAccountExport): Promise<jsPDF> {
  const pdf = new jsPDF()
  const left = 16
  const width = 178
  let y = 18
  const ensureSpace = (height: number) => {
    if (y + height > 278) { pdf.addPage(); y = 18 }
  }
  const heading = (text: string) => {
    ensureSpace(12)
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(12)
    pdf.text(text, left, y)
    y += 7
  }
  const line = (text: string) => {
    const lines = pdf.splitTextToSize(text, width)
    const height = lines.length * 4.5 + 2
    ensureSpace(height)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(9)
    pdf.text(lines, left, y)
    y += height
  }

  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(16)
  pdf.text('CareLink patient data export', left, y)
  y += 9
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(9)
  pdf.text(`Created ${data.exportedAt} · ${data.profile.carelinkId}`, left, y)
  y += 10

  heading('Patient profile')
  line(`Name: ${data.profile.fullName}`)
  line(`Date of birth: ${data.profile.dateOfBirth}`)
  line(`Phone: ${data.profile.phone}`)
  line(`Email: ${data.profile.email}`)
  line(`Address: ${data.profile.address}`)

  heading('Health profile')
  line(`Blood group: ${data.healthProfile.bloodGroup}`)
  line(`Allergies: ${data.healthProfile.allergies.map(item => `${item.name} (${item.severity}; ${item.reaction})`).join(', ') || 'None recorded'}`)
  line(`Chronic conditions: ${data.healthProfile.chronicConditions.join(', ') || 'None recorded'}`)
  line(`Medications: ${data.healthProfile.medications.map(item => `${item.name} [${item.source}]${item.details ? ` (${item.details})` : ''}`).join(', ') || 'None recorded'}`)
  line(`Devices: ${data.healthProfile.devices.join(', ') || 'None recorded'}`)
  line(`Organ donor: ${data.healthProfile.organDonor ? 'Yes' : 'No'}`)
  line(`Emergency contact: ${data.healthProfile.emergencyContact.name}, ${data.healthProfile.emergencyContact.relation}, ${data.healthProfile.emergencyContact.phone}`)

  heading(`Pending laboratory reports (${data.pendingLabReports.length})`)
  if (!data.pendingLabReports.length) line('None')
  for (const report of data.pendingLabReports) line(`${report.testDate} · ${report.testName} · ${report.labName} · ${report.status}`)

  heading(`Medical records (${data.medicalRecords.length})`)
  if (!data.medicalRecords.length) line('None')
  for (const record of data.medicalRecords) {
    line(`${record.eventDate} · ${record.recordType} · ${record.title} · ${record.visibility}`)
    line(`Provider: ${record.provider || 'Not listed'} · Source: ${record.recordSource}`)
    line(`Details: ${JSON.stringify(record.payload)}`)
    const attachments = data.attachmentsByRecord[record.id] ?? []
    line(`Attachments: ${attachments.length ? attachments.map(file => `${file.id} (${file.mimeType}, ${file.fileBytes} bytes)`).join(', ') : 'None'}`)
  }

  const hash = await accountHash(data)
  const pageCount = pdf.getNumberOfPages()
  for (let page = 1; page <= pageCount; page++) {
    pdf.setPage(page)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(7)
    pdf.setTextColor(100, 116, 139)
    pdf.text(`SHA-256 (export data): ${hash}`, left, 287)
    pdf.text(`Page ${page} of ${pageCount}`, left + width, 287, { align: 'right' })
  }
  return pdf
}

export function downloadPatientAccountJson(data: PatientAccountExport, date: string) {
  const blob = new Blob([patientAccountExportJson(data)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `carelink-patient-data-${date}.json`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function downloadPatientAccountPdf(data: PatientAccountExport, date: string) {
  const pdf = await createPatientAccountPdf(data)
  pdf.save(`carelink-patient-data-${date}.pdf`)
}
