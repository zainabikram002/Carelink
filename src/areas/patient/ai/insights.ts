import type { MedicalRecord, PatientProfile, Session, UUID } from '../../../contract/types'
import { laboratoryRows, recorded } from './lab.ts'

export const limitation = 'This explanation organizes information already recorded in your medical records. It does not provide a diagnosis or replace your doctor’s instructions.'
export type PatientTask = 'patient_lab_explanation' | 'patient_consultation_explanation' | 'patient_medication_instructions'
export type SourceField = { label: string; value: string | null }
export interface ConsultationSection { title: string; fields: SourceField[] }
const clinicianSources = ['hospital_verified', 'clinic_verified']
export function taskForRecord(record: Pick<MedicalRecord, 'recordType' | 'recordSource'>): PatientTask | null {
  if (record.recordType === 'lab' || record.recordType === 'imaging') return 'patient_lab_explanation'
  if (!clinicianSources.includes(record.recordSource)) return null
  if (record.recordType === 'consultation') return 'patient_consultation_explanation'
  if (record.recordType === 'prescription') return 'patient_medication_instructions'
  return null
}

function fields(payload: MedicalRecord['payload'], keys: readonly (readonly [string, string])[]): SourceField[] {
  return keys.map(([key, label]) => ({ label, value: recorded(payload[key]) }))
}
export function consultationSections(payload: MedicalRecord['payload']): ConsultationSection[] {
  return [
    { title: 'Reason for the consultation', fields: fields(payload, [['chiefComplaint', 'Reason']]) },
    { title: 'What the doctor documented', fields: fields(payload, [['findings','Findings'], ['examination','Examination']]) },
    { title: 'Clinician-recorded assessment', fields: fields(payload, [['assessment','Assessment (as recorded)']]) },
    { title: 'Instructions given by the doctor', fields: fields(payload, [['plan','Recorded plan']]) },
    { title: 'Prescribed medications', fields: fields(payload, [['prescribedMedications','Medication instructions']]) },
    { title: 'Recommended tests', fields: fields(payload, [['recommendedTests','Tests']]) },
    { title: 'Follow-up instructions', fields: fields(payload, [['followUpInstructions','Follow-up']]) },
  ]
}

export function medicationInstructions(payload: MedicalRecord['payload']) {
  const timing = recorded(payload.timing)
  const names = ['Morning', 'Afternoon', 'Evening', 'Night'] as const
  // Exact explicit labels only. No conversion from frequency or narrative.
  const frequency = recorded(payload.frequency)
  const singleLabel = names.find(name => name.toLowerCase() === timing?.trim().toLowerCase())
  const conflicting = Boolean(singleLabel && frequency && /^(?:twice|three times|four times|[2-9] times|bid|tid|qid)\b/i.test(frequency.trim()))
  const group = !conflicting && singleLabel ? singleLabel : 'Timing not specified as a single time of day'
  const instructions = fields(payload, [
    ['drug','Medicine name'], ['form','Form'], ['strength','Strength'], ['dose','Prescribed dose'],
    ['route','Route'], ['frequency','Frequency'], ['timing','Timing'], ['duration','Duration'],
    ['foodInstructions','Food instructions'], ['instructions','Other instructions'], ['startDate','Start date'],
    ['status','Recorded status'], ['stopReason','Recorded stop reason'],
  ])
  return { group, instructions, needsClarification: conflicting || !recorded(payload.dose) || !timing || !frequency || group.startsWith('Timing not specified') || /\b(?:bid|tid|qid|prn|od|bd|qd|hs|sos|q\d+h)\b/i.test([payload.dose, frequency, payload.instructions, timing].join(' ')) }
}

export function buildPatientInsight(record: MedicalRecord) {
  const task = taskForRecord(record)
  if (!task || record.status !== 'active') throw new Error('EXPLANATION_UNAVAILABLE')
  const source = { id: record.id, title: record.title, date: record.eventDate, provider: record.provider, recordSource: record.recordSource, reviewStatus: record.reviewStatus }
  if (task === 'patient_lab_explanation') return { task, source, ...laboratoryRows(record.payload), testName: recorded(record.payload.testName) }
  if (task === 'patient_consultation_explanation') return { task, source, sections: consultationSections(record.payload) }
  return { task, source, ...medicationInstructions(record.payload) }
}
export type PatientInsight = ReturnType<typeof buildPatientInsight>

/** Uses the existing guarded B services, never the raw database or a user-supplied patient identity.
 * Revalidates session and record owner after the awaited reads. This is an extra
 * client-side consistency check, not a replacement for B's server authorization. */
export interface PatientInsightReader {
  session(): Promise<Session | null>
  profile(): Promise<PatientProfile>
  record(id: UUID): Promise<MedicalRecord>
}
export class InsightAccessError extends Error {
  constructor(public readonly code: 'UNAUTHENTICATED' | 'FORBIDDEN' | 'EXPLANATION_UNAVAILABLE') { super(code) }
}
function activePatient(session: Session | null) {
  if (!session) throw new InsightAccessError('UNAUTHENTICATED')
  if (session.active.role !== 'patient' || session.active.accountStatus !== 'active' || !session.roles.includes('patient') || !(Date.parse(session.expiresAt) > Date.now())) throw new InsightAccessError('FORBIDDEN')
  return session.active.userId
}
export async function loadAuthorizedInsight(reader: PatientInsightReader, recordId: UUID, task: PatientTask): Promise<PatientInsight> {
  const actor = activePatient(await reader.session())
  const profile = await reader.profile()
  const record = await reader.record(recordId)
  if (record.id !== recordId || record.patientId !== profile.id || record.status !== 'active' || taskForRecord(record) !== task) throw new InsightAccessError('FORBIDDEN')
  const finalProfile = await reader.profile()
  if (finalProfile.id !== profile.id || activePatient(await reader.session()) !== actor) throw new InsightAccessError('FORBIDDEN')
  return buildPatientInsight(record)
}
