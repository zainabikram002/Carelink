import type { ComponentProps } from 'react'
import { DoctorOnboarding } from './pages/DoctorOnboarding'
import { DoctorDashboard, DoctorSchedule } from './pages/DoctorPages'
import { MyPatients, ClinicalRecords } from './pages/ClinicalPages'
import { EmergencyAccess } from './pages/EmergencyAccess'
import { DoctorProfessionalProfile } from './pages/DoctorProfile'

export { DoctorOnboarding, DoctorDashboard, DoctorSchedule, MyPatients, ClinicalRecords, EmergencyAccess, DoctorProfessionalProfile }
export type DoctorOnboardingProps = ComponentProps<typeof DoctorOnboarding>
export type DoctorDashboardProps = ComponentProps<typeof DoctorDashboard>
export type DoctorScheduleProps = ComponentProps<typeof DoctorSchedule>
export type MyPatientsProps = ComponentProps<typeof MyPatients>
export type ClinicalRecordsProps = ComponentProps<typeof ClinicalRecords>
export type EmergencyAccessProps = ComponentProps<typeof EmergencyAccess>
export type DoctorProfessionalProfileProps = ComponentProps<typeof DoctorProfessionalProfile>
export { openBookedAppointment, createScopedClinicalPort } from './backend/shared-workplace-port'
export { useDoctorNotifications, DoctorNotificationBell, DoctorNotifications } from './pages/Notifications'
export { createSharedDoctorProfilePort } from './backend/shared-profile-port'
export { createSharedEmergencyPort } from './backend/shared-emergency-port'
export { createDoctorRegistration, createConfirmedDoctorRegistration, type ConfirmedDoctorIdentity, type RegisterConfirmedDoctor, type EnrollmentService, type DoctorEvidenceInput } from './backend/onboarding-port'
export { createScopedPatientReads } from './backend/shared-workplace-port'

export { createScopedAppointmentReportFiles } from './backend/shared-workplace-port'
export { createDoctorReportAttachmentTransport } from './backend/report-file-transport'
export type { AppointmentReportService } from './AppointmentChart'
