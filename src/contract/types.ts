import type { z } from 'zod'
import type { emergencyDeclaration, workplace } from './schemas'
import type {
  AccessType, AccountStatus, AppointmentOutcome, ContextType, EmergencyReview, LabStatus,
  RecordSource, RequestStatus, UserRole, VerificationStatus, Visibility,
} from './enums'

export type UUID = string
export type UtcTimestamp = string
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json }
export type Fields = Record<string, Json>
export type Entity = { id: UUID }
export type Workplace = z.infer<typeof workplace>
export type EmergencyDeclaration = z.infer<typeof emergencyDeclaration>
export type OrgType = 'hospital' | 'laboratory'
export type RoleContext = {
  userId: UUID
  accountStatus: AccountStatus
} & (
  | { role: 'patient' | 'main_admin'; ctxType: null; ctxId: null }
  | { role: 'hospital_admin'; ctxType: 'hospital'; ctxId: UUID }
  | { role: 'lab_staff'; ctxType: 'laboratory'; ctxId: UUID }
  | { role: 'doctor'; ctxType: 'hospital' | 'clinic'; ctxId: UUID }
  | { role: 'doctor'; ctxType: null; ctxId: null }
)
export interface Session {
  active: RoleContext
  roles: UserRole[]
  expiresAt: UtcTimestamp
}
export interface AccessSession extends Entity {
  type: AccessType
  patientId: UUID
  doctorUserId: UUID
  ctx: Workplace
  scope: 'summary' | 'shared' | 'private'
  expiresAt: UtcTimestamp
}
export interface AccessActivity extends Entity {
  doctor: string
  organization: string
  type: AccessType
  startedAt: UtcTimestamp
  endedAt: UtcTimestamp | null
  openedCount: number
}
export interface Notification extends Entity {
  title: string
  body: string
  entityType: string
  entityId: UUID
  createdAt: UtcTimestamp
  readAt: UtcTimestamp | null
}
export interface PatientProfile extends Entity {
  carelinkId: string
  fullName: string
  dateOfBirth: string
  phone: string
  email: string
  address: string
}
export interface PatientRegistration extends Omit<PatientProfile, 'id' | 'carelinkId'> {
  gender: string
  identityType: 'cnic' | 'b_form' | 'passport'
  identityNumber: string
  password: string
  emergencyContact: Contact
  consents: { terms: true; privacy: true; emergency: true }
}
export type Contact = { name: string; relation: string; phone: string }
export type Medication = { name: string; source: 'patient' | 'doctor'; details: string }
export interface HealthProfile {
  bloodGroup: string
  allergies: { name: string; severity: 'mild' | 'moderate' | 'severe'; reaction: string }[]
  chronicConditions: string[]
  medications: Medication[]
  devices: string[]
  organDonor: boolean
  pregnant?: boolean
  emergencyContact: Contact
}
export interface PatientOverview {
  profile: PatientProfile
  bloodGroup: string
  medications: Medication[]
  nextAppointment: Appointment | null
  pendingReports: number
  recentActivity: AccessActivity[]
  unread: number
}
export type RecordType = 'consultation' | 'diagnosis' | 'prescription' | 'lab' | 'imaging' | 'review'
export interface TimelineItem extends Entity {
  patientId: UUID
  recordType: RecordType
  recordSource: RecordSource
  reviewStatus: 'unreviewed' | 'reviewed_by_doctor' | null
  visibility: Visibility
  eventDate: string
  title: string
  provider: string
}
export interface MedicalRecord extends TimelineItem {
  status: 'active' | 'quarantined'
  payload: Fields
  authorUserId: UUID
  orgType: ContextType | null
  orgId: UUID | null
  episodeId: UUID | null
  bodyRegion: string | null
  currentVersion: number
  createdAt: UtcTimestamp
}
export interface TimelineFilters {
  from?: string
  to?: string
  type?: RecordType
  doctorId?: UUID
  hospitalId?: UUID
  labId?: UUID
  episodeId?: UUID
  bodyRegion?: string
}
export interface ReportUpload {
  testName: string
  testDate: string
  file: File
}
export interface LabSubmission extends Entity {
  status: LabStatus
  submittedAt: UtcTimestamp
}
export interface DoctorRegistration {
  fullName: string
  email: string
  password: string
  phone: string
  qualification: string
  registrationNumber: string
  specialisation: string
  yearsExperience: number
  licencePath: string
  degreePath: string
  photoPath: string
  workplace: { hospitalId: UUID; department: string } | null
}
export interface Provider extends Entity {
  fullName: string
  specialisation: string
  workplace: Workplace
}
export interface Slot extends Entity {
  doctorId: UUID
  ctx: Workplace
  startsAt: UtcTimestamp
  endsAt: UtcTimestamp
}
export interface Appointment extends Entity {
  slotId: UUID
  patientId: UUID
  status: 'booked' | 'cancelled' | AppointmentOutcome
}
export interface Prescription {
  drug: string
  strength: string
  dose: string
  route: string
  frequency: string
  duration: string
  instructions: string
  startDate: string
}
export type SafetyWarning = { severity: 'severe' | 'warning'; message: string }
export type Request = Entity & { status: RequestStatus }
export type Verification = Entity & { status: VerificationStatus }
export interface EmergencyMetadata extends Entity {
  patientMaskedId: string
  doctorUserId: UUID
  openedAt: UtcTimestamp
  status: EmergencyReview
}
export type AuditMetadata = Entity & {
  actorUserId: UUID | null
  action: string
  createdAt: UtcTimestamp
}
